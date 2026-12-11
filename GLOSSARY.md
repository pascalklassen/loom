# Loom

Loom is a personal software factory: one person directs Claude Code agents at
their own git repositories, from the desktop or any browser.

## Work

**Project**:
A git repository the person has added to Loom.

**Workspace**:
One change in one Project, made in its own Worktree by one Session; it stays listed after it closes.
_Avoid_: task, job, ticket, effort

**Worktree**:
A Workspace's own checkout of its Project, on its own branch, kept outside every Project; it is removed when the Workspace closes.
_Avoid_: workspace (for the checkout itself)

**Session**:
One agent conversation. A Workspace's Session works in the Workspace's Worktree.

**Chat**:
A Session a person starts directly in a Project, outside any Workspace.

**Check**:
The Project's check command, run in a Workspace's Worktree; a green Check gates Landing.

**Landing**:
Putting a Workspace's change onto its base branch as one squash commit, locally or through a PR.
_Avoid_: merging, shipping

## Workspace lifecycle

**Workspace lifecycle**:
The rules for what each Workspace state means: whether work is in progress, what it becomes after a restart, and which Workspace actions it allows.

**Workspace state**:
Where a Workspace is in its life: creating, setting-up, setup-failed, open, landing, closing, close-failed, closed or failed. How the agent is doing is its Session's state, not the Workspace's.

**Workspace action**:
Something a person can do to a Workspace (review its changes, send notes, run, stop or send a Check, land, close, retry setup, start anyway); the Workspace lifecycle allows or withholds each one, and gives a reason when it withholds.

**Busy**:
A Workspace is busy while work on it is in progress (being created, set up, landed or closed); a Workspace that waits on the person is not busy.
