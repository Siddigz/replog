// The steps that put the online copy at Cloudflare. They ask once before they make anything there, and can be run again:
// what is there already stays. backup.ts gives them the real Wrangler, which is Cloudflare's command-line tool.

export interface Answer { ok: boolean; text: string }

export interface Tools {
  say(text: string): void;
  /** What was typed, or null when the owner stops the script. */
  ask(question: string): Promise<string | null>;
  /** Runs Wrangler and gives what it says. `input` is what it reads. */
  read(args: string[], input?: string): Promise<Answer>;
  /** Wrangler's own sign-in, in the browser. */
  login(): Promise<void>;
  /** Puts it online, with the questions that Wrangler has itself. Gives where it then is. */
  deploy(): Promise<{ ok: boolean; targets: string[] }>;
  /** What is done by now, to be told if the script is stopped. */
  finished(what: string): void;
  /** The account that all later commands are for. */
  useAccount(id: string): void;
  /** Asks the online copy without a key, and gives its status and what it says is wrong. Null without an answer. */
  knock(address: string): Promise<{ status: number; error: unknown } | null>;
  wait(ms: number): Promise<void>;
}

const NAME = 'replog';
const SECRET = 'KEY_HASH';
const TRIES = 10;
const AGAIN = 'You can run this again: what is done already stays.';

/** The fingerprint that the phone sends, or what is wrong with this. */
export function readFingerprint(text: string): { fingerprint: string } | { problem: string } {
  const plain = text.replace(/\s/g, '').toLowerCase();
  if (/^[0-9a-f]{64}$/.test(plain)) return { fingerprint: plain };
  if (plain.startsWith('replog-')) return { problem: 'That is the key itself, which stays on the phone. Paste the fingerprint.' };
  return { problem: 'That is not the fingerprint. It is one line of 64 letters and numbers.' };
}

/** Wrangler can write one there, and the file is public. It would also choose the database, in place of its name. */
export const setsDatabaseId = (settings: string): boolean => settings.includes('"database_id"');

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
const listOf = <T>(value: unknown): T[] => (Array.isArray(value) ? value as T[] : []);
const hasName = (list: unknown, name: string): boolean => listOf<{ name: string }>(list).some((one) => one.name === name);

