# A Map merges only its documents, and its Prototypes never merge

A Map builds no code, yet it has a branch and a Worktree of its own, and its Decisions each work in a Worktree branched from it. Its grilling Decisions edit `GLOSSARY.md` and write ADRs, its research Decisions write cited notes, and the Local Tracker writes the Map's own files. All of that lands on the Map's branch, which Loom merges into the Base branch by the Project's usual Merge path, Merge Gates included, before it creates the Efforts the Map hands off. Those Efforts then fork from a Base branch that already carries the language and decisions they rest on. A prototype Decision's code is the exception: Loom moves it to a local `prototype/<map>-<name>` branch that is never merged and never pushed, keeps only its verdict on the Map, and deletes the branch when the Map is Done or Ended.

## Considered Options

- **No branch, with the findings kept in Loom and the Tracker only.** This is simpler, but the glossary and ADR edits that grilling makes would have nowhere to go, and the handed-off Efforts would start from a Base branch that doesn't know the Map's vocabulary.
- **A branch that never merges, which the Efforts fork from.** This avoids a documents-only Merge, but every Effort would carry the same documents into its own Change, and they would conflict with each other once the first one merged.
- **Pushing Prototypes, as Matt Pocock's `prototype` skill does.** Loom is single-user and local, so a pushed Prototype would only add a remote branch for Loom to clean up later. Only Loom touches the remote (ADR 0002), and here it has no reason to.
