// Assembles the Loom server behind its front (front.ts), and starts it again
// within the same process when Loom goes back to a backup.

import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join, resolve as absolute } from "node:path";
import {
  imageRoute,
  midTurn,
  serverFileName,
  workspaceStateFacts,
  type DatabaseTrouble,
  type HostReminder,
  type Settings,
  type ProjectWithRepository,
  type FileNowInput,
} from "@loom/contract";
import { inFigures, t } from "@loom/language";
import type { OffLimits } from "./agents/agent.ts";
import { createAgentAdapter, type AgentChoice } from "./agents/agent-choice.ts";
import { attachmentsDir } from "./attachments/attachment-files.ts";
import {
  chatHolder,
  databaseHolder,
  firstMessageHolder,
  pageHolder,
} from "./attachments/attachment-holders.ts";
import { photoRoutes } from "./photos/photo-route.ts";
import { photoKeyFile, Photos } from "./photos/photos.ts";
import { attachmentRoutes } from "./attachments/attachment-route.ts";
import { AttachmentTexts } from "./attachments/attachment-texts.ts";
import { Attachments } from "./attachments/attachments.ts";
import { PictureFetcher } from "./attachments/fetch-picture.ts";
import { theWeb, type Web } from "./attachments/web.ts";
import { sharedAttachmentsDir } from "./backups/backup-attachments.ts";
import { inWords, isDamage } from "./backups/backup-error.ts";
import { backupFilePatterns } from "./backups/backup-files.ts";
import { BackupStore, backupsDir } from "./backups/backup-store.ts";
import { Backups, backUpBeforeUpdate, type Restart } from "./backups/backups.ts";
import { describeTrouble, findTrouble } from "./backups/database-trouble.ts";
import { Recovery } from "./backups/recovery.ts";
import { removeStaged } from "./backups/restore.ts";
import { systemClock, type Clock } from "./clock.ts";
import { Credentials } from "./credentials.ts";
import { openDatabase } from "./db/database.ts";
import { DailyNotes } from "./daily-notes/daily-notes.ts";
import { Databases } from "./databases/databases.ts";
import { Fills } from "./databases/fills.ts";
import { Imports } from "./databases/imports.ts";
import { OpenTasks } from "./databases/open-tasks.ts";
import { databaseFile, loomMigrations, openStores, type Stores } from "./db/stores.ts";
import { Devices } from "./devices/devices.ts";
import type { Build } from "./crashes/build.ts";
import { CrashReports } from "./crashes/crash-reports.ts";
import { Doctor } from "./doctor/doctor.ts";
import { exportRoutes } from "./export/export-route.ts";
import { Exports } from "./export/exports.ts";
import { importRoutes } from "./loom-file/import-route.ts";
import { arrivedDir, neededToRead, PageImports } from "./loom-file/page-imports.ts";
import { CheckoutFiles } from "./files/checkout-files.ts";
import { serveImage } from "./files/image-route.ts";
import { LinkedFiles } from "./files/linked-files.ts";
import { Uploads } from "./files/uploads.ts";
import { openFront } from "./front.ts";
import { Layouts } from "./layouts/layouts.ts";
import type { PathSource } from "./login-shell.ts";
import { Notifier } from "./notifications/notifier.ts";
import { Presence } from "./notifications/presence.ts";
import { loadVapidKeys } from "./notifications/vapid.ts";
import { acceptableEndpoint, sendPush } from "./notifications/web-push.ts";
import { Pages } from "./pages/pages.ts";
import { Restoring } from "./pages/restoring.ts";
import { Projects } from "./projects/projects.ts";
import { QuickNotes } from "./quick-notes/quick-notes.ts";
import { createRecoveryRouter, createRouter, type Copied, type RouterDeps } from "./router.ts";
import { claimServerFile } from "./server-file.ts";
import { pagesHolding } from "./search/search-index.ts";
import { Search } from "./search/search.ts";
import { MessageAttachments } from "./sessions/message-attachments.ts";
import { aboutSource } from "./sessions/from-pages.ts";
import { Sessions } from "./sessions/sessions.ts";
import { SettingsStore } from "./settings/settings.ts";
import { defaultThemesDir, Themes } from "./themes/themes.ts";
import { Ticker } from "./ticker.ts";
import { Reminders } from "./reminders/reminders.ts";
import { Repeats } from "./repeats/repeats.ts";
import { Today } from "./today.ts";
import { KnownPages } from "./tools/known-pages.ts";
import { picturesWith, type Pictures, type TakePictures } from "./blocks/pictures.ts";
import { loomTools, sightOf } from "./tools/loom-tools.ts";
import { SourceNews } from "./tools/source-news.ts";
import { Trash } from "./trash/trash.ts";
import { Trials, trialsDir } from "./trials/trials.ts";
import { TurnUndo } from "./undo/turn-undo.ts";
import { CreateFromSearch } from "./workspaces/create-from-search.ts";
import { SourceTasks } from "./workspaces/source-task.ts";
import { Workspaces } from "./workspaces/workspaces.ts";
import { branchPrefix, ghLoginOnce } from "./worktrees/branch-prefix.ts";
import { defaultWorktreeRoot, Worktrees } from "./worktrees/worktrees.ts";
import { forThePerson } from "./settings/for-the-person.ts";
import { inKeptLanguage, keepLanguage, keptLanguage } from "./settings/kept-language.ts";
import { originProblem } from "./public-origin.ts";
import { WebsiteTitles } from "./websites/website-titles.ts";

