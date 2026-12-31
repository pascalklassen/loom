# A Date is one text with its time and its end

What a row holds for a Date stays one text, as it was: `2026-12-28`. A time, an end and a reminder of its own are written into that text, and only where someone gives them: `2026-12-28T14:30`, `2026-12-28/2026-12-30`, `2026-12-28T14:30/2026-12-28T15:30`, `2026-12-28T14:30 -30m`. A time is the one on the clock where Loom runs, without a time zone. So every Date from before is still the same text and still a whole day, and nothing had to be changed in anyone's planner.

`spanOf` and `dateOf` (`packages/contract/src/date-value.ts`) are the only code that knows the form. Whoever wants a day asks `firstDay` or `lastDay`.

## Considered options

- **An object with fields for the start, the end and the reminder.** Rejected. Rows, conditions, Buttons, history, Undo, export and Claude's tools all carry a value as one text, number or list. Each would need a second way for this one type, and two values that say the same could differ.
- **A Property of its own for the time, and one for the end.** Rejected. A time means nothing without its day, and moving a row to another day would take three changes. A second Date for the end still works on a timeline, for whoever wants to filter and sort by it.
- **A moment in UTC, with a time zone.** Rejected. There is one person, and Loom runs on one computer. "Dentist at 14:30" is by the clock on the wall, also after a trip or a change to summer time.
- **"All day" as a mark beside a time.** Rejected. A Date without a time is about whole days; there is nothing to mark.

## Consequences

- **An end is never before the beginning**, and has a time only when the beginning has one. What is no such value is refused wherever a value comes in, and what is one is always kept in the same form.
- **Filters ask about days.** "Today", "Next 7 days" and a period hold a row that is on any of those days. "Before today" is one whose last day is over, "before" a picked day one that ends before it, and "after" one that begins after it. The same goes for All tasks: something is overdue once it has ended.
- **A row stands in one place** among Groups, by its first day. A calendar and a timeline show all its days, and on a timeline an end from a second Property wins over the Date's own.
- **Another day keeps the rest.** Dragged, moved by a key or picked in the calendar, a Date keeps its time by the clock, its length and its reminder (`movedTo`).
- **Formulas read the first day**, as a whole day. So `[Due] = TODAY()` stays true at 14:30, and no Formula from before gives anything else.
- **A reminder of its own comes beside those of its Property.** One that counts minutes needs a time, and goes with it. What was said is known by the moment it was due, so a row moved to a later time is reminded of anew.
- **A Template that repeats gives its time and its end to each row**, on that row's day.
- **A daily note is for a whole day**, so its Date takes neither.
- **An import reads days**, and leaves out the time that a column has beside them, as before. So the rows of a file that comes every month are still found again.
- **A Date in a Page's text holds the same value**, as a node of its own among the words (`packages/pages/src/dates-in-text.ts`), so it is shown, changed and reminded of like one of a row. An agent reads and writes it as a link to the day, `[5 January](/dates/2027-01-05T14:30?remind=30m)`: that is Markdown it knows, and like a link to a Page it holds whatever words stand in it. Which of them remind is kept beside the texts (`text_reminders`), as nobody can read every text each minute.
- A Loom from before this can't read such a value, so the first start of this one keeps an older one from writing to the same data.
