// "New" over the rows, and the arrow beside it: the Templates a row can start from.

import { insideOf, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Panel } from "@loom/ui/components/panel";
import { useRouter } from "@tanstack/react-router";
import { ChevronDown, FilePlus2 } from "lucide-react";
import { useRef, useState } from "react";
import { newTemplate } from "../pages/template-changes.ts";
import { EmptyLine, NewTemplateButton, TemplateList } from "../pages/templates.tsx";
import { pageLink } from "../shell/links.ts";

/** Marks New, where the caret goes on to from a Database's title. */
const newRowButton = { "data-new-row": "" };
export const toNewRow = () => document.querySelector<HTMLElement>("[data-new-row]")?.focus();

export function NewRowButton({
  database,
  templates,
  every,
  start,
}: {
  database: Page;
  templates: readonly Page[];
  /** The Template every new row starts from. */
  every: Page | undefined;
  /** Starts one from this Template, or with null from none; else as every row does. */
  start: (at: HTMLElement, template?: Page | null) => void;
}) {
  const router = useRouter();
  const arrow = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const from = (template: Page | null) => {
    setOpen(false);
    start(arrow.current!, template);
  };
  return (
    <span className="ml-1.5 flex gap-px">
      <Button
        size="sm-split"
        aria-label={t("databases.view.newRow")}
        {...newRowButton}
        onClick={({ currentTarget }) => start(currentTarget)}
      >
        {t("databases.view.newShort")}
      </Button>
      <Button
        ref={arrow}
        size="icon-split"
        aria-label={t("databases.view.templates")}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <ChevronDown />
      </Button>
      <Panel
        open={open}
        anchor={arrow.current}
        title={t("databases.view.templates")}
        kind="lines"
        onClose={() => setOpen(false)}
      >
        <TemplateList
          templates={templates}
          every={every}
          start={from}
          edit={(template) => void router.navigate(pageLink(template))}
        >
          <EmptyLine icon={<FilePlus2 aria-hidden />} start={() => from(null)} />
        </TemplateList>
        <NewTemplateButton size="sm" onClick={() => void newTemplate(router, insideOf(database))} />
      </Panel>
    </span>
  );
}
