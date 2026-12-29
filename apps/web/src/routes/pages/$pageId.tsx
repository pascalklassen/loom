import { createFileRoute } from "@tanstack/react-router";
import { OpenPage } from "../../pages/open-page.tsx";
import { pageSearch } from "../../search.ts";

export const Route = createFileRoute("/pages/$pageId")({
  validateSearch: pageSearch,
  component: function PageRoute() {
    const { pageId } = Route.useParams();
    const { history, view, chat } = Route.useSearch();
    // Each Page starts anew: its editor, its caret, what it waits to send.
    return <OpenPage key={pageId} pageId={pageId} history={history} view={view} chat={chat} />;
  },
});
