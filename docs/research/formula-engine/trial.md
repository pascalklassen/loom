# Formula engines, tried hands-on

27 December 2026. Everything here was run; nothing is taken from a feature list. Where a statement comes from a licence or a package's docs, it says so.

## In short

- **Formulon 0.21.0** gave Excel's answer in all 170 scored cases. It keeps table formulas as typed, follows column, table and sheet renames, and its saved .xlsx opens in Excel with tables and formulas intact. It is slower than Formualizer and has no parse tree.
- **Formualizer 0.18.0** got 164 and is the fastest. From JavaScript it cannot rename or grow a table, rename a sheet or define a name, and it is a 4.6 MB download.
- **The RowsnColumns parser 6.2.52** got 161 and needs no grid at all: our code supplies every value through callbacks. It does no recalculation, and it is a parser, not a spreadsheet.
- **HyperFormula 3.5.0** has no table references (0 of 35), no LET and no LAMBDA. **4.0.0** does not work without a purchased key.
- **IronCalc 0.9.1** turns table references into fixed cell ranges, drops tables when saving, and recalculates everything on each change.
- **Univer 1.7.0** calculates well but does not understand `[@Column]`.

## Scores

Number of cases that match Excel. Two cases Excel refuses to accept (x18, h01) are not scored.

| Group | Formulon | Formualizer | Univer | RnC parser | calcforge | bilig | IronCalc | BetterOffice | HyperF. 3.5 | ffp |
|---|---|---|---|---|---|---|---|---|---|---|
| Basics (20) | 20 | 20 | 20 | 19 | 18 | 18 | 19 | 19 | 19 | 14 |
| Empty cells (15) | 15 | 15 | 15 | 14 | 15 | 14 | 15 | 15 | 13 | 8 |
| Errors (14) | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 13 | 13 |
| Dates (19) | 19 | 19 | 19 | 19 | 17 | 19 | 17 | 19 | 16 | 17 |
| Lookup (17) | 17 | 17 | 17 | 17 | 17 | 17 | 16 | 16 | 16 | 0 |
| Modern (18) | 18 | 18 | 18 | 17 | 17 | 17 | 18 | 6 | 9 | 0 |
| Tables (18) | 18 | 17 | 8 | 18 | 16 | 13 | 7 | 7 | 0 | 0 |
| Names (3) | 3 | 3 | 3 | 2 | 3 | 2 | 2 | 2 | 2 | 1 |
| Tables, second round (17) | 17 | 15 | 12 | 15 | 14 | 14 | 12 | 13 | 0 | 0 |
| Hard (29) | 29 | 26 | 28 | 26 | 21 | 21 | 23 | 17 | 10 | 8 |
| **All (170)** | **170** | **164** | **154** | **161** | **152** | **149** | **143** | **128** | **98** | **61** |

IronCalc is scored through its Node package. Its WASM package is the same engine but returns only formatted text (dates as `12/27/2026`, 1/3 as `0.333333333`), so it scores 137 with the same calculation.

HyperFormula's `DATEDIF` misses are only the lower-case unit: `"Y"` works, `"y"` gives `#NUM!`; Excel accepts both.

## How it was tested

- **Expected values** for each of the three rounds were written before any engine ran that round. I also ran all 172 cases in the installed Excel (16.0, build 20625), hidden, through its automation interface. My values held with three exceptions: Excel says `"Straße"="STRASSE"` is TRUE, where I had expected FALSE, and it refuses to accept x18 and h01, where I had expected an error value.
- **Five results differ only in a German Excel:** `"a"&1&TRUE` gives `a1WAHR`, and `TEXT` wants German codes. `TEXT(date,"yyyy-mm-dd")` gives `yyyy-00-dd` there; `"JJJJ-MM-TT"` works. I scored engines against the English result.
- **Data:** a small workbook with tables Tasks, Specs and Odd (column names such as `Owner's #1`, `Größe (cm)`, `A,B`). Engines that read .xlsx got the file Excel saved; HyperFormula, Univer, bilig and the two parsers got the same data through their API.
- **Each case ran in a new workbook.**
- **Machine:** Intel i9-14900K, 32 GB, Windows 11, Node 24.20.0.

## Tables

| Engine | Create a table from code | `Tasks[Status]` | `[@Price]` | `[@[Due date]]` | The rollup `COUNTIFS(Tasks[Spec],[@Name],Tasks[Status],"Done")` | Formula text kept |
|---|---|---|---|---|---|---|
| Formulon | yes | ✓ | ✓ | ✓ | ✓ | as typed |
| Formualizer | yes | ✓ | ✓ | ✓ | ✓ | `[@Price]*[@Amount]` reads back as `$E$2 * $F$2` |
| RnC parser | our code answers a callback | ✓ | ✓ | ✓ | ✓ | our code keeps it |
| calcforge | yes | ✓ | ✓ | ✗ `#REF!` | ✓ | as typed |
| bilig | only through a snapshot object | ✓ | ✓ | ✓ | ✗ `#VALUE!` | as typed |
| Univer | yes, by a command | ✓ | ✗ `#NAME?` | ✗ | ✗ **silently 0** | as typed |
| IronCalc | no, only from .xlsx | ✓ | ✗ | ✗ | ✗ | replaced by `Tasks!$E$2:$E$6` |
| BetterOffice | no, only from .xlsx | ✓ | ✗ (stored as text) | ✗ | ✗ | as typed |
| HyperFormula 3.5, ffp | no | ✗ | ✗ | ✗ | ✗ | – |

