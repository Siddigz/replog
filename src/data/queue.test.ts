import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db, SqlValue } from './db';
import { openNodeDb } from './nodeDb';
import { createDb } from './queue';
import type { RawDb } from './queue';
import { migrate } from './schema';
import { createStore } from './store';

let sent: string[];
let raw: RawDb;
let db: Db;

/** A database that takes its time before and after each statement, as the phone's does. */
function slowRaw(): RawDb {
  const sqlite = new DatabaseSync(':memory:');
  const pause = () => new Promise((resolve) => setImmediate(resolve));
  const slowly = async <T>(sql: string, work: () => T): Promise<T> => {
    await pause();
    sent.push(sql);
    const result = work();
    await pause();
    return result;
  };
  return {
    run: (sql, params) => slowly(sql, () => { sqlite.prepare(sql).run(...params); }),
    all: <T>(sql: string, params: SqlValue[]) => slowly(sql, () => sqlite.prepare(sql).all(...params) as T[]),
  };
}

const add = (on: Db, name: string): Promise<void> => on.run('INSERT INTO names VALUES (?)', [name]);
const names = async (): Promise<string[]> =>
  (await db.all<{ name: string }>('SELECT name FROM names ORDER BY rowid')).map(({ name }) => name);

beforeEach(async () => {
  sent = [];
  raw = slowRaw();
  db = createDb(raw);
  await db.run('CREATE TABLE names (name TEXT UNIQUE)');
  sent = [];
});

describe('separate calls', () => {
  it('runs two transactions at once one after the other', async () => {
    const steps: string[] = [];
    const work = (name: string) => db.transaction(async (tx) => {
      steps.push(`${name} starts`);
      await add(tx, `${name}1`);
      await add(tx, `${name}2`);
      steps.push(`${name} ends`);
      return name;
    });
    expect(await Promise.all([work('a'), work('b')])).toEqual(['a', 'b']);
    expect(steps).toEqual(['a starts', 'a ends', 'b starts', 'b ends']);
    expect(await names()).toEqual(['a1', 'a2', 'b1', 'b2']);
  });

  it('makes a single run or all wait for an open transaction', async () => {
    let logged: Promise<void> | undefined;
    let read: Promise<string[]> | undefined;
    const failed = db.transaction(async (tx) => {
      await add(tx, 'undone');
      logged = add(db, 'kept');
      read = names();
      await add(tx, 'undone too');
      throw new Error('stop');
    });
    await expect(failed).rejects.toThrow('stop');
    await logged;
    expect(await read).toEqual(['kept']);
  });

  it('goes on after a single call fails', async () => {
    const failed = expect(db.run('nonsense')).rejects.toThrow('syntax');
    const added = add(db, 'a');
    await failed;
    await added;
    expect(await names()).toEqual(['a']);
  });
});

