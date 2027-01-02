// Which version an installed Loom goes on to: by what it asks for, and with
// electron-updater itself reading a public repository on GitHub, whose answers
// are stand-ins.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import electronUpdater from "electron-updater";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { lookForUpdate } from "./update-feed.ts";

/** What a Loom of this version asks for, when a newer final version is out or isn't. */
async function asked(installed: string, finalIsOut: boolean) {
  const candidatesToo: boolean[] = [];
  await lookForUpdate(installed, async (too) => {
    candidatesToo.push(too);
    return !too && finalIsOut;
  });
  return candidatesToo;
}

test("a final version looks for final versions only", async () => {
  expect(await asked("0.3.0", false)).toEqual([false]);
  expect(await asked("0.3.0", true)).toEqual([false]);
});

test("a release candidate goes on to the final version, and else to a newer candidate", async () => {
  expect(await asked("0.3.0-rc.1", true)).toEqual([false]);
  expect(await asked("0.3.0-rc.1", false)).toEqual([false, true]);
});

const releases = "https://github.com/someone/loom/releases";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "loom-update-feed-"));
  // As electron-builder writes it.
  writeFileSync(
    join(dir, "app-update.yml"),
    "owner: someone\nrepo: loom\nprovider: github\nreleaseType: draft\n",
  );
  // Nobody's token helps, or gets sent.
  vi.stubEnv("GH_TOKEN", "gho_example");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

/** What GitHub answers anyone at `url`, with these versions released, newest first. */
function publicGithub(url: string, released: string[]): string {
  const final = released.find((version) => !version.includes("-"));
  if (url === `${releases}.atom`) {
    const entries = released.map(
      (version) =>
        `<entry><link href="${releases}/tag/v${version}"/><title>Loom ${version}</title></entry>`,
    );
    return `<feed>${entries.join("")}</feed>`;
  }
  // With no final version, GitHub answers with its page of all releases.
  if (url === `${releases}/latest`) return JSON.stringify(final ? { tag_name: `v${final}` } : {});
  const version = /\/download\/v([^/]+)\/latest(-linux)?\.yml$/.exec(url)?.[1];
  if (!version || !released.includes(version)) throw new Error(`404 ${url}`);
  return `version: ${version}\nfiles:\n  - url: Loom-${version}\n    sha512: abc\npath: Loom-${version}\nsha512: abc\n`;
}

/** The version that an installed one finds, and the headers it asked GitHub with. */
async function found(installed: string, released: string[]) {
  const updater = new electronUpdater.NsisUpdater(null, {
    version: installed,
    name: "loom",
    isPackaged: true,
    appUpdateConfigPath: join(dir, "app-update.yml"),
    userDataPath: dir,
    baseCachePath: dir,
    whenReady: () => Promise.resolve(),
    relaunch: () => {},
    quit: () => {},
    onQuit: () => {},
  });
  updater.logger = null;
  updater.autoDownload = false;
  updater.on("error", () => {});
  const headers = new Set<string>();
  // Electron's own network, which a test doesn't have.
  Object.assign(updater, {
    httpExecutor: {
      request: async (options: {
        hostname: string;
        path: string;
        headers?: Record<string, string>;
      }) => {
        for (const name of Object.keys(options.headers ?? {})) headers.add(name.toLowerCase());
        return publicGithub(`https://${options.hostname}${options.path}`, released);
      },
    },
  });
  let version: string | null = null;
  await lookForUpdate(installed, async (candidatesToo) => {
    updater.allowPrerelease = candidatesToo;
    const result = await updater.checkForUpdates().catch(() => null);
    if (result?.isUpdateAvailable) version = result.updateInfo.version;
    return result?.isUpdateAvailable ?? false;
  });
  return { version, headers };
}

test("a candidate finds the next one on GitHub, before any final version is out", async () => {
  const { version } = await found("0.3.0-rc.1", ["0.3.0-rc.2", "0.3.0-rc.1"]);
  expect(version).toBe("0.3.0-rc.2");
});

test("a candidate finds its final version, even with a newer candidate out", async () => {
  const { version } = await found("0.3.0-rc.2", ["0.4.0-rc.1", "0.3.0", "0.3.0-rc.2"]);
  expect(version).toBe("0.3.0");
});

test("a final version finds the next one, and never a candidate", async () => {
  const released = ["0.5.0-rc.1", "0.4.0", "0.3.0"];
  expect((await found("0.3.0", released)).version).toBe("0.4.0");
  expect((await found("0.4.0", released)).version).toBeNull();
});

test("it asks GitHub without signing in", async () => {
  const { headers } = await found("0.3.0-rc.1", ["0.3.0-rc.2", "0.3.0-rc.1"]);
  expect(headers).toContain("accept");
  expect(headers).not.toContain("authorization");
});