- **The long form** `Tasks[[#This Row],[Price]]` works in Univer, IronCalc and BetterOffice. An app could rewrite `[@Price]` into it. In Univer it still fails for column names with escaped characters (`Cost [EUR]`).
- **`ROWS(Tasks)`**, a bare table name, fails in Formualizer, IronCalc, bilig, calcforge and BetterOffice. In Formualizer `Tasks[]` works.
- **Formualizer cannot read** a column whose name holds a comma or a colon (`Odd[A,B]`, `Odd[x:y]`).
- **A formula column inside its own table** (`[@Price]*[@Amount]`, `[@Price]/SUM(Tasks[Price])`, `COUNTIFS(Tasks[Status],[@Status])`), first result and after changing a value: right in Formulon, Formualizer, calcforge and the RnC parser, and with the long form in IronCalc, Univer and BetterOffice. bilig fails the COUNTIFS one.

## Renaming

Excel: formulas follow a renamed column, table, name and sheet.

| Engine | Column | Table | Name | Sheet | Column deleted |
|---|---|---|---|---|---|
| Formulon | follows, by call or by typing over the header | follows | no rename call | follows | `#REF!` |
| Formualizer | no: old name keeps working, new one gives `#REF!` | no call | no call | no call | no call |
| calcforge | breaks to `#REF!` | no call | no call | no call | no call |
| bilig | `Tasks[Price]` follows; `[@Price]` keeps its text and **goes stale**: 20 after a change that should give 22 | not tried | no call | follows | `#REF!` |
| Univer | no | re-registering under a new name left formulas unchanged | follows | follows | `#REF!` |
| IronCalc | not affected, the reference is already a cell range | – | follows | follows | `#VALUE!` |
| HyperFormula 3.5 | – | – | no call | follows | `#REF!` |

