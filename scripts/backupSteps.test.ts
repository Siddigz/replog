import { describe, expect, it } from 'vitest';
import { putOnline, readFingerprint, setsDatabaseId } from './backupSteps';
import type { Answer, Tools } from './backupSteps';

const FINGERPRINT = 'a1'.repeat(32);
const HOST = 'replog.someone.workers.dev';
const good = (value: unknown): Answer => ({ ok: true, text: typeof value === 'string' ? value : JSON.stringify(value) });
const ALL = ['d1 create replog --update-config=false', 'd1 migrations apply replog --remote --force', 'deploy', 'secret put KEY_HASH'];

/** A Cloudflare account that is not there. `typed` are the answers of the owner, in order. A null ends the script, as Ctrl+C does. */
function account(typed: (string | null)[], given: {
  signsIn?: boolean; isSignedIn?: boolean; accounts?: { id: string; name: string }[];
  hasDatabase?: boolean; hasTables?: boolean; hasStore?: boolean; hasKey?: boolean; fails?: string;
} = {}) {
  const has = {
    login: given.isSignedIn ?? true, database: given.hasDatabase ?? false, tables: given.hasTables ?? false,
    store: given.hasStore ?? false, key: given.hasKey ? 'old' : null as string | null,
  };
  const done: string[] = [];
  const said: string[] = [];
  const asked: string[] = [];
  const steps: string[] = [];
  let used = '';
  const answers: Record<string, (input?: string) => Answer> = {
    'whoami --json': () => (has.login
      ? good({ loggedIn: true, email: 'someone@example.com', accounts: given.accounts ?? [{ id: 'one', name: 'Home' }] })
      : { ok: false, text: '{"loggedIn":false}\n' }),
    'd1 list --json': () => good([{ name: 'other' }, ...(has.database ? [{ name: 'replog' }] : [])]),
    'd1 create replog --update-config=false': () => { has.database = true; return good('made'); },
    'd1 migrations list replog --remote': () => good(has.tables ? '✅ No migrations to apply!' : 'Migrations to be applied:'),
    'd1 migrations apply replog --remote --force': () => { has.tables = true; return good('applied'); },
    'secret list': () => (has.store
      ? good(has.key ? [{ name: 'KEY_HASH', type: 'secret_text' }] : [])
      : { ok: false, text: '✘ [ERROR] Worker "replog" not found.\n\nIf this is a new Worker, run `wrangler deploy` first to create it.' }),
    'secret put KEY_HASH': (input) => { has.key = input!; return good('put'); },
  };
  const tools: Tools = {
    say: (text) => { said.push(text); },
    ask: async (question) => {
      asked.push(question);
      said.push(question);
      const answer = typed.shift();
      if (answer === undefined) throw new Error(`Not expected: ${question}`);
      return answer;
    },
    read: async (args, input) => {
      const command = args.join(' ');
      if (!/list|whoami/.test(command)) done.push(command);
      return given.fails === command ? { ok: false, text: 'it went wrong' } : answers[command](input);
    },
    login: async () => { done.push('login'); has.login = given.signsIn ?? true; },
    deploy: async () => {
      done.push('deploy');
      if (given.fails === 'deploy') return { ok: false, targets: [] };
      has.store = true;
      return { ok: true, targets: ['schedule: 0 9 * * MON', `https://${HOST}`] };
    },
    finished: (what) => { steps.push(what); },
    useAccount: (id) => { used = id; },
    knock: async () => (has.store ? (has.key ? { status: 401, error: 'key' } : { status: 503, error: 'not set up' }) : null),
    wait: async () => {},
  };
  return { tools, has, done, asked, steps, all: () => said.join('\n'), used: () => used };
}

