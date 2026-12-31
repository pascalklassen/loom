// First: configures zod before any imported module builds a schema.
import "./zod-config.ts";
// And speaks the person's language before any of it is drawn.
import "./language.ts";
import "@loom/ui/styles.css";
import { followKeyboard } from "@loom/ui/lib/keyboard-focus";
import { styleScrollbars } from "@loom/ui/lib/scrollbars";
import { QueryClientProvider } from "@tanstack/react-query";
import { CatchBoundary, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RestoreGate } from "./backups/restore-gate.tsx";
import { CrashedLoom } from "./crash/crashed.tsx";
import { rememberComponents } from "./crash/crash-report.ts";
import { host } from "./host.ts";
import { registerServiceWorker } from "./install/service-worker.ts";
import { startPresenceReporter } from "./presence/presence-reporter.ts";
import { showingSessions } from "./presence/showing.ts";
import { client, onSocketOpen } from "./rpc/client.ts";
import { createQueryClient } from "./rpc/query-client.ts";
import { installKeyboardRouter } from "./keyboard/keyboard-router.ts";
import { detectPlatform } from "./keyboard/platform.ts";
import { createAppRouter } from "./router.ts";
import { registerSettingsMutation, settingsQuery } from "./settings/settings-query.ts";
import { markCopies } from "./shell/marked-copies.ts";
import { followMouseButtons, openTab, tabsHistory } from "./shell/window-tabs.ts";
import { followLanguage } from "./settings/chosen-language.ts";
import { followFormats, InChosenFormats } from "./settings/formats.ts";
import { followLook } from "./settings/look.ts";

const queryClient = createQueryClient();
registerSettingsMutation(queryClient);
// Before the first render, so nothing renders in a look the settings have left.
followLook(queryClient);
followFormats(queryClient);
followLanguage(queryClient);
followKeyboard();
styleScrollbars();
const router = createAppRouter({
  queryClient,
  history: host.tabs ? tabsHistory() : undefined,
});
installKeyboardRouter(
  { router },
  detectPlatform(),
  () => queryClient.getQueryData(settingsQuery.queryKey)?.keybindings ?? noOverrides,
);

const noOverrides = {};
/** What crashed out here comes back only with a reload. */
const noReset = () => null;
markCopies();
registerServiceWorker(
  (path) => void router.navigate({ href: path }),
  () => client.session.openWaiting(),
);
host.tabs?.onOpen((path, behind) => openTab(path, { behind }));
followMouseButtons(router.history);
host.onOpen((path) => void router.navigate({ href: path }));
startPresenceReporter({
  send: (report) => client.presence.report(report),
  onReconnect: onSocketOpen,
  showing: showingSessions,
  system: host.system,
});

// With the editor's code, which the first paint doesn't wait for.
void import("./pages/start-sending-kept.ts").then(({ sendWhatIsKept }) => sendWhatIsKept(router));
// So that the first Page doesn't wait for its own code either.
void router.loadRouteChunk(router.routesById["/pages/$pageId"]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <CatchBoundary
        getResetKey={noReset}
        errorComponent={CrashedLoom}
        onCatch={rememberComponents}
      >
        <RestoreGate>
          <InChosenFormats>
            <RouterProvider router={router} />
          </InChosenFormats>
        </RestoreGate>
      </CatchBoundary>
    </QueryClientProvider>
  </StrictMode>,
);
