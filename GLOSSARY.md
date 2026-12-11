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
