# Versions come from PR titles, and a final version is a candidate that was good

Loom has semver versions with release candidates, and nobody picks the number: `tools/scripts/release.mjs` works it out from the tags and from the titles of the PRs merged into dev since the last final version. The biggest change wins. A `!` before the colon is breaking and raises the major version, `feat` raises the minor one, and anything else the patch. Before 1.0.0 a breaking change raises the minor version. CI refuses a title without a prefix, as part of `fast`.

`pnpm run release candidate` tags dev as `vX.Y.Z-rc.N`. A fix lands on dev and makes the next candidate. When one is good, exactly its commit goes into main, by a PR from a branch of its own, since dev moves on meanwhile; `pnpm run release final` then tags main as `vX.Y.Z`. The tag starts the release workflow, which works the number out again and refuses a tag that isn't it. A PR into main whose commit is no published candidate fails main's checks.

**Breaking** is what stops working after an update until the person fixes it by hand, or is lost: a `loom` command that is gone, a Custom block that no longer runs, another setup for Docker. A new look isn't, nor is a migration that runs by itself. That an older Loom can't write to the database afterwards isn't either: 60 of the first 100 migrations raised the write floor, so nearly every release would be a major one.

1.0.0 is the one number a person asks for, with `pnpm run release candidate 1.0.0`, once updates are to be something to rely on. The candidates after it keep to it.

## Considered options

- **The commits' messages instead of the PRs' titles.** Rejected. A PR's commits say how it came about, such as a fix of what it added itself. Its title says what it changes, and GitHub writes it into the merge commit, so git alone is enough.
- **semantic-release.** Rejected. It releases at each push to a branch, and dev takes up to 120 merges a day.
- **A file for each PR that names its bump, as changesets has.** Rejected. It is made for packages with versions of their own, and says what the title can.
- **Breaking by a migration that raises the write floor.** Rejected, for the count above.
- **The workflow pushes the tags.** Rejected. GitHub refuses a workflow's token a release of a commit whose workflow files differ from the default branch's, as main's do once dev has changed one. So the tag is pushed by whoever asks for the release.

## Consequences

A release whose checks fail has used up its number: the next candidate is one higher. A candidate is a prerelease on GitHub, so an installed final version is never offered one. An installed candidate looks for the final version first (`lookForUpdate` in `apps/desktop/src/main/update-feed.ts`), because electron-updater by itself gives it only further candidates.

The updater reads the releases without signing in to GitHub, so nobody needs the GitHub CLI for it, and the repository has to stay public: a private one would stop every installed Loom from updating. GitHub's public feed also lists a tag that has no release. So while a candidate is being built, or when its checks failed, installed candidates find nothing until it or the next one is published. Final versions aren't affected.

Titles from before this rule have no prefix and count as patches. The first release after v0.2.0 is 0.3.0 all the same, by those that had one.