/** Gives whether the online copy is ready. */
export async function putOnline(tools: Tools): Promise<boolean> {
  const { say, ask, read, finished } = tools;
  const stop = (why: string, answer?: Answer): false => {
    if (answer?.text.trim()) say(answer.text.trim());
    say(`\n${why}`);
    return false;
  };

  const readAccounts = async () => {
    const answer = await read(['whoami', '--json']);
    const user = parsed(answer.text) as { loggedIn?: boolean; accounts?: { id: string; name: string }[] } | null;
    return { answer, isOut: /"loggedIn":\s*false/.test(answer.text), accounts: answer.ok && user?.loggedIn ? listOf<{ id: string; name: string }>(user.accounts) : null };
  };
  let who = await readAccounts();
  if (who.isOut) {
    say('You are not signed in to Cloudflare yet. Your browser opens now: sign in there, or make a free account, and allow Wrangler.\nWrangler is Cloudflare’s own tool. Never type a password into this window.\n');
    await tools.login();
    who = await readAccounts();
    if (who.isOut) return stop('You are not signed in to Cloudflare. Run this again to try once more.');
  }
  if (!who.accounts) return stop('Cloudflare could not be asked. Try again later.', who.answer);
  let account = who.accounts[0];
  if (!account) return stop('This sign-in has no account at Cloudflare.');
  if (who.accounts.length > 1) {
    say('You have more than one account at Cloudflare:');
    who.accounts.forEach(({ name }, i) => say(`  ${i + 1}. ${name}`));
    for (;;) {
      const typed = await ask('Which one? Type its number: ');
      if (typed === null) return false;
      const chosen = who.accounts[Number(typed) - 1];
      if (chosen) {
        account = chosen;
        break;
      }
    }
  }
  tools.useAccount(account.id);

  const databases = await read(['d1', 'list', '--json']);
  const held = parsed(databases.text);
  if (!databases.ok || !Array.isArray(held)) return stop('Your databases at Cloudflare could not be read. Nothing was made.', databases);
  const hasDatabase = hasName(held, NAME);
  const secrets = await read(['secret', 'list']);
  const hasWorker = secrets.ok;
  if (!hasWorker && !/Worker "[^"]*"[^\n]* not found/.test(secrets.text)) return stop('Your Workers at Cloudflare could not be read. Nothing was made.', secrets);
  const hasKey = hasWorker && hasName(parsed(secrets.text), SECRET);

  say(`\nThis goes to the Cloudflare account “${account.name}”:`);
  say('  - a database for your workouts, and its tables');
  say('  - the online copy itself, a small program that only answers to your key');
  if (hasDatabase) say(`A database named ${NAME} is there already. It is used, and what is in it stays.`);
  if (hasWorker) say('Your online copy is there already and gets the newest version. If you never ran this before, answer n.');
  for (;;) {
    const typed = await ask('\nGo on? (y/n) ');
    if (typed === null) return false;
    const answer = typed.trim().toLowerCase();
    if (['n', 'no'].includes(answer)) return stop('Nothing was made.');
    if (['y', 'yes'].includes(answer)) break;
    say('Type y for yes or n for no, then press Enter.');
  }

  if (!hasDatabase) {
    const made = await read(['d1', 'create', NAME, '--update-config=false']);
    if (!made.ok) return stop(`The database was not made. ${AGAIN}`, made);
    finished('the database');
    say('The database is made.');
  }
  const migrations = await read(['d1', 'migrations', 'list', NAME, '--remote']);
  if (!migrations.ok) return stop(`The tables could not be read. ${AGAIN}`, migrations);
  if (!/No migrations to apply/.test(migrations.text)) {
    const applied = await read(['d1', 'migrations', 'apply', NAME, '--remote', '--force']);
    if (!applied.ok) return stop(`The tables were not made. ${AGAIN}`, applied);
    finished('its tables');
    say('Its tables are made.');
  }

  say('\nThe online copy comes next. The first time, Cloudflare may ask for a name for your address: type any short name. Answer yes to its other questions.\n');
  const deployed = await tools.deploy();
  if (!deployed.ok) return stop(`The online copy is not online. If you said no to a question of Cloudflare, that is why. ${AGAIN}`);
  finished('the online copy');
  const url = deployed.targets.find((target) => target.startsWith('https://'));
  if (!url) return stop(`Cloudflare did not say at which address it is. ${AGAIN}`);

  if (hasKey) say('\nNow the fingerprint of your phone. If this is the same phone as before, just press Enter.');
  say(hasKey ? 'If it is another phone, or has a new key: in RepLog, open Settings, Online backup and press “Share”. Send the fingerprint to this Mac, for example by email. It is no secret.'
    : '\nNow the phone. In RepLog, open Settings, Online backup and press “Share”. Send the fingerprint to this Mac, for example by email. It is no secret.');
  if (hasKey) say('If you paste a new one, only the phone it is from can go on. Other phones then need its key.');
  for (;;) {
    const typed = await ask(hasKey ? '\nPaste it here and press Enter, or only press Enter to keep the old one: ' : '\nPaste it here and press Enter: ');
    if (typed === null) return false;
    if (!typed.trim() && hasKey) break;
    const given = readFingerprint(typed);
    if ('problem' in given) {
      say(given.problem);
      continue;
    }
    const put = await read(['secret', 'put', SECRET], given.fingerprint);
    if (!put.ok) return stop(`Cloudflare did not take the fingerprint. ${AGAIN}`, put);
    finished('the fingerprint');
    break;
  }

  say('\nThe fingerprint is there. Now checking that your online copy answers. This can take two minutes.');
  // A new address, and a new fingerprint, can take a moment.
  let isReady = false;
  for (let i = 0; i < TRIES && !isReady; i++) {
    if (i > 0) await tools.wait(3000);
    const answer = await tools.knock(url);
    isReady = answer?.status === 401 && answer.error === 'key';
  }
  say(isReady
    ? '\nYour online copy is ready.'
    : '\nEverything is made, but your online copy does not answer yet. A new address can take some minutes. If the phone still says so later, run this again.');
  say(`On the phone, type this address${hasKey ? ', if it is not there yet' : ''}, and press “Check and turn on”:\n\n  ${url.replace(/^https:\/\//, '')}\n`);
  return isReady;
}
