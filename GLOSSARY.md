# Loom

Loom is one person's place to think, write and build: Pages for what they know,
Projects for what they build, and Claude Code agents working on both.

## Work

**Project**:
Something the person works on. It holds Pages, Chats and Workspaces, and has at most one git repository, which can be added later; without one it has no Workspaces.
_Avoid_: repo (for the Project itself)

**Instructions**:
What the person writes once for Claude to keep to in every chat of a Project, such as which language to write and what goes into which Database. A Project without a repository has them in its settings; one with a repository has its CLAUDE.md for that, and keeps those from before it. Only the person writes them, and a changed one counts from the next message on.
_Avoid_: prompt, memory, rules (a Rule is something a Property does)

**Workspace**:
One change in one Project, made in its own Worktree by its Sessions, at most one of them mid-turn (working or needing the person) at a time; it can start with no Session, for the person to work in by hand or to start an agent later. It stays listed after it closes.
_Avoid_: task, job, ticket, effort

**Source**:
The Page, GitHub issue or PR a Workspace was created from, if any. A Page is the Source of at most one open Workspace at a time; a Database or a Template can't be one. A Workspace made from a PR works on that PR's own branch and lands by merging that PR.
_Avoid_: linked item, ticket

**Result**:
Two or three sentences on what a landed Workspace changed. Its Source Page shows it beside the text, on the line it has for each Workspace started from it.
_Avoid_: summary (that is a turn's list of changes in a chat)

**Main checkout**:
The folder of a Project's repository, the one the person added; it opens read-only in Loom, so the person edits files only in Workspaces.
_Avoid_: main worktree, repo

**Worktree**:
A Workspace's own checkout of its Project's repository, on its own branch, kept outside every Project; it is removed when the Workspace closes.
_Avoid_: workspace (for the checkout itself)

**Base branch**:
The branch a Workspace starts from and lands back onto. The person picks it when the Workspace is created; it is the Project's default base branch unless they pick another. A Workspace starts from origin's copy of it, fetched as it is created, when origin has one; Landing puts only the Workspace's own change onto it.

**Session**:
One agent conversation. A Workspace's Sessions work in the Workspace's Worktree, and only one of them is mid-turn at a time: working, or waiting on the person to go on.

**Chat**:
A Session a person starts outside any Workspace: in one Project, or across all of them as an All Projects chat, which works on every Page and on nothing else. One started in a Project without a repository works on its Pages and has the web, but no shell and no files; it stays so if a repository is added later. In lower case, a chat is any Session as the person sees it: what was said, with the message box below. A Workspace's chats are its Sessions.
_Avoid_: thread, conversation

**Check**:
The Project's check command, run in a Workspace's Worktree; a green Check gates Landing.

**Landing**:
Putting a Workspace's change onto its base branch as one squash commit, locally or through a PR (one it opens, or its Source PR), however many commits its branch holds.
_Avoid_: merging, shipping

**Workbench**:
What "Code" opens for a Workspace or a Main checkout: its files, and a Workspace's changes, in tabs and groups the person can dock, split and drag. Everything else in Loom shows one at a time in a Window tab, with nothing to dock.
_Avoid_: IDE, workbench (for all of Loom)

**Window tab**:
One of the places open in a window of the desktop app, with its own Back and Forward; one of them shows at a time. A browser has its own tabs instead. The person reads "tab".
_Avoid_: page tab (it can be at a chat or Settings too), tab (where Code's or a View's could be meant)

**Layout**:
How a workbench is arranged: its groups, splits and tabs. The server keeps one for each Workspace and one for each Main checkout.
_Avoid_: layout (for the sidebar or a page; whether a View is a table, a list, a board, a gallery, a calendar, a timeline, a feed, figures, a chart, a dashboard or custom is the View's layout)

**Draft**:
A file's unsaved edits in the workbench; it survives a reload and is never written until the person saves.
_Avoid_: draft (for a composer's or the commit box's unsent words: those are its words, or the message)

## Knowledge

**Page**:
Something written in Loom: a title, an icon and a body. It has exactly one place, in a Project, a Workspace or another Page, and can hold Pages itself; everywhere else it is linked.
_Avoid_: document, note, page (for any other place in Loom, such as a chat or Settings)

**Block**:
One piece of a Page's body that is moved, turned into another kind or deleted as a whole: a paragraph, a heading, one item of a list, a table, a picture, a View, a New row button. A folding section, columns, tabs, a Card and a Synced block hold Blocks themselves.
_Avoid_: element, section, line

**Synced block**:
Blocks that stand in several Pages, or several times in one, and say the same everywhere: written in one place, they change in all. No place is the original.
_Avoid_: mirror, embed, transclusion, copy (that is one that goes its own way)

**Card**:
A box around Blocks of any kind that a Page's body has by itself, white with a line around it or filled with a colour. It needs no Page style.
_Avoid_: card (for the columns, sections and Views that a Page style draws as cards, without this Block: those stand in cards), callout (that is lines and lists beside an icon), panel

**Attachment**:
A picture or another file in a Page's body, on its cover or in a message of a chat. Loom keeps its own copy, for as long as a Page, a Version, the Trash or a chat holds it.
_Avoid_: file (that is one in a repository), upload, media

**Link**:
A place in a Page's body that leads to another Page or one Block of it, a Workspace, a Chat or a file, or to some lines of one, and always shows its current name. A file is meant as it is today, not as it was when it was linked: the Link follows one that is moved.
_Avoid_: reference, link (for a website: that is a web link)

**Date in a text**:
A day among the words of a Page's body, with a time, an end and a Reminder of its own if the person gives it those. It says "Today" on its day, and holds the same as a Date Property does.
_Avoid_: date mention (a Mention is a Page), timestamp

**Mention**:
A Page the person names in a message to an agent. It lets that Session see and change the Page and everything in it, whichever Project it is in. In an All Projects chat, which sees every Page, it only says which one is meant.
_Avoid_: link (for a Mention: a link is part of a Page's body)

**Database**:
A Page whose Pages share Properties. The Pages directly in it are its rows, in one order the person can set by hand, and every row is a full Page. It has no body of its own; a Page without one can be made a Database, and the Pages in it are then its rows. A plain table in a Page's body can be turned into one, a row for each of its rows.
_Avoid_: table, collection

**Property**:
A field that a Database defines and each of its rows fills in with a value, or leaves empty; Loom fills in a Formula, an ID, and when a row was created or last edited, and a Button holds none. A Date is for a whole day or a time of it, and can have an end. It can have Loom put today in it, as a row is made or as another Property of the row changes. Files holds Attachments, one or several. Claude can fill one in by itself for each row, from what else that row says; what anyone gives there stays. A Page outside a Database has none.
_Avoid_: field, column, attribute

**Formula**:
A Property that Loom works out for each row, from the row's other Properties, those of the Pages it links to or that link to it, and all the rows of any Database. It always gives one kind of value, such as a number or a date.
_Avoid_: rollup, calculated field

**ID**:
A Property that gives each row of its Database a number of its own, the next one as a row is made or comes in, such as TASK-12 with the prefix TASK. Loom counts; nobody changes one, and no other row gets it again, not even once the first is deleted for good. A Database that is given one counts its rows by their age. Templates have none.
_Avoid_: key, row number

**Other side**:
A Property that shows which rows of a Database link to its own row by one Property of theirs. It holds nothing itself: a link that is added or taken away there is changed in the row that links. The person switches it on at the link, with "Show in Topics too".
_Avoid_: two-way relation, mirror, backlink, reverse link

**Button**:
A Property that holds no value and sets others in its row with one press, such as a Status and the day it is pressed, or a day so many days later. It can also add to a Number. Once a row holds all that its Button sets, the Button shows as done there; one that adds never does. Only the person presses one; Claude can say what a press would do, or press one in a Trial.

**Rule**:
What a Status, a Choice or a Checkbox sets by itself in its row as it becomes one of its values, such as today in a Date as the Status becomes Done. Each value has one, and it sets what a Button could. What someone gives in the same change counts before it, and rows that come out of a file have none of it.
_Avoid_: automation, trigger, workflow

**New row button**:
A Block that adds a row to one Database with a press, and asks for a few of its values first. It has its own words, the Properties it asks for, and the Template its rows start from. In the lists of Blocks it is "Button for new rows".
_Avoid_: button alone (that is a Property), form

**View**:
A way of looking at one Database, as a table, a list, a board, a gallery, a calendar, a timeline, a feed, figures, a chart, a dashboard or as a Custom block draws it, with its own filter, sorting, Groups, Totals, colours for rows and choice of Properties to show. A Database keeps at least one, each with a name; those in another Page's body, one or several side by side as tabs, are separate and belong to that Page. It holds no rows, so deleting it deletes nothing else.

**View's layout**:
Whether a View shows its rows as a table, as a list, as a board, as a gallery, as a calendar, as a timeline or as a feed, or its Totals alone, as figures or, for each Group, as a chart, or other Views of its Database side by side, as a dashboard, or leaves its rows to a Custom block. In the View's own settings, where nothing else could be meant, it is just "Layout".
_Avoid_: layout (for it, away from a View: that is a workbench's)

**Condition group**:
Some conditions of a View's filter that count as one: all of them have to be true, or any of them. It has no other group in it, since the filter around it says once more whether all or any of its lines count.
_Avoid_: group alone (those are rows), filter group, nested filter

**Group**:
The rows of a table, a list or a chart that hold the same value of one Property, or a day in the same week, month, quarter or year, under one line with that value's name. A View has Groups by one Property at most, and a row stands in one of them.
_Avoid_: section, category, bucket

**Sub-item**:
A row that stands under another row of its Database, its parent, because it links to that by one Property. A table or a list shows it there, a step further in, where the View names that Property. In everything else it is a row like any other.
_Avoid_: subtask, child, nested page (that is a Page in a Page)

**Total**:
One number, day or text that a View works out over a Property of all its rows, such as their sum, the latest how many are filled in or the values themselves, each once, or the count of the rows. It is worked out again for each Group, and never kept.
_Avoid_: aggregate, summary, rollup

**Custom block**:
A small web app that Claude writes for the person: a way of showing rows, or a tool, that Loom has no View or Block for. It has a Page of its own, which holds its code; a View can have it draw its rows, and any Page of its Project can have it in its text. It runs in a locked frame, gets only the rows of the Databases it is connected to, and wears the Theme. Where a kind of Block could be meant, it is never "block" alone.
_Avoid_: widget, plugin, extension, app, embed

**Embed**:
A Block that shows a website, such as a video or a map, in a Page. It holds only the address. Each device shows it once the person said so there, and until then it is a link.
_Avoid_: iframe, web block, bookmark, preview

**Template**:
What a new Page is copied from, with everything inside it. Its title is only its own name, unless a Database's Template has braces in it: then each new row gets that title, with what stands in them filled in from its values. It belongs to a Project or a Database, or comes with Loom, and has no tie to the Pages made from it, but for the rows its Repeat made; a Database can mark one that every new row starts from.

**Repeat**:
That a Database's Template makes a row by itself, again and again: every so many days, weeks, months or years, each row for one day. Rows still to come follow the Template as long as nobody changed them; from its day on a row is on its own. It can be for each row of another Database instead, which says when that begins and ends, and gives values to take over.
_Avoid_: recurring, series, schedule

**Task**:
A row in a Database that has a Status, a Property whose values the person names and sorts into To do, In progress and Done. A Database has at most one Status, and a Task always has a value for it. A checkbox in a Page's body is not a Task.
_Avoid_: to-do, ticket, task (for a Workspace)

**Dependency**:
That a row waits for another one of its Database: it begins once that one is over. A Property for Pages that links to rows of the same Database says so, "Waits for" at first, which the person picks in the "…" of a timeline. When a row comes to end later, those that wait for it move on with it, in the same change, unless the person switches that off; none ever moves to an earlier day, and none that is done.
_Avoid_: blocker, blocked by, predecessor, link (alone)

**Sprint**:
A stretch of days for some of a Database's Tasks: a row of another Database, with a Date from its first day to its last. A Task is in one by a Property for Pages of which the person says that "its rows are sprints"; "Add sprints" in the "…" of a View sets all of it up. The one that today is in is the current sprint, beside it are the last and the next one, and a View can ask for each of the three. Nobody starts or ends one.
_Avoid_: iteration, cycle, active sprint

**Due date**:
The Date Property that says when a Database's Tasks are due, or a Formula that gives a Date. The person marks it, and a Database has at most one; without one its Tasks have no due date, however many Dates they hold.
_Avoid_: deadline

**Reminder**:
That a Date Property, or a Formula that gives a Date, says when a row's day is near, so many days before and at a time, or so many minutes before the time a Date has. One Date can have a reminder of its own beside those, and so can a Date in a text: it says the line it stands in. It goes once to each Device with notifications on and to the desktop app, and stays in an open Loom until the person has seen it. A row that is done has none, nor has a to-do in a text once it is checked.
_Avoid_: alarm, alert, notification (that is how it reaches a Device)

**Trial**:
A copy of all Pages on which Claude tries something out, with rows it makes up, Buttons it presses and days that go by. The person never sees it, nothing in it changes theirs, and it is gone ten minutes after Claude last used it. What worked there Claude can take over: it does the same steps again in the person's Pages.
_Avoid_: sandbox, dry run, test mode

**Daily note**:
The row for one day in the Database the person keeps for daily notes. A day has at most one, and a skipped day has none.
_Avoid_: journal entry

**Quick note**:
What the person puts into Loom in a few seconds, without opening a Page first. It becomes a paragraph at the end of the Daily note for the day it was written, a new Task, or a new row of any Database, which says which Properties are asked for.
_Avoid_: capture, memo, draft

**Search**:
The one place the person looks for anything in Loom, by its name or its text: Projects, Workspaces, Pages, chats, and a repository's files by name only. It leaves out Templates and old Versions, and only counts what is in the Trash. Words in quotes are found only as they stand together. It can be narrowed to one Project, one kind of thing or what was changed lately, until it is closed.
_Avoid_: palette, find (that is inside one open Page or chat)

**Find in Page**:
What finds words inside the one open Page or chat, all of it, and goes from match to match. It matches as Search does.
_Avoid_: Search (that looks through all of Loom)

**Find rows**:
What narrows a View down to the rows that have the words typed over it, in their title or in the values that show, for whoever looks now alone. It matches as Search does, and the View stays as it is.
_Avoid_: filter (that is kept in the View), quick filter

**Search in Code**:
The place in Code that finds text inside the files of one Workspace, or of a Project's own code: those git knows and new ones, not ignored ones.
_Avoid_: grep, global search

## Keeping Pages safe

**Version**:
A Page as it stood at one moment: its title, icon, style, text and Property values, and for a Database its Views and how its Properties are set up, but not what its Formulas gave or which rows a View showed. Its history lists them by who made each one: the person, a Session, or Loom itself.
_Avoid_: revision, snapshot

**Trash**:
Where deleted Pages, Projects and Properties stay until the person restores them or deletes them for good. Nothing leaves it on its own. Claude can restore the Pages that it deleted itself.
_Avoid_: archive, bin

**Undo of a turn**:
Taking back what an agent did to Pages in one turn: in all of them, or in one. What anyone changed since stays as it is and is named. It is a Version of the Page like any other change, and Redo takes it back in turn. It ends after 30 days.
_Avoid_: revert, rollback (an old Version is restored; a turn is undone)

**Backup**:
A copy of everything in Loom on one day, chats, Workspaces and Attachments included but no code. Restoring one takes all of Loom back to that day.
_Avoid_: export, snapshot

**Import**:
What comes into Loom out of a file, in one act with one Undo. The lines of a CSV file become rows, in a Database that is there or in a new one, by the person or by an agent; those whose rows are there already are passed over. The Pages of a Loom file come back exactly as they were, as new ones, by the person alone.
_Avoid_: upload, sync (it reads the file once and never looks at it again)

**Export**:
A Page, a Project or all Pages, written out by the person: as a Loom file, to import again, or as Markdown files that read without Loom, which doesn't read them back.
_Avoid_: backup, download, sync

**Loom file**:
One file, ending in `.loom`, with all that Pages are but for their history: text, look, Attachments, and Databases with their Properties, Views, Templates and rows. A Loom imports them from it.
_Avoid_: archive, package, backup (that is all of Loom, and replaces all of it)

## Look

**Theme**:
How Loom looks: its colours in light and in dark, code included, and its roundness, density, fonts, lines and shadows. It never changes where things sit. Loom ships a few, and the person can add their own.
_Avoid_: skin, theme (for light or dark: that is the Appearance)

**Appearance**:
Whether Loom shows its Theme's light or dark side, or follows the system.
_Avoid_: mode, theme

**Page style**:
How one Page looks where that is not as the Theme has it. The person or Claude sets it, a part at a time, and it belongs to the Page: it is in its Versions and goes along with a Template. It never changes anything around the Page.
_Avoid_: theme, design, layout

**Lock**:
What the person puts on a Page so that its title, its look and its text stay as they are, until they take it off again. Claude can neither change nor delete a locked Page. What it holds as a row, and its place, can still change. A Database has none.
_Avoid_: protect, freeze, read-only

**Cover**:
The part of a Page's style that stands across the top, over the title: a picture or a gradient, with its height and the part of the picture that shows.
_Avoid_: banner, header, heading picture

**Look**:
A way to draw blocks or words that Claude makes for one Page, under a name that says what it is for, such as "Warning". It is a part of the Page's style. Blocks that have it stand in a box together; a heading, a callout, a divider or words in a line are drawn that way themselves.
_Avoid_: style (of a block), class, variant, callout type

## Workspace lifecycle

**Workspace lifecycle**:
The rules for what each Workspace state means: whether work is in progress, what it becomes after a restart, and which Workspace actions it allows.

**Workspace state**:
Where a Workspace is in its life: creating, setting-up, setup-failed, open, landing, closing, close-failed, closed or failed. How the agent is doing is its Sessions' state, not the Workspace's.

**Workspace action**:
Something a person can do to a Workspace (read its changes, run, stop or send a Check, save a file, stage, commit, land, close, retry setup, start anyway); the Workspace lifecycle allows or withholds each one, and gives a reason when it withholds.

**Busy**:
A Workspace is busy while work on it is in progress (being created, set up, landed or closed); a Workspace that waits on the person is not busy.

## In German

What Loom calls these things when it speaks German. A word that isn't here is the everyday German one; a new word of Loom's own gets its line with its first German text.

| English       | German                     | Beside it                                             |
| ------------- | -------------------------- | ----------------------------------------------------- |
| Project       | das Projekt                |                                                       |
| Workspace     | der Workspace              | die Workspaces; never Arbeitsbereich                  |
| Worktree      | der Worktree               |                                                       |
| Instructions  | die Anweisungen            |                                                       |
| Session       | die Sitzung                | only where a Chat isn't meant                         |
| Transcript    | der Chatverlauf            |                                                       |
| Waiting point, Approval | die Freigabe     |                                                       |
| Chat          | der Chat                   | die Chats; never Unterhaltung                         |
| Code          | der Code                   |                                                       |
| Base branch   | der Basis-Branch           |                                                       |
| Main checkout | der Haupt-Checkout         |                                                       |
| Callout       | der Hinweis                |                                                       |
| Card (a Block) | die Karte                |                                                       |
| Folding section | der aufklappbare Abschnitt |                                                     |
| Source        | die Quelle                 |                                                       |
| Result        | das Ergebnis               |                                                       |
| Check         | der Check                  |                                                       |
| Landing       | das Übernehmen             | "Workspace übernehmen"; never Landung                 |
| Draft         | der Entwurf                |                                                       |
| Page          | die Seite                  |                                                       |
| Block         | der Block                  |                                                       |
| Attachment    | der Anhang                 |                                                       |
| Date in a text | das Datum im Text         |                                                       |
| Mention       | die Erwähnung              |                                                       |
| Database      | die Datenbank              |                                                       |
| Row           | die Zeile                  |                                                       |
| Property      | die Eigenschaft            | never Spalte, which is what a Table View shows one in |
| Formula       | die Formel                 | its functions keep their English names                |
| ID            | die ID                     |                                                       |
| Other side    | die Gegenseite             | of a link; "Auch in Themen anzeigen" switches it on   |
| Button        | der Button                 | never Knopf or Schaltfläche                           |
| Rule          | die Regel                  |                                                       |
| Created, Last edited | Erstellt, Zuletzt bearbeitet | the two types that say when, and what a Property of them is called at first |
| Files         | Dateien                    | the type of a Property that holds Attachments         |
| New row button | der Button für neue Zeilen |                                                      |
| Custom block  | der eigene Block           | "eigene Ansicht" as a View                            |
| View          | die Ansicht                |                                                       |
| Condition group | die Bedingungsgruppe     | in a filter; never Gruppe alone                       |
| Group         | die Gruppe                 |                                                       |
| Sub-item      | der Untereintrag           | the Property that says whose it is: "Gehört zu"       |
| Total         | die Auswertung             | "Summe" is only the total that adds up                |
| Template      | die Vorlage                |                                                       |
| Repeat        | die Wiederholung           |                                                       |
| Task          | die Aufgabe                |                                                       |
| Dependency    | die Abhängigkeit           | the Property that says it: "Wartet auf"               |
| Sprint        | der Sprint                 | "der aktuelle", "der nächste", "der letzte Sprint"    |
| Due date      | die Fälligkeit             | "fällig am 5. Januar"                                 |
| Reminder      | die Erinnerung             |                                                       |
| Daily note    | die Tagesnotiz             |                                                       |
| Quick note    | die Schnellnotiz           |                                                       |
| Search        | die Suche                  |                                                       |
| Find in Page  | auf der Seite suchen       |                                                       |
| Find rows     | Zeilen suchen              |                                                       |
| Version       | die Version                |                                                       |
| History       | der Verlauf                |                                                       |
| Trash         | der Papierkorb             |                                                       |
| Backup        | das Backup                 | die Backups                                           |
| Loom file     | die Loom-Datei             |                                                       |
| Home | der Start | "Zum Start" |
| Inbox | der Posteingang | |
| Favorites | die Favoriten | |
| Sidebar | die Seitenleiste | |
| Window tab | der Tab | "Fenster-Tab" where Code's could be meant |
| Shortcut | das Tastenkürzel | never Shortcut or Kurzbefehl |
| Device | das Gerät | |
| Needs you | braucht dich | the status; "arbeitet" and "bereit zum Übernehmen" beside it |
| Theme         | das Design                 |                                                       |
| Appearance    | die Darstellung            | Hell, Dunkel, System                                  |
| Page style    | der Stil der Seite         | "Stil" in its menu; never Design, which is the Theme  |
| Lock          | die Sperre                 | sperren, entsperren, gesperrt; never schützen         |
| Cover         | das Titelbild              | also when it is a gradient                            |
| Embed         | die Einbettung             | what it shows is "die Website"                        |
| Look          | der Look                   | of single blocks                                      |
