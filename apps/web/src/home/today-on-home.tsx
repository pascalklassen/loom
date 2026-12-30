// What is for today, on Home: the day's note, once a Project keeps them, and under it
// what is due. Not there while there is neither.

import { t } from "@loom/language";
import { longDay } from "@loom/databases";
import { CalendarDays } from "lucide-react";
import { useDailyNotes, useTodaysLink } from "../daily-notes/daily-notes-query.ts";
import { useToday } from "../databases/database-query.ts";
import { PageRow, PageRows } from "../shell/page-rows.tsx";
import { PageSection } from "../shell/page.tsx";
import { DueTasks, useDueTasks } from "../tasks/due-tasks.tsx";

export function TodayOnHome() {
  const day = useToday();
  const kept = Boolean(useDailyNotes()?.databaseId);
  const link = useTodaysLink();
  const due = useDueTasks();
  const note = kept && day;
  if (!note && !due) return null;
  return (
    <PageSection title={t("home.today")}>
      {note && (
        <PageRows label={t("home.todaysNote")}>
          <PageRow
            icon={<CalendarDays aria-hidden />}
            title={t("home.todaysNote")}
            link={link}
            where={longDay(note)}
          />
        </PageRows>
      )}
      {due && <DueTasks {...due} />}
    </PageSection>
  );
}
