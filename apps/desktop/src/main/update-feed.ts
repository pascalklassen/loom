// Where the updater looks, and for which versions. Where: the GitHub repository electron-builder wrote into
// the installed app's app-update.yml (apps/desktop/scripts/package.mjs). The
// repository is private, so the updater reads it with the person's token.

export interface GithubFeed {
  owner: string;
  repo: string;
}

/** The owner and repository of a GitHub app-update.yml, or null for any other. */
export function githubFeed(appUpdateYml: string): GithubFeed | null {
  const values = new Map<string, string>();
  for (const line of appUpdateYml.split(/\r?\n/)) {
    const match = /^(\w+):\s*(.*?)\s*$/.exec(line);
    if (match) values.set(match[1] ?? "", (match[2] ?? "").replace(/^'(.*)'$/, "$1"));
  }
  const owner = values.get("owner");
  const repo = values.get("repo");
  return values.get("provider") === "github" && owner && repo ? { owner, repo } : null;
}

/**
 * Looks for a version to go on to. A release candidate asks for the newest final version
 * first and only then for a newer candidate: electron-updater, asked for both at once,
 * gives the newest candidate even when its final version is out. A final version is never
 * offered a candidate.
 *
 * @param look Looks among the final versions, or the candidates too, and says whether one is newer.
 */
export async function lookForUpdate(
  installed: string,
  look: (candidatesToo: boolean) => Promise<boolean>,
): Promise<void> {
  const found = await look(false);
  if (!found && installed.includes("-")) await look(true);
}
