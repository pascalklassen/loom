# Formula engines for database formulas and Excel-compatible spreadsheets

Researched 2026-12-27 from licence files, source, release lists, vendor docs and the npm registry. Nothing was installed or run.

How to read this file:

- **[doc]** = the project or vendor says so. Not tested here.
- **[src]** = read in source code or type definitions. Source was read on the default branch on 2026-12-27, so it can be ahead of the released version.
- **[measured]** = I counted or computed it (file sizes, commits per author, API methods).
- **[unverified]** = I could not confirm it.
- "Commits" = commits on the default branch between 2026-06-27 and 2026-12-27, per GitHub author.

## 1. Short answer

One engine and one formula language for both uses is realistic on paper, but every candidate has one serious gap:

| Candidate | The gap |
|---|---|
| Univer | .xlsx import and export are a paid module with a watermark after 10 exports a month |
| Formulon | One author, seven months old, 12 GitHub stars |
| Formualizer | One main author, breaking releases every few weeks; known bugs in the table feature a formula column would use; the JS package cannot write a new .xlsx |
| IronCalc | No custom functions, no parse tree, no dependency listing, no incremental recalculation; loses tables on save |
| HyperFormula 3.5.0 | GPLv3, abandoned by its maker, no structured references, no LET or LAMBDA |

## 2. Independent-ish accuracy numbers

