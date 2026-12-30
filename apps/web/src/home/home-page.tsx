// Home, where Loom opens: a message box for any Project or all of them, what waits for
// the person, what is due, what they had open, and the latest chats of every Project. A section
// with nothing in it isn't shown. Without a Project, it asks for the first.

import { t } from "@loom/language";
import type { Project } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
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
import { PageCard, PageCards, wholeCard } from "../shell/page-cards.tsx";
import { Page, PageSection } from "../shell/page.tsx";
import { ShowMore } from "../shell/show-more.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { useRecent } from "../shell/recent-things.ts";
import { useThings, type Thing } from "../shell/things.tsx";
import { useNow } from "../workspaces/workspace-age.ts";
import { TodayOnHome } from "./today-on-home.tsx";

export function HomePage() {
  const projects = useProjects();
  if (!projects) return <Note busy>{t("common.loading")}</Note>;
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
            <label htmlFor={nameId}>{t("home.firstProject")}</label>
          </h1>
        )}
        onMade={({ id }) => void navigate(projectLink(id))}
      />
      <p className="flex flex-wrap items-center text-row text-muted-foreground">
        {t("home.usedBefore")}
        <RestoreFromFolder present="nothing">
          <Button variant="link" className="-ml-1.5 touch:-ml-2.5">
            {t("backups.restoreOne")}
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
        <PageSection title={t("home.waiting")}>
          <ChatRows chats={waiting} label={t("home.waiting")} where={placeOf} />
        </PageSection>
      )}
      <TodayOnHome />
      {recent.length > 0 && (
        <PageSection title={t("home.recent")}>
          <PageCards label={t("home.recent")}>
            {recent.slice(0, cardsShown).map((thing) => (
              <ThingCard key={thing.key} thing={thing} />
            ))}
          </PageCards>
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
      aria-label={t("actions.titles.quickNoteOpen")}
      title={t("actions.titles.quickNoteOpen")}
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
      aria-label={t("search.title")}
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
  if (hour >= 5 && hour < 12) return t("home.morning");
  return hour >= 12 && hour < 18 ? t("home.afternoon") : t("home.evening");
}

function HomeComposer({ projects, first }: { projects: Project[]; first: string }) {
  const picked = useComposerStore((state) => state.projects[homeComposerKey]);
  const pick = useComposerStore((state) => state.setProject);
  // Null once the person picked all of them.
  const project =
    picked === null ? null : (projects.find(({ id }) => id === (picked ?? first)) ?? projects[0]!);
  const name = project?.name ?? t("things.allProjects");
  const mark = project ? <ProjectMark project={project} /> : <MessageCircle aria-hidden />;
  return (
    <NewChatComposer
      projectId={project?.id ?? null}
      composerKey={homeComposerKey}
      placeholder={t("home.ask")}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="min-w-0 shrink"
            aria-label={t("home.projectIs", { project: name })}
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
            <span className="flex-1">{t("things.allProjects")}</span>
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
    <PageCard icon={thing.icon} mark={thing.mark}>
      <Link {...thing.link} title={thing.title} className={cn(wholeCard, "line-clamp-2")}>
        {thing.title}
      </Link>
      <span className="truncate text-2xs text-muted-foreground">
        {thing.within.join(" › ") || t("things.project")}
      </span>
    </PageCard>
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
    <PageSection title={t("home.latestChats")}>
      <ChatRows
        chats={all ? chats : chats.slice(0, chatsAtFirst)}
        label={t("home.latestChats")}
        where={placeOf}
      />
      <ShowMore inLine more={all ? 0 : chats.length - chatsAtFirst} onShow={() => setAll(true)} />
    </PageSection>
  );
}
