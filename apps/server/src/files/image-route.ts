// `GET /files/image`: an image tab's bytes (plan phase 8, image tabs), from the
// server's own origin so the page's CSP stays at `img-src 'self'`
// (docs/decisions/loopback-security.md, CSP widenings). The guards in front
// of every route have already checked the Host and the credential.

import { createHash } from "node:crypto";
import { shownImageTypeOf, type CheckoutRef } from "@loom/contract";
import type { Handler } from "hono";
import { ProjectError } from "../projects/projects.ts";
import { WorkspaceError } from "../workspaces/workspace-error.ts";
import type { CheckoutFiles } from "./checkout-files.ts";

/**
 * The response's own policy: opened on its own as a page, an SVG runs nothing
 * and has no origin. Inside an `<img>` it runs no script anyway.
 */
export const imagePolicy = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

export function serveImage(files: Pick<CheckoutFiles, "imageBytes">): Handler {
  return async (c) => {
    const { workspaceId, projectId, path } = c.req.query();
    const checkout: CheckoutRef | null = workspaceId
      ? { workspaceId }
      : projectId
        ? { projectId }
        : null;
    if (!checkout || !path) return c.text("Name a checkout and a path.", 400);
    const type = shownImageTypeOf(path);
    if (!type) return c.text(`${path} isn't an image.`, 415);
    let bytes: Buffer;
    try {
      bytes = await files.imageBytes(checkout, path);
    } catch (error) {
      if (error instanceof ProjectError || error instanceof WorkspaceError) {
        const status =
          error instanceof WorkspaceError && error.refusal === "outside-checkout"
            ? 403
            : error.reason === "not-found"
              ? 404
              : error.reason === "conflict"
                ? 409
                : 400;
        return c.text(error.message, status);
      }
      throw error;
    }
    const etag = `"${createHash("sha256").update(bytes).digest("hex")}"`;
    c.header("Content-Security-Policy", imagePolicy);
    c.header("Cache-Control", "private, no-cache");
    c.header("ETag", etag);
    if (c.req.header("if-none-match") === etag) return c.body(null, 304);
    return c.body(new Uint8Array(bytes), 200, { "Content-Type": type });
  };
}
