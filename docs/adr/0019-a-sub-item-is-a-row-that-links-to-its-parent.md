# A sub-item is a row that links to its parent

A row stands under another one because a Property of it links to that: a Pages Property limited to one row of the same Database. Each View says by which one, in `under`, as it says what its Groups go by. A table and a list then draw each row under its parent. So a sub-item is a row like any other: it has all the Properties, can be filtered, sorted, grouped and added up, can be a Task, and Formulas read both ways (`[Parent].[Due]`, `SUM([Jobs].[Hours])`).

`nested` (`packages/databases/src/sub-items.ts`) is the only code that says where each row stands, for the app, an export and what Claude reads.

## Considered options

- **A row is a Page in the other row's Page.** Rejected. Pages in a row are no rows of the Database (ADR 0005): they have none of its Properties, and no View, total or filter would know them.
- **A field of its own for the parent on every Page.** Rejected. It would be a second way to link rows, with its own Undo, history, export and tools, and nothing could filter or sort by it.
- **One mark for the whole Database, as for the due date.** Rejected. A list of what is due this week is of use without the parents, and a View can go by another Property than the next.
- **A second Property on the parent that lists its sub-items.** Rejected, as two-way links are (ADR 0009). What links to a row is known without it.

## Consequences

- **A View only shows what fits it.** A sub-item whose parent doesn't fit the filter, or stands in another Group, stands by itself. Nothing is shown that the filter leaves out.
- **Rows can link in a circle**, as any links can. That isn't refused: the first one of them stands by itself, and no row is lost.
- **Deleting a parent leaves its sub-items**, which stand by themselves until it is back.
- **Totals count every row**, parents and sub-items alike.
- **Dragging a row among others gives it their parent.** Dropped into another Group it keeps its own, unless it lands among sub-items there.
- **What is folded is the device's**, not the View's: it says nothing of the rows, and would fill the history.
- Boards, calendars and the other layouts show all rows side by side.
