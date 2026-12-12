// An image tab (docs/decisions/ui-and-editor.md, Image tabs): an image of the
// place's checkout, loaded from the server's own origin. The file's hash is
// part of the address, so a file changed on disk shows anew; a deleted one
// keeps its tab, which says so, as a file tab does. Its zoom is in the tab's
// params, so a reopened tab shows it as it was left.

import type { CheckoutRef } from "@loom/contract";
import type { PanelProps } from "../workbench/panels.tsx";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { DeletedFile, Note } from "./file-tab.tsx";
import { checkoutKey, checkoutOf, useFile } from "./files-query.ts";
import { useImageSource } from "./image-source.ts";
import { ImageView, type Zoom } from "./image-view.tsx";

export function ImageTab({ params, setParams }: PanelProps) {
  const checkout = checkoutOf(useWorkbenchPlace());
  if (!params.path) return <Note>This tab names no file.</Note>;
  if (!checkout) return <Note>Choose a Workspace or a Project to open {params.path}.</Note>;
  return (
    <OpenImage
      key={checkoutKey(checkout)}
      checkout={checkout}
      path={params.path}
      // The layout keeps the zoom, so a reopened tab shows it again; a phone's tab keeps its own.
      zoom={
        setParams ? { zoom: params.zoom ?? "fit", onZoom: (zoom) => setParams({ zoom }) } : null
      }
    />
  );
}

function OpenImage({
  checkout,
  path,
  zoom,
}: {
  checkout: CheckoutRef;
  path: string;
  zoom: { zoom: Zoom; onZoom: (zoom: Zoom) => void } | null;
}) {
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
  return <ImageView src={imageSource(checkout, path, file.data.hash)} path={path} {...zoom} />;
}
