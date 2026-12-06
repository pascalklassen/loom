<p><img src="public/brand/logo.svg" width="160" alt="Loom"></p>

Loom is a personal software factory: a local app that drives your installed Claude Code, both for open-ended Chats and for taking a piece of work from an idea to a merged change. The vocabulary is in [GLOSSARY.md](GLOSSARY.md) and the decisions behind it in [docs/adr](docs/adr).

Loom is built on [Laravel for Rust](https://laravel.com/rust) with Inertia, React and shadcn/ui, and keeps its data in SQLite.

## Installing it

Loom installs as a desktop app on Windows: download `Loom_<version>_x64-setup.exe` from the newest [Release](https://github.com/pascalklassen/loom/releases/latest) and run it. It installs for you alone, with no admin rights, into `%LOCALAPPDATA%\Loom`, and puts `loom` on your PATH. It still needs git and Claude Code (logged in), and for Projects on GitHub, the `gh` CLI (logged in).

The app runs Loom's server inside itself on port 7420 and shows it in a window of its own. Closing the window keeps Loom and its Sessions running in the tray; **Quit** there stops it, and asks first when a Session is Working or Needs you. The tray also turns **Start with Windows** on and off. Everything it keeps is in `~/.loom` (`LOOM_HOME`): its database, key, log, backups and Profiles. The install folder holds only what an Update replaces.

`loom` on your PATH talks to the installed Loom: `loom start` opens the app, `loom stop` quits it, and `loom profile:add` and the other commands work on its database. A terminal profile that started Claude Code with `loom account:path` now needs `loom profile:path`: Accounts are called Profiles now, and the `account:*` commands are gone.

### Updates

The app looks for a newer Release when it starts and every six hours, and downloads it. The sidebar then says which Version is out, with its Release notes. Nothing installs until you click **Install**: Loom waits until no Session is Working, no Gate is running and no Release is Gating or Publishing, and starts no work by itself meanwhile. **Install now** cuts Working Sessions off instead; they become Interrupted and continue with your next message. The installer then replaces Loom and starts it again.

Before a new Version migrates the database, Loom copies it to `~/.loom/backups/database-<previous version>.sqlite`.

### Going back

There is no rollback in the app, since migrations only run forward. To go back to a Version: quit Loom from the tray, run that Release's installer, and copy its backup over `~/.loom/database.sqlite`. Whatever happened since the Update is lost.

### Moving from a checkout

A Loom you ran from a checkout kept its database in `storage/app/database.sqlite`. Quit it, move that file to `~/.loom/database.sqlite`, and start the app: your Projects, Efforts and Profiles come along. Then give the checkout's `.env` the lines `.env.example` now has (`APP_URL` and `SERVER_PORT` on 7421, and `LOOM_HOME=storage/app/home`), and run `cargo run -- migrate` there for a fresh database of its own.

## Serving it

Loom also runs on a Linux server from a Docker image, `ghcr.io/pascalklassen/loom`, where several people sign in to it from their browsers as Users. [docs/serving.md](docs/serving.md) covers running it, its volume, mounting Projects, a reverse proxy, the first User and upgrading. Users there are not isolated from each other (ADR 0010): only give access to people you would give a shell on that server.

## Running it from a checkout

To work on Loom itself, run it from a checkout. It needs Rust 1.99 or later, Node 22.18 or later, git, and Claude Code (logged in). The `gh` CLI (logged in) is only needed for Projects on GitHub, Loom's own included.

```sh
cp .env.example .env
cargo run -- key:generate
cargo run -- migrate
npm install
npm run build
cargo run            # http://127.0.0.1:7421
```

A checkout's Loom keeps a home of its own (`LOOM_HOME=storage/app/home`) and listens on port 7421, so it never touches the installed Loom's data. Its sidebar shows its Version as `x.y.z-dev`.

On Windows a running `cargo run` holds `target/debug/loom.exe` open, so `cargo test` in the same checkout can't rebuild it. Run the Loom you try changes in from a release build instead, which the tests never touch:

```sh
cargo build --release
target/release/loom
```

To keep it running without a terminal of its own, start it in the background and shut it down later. `stop` asks first when a Session is Working or Needs you; pass `-n` to never be asked and `--force` to shut it down anyway. A Loom you run in a terminal is shut down with Ctrl+C there. Its output goes to `loom.log` in `LOOM_HOME`:

```sh
target/release/loom start
target/release/loom stop
```

`npm run dev` runs the server and Vite together and rebuilds on every change. A rebuild restarts the server, which ends the Claude Code processes it owns: their Sessions become Interrupted and continue with your next message.

`cargo run -p loom-desktop` shows the checkout's Loom in the desktop app's window. That debug build reads the checkout's `.env`, and neither migrates nor looks for Updates.

### Releasing Loom

Loom cuts its own Releases like any other Project's. Its `desktop` Artifact (`.loom/artifacts/desktop.yaml`) builds the installer with `desktop/build-installer.mjs`, signs it, and writes the `latest.json` installed Looms find their Updates through. The signing key is `TAURI_SIGNING_PRIVATE_KEY`, or else `~/.tauri/loom.key`; make a new one with `npx tauri signer generate -w ~/.tauri/loom.key` and put its public half in `desktop/tauri.conf.json`. Keep a copy of the private key somewhere safe: without it, installed Looms can never update again.

## What a Project declares

A Project tells Loom about itself in a `.loom` folder, read from the Project's main checkout:

```
.loom/
  config.yaml            base_branch, parallel_tickets, merge_method, per Stage: skill, permission_mode, model,
                         and versioning (below)
  gates/<name>.yaml      one Gate each: when (ticket, merge or release), run (a shell command), timeout (90s, 10m, 1h)
  artifacts/<name>.yaml  one Artifact each, built for every Release: run, files (`*` and `{version}` allowed), timeout
  worktrees/             where Loom keeps an Effort's Worktrees; git never sees it
```

A Project without the folder still works: its Efforts use the defaults and have no Gates. Loom's own `.loom` is an example.

A Project that cuts Releases says how in a `versioning` block. Without one, Loom never touches its version:

```yaml
versioning:
  scheme: semver           # the only scheme yet; `off` turns Releases off
  source: tag              # where the current Version is read: tag, or the path of one of the files
  tag: v{version}          # how a Version is tagged; `none` for no tags
  release_branch: main     # fast-forwarded to the Base branch for each Release; the Base branch by default
  changelog: CHANGELOG.md  # optional: each Release's notes are added on top
  files:                   # rewritten in the version commit
    - path: Cargo.toml
      kind: cargo          # cargo (also moves Cargo.lock), npm, pyproject
    - path: src/version.py
      pattern: "VERSION = '(.*)'"  # or a regex whose first group is the version
```

Every Gate sees the Bump it checks as `LOOM_BUMP`, and a Release's Gates also see `LOOM_VERSION`, so a Gate such as `cargo semver-checks --release-type $LOOM_BUMP` can check that a Bump is right.

## Checking a change

```sh
cargo fmt --all
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
npm run types:check && npm run check && npm run test:js && npm run build
```

The tests never start the real Claude Code; they drive `tests/support/fake-claude.mjs`, which speaks the same protocol.
