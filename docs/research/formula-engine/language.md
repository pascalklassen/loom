# One formula language for databases and spreadsheets?

Research date: 2026-12-27. Scope: language design and prior art. Engines are covered in the other files.

**How to read the marks**

- No mark: I read the source text itself (docs page, source file or post).
- **[S]**: I only saw it through a summarising fetch or a search result, not the raw text.
- **[I]**: my own inference or judgement.
- **[U]**: could not verify.

Nothing here was run in Excel. Where I ran something (a parser and a headless engine, in a temp folder), it says so.

---

## 0. Answer

**One language with one meaning for both: no. One family (same look, same function names, two sets of rules): yes.**

- I found no product that runs one formula language over both a linked, typed database and an Excel-compatible grid. The vendors that own both ship two languages: Lark (Sheets and Base), Microsoft (Excel, then DAX, SharePoint/Lists and Power Fx), Google (Sheets and AppSheet).
- The products that do share one language (Excel tables, Google Sheets tables, Smartsheet) have tables without real links between rows.
- The clash is in meaning, not in spelling. Empty equals zero, dates are numbers, results spill and lists have no home. Those are right for Excel compatibility and wrong for a typed column.
- The strongest evidence for sharing is new. Excel itself is moving towards records and lists: `=[@Company].Price` is documented Excel, and since September and December 2026 the Beta Channel has lists in a cell and table rows as entities. **This partly overturns the brief's premise that a list in one cell has no equal in Excel** (section 3.6).

---

## 1. Products with databases

### 1.1 Overview

| Product | Look | Names a column as | Reads linked rows | Engine, where open |
|---|---|---|---|---|
| Notion | JavaScript-like: `==`, `&&`, `? :`, `.map()` | `prop("Name")` | `prop("Tasks").filter(current.prop("Status") !== "Done")` | closed |
| Airtable | Excel functions, `&`, `=` | `{Name}` | not in a formula; needs a Lookup or Rollup field | closed |
| Coda | Excel functions plus dot chains | bare name or `[Name]`, `thisRow.` | `Orders.Filter(Product=X).[Total Cost].Sum()` | closed |
| Grist | Python plus Excel-named functions | `$Name` | `$Ref.Name`, `SUM($RefList.Balance)`, `Table.lookupRecords(Ref=$id)` | own, Python |
| Baserow | SQL-like functions | `field('Name')` | `sum(lookup('Tasks','Hours'))` | ANTLR grammar, typed tree, compiles to SQL |
| NocoDB | Airtable-like | `{Name}` | `{Tasks}.{Hours}.SUM()` since Nov 2026 | fork of the jsep parser, compiles to SQL |
| Teable | Airtable-like | `{Name}` | through Lookup and Rollup fields **[S]** | ANTLR grammar derived from Baserow's |
| SeaTable | Airtable-like | `{Name}` | `{Link.Column}`, `rollup("Link","Col","sum",cond)` | not open |
| Lark Base | Excel functions, dots, `!=` | `[Name]` | `[Link].[Field]`, `[Table].FILTER(CurrentValue.[X]=…)` | closed |
| Obsidian Bases | JavaScript-like | `price` or `note["price"]` | `tasks.map(value.asFile().properties.hours).reduce(acc + value, 0)` | closed |
| Smartsheet | Excel | `[Name]@row` | cross-sheet ranges `{Range}`; no links | closed |
| AppSheet (added) | Excel functions | `[Name]` | `[Ref].[Col]`, `[Related Orders][Order Date]` | closed |
| SmartSuite (added) | Excel functions | `[Name]` | `SUM([Contracts].[Annual Contract Value])` | closed |

**The pattern worth noticing [I]:** Lark, SmartSuite, AppSheet, SeaTable, NocoDB and Excel's own data types have all arrived at "link, dot, field": `[Link].[Field]`. For a link to many, the result is a list that you wrap in `SUM` or similar.

### 1.2 Notion (formulas 2.0)

