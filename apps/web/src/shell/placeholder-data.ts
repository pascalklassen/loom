// Stand-in Chats until the real ones arrive (plan phase 4). Every Project
// shows the same three. Delete this file then; nothing else should depend on
// its shape.

export interface PlaceholderChat {
  id: string;
  title: string;
}

export const placeholderChats: PlaceholderChat[] = [
  { id: "c1", title: "Build the app shell" },
  { id: "c2", title: "Pick a colour theme" },
  { id: "c3", title: "Read the fixture tooling" },
];

export function findChat(chatId: string): PlaceholderChat | undefined {
  return placeholderChats.find((chat) => chat.id === chatId);
}
