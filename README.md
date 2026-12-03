<p><img src="public/brand/logo.svg" width="160" alt="Loom"></p>

Loom is a personal software factory: a local app that drives your installed Claude Code, both for open-ended Chats and for taking a piece of work from an idea to a merged change. The vocabulary is in [GLOSSARY.md](GLOSSARY.md) and the decisions behind it in [docs/adr](docs/adr).

Loom is built on [Laravel for Rust](https://laravel.com/rust) with Inertia, React and shadcn/ui, and keeps its data in SQLite.

## Running it

Loom needs Rust 1.99 or later, Node 22.18 or later, git, the `gh` CLI (logged in), and Claude Code (logged in).

```sh
cp .env.example .env
cargo run -- key:generate
cargo run -- migrate
npm install
npm run build
cargo run            # http://127.0.0.1:7420
```

On Windows a running `cargo run` holds `target/debug/loom.exe` open, so `cargo test` in the same checkout can't rebuild it. Run the Loom you work in from a release build instead, which the tests never touch:

```sh
cargo build --release
target/release/loom
```

To keep Loom running without a terminal of its own, start it in the background and shut it down later. `stop` asks first when a Session is Working or Needs you; pass `-n` to never be asked and `--force` to shut it down anyway. A Loom you run in a terminal is shut down with Ctrl+C there. Its output goes to `loom.log` in `LOOM_HOME` (`~/.loom` by default):

```sh
target/release/loom start
target/release/loom stop
```

`npm run dev` runs the server and Vite together and rebuilds on every change. A rebuild restarts the server, which ends the Claude Code processes it owns: their Sessions become Interrupted and continue with your next message.

## What a Project declares

A Project tells Loom about itself in a `.loom` folder, read from the Project's main checkout:

```
.loom/
  config.yaml        base_branch, parallel_tickets, merge_method, and per Stage: skill, permission_mode, model
  gates/<name>.yaml  one Gate each: when (ticket or merge), run (a shell command), timeout (90s, 10m, 1h)
  worktrees/         where Loom keeps an Effort's Worktrees; git never sees it
```

A Project without the folder still works: its Efforts use the defaults and have no Gates. Loom's own `.loom` is an example.

## Checking a change

```sh
cargo fmt
cargo clippy --all-targets -- -D warnings
cargo test
npm run types:check && npm run check && npm run test:js && npm run build
```

The tests never start the real Claude Code; they drive `tests/support/fake-claude.mjs`, which speaks the same protocol.
