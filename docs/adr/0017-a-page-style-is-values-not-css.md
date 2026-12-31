# A Page's style is values that Loom draws, never CSS

A Page can look its own way, by the person's hand or by Claude's. What is kept with the Page is a small set of values, such as a cover with its height and the part that shows, and Loom draws them. The set has several parts, which are changed one at a time, so the person's change to one and Claude's change to another stand side by side. It is to a Page what [ADR 0006](0006-a-theme-is-values-not-css.md) made of a Theme: nothing in it can move a button, load something from the internet or make a Page that can't be opened.

## Considered options

- **CSS that Claude writes for a Page.** Rejected. It can set anything, so any change to a component could break the person's Pages, and it could cover Loom's own controls or load from another site.
- **A few ready-made looks to pick from.** Rejected by the person, who chose values for every part. It is less to build, but a Page could only look as one of them.
- **A Custom block instead of the Page** ([ADR 0016](0016-a-custom-block-runs-in-a-locked-frame.md)). Rejected. Its words would no longer be a Page's: not found, not linked, not typed in, and gone on an iPhone. A block makes something Loom doesn't have; a style changes how what Loom has looks.
- **Values as Blocks in the text.** Rejected. The look would be typed over, copied and cut with the words, and a Database has no text.

- **Photos from Unsplash**, which Notion uses. Rejected. Its rules want each photo loaded from its own servers, so a Page would ask another site each time it opens, and would lose its picture with the connection. Pexels lets an app keep a copy.

## Consequences

- **The Theme stays in charge** of everything around the Page: the sidebar, the top bar, menus and panels. A style reaches only what is inside the Page.
- **It is part of the Page's history.** A change of one part is a Version, a restored Version brings its look back, and Undo of a turn takes back the parts that Claude changed and nobody changed since.
- **Pictures are Attachments.** A cover names one that Loom has, never an address on the web, so opening a Page asks no other site for anything. The style holds the Attachment as the text does. A photo from Pexels is Loom's own copy too, with who took it, and how Claude gets one is in [ADR 0007](0007-agents-see-one-project.md).
- **Claude sets the same values** with the tools `create` and `edit`, and reads them back with the Page. There is no separate tool and no wider right.
- **A Template passes its style on** to a Page made from it, and a Repeat's rows follow it until their own is changed.
- **An export keeps the cover's picture**, over the title, and leaves out the rest: Markdown has no place for it.
- **A new part** gets a field in `packages/contract/src/page-style.ts`, a kind of change beside `cover`, and words in both languages for the history, the chat and Undo.
