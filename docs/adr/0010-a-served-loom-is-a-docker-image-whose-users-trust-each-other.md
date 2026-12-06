# A Served Loom is a Docker image whose Users trust each other

Besides the desktop app, Loom ships as a Docker image that runs `loom serve` headless on a Linux server, where several Users sign in to one Loom. Signing in follows from serving, never from a setting: the desktop app on 127.0.0.1 asks nobody, a Served Loom always asks. We chose a separate image over one binary with a switch, because a server needs Claude Code, git, gh and Node beside Loom, and an image pins them together; GitHub Actions builds it on each Release's tag and pushes it to ghcr, so Loom's own Release code stays as it is.

Users are not isolated from each other. Claude Code runs shell commands as the container's one OS user, so any User can reach any folder, any other User's Profile credentials and the database. Loom hides what isn't a User's own (their Profiles, Chats, Efforts, Maps, Triages and Retros) but cannot protect it, so a Served Loom is for people you would give a shell on that machine. An OS user or sandbox per User would be its own large piece of work.

## Consequences

- The desktop app has one implicit User that is never shown, so the same code filters by User in both, and the desktop's data belongs to it.
- A Session continues only under the Profile it started under (ADR 0003), and a Profile is one User's own, so only the User who started a piece of work drives it.
- Each User publishes with a GitHub token of their own, stored encrypted by Loom: the git pushes and `gh` calls for a piece of work use its User's token. Claude Code's Sessions never get it (ADR 0002). The desktop's implicit User has none and uses the machine's own git and gh logins.
- Claude Code is installed when the image is built and doesn't update itself in the container: a newer image brings a newer Claude Code.
- Everything Loom keeps lives on one data volume, its home; Projects are folders mounted into the container.
- A Served Loom has no Updates: its operator pulls a newer image.
