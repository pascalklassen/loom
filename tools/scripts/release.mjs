// Loom's version numbers (docs/adr/0027-versions-come-from-pr-titles.md).
// Nobody picks one: git's history and the tags already there give it.
//
//   pnpm run release candidate [1.0.0]   tags dev as the next release candidate
//   pnpm run release final               tags main as the version its candidate was for
//     --dry-run                          says the version and why, and tags nothing
//   node tools/scripts/release.mjs check <tag>      fails unless the rules give this tag
//   node tools/scripts/release.mjs title <title>    fails unless a PR may have this title
//
// The pushed tag starts .github/workflows/release.yml, which runs `check` first. That
// workflow can't push the tag itself: GitHub refuses its token a commit whose workflows
// aren't dev's, as main's often aren't.

import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

/** @typedef {"breaking" | "feature" | "other"} Change */
/** @typedef {{ major: number, minor: number, patch: number, rc: number | null }} Version */
/** @typedef {{ version: Version, commit: string }} Tag */

const types = "feat fix perf refactor style docs test build ci chore revert".split(" ");
const titleShape = new RegExp(`^(${types.join("|")})(?:\\([^()]+\\))?(!)?: \\S`);

/**
 * What a PR changes, by its title. One without a prefix, from before CI asked for them,
 * is `other`.
 *
 * @param {string} title
 * @returns {Change}
 */
export function changeOf(title) {
  const [, type, breaking] = titleShape.exec(title) ?? [];
  if (breaking) return "breaking";
  return type === "feat" ? "feature" : "other";
}

/**
 * What is wrong with a PR's title, or null.
 *
 * @param {string} title
 */
export function titleProblem(title) {
  if (titleShape.test(title)) return null;
  return [
    `This PR's title has no prefix: "${title}"`,
    `Start it with one of ${types.map((type) => `${type}:`).join(" ")}`,
    "and put a ! before the colon when something that worked stops working until the person",
    "fixes it by hand, or is lost: `feat!: …`. Loom's version comes from it (docs/adr/0027).",
    "Then run this check's failed jobs again; they read the new title.",
  ].join("\n");
}

/**
 * A tag's version, or null for a tag that isn't one: vX.Y.Z, or vX.Y.Z-rc.N.
 *
 * @param {string} tag
 * @returns {Version | null}
 */
export function parseTag(tag) {
  const number = "(0|[1-9]\\d*)";
  const match = new RegExp(`^v${number}\\.${number}\\.${number}(?:-rc\\.([1-9]\\d*))?$`).exec(tag);
  if (!match) return null;
  const [, major, minor, patch, rc] = match;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    rc: rc === undefined ? null : Number(rc),
  };
}

/** @param {Version} version */
export function tagOf({ major, minor, patch, rc }) {
  return `v${major}.${minor}.${patch}${rc === null ? "" : `-rc.${rc}`}`;
}

/**
 * Semver's order: a candidate comes before its final version.
 *
 * @param {Version} a
 * @param {Version} b
 */
export function compare(a, b) {
  return (
    a.major - b.major ||
    a.minor - b.minor ||
    a.patch - b.patch ||
    (a.rc ?? Infinity) - (b.rc ?? Infinity) ||
    0
  );
}

/**
 * The next candidate: the last final version, raised by the biggest change since. It never
 * goes below a candidate that is already out, so 1.0.0, once asked for, stays.
 *
 * @param {Version[]} released every version there is
 * @param {string[]} titles of the PRs merged since the last final version
 * @param {boolean} [firstStable] whether the person asks for 1.0.0
 * @returns {Version}
 */
export function nextCandidate(released, titles, firstStable = false) {
  if (titles.length === 0) throw new Error("No PR was merged since the last final version.");
  const last = lastFinal(released);
  if (firstStable && last.major > 0) throw new Error(`${tagOf(last)} is past 1.0.0 already.`);
  const changes = new Set(titles.map(changeOf));
  /** @type {Version[]} */
  const bases = [raise(last, changes)];
  if (firstStable) bases.push({ major: 1, minor: 0, patch: 0, rc: null });
  for (const version of released) {
    if (compare(version, last) > 0) bases.push({ ...version, rc: null });
  }
  const base = highest(bases);
  const candidates = released.filter(
    (version) => version.rc !== null && compare({ ...version, rc: null }, base) === 0,
  );
  return { ...base, rc: Math.max(0, ...candidates.map(({ rc }) => rc ?? 0)) + 1 };
}

