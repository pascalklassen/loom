import { createFileRoute } from "@tanstack/react-router";
import { ChatPage } from "../../chats/chat-page.tsx";

/** A chat across all Projects. */
export const Route = createFileRoute("/chats/$chatId")({
  component: function AllProjectsChatRoute() {
    return <ChatPage chatId={Route.useParams().chatId} checkout={null} />;
  },
});
