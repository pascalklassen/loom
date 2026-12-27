# Loom

Loom is one person's place to think, write and build: pages for what they know,
Projects for what they build, and Claude Code agents working on both.

## Work

**Project**:
A git repository the person has added to Loom.

**Workspace**:
One change in one Project, made in its own Worktree by its Sessions, at most one of them mid-turn (working or needing the person) at a time; it can start with no Session, for the person to work in by hand or to start an agent later. It stays listed after it closes.
_Avoid_: task, job, ticket, effort

**Source**:
The GitHub issue or PR a Workspace was created from, if any. A Workspace made from a PR works on that PR's own branch and lands by merging that PR.
_Avoid_: linked item, ticket

**Main checkout**:
The Project's own folder, the one the person added; it opens read-only in Loom, with the Project's Chats as its threads, so the person edits files only in Workspaces.
_Avoid_: main worktree, repo

**Worktree**:
A Workspace's own checkout of its Project, on its own branch, kept outside every Project; it is removed when the Workspace closes.
_Avoid_: workspace (for the checkout itself)

**Base branch**:
The branch a Workspace starts from and lands back onto. The person picks it when the Workspace is created; it is the Project's default base branch unless they pick another. A Workspace starts from origin's copy of it, fetched as it is created, when origin has one; Landing puts only the Workspace's own change onto it.

**Session**:
One agent conversation. A Workspace's Sessions work in the Workspace's Worktree, and only one of them is mid-turn at a time: working, or waiting on the person to go on.

**Thread**:
A Session as the workbench shows it: a tab of its own, listed in the Threads panel. A Workspace's threads are its Sessions, a Project's threads are its Chats.
_Avoid_: conversation (for the list entry)

**Chat**:
A Session a person starts directly in a Project, outside any Workspace.

**Check**:
The Project's check command, run in a Workspace's Worktree; a green Check gates Landing.

**Landing**:
Putting a Workspace's change onto its base branch as one squash commit, locally or through a PR (one it opens, or its Source PR), however many commits its branch holds.
_Avoid_: merging, shipping

**Workbench**:
Loom's one window: the workspace tree, files, changes and threads together, in groups the person can dock, split and drag, between a rail at each edge.
_Avoid_: app shell, IDE

**Overview**:
A Workspace's or a Project's own page, as a tab: its header and setup, or its folder and Commands, and its threads.
_Avoid_: dashboard, home

**Layout**:
How a Workspace's workbench is arranged: its groups, splits and tabs. The server keeps it per Workspace; a named layout can be restored on any Workspace.

**Draft**:
A file's unsaved edits in the workbench; it survives a reload and is never written until the person saves.
_Avoid_: draft (for a composer's or the commit box's unsent words: those are its words, or the message)

## Workspace lifecycle

**Workspace lifecycle**:
The rules for what each Workspace state means: whether work is in progress, what it becomes after a restart, and which Workspace actions it allows.

**Workspace state**:
Where a Workspace is in its life: creating, setting-up, setup-failed, open, landing, closing, close-failed, closed or failed. How the agent is doing is its Sessions' state, not the Workspace's.

**Workspace action**:
Something a person can do to a Workspace (review its changes, send notes, run, stop or send a Check, save a file, stage, commit, land, close, retry setup, start anyway); the Workspace lifecycle allows or withholds each one, and gives a reason when it withholds.

**Busy**:
A Workspace is busy while work on it is in progress (being created, set up, landed or closed); a Workspace that waits on the person is not busy.
