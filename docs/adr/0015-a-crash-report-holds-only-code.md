# A crash report holds only what is in Loom's code

When a screen crashes, Loom files an issue on its own GitHub repository by itself, with the person's `gh`. The repository is public and an error can quote what a Page says, so the server lets out only what it knows to be code: a message that matches one of a short list of patterns, files by their place in the repository, the route's pattern. Everything else is left out, and the ticket says so.

## Considered options

- **Send the error as it is.** Rejected. ProseMirror's and `JSON.parse`'s messages quote the text they fail on, and paths under `pnpm dev` name the person's home folder.
- **Take out what looks private.** Rejected. What is missed is public for good.
- **Ask before each report.** Rejected by the person, who wants it sent without a question.

## Consequences

- A new kind of message is left out until its pattern is added in `apps/server/src/crashes/ticket.ts`. The stack still says where it happened.
- One crash has one issue, found again by a mark in its text. A closed one is filed anew only by a newer Loom, and never once it was closed as not planned.
- Only code that is on GitHub's `dev` or `main` is reported by itself, so that half-written changes file nothing. Any other Loom offers a button.
- A production build's stack names minified code: the build has no source maps yet.
