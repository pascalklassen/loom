import { Link } from "@tanstack/react-router";
import { Page } from "./page.tsx";
import { nothingHere } from "./trail.ts";

/** An address that names nothing in Loom, or something that has gone. */
export function NothingHere() {
  return (
    <Page title={nothingHere} note="This address doesn't name a place in Loom.">
      <Link to="/" className="self-start text-row text-link underline-offset-4 hover:underline">
        Go to where you were
      </Link>
    </Page>
  );
}
