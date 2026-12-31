# An icon is one text, an emoji or a name

The icon of a Page or a callout is either an emoji or one of Loom's own, and both are one text: `🚀`, `:rocket:`, or `:rocket/blue:` in a color. `pageIcon` and `drawnIcon` (`packages/contract/src/page-icon.ts`) are the only code that knows the form. The names are Lucide's, and there are all of its icons, over 2,000 (`icon-names.ts`): the person asked for every one, in Lucide's categories.

An icon goes through Versions, Undo, Templates, repeats, the Markdown Claude reads and what waits on a device to be sent, all of which carry a text already.

## Considered options

- **An object with a kind, a name and a color.** Rejected, for the reason ADR 0018 gives: each of those would need a second way, and a callout's icon in Markdown would still have to be a text.
- **A few hundred that Loom chooses and names itself.** Loom had this first. The person wants to pick from all of them, and a list of our own is one more to keep.
- **All the drawings in the app's first file.** Rejected. They are 180 kB, packed, and a phone away from home would load them to show a Page without one. They come once one is shown (`icons-loaded.ts`), and so do their words once one is picked.
- **The colors as values.** Rejected. By name a color follows the Theme, in light and in dark.

## Consequences

- **A name that is out stays**: Pages hold it. Lucide renames icons and keeps the old names, and so does Loom, with those it had of its own (`iconNamed`). `tools/scripts/lucide-icons.mjs` writes the names, the categories and Lucide's English words down after an update of Lucide, and refuses to lose a name. One this Loom doesn't know shows as the plain sign.
- **German words are put together.** Loom's search speaks German, and Lucide doesn't. `packages/language/src/icons/german.ts` has a word for each piece of a name, so that `cloud-off` is "Wolke aus", and for whole names where that reads badly. A test names the pieces of a new icon that have none.
- **Outside Loom there is none.** An export, copied text and a Custom block's rows leave out an icon that isn't an emoji; an exported callout is then a quote.
- **A quote that starts with a known name between colons is a callout** in Markdown, as one that starts with an emoji is. Any other `:word:` stays words.
- Claude gives one by its name, as it knows Lucide, and is told those that come close when it gives one there isn't.
