# A Profile is a whole Claude Code config dir, and a Session keeps it

A Profile is one config dir of Claude Code's, which Loom hands to it as `CLAUDE_CONFIG_DIR`. That dir holds the Profile's login, and also its settings, plugins, skills, history and the files of every conversation started under it. Loom registers Profiles in its own database, and the terminal asks Loom for the Current Profile's dir (`loom profile:path`), so both start Claude Code the same way. A Profile is one User's own: on a Served Loom each User adds, logs in and switches between Profiles of their own, and has a Current Profile of their own.

This was once called an Account, with `account:*` commands. Once people sign in to a Served Loom with accounts of their own, that word would mean two things, so it became Profile everywhere, and `loom account:path` became `loom profile:path` with no alias left behind.

We considered sharing one config dir and swapping only the credentials, which would keep a single set of settings and plugins. Claude Code doesn't support that, and a conversation can only be resumed from the dir that holds its files: swapping logins under a shared dir would mix two subscriptions' history in one place and break the moment Claude Code changes its layout. `CLAUDE_CONFIG_DIR` is the one switch Claude Code offers, so a Profile is the whole dir.

## Consequences

- A Session records the Profile it started under and always continues under it, even after a switch: only that dir can resume it. A Profile can't be removed while any of its Sessions is still open.
- Settings, plugins and skills are installed once per Profile. `profile:add --from` copies them when a Profile is made; after that they drift apart.
- The Usage limit, Usage credits and Usage estimates are each Profile's own, since each Profile is its own subscription.
- A Profile's dir never moves: a rename changes only its name, and Loom never deletes a dir when it forgets a Profile.
