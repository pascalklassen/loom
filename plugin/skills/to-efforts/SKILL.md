---
name: to-efforts
description: Collapse a Map's resolved Decisions into the Efforts that build its Destination, each with a suggested Route, the Decisions it rests on and its blocking edges, and submit them to Loom as a Draft.
disable-model-invocation: true
---

# To Efforts

Every Decision on the Map is settled and no fog is left: the way to the **Destination** is clear. Collapse the resolved Decisions into **Efforts**: the pieces of work that build the Destination, each declaring the Decisions it **rests on** and the Efforts that **block** it.

A Map plans; it never builds. The Efforts you propose are where the building happens, each travelling its own **Route** from a fresh Session. You only cut the work: Loom creates the Efforts once the user approves them.

## Process

### 1. Gather context

Work from what is already in the conversation context: Loom puts the Map in the prompt, with its Destination, its Notes, what's out of scope and every resolved Decision with its question and answer. Their detail lives in the documents on this branch, which is the Map's: `GLOSSARY.md`, the ADRs, the research notes. Read what an answer points at before you rely on it. A prototype Decision's code sits on the local Prototype branch its answer names; its verdict is what counts, not its code.

Don't re-open what the Decisions settled. If you find a question nobody answered, tell the user rather than deciding it yourself: they can send the Draft back with the answer, or End the Map.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, do so to understand the current state of the code. Effort titles and ideas should use the project's domain glossary vocabulary, and respect ADRs in the area they touch.

### 3. Draft the Efforts

Cut the Destination into Efforts.

<effort-rules>

- Each Effort is a change worth merging on its own: it leaves the Project working, and the user can see what it did
- Each Effort is one Spec's worth of work or less. When an Effort would need more than one Spec, split it; when two would share one Spec, merge them
- Prefactoring the others need comes first, as an Effort of its own
- What the Map ruled out of scope gets no Effort

</effort-rules>

Suggest a **Route** for each, which the user can still change when the Effort leaves Grill:

- `quick`: one Session can build it right after grilling, with no Spec and no Tickets
- `full`: it needs a Spec and Tickets, built over several Sessions
- `bug`: it fixes something broken; its idea is then the bug report: what's broken, steps to reproduce, expected, actual

Give each Effort the **Decisions it rests on**: every resolved Decision whose answer it builds on, whatever its kind. Loom loads each one's answer into the Effort's first prompt, so its Grill starts from what the Map learned rather than re-asking.

Give each Effort its **blocking edges**: the other Efforts that must merge before it can start, because it builds on what they change. An Effort with no blockers starts as soon as Loom creates it; a blocked one waits until its blockers have merged, so it forks from a Base branch that has them.

A Map whose Destination was a decision, not something to build, hands off no Efforts at all. That is a clean end, not a failure.

### 4. Submit the Efforts to Loom

Order the Efforts blockers-first, so every blocking edge points at an earlier Effort, then call `mcp__loom__submit_efforts` with the whole list and end your turn. If the tool is not directly callable, load it with ToolSearch. Each entry of `efforts` carries:

- `title`: short descriptive name
- `idea`: what the Effort builds and why, from the user's perspective, as they would write it when starting an Effort; for a `bug` Route, the bug report
- `route`: `quick`, `full` or `bug`
- `decisions`: the resolved Decisions it rests on, each by its exact title
- `blocked_by`: the 1-based positions in this list of the Efforts that must merge first, or an empty list when it can start at once

Pass an empty `efforts` list when the Map hands off nothing to build.

In every field, refer to Decisions by their name, never by a number, and avoid specific file paths or code snippets: they go stale fast. Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.

Loom refuses a list that names a Decision the Map hasn't resolved, suggests a Route it doesn't know, or points a blocker forward; fix it and call the tool again.

Loom holds the list as a Draft, and the user's review of it is the quiz on your cut:

- Does the granularity feel right? (too coarse / too fine)
- Is each Route the right one?
- Does each Effort rest on the Decisions it needs, and only those?
- Are the blocking edges correct: does each Effort only wait on Efforts that genuinely gate it?

When the user sends the Draft back, their comment arrives as the next user message: rework the cut and submit the whole list again.
