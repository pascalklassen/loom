// In the message box's place once a Workspace is over: how it ended, and that
// its chat is only there to read.

import type { Workspace } from "@loom/contract";
import { ChatColumn } from "../chats/chat-column.tsx";

export function EndedNote({ workspace }: { workspace: Workspace }) {
  const { landing, worktree } = workspace;
  return (
    <ChatColumn className="pb-4">
      <div
        role="status"
        className="flex flex-col gap-1 rounded-xl border px-3.5 py-3 text-row wrap-anywhere text-muted-foreground"
      >
        {landing ? (
          <Landed landing={landing} base={worktree?.baseBranch} />
        ) : (
          <p>Closed without landing.</p>
        )}
        {landing?.checkOverride && <p>Without a green check: “{landing.checkOverride}”</p>}
        {landing?.note && <p>{landing.note}</p>}
        {worktree?.branchKept && (
          <p>
            The branch <span className="font-mono text-code">{worktree.branch}</span> is kept.
          </p>
        )}
        {workspace.sessionId && <p>The chat stays here to read.</p>}
      </div>
    </ChatColumn>
  );
}

function Landed({
  landing,
  base,
}: {
  landing: NonNullable<Workspace["landing"]>;
  base: string | undefined;
}) {
  return (
    <p>
      Landed on <span className="font-mono text-code">{base}</span> as{" "}
      <span className="font-mono text-code text-foreground">{landing.commit.slice(0, 7)}</span>
      {landing.prUrl && (
        <>
          {" "}
          through{" "}
          <a
            href={landing.prUrl}
            target="_blank"
            rel="noreferrer"
            className="text-link underline-offset-4 hover:underline"
          >
            {landing.prUrl}
          </a>
        </>
      )}
      .
    </p>
  );
}
