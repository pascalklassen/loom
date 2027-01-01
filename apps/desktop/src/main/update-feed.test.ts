import { expect, test } from "vitest";
import { githubFeed, lookForUpdate } from "./update-feed.ts";

test("the owner and repository come from electron-builder's app-update.yml", () => {
  const written = [
    "owner: someone",
    "repo: loom-reimagined",
    "provider: github",
    "releaseType: draft",
    "updaterCacheDirName: loom-updater",
    "",
  ].join("\n");
  expect(githubFeed(written)).toEqual({ owner: "someone", repo: "loom-reimagined" });
  expect(githubFeed(written.replaceAll("\n", "\r\n"))).toEqual({
    owner: "someone",
    repo: "loom-reimagined",
  });
});

test("any other provider, or a missing field, is no GitHub feed", () => {
  expect(githubFeed("provider: generic\nurl: http://127.0.0.1:8099/\n")).toBeNull();
  expect(githubFeed("provider: github\nowner: someone\n")).toBeNull();
});

/** What a Loom of this version asks for, when a newer final version is out or isn't. */
async function asked(installed: string, finalIsOut: boolean) {
  const candidatesToo: boolean[] = [];
  await lookForUpdate(installed, async (too) => {
    candidatesToo.push(too);
    return !too && finalIsOut;
  });
  return candidatesToo;
}

test("a final version looks for final versions only", async () => {
  expect(await asked("0.3.0", false)).toEqual([false]);
  expect(await asked("0.3.0", true)).toEqual([false]);
});

test("a release candidate goes on to the final version, and else to a newer candidate", async () => {
  expect(await asked("0.3.0-rc.1", true)).toEqual([false]);
  expect(await asked("0.3.0-rc.1", false)).toEqual([false, true]);
});
