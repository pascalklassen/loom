// Loom's own tools, as one Session's agent gets them when it starts. They are
// made for that Session, so each knows who asks, and what the Session may see and
// change is decided in one place (sight.ts).

import {
  linkAddressOf,
  type Day,
  type FileNow,
  type FileNowInput,
  type Page,
  type Project,
  type SentAttachment,
  type Session,
  type Workspace,
} from "@loom/contract";
import type { OffLimits } from "../agents/agent.ts";
import { ToolRefusal, type AgentTools } from "../agents/agent-tool.ts";
import type { AttachmentTexts } from "../attachments/attachment-texts.ts";
import type { Attachments } from "../attachments/attachments.ts";
import type { Uploads } from "../files/uploads.ts";
import type { Pictures } from "../blocks/pictures.ts";
import type { Databases } from "../databases/databases.ts";
import type { Imports } from "../databases/imports.ts";
import type { Pages } from "../pages/pages.ts";
import type { Photos } from "../photos/photos.ts";
import type { Search } from "../search/search.ts";
import type { Trash } from "../trash/trash.ts";
import { contentRule } from "./content.ts";
import { changeDatabaseTool } from "./change-database.ts";
import { createTool } from "./create.ts";
import { deleteTool } from "./delete.ts";
import { editTool } from "./edit.ts";
import { findTool } from "./find.ts";
import { findPhotosTool } from "./find-photos.ts";
import { importCsvTool } from "./import-csv.ts";
import type { KnownPages } from "./known-pages.ts";
import { moveTool } from "./move.ts";
import { Places } from "./place.ts";
import { readTool } from "./read.ts";
import { messageFiles, SessionFiles } from "./session-files.ts";
import type { SessionTools } from "./session-tools.ts";
import { Sight } from "./sight.ts";
import type { Trials } from "../trials/trials.ts";
import { toolSetWords } from "./tool-set-words.ts";
import { restoreTool, type WaysBack } from "./restore.ts";
import { stampsOf, takeOverTool } from "./take-over.ts";
import { tryOutTool, type TryOutOptions } from "./try-out.ts";

export interface LoomToolsOptions {
  session: (id: string) => Session | undefined;
  /** The Pages the person mentioned in a Session, by their ids. */
  mentionedIn: (sessionId: string) => readonly string[];
  /** The Page a Workspace was started from, by its id. */
  sourcePage: (workspaceId: string) => string | null;
  projects: () => readonly Project[];
  workspaces: () => readonly Workspace[];
  sessions: () => readonly Session[];
  fileNow: (link: FileNowInput) => Promise<FileNow>;
  pages: Pages;
  databases: Databases;
  imports: Imports;
  search: Search;
  trash: Trash;
  known: KnownPages;
  texts: AttachmentTexts;
  attachments: Attachments;
  photos: (Pick<Photos, "search" | "small" | "take"> & Partial<Pick<Photos, "into">>) | undefined;
  /** The Pages that hold an Attachment now. */
  holding: (attachmentId: string) => readonly string[];
  /** Where an open Workspace's Worktree is; throws when there is none. */
  worktree: (workspaceId: string) => string;
  /** What went with the Session's messages, and where its agent's copy of one lies. */
  sent: (sessionId: string) => readonly SentAttachment[];
  copyOf: (sessionId: string, attachment: SentAttachment) => string;
  uploads: Uploads;
  /** Whether the person said this in the Session. */
  hasSaid: (sessionId: string, words: string) => boolean;
  /** What no agent may open. */
  offLimits: () => readonly OffLimits[];
  reminders: SessionTools["reminders"];
  today: () => Day;
  /** Where an agent tries something out; none on the copy itself. */
  trials?: Pick<Trials, "use">;
  /** Takes pictures of a Page; absent where there is no window for it. */
  pictures?: Pictures | undefined;
  /** Names the turn a Session is in. */
  turn: (sessionId: string) => string;
  /** A Session's agent was given one part of a Page's text, of so many. */
  hasRead: (sessionId: string, pageId: string, part: number, parts: number) => void;
  /** A Page has another width than `was` says since this turn. */
  widened: (was: Pick<Page, "id" | "wide">, its: { sessionId: string; turn: string }) => void;
  /** What brings back what was; none on a copy. */
  waysBack?: Pick<WaysBack, "restoring" | "undo" | "atOnce">;
  /** Rows of a file came into a Database in this turn. */
  importedInto: (databaseId: string, turn: string) => void;
  /** A Session's agent wrote on these Pages. */
  wroteOn: (sessionId: string, pageIds: readonly string[]) => void;
}

