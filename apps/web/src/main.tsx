// First: configures zod before any imported module builds a schema.
import "./zod-config.ts";
import "@loom/ui/styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RestoreGate } from "./backups/restore-gate.tsx";
import { host } from "./host.ts";
import { registerServiceWorker } from "./install/service-worker.ts";
import { startPresenceReporter } from "./presence/presence-reporter.ts";
import { showingSessions } from "./presence/showing.ts";
import { client, onSocketOpen } from "./rpc/client.ts";
import { installKeyboardRouter } from "./keyboard/keyboard-router.ts";
import { detectPlatform } from "./keyboard/platform.ts";
import { createAppRouter } from "./router.ts";
import { registerSettingsMutation, settingsQuery } from "./settings/settings-query.ts";
import { followThemeSetting } from "./settings/theme.ts";

const queryClient = new QueryClient();
registerSettingsMutation(queryClient);
// Before the first render, so nothing renders in a theme the setting has left.
followThemeSetting(queryClient);
const router = createAppRouter({ queryClient });
installKeyboardRouter(
  { router },
  detectPlatform(),
  () => queryClient.getQueryData(settingsQuery.queryKey)?.keybindings ?? noOverrides,
);

const noOverrides = {};
registerServiceWorker(
  (path) => void router.navigate({ href: path }),
  () => client.session.openWaiting(),
);
startPresenceReporter({
  send: (report) => client.presence.report(report),
  onReconnect: onSocketOpen,
  showing: showingSessions,
  system: host.system,
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RestoreGate>
        <RouterProvider router={router} />
      </RestoreGate>
    </QueryClientProvider>
  </StrictMode>,
);
