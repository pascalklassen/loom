# A theme is a file of values, never CSS

A theme is a JSON file with a light and a dark side: colours, and one control each for roundness, density, fonts, lines and shadows. Loom reads the values and sets its own tokens from them. So a theme can't move anything, load anything from the internet or break the app, and one file colours the interface and the code editor alike, which takes only literal colours. Every value is optional: from a page and a text colour Loom mixes the other neutral colours, and the rest falls back to its default theme.

## Considered options

- **A CSS file laid over Loom's own.** Rejected. It can set anything, so it would tie the person's themes to Loom's markup, and any change to a component could break them.
- **One file for light and another for dark.** Rejected. Fonts and roundness would be written twice, and Settings would need a theme for day and one for night.
- **Every colour required.** Rejected. Trying out a page colour would mean setting a dozen others to match.
- **Correcting or refusing colours that are hard to read.** Rejected for the person's own themes. Loom applies them as written and says in Settings which pairs miss WCAG AA. The themes Loom ships have to meet it.

## Consequences

- The names in the file are a format people's files depend on (`packages/contract/src/theme.ts`). Renaming a token in the code must not rename them.
- Loom's own look is written twice: as its theme file, and as `tokens.css`, which shows without any code having run. A test holds the two equal.
- A component takes its corners, shadows, fonts, spacing and dark colours from tokens; a value of its own is one no theme can reach.
