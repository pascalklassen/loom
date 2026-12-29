// Where a linked file is today, as the server found it: it follows one that was moved.
// The first time that may take git a while, so a link shows what it says until then.

import type { FileNow, LinkedFile, LinesSaid } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";
import type { Checkout } from "../shell/links.ts";
import { checkoutOf } from "./files-query.ts";

const copyOf = ({ projectId, workspaceId = null }: Checkout) =>
  checkoutOf({ projectId, workspaceId })!;

/** For a link in a text that is about `checkout`, whose lines said `words`. */
export const fileNowQuery = (
  { path, lines }: Pick<LinkedFile, "path" | "lines">,
  words: LinesSaid | null,
  checkout: Checkout,
) =>
  orpc.files.now.queryOptions({
    input: { checkout: copyOf(checkout), path, lines, words: lines && words },
  });

/** The same at this moment; undefined while it isn't known. */
export const fileNowAt = (
  queryClient: QueryClient,
  to: LinkedFile,
  words: LinesSaid | null,
  checkout: Checkout,
): FileNow | undefined => queryClient.getQueryData(fileNowQuery(to, words, checkout).queryKey);
