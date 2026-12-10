// Where the updater looks: the GitHub repository electron-builder wrote into
// the installed app's app-update.yml (apps/desktop/scripts/package.mjs). The
// repository is private, so the updater reads it with the person's token
// (docs/decisions/stack-and-tooling.md, "Packaging").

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
