// Settings → Export: all of Loom's Pages at once. A Page and a Project have their own
// "Export…".

import { outsideTemplates } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { usePages } from "../pages/pages-query.ts";
import { Section } from "../settings/section.tsx";
import { askToExport } from "./export-store.ts";

export function ExportSection() {
  const all = usePages();
  const pages = all && outsideTemplates(all);
  return (
    <Section
      id="export"
      title="Export"
      note="All your Pages as Markdown files, to read without Loom. Loom can't read them back: that is what backups are for."
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={!pages?.length}
          onClick={() => askToExport({ kind: "everything" })}
        >
          Export everything…
        </Button>
      }
    >
      {pages?.length === 0 && (
        <p className="text-row text-muted-foreground">There are no Pages yet.</p>
      )}
    </Section>
  );
}
