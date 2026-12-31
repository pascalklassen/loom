# The current sprint is worked out from its days, never kept

A sprint is a row of a Database like any other, with a Date from its first day to its last. A Task is in one by a Pages Property, and that Property has the mark (`sprints`): the Date, over there, that says when each sprint is. Which one is the current one, the next and the last follows from that Date and today, whenever a View asks for it. Nothing has the state of a sprint, so nothing has to be started or ended.

So a View "Current sprint" is right on the morning a new sprint begins, also when Loom was closed that night. And everything that works for rows works for sprints: a goal is a Property, a report is a Formula over the Tasks that link to one, and the next sprint comes from a Template that repeats.

"Add sprints" makes all of it in one act, and one Undo takes it back: the Database "Sprints", its Template, the current sprint and the next one, the Property and the View.

## Considered options

- **A state on each sprint, "Current", "Next", "Last", as Notion has it.** Rejected. Someone has to press "Complete sprint", or a job at midnight changes it, and until then every View is wrong.
- **A type of Property for sprints.** Rejected. It would hold a link and nothing else, and all that works with links would have to learn it.
- **A mark on the Database of the sprints.** Not that one: a Database can have several Dates, and a Task can link to one for another reason than being in it. The link is what means "is in this sprint".
- **Open Tasks go on in the next sprint by themselves.** Rejected. Whether a Task goes on, waits or is dropped is what the end of a sprint is there to decide. The "…" of a View has it in one step, for all that are still open.

## Consequences

- **Where two sprints overlap**, the one that began later is the current one. Between two sprints there is none, and such a View is empty.
- **A new row in a View of the current sprint is in that sprint**, as with every filter that names one value.
- **Loom makes a sprint one length ahead**, so there always is a next one to put Tasks in. How often, and how long, is the Template's repeat, and is changed there.
- **A View of Tasks follows the Database of the sprints**, as it does one that a Formula reads: until that is known, it says it is loading and no more.
- **Whoever sees the Tasks and not the sprints**, such as a chat of another Project, has no current sprint, and is not told there is one.
