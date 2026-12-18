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

import { existsSync, readFileSync } from "node:fs";
import { writeFileAtomic } from "../atomic-file.ts";
import { runGit } from "../git/git-runner.ts";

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
const prs: PullRequest[] = existsSync(statePath)
  ? (JSON.parse(readFileSync(statePath, "utf8")) as PullRequest[])
  : [];
const save = () => writeFileAtomic(statePath, JSON.stringify(prs, null, 2));

const [noun, verb, ...rest] = process.argv.slice(2);
if (noun !== "pr") fail(`fake gh knows only "pr", not ${noun}`);
const flag = (name: string) => {
  const at = rest.indexOf(`--${name}`);
  return at < 0 ? undefined : rest[at + 1];
};
const git = async (...args: string[]) =>
  (
    await runGit(["-c", "user.name=GitHub", "-c", "user.email=noreply@github.invalid", ...args], {
      cwd: origin,
      kind: "write",
    })
  ).stdout.trim();
const origin = (
  await runGit(["remote", "get-url", "origin"], { cwd: process.cwd(), kind: "read" })
).stdout.trim();

switch (verb) {
  case "list": {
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
