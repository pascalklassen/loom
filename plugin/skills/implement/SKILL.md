---
name: implement
description: "Implement a piece of work Loom hands over (a Ticket, review findings, a failing Gate or a merge conflict) and hand it back for its Gates and merge."
disable-model-invocation: true
---

Implement the work Loom describes in the prompt. Loom started you in the right Worktree on the right branch: stay on that branch, in that Worktree, for the whole Session.

Your reach ends at local commits on that branch. Loom owns the rest: branches, Worktrees, the remote (`git push` and `gh` are denied to you by design), the Gates, Review (its own Stage over the Effort's whole change) and every merge into another branch.

## The work

The prompt carries the work, and any Spec or Ticket text it rests on, in one of these forms. State which form it is, and a Ticket's title, before starting. If it is ambiguous, ask.

- **A Ticket**: build what it describes. Done when every acceptance criterion holds.
- **Review findings**: done when every finding is fixed, or named in your summary with the reason it stands.
- **A failing Gate's output**: reproduce the failure where you can and fix its cause. Done when what the output reported no longer fails.
- **A merge conflict**: Loom names the Effort's branch and asks you to merge it into yours. Run `git merge <that branch>` on your current branch, resolve every conflict so that both sides' behaviour survives, and commit the merge. Done when the merge commit exists and no conflict is left.

## How to build it

Call the Skill tool with "loom:tdd" where possible, at pre-agreed seams. The pre-agreed seams are the ones in the Spec's Testing Decisions: the user has already confirmed them.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Commit your work to the current branch.

## Finish

The work is finished when it is done as defined above, the full test suite passes, and `git status` shows a clean working tree with everything committed. Then call `mcp__loom__finish_work` with a `summary` of what changed and end your turn. If the tool is not directly callable, load it with ToolSearch.

Loom then runs the Project's Gates and merges your branch. When a Gate fails or the merge conflicts, a message arrives with the output or the branch to merge: that is new work in one of the forms above, and it ends in `finish_work` again.
