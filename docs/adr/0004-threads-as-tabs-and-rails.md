# Threads open as tabs; two rails hold the areas and the places

A thread opens as a tab in the main area, like a file: one tab per Session, named by its title, opened from the left area's Threads panel, a link (`?thread=`), the Needs-you inbox, or the "+" right after a group's last tab, whose menu starts a new one. The Agent panel in the right area is gone from the wide workbench. A rail at each edge replaces what the top bar held: the left rail switches the left area between Workspaces, Files, Changes and Threads, one at a time, and the right rail holds Needs you (the inbox, in the right area), Doctor and Settings. The top bar keeps the palette at the window's centre. A Workspace's or a Project's own page (its header, setup, Commands) is its Overview tab, which opens when the place does and nothing else is open.

The person reads code and talks to the agent about it in turn, and a side panel held one thread at a time in a third of the window, beside a file but never beside another thread. As tabs, threads split, move and sit beside files and each other with the workbench's own drags and menus, and Back steps between them.

## Considered options

- **Keep the Agent panel, list threads inside it.** Rejected. A thread can't sit beside another thread, nor take the main area's width.
- **One Agent tab with the threads listed inside it.** Rejected. It repeats what tabs already do and costs width for the list.
- **The right rail opens the Agent.** Rejected once threads were tabs: it only brought the last one back.

## Consequences

- A layout kept by an older build opens without the Agent panel, and its left-area panels join one group (`normalizeLayout`); the `agent` kind stays in the contract for the phone, which keeps its Agent panel and its top bar.
- "Add to agent context" goes to the thread tab the main area shows, else the one open last; with none open, it opens the new-thread tab, whose composer takes the chips.
- A Project has no stored layout, so its thread tabs don't outlast leaving it, as its file tabs don't.
- The "+" menu offers only New thread until Loom has another kind of tab to start (a terminal).
