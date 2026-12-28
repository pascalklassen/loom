import { createFileRoute } from "@tanstack/react-router";
import { NewChatPage } from "../../../../chats/chat-page.tsx";
import { requireRepository } from "../../../../projects/projects-query.ts";

export const Route = createFileRoute("/projects/$projectId/chats/new")({
  loader: ({ params, context }) => requireRepository(context.queryClient, params.projectId),
  component: function NewChatRoute() {
    return <NewChatPage checkout={Route.useParams()} />;
  },
});
