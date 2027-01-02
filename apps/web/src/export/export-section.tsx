// Settings → Export and import: all of Loom's Pages at once, and a Loom file that comes in
// as Projects of its own. A Page and a Project have their own "Export…" and "Import…".

import { outsideTemplates } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { usePages } from "../pages/pages-query.ts";
import { Section } from "../settings/section.tsx";
import { askToImport } from "../import/import-store.ts";
import { askToExport } from "./export-store.ts";

export function ExportSection() {
  const all = usePages();
  const pages = all && outsideTemplates(all);
  return (
    <Section
      id="export"
      title={t("export.title")}
      note={t("export.note")}
      action={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => askToImport({ projects: "new" })}>
            {t("imports.item")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!pages?.length}
            onClick={() => askToExport({ kind: "everything" })}
          >
            {t("export.everything")}
          </Button>
        </div>
      }
    >
      {pages?.length === 0 && (
        <p className="text-row text-muted-foreground">{t("export.noPages")}</p>
      )}
    </Section>
  );
}
