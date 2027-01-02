# A Loom file holds Pages as they are kept

An export makes one of two things. A **Loom file** is for a Loom to import: a zip file with a JSON file for each Page, in the very form the database has it, and the Attachments beside them. Markdown is for any other program to read, and isn't imported. The Pages of a Loom file come back exactly as they were, as new ones with ids of their own.

`apps/server/src/loom-file/loom-file.ts` says what stands in the file. It goes through the same code as a duplicate (`copiesOf`, `insideCopy`), so a thing that a duplicate keeps comes back from a file too.

## Considered options

- **Reading the Markdown back.** Rejected. It has no form for Views, Formulas, types of Properties, Templates, a style or a synced block, so what comes back would only resemble the Page. Putting all of that into the Markdown would spoil it for reading.
- **Having Claude rebuild a Page from its Markdown.** Rejected as the way back. It can only guess what the file leaves out, and nobody could tell where it guessed wrong.
- **Both in one export, the Loom file within the folder of Markdown.** Rejected. Every picture would be there twice, and nobody would know which part an import wants.
- **A piece of the database as the file.** Rejected. It would bring tables the file has no business with, and a file from elsewhere would be opened as a database.
- **Keeping the ids, so that an import replaces the Page it came from.** Rejected. An old file would write over what was done since, and that Page's Versions would tell of a past it never had. Who wants the old one back has History and the Trash.
- **Versions and chats too.** Rejected. They name Sessions, Workspaces and devices of one Loom. A backup holds them, and brings back all or nothing.

## Consequences

- **What is in it:** of each Page the title, icon, text, style, width and lock, whether it is a Custom block, its values as a row, when it was made and last changed, and its place among the others. Of a Database its Properties with all their settings, its Views, its Templates with the rows they made, the last number of each ID, what Claude filled in, and whether it keeps the daily notes. Of each Project its name and instructions. Every Attachment any of them holds.
- **What isn't:** Versions, chats, Workspaces, code, and anything in the Trash, a Property there too. A Page of a Workspace comes back in the Project.
- **Ids are new, and everything in the file that names one follows:** links, Views in a text, Formulas, filters, Buttons, rules. A link to a Page outside the file still leads to it where that Page is here. Where it isn't, the dialog names it before the import. Synced blocks go on among the imported Pages and no longer with the originals.
- **The other side of a link** holds nothing itself. Where the Database that links isn't in the file, its rows come as plain links.
- **A newer file is refused.** `needs` names the last migration that older builds can't live with, as the database itself does, and a Loom without it can't import the file. Texts of an older format are migrated as they are read. A migration that changes how a setup or a value is kept raises `loomFileFormat` and brings older files up.
- **A file is anybody's.** All of it is checked as what a window sends is, and a file that doesn't fit together is refused whole. Names in the zip are looked up and never written to the disk, and nothing is unpacked beyond the size it says. The dialog says so when a Project's instructions come along, as Claude goes by them.
- **The file arrives first and is looked through, then the person sees what is in it, then its Pages are made in one act**, with one Undo. What is there stays as it is. Loom lets go of a file after an hour, or as the dialog closes.
- **Where it goes is where "Import…" was pressed.** In a Database the Pages on top become rows, and keep each value it has the same Property for; the others are named. From Settings each Project in the file becomes a new one.
- **No rule, no Repeat and no fill of Claude's** counts for what comes in, as with any import. Daily notes that come in are the daily notes only in a Loom that has none.
- It is made by hand, as any export, and no agent can make or import one.
