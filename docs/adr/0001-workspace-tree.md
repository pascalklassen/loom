# The workspace tree: arranged by hand, kept on the server

The workspace tree lists Projects and, under each, its live Workspaces as two-line cards. The person drags both into their own order. A Project's Workspace order is kept on the server, like the Project order, so every device shows the same list. A new Workspace goes on top, and the list never re-sorts itself, so a card can't move under the pointer. Closed Workspaces leave that order for a folded "Closed" group under their Project.

## Considered options

- **Sort by attention, busiest agent first.** Rejected. The "Needs you" pill and the inbox already point at urgent work, and an automatic sort needs an anti-jitter delay to stay usable.
- **Keep the order per device.** Rejected. Loom is one person reaching the same Workspaces from a desktop and a phone, so an order that differs between them reads as a bug.
- **Show the branch on the card's second line.** Rejected. A branch Loom makes is `<prefix>/<slug>` with the slug from the title (docs/adr/0002-new-workspace-from-a-source.md), so the line would mostly repeat the title; a Workspace made from an issue or a PR shows its Source's `#123` on the card instead. Line 2 shows the state in words, the thread count and the Check result instead.

## Consequences

Every drag has a menu equivalent and a keyboard equivalent ("Move up" and "Move down", `Alt+↑` and `Alt+↓`), and touch screens drag nothing. Unread is left out. Loom has no such concept yet, and adding one would need state kept per person and per device.
