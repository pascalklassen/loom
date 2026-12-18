import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { branchPrefix, gitUsername } from "./branch-prefix.ts";

// A dozen git calls a test: past 5 s on a busy Windows machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let repo: string;
const config = (key: string, value: string) =>
  runGit(["config", key, value], { cwd: repo, kind: "write" });
/** A gh that says who is signed in, and counts how often it was asked. */
let asked = 0;
const signedInAs = (login: string | null) => async () => {
  asked += 1;
  return login;
};

beforeEach(async () => {
  repo = await makeRepo("shop");
  asked = 0;
  // The machine's own git config mustn't decide these tests.
  await config("user.name", "");
});
afterEach(() => rmSync(dirname(repo), { recursive: true, force: true }));

test("github.user wins, then user.username", async () => {
  await config("user.username", "ada-l");
  expect(await gitUsername(repo, signedInAs("someone"))).toBe("ada-l");
  await config("github.user", "ada");
  expect(await gitUsername(repo, signedInAs("someone"))).toBe("ada");
});

test("the gh login counts only for a repository on GitHub", async () => {
  await config("user.name", "Ada");
  expect(await gitUsername(repo, signedInAs("ada-gh"))).toBe("Ada");
  expect(asked).toBe(0);

  await runGit(["remote", "add", "origin", "https://github.com/ada/shop.git"], {
    cwd: repo,
    kind: "write",
  });
  expect(await gitUsername(repo, signedInAs("ada-gh"))).toBe("ada-gh");
  expect(await gitUsername(repo, signedInAs(null))).toBe("Ada");
});

test("a user.name that can't be a branch name gives no username", async () => {
  await config("user.name", "Ada Lovelace");
  expect(await gitUsername(repo, signedInAs(null))).toBeNull();
});

test("the prefix is the git username, a custom one, or none", async () => {
  await config("github.user", "ada");
  const gh = signedInAs(null);
  expect(await branchPrefix(repo, { kind: "git-username" }, gh)).toBe("ada");
  expect(await branchPrefix(repo, { kind: "custom", prefix: "team/ada" }, gh)).toBe("team/ada");
  expect(await branchPrefix(repo, { kind: "none" }, gh)).toBeNull();
});
