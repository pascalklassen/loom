// The code of a Custom block that shows outside its own Page, or what Loom says until it is there.

import { pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { use, type ReactNode } from "react";
import { withReason } from "../failure.ts";
import { NotForThisChat, useMayDraw } from "../pages/may-draw.tsx";
import { AskClaude } from "../pages/page-chat.ts";
import { blockCodeQuery } from "./block-query.ts";
import { Failed, Starting } from "./custom-block.tsx";

export function WithCode({
  block,
  children,
}: {
  block: Page;
  children: (code: string | null) => ReactNode;
}) {
  const ask = use(AskClaude);
  const mayDraw = useMayDraw(block.id);
  const { data: code, error, refetch } = useQuery({ ...blockCodeQuery(block), enabled: mayDraw });
  if (!mayDraw) return <NotForThisChat />;
  if (code === undefined) {
    if (!error)
      return (
        <div className="min-h-24">
          <Starting waits />
        </div>
      );
    return (
      <Failed
        act={
          <Button variant="outline" onClick={() => void refetch()}>
            {t("common.tryAgain")}
          </Button>
        }
      >
        {withReason(t("blocks.notLoaded", { block: pageTitle(block) }), error)}
      </Failed>
    );
  }
  return (
    // What is asked about is the block, not only the Page around it.
    <AskClaude value={ask && ((words) => ask(words, block))}>{children(code)}</AskClaude>
  );
}
