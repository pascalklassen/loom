/**
 * The `latest.json` installed Looms read to find their Updates. Tauri's updater fetches it from the
 * newest Release on GitHub, then downloads the installer it names and checks its signature.
 */

/** `owner/name` of a GitHub remote, from its SSH or HTTPS URL; null for any other host. */
export function githubRepository(remote) {
    const match = remote.trim().match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);

    return match ? match[1] : null;
}

/** The updater's manifest for one Windows installer, as Tauri's updater reads it. */
export function latestJson({ version, notes, signature, repository, installer, date }) {
    return {
        version,
        notes,
        pub_date: date.toISOString(),
        platforms: {
            'windows-x86_64': {
                signature: signature.trim(),
                url: `https://github.com/${repository}/releases/download/v${version}/${installer}`,
            },
        },
    };
}
