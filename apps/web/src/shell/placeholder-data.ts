// Stand-in Projects and Chats until the real ones arrive (plan phases 3 and 4).
// Delete this file then; nothing else should depend on its shape.

export interface PlaceholderChat {
  id: string;
  title: string;
}

export interface PlaceholderProject {
  id: string;
  name: string;
  chats: PlaceholderChat[];
}

export const placeholderProjects: PlaceholderProject[] = [
  {
    id: "loom",
    name: "loom-reimagined",
    chats: [
      { id: "c1", title: "Build the app shell" },
      { id: "c2", title: "Pick a colour theme" },
    ],
  },
  {
    id: "docs",
    name: "loom-docs",
    chats: [{ id: "c3", title: "Read the fixture tooling" }],
  },
];

export function findProject(projectId: string): PlaceholderProject | undefined {
  return placeholderProjects.find((project) => project.id === projectId);
}

export function findChat(chatId: string): PlaceholderChat | undefined {
  return placeholderProjects.flatMap((project) => project.chats).find((chat) => chat.id === chatId);
}
