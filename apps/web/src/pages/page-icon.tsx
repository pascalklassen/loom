// A Page's icon in a list, a row or the way to it: its emoji, or a plain sign.

import { Database, FileText } from "lucide-react";

export function PageIcon({ icon, database = false }: { icon: string | null; database?: boolean }) {
  if (icon !== null) return <Emoji>{icon}</Emoji>;
  return database ? <Database aria-hidden /> : <FileText aria-hidden />;
}

/** An emoji as large as the other signs beside a name. */
export function Emoji({ children }: { children: string }) {
  return (
    <span
      aria-hidden
      className="flex size-4 shrink-0 items-center justify-center text-row leading-none"
    >
      {children}
    </span>
  );
}
