// The real Worker, bundled, with an empty local database.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { Change, SyncReply, SyncRequest } from '../src/shared';

export const KEY = 'a-made-up-key';
export const URL_START = 'http://replog.test';
export const hashOf = (key: string): string => createHash('sha256').update(key).digest('hex');

const file = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));

let bundle: Promise<string> | undefined;
const bundled = (): Promise<string> => bundle ??= build({
  entryPoints: [file('src/index.ts')], bundle: true, format: 'esm', target: 'es2023', write: false,
}).then(({ outputFiles }) => outputFiles[0].text);

export type Server = Awaited<ReturnType<typeof startServer>>;

export async function startServer(keyHash: string | null = hashOf(KEY)) {
  const compatibilityDate = /"compatibility_date": "([\d-]+)"/.exec(readFileSync(file('wrangler.jsonc'), 'utf8'))![1];
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: await bundled(), compatibilityDate, cf: false, telemetry: { enabled: false },
    d1Databases: ['DB'], bindings: keyHash === null ? {} : { KEY_HASH: keyHash },
  }));
  const db = await miniflare.getD1Database('DB');
  const statements = readFileSync(file('migrations/0001_start.sql'), 'utf8').replace(/^--.*$/gm, '').split(/;\s*\n/);
  await db.batch(statements.filter((sql) => sql.trim()).map((sql) => db.prepare(sql)));

  const request = (path: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) =>
    miniflare.dispatchFetch(`${URL_START}${path}`, {
      ...init, headers: { authorization: `Bearer ${KEY}`, ...init.headers },
    });
  const post = (body: unknown) =>
    request('/api/sync', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

  return {
    db,
    /** For a device, whose online store is at URL_START. */
    fetch: ((url: string, init: RequestInit) => miniflare.dispatchFetch(url, init as object)) as unknown as typeof fetch,
    request,
    post,
    /** Sends changes and gives the reply, which must be a good one. */
    async sync(changes: Change[], rest: Partial<SyncRequest> = {}): Promise<SyncReply> {
      const response = await post({ schema: 1, store: null, since: 0, changes, ...rest });
      if (response.status !== 200) throw new Error(`${response.status} ${await response.text()}`);
      return await response.json() as SyncReply;
    },
    async get<T>(path: string): Promise<T> {
      const response = await request(path);
      if (response.status !== 200) throw new Error(`${response.status} ${await response.text()}`);
      return await response.json() as T;
    },
    /** Runs the weekly job as if it were `time`. */
    async weekly(time: number): Promise<void> {
      const worker = await miniflare.getWorker();
      const { outcome } = await worker.scheduled({ scheduledTime: new Date(time), cron: '0 9 * * MON' });
      if (outcome !== 'ok') throw new Error(`The weekly job ended with ${outcome}`);
    },
    stop: () => miniflare.dispose(),
  };
}

/** A made-up version of a row, with `data` as the app writes it. */
export function change(table: string, id: string, updated_at: number, values: Record<string, unknown> = {}): Change {
  const row: Record<string, unknown> = { deleted: 0, ...values, id, updated_at };
  const data = JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1))))
    .replace(/[\u0080-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return { table, id, updated_at, deleted: row.deleted as 0 | 1, data };
}