export interface LoomServerOptions {
  /** 0 picks a free port. */
  port: number;
  /** Holds loom.db and cache.db; created when missing. */
  dataDir: string;
  /** The web build to serve. */
  webRoot: string;
  /** Origins accepted besides the server's own, such as a Vite dev server. Dev builds only. */
  extraOrigins?: readonly string[];
  /** The agent Sessions run. Default: Claude Code. */
  agent?: AgentChoice;
  /** Where Worktrees go unless the person set a root. Default: `<home>/loom/worktrees`. */
  worktreeRoot?: string;
  /**
   * `https:` origins of Tailscale Serve or a proxy in front of the listener,
   * from `--public-origin`. Joined with the stored setting at start.
   */
  publicOrigins?: readonly string[];
  /** Hears of each language the person picks. */
  onLanguage?: (language: Settings["language"]) => void;
  /** Hears of each reminder, to show it on this computer. */
  onRemind?: (reminder: HostReminder) => void;
  /** Where children's PATH came from, for the Doctor (login-shell.ts). */
  pathSource?: PathSource;
  /** The time everything stored goes by. Default: the system's. */
  clock?: Clock;
  /** Where pictures on websites, and the titles of their pages, are fetched from. Default: the internet. */
  web?: Web;
  /** Takes pictures of a Page. Default: nobody can. */
  takePictures?: TakePictures;
  /** Which Loom this is, for the reports of its crashes. Default: nothing says so. */
  build?: () => Promise<Build>;
  /** Loom stopped to go back to a backup, and couldn't start again. */
  onLost?: (error: unknown) => void;
}

export interface LoomServer {
  readonly port: number;
  readonly credentials: Credentials;
  /** The public origins in force since start: the flag's, then the setting's. */
  readonly publicOrigins: readonly string[];
  /** Where sign-in links point: the first public origin, else the server's own. */
  linkOrigin(): string;
  /**
   * Why a restart now would cut work off (an agent working or waiting on the
   * person, a workspace being set up, landed or closed, a restore), or null.
   */
  busy(): string | null;
  /** The person has seen a reminder, elsewhere than in Loom. */
  reminderSeen(id: string): void;
  close(): Promise<void>;
}

/** Where agents get copies of what came with messages (agent-copies.ts). */
const agentCopiesDir = "for-agents";

/** How often to look for Devices not seen for 30 days. */
const pruneIntervalMs = 60 * 60 * 1000;

/** What runs on the data folder: Loom, or without its database only the backups. */
interface Running extends Omit<LoomServer, "busy" | "close"> {
  busy(): string | null;
  /** Before another start in this process, `stopWork` also ends what only an exit would. */
  close(options?: { stopWork: boolean }): Promise<void>;
}

/** What one start gets from the process it runs in. */
interface StartContext {
  secret: string;
  clock: Clock;
  restart: Restart;
  restoreFailure: string | null;
}

