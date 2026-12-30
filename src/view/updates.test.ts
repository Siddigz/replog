import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addSet, at, openTestStore, ZONE } from './testStore';
import type { TestStore } from './testStore';
import { createUpdater, downloadProblem, hasOpenWorkout, readAnswer, RELEASES, showRow, showUpdate, UpdateProblem } from './updates';
import type { Answer, ApkFile, Phone, Release, Update } from './updates';

const HASH = 'a'.repeat(64);
const APP = 'com.siddigz.replog';
const MB = 1024 * 1024;
const HOUR = 3_600_000;

const asset = (version: number, change: object = {}) => ({
  name: 'RepLog.apk', state: 'uploaded', size: 30 * MB, digest: `sha256:${HASH}`,
  browser_download_url: `https://github.com/Siddigz/replog/releases/download/v${version}/RepLog.apk`, ...change,
});
const release = (version: number, change: object = {}) => ({
  tag_name: `v${version}`, draft: false, prerelease: false, body: 'Rest timer is louder.', assets: [asset(version)], ...change,
});
const answer = (body: unknown, status = 200, requestsLeft: string | null = '59'): Answer => (
  { status, requestsLeft, body: typeof body === 'string' ? body : JSON.stringify(body) });

const known = (version: number): Release => ({
  version, size: 30 * MB, sha256: HASH, changes: 'Rest timer is louder.',
  url: `https://github.com/Siddigz/replog/releases/download/v${version}/RepLog.apk`,
});

describe('reading what GitHub answers', () => {
  const why = (given: Answer) => {
    try {
      readAnswer(given, 1);
    } catch (error) {
      if (error instanceof UpdateProblem) return error.why;
      throw error;
    }
    return null;
  };

  it('finds a newer version', () => {
    expect(readAnswer(answer(release(2)), 1)).toEqual(known(2));
  });

  it('compares versions as numbers', () => {
    expect(readAnswer(answer(release(10)), 9)?.version).toBe(10);
    expect(readAnswer(answer(release(9)), 10)).toBeNull();
    expect(readAnswer(answer(release(9)), 9)).toBeNull();
  });

  it('does not count drafts and pre-releases', () => {
    expect(why(answer(release(2, { draft: true })))).toBe('unusable');
    expect(why(answer(release(2, { prerelease: true })))).toBe('unusable');
  });

  it.each([
    ['another repo', { browser_download_url: 'https://github.com/other/replog/releases/download/v2/RepLog.apk' }],
    ['no https', { browser_download_url: 'http://github.com/Siddigz/replog/releases/download/v2/RepLog.apk' }],
    ['another release', { browser_download_url: 'https://github.com/Siddigz/replog/releases/download/v1/RepLog.apk' }],
    ['another name', { name: 'Other.apk' }],
    ['a file still being uploaded', { state: 'open' }],
    ['no checksum', { digest: null }],
    ['another kind of checksum', { digest: `md5:${'a'.repeat(32)}` }],
    ['a tiny file', { size: 900 }],
    ['a huge file', { size: 900 * MB }],
    ['a size that is no number', { size: '31457280' }],
  ])('refuses %s', (_, change) => {
    expect(why(answer(release(2, { assets: [asset(2, change)] })))).toBe('unusable');
  });

  it.each([
    ['text that is not JSON', '<html>'], ['null', 'null'], ['a list', []], ['no name', {}], ['a name without a number', release(2, { tag_name: 'v2-beta' })],
    ['no files', release(2, { assets: undefined })], ['files that are nothing', release(2, { assets: [null] })],
  ])('refuses %s', (_, body) => {
    expect(why(answer(body))).toBe('unusable');
  });

  it('says why when GitHub gives no release', () => {
    expect(why(answer({}, 404))).toBe('none');
    expect(why(answer({}, 403, '0'))).toBe('limit');
    expect(why(answer({}, 429, null))).toBe('limit');
    expect(why(answer({}, 403))).toBe('unusable');
    expect(why(answer({}, 500))).toBe('unusable');
  });

  it('keeps what changed short, and without characters that do not show', () => {
    expect(readAnswer(answer(release(2, { body: null })), 1)?.changes).toBe('');
    expect(readAnswer(answer(release(2, { body: '  One\r\nTwo\u0000\u202e\n' })), 1)?.changes).toBe('One\nTwo');
    expect(readAnswer(answer(release(2, { body: 'x'.repeat(5000) })), 1)?.changes).toBe(`${'x'.repeat(1000)}...`);
  });
});

