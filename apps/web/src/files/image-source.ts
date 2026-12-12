// Where an image of a checkout loads from: the server's own route
// (docs/decisions/loopback-security.md, CSP widenings). Stories, which reach
// no server, put a bundled sample in its place.

import { imageUrl, type CheckoutRef } from "@loom/contract";
import { createContext, use } from "react";

/** The address of `path` in `checkout`; `version` (the file's hash) changes it when the file does. */
export type ImageSource = (checkout: CheckoutRef, path: string, version?: string | null) => string;

export const ImageSourceContext = createContext<ImageSource>(imageUrl);

export function useImageSource(): ImageSource {
  return use(ImageSourceContext);
}
