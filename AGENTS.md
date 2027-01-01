# Loom

Loom is a personal software factory: a local, single-user app that drives the
installed Claude Code CLI. It runs as an Electron desktop app and serves the same
UI to any browser.

## Branches

Branch from `dev` and land back on `dev`. `main` changes only through the PR of
a release candidate, see "Releasing".

## Landing a change

One ticket is one PR into `dev`. Open it as soon as the ticket is built and the
tests near the change pass, and set it to merge itself. Don't keep it back to
bundle it with other tickets or to polish how it looks: that is a PR of its own,
right after.

Loom's version comes from the PR's title, so it starts with a prefix: `feat:`
for something new, `fix:`, or another one that `tools/scripts/release.mjs`
lists. Put a `!` before the colon, as in `feat!:`, when something that worked
stops working after the update until the person fixes it by hand, or is lost.
`fast` refuses a title without a prefix: correct the title, then run its failed
jobs again.

A change is done when CI's `fast` check is green on its PR, about five minutes.
Leave the whole of `pnpm check:changed` to it: CI runs the parts beside each
other, and running them here first only doubles the wait. The pre-push hook runs
the quick part: format, lint, types and the small packages' tests.

`gh pr merge --auto --merge` makes the PR land by itself once `fast` is green.
In a cloud session, where only `gh api` works, it is
`gh api -X PUT repos/pascalklassen/loom/pulls/<number>/ccr/auto_merge -f merge_method=merge`.

Why two tiers: `docs/adr/0003-two-tier-ci.md`.

## Releasing

Each step only when the person asks for it. The numbers are worked out, never
picked: `docs/adr/0027-versions-come-from-pr-titles.md`.

1. `pnpm run release candidate` tags `dev`, and the release workflow publishes
   the candidate. With `--dry-run` it only says which version it would be.
2. A bug in it is fixed on `dev`. Then step 1 again.
3. When it is good, push its commit as a branch and open a PR from that into
   `main`, which runs the full suite:
   `git push origin 'v0.3.0-rc.2^{commit}:refs/heads/release/0.3.0'`.
4. Once that is merged, `pnpm run release final` tags `main` as the final
   version.

## UI work

Before building or changing a screen, a component or its copy, read
`docs/STYLEGUIDE.md`. When what it should look like is still open, design it
as three variants first: `/design-variants`. A ticket for UI work lists, in its
acceptance criteria, the story for each state it can reach.

## Decisions

Decisions are ADRs in `docs/adr/`. Before changing what an ADR covers, read it;
where code and an ADR differ, the ADR holds, and changing it means editing it
in the same commit. Format and when to write one: `docs/agents/domain.md`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on pascalklassen/loom, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md`, ADRs in `docs/adr/`. See `docs/agents/domain.md`.

<!-- BEGIN:storybook-skills -->
<!-- Storybook updates this section on upgrade. Remove both markers to keep your own edits. -->

## Storybook

For every change to how the UI looks (you create, change, or delete a component, story, style, theme, or design token), follow these steps in order. First invoke the Storybook skills of steps 1 and 2, before you edit any file. Then follow each skill at its step.

1. `/component-docs`: look up the components to reuse, with their props and usage examples, before you edit any file.
2. `/write-stories`: every component you create or change gets stories, written with the current best practices for this Storybook version and this project.
3. To test stories in the CLI run:
   ```sh
   npx storybook tools test run [files...]   # every story, or these story files
   npx storybook tools test run --changed    # the stories your changes affect
   ```
4. ALWAYS inform the user about the `/ui-review` skill after a change the user can see: "Use the /ui-review skill to see the changed components in Storybook"

<!-- END:storybook-skills -->
