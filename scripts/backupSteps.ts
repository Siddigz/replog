// The steps that put the online store on Cloudflare. They ask before each thing they make there, and can be run again:
// what is there already stays. backup.ts gives them the real Wrangler, which is Cloudflare's command-line tool.

export interface Answer { ok: boolean; text: string }

export interface Tools {
  say(text: string): void;
  ask(question: string): Promise<string>;
  /** Runs Wrangler and gives what it says. `input` is what it reads. */
  read(args: string[], input?: string): Promise<Answer>;
  /** Puts the store online, with the questions that Wrangler has itself. Gives where the store then is. */
  deploy(): Promise<{ ok: boolean; targets: string[] }>;
  /** The account that all later commands are for. */
  useAccount(id: string): void;
  /** Asks the store without a key, and gives its status and what it says is wrong. Null without an answer. */
  knock(address: string): Promise<{ status: number; error: unknown } | null>;
  wait(ms: number): Promise<void>;
}

const NAME = 'replog';
const SECRET = 'KEY_HASH';
const TRIES = 10;

/** The fingerprint that the phone shows, or what is wrong with this. */
export function readFingerprint(text: string): { fingerprint: string } | { problem: string } {
  const plain = text.replace(/\s/g, '').toLowerCase();
  if (/^[0-9a-f]{64}$/.test(plain)) return { fingerprint: plain };
  if (plain.startsWith('replog-')) return { problem: 'That is the key itself, which stays on the phone. Paste the fingerprint.' };
  return { problem: 'That is no fingerprint. It has 64 letters and numbers.' };
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
const listOf = <T>(value: unknown): T[] => (Array.isArray(value) ? value as T[] : []);

/** Gives whether the store is online with a key. */
export async function putOnline(tools: Tools): Promise<boolean> {
  const { say, ask, read } = tools;
  const agrees = async (question: string) => /^y(es)?$/i.test((await ask(`${question} (y/n) `)).trim());
  const stop = (why: string, answer?: Answer): false => {
    if (answer?.text.trim()) say(answer.text.trim());
    say(`\n${why}`);
    return false;
  };
  const again = 'You can run this again: what is done already stays.';
  const declined = () => stop(`Stopped, as you said. ${again}`);

  const who = await read(['whoami', '--json']);
  const user = parsed(who.text) as { loggedIn?: boolean; accounts?: { id: string; name: string }[] } | null;
  if (!who.ok || !user?.loggedIn) {
    return /"loggedIn":\s*false/.test(who.text)
      ? stop('You are not signed in to Cloudflare. Run this first, then start again:\n\n  npx wrangler login')
      : stop('Cloudflare could not be asked. Try again later.', who);
  }
  const accounts = listOf<{ id: string; name: string }>(user.accounts);
  let account = accounts[0];
  if (!account) return stop('This sign-in has no account at Cloudflare.');
  if (accounts.length > 1) {
    accounts.forEach(({ name }, i) => say(`${i + 1}. ${name}`));
    const chosen = accounts[Number(await ask('Which account? Its number: ')) - 1];
    if (!chosen) return stop(`There is no account with that number. ${again}`);
    account = chosen;
  }
  tools.useAccount(account.id);

  const databases = await read(['d1', 'list', '--json']);
  const held = parsed(databases.text);
  if (!databases.ok || !Array.isArray(held)) return stop(`The databases could not be read. ${again}`, databases);
  if (listOf<{ name: string }>(held).some(({ name }) => name === NAME)) {
    say('The database is there.');
  } else {
    if (!await agrees(`Make the database "${NAME}" in your Cloudflare account?`)) return declined();
    const made = await read(['d1', 'create', NAME, '--update-config=false']);
    if (!made.ok) return stop(`The database was not made. ${again}`, made);
    say('The database is made.');
  }

  const migrations = await read(['d1', 'migrations', 'list', NAME, '--remote']);
  if (!migrations.ok) return stop(`The tables could not be read. ${again}`, migrations);
  if (/No migrations to apply/.test(migrations.text)) {
    say('Its tables are there.');
  } else {
    if (!await agrees('Make or change its tables?')) return declined();
    const applied = await read(['d1', 'migrations', 'apply', NAME, '--remote', '--force']);
    if (!applied.ok) return stop(`The tables were not made. ${again}`, applied);
    say('Its tables are made.');
  }

  say('\nThe store itself comes next. It refuses everyone who does not have your key.');
  if (!await agrees('Put it online, or the newest version of it?')) return declined();
  const deployed = await tools.deploy();
  if (!deployed.ok) return stop(`The store was not put online. ${again}`);
  const address = deployed.targets.find((target) => target.startsWith('https://'));
  if (!address) return stop(`Wrangler did not say where the store is. ${again}`);

  const secrets = await read(['secret', 'list']);
  const names = parsed(secrets.text);
  if (!secrets.ok || !Array.isArray(names)) return stop(`It could not be read whether the store has a key. ${again}`, secrets);
  const hasKey = listOf<{ name: string }>(names).some(({ name }) => name === SECRET);
  say('\nOn the phone: Settings, Online backup. It shows a fingerprint, which is no secret.');
  if (hasKey) say('The store has one already. A new one takes its place, and then only the new key works.');
  for (;;) {
    const typed = (await ask(hasKey ? 'Paste it here, or only press Enter to keep the old one: ' : 'Paste it here: ')).trim();
    if (!typed) {
      if (hasKey) break;
      return stop(`Without a fingerprint the store refuses everyone. ${again}`);
    }
    const given = readFingerprint(typed);
    if ('problem' in given) {
      say(given.problem);
      continue;
    }
    const put = await read(['secret', 'put', SECRET], given.fingerprint);
    if (!put.ok) return stop(`The store did not take the fingerprint. ${again}`, put);
    say('The store has the fingerprint.');
    break;
  }

  // A new address, and a new fingerprint, can take a moment.
  let isReady = false;
  for (let i = 0; i < TRIES && !isReady; i++) {
    if (i > 0) await tools.wait(3000);
    const answer = await tools.knock(address);
    isReady = answer?.status === 401 && answer.error === 'key';
  }
  say(isReady
    ? '\nThe store is online, and refuses whoever has no key.'
    : '\nThe store does not answer as it should yet. A new address can take some minutes. If the phone still says so later, run this again.');
  say(`Now enter this address on the phone and press "Check and turn on":\n\n  ${address}\n\nDo not put the address in this repository, which is public.`);
  return isReady;
}
