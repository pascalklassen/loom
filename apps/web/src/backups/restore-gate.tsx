// Stands before the whole app. While Loom goes back to a backup, once it has,
// and while it has no database, it shows that instead of the app. What a page
// knew before belongs to another time, so it loads anew when Loom comes back.

import type { BackupStatus } from "@loom/contract";
import { useEffect, useState, type ReactNode } from "react";
import { useBackups } from "./backups-query.ts";
import { RestoredPage, RestoringPage, TroublePage } from "./restore-pages.tsx";

/** Names the Loom a page shows: it is another one after a restore, and once there is a database. */
const loomOf = ({ restoredAt, trouble }: BackupStatus) => `${restoredAt} ${trouble !== null}`;

const loadAnew = () => location.replace("/");

export function RestoreGate({
  children,
  onAnotherLoom = loadAnew,
}: {
  children: ReactNode;
  onAnotherLoom?: () => void;
}) {
  const status = useBackups();
  const loom = status && loomOf(status);
  const [first, setFirst] = useState(loom);
  if (first === undefined && loom !== undefined) setFirst(loom);
  const another = first !== undefined && loom !== undefined && loom !== first;
  useEffect(() => {
    if (another) onAnotherLoom();
  }, [another, onAnotherLoom]);

  if (another || status?.doing === "restoring") return <RestoringPage />;
  if (status?.trouble) {
    return <TroublePage trouble={status.trouble} restoreFailure={status.restoreFailure} />;
  }
  if (status?.restored) return <RestoredPage restored={status.restored} />;
  return children;
}