- **Adding a row under a table:** typing below it grew the table in no engine (Excel's own window does this). Formulon has `insertRows` and calcforge `appendTableRow`; both worked. Formualizer refuses a second `addTable` with the same name, so growing a table means rebuilding the workbook.

## Circular references

| Excel (warning switched off) | Formulon | Univer | HyperFormula, calcforge, bilig | IronCalc, Formualizer |
|---|---|---|---|---|
| 1 and 0, no error | 1 and 0, and it lists the cells | 0 and 0, no error | `#CYCLE!` | `#CIRC!` |

## Without a grid

| Engine | Values from our code | Parse tree | Dependencies | Custom function |
|---|---|---|---|---|
| RnC parser | yes: names, cells, table columns by callback | tokens only | from the text, tables included | ✓ |
| calcforge | yes: own reader behind the evaluator, no cells needed | ✓ with table references | from the text, tables included | ✓ |
| ffp | names must point at a cell | no | from the text | ✓ |
| Formulon | needs a workbook; `evaluateFormula('C2', …)` runs a formula at a row without storing it | no | per cell | ✓ |
| Formualizer | needs a workbook | ✓, but a table reference comes back as an error node | per cell, tables named | ✓ |
| Univer | needs a workbook | rough | per cell | ✓ |
| bilig | needs a workbook | ✓ with table references (`@bilig/formula`) | per cell | ✓, lists fail |
| HyperFormula 3.5 | named expressions; no spaces in names | no public call | per cell | ✓ |
| IronCalc | needs a workbook; names cannot hold a value (`Rate` = 0.19 is refused) | tokens only | no call | no call |

- **The kind of result before running:** I found no engine that offers it.
- **`@borgar/fx` 5.1.7** (MIT, 9 KB gzipped) reads table references and writes them back. A column rename through it gave `=SUM(Tasks[Unit price])*Tasks[@[Unit price]]+[@[Owner''s '#1]]`, correct down to the escapes. Paired with an engine that lacks a parse tree or renames, it fills that gap. Its `parse` failed the way I called it; I used `tokenize`.
- **The RnC parser** runs `MAP`, `REDUCE` and `BYROW` only through `parseAsync`; the synchronous call throws.

## A list from our own code: `LINKED("Hours")`

`=SUM(LINKED("Hours"))` works in Formulon, Formualizer, calcforge, HyperFormula, Univer and the RnC parser. In bilig only the first value arrives.

`=COUNTIF(LINKED("Status"),"Done")` gives 2 in Formulon, Formualizer, calcforge, HyperFormula and the RnC parser, and `#VALUE!` in Univer. **It is not valid in Excel:** COUNTIF takes cells, not a list, and Excel refused `COUNTIF(FILTER(…),"Done")` on entry. `SUM(--(LINKED("Status")="Done"))` is the Excel form; I ran that form in Univer, where it works.

**Telling the engine that the data changed.** I counted calls to our function; one unrelated function stood by to see whether it ran again.

| Way | Works in | What ran again |
|---|---|---|
| Nothing said | – | nothing; the old value stays |
| A version cell as second argument, `LINKED("Hours",Data!Z1)`, bumped by our code | Formulon, Formualizer, calcforge, HyperFormula, Univer | only the affected cell |
| The function registers a hidden dependency itself (`noteDynamicPrecedents`) | calcforge | only the affected cell |
| Push a new list (`Stream` function, `emit`) | Formulon | only the affected cell; our function was not even called |
| Mark the formula's cell as changed (`dirtyRanges`) | Univer | only the affected cell |
| Volatile | Formulon, Formualizer, calcforge, HyperFormula | every use of LINKED, on every recalculation |

IronCalc has no call for custom functions, and I found none in BetterOffice.

## German

| Engine | `=SUMME(1;2,5)`, `=WENN(…;…;…)` |
|---|---|
| HyperFormula 3.5 | ✓ with its German pack. `TEXT` does not know `JJJJ-MM-TT` (gives `JJJJ-12-TT`) |
| IronCalc | ✓, and the same workbook switches to English formulas. `TEXT` wants `yyyy-mm-dd` |
| Formulon | translates text both ways: `=SUMME(1;2,5)` ↔ `=SUM(1,2.5)`. Cells take English only. In the German profile `TEXT` behaves exactly like a German Excel |
| Formualizer, calcforge, bilig, RnC parser | no |
| Univer | no: `SUMME` and `;` give `#NAME?` in the setup I used |

## Timings

5,000 rows with five formula columns (25,000 formulas); one column is a COUNTIFS over another table of 5,000 rows. Median, with fastest and slowest in brackets, in ms. One engine at a time; every result was checked against values computed separately.

| Engine | Form | Build and calculate | Change one price (2 cells affected) | Change one status (5,000 COUNTIFS affected) |
|---|---|---|---|---|
| Formualizer | A1 | 286 (258–586) | 0.8 (0.6–6) | 203 (169–235) |
| Formualizer | tables | 456 (444–611) | 0.6 (0.5–2) | 301 (293–305) |
| Univer | A1 | 1,270 (1,211–1,418) | 64 (60–150) | 365 (357–534) |
| Univer | tables, long form | 1,036 (974–1,133) | 64 (60–141) | 335 (329–388) |
| bilig | A1 | 1,326 (1,295–1,448) | 1.0 (0.7–20) | 69 (56–80) |
| bilig | tables | 6,160, **wrong results** (`#VALUE!` in the COUNTIFS) | 1.0 | 643 |
| Formulon | A1 | 2,789 (2,313–3,126) | 7 (7–11) | 1,534 (1,510–1,581) |
| Formulon | tables | 2,435 (2,394–2,769) | 18 (17–19) | 1,588 (1,567–1,685) |
| IronCalc Node | A1 | 3,257 (3,227–3,274) | **3,056** (3,032–3,058) | 3,039 (3,032–3,051) |
| IronCalc WASM | A1 | 3,029 (3,003–3,189) | **2,842** (2,834–2,866) | 2,852 (2,828–2,870) |
| HyperFormula 3.5 | A1 | 10,827 (10,297–12,339) | 0.4 (0.4–2) | 9,248 (9,214–9,278) |
| calcforge | A1, 2,000 rows | 8,239 (8,069–8,241) | 1.8 (1.6–2.4) | 7,723 (7,624–7,740) |
| calcforge | A1, 5,000 rows | stopped after 110 s | – | – |

- Builds ran 4 or 5 times, changes 3 to 15 times.
- calcforge takes about four times as long for twice the rows (500 rows: 0.44 s; 1,000: 1.7 s; 2,000: 8.2 s).
- HyperFormula ran with its default index settings plus the Excel-compatibility options.
- **RnC parser**, which only evaluates: 5,000 simple formulas in 15 to 46 ms; one COUNTIFS over 5,000 rows 0.36 ms, so about 1.8 s for all 5,000 (extrapolated from 200).
- Formulon's multi-threaded build was not timed.

## Loading and size

Node: median of 7 fresh processes, up to the first right result, including opening the small test workbook. Download: built with Vite 8.4.6 for production, gzip level 9. Browser: one formula, in headless Chrome and Firefox.

| Engine | Node 24, first result | On disk | Download, gzip | Browser |
|---|---|---|---|---|
| calcforge | 28 ms | 3.2 MB | 41 KB | ✓ ✓ |
| ffp | 55 ms | 3.6 MB | 81 KB | ✓ ✓ |
| HyperFormula 3.5 | 137 ms | 15.7 MB | 163 KB | ✓ ✓ |
| RnC parser | 68 ms | 21.7 MB | 198 KB | ✓ ✓ |
| IronCalc WASM, no .xlsx | – | – | 715 KB | ✓ ✓ |
| IronCalc WASM with .xlsx | 59 ms | 2.9 MB | 905 KB | ✓ ✓ |
| IronCalc Node | 6 ms | 9.9 MB | – | no, native Windows file |
| bilig | 695 ms | 49.5 MB | 578 KB | ✗ ✗ needs Node's `createRequire` |
| Univer | 532 ms | 104.8 MB | 1,909 KB | loads, my page got no result |
| Formulon | 83 ms | 12.5 MB | 2,384 KB | ✓ ✓ |
| Formualizer | 93 ms | 15.8 MB | 4,626 KB | ✓ ✓ |
| BetterOffice | 83 ms | 20.1 MB | 5,442 KB plus fonts | ✓ ✓ |

- **All WASM engines load in Node 24.20 without flags or a loader.** Formualizer prints Node's warning that importing WebAssembly modules is experimental.
- None of them needed a plugin in Vite 8.4.6.

## .xlsx

A workbook Excel wrote, with calculated columns, names, LET, LAMBDA and a spill. Each engine opened it, changed one value, got one new formula and saved. Excel then opened the result.

| Engine | Right values after the change (12) | Back in Excel |
|---|---|---|
| Formulon | 12 | opens; tables, names, table formulas, spill and the new formula intact |
| BetterOffice | 12 | the same |
| Formualizer | 12 | opens intact, but only changed values can be saved; it refuses a new formula there, and I found no call to save a new workbook |
| calcforge | 10 | opens; tables and table formulas intact, but the spill no longer spills and names became upper case |
| IronCalc | 9 | **Excel refuses the file.** Narrowed down: tables are gone from every file it saves, and a workbook that held table formulas no longer opens. Simple files open |
| bilig | – | import fails until the separate `xlsx` package is added; then it opens. Saving not tried |

HyperFormula, the parsers and Univer's open packages offer no .xlsx in what I installed.

## The four doubts

1. **Univer, headless.** `Tasks[Status]` works with a table made from code. `[@Column]` does not: `=[@Price]` gives `#NAME?`, `=Tasks[@Price]` gives `#REF!`, and inside COUNTIFS it silently gives 0. The long form works.
2. **Formualizer.** Loads in Node 24.20 with no flag and no loader. `[@Price]*[@Amount]` inside its own table works, also after a change, for tables from Excel and from code, at 5 and at 5,000 rows. I could not provoke the circular reference its docs warn of. The long form also works, although its docs say it does not.
3. **IronCalc.** Confirmed: no call to create a table or register a function, and one changed value costs as much as a full calculation.
4. **WASM engines.** IronCalc, Formualizer, Formulon and BetterOffice all load in Node 24 and run in Chrome and Firefox.

## Not run, and what I could not settle

- **HyperFormula 4.0.0:** started once without a key. Only plain operators work; `SUM` and even `IF` give `#LIC!`. Its licence allows use only under a paid agreement, so I stopped there.
- **GRID (`@grid-is/spreadsheet-engine`):** not run. Its licence is evaluation-only and bars competitive analysis.
- **SheetXL:** installed, not run. Commercial licence for commercial use, and it pulls in a package that stores settings outside the test folder.
- **LibreOffice as a package** (`@deepseek-ai/libreoffice-kit`, 210 MB) **and tinyoffice** (a command line in a package): installed, not run; neither fits a formula column.
- **TrueCalc 9.1.2** (Google Sheets rules): a few formulas only. `Price*Amount` with values from code works; `SUM(Tasks[Price])` silently gives 0.
- **Formula.js 4.6.1:** functions only, no formulas. 399 functions. Wrong: `COUNTIFS` with `"Ap*"` gives 0, `TEXT(date)` is a day early in time zones east of UTC, `UNIQUE` does nothing on a list. No XLOOKUP and no FILTER.
- **Commercial engines** seen on npm but not installed: SpreadJS, Syncfusion, Jspreadsheet Pro, Univer Pro.
- **Univer in the browser:** my page loads it, but the formula stays empty in Chrome and Firefox, with no error. The same code works in Node. It may be my setup.
- **Electron** was not tried, only Node and the two browsers. Nor were macOS, Linux or a phone.

## Versions and licences

Formulon 0.21.0 (Apache-2.0) · Formualizer 0.18.0 (MIT or Apache-2.0) · Univer 1.7.0 (Apache-2.0) · `@rowsncolumns/fast-formula-parser` 6.2.52 (MIT) · calcforge 0.6.0 (Apache-2.0, first published 9 December 2026) · `@bilig/headless` 0.164.11 (MIT) · IronCalc `@ironcalc/nodejs`, `/wasm`, `/wasm-xlsx` 0.9.1 (MIT or Apache-2.0) · `@betteroffice/xlsx` 0.7.1 (Apache-2.0) · HyperFormula 3.5.0 (GPL-3.0-only), 4.0.0 (proprietary) · fast-formula-parser 1.0.19 (MIT, "ffp" here) · `@formulajs/formulajs` 4.6.1 (MIT) · `@borgar/fx` 5.1.7 (MIT) · `@truecalc/core` 9.1.2 (MIT)

## Scripts

Only `cases.mjs` and `compare.mjs` are kept in this folder. The rest was throwaway.

| Script | What it does |
|---|---|
| `cases.mjs`, `compare.mjs` | data, cases, expected values, comparison |
| `adapters.mjs`, `run-cases.mjs` | one adapter per engine; `node run-cases.mjs <engine> <pkgs> <out> [extra or hard]` |
| `excel-oracle.ps1`, `check-excel.mjs`, `excel-rename.ps1` | the same in Excel |
| `selftable.mjs`, `rename.mjs`, `linked.mjs`, `nogrid.mjs`, `loose.mjs` | own-table columns, renames, LINKED, use without a grid, single questions |
| `bench.mjs`, `bench-rnc.mjs`, `load.mjs` | timings; `node --expose-gc bench.mjs <engine> <a1 or table> <pkgs> 5000` |
| `web-build.mjs`, `web-run.mjs` | browser bundles and headless runs |
| `xlsx.mjs`, `excel-open.ps1`, `ironcalc-save.mjs` | .xlsx round trip |

## Every case

b basics, e empty cells, r errors, d dates, l lookup, m modern, t and x tables, n names, h hard. ✓ matches Excel.

| id | Formula (cell, if not F!A1) | Right answer | Formulon | Formualizer | Univer | RnC parser | calcforge | bilig | IronCalc | BetterOffice | HyperF. 3.5 | ffp |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| b01 | `=1+2*3` | 7 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b02 | `=-2^2` — unary minus binds tighter than ^ in Excel | 4 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b03 | `=2^3^2` — ^ is left-associative | 64 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b04 | `=10%*200` | 20 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b05 | `="a"&1&TRUE` | "a1TRUE" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b06 | `="apple"="APPLE"` | true | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| b07 | `="a"<"B"` — text order ignores case | true | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| b08 | `=1<"a"` — any number < any text | true | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b09 | `=1=TRUE` | false | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ |
| b10 | `=IF(1>2,"y","n")` | "n" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b11 | `=IF(1>2,"y")` | false | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b12 | `=IFS(1>2,"a",TRUE,"b")` | "b" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b13 | `=IFERROR(1/0,"bad")` | "bad" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b14 | `=ROUND(2.5,0)` — half away from zero | 3 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b15 | `=ROUND(-2.5,0)` | -3 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b16 | `=ROUND(1.005,2)` — decimal-looking rounding, not binary | 1.01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| b17 | `=0.1+0.2-0.3` — Excel snaps a final near-zero subtraction to 0 | 0 | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ |
| b18 | `=0.1+0.2=0.3` — compares at 15 digits | true | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ | ✗ |
| b19 | `="5"+1` | 6 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| b20 | `=SWITCH(2,1,"a",2,"b")` | "b" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| e01 | `=SUM(Data!F1:F5)` — range: skips empty, text "4" and TRUE | 4 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| e02 | `=AVERAGE(Data!F1:F5)` | 2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| e03 | `=COUNT(Data!F1:F5)` | 2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| e04 | `=COUNTA(Data!F1:F5)` | 4 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| e05 | `=Data!F2*5` | 0 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| e06 | `=Data!F2=""` | true | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| e07 | `=Data!F2=0` | true | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| e08 | `=Data!F2` — a reference to an empty cell shows 0 | 0 | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| e09 | `=ISBLANK(Data!F2)` | true | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| e10 | `=ISBLANK(Data!G2)` — G2 holds ="" | false | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| e11 | `=COUNTA(Data!G1:G3)` | 1 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| e12 | `=COUNTBLANK(Data!G1:G3)` | 3 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| e13 | `=Data!G2*1` — empty text is not 0 | #VALUE! | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ |
| e14 | `=AVERAGE(Data!G1)` | #DIV/0! | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| e15 | `=SUM("3",TRUE)` — typed-in arguments are converted | 4 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r01 | `=1/0` | #DIV/0! | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r02 | `="a"*1` | #VALUE! | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r03 | `=NOSUCHFN(1)` | #NAME? | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| r04 | `=nosuchname+1` | #NAME? | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r05 | `=#REF!+1` | #REF! | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r06 | `=NA()` | #N/A | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r07 | `=SUM(Data!B2:B6,1/0)` | #DIV/0! | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r08 | `=1+NA()` | #N/A | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r09 | `=ISERROR(1/0)` | true | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r10 | `=IFNA(NA(),"x")` | "x" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r11 | `=IFNA(1/0,"x")` | #DIV/0! | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r12 | `=SQRT(-1)` | #NUM! | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| r13 | `=INDEX(Data!A1:B2,5,1)` | #REF! | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ |
| r14 | `=VLOOKUP("zzz",Data!A2:B6,2,FALSE)` | #N/A | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d01 | `=TODAY()` | "TODAY" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d02 | `=DATE(2026,12,27)` | 46383 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d03 | `=DATE(2026,14,1)` | 46419 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d04 | `=EDATE(DATE(2028,1,31),1)` | 46812 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| d05 | `=EOMONTH(DATE(2026,2,10),0)` | 46081 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d06 | `=DATEDIF(DATE(2024,2,29),DATE(2026,12,27),"y")` | 2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ |
| d07 | `=DATEDIF(DATE(2024,2,29),DATE(2026,12,27),"m")` | 33 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ |
| d08 | `=WEEKNUM(DATE(2027,1,1))` | 1 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d09 | `=WEEKNUM(DATE(2027,1,1),21)` | 53 | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d10 | `=ISOWEEKNUM(DATE(2027,1,1))` | 53 | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d11 | `=NETWORKDAYS(DATE(2026,12,21),DATE(2026,12,31))` | 9 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d12 | `=NETWORKDAYS(DATE(2026,12,21),DATE(2026,12,31),DATE(2026,12,25))` | 8 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d13 | `=DATE(1900,2,29)` — Excel keeps Lotus's 1900 leap day | 60 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ |
| d14 | `=DATE(1900,3,1)` | 61 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| d15 | `=TEXT(60,"yyyy-mm-dd")` — the day that never existed | "1900-02-29" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ |
| d16 | `=TEXT(DATE(2026,12,27),"yyyy-mm-dd")` — a German-region Excel wants JJJJ-MM-TT here | "2026-12-27" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d17 | `=WEEKDAY(DATE(2026,12,27),2)` | 7 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d18 | `=YEAR("2026-12-27")` | 2026 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| d19 | `=Tasks!D2+7` | 46383 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| l01 | `=SUMIFS(Data!B2:B6,Data!C2:C6,"Berlin")` | 15 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l02 | `=SUMIFS(Data!B2:B6,Data!C2:C6,"berlin",Data!B2:B6,">5")` | 10 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l03 | `=COUNTIFS(Data!A2:A6,"Ap*")` — wildcard, ignores case | 3 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l04 | `=COUNTIFS(Data!A2:A6,"?anana")` | 1 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l05 | `=COUNTIFS(Data!D2:D6,"<>")` — "<>" counts non-empty cells | 3 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l06 | `=COUNTIFS(Data!D2:D6,"<>x")` — empty cells count as "not x" | 3 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ |
| l07 | `=COUNTIFS(Data!D2:D6,"")` | 2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l08 | `=COUNTIFS(Data!A2:A6,"<>Apple",Data!C2:C6,"Paris")` | 1 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l09 | `=XLOOKUP("banana",Data!A2:A6,Data!B2:B6)` | 5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l10 | `=XLOOKUP("zzz",Data!A2:A6,Data!B2:B6,"none")` | "none" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l11 | `=XLOOKUP("Apple",Data!A2:A6,Data!B2:B6,,0,-1)` — search from the end, one argument left out | 7 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ |
| l12 | `=INDEX(Data!B2:B6,MATCH("cherry",Data!A2:A6,0))` | 8 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l13 | `=SUMPRODUCT((Data!C2:C6="Berlin")*Data!B2:B6)` | 15 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l14 | `=SUMPRODUCT(--(Data!A2:A6="apple"),Data!B2:B6)` | 17 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l15 | `=MATCH(8,{5,7,9},1)` | 2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| l16 | `=AVERAGEIFS(Data!B2:B6,Data!C2:C6,"Paris")` | 13.5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| l17 | `=MAXIFS(Data!B2:B6,Data!C2:C6,"Berlin")` | 10 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| m01 | `=FILTER(Data!A2:A6,Data!C2:C6="Paris")` | [["apricot"],["Apple"]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ |
| m02 | `=FILTER(Data!A2:A6,Data!C2:C6="Oslo")` | #CALC! | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ |
| m03 | `=FILTER(Data!A2:A6,Data!C2:C6="Oslo","none")` | "none" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| m04 | `=SORT(Data!B2:B6)` | [[5],[7],[8],[10],[20]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ |
| m05 | `=SORT(Data!B2:B6,1,-1)` | [[20],[10],[8],[7],[5]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ |
| m06 | `=UNIQUE(Data!C2:C6)` | [["Berlin"],["Paris"],["Rome"]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ |
| m07 | `=SUM(FILTER(Data!B2:B6,Data!C2:C6="Paris"))` | 27 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| m08 | `=LET(x,5,y,x*2,x+y)` | 15 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| m09 | `=LAMBDA(x,x*2)(4)` | 8 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| m10 | `=MAP(Data!B2:B6,LAMBDA(v,v*2))` | [[20],[40],[10],[16],[14]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| m11 | `=REDUCE(0,Data!B2:B6,LAMBDA(a,v,a+v))` | 50 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| m12 | `=TEXTJOIN(", ",TRUE,Data!D2:D6)` | "x, y, x" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| m13 | `=TEXTSPLIT("a,b,c",",")` | [["a","b","c"]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| m14 | `=Data!B2:B6*2` — plain arithmetic on a range spills | [[20],[40],[10],[16],[14]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ |
| m15 | `=SUM(F!A1#)` in F!C1 with {"F!A1":"=SORT(Data!B2:B6)"} | 50 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| m16 | `=SORT(Data!B2:B6)` with {"F!A3":"busy"} — a filled cell in the way | #SPILL! | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ |
| m17 | `=SEQUENCE(2,3)` | [[1,2,3],[4,5,6]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ |
| m18 | `=BYROW(Data!B2:B4,LAMBDA(r,SUM(r)))` | [[10],[20],[5]] | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ |
| t01 | `=COUNTIFS(Tasks[Status],"Done")` | 3 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| t02 | `=[@Price]*[@Amount]` in Tasks!H2 | 20 | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| t03 | `=[@Price]*[@Amount]` in Tasks!H6 — Amount is empty in this row | 0 | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| t04 | `=[@[Due date]]` in Tasks!H2 | 46376 | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ |
| t05 | `=COUNTIFS(Tasks[Spec],[@Name],Tasks[Status],"Done")` in Specs!C2 — the rollup we need first | 2 | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| t06 | `=COUNTIFS(Tasks[Spec],[@Name],Tasks[Status],"Done")` in Specs!C4 | 0 | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| t07 | `=Tasks[@Price]*2` in Tasks!H2 | 20 | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ | ✗ |
| t08 | `=Tasks[[#This Row],[Price]]*2` in Tasks!H2 — the form Excel writes into files | 20 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| t09 | `=SUM(Tasks[[Price]:[Amount]])` | 37 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| t10 | `=Tasks[[#Headers],[Price]]` | "Price" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| t11 | `=SUM(Tasks[Cost '[EUR']])` — brackets in a column name are escaped with ' | 13 | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| t12 | `=FILTER(Tasks[Name],Tasks[Spec]="Alpha")` | [["T1"],["T2"],["T4"]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| t13 | `=XLOOKUP([@Spec],Specs[Name],Specs[Priority])` in Tasks!H2 | "High" | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| t14 | `=ROWS(Tasks)` | 5 | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| t15 | `=ROWS(Tasks[#All])` | 6 | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ |
| t16 | `=SUMPRODUCT((Tasks[Spec]=[@Name])*Tasks[Price]*Tasks[Amount])` in Specs!C2 | 42 | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| t17 | `=COUNTIFS(Tasks[Spec],[@Name],Tasks[Due date],"<"&DATE(2026,12,29))` in Specs!C2 | 2 | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| t18 | `=TEXTJOIN(", ",TRUE,FILTER(Tasks[Name],(Tasks[Spec]=[@Name])*(Tasks[Status]="Open"),""))` in Specs!C2 | "T2" | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| n01 | `=100*TaxRate` | 19 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ |
| n02 | `=SUM(Qtys)` | 50 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| n03 | `=TWICE(4)` — a LAMBDA stored under a name | 8 | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| x01 | `=ROWS(Tasks[])` — the form Excel stores for a bare table name | 5 | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ |
| x02 | `=ROWS(Tasks[#Data])` | 5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ |
| x03 | `=COUNTA(Tasks[[#All],[Price]])` | 6 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| x04 | `=SUM(tasks[price])` — names ignore case | 26 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ | ✗ |
| x05 | `=[@[Cost '[EUR']]]` in Tasks!H2 | 1.5 | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ |
| x06 | `=Tasks[[#This Row],[Cost '[EUR']]]` in Tasks!H2 | 1.5 | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| x07 | `=COUNTIFS(Tasks[Spec],Specs[[#This Row],[Name]],Tasks[Status],"Done")` in Specs!C2 — t05 in the stored form | 2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ |
| x08 | `=COUNTIFS(Tasks[Spec],A2,Tasks[Status],"Done")` in Specs!C2 — t05 with a plain cell instead of [@Name] | 2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| x09 | `=SUM(Tasks[Price]*Tasks[Amount])` | 49 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| x10 | `=Tasks[Price]` | [[10],[4],[7],[2],[3]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| x11 | `=Tasks[[#This Row],[Due date]]` in Tasks!H2 | 46376 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| x12 | `=SUM(Odd[Owner''s '#1])` | 11 | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| x13 | `=SUM(Odd[Größe (cm)])` | 22 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| x14 | `=SUM(Odd[A,B])` | 33 | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| x15 | `=SUM(Odd[x:y])` | 44 | ✓ | ✗ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| x16 | `=[@[Größe (cm)]]*2` in Odd!E2 | 4 | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ |
| x17 | `=IF([@Status]="Done",[@Price],0)` in Tasks!H2 | 10 | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| x18 (not scored) | `=SUM(Tasks[Nope])` — a column that does not exist | #REF! | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ | ✗ | ✗ |
| h01 (not scored) | `=COUNTIF(FILTER(Tasks[Status],Tasks[Spec]="Alpha"),"Done")` — COUNTIF takes a reference, not a list | #VALUE! | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ | ✗ |
| h02 | `=SUM(--(FILTER(Tasks[Status],Tasks[Spec]="Alpha")="Done"))` — the form that works in Excel | 2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| h03 | `=GROUPBY(Data!C2:C6,Data!B2:B6,SUM,0,0)` — newer function | [["Berlin",15],["Paris",27],["Rome",8]] | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ |
| h04 | `=REGEXTEST("Task-12","^[A-Z][a-z]+-[0-9]+$")` | true | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ |
| h05 | `=TEXTAFTER("a/b/c","/",-1)` | "c" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| h06 | `=LET(f,LAMBDA(s,n,IF(n<2,1,n*s(s,n-1))),f(f,5))` — a LAMBDA calling itself | 120 | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| h07 | `=VSTACK(Data!A2:A3,"end")` | [["Apple"],["apricot"],["end"]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ | ✗ |
| h08 | `=SUM(TAKE(SORT(Data!B2:B6,,-1),2))` | 30 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ | ✗ |
| h09 | `=SUM(CHOOSECOLS(Tasks[[Price]:[Amount]],2))` | 11 | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ |
| h10 | `=XMATCH("ch*",Data!A2:A6,2)` | 4 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| h11 | `=INDIRECT("Data!B"&3)` | 20 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ |
| h12 | `=SUM(OFFSET(Data!B2,1,0,2,1))` | 25 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| h13 | `=SUBTOTAL(9,Data!B2:B6)` | 50 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ |
| h14 | `=AGGREGATE(14,6,Data!B2:B6,2)` | 10 | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ |
| h15 | `=YEARFRAC(DATE(2026,1,1),DATE(2026,7,1),1)` | 0.4958904109589041 | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| h16 | `=WORKDAY.INTL(DATE(2026,12,24),1,7)` — weekend is Friday and Saturday | 46383 | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| h17 | `=COUNTIFS(Tasks[Due date],">=2026-12-20",Tasks[Due date],"<2026-12-29")` — dates written as text in a criterion | 2 | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| h18 | `="10"+"5"` | 15 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| h19 | `=SUM(Data!A:A,Data!B:B)` — whole columns | 50 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| h20 | `=MAP(Tasks[Price],Tasks[Amount],LAMBDA(p,a,p*a))` | [[20],[12],[7],[10],[0]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| h21 | `=BYROW(Tasks[[Price]:[Amount]],SUM)` — a bare function name as argument | [[12],[7],[8],[7],[3]] | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| h22 | `=ROUND(-1.5,0)&"\|"&INT(-1.5)&"\|"&TRUNC(-1.5)&"\|"&MOD(-7,3)` | "-2\|-2\|-1\|2" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ |
| h23 | `=TEXT(0.256,"0.0%")` | "25.6%" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ |
| h24 | `=TEXT(DATE(2026,12,27),"dddd, d mmmm")` | "Sunday, 27 December" | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ |
| h25 | `="Straße"="STRASSE"` — I expected FALSE; Excel says TRUE | true | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✗ |
| h26 | `=SEARCH("b?r","xxBerlin")` | 3 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ |
| h27 | `=SUMPRODUCT((MONTH(Tasks[Due date])=12)*Tasks[Price])` — an empty date is January 1900 | 23 | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ |
| h28 | `=TEXTJOIN(",",TRUE,SORTBY(Tasks[Name],Tasks[Due date],1))` — the empty date sorts last | "T3,T1,T4,T2,T5" | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✓ | ✗ | ✗ |
| h29 | `=SCAN(0,Data!B2:B4,LAMBDA(a,v,a+v))` | [[10],[30],[35]] | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| h30 | `=IF(Data!B2:B4>7,"big","small")` | [["big"],["big"],["small"]] | ✓ | ✓ | ✗ | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ | ✗ |

## Raw wrong results

What each engine returned instead, grouped by result. `THROW` means the call failed with that message.

**Formulon**

- h01: `THROW Sheet.setFormula this argument must be a reference`

**Formualizer**

- h01: `2`
- t14, h04: `#NAME?`
- x14: `#ERROR!`
- x15: `#REF!`
- h03: `[[#NAME?,null],[null,null],[null,null]]`
- h21: `[[#NAME?],[null],[null],[null],[null]]`

**Univer**

- t05, t17: `0`
- t02, t03, t04, t13, t16, t18, x16, x17: `#NAME?`
- t07: `#REF!`
- t11, x05, x06, x12: `#VALUE!`
- h30: `[[#VALUE!],[null],[null]]`

**RnC parser**

- h01: `2`
- m16: `5`
- b17: `5.551115123125783e-17`
- e08: `null`
- n03, x18: `#NAME?`
- x01, x15, h06: `THROW `
- h03: `[[#VALUE!,null],[null,null],[null,null]]`
- h21: `[[#VALUE!],[null],[null],[null],[null]]`

**calcforge**

- d09, t14, x01: `1`
- h01: `2`
- b17: `5.551115123125783e-17`
- b18: `false`
- d10, h04, h09, h14, h15, h16: `#NAME?`
- m18: `[[#NAME?],[null],[null]]`
- t04, x05, x16: `#REF!`
- h03: `[[#NAME?,null],[null,null],[null,null]]`
- h21: `[[#NAME?],[null],[null],[null],[null]]`
- h27: `#NUM!`

**bilig**

- e13, h17, h27: `0`
- h01: `2`
- b09: `true`
- b17: `5.551115123125783e-17`
- m02, t05, t06, t17, x01, x07, h06, h14: `#VALUE!`
- t14, n03: `#NAME?`
- t15, x02: `#REF!`
- h07: `[["Apple"],[null],[null]]`
- h21: `[[#NAME?],[#NAME?],[#NAME?],[#NAME?],[#NAME?]]`
- h28: `"T5,T3,T1,T4,T2"`
- h30: `[["big"],[null],[null]]`

**IronCalc**

- l06: `1`
- d13: `61`
- b17: `5.551115123125783e-17`
- d15: `"1900-02-28"`
- t02, t03, t04, t05, t06, t07, t13, t16, t17, t18, x04, x05, x16, x17, x18: `#ERROR!`
- t14, n01, x01, h14: `#NAME?`
- h03: `[[#NAME?,null],[null,null],[null,null]]`
- h08: `#VALUE!`
- h21: `[[#NAME?],[null],[null],[null],[null]]`
- h27: `#NUM!`
- h28: `#N/IMPL!`

**BetterOffice**

- h17: `0`
- m16: `5`
- l11: `10`
- b18, h25: `false`
- m01: `[["apricot"],[null]]`
- m04: `[[5],[null],[null],[null],[null]]`
- m05, m10, h20: `[[20],[null],[null],[null],[null]]`
- m06: `[["Berlin"],[null],[null]]`
- m09: `"=LAMBDA(x,x*2)(4)"`
- m13: `[["a",null,null]]`
- m14, x10: `[[#VALUE!],[null],[null],[null],[null]]`
- m15: `"=SUM(F!A1#)"`
- m17: `[[1,null,null],[null,null,null]]`
- m18, h29: `[[10],[null],[null]]`
- t02, t03: `"=[@Price]*[@Amount]"`
- t04: `"=[@[Due date]]"`
- t05, t06: `"=COUNTIFS(Tasks[Spec],[@Name],Tasks[Status],\"Done\")"`
- t12: `[["T1"],[null],[null]]`
- t13: `"=XLOOKUP([@Spec],Specs[Name],Specs[Priority])"`
- t14, n03, h04, h06: `#NAME?`
- t16: `"=SUMPRODUCT((Tasks[Spec]=[@Name])*Tasks[Price]*Tasks[Amount])"`
- t17: `"=COUNTIFS(Tasks[Spec],[@Name],Tasks[Due date],\"<\"&DATE(2026,12,29))"`
- t18: `"=TEXTJOIN(\", \",TRUE,FILTER(Tasks[Name],(Tasks[Spec]=[@Name])*(Tasks[Status]=\"Open\"),\"\"))"`
- x05: `"=[@[Cost '[EUR']]]"`
- x16: `"=[@[Größe (cm)]]*2"`
- x17: `"=IF([@Status]=\"Done\",[@Price],0)"`
- h03: `[["Berlin",null],[null,null],[null,null]]`
- h07: `[["Apple"],[null],[null]]`
- h10, h26: `#VALUE!`
- h21: `[[12],[null],[null],[null],[null]]`
- h30: `[[#VALUE!],[null],[null]]`

**HyperF. 3.5**

- e13: `0`
- b16: `1`
- e12: `2`
- d04: `46811`
- r13, d06, d07: `#NUM!`
- l16, m08, m11, t14, n03, h04, h05, h06, h08, h10, h11, h14: `#NAME?`
- m02, m03: `#N/A`
- m09, m15, t01, t02, t03, t04, t05, t06, t07, t08, t09, t10, t11, t13, t15, t16, t17, t18, x01, x02, x03, x04, x05, x06, x07, x08, x09, x11, x12, x13, x14, x15, x16, x17, x18, h01, h02, h09, h17, h27, h28: `#ERROR!`
- m10: `[[#NAME?],[null],[null],[null],[null]]`
- m13: `[[#NAME?,null,null]]`
- m18, h29: `[[#NAME?],[null],[null]]`
- t12: `[[#ERROR!],[null],[null]]`
- x10, h20, h21: `[[#ERROR!],[null],[null],[null],[null]]`
- h03: `[[#NAME?,null],[null,null],[null,null]]`
- h22: `"-2\|-1\|-1\|2"`
- h23: `"0.3%"`
- h24: `"2727, 27 1200"`

**ffp**

- l13: `0`
- b16: `1`
- d14: `60`
- d04: `46814`
- b06, b07, b18, e06, h25: `false`
- b17: `5.551115123125783e-17`
- b20: `THROW Function SWITCH is not implemented.`
- e04, e11: `THROW Function COUNTA is not implemented.`
- e08: `null`
- e10: `true`
- e12: `THROW Function COUNTBLANK is not implemented.`
- e14, l14: `#VALUE!`
- r03: `THROW Function NOSUCHFN is not implemented.`
- l01, l02: `THROW Function SUMIFS is not implemented.`
- l03, l04, l05, l06, l07, l08: `THROW Function COUNTIFS is not implemented.`
- l09, l10, l11: `THROW Function XLOOKUP is not implemented.`
- l12, l15: `THROW Function MATCH is not implemented.`
- l16: `THROW Function AVERAGEIFS is not implemented.`
- l17: `THROW Function MAXIFS is not implemented.`
- m01, m02, m03, m07: `THROW Function FILTER is not implemented.`
- m04, m05, m16, h08: `THROW Function SORT is not implemented.`
- m06: `THROW Function UNIQUE is not implemented.`
- m08: `THROW Function LET is not implemented.`
- m09, m10, m11, m18, h29: `THROW Function LAMBDA is not implemented.`
- m12: `THROW Function TEXTJOIN is not implemented.`
- m13: `THROW Function TEXTSPLIT is not implemented.`
- m14: `[[20],[null],[null],[null],[null]]`
- m15, t01, t05, t06, t08, t09, t10, t11, t12, t13, t15, t16, t17, t18, x01, x02, x03, x04, x06, x07, x08, x09, x11, x12, x13, x14, x15, x16, x17, x18, h01, h02, h09, h17, h20, h21, h27, h28: `THROW `
- m17: `THROW Function SEQUENCE is not implemented.`
- t02, t03, t04, x05: `THROW Invalid array length`
- t07, n01: `#NAME?`
- t14: `THROW ReferenceFunctions.ROWS should not reach here.`
- n03: `THROW Function TWICE is not implemented.`
- x10: `[[#NAME?],[null],[null],[null],[null]]`
- h03: `THROW Function GROUPBY is not implemented.`
- h04: `THROW Function REGEXTEST is not implemented.`
- h05: `THROW Function TEXTAFTER is not implemented.`
- h06: `THROW Function S is not implemented.`
- h07: `THROW Function VSTACK is not implemented.`
- h10: `THROW Function XMATCH is not implemented.`
- h11: `THROW Function INDIRECT is not implemented.`
- h12: `THROW Function OFFSET is not implemented.`
- h13: `THROW Function SUBTOTAL is not implemented.`
- h14: `THROW Function AGGREGATE is not implemented.`
- h30: `[["small"],[null],[null]]`