/**
 * @param {Version} last
 * @param {Set<Change>} changes
 * @returns {Version}
 */
function raise(last, changes) {
  const { major, minor, patch } = last;
  // Before 1.0.0 nothing is promised yet, so a breaking change raises the minor version.
  if (changes.has("breaking") && major > 0) {
    return { major: major + 1, minor: 0, patch: 0, rc: null };
  }
  if (changes.has("breaking") || changes.has("feature")) {
    return { major, minor: minor + 1, patch: 0, rc: null };
  }
  return { major, minor, patch: patch + 1, rc: null };
}

/** @param {Version[]} versions */
export function lastFinal(versions) {
  const finals = versions.filter(({ rc }) => rc === null);
  if (finals.length === 0) throw new Error("There is no final version to count from.");
  return highest(finals);
}

/** @param {Version[]} versions at least one */
function highest(versions) {
  return versions.reduce((a, b) => (compare(a, b) >= 0 ? a : b));
}

/**
 * The PR's title in a commit of dev's: GitHub puts it in the merge commit's body.
 *
 * @param {string} subject
 * @param {string} body
 */
export function titleIn(subject, body) {
  if (!/^Merge pull request #\d+ from /.test(subject)) return subject;
  return body.trim().split("\n")[0] || subject;
}

/**
 * Loom's repository, as git has it. Tests give it one of their own.
 *
 * @param {string} folder
 */
export function repository(folder) {
  /** @param {string[]} args */
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: folder, encoding: "utf8", maxBuffer: 2 ** 28 });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
    return result.stdout.trim();
  };

  /** Every version on GitHub, whatever tags lie around here. @returns {Tag[]} */
  const tags = () => {
    /** @type {Map<string, string>} */
    const commits = new Map();
    for (const line of git("ls-remote", "--tags", "origin").split("\n")) {
      const [commit = "", ref = ""] = line.split("\t");
      // An annotated tag is listed twice; the second time, as ^{}, with its commit.
      commits.set(ref.replace(/^refs\/tags\//, "").replace(/\^\{\}$/, ""), commit);
    }
    return [...commits].flatMap(([name, commit]) => {
      const version = parseTag(name);
      return version ? [{ version, commit }] : [];
    });
  };

  /**
   * The titles of the PRs merged into dev up to `commit`, since the last final version.
   *
   * @param {Tag[]} among
   * @param {string} commit
   */
  const titlesSince = (among, commit) => {
    const last = tagOf(lastFinal(among.map(({ version }) => version)));
    const since = among.find(({ version }) => tagOf(version) === last)?.commit;
    return git("log", "--first-parent", "--format=%s%x1f%b%x1e", `${since}..${commit}`)
      .split("\x1e")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "")
      .map((entry) => {
        const [subject = "", body = ""] = entry.split("\x1f");
        return titleIn(subject, body);
      });
  };

  /**
   * @param {Tag[]} among
   * @param {string} commit
   * @param {boolean} firstStable
   */
  const candidate = (among, commit, firstStable) => {
    if (!git("rev-list", "--first-parent", "origin/dev").split("\n").includes(commit)) {
      throw new Error(`A candidate is a commit of dev's, and ${commit} isn't.`);
    }
    const titles = titlesSince(among, commit);
    const versions = among.map(({ version }) => version);
    return { version: nextCandidate(versions, titles, firstStable), titles };
  };

  /**
   * The version main's commit is: that of the candidate which was merged to make it.
   *
   * @param {Tag[]} among
   * @param {string} commit
   * @returns {Version}
   */
  const final = (among, commit) => {
    if (!git("rev-list", "--first-parent", "origin/main").split("\n").includes(commit)) {
      throw new Error(`A final version is a commit of main's, and ${commit} isn't.`);
    }
    const [, , merged] = git("rev-list", "--parents", "-n", "1", commit).split(" ");
    const candidates = among.filter((tag) => tag.commit === merged && tag.version.rc !== null);
    if (candidates.length === 0) throw new Error("What main last took in is no candidate.");
    if (git("rev-parse", `${commit}^{tree}`) !== git("rev-parse", `${merged}^{tree}`)) {
      throw new Error("main's files aren't its candidate's.");
    }
    return { ...highest(candidates.map(({ version }) => version)), rc: null };
  };

  return {
    git,
    tags,
    candidate,
    final,

    /**
     * Throws unless the rules give `name` to the commit that has it. Only versions below it
     * count, so that it says the same again once later ones are out.
     *
     * @param {string} name
     */
    check(name) {
      const all = tags();
      const tag = all.find(({ version }) => tagOf(version) === name);
      if (!tag) throw new Error(`There is no version ${name}: it is vX.Y.Z or vX.Y.Z-rc.N.`);
      const before = all.filter(({ version }) => compare(version, tag.version) < 0);
      const isCandidate = tag.version.rc !== null;
      const firstStable = tag.version.major === 1 && name.startsWith("v1.0.0-");
      const given = isCandidate
        ? candidate(before, tag.commit, firstStable).version
        : final(before, tag.commit);
      if (tagOf(given) !== name) {
        throw new Error(`${tag.commit} is ${tagOf(given)} by the rules, not ${name}.`);
      }
      const versions = before.map(({ version }) => version);
      // A candidate's notes start at the one before it, a final version's at the last final.
      const since = tagOf(isCandidate ? highest(versions) : lastFinal(versions));
      return { isCandidate, since };
    },
  };
}

