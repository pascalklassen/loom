// What a Database's page has in the place of a text: its rows, in its first View.

import type { Page } from "@loom/contract";
import { Note } from "../shell/note.tsx";
import { useAfter } from "../use-after.ts";
import { useDatabase, useToday } from "./database-query.ts";
import { ViewFrame } from "./view-frame.tsx";

export function DatabaseRows({ page, mayAdd }: { page: Page; mayAdd: boolean }) {
  const database = useDatabase(page.id);
  const today = useToday();
  const slow = useAfter(true, 200);
  const view = database?.setup.views[0];
  if (!database || !view || !today) {
    return <div aria-busy>{slow && <Note>Loading the rows…</Note>}</div>;
  }
  return (
    <div className="last:pb-32">
      <ViewFrame page={page} database={database} view={view} today={today} mayAdd={mayAdd} />
    </div>
  );
}
