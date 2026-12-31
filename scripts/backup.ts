// Puts the online store on Cloudflare. Usage: npx wrangler login, then npm run backup.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { putOnline } from './backupSteps.ts';

const root = join(import.meta.dirname, '..');
const server = join(root, 'server');
const wrangler = process.env.WRANGLER ?? join(root, 'node_modules/.bin/wrangler');
if (!existsSync(wrangler)) {
  console.error('Wrangler is missing. Run this first: npm install');
  process.exit(1);
}

const folder = mkdtempSync(join(tmpdir(), 'replog-backup-'));
const output = join(folder, 'output');
const settings = join(server, 'wrangler.jsonc');
const before = readFileSync(settings, 'utf8');
// Wrangler can write the id of the database into this file, which is public.
process.on('exit', () => {
  if (readFileSync(settings, 'utf8') !== before) writeFileSync(settings, before);
  rmSync(folder, { recursive: true, force: true });
});
process.on('SIGINT', () => process.exit(130));

const env: NodeJS.ProcessEnv = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_OUTPUT_FILE_PATH: output, NO_COLOR: '1' };

function read(args: string[], input = ''): Promise<{ ok: boolean; text: string }> {
  return new Promise((resolve) => {
    const child = spawn(wrangler, args, { cwd: server, env, stdio: 'pipe' });
    let said = '';
    let wrong = '';
    child.stdout.on('data', (part) => { said += part; });
    child.stderr.on('data', (part) => { wrong += part; });
    child.on('error', (error) => resolve({ ok: false, text: String(error) }));
    // What it says apart is only of use when it fails. In between it could not be read as JSON.
    child.on('close', (code) => resolve({ ok: code === 0, text: code === 0 ? said : `${said}\n${wrong}` }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

/** Only open while it asks, since Wrangler asks questions of its own. */
async function ask(question: string): Promise<string> {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  // Without this, the end of what is typed would leave it waiting.
  const closed = new Promise<string>((resolve) => { lines.once('close', () => resolve('')); });
  try {
    return await Promise.race([lines.question(question), closed]);
  } finally {
    lines.close();
  }
}

const isDone = await putOnline({
  ask, read,
  say: (text) => console.log(text),
  useAccount: (id) => { env.CLOUDFLARE_ACCOUNT_ID = id; },
  wait: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
  deploy: () => new Promise((resolve) => {
    const child = spawn(wrangler, ['deploy'], { cwd: server, env, stdio: 'inherit' });
    child.on('error', () => resolve({ ok: false, targets: [] }));
    child.on('close', (code) => {
      const lines = existsSync(output) ? readFileSync(output, 'utf8').split('\n').filter(Boolean) : [];
      const entries = lines.map((line) => JSON.parse(line) as { type: string; targets?: string[] });
      resolve({ ok: code === 0, targets: entries.findLast(({ type }) => type === 'deploy')?.targets ?? [] });
    });
  }),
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
process.exit(isDone ? 0 : 1);
