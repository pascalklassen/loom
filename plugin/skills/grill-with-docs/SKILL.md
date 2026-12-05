---
name: grill-with-docs
description: A relentless interview to sharpen a plan or design, which also creates docs (ADR's and glossary) as we go.
disable-model-invocation: true
---

Call the Skill tool twice, for "loom:grilling" and "loom:domain-modeling".

When the user confirms the shared understanding, stop there and recommend how the Effort leaves Grill:

- **Quick**: this Session can build the agreed design right away, in one sitting, with no Spec and no Tickets.
- **Full**: the work needs a written Spec and Tickets that several Sessions build, because it is large, touches many parts of the codebase, or would lose its way in one Session.

Call `mcp__loom__recommend_route` with the `route` (`quick` or `full`) and a one-line `reason`, tell the user the Effort is ready to leave Grill, and end your turn. Loom shows your recommendation next to the user's two moves, "Write the Spec" and "Implement now"; the user picks one. Either way, the next step is written or built in its own Stage, after the user moves the Effort on in Loom.
