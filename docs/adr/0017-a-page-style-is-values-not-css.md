# A Page's style is values that Loom draws, never CSS

A Page can look its own way, by the person's hand or by Claude's. What is kept with the Page is a small set of values, such as a cover with its height and the part that shows, and Loom draws them. The set has several parts, which are changed one at a time, so the person's change to one and Claude's change to another stand side by side. It is to a Page what [ADR 0006](0006-a-theme-is-values-not-css.md) made of a Theme: nothing in it can move a button, load something from the internet or make a Page that can't be opened.

The parts are the cover, the main colour with its tint, the letters, the headings, what stands in cards, the callouts, the dividers, the first row of tables and the figures. The last part is a list of looks with names that Claude makes for this Page, such as "Warning", for single blocks.

## Considered options

- **CSS that Claude writes for a Page.** Rejected. It can set anything, so any change to a component could break the person's Pages, and it could cover Loom's own controls or load from another site.
- **A few ready-made looks to pick from.** Rejected by the person, who chose values for every part. It is less to build, but a Page could only look as one of them.
- **A Custom block instead of the Page** ([ADR 0016](0016-a-custom-block-runs-in-a-locked-frame.md)). Rejected. Its words would no longer be a Page's: not found, not linked, not typed in, and gone on an iPhone. A block makes something Loom doesn't have; a style changes how what Loom has looks.
- **Colours that the person or Claude has to pick well.** Rejected. What reads well on white doesn't on black, and a Theme is changed after a Page was styled. A colour is kept as it was picked, and how it is drawn is worked out each time.
- **Values as Blocks in the text.** Rejected. The look would be typed over, copied and cut with the words, and a Database has no text.
- **A look as a value of each Block.** Rejected. Every line of every Page would hold one more value to say that it has none, and a heading with the list under it would be two boxes.
- **Photos from Unsplash**, which Notion uses. Rejected. Its rules want each photo loaded from its own servers, so a Page would ask another site each time it opens, and would lose its picture with the connection. Pexels lets an app keep a copy.

## Consequences

- **The Theme stays in charge** of everything around the Page: the sidebar, the top bar, menus and panels. A style reaches only what is inside the Page.
- **Any colour can be picked, and every word stays readable.** For the Theme and the side that show, Loom makes a colour lighter or darker, in its hue, until it has the contrast of WCAG AA wherever it is set. The Theme's own words follow where a tint takes some of theirs, and a Theme that leaves too little room gets a weaker tint (`packages/ui/src/lib/page-look.ts`). A test holds that for every Theme Loom ships.
- **Blocks with a look stand in a box in the text**, which names the look and holds nothing of how it is drawn (`styled` in `packages/pages/src/section-blocks.ts`). So a look that is changed changes all its boxes, and blocks whose look is gone are drawn as any others. Claude writes the box as `<styled look="Warning">`.
- **A figure is designed by its name**, as the View shows it: in a card of its own beside the others, and with a look of its own, which has the values of a box. A figure holds nothing but words, so it can also be all of a colour, with the words in white or in black. A box can't: a tag, a row and a View in it have fills that are made for the Theme's side. What a figure's look leaves open is as the others have it, and a name that no figure has any more draws nothing.
- **A box is a small Page of its own to the colours**: its colour is the main one in it, and all that stands in it is worked out anew against its fill, a View and a Custom block too.
- **A card can also be a Block** (`packages/pages/src/card-block.ts`), so that one place can have a card without a style for the whole Page. It says only its colour, by a name, so a Theme draws it as it draws a box with a look, with every word readable; where the Page's style has cards, it is one of those. Its blocks hold nothing about it. Claude writes it as `<card color="blue">`.
- **By hand there is less than by Claude.** "Style" in a Page's "…" sets the colour, the letters and whether there are cards, and a block's menu gives it one of the looks the Page has. The rest is asked of Claude, so the panel stays small.
- **On paper there is no tint**, as its edges would show around every sheet.
- **It is part of the Page's history.** A change of one part is a Version, a restored Version brings its look back, and Undo of a turn takes back the parts that Claude changed and nobody changed since.
- **Pictures are Attachments.** A cover names one that Loom has, never an address on the web, so opening a Page asks no other site for anything. The style holds the Attachment as the text does. A photo from Pexels is Loom's own copy too, with who took it, and how Claude gets one is in [ADR 0007](0007-agents-see-one-project.md).
- **Claude sets the same values** with the tools `create` and `edit`, and reads them back with the Page. There is no separate tool and no wider right.
- **Claude sees what it made** before it says that it is done: `read` with `look` gives it pictures of the Page in light, in dark and as on a phone, which the desktop app takes in windows nobody sees (`apps/desktop/src/main/pictures.ts`). They show the Page as the person has it open, with its buttons and without the controls that are hidden there. Only what takes a press to see is there at once: each tab under the one before, and sections unfolded. They show no more than the chat may see ([ADR 0007](0007-agents-see-one-project.md)). A Loom without the desktop app takes none, and Claude says that it hasn't seen the Page.
- **A Template passes its style on** to a Page made from it, and a Repeat's rows follow it until their own is changed.
- **An export keeps the cover's picture**, over the title, and leaves out the rest, with the blocks of a box as any others: Markdown has no place for it.
- **A new part** gets a field in `packages/contract/src/page-style.ts`, a kind of change beside the others in `styleEdit`, and words in both languages for the history, the chat and Undo.
