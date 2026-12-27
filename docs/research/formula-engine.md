# Which formula engine fits Loom

27 December 2026. Question: which engine should formulas in a Database run on, given that spreadsheets compatible with Excel are wanted later?

| File | What it holds |
|---|---|
| [engines.md](formula-engine/engines.md) | what exists: licences, upkeep, documented features, grids and .xlsx libraries |
| [trial.md](formula-engine/trial.md) | ten engines run on the same 170 formulas, checked against Excel, with timings |
| [language.md](formula-engine/language.md) | how other products write formulas, and whether one language can serve both |
| [cases.mjs](formula-engine/cases.mjs), [compare.mjs](formula-engine/compare.mjs) | the 170 formulas with Excel's answers, to use again |
| [small-language.mjs](formula-engine/small-language.mjs) | the throwaway language from the comparison below |

## Recommendation

**One way of writing, two engines.**

1. **Databases** get a small typed language of Loom's own that looks like Excel: the same function names, signs and brackets, plus a dot to follow a link. `[Price]*[Amount]`, `SUM([Tasks].[Hours])`.
2. **Spreadsheets**, when they come, run on a real Excel engine. Today that would be **Formulon**. Choose again when that work starts, by running the 170 cases on whatever exists then.
3. **They meet through data.** A spreadsheet can see a Database as an Excel table, `SUM(Tasks[Hours])`.

**Runner-up:** Formulon for both.

## Why not one engine for both

The same questions, asked in Formulon and in a throwaway language of 123 lines. Two specs share the title "Search"; one Task belongs to both.

| | Formulon 0.21.0 | Small language |
|---|---|---|
| Price times Amount, Amount empty | 0 | empty |
| "Overdue and not done", no due date | TRUE | FALSE |
| Share of a spec's Tasks done, in Excel's own terms | two `COUNTIFS` matched by title: 50% for both specs, though the first is at 67% | `COUNTIF([Tasks].[Status],"Done")/COUNTA([Tasks])`: 67% and 50%, right |
| Total hours of linked Tasks | `SUM(LINKED(Specs[@Id],"Hours"))` with a function we add: right | `SUM([Tasks].[Hours])`: right |
| `IF([Price]>2,"high",1)` | accepted | refused: text in one case, a number in another |
| Mistyped Property | an error in every row | refused: "Tasks has no Property called Prise" |
| Value "Finished" that Status doesn't have | not noticed | refused, with the values it has |
| Property, value and Database renamed | columns and tables follow | all follow, because ids are stored |

- Formulon isn't wrong here. It does what Excel does, and a spreadsheet needs exactly that. A Database doesn't.
- **No engine tried can say what kind of value a formula gives before running it.** Views need that to sort and filter.
- **No spreadsheet engine asks Loom for a value.** Every row would be copied into a hidden workbook and kept in step, or read through functions we add. Two parsers do ask, but do no recalculation or are weeks old.
- Formulon has no parse tree, so following links, stable names and clear messages would need a parser of our own in front of it anyway. That is most of the small language.
- The language report found no product that runs one language over both linked, typed tables and an Excel-compatible grid. Lark and Microsoft own both kinds and keep separate languages. That is the result of a search, not proof.

## What the small language showed

- On the 27 Excel cases it could be measured on, 22 give Excel's answer. The others are an empty instead of FALSE from `IF` without an "else", Excel's false 29 February 1900, one placeholder for today, and two about another table's data. Nine more were refused, seven of them on purpose because they mix kinds of value; two are gaps in the throwaway parser (`[@[Due date]]`, unknown names). Twenty use functions it does not have.
- 15,000 formulas over 5,000 specs and 25,000 Tasks took 37 ms, and one spec 0.01 ms, on one desktop computer. Working values out when they are read looks affordable, with nothing stored that can go stale.
- **A trap:** "empty counts as nothing in a sum" is right for numbers and wrong for dates. An empty due date plus 7 gave a date in January 1970. With dates, empty has to stay empty.
- 123 dense lines is a test, not a finished parser. The real one needs suggestions while typing, messages in the right place and tests.

## Why Formulon for spreadsheets, and the risk

- 170 of 170 cases match Excel, run twice. The next is Formualizer with 164.
- Apache-2.0, no key. Tables, `LET`, `LAMBDA`, spilling, renames, German names. It opened, changed and saved an .xlsx that Excel read back intact.
- **The risk is upkeep:** one author, first published in May 2026, version 0.21, breaking changes until 1.0, no accuracy figure from anyone but its author and this trial.
- **What limits the risk:** nothing in Loom depends on it until spreadsheets are built, and spreadsheets would be kept in Excel's own formula text, which every engine here reads.

## Ruled out

| Engine | Why |
|---|---|
| HyperFormula | 3.5.0, the last free version, is GPLv3 and gets no more fixes; no tables, `LET` or `LAMBDA`; 98 of 170. 4.0.0 is proprietary. |
| Univer | 154 of 170, but `[@Column]` doesn't work and gives a silent 0 inside `COUNTIFS`. Its .xlsx module is paid. Look again if its grid is wanted. |
| Formualizer | the fastest and 164 of 170, but from JavaScript a table can't grow or be renamed, and it can't save a new .xlsx |
| IronCalc | no custom functions, recalculates everything each time, loses tables when saving |
| calcforge | takes values from our code and is small, but was first published on 9 December 2026 |
| RowsnColumns parser | takes values from our code, 161 of 170, but has no kinds, no links and no parse tree |
| fast-formula-parser, Formula.js | no tables; wrong answers in the trial |
| cel-js, feelin | general expression languages. cel-js refuses `Price * 2` for decimals; feelin turns mistakes into empty values |
| GRID, SpreadJS, Handsontable, Syncfusion, SheetXL, Jspreadsheet Pro, Quadratic | licence or price |

## What would change the pick

- **Databases without links or lists of links:** then one engine for both is realistic.
- **Excel's lists in a cell and `[@Company].Price` on table rows leave beta, with a documented file format:** then Excel itself has a form for links, and the engines may follow.
- **Formulon stalls or changes its licence before spreadsheets start:** Formualizer first, then Univer if paying for .xlsx is acceptable.

## Not tested

Electron, phones, Formulon's multi-threaded build, and accuracy on large real workbooks. No spreadsheet grid was tried.
