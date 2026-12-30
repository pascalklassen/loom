# How numbers and dates are written is a choice of its own, and Claude never sees it

Settings has "Numbers and dates": German (1.234,50 €, 5 Jan 2027, 18:07, a week from Monday) or US (€1,234.50, Jan 5, 2027, 6:07 PM, a week from Sunday). It doesn't follow the language, as English texts go well with 1.234,50 €. All that the person reads and types goes by it, plain numbers and percent as well as money; what is kept doesn't change. Claude's tools read and write one way whatever is chosen: numbers as in the US, days as 5 Jan 2027.

One program writes one way at a time, and `packages/language/src/formats.ts` holds which. A window sets it before its first render and draws itself anew when it changes. The server's own way is Claude's, and what it writes for the person (a title that a Template fills in, an export, a reminder, a value in a chat, words found in Search) is written within `forThePerson`.

## Considered options

- **The formats of the language**, `en-US` or `de-DE`. Rejected by the person: English Loom would show €1,234.50 again.
- **Only euros as in Germany.** It was so for a day. Rejected: "1.234" means two things in one table.
- **The way handed to every function that writes a number.** Rejected. It passes through some hundred calls that don't care, and one that forgets it is seen by nobody.
- **The browser's own formats.** Rejected. A window, the phone and the server would differ.

## Consequences

- Nothing writes a number or a date with `Intl` or `toLocaleString` by itself: `tools/ratchets/formats.ratchet.mjs` refuses it.
- `writingLike` takes what gives its answer at once, never a promise.
- German words with US dates get German dates, since browsers know no German date with the month first.
- A CSV from an export has plain numbers and days, as a spreadsheet reads them.
- A Formula is written with points for decimals and commas between arguments, in both ways.
