import { describe, expect, it } from 'vitest';
import { putOnline, readFingerprint } from './backupSteps';
import type { Answer, Tools } from './backupSteps';

const FINGERPRINT = 'a1'.repeat(32);
const ADDRESS = 'https://replog.someone.workers.dev';
const good = (value: unknown): Answer => ({ ok: true, text: typeof value === 'string' ? value : JSON.stringify(value) });

/** A Cloudflare account that is not there. `typed` are the answers of the owner, in order. */
function account(typed: string[], given: {
  signedIn?: boolean; accounts?: { id: string; name: string }[]; hasDatabase?: boolean; hasTables?: boolean; hasKey?: boolean; fails?: string;
} = {}) {
  const has = { database: given.hasDatabase ?? false, tables: given.hasTables ?? false, key: given.hasKey ? 'old' : null as string | null, online: false };
  const done: string[] = [];
  const said: string[] = [];
  const asked: string[] = [];
  let used = '';
  const answers: Record<string, (input?: string) => Answer> = {
    'whoami --json': () => (given.signedIn === false
      ? { ok: false, text: '{"loggedIn":false}\n' }
      : good({ loggedIn: true, email: 'someone@example.com', accounts: given.accounts ?? [{ id: 'one', name: 'One' }] })),
    'd1 list --json': () => good([{ name: 'other' }, ...(has.database ? [{ name: 'replog' }] : [])]),
    'd1 create replog --update-config=false': () => { has.database = true; return good('made'); },
    'd1 migrations list replog --remote': () => good(has.tables ? '✅ No migrations to apply!' : 'Migrations to be applied:'),
    'd1 migrations apply replog --remote --force': () => { has.tables = true; return good('applied'); },
    'secret list': () => good(has.key ? [{ name: 'KEY_HASH', type: 'secret_text' }] : []),
    'secret put KEY_HASH': (input) => { has.key = input!; return good('put'); },
  };
  const tools: Tools = {
    say: (text) => { said.push(text); },
    ask: async (question) => {
      asked.push(question);
      const answer = typed.shift();
      if (answer === undefined) throw new Error(`Not expected: ${question}`);
      return answer;
    },
    read: async (args, input) => {
      const command = args.join(' ');
      if (!/list|whoami/.test(command)) done.push(command);
      return given.fails === command ? { ok: false, text: 'it went wrong' } : answers[command](input);
    },
    deploy: async () => {
      done.push('deploy');
      has.online = given.fails !== 'deploy';
      return { ok: has.online, targets: ['schedule: 0 9 * * MON', ADDRESS] };
    },
    useAccount: (id) => { used = id; },
    knock: async () => (has.online ? (has.key ? { status: 401, error: 'key' } : { status: 503, error: 'not set up' }) : null),
    wait: async () => {},
  };
  return { tools, has, done, asked, all: () => said.join('\n'), used: () => used };
}

describe('putting the store online', () => {
  it('makes everything the first time, asking before each, and ends with the address', async () => {
    const it = account(['y', 'yes', 'Y', FINGERPRINT]);
    expect(await putOnline(it.tools)).toBe(true);
    expect(it.done).toEqual([
      'd1 create replog --update-config=false', 'd1 migrations apply replog --remote --force', 'deploy', 'secret put KEY_HASH',
    ]);
    expect(it.has.key).toBe(FINGERPRINT);
    expect(it.all()).toContain(ADDRESS);
    expect(it.all()).not.toContain('someone@example.com');
    expect(it.used()).toBe('one');
  });

  it('makes nothing twice when it is run again, and keeps the key', async () => {
    const it = account(['y', ''], { hasDatabase: true, hasTables: true, hasKey: true });
    expect(await putOnline(it.tools)).toBe(true);
    expect(it.done).toEqual(['deploy']);
    expect(it.has.key).toBe('old');
  });

  it('gives a new key in place of the old one', async () => {
    const it = account(['y', FINGERPRINT], { hasDatabase: true, hasTables: true, hasKey: true });
    expect(await putOnline(it.tools)).toBe(true);
    expect(it.has.key).toBe(FINGERPRINT);
  });

  it.each([
    ['the database', ['n'], []],
    ['the tables', ['y', ''], ['d1 create replog --update-config=false']],
    ['the store', ['y', 'y', 'no'], ['d1 create replog --update-config=false', 'd1 migrations apply replog --remote --force']],
  ])('stops without a yes for %s', async (_, typed, done) => {
    const it = account(typed);
    expect(await putOnline(it.tools)).toBe(false);
    expect(it.done).toEqual(done);
    expect(it.all()).toContain('Stopped');
  });

  it('says how to sign in, and does nothing', async () => {
    const it = account([], { signedIn: false });
    expect(await putOnline(it.tools)).toBe(false);
    expect(it.all()).toContain('npx wrangler login');
    expect(it.done).toEqual([]);
  });

  it('asks which account when there are more', async () => {
    const accounts = [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }];
    const it = account(['2', 'n'], { accounts });
    await putOnline(it.tools);
    expect(it.used()).toBe('two');
    const wrong = account(['3'], { accounts });
    expect(await putOnline(wrong.tools)).toBe(false);
    expect(wrong.used()).toBe('');
  });

  it.each(['whoami --json', 'd1 list --json', 'd1 create replog --update-config=false', 'd1 migrations list replog --remote',
    'd1 migrations apply replog --remote --force', 'deploy', 'secret list', 'secret put KEY_HASH'])('stops when this fails: %s', async (fails) => {
    const it = account(['y', 'y', 'y', FINGERPRINT], { fails });
    expect(await putOnline(it.tools)).toBe(false);
    expect(it.all()).not.toContain('Now enter this address');
  });

  it('asks again when the key itself is pasted, and never sends or shows it', async () => {
    const key = `replog-${'b2'.repeat(32)}`;
    const it = account(['y', 'y', 'y', key, 'something', FINGERPRINT]);
    expect(await putOnline(it.tools)).toBe(true);
    expect(it.has.key).toBe(FINGERPRINT);
    expect(it.all()).toContain('That is the key itself');
    expect(it.all()).not.toContain('b2b2');
  });

  it('stops without a fingerprint when the store has none', async () => {
    const it = account(['y', 'y', 'y', '']);
    expect(await putOnline(it.tools)).toBe(false);
    expect(it.has.key).toBeNull();
  });
});

it('reads a fingerprint as it was copied', () => {
  expect(readFingerprint(` ${FINGERPRINT.toUpperCase()}\n`)).toEqual({ fingerprint: FINGERPRINT });
  expect(readFingerprint(FINGERPRINT.slice(1))).toHaveProperty('problem');
});
