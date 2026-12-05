---
name: code-review
description: "Review the changes since a fixed point (an Effort's Base branch, or any commit, branch or tag) along two axes: Standards (does the code follow this repo's documented coding standards?) and Spec (does the code match what the Spec asked for?). Runs both reviews in parallel sub-agents and reports them side by side. Use when the user wants to review an Effort, a branch, work-in-progress changes, or asks to \"review since X\"."
---

Two-axis review of the diff between `HEAD` and a fixed point:

- **Standards**: does the code conform to this repo's documented coding standards?
- **Spec**: does the code faithfully implement the Spec, or on an Effort without one, the design or bug report Loom passes?

Both axes run as **parallel sub-agents** so they don't pollute each other's context, then this skill aggregates their findings and hands them to Loom.

The review is **read-only**: you and both sub-agents read and report, and every file stays as it is. Fixing the findings is a later Session's work.

## Process

### 1. Pin the fixed point

The fixed point is the Base branch the prompt names: Loom reviews an Effort's whole change against it. A prompt that names another fixed point instead (a commit SHA, branch name, tag, `HEAD~5`, etc.) gets that one. If it names none, ask for it.

Capture the diff command once: `git diff <fixed-point>...HEAD` (three-dot, so the comparison is against the merge-base). Also note the list of commits via `git log <fixed-point>..HEAD --oneline`.

Before going further, confirm the fixed point resolves (`git rev-parse <fixed-point>`) and the diff is non-empty. A bad ref or empty diff should fail here, not inside two parallel sub-agents.

### 2. Identify the spec source

Loom puts the Effort's Spec, and its Tickets, in the prompt: that text is the spec source. An Effort without a Spec carries something in its place, and that is the spec source instead:

- **A Quick Effort**: the design agreed in its Grill and the summary of what was built. The Spec axis asks "does this do what we agreed?"
- **A Bug Effort**: the bug report and the summary of the fix. The Spec axis asks "is this bug fixed, and is it locked in by a regression test?"

When the prompt carries none of these, look in this order:

1. A path the user passed as an argument.
2. A spec file under `docs/` or `specs/` matching the branch name or feature.
3. If nothing is found, ask the user where the spec is. If they say there isn't one, the **Spec** sub-agent will skip and report "no spec available".

### 3. Identify the standards sources

Search the repo for every file that documents how code should be written. When `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists, it must be on the list.

On top of whatever the repo documents, the Standards axis always carries the **smell baseline** below: a fixed set of Fowler code smells (_Refactoring_, ch.3) that applies even when a repo documents nothing. Two rules bind it:

- **The repo overrides.** A documented repo standard always wins; where it endorses something the baseline would flag, suppress the smell.
- **Always a judgement call.** Each smell is a labelled heuristic ("possible Feature Envy"), never a hard violation. Like any standard here, skip anything tooling already enforces.

Each smell reads *what it is* → *how to fix*; match it against the diff:

- **Mysterious Name**: a function, variable, or type whose name doesn't reveal what it does or holds. → rename it; if no honest name comes, the design's murky.
- **Duplicated Code**: the same logic shape appears in more than one hunk or file in the change. → extract the shared shape, call it from both.
- **Feature Envy**: a method that reaches into another object's data more than its own. → move the method onto the data it envies.
- **Data Clumps**: the same few fields or params keep travelling together (a type wanting to be born). → bundle them into one type, pass that.
- **Primitive Obsession**: a primitive or string standing in for a domain concept that deserves its own type. → give the concept its own small type.
- **Repeated Switches**: the same `switch`/`if`-cascade on the same type recurs across the change. → replace with polymorphism, or one map both sites share.
- **Shotgun Surgery**: one logical change forces scattered edits across many files in the diff. → gather what changes together into one module.
- **Divergent Change**: one file or module is edited for several unrelated reasons. → split so each module changes for one reason.
- **Speculative Generality**: abstraction, parameters, or hooks added for needs the spec doesn't have. → delete it; inline back until a real need shows.
- **Message Chains**: long `a.b().c().d()` navigation the caller shouldn't depend on. → hide the walk behind one method on the first object.
- **Middle Man**: a class or function that mostly just delegates onward. → cut it, call the real target direct.
- **Refused Bequest**: a subclass or implementer that ignores or overrides most of what it inherits. → drop the inheritance, use composition.

### 4. Spawn both sub-agents in parallel

Issue both sub-agent calls together, in the foreground, and aggregate the reports they return.

**Standards sub-agent prompt** should include:

- The full diff command and commit list.
- The list of standards-source files you found in step 3, **plus the smell baseline from step 3** pasted in full (the sub-agent has no other access to it).
- The brief: "Report, per file/hunk where relevant, (a) every place the diff violates a documented standard: cite the standard (file + the rule); and (b) any baseline smell you spot: name it and quote the hunk. Distinguish hard violations from judgement calls: documented-standard breaches can be hard, but baseline smells are always judgement calls, and a documented repo standard overrides the baseline. Skip anything tooling enforces. Read only: change no file. Under 400 words."
- The **finding shape** below.

**Spec sub-agent prompt** should include:

- The diff command and commit list.
- The spec source: the Spec and Ticket text, or the agreed design or bug report standing in for them, from the prompt pasted in full (the sub-agent has no other access to it), or the path of the spec file.
- The brief: "Report: (a) requirements the spec asked for that are missing or partial; (b) behaviour in the diff that wasn't asked for (scope creep); (c) requirements that look implemented but where the implementation looks wrong. Quote the spec line for each finding. Read only: change no file. Under 400 words."
- The **finding shape** below.

The **finding shape**, pasted into both prompts: "Give each finding a short title, a severity, the detail, and the file and line it sits at when it has one. Severity is `blocker` (the change must not merge as it stands), `important` (should be fixed in this Effort, though the change works without it) or `nit` (optional polish). A judgement call is never a `blocker`."

If the spec is missing, skip the Spec sub-agent and note this in the summary.

### 5. Submit the review to Loom

Call `mcp__loom__submit_review`, then end your turn. If the tool is not directly callable, load it with ToolSearch.

- `findings`: every finding from both reports, the Standards ones first and then the Spec ones, each in the order and at the severity its sub-agent gave it. Each carries the `axis` of the sub-agent that raised it (`standards` or `spec`), its `severity`, `title` and `detail` (verbatim or lightly cleaned, keeping the cited standard or the quoted spec line), and its `file` and `line` when it has them. Do **not** merge or rerank findings, because the two axes are deliberately separate (see _Why two axes_). An empty list tells Loom the review passed.
- `summary`: one line with the total findings per axis, and the worst issue _within each axis_ (if any). Don't pick a single winner across axes: that's the reranking the separation exists to prevent. A skipped Spec axis is named here.

In a session without Loom's tools, present the two reports under `## Standards` and `## Spec` headings instead, and end with the same summary.

## Why two axes

A change can pass one axis and fail the other:

- Code that follows every standard but implements the wrong thing → **Standards pass, Spec fail.**
- Code that does exactly what the Spec asked but breaks the project's conventions → **Spec pass, Standards fail.**

Reporting them separately stops one axis from masking the other.
