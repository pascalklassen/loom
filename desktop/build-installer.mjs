/**
 * Builds the installed Loom for a Release: the NSIS installer, its signature, and the `latest.json`
 * that points installed Looms at it. Loom runs this as the `desktop` Artifact, which gives it
 * LOOM_VERSION and LOOM_RELEASE_NOTES.
 *
 * The installer is signed with the updater's private key: TAURI_SIGNING_PRIVATE_KEY if set, or else
 * the key in ~/.tauri/loom.key. Lose that key and installed Looms can never update again.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { githubRepository, latestJson } from './latest.mjs';

const root = path.resolve(import.meta.dirname, '..');
const desktop = path.join(root, 'desktop');
const manifest = fs.readFileSync(path.join(desktop, 'Cargo.toml'), 'utf8');
const version = process.env.LOOM_VERSION || manifest.match(/^version = "(.+)"$/m)[1];

const env = { ...process.env };
const key = path.join(os.homedir(), '.tauri', 'loom.key');

if (!env.TAURI_SIGNING_PRIVATE_KEY) {
    if (!fs.existsSync(key)) {
        console.error(
            `There is no key to sign the installer with: set TAURI_SIGNING_PRIVATE_KEY, or put it in ${key}.`,
        );
        process.exit(1);
    }

    env.TAURI_SIGNING_PRIVATE_KEY = key;
}

env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= '';

const run = (command, cwd = root) => execSync(command, { cwd, env, stdio: 'inherit' });

run('npm run build');
run('cargo build --release --bin loom');
run('npx --no-install tauri build --bundles nsis --config tauri.bundle.json', desktop);

const bundle = path.join(root, 'target', 'release', 'bundle', 'nsis');
const installer = `Loom_${version}_x64-setup.exe`;
const remote = execSync('git remote get-url origin', { cwd: root }).toString();
const repository = githubRepository(remote);

if (!repository) {
    console.error(`The origin remote isn't on GitHub, so installed Looms couldn't download from it: ${remote}`);
    process.exit(1);
}

const latest = latestJson({
    version,
    notes: process.env.LOOM_RELEASE_NOTES ?? '',
    signature: fs.readFileSync(path.join(bundle, `${installer}.sig`), 'utf8'),
    repository,
    installer,
    date: new Date(),
});

fs.writeFileSync(path.join(bundle, 'latest.json'), `${JSON.stringify(latest, null, 4)}\n`);
console.log(`Built ${installer} and latest.json for ${repository}.`);
