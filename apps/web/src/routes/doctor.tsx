import { createFileRoute } from "@tanstack/react-router";
import { DoctorChecks } from "../doctor/doctor-checks.tsx";
import { PlaceholderPage } from "../shell/placeholder-page.tsx";

export const Route = createFileRoute("/doctor")({ component: DoctorPage });

function DoctorPage() {
  return (
    <PlaceholderPage
      title="Doctor"
      note="What Loom needs on this machine, checked. Each problem comes with a fix."
    >
      <DoctorChecks />
    </PlaceholderPage>
  );
}
