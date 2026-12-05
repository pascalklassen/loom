---
name: improve-codebase-architecture
description: Scan a codebase for Deepening opportunities, hand them to Loom as a report, then grill through whichever one the user picks.
disable-model-invocation: true
---

# Improve Codebase Architecture

Surface architectural friction and propose **Deepening opportunities**: refactors that turn shallow modules into deep ones. The aim is testability and AI-navigability.

Loom runs this as the Architecture scan that opens an Effort's Grill. The scan ends when you hand Loom the opportunities; once the user picks one, this Session grills it into a design and recommends how the Effort leaves Grill.

This command is _informed_ by the project's domain model and built on a shared design vocabulary:

- Call the Skill tool with "loom:codebase-design" for the architecture vocabulary (**module**, **interface**, **depth**, **seam**, **adapter**, **leverage**, **locality**) and its principles (the deletion test, "the interface is the test surface", "one adapter = hypothetical seam, two = real"). Use these terms exactly in every suggestion, and don't drift into "component," "service," "API," or "boundary."
- The domain language in `GLOSSARY.md` gives names to good seams; ADRs in `docs/adr/` record decisions this command should not re-litigate.

## Process

### 1. Explore

**Scope before you scan: YAGNI.** Deepening a module pays off by making future changes to it easier, so put extra weight on the parts of the codebase that have recently changed. Decide *where* to look before you look:

- If the user named a direction (a module, a subsystem, a pain point), take it, and skip the inference below. Loom's prompt carries it after this Skill's name, when the user gave one.
- Otherwise, walk back a good stretch of the commit history (`git log --oneline`) to find the codebase's hot spots, the files and areas that keep coming up, and let those paths pull your attention first. If the changes are scattered with no clear hot spot, widen the net.

Read the project's domain glossary (`GLOSSARY.md`) and any ADRs in the area you're touching first.

Then spawn a sub-agent to walk the codebase. Don't follow rigid heuristics; explore organically and note where you experience friction:

- Where does understanding one concept require bouncing between many small modules?
- Where are modules **shallow**, with an interface nearly as complex as the implementation?
- Where have pure functions been extracted just for testability, but the real bugs hide in how they're called (no **locality**)?
- Where do tightly-coupled modules leak across their seams?
- Which parts of the codebase are untested, or hard to test through their current interface?

Apply the **deletion test** to anything you suspect is shallow: would deleting it concentrate complexity, or just move it? A "yes, concentrates" is the signal you want.

### 2. Hand the opportunities to Loom

Call `mcp__loom__submit_scan` with the ranked `opportunities` and the 1-based position of your `top` recommendation, the one you'd tackle first, then end your turn. If the tool is not directly callable, load it with ToolSearch. Loom renders them as a report in the Transcript, one card per opportunity, and waits for the user's pick.

Each opportunity carries:

- `title`: short, names the deepening (e.g. "Collapse the Order intake pipeline").
- `files`: which files/modules are involved.
- `problem`: why the current architecture is causing friction.
- `change`: plain English description of what would change.
- `benefits`: explained in terms of locality and leverage, and how tests would improve.
- `strength`: `strong`, `worth_exploring` or `speculative`.
- `adr_conflict`, only when the opportunity contradicts an ADR.
- `before` and `after`: Mermaid sources illustrating the shallowness and the deepening.

See [SCAN-REPORT.md](SCAN-REPORT.md) for how to write each field, the diagram patterns, and the tone.

**Use GLOSSARY.md vocabulary for the domain, and the `loom:codebase-design` vocabulary for the architecture.** If `GLOSSARY.md` defines "Order," talk about "the Order intake module," not "the FooBarHandler," and not "the Order service."

**ADR conflicts**: if a candidate contradicts an existing ADR, only surface it when the friction is real enough to warrant revisiting the ADR. Say so in its `adr_conflict` (e.g. _"contradicts ADR-0007, but worth reopening because…"_). Don't list every theoretical refactor an ADR forbids.

Do NOT propose interfaces yet.

### 3. The user's answer

The user's answer arrives as the next message:

- **None of these**, with their feedback: explore again with the feedback as your steer, and call `submit_scan` again with a fresh set.
- **A pick**: Loom names the opportunity to carry, and has already retitled the Effort after it. The opportunities left over are Loom's to keep: it proposes them as Issues the user may file. Carry on with the grilling loop below.

### 4. Grilling loop

Call the Skill tool twice, for "loom:grilling" and "loom:domain-modeling", and walk the decision tree with the user: constraints, dependencies, the shape of the deepened module, what sits behind the seam, what tests survive.

Side effects happen inline as decisions crystallize, keeping the domain model current as you go:

- **Naming a deepened module after a concept not in `GLOSSARY.md`?** Add the term to `GLOSSARY.md`. Create the file lazily if it doesn't exist.
- **Sharpening a fuzzy term during the conversation?** Update `GLOSSARY.md` right there.
- **User rejects the candidate with a load-bearing reason?** Offer an ADR, framed as: _"Want me to record this as an ADR so future architecture reviews don't re-suggest it?"_ Only offer when the reason would actually be needed by a future explorer to avoid re-suggesting the same thing; skip ephemeral reasons ("not worth it right now") and self-evident ones.
- **Want to explore alternative interfaces for the deepened module?** Call the Skill tool with "loom:codebase-design" and use its design-it-twice parallel sub-agent pattern.

**Research.** When a question waits on a fact from outside the codebase (documentation, a third-party API, a spec), don't guess and don't stall the grilling: call the Skill tool with "loom:research", which hands the reading to a background agent. Its cited note lands in this Effort's Worktree. Keep grilling on other branches of the design while it reads, and come back to the question when its findings arrive.

**Prototypes.** Never build a prototype here. When a question can only be settled by building something to react to, say so: the work is foggier than an Effort, and the user may want a Map, whose prototype Decisions are where such questions are settled. Tell the user which question needs the prototype and why talking or research can't settle it, then let them decide whether to carry on grilling around it or End this Effort and start a Map.

### 5. Leaving Grill

When the user confirms the shared understanding, stop there and recommend how the Effort leaves Grill:

- **Quick**: this Session can build the agreed design right away, in one sitting, with no Spec and no Tickets.
- **Full**: the work needs a written Spec and Tickets that several Sessions build, because it is large, touches many parts of the codebase, or would lose its way in one Session.

Call `mcp__loom__recommend_route` with the `route` (`quick` or `full`) and a one-line `reason`, tell the user the Effort is ready to leave Grill, and end your turn. Loom shows your recommendation next to the user's two moves, "Write the Spec" and "Implement now"; the user picks one. Either way, the next step is written or built in its own Stage, after the user moves the Effort on in Loom.
