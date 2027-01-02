// The server's implementation of `@loom/contract`. Every procedure is built
// from `base`, whose middleware enforces the procedure's caller kinds and
// turns domain errors into the wire's.

import { randomUUID } from "node:crypto";
import { implement, ORPCError, type Router } from "@orpc/server";
import {
  callerAllowed,
  contract,
  contractVersion,
  type CallerKind,
  type CheckoutRef,
  type Contract,
  type LoomTemplate,
  type Session,
  type SentAttachment,
  type SessionSendInput,
} from "@loom/contract";
import { fromLooms, newSetup } from "@loom/databases";
import type { Attachments } from "./attachments/attachments.ts";
import type { PictureFetcher } from "./attachments/fetch-picture.ts";
import type { Photos } from "./photos/photos.ts";
import { lookForBackups, type BackupDesk } from "./backups/backups.ts";
import type { Credentials } from "./credentials.ts";
import { wireError } from "./domain-errors.ts";
import type { Devices } from "./devices/devices.ts";
import type { Notifier } from "./notifications/notifier.ts";
import type { Presence } from "./notifications/presence.ts";
import { acceptableEndpoint } from "./notifications/web-push.ts";
import type { DailyNotes } from "./daily-notes/daily-notes.ts";
import type { Databases } from "./databases/databases.ts";
import type { Fills } from "./databases/fills.ts";
import type { Imports } from "./databases/imports.ts";
import type { OpenTasks } from "./databases/open-tasks.ts";
import type { CrashReports } from "./crashes/crash-reports.ts";
import type { Doctor } from "./doctor/doctor.ts";
import type { Exports } from "./export/exports.ts";
import type { CheckoutFiles } from "./files/checkout-files.ts";
import type { LinkedFiles } from "./files/linked-files.ts";
import type { Layouts } from "./layouts/layouts.ts";
import type { PageImports } from "./loom-file/page-imports.ts";
import type { ChangedBy, Pages } from "./pages/pages.ts";
import type { Restoring } from "./pages/restoring.ts";
import type { Projects } from "./projects/projects.ts";
import type { QuickNotes } from "./quick-notes/quick-notes.ts";
import type { Search } from "./search/search.ts";
import type { MessageAttachments } from "./sessions/message-attachments.ts";
import type { Sessions } from "./sessions/sessions.ts";
import type { SettingsStore } from "./settings/settings.ts";
import type { Themes } from "./themes/themes.ts";
import type { CreateFromSearch } from "./workspaces/create-from-search.ts";
import type { Workspaces } from "./workspaces/workspaces.ts";
import type { Ticker } from "./ticker.ts";
import type { Reminders } from "./reminders/reminders.ts";
import type { Repeats } from "./repeats/repeats.ts";
import type { Today } from "./today.ts";
import type { Trash } from "./trash/trash.ts";
import type { TurnUndo } from "./undo/turn-undo.ts";
import type { WebsiteTitles } from "./websites/website-titles.ts";
import type { Reader } from "./databases/database-table.ts";

/** Who is calling. Set from the credential, never from params. */
export interface Caller {
  kind: CallerKind;
  /** The Device a browser signed in as; absent for the desktop window and the CLI. */
  deviceId?: string;
  /** A window in which pictures are taken: it reads, and changes nothing. */
  forPictures?: {
    /** In the place of the person's own Pages, those of a copy. */
    copy: Copied | null;
  };
}

/** What a window gets of a Loom that runs over a copy of the database (trials/trials.ts). */
export interface Copied {
  router: Router<Contract, RpcContext>;
  attachments: Attachments;
}

export interface RpcContext {
  caller: Caller;
  /** Knows how the person has things written. */
  db: Reader;
  /** The WebSocket the call came over; absent for plain HTTP calls. */
  client?: { id: string };
}

