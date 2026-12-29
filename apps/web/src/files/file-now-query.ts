// Where a linked file is today, as the server found it: it follows one that was moved.
// The first time that may take git a while, so a link shows what it says until then.

import type { FileNow, FileNowInput, LinkedFile } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";
import type { Checkout } from "../shell/links.ts";
import { checkoutKey, checkoutOf } from "./files-query.ts";

const copyOf = ({ projectId, workspaceId = null }: Checkout) =>
  checkoutOf({ projectId, workspaceId })!;

/** For a link in a text that is about `checkout`, whose lines said `words`. */
export const fileNowQuery = (
  { path, lines }: Pick<LinkedFile, "path" | "lines">,
  words: string | null,
  checkout: Checkout,
) =>
  orpc.files.now.queryOptions({
    input: { checkout: copyOf(checkout), path, lines, words: lines && words },
  });

/** The same at this moment, whatever the lines said; undefined while it isn't known. */
export function fileNowAt(
  queryClient: QueryClient,
  { path, lines }: LinkedFile,
  checkout: Checkout,
): FileNow | undefined {
  const copy = checkoutKey(copyOf(checkout));
  const isIt = (input: FileNowInput | undefined): boolean =>
    input?.path === path &&
    input.lines?.from === lines?.from &&
    input.lines?.to === lines?.to &&
    checkoutKey(input.checkout) === copy;
  return queryClient
    .getQueryCache()
    .findAll({
      queryKey: orpc.files.now.key(),
      predicate: ({ queryKey, state }) =>
        state.data !== undefined && isIt((queryKey[1] as { input?: FileNowInput }).input),
    })
    .map(({ state }) => state.data as FileNow)[0];
}
