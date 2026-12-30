// A Choice, Tags or a Status: picked from the values the person set up, in a list that
// narrows while they type. Tags stay open for more. A new value for a Choice or Tags is
// made right here; a status needs its part, so that is done in the Property's panel.

import { fold } from "@loom/contract";
import { listIn, optionNamed, optionOf, optionsOf, valueInWords } from "@loom/databases";
import { t } from "@loom/language";
import { Panel } from "@loom/ui/components/panel";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Settings2 } from "lucide-react";
import { Fragment, useState } from "react";
import { flushSync } from "react-dom";
import { valueNow } from "../database-query.ts";
import { addOption } from "../property-changes.ts";
import { goToValue } from "./from-value-to-value.ts";
import { OptionTag } from "./option-tag.tsx";
import { PickList, type PickLine } from "./pick-list.tsx";
import type { ValueProps } from "./row-value.tsx";
import { ValueButton } from "./value-button.tsx";

export function PickedValue(props: ValueProps) {
  const { property, value, label, spot, empty } = props;
  const [at, setAt] = useState<HTMLElement | null>(null);
  const picked = optionsOf(property).filter(({ id }) => [value].flat().includes(id));
  const close = () => flushSync(() => setAt(null));
  return (
    <>
      <ValueButton
        label={label}
        words={valueInWords(property, value)}
        spot={spot}
        empty={empty}
        aria-haspopup="dialog"
        aria-expanded={at !== null}
        onClick={(event) => setAt(event.currentTarget)}
      >
        {picked.length > 0 &&
          picked.map((option, index) => (
            <Fragment key={option.id}>
              {/* For whoever reads the words: they stand apart anyway. */}
              {index > 0 && " "}
              <OptionTag option={option} />
            </Fragment>
          ))}
      </ValueButton>
      {at && (
        <Panel
          open
          kind="value"
          anchor={at}
          title={property.name}
          label={label}
          onClose={close}
          onTab={(by) => {
            close();
            goToValue(spot, by);
          }}
        >
          <Options
            {...props}
            close={close}
            toSetup={
              props.setUp &&
              (() => {
                close();
                props.setUp?.(at);
              })
            }
          />
        </Panel>
      )}
    </>
  );
}

function Options({
  row,
  property,
  value,
  label,
  keep,
  close,
  toSetup,
  inSetup,
}: ValueProps & { close: () => void; toSetup: (() => void) | undefined }) {
  const queryClient = useQueryClient();
  const isTags = property.type === "tags";
  const tags = listIn(value).filter((id) => optionOf(property, id));
  const keepTags = (next: string[]) => keep(next.length > 0 ? next : null);
  const pick = (id: string) => {
    if (isTags)
      return keepTags(tags.includes(id) ? tags.filter((each) => each !== id) : [...tags, id]);
    keep(id);
    close();
  };
  const make = async (name: string) => {
    const which = { databaseId: inSetup ? row.id : row.parentId!, property };
    if (!isTags && inSetup) {
      const made = await addOption(queryClient, which, { name });
      if (made) keep(made.id);
      return close();
    }
    if (!isTags) {
      void addOption(queryClient, which, { name, row: row.id });
      return close();
    }
    const made = await addOption(queryClient, which, { name });
    // Others may have been picked meanwhile.
    if (made) {
      const now = inSetup ? inSetup.now() : valueNow(queryClient, row, property);
      keepTags([...new Set([...listIn(now), made.id])]);
    }
  };
  const linesFor = (words: string): PickLine[] => {
    const options: PickLine[] = optionsOf(property)
      .filter(({ name }) => fold(name).includes(fold(words)))
      .map((option) => ({
        id: option.id,
        show: <OptionTag option={option} />,
        picked: [value].flat().includes(option.id),
        run: () => pick(option.id),
      }));
    const setup: PickLine[] = toSetup
      ? [
          {
            id: "setup",
            apart: true,
            show: (
              <>
                <Settings2 aria-hidden />
                {t(
                  property.type === "status"
                    ? "databases.cell.editStatuses"
                    : "databases.cell.editValues",
                )}
              </>
            ),
            run: toSetup,
          },
        ]
      : [];
    if (words !== "") {
      if (property.type === "status" && options.length === 0) {
        const none = t("databases.trouble.noSuchStatus");
        return [{ id: "nothing", disabled: true, show: none, run: () => {} }, ...setup];
      }
      if (property.type === "status" || optionNamed(property, words)) return options;
      const making: PickLine = {
        id: "make",
        show: (
          <>
            <Plus aria-hidden />
            <span className="truncate">{t("databases.cell.make", { name: words })}</span>
          </>
        ),
        run: () => void make(words),
      };
      return [...options, making];
    }
    const none: PickLine = {
      id: "none",
      show: (
        <span className="truncate text-muted-foreground">
          {t("databases.without", { property: property.name })}
        </span>
      ),
      run: () => {
        keep(null);
        close();
      },
    };
    return [...options, ...(property.type === "choice" && value !== null ? [none] : []), ...setup];
  };
  return (
    <PickList
      label={label}
      placeholder={t(
        property.type === "status" ? "databases.cell.findStatus" : "databases.cell.findOrMake",
      )}
      linesFor={linesFor}
      takeLast={isTags ? () => keepTags(tags.slice(0, -1)) : undefined}
    />
  );
}
