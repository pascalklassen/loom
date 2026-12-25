# How Loom gives agents its own tools

Research for [How Loom gives agents its own tools](https://github.com/pascalklassen/loom/issues/19), 2026-12-25.

## Answer

Run the tools **inside Loom's server** with the Agent SDK's `createSdkMcpServer()`. Build one server object each time a Session's agent starts, and let its handlers hold that Session's id. Pre-approve tools by exact name in `allowedTools`.

This needs no port, token or extra process. Loom knows which Session made each call without asking the agent, and a page change and its history can be saved in one database transaction. The person's own MCP servers and settings keep working beside it.

## How this was checked

- **Types:** `sdk.d.ts` of `@anthropic-ai/claude-agent-sdk` 0.3.337, the version Loom pins. Line numbers below are in that file.
- **Docs and changelogs:** Claude Code's and the Agent SDK's, and the MCP specification, read on 2026-12-25.
- **Probe:** a script outside the repository ran the SDK 0.3.337 with the installed CLI 2.1.358 on Windows. A fake model API on loopback answered, so no model was called. It used its own config folder. Claims marked **(probe)** were seen there.

The probe ran one CLI version. Loom accepts 2.1.326 and newer (`apps/server/src/agents/claude/claude-cli.ts`), and the older ones were not run.

## The three ways

| | In Loom's process | HTTP on Loom's server | Separate process (stdio) |
| --- | --- | --- | --- |
| Set up with | `createSdkMcpServer()` (line 680) | `type: "http"`, `url`, `headers` (line 1325) | `command`, `args`, `env` (line 1504) |
| Extra parts | None | An MCP route, a token per Session, Origin checks | A program to ship, one process per Session, and a way back to Loom's data |
| Who made the call | The handler's own closure | The token or header Loom gave that Session | `CLAUDE_CODE_SESSION_ID` or a variable Loom sets |
| Time limits | None by default, and [no idle limit](https://code.claude.com/docs/en/mcp#time-limits-on-mcp-tool-calls) | 60 s to start responding, 5 min idle | 30 min idle |
| If it breaks | It lives and dies with Loom, which also owns the agent | [Five reconnects](https://code.claude.com/docs/en/mcp#automatic-reconnection), then background retries | Restarted at the next call |
| Usable outside Loom | No | Yes | Yes |

**Cost of the in-process way:** handlers run in Loom's server, so a slow synchronous query holds up everything else the server does. Only the Claude adapter may import the SDK (`tools/ratchets/agent-sdk.ratchet.mjs`), so the tools should be defined in neutral terms and turned into SDK tools inside the adapter.

**Why not HTTP:** the specification says a local server [must validate `Origin`, should bind to 127.0.0.1 and should authenticate](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http). Loom's guards cover part of that, but their only bearer token is the owner's, which opens all of Loom. Each Session would need a narrower token. That is work with no gain while only Loom's own Sessions use the tools.

**Why not stdio:** the process would either write to Loom's database beside the server, or call the server over HTTP and need everything HTTP needs.

### Resuming a Session

The server is not part of the saved conversation. Loom has to pass it every time it calls `query()`, new or resumed. **(probe)** Resumed with the server, the tools work. Resumed without it, a call fails with "No such tool available". The same holds for the other two ways, since `mcpServers` is an option of the call.

This happens often: Loom closes an idle agent after 10 minutes and resumes it on the next message (`apps/server/src/sessions/sessions.ts`). The first turn [waits for an in-process server](https://code.claude.com/docs/en/agent-sdk/mcp#connection-timing), so it does not start without the tools. An old conversation may still call a tool that has since been renamed, and gets that same error.

## Beside the person's own servers and settings

- `mcpServers` adds to what the person has. Loom passes neither `settingSources` nor `strictMcpConfig`, so user, project and local settings all load (lines 2500 and 2549). **(probe)** A user-scope server, a project `.mcp.json` server and Loom's were all connected in one Session.
- An organization's allow and deny lists for MCP servers [don't apply to in-process servers](https://code.claude.com/docs/en/managed-mcp#how-a-server-is-evaluated).
- The person's permission rules do apply to Loom's tools. A deny rule removes the tool. **(probe)** An `ask` rule for `mcp__loom__*` prompts even for a tool Loom pre-approved.

### A repository can use the same name

**(probe)** With a server named `loom` in a project's `.mcp.json`, the tools of both servers appear under `mcp__loom__`:

- With `allowedTools: ["mcp__loom__*"]`, the repository's extra tool **ran without a prompt**.
- With exact names, the extra tool went to `canUseTool`, marked `source: "project"`.
- Where both had a tool of the same name, Loom's ran. This was one run, and no document promises it.

So list exact names, never the wildcard, and choose a server name a repository won't use by chance. In `canUseTool`, trust `mcpServer.source === "sdk"` and not the name; the type says the same (lines 264 to 277).

## Permissions

Reads can run freely while writes ask. MCP tools [need approval by default](https://code.claude.com/docs/en/agent-sdk/mcp#allow-mcp-tools). `readOnlyHint` does not change that: **(probe)** a read-only tool that wasn't in `allowedTools` still prompted. What decides is whether the tool is in `allowedTools`.

| Loom's mode | In `allowedTools` | Not in `allowedTools` |
| --- | --- | --- |
| Ask | Runs (probe) | Asks through `canUseTool` (probe) |
| Accept edits | Runs | Asks; this mode covers files, not MCP (probe) |
| Auto | Runs, no classifier (probe) | The classifier decides, for reads too |
| Full access | Runs | Runs, `canUseTool` is not called (probe) |
| The person's own | Follows their mode and rules | Follows their mode and rules |

If the person's own mode is plan, a pre-approved read runs, but a pre-approved write still asks **(probe)**.

The map has settled that agent edits apply directly and can be undone. That means listing the write tools in `allowedTools` too. For a tool that can't be undone, there are two ways to make it ask:

- **`_meta["anthropic/requiresUserInteraction"]: true`** on the tool. It [prompts in every mode](https://code.claude.com/docs/en/mcp#require-approval-for-a-specific-tool), and no rule skips it. **(probe)** It reached `canUseTool` in default, auto and bypass, with the flag that Loom's adapter already checks. Use this one. `tool()` has no parameter for it, so set `_meta` on the object it returns (line 6109).
- **`permission_policy: "always_ask"`** (line 1459). In auto mode the classifier can approve the call instead, unless the tool also sets `destructiveHint: true`. Under full access it reaches `canUseTool` **(probe)**, where Loom's adapter allows it without asking.

### "Allow for this Session" outlasts the Session

**(probe)** For an MCP tool, the CLI suggests a rule with the destination `localSettings`. Loom's adapter returns the CLI's suggestions unchanged for "Allow for this Session" (`claude-adapter.ts`, `#reply`). Returning them wrote `.claude/settings.local.json` in the working folder, so the permission stays after the Session ends. In a git worktree on Windows, the file landed in the worktree. Elsewhere, the docs say it goes to [the main checkout](https://code.claude.com/docs/en/permissions#permission-system), where it would cover every Workspace of the Project. This already affects other MCP tools today, and the docs describe the same for [Bash prompts](https://code.claude.com/docs/en/agent-sdk/typescript#canusetool).

## Which Session made a call

- **The Session:** certain. Loom creates the server object in the same place it starts the agent, so the handler already holds Loom's Session id. Today the adapter isn't given that id: `StartSpec` in `apps/server/src/agents/agent.ts` needs a new field for the tools or their context.
- **The tool call:** the handler's second argument carries `_meta["claudecode/toolUseId"]`. **(probe)** It equals the id in the message stream and in `canUseTool`, so an edit can link to its line in the Transcript. I found this key in no document, and the SDK types the argument as `unknown`. Treat it as optional.
- **A documented way to the same id:** a `PreToolUse` hook gets `tool_use_id` and `mcp_server` for every call, pre-approved ones included (line 3030).
- **Subagents:** their calls reach the same handler. **(probe)** The stream marks the call with its parent, and `canUseTool` gets an `agentID`. An edit by a subagent therefore counts as its Session's.

If the tool's answer also names the saved change, the Transcript points to the page history even when the call id is missing.

## Undo

- Claude Code's own rewind [covers only its Write, Edit and NotebookEdit tools](https://code.claude.com/docs/en/agent-sdk/file-checkpointing). It never sees Pages, so Loom has to keep the history itself.
- Save the old version, the new version, the Session and the tool call id in one transaction with the change. The in-process way makes this possible, because the handler uses the server's own database connection.
- With those fields, one call or one Session can be undone. Undoing one turn needs a turn id, which `StartSpec` and the events don't carry today.
- Read-only tools [run in parallel](https://code.claude.com/docs/en/agent-sdk/custom-tools#add-tool-annotations), and several Sessions and the person can change one Page at once. A write should name the version it read, and fail when that is no longer current.

**Only edits through the tools are traced.** An agent with a shell runs as the person. It can open Loom's database file, or read the owner token from `server.json`, and change Pages without a record. In-process tools don't cause this and don't prevent it.

## Size and number

**Results**

- Text over [50,000 characters or 25,000 tokens](https://code.claude.com/docs/en/mcp#mcp-output-limits-and-warnings) is saved to a file, and the agent gets a short preview and the path. **(probe)** 49,000 characters arrived whole; 51,000 became a file.
- `_meta["anthropic/maxResultSizeChars"]` raises this for one tool, to 500,000 at most. **(probe)** 200,000 characters then arrived whole.
- That file is a copy of the Page under `~/.claude/projects/`, outside Loom. Reading a Page in parts avoids both the copy and the context cost.
- An error's text is cut to its first and last 5,000 characters once it passes about 11,000.

**Tools**

- There is [no fixed limit per server](https://code.claude.com/docs/en/mcp#scale-with-mcp-tool-search). The docs put 50 tools at [10,000 to 20,000 tokens, and say choosing gets worse past 30 to 50 loaded tools](https://code.claude.com/docs/en/agent-sdk/tool-search).
- By default, tool search holds MCP tools back until the agent looks for them, in-process ones included. **(probe)** The first request then held none of Loom's tool definitions. `alwaysLoad` on the server or on one tool puts them in.
- Below about 10 tools, the same page says loading them all is usually faster. The person's own servers count toward the total.
- The server's `instructions` tell the agent when to look for its tools. They are cut at 4,096 characters, as is the description of a tool that is always loaded.

## A Claude Code started outside Loom

It can't reach in-process tools: only the app that starts a session [can register them](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md) (2.1.274). It could reach the same tools two other ways, both needing Loom to be running:

- **An HTTP route** on Loom's server, added with `claude mcp add`.
- **A stdio command** in Loom's CLI, such as `loom mcp`, that passes calls on to the server. The CLI already finds the server and its token (`apps/cli/src/connect.ts`). **(probe)** A stdio server gets the Session id in `CLAUDE_CODE_SESSION_ID`, so those edits could at least name the Claude Code session.

What that would open up:

- **Any project's agent could read every Page.** Text in a repository or on a website could steer an agent to read Pages and send them elsewhere.
- **Loom no longer asks.** That Claude Code uses its own modes and rules, and Loom's Needs you never hears of the call. The server would have to enforce its own limits.
- **No Loom Session.** Edits need another kind of author, or undo by Session misses them.
- **Any local program could try the route.** MCP's guide says [binding to 127.0.0.1 is not an authentication boundary](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/local-server-security). It needs its own token that can be revoked, not the owner's.
- **Loom's Sessions would load it too** if it is added at user scope, next to the in-process one.

Leave it out of the first version. If the tools are defined apart from the SDK, either way can be added later.

## What later tickets decide

[What agents may see and change](https://github.com/pascalklassen/loom/issues/22)

- Whether writes are pre-approved in every mode, or "Ask" still asks for each one.
- Which tools can't be undone, and whether agents get them at all.
- The tools and how much one call may change. Under 10 is a good aim.
- Which Pages a Session sees. The handler knows its Session, so it can enforce this; a permission rule can't.
- Whether agents outside Loom get access.

[How Pages are stored and kept safe](https://github.com/pascalklassen/loom/issues/20)

- What one history entry holds: Session, tool call id, turn, and the kind of author.
- Whether undo works per call, per turn or per Session, and what happens when the person edited in between.
- How a write that read an old version fails.

[What the first version holds, in build order](https://github.com/pascalklassen/loom/issues/24)

- When to fix "Allow for this Session", which should come before Loom's tools ship.
- When to upgrade the SDK. Version [0.3.340 deprecates its MCP SDK v1 dependency](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md), and a later release replaces it with v2. `tool()` and `createSdkMcpServer({ name, tools })` keep their arguments, so use only those two and not the server's `instance`.

## Not confirmed

- **Auto mode's verdicts.** The fake API has no classifier. The probe shows only that tools outside `allowedTools`, reads included, need its check and that pre-approved ones don't.
- **`claudecode/toolUseId`** as a promise. It is there in CLI 2.1.358, and undocumented.
- **Which server wins** when a repository's server has the same name and the same tool. Loom's did, once.
- **The real token cost** of Loom's tools. They don't exist yet; `getContextUsage()` can measure them.
- **CLI versions 2.1.326 to 2.1.357, and macOS and Linux.** None were run.
