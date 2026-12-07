# Loom

Loom is a personal software factory: a local, single-user app that drives the
installed Claude Code CLI. It runs as an Electron desktop app and serves the same
UI to any browser. This repository is a clean rebuild. Design comes from
`docs/decisions/`; the earlier Loom in `D:\loom` is
retired and is not a source.

## Building

To start or continue build work, open `docs/plan/README.md`. It names the
current phase and how to work it.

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
- Dependencies, build, persistence, lint, tests, packaging →
  `docs/decisions/stack-and-tooling.md`

Where code and a decision differ, the decision holds. Change it by editing the
decision file first, in the same commit.

## Recording a decision

Add `docs/decisions/<subject>.md` in the same shape (Status, Decision, Why, and
Open or Revisit when if there are any), and add one pointer line above.
