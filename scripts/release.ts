// Makes a new version of the app and puts it on GitHub, where the phone finds it.
// Usage: npm run release -- "what changed" [--publish]
// Without --publish it does everything but the last step.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readBadging, readSigner, refusal, signerRefusal, versionsOf } from './releaseRules.ts';

const REPO = 'Siddigz/replog';
const APK = 'RepLog.apk';
const TOOLS = `${process.env.ANDROID_HOME ?? '/opt/homebrew/share/android-commandlinetools'}/build-tools/37.0.0`;
process.env.JAVA_HOME ??= '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home';
process.chdir(join(import.meta.dirname, '..'));

const read = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: 'utf8' });
const signer = (apk: string) => readSigner(read(`${TOOLS}/apksigner`, 'verify', '--print-certs', apk));

function stop(reason: string): never {
  console.error(`\nNo release. ${reason}`);
  process.exit(1);
}

/** Shows what the command prints. */
function run(command: string, ...args: string[]): void {
  if (spawnSync(command, args, { stdio: 'inherit' }).status !== 0) stop(`This failed: ${command} ${args[0] ?? ''}`);
}

const args = process.argv.slice(2);
const isReal = args.includes('--publish');
const [notes = '', ...others] = args.filter((arg) => arg !== '--publish');
if (others.length) stop('Put what changed between quotes.');

const { package: app, versionCode: version } = JSON.parse(readFileSync('app.json', 'utf8')).expo.android as
  { package: string; versionCode: number };
const tag = `v${version}`;

read('git', 'fetch', '--quiet', 'origin');
const commit = read('git', 'rev-parse', 'HEAD').trim();
const releases = JSON.parse(read('gh', 'release', 'list', '--repo', REPO, '--limit', '1000', '--json', 'tagName,isLatest')) as
  { tagName: string; isLatest: boolean }[];
const last = releases.find(({ isLatest }) => isLatest)?.tagName;
const reason = refusal({
  notes, version, hasLatest: last !== undefined,
  uncommitted: read('git', 'status', '--porcelain'),
  isOnMain: spawnSync('git', ['merge-base', '--is-ancestor', commit, 'origin/main']).status === 0,
  released: versionsOf(releases.map(({ tagName }) => tagName)),
  hasKey: existsSync('keys/replog.keystore') && existsSync('keys/password'),
});
if (reason) stop(reason);

run('npm', 'test');
run('npm', 'run', 'typecheck');
run('scripts/build-apk.sh');

const built = readBadging(read(`${TOOLS}/aapt2`, 'dump', 'badging', APK));
if (built.app !== app || built.version !== version) stop(`The APK is version ${built.version} of ${built.app}.`);

const wrongKey = signerRefusal(signer(APK), readFileSync('scripts/signer.sha256', 'utf8'));
if (wrongKey) stop(wrongKey);

const folder = mkdtempSync(join(tmpdir(), 'replog-release-'));
// Also after `stop`, which a `finally` would miss.
process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
if (last) {
  read('gh', 'release', 'download', last, '--repo', REPO, '--pattern', APK, '--dir', folder);
  if (signer(join(folder, APK)) !== signer(APK)) stop(`The signing key is not the one of ${last}, so no phone could install the update.`);
}
run('scripts/try-update.sh', APK, ...last ? [join(folder, APK)] : []);

const sha256 = createHash('sha256').update(readFileSync(APK)).digest('hex');
writeFileSync(`${APK}.sha256`, `${sha256}  ${APK}\n`);
if (read('git', 'rev-parse', 'HEAD').trim() !== commit || read('git', 'status', '--porcelain').trim()) {
  stop('The code changed while it was built. Start again when it is committed and pushed.');
}

const publish = [
  'release', 'create', tag, APK, `${APK}.sha256`, '--repo', REPO, '--target', commit,
  '--title', `Version ${version}`, '--notes', notes.trim(), '--latest',
];
if (!isReal) {
  console.log(`\nVersion ${version} is ready, and nothing was published. SHA-256: ${sha256}\nWith --publish this would run:\n`
    + `gh ${publish.map((arg) => (/^[\w./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`)).join(' ')}`);
  process.exit();
}
run('gh', ...publish);

// Asked as the phone does, without signing in.
const answer = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
const seen = await answer.json() as { tag_name?: string; assets?: { name: string; digest: string | null }[] };
if (seen.tag_name !== tag || seen.assets?.find(({ name }) => name === APK)?.digest !== `sha256:${sha256}`) {
  console.error(`\nVersion ${version} is on GitHub, but phones cannot use it yet (status ${answer.status}). Is the repo public?`);
  process.exit(1);
}
console.log(`\nVersion ${version} is out.`);
