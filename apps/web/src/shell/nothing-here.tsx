import { Link } from "@tanstack/react-router";
import { homeLink } from "./links.ts";
import { Page } from "./page.tsx";

/** An address that names nothing in Loom, or something that has gone. */
export function NothingHere() {
  return (
    <Page title="Nothing here" note="This address doesn't name a place in Loom.">
      <Link
        {...homeLink}
        className="self-start text-row text-link underline-offset-4 hover:underline"
      >
        Go to Home
      </Link>
    </Page>
  );
}
