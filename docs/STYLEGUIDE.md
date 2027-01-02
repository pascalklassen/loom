# Style guide

How Loom's UI looks, reads and behaves. Values live in code, not here:
colours, fonts, corners, shadows and density in
`packages/ui/src/styles/tokens.css`, type steps in `globals.css`. They are
Loom's own Theme, whose file, code colours included, is
`packages/ui/src/themes/loom.json`; a value changes in both, and a test holds
the two equal. A measure stands here only where the code has no name for it.

## Colour roles

Pick a role, never a colour. Each surface token comes with its `-foreground`.
The page is white paper, or near-black, with warm greys on it, and a colour
shows only where it says something. Areas are set off by tone and hairlines.

| Role | Tokens | For |
|---|---|---|
| Content | `background`, `foreground` | a page: a chat, a Workspace, Settings; in Code, a file or a diff with its row of tabs and the status line |
| Side areas | `sidebar` | the sidebar; the line of tabs in the desktop app; Code's right sidebar with Files, Changes and Search; code blocks |
| Set on the page | `muted`, `card`, `secondary` | the person's message, a card in the Transcript, callouts, shortcut keys |
| Chips | `chip` | a picked item or an attached file, on the page or in a dialog; the question in a `Panel` |
| Floating | `popover` | dialogs, menus, Search, toasts |
| Strong text | `strong` | titles, the item in use |
| Secondary text | `muted-foreground` | details, captions, counts, placeholders, inactive tabs, hunk headers |
| Main action | `primary` | the one main action of a view, in the Theme's own button colour; a ticked box, a switch that is on, the picked day, how far something is |
| Action of the person's own | `primary-pale` | a button the person put there (`Button`'s `own`): a Button of a row, a New row button in a Page. It is mixed from the Theme's button colour, or the Page's own, so there may be many without one of them passing for the main action |
| Hover | `accent` | the row or button under the pointer |
| Chosen | `chosen`, through `chosen-row` or `focus:bg-chosen` | the row, tile or menu item in use or picked; in Code, the tab that shows |
| Selected | `selected` | what is selected to be moved or changed, over all of it: blocks of a Page, and rows and cells of a table |
| Landing | `landing` | the line where what is dragged goes, and the one around picked cells |
| Links | `link` | links, and nothing else |
| Focus | `ring` | focus rings, for the keyboard, and nothing else |
| Needs you | `needs-you` | a Session waiting on the person: its tag, its mark, its open card; a second copy of the backups that is late; the sign at a Formula that stopped working, and at what a Custom block says went wrong in it |
| Working | `working` | a Session at work; for two seconds, a block of a Page that was just changed elsewhere |
| Ready | `ready` | a Workspace whose Check passed and that can Land |
| Healthy | `ok` | a check that passed; never git status |
| Destructive | `destructive` | actions that can't be undone, and errors; git status `!`, removed lines' count |
| Modified, added | `modified`, `added` | git status `M`; git status `A` and `U`, added lines' count |
| Changed lines | `added-line`, `removed-line`, each with its `-edge` | a diff's line fill, and the edge at its start; what an old Version of a Page changed |
| Coloured rows | `row-red`, `row-amber`, `row-green`, and `row-faint`, each a utility | a row, a card, a calendar entry or a figure that a rule of its View colours, and nothing else; `row-colours.ts` lays them on |
| Highlight | `highlight` | under words the person highlights in a Page, and nothing else; there is one, so a Page stays calm: words in another color have a look that Claude made for the Page. What is written on it is `foreground`, captions too, and a link keeps its colour |
| Coloured values | `tag-red`, `tag-orange`, `tag-yellow`, `tag-green`, `tag-teal`, `tag-blue`, `tag-purple`, `tag-pink` | the tag of a Choice's or a Tag's value that the person gave a colour (`OptionTag`), and the parts of a diagram in a Page that Mermaid tells apart, each with `foreground` on it, and nothing else. In a `row-faint` they are all `chip` |
| Icons | `icon-red`, `icon-orange`, `icon-yellow`, `icon-green`, `icon-teal`, `icon-blue`, `icon-purple`, `icon-pink` | one of Loom's own icons, of a Page or a callout, that the person gave a colour (`iconColours`), and nothing else: never words. `tokens.test.ts` holds each at 3:1 on what it stands on |
| Project marks | `project-1` … `project-6` | the swatch behind a Project's initial, picked by its id; the initial is `strong` |
| Charts | `chart-1` … `chart-4` | what a chart draws: its totals always in this order, and the four largest parts of a whole in the order of their Groups, so that a part keeps its colour while it grows; every other part is `muted-foreground`. Words never have them: a mark in the colour stands beside the word. `tokens.test.ts` holds them apart for someone who is colour blind |
| Lines | `border`, `input` | dividers and group edges; the outline of a Checkbox, a RadioGroup's circle, and what else has to be found by its line alone |
| Fields | `field`, `field-line`, `field-focus` | a field's fill, which only some Themes have; its line, and that of an `outline` button beside it; the line with the caret in the field |

- Blue text is a link, a blue ring the focus, and a soft blue fill what is selected. A fill
  in `primary` is the main action. What is active or picked is marked in ink or by the
  chosen fill, which says where the person is; the blue one says what an action is about.
