// Runs every Storybook story as a test in headless Chromium, with its play
// function and an axe check (a violation fails it). This file is the light
// theme; vitest.storybook-dark.config.ts runs them again in soft dark. The root
// vitest.config.ts lists both, so `pnpm test` covers both themes:
//   pnpm exec vitest --project "storybook*" run [files...]
// Storybook's own runner (the UI's Run tests, `storybook tools test run`)
// finds this file by name and runs the light theme only: it renames the
// project it starts, so two story projects would collide.
// Storybook's Vitest plugin doesn't load vite.config.ts, so the app's CSS and
// compiler plugins are repeated here.

import { join } from "node:path";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineProject, type UserWorkspaceConfig } from "vitest/config";

export function storybookProject(theme: "light" | "dark"): UserWorkspaceConfig {
  return defineProject({
    plugins: [
      react({ compiler: { target: "19" } }),
      tailwindcss(),
      storybookTest({ configDir: join(import.meta.dirname, ".storybook") }),
    ],
    // Read by .storybook/preview.tsx as the starting theme.
    define: { LOOM_STORY_THEME: JSON.stringify(theme) },
    test: {
      name: theme === "light" ? "storybook" : "storybook-dark",
      browser: {
        enabled: true,
        headless: true,
        provider: playwright({}),
        instances: [{ browser: "chromium" }],
      },
    },
  });
}

export default storybookProject("light");
