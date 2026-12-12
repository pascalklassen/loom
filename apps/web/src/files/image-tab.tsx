// An image tab (docs/decisions/ui-and-editor.md, Image tabs): an image of the
// place's checkout, loaded from the server's own origin. The file's hash is
// part of the address, so a file changed on disk shows anew; a deleted one
// keeps its tab, which says so, as a file tab does.

import type { CheckoutRef } from "@loom/contract";
import type { PanelProps } from "../workbench/panels.tsx";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { DeletedFile, Note } from "./file-tab.tsx";
import { checkoutKey, checkoutOf, useFile } from "./files-query.ts";
import { useImageSource } from "./image-source.ts";
import { ImageView } from "./image-view.tsx";

export function ImageTab({ params }: PanelProps) {
  const checkout = checkoutOf(useWorkbenchPlace());
  if (!params.path) return <Note>This tab names no file.</Note>;
  if (!checkout) return <Note>Choose a Workspace or a Project to open {params.path}.</Note>;
  return <OpenImage key={checkoutKey(checkout)} checkout={checkout} path={params.path} />;
}

function OpenImage({ checkout, path }: { checkout: CheckoutRef; path: string }) {
  // Read for its hash and whether it is there; the bytes come through the image's address.
  const file = useFile(checkout, path);
  const imageSource = useImageSource();
  if (file.isPending) return <Note busy>Opening {path}…</Note>;
  if (file.isError) {
    return (
      <Note>
        {path} couldn't be opened. {file.error.message}
      </Note>
    );
  }
  if (file.data.unshown === "deleted") return <DeletedFile kind="image" path={path} />;
  return <ImageView src={imageSource(checkout, path, file.data.hash)} path={path} />;
}
