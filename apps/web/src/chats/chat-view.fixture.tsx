import { defineFixture } from "@loom/ui/lib/fixture";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { loadHighlighter } from "../code/highlighter.ts";
import { ChatView } from "./chat-view.tsx";
import { sampleSessions, sampleTranscripts } from "./chat-samples.ts";
import { TranscriptStoreContext } from "./transcript-store.ts";

/** A Chat that waits on an approval, with every kind of Transcript row. */
export const chatView = defineFixture({
  width: 900,
  setup: async () => void (await loadHighlighter()),
  render: () => (
    <QueryClientProvider client={new QueryClient()}>
      <TranscriptStoreContext value={sampleTranscripts()}>
        <div className="flex h-[900px] flex-col overflow-hidden rounded-lg border">
          <ChatView sessionId={sampleSessions[0]!.id} />
        </div>
      </TranscriptStoreContext>
    </QueryClientProvider>
  ),
});

/** A Chat cut off by a restart, offering Resume. */
export const interruptedChat = defineFixture({
  width: 900,
  render: () => (
    <QueryClientProvider client={new QueryClient()}>
      <TranscriptStoreContext value={sampleTranscripts()}>
        <div className="flex h-[420px] flex-col overflow-hidden rounded-lg border">
          <ChatView sessionId={sampleSessions[2]!.id} />
        </div>
      </TranscriptStoreContext>
    </QueryClientProvider>
  ),
});
