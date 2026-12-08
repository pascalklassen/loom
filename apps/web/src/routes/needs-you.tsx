import { createFileRoute } from "@tanstack/react-router";
import { NeedsYouView } from "../needs-you/needs-you-view.tsx";

export const Route = createFileRoute("/needs-you")({ component: NeedsYouView });
