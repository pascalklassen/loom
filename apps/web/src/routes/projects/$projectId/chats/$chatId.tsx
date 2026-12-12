import { createFileRoute, notFound } from "@tanstack/react-router";
import { ChatView } from "../../../../chats/chat-view.tsx";
import { sessionsQuery } from "../../../../chats/sessions-query.ts";
import { projectsQuery } from "../../../../projects/projects-query.ts";
import { PageFrame } from "../../../../workbench/page-frame.tsx";

export const Route = createFileRoute("/projects/$projectId/chats/$chatId")({
  loader: async ({ params, context }) => {
    const [projects, sessions] = await Promise.all([
      context.queryClient.ensureQueryData(projectsQuery),
      context.queryClient.ensureQueryData(sessionsQuery),
    ]);
    const project = projects.some((candidate) => candidate.id === params.projectId);
    const chat = sessions.some(
      (session) => session.id === params.chatId && session.projectId === params.projectId,
    );
    if (!project || !chat) throw notFound();
  },
  component: ChatPage,
});

function ChatPage() {
  const { chatId } = Route.useParams();
  // Keyed, so moving to another Chat starts from that Chat's own state.
  return (
    <PageFrame>
      <ChatView key={chatId} sessionId={chatId} />
    </PageFrame>
  );
}
