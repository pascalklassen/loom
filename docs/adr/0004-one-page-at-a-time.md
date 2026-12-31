# One page at a time; docking stays inside Code

Loom shows a sidebar with the tree and, beside it, one page: Home, a chat, a Workspace, a Project, the Inbox, Settings. Every page has a web address, and a click in the sidebar changes the page in place, so Back, Forward, a reload, a link and a notification all work the way they do on the web. Tabs, splits and drags exist only in Code, the page that shows one checkout's files and changes. This replaces "threads as tabs, between two rails", where everything opened as a dockview tab in the window.

The person reads or writes one thing at a time, and Pages, which are most of what Loom will hold, are read like documents. Tabs and rails made each of them a panel to place, name and close, and gave a phone a frame of its own. Comparing two things side by side matters in code, so docking stays there.

## Considered options

- **Keep the workbench as the window and open Pages as tabs in it.** Rejected. The way to a thing would be whichever tab it was left in, and Back would step through a layout instead of places.
- **One page, with any second one beside it on request.** Left out. A browser tab or a second window does it today. Only what goes with the page itself has a place beside it, one thing at a time: the chat about it, its history, or a row of a list on it.
- **Every row as a page in the list's place.** That was so at first, and changed on 31 December 2026. Going through twenty Tasks was open, back, open, back, and each step lost the list.
- **A tab strip over the pages.** Rejected. It repeats the tree and the Search, and has to be tidied.
- **Give each device its own last page on the server.** Rejected. A desktop and a phone are at different places at the same time; the server would send one to the other's.

## Consequences

- An address names the thing, under the Project and Workspace it is in: `/projects/<p>/workspaces/<w>/chats/<id>`. The old workbench's addresses (`?tab=`, `?thread=`, `?panel=`) lead to the page that took their place, for as long as an old notification or bookmark may name one (`apps/web/src/shell/old-addresses.ts`).
- A place without a row in the tree marks the nearest one above it (ADR 0001). The way to it is written in the top bar.
- Loom opens on Home, always. It has the last things opened as cards, so going on where the person was is one click, and what waits for them is seen first.
- Whether the sidebar shows, what is folded in it, and which things were opened last are kept per device, in the browser. The order of things and the favourites are the server's (ADR 0001).
- On Windows the top bar is the window's title bar. A page puts its own actions at the top bar's end, so nothing is stacked under it.
- Below 48rem the same sidebar is a drawer over the page; there is no phone frame of its own.
- The side place (`apps/web/src/shell/side-place.tsx`) is that place beside a page. In Code, Ask Claude opens the checkout's chat there, over the right sidebar, with the open file or the selected lines on its message box; "Add to agent context" opens it too, and tabs and lines drag onto it. The address of Code names the chat (`?chat=<id>`, or `new`), so Back closes it and a reload keeps it. A phone has no room beside a page: there it covers the page, which stays as it was. The chat has its own page as well. On a Page the chat floats over the right part instead of taking its room: a Page is laid out by its width, and a table or a text that changes its lines as a chat opens and closes loses the person's place. The Page scrolls sideways as far as it is covered. How wide the card is, is kept per device.
- A row opens there too, from any View, on a Database's page or in a Page's text (`?row=<id>`, `apps/web/src/databases/rows-beside.ts`). It floats for the same reason as the chat, and on a phone it covers the list. It is the row's whole page, with a step to the next row and the one before, in the order of the View it was opened from. A step replaces the address, so Back closes the row instead of going through all that were read. The link itself still names the row's own page: that is what Ctrl and a click, a copied address and "Open as a page" lead to, and where a link in a text, Search or a notification goes.
- The chat and the row never share the place. A row opened over a chat gives it back once it closes. A chat about the row, and the row's history, open beside the row's own page, so that what Claude does to it can be seen; closing them leads back to the list with the row beside it.
- A layout is Code's alone: each Workspace and each Project's own code has one, kept by the server, and none is saved by name. The right sidebar with Files, Changes and Search in Code is not in it; whether it shows, how wide and which of them is kept per device. A layout kept by an older Loom opens without what is a page now (`normalizeLayout`); the contract still knows those panel kinds, so it can be read.
