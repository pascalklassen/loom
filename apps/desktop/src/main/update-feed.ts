// For which versions the updater looks.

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
