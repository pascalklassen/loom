# An icon is one text, an emoji or a name

The icon of a Page or a callout is either an emoji or one of Loom's own, and both are one text: `🚀`, `:rocket:`, or `:rocket/blue:` in a color. `pageIcon` and `drawnIcon` (`packages/contract/src/page-icon.ts`) are the only code that knows the form. The names are Google's, and there are all of its Material Symbols that come rounded, almost 4,000, drawn filled, in Google's categories (`icon-names.ts`).

An icon goes through Versions, Undo, Templates, repeats, the Markdown Claude reads and what waits on a device to be sent, all of which carry a text already.

## Considered options

- **An object with a kind, a name and a color.** Rejected, for the reason ADR 0018 gives: each of those would need a second way, and a callout's icon in Markdown would still have to be a text.
- **A few hundred that Loom chooses and names itself.** Loom had this first. The person wants to pick from all of them, and a list of our own is one more to keep.
- **All of Lucide's.** Loom had these next, and its own screens still do. The person found their lines too thin beside emoji, and Lucide has no filled ones. Of the sets that do, they picked this one from Phosphor, Tabler and others by how it looks. About a third of its icons have no filled form of their own, such as an arrow or the at sign, and stay lines.
- **Google's font.** Rejected. It is megabytes for the first icon, and a second way to draw a sign.
- **All the drawings in one file.** Rejected. They are 700 kB, packed, and a phone away from home would load them to show one icon. They are in files of a hundred, by the order of the names, and a Page loads those its icons are in (`icons-loaded.ts`). The words come once one is picked.
- **The colors as values.** Rejected. By name a color follows the Theme, in light and in dark.

## Consequences

- **A name that is out stays**: Pages hold it. `tools/scripts/material-icons.mjs` writes the names, the categories, Google's English words and the drawings down, and refuses to lose a name. One this Loom doesn't know shows as the plain sign.
- **An icon from Lucide's time stays too.** `lucide-names.ts` has those names, and which Material Symbol stands for one; `iconNamed` is the only code that reads it, so nothing that is stored changes. One with no match, such as `:squirrel:`, is drawn as Lucide draws it. Nobody can pick these any more, nor can Claude.
- **German words are put together.** Loom's search speaks German, and Google's words don't. `packages/language/src/icons/german.ts` has a word for each piece of a name, so that `cloud_off` is "Wolke aus", and for whole names where that reads badly. Google's own search words are looked up there as well. A test names the pieces of a new icon that have none.
- **Outside Loom there is none.** An export, copied text and a Custom block's rows leave out an icon that isn't an emoji; an exported callout is then a quote.
- **A quote that starts with a known name between colons is a callout** in Markdown, as one that starts with an emoji is. Any other `:word:` stays words.
- Claude gives one by its name, as it knows Material Symbols, and is told those that come close when it gives one there isn't.
