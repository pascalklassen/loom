import { createFileRoute, notFound } from "@tanstack/react-router";
import { projectsQuery } from "../../../../projects/projects-query.ts";
import { findChat } from "../../../../shell/placeholder-data.ts";
import { PlaceholderPage } from "../../../../shell/placeholder-page.tsx";

export const Route = createFileRoute("/projects/$projectId/chats/$chatId")({
  loader: async ({ params, context }) => {
    const projects = await context.queryClient.ensureQueryData(projectsQuery);
    const project = projects.find((candidate) => candidate.id === params.projectId);
    const chat = findChat(params.chatId);
    if (!project || !chat) throw notFound();
    return { project, chat };
  },
  component: Chat,
});

function Chat() {
  const { project, chat } = Route.useLoaderData();
  return (
    <PlaceholderPage
      title={chat.title}
      note={`A Chat in ${project.name}. The transcript and composer arrive in phase 4.`}
    />
  );
}
