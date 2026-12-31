# An icon is one text, an emoji or a name

The icon of a Page or a callout is either an emoji or one of Loom's own, and both are one text: `🚀`, `:rocket:`, or `:rocket/blue:` in a color. `pageIcon` and `drawnIcon` (`packages/contract/src/page-icon.ts`) are the only code that knows the form. The names are Loom's (`icon-names.ts`), about 390 of them, each drawn by an icon of Lucide.

An icon goes through Versions, Undo, Templates, repeats, the Markdown Claude reads and what waits on a device to be sent, all of which carry a text already.

## Considered options

- **An object with a kind, a name and a color.** Rejected, for the reason ADR 0018 gives: each of those would need a second way, and a callout's icon in Markdown would still have to be a text.
- **All of Lucide's 2,000 icons, by its own names.** Rejected. Lucide renames icons, and its words to find them by are English alone. Loom's search speaks German too, so each icon needs words in both languages.
- **The colors as values.** Rejected. By name a color follows the Theme, in light and in dark.

## Consequences

- **A name that is out stays**: Pages hold it. What a name draws can change (`apps/web/src/pages/drawn-icons.ts`). One this Loom doesn't know shows as the plain sign.
- **Outside Loom there is none.** An export, copied text and a Custom block's rows leave out an icon that isn't an emoji; an exported callout is then a quote.
- **A quote that starts with a known name between colons is a callout** in Markdown, as one that starts with an emoji is. Any other `:word:` stays words.
- Claude gives one by its name, and is told all the names when it gives one there isn't.
