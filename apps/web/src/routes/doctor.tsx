import { createFileRoute, redirect } from "@tanstack/react-router";
import { doctorLink } from "../shell/links.ts";

// Doctor was a page of its own; its checks are a section of Settings.
export const Route = createFileRoute("/doctor")({
  beforeLoad: () => {
    throw redirect({ ...doctorLink, replace: true });
  },
});
