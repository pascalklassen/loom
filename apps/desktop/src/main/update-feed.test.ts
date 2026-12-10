import { expect, test } from "vitest";
import { githubFeed } from "./update-feed.ts";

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
