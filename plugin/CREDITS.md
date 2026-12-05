# Credits

The skills in this plugin are adapted from [Matt Pocock's skills](https://github.com/mattpocock/skills) (version 1.3.1), which are published under the MIT License. They keep his skill names and as much of his text as Loom allows.

One difference runs through every adapted skill: an agent working for Loom never publishes anything and never touches the remote or the issue tracker. Where Matt's skill publishes an issue, opens a PR, creates a branch or reads the tracker, the Loom version hands its result to Loom through one of the `loom` MCP server's tools and ends its turn.

## Skills

| Skill | Status | What changed |
| --- | --- | --- |
| `domain-modeling` | Near-verbatim | Nothing. `GLOSSARY-FORMAT.md` and `ADR-FORMAT.md` are unchanged too. |
| `tdd` | Near-verbatim | Skill cross-references only. `tests.md` and `mocking.md` are unchanged. |
| `pr` | Near-verbatim | Finishes by calling `submit_pr_body`. Its own credits are in [`skills/pr/CREDITS.md`](skills/pr/CREDITS.md). |
| `grilling` | Adapted | Each round is presented with `ask_questions`; Matt's markdown format is the fallback. |
| `grill-with-docs` | Adapted | Calls the `loom:` skills, and stops once the design is agreed, recommending the Quick or Full Route with a one-line reason through `recommend_route`. When a Map hands the Effort off, starts from the Decisions Loom's prompt carries instead of re-asking what they settled. May hand research to a background agent through `loom:research`. Never builds a prototype: when a question needs one, it says the work is foggier than an Effort and may want a Map. |
| `to-spec` | Adapted | Ends in `submit_spec` instead of publishing. The spec template is unchanged. |
| `to-tickets` | Adapted | Ends in `submit_tickets`, which replaces the quiz and the publishing. |
| `implement` | Adapted | Covers review findings, failing Gates and merge conflicts, and a Quick Effort's design agreed in its Grill Session, which ends with a Bump, its reason and a summary. Leaves Review to Loom, and ends in `finish_work`. |
| `code-review` | Adapted | Reviews an Effort's whole change against its Base branch and ends in `submit_review`. On an Effort without a Spec, the Spec axis reviews against the agreed design or the bug report Loom passes. |
| `diagnosing-bugs` | Near-verbatim | Matt's six phases. Starts from the bug report Loom passes, in the Bug Effort's Worktree. The ranked hypotheses go to the user as an `ask_questions` round, carrying on with its own ranking when unanswered. Stops and says so when the fix needs a design, and otherwise ends in `finish_work` with a Bump, its reason and a summary naming the proven cause. `scripts/hitl-loop.template.sh` is unchanged. |
| `wayfinder` | Adapted | Charts a Map in Loom's vocabulary (Map, Decision) and ends in `submit_map`, or resolves exactly the one Decision Loom names, as its kind says, and ends in `resolve_decision`. Every tracker operation, claiming, issue creation, research branch and push is gone: Loom does them. Without fog, it tells the user the work fits one Effort. |
| `to-efforts` | Adapted | Has no counterpart of its own: it is `to-tickets` reshaped for the end of a Map, where Matt's `wayfinder` leaves the way clear and hands off. Collapses the Map's resolved Decisions into Efforts, each with an idea, a suggested Route, the Decisions it rests on and its blocking edges, and ends in `submit_efforts`, which may carry none. The user's review of the Draft is the quiz. |
| `research` | Adapted | Writes one cited note under the Project's docs folder and commits it on the current branch, never creating branches or pushing. Runs in-Session for a Map's research Decision, and as a background agent from an Effort's Grill. |
| `triage` | Adapted | Triages exactly the one Issue Loom names and passes in its prompt, in a Worktree of its own, and ends in `submit_triage` with the category, the state and the comment, which the user approves as a Draft before Loom labels, comments and closes. Showing what needs attention and the quick state override are Loom's own Triage view, the label mapping is fixed, and external pull requests are left out. `AGENT-BRIEF.md` and `OUT-OF-SCOPE.md` lose their pull-request parts. |
| `prototype` | Adapted | `SKILL.md`, `LOGIC.md` and `UI.md` keep Matt's two branches and their rules. Runs in a Map's prototype Decision. "Capture it when done" becomes leaving the code, committed or not, in the Decision's Worktree, where Loom moves it to a local Prototype branch that never merges; nothing is folded into the real code, and the verdict goes into the Decision's resolution. |
| `codebase-design` | Near-verbatim | Nothing. `DEEPENING.md` and `DESIGN-IT-TWICE.md` are unchanged too. |
| `writing-for-agents` | Near-verbatim | Nothing. `SKILL-MECHANICS.md` is unchanged too. |
| `retro` | Adapted | Looks back over a Chat or an Effort from the evidence file Loom writes and points at (its Transcripts, failed Gate runs, Review findings, sent-back Drafts and stuck Tickets), instead of searching session logs. Keeps Matt's categories, judged against the Project's own `AGENTS.md` and `CLAUDE.md` but not the user's global one, and adds Loom's own Skills and Stage prompts as a second target. Never edits a file. Skips what the open Issues Loom lists already cover, and ends in `propose_issues`, each finding an Issue with its quoted evidence, a suggested fix, a category and a target, instead of presenting candidates. |
| `improve-codebase-architecture` | Adapted | Runs as the Architecture scan that opens an Effort's Grill. Matt's exploration step is unchanged, with the direction coming from Loom's prompt. The HTML report becomes a call to `submit_scan`, whose opportunities Loom renders as cards with Mermaid before and after diagrams; `HTML-REPORT.md` becomes `SCAN-REPORT.md`, keeping the card, Mermaid patterns and tone but dropping the hand-built HTML and SVG visuals. A "None of these" with feedback sends the scan round again. Once the user picks, grills the opportunity as `grill-with-docs` does, calling `loom:grilling` and `loom:domain-modeling`, and ends with `recommend_route`. |

Matt's `implement-spec` and `setup-matt-pocock-skills` have no counterpart here: Loom is the orchestrator, and a Project's `.loom/` folder replaces the setup.

## License of the original work

MIT License

Copyright (c) 2026 Matt Pocock

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
