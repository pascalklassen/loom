import { createFileRoute } from "@tanstack/react-router";
import { InboxPage } from "../needs-you/inbox-page.tsx";

export const Route = createFileRoute("/inbox")({ component: InboxPage });
