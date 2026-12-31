// What a release needs, apart from the commands that release.ts runs.

/** As much as the app shows. */
const LONGEST_NOTES = 1000;

export interface Facts {
  notes: string;
  /** What `git status --porcelain` prints. */
  uncommitted: string;
  /** Whether the commit is part of origin/main. */
  isOnMain: boolean;
  version: number;
  /** The versions of earlier releases. */
  released: number[];
  /** Whether GitHub calls one of them the latest. */
  hasLatest: boolean;
  hasKey: boolean;
}

/** Why there can be no release now, or null. */
export function refusal({ notes, uncommitted, isOnMain, version, released, hasLatest, hasKey }: Facts): string | null {
  const newest = Math.max(0, ...released);
  if (!notes.trim()) return 'Say what changed: npm run release -- "what changed"';
  if (notes.length > LONGEST_NOTES) return `What changed can have ${LONGEST_NOTES} characters, and this has ${notes.length}.`;
  if (uncommitted.trim()) return `Some changes are not committed:\n${uncommitted.trimEnd()}`;
  if (version <= newest) return `Version ${newest} is out already. Set versionCode in app.json to at least ${newest + 1} and commit it.`;
  // Without it there is nothing to compare the signing key with, or to try the update from.
  if (released.length && !hasLatest) return 'There are releases, but none is marked as the latest. Mark one on GitHub first.';
  if (!isOnMain) return 'This commit is not in main on GitHub yet. Merge and push it first.';
  if (!hasKey) return 'The signing key is missing from keys/. With another one, no phone could install the update.';
  return null;
}

/** The versions among the names of releases, such as v12. */
export function versionsOf(tags: string[]): number[] {
  return tags.flatMap((tag) => /^v(\d+)$/.exec(tag)?.[1] ?? []).map(Number);
}

/** The SHA-256 of the certificate, from `apksigner verify --print-certs`. */
export function readSigner(text: string): string {
  const found = /certificate SHA-256 digest: ([0-9a-f]{64})/.exec(text)?.[1];
  if (!found) throw new Error(`No certificate found in: ${text}`);
  return found;
}

/** Why no phone could install this over what it has, or null. `owner` is the certificate in signer.sha256. */
export function signerRefusal(signer: string, owner: string): string | null {
  return signer === owner.trim() ? null
    : `The APK is signed with another key (${signer.slice(0, 8)}…) than the one in scripts/signer.sha256, so no phone could install the update.`;
}

/** What the APK says it is, from `aapt2 dump badging`. */
export function readBadging(text: string): { app: string; version: number } {
  const [, app, version] = /^package: name='([^']+)' versionCode='(\d+)'/m.exec(text) ?? [];
  if (!app) throw new Error('The APK does not say what it is');
  return { app, version: Number(version) };
}
