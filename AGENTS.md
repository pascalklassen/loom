# Loom

Loom is a personal software factory: a local, single-user app that drives the installed Claude Code CLI, for Chats and for Efforts that travel through Stages to a merged change. It is a full-stack Laravel for Rust application with an Inertia + React + TypeScript + Tailwind + shadcn/ui frontend, and SQLite.

Read `GLOSSARY.md` before naming anything, and use its terms in code, tests and UI copy. `docs/adr/` records the decisions a reader would otherwise undo.

## Project Layout

- `src/app.rs` — Application configuration (`Application::configure()`), migrations, auth, routing, and middleware.
- `src/routes/` — Route definitions (`web.rs`, `api.rs`, `channels.rs`).
- `src/http/handlers/` — Request handlers organized by resource.
- `src/http/middleware/` — Application middleware (including `HandleInertiaRequests`).
- `src/models/` — Database models, each with the names of its states.
- `src/claude/` — The only code that knows Claude Code's stream-json protocol (ADR 0001): `protocol.rs` reads and writes messages, `process.rs` owns the child process.
- `src/sessions/` — `SessionHub`: starts, resumes and ends Sessions, records the Transcript, relays Waiting points, and feeds the pages' event streams.
- `src/factory/` — Efforts: Stage moves, Drafts, the parallel Ticket scheduler, Gates, and every git and `gh` command Loom runs itself (ADR 0002). `handoffs.rs` holds the MCP tools agents hand work over with.
- `src/factory/triage.rs` — Triage of a Project's Issues on its GitHub Tracker: reading them, filing Bug reports, labelling, and each Issue's Triage Session in a Worktree of its own, whose documents alone land.
- `src/factory/retros.rs` — Retros: a Session that looks back on a Chat or an Effort from the Project's own folder (or a scratch folder for a Chat with no Project), with the evidence Loom gathers into one file outside the Project, the Trackers it may file Issues to, and the proposed Issues Draft, a Retro's or the Deepening opportunities an Architecture scan's pick left over, whose ticked Issues Loom files through Triage's GitHub helpers.
- `src/factory/maps.rs` — Maps: work too big for one Effort, on a branch and Worktree of their own. Starting, charting, handing off and Ending a Map, with the Effort module's git, Worktree, Gate and Merge helpers.
- `src/updates.rs` — Updates of Loom itself: what the desktop app offers, and when one installs.
- `src/defender.rs` — Defender exclusions: the desktop app's offer to leave Worktrees out of Microsoft Defender's scans (ADR 0011), run through `resources/scripts/defender.ps1`.
- `src/installation.rs` — An installed Loom's folder, home and environment, shared by the desktop app and the installed `loom`.
- `desktop/` — The Tauri app the installer ships, which runs Loom's server in-process (ADR 0005), and the script that builds its installer.
- `plugin/` — Loom's skills, loaded into every Session it starts. Adapted from Matt Pocock's skills; see `plugin/CREDITS.md`.
- `.loom/` — Loom's own Project config and Gates.
- `src/config/` — Application configuration structs.
- `src/console/` — Console commands.
- `database/migrations/` — SQL migrations.
- `resources/js/pages/` — Inertia React page components.
- `tests/` — Feature and direct component tests (`#[laravel::test]`).

## Commands

- Run tests: `cargo test --workspace` (filter by name, e.g. `cargo test posts`)
- Run app commands: `laravel <command>` (e.g. `laravel route:list`, `laravel list`, `laravel migrate`), or `cargo run -- <command>` if the `laravel` CLI is not installed
- Lint Rust: `cargo clippy --workspace --all-targets`
- Format Rust: `cargo fmt --all`
- Typecheck frontend: `npm run types:check`
- Lint/format frontend: `npm run check` / `npm run check:fix`
- Build frontend assets: `npm run build` (or `npm run build:ssr` for SSR)

## Loom's own rules

- Anything that touches a remote or the issue tracker is done by Loom in `src/factory`, never by an agent's prompt or skill.
- A message Claude Code sends that `src/claude/protocol.rs` doesn't recognise is ignored, never an error. When the protocol changes, change `protocol.rs` and `tests/support/fake-claude.mjs` together.
- Change a Session's state before telling Claude Code something that may end the turn: its answer can arrive before the next line runs.
- Tests use `app::testing::create`, which copies a migrated template database for each test. Don't add `refresh_database()`: it fails on Windows paths in this framework version.
- A page learns of changes from `SessionHub::changed` and a Session's stream from `SessionHub::append`. Write to the database through them when a page should see it.

## Conventions

- Check the installed framework docs first. Never guess Laravel for Rust APIs from Laravel PHP or other Rust frameworks—use the `writing-laravel-rust-apps` skill to locate and read the exact Markdown docs for the installed `laravel-rust` version.
- Check sibling files before adding new code and match the application's existing patterns. Be disciplined about creating new folders—organize cleanly by domain, keep a model's factory and policy in the same file as the model, and group small sets of events or listeners together rather than splitting every type into its own file.
- Keep handlers lean and resource-oriented, using standard CRUD actions (`index`, `show`, `create`, `store`, `edit`, `update`, `destroy`). When an operation doesn't fit those verbs, create a focused sub-resource handler module rather than adding custom verb functions to an existing resource.
- Write expressive, direct, idiomatic Rust. Favor clear domain names, short cohesive functions, and shallow structure over layers of indirection (no speculative repositories or abstract wrappers). Use comments sparingly—only for a non-obvious *why*, never to narrate what the code does.
- Keep tests straightforward and focused on app behavior. Write HTTP feature tests (`app.get`, `app.post`, etc.) with subsystem fakes (`queue::fake`, `mail::fake`, etc.), and test jobs, listeners, and scheduled logic directly in their own test files. Verify changes with real tests rather than throwaway scripts, and do not test framework behavior itself.

## Skills

Load the relevant skill under `.agents/skills/` when working on these areas:

- `writing-laravel-rust-apps` — Locating version-matched framework docs, application structure, resource handlers, action functions, and Rust style.
- `database-and-models` — Models, typed queries, relationships, forward-only migrations, schema builder, and factories.
- `validation-and-input` — Typed request bodies (`Valid<T>`), query structs (`Query<T>`), authorization hooks, and custom rules.
- `auth-and-authorization` — Session/request authentication, auth pages, `#[policy]` structs, and permission checks.
- `queues-and-workflows` — Queued jobs, durable workflows, events, listeners, and scheduled tasks.
- `testing-laravel-rust-apps` — Writing feature tests, database/factory/seeder setup, faking subsystems, and testing jobs and scheduled code directly.
- `inertia-frontend` — Building Inertia v3 + React + TypeScript pages, forms, shared props, and Vite Plus assets.
