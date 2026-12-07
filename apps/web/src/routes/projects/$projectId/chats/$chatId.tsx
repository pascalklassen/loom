import { createFileRoute, notFound } from "@tanstack/react-router";
import { findChat, findProject } from "../../../../shell/placeholder-data.ts";
import { PlaceholderPage } from "../../../../shell/placeholder-page.tsx";

export const Route = createFileRoute("/projects/$projectId/chats/$chatId")({
  loader: ({ params }) => {
    const project = findProject(params.projectId);
    const chat = findChat(params.chatId);
    if (!project || !chat || !project.chats.includes(chat)) throw notFound();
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
