# Two tiers of CI: fast into dev, full into main

A PR into dev runs only `fast`: `pnpm check:changed` on Linux, the checks of the packages it touches and of what depends on them, with their stories. That's the gate for dev, and a PR merges itself once it passes. It also checks the PR's title, which Loom's version comes from. The full suite (`pnpm check` and the desktop journeys on Windows and Linux, the screenshots and the Docker image) runs on the PR of a release candidate into main ([ADR 0027](0027-versions-come-from-pr-titles.md)), nightly on dev when dev has changed (without the screenshots), and by hand. It is main's gate. A push to dev runs nothing, because its PR already ran `fast` on the merge. In CI, a failed test runs again (Vitest twice, Playwright once), and a test that passes only on a retry is reported as flaky, as a warning on the run and its PR.

Both tiers run the check in parts beside each other, a machine for each (`.github/workflows/checks.yml`): format, lint, types and the small packages' tests in one, the server's tests in three, the stories in three for each theme. The desktop journeys run in three shares for each system (`journeys.yml`). A release runs the same parts on both systems before it builds. dev and main still require one check by name, which passes only when every part did. Ten days after the tiers were made, 9,500 tests on one machine took 20 to 28 minutes, hit the job's limit of 30 without a failed test, and showed a failure from the fifth minute only at the end.

The hook before a push runs only the quick part, under a minute. The whole check ran there first and then again in CI, so every push waited for it twice. This holds only while dev requires `fast` with every test in it.

Running the full suite on every PR and every push to dev took 6 to 10 minutes a run, and more than half the runs went red on tests that pass on a rerun. Each small change waited through that two or three times.

The stories' reference pictures are taken in one place: `pictures.yml` takes them again from dev each night, or by hand, and opens one PR with those that changed, for the person to look through. No other PR brings pictures. When each PR took its own, that cost 6 to 10 minutes every time, `fast` never compared them, and two PRs that changed the same screen conflicted in files nobody can merge.

## Considered options

- **Full suite on every PR into dev.** Rejected. It's where the wait was, and most changes can't break what it adds over `fast`.
- **GitHub's merge queue.** Not available: it needs a repository owned by an organization.
- **A higher time limit, or fewer tests.** Rejected for the parts. A limit only hides the wait, and the tests are what lets a PR merge itself. The repository is public, so its machines cost nothing, up to 20 at once.
- **Retries without reporting.** Rejected. A flaky test would hide a real race for good.

## Consequences

A change that breaks only Windows, a desktop journey or the image can reach dev, and so can a look nobody meant. It shows up in that night's run, for a look in the pictures' PR, or on the PR into main, which then has to name the change that broke it. Path rules can skip `docker` (when only docs or the desktop app changed) and `screenshots` (when no web or UI code changed), but never the `check` or `e2e` matrix jobs: a matrix job that is skipped whole never reports the per-OS names main requires. `fast`, `check` and `e2e` run whatever became of their parts, because GitHub takes a skipped check for a passed one.

Before a release candidate, the pictures' PR has to be merged, or `screenshots` is red there.

A PR takes 11 of the 20 machines, so of several PRs pushed at the same moment the later ones wait for a free one. When a part gets slow, it gets one more share in `checks.yml`. On Windows the parts have their temp folder on the checkout's disk: on C: a test that waits for the disk 300 times took 2 to 6 seconds, by how busy the machine was, of the 5 it may take.
