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

Then write the **brief** every variant answers:

- the job: what the person comes to do here, in a sentence;
- the states it can reach: empty, loading, error, a long name, many items, a phone, whichever apply;
- the real copy: titles, labels, the empty and error words.

Sketch each variant's structure as an ASCII wireframe, a few lines each, and show the user the brief and the three sketches. A sketch is cheap to redraw: take their corrections here, before any code.

Done when the user has confirmed the brief and the sketches, and the question, host, baseline (if any), brief and sketches open the variants file as a comment.

## 2. Draft three variants

Each variant:

- Disagrees with the other two about **structure**: layout, information hierarchy, or the primary affordance. Colour, copy and spacing make a tweak. Redraft a variant that comes out a sibling of another.
- Speaks Loom's style (`docs/STYLEGUIDE.md`): colour roles, kit components, type steps. `pnpm lint` holds it to that.
- Shows the states that bear on the question (empty, a long name, many items), as more stories when one can't show them all.
- Is read-only: its actions are `fn()` or do nothing.

Files sit beside the code they are for:

- `<name>.variants.tsx` exports `variants: Variant[]`: keys `a`, `b`, `c`, each named in a few words for what sets it apart ("Search first").
- `<name>.variants.stories.tsx`: one story per variant, `render: () => <Variants variants={variants} initial="b" />`, and `tags: ["prototype"]` on the meta. That tag keeps them out of `pnpm screenshots`: variants never get reference images.

Then dispatch the `ui-critic` agent with the brief and the three stories' ids, and fix every finding that breaks a rule. Carry its taste findings into the review's description.

Done when the three stories pass `pnpm exec vitest --project "storybook*" run <the stories file>` (axe in both themes), no two variants share a layout, and the critic's last report breaks no rule.

## 3. Open the review

Create the review with `/ui-review`: a collection **Variants** with the three variant stories, and **Today** with the baseline stories when there is one. Its description is the question and one line per variant. Tell the user that ← and → or the bar flip the variants inside any story, and that the bar's sun or moon flips the theme.

Done when your answer ends with the review's three lines and asks for a verdict.

## 4. Take the verdict

The verdict is the user's: one variant, or a mix ("B's header with C's list"). A mix or a new direction is another **round**: draft the variants that answer it (step 2) and review again (step 3). Each round's question and verdict go in the variants file's opening comment.

Done when the user names a winner you can build without another round.

## 5. Build the winner

1. Build the winner as real code, rewritten under the project's rules rather than moved, with its stories by `/write-stories`: one for each state in the brief.
2. Dispatch the `ui-critic` agent with the brief, the verdict and the winner's story ids. Fix every finding that breaks a rule, and dispatch it again until none does. Tell the user its taste findings.
3. `pnpm screenshots --update` for the stories it changes.
4. Delete the variants files. They are never committed: the design's record is the commit that builds the winner, whose message carries every round's question, its variants in a line each, and the verdict.

Done when no `*.variants.*` file is left, the winner's stories pass, the critic's last report breaks no rule, and the commit message holds every round.
