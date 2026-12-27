# Style guide

How Loom's UI looks, reads and behaves. Values live in code, not here:
colours in `packages/ui/src/styles/tokens.css` (code colours in
`packages/ui/src/lib/syntax-palette.ts`), type steps in `globals.css`.

## Colour roles

Pick a role, never a colour. Each surface token comes with its `-foreground`.
The palette is Relay's: cool neutral surfaces a step apart, hairline lines, and
one periwinkle accent used as a mark, not a fill. Light keeps dark's order of
depth: the content is the brightest surface, and the frame around it greys a step
at a time.

| Role | Tokens | For |
|---|---|---|
| Content | `background`, `foreground` | what an editor group shows: code, a file, a diff, an Overview, Settings |
| Chrome | `chrome`, `chrome-foreground` | the top bar, the rails, the status bar, the frame around groups |
| Side areas | `sidebar-*` | the left area: the workspace tree, Files, Changes, Threads |
| Tab strip | `tab-strip`, `tab-strip-foreground` | a group's tab strip and header; the active tab takes the content's colour |
| Raised | `card` | things set on a surface: the composer, a message from the person, a card in the Transcript |
| Floating | `popover` | dialogs, menus, the palette, toasts |
| Strong text | `strong` | titles, the item in use, the active tab's label |
| Secondary text | `muted-foreground` | details, captions, counts, placeholders, inactive tabs |
| Hover, selected | `accent` | rows and items under the pointer or chosen |
| Primary | `primary` | the one main action of a view, filled with the strong text colour |
| Mark | `ring`, `link` | focus rings, the active tab's line, links, hunk headers; never a fill behind text |
| Modified | `modified` | git status `M`, a changed line count |
| Added | `added` | git status `A` and `U`, added lines and their count |
| Removed, conflicted | `destructive` | git status `!`, removed lines and their count |
| Healthy | `ok` | the server answering, a check that passed; never git status |
| Project marks | `project-1` … `project-6` | the swatch behind a Project's initial, picked by its id; the initial is `strong` |
| Destructive | `destructive` | actions that can't be undone, and errors |
| Diff fills | the syntax palette's `insertedLine`, `insertedText`, `deletedLine`, `deletedText` | a changed line's fill and a changed word's fill over it, behind code |
| Lines | `border`, `input` | dividers, group edges and field outlines |

- Code colours come from the syntax palette, never from these roles; each is
  at least 5.5:1 on the content surface and meets AA on both diff fills.
- dockview's chrome and the file tree's own variables are mapped to these
  roles in one place in the `ui` package. A component never sets a `--dv-*`
  or tree variable itself.
- Git status is a letter as well as a colour (`M`, `U`, `A`, `!`), so it
  reads without colour.
- A tint is `color-mix(in srgb, var(--token) N%, var(--surface))`, mixed
  into the surface it sits on: `--background` on content, `--popover` on a
  floating surface.
