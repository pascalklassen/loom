# Pages live in Loom's database, and Loom keeps them safe

Pages are stored in `loom.db`, beside Projects, Workspaces and Sessions, and nowhere else. Each Page is one JSON document in the editor's own format, with the version of that format beside it; its text and links are indexed in the same transaction. The server owns the document: tabs, phones and agents send it their changes, and it puts them in order, keeps them with who made them, and passes them on. Since no other copy exists, keeping Pages safe is Loom's job: a history that never ends, a trash without a timer, and a daily backup of the whole database.

## Considered options

- **Markdown files in a folder.** Rejected, though they can be read without Loom and backed up by any tool. Markdown has no form for a Database, for Property values, or for a link that survives a rename, and none of the editors we tried gets its own Markdown back unchanged. With other programs writing the files, Loom couldn't merge edits while someone types or tell whose change to undo. An export covers reading Pages without Loom.
- **A row per block.** Rejected. The editor and its merging work on a whole document, so every save would take it apart and every read put it together again.
- **A database of their own for Pages.** Rejected. Landing moves a Task's Status in the same step that closes its Workspace, and two files can't promise that. It would let Pages be restored without chats, which history and the trash make unnecessary.
- **Yjs, which merges without a server.** Rejected. It is for editing offline on several devices, which is out of scope, and it would make its own format the stored one.
- **Emptying the trash after 30 days.** Rejected. It holds text, which costs next to nothing, and an agent may have deleted something the person misses only months later.
- **Restoring single Pages from a backup.** Rejected. That is what history and the trash are for; a backup is for a dead disk, a damaged file or a bad update.
- **Taking a Page out of every backup when it is deleted for good.** Rejected. Rewriting old backups risks the copies that are meant to be safe.

## Consequences

- **Changes merge live**, with no lock and no Save button. An agent's edit is applied as the smallest change, so it can't wipe typing the server hasn't seen yet, and is refused when the passage it names has changed since it read it. Typing that hasn't been sent stays on the device through a reload.
- **History** keeps every Version for 30 days: one per sitting of the person, one per agent turn, one for each thing Loom did itself. After that it keeps the last one of each day. Going back to a Version adds a new one. A Database's Versions include its Views. A View in another Page is part of that Page's text; an old Version shows it as it was set then, with the rows of today.
- **Undo** of an agent's turn takes back only what the agent did and never what the person did afterwards; Loom names what it left alone. It needs the single changes, which are kept for 30 days. An update that changes the document format has to carry them along, or Undo would end early.
- **The trash** holds Pages, Projects and Properties, a Property with its values. Removing a Project therefore no longer deletes its row, and never touches its repository.
- **Backups** are made once a day when something changed, and before an update migrates the database. Loom keeps 7 daily, 4 weekly and 12 monthly ones, opens each new one to check it before it removes an old one, and removes only files it made. They go beside the database and, as a second copy, into a folder the person picks. Copying `loom.db` isn't a backup, since recent changes sit in its `-wal` file; Loom uses SQLite's own backup.
- **A backup holds every Page and chat in plain form**, so whoever can open the folder can read them. The block on the database in [ADR 0007](0007-agents-see-one-project.md) covers backups too. A Page deleted for good stays in them for up to 12 months, and the dialog says so.
- **Restoring replaces everything**, after a backup of how things are. It never touches a folder or a branch: a Workspace whose Worktree is gone shows as closed, and Worktrees the backup doesn't know are listed for the person. Agents have to read a Page again before they change it.
- **Loom never starts empty by accident.** When the database is damaged, or missing while backups exist, it says so, offers the newest backup that opens, and keeps the damaged file.
