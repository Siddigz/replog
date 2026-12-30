// New versions of the app, from its releases on GitHub. What GitHub answers is not trusted: a version counts only when
// all of it is as our own release script makes it.
import { toLocal } from '../core/dates';
import type { Store } from '../data/store';
import { currentWorkout } from './openWorkout';

const REPO = 'Siddigz/replog';
/** Leaves out drafts and pre-releases. */
export const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const FILES = `https://github.com/${REPO}/releases/download`;
const APK = 'RepLog.apk';

const MB = 1024 * 1024;
const SMALLEST = 5 * MB;
const LARGEST = 200 * MB;
const LONGEST_TEXT = 1000;

export interface Release { version: number; size: number; sha256: string; url: string; changes: string }

/** `requestsLeft` is how many more GitHub allows this hour, as it says itself. */
export interface Answer { status: number; requestsLeft: string | null; body: string }

export type Why = 'offline' | 'limit' | 'none' | 'unusable' | 'space' | 'cut' | 'wrong' | 'declined' | 'refused' | 'failed';

const SENTENCES: Record<Why, string> = {
  offline: 'GitHub could not be reached. Check your connection and try again.',
  limit: 'GitHub had too many requests from this network. Try again in an hour.',
  none: 'GitHub has no version to download yet.',
  unusable: 'GitHub gave an answer that RepLog cannot use. Try again later.',
  space: 'Your phone does not have enough free space for the update. Free some and try again.',
  cut: 'The download stopped before the end. Try again.',
  wrong: 'The download was not the right file, so it was deleted. Try again later.',
  declined: 'The update was not confirmed, so nothing has changed.',
  refused: 'Android refused the update. Nothing has changed.',
  failed: 'That did not work. Try again.',
};

export class UpdateProblem extends Error {
  readonly why: Why;

  constructor(why: Why) {
    super(why);
    this.why = why;
  }
}

/** The newest release if it is newer than the one installed, or else null. */
export function readAnswer({ status, requestsLeft, body }: Answer, installed: number): Release | null {
  if (status === 429 || (status === 403 && requestsLeft === '0')) throw new UpdateProblem('limit');
  // Also what a private repo gives.
  if (status === 404) throw new UpdateProblem('none');
  const release = status === 200 ? asObject(parse(body)) : {};

  const version = Number(/^v([1-9]\d{0,8})$/.exec(String(release.tag_name))?.[1]);
  if (!version || release.draft !== false || release.prerelease !== false) throw new UpdateProblem('unusable');
  if (version <= installed) return null;

  const url = `${FILES}/v${version}/${APK}`;
  const files = Array.isArray(release.assets) ? release.assets.map(asObject) : [];
  const { state, size, digest } = files.find((file) => file.name === APK && file.browser_download_url === url) ?? {};
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(String(digest))?.[1];
  if (state !== 'uploaded' || !sha256 || typeof size !== 'number' || size < SMALLEST || size > LARGEST) {
    throw new UpdateProblem('unusable');
  }
  return { version, size, sha256, url, changes: plainText(release.body) };
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const asObject = (value: unknown): Record<string, unknown> => (
  typeof value === 'object' && value !== null ? value as Record<string, unknown> : {});

function plainText(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[^\P{C}\n]/gu, '').trim();
  return text.length > LONGEST_TEXT ? `${text.slice(0, LONGEST_TEXT)}...` : text;
}

/** What the downloaded file is. Without a name and a version it is no whole app. */
export interface ApkFile { size: number; sha256: string; app: string | null; version: number | null }

/** What only the phone can do. There is one place for a download, and a new one replaces the last. */
export interface Phone {
  app: string;
  version: number;
  isOnWifi(): boolean;
  ask(): Promise<Answer>;
  freeSpace(): number;
  download(url: string, onShare: (share: number) => void): Promise<void>;
  hasApk(): boolean;
  readApk(): Promise<ApkFile | null>;
  removeApk(): void;
  /** Android closes the app when it works. A failure has a `code`: DECLINED, STORAGE or REFUSED. */
  install(onAsking: () => void): Promise<void>;
  askAgain(): void;
}

export type Update =
  | { step: 'idle'; isNewest?: true; problem?: Why }
  | { step: 'checking' }
  | { step: 'found'; release: Release; problem?: Why }
  | { step: 'downloading'; release: Release; share: number }
  | { step: 'ready'; release: Release; problem?: Why }
  | { step: 'installing'; release: Release; isAsking: boolean };

