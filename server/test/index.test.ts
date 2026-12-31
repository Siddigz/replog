import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_DATA, PAGE } from '../src/shared';
import type { Change, CopyInfo, CopyReply, SyncReply } from '../src/shared';
import { change, hashOf, KEY, startServer } from './server';
import type { Server } from './server';

let server: Server;
beforeEach(async () => { server = await startServer(); });
afterEach(() => server.stop());

const gym = (id: string, at: number, name = 'Gym'): Change => change('gyms', id, at, { name, lat: null, lon: null });
const gyms = (count: number, at = 1): Change[] =>
  Array.from({ length: count }, (_, i) => gym(`g${String(i).padStart(5, '0')}`, at));

/** Everything held, as a new device would get it. */
async function everything(schema = 1): Promise<Change[]> {
  const all: Change[] = [];
  let reply: SyncReply;
  let since = 0;
  do {
    reply = await server.sync([], { since, schema });
    all.push(...reply.changes);
    since = reply.next;
  } while (reply.more);
  return all;
}

async function held(): Promise<unknown> {
  const tables = ['store', 'rows', 'copies', 'copy_rows'];
  return Promise.all(tables.map(async (table) => (await server.db.prepare(`SELECT * FROM ${table}`).all()).results));
}

describe('the key', () => {
  it.each([
    ['none', {}, 401],
    ['a wrong one', { authorization: 'Bearer wrong' }, 401],
    ['an empty one', { authorization: 'Bearer ' }, 401],
    ['the hash itself', { authorization: `Bearer ${hashOf(KEY)}` }, 401],
    ['the right one, sent another way', { authorization: `Basic ${KEY}` }, 401],
  ])('refuses %s, with no other detail', async (_, headers, status) => {
    const before = await held();
    for (const path of ['/api/sync', '/api/copies', '/api/copies/1', '/api/other']) {
      const response = await server.request(path, {
        method: path === '/api/sync' ? 'POST' : 'GET', headers: { authorization: '', ...headers },
        ...(path === '/api/sync' && { body: JSON.stringify({ schema: 1, store: null, since: 0, changes: gyms(1) }) }),
      });
      expect(response.status).toBe(status);
      expect(await response.text()).toBe('{"error":"key"}');
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    expect(await held()).toEqual(before);
  });

  it.each([['missing', null], ['empty', ''], ['not a hash', KEY]])('stays closed when KEY_HASH is %s', async (_, hash) => {
    const closed = await startServer(hash);
    try {
      expect((await closed.request('/api/copies')).status).toBe(503);
      expect((await closed.request('/api/copies', { headers: { authorization: 'Bearer ' } })).status).toBe(503);
    } finally {
      await closed.stop();
    }
  });
});

describe('sending and receiving', () => {
  it('gives an empty store an id that stays the same', async () => {
    const reply = await server.sync([]);
    expect(reply).toEqual({ store: expect.stringMatching(/^[0-9a-f]{32}$/), next: 0, changes: [], more: false });
    expect((await server.sync([])).store).toBe(reply.store);
  });

  it('gives back what was sent, in the order it was numbered', async () => {
    const first = [gym('b', 5), gym('a', 9)];
    const { store, next } = await server.sync(first);
    expect(next).toBe(2);
    const settings = change('settings', 'goal', 7, { value: '3', deleted: 1 });
    expect(await server.sync([settings], { store, since: next })).toEqual({ store, next: 3, changes: [settings], more: false });
    expect(await everything()).toEqual([...first, settings]);
  });

  it('keeps rows with the same id in two tables apart', async () => {
    const both = [gym('x', 1), change('settings', 'x', 1, { value: '1' })];
    await server.sync(both);
    expect(await everything()).toEqual(both);
  });

  it('takes every kind of letter in names and ids', async () => {
    const odd = [gym('é|\u{1f600}', 1, 'a "quote", a \\, a new\nline, \u007f, \u0000 and \u2028')];
    await server.sync(odd);
    expect(await everything()).toEqual(odd);
  });

  it('numbers the same upload once', async () => {
    const sent = gyms(3);
    const first = await server.sync(sent);
    const before = await held();
    expect(await server.sync(sent)).toEqual(first);
    expect(await server.sync(sent, { since: first.next })).toEqual({ ...first, changes: [] });
    expect(await held()).toEqual(before);
  });

  it('gives a newer version a new number, and an older one none', async () => {
    await server.sync([gym('a', 5), gym('b', 5)]);
    expect((await server.sync([gym('a', 4, 'Old')])).next).toBe(2);
    const newer = gym('a', 6, 'New');
    expect(await server.sync([newer, gym('b', 4, 'Old'), gym('c', 1)], { since: 2 }))
      .toMatchObject({ next: 4, changes: [newer, gym('c', 1)] });
    expect(await everything()).toEqual([gym('b', 5), newer, gym('c', 1)]);
  });

  it.each([
    ['plain', 'Alpha', 'Beta'],
    ['accented', 'Zoo', 'École'],
    // UTF-8 and UTF-16 order these two differently.
    ['emoji', '\uff5e', '\u{1f600}'],
  ])('picks the same winner of a tie in both orders: %s', async (_, one, two) => {
    const versions = [gym('a', 5, one), gym('a', 5, two)];
    const winner = versions[0].data > versions[1].data ? versions[0] : versions[1];
    await server.sync([versions[0]]);
    await server.sync([versions[1]]);
    expect(await everything()).toEqual([winner]);

    const other = versions.map(({ updated_at }, i) => gym('b', updated_at, [one, two][i]));
    await server.sync([other[1]]);
    await server.sync([other[0]]);
    expect((await everything())[1]).toEqual(other[versions.indexOf(winner)]);
  });

  it('keeps the winner when one upload has a row twice', async () => {
    await server.sync([gym('a', 5), gym('a', 7), gym('a', 6), gym('b', 1)]);
    expect(await everything()).toEqual([gym('a', 7), gym('b', 1)]);
    const { next } = await server.sync([gym('c', 1)]);
    expect((await everything()).at(-1)).toEqual(gym('c', 1));
    expect((await server.sync([], { since: next })).changes).toEqual([]);
  });

  it('gives each of 1,200 rows once, in pages', async () => {
    const all = gyms(1200);
    for (let start = 0; start < all.length; start += PAGE) await server.sync(all.slice(start, start + PAGE));
    const first = await server.sync([]);
    expect([first.changes.length, first.next, first.more]).toEqual([PAGE, PAGE, true]);
    expect(await everything()).toEqual(all);
    const last = await server.sync([], { since: 700 });
    expect([last.changes.length, last.next, last.more]).toEqual([500, 1200, false]);
  });

  it('takes an upload of large rows', async () => {
    const large = Array.from({ length: 30 }, (_, i) => gym(`g${i}`, 1, 'x'.repeat(90_000)));
    await server.sync(large);
    expect(await everything()).toEqual(large);
  });
});

describe('refusing', () => {
  it('refuses a device of another store', async () => {
    const { store } = await server.sync([gym('a', 1)]);
    const before = await held();
    const response = await server.post({ schema: 2, store: 'another', since: 0, changes: [gym('b', 1)] });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'other store', store });
    expect(await held()).toEqual(before);
  });

  it('treats a store that went back in time as another store', async () => {
    const { store, next } = await server.sync([gym('a', 1)]);
    const before = await held();
    const response = await server.post({ schema: 1, store, since: next + 1, changes: [gym('b', 1)] });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'other store', store });
    expect(await held()).toEqual(before);
  });

  it('refuses an app older than the newest one seen', async () => {
    await server.sync([gym('a', 1)]);
    await server.sync([], { schema: 2 });
    const before = await held();
    const response = await server.post({ schema: 1, store: null, since: 0, changes: [gym('b', 1)] });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'old app' });
    expect(await held()).toEqual(before);
    expect((await server.sync([gym('b', 1)], { schema: 2 })).next).toBe(2);
  });

  it('says that it is old itself when a newer app sends a table it does not know, and stores nothing', async () => {
    await server.sync([gym('a', 1)]);
    const before = await held();
    const plans = change('plans', 'p', 1, { name: 'Plan' });
    const response = await server.post({ schema: 2, store: null, since: 0, changes: [gym('b', 1), plans] });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'old store' });
    expect(await held()).toEqual(before);
  });

  it('takes a new column of a newer app without knowing it', async () => {
    const coloured = change('gyms', 'a', 1, { name: 'Gym', lat: null, lon: null, colour: 'red' });
    await server.sync([coloured], { schema: 2 });
    expect(await everything(2)).toEqual([coloured]);
  });

  const good = gym('a', 1);
  const body = { schema: 1, store: null, since: 0, changes: [good] };
  const withChange = (part: object) => ({ ...body, changes: [gym('b', 1), { ...good, ...part }] });
  it.each<[string, unknown]>([
    ['text that is not JSON', '{'],
    ['no body', ''],
    ['null', null],
    ['a list', []],
    ['no schema', { ...body, schema: undefined }],
    ['a schema of 0', { ...body, schema: 0 }],
    ['a store that is not text', { ...body, store: 1 }],
    ['a negative since', { ...body, since: -1 }],
    ['a since that is not whole', { ...body, since: 0.5 }],
    ['changes that are not a list', { ...body, changes: {} }],
    ['over 500 changes', { ...body, changes: gyms(PAGE + 1) }],
    ['a change that is null', { ...body, changes: [null] }],
    ['an unknown table', withChange({ table: 'secrets' })],
    ['a table of the store itself', withChange({ table: 'store' })],
    ['another id', withChange({ id: 'c' })],
    ['an id with half an emoji', { ...body, changes: [gym('a\ud83d', 1)] }],
    ['an empty id', { ...body, changes: [gym('', 1)] }],
    ['another updated_at', withChange({ updated_at: 2 })],
    ['a negative updated_at', { ...body, changes: [gym('a', -1)] }],
    ['an updated_at that is text', withChange({ updated_at: '1' })],
    ['another deleted', withChange({ deleted: 1 })],
    ['a deleted of 2', { ...body, changes: [change('gyms', 'a', 1, { deleted: 2 })] }],
    ['data that is not text', withChange({ data: { id: 'a', updated_at: 1, deleted: 0 } })],
    ['data that is not JSON', withChange({ data: '{' })],
    ['data that is null', withChange({ data: 'null' })],
    ['data with letters that are not escaped', withChange({ data: good.data.replace('Gym', 'É') })],
    ['a row over 100 KB', { ...body, changes: [gym('a', 1, 'x'.repeat(MAX_DATA))] }],
  ])('refuses %s and stores nothing', async (_, sent) => {
    const before = await held();
    const response = await server.post(sent);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'bad request' });
    expect(await held()).toEqual(before);
  });

  it('knows no other address', async () => {
    for (const path of ['/', '/api', '/api/sync', '/api/rows', '/api/copies/x', '/api/copies/1/2']) {
      expect((await server.request(path)).status).toBe(404);
    }
    expect((await server.request('/api/copies', { method: 'DELETE' })).status).toBe(404);
  });

  it('answers a failure of the database without its message', async () => {
    await server.db.exec('DROP TABLE rows');
    const response = await server.post(body);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'server' });
  });

  it('allows no other site and no caching', async () => {
    for (const response of [
      await server.post(body), await server.post('{'), await server.request('/api/copies'), await server.request('/x'),
    ]) {
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
    }
  });
});

