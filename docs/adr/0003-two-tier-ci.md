# Two tiers of CI: fast into dev, full into main

A PR into dev runs only `fast`: `pnpm check:changed` on Linux, the checks of the packages it touches and of what depends on them, with their stories. That's the gate for dev, and a PR merges itself once it passes. The full suite (`pnpm check` and the desktop journeys on Windows and Linux, the screenshots and the Docker image) runs on the PR from dev into main, nightly on dev when dev has changed, and by hand. It is main's gate. A push to dev runs nothing, because its PR already ran `fast` on the merge. In CI, a failed test runs again (Vitest twice, Playwright once), and a test that passes only on a retry is reported as flaky, as a warning on the run and its PR.

Running the full suite on every PR and every push to dev took 6 to 10 minutes a run, and more than half the runs went red on tests that pass on a rerun. Each small change waited through that two or three times.

## Considered options

- **Full suite on every PR into dev.** Rejected. It's where the wait was, and most changes can't break what it adds over `fast`.
- **GitHub's merge queue.** Not available: it needs a repository owned by an organization.
- **Retries without reporting.** Rejected. A flaky test would hide a real race for good.

## Consequences

A change that breaks only Windows, a desktop journey, a screenshot or the image can reach dev. It shows up in that night's run or on the PR into main, which then has to name the change that broke it. Path rules can skip `docker` (when only docs or the desktop app changed) and `screenshots` (when no web or UI code changed), but never the `check` or `e2e` matrix jobs: a matrix job that is skipped whole never reports the per-OS names main requires.