export interface RouterDeps {
  ticker: Ticker;
  today: Today;
  projects: Projects;
  sessions: Sessions;
  settings: SettingsStore;
  themes: Themes;
  workspaces: Workspaces;
  /** What a new Workspace can be made from. */
  sources: CreateFromSearch;
  layouts: Layouts;
  pages: Pages;
  restoring: Restoring;
  databases: Databases;
  fills: Fills;
  imports: Imports;
  pageImports: PageImports;
  dailyNotes: DailyNotes;
  repeats: Repeats;
  reminders: Reminders;
  quickNotes: QuickNotes;
  openTasks: OpenTasks;
  search: Search;
  trash: Trash;
  undo: TurnUndo;
  files: CheckoutFiles;
  linkedFiles: LinkedFiles;
  messages: MessageAttachments;
  doctor: Doctor;
  crashes: CrashReports;
  attachments: Attachments;
  pictures: PictureFetcher;
  websiteTitles: WebsiteTitles;
  photos: Photos;
  backups: BackupDesk;
  exports: Exports;
  devices: Devices;
  presence: Presence;
  notifier: Notifier;
  /** The VAPID public key browsers subscribe with. */
  vapidPublicKey: string;
  credentials: Credentials;
  /** Where sign-in links point: the first public origin, else the server's own. */
  linkOrigin: () => string;
  startedAt: number;
}

const base = implement(contract)
  .$context<RpcContext>()
  .use(async ({ context, procedure, next }) => {
    const { meta } = procedure["~orpc"];
    if (!callerAllowed(meta, context.caller.kind)) {
      throw new ORPCError("FORBIDDEN", { message: `Not callable by ${context.caller.kind}` });
    }
    if (context.caller.forPictures && meta.permission !== "read") {
      throw new ORPCError("FORBIDDEN", { message: "Nothing is changed for a picture" });
    }
    try {
      return await next();
    } catch (error) {
      throw wireError(error, context.db) ?? error;
    }
  });

const health = (startedAt: number) =>
  base.system.health.handler(() => ({
    status: "ok" as const,
    contractVersion,
    uptimeMs: performance.now() - startedAt,
  }));

const backupRoutes = (backups: BackupDesk) =>
  base.backup.router({
    status: base.backup.status.handler(({ lastEventId, signal }) =>
      backups.live.follow(lastEventId, signal),
    ),
    make: base.backup.make.handler(() => backups.make()),
    pickFolder: base.backup.pickFolder.handler(({ input }) => backups.pickFolder(input.folder)),
    list: base.backup.list.handler(() => backups.list()),
    look: base.backup.look.handler(({ input }) => lookForBackups(input.folder)),
    restore: base.backup.restore.handler(({ input }) => backups.restore(input)),
    dismissRestored: base.backup.dismissRestored.handler(() => backups.dismissRestored()),
    startEmpty: base.backup.startEmpty.handler(() => backups.startEmpty()),
  });

/** What Loom answers without its database: how it is, and its backups. */
export function createRecoveryRouter({
  backups,
  startedAt,
}: Pick<RouterDeps, "backups" | "startedAt">) {
  return { system: { health: health(startedAt) }, backup: backupRoutes(backups) };
}

/** The person, on the Device they called from, as who changes a Page. */
const personOf = (
  { caller }: RpcContext,
  { client = null, nth }: { client?: string | null | undefined; nth?: number | undefined } = {},
): ChangedBy => ({
  by: { kind: "person", ...(caller.deviceId === undefined ? {} : { deviceId: caller.deviceId }) },
  client,
  nth,
});

