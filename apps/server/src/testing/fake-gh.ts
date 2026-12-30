// A stand-in for the GitHub CLI, for landing tests. git-runner's runGh starts
// it with Node when LOOM_FAKE_GH names this file. Pull requests live in the
// JSON file LOOM_FAKE_GH_STATE names; "GitHub" is the repository's `origin`, a
// bare repository on disk. Merging squashes the head onto the base there, as
// GitHub does. Node strips this file's types itself, so it uses only erasable
// TypeScript.
//
//   pr list --head <b> --base <b> --state open --json number,url --limit 1
//   pr create --head <b> --base <b> --title <t> --body <x>
//   pr view <number|branch> --json <fields>  (also headRefName, baseRefName, isCrossRepository)
//   pr merge <number> --squash --match-head-commit <sha> --subject <t>
//   pr list --search <words> --state open --limit <n> --json <fields>
//   issue list --search <words> --state open --limit <n> --json <fields>
//   issue view <number> --json <fields>
//   repo view --json nameWithOwner
//   api <path of the issues>?<anything>  (every issue with a body, the newest first)
//   api --method POST <path of the issues> --input -  ({ title, body, labels } from stdin)
//
// The state file holds the PRs as a list, or `{ prs, issues, repo, failWith }`:
// open issues, the repository's `owner/name` (loom/shop when absent), and what
// every call prints to stderr as it fails, as a gh signed out or offline does.

import { existsSync, readFileSync } from "node:fs";
import { writeFileAtomic } from "../atomic-file.ts";
import { runGit } from "../git/git-runner.ts";

interface Issue {
  number: number;
  url: string;
  title: string;
  state: "open" | "closed";
  /** For `api`: only issues that have it are listed there. */
  body?: string;
  labels?: string[];
  state_reason?: string | null;
  closed_at?: string | null;
}

interface State {
  prs: PullRequest[];
  issues?: Issue[];
  repo?: string;
  failWith?: string;
}

interface PullRequest {
  number: number;
  url: string;
  head: string;
  base: string;
  title: string;
  body?: string;
  /** From another repository: gh's `isCrossRepository`. */
  fromFork?: boolean;
  state: "open" | "merged";
  mergeCommit: string | null;
}

const statePath = process.env.LOOM_FAKE_GH_STATE;
if (!statePath) fail("LOOM_FAKE_GH_STATE isn't set");
const stored: unknown = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : [];
const state: State = Array.isArray(stored) ? { prs: stored as PullRequest[] } : (stored as State);
if (state.failWith) fail(state.failWith);
const prs = state.prs;
const save = () =>
  writeFileAtomic(statePath, JSON.stringify(Array.isArray(stored) ? prs : state, null, 2));

const [noun, verb, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const at = rest.indexOf(`--${name}`);
  return at < 0 ? undefined : rest[at + 1];
};
const git = async (...args: string[]) =>
  (
    await runGit(["-c", "user.name=GitHub", "-c", "user.email=noreply@github.invalid", ...args], {
      cwd: await origin(),
      kind: "write",
    })
  ).stdout.trim();
const origin = async () =>
  (
    await runGit(["remote", "get-url", "origin"], { cwd: process.cwd(), kind: "read" })
  ).stdout.trim();

/** Whether `title` holds every word of the --search flag, as GitHub's search roughly does. */
const matches = (title: string) =>
  (flag("search") ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => title.toLowerCase().includes(word));
/** An item with only the --json fields, in gh's names. */
const only = (item: Record<string, unknown>) =>
  Object.fromEntries((flag("json") ?? "").split(",").map((field) => [field, item[field]]));
const limit = () => Number(flag("limit") ?? 30);

