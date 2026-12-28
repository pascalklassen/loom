import { createFileRoute } from "@tanstack/react-router";
import { NewChatPage } from "../../../../chats/chat-page.tsx";

export const Route = createFileRoute("/projects/$projectId/chats/new")({
  component: function NewChatRoute() {
    return <NewChatPage checkout={Route.useParams()} />;
  },
});
