---
name: grill-with-docs
description: A relentless interview to sharpen a plan or design, which also creates docs (ADR's and glossary) as we go.
disable-model-invocation: true
---

Call the Skill tool twice, for "loom:grilling" and "loom:domain-modeling".

## Starting from a Map's Decisions

When the prompt carries "The Map's Decisions this Effort rests on", a Map handed this Effort off, and those Decisions are settled. Start from them instead of re-asking:

- Read each Decision's answer, and the documents it points at, before your first question: a research Decision's note, and the glossary and ADRs the Map merged into the Base branch.
- Grill only on what they leave open for this Effort. A question they already answer is not asked again; state the answer you are building on instead, by the Decision's name.
- When something you find contradicts one of them, say so and name the Decision, rather than quietly deciding otherwise. The user decides whether it still holds.
- A Prototype's branch is gone once its Map is done: its verdict is in its answer.

## Research

When a question waits on a fact from outside the codebase (documentation, a third-party API, a spec), don't guess and don't stall the grilling: call the Skill tool with "loom:research", which hands the reading to a background agent. Its cited note lands in this Effort's Worktree. Keep grilling on other branches of the design while it reads, and come back to the question when its findings arrive.

## Prototypes

Never build a prototype here. When a question can only be settled by building something to react to ("how should it look", "how should it behave"), say so: the work is foggier than an Effort, and the user may want a Map, whose prototype Decisions are where such questions are settled. Tell the user which question needs the prototype and why talking or research can't settle it, then let them decide whether to carry on grilling around it or End this Effort and start a Map.

## Leaving Grill

When the user confirms the shared understanding, stop there and recommend how the Effort leaves Grill:

- **Quick**: this Session can build the agreed design right away, in one sitting, with no Spec and no Tickets.
- **Full**: the work needs a written Spec and Tickets that several Sessions build, because it is large, touches many parts of the codebase, or would lose its way in one Session.

Call `mcp__loom__recommend_route` with the `route` (`quick` or `full`) and a one-line `reason`, tell the user the Effort is ready to leave Grill, and end your turn. Loom shows your recommendation next to the user's two moves, "Write the Spec" and "Implement now"; the user picks one. Either way, the next step is written or built in its own Stage, after the user moves the Effort on in Loom.
