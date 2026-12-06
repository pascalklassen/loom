// Stands in for Loom's Defender script in tests. `status` says Defender scans files as they are
// written. `exclude <paths…>` excludes them, writing each path on a line of `fake-defender.log` in
// every Project whose Worktrees it was given, unless one of those Projects holds a file
// `fake-defender-refuses`: then it exits 3, as Defender does when a policy keeps a folder scanned.
import fs from 'node:fs';
import path from 'node:path';

const [action, ...paths] = process.argv.slice(2);

if (action === 'status') {
    process.stdout.write('on\n');
    process.exit(0);
}

const projects = paths
    .filter((given) => given.replaceAll('\\', '/').endsWith('/.loom/worktrees'))
    .map((worktrees) => path.dirname(path.dirname(worktrees)));

if (projects.some((project) => fs.existsSync(path.join(project, 'fake-defender-refuses')))) {
    process.exit(3);
}

for (const project of projects) {
    fs.appendFileSync(path.join(project, 'fake-defender.log'), paths.map((given) => `${given}\n`).join(''));
}
