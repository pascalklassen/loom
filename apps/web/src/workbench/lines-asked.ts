// Lines of a file that a link asked for: Code's address names them beside the tab
// (`?tab=file:src/app.ts&lines=L40-L52`). They show, and leave the address: from here on
// the file is where the person has it, after a reload too.

import { linesFrom } from "@loom/contract";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { showLine } from "../code/line-to-show.ts";
import { checkoutOf, fileModelPath } from "../files/files-query.ts";
import type { CodeSearch } from "../search.ts";
import { fileTabOf, tabParams, type CodeParams } from "./panel-kinds.ts";
import type { CodePlace } from "./place.ts";

/**
 * `asSource` has a Markdown file show its source, whose lines they are; null until the
 * tab is there.
 */
export function useLinesAsked(
  place: CodePlace,
  { tab, lines, rewritten }: Pick<CodeSearch, "tab" | "lines" | "rewritten">,
  asSource: ((params: CodeParams & { path: string }, model: string) => void) | null,
): void {
  const navigate = useNavigate();
  const isReady = asSource !== null;
  useEffect(() => {
    const asked = lines && linesFrom(lines);
    if (!asked || !asSource) return;
    const params = tab ? tabParams(tab) : undefined;
    const checkout = checkoutOf(place);
    if (params?.path && checkout) {
      const { path } = params;
      const model = fileModelPath(checkout, path);
      if (fileTabOf(path).kind === "markdown") asSource({ ...params, path }, model);
      showLine(model, asked.from, asked.to);
      if (rewritten) {
        toast(t("workbench.linesChanged"), {
          id: `rewritten ${model}`,
          description: t("workbench.linesWere"),
        });
      }
    }
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({
        ...prev,
        lines: undefined,
        rewritten: undefined,
      }),
      replace: true,
      state: true,
    });
    // `asSource` is another one each time, and does the same.
  }, [place, tab, lines, rewritten, isReady, navigate]);
}
