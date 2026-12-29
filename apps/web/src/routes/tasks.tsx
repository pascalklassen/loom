import { createFileRoute } from "@tanstack/react-router";
import { AllTasksPage } from "../tasks/all-tasks-page.tsx";

export const Route = createFileRoute("/tasks")({ component: AllTasksPage });
