# A synced block stands in full in every Page

A synced block is a node of a Page's text, `synced`, with an id and its blocks in it. Every Page that has one holds its blocks in full, and the server keeps those with one id the same: in the transaction that saves a change to one, it changes the others too (`#evenOut` in `apps/server/src/pages/pages.ts`). Which text has which is kept beside the texts (`page_synced`). There is no original: all places are alike, and the last one that goes takes the block with it.

So a Page is still one text (ADR 0008). Whatever reads one, such as Search, an export, a Version, an agent or a device without a connection, finds the synced blocks in it as any others.

## Considered options

- **The block is a Page of its own, which the others show inside their text.** Rejected. It would need an editor in an editor, with a caret, a selection, Undo and a connection of its own at each place, and everything that reads a text would have to fetch the parts from elsewhere.
- **One Page has the original and the others a copy that can only be read.** Rejected. The person writes where they are, and an original that is deleted leaves holes.

## Consequences

- **What comes into a Page follows, what is written there leads.** A block that a paste, an Undo, a Template or an agent brings into a text takes on what it says elsewhere by now. One that was in the text already and says something else after a change was written in, and the others follow.
- **A change to the others is no act of its own.** It is by the same author, but no part of their turn, so Undo is asked of the Page that was written in, and carries the rest along.
- **Going back to a Version is about one Page.** Its synced blocks stay as they are now, as long as another Page has them.
- **Pages in the Trash follow as well**, so one that is restored is not behind.
- **An agent can change a Page of another Project through a synced block**, since the person had it stand in both. It learns nothing of that Page (ADR 0007).
- **None stands in another**: one could be in itself. What is put in as one is only its blocks there.
- A Date in one reminds once, for the oldest Page that has it.
