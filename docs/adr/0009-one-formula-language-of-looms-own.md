# Loom has one formula language of its own

Formulas run on a small language Loom builds itself: in Databases now, in spreadsheets when they come. It looks like Excel, with Excel's function names, signs and brackets, plus a dot that follows a link: `SUM([Tasks].[Hours])`. A formula is stored with the ids of what it names, always gives one kind of value, and is worked out when someone looks at it. More of Excel is added as it is needed. One language means one to learn, and nothing in a person's data depends on an outside engine's licence or upkeep.

The parts that differ from Excel differ on purpose, because a Database has links, kinds of value and missing values where a spreadsheet has cells. The difference sits in what is read, not in a function: an empty Property is empty, while an empty cell will count as 0, as in Excel. Two functions differ. `TEXT` writes a number with the signs of the language its pattern names, `"#,##0.00 [$€-de-DE]"` as 1.234,50 €, where Excel takes them from the computer's settings; a formula gives the same on every computer. `DATE` takes a year of four digits as it is written, where Excel adds 1900 to any before 1900. Excel has no dates that old and a Database does, so Excel's answer would be a wrong day.

## Considered options

Ten engines ran the same 170 formulas, checked against Excel. The findings are on the branch `research/formula-engine`.

- **An outside Excel engine for both.** Rejected. Formulon matched Excel in all 170, but Excel's rules are wrong for a Database: a Task without a due date counts as overdue, and a link can only be followed by matching titles. None of the engines says what kind of value a formula gives before it runs, which Views need, and the spreadsheet engines would keep a second copy of every row.
- **Loom's own language for Databases and an outside engine for spreadsheets.** This is what the research recommended, for complete Excel compatibility from the start. Rejected. It means two sets of rules that look alike, and the best engine has one author and was first published in May 2026. The price is that Loom builds cells, recalculation and `.xlsx` files itself.
- **HyperFormula**, the best known. Rejected. Its last free version is under the GPL and gets no more fixes, and it can't read tables.
- **A general expression library**, such as cel-js or feelin. Rejected. They know nothing of Properties or links, and one refuses `Price * 2` while the other turns a mistake into an empty value.
- **A second Property that mirrors each link**, as Notion has. Rejected. It is one more thing to create and keep, and Loom already knows which Pages link to a Page.

## Consequences

- **Names are only for reading.** Renaming a Property, a Database or a choice's value changes how a formula is shown and nothing else.
- **A Pages Property can be limited** to one Database and to a single Page. A formula reads Properties only through a link limited to one Database, and a link that can hold several Pages gives a list, which a function such as `MIN` has to turn into one value.
- **Every row of a Database is `ALL([Tasks])`**, so nothing has to link rows only to add them up. It is a name of its own and not just `[Tasks]`, which are the rows that link here: with one name for both, a formula would silently add up something else once a link comes or goes. What is worked out from it alone is the same for every row, and is worked out once.
- **A formula never leaves a Page out unsaid.** A row can hold several Pages in a Property limited to one, as when it comes back from the Trash. They are counted and shown as the row shows them, and reading a Property through that link is an error that says so, also inside a function that counts.
- **Only a formula that works can be saved.** One that would read itself is refused, also when the loop goes through links, so a Task can't add up the totals of its subtasks' subtasks. When a Property it reads is deleted or changes its type, the column says so and works again once that is put right.
- **Nothing a formula gives is stored**, so nothing goes stale and "today" needs no timer; it changes at midnight by the clock of the computer Loom runs on. A due date or a reminder that goes by a formula is worked out again whenever the list of Tasks is read or a reminder is looked for. An old Version of a Page has no formula values, and an export has those of its day.
- **A formula can read Pages in other Projects**, which would get around [ADR 0007](0007-agents-see-one-project.md). A Session that can't see every Page a value was worked out from gets "reads another Project" instead of the value, wherever Loom's tools would show it, sort by it or filter by it. A Page's title counts as such a value, and so does that no Page of a Database it can't see links here.
- **Excel compatibility is never complete.** The 170 formulas are its measure, and a result in a cell that differs from Excel's is a bug.
