# An Account is a whole Claude Code config dir, and a Session keeps it

An Account is one config dir of Claude Code's, which Loom hands to it as `CLAUDE_CONFIG_DIR`. That dir holds the Account's login, and also its settings, plugins, skills, history and the files of every conversation started under it. Loom registers Accounts in its own database, and the terminal asks Loom for the Current Account's dir (`loom account:path`), so both start Claude Code the same way.

We considered sharing one config dir and swapping only the credentials, which would keep a single set of settings and plugins. Claude Code doesn't support that, and a conversation can only be resumed from the dir that holds its files: swapping logins under a shared dir would mix two subscriptions' history in one place and break the moment Claude Code changes its layout. `CLAUDE_CONFIG_DIR` is the one switch Claude Code offers, so an Account is the whole dir.

## Consequences

- A Session records the Account it started under and always continues under it, even after a switch: only that dir can resume it. An Account can't be removed while any of its Sessions is still open.
- Settings, plugins and skills are installed once per Account. `account:add --from` copies them when an Account is made; after that they drift apart.
- The Usage limit, Usage credits and Usage estimates are each Account's own, since each Account is its own subscription.
- An Account's dir never moves: a rename changes only its name, and Loom never deletes a dir when it forgets an Account.