describe('a transaction', () => {
  it('takes a nested transaction into itself', async () => {
    await expect(db.transaction(async (tx) => {
      expect(await tx.transaction(async (inner) => {
        await add(inner, 'a');
        return 'result';
      })).toBe('result');
      throw new Error('stop');
    })).rejects.toThrow('stop');
    expect(await names()).toEqual([]);
    expect(sent.filter((sql) => sql === 'BEGIN')).toHaveLength(1);
  });

  it.each<[string, (tx: Db) => Promise<unknown>]>([
    ['transaction', (tx) => tx.transaction(async (inner) => {
      await add(inner, 'b');
      throw new Error('inner');
    })],
    ['run', (tx) => tx.run('inner')],
    ['all', (tx) => tx.all('inner')],
  ])('still rolls back everything when a failed %s inside it is caught', async (_, fail) => {
    await expect(db.transaction(async (tx) => {
      await add(tx, 'a');
      await fail(tx).catch(() => {});
      await add(tx, 'c');
    })).rejects.toThrow('inner');
    expect(await names()).toEqual([]);
  });

  it('works after one that was rolled back', async () => {
    const failed = expect(db.transaction(async (tx) => {
      await add(tx, 'a');
      throw new Error('stop');
    })).rejects.toThrow('stop');
    const next = db.transaction((tx) => add(tx, 'b'));
    await failed;
    await next;
    expect(await names()).toEqual(['b']);
  });

  /** Makes the given statements fail, each once. */
  function failOnce(...broken: string[]): void {
    const run = raw.run;
    raw.run = (sql, params) => {
      const at = broken.indexOf(sql);
      if (at < 0) return run(sql, params);
      broken.splice(at, 1);
      return Promise.reject(new Error(`${sql}: disk full`));
    };
  }

  it.each([
    ['start', ['BEGIN'], 'BEGIN'],
    ['be saved', ['COMMIT'], 'COMMIT'],
    ['be saved or rolled back', ['COMMIT', 'ROLLBACK'], 'COMMIT'],
  ])('works after one that could not %s', async (_, broken, reported) => {
    failOnce(...broken);
    await expect(db.transaction((tx) => add(tx, 'undone'))).rejects.toThrow(`${reported}: disk full`);
    expect(await names()).toEqual([]);
    await add(db, 'single');
    await expect(db.transaction(async (tx) => {
      await add(tx, 'undone too');
      throw new Error('stop');
    })).rejects.toThrow('stop');
    await db.transaction((tx) => add(tx, 'together'));
    expect(await names()).toEqual(['single', 'together']);
  });

  it('refuses calls for as long as one before them cannot be rolled back', async () => {
    failOnce('COMMIT', 'ROLLBACK', 'ROLLBACK', 'ROLLBACK');
    await expect(db.transaction((tx) => add(tx, 'undone'))).rejects.toThrow('COMMIT');
    await expect(add(db, 'refused')).rejects.toThrow('ROLLBACK');
    await expect(db.transaction((tx) => add(tx, 'refused'))).rejects.toThrow('ROLLBACK');
    await add(db, 'kept');
    expect(await names()).toEqual(['kept']);
  });

  it('works after one that SQLite rolled back by itself', async () => {
    await expect(db.transaction(async (tx) => {
      await add(tx, 'undone');
      await tx.run('ROLLBACK');
      throw new Error('disk full');
    })).rejects.toThrow('disk full');
    await add(db, 'kept');
    expect(await names()).toEqual(['kept']);
  });

  it('waits for calls still on their way before it rolls back', async () => {
    const run = raw.run;
    raw.run = async (sql, params) => {
      if (sql.startsWith('INSERT')) await new Promise((resolve) => setTimeout(resolve, 20));
      return run(sql, params);
    };
    let late: Promise<void> | undefined;
    await expect(db.transaction(async (tx) => {
      late = add(tx, 'a');
      throw new Error('stop');
    })).rejects.toThrow('stop');
    await late;
    expect(await names()).toEqual([]);
  });

  it('refuses calls once it has ended', async () => {
    let ended: Db | undefined;
    await db.transaction(async (tx) => { ended = tx; });
    await expect(add(ended!, 'a')).rejects.toThrow('has ended');
    await expect(ended!.all('SELECT 1')).rejects.toThrow('has ended');
    await expect(ended!.transaction(async () => {})).rejects.toThrow('has ended');
    expect(await names()).toEqual([]);
  });
});

it('makes one machine for two logSet calls at once on a new machine', async () => {
  await migrate(db);
  let ids = 0;
  const store = createStore(db, { now: () => 1000, newId: () => `id-${++ids}` });
  await store.put('gyms', { id: 'gymA', name: 'Gym A' });
  await store.put('exercises', { id: 'legPress', name: 'Leg press', kind: 'machine' });
  await store.put('workouts', { id: 'w', gym_id: 'gymA', date: '2026-03-01', started_at: 1000 });
  const log = () => store.logSet({
    workoutId: 'w', exerciseId: 'legPress', machineId: null, weight: 100, unit: 'lb', reps: 10, seconds: null,
    suggestedReps: null,
  });
  await Promise.all([log(), log()]);
  expect(await db.all('SELECT id FROM machines')).toHaveLength(1);
  const sets = await db.all<{ position: number }>('SELECT position FROM sets ORDER BY position');
  expect(sets.map(({ position }) => position)).toEqual([0, 1]);
});

describe('the database for tests', () => {
  it('refuses the outer database inside a transaction, which would wait for ever', async () => {
    const outer = openNodeDb();
    for (const call of [
      (): Promise<unknown> => outer.run('SELECT 1'), () => outer.all('SELECT 1'), () => outer.transaction(async () => {}),
    ]) {
      await expect(outer.transaction(() => call())).rejects.toThrow('Use tx');
    }
    await outer.run('SELECT 1');
  });
});
