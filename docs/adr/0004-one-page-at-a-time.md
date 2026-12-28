# One page at a time; docking stays inside Code

Loom shows a sidebar with the tree and, beside it, one page: Home, a chat, a Workspace, a Project, the Inbox, Settings. Every page has a web address, and a click in the sidebar changes the page in place, so Back, Forward, a reload, a link and a notification all work the way they do on the web. Tabs, splits and drags exist only in Code, the page that shows one checkout's files and changes. This replaces "threads as tabs, between two rails", where everything opened as a dockview tab in the window.

The person reads or writes one thing at a time, and Pages, which are most of what Loom will hold, are read like documents. Tabs and rails made each of them a panel to place, name and close, and gave a phone a frame of its own. Comparing two things side by side matters in code, so docking stays there.

## Considered options

- **Keep the workbench as the window and open Pages as tabs in it.** Rejected. The way to a thing would be whichever tab it was left in, and Back would step through a layout instead of places.
- **One page, with a second one beside it on request.** Left out. A browser tab or a second window does it today, and nothing in the addresses stands in its way.
- **A tab strip over the pages.** Rejected. It repeats the tree and the Search, and has to be tidied.
- **Give each device its own last page on the server.** Rejected. A desktop and a phone are at different places at the same time; the server would send one to the other's.

## Consequences

- An address names the thing, under the Project and Workspace it is in: `/projects/<p>/workspaces/<w>/chats/<id>`. The old workbench's addresses (`?tab=`, `?thread=`, `?panel=`) lead to the page that took their place, for as long as an old notification or bookmark may name one (`apps/web/src/shell/old-addresses.ts`).
- A place without a row in the tree marks the nearest one above it (ADR 0001). The way to it is written in the top bar.
- Loom opens on Home, always. It has the last things opened as cards, so going on where the person was is one click, and what waits for them is seen first.
- Whether the sidebar shows, what is folded in it, and which things were opened last are kept per device, in the browser. The order of things and the favourites are the server's (ADR 0001).
- On Windows the top bar is the window's title bar. A page puts its own actions at the top bar's end, so nothing is stacked under it.
- Below 48rem the same sidebar is a drawer over the page; there is no phone frame of its own.
- A chat and the code it is about are two pages. "Add to agent context" in Code opens the checkout's last chat with the lines on its message box; dragging from Code onto a chat needs both on the screen, so it waits for the changes inside the chat's own page (#59).
- A layout is Code's alone: each Workspace and each Project's own code has one, kept by the server, and none is saved by name. The right sidebar with Files and Changes is not in it; whether it shows, how wide and which of the two is kept per device. A layout kept by an older Loom opens without what is a page now (`normalizeLayout`); the contract still knows those panel kinds, so it can be read.
