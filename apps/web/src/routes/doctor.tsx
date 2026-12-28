import { createFileRoute } from "@tanstack/react-router";
import { DoctorPage } from "../doctor/doctor-page.tsx";

export const Route = createFileRoute("/doctor")({ component: DoctorPage });