describe('checking, downloading and installing', () => {
  let did: string[];
  let now: number;
  let saved: string | null;
  let isWorkoutOpen: boolean;
  let onWifi: boolean;
  let reply: () => Promise<Answer>;
  let apk: ApkFile | null;
  let served: ApkFile;
  let phone: Phone;

  const right = (version: number): ApkFile => ({ size: 30 * MB, sha256: HASH, app: APP, version });
  const open = () => createUpdater({
    phone, now: () => now, timeZone: () => ZONE, isWorkoutOpen: async () => isWorkoutOpen,
    saved: { read: async () => saved, write: async (value) => { saved = value; } },
  });
  const watch = (updater: ReturnType<typeof open>) => {
    const seen: Update[] = [];
    updater.subscribe(() => seen.push(updater.current()));
    return seen;
  };

  beforeEach(() => {
    did = [];
    now = at('2026-03-02 18:00');
    saved = null;
    isWorkoutOpen = false;
    onWifi = true;
    reply = async () => answer(release(2));
    apk = null;
    served = right(2);
    phone = {
      app: APP, version: 1,
      isOnWifi: () => onWifi,
      ask: () => { did.push('ask'); return reply(); },
      freeSpace: () => 500 * MB,
      async download(url, onShare) { did.push('download'); onShare(0.5); apk = served; },
      hasApk: () => apk !== null,
      readApk: async () => apk,
      removeApk() { apk = null; },
      async prepare() { did.push('prepare'); },
      async commit(onAsking) { did.push('install'); onAsking(); },
      askAgain() { did.push('ask again'); },
      discard() { did.push('discard'); },
    };
  });

  it('checks and downloads by itself on Wi-Fi', async () => {
    const updater = open();
    const seen = watch(updater);
    await updater.wake();
    expect(did).toEqual(['ask', 'download']);
    expect(seen.map(({ step }) => step)).toEqual(['idle', 'downloading', 'downloading', 'ready']);
    expect(updater.current()).toEqual({ step: 'ready', release: known(2) });
  });

  it('checks by itself once a day', async () => {
    reply = async () => answer(release(1));
    const updater = open();
    await updater.wake();
    now = at('2026-03-02 23:30');
    await updater.wake();
    await open().wake();
    expect(did).toEqual(['ask']);
    now = at('2026-03-03 07:00');
    await updater.wake();
    expect(did).toEqual(['ask', 'ask']);
  });

  it('counts an answer without a release as the check of the day, but not a lost connection', async () => {
    const updater = open();
    reply = async () => { throw new Error('no network'); };
    await updater.wake();
    now += HOUR;
    await updater.wake();
    expect(did).toEqual(['ask', 'ask']);
    reply = async () => answer({}, 404);
    now += HOUR;
    await updater.wake();
    now += HOUR;
    await updater.wake();
    expect(did).toEqual(['ask', 'ask', 'ask']);
  });

  it('waits an hour after a failure of its own, also when the app was closed, but not when asked', async () => {
    reply = async () => { throw new Error('no network'); };
    await open().wake();
    now += HOUR - 1;
    const updater = open();
    await updater.wake();
    expect(did).toEqual(['ask']);
    await updater.check();
    expect(did).toEqual(['ask', 'ask']);
    now += 1;
    await updater.wake();
    expect(did).toEqual(['ask', 'ask', 'ask']);
    // The clock was put back.
    now -= 2 * HOUR;
    await updater.wake();
    expect(did).toHaveLength(4);
  });

  it('starts a download by itself twice a day at most, but always when asked', async () => {
    phone.download = async () => { did.push('download'); throw new Error('cut'); };
    for (let i = 0; i < 4; i++) {
      await open().wake();
      now += HOUR;
    }
    expect(did).toEqual(['ask', 'download', 'download']);
    const updater = open();
    await updater.check();
    await updater.download();
    expect(did).toEqual(['ask', 'download', 'download', 'ask', 'download', 'download']);
    now = at('2026-03-03 18:00');
    await updater.wake();
    expect(did.slice(6)).toEqual(['ask', 'download']);
  });

  it('does not count a download that a full phone kept from starting', async () => {
    phone.freeSpace = () => 0;
    for (let i = 0; i < 3; i++) {
      await open().wake();
      now += HOUR;
    }
    expect(did).toEqual(['ask']);
    phone.freeSpace = () => 500 * MB;
    await open().wake();
    expect(did).toEqual(['ask', 'download']);
  });

  it('does not download by itself when the Wi-Fi is gone after the check', async () => {
    reply = async () => { onWifi = false; return answer(release(2)); };
    const updater = open();
    await updater.wake();
    expect(did).toEqual(['ask']);
    expect(updater.current()).toEqual({ step: 'found', release: known(2) });
  });

  it('does nothing by itself on mobile data or during a workout', async () => {
    onWifi = false;
    await open().wake();
    onWifi = true;
    isWorkoutOpen = true;
    await open().wake();
    expect(did).toEqual([]);
  });

  it('keeps quiet about a failure of its own', async () => {
    reply = async () => answer({}, 500);
    const updater = open();
    await updater.wake();
    expect(updater.current()).toEqual({ step: 'idle' });
  });

  it('checks at once when asked, also on the same day and during a workout', async () => {
    reply = async () => answer(release(1));
    isWorkoutOpen = true;
    const updater = open();
    const seen = watch(updater);
    await updater.check();
    await updater.check();
    expect(did).toEqual(['ask', 'ask']);
    expect(seen[0]).toEqual({ step: 'checking' });
    expect(updater.current()).toEqual({ step: 'idle', isNewest: true });
  });

  it('asks before it downloads on mobile data', async () => {
    onWifi = false;
    const updater = open();
    await updater.check();
    expect(did).toEqual(['ask']);
    expect(updater.current()).toEqual({ step: 'found', release: known(2) });
    await updater.download();
    expect(updater.current().step).toBe('ready');
  });

  it('is still ready when the app opens again, without asking or downloading', async () => {
    await open().wake();
    const updater = open();
    await updater.wake();
    expect(did).toEqual(['ask', 'download']);
    expect(updater.current()).toEqual({ step: 'ready', release: known(2) });
  });

  it('shows that it is ready also on mobile data and during a workout', async () => {
    await open().wake();
    onWifi = false;
    isWorkoutOpen = true;
    const updater = open();
    await updater.wake();
    expect(updater.current().step).toBe('ready');
  });

  it('downloads again when the app was closed half-way or Android cleaned up', async () => {
    const download = phone.download;
    phone.download = async (url, onShare) => { did.push('cut'); apk = { ...right(2), size: 5 }; await new Promise(() => {}); };
    void open().wake();
    await expect.poll(() => did).toEqual(['ask', 'cut']);
    phone.download = download;
    await open().wake();
    expect(did).toEqual(['ask', 'cut', 'download']);
    apk = null;
    const updater = open();
    now = at('2026-03-03 18:00');
    await updater.wake();
    expect(did).toEqual(['ask', 'cut', 'download', 'ask', 'download']);
    expect(updater.current().step).toBe('ready');
  });

  it('forgets the version and deletes the file once it is installed', async () => {
    await open().wake();
    phone = { ...phone, version: 2 };
    const updater = open();
    await updater.wake();
    expect(apk).toBeNull();
    expect(updater.current()).toEqual({ step: 'idle' });
  });

  it('deletes a file it knows nothing about', async () => {
    apk = right(7);
    onWifi = false;
    await open().wake();
    expect(apk).toBeNull();
  });

  it('replaces a version that is ready with a newer one', async () => {
    const updater = open();
    await updater.wake();
    now = at('2026-03-03 18:00');
    reply = async () => answer(release(3));
    served = right(3);
    await updater.wake();
    expect(updater.current()).toEqual({ step: 'ready', release: known(3) });
  });

  it('keeps a version that is ready when a later check fails', async () => {
    const updater = open();
    await updater.wake();
    reply = async () => { throw new Error('no network'); };
    await updater.check();
    expect(updater.current()).toEqual({ step: 'ready', release: known(2), problem: 'offline' });
  });

  it('forgets a version that was taken back', async () => {
    const updater = open();
    await updater.wake();
    reply = async () => answer(release(1));
    await updater.check();
    expect(updater.current()).toEqual({ step: 'idle', isNewest: true });
    expect(apk).toBeNull();
  });

  it.each([
    ['another checksum', { sha256: 'b'.repeat(64) }], ['another size', { size: 29 * MB }],
    ['another app', { app: 'com.other' }], ['another version', { version: 1 }], ['no app in it', { app: null, version: null }],
  ])('refuses a file with %s, and deletes it', async (_, change) => {
    served = { ...right(2), ...change };
    const updater = open();
    await updater.check();
    expect(updater.current()).toEqual({ step: 'idle', problem: 'wrong' });
    expect(apk).toBeNull();
    // Not again and again on the same day.
    await updater.wake();
    expect(did).toEqual(['ask', 'download']);
  });

  it('can download again after a download that was cut off', async () => {
    const download = phone.download;
    phone.download = async () => { apk = { ...right(2), size: 5 }; throw new Error('unexpected end'); };
    const updater = open();
    await updater.check();
    expect(updater.current()).toEqual({ step: 'found', release: known(2), problem: 'cut' });
    phone.download = download;
    await updater.download();
    expect(updater.current()).toEqual({ step: 'ready', release: known(2) });
  });

  it('does not start a download that does not fit', async () => {
    phone.freeSpace = () => 60 * MB;
    const updater = open();
    await updater.check();
    expect(did).toEqual(['ask']);
    expect(updater.current()).toEqual({ step: 'found', release: known(2), problem: 'space' });
  });

  it('keeps the answer to the last tap when the app comes to the front', async () => {
    const updater = open();
    await updater.wake();
    phone.commit = async () => { throw Object.assign(new Error('no'), { code: 'DECLINED' }); };
    await updater.install();
    // As it does after a question of Android.
    await updater.wake();
    expect(updater.current()).toEqual({ step: 'ready', release: known(2), problem: 'declined' });
    // Also when the check of the day fails without a word.
    now = at('2026-03-03 18:00');
    reply = async () => { throw new Error('no network'); };
    await updater.wake();
    expect(updater.current()).toEqual({ step: 'ready', release: known(2), problem: 'declined' });
  });

  it('checks once for two quick taps, and not during a download', async () => {
    const updater = open();
    const first = updater.check();
    await Promise.all([first, updater.check()]);
    expect(did).toEqual(['ask', 'download']);
    let finish = () => {};
    phone.download = () => { did.push('download'); return new Promise((resolve) => { finish = () => { apk = served; resolve(); }; }); };
    reply = async () => answer(release(3));
    served = right(3);
    const second = updater.check();
    await expect.poll(() => updater.current().step).toBe('downloading');
    await updater.check();
    finish();
    await second;
    expect(did).toEqual(['ask', 'download', 'ask', 'download']);
  });

  it('takes two quick taps on a button as one', async () => {
    phone.freeSpace = () => 0;
    const updater = open();
    await updater.check();
    phone.freeSpace = () => 500 * MB;
    phone.download = async () => { did.push('download'); throw new Error('cut'); };
    await Promise.all([updater.download(), updater.download()]);
    expect(did).toEqual(['ask', 'download']);
    phone.download = async () => { apk = served; };
    await updater.download();
    phone.commit = async () => { did.push('install'); throw Object.assign(new Error('no'), { code: 'DECLINED' }); };
    await Promise.all([updater.install(), updater.install()]);
    expect(did).toEqual(['ask', 'download', 'prepare', 'install']);
  });

  it('says that something went wrong when it is not about GitHub or Android', async () => {
    const updater = open();
    await updater.wake();
    phone.isOnWifi = () => { throw new Error('no'); };
    await updater.check();
    expect(updater.current()).toMatchObject({ step: 'ready', problem: 'failed' });
  });

  it('installs only when asked, and tells when Android asks', async () => {
    const updater = open();
    await updater.wake();
    const seen = watch(updater);
    await updater.install();
    expect(did).toEqual(['ask', 'download', 'prepare', 'install']);
    expect(seen.slice(0, 2)).toEqual([
      { step: 'installing', release: known(2), isAsking: false }, { step: 'installing', release: known(2), isAsking: true },
    ]);
  });

  it('never installs during a workout', async () => {
    const updater = open();
    await updater.wake();
    isWorkoutOpen = true;
    await updater.install();
    expect(did).not.toContain('prepare');
    expect(updater.current()).toEqual({ step: 'ready', release: known(2) });
  });

  it('stops when a workout starts while the file is handed to Android', async () => {
    const updater = open();
    await updater.wake();
    phone.prepare = async () => { isWorkoutOpen = true; };
    await updater.install();
    expect(did).toEqual(['ask', 'download', 'discard']);
    expect(updater.current()).toEqual({ step: 'ready', release: known(2) });
  });

  it('checks the file again before it installs', async () => {
    const updater = open();
    await updater.wake();
    apk = { ...right(2), sha256: 'b'.repeat(64) };
    await updater.install();
    expect(did).not.toContain('install');
    expect(updater.current()).toEqual({ step: 'idle', problem: 'wrong' });
  });

  describe('when Android says nothing', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    const MINUTE = 60_000;

    it('gives up after a minute, and a late answer changes nothing', async () => {
      const updater = open();
      await updater.wake();
      let ask = () => {};
      let refuse = (_: Error) => {};
      phone.commit = (onAsking) => { ask = onAsking; return new Promise((_, reject) => { refuse = reject; }); };
      const done = updater.install();
      await vi.advanceTimersByTimeAsync(MINUTE - 1);
      expect(updater.current().step).toBe('installing');
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(did.at(-1)).toBe('discard');
      expect(updater.current()).toEqual({ step: 'ready', release: known(2), problem: 'silent' });
      ask();
      refuse(new Error('late'));
      await vi.advanceTimersByTimeAsync(0);
      expect(updater.current()).toEqual({ step: 'ready', release: known(2), problem: 'silent' });
      await updater.check();
      expect(did.at(-1)).toBe('ask');
    });

    it('does not go on when handing over the file took longer', async () => {
      const updater = open();
      await updater.wake();
      let finish = () => {};
      phone.prepare = () => new Promise((resolve) => { finish = resolve; });
      const done = updater.install();
      await vi.advanceTimersByTimeAsync(MINUTE);
      await done;
      finish();
      await vi.advanceTimersByTimeAsync(0);
      expect(did).not.toContain('install');
    });

    it('waits for the owner as long as they like once Android asks, until they say not now', async () => {
      const updater = open();
      await updater.wake();
      let decline = () => {};
      phone.commit = (onAsking) => {
        onAsking();
        return new Promise((_, reject) => { decline = () => reject(Object.assign(new Error('no'), { code: 'DECLINED' })); });
      };
      phone.discard = () => { did.push('discard'); decline(); };
      const done = updater.install();
      await vi.advanceTimersByTimeAsync(10 * MINUTE);
      expect(updater.current()).toMatchObject({ step: 'installing', isAsking: true });
      updater.cancel();
      await done;
      expect(updater.current()).toEqual({ step: 'ready', release: known(2), problem: 'declined' });
    });
  });

  it('keeps the reason of Android for a refusal, short and without what wraps it', async () => {
    const updater = open();
    await updater.wake();
    const refuse = (message: string) => { phone.commit = async () => { throw Object.assign(new Error(message), { code: 'REFUSED' }); }; };
    refuse("Call to function 'Updater.commit' has been rejected.\n\u2192 Caused by: INSTALL_FAILED_X: signatures do not match");
    await updater.install();
    expect(updater.current()).toEqual({
      step: 'ready', release: known(2), problem: 'refused', reason: 'INSTALL_FAILED_X: signatures do not match',
    });
    refuse('');
    await updater.install();
    expect(updater.current()).toEqual({ step: 'ready', release: known(2), problem: 'refused' });
  });

  it.each([
    ['HTTP 404', 'gone'], ['HTTP 503', 'unusable'], ['write failed: ENOSPC (No space left on device)', 'space'],
    ['unexpected end of stream', 'cut'],
  ])(
    'says what stopped a download: %s', async (message, problem) => {
      expect(downloadProblem(new Error(`Unable to download a file: ${message}`))).toBe(problem);
      phone.download = async () => { throw new Error(message); };
      const updater = open();
      await updater.check();
      expect(updater.current()).toEqual({ step: 'found', release: known(2), problem });
    });

  it.each([['DECLINED', 'declined'], ['STORAGE', 'space'], ['REFUSED', 'refused'], ['ERR_OTHER', 'refused']])(
    'can try again after %s', async (code, problem) => {
      const updater = open();
      await updater.wake();
      phone.commit = async () => { throw Object.assign(new Error('no'), { code }); };
      await updater.install();
      expect(updater.current()).toMatchObject({ step: 'ready', release: known(2), problem });
    });

  it('shows the question of Android again while a check waits', async () => {
    const updater = open();
    await updater.wake();
    phone.commit = (onAsking) => { onAsking(); return new Promise(() => {}); };
    void updater.install();
    await expect.poll(() => updater.current()).toMatchObject({ isAsking: true });
    updater.askAgain();
    expect(did.at(-1)).toBe('ask again');
  });

  it('forgets an old answer when the sheet closes', async () => {
    reply = async () => answer(release(1));
    const updater = open();
    await updater.check();
    updater.clear();
    expect(updater.current()).toEqual({ step: 'idle' });
    reply = async () => answer(release(2));
    phone.download = async () => { throw new Error('cut'); };
    await updater.check();
    updater.clear();
    expect(updater.current()).toEqual({ step: 'found', release: known(2) });
  });

  it('goes on when what it saved cannot be read or saved', async () => {
    saved = '{"checkedAt":';
    const updater = open();
    await updater.wake();
    expect(updater.current().step).toBe('ready');
    const broken = createUpdater({
      phone, now: () => now, timeZone: () => ZONE, isWorkoutOpen: async () => false,
      saved: { read: async () => { throw new Error('no'); }, write: async () => { throw new Error('no'); } },
    });
    await broken.check();
    expect(broken.current().step).toBe('ready');
  });
});