describe('uploads at the same time', () => {
  it('stores all of the good ones and nothing of those refused, when one of them is from a newer app', async () => {
    const [good, refused]: [Change[], Change[]] = [[], []];
    for (let schema = 1; schema <= 5; schema++) {
      await Promise.all(Array.from({ length: 12 }, async (_, i) => {
        const changes = gyms(20).map(({ id }) => gym(`${schema}-${i}-${id}`, 1));
        const newer = i === 6;
        const response = await server.post({ schema: newer ? schema + 1 : schema, store: null, since: 0, changes });
        if (newer) expect(response.status).toBe(200);
        if (response.status !== 200) expect(await response.json()).toEqual({ error: 'old app' });
        (response.status === 200 ? good : refused).push(...changes);
      }));
    }
    // Or this would show nothing.
    expect(refused.length).toBeGreaterThan(0);
    expect(good.length).toBeGreaterThan(5 * 20);
    // Paging gives each row once only if no two have the same number.
    const byId = (a: Change, b: Change): number => (a.id < b.id ? -1 : 1);
    const all = await everything(6);
    expect(all.sort(byId)).toEqual(good.sort(byId));
    expect((await server.sync([], { schema: 6, since: all.length })).next).toBe(all.length);
  });
});

describe('the weekly copy', () => {
  const copies = () => server.get<CopyInfo[]>('/api/copies');
  const copy = (id: number, after = '') =>
    server.get<CopyReply>(`/api/copies/${id}${after && `?after=${encodeURIComponent(after)}`}`);

  it('holds the rows as they were', async () => {
    const before = [gym('a', 1), change('sets', 's', 1, { deleted: 1 })];
    await server.sync(before);
    await server.weekly(1000);
    await server.sync([gym('a', 2, 'New'), gym('b', 2)]);
    const [{ id }, ...others] = await copies();
    expect(others).toEqual([]);
    expect(await copies()).toEqual([{ id, taken_at: 1000, rows: 2 }]);
    expect(await copy(id)).toEqual({ changes: before, next: null });
  });

  it('is not made of an empty store, or when nothing changed', async () => {
    await server.weekly(1000);
    expect(await copies()).toEqual([]);
    await server.sync([gym('a', 5)]);
    await server.weekly(2000);
    const before = await held();
    await server.weekly(3000);
    await server.sync([gym('a', 5), gym('a', 4)]);
    await server.weekly(4000);
    expect(await held()).toEqual(before);
    await server.sync([gym('a', 6)]);
    await server.weekly(5000);
    expect((await copies()).map(({ taken_at }) => taken_at)).toEqual([5000, 2000]);
  });

  it('is kept for the newest eight', async () => {
    for (let week = 1; week <= 9; week++) {
      await server.sync([gym(`g${week}`, week)]);
      await server.weekly(week * 1000);
    }
    const list = await copies();
    expect(list.map(({ taken_at, rows }) => [taken_at, rows]))
      .toEqual([9, 8, 7, 6, 5, 4, 3, 2].map((week) => [week * 1000, week]));
    const { results } = await server.db.prepare('SELECT DISTINCT copy_id FROM copy_rows ORDER BY copy_id DESC').all();
    expect(results.map(({ copy_id }) => copy_id)).toEqual(list.map(({ id }) => id));
    expect((await copy(list[7].id)).changes).toEqual([gym('g1', 1), gym('g2', 2)]);
  });

  it('gives each of 1,200 rows once, in pages', async () => {
    // Ids with letters that an address cannot hold as they are.
    const all = gyms(1200).map(({ id }) => gym(`${id}|/&é%`, 1));
    for (let start = 0; start < all.length; start += PAGE) await server.sync(all.slice(start, start + PAGE));
    await server.weekly(1000);
    const [{ id }] = await copies();
    const pages = [await copy(id)];
    while (pages.at(-1)!.next !== null) pages.push(await copy(id, pages.at(-1)!.next!));
    expect(pages.map(({ changes }) => changes.length)).toEqual([500, 500, 200]);
    expect(pages.flatMap(({ changes }) => changes)).toEqual(all);
  });

  it('has nothing under an unknown number, and refuses a bad place to go on from', async () => {
    await server.sync([gym('a', 1)]);
    await server.weekly(1000);
    const [{ id }] = await copies();
    expect((await server.request(`/api/copies/${id + 1}`)).status).toBe(404);
    expect((await server.request(`/api/copies/${id}?after=x`)).status).toBe(400);
  });
});
