import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig } from "vitest/config";

// One project per workspace package, named after the package.
const packageDirs = ["apps", "packages"].flatMap((group) =>
  readdirSync(group, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(group, entry.name)),
);

export default defineConfig({
  test: {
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
            include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
            // The server starts every child through native/loom-job.
            globalSetup: name === "@loom/server" ? [resolve("tools/scripts/loom-job.mjs")] : [],
          },
        };
      }),
      // Every Storybook story as a browser test, in each theme.
      "apps/web/vitest.config.ts",
      "apps/web/vitest.storybook-dark.config.ts",
    ],
  },
});