export interface Updater {
  current(): Update;
  /** Gives back what ends it. */
  subscribe(listener: () => void): () => void;
  /** For whenever the app comes to the front: checks once a day and downloads, on Wi-Fi and without a word. */
  wake(): Promise<void>;
  check(): Promise<void>;
  download(): Promise<void>;
  install(): Promise<void>;
  askAgain(): void;
  /** Forgets the answer to the last tap. */
  clear(): void;
}

interface UpdaterDeps {
  phone: Phone;
  /** One text that outlives the app, on this phone only. */
  saved: { read(): Promise<string | null>; write(value: string): Promise<void> };
  isWorkoutOpen(): Promise<boolean>;
  now(): number;
  timeZone(): string;
}

interface Saved { checkedAt: number | null; release: Release | null; isDownloaded: boolean }

/** The file, its copy in Android's hands, and the installed app. */
const COPIES = 3;

export function createUpdater({ phone, saved, isWorkoutOpen, now, timeZone }: UpdaterDeps): Updater {
  const listeners = new Set<() => void>();
  let update: Update = { step: 'idle' };
  let known: Saved | null = null;
  let last: Promise<unknown> = Promise.resolve();

  function show(next: Update): void {
    update = next;
    listeners.forEach((listener) => listener());
  }

  async function load(): Promise<Saved> {
    if (known) return known;
    const text = await saved.read().catch(() => null);
    const { checkedAt = null, release = null, isDownloaded = false } = asObject(parse(text ?? '')) as Partial<Saved>;
    const isNews = release !== null && release.version > phone.version;
    known = { checkedAt, release: isNews ? release : null, isDownloaded: isNews && isDownloaded && phone.hasApk() };
    if (!known.isDownloaded) phone.removeApk();
    rest();
    return known;
  }

  /** When this fails, the next start only checks or downloads once more. */
  async function save(change: Partial<Saved>): Promise<Saved> {
    known = { ...await load(), ...change };
    await saved.write(JSON.stringify(known)).catch(() => {});
    return known;
  }

  /** Shows what there is when nothing is going on. */
  function rest(extra: { problem?: Why; isNewest?: true } = {}): void {
    const { release = null, isDownloaded = false } = known ?? {};
    if (release) show({ step: isDownloaded ? 'ready' : 'found', release, ...extra.problem && { problem: extra.problem } });
    else show({ step: 'idle', ...extra });
  }

  const isResting = () => update.step === 'idle' || update.step === 'found' || update.step === 'ready';

  /** One thing at a time. */
  function next(work: () => Promise<void>, isAsked: boolean): Promise<void> {
    const turn = last.then(async () => {
      try {
        await load();
        await work();
      } catch (error) {
        if (isAsked) rest({ problem: error instanceof UpdateProblem ? error.why : 'failed' });
        else if (update.step === 'downloading') rest();
      }
    });
    last = turn;
    return turn;
  }

  /** Gives whether something changed. */
  async function ask(): Promise<boolean> {
    const answer = await phone.ask().catch(() => { throw new UpdateProblem('offline'); });
    // Any answer is the check of the day.
    const { release: before } = await save({ checkedAt: now() });
    const release = readAnswer(answer, phone.version);
    if (release && before && release.version === before.version && release.sha256 === before.sha256) return false;
    phone.removeApk();
    await save({ release, isDownloaded: false });
    return true;
  }

  /** Gives whether there was something to download. */
  async function download(): Promise<boolean> {
    const { release, isDownloaded } = await load();
    if (!release || isDownloaded) return false;
    if (phone.freeSpace() < release.size * COPIES) throw new UpdateProblem('space');
    show({ step: 'downloading', release, share: 0 });
    await phone.download(release.url, (share) => show({ step: 'downloading', release, share }))
      .catch(() => { throw new UpdateProblem('cut'); });
    await verify(release);
    await save({ isDownloaded: true });
    return true;
  }

  /** The signing key is checked by Android. */
  async function verify({ size, sha256, version }: Release): Promise<void> {
    const file = await phone.readApk().catch(() => null);
    if (file?.size === size && file.sha256 === sha256 && file.app === phone.app && file.version === version) return;
    phone.removeApk();
    await save({ release: null, isDownloaded: false });
    throw new UpdateProblem('wrong');
  }

  return {
    current: () => update,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    wake: () => next(async () => {
      if (!phone.isOnWifi() || await isWorkoutOpen()) return;
      const day = (time: number) => toLocal(time, timeZone()).date;
      const { checkedAt } = await load();
      const isNews = (checkedAt === null || day(checkedAt) !== day(now())) && await ask();
      // What the last tap gave stays until there is something else to show.
      if (await download() || isNews) rest();
    }, false),
    async check() {
      if (!isResting()) return;
      show({ step: 'checking' });
      await next(async () => {
        show({ step: 'checking' });
        await ask();
        if (phone.isOnWifi()) await download();
        rest(known?.release ? {} : { isNewest: true });
      }, true);
    },
    async download() {
      if (update.step !== 'found') return;
      show({ step: 'downloading', release: update.release, share: 0 });
      await next(async () => {
        await download();
        rest();
      }, true);
    },
    async install() {
      if (update.step !== 'ready') return;
      show({ step: 'installing', release: update.release, isAsking: false });
      await next(async () => {
        // A check that was still going on can have found another one.
        const { release, isDownloaded } = await load();
        if (!release || !isDownloaded) return rest();
        await verify(release);
        if (!await isWorkoutOpen()) {
          await phone.install(() => show({ step: 'installing', release, isAsking: true })).catch((error: unknown) => {
            const { code } = asObject(error);
            throw new UpdateProblem(code === 'DECLINED' ? 'declined' : code === 'STORAGE' ? 'space' : 'refused');
          });
        }
        rest();
      }, true);
    },
    askAgain: () => phone.askAgain(),
    clear() {
      if (isResting()) rest();
    },
  };
}

