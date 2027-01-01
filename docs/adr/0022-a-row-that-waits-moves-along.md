# A row that waits for others moves along with them

A row can wait for others of its Database: a Property that links to rows there says for which ones, and the Database's setup says which Property that is (`waits`). When one of them comes to end later, every row that waits for it and would begin before that is over moves on by as many days as it takes, and so do those that wait for these. That is an exception to ADR 0020: here a value in one row sets values in others.

It holds because it is so narrow. It only ever moves the two Dates named in the setup, only to later days, and only as far as it has to. All of it is in the change that caused it, so one Undo brings every row back and nobody sees a plan half moved. The window says how many moved, and Claude is told which.

## Considered options

- **Rows only show that they begin too early, and stay.** Offered, as "Move the rows that wait" switched off. Not the default: a plan with ten rows after a late one is what dependencies are made for.
- **Keep the days between two rows, whichever way one moves.** Rejected. A gap may be there on purpose or by chance, and a row that is pulled to an earlier day without being asked may be one that somebody has agreed on.
- **Skip weekends.** Not now. Loom knows neither working days nor holidays, and a wrong guess is worse than a Saturday that is easy to see.
- **A second Property on the other side, "Blocks", kept in step.** Not needed. The other side of a link shows that, and holds nothing itself.
- **A setting of each timeline.** Rejected. A row's days change in a table, on its page and in a chat as well, and what follows can't depend on which View is open.

## Consequences

- **What someone gives counts first**, as with a rule: a row that got a day of its own in the same change stays there.
- **Whoever gives the value counts alike**: the person, an agent, a Button, a rule, Claude where it fills in a Date, Loom where it moves a Task's status, or a Template that a row starts from. `Pages.give` moves the rows along as such an act ends, and `Pages.together` is for what comes as it is.
- **What is done stays**, and so does a row without a day. A link that is added moves nothing: its arrow is red until someone moves the row, or the one it waits for.
- **Each row moves once in a change**, after all it waits for, so rows that wait for each other in a circle come to an end. The window doesn't let one be linked into a circle by dragging; a Property can still say it.
- **An import, a Repeat, an Undo and a Version bring rows as they are.** Nothing moves along with those.
- **A Date that a Formula works out can't move.** Such a timeline shows the arrows alone.
