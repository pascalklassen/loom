// "Set up" in the "…" of a button for new rows: what it says, what it asks for, in order, and
// which Template its rows start from. Each change counts at once, and is one to undo in the Page.

import {
  maxNewRowAsks,
  maxNewRowLabel,
  pageTitle,
  type DatabaseSetup,
  type NewRowSettings,
  type Page,
} from "@loom/contract";
import { newRowAsks, newRowLabel, newRowProperties } from "@loom/databases";
import { t } from "@loom/language";
import { Input } from "@loom/ui/components/input";
import { Panel } from "@loom/ui/components/panel";
import { useState } from "react";
import { Picker } from "../databases/picker.tsx";
import { PropertyLines } from "../databases/property-lines.tsx";
import { inFrontOf } from "../databases/use-drag-order.tsx";

export function NewRowSetup({
  at,
  close,
  button,
  setup,
  database,
  templates,
  every,
  change,
}: {
  /** Null while it is shut. */
  at: HTMLElement | null;
  close: () => void;
  button: NewRowSettings;
  setup: DatabaseSetup;
  database: Page;
  templates: readonly Page[];
  /** The Template every new row starts from. */
  every: Page | undefined;
  change: (patch: Partial<NewRowSettings>) => void;
}) {
  /** What was typed for its words, until it is kept. */
  const [label, setLabel] = useState<string | null>(null);
  const picked = newRowAsks(setup, button).map(({ id }) => id);
  const askFor = (ids: string[]) => change({ asks: ids.slice(0, maxNewRowAsks) });
  const keepLabel = () => {
    if (label !== null && label.trim() !== button.label) change({ label: label.trim() });
    setLabel(null);
  };
  const template = templates.find(({ id }) => id === button.template);
  return (
    <Panel
      open={at !== null}
      anchor={at}
      title={t("pages.kinds.new-row")}
      kind="lines"
      onClose={() => {
        setLabel(null);
        close();
      }}
    >
      <label className="flex min-w-0 items-center justify-between gap-3 px-1">
        <span className="text-muted-foreground">{t("pages.newRow.says")}</span>
        <Input
          className="max-w-52"
          placeholder={newRowLabel({ label: "" }, database)}
          maxLength={maxNewRowLabel}
          autoCapitalize="sentences"
          enterKeyHint="done"
          value={label ?? button.label}
          onChange={({ target }) => setLabel(target.value)}
          onBlur={keepLabel}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            keepLabel();
            close();
          }}
        />
      </label>
      {templates.length > 0 && (
        <div className="flex min-w-0 items-center justify-between gap-3 px-1">
          <span className="text-muted-foreground">{t("pages.newRow.startsFrom")}</span>
          <Picker
            label={t("pages.newRow.startsFrom")}
            now={template?.id ?? null}
            choices={[
              {
                id: null,
                name: every
                  ? t("pages.newRow.asEvery", { template: pageTitle(every) })
                  : t("pages.newRow.noTemplate"),
              },
              ...templates.map((each) => ({ id: each.id, name: pageTitle(each) })),
            ]}
            onPick={(id) => change({ template: id })}
          />
        </div>
      )}
      <p className="px-1 text-pretty text-muted-foreground">
        {picked.length > 0 ? t("pages.newRow.asksFirst") : t("pages.newRow.atOnce")}
        {picked.length >= maxNewRowAsks && ` ${t("pages.newRow.atMost", { most: maxNewRowAsks })}`}
      </p>
      <PropertyLines
        properties={newRowProperties(setup)}
        picked={picked}
        words={{
          picked: t("databases.setup.asksFor"),
          others: t("databases.setup.asksNotFor"),
          pick: (property) => t("databases.setup.askFor", { property }),
        }}
        place={(id, before) => askFor(inFrontOf(picked, id, before))}
        pick={(id, isPicked) =>
          askFor(isPicked ? [...picked, id] : picked.filter((each) => each !== id))
        }
      />
    </Panel>
  );
}
