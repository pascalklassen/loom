// A Loom file that arrived: what is in it and where its Pages go, before any of them is made.

import { pageTitle, type ArrivedFile, type PagesImported, type PagesInto } from "@loom/contract";
import { listed, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DialogFooter } from "@loom/ui/components/dialog";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { atOnce } from "../databases/database-query.ts";
import { didWithPages } from "../databases/ways-back.ts";
import { whyFailed } from "../failure.ts";
import { momentInWords } from "../pages/version-words.ts";
import { orpc } from "../rpc/client.ts";
import { pageLink, projectLink } from "../shell/links.ts";
import { useKnown, type Known } from "../shell/trail.ts";
import { knownNow, removeProjects } from "../trash/deleting.ts";
import { spinnerAfterMs, stageWordsAfterMs, useAfter } from "../use-after.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import type { ImportInto } from "./import-store.ts";
import { fewOf } from "./import-words.ts";

/** Where the Pages go: into a Database they are its rows. */
function goesInto(into: ImportInto, { pages }: Known): PagesInto | null {
  if ("projects" in into) return into;
  if ("place" in into) return { place: into.place };
  const database = pages.find(({ id }) => id === into.databaseId);
  if (!database) return null;
  const { projectId, workspaceId, id } = database;
  return { place: { projectId, workspaceId, parentId: id } };
}

export function LoomFile({
  file,
  into,
  onDone,
  onAnother,
}: {
  file: ArrivedFile;
  into: ImportInto;
  /** Closes the dialog. False when the person did so before. */
  onDone: () => boolean;
  onAnother: () => void;
}) {
  const known = useKnown();
  const now = useNow();
  const queryClient = useQueryClient();
  const router = useRouter();
  const importing = useMutation(orpc.pageImport.run.mutationOptions(atOnce));
  const looking = useAfter(importing.isPending, spinnerAfterMs);
  const isLong = useAfter(importing.isPending, stageWordsAfterMs);
  const to = goesInto(into, known);
  const { name, projects, missing, elsewhere, pages: count } = file;

  const run = async () => {
    const made = await importing.mutateAsync({ id: file.id, into: to! });
    const isLed = onDone();
    sayItIsIn(queryClient, file, to!, made);
    if (!isLed) return;
    const [project] = made.projects;
    if (project) return void router.navigate(projectLink(project));
    const page = "databaseId" in into ? into.databaseId : made.pages[0];
    if (page) void router.navigate(pageLink({ id: page }));
  };

  const names = listed(projects);
  const database = "databaseId" in into && known.pages.find(({ id }) => id === into.databaseId);
  return (
    <>
      <p className="wrap-anywhere">
        {t("imports.loomHas", { name, count, when: momentInWords(file.madeAt, now) })}
      </p>
      <ul className="flex list-disc flex-col gap-1 pl-4 wrap-anywhere marker:text-muted-foreground">
        <li>{t("imports.newOnes")}</li>
        {database && <li>{t("imports.asRows", { page: pageTitle(database) })}</li>}
        {"projects" in into ? (
          <li>{t("imports.toProjects", { count: projects.length, names })}</li>
        ) : (
          projects.length > 1 && <li>{t("imports.fromProjects", { names })}</li>
        )}
        {"projects" in into && file.instructed && (
          <li>{t("imports.instructed", { count: projects.length })}</li>
        )}
        {missing > 0 && <li>{t("imports.wereMissing", { count: missing })}</li>}
        {elsewhere.length > 0 && (
          <li>
            {t("imports.elsewhere", {
              count: elsewhere.length,
              names: fewOf(elsewhere.map((title) => pageTitle({ title }))),
            })}
          </li>
        )}
      </ul>
      {importing.isError && (
        <p role="alert" className="wrap-anywhere text-destructive">
          {whyFailed(importing.error)}
        </p>
      )}
      <DialogFooter className="sm:items-center">
        <p role="status" className="order-last min-w-0 flex-1 sm:order-none">
          {isLong && t("imports.making")}
        </p>
        <Button variant="outline" disabled={importing.isPending} onClick={onAnother}>
          {t("imports.another")}
        </Button>
        <Button
          autoFocus
          disabled={!to || importing.isPending}
          onClick={() => void run().catch(() => {})}
        >
          {looking && <LoaderCircle className="animate-spin" />}
          {t("imports.doPages", { count })}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Says where they are, and offers the way back: into the Trash, a new Project with its Pages. */
function sayItIsIn(
  queryClient: QueryClient,
  { pages: count, projects: names }: ArrivedFile,
  into: PagesInto,
  { pages, projects, changes, left }: PagesImported,
): void {
  const words = t("imports.donePages", { count });
  const known = knownNow(queryClient);
  if ("projects" in into) {
    toast(words, {
      description: t("imports.inProjects", { count: names.length, names: listed(names) }),
      action: {
        label: t("common.undo"),
        onClick: () => {
          const theirs = knownNow(queryClient).projects.filter(({ id }) => projects.includes(id));
          void removeProjects(queryClient, theirs);
        },
      },
    });
    return;
  }
  const { projectId, parentId } = into.place;
  const page = known.pages.find(({ id }) => id === parentId);
  const project = known.projects.find(({ id }) => id === projectId);
  const where = page
    ? t("imports.topOfPage", { page: pageTitle(page) })
    : project && t("imports.topOfProject", { project: project.name });
  const lost = left.length > 0 ? t("imports.noPlaceFor", { names: fewOf(left) }) : undefined;
  didWithPages(queryClient, parentId ?? pages[0]!, {
    words,
    description: [where, lost].filter(Boolean).join(" "),
    changes,
  });
}
