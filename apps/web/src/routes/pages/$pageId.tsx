import { createFileRoute } from "@tanstack/react-router";
import { OpenPage } from "../../pages/open-page.tsx";
import { pageSearch } from "../../search.ts";

export const Route = createFileRoute("/pages/$pageId")({
  validateSearch: pageSearch,
  // The page before it stays until this one can be drawn whole. A link that the pointer
  // rests on has it fetched (router.ts), also once more after a while.
  loader: {
    handler: async ({ params: { pageId }, context: { queryClient } }) => {
      const { opensWith } = await import("../../pages/pages-ahead.ts");
      await opensWith(queryClient, pageId);
    },
    staleReloadMode: "blocking",
  },
  preloadStaleTime: 0,
  component: function PageRoute() {
    const { pageId } = Route.useParams();
    const search = Route.useSearch();
    // Each Page starts anew: its editor, its caret, what it waits to send.
    return <OpenPage key={pageId} pageId={pageId} {...search} />;
  },
});
