// On a Page without a text: it can be a Database instead. What is inside it are its
// rows then.

import { databaseOf, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { Database } from "lucide-react";
import { useState } from "react";
import { usePages } from "../pages/pages-query.ts";
import { makeDatabase } from "./database-query.ts";

export function MakeItADatabase({ page }: { page: Page }) {
  const queryClient = useQueryClient();
  const [making, setMaking] = useState(false);
  const pages = usePages();
  // A row's page is for its values and its text.
  if (databaseOf(pages ?? [], page)) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={making}
      onClick={() => {
        setMaking(true);
        void makeDatabase(queryClient, page).finally(() => setMaking(false));
      }}
    >
      <Database />
      {t("databases.view.makeDatabase")}
    </Button>
  );
}
