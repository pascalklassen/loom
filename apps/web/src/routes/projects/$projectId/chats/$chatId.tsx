import { createFileRoute, redirect } from "@tanstack/react-router";

// A Chat is a thread in the workbench's Agent panel now (plan step 8.4). Links
// sent before, such as a push notification on a phone, still open it.
export const Route = createFileRoute("/projects/$projectId/chats/$chatId")({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/projects/$projectId",
      params: { projectId: params.projectId },
      search: { thread: params.chatId },
      replace: true,
    });
  },
});
