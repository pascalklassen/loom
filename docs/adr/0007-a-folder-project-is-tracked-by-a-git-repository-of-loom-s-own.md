# A Folder Project is tracked by a git repository of Loom's own

A Project whose folder is not a git repository, such as an SVN working copy, still gets Efforts. Loom keeps a git repository for it in its own app data, outside the folder. When an Effort starts, Loom takes a Snapshot of the paths the Project chose into that repository. The Effort's branch and Worktrees live there too, exactly as they would in a git Project. The folder itself is touched only at Merge. Loom takes a fresh Snapshot, merges it into the Effort's branch (a Session resolves any conflict, as for a Ticket), and writes the Effort's Change into the folder. It stops if the folder changed in the meantime.

The alternative was working in the folder directly. Every Session would edit the working copy, Tickets would run one at a time, the Effort's Change would come from Transcripts only, and End could not undo what was already written. It is far less to build, but it gives up what every Stage relies on: isolation, an exact Change, parallel Tickets and a clean End. Running `git init` in the folder would have kept all of that, but it puts a `.git` into a working copy the user may not change, and SVN would see it.

## Consequences

- An Effort never runs `svn` or any other VCS but git. Committing the merged Change to SVN is the user's step. A Chat's Commit is the one place Loom runs `svn` (ADR 0008).
- Only the chosen paths are snapshotted, so a huge tree costs only what is worked on. In each Worktree, the folders that were not snapshotted are linked to the real ones, so the agent can read and build against the whole codebase. A file cannot be a junction, so a file that was not snapshotted is hard-linked instead, or copied when the Worktree is on another drive; a copy does not see later edits in the folder. Claude Code's file tools may not write through those links, so the Effort can only change what was snapshotted. A shell command still can, and that write lands in the real folder untracked.
- `.svn` and `.git` wherever they are, `.loom/worktrees`, anything matched by the folder's `.gitignore` files and the Project's `ignore:` list are never snapshotted.
- A Folder Project has no remote, so its Tracker is the Local Tracker, its Efforts merge locally, and it has no Releases.
