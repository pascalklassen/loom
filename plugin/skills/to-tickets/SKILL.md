---
name: to-tickets
description: Break a Spec, a plan, or the current conversation into a set of tracer-bullet Tickets, each declaring its blocking edges, and submit them to Loom as a Draft.
disable-model-invocation: true
---

# To Tickets

Break a plan, Spec, or conversation into a set of **Tickets**: tracer-bullet vertical slices, each declaring the Tickets that **block** it.

## Process

### 1. Gather context

Work from whatever is already in the conversation context: Loom puts the Effort's Spec in the prompt. If the user passes a path to a spec file instead, read it in full.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, do so to understand the current state of the code. Ticket titles and descriptions should use the project's domain glossary vocabulary, and respect ADRs in the area you're touching.

Look for opportunities to prefactor the code to make the implementation easier. "Make the change easy, then make the easy change."

### 3. Draft vertical slices

Break the work into **tracer bullet** Tickets.

<vertical-slice-rules>

- Each slice cuts a narrow but COMPLETE path through every layer (schema, API, UI, tests): vertical, NOT a horizontal slice of one layer
- A completed slice is demoable or verifiable on its own
- Each slice is sized to fit in a single fresh context window
- Any prefactoring should be done first

</vertical-slice-rules>

Give each Ticket its **blocking edges**: the other Tickets that must complete before it can start. A Ticket with no blockers can start immediately.

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change (rename a column, retype a shared symbol) whose **blast radius** fans across the whole codebase, so a single edit breaks thousands of call sites at once and no vertical slice can land green. Don't force it into a tracer bullet; sequence it as **expand–contract**. First expand: add the new form beside the old so nothing breaks. Then migrate the call sites over in batches sized by blast radius (per package, per directory), each batch its own Ticket blocked by the expand, keeping the Effort's branch green batch to batch because the old form still exists. Finally contract: delete the old form once no caller remains, in a Ticket blocked by every migrate batch. When even the batches can't stay green alone, fold them into one Ticket: Loom merges a Ticket only once its Ticket Gates pass, so every Ticket has to land green.

### 4. Submit the Tickets to Loom

Order the Tickets blockers-first, so every blocking edge points at an earlier Ticket, then call `mcp__loom__submit_tickets` with the whole list and end your turn. If the tool is not directly callable, load it with ToolSearch. Each entry of `tickets` carries:

- `title`: short descriptive name
- `what_to_build`: the end-to-end behaviour this Ticket makes work, from the user's perspective, not a layer-by-layer implementation list
- `acceptance_criteria`: one entry per criterion, each one checkable on the finished Ticket
- `blocked_by`: the 1-based positions in this list of the Tickets that gate this one, or an empty list when it can start immediately
- `size`: `S`, `M` or `L`, how much work the Ticket is next to the others in the list. Loom turns it into a Usage estimate from what earlier Tickets of that size used, so judge the work, not the time

In every field, avoid specific file paths or code snippets: they go stale fast. Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.

Loom holds the list as a Draft, and the user's review of it is the quiz on your breakdown:

- Does the granularity feel right? (too coarse / too fine)
- Are the blocking edges correct: does each Ticket only depend on Tickets that genuinely gate it?
- Should any Tickets be merged or split further?

When the user sends the Draft back, their comment arrives as the next user message: rework the breakdown and submit the whole list again. Once they approve it, Loom publishes the Tickets.