GRID (which sells one of the engines) published a benchmark on 2026-11-10: about 102,500 cases from eight open-source test suites, with answers recorded from desktop Excel, plus all raw results. [README](https://github.com/GRID-is/spreadsheet-benchmark), [method](https://github.com/GRID-is/spreadsheet-benchmark/blob/main/METHOD.md), [per-suite table](https://grid.is/benchmark/compatibility)

| Engine | Pooled | Mean of 8 suites | Functions not supported |
|---|---:|---:|---:|
| GRID 19.0.0 | 99.88% | 99.77% | 1 |
| GridCraft 0.18.0 | 95.81% | 93.29% | 1 |
| IronCalc 0.9.1 | 95.22% | 84.32% | 5 |
| Mog 1.0.0 | 91.52% | 84.57% | 5 |
| SpreadJS 19.2.5 | 91.27% | 84.49% | 8 |
| Univer 1.4.0 | 91.20% | 88.65% | 8 |
| Google Sheets | 90.62% | 86.36% | 28 |
| LibreOffice 26.8.2.2 | 87.39% | 79.90% | 23 |
| HyperFormula 3.5.0 | 82.93% | 69.63% | 102 |
| fast-formula-parser 1.0.19 | 46.98% | 57.60% | 195 |

Limits, from the method page:

- IronCalc's own suite is about 71% of the pooled cases, which lifts IronCalc. On the mean of suites it drops from third to eighth. Use the mean column.
- GRID used these suites to fix its own engine, so its score reflects that.
- The cases are edge-case stress tests, not real workbooks.
- **Formualizer and Formulon are not in it.** I found no outside accuracy figure for either. The benchmark accepts new engines (its README explains how to add a runner), so the hands-on work could produce one.

## 3. Serious candidates

### 3.1 Univer (`@univerjs/engine-formula`)

**Licence**
- The repository and the `@univerjs/*` packages are Apache-2.0. [LICENSE](https://github.com/dream-num/univer/blob/dev/LICENSE), [npm](https://www.npmjs.com/package/@univerjs/engine-formula)
- `@univerjs-pro/*` packages carry "Univer Office SDK Licensing". [npm](https://www.npmjs.com/package/@univerjs-pro/exchange-client)
- Open source [doc]: formulas, defined names, filters, sorting, validation, conditional formatting, comments, headless use. [README](https://github.com/dream-num/univer/blob/dev/README.md) Tables: `@univerjs/sheets-table` is Apache-2.0. [npm](https://www.npmjs.com/package/@univerjs/sheets-table)
- Paid [doc]: charts, pivot tables, collaboration, Office file import and export, AI SDK. [compare page FAQ](https://univer.ai/compare/)
- .xlsx free tier [doc]: 10 watermark-free exports a month; "complete files exported afterward carry watermarks". Imports are not counted. "Commercial production deployments require a valid Business, Enterprise, or dedicated local license." [licence page](https://docs.univer.ai/server/license)
- `@univerjs-pro/exchange-node` converts files locally in Node through native binaries (Linux, Windows x64, macOS). Windows on ARM is not listed. [docs](https://docs.univer.ai/server/import-export/node)
- **Conflict:** the comparison table on univer.ai marks XLSX import/export just "Supported"; only the FAQ on the same page says it is commercial. The README says snapshots are "separate from XLSX import and export, which uses the separately distributed file-conversion capabilities".

**Upkeep**
- 1.7.0 on 2026-12-23; stable releases every one to three weeks. [releases](https://github.com/dream-num/univer/releases) 169 npm versions in 12 months, pre-releases included [measured].
- Maker: DreamNum Co., Ltd. Three people do most of the work: 343, 261 and 245 commits; the fourth has 29 [measured].
- Semantic versioning since 1.0, with deprecation notices. The same policy says a package export "does not by itself establish a stable contract". [API stability](https://github.com/dream-num/univer/blob/dev/docs/API_STABILITY.md)

**Excel coverage**
- About 526 functions registered [measured from the function maps]. [source](https://github.com/dream-num/univer/tree/dev/packages/engine-formula/src/functions)
- LET, LAMBDA, MAP, REDUCE, SCAN, BYROW, BYCOL, MAKEARRAY, GROUPBY, PIVOTBY exist as functions [src]. [logical functions](https://github.com/dream-num/univer/tree/dev/packages/engine-formula/src/functions/logical)
- Structured references [src]: `Table[Col]`, `Table[[A]:[B]]`, `#All`, `#Data`, `#Headers`, `#Totals`, `[[#This Row],[Col]]`. [table-reference-object.ts](https://github.com/dream-num/univer/blob/dev/packages/engine-formula/src/engine/reference-object/table-reference-object.ts) The short form `[@Col]` is not in that list. **[unverified]** whether it works; test it.
- 3D and cross-workbook references [doc]. [formula docs](https://docs.univer.ai/guides/sheets/features/core/formula)
- Iterative calculation: settings `iterativeCalculation` and `maxIterations` are handled in the engine [src]. [calculate-formula.service.ts](https://github.com/dream-num/univer/blob/dev/packages/engine-formula/src/services/calculate-formula.service.ts)
- Both date systems, 1900 and 1904 [src]. [date.ts](https://github.com/dream-num/univer/blob/dev/packages/engine-formula/src/basics/date.ts) Errors include `#SPILL!` and `#CALC!`; cycles show `#CYCLE!` [src]. [error-type.ts](https://github.com/dream-num/univer/blob/dev/packages/engine-formula/src/basics/error-type.ts)
- German: descriptions are translated, the keys stay English (`ABS`, `ACOS`) [src]. [de-DE](https://github.com/dream-num/univer/blob/dev/packages/engine-formula/src/locale/function-list/math/de-DE.ts) I found no way to type `WENN` or `;`. **[unverified]** that none exists.

**Without a grid**
- Headless in Node (>= 18.17) or a browser, but it is a set of plugins (core, engine-render, engine-formula, docs, sheets, sheets-formula, sheets-numfmt), and it calculates over a workbook. [headless docs](https://docs.univer.ai/guides/sheets/getting-started/node)
- Expression tree: `getFormulaExpressTree`. Dependencies: `getCellDependencyTree`, `getRangeDependents`, `getAllDependencyTrees`. All on the public facade [src]. [f-formula.ts](https://github.com/dream-num/univer/blob/dev/packages/engine-formula/src/facade/f-formula.ts)
- `AstTreeBuilder`, `Lexer`, `Interpreter` are exported [src] ([index.ts](https://github.com/dream-num/univer/blob/dev/packages/engine-formula/src/index.ts)), but by the policy above that does not make them stable.
- Custom functions, with factories. [package README](https://www.npmjs.com/package/@univerjs/engine-formula)
- No documented callback that resolves a name or reference to outside data; rows must be written into a sheet, or fetched by a custom function.
- Recalculation is asynchronous: `await onCalculationResultApplied()`. [formula docs](https://docs.univer.ai/guides/sheets/features/core/formula)

**Size and types**: TypeScript. engine-formula UMD file 1.62 MB, 346 kB gzipped; core UMD 526 kB, 165 kB gzipped [measured]. React 16.9 to 19 [doc, peer dependencies](https://www.npmjs.com/package/@univerjs/ui).

### 3.2 Formulon (`@libraz/formulon`)

New; not on the list you gave me.

**Licence**: Apache-2.0, no key. [LICENSE](https://github.com/libraz/formulon/blob/main/LICENSE)

**Upkeep**
- 0.21.0 on 2026-12-15; first published 2026-05-11; 25 versions. [npm](https://www.npmjs.com/package/@libraz/formulon)
- One person: 2,869 commits, no other author [measured]. The docs site footer says "a personal project by libraz". 12 GitHub stars.
- "Until 1.0 a minor release may break the API". [README](https://github.com/libraz/formulon#readme) 0.21 has a section of breaking changes. [changelog](https://github.com/libraz/formulon/blob/main/CHANGELOG.md)

**Excel coverage**
- 527 names recognised, 512 calculated; the rest need cloud services and return a fixed error [doc]. [coverage](https://formulon.libraz.net/compatibility/formula-coverage)
- Dynamic arrays, LET, LAMBDA [doc, same page].
- Tables can be created from JavaScript, with calculated columns such as `=[@Qty]*10` [src: `addTable`, type definitions]. [package](https://www.npmjs.com/package/@libraz/formulon)
- Defined names, iterative calculation and the 1904 flag [src: `setDefinedName`, `updateIterative`, `getDate1904`]. 3D references: **[unverified]**.
- 1900 leap-year bug reproduced, including serial 60 [doc]. [dates](https://formulon.libraz.net/compatibility/edge-cases/dates)
- German: `localizeFormula` and `canonicalizeFormula` turn stored English formulas into German names and separators and back [doc, src]. German uses `,` for decimals and `;` between arguments. The macOS German profile was measured against Excel; the Windows German one is an estimate. [locale profiles](https://formulon.libraz.net/compatibility/locale-profiles)
- Known differences from Excel are listed one by one. [differences](https://formulon.libraz.net/compatibility/edge-cases/differences), [divergence.yaml](https://github.com/libraz/formulon/blob/main/tests/divergence.yaml)
- Its accuracy claims rest on its own recordings from Excel. No outside check found.

**Without a grid**
- Custom functions, synchronous, async or streaming: `addHostFunction` [src].
- `getPrecedents` and `getDependents` per cell [src].
- Dirty tracking: `recalc()` against `recalcFull()`, `hasDirtyCells()`, `recalcViewport()` [src].
- **No parse tree in the JS API** [measured: none in the type definitions]. No name or reference resolver.

**Runs in**: browsers and Node 22+, ES modules only, TypeScript 5.7+ types [doc]. WASM 5.58 MB, 2.37 MB gzipped [measured].

**.xlsx**: reads and writes built in, also .xlsb; keeps macros without running them [doc]. A save that would lose something fails instead of writing [doc]. [file formats](https://formulon.libraz.net/compatibility/file-format-support)

**Grid**: `@libraz/formulon-cell`, Apache-2.0, for plain JS, React and Vue; 1 GitHub star. [repo](https://github.com/libraz/formulon-cell)

### 3.3 Formualizer (`formualizer`)

**Licence**: MIT or Apache-2.0, no key. [npm](https://www.npmjs.com/package/formualizer)

**Upkeep**
- 0.18.0 on 2026-12-17; a minor release about every week or two. [releases](https://github.com/PSU3D0/formualizer/releases)
- One main author with 1,606 commits; the next has 56 [measured]. 234 stars.
- "Formualizer is moving quickly. Treat upgrades as engineering changes". [stability page](https://www.formualizer.dev/docs/introduction/versioning-and-stability) 0.13, 0.15, 0.16 and 0.17 each have a "Breaking changes" section. [changelog](https://github.com/PSU3D0/formualizer/blob/main/CHANGELOG.md)

**Excel coverage**
- "400+ functions" in the README, "320+" in the npm description. **Conflict inside the project.** 449 function reference pages, index pages included [measured].
- Dynamic arrays, `A1#`, LET, LAMBDA, iterative calculation with Excel's defaults [doc]. [spills](https://www.formualizer.dev/docs/core-concepts/spill-behavior), [iteration](https://www.formualizer.dev/docs/guides/iterative-calculation)
- **Tables made through the API have documented bugs** [doc]: "Calculated-column and totals formulas that refer to their own table can be reported as circular references"; `Table1[[#This Row],[Qty]]` is not resolved, `[@Qty]` is; row-plus-column selectors are not implemented. [names and tables](https://www.formualizer.dev/docs/core-concepts/named-ranges-and-tables) A formula column in a database is a calculated column that refers to its own table.
- No localisation: one fixed locale; `"1.234,56"` gives `#VALUE!` by design [doc]. [compatibility](https://github.com/PSU3D0/formualizer/blob/main/docs/compatibility.md) Formula dialects are only Excel and OpenFormula [src].
- Open issue: `"Strasse"="Straße"` is FALSE, unlike Excel. [#722](https://github.com/PSU3D0/formualizer/issues/722)

**Without a grid**
- `parse()` returns a syntax tree with references; `precedents`, `dependents`, `trace`; `registerFunction`; incremental recalculation with changed cells reported (`evaluateAllWithDelta`) [doc]. [npm README](https://www.npmjs.com/package/formualizer)
- Custom resolvers exist only in the Rust crate `formualizer-eval` [doc]. [README, architecture](https://github.com/PSU3D0/formualizer#architecture)
- Missing from the JS API [measured, type definitions of 0.18.0]: defining a name (only `getNamedRanges`; the JSON loader's source has name fields), inserting or deleting rows, renaming or deleting sheets.

**Runs in**
- WASM 15.19 MB, 4.72 MB gzipped [measured]. By far the largest here.
- **Conflict on Node 24:** the package README says "Node 26 supports this bundler build's WASM module imports; older Node versions need a WASM-aware bundler/loader". Node's own docs say WASM modules need no flag since [v24.5.0](https://nodejs.org/docs/latest-v24.x/api/esm.html#wasm-modules). Test it.

**.xlsx**: reads built in. Writing from JS covers changed values and recalculated results in an existing file; formula edits there are "not available yet" and refused [src, `applyPreservingEdits`]. "Native reading … does not enable XLSX writing" [doc]. A new workbook needs another library.

**Error in its README:** it says HyperFormula is AGPL-3.0. That is wrong for every version since 1.0 (see 3.5).

### 3.4 IronCalc (`@ironcalc/wasm`, `@ironcalc/wasm-xlsx`, `@ironcalc/workbook`)

**Licence**: MIT or Apache-2.0, no key. [README](https://github.com/ironcalc/IronCalc#license)

**Upkeep**
- 0.9.1 on 2026-10-21; releases in bursts (January, July, October 2026). [releases](https://github.com/ironcalc/IronCalc/releases)
- Two main developers, 348 and 291 commits; the third has 55 [measured]. 4,349 stars. IronCalc GmbH, funded by NLnet and Horizon Europe. [site](https://www.ironcalc.com/)
- **Conflict on maturity:** the README says "This is the very stages of the project"; the docs say it "is ready for use". [docs](https://github.com/ironcalc/IronCalc/blob/main/docs/docs.ironcalc.com/src/features/unsupported-features.md) 1.0 waits for collaboration and charts. [roadmap](https://www.ironcalc.com/roadmap.html)

**Excel coverage**
- About 500 functions; 498 in the source list [measured]. [functions/mod.rs](https://github.com/ironcalc/IronCalc/blob/main/base/src/functions/mod.rs)
- Dynamic arrays, LET, LAMBDA, named functions [doc]. [named functions](https://github.com/ironcalc/IronCalc/blob/main/docs/docs.ironcalc.com/src/features/named-functions.md)
- **Tables:** reads them from .xlsx and calculates `=SUM(Sales[Amount])`, "but it cannot create or show them, and it does not keep them when you save as `.xlsx`. The formulas are saved as plain ranges" [doc]. [unsupported features](https://github.com/ironcalc/IronCalc/blob/main/docs/docs.ironcalc.com/src/features/unsupported-features.md)
- No iterative calculation: "IronCalc doesn't support any of those at the moment" [doc]. [error types](https://github.com/ironcalc/IronCalc/blob/main/docs/docs.ironcalc.com/src/features/error-types.md)
- Three date systems, including Excel 1900 and 1904; new files use its own [doc]. [serial numbers](https://github.com/ironcalc/IronCalc/blob/main/docs/docs.ironcalc.com/src/features/serial-numbers.md)
- German function names and locale separators [doc]. [languages](https://github.com/ironcalc/IronCalc/blob/main/docs/docs.ironcalc.com/src/features/languages.md), [settings](https://github.com/ironcalc/IronCalc/blob/main/docs/docs.ironcalc.com/src/features/settings.md)

**Without a grid**
- No custom functions: open request since May 2025. [#342](https://github.com/ironcalc/IronCalc/issues/342)
- No parse tree and no dependency listing in the WASM API; only `getTokens` [measured, type definitions of 0.9.1].
- No incremental recalculation: `evaluate()` "Evaluates every formula in the workbook" [src]. [evaluation.rs](https://github.com/ironcalc/IronCalc/blob/main/base/src/evaluation.rs)

**Runs in**: browsers and Node; native Node build too. WASM 2.09 MB (725 kB gzipped); with .xlsx 2.55 MB (920 kB) [measured]. The smallest of the WASM engines.

**.xlsx**: `fromXlsx` and `toXlsx` in `@ironcalc/wasm-xlsx`. [npm](https://www.npmjs.com/package/@ironcalc/wasm-xlsx)

**Grid**: `@ironcalc/workbook`, React 18 or 19, same licence. [npm](https://www.npmjs.com/package/@ironcalc/workbook)

### 3.5 HyperFormula

**Which versions have which licence**
- 0.x: AGPLv3, plus a free non-commercial licence. 1.0.0 to 3.5.0: GPLv3, or a bought licence. [migration to 1.0](https://hyperformula.handsontable.com/docs/guide/migration-from-0.6-to-1.0.html)
- 3.5.0 (2026-10-09) is the last GPLv3 version. I checked the packages of 3.0.1, 3.1.0, 3.2.0, 3.3.0, 3.4.0 and 3.5.0: all say `GPL-3.0-only` and carry the dual-licence text. [3.5.0 LICENSE](https://cdn.jsdelivr.net/npm/hyperformula@3.5.0/LICENSE.txt)
- 4.0.0 (2026-12-02): proprietary only. [4.0.0 LICENSE](https://cdn.jsdelivr.net/npm/hyperformula@4.0.0/LICENSE.txt), [changelog](https://github.com/handsontable/hyperformula/blob/master/CHANGELOG.md)
- In 4.0.0 the `gpl-v3` key is invalid: functions return `#LIC!` and gated methods throw.
- "All branches are licensed under the proprietary license … GPLv3 applies only to the tagged releases 3.5.0 and earlier." Those "will not receive any further updates or fixes". The maker's reason: hosted products could use it under GPLv3 without paying. [announcement, issue 1888](https://github.com/handsontable/hyperformula/issues/1888)
- The announcement mentions planned free licences for "selected non-profit projects", and time-limited trials.

**What GPLv3 on 3.5.0 would mean here** (my reading of the licence and the FSF's FAQ, not legal advice)
- Running it yourself puts no conditions on you. [GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html#NoDistributionRequirements)
- Giving others a copy of the app, such as an Electron installer, is conveying. The FSF's answer for a GPL library is that "the work as a whole must be licensed under the GPL". [GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html#IfLibraryIsGPL)
- Your own code could stay under a GPL-compatible licence such as MIT or Apache-2.0; the packaged app would be GPLv3. [GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html#LinkingWithGPL) No part of the app could be proprietary or GPL-incompatible.
- Public source is not enough on its own: it needs a licence. **The app's repository has no licence file and no licence field in its package.json today** [measured, local check].
- JavaScript sent to a browser counts as a copy. [GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html#UnreleasedMods)
- Security and correctness fixes would be yours alone, and fixes in 4.x cannot be copied over.

**Upkeep**: Handsoncode; three main developers (73, 30, 28 commits); five releases in 12 months [measured]. All of it now goes into the proprietary version.

**Excel coverage in 3.5.0**
- "350 out of 515 Excel functions" as of 3.1.0 [doc]. [compatibility](https://github.com/handsontable/hyperformula/blob/3.5.0/docs/guide/compatibility-with-microsoft-excel.md) The README's "over 400" counts functions Excel does not have.
- Not offered: structured references, dynamic arrays, 3D references, async functions [doc]. [known limitations](https://github.com/handsontable/hyperformula/blob/3.5.0/docs/guide/known-limitations.md) The 4.x page still lists them.
- **Conflict:** that page says no dynamic or constant arrays, while the docs also describe `{1,2,3}` and spilling SORT, FILTER and UNIQUE. [arrays](https://github.com/handsontable/hyperformula/blob/3.5.0/docs/guide/arrays.md) In practice the size is fixed when the formula is read; `=SEQUENCE(A1)` gives `#VALUE!`.
- LET, LAMBDA, MAP, REDUCE, SORTBY, INDIRECT and AVERAGEIFS are not in the 3.5.0 function list [measured]. [enGB.ts](https://github.com/handsontable/hyperformula/blob/3.5.0/src/i18n/languages/enGB.ts)
- Circular formulas give `#CYCLE!`; no iterative calculation found.
- 1900 bug can be switched on; German names and separators are configurable [doc]. [i18n](https://github.com/handsontable/hyperformula/blob/3.5.0/docs/guide/i18n-features.md)

**Without a grid**: the best documented here. Named expressions, custom functions, `calculateFormula`, `getCellPrecedents`, `getNamedExpressionsFromFormula`, incremental. No public parse tree [src]. TypeScript; 989 kB, 210 kB gzipped with dependencies [measured]. No .xlsx. [file import](https://github.com/handsontable/hyperformula/blob/3.5.0/docs/guide/file-import.md)

## 4. Worth watching

| Engine | State | Why not now |
|---|---|---|
| **GridCraft** ([repo](https://github.com/storytold/gridcraft)) | Apache-2.0, Rust, 8,406 stars in under three months, several busy authors, 0.20.0 on 2026-11-29. Second in the benchmark. Tables, LET, LAMBDA, incremental, full .xlsx [doc] | An app, not a library: no official npm package or crate. `gridcraft-wasm` is [unofficial](https://www.npmjs.com/package/gridcraft-wasm). Its README documents formula input in English and Spanish only |
| **BetterOffice** ([repo](https://github.com/openooxml/betteroffice)) | Apache-2.0, since July 2026, one main author (2,614 commits). Reads, calculates and saves .xlsx; React editor | An editor. No custom functions, dependency listing or parse tree in the npm types [measured] |
| **OpenCalc** ([repo](https://github.com/CasualOffice/opencalc)) | Apache-2.0, 494 functions, custom functions [doc] | Says "Alpha"; npm version 0.0.1 |
| **GridSheet** ([repo](https://github.com/walkframe/gridsheet)) | Apache-2.0, TypeScript, headless `@gridsheet/engine`, async functions, React grid, own .xlsx package | One author; [.xlsx package](https://github.com/walkframe/gridsheet/tree/master/packages/xlsx) has no number formats or merged cells |
| **bilig** ([repo](https://github.com/proompteng/bilig)) | MIT, TypeScript | One author; README says it is not "a claim of full Excel compatibility"; last npm release of `@bilig/headless` 2026-06-29 |
| **Mog** ([npm](https://www.npmjs.com/package/@mog-sdk/sdk)) | Apache-2.0 on npm, Rust and WASM | The [GitHub repository](https://github.com/fundamental-research-labs/mog) returns 404 today; npm stopped at 0.10.7 (2026-08-21) |
| **GridPath** ([repo](https://github.com/pixelsmasher13/gridpath)) | Apache-2.0 web package | Built on a copy of IronCalc |

## 5. Ruled out

| Engine | Reason |
|---|---|
| **GRID** `@grid-is/spreadsheet-engine` | Best accuracy, reads and writes .xlsx. The npm licence is for evaluation or personal non-commercial use, forbids redistribution and production use, requires a "Powered by GRID" notice, sends a start-up ping, and can be ended at any time. [licence](https://cdn.jsdelivr.net/npm/@grid-is/spreadsheet-engine@19.3.0/LICENCE.md) Commercial price not published |
| **SheetXL** `@sheetxl/sdk` | Commercial; free only for evaluation and non-commercial use. [licence](https://cdn.jsdelivr.net/npm/@sheetxl/sdk@1.0.8/LICENSE.md) Only the function library `@sheetxl/formulas` is MIT |
| **SpreadJS** | Commercial: $999 per developer plus deployment licences. [pricing](https://developer.mescius.com/spreadjs/pricing) |
| **Handsontable** | A grid, not an engine. Free only for personal or evaluation use. [licence](https://cdn.jsdelivr.net/npm/handsontable@19.0.0/LICENSE.txt) Formulas come from HyperFormula |
| **Syncfusion** | Commercial; free licence only under $1M revenue and five developers. [licence](https://cdn.jsdelivr.net/npm/@syncfusion/ej2-spreadsheet@36.1.30/license) |
| **Jspreadsheet Pro and Formula Pro** | "This software requires a license." [licence](https://cdn.jsdelivr.net/npm/@jspreadsheet/formula-pro@7.1.1/LICENSE.md) Capable: 525 functions, LAMBDA, tables [doc] |
| **Jspreadsheet CE, `@jspreadsheet/formula`** | MIT by the file header (the npm package has no licence field). The basic parser runs `new Function`, has no names and no date operations. [comparison](https://github.com/jspreadsheet/formula#readme) Last release 2023-05 |
| **FortuneSheet** | MIT, but it calculates with a copy of an old Handsontable parser. [README](https://github.com/ruilisi/fortune-sheet#readme) No commits in the last six months [measured]; last release 2025-11-06 |
| **fast-formula-parser** | MIT. Nothing with `[` or `]` works. [README](https://github.com/LesterLyu/fast-formula-parser#readme) Last release 2020; README tells users to move to SheetXL |
| **@formulajs/formulajs** | MIT and maintained (4.6.1, 2026-07-28), but only functions: no parser, no references, no recalculation. [README](https://github.com/formulajs/formulajs#readme) |
| **xlsx-calc** | MIT per npm. Recalculates a SheetJS workbook in place. [README](https://github.com/fabiooshiro/xlsx-calc#readme) Last release 2024-08 |
| **LibreOffice as WASM** | An office suite, not a library. `@matbee/libreoffice-converter` (MPL-2.0) unpacks to 254 MB. [npm](https://www.npmjs.com/package/@matbee/libreoffice-converter) ZetaOffice offers the whole suite in the browser. [site](https://zetaoffice.net/) |
| **Quadratic** | Not reusable: its licence bans distribution. [licence, last public copy](https://github.com/AyushAgrawal-A2/quadratic/blob/main/LICENSE) The public repository now returns 404, though [its docs](https://docs.quadratichq.com/self-hosting/getting-started) still point to a "source-available GitHub repo" |
| **truecalc** | Function engine is MIT and targets Google Sheets; its workbook package moved to Elastic License 2.0. [README](https://github.com/truecalc/core#readme) |

## 6. Around the engine

### Grids that work with React 19

| Grid | Licence | State |
|---|---|---|
| Univer Sheets | Apache-2.0 | React 16.9 to 19; brings its own engine |
| `@ironcalc/workbook` | MIT or Apache-2.0 | React 18, 19; IronCalc only |
| `@libraz/formulon-cell` | Apache-2.0 | Formulon only; one author |
| RevoGrid ([npm](https://www.npmjs.com/package/@revolist/react-datagrid)) | MIT | 4.35.0, 2026-12-15. Range selection and paste are free; Excel import and export are Pro [doc] |
| react-data-grid ([npm](https://www.npmjs.com/package/react-data-grid)) | MIT | React 19.2 only; still 7.0.0-beta.64 |
| Glide Data Grid ([npm](https://www.npmjs.com/package/@glideapps/glide-data-grid)) | MIT | Stable 6.0.3 (2024-02) allows React up to 18; React 19 only in alpha 6.0.4 (2025-10) |
| AG Grid Community ([npm](https://www.npmjs.com/package/ag-grid-react)) | MIT | React 17 to 19. [Range selection](https://www.ag-grid.com/react-data-grid/cell-selection/), [clipboard](https://www.ag-grid.com/react-data-grid/clipboard/) and [formulas](https://www.ag-grid.com/react-data-grid/formulas/) are paid |

### .xlsx libraries

| Library | Licence | State |
|---|---|---|
| SheetJS CE | Apache-2.0 | 0.20.3 (2024-07), from its [own server](https://docs.sheetjs.com/docs/getting-started/installation/nodejs) only. **The npm `xlsx` package is stuck at 0.18.5 with two high-severity advisories** ([prototype pollution](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6), [ReDoS](https://github.com/advisories/GHSA-5pgg-2g8v-p4x9)). Styling and calculation are [Pro](https://docs.sheetjs.com/docs/) |
| ExcelJS | MIT | Last stable release 2023-10. A request for clarity on maintenance has been open since 2026-12-24. [#3132](https://github.com/exceljs/exceljs/issues/3132) |
| `@protobi/exceljs` | MIT | Maintained copy; last release 2026-05-07. [npm](https://www.npmjs.com/package/@protobi/exceljs) |
| hucre | MIT | 1.4.0, 2026-12-02; since March 2026; TypeScript, no dependencies; styles, tables, round trip [doc]. No calculation. [repo](https://github.com/productdevbook/hucre) |
| `@borgar/xlsx-convert` | MIT | Reads .xlsx to JSON; 5.15.2, 2026-12-15. Used by the GRID benchmark. [npm](https://www.npmjs.com/package/@borgar/xlsx-convert) |

`@borgar/fx` (MIT, 5.1.7, 2026-12-11) parses Excel formulas into a documented syntax tree in plain TypeScript. [repo](https://github.com/borgar/fx) It could supply the parse tree that Formulon and IronCalc do not expose. Sponsored by GRID.

### Does the engine force these choices?

| Engine | Grid | .xlsx |
|---|---|---|
| Univer | No, but the engine and grid share one data model | Yes: pay, or write your own mapping with a library above |
| Formulon | No | No, built in |
| IronCalc | No | No, built in, but tables are lost |
| Formualizer | No | Partly: another library for new files |
| HyperFormula 3.5.0 | No | No; always another library |

## 7. For the database formula column

- **No candidate offers a JavaScript callback that resolves a name or property to your own data.** Each calculates over its own sheets. Rows would be copied into a table, or read through custom functions.
- `[@Price]` for "this row" needs tables that can be made from code. Formulon has that. Formualizer has it with the bug in 3.3. Univer has tables, with the short form unverified. IronCalc and HyperFormula do not.
- Properties of linked rows need either a lookup over a second table or a custom function. IronCalc has no custom functions.
- My inference: storing formulas as English Excel text keeps a later engine change possible. Every engine here reads that text.

## 8. Not verified

- Univer: `[@Column]`; typing localised function names; whether engine-formula runs without the sheets plugins.
- Formualizer: loading in Node 24 and in Electron; whether names given through its JSON loader work from JavaScript.
- Accuracy of Formualizer and Formulon by anyone but their authors.
- Speed of any engine. All speed claims seen are the makers' own.
- Commercial prices for HyperFormula, GRID and Univer.
- Function counts are the projects' own unless marked [measured]; they count aliases differently.
