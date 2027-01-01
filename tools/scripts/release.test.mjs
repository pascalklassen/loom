import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  changeOf,
  compare,
  nextCandidate,
  parseTag,
  repository,
  tagOf,
  titleIn,
  titleProblem,
} from "./release.mjs";

/** @param {string[]} tags */
const versions = (...tags) =>
  tags.map((tag) => {
    const version = parseTag(tag);
    if (!version) throw new Error(`${tag} is no version`);
    return version;
  });

/**
 * @param {string[]} released
 * @param {string[]} titles
 * @param {boolean} [firstStable]
 */
const next = (released, titles, firstStable) =>
  tagOf(nextCandidate(versions(...released), titles, firstStable));

describe("a title", () => {
  test("says what its PR changes", () => {
    expect(changeOf("feat: Pages have tabs")).toBe("feature");
    expect(changeOf("feat(web): Pages have tabs")).toBe("feature");
    expect(changeOf("fix: A tab keeps its height")).toBe("other");
    expect(changeOf("fix!: `loom open` is gone")).toBe("breaking");
    expect(changeOf("refactor(cli)!: `loom open` is gone")).toBe("breaking");
    expect(changeOf("Pages have tabs")).toBe("other");
  });

  test("without a prefix that is known is refused", () => {
    expect(titleProblem("feat: Pages have tabs")).toBeNull();
    expect(titleProblem("chore(deps)!: Node 26")).toBeNull();
    for (const title of ["Pages have tabs", "feature: Tabs", "feat:Tabs", "feat: ", "Feat: Tabs"]) {
      expect(titleProblem(title)).toContain(`"${title}"`);
    }
  });

  test("is the body of GitHub's merge commit, or a squashed commit's subject", () => {
    const merge = "Merge pull request #7 from someone/feat";
    expect(titleIn(merge, "feat: Pages have tabs\n\nMore.")).toBe("feat: Pages have tabs");
    expect(titleIn(merge, "")).toBe(merge);
    expect(titleIn("fix: A tab keeps its height", "Why.")).toBe("fix: A tab keeps its height");
  });
});

test("only vX.Y.Z and vX.Y.Z-rc.N are versions", () => {
  for (const tag of ["0.3.0", "v0.3", "v0.3.0-beta.1", "v0.3.0-rc.0", "v0.3.0-rc", "v01.0.0"]) {
    expect(parseTag(tag)).toBeNull();
  }
});

test("versions are in semver's order", () => {
  const ordered = ["v0.2.0", "v0.3.0-rc.2", "v0.3.0-rc.10", "v0.3.0", "v0.3.1-rc.1", "v1.0.0"];
  expect(
    versions(...ordered)
      .toReversed()
      .toSorted(compare)
      .map(tagOf),
  ).toEqual(ordered);
});

describe("the next candidate", () => {
  test("is raised by the biggest change", () => {
    expect(next(["v1.2.3"], ["fix: a", "docs: b"])).toBe("v1.2.4-rc.1");
    expect(next(["v1.2.3"], ["fix: a", "feat: b"])).toBe("v1.3.0-rc.1");
    expect(next(["v1.2.3"], ["fix!: a", "feat: b"])).toBe("v2.0.0-rc.1");
  });

  test("before 1.0.0 stays below it, whatever breaks", () => {
    expect(next(["v0.1.2", "v0.2.0"], ["feat!: a"])).toBe("v0.3.0-rc.1");
  });

  test("counts on while the version stays the same, and starts anew when it grows", () => {
    expect(next(["v1.0.0", "v1.0.1-rc.1"], ["fix: a", "fix: b"])).toBe("v1.0.1-rc.2");
    expect(next(["v1.0.0", "v1.0.1-rc.2"], ["fix: a", "feat: b"])).toBe("v1.1.0-rc.1");
  });

  test("is 1.0.0 once the person asks, and stays so", () => {
    expect(next(["v0.4.0", "v0.5.0-rc.1"], ["feat: a"], true)).toBe("v1.0.0-rc.1");
    expect(next(["v0.4.0", "v0.5.0-rc.1", "v1.0.0-rc.1"], ["fix: a"])).toBe("v1.0.0-rc.2");
    expect(() => next(["v1.0.0"], ["feat: a"], true)).toThrow("past 1.0.0");
  });

  test("needs something new", () => {
    expect(() => next(["v0.2.0"], [])).toThrow("No PR was merged");
  });
});

