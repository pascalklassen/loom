import { createFileRoute } from "@tanstack/react-router";
import { TrashPage } from "../trash/trash-page.tsx";

export const Route = createFileRoute("/trash")({ component: TrashPage });
