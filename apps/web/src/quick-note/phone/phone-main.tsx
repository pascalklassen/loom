// The Quick note's page on the phone (quick-note/index.html): the box without the rest of
// Loom, so it is no window that the person has Loom open in. It is all in one script, which
// the phone keeps: what it imports, each update sends to it.

// First: configures zod before any imported module builds a schema.
import "../../zod-config.ts";
import "../../language.ts";
import "@loom/ui/styles.css";
import { Toaster } from "@loom/ui/components/sonner";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { loomAttachments } from "../../attachments/attachment-server.ts";
import { sendKeptFiles } from "../../attachments/sending.ts";
import { createQueryClient } from "../../rpc/query-client.ts";
import { followLanguage } from "../../settings/chosen-language.ts";
import { followFormats, InChosenFormats } from "../../settings/formats.ts";
import { followLook } from "../../settings/look.ts";
import { keepThisPage } from "./new-page.ts";
import { PhoneQuickNote } from "./phone-quick-note.tsx";

const queryClient = createQueryClient();
followLook(queryClient);
followFormats(queryClient);
followLanguage(queryClient);
sendKeptFiles(loomAttachments);
keepThisPage();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* The Page is Loom's: it opens as a page of that. */}
      <InChosenFormats>
        <PhoneQuickNote onOpen={({ id }) => location.assign(`/pages/${id}`)} />
      </InChosenFormats>
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
);
