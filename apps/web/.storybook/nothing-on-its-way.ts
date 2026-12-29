import { keptFiles, letGoOf } from "../src/attachments/kept-files.ts";
import { useSending } from "../src/attachments/sending.ts";
import { useConnection } from "../src/rpc/connection.ts";

/**
 * No file of the story before is sent any more, or kept on this device, so that none
 * stands before those of the next one. Done before a story keeps files of its own.
 */
export async function nothingOnItsWay(): Promise<void> {
  // What waits for the connection looks again once that is back, and lets go of what
  // nobody waits for.
  useSending.setState({ files: {}, notKept: {} });
  useConnection.setState({ open: false });
  useConnection.setState({ open: true });
  // Each is locked until all of it has ended.
  const { held = [] } = await navigator.locks.query();
  const signal = AbortSignal.timeout(2000);
  await Promise.all(
    held
      .filter(({ name }) => name?.startsWith("loom.attachment."))
      .map(({ name }) => navigator.locks.request(name!, { signal }, () => {}).catch(() => {})),
  );
  for (const { id } of await keptFiles()) await letGoOf(id);
}
