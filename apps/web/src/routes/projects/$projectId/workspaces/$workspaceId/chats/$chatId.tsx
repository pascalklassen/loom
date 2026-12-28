import { createFileRoute, redirect } from "@tanstack/react-router";
import { ChatPage } from "../../../../../../chats/chat-page.tsx";
import { workspaceLink } from "../../../../../../shell/links.ts";
import { workspacesQuery } from "../../../../../../workspaces/workspaces-query.ts";

/** One of a Workspace's chats. Its current one is on the Workspace's own page. */
export const Route = createFileRoute("/projects/$projectId/workspaces/$workspaceId/chats/$chatId")({
  loader: async ({ params, context: { queryClient } }) => {
    const workspaces = await queryClient.ensureQueryData(workspacesQuery);
    const workspace = workspaces.find(({ id }) => id === params.workspaceId);
    if (workspace?.sessionId === params.chatId) {
      throw redirect({ ...workspaceLink(workspace), replace: true });
    }
  },
  component: function WorkspaceChatRoute() {
    const { chatId, ...checkout } = Route.useParams();
    return <ChatPage chatId={chatId} checkout={checkout} />;
  },
});
