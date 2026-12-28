import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { homeLink } from "./links.ts";
import { Page } from "./page.tsx";
import { nothingHere } from "./trail.ts";

/** An address that names nothing in Loom. */
export function NothingHere() {
  return <Gone note="This address doesn't name a place in Loom." />;
}

/**
 * The page of something that isn't there, or no longer: `note` says what, `title` what
 * it was called where that is known, `children` what is left of it.
 */
export function Gone({
  title = nothingHere,
  note,
  children,
}: {
  title?: string;
  note: string;
  children?: ReactNode;
}) {
  return (
    <Page title={title} note={note}>
      {children}
      <Link
        {...homeLink}
        className="flex items-center self-start text-row text-link underline-offset-4 hover:underline touch:min-h-11"
      >
        Go to Home
      </Link>
    </Page>
  );
}
