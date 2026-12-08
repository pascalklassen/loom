// Packages the desktop app as an NSIS installer for Windows x64 (plan step
// 5.8, docs/decisions/stack-and-tooling.md, "Packaging").
//
//   pnpm package [--version <x.y.z>] [--no-build]
//
// The installed app needs no node_modules: Electron main bundles what it uses,
// and the server is one bundled file. So the app folder electron-builder packs
// is staged by hand (apps/desktop/stage): main, preload and a package.json.
// The server's build (with loom-job.exe and the migrations) and the web build
// go beside the archive as extra resources, never inside it: Windows can't
// start an exe from inside an asar archive. The `loom` command goes there too
// (plan step 6.4): its bundle in resources/cli, and resources/bin with
// loom.cmd, which the installer puts on the user's PATH
// (apps/desktop/installer/loom.nsh).
//
// Output: apps/desktop/release/, with the installer, its blockmap and
// latest.yml, which electron-updater reads. Nothing is published from here;
// the release workflow uploads the files.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { build, Platform } from "electron-builder";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const desktop = join(root, "apps", "desktop");
const stage = join(desktop, "stage");
const output = join(desktop, "release");

const { values } = parseArgs({
  options: { version: { type: "string" }, "no-build": { type: "boolean", default: false } },
});
const rootPackage = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const version = values.version ?? rootPackage.version;
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) fail(`Bad version: ${version}`);

if (!values["no-build"]) {
  const result = spawnSync("pnpm", ["run", "build"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) fail("pnpm run build failed.");
}

const serverDist = join(root, "apps", "server", "dist");
const webDist = join(root, "apps", "web", "dist");
const cliDist = join(root, "apps", "cli", "dist");
for (const needed of [
  join(desktop, "out", "main", "index.js"),
  join(serverDist, "main.mjs"),
  join(serverDist, "loom-job.exe"),
  join(webDist, "index.html"),
  join(cliDist, "loom.mjs"),
]) {
  if (!existsSync(needed)) fail(`Missing ${needed}. Run pnpm build first.`);
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(join(desktop, "out"), join(stage, "out"), { recursive: true });
writeFileSync(
  join(stage, "package.json"),
  `${JSON.stringify(
    {
      name: "loom",
      productName: "Loom",
      version,
      description: "A personal software factory that drives Claude Code.",
      author: "Loom",
      type: "module",
      main: "out/main/index.js",
    },
    null,
    2,
  )}\n`,
);

const requireFromDesktop = createRequire(join(desktop, "package.json"));
const electronVersion = requireFromDesktop("electron/package.json").version;
// The electron package names its executable, downloading it first if need be.
const electronDist = dirname(requireFromDesktop("electron"));

await build({
  targets: Platform.WINDOWS.createTarget(["nsis"], 1 /* x64 */),
  publish: "never",
  config: {
    appId: "app.loom.desktop",
    productName: "Loom",
    electronVersion,
    // The Electron that pnpm installed; nothing is downloaded.
    electronDist,
    directories: { app: stage, output },
    files: ["out/**", "package.json"],
    asar: true,
    npmRebuild: false,
    nodeGypRebuild: false,
    extraResources: [
      { from: serverDist, to: "server", filter: ["**/*", "!**/*.map"] },
      { from: webDist, to: "web" },
      { from: cliDist, to: "cli", filter: ["**/*", "!**/*.map"] },
      { from: join(desktop, "resources", "bin"), to: "bin" },
    ],
    win: {
      target: [{ target: "nsis", arch: ["x64"] }],
      artifactName: "Loom-Setup-${version}.${ext}",
    },
    nsis: {
      // Per-user, no admin: the installer runs on a fresh profile as it is.
      oneClick: true,
      perMachine: false,
      deleteAppDataOnUninstall: false,
      include: join(desktop, "installer", "loom.nsh"),
      artifactName: "Loom-Setup-${version}.${ext}",
    },
    // electron-updater reads this from the installed app (app-update.yml).
    // Its GitHub provider makes one range request at a time by itself.
    publish: [
      {
        provider: "github",
        owner: "pascalklassen",
        repo: "loom-reimagined",
        releaseType: "draft",
      },
    ],
  },
});

console.log(`Packaged Loom ${version} in ${output}`);

function fail(message) {
  console.error(message);
  process.exit(1);
}
