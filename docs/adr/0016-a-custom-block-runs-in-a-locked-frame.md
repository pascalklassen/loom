# A Custom block is code of Claude's in a locked frame

Claude can write a Custom block as a small web app, one file of HTML, CSS and JavaScript, and Loom runs it in a frame that can draw and nothing else. The frame has no origin of its own, no sign-in, no files and no internet. Rows come in and changes go out only through Loom, over one port, and Loom checks each request. The person chose code over fixed parts because only code makes what nobody thought of before: a habit grid, an org chart, a whiteboard. The lock is what lets such code stand next to the person's finances without anyone reading it first.

## Considered options

- **Fixed parts that Claude arranges, without code.** Rejected by the person. It needs no lock and runs in every browser, but Claude could only make what the parts allow.
- **Claude adds the view to Loom's own source.** Rejected. Each one needs a new build of Loom, and its code would run with everything the person has.
- **Blocks that only show rows.** Rejected by the person. Nothing in one could be ticked, dragged or filled in.
- **Asking the person which rights a block gets, as Notion does.** Rejected. There is one person, the lock limits every block alike, and a question that is always answered with yes protects nobody.
- **React, built for each block.** Rejected. It needs a build step and packages from the internet. Plain JavaScript runs as it is written.
- **Websites a block may reach, by a list.** Rejected. What a block reads could then leave through any of them.

## Consequences

- **It is a Page**, whose text holds the code (`packages/pages/src/block-code.ts`). So it has a history, Undo of a turn, the Trash, backups and links as any Page has, and Claude changes the code as it changes words. A Page is made as a Custom block and stays one. In another Page's text it stands as a block that holds only its id (`packages/pages/src/custom-block-in-text.ts`), so there is one code wherever it shows; there, as on its own Page, it changes no rows.
- **What it sees.** Only the rows of the Databases it is connected to, and what their Formulas give. Claude connects it to Databases its Session sees ([ADR 0007](0007-agents-see-one-project.md)); the person can connect any.
  Loom pushes the rows of one View into the frame, by the names of the Properties and their values (`packages/databases/src/block-rows.ts`); a block can't ask for others. A Property keeps the names it had, so that code written for an old one still finds it.
- **What it changes.** Values and new rows in those Databases, only for a few seconds after the person pressed or typed in the block, and no more of them than a hand makes. All that one press sets is one step of Undo, and a new row is one too. A press that takes longer, as a slow drag does, changes nothing, and Loom says so. One that is told anything out of another Project, by a link or a Formula, changes nothing (`readsElsewhere` in `packages/databases/src/block-changes.ts`): it could carry one Project's rows to another, whose chats have the web. Neither does it on its own Page or in an old Version, where the rows are only shown.
- **The policy alone isn't enough.** WebRTC gets out through a Content-Security-Policy; only the header `Connection-Allowlist` stops it, which Chromium has from version 152 on. Firefox and Safari don't know it, and so no browser on an iPhone does. A block doesn't run there, and Loom says where it does.
- **Loom's own page is part of the lock.** Its policy has no `frame-src`, so a frame may only show what is Loom's. If it ever allowed another site there, a block could lead its own frame to that site with rows in the address. A website that shows in a Page is in a frame of Loom's with a policy of its own ([ADR 0023](0023-a-website-shows-in-a-frame-of-its-own.md)), and none shows while a block runs in the same window: frames in one window can send each other messages.
- **A block that never ends** hangs by itself in the desktop window and in Chromium, which keep such a frame in a process of its own. A phone short of memory may not.
- **What comes out of a block is a stranger's word.** Loom reads each message by a schema (`packages/blocks/src/messages.ts`), and shows what it says as text only. A block hands on Esc and the keys of Search, Find, Undo and Redo, and no others: it could say of any that the person pressed it. Undo and Redo count only right after a press. It leads to a row's page only right after a press in it, and only to a row it was given.
- `e2e/block-lock.spec.ts` lets a hostile block loose in the desktop app. A new way in or out of the frame gets its attempt there.
- **Claude sees what it draws** in pictures that the desktop app takes in windows nobody sees, in the same frame (`apps/desktop/src/main/pictures.ts`). A Loom without the desktop app takes none, and Claude says that it hasn't seen the block.
- A block takes its look from the Theme's tokens, and may have colours of its own. [ADR 0006](0006-a-theme-is-values-not-css.md) stays as it is: a Theme is values, and a block isn't one.
