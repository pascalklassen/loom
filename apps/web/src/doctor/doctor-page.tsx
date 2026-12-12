// Doctor: what Loom needs on this machine, opened as a single tab in the
// workbench (plan step 8.3).

import { PlaceholderPage } from "../workbench/placeholder-page.tsx";
import { DoctorChecks } from "./doctor-checks.tsx";

export function DoctorPage() {
  return (
    <PlaceholderPage
      title="Doctor"
      note="What Loom needs on this machine, checked. Each problem comes with a fix."
    >
      <DoctorChecks />
    </PlaceholderPage>
  );
}