/** @param {string[]} argv */
function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { "dry-run": { type: "boolean", default: false } },
  });
  const [command, argument] = positionals;

  if (command === "title") {
    const problem = titleProblem(argument ?? "");
    if (problem) throw new Error(problem);
    return;
  }

  const loom = repository(process.cwd());
  if (command === "check") {
    const { isCandidate, since } = loom.check(argument ?? "");
    console.log(`${argument} is right. Its notes start at ${since}.`);
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `candidate=${isCandidate}\nsince=${since}\n`);
    }
    return;
  }

  if (command === "candidate" && (argument === undefined || argument === "1.0.0")) {
    loom.git("fetch", "--quiet", "--tags", "origin", "dev");
    const commit = loom.git("rev-parse", "origin/dev");
    const tags = loom.tags();
    const { version, titles } = loom.candidate(tags, commit, argument === "1.0.0");
    const same = tags.find((tag) => tag.commit === commit && tag.version.major === version.major);
    if (same) throw new Error(`dev is ${tagOf(same.version)} already: nothing landed since.`);
    /** @param {Change} change */
    const count = (change) => titles.filter((title) => changeOf(title) === change).length;
    console.log(
      `${titles.length} PRs since the last final version: ` +
        `${count("breaking")} breaking, ${count("feature")} features, ${count("other")} others.`,
    );
    push(tagOf(version), commit);
    return;
  }

  if (command === "final" && argument === undefined) {
    loom.git("fetch", "--quiet", "--tags", "origin", "main");
    const commit = loom.git("rev-parse", "origin/main");
    const tags = loom.tags();
    const name = tagOf(loom.final(tags, commit));
    if (tags.some(({ version }) => tagOf(version) === name)) throw new Error(`${name} is out.`);
    push(name, commit);
    return;
  }

  throw new Error("Usage: pnpm run release candidate [1.0.0] | final [--dry-run]");

  /**
   * @param {string} name
   * @param {string} commit
   */
  function push(name, commit) {
    if (values["dry-run"]) {
      console.log(`${commit} would be ${name}.`);
      return;
    }
    loom.git("push", "--no-verify", "origin", `${commit}:refs/tags/${name}`);
    console.log(`${commit} is ${name}. The release workflow builds it now.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
