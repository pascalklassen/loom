# The tree: arranged by hand, kept on the server

The sidebar holds one tree. It lists the Projects and, under each, its open Workspaces, its Pages, its newest Chats and its code, one line each. A Workspace's line ends in a mark for its state, each state with its own shape. The person drags Projects, Workspaces and Pages into their own order, which is kept on the server, so every device shows the same tree. Something new goes on top of its like, and the tree never re-sorts itself, so a row can't move under the pointer.

A Page's row holds the Pages inside it, to any depth. A Page can be dragged anywhere a Page can go: between two rows, or onto a Page, a Workspace or a Project, where it goes on top. What is inside it goes along. It can't go into itself, nor into a closed Workspace.

Three things stay out of it, so it can be read with fifteen Projects and a hundred Pages: a Database's rows, all but a Project's three newest Chats, and closed Workspaces. The Database's Views show the first, and the Project's page lists the other two.

Over the tree stand the Favourites: the Projects, Workspaces, Pages, Chats and Code the person marked with the star, as a flat list, in the order they were marked. They are kept on the server too, stay in their place in the tree, and one that is gone from Loom isn't listed.

## Considered options

- **Sort by attention, busiest agent first.** Rejected. The mark on the row and the Inbox already point at urgent work, and an automatic sort needs an anti-jitter delay to stay usable.
- **Keep the order per device.** Rejected. Loom is one person reaching the same Projects from a desktop and a phone, so an order that differs between them reads as a bug.
- **Show the branch on a Workspace's row.** Rejected. A branch Loom makes is `<prefix>/<slug>` with the slug from the title (docs/adr/0002-new-workspace-from-a-source.md), so it would mostly repeat the title.
- **A second line for the state in words, the thread count and the Check**, as the workbench's cards have. Rejected once Pages joined the tree. The mark says whether a Workspace needs the person, and its own page says the rest.
- **List only a Project's first Pages, as with Chats.** Rejected. Chats pile up by themselves, but the person puts Pages where they are, and one that is missing from its place looks lost. Folding the Project is one click.
- **A folded "Closed" group under each Project.** Rejected for the Project's page. It only grows, and nothing in it needs the person.

## Consequences

- Every drag has a menu equivalent and a keyboard equivalent ("Move up" and "Move down", `Alt+↑` and `Alt+↓`; for a Page also "Move to…", `Alt+Shift+M`), and touch screens drag nothing.
- A place without a row of its own, such as a Task or an older Chat, marks the nearest row above it: its Database, or its Project.
- Unread is left out. Loom has no such concept yet, and adding one would need state kept per person and per device.
