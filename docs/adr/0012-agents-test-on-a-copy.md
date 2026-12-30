# Agents test on a copy of the database

An agent that builds something in Loom wants to see it work. It used to write test values into the person's own Pages and take them out again, while the person was in them. The tool `try_out` does it on a copy instead: SQLite copies `loom.db` into a folder of its own, a second `Pages`, `Databases`, `Repeats` and `Reminders` run over that with a clock that can be put forward, and the agent's usual tools work on them. So a test goes through the same code as the real thing, and the instructions and the tools that change Pages all send an agent there.

## Considered options

- **The change made in a transaction that is taken back.** Rejected. The tools wait for files in between, so other writes would land in the same transaction; what is kept in memory isn't taken back; and time can't go by in it.
- **A copy of the Database as Pages that are hidden.** Rejected. Every list, search, count, reminder and sync would have to leave them out, and one that forgets to shows them. Links and Formulas into other Databases would need copies of those too.
- **Only telling agents not to.** Rejected. They test because it is right to, and with nowhere else to do it they do it in the person's Pages.

## Consequences

A copy costs disk space and time as `loom.db` grows: about 0.4 seconds for 200 MB. Each chat has one at a time, in `trials/` of the data folder, which no agent may open and which is cleared as Loom starts. What works on Pages has to take its database, its clock and whom it tells from outside, or it can't run over a copy.