/** Claude Code gives its model the first 4,096 letters of all that `loomTools` puts together. */
const instructions = ({
  sees,
  whereToWrite,
  tasksOf,
  inProject,
}: {
  sees: string;
  whereToWrite: string;
  /** Whose Tasks those are that a spec is split into. */
  tasksOf: string;
  /** What `in` says to make a Database there. */
  inProject: string;
}) => `Loom is the app the person talks to you in. They keep Pages in it: notes, specs, decisions, plans. ${sees}

- When a question may be answered in what they wrote down, such as "what did we decide about …", look with find, then read what fits. Say so when the Pages don't answer it.
- When you name a Page in an answer, link it with its address: [its title](/pages/<id>).
- Make, change, move and delete Pages without asking first, whatever the permission mode: the person sees every change as it happens and can take it back. Do what they asked for, and leave their other Pages alone.
- A Database is a Page whose Pages are its rows and share Properties. Read gives it as a table, find gives the rows that fit a condition, and each row is a Page to read, change, move or delete like any other. Make one for things of one kind that have values to compare, such as books or expenses, not for plain text. Its Properties, the values a Choice, Tags or a Status can have, and its Views are changed with change_database. The person puts its rows in one order by hand, the one read gives them in: “the top one” is the first there.
- Test on a copy, never in the person's Pages: try_out does it, with rows and values you make up, Buttons and days that go by. So check a Formula, a filter or a Repeat you set up.
- A row in a Database with a Status is a Task, and always has a status. A status counts as todo, doing or done, whatever the person calls it.
- Asked to split a Page, such as a spec, into Tasks, read it first: it names the Tasks that link to it already. Add only what is missing, and that at once, without asking anything first: with create, in as few calls as it takes, as rows of the Database that ${tasksOf} keeps its Tasks in. Each says what there is to do and has a link to the spec, [its title](/pages/<id>), in its text or in a Pages Property meant for it. Give each the first todo status. find lists every Database, and read shows whether one has a Status; of several, take the one with work like this in it. One in a Workspace or in a Template is not meant. Where there is none, make it first: \`{ "title": "Tasks", "in": "${inProject}", "from": "Tasks" }\`. Then stop: only the person starts a Task.
- ${whereToWrite}
- ${contentRule}`;

/** What else a link in a Page may lead to, for this Session. */
const linkWords = (session: Session): string =>
  session.projectId === null ? linksAcrossProjects(session) : linksInOneProject(session);

const linksAcrossProjects = ({ id }: Session): string => `
- A link in a Page may also lead to a Workspace or a chat of any Project, [its name](/workspaces/<id>) and [its name](/chats/<id>); this chat is at /chats/${id}. It always shows the name as it is now. Of a Workspace you get how it is too, of a chat only the name. Of a file you get only the path it was linked with and its Project's name: this chat opens none, and can't link to one.`;

const linksInOneProject = ({ id, projectId, toolSet }: Session): string => `
- A link in a Page may also lead to a Workspace or a chat of this Project, [its name](/workspaces/<id>) and [its name](/chats/<id>); this chat is at /chats/${id}. It always shows the name as it is now. Of a chat, and of a Workspace of another Project, you get only the name.${
  toolSet === "everything"
    ? ` To a file of this Project it is [its path](/projects/${projectId}/files/<path>), with #L40-L52 at the end for lines, and means the file as it is today: read it in your own copy of the code. Once it was moved, the words of the link have its path and lines of today, whatever its address says. Of a file of another Project you get only the path.`
    : " Of a file you get only the path."
}`;

const inOneProject = instructions({
  sees: "You see the Pages of this chat's Project, its Workspaces' included, and every Page the person mentions in a message, with all that is in it, whichever Project it is in; and you may change them. Of a Page elsewhere that one of them links to, you see only the title.",
  whereToWrite:
    "Asked to write something down, with no place named, make a Page. Two things go into a file of the repository instead: what the repository's own instructions name a file for, and a doc that has to change together with the code, such as a README, a glossary or a decision record.",
  tasksOf: "this Project",
  inProject: "project",
});

const acrossProjects = instructions({
  sees: "This chat is across all Projects: you see the Pages of every one, their Workspaces' included, and may change them.",
  whereToWrite:
    "Asked to write something down, make a Page. It has to go into a Project, a Workspace or another Page. Where the person names none and what is there doesn't make it plain, ask them which. A `create` without `in` makes nothing and names every Project and open Workspace.",
  tasksOf: "the spec's Project",
  inProject: "<that Project>",
});

/** What an agent at work in a Workspace is told besides. */
const inWorkspace = (id: string): string => `
- This chat works in a Workspace, which is at ${linkAddressOf({ kind: "workspace", id })}. Pages you make go into the Workspace, unless the person names another place.
- Pages have no branch. What you change in the Project's own Pages applies at once and stays, even if this Workspace never lands. Change those only when the work calls for it.`;

