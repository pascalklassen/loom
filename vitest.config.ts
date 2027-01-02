import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig } from "vitest/config";
import FlakyAnnotations from "./tools/vitest/flaky-annotations.mjs";
import { retry, testTimeout } from "./tools/vitest/retry.mjs";

// One project per workspace package, named after the package.
const packageDirs = ["apps", "packages"].flatMap((group) =>
  readdirSync(group, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(group, entry.name)),
);

export default defineConfig({
  test: {
    // On GitHub, failures are annotated and flaky tests summarized and warned of.
    reporters: process.env.GITHUB_ACTIONS
      ? ["default", "github-actions", new FlakyAnnotations()]
      : ["default"],
    projects: [
      ...packageDirs.map((root) => {
        const { name } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
          name: string;
        };
        return {
          test: {
            name,
            root,
            environment: "node",
            retry,
            testTimeout,
            include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
            // The server starts every child through native/loom-job, and `loom serve` is it.
            globalSetup: ["@loom/server", "@loom/cli"].includes(name)
              ? [resolve("tools/scripts/loom-job.mjs")]
              : [],
          },
        };
      }),
      // The repository's own scripts.
      {
        test: {
          name: "tools",
          root: "tools",
          environment: "node",
          retry,
          include: ["**/*.test.mjs"],
        },
      },
      // Every Storybook story as a browser test, in each theme.
      "apps/web/vitest.config.ts",
      "apps/web/vitest.storybook-dark.config.ts",
    ],
  },
});
