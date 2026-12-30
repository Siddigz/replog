// The parts of updating the app that only a phone can do.
import { File, Paths } from 'expo-file-system';
import updater from '../../modules/updater';
import { LATEST } from '../view/updates';
import type { Phone } from '../view/updates';

const ASK_MS = 20_000;
// Without this, some network code would send the model of the phone.
const HEADERS = { 'User-Agent': 'RepLog' };

const apk = () => new File(Paths.cache, 'update.apk');
const path = () => decodeURIComponent(new URL(apk().uri).pathname);

/** Whether the owner has let RepLog install apps, which Android asks once. */
export const isAllowed = () => updater.isAllowed();

export const phone: Phone = {
  app: updater.app,
  version: updater.version,
  isOnWifi: () => updater.isOnWifi(),
  async ask() {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ASK_MS);
    try {
      const answer = await fetch(LATEST, {
        headers: { ...HEADERS, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        credentials: 'omit', signal: stop.signal,
      });
      return { status: answer.status, requestsLeft: answer.headers.get('x-ratelimit-remaining'), body: await answer.text() };
    } finally {
      clearTimeout(timer);
    }
  },
  freeSpace: () => Paths.availableDiskSpace,
  // It gives up by itself after a minute without anything arriving.
  async download(url, onShare) {
    await File.createDownloadTask(url, apk(), {
      headers: HEADERS,
      onProgress: ({ bytesWritten, totalBytes }) => { if (totalBytes > 0) onShare(bytesWritten / totalBytes); },
    }).downloadAsync();
  },
  hasApk: () => apk().exists,
  async readApk() {
    const file = apk();
    if (!file.exists) return null;
    const about = await updater.readApk(path());
    return { size: file.size, sha256: await file.digest('SHA-256'), app: about?.app ?? null, version: about?.version ?? null };
  },
  removeApk() {
    if (apk().exists) apk().delete();
  },
  prepare: () => updater.prepare(path()),
  async commit(onAsking) {
    const listener = updater.addListener('asking', onAsking);
    try {
      await updater.commit();
    } finally {
      listener.remove();
    }
  },
  askAgain: () => updater.askAgain(),
  discard: () => updater.discard(),
};
