import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readBadging, readSigner, refusal, signerRefusal, versionsOf } from './releaseRules';

const fine = { notes: 'Rest timer is louder.', uncommitted: '', isOnMain: true, version: 4, released: [1, 3], hasLatest: true, hasKey: true };

describe('what stops a release', () => {
  it('lets a good one through, also the first', () => {
    expect(refusal(fine)).toBeNull();
    expect(refusal({ ...fine, version: 1, released: [], hasLatest: false })).toBeNull();
  });

  it.each([
    ['nothing said about what changed', { notes: ' ' }, /what changed/],
    ['more text than the app shows', { notes: 'x'.repeat(1001) }, /1000/],
    ['uncommitted changes', { uncommitted: ' M app.json\n' }, /app\.json/],
    ['a commit that is not in main on GitHub', { isOnMain: false }, /main on GitHub/],
    ['the version of the last release', { version: 3 }, /versionCode.*at least 4/],
    ['an older version', { version: 2 }, /at least 4/],
    ['releases of which none is the latest', { hasLatest: false }, /latest/],
    ['no signing key', { hasKey: false }, /keys/],
  ])('refuses %s', (_, change, text) => {
    expect(refusal({ ...fine, ...change })).toMatch(text);
  });
});

describe('the key that signs', () => {
  const owner = readFileSync(join(import.meta.dirname, 'signer.sha256'), 'utf8');

  it('is written down as apksigner prints it', () => {
    expect(owner).toMatch(/^[0-9a-f]{64}\n$/);
  });

  it('is the only one that is let through', () => {
    expect(signerRefusal(owner.trim(), owner)).toBeNull();
    expect(signerRefusal('ab'.repeat(32), owner)).toMatch(/another key/);
    expect(signerRefusal('', owner)).not.toBeNull();
  });
});

describe('reading what the tools print', () => {
  it('takes the numbers of releases, whatever other tags there are', () => {
    expect(versionsOf(['v12', 'v3', 'engine-1', 'v4-beta'])).toEqual([12, 3]);
  });

  it('finds the certificate', () => {
    expect(readSigner(`Signer #1 certificate DN: CN=RepLog\nSigner #1 certificate SHA-256 digest: ${'ab'.repeat(32)}\n`)).toBe('ab'.repeat(32));
    expect(() => readSigner('DOES NOT VERIFY')).toThrow();
  });

  it('finds the app and its version', () => {
    expect(readBadging("package: name='com.siddigz.replog' versionCode='4' versionName='4' platformBuildVersionName='17'\n"))
      .toEqual({ app: 'com.siddigz.replog', version: 4 });
    expect(() => readBadging('')).toThrow();
  });
});
