# Loom

Loom is a personal software factory: a local, single-user app that drives the
installed Claude Code CLI. It runs as an Electron desktop app and serves the same
UI to any browser. Design comes from `docs/decisions/`.

## Building

To start or continue build work, open `docs/plan/README.md`. It names the
current phase and how to work it.

Branch from `dev` and land back on `dev`. `main` changes only through a PR
from `dev` (`docs/decisions/branches.md`).

## UI work

Before building or changing a screen, a component or its copy, read
`docs/STYLEGUIDE.md`. When what it should look like is still open, design it
as three variants first: `/design-variants`.

## Before you change something, read its decision

- Processes, packages, the server entry, the contract, transport →
  `docs/decisions/one-wire.md`
- The HTTP listener, auth, cookies, CSP, Electron window options →
  `docs/decisions/loopback-security.md`
- Where client state lives, data fetching, routing →
  `docs/decisions/frontend-state.md`
- Components, styling, Monaco, diffs, highlighting →
  `docs/decisions/ui-and-editor.md`
- Spawning, stopping or resuming Claude Code; the Agent SDK →
  `docs/decisions/agent-processes.md`
- Sessions, Chats, Transcripts, Session states →
  `docs/decisions/sessions-and-transcripts.md`
- Worktrees: where they live, setup, `.worktreeinclude`, removal, branches →
  `docs/decisions/worktrees.md`
- Workspaces: their states, their Session, setup output, closing →
  `docs/decisions/workspaces.md`
- Landing a workspace: check gate, squash, local merge, PRs through `gh` →
  `docs/decisions/landing.md`
- Push notifications, presence, when a phone is told →
  `docs/decisions/notifications.md`
- Dependencies, build, persistence, lint, tests, packaging →
  `docs/decisions/stack-and-tooling.md`
- Branches (`dev`, a protected `main`), when CI runs →
  `docs/decisions/branches.md`

Where code and a decision differ, the decision holds. Change it by editing the
decision file first, in the same commit.

## Recording a decision

Add `docs/decisions/<subject>.md` in the same shape (Status, Decision, Why, and
Open or Revisit when if there are any), and add one pointer line above.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on pascalklassen/loom-reimagined, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md`, decisions in `docs/decisions/`. See `docs/agents/domain.md`.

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
