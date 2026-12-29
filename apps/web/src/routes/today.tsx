import { createFileRoute } from "@tanstack/react-router";
import { TodayPage } from "../daily-notes/today-page.tsx";

export const Route = createFileRoute("/today")({ component: TodayPage });