- `prop("X")`, with `==`, `&&`, `||`, ternary, and both `length(x)` and `x.length()` styles **[S]** ([syntax](https://www.notion.com/help/formula-syntax)). Not close to Excel beyond names like `if` and `round` **[I]**.
- **What is stored: the ID.** "`prop("Name")` looks up a property by its current name. The saved formula refers to its ID, so a later rename does not break that reference." If a reference can't be shown by name, the API returns `{{notion:block_property:...}}` ([API reference](https://developers.notion.com/reference/property-object)).
- Relations are lists of pages. Through the API, relation traversal loads "up to two hops deep and up to 10 data sources" (same page). Incoming links are read through the two-way relation property, which the same page mentions.
- Result kind: inferred and type-checked in the editor. Formulas can return pages, dates, people and lists **[S]** ([what changed](https://www.notion.com/help/guides/new-formulas-whats-changed)).
- Cost of adding types late: on the move to 2.0, old formulas over rollups, people, files and multi-selects were rewritten to convert to text, so their output stayed the same **[S]** (same page).
- Empty: `empty()` is true for `0`, `""` and `[]` **[S]** (syntax page), so it can't tell zero from missing. Using `""` as a stand-in for "nothing" makes the type ambiguous **[S]** ([common errors](https://www.notion.com/help/common-formula-errors)).
- Chains of formulas and rollups are limited to 15 layers **[S]** (same page). A formula that references itself is rejected; the only source I found is third-party **[S]** ([error list](https://thomasjfrank.com/formulas/fixing-notion-formula-errors/)).
- When `today()` refreshes: **[U]**, no first-party statement found.

### 1.3 Airtable

- Curly braces around names. On rename: "Airtable will automatically update your formula to reflect the new field name" ([tips](https://support.airtable.com/docs/formula-writing-tips-for-beginners)).
- **Stored by ID**: the API returns the formula with fields as `{fldXXXXXXXXXXXXXX}`, plus `referencedFieldIds` and a computed `result` type **[S]** ([field model](https://airtable.com/developers/web/api/field-model#formula)).
- "Airtable formulas cannot reference values present in the cell or cells of other records in the same table, another table, or another base" ([overview](https://support.airtable.com/docs/formulas-vs-other-computed-fields)). Linked data needs an extra Lookup or Rollup column.
- Empty: a number field holding 0 and an empty one both count as `BLANK()`. The help page suggests turning the number into text to tell them apart **[S]** ([blank values](https://support.airtable.com/docs/identifying-blank-values)).
- Errors: `#ERROR`, `NaN`, infinity and circular reference. A formula on an empty date can show an error, and the advice is to wrap it in `IF` ([errors](https://support.airtable.com/docs/common-formula-errors-and-how-to-fix-them)).
- `NOW()` updates roughly every 15 minutes while the base is open; when closed, about hourly and only if the base has time-dependent automations or syncs **[S]** ([reference](https://support.airtable.com/docs/formula-field-reference)).

### 1.4 Coda

- Stated principle: "Familiar to spreadsheet users first, programmers second", then "make it read like a sentence" ([design article](https://coda.io/@coda/designing-the-coda-formula-language)).
- It deliberately left the grid: "By anchoring Coda to tables rather than location-based grids, the formula language defaults to referencing the names of the objects" (same article). Their other post weighs a hybrid (point at a place, print a name, like Apple's Numbers). It rejects it because "the underlying substrate of a spreadsheet is a geometric grid", so users still fall back on `B2` ([Tables, not spreadsheets](https://coda.io/blog/productivity/tables-not-spreadsheets)).
- Dot chains were added so people don't count brackets inside out (design article).
- The same formula works in a column, a filter and a conditional format (design article). That is sharing one language *across a database product*, not across a grid.
- `Now()` updates each second in an open doc ([Coda vs Notion](https://coda.io/blog/tool-consolidation/coda-vs-notion-formulas)).
- How renames are stored, and how blanks behave in arithmetic: **[U]**. The help centre refuses automated reading.

### 1.5 Grist

- Python with Excel-named functions in capitals. "A single formula applies to a whole column" ([formulas](https://support.getgrist.com/formulas/)).
- Two notations side by side cause documented friction: `=` must be `==`, `<>` must be `!=`, `if` and `IF` are different things ([functions](https://support.getgrist.com/functions/)). Some Excel functions (`CELL`, `ISBLANK`, `CHOOSE`, `COLUMN`) are listed but not implemented.
- Column IDs are readable names: "Unit Price" becomes `$Unit_Price` (formulas page). On rename, Grist finds the mentions and rewrites the formula text ([codebuilder.py](https://github.com/gristlabs/grist-core/blob/main/sandbox/grist/codebuilder.py), `parse_grist_names`).
- Links: `$Class.Instructor.Phone`; a reference list gives a list, `SUM($Registrants.Balance)`. Incoming links: `All_Registrations.lookupRecords(Event=$id)` ([references](https://support.getgrist.com/references-lookups/)).
- Column defaults by type: Numeric `0.0`, Text `''`, Date `None` ([usertypes.py](https://github.com/gristlabs/grist-core/blob/main/sandbox/grist/usertypes.py)). Circular references raise `CircularRefError` ([engine.py](https://github.com/gristlabs/grist-core/blob/main/sandbox/grist/engine.py)).
- `NOW()` and `TODAY()` re-evaluate "about once an hour while the document is open, and on reload" (functions page).
- Dates are Python dates; `DATE_TO_XL` and `XL_TO_DATE` convert at the edge (functions page).

### 1.6 Baserow

- `field('name')`; text formula is stored and rewritten on rename. Deleting a field breaks the formula, and creating a new field with the old name repairs it ([technical guide](https://github.com/baserow/baserow/blob/develop/docs/technical/formula-technical-guide.md)).
- A real type checker: every formula has a stored type; bad ones get an "invalid" type with an error. No self or circular references (same guide).
- Its AI-facing docs list what people get wrong, led by borrowed syntax: "Baserow is not Excel: `weekday`, `substitute`, `countif`, `iferror`, `datedif` and `sumif` do not exist" ([formula docs](https://github.com/baserow/baserow/blob/develop/premium/backend/src/baserow_premium/prompts/formula_docs.md)).
- Empty: when a non-null value is needed, numbers become `0` ([formula_types.py](https://github.com/baserow/baserow/blob/develop/backend/src/baserow/contrib/database/formula/types/formula_types.py), [formula_type.py](https://github.com/baserow/baserow/blob/develop/backend/src/baserow/contrib/database/formula/types/formula_type.py)). Numbers are decimals, not floats (same file). Division by zero gives `NaN` with `when_nan` (formula docs).
- `today()` and `now()` update every 10 minutes (formula docs), by a scheduled job over stored results. Users report the cost of that on big tables **[S]** ([forum](https://community.baserow.io/t/now-today-functions-on-big-tables-incase-disk-usage-significantly/3507)).
- **Two languages under one name hurt.** Baserow has a database formula engine and a separate runtime one for its app builder. "Users report confusion when a function they know from one context doesn't exist or behaves differently in another." Their fix in 2026 was to rename the second to "expressions", not to merge them ([decision 005](https://github.com/baserow/baserow/blob/develop/docs/decisions/005-formulas-vs-expressions-terminology.md)).

### 1.7 NocoDB

- Names are swapped for column IDs on save and back for display ([formulaHelpers.ts](https://github.com/nocodb/nocodb/blob/develop/packages/nocodb-sdk/src/lib/formulaHelpers.ts)); it stores the ID form, the raw text and the parsed tree ([FormulaColumn.ts](https://github.com/nocodb/nocodb/blob/develop/packages/nocodb/src/models/FormulaColumn.ts)).
- November 2026 added `{Project}.{Client}.{Region}`, up to four links, and lists closed by `SUM`, `AVG`, `COUNT` and so on, e.g. `{Tasks}.{Hours}.SUM()` ([release](https://github.com/nocodb/nocodb/releases/tag/2026.11.0), [docs](https://nocodb.com/docs/product/tables/fields/field-types/formula/formula)). So an Airtable-style product outgrew lookup-column-only.
- Cycles are found with Kahn's algorithm before saving ([validate-extract-tree.ts](https://github.com/nocodb/nocodb/blob/develop/packages/nocodb-sdk/src/lib/formula/validate-extract-tree.ts)).
- `TODAY` is computed inside each query, so it is never stale ([pg.ts](https://github.com/nocodb/nocodb/blob/develop/packages/nocodb/src/db/functionMappings/pg.ts)).

### 1.8 Teable, SeaTable, Obsidian, Smartsheet

- **Teable**: grammar "based on Baserow software" ([Formula.g4](https://github.com/teableio/teable/blob/develop/packages/formula/src/parser/Formula.g4)); names convert to IDs and back ([conversion.visitor.ts](https://github.com/teableio/teable/blob/develop/packages/formula/src/conversion.visitor.ts)). In its evaluator a missing number acts as 0 in `*` and `+`, and dividing by empty or zero gives empty ([visitor.ts](https://github.com/teableio/teable/blob/develop/packages/core/src/formula/visitor.ts)). It translates Airtable formulas and falls back to frozen values for anything it can't represent ([translator](https://github.com/teableio/teable/blob/develop/apps/nestjs-backend/src/features/airtable-import/airtable-formula-translator.ts)). A good model for import. Refresh of today: **[U]**.
- **SeaTable**: `{ColumnName}` or `{LinkColumn.ColumnName}`; summaries through `countlinks()` and `rollup()`, with the condition written *inside a string*: `countlinks("Speakers","{Price}>500")` ([reference](https://seatable.com/help/seatable-formula-reference/)). Its own Excel comparison calls the scope the central difference: whole columns, not cells ([comparison](https://seatable.com/help/excel-vs-seatable-formulas-differences/)). Storage, refresh and cycles: **[U]**.
- **Obsidian Bases**: plain text in YAML, names not IDs. Display names "are not used in filters or formulas" ([syntax](https://github.com/obsidianmd/obsidian-help/blob/master/en/Bases/Bases%20syntax.md)). Links: `project.asFile().properties.status`. Incoming links: `file.backlinks`, called slow. Results from linked notes may stay stale until the base is reopened ([formulas](https://github.com/obsidianmd/obsidian-help/blob/master/en/Bases/Formulas.md)).
- **Smartsheet**: a grid with typed columns and one Excel-like language. `[Column]@row` means this row. "Column Formulas don't support explicit row numbers", because the formula must apply to every row ([column formulas](https://help.smartsheet.com/articles/2481944-set-formulas-for-all-rows-with-column-formulas)). A result that doesn't fit the column type is an error, such as `#DATE EXPECTED`; an upstream error shows as `#BLOCKED`; cycles show `#CIRCULAR REFERENCE` ([errors](https://help.smartsheet.com/articles/2476176-formula-error-messages)). `TODAY` changes only when something touches the sheet; dashboards and reports don't trigger it ([TODAY](https://help.smartsheet.com/function/today)).

---

## 2. Products with both, or grids with typed tables

### 2.1 Does anyone share one language?

| Product | Grid | Typed linked rows | Same language? |
|---|---|---|---|
| **Lark/Feishu** | Sheets | Base | **No.** Function names overlap; syntax and rules differ |
| **Microsoft** | Excel | Power Pivot/Power BI, Lists, Dataverse | **No.** DAX, SharePoint formulas and Power Fx are three more "Excel-like" languages |
| **Google** | Sheets | AppSheet | **No.** "Spreadsheet formulas are distinct from App formulas" **[S]** |
| Excel tables | yes | no links | Yes, structured references in the same language |
| Google Sheets tables | yes | no links | Yes, but `#This Row` is not supported **[S]** ([help](https://support.google.com/docs/answer/15637642)) |
| Smartsheet | yes | no links | Yes |
| Rows | yes | no | Yes; a formula column just repeats a formula per row ([docs](https://rows.com/docs/using-formula-columns)) |
| Grist, Coda | none | yes | Only a database, so nothing to share with |
| MUI Data Grid | A1 as a skin | no links | Yes, by a trick worth copying (2.5) |
| Zoho (Sheet, Tables) | yes | yes | **[U]** no first-party comparison found |

### 2.2 Lark: the closest precedent

Same company, same suite, both products. Its official command-line tool ships one rule book per product:

- **Base**: `[Link].[Field]`, `[Table].FILTER(CurrentValue.[X] = …)`, `!=` for not equal. "`like`, `in`, `<>`, `**`, `^` etc. are prohibited" ([Base guide](https://github.com/larksuite/cli/blob/main/skills/lark-base/references/lark-base-field-formula.md)). So even `<>`, Excel's not-equal, is not accepted.
- **Sheets**: Excel-like with A1 ranges. It has no structured references: `=SUM(Table1[Amount])` must become `=SUM(A2:A100)` ([Sheets guide, Chinese](https://github.com/larksuite/cli/blob/main/skills/lark-sheets/references/lark-sheets-formula-translation.md)).
- Being *nearly* Excel hurts too (same Sheets guide): no spilling by default; no `@` or `A1#`; dates before March 1900 count differently. `REDUCE`, `BYROW` and `MAP` calculate correctly in Sheets but export to `.xlsx` as something else, silently. Example: `REDUCE(0,A2:A6,LAMBDA(acc,x,acc+x))` exports as `=0+A2:A6`.

### 2.3 Microsoft: built "Excel for typed tables" several times

**SharePoint and Lists columns.** `=[Price]*[Amount]`, Excel functions, display names in brackets. It can't read another row or another list, and `TODAY` isn't supported in calculated columns ([intro](https://support.microsoft.com/en-us/sharepoint/libraries/introduction-to-sharepoint-formulas-and-functions)). It stayed simple by having no links.

**DAX** lives *inside* Excel (Power Pivot) and is still a separate language for related tables. "A DAX function always references a complete column or a table"; a related row is read with `RELATED('Region'[TaxRate])` ([overview](https://learn.microsoft.com/en-us/dax/dax-overview)). Microsoft publishes how its empties differ from Excel ([types](https://learn.microsoft.com/en-us/power-bi/connect-data/desktop-data-types)):

| Expression | DAX | Excel |
|---|---|---|
| BLANK + BLANK | BLANK | 0 |
| BLANK + 5 | 5 | 5 |
| BLANK * 5 | BLANK | 0 |
| 5 / BLANK | Infinity | Error |

**Power Fx**

- *Why*: reuse what Excel users know. "Types, operators, and function semantics are as close to Excel as possible. If Excel doesn't have an answer, Power Fx next looks to SQL" ([overview](https://learn.microsoft.com/en-us/power-platform/power-fx/overview)). The founders wanted it "content-centric … with friendly naming conventions" ([announcement](https://www.microsoft.com/en-us/power-platform/blog/power-apps/introducing-microsoft-power-fx-the-low-code-programming-language-for-everyone/)).
- *What it adds*: records and a dot. "Beyond Excel concepts, the only added concept used here is the dot": `.Employee.'First Name'`. Also strong types, known before running (overview).
- *What it leaves out*: there are no cell addresses. Cell references are "replaced with control property references" (overview). **So Power Fx is not a language for both; it is Excel's vocabulary on typed records.**
- *Names*: `'Name with spaces'` in single quotes. A map between display and logical names converts formulas both ways when a name changes ([operators](https://learn.microsoft.com/en-us/power-platform/power-fx/operators)).
- *Rows inside a filter*: `Filter(Tasks, Status = "Done")`; `ThisRecord` and `As` settle clashes (same page).
- *Where Excel closeness hurt*:
  - Numbers. Version 1.0 moved to decimals: "98% of Dataverse's numeric fields are decimal, currency, or integers", and 1.2-1.0 is "not exactly 0.2" in floating point ([1.0 post](https://www.microsoft.com/en-us/power-platform/blog/power-apps/leverage-power-fx-1-0/)).
  - Empties. 1.0 made `Sin(blank)` return 0 to match Excel, a breaking change (same post). Yet `Blank() = 0` is **false**, unlike Excel, while `Blank() + Blank()` is 0 ([test file](https://github.com/microsoft/Power-Fx/blob/main/src/tests/Microsoft.PowerFx.Core.Tests.Shared/ExpressionTestCases/Blank.txt)).
  - Same host, two answers. In Dataverse a null number counts as 0 in formula columns, but the older calculated columns give null: "`0 + 2 + 3 = 5`" versus null ([formula columns](https://learn.microsoft.com/en-us/power-apps/maker/data-platform/formula-columns)).
  - Locale. Formula columns run without a locale, so `Text(number)` and implicit number-to-text are blocked (same page).
  - Dates are their own type, and adding or subtracting them directly "isn't recommended" ([data types](https://learn.microsoft.com/en-us/power-platform/power-fx/data-types)).
- *Open-source state*: MIT, active. The repository is C#, with small PowerShell and batch scripts ([repo](https://github.com/microsoft/Power-Fx)). Latest commit I saw was 2026-11-03; NuGet is at 1.8.1 ([versions](https://api.nuget.org/v3-flatcontainer/microsoft.powerfx.core/index.json)).
- *JavaScript or WASM build*: **none that is usable.** Power Apps uses a JavaScript code generator that Microsoft said it "may make available in the future" ([2021 post](https://www.microsoft.com/en-us/power-platform/blog/power-apps/power-fx-open-source-now-available/)), and the repository has no JavaScript today. A request was closed into a discussion ([#383](https://github.com/microsoft/Power-Fx/issues/383)). One person ran it through Blazor WebAssembly in 2022: about 20 MB, "really excessive" **[S]** ([post](https://hajekj.net/2022/10/17/power-fx-in-javascript/)). The npm [formula bar](https://www.npmjs.com/package/@microsoft/power-fx-formulabar) is only an editor, last published January 2024. A third-party TypeScript port, [@toy-box/powerfx-core](https://www.npmjs.com/package/@toy-box/powerfx-core), stopped at an alpha in September 2022.

### 2.4 Google AppSheet

Builds apps on top of Google Sheets, yet has its own expressions: `[Customer ID].[Email]` for a link, and `[Related Orders][Order Date]` for a list through a list of links ([dereference](https://support.google.com/appsheet/answer/10107396)). Reason given for two languages: spreadsheet formulas can't be evaluated in the mobile app **[S]** ([spreadsheet formulas](https://support.google.com/appsheet/answer/10099797)).

### 2.5 MUI Data Grid: one stored form, two notations

A grid whose stored formula uses explicit forms by identity, `REF(COLUMN("price"), ROW(42))`. `B2` is "an editing layer" that is translated on entry. Fixed `en-US` separators; `price` alone means this row ([formula syntax](https://mui.com/x/react-data-grid/formula-syntax/)). It shows that stored form and typed form can differ. It has no links, no spilling and few functions.

### 2.6 Where sharing or near-sharing hurt

1. People carry over functions that aren't there (Baserow, Grist).
2. Two engines under one word, "formula", confused users (Baserow).
3. Almost-Excel fails silently at export (Lark).
4. Matching Excel's empties forced breaking changes and exceptions (Power Fx).
5. Tables sitting on a grid leave users typing `B2` (Coda's reason to leave the grid).

---

## 3. Excel's structured references as the bridge

### 3.1 Syntax

From [Using structured references](https://support.microsoft.com/en-us/office/using-structured-references-with-excel-tables-f5ed2452-2337-4f71-bed3-c8ae6d2b276e) and the [MS-OI29500 grammar](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/089fbdef-ed49-4a14-9509-794c95651b17):

| Form | Means |
|---|---|
| `Tasks[Hours]` | the whole column, without header and total |
| `Tasks[@Hours]`, `[@Hours]` inside the table | this row |
| `[@[Unit Price]]` | this row, name with a space |
| `Tasks[[A]:[C]]` | neighbouring columns; depends on column order |
| `Tasks[#All]`, `[#Data]`, `[#Headers]`, `[#Totals]` | parts of the table |
| `Tasks[#Entities]` | Beta: one record per row |

**Names.** Special characters need double brackets: `[[Total $ Amount]]`. The list covers most punctuation, including `.`, `,`, `:`, `(`, `)`, `%`, `?` and even `_`. Five characters also need an apostrophe before them: `[`, `]`, `#`, `'`, `@`, as in `['#OfItems]`. Table names can't contain spaces or look like a cell address. The older file grammar lists only four escaped characters, without `@`.

**`[Hours]` versus `[@Hours]`: a trap.** In Lark, SmartSuite, DAX, SharePoint and AppSheet, `[Price]` means this row. In Excel, `@` is what picks this row; the help page still shows unqualified `[Sales Amount]` as this row, while the [@ page](https://support.microsoft.com/en-us/office/implicit-intersection-operator-ce3be07b-0101-4450-a24e-c1c999be2b34) says removing `@` from something that returns a range makes it spill. Always write `@` when exporting **[I]**.

### 3.2 In the `.xlsx` file

- A table column has an integer `id` and a unique `name`; the name "is referenced through functions" ([TableColumn](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.tablecolumn)). **Formulas point at the name, not the ID.**
- The column's formula sits in `calculatedColumnFormula` (same page).
- `@` is only for the screen. The file grammar has just `[#This Row]`, and XlsxWriter converts `@` to `[#This Row],` before writing ([worksheet.py](https://github.com/jmcnamara/XlsxWriter/blob/main/xlsxwriter/worksheet.py)). So `Tasks[@Hours]` is stored as `Tasks[[#This Row],[Hours]]`.
- "Excel stores formulas in the format of the US English version, regardless of the language or locale" ([XlsxWriter](https://xlsxwriter.readthedocs.io/working_with_formulas.html)).

### 3.3 Renames

- Renaming a table or column updates every structured reference in the workbook (structured references page).
- **Not covered by that: entity fields.** "A renamed header renames the field, so formulas that read the old name return the #FIELD! error" (same page). Excel's new dot notation is less rename-safe than its old brackets.
- Another workbook's table gives `#REF!` unless that workbook is open (same page).

### 3.4 What they can't express

- "This row's linked rows" as an idea. Every lookup must spell out the matching key **[I]**.
- A condition on the column part: "You can't use expressions with column headers" (same page).
- A formula column that returns several values: "Spilled array formulas are not supported in Excel tables themselves" ([dynamic arrays](https://support.microsoft.com/en-us/office/dynamic-array-formulas-and-spilled-array-behavior-205c6b06-03ba-4151-89a1-87a7eb36e531)). Arrays held in one cell (Beta) are the way round.

### 3.5 The four worked examples

I checked that a parser ([@borgar/fx](https://www.npmjs.com/package/@borgar/fx) 5.1.7) accepts the Excel forms of 1, 2, 3 and the lookup in 4. **Not run in Excel.** The judgement on readability is mine.

**1. Price times Amount**

```
Excel:    =[@Price]*[@Amount]
Database: [Price] * [Amount]
```

Reads well. The only odd thing is `@`, and a two-word name turns into `[@[Unit Price]]`. **Good enough for a non-programmer.**

**2. Overdue and not done**

```
Excel:    =AND([@[Due Date]]<>"",[@[Due Date]]<TODAY(),[@Status]<>"Done")
Database: AND([Due Date] < TODAY(), [Status] <> "Done")
```

Readable, once you know that `AND` stands in front. **It has a trap:** without the first check, a task with *no* due date is overdue, because an empty cell counts as 0 and 0 is before today. In HyperFormula, which copies Excel, `empty < 46383` gave TRUE; I did not confirm it in Excel. The second form needs a rule that comparing with an empty value is never true.

**3. Share of a spec's Tasks that are done** (each Task holds the link)

```
Excel:    =IFERROR(COUNTIFS(Tasks[Spec],[@Name],Tasks[Status],"Done")/COUNTIFS(Tasks[Spec],[@Name]),"")
Database: COUNTIF([Tasks].[Status],"Done") / COUNT([Tasks])
```

**The Excel form is too hard for a non-programmer.** You must know that `COUNTIFS` pairs ranges with conditions, repeat it, and guard against no Tasks. It also matches by *title*: two specs with the same name are added together, and `*`, `?` or a leading `>` in a name change the match, because criteria are a small language of their own ([COUNTIF](https://support.microsoft.com/en-us/office/countif-function-e0de10c6-f885-4e71-abb4-1f464816df34)). Matching on a hidden row ID fixes that and makes it less readable.

**4. Total hours of linked rows** (the row holds a list of links)

```
Excel today: =SUM(SUMIFS(Tasks[Hours],Tasks[Name],TEXTSPLIT([@Tasks],", ")))     titles in a text cell
Excel Beta:  =SUM(XLOOKUP([@Tasks],Tasks[Name],Tasks[Hours],0))                  titles in a list cell
Database:    SUM([Tasks].[Hours])
```

**The first is not something a non-programmer writes**, and a comma in a title breaks it. The second relies on "referencing a list returns all its values" (next section); that exact formula is **[U]**.

### 3.6 A list of links in one cell: the options

**News since September 2026: Excel is getting both halves of this.**

- *Lists in a cell.* "For the first time in Excel, arrays can exist natively in cells." New functions `HAS`, `HASANY`, `HASALL`, `FLATTEN`. Beta Channel only, and the post advises against important workbooks. Nested arrays need a new compatibility version, in which some existing formulas change results. Charts, PivotTables, Power Query and Find & Replace don't handle them ([24 Sept 2026](https://techcommunity.microsoft.com/t5/microsoft-365-insider-blog/put-multiple-values-in-one-cell-with-lists-and-arrays-in-excel/ba-p/4559395)).
- *Rows as records.* `=Employees[#Entities]` gives one record per row, read with a dot: `=A2.Team`, `=A2.[Start date]`, `=A2.Lead.Location`, and `=A2#.Team` over a spilled list. Beta Channel plus Excel for the web ([dot functions](https://support.microsoft.com/excel/data-types-dot-functions)).
- *Already in normal Excel*: for stock and geography data types in a table, `=[@Company].Price` ([docs](https://support.microsoft.com/en-us/Excel/how-to-write-formulas-that-reference-data-types)).
- So `SUM([@Tasks].Hours)` looks like where Excel is heading. That a *list cell of entities* supports it is **[U]**.
- How lists are saved in `.xlsx` was reported as unpublished **[S]** ([coverage](https://www.techrepublic.com/article/news-excel-multiple-values-one-cell-lists-arrays/)). The parser I tried rejects `[@Company].Price` and `Employees[#Entities]`, so expect libraries to lag.

| Option | For | Against |
|---|---|---|
| **A. `[Tasks].[Hours]`, a list, closed by `SUM`** | Used by Lark, SmartSuite, NocoDB, AppSheet; near Excel's own dot | Not valid in today's stable Excel |
| B. Text of titles plus `TEXTSPLIT` | Works in current Excel | Breaks on commas, duplicates, renames |
| C. Separate link table (one row per link) plus `SUMIFS` | Sound; works in any Excel | Users must understand a join table |
| D. Rollup or Lookup column, no formula | No typing (Airtable's way) | Helper columns pile up; NocoDB added dots after having this |
| E. A function: `sum(lookup('Tasks','Hours'))` | Easy to parse (Baserow) | Reads worse than A |

**My pick: A, with D as a menu shortcut that writes the A formula. For Excel export, use C or plain values.**

---

## 4. Where Excel's rules fit a typed database badly

| Excel rule | Harm in a database | Who chose otherwise, and why | Advice **[I]** |
|---|---|---|---|
| **Empty is 0 and also ""** | No due date becomes overdue; no price gives a total of 0; averages of formulas go wrong | DAX: `BLANK*5` stays blank. Power Fx: `Blank()=0` is false. Dataverse went back to 0 for sums. Airtable can't tell 0 from empty | **Split it.** Keep it in `+`, `-` and `SUM` (blank + 5 = 5; all blank = blank). Drop it in `*`, `/`, comparisons and dates |
| **Dates are numbers** | A date can show as 46383; date + date is allowed | Power Fx, DAX, Grist, Lark, Baserow and Notion have date types. Lark keeps `date + number` = days | **Keep the arithmetic** (`+ 7`, difference in days). **Drop the visible number.** Convert only at the Excel edge |
| **1900 as a leap year** | Off by one before March 1900 | Lark Sheets dropped it (Sheets guide) | Drop in databases; an Excel-compatible sheet must keep it |
| **Text turns into numbers** | "007" + 1 = 8; mistakes hide | Baserow and Lark tell you to convert; Dataverse blocks number-to-text. Power Fx kept `"2"+"3"` = 5 ([tests](https://github.com/microsoft/Power-Fx/blob/main/src/tests/Microsoft.PowerFx.Core.Tests.Shared/ExpressionTestCases/BasicCoercion.txt)), as did DAX | **Drop for arithmetic**: a text column in `*` is an error while typing. **Keep for `&`**, which may join anything |
| **15 digits** ([limits](https://support.microsoft.com/en-us/office/excel-specifications-and-limits-1672b34d-7043-467e-8e27-269d656771c3)) | Long IDs lose digits; 0.1+0.2 noise | Power Fx and Baserow use decimals, because business data is decimal | **Harmless to keep** for one user, if results are rounded to 15 digits for display and equality. Store IDs as text |
| **Separators by region** | The same text means two things; `1,5` against a list | Power Fx, Excel files: stored neutral, shown local. MUI: one fixed form | **Store neutral.** Start with `.` and `,` only; a local display can come later without touching stored formulas |
| **Ranges (`A1:B5`)** | Rows have no fixed place; sorting changes the meaning | Every database product above; Smartsheet bans row numbers in column formulas | Leave out of databases entirely |
| **Spilling** | A column has one cell per row, nowhere to spill | Excel itself forbids it inside tables | Leave out; a result is one value or one list |
| **Lists in a cell** | Links, tags and people are lists | Notion, Lark, Grist, NocoDB: list is a type | Make list a type from day one. Notion had to migrate old formulas when it added lists |
| **Errors as cell values** (`#DIV/0!`) | None; useful | Kept by Smartsheet and MUI; Baserow uses `NaN`; Teable returns empty | **Keep**, plus `IFERROR`. Add type errors while typing, which Excel lacks |
| **Case-insensitive names and text** | Little | Grist is case-sensitive because of Python | **Keep** |

**Safe to keep as they are [I]:** function names and argument order, `=` `<>` `&` `^`, `IF`, `IFERROR`, `TODAY`, days as whole numbers, error values, brackets around names.

**Refreshing "today".** Three designs: compute on read (NocoDB: never stale); a timer over stored results (Baserow 10 minutes, Grist hourly, Airtable about 15 minutes); only when touched (Smartsheet: stale dashboards). Excel recalculates `TODAY` on every calculation ([recalculation](https://learn.microsoft.com/en-us/office/client-developer/excel/excel-recalculation)). For a local app **[I]**: compute on read, or mark formulas that use `TODAY` and recompute them at local midnight and on wake.

---

## 5. What I would build [I]

1. **Two languages, one family.** A small typed language for database columns now. Later a real Excel engine for sheets, untouched, with all of Excel's habits. Don't bend either to fit the other.
2. **Looks like Excel, thinks like a database.** Excel function names, `=`, `<>`, `&`. `[Price]` is this row; `[Tasks].[Hours]` follows a link; `SUM(…)` closes a list. No addresses, ranges or spilling.
3. **Accept pasted Excel.** Read `[@Price]` as `[Price]` and `Tasks[Hours]` as the whole column. This makes simple formulas portable both ways.
4. **Store the parsed formula with IDs**, show it with current names. Notion, Airtable, NocoDB, Teable and Power Fx all do some form of this.
5. **Infer the result's type when saving** and show type errors in the editor. Let an explicit format sit on top.
6. **Empty is its own value**, with the split rule above and a test for each line of the DAX table.
7. **Refuse cycles on save**, naming the columns in the loop. Links between tables can also form a loop through data (a Task blocked by a Task), so also guard at run time.
8. **Incoming links get a name on the target side** (the spec has `[Tasks]`), as Notion (two-way relation), Airtable (`inverseLinkFieldId`) and AppSheet (`Related Orders`) do. Then both directions read the same.
9. **The bridge is data, not language.** A sheet sees a database as an Excel table: `=SUM(Tasks[Hours])`. Dates become serials, empties become empty cells. Links become titles or a link table. A database column doesn't refer to a sheet cell.
10. **Share the function library, not the evaluator.** One list of names, help texts and argument hints; two implementations where empties, dates or lists are involved. Say in the help where they differ.

### Traps

- Calling both "formula" while they behave differently without saying so (Baserow).
- Taking a spreadsheet engine for the database because it is there. It brings empty = 0, serial dates and addresses, and has no links. HyperFormula, for one, lists structured references as unsupported ([limitations](https://hyperformula.handsontable.com/guide/known-limitations.html)).
- Matching links by title instead of row ID.
- Betting on Excel's beta syntax. It may change, and its file format isn't published.
- Silent changes at export. Refuse, or write plain values and say so, as Teable's importer does.
- Adding lists or types later: it forces a migration of saved formulas (Notion).

### When the opposite would be right

Sharing one language is realistic if databases have **no links and no lists**, as in Excel tables, Smartsheet and Microsoft Lists. The stated need (links both ways, lists of links) rules that out. Revisit if Excel ships entities and list cells as stable and documents the file format: then `[@Tasks].Hours` could become a real common form.

---

## 6. Could not verify

- Notion: when `today()` refreshes; first-party text on circular references.
- Coda: how references are stored, renames, blanks in arithmetic (help centre and Medium refuse automated reading).
- Lark: what is stored on rename, `TODAY` refresh and cycles in Base (help pages came back empty). The rules above come from its official command-line tool.
- SeaTable: storage, refresh, cycles. Teable: refresh.
- Zoho: whether Sheet and Tables share a language.
- Excel: all four examples are unrun. In particular, `XLOOKUP` over a list cell and a dot on a list cell of entities.
- "No product shares one language across both" is the result of my search, not proof.
