# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root.
- **`docs/adr/`**: read the ADRs that touch the area you're about to work in.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

Single-context repo:

```
/
├── GLOSSARY.md
└── docs/adr/
    ├── 0001-workspace-tree.md
    └── 0002-….md
```

ADRs are numbered: scan `docs/adr/` for the highest number and add one.

## Recording a decision

Write an ADR only when the decision is hard to reverse, surprising without context, and the result of a real trade-off. Shape: a short title, then one to three sentences saying what was decided and why. Add **Status**, **Considered options** or **Consequences** only when they say something the reader needs.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0001 (Workspace order kept on the server), but worth reopening because…_
