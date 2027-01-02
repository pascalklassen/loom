// `pnpm screenshots`: compare every Storybook story, in light and soft dark,
// with its reference image in apps/web/.storybook/screenshots/.
//
//   pnpm screenshots            compare; a failure's images go to .cache/screenshots/
//   pnpm screenshots --update   take the references again from the stories as they are
//   pnpm screenshots --shard 1/4   compare a share of them, as each of CI's machines does
//   pnpm screenshots --update --shard 1/4   take a share again, into .cache/screenshots-updated/
//
// The references are taken by CI: .github/workflows/pictures.yml, each night
// and by hand, opens a PR with the ones that changed. No other PR brings any.
//
// It runs in the Linux container of docker/screenshots.Dockerfile, here and in
// CI, so a reference reads the same pixels on every machine. It needs Docker.
// The container gets a copy of the working tree (tracked and untracked files,
// not ignored ones), so uncommitted changes count. --update writes only the
// references that no longer match, and drops those of deleted stories.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

/** The Node the image installs: the major version `engines` allows. */
const nodeVersion = "24.20.0";

const repoRoot = join(import.meta.dirname, "..", "..");
const cacheDir = join(repoRoot, ".cache", "screenshots");

const { values } = parseArgs({
  options: { update: { type: "boolean", default: false }, shard: { type: "string" } },
});
if (values.shard !== undefined && !/^\d+\/\d+$/.test(values.shard)) {
  fail(`--shard is written as 1/4, not ${values.shard}.`);
}

const lockfile = readFileSync(join(repoRoot, "pnpm-lock.yaml"), "utf8");
const playwrightVersion = /^ {2}playwright@(\d+\.\d+\.\d+):$/m.exec(lockfile)?.[1];
if (playwrightVersion === undefined) fail("No playwright version in pnpm-lock.yaml.");
const { packageManager } = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
const pnpmVersion = /^pnpm@(.+)$/.exec(packageManager)?.[1];
if (pnpmVersion === undefined) fail(`packageManager is ${packageManager}, not pnpm.`);

// Built from stdin with no context; Docker's cache makes a rebuild instant.
const image = `loom-screenshots:${playwrightVersion}-node${nodeVersion}-pnpm${pnpmVersion}`;
run(
  "docker",
  [
    "build",
    "--quiet",
    "--tag",
    image,
    ...[
      "PLAYWRIGHT_VERSION",
      playwrightVersion,
      "NODE_VERSION",
      nodeVersion,
      "PNPM_VERSION",
      pnpmVersion,
    ].flatMap((value, index, all) =>
      index % 2 === 0 ? ["--build-arg", `${value}=${all[index + 1]}`] : [],
    ),
    "-",
  ],
  { input: readFileSync(join(repoRoot, "docker", "screenshots.Dockerfile")) },
);

// What the container copies: the working tree as git sees it, less deletions.
const files = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
  cwd: repoRoot,
  encoding: "utf8",
})
  .stdout.split("\0")
  .filter((file) => file !== "" && existsSync(join(repoRoot, file)));
mkdirSync(cacheDir, { recursive: true });
writeFileSync(join(cacheDir, "files"), `${files.join("\0")}\0`);

const references = "apps/web/.storybook/screenshots";
// A share knows nothing of the other stories, so it leaves the references alone.
const updated = values.shard === undefined ? references : ".cache/screenshots-updated";
const container = String.raw`
set -uo pipefail
mkdir /work
tar -C /repo --null -T /repo/.cache/screenshots/files -cf - | tar -C /work -xf - || exit 1
cd /work
pnpm install --frozen-lockfile --config.store-dir=/pnpm-store > /tmp/install.log 2>&1 \
  || { cat /tmp/install.log; exit 1; }
# One theme after the other: Vitest shares files out by their path, which both themes have,
# so of a file on the edge of two shares one theme ran twice and the other not at all.
status=0
for theme in storybook storybook-dark; do
  LOOM_SCREENSHOTS=1 pnpm exec vitest run --project $theme $([ "$UPDATE" = 1 ] && echo --update) $([ -n "$SHARD" ] && echo "--shard=$SHARD") || status=1
done
if [ "$UPDATE" = 1 ]; then
  # A story that failed was never compared: its reference would look like a deleted story's.
  [ $status = 0 ] || exit $status
  sort -u .cache/screenshots-compared > /tmp/compared
  rm -rf /repo/${updated} && mkdir -p /repo/${updated} || exit 1
  tar -C ${references} -T /tmp/compared -cf - | tar -C /repo/${updated} -xf - || exit 1
else
  find /repo/.cache/screenshots -mindepth 1 -maxdepth 1 -type d -exec rm -rf {} +
  [ -d .cache/screenshots ] && cp -r .cache/screenshots/. /repo/.cache/screenshots/
fi
exit $status
`;

const result = spawnSync(
  "docker",
  [
    "run",
    "--rm",
    "--volume",
    `${repoRoot}:/repo`,
    // pnpm's store outlives the container, so a second run installs quickly.
    "--volume",
    "loom-pnpm-store:/pnpm-store",
    "--env",
    `UPDATE=${values.update ? 1 : 0}`,
    "--env",
    `SHARD=${values.shard ?? ""}`,
    // Vitest never writes a reference under CI, only compares.
    "--env",
    `CI=${values.update ? "" : "1"}`,
    // One story too slow for its time would leave every picture as it was.
    "--env",
    "LOOM_RETRY=1",
    // Chromium needs more shared memory than Docker's default 64 MB.
    "--ipc=host",
    image,
    "bash",
    "-c",
    container,
  ],
  { stdio: "inherit" },
);

if (result.status === 0) {
  console.log(
    values.update
      ? `References written to ${updated}/.`
      : `Every story${values.shard ? ` of ${values.shard}` : ""} matches its reference.`,
  );
} else if (values.update) {
  console.error("\nA story failed (see above), so no reference was changed.");
} else {
  console.error(
    "\nA story failed (see above). When it differs from its reference, its -reference, -actual and -diff images" +
      " are in .cache/screenshots/. If that change is intended, merge the PR of the `pictures` workflow first.",
  );
}
process.exit(result.status ?? 1);

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ input?: Buffer }} [options]
 */
function run(command, args, options = {}) {
  const child = spawnSync(command, args, {
    cwd: repoRoot,
    input: options.input,
    stdio: [options.input ? "pipe" : "inherit", "inherit", "inherit"],
  });
  if (child.error)
    fail(`${command} didn't start: ${child.error.message}. Is Docker installed and running?`);
  if (child.status !== 0) process.exit(child.status ?? 1);
}

/** @param {string} message @returns {never} */
function fail(message) {
  console.error(message);
  process.exit(1);
}