/** What a Session may see and change, as it is whenever it is asked. */
export function sightOf(
  sessionId: string,
  options: Pick<
    LoomToolsOptions,
    | "session"
    | "mentionedIn"
    | "sourcePage"
    | "projects"
    | "workspaces"
    | "sessions"
    | "fileNow"
    | "pages"
    | "holding"
  >,
): Sight {
  const { pages } = options;
  const session = () => options.session(sessionId);
  return new Sight({
    session,
    mentioned: () => options.mentionedIn(sessionId),
    source: () => {
      const { workspaceId } = session() ?? {};
      return workspaceId === undefined ? null : options.sourcePage(workspaceId);
    },
    pages: () => pages.list(),
    projects: options.projects,
    pageById: (id) => pages.find(id),
    workspaces: options.workspaces,
    sessions: options.sessions,
    fileNow: options.fileNow,
    holding: options.holding,
  });
}

/** What the tools of a Session's agent work with. */
function toolsOf(sessionId: string, options: LoomToolsOptions): SessionTools {
  const { pages, databases, imports, search, trash, texts, attachments } = options;
  const session = () => options.session(sessionId);
  const known = options.known.of(sessionId);
  const sight = sightOf(sessionId, options);
  const message = messageFiles({
    sent: () => options.sent(sessionId),
    copyOf: (attachment) => options.copyOf(sessionId, attachment),
    uploads: options.uploads,
    hasSaid: (words) => options.hasSaid(sessionId, words),
  });
  return {
    pages,
    databases,
    imports,
    search,
    trash,
    texts,
    attachments,
    files: new SessionFiles({
      session,
      worktree: options.worktree,
      message,
      offLimits: options.offLimits,
      attachments,
      sight,
      known,
    }),
    message,
    places: () => new Places(options.projects(), options.workspaces()),
    sight,
    known,
    hasRead: (...read) => options.hasRead(sessionId, ...read),
    reminders: options.reminders,
    // A chat that sees every Page has no way out, and this would be one.
    photos: session()?.toolSet === "pages" ? undefined : options.photos,
    pictures: options.pictures,
    today: options.today,
    by: () => ({
      by: { kind: "session", sessionId },
      client: null,
      turn: options.turn(sessionId),
    }),
    importedInto: (databaseId) => options.importedInto(databaseId, options.turn(sessionId)),
    widened: (was) => options.widened(was, { sessionId, turn: options.turn(sessionId) }),
    wroteOn: (pageIds) => options.wroteOn(sessionId, pageIds),
  };
}

/** Each of them does its work wherever `SessionTools` leads, on a copy too. */
const makers = [
  findTool,
  readTool,
  createTool,
  editTool,
  moveTool,
  deleteTool,
  changeDatabaseTool,
  importCsvTool,
];

/** The same tools over a copy, for an agent that tries something out. */
function onCopy(sessionId: string, options: LoomToolsOptions): TryOutOptions["onCopy"] {
  return async (goOn, work) => {
    if (!options.trials) throw new ToolRefusal("There is no copy of a copy.");
    return options.trials.use(sessionId, { goOn }, (trial) => {
      trial.known ??= options.known.copyFor(sessionId);
      trial.asOf ??= stampsOf(trial.has.pages.list());
      const { coming, ...has } = trial.has;
      const tools = toolsOf(sessionId, {
        ...options,
        ...has,
        known: trial.known,
        // One that is taken there goes with the copy; take_over takes it again.
        photos: options.photos?.into?.(trial.has.attachments),
        reminders: { ...options.reminders, coming },
        // What is done to a copy is no change of the turn, and no news to anyone.
        hasRead: () => {},
        importedInto: () => {},
        widened: () => {},
        wroteOn: () => {},
      });
      return work(trial, { tools, all: makers.map((make) => make(tools)) });
    });
  };
}

export function loomTools(sessionId: string, options: LoomToolsOptions): AgentTools {
  const tools = toolsOf(sessionId, options);
  const chat = options.session(sessionId);
  const all = makers.map((make) => make(tools));
  const copy = { onCopy: onCopy(sessionId, options) };
  return {
    instructions:
      (chat?.projectId === null ? acrossProjects : inOneProject) +
      (chat ? linkWords(chat) : "") +
      (chat?.workspaceId ? inWorkspace(chat.workspaceId) : "") +
      toolSetWords[chat?.toolSet ?? "everything"],
    tools: [
      ...all,
      ...(options.waysBack
        ? [
            restoreTool(tools, {
              ...options.waysBack,
              sessionId,
              turn: () => options.turn(sessionId),
            }),
          ]
        : []),
      ...(tools.photos ? [findPhotosTool({ photos: tools.photos })] : []),
      tryOutTool(tools, copy),
      takeOverTool({ ...copy, all, pages: options.pages }),
    ],
  };
}
