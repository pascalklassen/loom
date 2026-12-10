# Style guide

How Loom's UI looks, reads and behaves. Values live in code, not here:
colours in `packages/ui/src/styles/tokens.css` (code colours in
`packages/ui/src/lib/syntax-palette.ts`), type steps in `globals.css`. The
reasons are in `docs/decisions/ui-and-editor.md`.

## Colour roles

Pick a role, never a colour. Each surface token comes with its `-foreground`.

| Role | Tokens | For |
|---|---|---|
| Page | `background`, `foreground` | the main pane |
| Raised | `card` | panes beside the main one |
| Floating | `popover` | dialogs, menus, the palette, toasts |
| Sidebar | `sidebar-*` | the sidebar only |
| Secondary text | `muted-foreground` | details, captions, counts, placeholders |
| Hover, selected | `accent` | rows and items under the pointer or chosen |
| Primary | `primary`, `ring` | the one main action of a view, focus |
| Link | `link` | link text; never `text-primary`, which fails AA as text in dark |
| Destructive | `destructive` | actions that can't be undone, and errors |
| Lines | `border`, `input` | dividers and field outlines |

- A tint is `color-mix(in srgb, var(--token) N%, var(--background))`.
- A new need (a status colour, say) is a new token in both themes; the token
  test must still pass.
- A one-off look is a named variant in the primitive, with a comment naming the
  one place it is for. Call sites pass layout classes only; `pnpm lint`
  enforces it.

## Type

`text-xl` for a page title, `text-sm` for body, `text-row` for dense list rows,
`text-2xs` for captions and chips, `font-mono` for code and paths.

## Feedback timing

Match feedback to how long the wait is likely to be.

| Expected wait | Show |
|---|---|
| under 100 ms | nothing |
| up to 1 s | the control disabled |
| up to 3 s | a spinner |
| beyond 3 s | stage labels: what is happening now |

Disable at once and bring in the spinner after about 200 ms, so a fast local
call stays calm and a slow one still answers. Reserve the width a label will
need, so nothing shifts when it changes.

## Copy

- Claim a result once it exists. "Link copied" appears after the clipboard
  write resolves; until then the copy is about the attempt ("Copying…").
- Say what failed in plain words: "Couldn't copy the link".
- Sentence case, no exclamation marks.

## A way back out

Every action has a quiet way back:

- Esc closes a dialog, a menu or the palette.
- Back undoes a change of place or pane: every place has a URL.
- A pane or panel has a Close.

The way back is quiet: a `ghost` or `outline` button, no shortcut chip, never
the destructive style, never the default focus of a destructive choice.

## Small screens

Below Tailwind's `md` (48rem) Loom lays out for a phone: a top bar, the sidebar
in a drawer, and the main pane alone (`apps/web/src/shell/app-shell.tsx`).

- Every place fits 360 px wide with no sideways scroll. Let a header wrap its
  actions below the title rather than squeeze the title.
- What a thumb answers is at least 44 px tall on a touch screen. Make it a
  named size whose `pointer-coarse:` classes grow it, as Button's `answer`
  does; a mouse keeps the dense size.
- Check it at a phone viewport, as `e2e/phone.spec.ts` does.

## Keyboard

Shortcuts are actions in `apps/web/src/keyboard/actions.ts`. Show a chip with
`shortcutLabel(actionId)`, so it matches the platform (`⌘,` or `Ctrl+,`).

## Checking your work

- Put a `*.stories.tsx` beside the component, with a story for each state it
  can reach (`docs/decisions/ui-and-editor.md`, Stories).
- Run `pnpm exec vitest --project "storybook*" run <file>`: it renders each
  story in light and soft dark, runs its play function, and fails on any axe
  violation, colour contrast included.
- Run `pnpm stories:shot <component id> --theme both` and look at both PNGs.
  `pnpm stories:shot --list` prints the ids; `--viewport 390x844` is a phone.
- Run `pnpm screenshots` (it needs Docker): it compares every story in both
  themes with its reference image. When a look changes on purpose, run
  `pnpm screenshots --update`, look at the changed PNGs in
  `apps/web/.storybook/screenshots/`, and commit them with the change.
- A component that loads after first paint marks itself `aria-busy="true"`
  until it is ready, so stories, shots and tests wait for it.
- `pnpm check` runs the design lint and the contrast test.
