# Every Page has one place, always inside a Project

A Page sits in exactly one place: directly in a Project, or in a Workspace, a Database or another Page that itself sits in one. A Database is a Page too, and its rows are the Pages directly in it. So there is one tree, one answer to where a Page is and what deleting it takes along, and a Project can be the limit on what an agent sees. To make room for Pages that have nothing to do with code, a Project no longer needs a git repository.

## Considered options

- **A second area for Pages outside every Project**, as Notion has beside its teamspaces. Rejected. Daily notes or a reading list fit in a Project without a repository, and a second area would need its own rules for the tree, for chats and for what agents see.
- **One Page listed in several places.** Rejected. Moving, deleting and limiting what agents see would all need to know which place is meant. A Page is linked from other places instead, and a View shows a Database's rows anywhere.
- **Rows that are only values, as in a spreadsheet.** Rejected. A Task couldn't hold its own notes or start a Workspace, and a book couldn't hold the notes on it.
- **One Tasks Database for all Projects, with a Project Property.** Rejected. A Task's Project is already where it sits. Each Project keeps its own Tasks, and one built-in list gathers the open ones.

## Consequences

- Pages exist only in Loom, so removing a Project no longer costs nothing: Loom says how many Pages go with it, and they can be restored.
- A Template is a Page as well, and its place is directly in the Project or the Database it is for. So it is opened, written in, kept and deleted like any other. The tree, Search, links, Views and whatever else lists Pages or reckons with them leave it out, with all that is in it. A link from one Page in a Template to another in it leads, in a copy, to the copy.
- Loom's own Templates (Tasks, Daily notes, Reading list) are no Pages but code (`packages/databases/src/loom-templates.ts`): so they can't be edited, are in no Project, and change with Loom. What one makes is an ordinary Database that keeps no word of it, so a later Loom changes none that was made before.
- A closed Workspace keeps its Pages, readable, until the person moves them.
- Whatever reads a Project's repository has to cope with a Project that has none.
