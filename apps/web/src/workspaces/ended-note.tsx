// In the message box's place once a Workspace is over: how it ended, and that
// its chat is only there to read.

import type { Workspace } from "@loom/contract";
import { t } from "@loom/language";
import { ChatColumn } from "../chats/chat-column.tsx";
import { Filled, slot, slots } from "../filled.tsx";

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
          <p>{t("workspaces.ended.without")}</p>
        )}
        {landing?.checkOverride && (
          <p>{t("workspaces.ended.override", { why: landing.checkOverride })}</p>
        )}
        {landing?.note && <p>{landing.note}</p>}
        {worktree?.branchKept && (
          <p>
            <Filled text={t("workspaces.ended.branchKept", { branch: slot })}>
              <span className="font-mono text-code">{worktree.branch}</span>
            </Filled>
          </p>
        )}
        {workspace.sessionId && <p>{t("workspaces.ended.chatStays")}</p>}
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
  const [first, second, third] = slots;
  return (
    <p>
      <Filled
        text={
          landing.prUrl
            ? t("workspaces.ended.landedPr", { base: first, commit: second, pr: third })
            : t("workspaces.ended.landed", { base: first, commit: second })
        }
        parts={[
          <span className="font-mono text-code">{base}</span>,
          <span className="font-mono text-code text-foreground">{landing.commit.slice(0, 7)}</span>,
          <a
            href={landing.prUrl ?? undefined}
            target="_blank"
            rel="noreferrer"
            className="text-link underline-offset-4 hover:underline"
          >
            {landing.prUrl}
          </a>,
        ]}
      />
    </p>
  );
}
