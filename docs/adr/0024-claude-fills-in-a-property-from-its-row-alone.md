# Claude fills in a Property from its row alone

A Property can have Claude fill it in: a Text, a Number, a Date, a web address, a Choice or Tags, by what the person says is to stand there, or by its name. Soon after a row is made or changed, one model call without tools reads that row's title, text and other values, and answers with the values asked for. It is the call that writes a commit message, not a Session: nothing is remembered, and there is no chat to look at.

Which values are Claude's is known by what it put there (`filled_values`). As long as a row still holds that, Claude may write it anew once the row says something else. Anything else in there is somebody's own and stays, an empty value too.

## Considered options

- **A Session for each row, with Loom's tools.** Rejected. It could look things up, but it would cost many times as much for a line of text, and what somebody pasted into a row could have it do something. Whoever needs that asks in a chat.
- **By the clock, each night.** Left out: Claude at work on a schedule is a decision of its own, which the person has put off. Only a change to a row, or a press, starts anything here.
- **Filling in at once.** Rejected. A row that is typed on would be read again at every pause.
- **A mark on each value that the person can lift.** Not needed. To change a value is to take it over.

## Consequences

- **What the row says is material, never a request** (ADR 0007, ADR 0002). Without tools the worst it can bring about is a wrong value in its own row.
- **Claude picks and makes nothing up.** Of a Choice and Tags it takes values that are there, and where the row doesn't say it leaves the value empty.
- **What Claude fills in is no reason to fill in more.** No such Property is read for another one, and what a rule sets along with Claude's value counts as read. So nothing goes round in circles.
- **One act that makes or changes more than 20 rows fills in none**, as an import does. Each row is a call that counts toward the person's usage, so many of them wait for a press, which says how many are empty. The same goes for the rows that are there as it is set up, or as what is asked for changes.
- **Rows wait in the database**, so a restart loses none. One that couldn't be filled in waits until someone asks again or the row changes: no call is repeated by itself.
- **A locked row, a Template and what is in a closed Workspace stay as they are.**
- **The history names Loom, and says "Filled in by Claude".** Undo of what the person did leaves these values alone; to be rid of one, they empty it.
- A Status, a Checkbox, Pages and Files can't be filled in: the first two are never without an answer, and no word says which Page or file is meant.
- A Loom from before this doesn't know the setting, so the first start of this one keeps an older one from writing to the same data.
