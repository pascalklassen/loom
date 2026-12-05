# Scan report format

Loom renders the opportunities you pass to `submit_scan` as a report in the Transcript: one card per opportunity, the top recommendation marked, each with a **Carry this one** button. The opportunities you don't carry become proposed Issues, their card written out as the Issue's body, so each card has to stand on its own for a reader who never saw the scan.

## Card

The diagrams carry the weight. Prose is sparse, plain, and uses the glossary terms (from the `loom:codebase-design` skill) without ceremony.

- **`title`**: short, names the deepening (e.g. "Collapse the Order intake pipeline"). It becomes the Effort's title if the user carries it, so name the change, not the problem.
- **`files`**: the paths involved, one per entry.
- **`problem`**: one sentence. What hurts.
- **`change`**: one sentence. What changes.
- **`benefits`**: short bullets, ≤6 words each, one per line. e.g. "Tests hit one interface", "Pricing logic stops leaking", "Delete 4 shallow wrappers".
- **`strength`**: `strong`, `worth_exploring` or `speculative`.
- **`adr_conflict`** (if applicable): one line naming the ADR and why it's worth reopening.
- **`before`** / **`after`**: the centrepiece, rendered side by side. See patterns below.

No paragraphs of explanation. If the diagram needs a paragraph to be understood, redraw the diagram.

## Diagram patterns

Each diagram is a Mermaid source, without the ```` ```mermaid ```` fence. Loom renders it, and shows the source instead when it fails to parse, so keep to plain, widely supported syntax. Pick the pattern that fits the candidate. Mix them. Don't make every diagram look the same. Variety is part of the point.

### Flowchart (the workhorse for dependencies / call flow)

Use a `flowchart` when the point is "X calls Y calls Z, and look at the mess." Style with classDef to colour leakage edges red and the deep module dark.

```
flowchart LR
  A[OrderHandler] --> B[OrderValidator]
  B --> C[OrderRepo]
  C -.leak.-> D[PricingClient]
  classDef leak stroke:#dc2626,stroke-width:2px;
  class C,D leak
```

### Deep module as a subgraph

When the "after" should feel like one thick-bordered deep module with greyed-out internals, draw the module as a `subgraph`, the callers outside it pointing only at its interface node, and the absorbed internals inside it, faded with a classDef.

### Sequence (good for round-trips)

Sequence diagrams work well for "before: 6 round-trips; after: 1."

### Call-graph collapse

Before: a tree of function calls as a `flowchart TD`. After: the same tree collapsed into one subgraph, with the now-internal calls shown faded inside it.

## Style guidance

- Colour sparingly: one accent (emerald or indigo) plus red for leakage and amber for warnings.
- Keep diagrams small, a handful of nodes each, so before and after sit comfortably side by side.
- Label nodes with the module names from the codebase and the glossary, so they read as schematic, not as UI.

## Top recommendation

`top` is the 1-based position of the candidate you'd tackle first. Rank the opportunities so the list reads strongest first.

## Tone

Plain English, concise, but the architectural nouns and verbs come straight from the `loom:codebase-design` skill. Concision is not an excuse to drift.

**Use exactly:** module, interface, implementation, depth, deep, shallow, seam, adapter, leverage, locality.

**Never substitute:** component, service, unit (for module) · API, signature (for interface) · boundary (for seam) · layer, wrapper (for module, when you mean module).

**Phrasings that fit the style:**

- "Order intake module is shallow: interface nearly matches the implementation."
- "Pricing leaks across the seam."
- "Deepen: one interface, one place to test."
- "Two adapters justify the seam: HTTP in prod, in-memory in tests."

**Benefits bullets** name the gain in glossary terms: *"locality: bugs concentrate in one module"*, *"leverage: one interface, N call sites"*, *"interface shrinks; implementation absorbs the wrappers"*. Don't write *"easier to maintain"* or *"cleaner code"*, because those terms aren't in the glossary and don't earn their place.

No hedging, no throat-clearing, no "it's worth noting that…". If a sentence could be a bullet, make it a bullet. If a bullet could be cut, cut it. If a term isn't in the `loom:codebase-design` glossary, reach for one that is before inventing a new one.
