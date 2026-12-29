# An agent sees one Project's Pages and changes them without asking

A Session sees the Pages of its own Project, its Workspaces' included, its Source with the Pages that links to directly, and every Page the person mentions. It may change its own Project's Pages and the mentioned ones; the rest it can only read. No permission mode asks about these changes, because the person can undo them all, and an agent has no way to delete a Page for good. The Project is the limit because text an agent reads can carry instructions: a stranger's issue, read in one Project, must not reach the daily notes in another.

A question across Projects gets an All Projects chat, picked when the chat starts and fixed from then on. It sees and changes every Page, but has no shell, files, web or MCP servers besides Loom's, so what it reads has no way out.

## Considered options

- **Every Session sees every Page.** Rejected. A Workspace's agent reads strangers' text and has the web, so one bad issue could send out everything the person has written.
- **Asking before each change in "Ask" mode, as with files.** Rejected. Asking is for what can't be taken back, and a reorganisation would ask fifty times.
- **Widening a running chat to all Projects.** Rejected. Switching back would return the web to an agent that has already read everything.
- **An empty folder and a shell for Projects without a repository.** Rejected. The folder limits nothing, since a shell reaches the whole computer, and web clippings land in these Projects. Their chats get Pages, the web and the person's MCP servers.
- **Letting a Claude Code started outside Loom reach Pages.** Not in the first version. Any project's agent could read them without Loom asking, and its changes would belong to no Session.

## Consequences

- A Mention is a pick, not words: the message box sends apart from the message which Pages the person picked, and only that gives the right. A link, a name or an address that is typed, pasted, or written by an agent, a Page or a file gives nothing. The right belongs to the Session for as long as it is there. What is in the Page is asked anew at each call, so a Page moved out of it is out of reach. In an All Projects chat a Mention only says which Page is meant: it gives nothing the chat doesn't have.
- Loom checks the limit in its own tools, where it knows the Session. Claude Code's permission rules can't express it. Page text reaches the agent labelled as content, not as the person's words.
- **A shell gets around it.** An agent in a Project with a repository runs as the person, so a script it writes can open Loom's database. Loom blocks its database, its folder of Attachments, `server.json` and what Claude Code itself keeps of the chats that open no files, for Claude Code's file tools and the commands it recognises, and no more than that. What Claude Code keeps of a chat in a Project with a repository stays open to them. The sandbox that would close this doesn't run on native Windows today.
- Which tools a chat has is written down with it when it starts, and named one by one, so that neither a repository added later nor a new tool of Claude Code's adds to them. In a chat without a repository the person's own hooks still run, as in every session of theirs, and their MCP servers can do whatever they can do; the commands written in a skill don't run.
- In a chat across all Projects Claude can use Loom's own tools and ask the person a question, and nothing else. None of the person's hooks run there and none of their MCP servers are started, since each could pass on what Claude reads; what their own rules refuse or ask about still holds.
- What such a chat answers can't send anything out by itself either. A picture from elsewhere isn't loaded, and a link to another website shows its whole address and asks before it opens. No browser looks up a link's host ahead, in any chat.
- **What such a chat writes stays in Loom, not with it.** Words it copies from one Project's Page into another's are then there for that Project's chats, which may have the web. A link it puts in a Page opens as any link in a Page does.
- In both kinds of chat Claude Code still reads what the person's own `~/.claude/CLAUDE.md` imports with `@path`, since that is their own setup.
- A chat with the web can still be fooled into sending out its own Project's Pages. "Ask", the default, asks before it visits a website.
- A Formula can read Pages the Session can't see. Loom's tools then say "reads another Project" instead of giving its value ([ADR 0009](0009-one-formula-language-of-looms-own.md)).
- A View gives a Session rows only from a Database it can see, and a Session can't point a View at any other. So a spec read as the Source from another Project comes without the Tasks its View shows, until the person mentions their Database.
- A Link widens nothing beyond the Pages a Source links to. Of any other Page it leads to an agent gets the current title and no more; one that is deleted, for good or not, reads "Deleted Page" like one that was never there. It writes a Link only to a Page it sees, and leaves one that a text has already as it is. Of a file an agent gets the path, and reads it in its own checkout if it is its Project's; of a Workspace in its own Project the name, state and Result; of a chat, or a Workspace in another Project, only the name. An All Projects chat gets the state and Result of every Workspace, but only the paths of files.
- Pages have no branch. What a Workspace's agent changes in the Project's Pages applies at once and stays, even if the Workspace never lands.
- Everything the tools can change has to be undoable, removing a Property or changing a View included. A tool that can't promise that isn't given to agents.
- An agent sees an Attachment through a Page it sees, or in the message it came with. It can add one from its Worktree or from the person's message, never from a web address.
- The web app must keep refusing images from other sites, or text could leave in an image's address. For the same reason Loom's server fetches a picture only when the person pastes it from elsewhere: never for an address an agent wrote, nor for anything copied out of Loom, which an agent may have written.
