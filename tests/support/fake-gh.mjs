// Stands in for the GitHub CLI in tests, for the issues and labels Triage reads and writes, and the
// pull requests Loom merges. It keeps a repository's GitHub in `fake-github.json` in the
// repository's git folder, which a test writes to put a repository on GitHub:
// `{ "issues": [], "labels": [], "pulls": [{ "number": 7, "head": "loom/x" }] }`. Without that file, or for a
// command it doesn't know, it fails as `gh` does for a repository that isn't on GitHub. Each command
// that changes GitHub is logged in the file's `log`, with the `GH_TOKEN` it ran with, or `null` for
// the machine's own login. One that only reads leaves the file alone, so it can't undo a change that
// runs alongside it, as Loom's background read of the Issues might: it is logged, with its token, a
// line of JSON each, in `fake-github-reads.log` beside it.
//
// `api user` needs no repository: it answers for the `GH_TOKEN` it runs with, where a token
// `ghp_<login>` belongs to `<login>` and any other is refused, as GitHub refuses a bad one.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const fail = (message) => {
    process.stderr.write(`${message}\n`);
    process.exit(1);
};

if (args[0] === 'api' && args[1] === 'user') {
    const login = (process.env.GH_TOKEN ?? '').match(/^ghp_([\w-]+)$/)?.[1];
    if (!login) {
        fail('HTTP 401: Bad credentials (https://api.github.com/user)');
    }
    process.stdout.write(JSON.stringify({ login, id: 1 }));
    process.exit(0);
}

let gitDir;
try {
    gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
} catch {
    fail('fake gh: not a git repository');
}

const file = path.join(gitDir, 'fake-github.json');
if (!fs.existsSync(file)) {
    fail('fake gh: this repository is not on GitHub');
}

const github = JSON.parse(fs.readFileSync(file, 'utf8'));
github.issues ??= [];
github.labels ??= [];
github.log ??= [];

const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const all = (flag) => args.flatMap((arg, index) => (arg === flag ? [args[index + 1]] : []));
const stdin = () => (after('--body-file') === '-' ? fs.readFileSync(0, 'utf8') : undefined);
const now = () => new Date(Date.UTC(2026, 11, 1, 10, 0, github.log.length)).toISOString();
const find = (number) => github.issues.find((issue) => issue.number === Number(number)) ?? fail(`no issue ${number}`);
const findPull = (number) =>
    (github.pulls ?? []).find((pull) => pull.number === Number(number)) ?? fail(`no pull request ${number}`);
const save = () => fs.writeFileSync(file, JSON.stringify(github, null, 2));
const shown = (issue) => ({
    number: issue.number,
    title: issue.title,
    body: issue.body ?? '',
    url: `https://github.com/acme/widgets/issues/${issue.number}`,
    createdAt: issue.createdAt ?? now(),
    labels: (issue.labels ?? []).map((name) => ({ name })),
    author: { login: issue.author ?? 'ana' },
    comments: (issue.comments ?? []).map((comment) => ({
        body: comment.body,
        author: { login: comment.author ?? 'loom' },
        createdAt: comment.createdAt ?? now(),
    })),
});

const logged = { args: [...args], token: process.env.GH_TOKEN ?? null };
const [noun, verb, ...rest] = args;

switch (`${noun} ${verb}`) {
    case 'issue list':
        process.stdout.write(JSON.stringify(github.issues.filter((issue) => issue.state !== 'closed').map(shown)));
        break;
    case 'issue view':
        process.stdout.write(JSON.stringify(shown(find(rest[0]))));
        break;
    case 'issue create': {
        const labels = all('--label');
        for (const label of labels) {
            if (!github.labels.includes(label)) {
                fail(`could not add label: '${label}' not found`);
            }
        }
        const number = Math.max(0, ...github.issues.map((issue) => issue.number)) + 1;
        const body = stdin();
        github.issues.push({ number, title: after('--title'), body, labels, comments: [], state: 'open' });
        logged.body = body;
        process.stdout.write(`https://github.com/acme/widgets/issues/${number}\n`);
        break;
    }
    case 'issue edit': {
        const issue = find(rest[0]);
        const add = (after('--add-label') ?? '').split(',').filter(Boolean);
        const remove = (after('--remove-label') ?? '').split(',').filter(Boolean);
        for (const label of add) {
            if (!github.labels.includes(label)) {
                fail(`could not add label: '${label}' not found`);
            }
        }
        issue.labels = [...(issue.labels ?? []).filter((label) => !remove.includes(label)), ...add];
        const body = stdin();
        if (body !== undefined) {
            issue.body = body;
        }
        break;
    }
    case 'issue comment': {
        const body = stdin();
        find(rest[0]).comments.push({ body, author: 'loom', createdAt: now() });
        logged.body = body;
        break;
    }
    case 'issue close': {
        const issue = find(rest[0]);
        issue.state = 'closed';
        issue.stateReason = after('--reason') ?? 'completed';
        break;
    }
    case 'issue reopen':
        find(rest[0]).state = 'open';
        break;
    case 'label list':
        process.stdout.write(JSON.stringify(github.labels.map((name) => ({ name }))));
        break;
    case 'label create':
        github.labels.push(rest[0]);
        break;
    case 'pr create': {
        github.pulls ??= [];
        const number =
            Math.max(0, ...github.issues.map((issue) => issue.number), ...github.pulls.map((pull) => pull.number)) + 1;
        github.pulls.push({
            number,
            head: after('--head'),
            base: after('--base'),
            title: after('--title'),
            body: stdin(),
        });
        process.stdout.write(`https://github.com/acme/widgets/pull/${number}\n`);
        break;
    }
    case 'release view': {
        const release = (github.releases ?? []).find((release) => release.tag === rest[0]) ?? fail('release not found');
        if (after('--json')) {
            process.stdout.write(`https://github.com/acme/widgets/releases/tag/${release.tag}
`);
        }
        break;
    }
    case 'release create':
        github.releases ??= [];
        github.releases.push({
            tag: rest[0],
            draft: args.includes('--draft'),
            notes: after('--notes-file') === '-' ? fs.readFileSync(0, 'utf8') : undefined,
        });
        break;
    case 'release upload':
        break;
    case 'release edit': {
        const release = (github.releases ?? []).find((release) => release.tag === rest[0]) ?? fail('release not found');
        release.draft = !args.includes('--draft=false');
        break;
    }
    case 'pr close':
        findPull(rest[0]).state = 'closed';
        break;
    case 'pr merge': {
        // Lands the pull request's branch on its base, as a fast-forward of the remote's branch.
        const pull = findPull(rest[0]);
        execFileSync('git', ['push', '-q', 'origin', `refs/heads/${pull.head}:refs/heads/${pull.base ?? 'main'}`], {
            stdio: 'ignore',
        });
        break;
    }
    default:
        fail(`fake gh: unsupported command: ${args.join(' ')}`);
}

if (['issue list', 'issue view', 'label list', 'release view'].includes(`${noun} ${verb}`)) {
    fs.appendFileSync(
        path.join(gitDir, 'fake-github-reads.log'),
        `${JSON.stringify(logged)}
`,
    );
} else {
    github.log.push(logged);
    save();
}
