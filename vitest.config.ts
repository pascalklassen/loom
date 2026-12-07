import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

// One project per workspace package, named after the package.
const packageDirs = ["apps", "packages"].flatMap((group) =>
  readdirSync(group, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(group, entry.name)),
);

export default defineConfig({
  test: {
    projects: packageDirs.map((root) => {
      const { name } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
        name: string;
      };
      return {
        test: {
          name,
          root,
          environment: "node",
          include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
        },
      };
    }),
  },
});
