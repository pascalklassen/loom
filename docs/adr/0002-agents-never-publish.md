# Agents never publish

Inside an Effort, an agent thinks, writes and commits locally, and nothing else: it never pushes, never calls `gh`, and never writes to the issue tracker. It hands its result to Loom through one of Loom's MCP tools and ends its turn, and Loom does what follows itself: publishing the Spec and Ticket issues, creating branches and Worktrees, picking the next Ticket, running Gates, merging, opening the pull request and closing issues. A Spec or a set of Tickets waits as a Draft for the user's approval in between.

This departs from Matt Pocock's skills, which Loom's own skills otherwise mirror as closely as they can: there `to-spec` and `to-tickets` publish issues and `implement-spec` orchestrates branches, worktrees and the pull request from inside the agent. Loom takes those steps over because whatever can run the same way every time should not depend on an agent choosing to do it, and because a step Loom ran is a fact while a step an agent reports is a claim.

## Consequences

- `git push` and `gh` are denied to every Session of an Effort, and the Spec and Ticket text reaches an agent in its prompt, since it can't read the tracker.
- Loom's skills (`plugin/`) can't be Matt's unmodified: each one that published now ends in a handoff tool. Changes to his skills have to be carried over by hand.
- Loom, not an agent, is the orchestrator of the Implement Stage, so `implement-spec` has no counterpart among Loom's skills.
