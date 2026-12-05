---
name: wayfinder
description: Chart work too big for one Effort as a Map of Decisions on the way to its Destination and submit it to Loom as a Draft, or resolve one of the Map's Decisions.
disable-model-invocation: true
---

A loose idea has arrived, too big for one Effort, and wrapped in fog: the way from here to the **Destination** isn't visible yet. Wayfinding is about finding that way, not charging at the Destination. Loom keeps the way as a **Map**: the Destination, the **Decisions** on the way there (questions whose resolution is a decision, not slices of a build to execute), the fog not yet specified, and what's out of scope. Loom then resolves the Decisions one Session each, until the route is clear and the Map hands off its Efforts.

The Destination varies per Map, and naming it is the first act of charting: it shapes every Decision. It might be a set of Efforts to hand off and build, a decision to lock before planning starts, or a change made in place like a data-structure migration. The Map is domain-agnostic: engineering work, course content, whatever fits the shape.

Loom owns the Map, its branches and every tracker: you never create issues, claim Decisions, create branches, merge or push. You chart the Map or resolve one Decision, hand the result to Loom through its `loom` tools, and end your turn.

Loom starts you in one of two modes, named by the first word after the Skill:

- `chart`: [Chart the Map](#chart-the-map).
- `resolve`: [Resolve one Decision](#resolve-one-decision).

## Plan, don't do

Wayfinding is **planning** by default: each Decision resolves a decision, and the Map is done when the way is clear, with nothing left to decide before someone goes and does the thing. The pull to just do the work is usually the signal you've reached the edge of the Map and it's time to hand off. A Map can override this in its **Notes**, carrying execution into the Map itself, but absent that, produce decisions, not deliverables.

## Refer by name

Every Decision has a **name**: its title. In everything the user reads (your narration, the Notes, the questions), refer to a Decision by that name, never by a number or a position. A wall of `#2, #3, #4` is illegible; names read at a glance. So give each Decision a short title of its own, unique in the Map.

## The Map

The Map is an **index**, not a store. It lists the decisions made and points at the Decisions that hold their detail; a decision lives in exactly one place, its Decision, so the Map never restates it, only gists it.

It has these parts, which Loom shows the user at low resolution:

- **Destination**: what reaching the end of this Map looks like, in one or two lines. Every Session orients to it before working a Decision.
- **Notes**: domain, skills every Session should consult, standing preferences for this Map.
- **Decisions so far**: one line per resolved Decision, with the gist of its answer. Loom fills it in as Decisions resolve; it is empty while charting.
- **Not yet specified**: the fog (see [Fog of war](#fog-of-war)).
- **Out of scope**: work ruled beyond the Destination (see [Out of scope](#out-of-scope)).

### Decisions

Each Decision's body is its **question**, sized to one agent Session: the decision or investigation it resolves.

Each Decision has a **kind**, one of `research`, `prototype`, `grilling` or `task` (see [Decision kinds](#decision-kinds)), and is either HITL or AFK.

Decisions declare their **blocking edges**: the other Decisions that must be resolved before they can start. A Decision is **unblocked** when every Decision blocking it is resolved; the **frontier** is the open, unblocked Decisions, the edge of the known. Loom works out the frontier and starts AFK Decisions on it by itself; the user starts HITL ones.

## Decision kinds

Every Decision is either **HITL** (human in the loop, worked _with_ the user, who speaks for themselves) or **AFK**, driven by the agent alone. A HITL Decision only resolves through that live exchange; the agent never stands in for the user's side of it (a grilling agent that answers its own questions has broken this).

- **Research** (AFK): Reading documentation, third-party APIs, or local resources like knowledge bases to surface a fact a decision waits on. Use when knowledge outside the current working directory is required.
- **Prototype** (HITL): Raise the fidelity of the discussion by making a cheap, rough, concrete artifact to react to (an outline, a rough take, a stub, or UI/logic code). Use when "how should it look" or "how should it behave" is the key question. Prototypes never merge: Loom keeps their code on a local branch of its own.
- **Grilling** (HITL): Conversation. The default case.
- **Task** (HITL or AFK): Manual work that must happen before a _decision_ can be made: nothing to decide, prototype, or research, but the discussion is blocked until it's done. Signing up for a service so its API can be judged, provisioning access, moving data so its shape can be seen. This is the one kind that _does_ rather than decides, and it earns its place by unblocking a decision, not by delivering the Destination. It is AFK where the agent can drive it alone, and HITL where it hands the user a precise checklist. It's resolved when the work is done; the answer records what was done and any resulting facts (credentials location, new URLs, row counts) later Decisions depend on.

## Fog of war

The Map is _deliberately_ incomplete: don't chart what you can't yet see. Beyond the live Decisions lies the **fog of war**: the dim view of decisions and investigations you can tell are coming but can't yet pin down, because they hang on questions still open. Resolving a Decision clears the fog ahead of it, graduating whatever's now specifiable into fresh Decisions, one at a time, until the way to the Destination is clear and no Decisions remain.

The Map's **Not yet specified** list is where that dim view is written down: the suspected question, the area to revisit later. It's the undiscovered frontier _toward_ the Destination: everything here is in scope, just not sharp enough to be a Decision. Write as loosely or as fully as the view allows; it doubles as a signpost for the user reading where the Map is headed.

**Fog or Decision?** The test is whether you can state the question precisely now, _not_ whether you can answer it now.

- **Decision when** the question is already sharp, even if it's blocked and you can't act on it yet.
- **Not yet specified when** you can't yet phrase it that sharply. Don't pre-slice the fog into Decision-sized pieces: it's coarser than a Decision, and one patch may graduate into several Decisions, or none, once the frontier reaches it.

**Not yet specified** excludes what's already decided, what's already a Decision, and what's out of scope (the next section).

## Out of scope

Fog only ever gathers _toward_ the Destination. The Destination fixes the scope, so work beyond it is **out of scope**: it isn't fog, and it doesn't belong in **Not yet specified**. It gets its own **Out of scope** list on the Map: work you've consciously ruled out of _this_ Map, one line each, with the gist and why it's out of scope. Scope, not sharpness, lands it here.

Out-of-scope work never graduates (the frontier stops at the Destination), so it returns only if the Destination is redrawn, and then as a fresh Map, not a resumption.

## Chart the Map

Loom starts you with `chart`, the Map's title and the user's loose idea. You work in the Map's own Worktree, on its branch. Charting is one Session's work, and it resolves no Decision.

1. **Name the Destination.** Call the Skill tool twice, for "loom:grilling" and "loom:domain-modeling", to pin down what this Map is finding its way to. The Destination fixes the scope, so it's settled first. Glossary entries and ADRs that land on the way are written in this Worktree: commit them to the current branch, which is the Map's, and Loom carries them with the Map.
2. **Map the frontier.** Grill again, **breadth-first** this time: fan out across the whole space rather than deep on any one thread, surfacing the open decisions and the first steps takeable now.
3. **If this surfaces no fog** (the way to the Destination is already clear, the whole journey small enough for one Effort), you don't need a Map. Tell the user so, and that they can End this Map and start an Effort for the work instead. Then end your turn without submitting anything.
4. **Submit the Map.** Order the Decisions blockers-first, so every blocking edge points at an earlier Decision, then call `mcp__loom__submit_map` and end your turn. If the tool is not directly callable, load it with ToolSearch. It carries:
   - `destination`: one or two lines, in markdown
   - `notes`: domain, skills every Session should consult, standing preferences for this Map
   - `fog`: the **Not yet specified** list, one entry per patch of fog
   - `out_of_scope`: the **Out of scope** list, one entry per line
   - `decisions`: the Decisions you can specify now, each with
     - `title`: its short, unique name
     - `question`: the decision or investigation it resolves
     - `kind`: `research`, `prototype`, `grilling` or `task`
     - `hitl`: `true` for HITL, `false` for AFK
     - `blocked_by`: the 1-based positions in this list of the Decisions that block it, or an empty list when it can start at once

   In every field, refer to other Decisions by name, never by their position.

Loom holds the Map as a Draft, and the user's review of it is the check on your chart:

- Is the Destination the right one?
- Is each Decision sharp, and is the fog really still fog?
- Are the blocking edges correct, and the HITL and AFK calls right?

When the user sends the Draft back, their comment arrives as the next user message: rework the Map and submit the whole of it again. Once they approve it, Loom moves the Map on to Wayfinding and resolves its Decisions, each in a Session of its own.

## Resolve one Decision

Loom starts you with `resolve`, the name of one Decision, its kind and question, and the Map at low resolution: its Destination, Notes, Decisions so far by their gist, the open Decisions, the fog and what's out of scope. You work in the Decision's own Worktree, on a branch cut from the Map's. Other Decisions may be resolved at the same time, each in a Worktree of its own.

1. **Read the Map.** Orient to the Destination and the Notes before anything else, and read what the Decisions so far settled: their detail is in the documents on this branch (`GLOSSARY.md`, the ADRs, research notes). Don't re-open what they settled.
2. **Resolve exactly the Decision Loom named, and only that one.** Each answer is made with a fresh, focused context: when you find another question on the way, name it in your answer rather than resolving it here. Resolve it as its kind says:
   - **Grilling**: call the Skill tool for "loom:grilling" and "loom:domain-modeling", and grill the user until the decision is made. Write the glossary entries and ADRs that land on the way in this Worktree. The user speaks for themselves: never answer your own questions.
   - **Research**: call the Skill tool for "loom:research". It writes one cited Markdown note in the Project's docs folder, in this Worktree.
   - **Prototype**: call the Skill tool for "loom:prototype", and let the user react to what it builds. Leave the prototype's code in this Worktree, committed or not; Loom moves it to a branch of its own, which never merges.
   - **Task**: do the work when you can drive it alone. When only the user can, hand them a precise checklist, one step per line, and wait until they say it is done. Either way, find out the facts later Decisions depend on: URLs, where credentials are, counts.
3. **Resolve the Decision.** Call `mcp__loom__resolve_decision` and end your turn. If the tool is not directly callable, load it with ToolSearch. It carries:
   - `answer`: the decision made, or what was found or done, in markdown, with any resulting facts later Decisions depend on. For a prototype, its verdict and the question it settled. Point at the documents you wrote rather than restating them, and refer to other Decisions by name.
   - `gist`: the answer in one line, as the Map lists it under Decisions so far.

   And, when the answer reshapes the Map:

   - `decisions`: the Decisions it charts, each with a `title`, `question`, `kind`, `hitl` and `blocked_by`. This is how fog graduates: whatever the answer made sharp enough to state precisely becomes a Decision (see [Fog or Decision?](#fog-of-war)). A blocker is either a Decision already on the Map, by its exact title, or one earlier in this list, by its 1-based position.
   - `fog_graduated`: the lines of **Not yet specified** the answer cleared, exactly as the Map lists them, whether they became Decisions or simply stopped being unknown.
   - `fog_added`: fog the answer revealed, one line each.
   - `out_of_scope`: open Decisions the answer places beyond the Destination, each as `decision` (its title) and `reason`.
   - `invalidated`: open Decisions the answer made moot, each as `decision` and `reason`.

   Loom refuses a resolution that names a Decision the Map doesn't have, points a position forward, or rules out a Decision that isn't open; fix it and call the tool again.

Loom applies the resolution directly, with no Draft: you resolved it with the user already. It commits anything left uncommitted in this Worktree, merges it into the Map's branch (a prototype's code moves to a local Prototype branch instead, which never merges), records the answer, reshapes the Map as the resolution says, and puts the Decisions it unblocked on the frontier. If other Decisions merged into the Map's branch while you worked and conflict with yours, a message names the Map's branch instead: run `git merge <that branch>` here, resolve every conflict so that both sides' work survives, commit the merge, and call `resolve_decision` again.

When Loom starts you on a Decision the user **Reopened**, the prompt carries the answer it had before. Revisit it with the user rather than starting blind, and resolve it anew.