describe('a workout that is going on', () => {
  let test: TestStore;
  beforeEach(async () => { test = await openTestStore(at('2026-03-02 18:00')); });

  it('counts until it ends, also when it was left open', async () => {
    const { store, clock } = test;
    expect(await hasOpenWorkout(store, clock.now)).toBe(false);
    const id = await store.put('workouts', { date: '2026-03-02', started_at: clock.now });
    await addSet(store, id, clock.now);
    expect(await hasOpenWorkout(store, clock.now)).toBe(true);
    expect(await hasOpenWorkout(store, at('2026-03-03 09:00'))).toBe(false);
  });
});

describe('what the sheet shows', () => {
  const show = (update: Update, isWorkoutOpen = false, isAllowed = true) => showUpdate(update, { isWorkoutOpen, isAllowed });

  it('has a button to check, and its answer', () => {
    expect(show({ step: 'idle' })).toEqual({ buttons: [{ text: 'Check for updates', does: 'check' }] });
    expect(show({ step: 'idle', isNewest: true }).text).toBe('You have the newest version.');
    expect(show({ step: 'checking' })).toEqual({ text: 'Checking...', buttons: [] });
  });

  it('says the size before a download', () => {
    expect(show({ step: 'found', release: known(2) })).toEqual({
      text: 'Version 2 is available.', changes: 'Rest timer is louder.',
      buttons: [{ text: 'Download 30 MB', does: 'download' }, { text: 'Check for updates', does: 'check' }],
    });
  });

  it('shows how far a download is', () => {
    expect(show({ step: 'downloading', release: known(2), share: 0.426 })).toEqual({
      text: 'Downloading version 2: 42%', share: 0.426, buttons: [],
    });
  });

  it('offers to close and update, but not during a workout', () => {
    expect(show({ step: 'ready', release: known(2) })).toEqual({
      text: 'Version 2 is ready.', changes: 'Rest timer is louder.', note: 'RepLog closes. Open it again after a few seconds.',
      buttons: [{ text: 'Close and update', does: 'install' }, { text: 'Check for updates', does: 'check' }],
    });
    expect(show({ step: 'ready', release: known(2) }, true)).toMatchObject({
      note: 'You can update when your workout is over.',
      buttons: [{ text: 'Close and update', does: 'install', off: true }, { text: 'Check for updates', does: 'check' }],
    });
  });

  it('prepares for what Android asks the first time', () => {
    expect(show({ step: 'ready', release: known(2) }, false, false).note).toBe(
      'RepLog closes. Open it again after a few seconds. The first time, Android asks if RepLog may install apps: tap Settings and switch it on.');
    expect(show({ step: 'ready', release: known(2) }, true, false).note).toBe('You can update when your workout is over.');
  });

  it('says what to do when Android asks', () => {
    expect(show({ step: 'installing', release: known(2), isAsking: false })).toEqual({
      text: 'Updating. RepLog closes by itself.', staysOpen: true, buttons: [],
    });
    expect(show({ step: 'installing', release: known(2), isAsking: true })).toEqual({
      text: 'Android asks if RepLog may be updated. Confirm it there.',
      buttons: [{ text: 'Show the question', does: 'ask' }, { text: 'Not now', does: 'cancel' }],
    });
    expect(show({ step: 'installing', release: known(2), isAsking: true }, true)).toMatchObject({
      note: 'You can update when your workout is over.', buttons: [{ does: 'ask', off: true }, { does: 'cancel' }],
    });
  });

  it('gives the reason of Android for a refusal, and the way out for that and for silence', () => {
    expect(show({ step: 'ready', release: known(2), problem: 'refused', reason: 'INSTALL_FAILED_X' })).toMatchObject({
      reason: 'INSTALL_FAILED_X', hasWayOut: true,
    });
    expect(show({ step: 'ready', release: known(2), problem: 'declined' })).not.toHaveProperty('hasWayOut');
    expect(show({ step: 'ready', release: known(2), problem: 'silent' })).toMatchObject({
      problem: 'Android did not answer yet. RepLog may still close.', hasWayOut: true,
      buttons: [{ does: 'install' }, { does: 'check' }],
    });
    expect(RELEASES).toBe('https://github.com/Siddigz/replog/releases');
  });

  it.each(['offline', 'limit', 'none', 'unusable', 'space', 'cut', 'wrong', 'declined', 'refused', 'failed', 'gone', 'silent'] as const)(
    'has a plain sentence and a way on for %s', (problem) => {
      for (const update of [{ step: 'idle', problem }, { step: 'ready', release: known(2), problem }] satisfies Update[]) {
        const { problem: text, buttons } = show(update);
        expect(text).toMatch(/^[A-Z].*\.$/);
        expect(text).not.toMatch(/—|undefined|\d{4}/);
        expect(buttons.length).toBeGreaterThan(0);
      }
    });

  it('says it in one line in Settings', () => {
    expect(showRow({ step: 'idle' })).toBeUndefined();
    expect(showRow({ step: 'found', release: known(2) })).toBe('Version 2 is available');
    expect(showRow({ step: 'downloading', release: known(2), share: 0 })).toBe('Downloading version 2');
    expect(showRow({ step: 'ready', release: known(2) })).toBe('Version 2 is ready');
  });
});
