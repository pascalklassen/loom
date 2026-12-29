// What is for today, on Home: the day's note, once a Project keeps them. What is due
// goes under it.

import { longDay } from "@loom/databases";
import { CalendarDays } from "lucide-react";
import { useDailyNotes, useTodaysLink } from "../daily-notes/daily-notes-query.ts";
import { useToday } from "../databases/database-query.ts";
import { PageRow, PageRows } from "../shell/page-rows.tsx";
import { PageSection } from "../shell/page.tsx";

export function TodayOnHome() {
  const day = useToday();
  const kept = Boolean(useDailyNotes()?.databaseId);
  const link = useTodaysLink();
  if (!day || !kept) return null;
  return (
    <PageSection title="Today">
      <PageRows label="Today">
        <PageRow
          icon={<CalendarDays aria-hidden />}
          title="Today's note"
          link={link}
          where={longDay(day)}
        />
      </PageRows>
    </PageSection>
  );
}
