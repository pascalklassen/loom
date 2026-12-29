# New Workspace: made from a Source, the agent optional

A Workspace is created from a name, an existing branch, or a Source (a Page, or a GitHub issue or PR), and its first message is optional, so a Workspace can start with no Session. It starts from origin's copy of its base branch, fetched as it is created, and a branch Loom makes is `<git username>/<slug>` by default. Loom deletes only branches it made: a PR's Workspace works on the PR's own branch and lands by squash-merging that PR.

"Start Workspace" on a Page opens New Workspace with the Page picked. Loom, not the agent, keeps the Page up to date, and never in its text: the Page shows a line for each Workspace started from it, with its state and, once it lands, the commit or PR and the Result. If the Page is a Task, Loom moves its Status: to the first one under In progress at the start, to the first one under Done on Landing, and back to the earlier one when the Workspace fails or closes without Landing.

## Considered options

- **The first message makes the Workspace, as before.** Rejected. One textarea gave the title, the branch and the agent's prompt, so a Workspace couldn't start from an issue, a PR or a branch, or be worked in by hand.
- **Branches named `loom/<slug>`.** Rejected for a personal prefix: the person's git username, resolved per Project (`github.user`, `user.username`, the `gh` login, then `user.name`), or a custom prefix, or none, set in Settings.
- **Start from the local base branch, as before.** Rejected. A local base branch that lags behind origin starts the Workspace on old code.
- **Land a PR's Workspace through a new PR.** Rejected. The PR already exists, so Landing merges it. PRs from forks are refused for now.
- **The agent writes the Result into the Page.** Rejected. It can only read a Source from another Project ([ADR 0007](0007-agents-see-one-project.md)), Landing stops it before there is anything to report, and the text is the person's.
- **Several open Workspaces from one Page.** Rejected. One Status can't say how two of them are doing. Work that needs two at once is two Tasks.
- **A setting for which Status Loom picks.** Rejected. The order the person gave the statuses already says it.
- **"Run on" another machine.** Left out. Every Worktree is made on the machine that hosts the server; remote hosts would be their own decision.

## Consequences

- Local Landing fast-forwards the local base branch when it is only behind origin, then puts on it just the Workspace's own change (from where it started to its tip) as one squash commit, so commits origin had never ride along under the Workspace's title.
- Closing a Workspace never deletes a branch it checked out rather than made: an existing branch, or a PR's.
- A branch checked out in the Main checkout or in another Workspace can't be picked, since git checks a branch out in one place only.
- Workspaces made before this keep their `loom/…` branches.
- A Status the person changed wins: closing puts back the earlier one only where Loom's own is still set, and a Task already in the right group isn't moved. Setting that very status again is changing it too. A failed setup moves nothing back, since it can be retried.
- The Status changes in the same transaction as the Workspace itself, so a stop in between leaves both or neither. A Workspace also ends without landing when its Project is deleted for good, or a restore finds its Worktree gone. It never holds up a start, a Landing or a close: a Page that is no Task by then, or is in the Trash, stays as it is. In place of an earlier status that was deleted meanwhile, the Task gets the first one left in that one's group.
- Claude writes the Result from the landed change, in the background. Landing never waits for it; without one, the line shows the commit title. The person can edit it, and their words are never written over. Only a Workspace started from a Page gets one, since only a Page shows it, and one that failed or was cut off by a stop isn't tried again.
- The database itself holds a Page to one open Workspace, so two windows can't both make one. A Workspace whose Project is in the Trash still counts: restoring the Project brings it back open.
- A Workspace keeps only which Page it is from, never its title or text, so it shows the Page as it is now, and carries on once that is deleted.
- Being a Source is not a Mention: it gives the agent no right to change a Page in another Project, so the first message New Workspace writes must not mention the Page.
- When a Source Page changes after the agent read it, the chat says so and the person's next message tells the agent what changed. A turn is never interrupted for it. Changed is what Claude's read of the Page would now say otherwise than Claude knows: its title, its text and a row's values, not its icon or place. Claude's own changes in that chat are known to it, and a Status Loom moved is no news; an Undo of them, a Version that was brought back and another chat's changes are not, and what is changed back is no change. So Loom keeps, for each such chat, the Page as its Claude knows it.
- A Page is private and a repository may not be: the branch and the PR carry the Workspace's name, and never say that it came from a Page.
- Only the person starts a Workspace. An agent can split a spec into Tasks, but has no tool to start one.