/** Before Loom stops for a restore, its clients get this long to hear of it. */
const hearMs = 200;

/**
 * Starts the server on its data folder. Throws DataDirInUseError while
 * another live server holds that folder (see server-file.ts), and
 * UpdateStoppedError when the database can't be backed up before a migration.
 */
export async function startLoomServer(options: LoomServerOptions): Promise<LoomServer> {
  for (const origin of options.publicOrigins ?? []) {
    const problem = originProblem(origin);
    if (problem) throw new Error(`Bad public origin ${origin}: ${problem}`);
  }
  mkdirSync(options.dataDir, { recursive: true });
  const claim = await claimServerFile(options.dataDir);
  const secret = randomBytes(32).toString("base64url");
  const clock = options.clock ?? systemClock;
  /** A restore under way: Loom stops, the database changes places, Loom starts. */
  let restarting: Promise<void> | null = null;

  const start = async (port: number, restoreFailure: string | null): Promise<Running> => {
    const started = await startOnce(
      { ...options, port },
      { secret, clock, restart, restoreFailure },
    );
    await claim.publish(started.port, secret);
    return started;
  };
  const restart: Restart = (step) => {
    const again = async () => {
      await new Promise((resolve) => setTimeout(resolve, hearMs));
      const { port } = running;
      await running.close({ stopWork: true });
      let failure: string | null = null;
      try {
        await step();
      } catch (error) {
        console.error("[backups] The backup couldn't take the database's place:", error);
        failure = inKeptLanguage(options.dataDir, () => inWords(error));
      }
      running = await start(port, failure);
    };
    restarting = again()
      .catch(async (error: unknown) => {
        await claim.release();
        if (!options.onLost) throw error;
        options.onLost(error);
      })
      .finally(() => (restarting = null));
  };

  let running: Running;
  try {
    running = await start(options.port, null);
  } catch (error) {
    await claim.release();
    throw error;
  }
  return {
    get port() {
      return running.port;
    },
    get credentials() {
      return running.credentials;
    },
    get publicOrigins() {
      return running.publicOrigins;
    },
    linkOrigin: () => running.linkOrigin(),
    busy: () =>
      restarting
        ? inKeptLanguage(options.dataDir, () => t("server.busy.restoring"))
        : running.busy(),
    reminderSeen: (id) => running.reminderSeen(id),
    close: async () => {
      await restarting;
      await running.close();
      await claim.release();
    },
  };
}

async function startOnce(options: LoomServerOptions, context: StartContext): Promise<Running> {
  const { dataDir } = options;
  await removeStaged(dataDir);
  const store = await BackupStore.open(dataDir);
  let trouble = await findTrouble(dataDir, store);
  if (!trouble) {
    try {
      await backUpBeforeUpdate(dataDir, context.clock);
      const stores = openStores(dataDir);
      try {
        return await startLoom(options, context, stores);
      } catch (error) {
        stores.close();
        throw error;
      }
    } catch (error) {
      if (!isDamage(error)) throw error;
      trouble = await describeTrouble(dataDir, store, error);
    }
  }
  console.error(`[server] ${trouble.file} is ${trouble.kind}. ${trouble.why ?? ""}`);
  return startRecovery(options, context, trouble);
}

/** Loom without its database: a page that says so, and the backups to go back to. */
async function startRecovery(
  options: LoomServerOptions,
  { secret, clock, restart, restoreFailure }: StartContext,
  trouble: DatabaseTrouble,
): Promise<Running> {
  const startedAt = performance.now();
  const now = () => clock.now();
  // The Devices that were signed in are in the database that doesn't open.
  const signIns = openDatabase({ path: ":memory:", migrations: loomMigrations() });
  new SettingsStore(signIns).update({ language: keptLanguage(options.dataDir) });
  const devices = new Devices(signIns, { now });
  const credentials = new Credentials({ devices, now, secret });
  const recovery = await Recovery.open({
    dataDir: options.dataDir,
    clock,
    trouble,
    signIns,
    worktreeRoot: options.worktreeRoot ?? defaultWorktreeRoot(),
    restart,
    restoreFailure,
  });
  const publicOrigins = options.publicOrigins ?? [];
  const front = await openFront({
    port: options.port,
    dataDir: options.dataDir,
    webRoot: options.webRoot,
    extraOrigins: options.extraOrigins ?? [],
    publicOrigins,
    credentials,
    devices,
    router: createRecoveryRouter({ backups: recovery, startedAt }),
    db: signIns,
  });
  return {
    port: front.port,
    credentials,
    publicOrigins,
    linkOrigin: () =>
      publicOrigins[0] ?? options.extraOrigins?.[0] ?? `http://127.0.0.1:${front.port}`,
    busy: () => null,
    reminderSeen: () => {},
    close: async () => {
      await front.close();
      signIns.close();
    },
  };
}

