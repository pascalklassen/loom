# A Session's Change comes from its Transcript; a Ticket's and an Effort's from git, frozen when they merge

A Session's Change is built from the patches Claude Code reports with each Edit, MultiEdit and Write result, which Loom records in the Transcript: per file, from before Claude Code's first edit to after its last. A Ticket's and an Effort's Change is git's diff of their branch against where it forked, plus what is uncommitted in their Worktree, and Loom freezes a copy of it when the Ticket merges and when the Effort merges or Ends.

`git diff` is the obvious source for a Session too, but a Chat in a Project runs in the Project's own checkout, shared with the user's editor and other Chats, and a Chat in no Project isn't in a git repository at all, so git would show work that isn't the Session's or nothing. The Transcript is only ever the Session's own work. The price is that a Session's Change misses files changed through Bash (formatters, codegen, `sed`, `git checkout`), and includes edits someone else made to a file between two of Claude Code's edits. Tickets and Efforts have Worktrees of their own, so there git is exact and catches everything. Their branches are deleted once they merge or End, and a squash or rebase merge leaves no commit range to diff, so the Change is frozen at that moment rather than recomputed.

## Consequences

- Sessions recorded before Loom kept Claude Code's patches have no Change; their tool calls show the edit's old and new text without line numbers.