// Git starts slowly on Windows, and each of these starts it dozens of times.
describe("in a repository", { timeout: 60_000 }, () => {
  /** @type {string} */
  let folder;
  /** @type {string} */
  let clone;
  /** @param {string[]} args */
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: clone,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

  /**
   * Merges a PR of one commit into dev, as GitHub does.
   *
   * @param {string} title
   */
  const land = (title) => {
    git("checkout", "-q", "-B", "work", "dev");
    // What a PR's own commits say doesn't count.
    git("commit", "-q", "--allow-empty", "-m", "feat!: A step on the way");
    git("checkout", "-q", "dev");
    git(
      "merge",
      "-q",
      "--no-ff",
      "-m",
      "Merge pull request #1 from someone/work",
      "-m",
      title,
      "work",
    );
    git("push", "-q", "origin", "dev");
  };
  /** @param {string} commit */
  const mergeIntoMain = (commit) => {
    git("checkout", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "Merge pull request #2 from someone/dev", commit);
    git("push", "-q", "origin", "main");
  };
  /**
   * @param {string} name
   * @param {string} commit
   */
  const tag = (name, commit) => git("push", "-q", "origin", `${commit}:refs/tags/${name}`);
  /** @param {string} branch */
  const candidate = (branch = "origin/dev") => {
    const loom = repository(clone);
    return tagOf(loom.candidate(loom.tags(), git("rev-parse", branch), false).version);
  };

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "loom-release-"));
    clone = join(folder, "clone");
    execFileSync("git", ["init", "-q", "--bare", join(folder, "origin")]);
    execFileSync("git", ["init", "-q", "-b", "main", clone]);
    git("config", "user.name", "Someone");
    git("config", "user.email", "someone@loom.invalid");
    git("remote", "add", "origin", join(folder, "origin"));
    git("commit", "-q", "--allow-empty", "-m", "feat: The start");
    git("branch", "dev");
    // As v0.2.0 is: on main, and not on dev.
    git("commit", "-q", "--allow-empty", "-m", "The first release");
    git("push", "-q", "origin", "main", "dev");
    tag("v0.2.0", "main");
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

  test("a candidate goes to main as the final version, and the next one counts from there", () => {
    land("feat: Tabs");
    expect(candidate()).toBe("v0.3.0-rc.1");
    tag("v0.3.0-rc.1", "dev");
    land("fix: Tabs keep their height");
    expect(candidate()).toBe("v0.3.0-rc.2");
    tag("v0.3.0-rc.2", "dev");
    const good = git("rev-parse", "dev");

    // dev goes on while the candidate is tried out.
    land("fix: Something else");
    mergeIntoMain(good);
    const loom = repository(clone);
    expect(tagOf(loom.final(loom.tags(), git("rev-parse", "main")))).toBe("v0.3.0");
    tag("v0.3.0", "main");
    expect(candidate()).toBe("v0.3.1-rc.1");

    expect(loom.check("v0.3.0-rc.1")).toEqual({ isCandidate: true, since: "v0.2.0" });
    expect(loom.check("v0.3.0-rc.2")).toEqual({ isCandidate: true, since: "v0.3.0-rc.1" });
    expect(loom.check("v0.3.0")).toEqual({ isCandidate: false, since: "v0.2.0" });
  });

  test("a tag the rules don't give is refused", () => {
    land("fix: Tabs keep their height");
    tag("v0.3.0-rc.1", "dev");
    const loom = repository(clone);
    expect(() => loom.check("v0.3.0-rc.1")).toThrow("is v0.2.1-rc.1 by the rules");
    expect(() => loom.check("v0.4.0")).toThrow("There is no version v0.4.0");
  });

  test("main is a final version only right after a candidate, with its files", () => {
    land("feat: Tabs");
    mergeIntoMain("dev");
    const loom = repository(clone);
    expect(() => loom.final(loom.tags(), git("rev-parse", "main"))).toThrow("is no candidate");
    expect(() => candidate("work")).toThrow("A candidate is a commit of dev's");
  });
});
