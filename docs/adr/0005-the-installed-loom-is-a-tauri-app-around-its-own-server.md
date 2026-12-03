# The installed Loom is a Tauri app around its own server, in one process

Loom is installed as a Tauri 2 desktop app whose Rust side starts Loom's existing HTTP server on a tokio task and opens a window on its localhost URL. The server stays the whole app, and Tauri adds only what a browser tab can't give: an installer, signed updates, a tray icon that keeps Loom and its Sessions running with the window closed, and a single instance.

We kept the server rather than moving the UI onto Tauri's IPC or a custom protocol, because the Inertia pages, cookies and event streams work unchanged over plain HTTP in WebView2. We kept one process rather than shipping `loom.exe` as a sidecar, because a second process can die or linger on its own and leave Claude Code processes behind with no owner. A plain binary with an updater of our own (`self-replace`, or cargo-dist's updater) was cheaper to start, but it would leave Loom as a browser tab and leave signing, downloading, installing and relaunching to code we'd have to get right ourselves.

## Consequences

- The Tauri app is a GUI program with no console, so the `loom` binary stays separate: the CLI and the dev server you run from a checkout.
- Updates are signed with a key Loom's Releases are built with. Losing it means installed copies can never update again.
- Loom's repository is public, because Tauri's updater downloads `latest.json` and the installer from a Release without credentials.
- The updater is the one thing outside `src/factory` that reaches a remote. It only reads Loom's own Releases, and only the desktop app runs it, never an agent.
- Tauri's own drag-and-drop handler is turned off, so HTML5 drag-and-drop works in the window as it does in a browser.
