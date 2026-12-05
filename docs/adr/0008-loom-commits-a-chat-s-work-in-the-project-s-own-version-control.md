# Loom commits a Chat's work in the Project's own version control

A Chat in a Project works directly in the Project's folder, so its work ends up committed and published in whatever version control the folder uses: git or SVN, detected from the folder itself. Loom runs those commands, not Claude Code. The user ticks the files and approves a message that a cheap, one-shot Claude Code call drafted, and Loom commits and publishes (push in git, `svn commit` in SVN). When the remote has moved ahead, a Pull is offered (rebase in git, update in SVN), and its conflicts are handed to the Chat.

The obvious alternative was a Skill that tells the Chat's Claude Code to commit and push in the Project's style. That is cheaper to build and needs no `svn` code in Loom, but the result would be a claim, not a fact (ADR 0002). It would also cost a turn of the Chat's own model per commit, and it would depend on the agent picking the right files from a checkout it shares with the user's editor and other Chats. Drafting the message through the Chat's own Session was rejected for the same cost and because an Ended Chat could not do it. Instead, the drafter gets the Chat's exchange since its last Commit, so the message still knows why.

## Consequences

- Loom now runs `svn` for a Chat's Commit and Pull, which ADR 0007 had ruled out entirely. An Effort in a Folder Project still never does: its Snapshots and Merge stay git-only, and committing an Effort's merged Change to SVN remains the user's step.
- Loom runs git and svn without prompting for credentials (`GIT_TERMINAL_PROMPT=0`, `--non-interactive`), so the user's own credential helper or cached SVN login has to work. If it doesn't, Loom shows the error instead of asking.
- Loom never pulls, rebases, updates or force-pushes on its own. A Pull happens only when the user asks for one.