- A few choices side by side are `choice` buttons with `aria-pressed`.
- A status is `StatusTag` (in words, beside a title) or `StatusMark` (at a
  row's end). Each mark has its own shape: a dot, a ring, a check, and for what
  Loom itself does a spinner or a triangle. Don't draw one by hand. Any other
  state beside a title is a `StatusTag` too, `quiet` ("Idle", "Landed") or
  `failed`, in its own words.
- `accent`, `chosen` and `chip` are translucent, so they show on every surface. Use
  the `chosen-row` utility for a chosen row with captions: secondary text on
  that fill misses AA, so the utility steps it up to body text.
- Light and dark differ only in the values in `tokens.css`, and so do Themes. A
  component never sets a colour for dark, or for a Theme.
- Code colours come from the Theme's `code`, never from these roles; each
  meets AA on the content, on a code block and on both diff fills. Monaco and
  the desktop window's buttons take only literal colours, so they get them from
  the Theme that shows (`useShownTheme`).
- dockview's and the file tree's own variables are mapped to these
  roles in one place in the `ui` package. A component never sets a `--dv-*`
  or tree variable itself.
- Git status is a letter as well as a colour (`M`, `U`, `A`, `!`), so it
  reads without colour.
- A tint is `color-mix(in srgb, var(--token) N%, var(--surface))`, mixed
  into the surface it sits on: `--background` on content, `--popover` on a
  floating surface.
- A new need (a status colour, say) is a new token on both sides, with a name of
  its own in a theme's file (`packages/contract/src/theme.ts`); the token test
  must still pass for every Theme Loom ships.
- A one-off look is a named variant in the primitive, with a comment naming the
  one place it is for. Call sites pass layout classes only; `pnpm lint`
  enforces it.
- A form field is the kit's: Input, InputGroup, Textarea, Switch, Checkbox,
  RadioGroup. A field the kit lacks is added to it. `pnpm ratchets` refuses
  a raw one.

## Type

Inter for the interface and Pages, JetBrains Mono for code and paths. A Theme's
file may name either for any of the three (`fonts.interface`, `fonts.page`,
`fonts.code`), or Literata, a serif that is bundled too and that no Theme Loom
ships uses. Any other font shows only on a device that has it.

The body is `text-row`. A Theme can set its size; every step follows in proportion.

| Step | For |
|---|---|
| `text-page-title` | a page's own title (a Project, a Page, the Inbox, Settings), a document's title |
| `text-figure` | a total that stands by itself in a View of figures; a long one shrinks to its place |
| `text-page-icon` | a Page's icon over its title |
| `text-section` | a document's sections, a Page's middle headings |
| `text-workspace-title` | a Workspace's title over its own page, a Page's small headings |
| `text-document` | a document's text: a Page, a Markdown file |
| `text-chat` | a chat's text, the person's messages and the composer |
| `text-row` | body: rows in the sidebar and in Changes, the way in the top bar, menus, dialogs, buttons |
| `text-xs` | a list's title on Home or a Project's page (`PageSection`), tab labels, a file's or a diff's header and its buttons |
| `text-2xs` | captions, Code's status line, git status letters, line counts, chips, status tags, shortcut keys |
| `text-base` | a dialog's title; fields on a phone, where iOS zooms in on a smaller one |
| `font-page` | a Page's title and body: a Theme may give Pages a font of their own |
| `font-mono` | code, paths, branch names, commit hashes; `text-code` within a sentence |

- A title step brings its weight and spacing. Elsewhere, weight marks what is
  in use (the current Project, the active tab), never a bigger size.
- A preview tab's label is italic; a pinned tab carries a pin icon. Neither
  changes the size.
- Monaco sets code in the same mono family (`theme.codeFont`).

## Corners, shadows and density

| Token | For |
|---|---|
| `rounded-sm`, `rounded-md` | what sits in a row or a button: a chip, a tag; what sits close inside a rounded box |
| `rounded-lg` | rows, buttons, fields, menu items |
| `rounded-xl` | cards, panels, dialogs, menus |
| `rounded-2xl` | the message box and the person's messages |
| `rounded-full` | the Send button, dots, switches, counts |
| `shadow-card` | a card on a page |
| `shadow-float` | what floats: dialogs, menus, Search, toasts, a dragged tab |
| `shadow-landing-below`, `shadow-landing-above` | the line in `landing` after or before a table's row, where a dragged one goes |
| `h-row` | a row in a side area |
| `min-h-list-row` | a row in a list on a page |
| `h-control`, `size-control`, and `-sm`, `-lg`, `-pill` | a button or a field, which the kit sizes; on a page only for what stands beside one and is as tall |

On a touch screen rows grow to a thumb's height by themselves (Small screens).

A theme can change every value here, so a component names the token.
`pnpm lint` (`loom/theme-tokens`) refuses a corner, shadow, font or spacing
written as a value, and a `dark:` class.

### Themes

Loom ships four (`packages/ui/src/themes`), in the format a person's own has
(`docs/adr/0006-a-theme-is-values-not-css.md`): Loom, Notion, GitHub and Atom
One. A side that sets its page or text has its other neutral colours mixed from
the two (`packages/ui/src/lib/theme.ts`). Its `button` is `primary`: Loom's is the blue of
its icon, GitHub's a green. A Theme without one has its link's colour there, and what is
written on it is white or black, whichever meets AA. Every story is in Loom's own;
`theme-overview.stories.tsx` has one picture of each of the others and one of Notion's fields, and Pages
have one in a theme that names Literata for them.

The person's own are files in `<home>/loom/themes`, which the server reads as
they are saved (`apps/server/src/themes`). Loom shows one as it is written;
Settings lists what it couldn't take, and each text that misses AA
(`packages/ui/src/lib/contrast.ts`, which holds the token test's pairs too). So
a new token that text is set on, or in, belongs in there, with its words.

## Motion

What the person does is seen to happen: what comes, goes or moves does so over a fifth of a
second at most. A card, a notice or a mark that comes by itself doesn't move. Loom has one set of it
(`packages/ui/src/lib/motion.ts`), so everything moves alike.

- The page is as it will be from the first moment. What goes is gone, with its focus and
  its names, and only a copy of it is still to be seen (`leave`); what opens can be typed in
  before it is all there. So a press never waits, and nothing has to know that something moves.
- What folds open, down or across, stands in the kit's `Fold`, which draws its children while
  it is `open`: never `{open && …}`. Its arrow is one icon that turns
  (`transition-transform`), never two that change places. A `details` moves by itself.
- What floats is the kit's, and fades in and out. One that isn't, such as the card of a link or
  the Find bar, has `animate-in duration-150 fade-in-0` and a `Leaving` in it. What goes as the
  person types or selects on only fades in: the bar over selected words, that of selected rows,
  and the list at the caret. What follows the pointer, such as a chart's tip, does neither.
- A list that things come to and go from has a `GlidingItems` around its `ul`. The rows of a
  table have a `Gliding`, told when, and in what room. Lines that come or go have the ones under
  them make way or close up, and what is below the list goes along; what changes places with
  another fades. What is dragged has all of it from `useDragging`.
- Hover, focus, going to another page, and what changes while Claude writes don't move.
- For someone who asked their system for less motion all of it is there at once; the kit sees
  to that, and `still:` is the variant for it. A story is still as well, while it is played: one
  about the motion itself has `parameters: { moves: true }` and waits with `settling`.

## Focus and scrollbars

- A ring shows only while the person moves with the keyboard: from Tab, an arrow key or
  one of Loom's `Alt` shortcuts until the next press of a mouse or a finger
  (`packages/ui/src/lib/keyboard-focus.ts`). `focus-visible:` asks for that by itself; a
  ring around what holds the focus takes `keys:has-[a:focus-visible]:`.
- A text field takes no ring. Its line changes to `field-focus`, darker or in the Theme's own colour, and
  the caret says the rest. In the message box the line goes from hardly there to `input`.
- Where a scrollbar takes room, as on Windows, it is Loom's own: 8 px, no arrows, no
  track, a translucent grey (`globals.css`). Where the system lays it over the content,
  as on a phone, it stays the system's. Never set `scrollbar-width` or
  `scrollbar-color`: either switches Loom's off in Chromium.
- What grows or shrinks while the person is at it keeps the scrollbar's room at all
  times, so nothing moves when it comes: `scroll-room-2` in place of `pr-2`.

## Feedback timing

Match feedback to how long the wait is likely to be.

| Expected wait | Show |
|---|---|
| under 100 ms | nothing |
| up to 1 s | the control disabled |
| up to 3 s | a spinner |
| beyond 3 s | stage labels: what is happening now |

Disable at once and bring in the spinner after `spinnerAfterMs`, so a fast local
call stays calm and a slow one still answers. Reserve the width a label will
need, so nothing shifts when it changes.

## Copy

- Claim a result once it exists. "Link copied" appears after the clipboard
  write resolves; until then the copy is about the attempt ("Copying…").
- Say what failed in plain words, and why: "Couldn't create the Project: Loom can't be
  reached." `apps/web/src/failure.ts` says it for whatever is asked of the server: `withReason`
  in a line, `sayWithReason` in a toast, and `whyFailed` alone where the place says what was
  tried, as in a dialog. Nothing prints an error's own `message`.
- Sentence case, no exclamation marks.
- US English: "Favorites", "Colors", "anymore", "checked". `pnpm ratchets` refuses a British
  spelling in words that show. Names in the code and in what is stored keep theirs.

### Two languages

Loom speaks US English and German. What it says stands in `packages/language/src/en.ts` and
`de.ts`, by name and grouped by feature; why is in `docs/adr/0013-texts-by-name-in-two-files.md`.
A new text goes into both files, in the same change; `pnpm ratchets` refuses one that is
written into the web app's code.

- A text is a whole sentence or a whole label, with `{{arguments}}` for what changes. Never put
  one together from pieces: German orders its words in another way.
- One with a count has two texts, `rows_one` and `rows_other`, and is asked for as
  `t("trash.rows", { count })`. `listed` joins names to "Beds, Paths and Tools".
- Call `t` in what draws the text, never for a constant of a module.
- What is drawn within a text, such as a path in mono, stands in `<Around>`
  (`apps/web/src/around.tsx`), so that each language puts it where it belongs.
- What failed is a sentence of its own, `withReason(t("…"), error)`: German has no place for
  an attempt after "Couldn't".
- The server and the desktop app say theirs from the same files. On the server the person's
  texts are written within `forThePerson`, and an error they may read is a `SpokenError`.
- What Claude reads is English: `inEnglish`, or the text as it is.
- German says "du" and is as short as the English. Loom's own words are in `GLOSSARY.md`, In
  German. Quotes are „…“, and "…" has a space before it.
- German runs about a third longer. The story of a screen's fullest state has one in German,
  with `globals: { language: "de-DE" }`, and one on a phone where buttons share a line.

### Numbers and dates

They are written as the person chose it in Settings, German or US, whichever language is
spoken (`docs/adr/0014-numbers-and-dates-are-a-choice-of-their-own.md`). `@loom/language` has
`dateFormat`, `numberFormat`, `inFigures` and `agoInWords`; a value of a Database goes through
`valueInWords` or `inLook`. Make the format once for the module and call it where it is drawn.
`pnpm ratchets` refuses `Intl` and `toLocaleString`. What a server writes for the person is
written within `forThePerson`. Stories have the German way; one with the US's has
`globals: { formats: "en-US" }`.

## A way back out

Every action has a quiet way back:

- Esc closes a dialog, a menu, Search, Find in Page or what a Workspace's
  bar opened, and leaves focus mode. In a chat beside a page it closes the
  chat, and from a Page's history or an old Version it goes back to now.
- Back undoes a change of place, or of the tab in Code: every place has an
  address.
- A tab and a group in Code have a Close. Closing a tab with a draft asks
  Save, Don't save or Cancel; Cancel is the default.
- Deleting a Page is immediate and a toast offers Undo; so is removing a Project,
  which asks first only to say what goes along when it holds Pages. Neither is
  red: what is deleted is in the Trash. Only what leaves the Trash for good asks
  and is `destructive`, and it says that backups keep it for up to 12 months.
- Deleting a Property is the same. So is a change that would empty values, though that
  asks first, in the `Panel` it was made in.
- In a Database `Ctrl+Z` takes back the person's last change there, and `Ctrl+Shift+Z`
  does it again: what this window did since it opened, on a row's own page too. In a
  field both keys stay the field's. The line that offered Undo goes with it, and so does
  the one that says something is in the Trash once that is restored.
- What can be hidden comes back where it went: the button that hides the
  sidebar, or Code's right sidebar, shows it again.

The way back is quiet: a `ghost` or `outline` button, no shortcut chip, never
the destructive style, never the default focus of a destructive choice.

## Small screens

Below Tailwind's `md` the page takes the whole screen:

- The sidebar is a drawer over the page, opened by the top bar's first button.
  Choosing a place shuts it, and so do Esc, Back and a tap beside it. Forward
  leaves the top bar, and the way in it shortens from its start.
- Code shows Files, Changes or Search as a list, then one file or one diff, and Back
  (`apps/web/src/workbench/phone-workbench.tsx`). No tabs, splits, groups or
  focus mode; lines wrap, a diff has one column, and the top bar names the
  file, without the "Read only" beside it. The layout the server keeps is left untouched, so the wide layout
  comes back on a wide screen.
- What opens beside a page covers it here, and Back returns to the page at the
  same place. So it does everywhere: Back and Forward find a page where it was
  scrolled (`useSamePlace`).
- Nothing is dragged on any touch screen, and menus do what drags do: "Move
  up" and "Move down" for a Project, a Workspace or a Page, "Move to…" for a Page, "Open" for a file, "Add to agent context"
  for a file or a tab. The selection's grip adds the selected lines with a tap.
- What shows under the pointer on a computer, a row's "…", always shows on a
  touch screen, and its menu holds what "+" does.
- Every place fits the width of the stories' `phone` with no sideways scroll. Let a header wrap its
  actions below the title rather than squeeze the title.
- What a thumb answers is at least a `thumb` tall (`@loom/ui/lib/touch`) on a touch screen, and the kit
  sees to it: every size of Button, the fields, Switch, Checkbox, RadioGroup,
  menu items, results and the `row` and `list-row` heights grow to it by
  themselves. With a mouse they keep the dense size. It is the touch that
  counts, not the width: a tablet and a touch laptop get the larger sizes too.
- So pick a control's size for the mouse. What the kit doesn't draw (a row
  that is a link, a `summary`) takes `touch:min-h-11`; a bar around controls
  takes `min-h-`, never `h-`, so it grows with them. `touch:` is Loom's own
  variant (`globals.css`); what is sized in code, such as Monaco's bars, asks
  `touchSized()` from `@loom/ui/lib/touch`.
- Check it at a phone viewport: stories take `globals: { viewport: { value:
  "phone" } }`, as `e2e/phone.spec.ts` sizes its phone, or
  `"tablet"`. Such a story is drawn as a touch screen draws it, in its test, in
  its reference image and by `pnpm stories:shot`;
  its test measures every control, and fails on one under a `thumb`.
  `apps/web/.storybook/touch-targets.baseline.json`, the list of gaps let
  through, is empty and stays so.

## The frame

One page at a time beside the sidebar (`docs/adr/0004-one-page-at-a-time.md`).

- The sidebar holds, from the top: "Loom" and New, Search, Home, Today, All tasks, the
  Inbox with its count, Favorites, Projects, and the Trash and Settings at the bottom.
  Favorites and Projects scroll; a hairline over the Trash says that more is
  below. Favorites
  isn't there while nothing is one.
- A tree row is one line of `h-row`: an arrow if it holds something, an icon
  or the Project's mark, the name (heavier for the current Project), and at its
  end a `StatusMark` or a count.
  The arrow answers on all of the row before the icon, and it alone folds: a press on the
  name opens the place and never folds it.
  "…" and "+" show under the pointer and while the row has the focus, at its very end, and
  a `StatusMark` moves over before them. To a screen reader
  every "…" is "More for" and what it is about: "More for Beds". The row
  of the place that shows is a `chosen-row`; a place without a row marks the
  nearest one above it.
- A window of the desktop app has a line of tabs over the page (`TabLine`,
  `apps/web/src/shell/tab-line.tsx`), 2.5rem high, in the sidebar's tone: the sidebar's button,
  Back and Forward, which are the shown tab's, then the tabs and "+". A browser has its own and
  no such line. A tab is the place's icon and its name, up to 12.5rem wide, with a hairline after
  it. The one that shows has the page's background and no line under it, so it goes on into its
  page. Its "✕" is always there, another's under the pointer. Many tabs get narrower, down to
  the icon alone, and never scroll; the one that shows keeps room for its name and its "✕". The
  icon is `placeIcon`'s, as in the sidebar; Code says whose it is. The last tab has none, since a window
  always has one.
- The top bar holds the sidebar's button, Back, Forward, unless the line of tabs has them, and
  the way to the place, whose last step is the place itself. A page's own actions go at its
  end, through `TopBarEnd`: first its buttons, then the star that makes the
  place a favourite, which the shell draws, and in the corner (`TopBarEnd
  corner`) the page's "…". A page has no second bar; an old Version, which lies over its
  Page, brings one of its own.
- A connection lost for three seconds shows in the top bar until it is back:
  before the page's own actions, or hanging below the bar where that is
  narrow, so nothing moves. What opens over a page there (Find in Page, a history,
  an old Version) starts below it (`below-notice`). Nothing else says how the
  server is.
- When a device can't keep what is typed on it, a note in the frame says so, with
  Copy (`KeepingTrouble`). It is in sight at any place on the page, and moves
  nothing of it: it stands under the page, or over it when the caret is down there.
- What Loom can't work without, such as Claude Code, shows over the page Loom
  opens on, with its fix, only while it is missing. The rest of what Doctor
  checks is in Settings.
- Only a Loom without a database, going back to a backup, or that crashed itself has no
  frame: one page fills the window and says what is wrong or what happens
  (`shell/whole-window.tsx`).
- A page that crashes takes only its own place (`crash/crashed.tsx`): it offers Try again
  and Back, and links the issue that the crash was reported as.
- A page starts with one `h1`, its name. `Page` (`apps/web/src/shell/page.tsx`)
  gives it the column and the title, and a Project's mark over it. Home alone
  greets the person instead.
- What a page lists stands in a `PageSection` as `PageRows`: one line each with
  an icon, the name, how it is doing and its age, the whole row a link. A
  section with nothing in it isn't shown, but for a Project's Pages, where the
  way to a first one is. Cards (`PageCards`) are for Home's recent things and for
  "Start with", which a Project with nothing in it has in its Pages' place: a Page, or
  a Database from one of Loom's own Templates.
- A Project's Templates stand under its Pages (`ProjectTemplates`): a press makes a Page
  from one, and what is about the Template itself is in its "…". While there is none, "New
  Template" is in the Project's "…" alone.
- A long list shows its first ones and "Show 4 more" under them (`ShowMore`). Once all of
  them show, the button is gone and the first one it showed has the focus.
- Today opens today's note, made on the way, and is its row in the sidebar: the tree
  marks nothing meanwhile. Until a Project was picked for the daily notes, or their
  Database was made from Loom's own Template, it is a page that asks which, and again
  while that Database is in a Template or a Workspace. With it in the Trash it is that
  Database's page there, with "Pick another Project" beside Restore. Home's "Today"
  section leads to the same note, once a Project was picked.
- On Windows the line of tabs is the window's title bar: it drags the window, its tabs and
  controls don't, and Windows' buttons cover its right end, which stays clear.
  Nothing on the page can cover those: what dims the window has `Dims` in it, and they
  are painted dimmed too.
- In the desktop app "Open in new tab" and "Open in new window" stand before "Copy link" in the
  "…" of whatever opens as a page, and after "Open", or "Open as a page", in a row's
  (`elsewhereItems`). A browser has no such lines: it opens a link in a tab by itself.
- A tab opened from a menu, by "+" or by its keys shows at once. One opened by Ctrl+click or the
  middle button waits behind, right after the tab it came from. Shift+click opens a window.
- In the desktop app a right-click on text opens the system's own menu
  (`apps/desktop/src/main/text-menu.ts`), as a browser does: corrections for a word that is
  spelled wrong in both German and English, Cut, Copy and Paste. A menu of Loom's own for a
  place, as a file's in Code, goes before it.
- `Ctrl+F` finds words in the open Page or chat (`FindBar`,
  `apps/web/src/find`): a floating bar at its top right, which takes a row there
  rather than cover what is at the top. Every match has a tint of ink, and the
  one the person is at is ink with the page's colour on it. "Find in Page" is in
  the page's "…" too (`CornerMenu`), since a phone has no `Ctrl+F`; there a chat
  over the page has a "…" of its own (`MoreMenu`).
- Groups, splits and their drags are for Code alone. A tab there is a soft pill, filled while
  it shows, so that it isn't taken for one of the window's; there is no line under or over it. Code lies on the page's own
  background, with its status line below.
- Code's right sidebar is a panel as high as the window, up to its tabs, like all that stands beside a page.
  It is as wide as the person drags it (`sideWidth`), and "»" at its start hides it; the top
  bar's button shows it again.
- The way in a narrow bar leaves out the Project before it shortens what
  is in it: the stories' `small-window` with both sidebars still names the Workspace.
- What goes with a page opens beside it, in `SidePlace`
  (`apps/web/src/shell/side-place.tsx`): a panel as high as the window, up to its tabs, with a hairline before
  it and no shadow. Its head is as high as the top bar, which ends at the panel: "»" closes it,
  then come its name and, at the end, its own buttons, though a row has some before its name; on a phone Close is an "✕" at the end.
  It leaves the page the larger part, and a list half, until the person drags its edge
  (`WidthEdge`), and never less than 30%; the width is kept on the device. In Code it is
  the chat Ask Claude opens, in the right sidebar's place; its sections come
  back, as they were, when it closes or when the person asks for them. Beside a
  Page it is its history, or a row of a list on it. The button that opened a chat or a history is pressed
  while that shows, and closes it too.
- What is read on a Page stays where it is as the panel opens, and only what is pressed moves
  (`StaysPut`, `useRoom`). The title, the text, the columns of a table and of a board keep their
  place and width and go on under the panel. A table and a board scroll sideways by themselves up
  to its edge, and the Page as far as its text is cut; the caret and the focus come into sight.
  While the edge is dragged only the panel moves, over the Page, and the Page is laid out once, as
  the edge is let go of (`holdPage`, `apps/web/src/shell/held-page.ts`). A table that goes on
  under the panel ends in a hairline before its "+" there, as at its left, with no fade.
  The top bar's buttons and the line over a View's rows end before the panel: `inSight` for such a
  line, `upToPanel` for what scrolls by itself. That line never wraps: Filter and Sort become
  their icons, and the Views without room go into "4 more" (`PillLine`), never the one that
  shows. The editor in Code has no such place to lose, and takes the room that is left.
- The name of a chat beside a page opens the others of the Project or the Workspace
  (`ChatSwitcher`), where there are any: "New chat", then the one last at work first, each with
  its `StatusMark` and its age, narrowed by what is typed. What the chat was asked about, the
  Page and the words of it or the file, goes along to the one picked. Without another chat the
  name is only a name.

## A chat

`apps/web/src/chats`: one column (`ChatColumn`), from the title to the
message box, in `text-chat`.

- On a page of its own it has all the room beside the sidebar. "Full width" in its "…",
  ticked at first, gives it a column of 43rem instead, for every chat and Workspace on this
  device (`chat-width.ts`). Beside a page it is never wider than that column, and a phone
  has no such line.
- However wide it is, what is written keeps to lines of 52rem, Claude's at the start and
  the person's at the end. Tables, code and diffs take what they need of the rest.
- A table in Markdown, in a chat or a document, scrolls sideways before its columns get
  too narrow (`cellWidth` in `apps/web/src/code/markdown.tsx`): up to 20 letters stay on one
  line, and a sentence has room for some words in each.
- What Claude does is one quiet line each (`ToolLine`): an icon, a verb, what
  it is about, and an edit's `+1 −1`. The verb says how far it is: "Wants to
  edit", "Editing", "Edited", "Couldn't edit", "Was editing" (cut off). A line folds open under itself
  to its diff, its command and output, or its plan; a link in it stays one. Every line is as
  wide as the column, with its arrow at the end, so the arrows of all of them stand in one column.
- The steps between two messages are one line (`StepStretch`): "Read 3 files and ran 2 commands",
  with "1 failed" after it. It folds open to a line for each step. While Claude is at them it is
  the step it is at, and how many there were: "Running pnpm test 8 steps". One step alone is its
  own line. Open, it says what is done so far, and a step that runs says so itself. A question
  and a plan stand by themselves, since the person has a part in them.
- What Claude thinks is a step too: "Thought" and its first words, with all of it behind that.
- An approval that is over is one quiet line under the call it was about (`SettledApproval`):
  "Allow. Answered on the desktop." Where that doesn't fit, as on a phone, it wraps. Once the
  call has gone into the turn's summary, the line names what it was about.
- A tool of Loom's own (`LoomToolLine`) names the Page it is about, a link to it:
  "Read Landing", and a picture or a file in it first: "Looked at gauge.jpg in
  Landing". One of a message stands alone: "Looked at gauge.jpg". A search says how
  many there are, "nothing found" included, and folds open to its words in full and
  to the Pages Claude was given. One that changes Pages ("Made", "Edited", "Moved", "Deleted") folds open to what it
  changed; of several it says "5 Pages", with a row for each behind it. A file that became
  rows is "Imported jobs.csv into Jobs", with how many, and "Read jobs.csv" while Claude only looked.
  "Tried out Jobs" is Claude looking at what a Button or a reminder would do, and "Tried out 3 steps
  on a copy" what it did where the person sees nothing of it; neither changes a Page.
- What went with a message stands over its words (`MessageAttachments`): pictures
  side by side, small, large at a click, then a line for each file with its size.
  One that is gone says so, as in a Page.
- On the message box each is a chip, with how far it is once that takes over a
  second. A message sent too early says "Sends once Loom has survey.pdf." and then
  goes by itself, unless the person writes on, also from another page or after a
  reload. With its files there and something else in its way, such as another chat at
  work in the Worktree, it says "Sends as soon as it can." One that Loom or this device
  refuses has a line under the chips, as in a Page: "survey.pdf: Not sent", with "Try again".
- A link in a message is underlined. One to a Page (`LoomLink`) has the Page's
  icon before it and opens it in Loom; one to a website opens beside Loom.
- A chat across all Projects says "All Projects" where others name their Project, and
  the sidebar marks Home for it. A link in it that leads out of Loom shows its
  whole address and asks before it opens (`chats/all-projects.tsx`).
- A picture from another website is never loaded: its words are a link to it, "[A map]".
- A turn's end puts one summary (`ChangedInTurn`) in place of its edits: every
  Page, then three files and "Show N more". An edit that failed or was cut off
  keeps its line, among the steps.
- A changed Page's row says where it was put and what became of it: "New",
  "Moved", "Deleted". Across all Projects every row names its Project, whole.
  The way on to the place shortens from its start (`FolderPath`). The row
  folds open (`PageChanges`) to the place in full, to the Page's passages in a
  message's size, marked as an old Version marks them, and to "Open Page".
- Several rows of one Database are one line under its name, "50 rows", which folds
  open to ten of them and "Show 40 more", with one Undo for all. A row says what it
  holds, or "Who:" with the value struck through and the one that came. A call on
  rows alone says "Made 50 rows of Jobs in the garden".
- What a turn changed in Pages has one Undo at the end of the summary's head
  ("Undo Page changes" where files are listed too), and each Page its own beside
  "Open Page" (`UndoButton`). Undone, the same button says "Redo", and the row
  says "Undone", "In the Trash", "Undone in part" or "Left as it is". What was
  changed since is named under the head, a line for each Page, for as long as
  the Undo stands. After 30 days the head says "Undo ended after 30 days".
- A diff is the same in a line, in the summary and on a card (`EditDiff`): line
  numbers, an edge, a soft fill. "Open file" leads to the file in Code.
- What waits on the person is an amber card above the message box, and shows the
  whole of what it asks about: the diff, the command, the plan, all that a call of a tool of
  Loom's asks for. A plan or a call too long for the card scrolls in it (`AskedBox`), under
  "More below" until its end shows. Once answered, a
  question moves up into the Transcript without its colour and an approval leaves its line there, and the focus passes to the
  message box, except on a touch screen, where that would open the keyboard.
  In the Inbox the focus passes to the next card that waits, to none of its buttons,
  and to the title once none does.
- The message box (`MessageBox`) holds its files at the top, the words, and a
  bar: what goes with the message at its start, Send at its end. Send and Stop
  are round (`size="send"`) and share one place; Stop moves beside Send once
  there are words to send.
- How Claude works is picked in that bar (`AgentChoice`): the model, the reasoning and the
  permissions, each a quiet menu whose button names the choice, "High reasoning". In a chat
  that is there only the reasoning can still be picked, and holds from the next message on.
  A narrow box says "Model" and "Reasoning" for the defaults (`MessageBoxChoices`).
- `@` in it lists Pages, then at most three files under a hairline
  (`mention-list.tsx`): a `CaretList`, at the caret, and on a phone on top
  of the message box and as wide. On Home a phone has no room over the box: with less
  than three rows there the list stands under it. A Page stands in the sentence as a
  link to one does in a text, its icon always on the line its name starts on; a file
  becomes a chip.
- `Esc` in a message box closes that list, or else what the box stands in: the chat beside
  a page, a Workspace's open bar. A paste, a pick from the list and a new line are each a
  step of their own to take back.
- New Workspace has the same box for its first message. There `Enter` starts a line and
  `Ctrl+Enter` creates. Opened from a Page it is all filled in and Create has the focus,
  so `Enter` alone starts it. On a phone the results then stay shut until the person goes
  to them, so the first message is in view.
- Where a mentioned Page is another Project's, a quiet line under the words says
  "Claude can read and change this Page and everything in it".
- A sent message shows its Pages in the sentence, and under it in quiet lines
  what went beside it: a Page, words of it in quotes, an image of the repository by
  its name.
- When the Page a Workspace was started from has changed since Claude read it, a quiet line
  over the message box says so and that Claude gets the changes with the next message
  (`SourceChanged`). That message then says "What changed in" and the Page.
- Send empties the box, and what is written from then on is the next message: it
  stays there, after the words of one that failed, or goes on to the chat that
  started, with the caret. New Workspace and the commit box do the same.
  Who has gone elsewhere meanwhile, or closed the dialog, isn't pulled back.
- What Ask Claude attaches is a chip like any other, and can be removed. It is
  attached once, on opening; the next time, what shows then takes its place.
- Following a chat down stops when the person scrolls up or folds something
  open, and starts again at the bottom, or when they send a message.

## A Workspace

`apps/web/src/workspaces/workspace-page.tsx`: its chat, with its own title and
status on top. Its further chats are pages of their own, without the bar.

- Started from a Page, it has that beside its title as a chip (`PageChip`), which opens
  it, and is in secondary text with "deleted" after it once that is. On a phone the chip has a line of its own.
- What it changed so far is a bar on its message box (`ChangeBar`), in the
  sidebar's tone: the files with their counts, the Check, and Land. It opens
  upwards, to the files or to what the Check printed. A Check that failed opens
  it by itself, once. While nothing has changed, the bar is there only for a
  Check that runs, failed or was stopped, and has no Land.
- Land is outlined, and filled once the Workspace is ready to land. While it
  waits, the bar says in words for what.
- What keeps the Workspace from its work is a card at the top of the chat
  (`WorkspaceStage`): the setup, or what couldn't be made or closed.
- Closing is in "…" at the top bar's end, and asks first. Landing and closing
  are dialogs of the page: ask for one from anywhere with `askForDialog`.
- A further chat started in another window takes the page, but never from under
  what the person writes: their chat then goes on as a page of its own, in place,
  and says that the other one works.
- Once it is over, a note on how it ended takes the message box's place.

## Search

`apps/web/src/palette`: one box, a line of three menus under it and one list
(`CommandPalette`), with no headings.

- A line has an icon, the name, and at its end in secondary text the Project,
  then "Closed" for what a closed Workspace holds. A match in the text adds a
  second line with the words around it; what matched is marked (`Marked`).
  In a PDF of the Page's they begin with its name: "in Contract.pdf: …". A long one is cut before its
  ending.
- What was found comes first, commands below it after a hairline. A command that
  can't run now stays in the list and says why, below its name where both don't
  fit on one line.
- The menus narrow it to a Project, a kind (Pages, chats, Workspaces or files) and to
  what was changed lately (`NarrowSearch`). They are quiet while they take in everything and
  filled once one narrows. The box has the focus again after a pick, and closing Search
  forgets it. Narrowed, there are no commands and no line about the Trash, and before
  anything is typed the list has all that is left, what was changed last first.
- Nothing found while it is narrowed offers only to search everything for the same words,
  and Search stays open for that.
- Nothing found offers a new Page of that name, then "Ask Claude", which puts the
  words in Home's message box with All Projects picked.
- What the Trash holds is one quiet last line, "2 more in the Trash", which opens
  the Trash with only those and the way to the rest.
- A match in the text opens the page there, one in a PDF at the PDF's line. It is
  marked with the `found` highlight (`markPassage`), which goes at the first
  click or key. It takes no hue, as nothing that is only chosen does.
- On a phone it fills the screen, and Cancel stands beside the box.

## A Quick note

`apps/web/src/quick-note`: a few words, links, photos or files that go to the end of the
day's note, or become a Task or a row of any Database.

- `QuickNoteBox` is the box alone and knows nothing of what it stands in. In Loom that is
  a dialog (`QuickNoteDialog`), from the pencil at the end of Home's top bar and from
  Search. Its top stays where it is as it grows, and on a phone it stands at the top
  edge, over the keyboard. A tap anywhere in the box writes in it.
- It has the message box's look: files at the top, the words, and a bar with the clip,
  "Note", "Task" and "Row" (`choice`), and Save at its end. `Enter` starts a line and
  `Ctrl+Enter` saves. A Task has a second bar: its Database, "Moving › Tasks", and its
  due date, "No date" until one is picked in the panel a Date has. What a Database
  doesn't have isn't there, nor "Task" without a Database that takes one, nor "Row"
  without any.
- A row's Database and what that asks for stand between the words and the bar
  (`RowFields`), so that Save comes last: a name and its field for each Property, a Date
  with today in it. A number has the number keyboard of a phone and takes a comma or a
  point. What can't be read is said under its field once that is left, and Save goes to the
  first of them. Enter goes to the next field, and saves in the last one. Saved, the box
  stays on "Row" with that Database, also the next time it opens.
- What a Database asks for is picked in its View's "…", "Quick note" (`QuickEntryPanel`), in
  the lines "Properties" has (`PropertyLines`). Until then it is the first three of the
  first View that the box can fill in.
- Saved, the box is empty and stays, and a quiet line under it says "Saved to today" or
  "Saved to Tasks", with Open, until the next words.
- What isn't saved stays in it, also when it is closed or Loom is, and why is said under
  the box. What has to be settled first is asked there too, and settling it saves the note.
  Without a Project the question asks what the first one is called, and that one keeps them.
- In the desktop app a shortcut opens it from any program, `Ctrl+Alt+N` at first, in a small
  window of its own (`QuickNoteWindow`, `docs/quick-note-window.md`): the dialog's surface,
  title and Close, with a field that fills it. Saving closes that one, and so does Esc, also
  before the answer is there: the next opening then says what came of it. It is narrow and
  yet no phone (`data-small-window` on its page): what is typed has a computer's size
  (`computer:`), and the due date's panel stands at its button.
- On the phone it has an icon of its own (`phone/phone-quick-note.tsx`, `docs/remote-access.md`):
  a page with its name, the box and nothing else of Loom, which opens while the computer
  sleeps. Save empties the box at once, whether the computer is there or not. Its icon is
  Loom's with a pencil.
- What waits stands under the box (`waiting/waiting-notes.tsx`): "Waiting on this phone: 2",
  when it goes, and a row for each with its first words, when it was written, where to and
  its photos. What is sent in a moment is never said to wait; a longer turn says "Sending
  from this phone". Afterwards the quiet line says "Saved to today", or "3 saved to Loom".
- What Loom has to ask about one that waited stands between the two
  (`waiting/note-question.tsx`), one note at a time, and never takes the focus from the box.
  "Later" puts it off, and then the note's row has "Pick its place". In Loom itself a toast
  says so, and its "Pick one" opens the question. Of a row whose Database was changed it names
  what doesn't fit, each with why, to be put into the row's text or back in the box. Save is the page's one main action, so the
  answers are `outline`.
- A file that is neither on the phone nor with Loom any more holds its note, and the row says
  so with "Send it without". One the device has no room to keep is said under the box at once.
- Trouble that isn't about one note stands over the box, on `muted`, before anything is
  written: the phone is signed out, or can keep nothing.
- A phone that is signed out names no Database. What was begun as a Task stays one, with its
  due date, and so does a row, with its values but without their fields. A quiet line under
  the box says so; it goes to the Database it had. Where
  the phone never knew one, the line says that this becomes a note.
- After an update the page gives way to the new one by itself, but not while the person has it
  in use, or while something on it is kept nowhere else. Then a notice at its end, where it
  moves nothing, says "A new version of Quick note is here", with "Open it now" once nothing
  would be lost.
- The shortcut is the first row of Settings' Keyboard, only in the desktop app. A line under
  it says when another program has it.

## A Page

`apps/web/src/pages`: its title and its text, both typed where they stand, with
no Save button and nothing that says "saved".

- The text is `text-document` in a column of 43rem, with 3.5rem beside it for what
  appears next to a block; a phone keeps 1rem.
- "Full width" in its "…" gives a Page all the room beside the sidebar, for long tables,
  and a tick says that it has it (`pageWidth`). It is kept for each Page, on every device,
  and so for a Database and a Template, whose Pages start with it. It is no change to
  what the Page says, so no Version has it, and an old Version shows in it too. A phone
  has no such line.
- "Lock" in its "…" has a Page stay as it is, on every device: title, icon, cover, style and
  text. While it is locked the top bar says "Locked" (`LockedSign`), and a press there unlocks
  it, with "Lock again" in the line that says so. On a phone, and in the card of a row, the sign
  stands beside the icon, so that the bar keeps its room for the name.
  Nothing that would change it is offered, but for "Style" and a row's "Rename", which are
  withheld with the reason. What isn't the Page's own can still change: the values of a
  row, the rows a View in its text shows, and what a button there adds; how those are set up
  stays (`useSetupStays`). Claude is refused too, and is told why. A copy isn't locked, and a
  Database can't be.
- The last line of its "…" says how many words and characters its text has, counted as the menu
  opens (`WordCount`), and the one over it those of the
  selected words or the marked blocks. A Database, a
  Custom block and a Page without a word have no such line.
- "Duplicate" stands after "Move to…" in the "…" of a Page and of a row, and in the
  sidebar's (`duplicatePage`). The copy stands right under it with all that is in it, and is
  called "Plan (2)". From the Page itself, or the card of a row, the copy opens in its
  place, and Undo shows the first one again; from a list the person stays there. A line
  names it and offers Undo, and says "Duplicating…" while a large one takes longer than
  `spinnerAfterMs`. In a closed Workspace it is withheld with the reason (`whyNoDuplicate`).
- The editor draws the blocks, so their look is in one sheet,
  `packages/ui/src/styles/page.css`, by the tokens. A new kind of block adds its
  look there.
- A Custom block has what its code draws in the text's place, as wide as a Database may be,
  and "Show the code" in its "…" (`apps/web/src/blocks`). What Loom has to say of it is on a
  card over it, with Ask Claude: that something in it failed, in the code's own words, since
  Claude mends it by them, or that it drew nothing. It wears the Theme by its tokens.
- A View that a Custom block draws has the block where a layout's rows stand, with Loom's own
  line of Views, Filter, Sort and New over it. What a press in it changes shows at once, as in
  any layout, and `Mod+Z` takes it back. What Loom doesn't let it change it says in a toast,
  “Nothing changed: …”, with the reason. On the block's own Page the first such View's rows
  show, only to look at, with a link to it over them.
- A Custom block in a Page's text stands under one quiet line: its icon and name in secondary
  text, which lead to its own Page, and its "…" at the end. "/" and "+" list those of the
  Project under "Custom block".
- A title or a text without words says so in secondary text: "Untitled", "Write
  something, or type / for more". Everywhere else a Page without a title is
  "Untitled" (`pageTitle`).
- `Enter` starts the next block, and `Shift+Enter` another line in the same one, with no gap and
  no second bullet or box. In a cell and in code both make a line.
- `/` and "+" open one list of blocks under the caret, with rows of
  `h-row`; what is typed narrows it, and Enter takes the first. The kinds, their
  names and icons are in `block-kinds.ts` alone, for "Turn into" as well.
- "Page" stands in both: "/page" makes an empty one inside the open Page and opens it at its
  title, and "Turn into" makes the blocks one, with their first line as its title. A link
  to it is in their place. "Move to…" in a block's menu takes the blocks to the end of
  another Page (`send-blocks-dialog.tsx`): the ones changed last first, and rows once they
  are searched for. A line says that either is done, with Undo, which `Ctrl+Z` does too.
- A Synced block (`synced-view.tsx`) looks like any other blocks. A thin line stands around it
  only while the pointer or the caret is in there, with a button on the line's end that says in
  how many Pages it stands: it lists the others, copies the block and stops syncing here. In a
  locked Page it does all but the last. Where writing stands at the foot, a thumb's button would
  cover the first words, so the block's panel says it instead.
  "Copy and sync" in a block's menu makes one of it and puts that on the clipboard; pasted, it
  is the same block. `Enter` in its empty last line goes on below it.
- A card (`card-view.tsx`) is a box around any blocks: the Page's ground with a hairline, or
  filled softly with one of Loom's colors or gray, and then without a line. Where the Page's style
  has cards it has their fill, line, corners and room. "/" has "Card"; "Put in a card" in a block's menu
  puts one around it, and in one the menu has "Card color" and "Remove only the card", which leaves
  its blocks. Alone in a column it is as high as the column beside it. `Enter` in its empty last
  line goes on below it. All tokens in a colored one are its own (`cardStyle`).
- Selected words have a bar over them (`selection-bar.tsx`): the kind of their
  block, bold, italic, strikethrough, highlight, code and link, each with its shortcut in
  its tooltip, and last Ask Claude. It waits until the pointer lets go, goes below
  where there is no room above, and at the top of what is seen of words that go on
  past both edges. It never shows over code.
- `@` opens the Pages under the caret (`link-list.tsx`), in the look of "/"
  (`CaretList`): this Project's first, one of another with its Project's name,
  and last "New Page", which goes inside the open one. That line is always there. With
  words typed, at most three Workspaces, chats and files stand between them, all
  together: the best of each kind first, a closed Workspace with "Landed" or "Closed"
  at its end (of another Project, "loom-docs · Landed"), a file with its folder. Files are the Page's own Project's. The list closes once the words read as a sentence, so that Enter ends its line: no
  Page has them, and they hold a full stop, a comma or another such sign, or are more
  than three words. Where only Workspaces, chats or files have words that end with such
  a sign, the list stays with none of them marked: Enter ends the line, an arrow key
  marks one. With such a sign, a slip in a file's name isn't forgiven.
- A Date in the text is a quiet chip with its words, "Today" or "Friday, 14:30", and a small
  bell after them where it reminds (`DateInTextView`). A press opens the panel of a row's
  Date, and "No date" there takes it out. "@" offers days beside Pages: "@friday 14:30", "@5
  Jan", "@remind me tomorrow at 9:00". One that is said in full stands first; what may be the
  beginning of a name comes after the Pages. "/" has "Date" and "Reminder", which open their
  panel at once.
- An equation is drawn from its TeX, in ink: among the words of a line, or as a block in the
  middle of the column, which scrolls by itself where it is wider (`EquationView`). "/" has
  both, `$x^2$` makes one as it is typed, and `$$` and a space a block. A press opens its TeX in
  a `Panel`: what is typed is drawn in the text at once, Enter or leaving keeps it, and Esc
  leaves it as it was. Without any TeX it goes. TeX that can't be drawn yet is no error: what
  could be drawn last stays, and the panel says so in secondary text. Kept like that, it is its
  TeX in the code's look. "$5 and $6" are prices, and stay words.
- Code in "Mermaid" shows the diagram it draws in its place, in the letters and colours of the
  Page and on the fill that code has (`CodeView`). A press on it, "Edit" or an arrow key brings
  the caret to its lines, which then stand over it: what is typed is drawn at once, and they go
  when the caret does. What can't be drawn yet stays code, with the words of the line to look at
  in secondary text. It gets no smaller than three quarters of its size, and scrolls by itself from there.
  Links in it lead nowhere. "/" has "Diagram", which puts in a small one.
- A link to a Page, a Workspace, a chat or a file is its sign and its name, in ink
  over a quiet line; lines of a file follow its name, as "landing.ts:40–52". A link to
  a website has the link colour. One to something deleted is in secondary text, with
  "deleted" after it, and still leads there; gone for good it is "Deleted chat", say,
  without a line where nothing is left to open. A closed Workspace's says "landed" or
  "closed" (`linked.ts`).
- Resting on a link to a file shows its path, its lines and its Project
  (`file-card.tsx`). A click opens it in Code, at its lines, which are marked: in a
  Workspace's Page the Workspace's copy while it is open, everywhere else the Project's.
- A link to a file says where it is today, without changing the text. Moved, it has the
  new name, and its card says what it was linked as. Rewritten lines have "changed"
  after them, and Code opens near the old place with the toast "These lines have
  changed". A file that only an open Workspace has shows that Workspace's name, and
  opens there. One that is "deleted", or "not in this Project's code", leads nowhere: a
  click opens the card, which says when and by which commit, or why it may be missing,
  and stays until it is put away. Until git has answered, a link shows what it was
  written as; it never waits.
- "Copy link" is in the "…" of whatever opens as a page, and in Code in the menu of a
  file and of the selected lines. Pasted into a Page, the address becomes such a link.
- A block's menu has "Copy link" too (`part-links.ts`). Such a link says its Page and what the
  block says now, "Beds for next year › Order the seeds". It opens the Page there: the block
  is near the top, in a tint that fades within two seconds, and has the caret, but not on a
  phone, where the keyboard would come up. A deleted block's says "deleted" and opens the
  Page at its top, with the toast "The block this link led to isn't there anymore."
- From two headings on, a Page has an outline (`outline-lines.tsx`): thin lines at its right
  edge, in the middle of what is in sight, longer for larger headings, and in ink for the one
  the person is reading under. Resting on them opens the headings without taking the caret;
  a press on one goes there and puts the caret in it, and opens the sections around it. A
  phone has the same list under "Outline" in the "…", and so has a Page with a chat over it.
- "Copy as Markdown" stands under "Copy link" for a Page (`copy-page.ts`): what its file in
  an export says, with links and pictures that lead into Loom. The text comes from the
  server, so the toast says "Copying…" first, and why when nothing was copied.
- Resting on a link to a website shows its address with Copy, Edit and Remove
  (`link-card.tsx`), and in an old Version with Copy alone. A click opens it. Words
  that are selected have the bar, and no card.
- "+" and the grip stand in the room beside the block under the pointer, and
  never under touch: beside its first line, or at the upper edge of rows that stand there alone
  ("Hide controls"), whose own dots and ticks are beside that line. Left of a box (a card, tabs, a
  callout) they are the box's own, never those of what is in it, so of boxes in one another each has
  the room up to its own edge. A box with padding has them at its upper corner. In a box the grip
  stands in its padding, clear of its edge; where "+" doesn't fit beside it, the grip's menu has "Add a
  block below". Beside a block higher than the page they stay in sight. What the grip's menu and drag do, the keys do too: Esc marks
  the block, arrows go on, `Alt` with an arrow moves it.
- A press beside the text that is dragged marks every block its box touches (`mark-by-mouse.tsx`).
  Shift and a click mark on to that block, and with words selected in several blocks the grip of
  any of them is about all of them.
- Marked blocks are under the `selected` fill, all of each and whatever it has of its own:
  pictures, code and Views too. What is marked is what an action is about. A drag shows
  where it lands as a line in `landing`, as far in as the list.
- A section that folds is its title in the text's size, `font-semibold`, with a chevron before
  it, and what is in it one step in, whichever block that is (`section-blocks.ts`,
  `fold-view.ts`). Which are open is each device's own (`open-sections.ts`) and no change to
  the Page: they start shut, but for one just made. The caret, a match of Find in Page and a
  block that lands in one open it. An old Version, a changed passage and an export show all
  of it. Without words its title says "Untitled section".
- Its title can be as large as one of the three headings and then looks and counts as one, also
  in the outline: "Folding heading" in "/" and "Turn into", or "# " at the title's start. A
  heading turned into a section takes in what is under it, up to the next one that isn't smaller.
- Columns are two to four beside each other, equally wide at first, 2rem apart and without a
  line between them. Under a mouse the gap shows an edge (`columns-view.ts`), a line in its
  middle. The grip and a row's dots come in the gap too, but go while the pointer is on the edge, and
  ticks, which stay while rows are picked, stand clear of the line. For a table or a feed on its right
  the gap is 3.75rem, for a list 4.5rem. The edge goes
  along with the pointer. Let go, it glides to the nearest twelfth of the room, and no column
  gets less than two of them; a double-click makes them equal again, and Esc lets go. "Column width" in the menu of a block in one has the quarters, thirds and half. Where the text is narrower than 28rem, or 40rem for three, they stand under
  each other in the same order, so also on a phone; four stand two and two in between. "Add a column" and "Stack the columns" are
  in the menu of the columns; there is no "+" between two of them. A drag lands in the
  column under the pointer, and `Alt` with an arrow goes through them one after the other.
  While a block is dragged, and at no other time, each column of the Page has a pale ground, over
  half of `accent`: no line and no frame, which would read as a table. Those that a Page's style
  draws as cards need none.
- Boxes stand on a grid of twelve: columns that a Page's style draws as cards, those that hold
  nothing but boxes (`data-columns="boxes"`), and figures in cards. Beside each other and one under
  the other they are `--card-gap` apart, 0.875rem without cards, so the edges of a row are in line
  with those of the next (`--on-grid` in `page.css`). Ticks and dots of rows have the room in the
  card then, and a card with a list has a little more of it at its sides. Words keep 1.25rem from a box.
- A block that is dragged to the right edge of another one, or pulled out to the left of it, comes
  to stand beside it (`side-landing.ts`), and a line on end shows where. The two are in columns
  then; beside columns it is one more of them, and one that has a column to itself takes it along.
  Where columns would have no room beside each other it lands above or below, as ever. "Put beside
  the block above" in a block's menu does the same. A column whose last block is dragged out goes,
  and one that is left is no column any more. When that block goes by a key or is deleted, the
  column keeps an empty line; Backspace there takes it away.
- Tabs are a row of the pills a Database's Views have, and under it the blocks of the one that
  shows, in a hairline frame around both (`tabs-view.tsx`, `.tabs-block` in `page.css`). It looks as
  a card does, so it needs no style of its Page; where that has cards it takes their edge, corners
  and fill, and tabs in tabs or in a card have no frame of their own. "/tabs" makes three. A press
  shows a tab, and one more opens its menu: rename, icon, "Copy link", order and Delete. "+" adds
  one at the end and asks for its name. The arrows go from one to the next, `Alt` with an arrow or
  a drag puts them in order, and names that don't fit go on in a next row. Which one shows is each
  device's own (`shown-tabs.ts`) and no change to the Page: the first, until the person turns to
  another. The caret, a match of Find in Page and a link to a block in one show it, and so does a
  dragged block that rests on its name. An old Version, a changed passage and an export show all
  of them, each under its name; a picture of the Page for Claude has the first under the pills and
  the others so, those of a View too (`EachTab`). On a locked Page they only switch.
- A quote and a callout hold lines and lists, and nothing else. An item in one has its own
  grip; what it becomes, when that isn't a line or a list, stands between two of them.
- A callout is its icon, a button for another, beside its lines, on the soft
  fill. Code has the code editor's colours, with its language and Copy at the top
  right. Code and a table that are too wide scroll by themselves.
- A table has a grip at the left of the row under the pointer and one over its column
  (`table-grips.tsx`), the same six dots on the table's edge (`DragHandle isOnEdge`): dragged it
  moves that, as anything in order does ("Dragging"), clicked it selects it whole, and then `Alt`
  with an arrow moves it too. The table's menu moves the row and column of the marked cell. The
  first row's names stay names by their place: what comes there has them. A merged cell holds
  its rows and columns together.
- "Turn into a Database" in a table's menu makes it one inside the Page, called what the
  heading over it says, with a View of it in its place. Nobody is asked anything: the first
  column is the rows' titles, a column of numbers, days or ticks alone gets that type, and
  whatever can be read in two ways stays text. "Undo" brings the table back.
- A picture is a third of the text wide, two thirds, or all of it, and never
  larger than it is. Its edges snap to these under a mouse; the menu has the
  same three. Its one caption stands under it in secondary text and is its `alt`.
  A click shows it large in a dialog.
- A file is a line on the sidebar's tone: sign, name, size. A PDF opens in the
  browser, anything else is saved. A video or a sound plays over its line with the browser's
  own controls, never by itself; one the browser can't play has its line alone. So it is
  too in a chat, on paper and in a picture of the Page.
- Both stand in the text as soon as they are added. A line shows how far one is
  sent once that takes over a second, and what waits for a connection says "Not
  sent yet". What Loom or this device refuses has a line under it, "Not sent", with
  "Try again". One that is gone names itself: "kitchen.jpg is missing. No backup
  has it."
- An embed is a line like a file's, with a globe and the website's address, and the
  website over it (`embed-view.tsx`). Until the person presses "Show" on this device there is
  a dashed box with that button in the website's place, the line has the whole address, and
  nobody is contacted. A video stands 16 to 9, a player of sound as high as its site says, and
  any other website low, medium or high, in its menu. Whoever puts one in sees it at once. "/" asks for the
  address in the list itself, and the card of a link that is all of its line has "Show it here"
  under the whole address. A spinner on white stands there while the website is on its way. Where
  the Page can't be changed, "Hide" stands at the end of the line. In a chat, on paper and in a picture of the Page it is the line alone.
- "…" in their corner opens their menu under touch and from the keyboard.
- What is pasted keeps its shape and takes the Page's look. Nothing in a
  Page is loaded from another website by itself: Loom gets its own copy of a picture in
  what is pasted (`fetching-pictures.ts`). An empty box of its size stands there meanwhile,
  and a link to it if there is none. What is copied out of Loom, a picture in a
  cell, a quote or a callout, and one in Markdown stay links.
- An address that is pasted alone, or a few with one in each line, is a link at once and
  says the website's title as soon as Loom has it (`naming-links.ts`), without a sign that
  it is on its way. Ctrl+Z brings the address back. One that is copied out of Loom, and one
  that is typed, stay the address; typed, it is a link from the space or `Enter` after it
  (`linking-addresses.ts`), and Ctrl+Z takes the link alone away.
- A Page without a text offers "Ask Claude to write it" and "Make it a Database" beside
  each other under its first line, until something is written.
- A menu gives the caret back where it was.
- On a phone, and wherever the main pointer is a finger, one bar does what "+", the
  grip and the bar over selected words do (`phone-bar.tsx`): 48 px high, on top of the
  keyboard, there while the text is written in. It stands in the shell's `Foot`, which
  takes its room from the page. "+" and "⠿" open a panel where the keyboard was, as high
  as that was, with rows as high as the bar (`panel-row`); a panel stays while what it does can be done again.
  The list for "@" stands over the bar, and the field for an address in its place, each
  with a Close. Over selected words the bar is full on a narrow phone, so the button that
  puts the keyboard away is there only without any. What a panel is about is drawn in the text: the block, and the selected
  words.
- Whatever takes room from a Page, the caret or the marked block stays in sight
  (`showCaret`), and so does a caption that is written. A tap on the bar never takes the
  focus from the text.
- The caret says where the person is; the title and the text take no focus ring.
- A block changed elsewhere is tinted at once and fades after about two seconds.
  The caret and what the person sees around it stay where they are.
- While Claude writes on it the top bar says "Claude is editing", in the colour of
  work, until its turn ends; a press opens that chat. On a narrow bar it hangs
  below it, as a lost connection does, and gives way to that, and to "Not sent yet".
- Its icon stands over the title: a plain sign until the person picks an emoji or one of
  Loom's own icons, in a color or not (`IconPanel`, in a `Popover`). Those are Google's Material
  Symbols, rounded and filled, so that they stand as strong as an emoji; the signs of Loom's own
  screens stay Lucide's lines.
  The panel opens on the kind the icon is of, else on the last one used. Its signs stand close
  together, twelve in a row under a mouse, under the names of their categories (`IconGrid`), and
  a bar under them has a sign for each category, the one in sight filled, that leads there. What
  is searched for stands without categories. Beside the search are a button for one at random
  and one for the color; both change the icon there is at once and
  leave the panel open. Lists, rows and the way in the top bar show the icon
  before the name, through `PageIcon`; by itself it is a `PickedIcon`. Without a color it has
  that of the words or signs around it. How it is kept: `docs/adr/0026-an-icon-is-one-text.md`.
- A cover stands across the whole width over the icon and the title (`CoverStrip`), low, medium
  or high, and lower on a phone. The icon that was picked overlaps its lower edge, an emoji or
  one of Loom's own; the plain sign and any
  line above the title stay below it. Without one, "Add cover" stands beside the icon when
  the pointer or the focus is on the head, and always under touch. "Change cover" and
  "Reposition" stand on it in the same way. "Add cover" and "Change cover" open
  `CoverPanel`: photos from Pexels, the gradients, an own picture and the height. A search for photos
  goes out with Enter only, as each counts against the person's key, and what it finds stands in the
  place of the gradients until it is cleared (`PhotoSearch`). A picture is
  moved with the pointer or the arrow keys, saved with "Save position". No words of the Page
  ever stand on a cover, but for who took a photo from Pexels, on a ground of its own (`CoverCredit`).
- Its style lays tokens of its own over the Theme's (`InItsLook`, from `lib/page-look.ts`), for
  what is inside the Page alone. So whatever is drawn there takes its colors from the tokens, as
  everywhere, and what floats over it stays the Theme's. A tint fills all the room the Page
  scrolls in. Any color can be picked: it gets lighter or darker until words in it read well.
  Headings and cards are drawn in `page.css`; a card in another is not drawn, unless it was put in
  the text by itself.
- "Style" in its "…" opens `StylePanel`: the color, its tint, the font, the size of the text
  and one switch for cards. What else a style has is Claude's to set, and a line there says so.
- Blocks in a box (`styled-view.ts`) are drawn by a look that Claude made for the Page, by its
  name alone: `boxStyle` asks for the values that `pageLook` sets on the Page's element. A
  callout and a figure with a look of its own are such boxes too. In a box all tokens are its own,
  so nothing that can stand in one needs to know of it. One that is all of a color is drawn by the
  side of the Theme that suits it, light or dark (`full-fill.ts`), so never ask in a component
  which side shows: take the tokens, and `color-scheme` for what the browser draws. Around a
  single heading, callout or divider a look is how that one looks, without a box around it. Words
  in a line have a look in the same way. "Look" in a block's menu, and in the bar over selected
  words, gives one of the Page's looks or takes it away; without looks it isn't there.
- A style also says how charts, tables and buttons look in the text (`page.css`, by `data-tables`
  and `data-buttons` on the Page's element). Charts get it by their tokens. Of buttons only "New",
  with the arrow beside it, and the person's own (`Button`'s `own`) change; Filter, Sort and "…"
  are Loom's controls and stay as they are. On a phone, where a table is a list, its lines and
  stripes are the list's.
- What belongs to it but isn't its text stands at its very end (`PageEnd`),
  under a hairline, in quiet lines folded shut: "2 Pages inside", "Linked from
  3 Pages".
- Its top bar starts a Workspace from it, or opens the one that is open
  (`useStartWorkspace`): outlined, an icon only on a narrow bar, and in "…" on a phone.
- The Workspaces started from it stand under the title and a row's Properties
  (`PageWorkspaces`), a row for each as in a Project's lists: the newest first, three
  until "Show more". They are Loom's words, no part of the text.
- One that landed says when and as what ("Landed yesterday, #12"), and folds open to its
  Result (`WorkspaceResult`), which the person types over where it stands: Enter or
  leaving it saves, Esc brings back what was there. While Claude writes it, it says so;
  without one the commit's title stands there. One that ended otherwise says "Closed
  without landing" or "Couldn't be made". On a phone these words are under the title.
- A Page in a closed Workspace says so over its icon, with the way out of it.
- When a copy can't go on, a note over the title says why and offers Reload, below
  what wasn't sent, with its Copy.
- The page of one that isn't there any more has its old name as long as this device
  holds what didn't get into it: words to copy, and by name what has none ("The picture
  beans.jpg"). It says whether the Page was deleted, or Loom went back to a backup since.
- Its history opens beside it (`WithSide`), from "…": by day, with who made each
  Version. One of Claude's names its chat, a link to it with a chat's sign; "Claude and you" is a turn
  the person typed in too. One of Loom's says what it did, in the name the status had
  ("Moved to Done", "Moved back to To do"), and names the Workspace with its sign, a link
  to it. One opens over the Page, which stays as it was under it, with a bar on
  top that says which it is and holds Restore.
- Ask Claude (`page-chat.ts`) is in its top bar, over selected words, in the grip's
  menu, and under the first line of a Page without text as "Ask Claude to write
  it"; on a phone in the bar over the keyboard and in its "⠿". It opens a chat beside
  the Page, with the Page and what it was asked about as chips.
- A Page without text offers two Templates in outlined buttons after "Start from", the others
  in "More", on a line over the rest it offers (`StartFrom`). The caret goes to the title
  while that is empty.
- A Template opens as a Page with one line on `card` over its icon: what it is for, whether
  every new row starts from it, and that Pages made from it stay as they are
  (`TemplateLine`). A Database's has a second line, when it makes a row by itself in
  `strong` after the sign, with "Change…", or else only "Repeat…" (`TemplateRepeat`).
  Beside that stands "Value in title", a menu that puts `{Due}` where the title's caret
  was, or a Date's month. Once there is one the line says that rows fill it in, and in
  `destructive` which names mean nothing and stay as they are (`TemplateTitle`). A row that
  came by itself has one line over its icon, `text-xs` and muted, that leads to its
  Template (`MadeByItself`).
- When a Template repeats is set up in one panel, from its line, from the menu of a row and
  from "…" of its page (`RepeatPanel`). Nothing counts before
  "Save" or "Repeat", as each change makes rows and takes others away. Above that button it
  shows the next three days, and how many rows are there at once when it is several, or in
  their place what can't work. Where a Property links to one Database, "Makes" comes first:
  "One row" or "One for each Contract". For each, "From" and "Until" offer the Dates there
  before one day for all, "Takes over" ticks what has the same name in both, and the days
  say for how many of its rows they are (`repeat-each.tsx`).
- An old Version shows words that went struck through and words that came with a
  line under them. A block that is new or gone is filled whole, with a diff's edge.
  The icon before stands struck through beside the new one. It has the cover it had, and a line
  over the title says when that came, changed or went, with a sample of the one before. A row's values stand in
  their lines as on its page, marked the same way.

## An export

`apps/web/src/export`: "Export…" stands before Delete or Remove in the "…" of a Page
and a Project, and in Settings for everything. All open the shell's one `ExportDialog`
(`askToExport`).

- It asks first what it is for: "To import into Loom", a Loom file, which is picked already,
  or "To read without Loom", Markdown. The list under that says what is in the picked one and
  what isn't.
- The dialog goes from what comes out, to how far it is, to where it lies. How far is a
  line filled by the Pages done, with their count and the size under it. Close is its
  default, never Stop.
- It goes on when the dialog is closed; "Export…" shows it again, and a toast in the
  window that began it says how it ended. While one is made, every "Export…" shows that one.
- A folder that is there already is no failure: the dialog names the new one, and offers
  another place. What didn't work says why in `destructive`, then in grey what is left
  on the disk, and no more than Loom knows of it.

## A Page on paper

- "Print…" and "Save as PDF…" stand after "Export…" in a Page's "…". A browser has one, "Print
  or save as PDF…", because its own dialog does both. `Mod+P` prints the Page that shows.
- Paper has the Page alone: its cover, its icon, its title, a row's values that aren't empty, and its text
  or the View that shows. It is drawn once more for this, as wide as a sheet
  (`apps/web/src/print/printed-page.tsx`), and always on the Theme's light side.
- Nothing is left out because it would have to be pressed for: every row shows, sections are
  open, long words and code go on to the next line, and what is wider than the sheet is made
  smaller. A View's groups and columns that are folded stay folded.
- Nothing to press is on it. A kit `Button` is left out by itself; one that says something, as
  "2 rows without a day" does, stays with `data-on-paper`, and what else is only for the screen
  goes with `data-on-screen`. The variant `paper:` is for a class that holds there alone.
- A day is written whole there, never "Today": paper is read on another one.
- What a new block or View layout looks like on paper is part of building it:
  `print/printing.stories.tsx` shows sheets, and a browser's print preview how they break.

## An import

`apps/web/src/import`: "Import…" stands before "Export…" in the "…" of a Page and a Project, and
in Settings, and "From a CSV file…" under "New Database". All open the shell's one
`ImportDialog` (`askToImport`). What is pressed says where it goes: rows in a Database, Pages
inside any other Page or on top of a Project, and from Settings new Projects.

- A Loom file shows how many Pages are in it and since when, then in a plain list what becomes
  of them and what is missing (`loom-import.tsx`). There is nothing to answer, so Import has the
  focus. It opens the first Page, and the toast says where the rest is.
- Markdown is refused in words that say how to get a file that does come back.
- For a CSV file the dialog is one page, in the order a person thinks: the file, which is picked or
  dropped anywhere on it, what only they know, where each column goes, the rows as they
  will be, how many come in, and Import with their count. Each answer changes the rows
  under it at once, and nothing is made before Import.
- It asks only what the file leaves open, with a value of the file and what it would be
  each way: "1.234" as 1,234 or 1.23. Until then Import waits, and the line over it says
  for what. How the file
  was read stands under the columns, to be picked otherwise when Loom got it wrong.
- What doesn't fit is named by its line in the file, with why, and stays empty or leaves
  its row out, as the person says. It is a plain list, not in `destructive`: a few odd
  values are usual in such a file. Only a file that can't come in at all says so in that.
- One Undo takes back all of it. The Trash has the rows as one entry, "214 rows of
  Expenses", and so has it whenever more than 20 rows of a Database go at once.

## A Database

`apps/web/src/databases`: a Page with its rows in the place of a text. The page is up
to 72rem wide, or all there is with "Full width", so that a table has room; a row's own page is as any Page's.

- Under `narrowUnder` of its own width, wherever it stands, a table is a list: each row its
  title and up to three of its values, and a press opens the row (`useRoom`). It
  has no names of columns, so "Properties" in the View's "…" leads to their setup.
- The Views are pills over the rows (`Button`'s `pill`), with "+" after the last,
  which has every layout with its sign (`LayoutSign`). The first one opens first; which one shows is in the
  address, and Back doesn't go through them. Filter, Sort, "…" and New stand at the
  right, and wrap under the pills where it is narrow; there Filter and Sort have their
  count in place of their sign. A pill, a column's name and a row
  are dragged (Dragging, below), or moved with `Alt` and an arrow, or from their menu.
- A list is a line of `h-list-row` for each row: its title, and at the end the values the View
  shows, in words, as many as have room. It has the Groups, the totals and the order by hand
  that a table has, and no names of columns. On a narrow screen it is what a table is there.
- A gallery is a card for each row, side by side in as many columns as have room. Over the
  title is a glance at its Page: the picture of its cover or else the first one in its text, which fills its place, or else the first words in
  secondary text on `sidebar`, or nothing. "Card size" and "Preview of the page" stand in
  the View's "…". A dragged card goes in front of another, and the others make room. On a narrow
  screen two cards stand side by side, and of the large ones one.
- A timeline is a week, a month, a quarter or a year ("Time shown") across all of its width, so
  nothing scrolls sideways. Each row with a day in it has a line with a bar from "Starts on" to "Ends on",
  to the end its Date has itself, or of one day; one that goes on past an edge is cut straight there. The title stands in a bar
  with room, else beside it. Bars are `chosen`, or have the color of their rule, and today is a
  line in `primary`. A bar is dragged along the days, or by an end; `Alt` and an arrow
  moves it a day or a week, with `Shift` its end alone, and its "…" has the same. Rows before and
  after are counted under it, a press goes to the nearest, and those without a day are listed as
  under a calendar. Once rows wait for others ("Dependencies" in the View's "…"), an arrow in
  `muted-foreground` leads from the end of a bar to each that waits for it, behind the bars and
  their words (`WaitArrows`). It is `destructive` where that one begins too early, and its line says so in words. The
  dot that shows after a bar under the pointer is dragged onto the row that is to wait for it, and
  the "…" of that row has "Waits for…" for the same.
  A line says how many rows moved along with one, with Undo.
- "Add sprints" stands in the "…" of a View of Tasks until there are any. Its panel
  (`AddSprintsPanel`) asks for the length and the weekday, and says the days of the first one before anything is
  made. After that the same place has "Move 3 open Tasks to the current sprint", or to the next, only
  while there are such Tasks. Which sprint is the current one shows by a filter, and by no mark of its own.
- A feed is its rows one under the other between hairlines, as wide as a Page's text: the title
  in `text-workspace-title`, the values under it, then the beginning of the Page as that
  draws it, in a message's size (`MarkedText` with `isCompact`). "Read on" stands there when the Page has more.
  A View in a Page is no part of it. Ten show at first. It is dragged by its title.
- A dashboard is other Views of its Database, each in a tile with a hairline around it, over half of
  the width or all of it ("Full width"); on a narrow screen they stand one under the other. A
  tile has the View's sign and name, which leads to that View, "+" for a new row and "…" for
  what the tile is. It is drawn as the View is on its own, by the tile's own width, and is set up in
  that View alone. The dashboard's own filter counts in every tile. A tile is dragged by its
  head, or moved with `Alt` and an arrow or from its "…". "Add a View" stands under them, with
  the Views it doesn't show yet and new ones.
- "New Database" leads on to "Empty" and to Loom's own Templates by their icons
  (`newDatabaseChoices`), in New and on a row of the sidebar. In Search each is a command
  of its own, "New Database: Tasks". One from a Template has its name and icon already,
  and the focus is on New, for its first row.
- New has an arrow at its side (`Button`'s `sm-split` and `icon-split`), the two joined in
  one fill with a short line between them. It opens the
  Database's Templates in a `Panel` of `lines`: a press opens a row from one, "Empty" from
  none, and "New Template" makes one. "For every new row" stands beside the one New alone
  starts from.
- Filter and Sort say how many lines they have, and open a `Panel` of `lines`: a name,
  what is asked of it in outlined menus (`Picker`), and an X. Each change counts at once.
  A line whose Property or value was deleted says so as a sentence and is skipped. While
  that Property is in the Trash, the line has its Restore.
- A condition group in a filter is a line that has lines: a step further in along a rule at
  its left, with its own "any of these" on top and "Add to the group" under them. It starts
  with one condition, and goes with its last. In a sentence it stands in brackets: "Size is
  Small and (Due is today or Due is empty)".
- "Find rows" is a magnifier before Filter, which makes room for a field in its place; on a
  narrow screen it is in the View's "…", and the field has a line of its own under the bar. It
  leaves the rows that have all the words in their title or in a value that shows, counts
  as they are typed, and changes nothing of the View: it is for whoever looks now alone. Esc
  and its X have all rows back. Figures, a chart and a dashboard have none.
- A Number is asked for in a field of the panel (`NumberAsked`), read as its values are:
  15 is 15% under percent. What can't be read stays, with the reason under it. Words to look
  for in a Text, a Web address or the titles are typed in one too (`WordsAsked`), which has the
  focus once such a line was added. A line without words yet counts for nothing. The day a
  Date is compared with is a button that says all of it, never "Tomorrow", and opens the panel
  of a row's day (`DayAsked`).
- A link that leads to one Database has "Show in Topics too" in its panel, a `Switch` under its
  limits. The other side is then a Property there, called after the Database that links, and
  is filled in as any link is. Its own panel has its name, and a line that says where its Pages
  come from in place of type and limits. Until the rows that link are known, its values are "…"
  and can't be changed.
- The titles can be asked about and sorted by as any Text, by their column's name. They stand
  first where a line is added.
- Totals are a line under the table, each under its column: a caption for what it is, then
  the value in ink. The line is there once there is one, and stays at the bottom of the
  window while the table goes on under it. A press on a place in it picks a total, as a
  column's menu does under "Total"; "Totals" in the View's "…" has all of them as a `Panel`
  of `lines`, which is also the way to them from a list, and there each has a field for a
  label of the person's own, which stands wherever Loom's name for it would. It counts every row that fits, also
  those under "Show 50 more", and says "…" as long as a Formula does. One that can't be
  worked out has Excel's code, and names the row and why on top of its menu. Without rows
  there is no line. Under a list each total is a line of its own, "Hours: 12".
- "Group by" in the View's "…" puts a table's or a list's rows under a line for each Group that has
  any: its name, a Status's or a Choice's as its tag, the count, and its totals in ink under
  the names of their columns. A press folds it to that line. Days go together by month until
  "One group for each" says otherwise. The Groups stand in the person's order, the earliest
  day or Page first, and the rows without a value last; a View that sorts by the same Property the other
  way round turns them too. Twenty rows of each show, then "Show 20 more".
- A Group's "+" starts a row in it. A row goes to another Group as a card goes to another
  column: by dragging, `Alt+←` and `Alt+→`, or "Change Size" in its "…", but not into the
  Group of a month or of what a Formula gives, as no single value says that. One whose value
  the person changes stays in its Group until they are at something else. In a list
  the Groups are lists one under the other, with their totals in words.
- "Sub-items" in the View's "…" puts a table's or a list's rows under the row they link to,
  1.25rem further in for each step, eight at most (`AtItsPlace`). It names the Property that
  says so, and makes one called "Parent" where there is none. An arrow before the title folds
  them away, with their number after the title then; once any row has one, all titles leave room
  for it. What is folded is kept on the device. Within Groups a row stands under its own only
  where both are in the same one, and one whose row doesn't show stands by itself.
- "New sub-item" in a row's "…" has one typed right under it, as "Add a row" does. A row goes a step in or out by
  "Put under the row above" and "Take out one level" there, by `Alt+→` and `Alt+←` where the rows
  stand in no Groups, or by dragging it among others: it then stands under what they do.
- Figures are a View's totals alone, as large numbers side by side, each with its name
  under it (`ViewFigures`). They wrap to further lines, and a number too long for its place
  shrinks before any of it is cut. A press opens the rows it is made of (`RowsBehind`), each
  with what it adds: of the largest, the row that has it. One that can't be worked out has
  Excel's code with the row and why under its name, and one of no value a dash, but a sum of
  nothing is 0. "Values" of a Text, a Choice, Tags or a Status says what the rows hold, each
  once and five at most, so that a figure can be words: long ones shrink to the size of the
  text and then go on in a second line. Where the Page's style has them in cards, each is a card
  as the others of the Page (`.figure-card`), they fill the width, and no card is drawn around
  them; one can be all of its color, as the one number that counts most. The style can also say how
  wide single ones are, in twelfths: every row is filled then, and no more than two stand side by
  side where there is less room (`figure-widths.ts`). A dashboard's tile is
  a card already, so there they have none. Without totals it counts its rows and has "Add a
  total". There is no Sort and no New: what adds up has no order, and a new row wouldn't
  show. A rule colours the figure that totals the Property it asks about.
- A chart draws a View's totals, one Group beside the other (`ViewChart`; what is in it says
  `charts.ts` in `@loom/databases`). "Draw as" makes it bars, a line or the parts of a whole,
  "Goes by" says what stands along it, and "Added up from one to the next" gives each Group
  the rows of all before it. Loom draws it itself, in the `chart-1` … `chart-4` tokens.
  - Bars over days stand side by side with a scale (`ChartAlong`), and each step between the
    first and the last is there, also one without rows; there a line has a gap. Bars over
    anything else lie one under the other with their numbers at the end (`ChartDown`), where a
    name of any length has room. Parts are one bar and a line for each, the largest first
    (`ChartParts`); never a pie.
  - One chart has one scale: totals of another kind of number than the first aren't drawn, nor
    a fifth one, and a sentence under it says so. So it does of rows without a day.
  - Its bars and points are one stop for Tab, and the arrow keys go from one to the next. What
    has the focus or the pointer says its exact numbers, and a press opens its rows
    (`RowsBehind`). For a screen reader the numbers are a table, which "Show as a table" shows
    in place of the drawing.
  - What can't be drawn says why in its place: parts below zero, or a total that isn't a sum
    or a count, with "Draw it as bars".
  - Where lines lie close together, each point still has room for the pointer or a thumb, and
    the one that is meant is drawn over the others.
- A Number can have a bar, "Full at" a number its panel asks for (`Bar`): `muted-foreground` on
  a pale track, before the number, which says how much. Every bar of a column fills it up
  to the numbers, which have room for what the bar is full at, so all are as long. Over full it is full, below zero empty, and without a number there is none. On
  a card and in a list each stands on a line with its Property's name (`RowBars`), and is one
  of the values that may show there, and in a
  calendar the number stands alone.
- "Colors" in the View's "…" has the rules that colour its rows, as lines like Filter's:
  a condition, its colour as a swatch, and "…" to put it in order, which a drag and
  `Alt` with an arrow do too. The first rule that is true for a row counts. A fill lies
  under all of the row, its fixed ends too, and its captions step up to body text; a
  faint row has no fill, and its text is secondary. A colour never says something that
  no value says, as nobody but the person who made the rule knows what it stands for.
- A board has a column for each value of a Status or a Choice, 13 to 20rem wide (from
  18rem on a touch screen, so that its name has room beside the two buttons), on the
  sidebar's tone, with its cards lifted off it. Its head is the value's tag, the count, and
  under the pointer Fold and "+". Rows without a value stand in "No Size", first, only
  while there are any. A card is a title and the values the View shows, in words; all of it
  opens the row. Ten show, then "Show 10 more" in that column.
- A folded column is its name and count on end. It takes cards all the same, and stays
  folded in the View, on every device.
- A dragged card fills the column that would take it, which it does down to where the
  longest one ends, and a line shows its place among the cards there; in a sorted View there is no line, as its place follows. `Alt` and an arrow
  does the same, up, down and to the next column, and so does the card's "…". One that
  goes where it isn't seen gives the focus to that column.
- Under `narrowUnder` a board shows one column as a list, and the others are pills with their
  counts over it, with a line around the one that would take a dragged card. A press on a
  card's status moves it.
- A board without columns says why, and offers each Property that could make some, or
  "Add a Status" and "Add a Choice". It never picks another one by itself.
- A calendar is a month of whole weeks, from Monday on or, with dates as in the US, from Sunday, by a Date or a Formula that gives
  days. Its name, back, forward and "Today" stand at the left over it, and
  the month is kept as the scroll is. A day is a cell between hairlines with its number;
  today's is in a filled circle, and one of another month is in secondary text. A row on it
  is a card as on a board, clear of the next one, and its "…" stands clear of the card's
  edges. Its second line begins with its time or its last day (`useFactsOfADay`), and unless the
  View sorts them, those for the whole day come first and the others by their time. Three show, then "2 more" opens that day in place, and "Show
  fewer" closes it. A row over several days is a bar in `chosen` across them (`BarRow`), one for each
  week and cut straight where it goes on in another; it stands above the others, and counts as
  one of the three on each of its days. "+" comes under the pointer and makes a row of that day.
- A dragged row fills the days that it would be on. `Alt` and an arrow moves it a day or a
  week, and so do its "…" and the day picked there. Its end alone goes to another day by the
  row's right edge, with `Shift` as well, or by "+ End" where its day is picked. A calendar by a Formula, or by when a
  row was made, moves nothing and has no "+".
- A View's "…" has a calendar show a week instead, under "Time shown": the same line of days
  with what is for whole days, and under it their hours (`HoursOfDays`). A row that has a time
  and takes less than a day stands there in `chosen`, as long as it takes; one of half an hour or less has one
  line, and those at the same time share the width. The hours from 8 to 20 show, or as far as
  the week's rows go, and "Earlier hours" and "Later hours" show the others: the Page scrolls,
  never the hours by themselves. A line in `primary` goes over today at the time it is.
- A press on a free hour starts a row of an hour there. A dragged row goes a quarter of an hour
  at a time, with a line around where it would stand, and its lower edge ends it at another
  time. On the days over the hours it loses its time, and a whole day dropped on the hours gets
  one. `Alt` with up and down moves a row there a quarter of an hour, and its end with `Shift`.
- Rows without a day are counted under the month, "2 rows without a day", and a press
  lists them there; one dragged off the month loses its day.
- Under `narrowUnder` a calendar is the kit's `Calendar` with a dot under each day that has
  rows, and the picked day's rows as a list under it. A week is one line of it, with the picked
  day's hours under the list.
- A calendar without a Date says why, and offers each Property it could go by, or "Add a
  Date". One whose Date is in the Trash has Restore first. Like a board, it never picks
  another one by itself.
- "Properties" lists all of them, under the rows' titles, which have neither: those the
  View shows first, each with arrows and a switch. A press goes on to one's setup in the
  same `Panel`, and back.
- A column's name opens a menu: its Property's panel ("Edit"), sorting, its place, its
  width, "Wrap text", "Hide in this View", for a Date, or a Formula that gives one, "Due date" once rows
  are Tasks, and, last, "Delete". The marked one has a sign of its own (`DueSign`). The
  View's "…" has the same, as a list has no columns. The titles' column has "Edit", sorting, "Total" and its width
  alone, and its `Panel` a name alone, as it is always there and first. A column's right
  edge drags it wider. Without a width a column fits what is in it, and the titles take
  the room that is left. "Wrap text" has a column's long words go on in a next line
  (`wrapping`), the column as wide as before; what else is in that row stands beside the
  first line. A column of numbers, dates, ticks or statuses has none.
- A row that doesn't fit its View any more, or would be sorted elsewhere, stays while the
  person is at it, and goes once they press or focus something else on the page.
- Its history says in words what each Version changed in the setup, by
  `setupChangesInWords` of `packages/databases`: up to three lines, else two and "and 6
  more changes", and widths only where nothing else changed. An old Version has all of
  them under the title, then its Properties and its Views as two tables, marked as an old
  Version's words are, and says that the rows are today's.
- What empties values asks first, in place (`AskFirst`): how many don't fit, with one or
  two of them, what becomes of them, and "Cancel" beside the button that does it. So do a
  Property's new type and restoring a Version. What a Version couldn't bring back stands
  under "Restored the Version of …", in the line that has Undo.
- Where a filter leaves nothing it says "No row fits this filter.", and never "No rows
  yet."
- A press on a row's title in a list, or on its card, opens the row beside the list (`RowBeside`), and
  in a table "Open" does, a quiet button without an outline that shows at the end of the title's cell under the
  pointer (`OpenRow`); the cell is lit, or the button, whichever a press would be on. Enter
  on the title does the same. There a press on the title types it, as one on any value does; on a
  touch screen, and where the title can't be changed, it opens the row. The row stands in the
  panel a chat has, and nothing in the list moves: only for a card that starts under
  the panel, as in a gallery, does the page go sideways. The list marks it as
  chosen and keeps it in sight. Over the row stand, from the start, "Open as a page", "How it
  opens", the arrows to the row before and the next one (`Alt+K`, `Alt+J`) and its place, "2 of
  10"; at the end Ask Claude and its "…".
  The steps follow the View as it stands, column by column on a board and without what is
  folded. A row that doesn't fit the View any more says so in place of its number, and stays until
  the person has gone on. Esc closes it and gives the focus back to its title; a press on that
  while the row shows does nothing. Each layout takes `RowLink` for this. A row
  that is a Database itself, and one in a View inside such a panel, opens as a page.
- A row opens in one of three ways, each with its sign (`OpeningSign`): "Side panel", "Centered" and
  "Full page". Each View has its own, in "Open rows" of its "…"; until the person picks one it is
  the usual one of the layout (`usualOpening`): centered in a calendar and a gallery, a page in a
  View that a Custom block draws, else the side panel. Over an open row, "How it opens"
  (`OpeningMenu`) turns that one alone, or opens it in a new tab; "Always in “Board”" in it sets the View's. A phone has no such button: there a row
  covers the list either way.
- Centered (`CenterPlace`), a row lies over the whole window, 60rem wide at most, with the page
  dimmed around it. Its head is that of the side panel, with an "✕" at its end. Esc, "✕" and a
  press beside it close it. A menu or a panel that is open over it closes first.
- New, and "+" on a day, a column or a group, open a new row at once as the View's rows open, with
  the caret in its empty title. It stands in the View behind it from then on. Closed as it came
  it goes again without a word, not into the Trash, and the focus is back on what opened it; so
  does one that another New takes the place of. A title, a value, an icon, a word in its text or
  anything picked in its "…" keeps it (`databases/new-rows.ts`).
- A row is a hairline and `h-list-row`. Its title is the way to it. The titles
  stay in sight at the left, "+" and a row's "…" at the right, the names of the
  Properties at the top; what scrolls goes on under them, and a line sets the titles
  off only then.
- A value is changed where it stands, in the table and on the row's page alike. Text
  and Number are typed in place (`Input`'s `inPlace`), a Checkbox is ticked, a Date
  opens a `Panel`, where a time and an end are typed after the day, "5 Jan 14:30 to
  15:30". Another day that is picked, dragged to or reached by a key keeps both
  (`movedTo`). Under the calendar "+ Time" and "+ End" make a line each, with its
  field and an X (`DateParts`); the last day is a button there, and while it is pressed the
  calendar is for that one. A panel that asks for a whole day has neither (`onlyDays`). Enter keeps, Tab goes on, Esc leaves it as it was, and leaving
  the field keeps it. What can't be read stays open, with the reason under it.
  A field nobody typed in keeps nothing: what someone else wrote meanwhile stays.
- A Choice, Tags, a Status and Pages open a `Panel` with a field over a list
  (`PickList`), which starts at what is picked. A Choice and a Status close with it;
  Tags and Pages stay open, and Backspace in the empty field takes the last off.
  A name that isn't there can be made in the list, but a status only in its Property's
  `Panel`, to which the last line leads. In Pages, "New Page" is last and the linked
  ones stand on top, in ink, where Shift+Tab reaches them from the field.
- A Property that Claude can fill in has a `Switch` for that in its `Panel` (`FillSetup`), then
  what to put there, and a button for the rows there are that says how many are empty. While
  Claude is at some, how many and "Stop" stand in its place, and after a failure why, with
  "Try again". Only the empty value of a row Claude is at right now says so in the table.
- Files stand side by side in a value (`HeldFiles`): a picture small, without its name, any
  other as a sign and its name. The value opens a `Panel` that lists each with its whole name,
  a press on which opens it, and an X; "Add files" is below. Files are also dropped on the
  value, which has a ring meanwhile, or pasted while its `Panel` is open. One on its way says
  how far it is, and one that failed has "Try again" there. In a gallery the first picture
  is a row's, if it has no cover and none in its text.
- A row's title is changed where it stands in a table or a list: by a press on it in a table, with
  F2 on the title, or by "Rename" in the row's "…" (`RowTitleField`). Enter and leaving keep it,
  Tab keeps it and goes on, Esc doesn't. On a card there is no room for that, and its row opens
  beside it.
- Several rows of a table or a list are picked to do one thing with all of them
  (`SelectsRows`): by the tick that comes at the left of the row under the pointer, between its
  six dots and its title, with "Select" in its "…", Space on its title, or a press with Shift,
  which takes all up to there. The ticks stand in the room beside the rows, as the dots do, so
  nothing in a row moves (`BesideRows` for a table, `ListTick` for a list), and as far from the
  row's fill as that is from its words, 0.5rem; only on a touch screen
  do they stand in the row. While one is picked every row shows its tick, a press on a title picks
  too, and a bar floats at the foot of the rows, at their start (`SelectionBar`): how many, "All
  40", Change, "Move to…" and Delete. The tick beside a table's names picks all of them or none, and is
  a dash while some are. Toasts have room beside the bar, and come at the top where the window is
  under `80rem`. A picked row is filled in `selected` (`picked-row`), over what a rule of the View
  fills it with. Change opens a `Panel` with the Property's own control, which says so where the
  rows differ. Only its button changes the rows, once something is picked, and emptying them is a
  button of its own. Each is one act with one Undo. A row that leaves the View is no longer
  picked, and Esc ends it. A phone's bar shows the last two as icons.
- In a table the arrow keys go from cell to cell, with `Mod` to the end of the row or column, and
  typing at a Text, a Number or a Web address writes over what is there (`useCells`). `Shift`
  with an arrow or a press, `Mod+A`, or dragging with the mouse from a value picks a range,
  filled in `selected` with one line in `landing` around it (`picked-cell`), and a bar like that of the picked rows has Copy, Fill
  down, Fill right and Empty (`FloatingBar`). So a row is dragged by its dots or its title there. Either
  cells or rows are picked, never both, and Esc ends it.
- Cells are copied as a table that a spreadsheet reads, and as their exact values for Loom. What is
  pasted goes on from the first cell, over the columns that show, into the rows under "Show 50
  more", and past the last one into new rows. A name that a Choice or Tags don't have is made; a
  Status isn't. What doesn't fit leaves its cell as it was, and a toast says how many, with
  one of them; so with the title of a locked row. A title is never filled down or emptied. Each is one act with one Undo, and at a
  cell `Ctrl+Z` is the Database's, also in a Page's text.
- A Web address shows without `https://` and opens on a click. The pencil beside it
  changes it; an empty one is typed in place.
- A Status has its colours by its parts: In progress `working`, Done `ready` (`StatusTag`). A
  value of a Choice or of Tags is a grey tag (`OptionTag`), Tags in their Property's order,
  until the person gives it one of eight colours, by the swatch beside its name in the
  Property's `Panel`. A column of a board and a Group have it too; on a card values are words.
  A new value is grey: Loom gives none a colour by itself.
- A Property has one small `Panel` wherever its name shows: a name, then a type, what
  that type has to set up, and "Delete" at the foot.
  It keeps each change at once and has no Save but a Formula's. Each type has a sign (`TypeSign`),
  before its name and before a Property's. On a phone the `Panel` is a sheet at the
  bottom edge, and toasts come at the top while it is open.
  A type with something to set up goes on to that once it is made.
- Another type counts at once when every value fits. When some don't, a filled group under
  the type says how many, with an example, and what becomes of them; it takes the focus,
  and "Change to Number" is what goes on. The old Property is then in the Trash whole, as
  "Takes (Text)". A type it can't have stays in the menu, faint, with the reason.
- Delete puts a Property into the Trash at once. A View that went by it shows other rows then, so
  the toast says what it lost: "“Open” is no longer filtered by “Paid is ticked”."
- A row that is moved where some of its Properties aren't says so in a toast that names
  them and holds Undo. It doesn't ask before.
- What a Choice, Tags or a Status can be is a list of names in that `Panel`, typed in
  place, in one group for each part of a Status. A name moves by dragging, by
  `Alt+↑` and `Alt+↓`, or from its "…"; to another part by dragging or "…". Under a
  thumb nothing drags, and no field opens the keyboard by itself. A name
  used twice stays in its field with the reason under it. Delete doesn't ask: a
  toast says what became of the rows and holds Undo. The last of a part can't go, and
  its "…" says why.
- A limit that doesn't fit isn't set, and the reason right under it says how many rows
  are in the way.
- A Number has a look (plain, percent or a currency) and its decimals, for all
  its values. What the person types is read in that look: 15 is 15% under percent.
- An amount is written as all numbers are, "1.234,50 €" or "€1,234.50" (Numbers and dates).
  `numbers.ts` in `@loom/databases` is the one place that knows the looks, so no screen
  formats a Property's number itself. "12,50" and "12.50" are both read, whichever way is
  chosen; "1.200" is a thousand and more where numbers are German, and "1,200" in the US.
- A Formula's `Panel` is wider and has its line, typed in the code's font
  (`FormulaField`). Suggestions stand under it while something is typed: arrows, then
  Enter or Tab. What a function does has a line of its own there. Under a hairline is what it gives, "“Rope” gives 4,00 €", for the row it
  was opened at, or else the first; or what is wrong, in a sentence, with a wavy line
  under its letters. While a word is being typed nothing is wrong with it yet. A new one
  is made once its line works.
- Save is off until the line works. Leaving the `Panel` saves too, and says so with Undo,
  and stays while the line doesn't work; Cancel, there once something was changed, or
  Esc leaves it as it was, and drops a new one. The way back to the types makes nothing,
  and the line waits there.
- What a Formula gives looks like any value of that kind, but can only be read; a tick is
  "Yes" or "No". A text that is the name of a value of a Choice, a Status or Tags it reads is
  that value's tag, in its color (`optionGiven`). A press opens its line with that row. Where it can't be worked out,
  Excel's code stands in secondary text, `#DIV/0!`, with the sentence in its tooltip and,
  after a press, under the line. A list on a narrow screen leaves it out.
- A Formula that doesn't work any more has a sign at its name (`BrokenSign`, in the
  `needs-you` ink), in a table, on a row's page and among "Properties". A column's menu
  says why on top, "Price was deleted." or "Price is a Text now.", and starts with the way
  back: "Restore Price", "Make Price a Number again". One of another Database is named with
  it, "Hours of Tasks was deleted.", as each can have its Hours. Its `Panel` has the same
  button, and the same reason under the line until that is changed. One that reads it has a
  sign too and names the one at fault. What was deleted for good says so and offers
  nothing. On a row's page the reason stands in the value's place; over a
  list and a board, which have no names, a line for each says it, "Total: Price was deleted." (`BrokenLines`). An old
  Version says all of this too, with nothing to press.
- A Formula that reads another Database shows "…" in secondary text until that has
  come, and never a number that would be wrong. The rows are there meanwhile, and are
  sorted by it once it is; a filter that asks for it says "Working out which rows fit
  this filter…", and a board's columns have no count until then. A list and a card say
  "Hours …", as there nothing would mean an empty value.
- An ID stands as a name does, "JOB-12", on the left and without commas. It is only read: a
  press opens its `Panel`, where a short field takes the prefix and an example beside it shows
  what that makes. The dash is Loom's, so it isn't typed.
- A Button is an `own` `Button` with its Property's name, where any value stands and,
  on a card, a calendar's day and in a list, over the way to the row (`RowButtons`). Once its
  row holds all it sets it has a check and no fill, is as wide as before, keeps the
  focus, and a press does nothing. Without anything to set it is disabled and says why, in
  words on the row's page and on a touch screen, in its tooltip elsewhere. A toast says what a
  press set, with Undo.
- A Property nobody fills in, often a Formula, can be hidden: "Show on a row's page" in its
  `Panel`, or the sliders icon beside "Add a Property", which opens a `Switch` for each. The
  row's page keeps hidden ones under a fold at the end, "2 hidden Properties", and a new
  View leaves them out. A View there already keeps what it shows. One hidden from its own
  `Panel` stays until that shuts, and the focus then goes to the fold.
- When a row was created and last edited are two types of Property that Loom fills in: day
  and time as a Date says them, only read, so nothing shows under the pointer and Tab passes
  them by. "Sort by" offers both in every Database, the newest first. Picked there, one that
  is missing is made, and the View doesn't show it.
- What a Button sets is a line for each Property in its `Panel`, as in Filter
  (`panel-lines.tsx`): the value is picked as that type's is anywhere, and a Date can be the
  "Day of the press" or so many "Days after the press", and a Number can "Add" instead of
  "Set to". A new line starts with what is likely: Done, the day, a tick.
- When Loom puts today in a Date by itself is in its `Panel` too (`TodaySetup`): a tick for
  "Today in each new row", and under "Today when one of these changes" a line for each
  Property that it follows. The day then comes in the same moment as the value, and one
  `Ctrl+Z` takes back both. Nothing on a row says that Loom filled it in.
- What a Status, a Choice or a Checkbox sets by itself is under its values (`RuleSetup`):
  "When it becomes Done, set" over the same lines that a Button has (`SetLines`), with an X
  for all of it. "When it becomes…" offers the values that have none yet, and begins with
  today in the first Date. It too comes in the same moment, and one `Ctrl+Z` takes back both.
- What a Date reminds of, or a Formula that gives one, is under "Remind me" in its
  `Panel`: a line for each reminder with its day, picked or typed as a number of days, and
  its time (`ReminderSetup`), or how long before the time that a Date has. One Date has a
  reminder of its own from "Remind me" under its calendar; a small bell after its words shows
  that it has one, and a pointer on it says when. While no
  Device has notifications on it says so there, with the way to Settings, but not in the
  desktop app: that shows a notification of the system's by itself, unless its window is in
  front (`apps/desktop/src/main/reminders.ts`). In an open Loom a
  reminder is a toast that stays, with "Open" and a quiet "Dismiss" (`RemindersInLoom`):
  "Tomorrow: Return the books" or "Today, 14:30: Dentist" over the Database's name, or "3 for tomorrow" over the
  titles. A Date in a text says the line it stands in, over its Page's name. Seen in one
  window, it goes from all.
- Numbers stand at their column's end, with figures of one width; a day near today is
  "Today", "Tomorrow", "Yesterday".
- An empty value is nothing in a table and "Empty" on the row's page.
- New stands at the right over the rows, and opens a new one, which stands on top. In the daily
  notes' Database it opens today's note instead, and a day that has a note is refused with the
  reason under it.
- "Add a row" (`AddRows`) stands under the rows of a table and a list, and under those of each
  group, for rows that are typed one after the other where they stand, without opening them. Enter
  keeps one and starts the next one under it, at once, and they stay in that order; Enter or Esc
  in an empty one ends that, and nothing is made without a title. In a sorted View they go to
  their places once the person is at something else. It isn't there while rows are looked for,
  nor with "Hide controls".
- 50 rows show, then "Show 50 more". Back from a row returns to the same place.
- Rows aren't in the tree nor in a Project's list of Pages.

A View in a Page's text (`pages/view-block.tsx`) is the same frame, its Views as pills on
one line with the buttons.

- It has no title and doesn't name its Database: a heading over it is the Page's. The way to
  the Database is the button before its "…", named "Open Jobs"; where it is narrow, a line in
  that menu.
- Its Views are the block's own, one or more. "+" makes one, or copies one of the
  Database's. One without a name goes by its layout, "Table". Which one shows is kept by the
  window and is no change of the Page. The last one goes with "Remove from this Page".
- "/view" and "+" lead to two lists in the look of "/": the Databases, one of another
  Project with its name, and last "New Database", which goes inside this Page; then that
  one's Views. A Database with a single View is placed at once. Esc goes a list back. On
  a phone both stand over the bar.
- "Hide controls" in its "…" leaves the rows alone, for a Page that is set up: the pills, Find
  rows, Filter, Sort, New and the "+" after the last column go. "…" is left, over the end of
  the rows under the pointer or with the focus, and on a line of its own under touch. It has a
  new row, the other Views and the way to the Database then, and "Show controls" where "Hide
  controls" was. It holds for the whole block, for everyone, and in a locked Page too.
- Ten rows show, then "Show 10 more", as the text goes on under them.
- Its "…" ends with Move up, Move down and Remove from this Page.
- A press beside its rows and controls does nothing and marks nothing. The grip holds it,
  the caret stops at it, Tab goes into it and Esc comes back out. Held, or with words
  selected across it, it has a line in ink around it, as a picture has. In a list its item
  is what is held.
- Where its Database was deleted a line on the soft fill says so by name and holds Restore.
- An old Version has its rows of today with nothing to change, and says in words what it
  asks for. One that a change took away, and one in a chat, is its name and those words.

A New row button in a Page's text (`pages/new-row-block.tsx`) is an `own` button with a
plus and its own words, or "New in" and the Database's name, and "…" beside it.

- A press opens a panel at it, a sheet on a phone, with `RowFields` as a Quick note has
  them and Add at its end. The caret is in the first field, Enter goes on and adds in the
  last one, and the caret is back on the button. A Date has today in it, and what its
  Template holds stands in the fields. Closed over what was typed, it has that again.
- A toast says where the row is, with Undo. One that asks for nothing adds with the press.
- "Set up" in its "…" (`NewRowSetup`) has its words, the Template rows start from, and what
  it asks for in `PropertyLines`, with the title among them. Each change counts at once.
  Until one is picked it asks for the title and what a Quick note asks for there.
- In a Template it is disabled, with the reason under it, and can be set up. Held, deleted
  and old it is as a View is (`pages/database-block.tsx`).

## All tasks

`apps/web/src/tasks`: the open Tasks of every Database, by when they are due.

- Five groups, each a `PageSection` that is there while it holds something: Overdue,
  Today, Next 7 days, Later, No date. There is nothing to filter, sort or arrange, and
  the sidebar's row has no number.
- A row (`TaskRows`) is the title, the Project, the day and the Status. All of it opens
  the Task but the Status, which is changed there. On a phone the Project and the day
  go under the title. Late isn't red: the group says it.
- A Task that is done, by whomever, stays where it was, struck through, until the person
  leaves the page. One whose place changes stays while the person is at it, as in a View.
- Home has the first five open ones that are due or late under "Today", below the day's
  note where a Project keeps them, then "All tasks".
  One that is done meanwhile keeps its place and doesn't count towards the five, so that
  it never hides what is still late.

## Keyboard

Shortcuts are actions in `apps/web/src/keyboard/actions.ts`. Show a chip with
`shortcutLabel(actionId)`, or `formatChord` for a chord with no action, so it
matches the platform (`⌘,` or `Ctrl+,`); `pnpm lint` refuses one written out.
An action's `shortcuts` are the defaults, which the person can change in Settings. It shows in Search and its keys work only
where it can do something: what moves Code's tabs and groups, in Code alone, and what opens and
closes the window's tabs, in the desktop app alone.
A Page's text has the usual keys for words and blocks (`text-keys.ts`), which are
no actions. It keeps `Mod+K` while words are selected; everywhere else that is
Search.
On a Mac, Option with a letter or a sign writes a character, so in a text field it is
typing and never a shortcut, the person's own included.

The tree is one Tab stop. ↑ and ↓ move through its rows, → and ← open and
fold them or go in and out, Home and End go to its ends, and Tab goes on to
the row's own "…" and "+". Moving a row up or down among its like is an action,
so its keys show in Settings and in the row's menu.

## Dragging

- A drag shows what a drop will do before the drop: a group's edge lights the
  half it would split into, its centre lights the whole group, and a gap
  between tabs shows a line, all in ink.
- In what has one order, the others make room while something is dragged (`room.ts`): they glide
  aside and leave a gap where it would land. So it is in a panel's list, among rows, columns, View
  tabs, the window's tabs and cards of a gallery, and in a plain table on a Page. Where rows have sub-items a line
  in the gap says how deep it will stand.
- Blocks on a Page and the rows of the tree stay where they are, as the words around them are to
  be read meanwhile. They show the place by a line in `landing` (`DropLine`), 4 px wide and on end beside a block, and the row
  of the tree that a Page goes into is filled in `selected`. A line shows too where nothing can
  make room beforehand: tiles of several widths, tabs that go on in a next line, merged cells.
- What stands one under the other is taken hold of by its six dots, `DragHandle` in the kit, at
  its left: always there in a panel's list, and under the pointer beside a block and a row
  (`RowHandle`), in the room beside them. What stands side by side, and a card, is dragged as a
  whole: View tabs, the window's tabs, columns, tiles. So is a row of the tree, which has its fold at its left.
- What is dragged stays where it is, faint, or leaves its gap, while a copy of it follows the
  pointer (`lift` in `packages/ui/src/lib/motion.ts`). Let go, it glides from there to its place,
  and what hasn't made room yet glides too (`glide`); so it does when a key moves it. Esc sends the
  copy back. For someone who asked for less motion all of it is there at once.
- Whatever has an order gets all of that from `useDragging` (`apps/web/src/dragging`), a list
  from `useDragOrder`. The browser's own dragging is for what leaves Loom's page or comes to
  it: files, code, a dock's tabs.
- Every drag has a menu entry and a keyboard action that does the same.
- A drop that Loom doesn't accept (bare text, say) does nothing, and says
  nothing.

## Checking your work

- Put a `*.stories.tsx` beside the component, with a story for each state it
  can reach: the stories its ticket lists, and any state you find besides.
- Run `pnpm exec vitest --project "storybook*" run <file>`: it renders each
  story in light and dark, runs its play function, and fails on any axe
  violation, colour contrast included.
- Run `pnpm stories:shot <component id> --theme both` and look at both PNGs.
  `pnpm stories:shot --list` prints the ids. A story is shot at its own viewport;
  `--viewport 390x844` shows any story on a phone.
- Leave the reference images in `apps/web/.storybook/screenshots/` as they are,
  also when a look changes on purpose. CI takes them again from `dev` each night
  and opens one PR with those that changed; a second PR that brings some would
  only conflict with it. `pnpm screenshots` (it needs Docker) compares every
  story in both themes with them.
- A component that loads after first paint marks itself `aria-busy="true"`
  until it is ready, so stories, shots and tests wait for it.
- `pnpm check` runs the design lint and the contrast test.
- Once the change's PR is open, dispatch the `ui-critic` agent with the brief
  (the ticket, or the design question and verdict) and the stories' ids. Fix
  every finding that breaks a rule, in a PR of its own when the first has landed;
  pass its taste findings on.
