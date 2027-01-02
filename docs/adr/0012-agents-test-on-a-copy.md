# Agents test on a copy of the database

An agent that builds something in Loom wants to see it work. It used to write test values into the person's own Pages and take them out again, while the person was in them. The tool `try_out` does it on a copy instead: SQLite copies `loom.db` into a folder of its own, a second `Pages`, `Databases`, `Repeats` and `Reminders` run over that with a clock that can be put forward, and the agent's usual tools work on them. So a test goes through the same code as the real thing, and the instructions and the tools that change Pages all send an agent there.

An agent can look at a Page of the copy as well, so that it sees how a design turns out before the person has it. The desktop app's hidden windows show the copy then, the same web app as ever. Each time, they get a key of their own in the place of the person's sign-in. By the key the server knows whose Pages to answer with: a second router runs over the copy's `Pages`, `Databases` and the rest. The key reads and changes nothing, and it is good only until the pictures are taken. A photo that the chat found on Pexels can be tried there too: it is kept with the copy and goes with it.

What worked there the agent takes over with `take_over`, by the numbers of the steps: each is done again in the person's Pages, by the same tool with the same input, with the addresses that things have there. So nothing skips what a tool checks, and the turn's Undo takes it back. The copy itself is never merged back: the person may have changed their Pages since, and made-up rows would come along. What the agent read on the copy counts as read only while the person's Pages are as they were copied.

## Considered options

- **The change made in a transaction that is taken back.** Rejected. The tools wait for files in between, so other writes would land in the same transaction; what is kept in memory isn't taken back; and time can't go by in it.
- **A copy of the Database as Pages that are hidden.** Rejected. Every list, search, count, reminder and sync would have to leave them out, and one that forgets to shows them. Links and Formulas into other Databases would need copies of those too.
- **The copy's address in the window's web address.** Rejected. Every part of the web app that asks for a Page or a picture would have to pass it on, and one that forgets to shows the person's own.
- **Only telling agents not to.** Rejected. They test because it is right to, and with nowhere else to do it they do it in the person's Pages.

## Consequences

A copy costs disk space and time as `loom.db` grows: about 0.4 seconds for 200 MB. Each chat has one at a time, in `trials/` of the data folder, which no agent may open and which is cleared as Loom starts. What works on Pages has to take its database, its clock and whom it tells from outside, or it can't run over a copy. What belongs to no Page, such as the settings and the Workspaces, is the person's own in those pictures too.
