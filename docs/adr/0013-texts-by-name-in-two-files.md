# What Loom says stands by name in two files, one for each language

Loom speaks US English and German. Every text the person sees is in `packages/language`, in `en.ts` and `de.ts`, grouped by the feature that says it, and i18next gives it out by its name: `t("trash.restoreNamed", { title })`. The type check holds the files together: a text that German lacks, a name that isn't there and an argument that is missing or differs are errors.

What Claude reads stays English whatever the person chose: the tools, their descriptions and their answers, as well as logs, commits and branches. So do the names of a Formula's functions. A text that both read is asked for in English by name (`inEnglish`) where Claude reads it.

## Considered options

- **A file for each feature, beside its code.** Fewer changes meet in one file. Rejected by the person, who wants one place to read and correct all that Loom says; the groups keep changes to different features apart.
- **The English text as the name** (`t("Restore")`), as Lingui and gettext have it. Rejected. Correcting the English would lose the German, and one English word can need two in German.
- **Paraglide, which makes a function of each text.** Rejected. It needs a step before every build and test, and what it saves in size counts for little in an app that is on the same computer.
- **Functions of our own instead of a library.** It works and is smaller. Rejected by the person: i18next is known, and it brings plurals and what a third language would need.

## Consequences

- A text is a whole sentence. One put together from pieces, as "Couldn't " and what failed, can't be put into German, so a feature that moves gives up such pieces.
- `t` is called where a text is shown. A constant of a module would keep the language Loom started in.
- A window speaks one language from its first render on; choosing another in Settings loads each open window anew. The browser keeps the last choice for its first render (`loom.language` in its storage).
- The server has the choice in its settings, and writes for the person and for Claude side by side. What the person reads is written within `forThePerson`, which speaks their language for that moment; everything else it says is English.
- An error the person may read is a `SpokenError`: it takes a function that says it, so that its `message`, for Claude and the logs, is English and an answer over the wire is in the person's language.
- What the server keeps as a text, such as why a Workspace stopped or what Loom did to a Task, stays in the language it was written in.
- What runs without the database reads the language from the file `language` in the data folder: the desktop app before its server is up, and a server that can't open its data.
- `tools/ratchets/texts-by-name.ratchet.mjs` refuses a text that is written into the web app's code.
- The words that Loom's icons are found by are apart, in `packages/language/src/icons`: they are thousands, only who picks an icon needs them, and the English ones are Lucide's (docs/adr/0026-an-icon-is-one-text.md).
- How numbers and dates are written is a choice of its own, not part of the language.
