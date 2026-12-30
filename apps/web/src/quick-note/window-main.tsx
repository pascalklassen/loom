// The page of the desktop app's Quick note window (quick-note.html): the box without the
// rest of Loom, so it is no window that the person has Loom open in.

// First: configures zod before any imported module builds a schema.
import "../zod-config.ts";
import "../language.ts";
import "@loom/ui/styles.css";
import { Toaster } from "@loom/ui/components/sonner";
import { followKeyboard } from "@loom/ui/lib/keyboard-focus";
import { styleScrollbars } from "@loom/ui/lib/scrollbars";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loomAttachments } from "../attachments/attachment-server.ts";
import { sendKeptFiles } from "../attachments/sending.ts";
import { RestoreGate } from "../backups/restore-gate.tsx";
import { createQueryClient } from "../rpc/query-client.ts";
import { followLanguage } from "../settings/chosen-language.ts";
import { followFormats, InChosenFormats } from "../settings/formats.ts";
import { followLook } from "../settings/look.ts";
import { QuickNoteWindow } from "./quick-note-window.tsx";

const queryClient = createQueryClient();
followLook(queryClient);
followFormats(queryClient);
followLanguage(queryClient);
followKeyboard();
styleScrollbars();
sendKeptFiles(loomAttachments);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <InChosenFormats>
        <QuickNoteWindow gate={RestoreGate} />
      </InChosenFormats>
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
);
