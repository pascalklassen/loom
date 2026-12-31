# Links to a Block are kept beside the text

A Link can lead to one Block of a Page. The Block gets an id only when the person copies such a Link, and the id isn't in the text: the server keeps beside it where the Block stands and what it says, and follows it through every change that is saved. So nothing else about a Page's format changes, and a Block without a Link carries nothing.

## Considered options

- **An id on every Block, in the text.** Rejected. Splitting, copying and pasting a Block make two with one id, which every window would have to notice and mend, while others write. It would be in every Version, export and answer to an agent, for a few Blocks that anyone ever links to.
- **An id in the text once it is linked to.** Rejected. Copying a Link would change the Page, with a Version and an Undo of its own, and copies would still have to lose the id.
- **The words of a heading as its address, as on a website.** Rejected. It breaks when the heading is reworded, and works for headings alone.

## Consequences

- **A Block that is moved is found by its words**, the nearest that says the same, since a move is a deletion and an insertion. One that is moved and reworded in the same save is lost.
- **A deleted Block's Link says so** and leads to its Page. Undo brings the Block back, and the Link with it.
- **A Link shows what its Block says now**, "Beds for next year › Order the seeds". An agent gets those words only where it sees the Page ([ADR 0007](0007-agents-see-one-project.md)).
- **A copy of a Page has ids of its own**, and the Links within it lead to the copy's Blocks.
