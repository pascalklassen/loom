// "Import…": a CSV file whose lines become rows of a Database, or a Loom file with Pages
// (loom-import.tsx). The person picks or drops it, says what Loom can't know of a CSV file,
// and sees the rows as they will be. Until they press Import nothing is made, and one Undo
// takes back all of it.

import {
  isTemplate,
  pageTitle,
  type ArrivedFile,
  type CsvPicks,
  type Day,
  type Page,
} from "@loom/contract";
import {
  csvImportOf,
  csvPlan,
  readCsv,
  rowsCounted,
  titleForCsv,
  titleNameOf,
  viewsOf,
  whatComes,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { Input } from "@loom/ui/components/input";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { FileUp, LoaderCircle } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from "react";
import { atOnce, useDatabaseNow, useToday } from "../databases/database-query.ts";
import { didWithPages } from "../databases/ways-back.ts";
import { whyFailed } from "../failure.ts";
import { usePages } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { pageLink } from "../shell/links.ts";
import { useKnown, type Known } from "../shell/trail.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { csvFiles, readFile, readOtherwise, type CsvFile } from "./csv-file.ts";
import { ImportColumns } from "./import-columns.tsx";
import { ImportPreview } from "./import-preview.tsx";
import { HowItIsRead, Misfits, Part, Questions, SameRows } from "./import-questions.tsx";
import { useImport, type ImportInto } from "./import-store.ts";
import { arriving, kindOf } from "./loom-file.ts";
import { LoomFile } from "./loom-import.tsx";

const close = () => useImport.setState({ open: false });
const newOne = { properties: [], views: [] };

export function ImportDialog() {
  const { open, into, times } = useImport();
  const opens = useRef(false);
  return (
    <Dialog open={open} onOpenChange={close}>
      {into && (
        <Import
          key={times}
          open={open}
          into={into}
          onDone={() => {
            const now = useImport.getState();
            if (!now.open || now.times !== times) return false;
            opens.current = true;
            close();
            return true;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!opens.current) useImport.getState().opener?.focus();
            opens.current = false;
          }}
        />
      )}
    </Dialog>
  );
}

