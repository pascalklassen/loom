import { createFileRoute, redirect } from "@tanstack/react-router";

// The code views diagnostics page is gone (plan step 8.18): file, diff and
// markdown tabs show the same surfaces in the workbench, which
// e2e/code.spec.ts checks. Kept as a redirect while the palette still lists it.
export const Route = createFileRoute("/code")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
