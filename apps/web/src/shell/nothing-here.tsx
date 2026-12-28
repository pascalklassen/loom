import { Link } from "@tanstack/react-router";
import { homeLink } from "./links.ts";
import { Page } from "./page.tsx";
import { nothingHere } from "./trail.ts";

/** An address that names nothing in Loom. */
export function NothingHere() {
  return <Gone note="This address doesn't name a place in Loom." />;
}

/** The page of something that isn't there, or no longer: `note` says what. */
export function Gone({ note }: { note: string }) {
  return (
    <Page title={nothingHere} note={note}>
      <Link
        {...homeLink}
        className="self-start text-row text-link underline-offset-4 hover:underline"
      >
        Go to Home
      </Link>
    </Page>
  );
}
