# A rule only sets values in its own row

"When Status becomes Done, put today in Finished" is kept with the Property that changes, by its value, and does what one press of a Button could: it sets other Properties of the same row. It counts in the same change as the value, so one Undo takes back both and nobody ever sees a row half done.

## Considered options

- **Rules of their own on a Database, with several conditions and any kind of act.** Not now. Such a rule could also add rows elsewhere, send a message or start Claude on a row, and it would need a place to be listed, a history of its runs, and an answer to what happens when one fails or runs a thousand times. None of that is needed to set a value. A rule here can move there later: it is a condition and a list of what to set.
- **A tick on the Date, as "Today when one of these changes" is.** Rejected. It knows no value, and could only ever set a day.

## Consequences

- **What someone gives counts first.** A Property given in the same change stays as given.
- **Rules lead to rules**, but each Property is set once in one change, so those that lead to each other come to an end.
- **A file and a Repeat bring rows as they are.** No rule counts for what an import or a Repeat makes, or a hundred old rows would be finished today.
- **What was deleted is skipped** for as long as it is in the Trash, as with a Button.
- **One thing sets values in other rows**, and it is no rule: a row that waits for others moves along with them (ADR 0022).
