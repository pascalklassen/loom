// Home, where Loom opens: a message box for any Project or all of them, what waits for
// the person, what is due, what they had open, and the latest chats of every Project. A section
// with nothing in it isn't shown. Without a Project, it asks for the first.

import { allProjects, type Project } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check, ChevronDown, MessageCircle, Pencil, Search } from "lucide-react";
import { useState } from "react";
import { RestoreFromFolder } from "../backups/restore-from-folder.tsx";
import { ChatRows } from "../chats/chat-rows.tsx";
import { homeComposerKey, useComposerStore } from "../chats/composer-store.ts";
import { NewChatComposer } from "../chats/composer.tsx";
import { usePlaceOfChat, useSessions, waitingNewestFirst } from "../chats/sessions-query.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { NewProjectForm } from "../projects/new-project-form.tsx";
import { ProjectMark } from "../projects/project-mark.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { openQuickNote } from "../quick-note/quick-note-store.ts";
import { projectLink } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { Page, PageSection } from "../shell/page.tsx";
import { ShowMore } from "../shell/show-more.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { useRecent } from "../shell/recent-things.ts";
import { useThings, type Thing } from "../shell/things.tsx";
import { useNow } from "../workspaces/workspace-age.ts";
import { TodayOnHome } from "./today-on-home.tsx";

export function HomePage() {
  const projects = useProjects();
  if (!projects) return <Note busy>Loading…</Note>;
  return projects.length === 0 ? <FirstProject /> : <Home projects={projects} />;
}

function FirstProject() {
  const navigate = useNavigate();
  return (
    <Page>
      <NewProjectForm
        large
        heading={(nameId) => (
          <h1 className="text-page-title text-strong">
            <label htmlFor={nameId}>What is your first Project called?</label>
          </h1>
        )}
        onMade={({ id }) => void navigate(projectLink(id))}
      />
      <p className="flex flex-wrap items-center text-row text-muted-foreground">
        Used Loom before?
        <RestoreFromFolder present="nothing">
          <Button variant="link" className="-ml-1.5 touch:-ml-2.5">
            Restore a backup
          </Button>
        </RestoreFromFolder>
      </p>
    </Page>
  );
}

const cardsShown = 4;

function Home({ projects }: { projects: Project[] }) {
  const sessions = useSessions() ?? [];
  const thingAt = useThings();
  const recent = useRecent((state) => state.keys).flatMap((key) => thingAt(key) ?? []);
  const waiting = waitingNewestFirst(sessions);
  const placeOf = usePlaceOfChat();
  const first = recent.find(({ projectId }) => projects.some(({ id }) => id === projectId));
  return (
    <Page title={greeting(new Date(useNow()))}>
      <TopBarEnd>
        <QuickNoteButton />
        <SearchButton />
      </TopBarEnd>
      {/* It starts on the Project the person was in last. */}
      <HomeComposer projects={projects} first={first?.projectId ?? projects[0]!.id} />
      {waiting.length > 0 && (
        <PageSection title="Waiting for you">
          <ChatRows chats={waiting} label="Waiting for you" where={placeOf} />
        </PageSection>
      )}
      <TodayOnHome />
      {recent.length > 0 && (
        <PageSection title="Recent">
          <ul aria-label="Recent" className="grid grid-cols-2 gap-3 pt-0.5 sm:grid-cols-4">
            {recent.slice(0, cardsShown).map((thing) => (
              <ThingCard key={thing.key} thing={thing} />
            ))}
          </ul>
        </PageSection>
      )}
      <LatestChats projects={projects} />
    </Page>
  );
}

function QuickNoteButton() {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Quick note"
      title="Quick note"
      onClick={openQuickNote}
    >
      <Pencil />
    </Button>
  );
}

/** On a phone the sidebar, which has Search on top, is away. */
function SearchButton() {
  const setSearching = usePaletteStore((state) => state.setOpen);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Search"
      className="md:hidden"
      onClick={() => setSearching(true)}
    >
      <Search />
    </Button>
  );
}

/** By the clock of the device the person looks at. */
function greeting(now: Date): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return "Good morning";
  return hour >= 12 && hour < 18 ? "Good afternoon" : "Good evening";
}

function HomeComposer({ projects, first }: { projects: Project[]; first: string }) {
  const picked = useComposerStore((state) => state.projects[homeComposerKey]);
  const pick = useComposerStore((state) => state.setProject);
  // Null once the person picked all of them.
  const project =
    picked === null ? null : (projects.find(({ id }) => id === (picked ?? first)) ?? projects[0]!);
  const name = project?.name ?? allProjects;
  const mark = project ? <ProjectMark project={project} /> : <MessageCircle aria-hidden />;
  return (
    <NewChatComposer
      projectId={project?.id ?? null}
      composerKey={homeComposerKey}
      placeholder="Ask Claude, or say what should change"
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-w-0 shrink"
            aria-label={`Project: ${name}`}
          >
            {mark}
            <span className="truncate">{name}</span>
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {projects.map((each) => (
            <DropdownMenuItem key={each.id} onSelect={() => pick(homeComposerKey, each.id)}>
              <ProjectMark project={each} />
              <span className="flex-1">{each.name}</span>
              {each.id === project?.id && <Check aria-hidden />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => pick(homeComposerKey, null)}>
            <MessageCircle aria-hidden />
            <span className="flex-1">{allProjects}</span>
            {!project && <Check aria-hidden />}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </NewChatComposer>
  );
}

/** Something the person had open, as a card: what it is, its name, and where. */
function ThingCard({ thing }: { thing: Thing }) {
  return (
    <li className="relative flex min-h-32 min-w-0 flex-col gap-1 rounded-xl p-3.5 shadow-card hover:bg-accent">
      <span className="mb-auto flex items-start justify-between [&>:first-child]:size-5 [&>svg:first-child]:text-muted-foreground">
        {thing.icon}
        {thing.mark}
      </span>
      <Link
        {...thing.link}
        title={thing.title}
        className="line-clamp-2 text-row font-medium wrap-anywhere text-strong outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
      >
        {thing.title}
      </Link>
      <span className="truncate text-2xs text-muted-foreground">
        {thing.within.join(" › ") || "Project"}
      </span>
    </li>
  );
}

const chatsAtFirst = 3;

/** The Chats of every Project and those across all of them, the one that moved last first. */
function LatestChats({ projects }: { projects: Project[] }) {
  const [all, setAll] = useState(false);
  const placeOf = usePlaceOfChat();
  const known = new Set(projects.map(({ id }) => id));
  // A Workspace's chats are reached through it; a removed Project's are gone with it.
  const chats = (useSessions() ?? [])
    .filter(
      (session) =>
        !session.workspaceId && (session.projectId === null || known.has(session.projectId)),
    )
    .toSorted((a, b) => b.updatedAt - a.updatedAt);
  if (chats.length === 0) return null;
  return (
    <PageSection title="Latest chats">
      <ChatRows
        chats={all ? chats : chats.slice(0, chatsAtFirst)}
        label="Latest chats"
        where={placeOf}
      />
      <ShowMore inLine more={all ? 0 : chats.length - chatsAtFirst} onShow={() => setAll(true)} />
    </PageSection>
  );
}
