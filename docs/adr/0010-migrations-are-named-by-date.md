# Migrations are named by when they were written

A new migration is `apps/server/src/db/migrations/YYYYMMDDhhmmss-name.sql`, by the time in UTC, and the table `loom_migrations` in `loom.db` holds the ones a file has had. The first 44 keep their numbers: `user_version` counts them, and goes on counting the dated ones, so that a Loom from before this still sees that a file is newer and keeps to its write floor.

Migrations were numbered 1, 2, 3 without a gap. Two PRs could take the same number and both be green, and `dev` no longer started once both were in; threads that worked side by side spent much of their time agreeing on numbers.

## Considered options

- **Numbers, with a check on `dev` after each merge.** Rejected. It finds the clash only once `dev` is broken, and someone still renumbers.
- **Numbers, with PRs rechecked whenever `dev` moves.** Rejected. Every merge would send the other open PRs through `fast` again, and the later one still renumbers.

## Consequences

A database runs the migrations it lacks in the order of their names, but one with an earlier date may arrive later, from a branch that landed second. So a migration builds only on what was on `dev` when it was written, or on others of its own PR. Two branches' builds can take turns on one database: each adds its own migrations, and leaves the other's.

A migration that landed is never renamed: a database would run it again.
