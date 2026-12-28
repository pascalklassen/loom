import { createFileRoute } from "@tanstack/react-router";
import { NewChatPage } from "../../../../../../chats/chat-page.tsx";

export const Route = createFileRoute("/projects/$projectId/workspaces/$workspaceId/chats/new")({
  component: function NewWorkspaceChatRoute() {
    return <NewChatPage checkout={Route.useParams()} />;
  },
});