describe('putting the online copy at Cloudflare', () => {
  it('asks once, which names all that is made and the account, and ends with the address as it is typed', async () => {
    const run = account(['y', FINGERPRINT]);
    expect(await putOnline(run.tools)).toBe(true);
    expect(run.done).toEqual(ALL);
    expect(run.has.key).toBe(FINGERPRINT);
    expect(run.all()).toContain('The fingerprint is there. Now checking');
    const before = run.all().slice(0, run.all().indexOf(run.asked[0]));
    for (const word of ['“Home”', 'database', 'tables', 'online copy']) expect(before).toContain(word);
    expect(before).not.toContain('already');
    expect(run.all()).toContain(`\n  ${HOST}\n`);
    expect(run.all()).not.toContain('https://');
    expect(run.all()).not.toContain('not there yet');
    expect(run.all()).not.toContain('someone@example.com');
    expect(run.used()).toBe('one');
    expect(run.steps).toHaveLength(4);
  });

  it('says before Cloudflare asks for a name what to answer', async () => {
    const run = account(['y', FINGERPRINT]);
    let known = '';
    const { deploy } = run.tools;
    run.tools.deploy = () => { known = run.all(); return deploy(); };
    await putOnline(run.tools);
    expect(known).toContain('any short name');
  });

  it('says what is there already, makes nothing twice, and keeps the key', async () => {
    const run = account(['yes', ''], { hasDatabase: true, hasTables: true, hasStore: true, hasKey: true });
    expect(await putOnline(run.tools)).toBe(true);
    expect(run.done).toEqual(['deploy']);
    expect(run.has.key).toBe('old');
    const before = run.all().slice(0, run.all().indexOf(run.asked[0]));
    expect(before).toContain('A database named replog is there already');
    expect(before).toContain('Your online copy is there already');
    expect(run.all().indexOf('just press Enter')).toBeLessThan(run.all().indexOf('open Settings, Online backup'));
    expect(run.all()).toContain('if it is not there yet');
  });

  it('gives a new key in place of the old one', async () => {
    const run = account(['y', FINGERPRINT], { hasDatabase: true, hasTables: true, hasStore: true, hasKey: true });
    expect(await putOnline(run.tools)).toBe(true);
    expect(run.has.key).toBe(FINGERPRINT);
  });

  it('makes nothing after a no, and asks again after anything else', async () => {
    const run = account(['', 'maybe', 'nope', ' No ']);
    expect(await putOnline(run.tools)).toBe(false);
    expect(run.asked).toHaveLength(4);
    expect(run.done).toEqual([]);
    expect(run.all()).toContain('Nothing was made');
  });

  it.each([[[null]], [['y', null]], [['y', 'something', null]]])('ends when it is stopped at a question: %j', async (typed) => {
    expect(await putOnline(account(typed).tools)).toBe(false);
  });

  it('signs in when that is missing, and says that this is in the browser', async () => {
    const run = account(['y', FINGERPRINT], { isSignedIn: false });
    expect(await putOnline(run.tools)).toBe(true);
    expect(run.done).toEqual(['login', ...ALL]);
    expect(run.all()).toContain('browser');
  });

  it('stops when that did not work', async () => {
    const run = account([], { isSignedIn: false, signsIn: false });
    expect(await putOnline(run.tools)).toBe(false);
    expect(run.done).toEqual(['login']);
    expect(run.all()).toContain('not signed in');
  });

  it('asks which account when there are more, until it is one of them', async () => {
    const run = account(['3', '', '2', 'n'], { accounts: [{ id: 'one', name: 'Home' }, { id: 'two', name: 'Work' }] });
    await putOnline(run.tools);
    expect(run.used()).toBe('two');
    expect(run.all()).toContain('“Work”');
    expect(run.all()).not.toContain('“Home”');
  });

  it.each(['whoami --json', 'd1 list --json', ...ALL.slice(0, 1), 'd1 migrations list replog --remote', ...ALL.slice(1)])('stops when this fails: %s', async (fails) => {
    const run = account(['y', FINGERPRINT], { fails });
    expect(await putOnline(run.tools)).toBe(false);
    expect(run.all()).not.toContain(HOST);
  });

  it('tells after a failed start online that a no to Cloudflare can be why', async () => {
    const run = account(['y'], { fails: 'deploy' });
    await putOnline(run.tools);
    expect(run.all()).toContain('said no');
  });

  it('asks again when the key itself is pasted, and never sends or shows it', async () => {
    const run = account(['y', `replog-${'b2'.repeat(32)}`, 'something', '', FINGERPRINT]);
    expect(await putOnline(run.tools)).toBe(true);
    expect(run.has.key).toBe(FINGERPRINT);
    expect(run.all()).toContain('That is the key itself');
    expect(run.all()).not.toContain('b2b2');
  });
});

it('reads a fingerprint as it was copied', () => {
  expect(readFingerprint(` ${FINGERPRINT.toUpperCase()}\n`)).toEqual({ fingerprint: FINGERPRINT });
  expect(readFingerprint(FINGERPRINT.slice(1))).toHaveProperty('problem');
});

it('knows when the settings of the Worker hold the id of a database', () => {
  expect(setsDatabaseId('{ "d1_databases": [{ "binding": "DB", "database_id": "1234" }] }')).toBe(true);
  expect(setsDatabaseId('{ "d1_databases": [{ "binding": "DB" }] }')).toBe(false);
});
