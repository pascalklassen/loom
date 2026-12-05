---
name: retro
description: "Conduct a Retro on a Chat or an Effort from the evidence Loom gathered, and propose Issues to Loom that would improve the Project's environment or Loom itself."
disable-model-invocation: true
---

The user has asked for a **Retro**: a retrospective on a Chat or an Effort that Loom ran. You are suggesting improvements to the coding agent's **environment** to improve future runs, in two places:

- **The Project**: its guidance, checks and tooling.
- **Loom**: the Skills and Stage prompts it ran the work with.

This Session is **read-only**. You read and report; every file stays as it is. Your findings leave as proposed Issues, which the user approves as a Draft before Loom files them.

## Steps

1. Call the Skill tool with "loom:writing-for-agents" for the writing style guide.

2. Read the evidence file Loom's prompt points at, all of it. It holds every Session's Transcript (user messages, assistant text, tool uses and their results, Notices, errored results) and, for an Effort, the Gate runs that failed with their output, the latest Review findings, the Drafts the user sent back with their feedback, and the stuck Tickets. These are the primary sources: every finding rests on something in them.

3. Read the environment the work ran in:
   - **The Project**, when the Retro runs in its folder: `AGENTS.md`, `CLAUDE.md`, `CODING_STANDARDS.md` and the docs they point at, the Gates in `.loom/`, and the check commands (`package.json` or build-tool `lint`/`check`/`test` scripts, pre-commit hooks, CI workflows).
   - **Loom's Skills**: the folder above this Skill's base directory holds every `loom:` Skill. Read the ones the Transcripts invoked.
   - **Loom's Stage prompts**: the user messages Loom wrote to start each Stage, the ones opening with a `/loom:<skill>` call, are in the Transcripts.

4. Look for candidates for improvement in these categories.

- **Navigation**: how easy was it for the agent to find the right files? Are there hidden dependencies between files? Would a **navigation pointer** make it easier? _Use when_ the session took a long time to find a piece of information.
- **Automated checks**: are there automated checks that could catch errors the agent made? Linting, typing, tests, filesystem linters? Read the repo's own check command first (its `package.json`/build-tool `lint`/`check` scripts, its CI workflow), so a check that already exists but sits unwired or silently broken is the finding, not a reinvention. A repo with no **guardrail** (no Gate, no pre-commit hook and no CI job running its lint/typecheck/test command) is itself a finding: an un-linted repo is a standing missed opportunity, not a neutral default. _Use when_ the agent made a mistake an automated check could have caught, a Gate failed late on something a cheaper check catches early, or the repo has no guardrail at all.
- **Coding standards**: should the **reviewer agent** be given a new rule to enforce? Should an existing rule be removed or clarified? Classify the violation first: a **mechanical** one (a fixed syntactic pattern, a banned API, an import shape, a file-location rule) gets a deterministic check, full stop: a custom rule in the repo's own linter, a new pre-commit hook, a new Gate or a new CI job, whichever the repo's language and existing guardrail make cheapest. Default to building the check over writing the rule. Reserve `CODING_STANDARDS.md` for genuine **judgement calls** (cross-file consistency, "matches the surrounding style," anything no guardrail could ever substitute for). _Use when_ the reviewer agent failed to catch a mistake.
- **AGENTS.md**: are there any steering instructions in the Project's `AGENTS.md` or `CLAUDE.md` that should be moved to coding standards (or automated checks) instead? _Use when_ the file is particularly large.
- **Tool economy**: did the agent make expensive tool calls that could be streamlined? Is there any custom tooling (CLI's, MCP's) that is particularly token-inefficient? _Use when_ the agent made an expensive tool call.
- **No-ops**: look for instructions in steering files that don't modify the agent's behavior. _Use when_ the steering files are large and unwieldy.
- **Information access**: look for opportunities to increase the agent's access to information. Teeing dev server logs, readonly access to third-party services. _Use when_ a crucial piece of information was not available to the agent.
- **Loom's Skills and Stage prompts**: did a `loom:` Skill or a Stage prompt steer the agent wrong, leave it guessing, or send it round in circles? Did the user send back a Draft for something the Skill should have asked or done? Judge them with the same `writing-for-agents` levers you'd use on the Project's own documents. _Use when_ the agent's mistake traces back to what Loom told it.

A bug in the Project's own code is the Project's ordinary work, and the user's global `CLAUDE.md` is theirs to keep: both stay out of your findings.

5. Drop every candidate an open Issue already covers. Loom's prompt lists each target's open Issues by number and title.

6. Propose the rest with `mcp__loom__propose_issues`, in order of severity, and end your turn. If the tool is not directly callable, load it with ToolSearch. Each Issue carries:
   - `title`: the improvement, named so it reads well in the Tracker's list.
   - `body`: what went wrong, quoting its evidence from the Transcript (the agent's own words, the tool call, the Gate's output), then the fix you suggest, naming the file, check or Skill it changes. Write it for someone who never saw the Chat or Effort: Loom appends the line that names where it came from.
   - `category`: `bug` when something Loom or the Project ships is broken, `enhancement` otherwise.
   - `target`: `project` for the Project's environment, `loom` for Loom's Skills and prompts. Use only the targets Loom's prompt lists: a finding with no target left to file it in is dropped.

   An empty list is a valid outcome: say so when the work ran as well as its environment allows.

If the user sends the Draft back, their feedback arrives as the next message: rework the findings and propose the whole list again.

## Reference

### Implementation vs Review

Remember that all work goes through two stages: implementation and review. The implementation agent has the most **context pressure**. They are responsible for exploration, writing code, and debugging failures.

The review agent has the least context pressure - it receives a diff, so no exploration needed. It often does not need to write code or debug.

This means that the review agent should be responsible for imposing coding standards, not the implementation agent.

In Loom these are the Stages: an Effort's Tickets are built by `loom:implement` Sessions, and its Review Stage runs `loom:code-review` over the whole change, against the Project's documented standards. The Gates run after both, and Loom runs them, never Claude Code.

### Files

You have access to several files in the repo:

- `CLAUDE.md`/`AGENTS.md`: these files are pushed to the context window of any agent working in this repo. They should be used incredibly sparingly, usually only for **navigation pointers** to other files.
- `CODING_STANDARDS.md`: this file is read during review, not implementation. Add **navigation pointers** to docs folders if the standards file gets more than 1,000 lines long.
- Docs: use docs as references files, pointed to by other files. Look for existing docs before writing new ones.
- Skills: use skills for docs (since their description goes into the agent's context window), or for user-invoked commands. Follow the advice in the `loom:writing-for-agents` skill.
- `.loom/`: the Project's Loom config, its Gates, and its Stage overrides (each Stage's Skill, model and Reasoning level).
