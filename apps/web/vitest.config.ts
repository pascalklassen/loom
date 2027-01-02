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
// With LOOM_SCREENSHOTS=1, each story is also compared with its reference
// image (.storybook/screenshot.ts). Only `pnpm screenshots` sets it: references
// are taken in its Linux container, and another machine draws other pixels.

import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineProject, type UserWorkspaceConfig } from "vitest/config";
import { retry } from "../../tools/vitest/retry.mjs";
import { setTouch } from "./.storybook/touch-command.ts";

const screenshots = process.env.LOOM_SCREENSHOTS === "1";
const repoRoot = join(import.meta.dirname, "..", "..");
/** The references this run's stories have, a line each: `--update` drops the others. */
const comparedFile = join(repoRoot, ".cache", "screenshots-compared");

export function storybookProject(theme: "light" | "dark"): UserWorkspaceConfig {
  return defineProject({
    plugins: [
      react({ compiler: { target: "19" } }),
      tailwindcss(),
      storybookTest({ configDir: join(import.meta.dirname, ".storybook") }),
    ],
    // Read by .storybook/preview.tsx as the starting theme.
    define: { LOOM_STORY_THEME: JSON.stringify(theme) },
    // Monaco's editor worker as one pre-bundled file (src/code/editor.worker.ts). And
    // what a run without a cache finds late: it would reload the page under its stories.
    optimizeDeps: {
      include: [
        "monaco-editor/editor/editor.worker",
        "monaco-editor/nls/lang/de.js",
        "@tiptap/pm/commands",
        "@tiptap/pm/schema-list",
      ],
    },
    test: {
      name: theme === "light" ? "storybook" : "storybook-dark",
      retry,
      // After the Node projects, not beside them: two headless Chromiums on a
      // 4-core CI runner slow the server's git tests past their timeouts.
      sequence: { groupOrder: 1 },
      // idle.ts has nobody wait for an idle browser for long.
      // touch-targets.ts draws the phone's and the tablet's stories under touch, and
      // measures their controls as a thumb meets them.
      setupFiles: [
        join(import.meta.dirname, ".storybook", "idle.ts"),
        join(import.meta.dirname, ".storybook", "touch-targets.ts"),
        ...(screenshots ? [join(import.meta.dirname, ".storybook", "screenshot.ts")] : []),
      ],
      // Storybook's plugin turns file writing off unless asked; a screenshot
      // run writes reference and diff images.
      api: { allowWrite: screenshots },
      browser: {
        enabled: true,
        headless: true,
        // Chromium draws a part of the page that changed over what is there, and an edge
        // drawn twice is a shade darker: whether it was depends on when the frames fell.
        provider: playwright(
          screenshots ? { launchOptions: { args: ["--disable-partial-raster"] } } : {},
        ),
        instances: [{ browser: "chromium" }],
        commands: { setTouch },
        expect: {
          toMatchScreenshot: {
            // `arg` is `<theme>/<story id>`; the -reference, -actual and -diff
            // images of a failure go under .cache/screenshots/.
            resolveScreenshotPath: ({ arg, ext }) => {
              mkdirSync(dirname(comparedFile), { recursive: true });
              appendFileSync(comparedFile, `${arg}${ext}\n`);
              return join(import.meta.dirname, ".storybook", "screenshots", `${arg}${ext}`);
            },
            resolveDiffPath: ({ arg, ext }) =>
              join(repoRoot, ".cache", "screenshots", `${arg}${ext}`),
          },
        },
      },
    },
  });
}

export default storybookProject("light");
