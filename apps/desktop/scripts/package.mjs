// Packages the desktop app for the platform it runs on: an NSIS installer for
// Windows x64, a deb for Linux x64.
//
//   pnpm package [--version <x.y.z>] [--no-build]
//
// The installed app needs no node_modules: Electron main bundles what it uses,
// and the server is one bundled file. So the app folder electron-builder packs
// is staged by hand (apps/desktop/stage): main, preload and a package.json.
// The server's build (with loom-job, the file watcher's native binary and the
// migrations) and the web build go beside the archive as extra resources,
// never inside it: no system can start a program, or load an addon, from
// inside an asar archive. The `loom` command goes there too: its bundle in
// resources/cli, and its launcher in resources/bin. On Windows that is
// loom.cmd, which the installer puts on the user's PATH
// (apps/desktop/installer/loom.nsh); on Linux it is `loom`, which the deb links
// from /usr/bin/loom (apps/desktop/installer/deb-*.sh).
//
// Output: apps/desktop/release/, with the installer and the file
// electron-updater reads: on Windows the NSIS installer, its blockmap and
// latest.yml; on Linux the deb and latest-linux.yml. Nothing is published from
// here; the release workflow uploads the files.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { Arch, build, Platform } from "electron-builder";

const windows = process.platform === "win32";
if (!windows && process.platform !== "linux") fail("Loom packages on Windows and Linux only.");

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
  join(serverDist, "pdf-reader.mjs"),
  join(serverDist, "watcher-process.mjs"),
  join(serverDist, windows ? "loom-job.exe" : "loom-job"),
  join(serverDist, "parcel-watcher.node"),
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
      // A deb must name one.
      homepage: "https://github.com/pascalklassen/loom",
      type: "module",
      main: "out/main/index.js",
    },
    null,
    2,
  )}\n`,
);

// By this the server knows which Loom it is (apps/server/src/crashes/build.ts).
const releaseFile = join(stage, "release.json");
writeFileSync(releaseFile, `${JSON.stringify({ version, builtAt: new Date().toISOString() })}\n`);

// The app's icons for Linux, named as electron-builder wants them
// (<size>x<size>.png), from the installable web app's.
const icons = join(stage, "icons");
mkdirSync(icons);
for (const size of [192, 512]) {
  cpSync(join(webDist, "icons", `icon-${size}.png`), join(icons, `${size}x${size}.png`));
}

const requireFromDesktop = createRequire(join(desktop, "package.json"));
const electronVersion = requireFromDesktop("electron/package.json").version;
// The electron package names its executable, downloading it first if need be.
const electronDist = dirname(requireFromDesktop("electron"));

await build({
  targets: windows
    ? Platform.WINDOWS.createTarget(["nsis"], Arch.x64)
    : Platform.LINUX.createTarget(["deb"], Arch.x64),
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
      { from: releaseFile, to: join("server", "release.json") },
      { from: webDist, to: "web" },
      {
        from: join(desktop, "resources", "tray"),
        to: "tray",
        filter: [windows ? "tray.ico" : "tray.png"],
      },
      { from: cliDist, to: "cli", filter: ["**/*", "!**/*.map"] },
      {
        from: join(desktop, "resources", "bin"),
        to: "bin",
        filter: windows ? ["loom.cmd", "user-path.ps1"] : ["loom"],
      },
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
    linux: {
      target: [{ target: "deb", arch: ["x64"] }],
      // /opt/Loom/loom; the `loom` command is resources/bin/loom.
      executableName: "loom",
      category: "Development",
      icon: icons,
      maintainer: "Loom <loom@loom.invalid>",
      synopsis: "A personal software factory that drives Claude Code.",
    },
    deb: {
      artifactName: "Loom_${version}_amd64.${ext}",
      // electron-builder's own scripts, except that /usr/bin/loom is the command.
      afterInstall: join(desktop, "installer", "deb-after-install.sh"),
      afterRemove: join(desktop, "installer", "deb-after-remove.sh"),
    },
    // electron-updater reads this from the installed app (app-update.yml).
    // Its GitHub provider makes one range request at a time by itself.
    publish: [
      {
        provider: "github",
        owner: "pascalklassen",
        repo: "loom",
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
