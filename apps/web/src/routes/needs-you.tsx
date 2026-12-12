import { createFileRoute } from "@tanstack/react-router";
import { NeedsYouView } from "../needs-you/needs-you-view.tsx";
import { PageFrame } from "../workbench/page-frame.tsx";

export const Route = createFileRoute("/needs-you")({ component: NeedsYouPage });

function NeedsYouPage() {
  return (
    <PageFrame>
      <NeedsYouView />
    </PageFrame>
  );
}
