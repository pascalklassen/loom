# Drive Claude Code directly from Rust

Loom starts the user's installed `claude` CLI itself and speaks its two-way stream-json protocol over stdin and stdout, with one long-lived process per Session and no sidecar. The earlier Loom ran Sessions through a Node sidecar on the TypeScript Agent SDK; with a Rust backend that sidecar would be a second runtime and a second process boundary for the sake of one library, and Rust can hold a child's stdin open and contain its process tree without the trouble PHP had.

## Considered Options

- **A sidecar on the Agent SDK.** Typed, and it tracks protocol changes for us, but it brings Node and an IPC boundary back, and by default it runs its own bundled CLI rather than the one the user is logged in to.
- **One `claude -p` process per turn with static permissions.** Far simpler, but permission requests and questions can't reach the user mid-turn, which a Chat needs.
- **A community Rust crate for the protocol.** None is official, and all are early; the protocol is the most fragile part of Loom, so it should not also be someone else's.

## Consequences

- The control protocol has no published wire spec. Everything Loom knows about it lives in `src/claude`, which ignores any message it doesn't recognise, and is tested against a scripted stand-in (`tests/support/fake-claude.mjs`) whose shapes come from captures of the real CLI.
- A CLI update can change the protocol under Loom. When it does, the fix belongs in `src/claude` and in the stand-in, together.
- Loom relies on the user's own Claude login, so it is a personal tool. Anthropic's terms don't let third parties offer claude.ai login in a product without approval; distributing Loom would need that question answered first.
