// Puts the online copy at Cloudflare, or a newer version of it. Usage: npm run backup.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { putOnline, setsDatabaseId } from './backupSteps.ts';

const root = join(import.meta.dirname, '..');
const server = join(root, 'server');
const wrangler = process.env.WRANGLER ?? join(root, 'node_modules/.bin/wrangler');
if (!existsSync(wrangler)) {
  console.error('The tools of RepLog are not here yet. Type this and press Enter, then run this again:\n\n  npm install\n');
  process.exit(1);
}
const settings = join(server, 'wrangler.jsonc');
const before = readFileSync(settings, 'utf8');
if (setsDatabaseId(before)) {
  console.error('server/wrangler.jsonc holds the id of a database, which does not belong in a public file. Type this and press Enter, then run this again:\n\n  git restore server/wrangler.jsonc\n');
  process.exit(1);
}

const folder = mkdtempSync(join(tmpdir(), 'replog-backup-'));
const output = join(folder, 'output');
// Wrangler can write the id of the database into this file.
process.on('exit', () => {
  if (readFileSync(settings, 'utf8') !== before) writeFileSync(settings, before);
  rmSync(folder, { recursive: true, force: true });
});

const finished: string[] = [];
let isStopped = false;
/** Wrangler, while it runs. */
let running: ChildProcess | null = null;
/** For Ctrl+C, a closed window and the like. */
function stop(): void {
  if (isStopped) return;
  isStopped = true;
  console.log(finished.length > 0
    ? `\n\nStopped. Done so far: ${finished.join(', ')}. You can run this again: that stays.` : '\n\nStopped. You can run this again.');
  const leave = () => process.exit(130);
  if (!running) leave();
  // It would still write the file after that is put back.
  running!.once('close', leave);
  running!.kill();
  setTimeout(leave, 3000);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, stop);

const env: NodeJS.ProcessEnv = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_OUTPUT_FILE_PATH: output, NO_COLOR: '1' };

function read(args: string[], input = ''): Promise<{ ok: boolean; text: string }> {
  return new Promise((resolve) => {
    const child = spawn(wrangler, args, { cwd: server, env, stdio: 'pipe' });
    running = child;
    let said = '';
    let wrong = '';
    child.stdout.on('data', (part) => { said += part; });
    child.stderr.on('data', (part) => { wrong += part; });
    child.on('error', (error) => resolve({ ok: false, text: String(error) }));
    // What it says apart is only of use when it fails. In between it could not be read as JSON.
    child.on('close', () => { running = null; });
    child.on('close', (code) => resolve({ ok: code === 0, text: code === 0 ? said : `${said}\n${wrong}` }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

/** Only open while it asks, since Wrangler asks questions of its own. */
function ask(question: string): Promise<string | null> {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    // Ctrl+C goes to the question while there is one. Ctrl+D, or the end of what is typed, closes it.
    lines.once('SIGINT', stop);
    lines.once('close', stop);
    lines.question(question).then((typed) => {
      lines.off('close', stop);
      lines.close();
      resolve(typed);
    }, stop);
  });
}

/** Runs Wrangler with this window as its own. */
const show = (...args: string[]): Promise<boolean> => new Promise((resolve) => {
  const child = spawn(wrangler, args, { cwd: server, env, stdio: 'inherit' });
  running = child;
  child.on('error', () => resolve(false));
  child.on('close', () => { running = null; });
  child.on('close', (code) => { if (!isStopped) resolve(code === 0); });
});

const isReady = await putOnline({
  ask, read,
  say: (text) => console.log(text),
  login: async () => { await show('login'); },
  finished: (what) => { finished.push(what); },
  useAccount: (id) => { env.CLOUDFLARE_ACCOUNT_ID = id; },
  wait: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
  async deploy() {
    const ok = await show('deploy');
    const lines = existsSync(output) ? readFileSync(output, 'utf8').split('\n').filter(Boolean) : [];
    const entries = lines.map((line) => JSON.parse(line) as { type: string; targets?: string[] });
    return { ok, targets: entries.findLast(({ type }) => type === 'deploy')?.targets ?? [] };
  },
  async knock(address) {
    try {
      const response = await fetch(`${address}/api/copies`, { signal: AbortSignal.timeout(10_000) });
      const body = await response.json().catch(() => null) as { error?: unknown } | null;
      return { status: response.status, error: body?.error };
    } catch {
      return null;
    }
  },
});
process.exit(isReady ? 0 : 1);