async function startLoom(
  options: LoomServerOptions,
  { secret, clock, restart, restoreFailure }: StartContext,
  stores: Stores,
): Promise<Running> {
  const startedAt = performance.now();
  const now = () => clock.now();
  if (stores.db.readOnly) {
    console.error(`[server] ${stores.db.path} is from a newer Loom; opened read-only.`);
  }
  const devices = new Devices(stores.db, { now });
  devices.prune();
  const credentials = new Credentials({ devices, now, secret });
  const presence = new Presence();
  const ticker = new Ticker();
  const today = new Today(clock);
  const projects = new Projects(stores.db);
  const settings = new SettingsStore(stores.db, (language) => {
    options.onLanguage?.(language);
    void keepLanguage(options.dataDir, language);
  });
  void keepLanguage(options.dataDir, settings.read().language);
  const themes = new Themes(stores.db, defaultThemesDir());
  // A change to the setting applies at the next start, like the listener's port.
  let port = 0;
  const publicOrigins = [
    ...new Set([...(options.publicOrigins ?? []), ...settings.read().publicOrigins]),
  ];
  const linkOrigin = () =>
    publicOrigins[0] ?? options.extraOrigins?.[0] ?? `http://127.0.0.1:${port}`;
  const worktreeRoot = () =>
    settings.read().worktreeRoot ?? options.worktreeRoot ?? defaultWorktreeRoot();
  const ghLogin = ghLoginOnce();
  const prefixFor = (project: ProjectWithRepository) =>
    branchPrefix(project.path, settings.read().branchPrefix, ghLogin);
  const worktrees = new Worktrees({
    db: stores.db,
    projects,
    root: worktreeRoot,
    branchPrefix: prefixFor,
    now,
  });
  const attachments = new Attachments({
    db: stores.db,
    dir: join(options.dataDir, attachmentsDir),
    now,
    holders: [
      pageHolder(stores.db),
      databaseHolder(stores.db),
      chatHolder(stores.db),
      firstMessageHolder(stores.db),
    ],
    backups: () => backups.attachmentCopies,
    onAdded: (id) => texts.added(id),
  });
  const texts = new AttachmentTexts({ db: stores.db, attachments });
  const backups = await Backups.open({
    db: stores.db,
    dataDir: options.dataDir,
    clock,
    checkAttachments: () => attachments.check(),
    present: {
      worktrees: () => worktrees.list().filter(({ state }) => state !== "removed"),
    },
    cannotStop: () => workspaces.cannotStop(),
    restart,
    restoreFailure,
  });
  const doctor = new Doctor({
    say: (write) => forThePerson(stores.db, write),
    worktreeRoot,
    projects: () => projects.list(),
    defenderExcludedRoot: () => settings.read().defenderExcludedRoot,
    recordDefenderExclusion: (root) => settings.update({ defenderExcludedRoot: root }),
    port: () => port,
    publicOrigins,
    storedPublicOrigins: () => settings.read().publicOrigins,
    ...(options.pathSource ? { pathSource: options.pathSource } : {}),
  });
  const emptyFolder = join(absolute(options.dataDir), "no-files");
  const offLimits = () => ownFiles(options.dataDir, backups.folders);
  const agent = createAgentAdapter(options.agent ?? "claude", { offLimits, emptyFolder });
  const uploads = new Uploads(options.dataDir);
  const messages = new MessageAttachments(
    attachments,
    join(absolute(options.dataDir), agentCopiesDir),
  );
  const known = new KnownPages();
  const { takePictures } = options;
  const picturesFrom = (copy: () => Copied | null): Pictures | undefined =>
    takePictures && picturesWith(takePictures, () => credentials.issuePictureKey(copy()));
  const trials = new Trials({
    db: stores.db,
    dataDir: options.dataDir,
    attachmentsDir: join(options.dataDir, attachmentsDir),
    clock,
    workspaces: () => workspaces.list(),
    workspace: (id) => workspaces.get(id),
    sessions: () => sessions.list(),
    picturesOf: (its) => {
      let copy: Copied | undefined;
      // What is no Page's, such as the settings and the Workspaces, is as it is for the person.
      return picturesFrom(
        () =>
          (copy ??= { router: createRouter({ ...works, ...its }), attachments: its.attachments }),
      );
    },
  });
  await trials.tidy();
  /** What decides which Pages a Session sees, for its tools and for what its agent hears. */
  const sees = () => ({
    session: (id: string) => sessions.get(id),
    mentionedIn: (id: string) => sessions.mentionedIn(id),
    sourcePage: (id: string) => workspaces.sourcePage(id),
    projects: () => projects.list(),
    workspaces: () => workspaces.list(),
    sessions: () => sessions.list(),
    fileNow: (link: FileNowInput) => linkedFiles.now(link),
    pages,
    holding: (id: string) => pagesHolding(stores.db, id),
  });
  const web = options.web ?? theWeb();
  const pictures = new PictureFetcher(web, attachments);
  const websiteTitles = new WebsiteTitles(web);
  const ownPictures = picturesFrom(() => null);
  const photos = new Photos(options.dataDir, web, pictures);
  const sessions = new Sessions({
    db: stores.db,
    projects,
    adapter: agent,
    messages,
    emptyFolder,
    tools: (sessionId) =>
      loomTools(sessionId, {
        ...sees(),
        databases,
        imports,
        search,
        trash,
        known,
        texts,
        attachments,
        photos,
        worktree: (id) => workspaces.worktreePath(id),
        sent: (id) => sessions.attachmentsOf(id),
        copyOf: (id, attachment) => messages.copies.pathOf(id, attachment),
        uploads,
        hasSaid: (id, words) => sessions.hasSaid(id, words),
        offLimits,
        trials,
        pictures: ownPictures,
        reminders: {
          coming: (...of) => reminders.coming(...of),
          devices: () => devices.pushTargets().length,
        },
        today: () => today.day,
        turn: (id) => sessions.turnOf(id),
        hasRead: (...read) => sourceNews.hasRead(...read),
        importedInto: (...into) => undo.importedInto(...into),
        widened: (...widened) => undo.widened(...widened),
        waysBack: { restoring, undo, atOnce: (work) => stores.db.write(work) },
        wroteOn: (id, pageIds) => sessions.wroteOn(id, pageIds),
      }),
    pages: () => pages.list(),
    startedFrom: ({ id, workspaceId }) => {
      if (workspaceId === undefined || workspaces.sourcePage(workspaceId) === null) return null;
      const sight = sightOf(id, sees());
      const source = sight.source();
      return aboutSource(source, source !== undefined && sight.mayChange(source));
    },
    sourceNews: {
      isThere: (id) => sourceNews.isThere(id),
      take: (id) => sourceNews.take(id),
    },
    now,
  });
  const workspaces = new Workspaces({
    db: stores.db,
    projects,
    sessions,
    worktrees,
    agent,
    page: (id) => pages.find(id),
    tasks: () => tasks,
    now,
  });
  const files = new CheckoutFiles({ projects, workspaces });
  const linkedFiles = new LinkedFiles({ files, workspaces });
  const migrations = loomMigrations();
  const exports = new Exports({
    db: stores.db,
    dataDir: options.dataDir,
    now,
    today: () => today.day,
    needs: neededToRead(migrations),
    attachments,
    workspace: (id) => workspaces.get(id),
    fileNow: (link) => linkedFiles.now(link),
  });
  const sources = new CreateFromSearch({
    projects,
    branchPrefix: prefixFor,
    workspacesNotEnded: () =>
      workspaces.list().filter((workspace) => !workspaceStateFacts[workspace.state].ended),
  });
  const layouts = new Layouts({
    db: stores.db,
    hasWorkspace: (id) => !!workspaces.get(id),
    hasProject: (id) => !!projects.get(id),
    now,
  });
  const pages = new Pages({
    db: stores.db,
    hasProject: (id) => !!projects.get(id),
    workspace: (id) => workspaces.get(id),
    now,
    restoredAt: backups.status().restoredAt,
  });
  const tasks = new SourceTasks({ db: stores.db, pages });
  const databases = new Databases({ db: stores.db, pages, today: () => today.day });
  const restoring = new Restoring({ db: stores.db, pages, today: () => today.day });
  const sourceNews = new SourceNews({
    db: stores.db,
    pages,
    databases,
    sourceOf: (id) => {
      const workspace = workspaces.get(sessions.get(id)?.workspaceId ?? "");
      return workspace && !workspaceStateFacts[workspace.state].ended
        ? workspaces.sourcePage(workspace.id)
        : null;
    },
    sight: (id) => sightOf(id, sees()),
    changed: (id) => sessions.sourceNewsChanged(id),
  });
  sourceNews.start();
  const trash = new Trash({ db: stores.db, projects, pages, workspaces, layouts, now });
  const imports = new Imports({
    db: stores.db,
    pages,
    databases,
    trash,
    today: () => today.day,
    now,
  });
  const pageImports = new PageImports({
    db: stores.db,
    dataDir: options.dataDir,
    now,
    migrations: migrations.map(({ id }) => id),
    pages,
    projects,
    attachments,
  });
  const dailyNotes = new DailyNotes({ db: stores.db, pages, trash, today });
  const isClosed = (id: string) => {
    const workspace = workspaces.get(id);
    return !workspace || workspaceStateFacts[workspace.state].ended;
  };
  const repeats = new Repeats({
    db: stores.db,
    pages,
    trash,
    today,
    isClosed,
  });
  const fills = new Fills({
    db: stores.db,
    pages,
    agent,
    clock,
    today: () => today.day,
    emptyFolder,
    isClosed,
  });
  if (!stores.db.readOnly) fills.start();
  const quickNotes = new QuickNotes({ db: stores.db, pages, projects, trash, dailyNotes, now });
  const openTasks = new OpenTasks({
    db: stores.db,
    pages,
    today: () => today.day,
    // What goes into the Trash or comes out of it, a Workspace that closes, and midnight.
    changesWith: [trash.live.stream, workspaces.live.stream, today.stream],
  });
  const undo = new TurnUndo({ db: stores.db, pages, trash, sessions, known, now });
  const search = new Search({
    db: stores.db,
    projects: () => projects.list(),
    workspaces: () => workspaces.list(),
    sessions: () => sessions.list(),
    pages: () => pages.list(),
    trash: () => trash.list(),
  });
  pages.thinOutHistory();
  if (!stores.db.readOnly) repeats.look();
  let tidiedOn = "";
  /** Once a day, and after the history let go of what it no longer keeps. */
  const tidyAttachments = async () => {
    if (tidiedOn === today.day) return;
    tidiedOn = today.day;
    await attachments.tidy();
  };
  const vapidKeys = await loadVapidKeys(options.dataDir);
  const notifier = new Notifier({
    say: (write) => forThePerson(stores.db, write),
    host: options.onRemind,
    sessions,
    projects,
    presence,
    devices,
    send: (subscription, payload, ttlSeconds = 300) => {
      if (!acceptableEndpoint(subscription.endpoint)) return Promise.resolve(400);
      return sendPush(subscription, payload, {
        keys: vapidKeys,
        // Push services want a contact; this names none, by choice.
        subject: "mailto:loom@localhost",
        ttlSeconds,
        urgency: "high",
      });
    },
  });
  const reminders = new Reminders({ db: stores.db, pages, trash, clock, isClosed, notifier });
  if (!stores.db.readOnly) reminders.start();
  if (!stores.db.readOnly) {
    void workspaces
      .recover()
      .catch((error: unknown) => console.error("[workspaces] recover:", error));
  }
  const works: RouterDeps = {
    ticker,
    today,
    projects,
    sessions,
    settings,
    themes,
    workspaces,
    sources,
    layouts,
    pages,
    restoring,
    databases,
    fills,
    imports,
    pageImports,
    dailyNotes,
    repeats,
    reminders,
    quickNotes,
    openTasks,
    search,
    trash,
    undo,
    files,
    linkedFiles,
    messages,
    doctor,
    crashes: new CrashReports(options.build),
    attachments,
    pictures,
    websiteTitles,
    photos,
    backups,
    exports,
    devices,
    presence,
    notifier,
    vapidPublicKey: vapidKeys.publicKey,
    credentials,
    linkOrigin,
    startedAt,
  };
  const front = await openFront({
    port: options.port,
    dataDir: options.dataDir,
    webRoot: options.webRoot,
    extraOrigins: options.extraOrigins ?? [],
    publicOrigins,
    credentials,
    devices,
    router: createRouter(works),
    db: stores.db,
    routes: (app) => {
      // An image tab's bytes, same-origin.
      app.get(imageRoute, serveImage(files, stores.db));
      attachmentRoutes(app, attachments, stores.db);
      photoRoutes(app, photos);
      exportRoutes(app, exports, stores.db);
      importRoutes(app, pageImports, stores.db);
    },
    onClientGone: (id) => presence.disconnect(id),
  });
  port = front.port;
  const stopPruning = clock.every(pruneIntervalMs, () => {
    devices.prune();
    pages.thinOutHistory();
    return tidyAttachments();
  });
  // Before the first backup, which copies what is noted.
  let closed = false;
  void attachments
    .adopt()
    .then(() => uploads.adopt(stores.db, attachments, (named) => messages.take(named)))
    .then(tidyAttachments)
    .then(() => texts.catchUp())
    .catch((error: unknown) => console.error("[attachments] Couldn't look them through:", error))
    .finally(() => {
      if (!closed) backups.start();
    });
  void search
    .catchUp()
    .catch((error: unknown) => console.error("[search] Couldn't index what was there:", error));

  return {
    port,
    credentials,
    publicOrigins,
    linkOrigin,
    reminderSeen: (id) => void reminders.seen(id),
    busy: () =>
      forThePerson(stores.db, () => {
        const working = sessions.list().filter((session) => midTurn(session.state));
        if (working.length === 1) return t("server.busy.agentOn", { chat: working[0]!.title });
        if (working.length > 1)
          return t("server.busy.agents", { number: inFigures(working.length) });
        const settingUp = workspaces.list().find(({ state }) => state === "setting-up");
        if (settingUp) return t("server.busy.settingUp", { workspace: settingUp.title });
        return workspaces.cannotStop()?.() ?? (exports.running ? t("server.busy.exporting") : null);
      }),
    close: async ({ stopWork } = { stopWork: false }) => {
      closed = true;
      stopPruning();
      search.stop();
      repeats.stop();
      reminders.stop();
      sourceNews.stop();
      attachments.stop();
      linkedFiles.stop();
      texts.stop();
      notifier.close();
      presence.close();
      ticker.close();
      today.close();
      themes.close();
      await exports.close();
      await pageImports.close();
      await Promise.all([sessions.close(), workspaces.stopWriting(), fills.stop()]);
      if (stopWork) await workspaces.stopCommands();
      await workspaces.stopWatching();
      await front.close();
      await backups.close();
      await trials.close();
      openTasks.close();
      stores.close();
    },
  };
}

/**
 * What no agent may open, so that it sees only its own Project's Pages
 * (docs/adr/0007-agents-see-one-project.md): the database, a damaged one that
 * is kept, the Attachments, the owner's credential, the key for photos, the backups in every folder that
 * got copies, and what goes with the messages of any chat but its own.
 */
function ownFiles(dataDir: string, copies: readonly string[]): OffLimits[] {
  return [
    {
      folder: absolute(dataDir),
      files: [
        `${databaseFile}*`,
        `.${databaseFile}*`,
        serverFileName,
        photoKeyFile,
        `${attachmentsDir}/**`,
        `${backupsDir}/**`,
        `${agentCopiesDir}/**`,
        `${trialsDir}/**`,
        `${arrivedDir}/**`,
      ],
    },
    ...copies.map((folder) => ({
      folder,
      files: [...backupFilePatterns, `${sharedAttachmentsDir}/**`],
    })),
  ];
}
