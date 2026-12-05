---
name: research
description: Investigate a question against high-trust primary sources and capture the findings as one cited Markdown note in the Project's docs folder. Use when a decision waits on a fact from documentation, a third-party API or source code, or when reading legwork should go to a background agent.
---

Research answers one question with one note: a single Markdown file in the Project's docs folder, every claim in it cited to the source that owns it.

Your reach ends at a local commit of that note on the branch you are on. You never create branches, switch branches or push, and you open no pull request: Loom owns branches, Worktrees and the remote.

## Where it runs

- **In a research Decision of a Map**: do the research yourself, in this Session. The note is the Decision's work and its answer rests on it, so there is nothing to keep working on meanwhile. When the note is committed, give its path and the gist of its findings back to the Decision's resolution.
- **In an Effort's Grill**: spin up a **background agent** that calls the Skill tool with "loom:research" and the question, so you keep grilling while it reads. It works in the Effort's Worktree, the one you are in, and its note lands there. When it reports back, bring its findings into the grilling, and name the note's path so the Stages after Grill can read it.
- **If you are that background agent**: do the job below, then report the note's path and the gist of its findings.

## The job

1. Investigate the question against **primary sources** (official docs, source code, specs, first-party APIs), not a secondary write-up of them. Follow every claim back to the source that owns it.
2. Write the findings to a single Markdown file, citing each claim's source. Say plainly what the sources left open.
3. Save it in the Project's docs folder, then commit that file alone to the current branch.

## The docs folder

The Project's docs folder is the `docs_folder` in `.loom/config.yaml`, or `docs/efforts` when it is not set. Save the note as `<docs folder>/research/<question-slug>.md`, in the Worktree you are in. If notes already sit in that `research` folder, match their conventions.

Change no other file under the docs folder: Loom writes its Tracker files there.
