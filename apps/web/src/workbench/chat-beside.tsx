// The checkout's chat beside its code, as Code's address names it.

import { useRouter } from "@tanstack/react-router";
import { SideChat } from "../chats/side-chat.tsx";
import { closeChat, showChat, turnToChat } from "./ask-claude.ts";
import type { CodePlace } from "./place.ts";

export function ChatBeside({ place, chat }: { place: CodePlace; chat: string }) {
  const router = useRouter();
  return (
    <SideChat
      checkout={place}
      chat={chat}
      turnTo={(other) => turnToChat(router, other)}
      started={(chatId) => showChat(router, chatId)}
      close={() => closeChat(router)}
    />
  );
}
