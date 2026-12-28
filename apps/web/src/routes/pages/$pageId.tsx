import { createFileRoute } from "@tanstack/react-router";
import { OpenPage } from "../../pages/open-page.tsx";

export const Route = createFileRoute("/pages/$pageId")({
  component: function PageRoute() {
    const { pageId } = Route.useParams();
    // Each Page starts anew: its editor, its caret, what it waits to send.
    return <OpenPage key={pageId} pageId={pageId} />;
  },
});
