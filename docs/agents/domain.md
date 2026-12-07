# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root.
- **`docs/decisions/`**: read the decision records that touch the area you're about to work in. `AGENTS.md` lists which record covers which area.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

Single-context repo:

```
/
├── GLOSSARY.md
├── AGENTS.md                 ← one pointer line per decision
└── docs/decisions/
    ├── one-wire.md
    └── loopback-security.md
```

Decision records are named by subject, not numbered. There is no `docs/adr/`; don't create one.

## Recording a decision

Write `docs/decisions/<subject>.md` in the shape of the existing records: **Status**, **Decision**, **Why**, and **Open** or **Revisit when** if there are any. Add one pointer line for it in `AGENTS.md` under "Before you change something, read its decision".

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag decision conflicts

If your output contradicts an existing decision record, surface it explicitly rather than silently overriding:

> _Contradicts `docs/decisions/one-wire.md` (single transport), but worth reopening because…_

Where code and a decision differ, the decision holds. To change a decision, edit its file first, in the same commit as the code.
