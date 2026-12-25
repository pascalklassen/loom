# Which editor library fits Pages

Research for the ticket [Which editor library fits Pages](https://github.com/pascalklassen/loom/issues/18).
Everything was checked on 25 December 2026. "Tested" means a small script or
page run that day outside this repository, on Node 24.20, React 19.3.1 and
headless Chromium. The rest is what the project's own docs, source or registry
entry says.

## Answer

**Use Tiptap 3, storing its JSON, and merge edits with ProseMirror's own
`prosemirror-collab` instead of Yjs.** It is MIT, renders no interface of its
own, so Loom's themes apply without fighting a library's styles, and all of it
that the server needs runs in Node without a DOM.

**Runner-up: BlockNote.** It gives blocks with ids, an edit-by-id API, the slash
menu, the drag handle and a phone toolbar out of the box. It is built on Tiptap
and ProseMirror, and the same way of merging edits worked in it. It loses on
three points: it is still at 0.x, its Markdown needs a DOM installed in the
server process, and its interface is a component library Loom would have to
restyle.

**What would change the pick**

| If this turns out to be true | Then |
|---|---|
| Having the whole block interface early matters more than owning its look | BlockNote |
| Typing on a real iPhone or Android phone is bad, and the fault lies in ProseMirror | Lexical; BlockNote shares the same engine and would not help |
| `@lexical/y` stops being experimental | Look at Lexical again: its docs already cover agents editing by block id on a server |
| Pages must be edited offline on several devices (out of scope today) | Yjs under the same Tiptap editor, and store the Yjs document |
| Plate 54 leaves beta and settles | Look at Plate again: it covers most of this ticket under MIT |

## The candidates

| | Tiptap | BlockNote | Lexical | Plate | ProseMirror |
|---|---|---|---|---|---|
| Latest stable | [3.35.3, 18 Dec 2026](https://registry.npmjs.org/@tiptap/core) | [0.59.0, 22 Dec 2026](https://registry.npmjs.org/@blocknote/core) | [0.54.0, 2 Dec 2026](https://registry.npmjs.org/lexical) | [53.6.4, 23 Dec 2026](https://registry.npmjs.org/platejs) | [view 1.45.0, 22 Dec 2026](https://registry.npmjs.org/prosemirror-view) |
| Built on | ProseMirror | Tiptap | its own engine | Slate (53), its own engine (54 beta) | its own engine |
| Licence of the parts Loom needs | [MIT](https://github.com/ueberdosis/tiptap/blob/v3.35.3/LICENSE.md) | [MPL-2.0](https://github.com/TypeCellOS/BlockNote/blob/v0.59.0/LICENSE.txt) | [MIT](https://github.com/meta/lexical/blob/v0.54.0/LICENSE) | [MIT](https://github.com/udecode/plate/blob/f981385d7623e7950d64288ba47cef44ca915192/LICENSE) | MIT |
| React 19 in its peer range | yes | yes | yes (`>=18`) | yes (`>=18`) | no React binding of its own |
| Block ids | [MIT extension](https://tiptap.dev/docs/editor/extensions/functionality/uniqueid) | [built in](https://www.blocknotejs.org/docs/foundations/document-structure) | [extension, experimental](https://lexical.dev/docs/extensions/block-ids) | built-in plugin | write it yourself |
| JSON edits in Node, no DOM | yes, tested | yes, tested | yes, tested | not tested | yes, tested |
| Markdown in Node, no DOM | yes, tested | no, tested | yes, tested | yes, tested (53) | yes, tested |
| Merging outside edits | ProseMirror steps or Yjs | Yjs documented; steps worked | built in for Yjs only | Yjs (53), own sync (54) | steps or Yjs |
| Size, min + gzip | 160 kB | 274 kB, 377 kB with its shadcn UI | 134 kB, 172 kB with Yjs | 195 kB (53), 266 kB (54 beta) | 85 kB |
| npm downloads, 18 to 24 Dec | 43.7 M | 1.4 M | 9.2 M | 0.76 M | 49.2 M (`prosemirror-model`) |

Sizes are my own esbuild measurements of what loads first, without React, for
an editor with headings, lists, tasks, tables, links and code. The feature sets
are close but not equal, so read them as rough. Tiptap's official drag handle
raises its figure to 215 kB, because it brings Yjs along. Downloads come from
[npm's API](https://api.npmjs.org/downloads/point/last-week/@tiptap/core).

## Editing a Page while it is open

This is the requirement that separates the candidates.

ProseMirror's collaboration model has
[a central authority that decides the order of changes](https://prosemirror.net/docs/guide/#collab).
An editor sends its steps with the version they were made against, and rebases
its unsent ones over whatever got in first. Loom already has one authority, its
server, and offline use is out of scope, so this fits and Yjs adds nothing. The
stored document stays plain JSON. With Yjs, Tiptap's docs say to
[store the Yjs document itself](https://tiptap.dev/docs/editor/core-concepts/persistence),
since the JSON does not keep the history Yjs needs.

Tested in Chromium under React's StrictMode, with the person typing in one block
when an agent inserted a heading above it and rewrote a block below:

- Tiptap and BlockNote both kept the caret and the typing, and ended equal to
  the server's copy, with no console errors.
- Ctrl+Z took back only the person's typing, never the agent's edit. That is by
  design: the plugin marks received steps
  [`addToHistory: false`](https://code.haverbeke.berlin/prosemirror/prosemirror-collab/src/branch/main/src/collab.ts).
- A React component embedded as a block, with an input in it, kept working.

What happens to typing the tab has not sent yet, tested on ProseMirror steps:

| The agent's edit | The person's unsent typing |
|---|---|
| changes another block | kept |
| changes the same block, sent as the smallest difference | kept |
| replaces the same block's whole text | **lost** |
| replaces the whole document | **lost** |

So the server has to turn an agent's "replace this block" into the smallest
change. ProseMirror's `findDiffStart` and `findDiffEnd` did that in the test.

An agent's edit can be undone later. Steps can be inverted, and undoing one on
the server after more typing in the same block removed only the agent's change
(tested on one case). It needs the steps kept, with who made them.

Two cautions:

- Tiptap documents only the Yjs route, and `prosemirror-collab` is
  [not among the modules `@tiptap/pm` ships](https://github.com/ueberdosis/tiptap/blob/v3.35.3/packages/pm/package.json).
  It would be a dependency of Loom's own.
- `prosemirror-collab` was [last released in May 2023](https://registry.npmjs.org/prosemirror-collab).
  It is under 200 lines, and it worked with the current versions.

## Each library

### Tiptap

- **Model.** A schema of nodes and marks that Loom defines. An embedded Database
  is a block node holding an id, drawn by
  [a React component](https://tiptap.dev/docs/editor/extensions/custom-extensions/node-views/react);
  a link to a Page is an inline node holding the Page's id. Both tested.
- **Storage.** The docs
  [recommend JSON over HTML](https://tiptap.dev/docs/editor/core-concepts/persistence).
- **When the schema changes.** There is no migration system. Tested: an unknown
  block type throws, an unknown attribute is silently dropped, a new attribute
  gets its default. [`enableContentCheck`](https://tiptap.dev/docs/guides/invalid-schema)
  reports content that doesn't fit. Loom has to keep a schema version and
  migrate the JSON itself.
- **Server.** Schema, edits and
  [`MarkdownManager`](https://tiptap.dev/docs/editor/markdown/api/markdown-manager)
  all ran with no `document` defined.
- **Interface.** None in the editor packages. The slash menu, block menu and
  toolbar are Loom's to build; a set of
  [MIT React components](https://tiptap.dev/docs/ui-components/getting-started/overview)
  can be copied in as a start.
- **Paid.** [Pricing](https://tiptap.dev/pricing) charges for the hosted
  document server, comments, version history, tracked changes and the AI
  Toolkit. The [AI Toolkit](https://tiptap.dev/docs/ai/ai-toolkit/overview) is
  the part that lets agents edit documents; Loom's MCP tools take its place.
- **Health.** 66 stable releases in 2026, a company behind it, and 731 open
  issues.

### BlockNote

- **Model.** [`{ id, type, props, content, children }`](https://www.blocknotejs.org/docs/foundations/document-structure),
  nested through `children`. Props are strings, numbers and booleans only, which
  is enough for a reference to a Database.
- **Storage.** Its [own block JSON](https://www.blocknotejs.org/docs/foundations/supported-formats),
  the format it calls lossless.
- **When the schema changes.** No migration system. Tested: an unknown block
  throws on load. With Yjs an old tab
  [deletes blocks it doesn't know](https://github.com/TypeCellOS/BlockNote/issues/3534)
  from the shared document; that issue is open.
- **Server.** `updateBlock` and `insertBlocks` ran in Node with no DOM, which
  suits agents well. Markdown did not: it is
  [made by way of HTML](https://github.com/TypeCellOS/BlockNote/blob/v0.59.0/packages/core/src/api/exporters/markdown/markdownExporter.ts).
  The server package binds a DOM to the process's globals for good, and its docs
  advise [a worker or a separate process](https://www.blocknotejs.org/docs/features/server-processing)
  if that is unacceptable.
- **Interface.** Complete. The [shadcn version](https://www.blocknotejs.org/docs/getting-started/shadcn)
  uses Tailwind and shadcn's colour variables, and takes replacement components.
- **Licence.** The core is MPL-2.0: changes to its own files have to be
  published. AI, multi-column layout and the PDF and DOCX exporters are
  [GPL-3.0 or a commercial licence](https://www.blocknotejs.org/pricing), at
  $195 a month today.
- **Health.** 28 releases in 2026, 62 open issues, and breaking changes marked
  in [four releases since August](https://github.com/TypeCellOS/BlockNote/blob/v0.59.0/CHANGELOG.md).

### Lexical

- **Model.** A tree of node classes; React components embed as decorator nodes.
- **Storage and schema changes.** JSON. Tested: an unknown node type throws. The
  docs say to [only ever add properties](https://lexical.dev/docs/serialization),
  and to make a new node type for anything incompatible.
- **Server.** Runs headless with no DOM, tested with block ids and Markdown. Its
  [block id docs](https://lexical.dev/docs/extensions/block-ids) describe this
  ticket's case: an agent that answers "replace `b7`".
- **Merging.** Built in only through Yjs. The binding with server-side editing,
  [`@lexical/y`](https://lexical.dev/docs/collaboration/y-server), is marked
  experimental and rests on a release candidate of Yjs 14. Its
  [last release](https://github.com/meta/lexical/blob/v0.54.0/CHANGELOG.md)
  opens rooms stored by earlier versions read-only until they are migrated.
- **Health.** Backed by Meta, 15 stable releases in 2026, ten of them with a
  breaking-changes section.

### Plate

The timing rules it out. Version 53 rests on Slate, and
[version 54](https://beta.platejs.org/docs/migration-v54) replaces the engine,
the package layout, the stored element names and the Yjs binding. Choosing 53
means that migration later; choosing 54 means a beta that published 155
prereleases in December so far, [at least twelve in the last day](https://github.com/udecode/plate/releases).

On paper 54 fits well: [versioned documents with migrations](https://beta.platejs.org/docs/document-model),
its own sync server and [server-side agents](https://beta.platejs.org/docs/ai-agents),
all MIT. Its makers say themselves that its engine is
[younger than ProseMirror or Lexical](https://beta.platejs.org/docs/comparison)
in composition input, phone browsers and pasting.

### Plain ProseMirror

This is what Tiptap runs on, and what does the merging above. Using it directly
saves about 75 kB and costs the React node views, the extension packaging and
the ready-made list, task and table extensions. Tiptap gives access to all of
it, so nothing is lost by starting there. Development moved off GitHub to
[its author's own server](https://code.haverbeke.berlin/prosemirror/prosemirror)
in April 2026 and is active: `prosemirror-view` had 23 releases this year.

### Not taken further

[BlockSuite's](https://registry.npmjs.org/@blocksuite/affine) last npm release is
from July 2025. [ProseKit](https://prosekit.dev) and
[Milkdown](https://milkdown.dev) are active and also build on ProseMirror, with
far fewer users than Tiptap; I did not look at them closely.

## Markdown

Markdown should be how agents read and write a block, never how a Page is
stored. Every library loses something, and ids and embeds have no Markdown form.

I ran the same 24 snippets in and out of each and compared the meaning, not the
spacing:

| | Same meaning | What changed |
|---|---|---|
| Plate 53 | 21 of 24 | table alignment; code and second paragraphs leave their list item |
| Lexical `@lexical/mdast` (experimental) | 20 of 24 | footnotes, raw HTML, `<name>` in text; no image rule was set up |
| `@tiptap/markdown` (beta) | 19 of 24 | nested code fences, code in lists gains a space, `<` and `&` become entities, footnotes, raw HTML |
| `prosemirror-markdown`, default setup | 18 of 24 | no tables, tasks or strikethrough until they are added |
| BlockNote | 16 of 24 | drops `<name>` from text, breaks lists that hold code or paragraphs, table alignment |

`@tiptap/markdown` is the weak spot of this pick. Its docs call it
[an early release](https://tiptap.dev/docs/editor/markdown), and 49 open issues
have "markdown" in the title. One is
[a code block lost after a nested list](https://github.com/ueberdosis/tiptap/issues/8974),
which I reproduced. Two things keep that small:

- An agent's edit goes through Markdown one block at a time, so a loss can't
  spread to the rest of the Page.
- The converter can be swapped without touching what is stored. Loom already
  uses `remark-gfm`, whose parser could feed one of its own.

## Phones and accessibility

- **Typing.** ProseMirror's [changelog](https://code.haverbeke.berlin/prosemirror/prosemirror-view/src/branch/main/CHANGELOG.md)
  shows steady fixes for Android keyboards, iOS Safari and composition input.
  Tiptap has an open report that
  [Enter breaks node views on iOS and Android](https://github.com/ueberdosis/tiptap/issues/8348)
  since 3.31.1, which could touch code blocks. Lexical
  [supports iOS 15 and Android Chrome 86 and up](https://lexical.dev/docs/getting-started/supported-browsers)
  and has open Android bugs too.
- **Moving blocks by touch.** Neither ProseMirror-based handle does it.
  BlockNote has [an open issue](https://github.com/TypeCellOS/BlockNote/issues/1693),
  and [Tiptap's handle](https://github.com/ueberdosis/tiptap/blob/v3.35.3/packages/extension-drag-handle/src/drag-handle-plugin.ts)
  listens for the mouse and native drag events only. A phone needs "move up" and
  "move down" in a block menu, which keyboard users need as well.
- **Toolbar.** BlockNote places its toolbar
  [above the on-screen keyboard](https://www.blocknotejs.org/docs/getting-started).
  With Tiptap, Loom builds that.
- **Accessibility.** Lexical is ahead, with a package and
  [a documented keyboard model](https://lexical.dev/docs/concepts/keyboard-accessibility).
  Tiptap's guide says it is [up to the app](https://tiptap.dev/docs/guides/accessibility).
  BlockNote [plans automated checks](https://github.com/TypeCellOS/BlockNote/issues/3208)
  and has none yet.

## What this means for storing and editing Pages

These follow from the findings; they are proposals for the tickets that decide
them.

1. **A Page is one JSON document** in SQLite, with a document version and a
   schema version beside it. Rows of a Database live in their own tables; the
   Page holds only a block with the Database's id and view.
2. **The server owns the document.** Tabs and agents both send it changes against
   a version. It applies them in order and passes them on.
3. **Agents work on blocks.** Reading gives each block's id, type and Markdown.
   Editing names a block id and the version that was read, so a stale edit can
   be refused.
4. **The server sends the smallest change**, or it wipes what the person is
   typing in that block.
5. **Steps are kept with their author.** That is what makes an agent's edit
   undoable on its own, apart from Ctrl+Z in the tab.
6. **Migrations run on the JSON before the editor's code reads it.** Kept steps
   belong to the schema they were made with, so a migration has to end the undo
   history or migrate that too.
7. **A tab still running the old code** fails on a block type it doesn't know
   instead of deleting it (tested). It should ask for a reload.
8. **Links and embeds hold ids, never titles**, so renaming a Page breaks
   nothing.

## Not confirmed

- **Real phones.** I tested no physical phone and no on-screen keyboard. This is
  the largest open risk; a short trial of Tiptap on an iPhone and an Android
  phone, with lists, a code block and an embedded Database, would settle it.
- **Screen readers.** Not tested, and I found no conformance statement from any
  of the five.
- **Long Pages.** Speed with thousands of blocks or many embedded Databases was
  not measured.
- **`prosemirror-collab` in BlockNote** worked in my test, but BlockNote's docs
  don't mention it, and it needs `_tiptapEditor`, which reads as an internal
  field.
- **`@lexical/y` and Plate 54's sync** are described from their docs; I ran
  neither.
- **When Plate 54 becomes stable.** I found no date.
