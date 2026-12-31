// What a condition asks of a Property, picked in a line of a panel: the question, and the
// value, the number or the words it takes. A View's filter has such lines, and so have its colours.

import {
  statusParts,
  type Day,
  type ConditionTest,
  type Property,
  type ViewCondition,
} from "@loom/contract";
import {
  asksForDay,
  asksForNumber,
  asksForValue,
  asksForWords,
  conditionValueInWords,
  optionsOf,
  shownType,
  testsFor,
  testsInPage,
  testInWords,
} from "@loom/databases";
import { t } from "@loom/language";
import { useToday } from "./database-query.ts";
import { DayAsked } from "./day-asked.tsx";
import { NumberAsked } from "./number-asked.tsx";
import { Picker } from "./picker.tsx";
import { WordsAsked } from "./words-asked.tsx";

export function ConditionAsked({
  property,
  asked,
  inPage,
  keep,
}: {
  property: Property;
  asked: ViewCondition;
  /** In a Page's text it can also ask for links to that Page. */
  inPage: boolean;
  keep: (next: ViewCondition) => void;
}) {
  const today = useToday();
  return (
    <>
      <Picker
        label={t("databases.lines.whatMustBe", { property: property.name })}
        now={asked.test}
        choices={testsOf(property, inPage).map((id) => ({ id, name: testInWords(id) }))}
        onPick={(test) => {
          if (today) keep(retested(property, asked, test, today));
        }}
      />
      {asksForValue(asked.test) && (
        <Picker
          label={t("databases.lines.which", { property: property.name })}
          now={String(asked.value)}
          choices={valuesOf(property)}
          onPick={(value) => keep({ ...asked, value })}
        />
      )}
      {asksForNumber(asked.test) && (
        <NumberAsked
          property={property}
          value={Number(asked.value)}
          keep={(value) => keep({ ...asked, value })}
        />
      )}
      {asksForDay(asked.test) && today && (
        <DayAsked
          property={property}
          value={String(asked.value)}
          today={today}
          keep={(value) => keep({ ...asked, value })}
        />
      )}
      {asksForWords(asked.test) && (
        <WordsAsked
          property={property}
          value={String(asked.value ?? "")}
          keep={(value) => keep({ ...asked, value })}
        />
      )}
    </>
  );
}

/** Without values there is none that it could be. */
const testsOf = (property: Property, inPage: boolean): ConditionTest[] => {
  const type = shownType(property);
  return (inPage ? testsInPage(type) : testsFor[type]).filter(
    (test) => !asksForValue(test) || optionsOf(property).length > 0,
  );
};

/** The same condition with another question, and the value it had if that takes one. */
function retested(
  property: Property,
  was: ViewCondition,
  test: ConditionTest,
  today: Day,
): ViewCondition {
  if (asksForDay(test)) {
    return { property: was.property, test, value: asksForDay(was.test) ? was.value : today };
  }
  if (asksForNumber(test)) return { property: was.property, test, value: Number(was.value ?? 0) };
  if (asksForWords(test)) {
    return { property: was.property, test, value: asksForWords(was.test) ? was.value : "" };
  }
  const value = was.value ?? optionsOf(property)[0]?.id;
  return { property: was.property, test, ...(asksForValue(test) && value ? { value } : {}) };
}

/** What a condition can name: a whole part of a Status first, then each value. */
const valuesOf = (property: Property) =>
  [
    ...(property.type === "status" ? statusParts : []),
    ...optionsOf(property).map(({ id }) => id),
  ].map((id) => ({ id: id as string, name: conditionValueInWords(property, id)! }));

/** The field for words of the last line in a list of conditions: what one that was just added goes on with. */
export const lastWords = (list: Element | null) =>
  list?.lastElementChild?.querySelector<HTMLElement>("[data-words]");