- A highlighted row in a list on a floating surface (the palette, New
  Workspace's Create From) is a 14% tint of `primary` over `popover`, not
  `accent`: in dark, `accent` sits barely above `popover` (L 0.29 against
  0.269), so a row marked with it would hardly show.
- A new need (a status colour, say) is a new token in both themes; the token
  test must still pass.
- A one-off look is a named variant in the primitive, with a comment naming the
  one place it is for. Call sites pass layout classes only; `pnpm lint`
  enforces it.
- A form field is the kit's: Input, InputGroup, Textarea, Switch, Checkbox,
  RadioGroup. A field the kit lacks is added to it. `pnpm ratchets` holds it;
  its baseline lists the raw fields still to move.

## Type

Relay's type: Geist for the interface, JetBrains Mono for code and paths, both
bundled. The workbench is dense: 13 px is the body size, not 14.

| Step | For |
|---|---|
| `text-xl` | a tab's own title (Settings, Doctor) |
| `text-row` | body: rows in the tree and in Changes, the Transcript, menus, dialogs |
| `text-xs` | chrome: tab labels, the breadcrumb, panel headers, the status bar, buttons in a header |
| `text-2xs` | captions, git status letters, line counts, chips, shortcut keys |
| `font-mono` | code, paths, branch names, commit hashes |

- A preview tab's label is italic; a pinned tab carries a pin icon. Neither
  changes the size.
- Weight marks what is in use (the current Project, the active tab), never a
  bigger size.
- Monaco sets code in the same mono family, half a pixel above body, so code
  stays readable at this density.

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

- Esc closes a dialog, a menu or the palette, and leaves focus mode.
- Back undoes a change of place or tab: every place has a URL.
- A tab, a panel and a group have a Close. Closing a tab with a draft asks
  Save, Don't save or Cancel; Cancel is the default.
- The layout menu always offers "Default layout".

The way back is quiet: a `ghost` or `outline` button, no shortcut chip, never
the destructive style, never the default focus of a destructive choice.

## Small screens

Below Tailwind's `md` (48rem) the workbench lays out for a phone, without
docking (`apps/web/src/workbench/phone-workbench.tsx`):

- One panel shows at a time: Workspaces, Files, Changes, Agent, or the active
  tab. A bottom switcher changes between them, the active tab offered by its
  name, and the top bar keeps the breadcrumb, the palette and Needs you.
- Nothing is dragged. dockview's drags are off on any touch screen, and menus
  do what drags do: "Open" for a tree file, "Add to agent context" for a
  file or a tab (the tab's bar has its menu), and the selection's grip adds
  the selected lines with a tap.
- No splits, groups or focus mode. The layout the server keeps for the
  Workspace is left untouched, so the wide layout comes back on a wide screen.
- A notification's link lands in the Session's thread in the Agent panel. The
  phone keeps the Agent panel; the wide workbench opens threads as tabs.
- Every place fits 360 px wide with no sideways scroll. Let a header wrap its
  actions below the title rather than squeeze the title.
- What a thumb answers is at least 44 px tall on a touch screen. Make it a
  named size whose `pointer-coarse:` classes grow it, as Button's `answer`
  does; a mouse keeps the dense size. The switcher's buttons are that tall
  under a mouse too.
- Check it at a phone viewport: stories take `globals: { viewport: { value:
  "phone" } }` (360 by 780), as `e2e/phone.spec.ts` sizes its phone. A phone
  story's test also measures every control as a touch screen draws it, and
  fails on one under 44 px. `apps/web/.storybook/touch-targets.baseline.json`
  lists the gaps still to close; it only shrinks.

## The frame

- The top bar keeps the palette at the window's centre: it is a three-column
  grid, and only the palette sits in the middle one.
- The rails sit at the workbench's edges, below the top bar. The left rail
  switches the left area between the workspace tree, Files, Changes and
  Threads; the right rail holds Needs you, Doctor and Settings. What shows is
  marked by an `accent` tile and a `ring` line on the rail's outer edge; a
  count sits under its icon, never over it.
- A thread is a tab. "+" right after a group's last tab opens a menu of the
  tabs it can start; it lists only what Loom can do now.

## Keyboard

Shortcuts are actions in `apps/web/src/keyboard/actions.ts`. Show a chip with
`shortcutLabel(actionId)`, or `formatChord` for a chord with no action, so it
matches the platform (`⌘,` or `Ctrl+,`); `pnpm lint` refuses one written out.
The defaults are Relay's.

## Dragging

- A drag shows what a drop will do before the drop: a group's edge lights the
  half it would split into, its centre lights the whole group, and a gap
  between tabs shows a line.
- Every drag has a menu entry and a keyboard action that does the same.
- A drop that Loom doesn't accept (bare text, say) does nothing, and says
  nothing.

## Checking your work

- Put a `*.stories.tsx` beside the component, with a story for each state it
  can reach: the stories its ticket lists, and any state you find besides.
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
- Before you hand the change over, dispatch the `ui-critic` agent with the
  brief (the ticket, or the design question and verdict) and the stories' ids.
  Fix every finding that breaks a rule; pass its taste findings on.
