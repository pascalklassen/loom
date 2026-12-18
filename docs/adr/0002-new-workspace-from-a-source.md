# New Workspace: made from a Source, the agent optional

A Workspace is created from a name, an existing branch, or a GitHub issue or PR (its Source), and its first message is optional, so a Workspace can start with no Session. It starts from origin's copy of its base branch, fetched as it is created, and a branch Loom makes is `<git username>/<slug>` by default. Loom deletes only branches it made: a PR's Workspace works on the PR's own branch and lands by squash-merging that PR.

## Considered options

- **The first message makes the Workspace, as before.** Rejected. One textarea gave the title, the branch and the agent's prompt, so a Workspace couldn't start from an issue, a PR or a branch, or be worked in by hand.
- **Branches named `loom/<slug>`.** Rejected for a personal prefix: the person's git username, resolved per Project (`github.user`, `user.username`, the `gh` login, then `user.name`), or a custom prefix, or none, set in Settings.
- **Start from the local base branch, as before.** Rejected. A local base branch that lags behind origin starts the Workspace on old code.
- **Land a PR's Workspace through a new PR.** Rejected. The PR already exists, so Landing merges it. PRs from forks are refused for now.
- **"Run on" another machine.** Left out. Every Worktree is made on the machine that hosts the server; remote hosts would be their own decision.

## Consequences

- Local Landing fast-forwards the local base branch when it is only behind origin, then puts on it just the Workspace's own change (from where it started to its tip) as one squash commit, so commits origin had never ride along under the Workspace's title.
- Closing a Workspace never deletes a branch it checked out rather than made: an existing branch, or a PR's.
- A branch checked out in the Main checkout or in another Workspace can't be picked, since git checks a branch out in one place only.
- Workspaces made before this keep their `loom/…` branches.
