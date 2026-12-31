# A row holds a file as one text

A Property for Files holds a list of texts, one for each file: the Attachment's id, a slash and the file's name, `3f9a…e1/Hardware store.pdf`. The id is the digest of what is in the file, so a file is kept once however many rows hold it. `fileHeld` and `heldFile` (`packages/contract/src/attachment.ts`) are the only code that knows the form.

It follows ADR 0018: rows, conditions, Buttons, history, Undo, export and Claude's tools all carry a value as one text, number or list, and a list of texts is one of those already.

## Considered options

- **A list of objects with an id and a name.** Rejected, for the reason ADR 0018 gives: each of those would need a second way for this one type.
- **Only the id, with the name kept beside the Attachment.** Rejected. An Attachment has no name of its own, as the same file can be called something else in two places.
- **A block in the row's text, which the Property points at.** Rejected. A row's files would then stand in its text as well, and deleting a line there would empty a value.

## Consequences

- **What holds a file is every value and every setup.** A file stays while a row, a Button, a rule or the usual value of a Property names it, also in the Trash and in a Version. The sweep that clears files away asks `property_values` and `properties.setup` too.
- **A row holds each file once**, by its id, whatever name it comes under.
- **Nothing sorts by files.** They can be filtered by whether there are any and by what their names say, and a Formula reads their names.
- **Files stay files.** No other type becomes one, nor does it become another: no word says which file it means, and of a file only its name would be left.
- **A custom block only takes them out.** It has no file to give.
- **Search finds a row by its files**, by their names and by what a PDF says, as with those in its text.
- **Claude gives one by its path or its address**, and reads what a row holds as links, which `read` opens.
- A Loom from before this can't read such a value, so the first start of this one keeps an older one from writing to the same data.