if (noun === "repo" && verb === "view") {
  print({ nameWithOwner: state.repo ?? "loom/shop" });
  process.exit(0);
}
if (noun === "api") {
  state.issues ??= [];
  const asGithubHas = ({ url, ...issue }: Issue) => ({ ...issue, html_url: url });
  if (process.argv.includes("POST")) {
    const number = state.issues.length + 1;
    const made = JSON.parse(readFileSync(0, "utf8")) as Pick<Issue, "title" | "body" | "labels">;
    const url = `https://github.invalid/loom/shop/issues/${number}`;
    const issue: Issue = { number, url, state: "open", ...made };
    state.issues.push(issue);
    await save();
    print(asGithubHas(issue));
  } else {
    print(
      state.issues
        .filter(({ body }) => body !== undefined)
        .map(asGithubHas)
        .toReversed(),
    );
  }
  process.exit(0);
}
if (noun === "issue") {
  const issues = state.issues ?? [];
  if (verb === "list") {
    print(
      issues
        .filter((issue) => issue.state === "open" && matches(issue.title))
        .slice(0, limit())
        .map((issue) => only({ ...issue })),
    );
  } else if (verb === "view") {
    const issue = issues.find((candidate) => String(candidate.number) === rest[0]);
    if (!issue) fail(`GraphQL: Could not resolve to an issue with the number of ${rest[0]}.`);
    print(only({ ...issue }));
  } else {
    fail(`fake gh doesn't know "issue ${verb}"`);
  }
  process.exit(0);
}
if (noun !== "pr") fail(`fake gh knows only "pr", "issue", "repo" and "api", not ${noun}`);

switch (verb) {
  case "list": {
    if (flag("search") !== undefined) {
      print(
        prs
          .filter((pr) => pr.state === "open" && matches(pr.title))
          .slice(0, limit())
          .map((pr) =>
            only({ ...pr, isCrossRepository: pr.fromFork ?? false, headRefName: pr.head }),
          ),
      );
      break;
    }
    const found = prs.filter(
      (pr) => pr.head === flag("head") && pr.base === flag("base") && pr.state === "open",
    );
    print(found.slice(0, 1).map(({ number, url }) => ({ number, url })));
    break;
  }
  case "create": {
    const number = prs.length + 1;
    const pr: PullRequest = {
      number,
      url: `https://github.invalid/loom/shop/pull/${number}`,
      head: flag("head")!,
      base: flag("base")!,
      title: flag("title")!,
      body: flag("body") ?? "",
      state: "open",
      mergeCommit: null,
    };
    prs.push(pr);
    await save();
    process.stdout.write(`${pr.url}\n`);
    break;
  }
  case "view": {
    const pr = find(rest[0]!);
    const fields = (flag("json") ?? "").split(",");
    const shown: Record<string, unknown> = {};
    for (const field of fields) {
      shown[field] =
        field === "mergeCommit"
          ? pr.mergeCommit
            ? { oid: pr.mergeCommit }
            : null
          : field === "headRefName"
            ? pr.head
            : field === "baseRefName"
              ? pr.base
              : field === "isCrossRepository"
                ? (pr.fromFork ?? false)
                : pr[field as keyof PullRequest];
    }
    print(shown);
    break;
  }
  case "merge": {
    const pr = find(rest[0]!);
    if (!rest.includes("--squash")) fail("fake gh merges only with --squash");
    const head = await git("rev-parse", `refs/heads/${pr.head}`);
    const expected = flag("match-head-commit");
    if (expected && expected !== head) {
      fail(`Head branch was modified. Review and try the merge again.`);
    }
    const baseTip = await git("rev-parse", `refs/heads/${pr.base}`);
    const tree = (await git("merge-tree", "--write-tree", baseTip, head)).split("\n")[0]!;
    const message = [flag("subject") ?? pr.title, flag("body")].filter(Boolean).join("\n\n");
    const commit = await git("commit-tree", tree, "-p", baseTip, "-m", message);
    await git("update-ref", `refs/heads/${pr.base}`, commit, baseTip);
    pr.state = "merged";
    pr.mergeCommit = commit;
    await save();
    break;
  }
  default:
    fail(`fake gh doesn't know "pr ${verb}"`);
}

function find(ref: string): PullRequest {
  const pr = prs.find((candidate) => String(candidate.number) === ref || candidate.head === ref);
  if (!pr) fail(`no pull requests found for ${ref}`);
  return pr;
}

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