export function createRouter({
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
  crashes,
  attachments,
  pictures,
  websiteTitles,
  photos,
  backups,
  exports,
  devices,
  presence,
  notifier,
  vapidPublicKey,
  credentials,
  linkOrigin,
  startedAt,
}: RouterDeps): Router<Contract, RpcContext> {
  /** What goes with a message: the person's own, and pictures of the checkout. */
  const broughtBy = async (
    message: Pick<SessionSendInput, "images" | "attachments">,
    checkout: CheckoutRef | null,
  ): Promise<SentAttachment[]> => [
    ...(await messages.take(message.attachments ?? [])),
    ...(await messages.keep(await files.promptImages(checkout, message.images ?? []))),
  ];
  return base.router({
    system: {
      health: health(startedAt),
      today: base.system.today.handler(({ lastEventId, signal }) =>
        today.stream.follow(lastEventId, signal),
      ),
      timeZone: base.system.timeZone.handler(({ lastEventId, signal }) =>
        today.timeZone.follow(lastEventId, signal),
      ),
      ticks: base.system.ticks.handler(({ input, lastEventId, signal }) =>
        ticker.stream(input.rate).follow(lastEventId, signal),
      ),
    },
    doctor: {
      run: base.doctor.run.handler(() => doctor.run()),
      fix: base.doctor.fix.handler(({ input }) => doctor.fix(input.action)),
    },
    crash: {
      report: base.crash.report.handler(({ input }) => crashes.report(input)),
    },
    attachment: {
      states: base.attachment.states.handler(({ input }) => attachments.states(input.ids)),
      begin: base.attachment.begin.handler(({ input }) => attachments.begin(input.id, input.size)),
      fetchPicture: base.attachment.fetchPicture.handler(async ({ input, signal }) => ({
        picture: await pictures.fetch(input.address, signal),
      })),
    },
    website: {
      title: base.website.title.handler(async ({ input, signal }) => ({
        title: await websiteTitles.of(input.address, signal),
      })),
    },
    photo: {
      hasKey: base.photo.hasKey.handler(() => photos.hasKey()),
      setKey: base.photo.setKey.handler(async ({ input }) => ({
        trouble: await photos.setKey(input.key),
      })),
      search: base.photo.search.handler(({ input, signal }) =>
        photos.search({ ...input, locale: settings.read().language }, signal),
      ),
      take: base.photo.take.handler(async ({ input, signal }) => ({
        picture: await photos.take(input.id, signal),
      })),
    },
    backup: backupRoutes(backups),
    export: {
      status: base.export.status.handler(({ lastEventId, signal }) =>
        exports.live.follow(lastEventId, signal),
      ),
      start: base.export.start.handler(({ input }) => exports.start(input)),
      stop: base.export.stop.handler(({ input }) => exports.stop(input.id)),
    },
    pageImport: {
      run: base.pageImport.run.handler(({ input, context }) =>
        pageImports.run(input, personOf(context)),
      ),
      letGo: base.pageImport.letGo.handler(({ input }) => pageImports.letGo(input.id)),
    },
    device: {
      list: base.device.list.handler(({ lastEventId, signal }) =>
        devices.live.follow(lastEventId, signal),
      ),
      self: base.device.self.handler(({ context }) => ({
        deviceId: context.caller.deviceId ?? null,
      })),
      rename: base.device.rename.handler(({ input }) => devices.rename(input.id, input.name)),
      revoke: base.device.revoke.handler(({ input }) => {
        devices.revoke(input.id);
        return { id: input.id };
      }),
      link: base.device.link.handler(() => {
        const { code, expiresAt } = credentials.issueLinkCode();
        return { url: `${linkOrigin()}/login#${code}`, expiresAt };
      }),
      pushKey: base.device.pushKey.handler(() => ({ publicKey: vapidPublicKey })),
      subscribePush: base.device.subscribePush.handler(({ input, context }) => {
        const id = context.caller.deviceId;
        if (id === undefined) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Only a browser signed in as a device can get notifications.",
          });
        }
        if (!acceptableEndpoint(input.endpoint)) {
          throw new ORPCError("BAD_REQUEST", { message: "That push service isn't on https." });
        }
        return devices.setPush(id, input);
      }),
      unsubscribePush: base.device.unsubscribePush.handler(({ input }) =>
        devices.setPush(input.id, null),
      ),
      testPush: base.device.testPush.handler(async ({ input }) => ({
        delivered: await notifier.test(input.id),
      })),
    },
    presence: {
      report: base.presence.report.handler(({ input, context }) => {
        if (!context.client) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Presence is reported over the WebSocket",
          });
        }
        presence.report(context.client.id, context.caller.deviceId, input);
      }),
      state: base.presence.state.handler(() => ({ present: presence.present })),
    },
    project: {
      list: base.project.list.handler(({ lastEventId, signal }) =>
        projects.live.follow(lastEventId, signal),
      ),
      add: base.project.add.handler(({ input }) => projects.add(input)),
      addRepository: base.project.addRepository.handler(({ input }) =>
        projects.addRepository(input.id, input.path),
      ),
      update: base.project.update.handler(({ input }) => projects.checkedUpdate(input)),
      remove: base.project.remove.handler(({ input, context }) => {
        trash.removeProject(input.id, personOf(context).by);
        return { id: input.id };
      }),
    },
    session: {
      list: base.session.list.handler(({ lastEventId, signal }) =>
        sessions.live.follow(lastEventId, signal),
      ),
      openWaiting: base.session.openWaiting.handler(() =>
        sessions
          .openWaitingPoints()
          .map(({ sessionId, point }) => ({ sessionId, waitingId: point.id })),
      ),
      subscribe: base.session.subscribe.handler(({ input, lastEventId, signal }) =>
        sessions.follow(input.sessionId, lastEventId, signal),
      ),
      create: base.session.create.handler(async ({ input }) => {
        const { projectId } = input;
        const brought = await broughtBy(input, projectId === null ? null : { projectId });
        return sessions.create({ ...input, attachments: brought });
      }),
      send: base.session.send.handler(async ({ input }) => {
        const session = sessions.get(input.sessionId);
        // A Session that isn't there is refused by `send` itself.
        const brought = await broughtBy(input, session ? checkoutOf(session) : null);
        return sessions.send(input.sessionId, input.text, brought, input);
      }),
      answer: base.session.answer.handler(({ input }) =>
        sessions.answer(input.sessionId, input.waitingId, input.answer, input.client),
      ),
      resume: base.session.resume.handler(({ input }) => sessions.resume(input.sessionId)),
      undoTurn: base.session.undoTurn.handler(({ input, context }) => ({
        pages: undo.take(input, personOf(context)),
      })),
      setReasoning: base.session.setReasoning.handler(({ input }) =>
        sessions.setReasoning(input.sessionId, input.reasoning),
      ),
      stop: base.session.stop.handler(({ input }) => sessions.stop(input.sessionId)),
    },
    layout: {
      get: base.layout.get.handler(({ input }) => layouts.get(input.checkout)),
      save: base.layout.save.handler(({ input }) => {
        layouts.save(input.checkout, input.layout);
        return { checkout: input.checkout };
      }),
    },
    page: {
      list: base.page.list.handler(({ lastEventId, signal }) =>
        pages.live.follow(lastEventId, signal),
      ),
      create: base.page.create.handler(({ input: { database, ...page }, context }) =>
        pages.create({ ...page, ...databaseAsked(database, page.title) }, personOf(context)),
      ),
      saveAsTemplate: base.page.saveAsTemplate.handler(({ input, context }) =>
        pages.saveAsTemplate(input.pageId, personOf(context)),
      ),
      duplicate: base.page.duplicate.handler(({ input, context }) =>
        repeats.duplicate(input.pageId, personOf(context)),
      ),
      startFrom: base.page.startFrom.handler(({ input, context }) =>
        pages.startFrom(input.pageId, input.template, personOf(context)),
      ),
      subscribe: base.page.subscribe.handler(({ input, lastEventId, signal }) =>
        pages.follow(input.pageId, lastEventId, signal),
      ),
      write: base.page.write.handler(({ input, context }) =>
        pages.write(input, personOf(context, input)),
      ),
      blockCode: base.page.blockCode.handler(({ input }) => pages.codeOf(input.pageId)),
      drawsViews: base.page.drawsViews.handler(({ input }) => databases.viewsDrawnBy(input.pageId)),
      sendBlocks: base.page.sendBlocks.handler(({ input, context }) =>
        pages.sendBlocks(input, personOf(context)),
      ),
      openings: base.page.openings.handler(({ input }) => pages.openings(input.pageIds)),
      namePart: base.page.namePart.handler(({ input }) => ({
        part: pages.namePart(input.pageId, input.place),
      })),
      part: base.page.part.handler(({ input }) => pages.partAt(input.pageId, input.part)),
      glances: base.page.glances.handler(({ input }) => pages.glances(input.pageIds)),
      markdown: base.page.markdown.handler(async ({ input }) => ({
        markdown: await exports.markdownOf(input.pageId, input.origin),
      })),
      changesSince: base.page.changesSince.handler(({ input }) =>
        pages.changesSince(input.pageId, input.version, input.restoredAt),
      ),
      update: base.page.update.handler(({ input, context }) =>
        pages.retitle(input.pageId, input.title, personOf(context, input)),
      ),
      setIcon: base.page.setIcon.handler(({ input, context }) =>
        pages.setIcon(input.pageId, input.icon, personOf(context, input)),
      ),
      setStyle: base.page.setStyle.handler(({ input, context }) =>
        pages.setStyle(input.pageId, input.change, personOf(context)),
      ),
      setWide: base.page.setWide.handler(({ input }) => pages.setWide(input.pageId, input.wide)),
      setLocked: base.page.setLocked.handler(({ input }) =>
        pages.setLocked(input.pageId, input.locked),
      ),
      endCopy: base.page.endCopy.handler(({ input }) => pages.endCopy(input.pageId, input.client)),
      move: base.page.move.handler(({ input, context }) =>
        pages.move(input.pageId, input.to, personOf(context)),
      ),
      moveSeveral: base.page.moveSeveral.handler(({ input, context }) =>
        pages.moveSeveral(input.pageIds, input.to, personOf(context)),
      ),
      removeSeveral: base.page.removeSeveral.handler(({ input, context }) => ({
        entries: trash.removeMany(input.pageIds, { by: personOf(context).by }),
      })),
      remove: base.page.remove.handler(({ input, context }) => {
        trash.removePage(input.pageId, personOf(context).by);
        return { id: input.pageId };
      }),
      discard: base.page.discard.handler(({ input, context }) => ({
        discarded: pages.discard(input.pageId, personOf(context).by),
      })),
      withSynced: base.page.withSynced.handler(({ input }) => pages.withSyncedBlock(input.id)),
      versions: base.page.versions.handler(({ input }) => pages.versions(input.pageId)),
      version: base.page.version.handler(({ input }) =>
        pages.version(input.pageId, input.versionId),
      ),
      restore: base.page.restore.handler(({ input, context }) =>
        restoring.restore(input, personOf(context)),
      ),
    },
    database: {
      list: base.database.list.handler(({ lastEventId, signal }) =>
        databases.live.follow(lastEventId, signal),
      ),
      subscribe: base.database.subscribe.handler(({ input, lastEventId, signal }) =>
        databases.follow(input.databaseId, lastEventId, signal),
      ),
      make: base.database.make.handler(({ input, context }) =>
        databases.make(input.pageId, personOf(context)),
      ),
      setEveryTemplate: base.database.setEveryTemplate.handler(({ input, context }) =>
        databases.setEveryTemplate(input, personOf(context)),
      ),
      setRepeat: base.database.setRepeat.handler(({ input, context }) =>
        databases.setRepeat(input, personOf(context)),
      ),
      repeatRow: base.database.repeatRow.handler(({ input, context }) =>
        repeats.repeatRow(input, personOf(context)),
      ),
      madeBy: base.database.madeBy.handler(({ input }) => repeats.madeBy(input.pageId)),
      addProperty: base.database.addProperty.handler(({ input, context }) =>
        databases.addProperty(input, personOf(context)),
      ),
      changeProperty: base.database.changeProperty.handler(({ input, context }) =>
        databases.changeProperty(input, personOf(context)),
      ),
      setQuickEntry: base.database.setQuickEntry.handler(({ input, context }) =>
        databases.setQuickEntry(input, personOf(context)),
      ),
      renameTitle: base.database.renameTitle.handler(({ input, context }) =>
        databases.renameTitle(input, personOf(context)),
      ),
      addSprints: base.database.addSprints.handler(({ input, context }) =>
        databases.addSprints(input, personOf(context)),
      ),
      setWaits: base.database.setWaits.handler(({ input, context }) =>
        databases.setWaits(input, personOf(context)),
      ),
      setDueDate: base.database.setDueDate.handler(({ input, context }) =>
        databases.setDueDate(input, personOf(context)),
      ),
      openTasks: base.database.openTasks.handler(({ lastEventId, signal }) =>
        openTasks.follow(lastEventId, signal),
      ),
      changeType: base.database.changeType.handler(({ input, context }) =>
        databases.changeType(input, personOf(context)),
      ),
      fills: base.database.fills.handler(({ input, lastEventId, signal }) =>
        fills.follow(input.databaseId, lastEventId, signal),
      ),
      fillRows: base.database.fillRows.handler(({ input }) => fills.fillRows(input)),
      stopFilling: base.database.stopFilling.handler(({ input }) =>
        fills.stopFilling(input.databaseId),
      ),
      typeBefore: base.database.typeBefore.handler(({ input }) => databases.typeBefore(input)),
      giveTypeBack: base.database.giveTypeBack.handler(({ input, context }) =>
        databases.giveTypeBack(input, personOf(context)),
      ),
      removeProperty: base.database.removeProperty.handler(({ input, context }) =>
        databases.removeProperty(input, personOf(context)),
      ),
      addOption: base.database.addOption.handler(({ input, context }) =>
        databases.addOption(input, personOf(context)),
      ),
      changeOption: base.database.changeOption.handler(({ input, context }) =>
        databases.changeOption(input, personOf(context)),
      ),
      removeOption: base.database.removeOption.handler(({ input, context }) =>
        databases.removeOption(input, personOf(context)),
      ),
      addView: base.database.addView.handler(({ input, context }) =>
        databases.addView(input, personOf(context)),
      ),
      changeView: base.database.changeView.handler(({ input, context }) =>
        databases.changeView(input, personOf(context)),
      ),
      removeView: base.database.removeView.handler(({ input, context }) =>
        databases.removeView(input, personOf(context)),
      ),
      setValues: base.database.setValues.handler(({ input, context }) =>
        databases.setValues(input.rows, personOf(context)),
      ),
      giveCells: base.database.giveCells.handler(({ input, context }) =>
        databases.giveCells(input, personOf(context)),
      ),
      press: base.database.press.handler(({ input, context }) =>
        databases.press(input, personOf(context)),
      ),
      takeBack: base.database.takeBack.handler(({ input, context }) =>
        imports.takeBack(input, personOf(context)),
      ),
      importPicks: base.database.importPicks.handler(({ input }) =>
        imports.picks(input.databaseId, input.header),
      ),
      fromTable: base.database.fromTable.handler(({ input, context }) =>
        imports.fromTable(input, personOf(context)),
      ),
      import: base.database.import.handler(({ input, context }) =>
        imports.import(input, personOf(context)),
      ),
    },
    dailyNotes: {
      get: base.dailyNotes.get.handler(({ lastEventId, signal }) =>
        dailyNotes.stream.follow(lastEventId, signal),
      ),
      keepIn: base.dailyNotes.keepIn.handler(({ input, context }) =>
        dailyNotes.keepIn(input.projectId, personOf(context)),
      ),
      openToday: base.dailyNotes.openToday.handler(({ context }) =>
        dailyNotes.openToday(personOf(context)),
      ),
    },
    quickNote: {
      write: base.quickNote.write.handler(({ input, context }) =>
        quickNotes.write(input, personOf(context)),
      ),
      taskDatabases: base.quickNote.taskDatabases.handler(({ lastEventId, signal }) =>
        quickNotes.stream.follow(lastEventId, signal),
      ),
    },
    reminder: {
      open: base.reminder.open.handler(({ lastEventId, signal }) =>
        reminders.live.follow(lastEventId, signal),
      ),
      seen: base.reminder.seen.handler(({ input }) => reminders.seen(input.id)),
    },
    trash: {
      list: base.trash.list.handler(({ lastEventId, signal }) =>
        trash.live.follow(lastEventId, signal),
      ),
      restore: base.trash.restore.handler(({ input, context }) =>
        trash.restore(input.id, personOf(context)),
      ),
      deleteForGood: base.trash.deleteForGood.handler(async ({ input }) => ({
        ids: await trash.deleteForGood(input.ids),
      })),
    },
    search: {
      find: base.search.find.handler(({ input: { text, ...from } }) => search.find(text, from)),
    },
    files: {
      tree: base.files.tree.handler(({ input }) => files.tree(input.checkout)),
      read: base.files.read.handler(({ input }) => files.read(input.checkout, input.path)),
      now: base.files.now.handler(({ input }) => linkedFiles.now(input)),
      search: base.files.search.handler(({ input, signal }) => files.search(input, signal)),
      save: base.files.save.handler(({ input }) =>
        files.save(input.checkout, input.path, input.content, input.base),
      ),
    },
    git: {
      status: base.git.status.handler(({ input }) => workspaces.gitStatus(input.workspaceId)),
      diff: base.git.diff.handler(({ input }) =>
        workspaces.gitDiff(input.workspaceId, input.path, input.side),
      ),
      stage: base.git.stage.handler(({ input }) =>
        workspaces.stage(input.workspaceId, [input.path]),
      ),
      unstage: base.git.unstage.handler(({ input }) =>
        workspaces.unstage(input.workspaceId, [input.path]),
      ),
      stageHunk: base.git.stageHunk.handler(({ input }) =>
        workspaces.moveHunk(input.workspaceId, input.path, "unstaged", input.hunk, input.diffHash),
      ),
      unstageHunk: base.git.unstageHunk.handler(({ input }) =>
        workspaces.moveHunk(input.workspaceId, input.path, "staged", input.hunk, input.diffHash),
      ),
      stageAll: base.git.stageAll.handler(({ input }) =>
        workspaces.stage(input.workspaceId, "all"),
      ),
      unstageAll: base.git.unstageAll.handler(({ input }) =>
        workspaces.unstage(input.workspaceId, "all"),
      ),
      commit: base.git.commit.handler(({ input }) =>
        workspaces.commit(input.workspaceId, input.message),
      ),
      recentCommits: base.git.recentCommits.handler(({ input }) =>
        workspaces.recentCommits(input.workspaceId, input.limit),
      ),
      draftMessage: base.git.draftMessage.handler(async ({ input }) => ({
        message: await workspaces.draftMessage(input.workspaceId),
      })),
    },
    workspace: {
      list: base.workspace.list.handler(({ lastEventId, signal }) =>
        workspaces.live.follow(lastEventId, signal),
      ),
      subscribe: base.workspace.subscribe.handler(({ input, lastEventId, signal }) =>
        workspaces.follow(input.workspaceId, lastEventId, signal),
      ),
      create: base.workspace.create.handler(async ({ input }) => {
        await workspaces.assertMakeable(input);
        // A path names a file of the Main checkout: the Worktree doesn't exist yet.
        const brought = await broughtBy(input, { projectId: input.projectId });
        return workspaces.create({ ...input, attachments: brought });
      }),
      retrySetup: base.workspace.retrySetup.handler(({ input }) =>
        workspaces.retrySetup(input.workspaceId),
      ),
      createFrom: base.workspace.createFrom.handler(({ input }) => sources.search(input)),
      baseBranches: base.workspace.baseBranches.handler(({ input }) =>
        sources.baseBranches(input.projectId),
      ),
      runSetup: base.workspace.runSetup.handler(({ input }) =>
        workspaces.runSetup(input.workspaceId),
      ),
      startAnyway: base.workspace.startAnyway.handler(({ input }) =>
        workspaces.startAnyway(input.workspaceId),
      ),
      sessions: base.workspace.sessions.handler(({ input }) =>
        workspaces.sessions(input.workspaceId),
      ),
      startSession: base.workspace.startSession.handler(async ({ input }) =>
        workspaces.startSession(input.workspaceId, {
          text: input.text,
          attachments: await broughtBy(input, { workspaceId: input.workspaceId }),
          ...(input.mentions ? { mentions: input.mentions } : {}),
          ...(input.passages ? { passages: input.passages } : {}),
          ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
          ...(input.model === undefined ? {} : { model: input.model }),
          ...(input.reasoning === undefined ? {} : { reasoning: input.reasoning }),
        }),
      ),
      changes: base.workspace.changes.handler(({ input }) => workspaces.changes(input.workspaceId)),
      fileDiff: base.workspace.fileDiff.handler(({ input }) =>
        workspaces.fileDiff(input.workspaceId, input.path),
      ),
      runCheck: base.workspace.runCheck.handler(({ input }) =>
        workspaces.runCheck(input.workspaceId),
      ),
      stopCheck: base.workspace.stopCheck.handler(({ input }) =>
        workspaces.stopCheck(input.workspaceId),
      ),
      sendCheck: base.workspace.sendCheck.handler(({ input }) =>
        workspaces.sendCheck(input.workspaceId),
      ),
      land: base.workspace.land.handler(({ input }) =>
        workspaces.land(input.workspaceId, {
          route: input.route,
          ...(input.checkOverride ? { checkOverride: input.checkOverride } : {}),
          ...(input.title ? { title: input.title } : {}),
        }),
      ),
      setResult: base.workspace.setResult.handler(({ input }) =>
        workspaces.setResult(input.workspaceId, input.text),
      ),
      close: base.workspace.close.handler(({ input }) =>
        workspaces.close(input.workspaceId, input.discard ? { discard: true } : {}),
      ),
    },
    settings: {
      get: base.settings.get.handler(({ lastEventId, signal }) =>
        settings.live.follow(lastEventId, signal),
      ),
      update: base.settings.update.handler(({ input }) => settings.update(input)),
      setFavourite: base.settings.setFavourite.handler(({ input }) => settings.setFavourite(input)),
    },
    theme: {
      list: base.theme.list.handler(({ lastEventId, signal }) =>
        themes.follow(lastEventId, signal),
      ),
      create: base.theme.create.handler(async ({ input }) => {
        const made = await themes.create(input);
        settings.update({ theme: made.id });
        return made;
      }),
    },
  });
}

/** What a new Page is besides, as a Database: an empty one, or as one of Loom's own Templates has it. */
function databaseAsked(database: true | LoomTemplate | undefined, title: string | undefined) {
  if (database === undefined) return {};
  if (database === true) return { setup: newSetup([], randomUUID) };
  const made = fromLooms(database, randomUUID);
  return { ...made, title: title ?? made.title };
}

/** Whose files a Session's agent works with; null for one that opens none, whatever its Project has by now. */
function checkoutOf({ toolSet, workspaceId, projectId }: Session): CheckoutRef | null {
  if (toolSet !== "everything" || projectId === null) return null;
  return workspaceId ? { workspaceId } : { projectId };
}