/** Whether a workout is going on, after ending those that were left open. */
export async function hasOpenWorkout(store: Store, now: number): Promise<boolean> {
  return await currentWorkout(store, now) !== null;
}

export interface UpdateButton { text: string; does: 'check' | 'download' | 'install' | 'ask'; off?: true }

export interface UpdateView {
  text?: string;
  /** Why the last tap did not work. */
  problem?: string;
  changes?: string;
  note?: string;
  /** How far a download is, from 0 to 1. */
  share?: number;
  /** The main one first. */
  buttons: UpdateButton[];
}

const CHECK: UpdateButton = { text: 'Check for updates', does: 'check' };

const LATER = 'You can update when your workout is over.';
const CLOSES = 'RepLog closes. Open it again after a few seconds.';
const ALLOW = 'The first time, Android asks if RepLog may install apps: tap Settings and switch it on.';

/** What the sheet shows under the installed version. */
export function showUpdate(
  update: Update, { isWorkoutOpen, isAllowed }: { isWorkoutOpen: boolean; isAllowed: boolean },
): UpdateView {
  const problem = 'problem' in update && update.problem ? { problem: SENTENCES[update.problem] } : {};
  const changes = 'release' in update && update.release.changes ? { changes: update.release.changes } : {};
  const off = isWorkoutOpen ? { off: true } as const : {};
  switch (update.step) {
    case 'idle':
      return { ...update.isNewest && { text: 'You have the newest version.' }, ...problem, buttons: [CHECK] };
    case 'checking':
      return { text: 'Checking...', buttons: [] };
    case 'found':
      return {
        text: `Version ${update.release.version} is available.`, ...problem, ...changes,
        buttons: [{ text: `Download ${Math.ceil(update.release.size / MB)} MB`, does: 'download' }, CHECK],
      };
    case 'downloading':
      return {
        text: `Downloading version ${update.release.version}: ${Math.floor(update.share * 100)}%`, share: update.share, buttons: [],
      };
    case 'ready':
      return {
        text: `Version ${update.release.version} is ready.`, ...problem, ...changes,
        note: isWorkoutOpen ? LATER : isAllowed ? CLOSES : `${CLOSES} ${ALLOW}`,
        buttons: [{ text: 'Close and update', does: 'install', ...off }, CHECK],
      };
    case 'installing':
      return update.isAsking
        ? {
          text: 'Android asks if RepLog may be updated. Confirm it there.', ...isWorkoutOpen && { note: LATER },
          buttons: [{ text: 'Show the question', does: 'ask', ...off }],
        }
        : { text: 'Updating. RepLog closes by itself.', buttons: [] };
  }
}

/** The small line in Settings, when there is something to say. */
export function showRow(update: Update): string | undefined {
  switch (update.step) {
    case 'found': return `Version ${update.release.version} is available`;
    case 'downloading': return `Downloading version ${update.release.version}`;
    case 'ready': return `Version ${update.release.version} is ready`;
    default: return undefined;
  }
}
