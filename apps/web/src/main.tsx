// First: configures zod before any imported module builds a schema.
import "./zod-config.ts";
import "@loom/ui/styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installKeyboardRouter } from "./keyboard/keyboard-router.ts";
import { detectPlatform } from "./keyboard/platform.ts";
import { createAppRouter } from "./router.ts";
import { followThemePreference } from "./shell/theme-preference.ts";

// Before the first render, so the first paint is in the right theme.
followThemePreference();

const queryClient = new QueryClient();
const router = createAppRouter({ queryClient });
installKeyboardRouter({ router }, detectPlatform());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