function Import({
  open,
  into,
  onDone,
  onCloseAutoFocus,
}: {
  /** It stays there while the dialog fades out, and until it opens again. */
  open: boolean;
  into: ImportInto;
  /** Closes it. False when the person did so before, and isn't to be led to what was made. */
  onDone: () => boolean;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [file, setFile] = useState<CsvFile | null>(null);
  const [arrived, setArrived] = useState<{ name: string; is: ArrivedFile } | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const arrival = useMutation({ ...arriving, ...atOnce });
  const { mutate: letGo } = useMutation(orpc.pageImport.letGo.mutationOptions(atOnce));
  const picking = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const known = useKnown();
  const page = known.pages.find(({ id }) => "databaseId" in into && id === into.databaseId);
  const words = wordsFor(into, known);
  const take = async (picked: File | undefined) => {
    if (!picked || arrival.isPending) return;
    const kind = kindOf(picked, into);
    setFile(null);
    setArrived(null);
    setTrouble(null);
    if (kind === "loom") {
      try {
        const is = await arrival.mutateAsync(picked);
        if (stays.current) setArrived({ name: picked.name, is });
        else letGo({ id: is.id });
      } catch (error) {
        setTrouble(whyFailed(error));
      }
      return;
    }
    const read = kind === "csv" ? await readFile(picked) : kind;
    if ("trouble" in read) setTrouble(read.trouble);
    else setFile(read);
  };
  /** Whether the dialog is still open for what is on its way. */
  const stays = useRef(open);
  useEffect(() => {
    stays.current = open;
    return () => void (stays.current = false);
  }, [open]);
  const arrivedId = arrived?.is.id;
  // The server need not keep it once the dialog is closed, or has another one.
  useEffect(() => {
    if (open && arrivedId) return () => letGo({ id: arrivedId });
  }, [open, arrivedId, letGo]);
  useEffect(() => {
    // The button that had the focus may be gone.
    if (file) dialog.current?.focus();
  }, [file]);
  const { over, handlers } = useFileDrop((dropped) => void take(dropped));
  const pick = () => picking.current?.click();
  return (
    <DialogContent
      ref={dialog}
      className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl max-md:max-h-[calc(100dvh-2rem)]"
      onCloseAutoFocus={onCloseAutoFocus}
      {...handlers}
    >
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">{words.title}</DialogTitle>
        <DialogDescription>
          {file || arrived
            ? t("imports.nothingYet", { file: (file ?? arrived)!.name })
            : words.about}
        </DialogDescription>
      </DialogHeader>
      <input
        ref={picking}
        type="file"
        // A phone greys out a file that ends in what it doesn't know.
        accept={words.takesLoomFiles ? undefined : csvFiles}
        hidden
        aria-label={words.file}
        onChange={(event) => {
          const [picked] = event.target.files ?? [];
          event.target.value = "";
          void take(picked);
        }}
      />
      {file && !("projects" in into) ? (
        <Opened
          key={`${file.name}:${file.text.length}`}
          file={file}
          into={into}
          page={page}
          onDone={onDone}
          onAnother={pick}
        />
      ) : arrived ? (
        <LoomFile
          key={arrived.is.id}
          file={arrived.is}
          into={into}
          onDone={onDone}
          onAnother={pick}
        />
      ) : arrival.isPending ? (
        <Reading />
      ) : (
        <div
          className={cn(
            "flex flex-col items-center gap-3 rounded-lg border border-dashed border-input px-4 py-8 text-center text-muted-foreground",
            over && "border-landing bg-accent",
          )}
        >
          {trouble ? (
            <p role="alert" className="wrap-anywhere text-destructive">
              {trouble}
            </p>
          ) : (
            <p className="touch:hidden">{t("imports.drop")}</p>
          )}
          <Button autoFocus onClick={pick}>
            <FileUp />
            {trouble ? t("imports.chooseOther") : t("imports.choose")}
          </Button>
          {!trouble && <p className="text-2xs">{words.which}</p>}
        </div>
      )}
    </DialogContent>
  );
}

/** What the dialog says before a file is there, by where it goes. */
function wordsFor(into: ImportInto, { pages, projects }: Known) {
  const either = {
    takesLoomFiles: true,
    file: t("imports.eitherFile"),
    which: t("imports.whichLoom"),
  };
  if ("projects" in into) {
    const about = t("imports.aboutProjects");
    return { ...either, title: t("imports.intoPlace"), about, file: t("imports.loomFile") };
  }
  const id = "place" in into ? into.place.parentId : into.databaseId;
  const page = pages.find((each) => each.id === id);
  const intoPage = page && t("imports.into", { page: pageTitle(page) });
  if ("databaseId" in into) {
    return { ...either, title: intoPage ?? t("imports.intoOne"), about: t("imports.aboutRows") };
  }
  if ("withPages" in into) {
    const project = projects.find((each) => each.id === into.place.projectId);
    const intoProject = project && t("imports.intoProject", { project: project.name });
    const title = intoPage ?? intoProject ?? t("imports.intoPlace");
    return { ...either, title, about: t("imports.aboutPages") };
  }
  return {
    takesLoomFiles: false,
    title: t("imports.newDatabase"),
    about: t("imports.about"),
    file: t("imports.file"),
    which: t("imports.which"),
  };
}

const isFile = (event: DragEvent) => event.dataTransfer.types.includes("Files");

/** Takes one file that is dropped anywhere on the dialog. */
function useFileDrop(take: (file: File | undefined) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (event: DragEvent) => {
        if (!isFile(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setOver(true);
      },
      onDragLeave: ({ currentTarget, relatedTarget }: DragEvent) => {
        if (!currentTarget.contains(relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        if (!isFile(event)) return;
        event.preventDefault();
        setOver(false);
        take(event.dataTransfer.files[0]);
      },
    },
  };
}

interface OpenedProps {
  file: CsvFile;
  into: Exclude<ImportInto, { projects: "new" }>;
  /** The Database it goes into; none for a new one. */
  page: Page | undefined;
  onDone: () => boolean;
  onAnother: () => void;
}

/** Waits for what is in the Database, and for what was picked for a file like this. */
function Opened(props: OpenedProps) {
  const { file, into } = props;
  const today = useToday();
  if (!today) return <Reading />;
  return "databaseId" in into ? (
    <IntoOne {...props} databaseId={into.databaseId} view={into.view} today={today} />
  ) : (
    <Preview
      {...props}
      setup={newOne}
      there={[]}
      last={null}
      today={today}
      startsAs={titleForCsv(file.name)}
    />
  );
}

const Reading = () => {
  const waits = useAfter(true, spinnerAfterMs);
  return (
    <p role="status" className="flex h-24 items-center justify-center gap-2 text-muted-foreground">
      {waits && (
        <>
          <LoaderCircle className="size-4 animate-spin" />
          {t("imports.reading")}
        </>
      )}
    </p>
  );
};

function IntoOne({
  databaseId,
  view,
  ...props
}: OpenedProps & { databaseId: string; view: string | undefined; today: Day }) {
  const { file } = props;
  const database = useDatabaseNow(databaseId);
  const pages = usePages();
  const last = useQuery(
    orpc.database.importPicks.queryOptions({
      input: { databaseId, header: file.header },
      gcTime: 0,
      staleTime: Infinity,
    }),
  );
  const there = useMemo(() => {
    const values = new Map(database?.rows.map((row) => [row.page, row.values]));
    return (pages ?? [])
      .filter((page) => page.parentId === databaseId && !isTemplate(page))
      .map(({ id, title }) => ({ title, values: values.get(id) ?? {} }));
  }, [database, pages, databaseId]);
  // Without them Loom guesses again, which is no reason to stop.
  if (!database || last.isPending) return <Reading />;
  const views = viewsOf(database.setup);
  return (
    <Preview
      {...props}
      setup={database.setup}
      view={(views.find(({ id }) => id === view) ?? views[0])?.id}
      there={there}
      last={last.data ?? null}
    />
  );
}

function Preview({
  file,
  into,
  page,
  setup,
  view,
  there,
  last,
  today,
  startsAs,
  onDone,
  onAnother,
}: OpenedProps & {
  setup: Parameters<typeof csvPlan>[2]["setup"];
  view?: string | undefined;
  there: Parameters<typeof csvPlan>[2]["there"];
  /** What was picked the last time. */
  last: CsvPicks | null;
  today: Day;
  /** What a new Database is called at first. */
  startsAs?: string;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [picks, setPicks] = useState<CsvPicks>(last ?? {});
  const [title, setTitle] = useState(startsAs ?? "");
  const nameId = useId();
  const { delimiter, namesIn } = picks;
  const table = useMemo(
    () => readCsv(file.text, { delimiter, namesIn }),
    [file.text, delimiter, namesIn],
  );
  const plan = useMemo(
    () => csvPlan(table, picks, { setup, there, today }),
    [table, picks, setup, there, today],
  );
  const change = (patch: Partial<CsvPicks>) => setPicks((now) => ({ ...now, ...patch }));
  const importing = useMutation(orpc.database.import.mutationOptions(atOnce));
  const looking = useAfter(importing.isPending, spinnerAfterMs);
  const count = plan.rows.length;
  const waits = plan.questions.length > 0;

  const run = async () => {
    const targets = [...plan.targets];
    const { databaseId, changes } = await importing.mutateAsync({
      ...csvImportOf(plan),
      into: "place" in into ? { ...into.place, title } : { databaseId: into.databaseId, view },
      picked: { header: file.header, picks: { ...picks, columns: targets } },
    });
    const isLed = onDone();
    didWithPages(queryClient, databaseId, {
      words: t("imports.done", { rows: rowsCounted(count) }),
      description: page
        ? t("imports.onTop", { page: pageTitle(page) })
        : t("imports.inNew", { title: title || t("common.untitled") }),
      changes,
    });
    const link = pageLink({ id: databaseId });
    const isHere = router.state.location.pathname === router.buildLocation(link).pathname;
    if (isLed && !isHere) void router.navigate(link);
  };

  return (
    <>
      {"place" in into && (
        <label htmlFor={nameId} className="flex flex-col gap-1.5">
          <span className="text-xs text-muted-foreground">{t("imports.name")}</span>
          <Input
            id={nameId}
            value={title}
            placeholder={t("common.untitled")}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
      )}
      <Questions plan={plan} picks={picks} today={today} onPick={change} />
      <Part title={t("imports.columns")}>
        <ImportColumns
          table={table}
          setup={setup}
          targets={plan.targets}
          onPick={(columns) => change({ columns })}
        />
        <HowItIsRead
          table={table}
          plan={plan}
          picks={picks}
          onPick={change}
          onRead={(how) =>
            setPicks((now) =>
              readOtherwise(now, {
                delimiter,
                ...(namesIn === undefined ? {} : { namesIn }),
                ...how,
              }),
            )
          }
        />
      </Part>
      {there.length > 0 && (
        <SameRows table={table} plan={plan} picks={picks} onPick={(sameBy) => change({ sameBy })} />
      )}
      {plan.misfits.length > 0 && !waits && (
        <Misfits
          table={table}
          plan={plan}
          picks={picks}
          onPick={(misfits) => change({ misfits })}
        />
      )}
      {count > 0 && !waits && !plan.trouble && (
        <Part title={count > 5 ? t("imports.firstRows") : t("imports.theRows")}>
          <ImportPreview plan={plan} titleName={titleNameOf(setup)} today={today} />
        </Part>
      )}
      {importing.isError && (
        <p role="alert" className="wrap-anywhere text-destructive">
          {whyFailed(importing.error)}
        </p>
      )}
      <DialogFooter className="sticky -bottom-4 z-10 sm:items-center">
        <p
          role="status"
          className={cn(
            "order-last min-w-0 flex-1 wrap-anywhere sm:order-none",
            plan.trouble && "text-destructive",
          )}
        >
          {plan.trouble ?? (waits ? t("imports.answerFirst") : whatComes(plan))}
        </p>
        <Button variant="outline" disabled={importing.isPending} onClick={onAnother}>
          {t("imports.another")}
        </Button>
        <Button
          disabled={waits || count === 0 || plan.trouble !== null || importing.isPending}
          onClick={() => void run().catch(() => {})}
        >
          {looking && <LoaderCircle className="animate-spin" />}
          {count > 0 ? t("imports.doRows", { rows: rowsCounted(count) }) : t("imports.do")}
        </Button>
      </DialogFooter>
    </>
  );
}
