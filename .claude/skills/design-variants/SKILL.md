---
name: design-variants
description: Designs a new component or screen, or a new look for an existing one, as three variants the user compares in a Storybook review and picks from. Use when what a UI should look like is still open.
---

# Design variants

A design question is answered by **three variants** the user flips between in a Storybook review, then a **verdict**. The variants are throwaway and never committed. What lands is the winner, rebuilt properly.

Every review flips variants with `Variants` and its bar, `VariantSwitcher` (`apps/web/src/prototype/variant-switcher.tsx`). Its stories show how to mount it, alone and inside the app.

## 1. Frame the question

Write the question in one line, and pick the variants' host:

- **A component**: rendered alone, with realistic props and the seeded story data (`apps/web/.storybook/story-data.ts`).
- **A screen, or a part of one**: inside `<AppShell>`, beside the real sidebar, as the switcher's `ScreenInTheApp` story does. Take this host whenever the thing lives in a page: an empty canvas flatters every variant.

For a new look of something that exists, its stories today are the **baseline** the review shows beside the variants.

Done when the question, the host and the baseline (if any) open the variants file as a comment.

## 2. Draft three variants

Each variant:

- Disagrees with the other two about **structure**: layout, information hierarchy, or the primary affordance. Colour, copy and spacing make a tweak. Redraft a variant that comes out a sibling of another.
- Speaks Loom's style (`docs/STYLEGUIDE.md`): colour roles, kit components, type steps. `pnpm lint` holds it to that.
- Shows the states that bear on the question (empty, a long name, many items), as more stories when one can't show them all.
- Is read-only: its actions are `fn()` or do nothing.

Files sit beside the code they are for:

- `<name>.variants.tsx` exports `variants: Variant[]`: keys `a`, `b`, `c`, each named in a few words for what sets it apart ("Search first").
- `<name>.variants.stories.tsx`: one story per variant, `render: () => <Variants variants={variants} initial="b" />`, and `tags: ["prototype"]` on the meta. That tag keeps them out of `pnpm screenshots`: variants never get reference images.

Done when the three stories pass `pnpm exec vitest --project "storybook*" run <the stories file>` (axe in both themes), and no two variants share a layout.

## 3. Open the review

Create the review with `/ui-review`: a collection **Variants** with the three variant stories, and **Today** with the baseline stories when there is one. Its description is the question and one line per variant. Tell the user that ← and → or the bar flip the variants inside any story, and that the bar's sun or moon flips the theme.

Done when your answer ends with the review's three lines and asks for a verdict.

## 4. Take the verdict

The verdict is the user's: one variant, or a mix ("B's header with C's list"). A mix or a new direction is another **round**: draft the variants that answer it (step 2) and review again (step 3). Each round's question and verdict go in the variants file's opening comment.

Done when the user names a winner you can build without another round.

## 5. Build the winner

1. Build the winner as real code, rewritten under the project's rules rather than moved, with its stories by `/write-stories`, then `pnpm screenshots --update` for the stories it changes.
2. Delete the variants files. They are never committed: the design's record is the commit that builds the winner, whose message carries every round's question, its variants in a line each, and the verdict.

Done when no `*.variants.*` file is left, the winner's stories pass, and its commit message holds every round.
