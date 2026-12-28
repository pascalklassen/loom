import { createFileRoute } from "@tanstack/react-router";
import { ChatPage } from "../../../../chats/chat-page.tsx";

/** One of a Project's Chats. */
export const Route = createFileRoute("/projects/$projectId/chats/$chatId")({
  component: function ChatRoute() {
    const { projectId, chatId } = Route.useParams();
    return <ChatPage chatId={chatId} checkout={{ projectId }} />;
  },
});
