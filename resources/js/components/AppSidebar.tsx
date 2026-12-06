import { Link, router, usePage } from '@inertiajs/react';
import { FolderGit2, Settings, SquarePen, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { LoomLogo } from '@/components/Logo';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ProfileSwitcher } from '@/components/ProfileSwitcher';
import { LoginDialog, LoginNotice } from '@/components/Login';
import { attentionText, SessionStateIcon } from '@/components/SessionStateBadge';
import { UpdateNotice } from '@/components/UpdateNotice';
import { UsageMeter } from '@/components/UsageMeter';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
    SidebarRail,
} from '@/components/ui/sidebar';
import { plural, stageLabels } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { SidebarChat, SidebarData, SidebarEffort, SidebarProject } from '@/types';

const emptySidebar: SidebarData = { chats: [], projects: [], needs_you: 0 };

function AttentionDot({ label }: { label: string }) {
    return <span role="img" aria-label={label} className="size-1.5 shrink-0 rounded-full bg-amber-500" />;
}

/** What the user asked to delete, until they confirm or back out. */
type Deleting = { chat: SidebarChat } | { effort: SidebarEffort };

/** Hidden until the pointer or the keyboard is on its row, where it takes the place of the row's label. */
const onRowHover = {
    label: 'group-focus-within/row:hidden group-hover/row:hidden',
    link: 'group-focus-within/row:pr-7 group-hover/row:pr-7',
};

function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={onClick}
            className="absolute top-1/2 right-1 flex size-5 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 ring-sidebar-ring outline-hidden group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:bg-sidebar-border hover:text-destructive focus-visible:ring-2 [&>svg]:size-3.5"
        >
            <Trash2 />
        </button>
    );
}

function ChatItem({ chat, active, onDelete }: { chat: SidebarChat; active: boolean; onDelete: () => void }) {
    const showsState = chat.state === 'working' || chat.state === 'needs_you' || chat.state === 'interrupted';

    return (
        <SidebarMenuItem className="group/row">
            <SidebarMenuButton asChild isActive={active} size="sm" className={cn('text-[0.8125rem]', onRowHover.link)}>
                <Link
                    href={`/sessions/${chat.id}`}
                    title={chat.project_name ? `${chat.title} · ${chat.project_name}` : chat.title}
                    aria-current={active ? 'page' : undefined}
                >
                    <span className={cn('truncate', chat.state === 'ended' && 'text-muted-foreground')}>
                        {chat.title}
                    </span>
                    {showsState && (
                        <SessionStateIcon state={chat.state} className={cn('ml-auto size-3', onRowHover.label)} />
                    )}
                </Link>
            </SidebarMenuButton>
            <DeleteButton label={`Delete the Chat "${chat.title}"`} onClick={onDelete} />
        </SidebarMenuItem>
    );
}

function ProjectItem({
    project,
    path,
    onDelete,
}: {
    project: SidebarProject;
    path: string;
    onDelete: (effort: SidebarEffort) => void;
}) {
    const projectPath = `/projects/${project.id}`;

    return (
        <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={path === projectPath} size="sm" className="text-[0.8125rem]">
                <Link href={projectPath} aria-current={path === projectPath ? 'page' : undefined}>
                    <FolderGit2 />
                    <span className="truncate">{project.name}</span>
                    {project.needs_triage > 0 && (
                        <span
                            className="ml-auto shrink-0 rounded-full border px-1.5 text-[0.6875rem] text-muted-foreground"
                            title={plural(project.needs_triage, 'Issue needs', 'Issues need') + ' triage'}
                        >
                            {project.needs_triage}
                        </span>
                    )}
                </Link>
            </SidebarMenuButton>
            {project.efforts.length > 0 && (
                <SidebarMenuSub className="mr-0 pr-0">
                    {project.efforts.map((effort) => {
                        const effortPath = `/efforts/${effort.id}`;
                        return (
                            <SidebarMenuSubItem key={effort.id} className="group/row">
                                <SidebarMenuSubButton
                                    asChild
                                    size="sm"
                                    isActive={path === effortPath}
                                    className={onRowHover.link}
                                >
                                    <Link
                                        href={effortPath}
                                        title={effort.title}
                                        aria-current={path === effortPath ? 'page' : undefined}
                                    >
                                        <span className="truncate">{effort.title}</span>
                                        <span
                                            className={cn(
                                                'ml-auto flex shrink-0 items-center gap-1.5 pl-1 text-[0.6875rem] text-muted-foreground',
                                                onRowHover.label,
                                            )}
                                        >
                                            {effort.needs_you && <AttentionDot label="Needs you" />}
                                            {effort.ended ? 'Ended' : stageLabels[effort.stage]}
                                        </span>
                                    </Link>
                                </SidebarMenuSubButton>
                                <DeleteButton
                                    label={`Delete the Effort "${effort.title}"`}
                                    onClick={() => onDelete(effort)}
                                />
                            </SidebarMenuSubItem>
                        );
                    })}
                </SidebarMenuSub>
            )}
        </SidebarMenuItem>
    );
}

const named = (title: string) => <strong className="font-medium text-foreground">{title}</strong>;

function ChatDeletion({ chat }: { chat: SidebarChat }) {
    return (
        <>
            {named(chat.title)}
            {chat.state === 'ended' ? ': its ' : ' is Ended first, which stops Claude Code. Then its '}
            Transcript and its Retros are deleted for good, and this can't be undone.{' '}
            {chat.project_name === null
                ? 'Its scratch folder goes too, with whatever Claude Code wrote there.'
                : "What Claude Code changed in the Project's files stays as it is."}
        </>
    );
}

function EffortDeletion({ effort }: { effort: SidebarEffort }) {
    const merged = effort.stage === 'done';

    return (
        <>
            {named(effort.title)}
            {!effort.ended && !merged
                ? ' is Ended first: its Sessions end, and its Worktrees and branches are removed, together with any uncommitted or unmerged work in them. On GitHub, its pull request and issues are closed, if it has any. Then its '
                : ': its '}
            Sessions and their Transcripts, its Tickets, Drafts, Gates' results and Retros are deleted for good, and
            this can't be undone.{merged && ' What it merged stays in the Base branch.'}
            {effort.unreleased &&
                " No Release has carried it yet, so the next one's notes won't name it and its Bump won't count toward the next Version."}
        </>
    );
}

/** How the dialog asks about deleting a Chat or an Effort, and what confirming it sends. */
function deletionOf(deleting: Deleting) {
    if ('chat' in deleting) {
        const { chat } = deleting;

        return {
            title: 'Delete this Chat?',
            confirmLabel: 'Delete Chat',
            description: <ChatDeletion chat={chat} />,
            send: () => router.delete(`/chats/${chat.id}`, { preserveScroll: true }),
        };
    }

    const { effort } = deleting;

    return {
        title: 'Delete this Effort?',
        confirmLabel: 'Delete Effort',
        description: <EffortDeletion effort={effort} />,
        send: () => router.post(`/efforts/${effort.id}/deletion`, {}, { preserveScroll: true }),
    };
}

export function AppSidebar() {
    const page = usePage();
    const sidebar = page.props.sidebar ?? emptySidebar;
    const loom = page.props.loom;
    const path = page.url.split(/[?#]/)[0];
    const [deleting, setDeleting] = useState<Deleting | null>(null);
    // Kept while the dialog closes, so its text doesn't vanish mid-animation.
    const [shown, setShown] = useState<Deleting | null>(null);

    const askToDelete = (what: Deleting) => {
        setDeleting(what);
        setShown(what);
    };

    const shownDeletion = shown && deletionOf(shown);

    return (
        <Sidebar collapsible="offcanvas">
            <SidebarHeader className="gap-3">
                <Link
                    href="/"
                    aria-label="Loom: new chat"
                    className="flex h-8 w-fit items-center rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                >
                    <LoomLogo />
                </Link>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton asChild isActive={path === '/'}>
                            <Link href="/" aria-current={path === '/' ? 'page' : undefined}>
                                <SquarePen />
                                <span>New chat</span>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                    <SidebarMenuItem>
                        <SidebarMenuButton asChild isActive={path === '/projects'}>
                            <Link href="/projects" aria-current={path === '/projects' ? 'page' : undefined}>
                                <FolderGit2 />
                                <span>Projects</span>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>

            <SidebarContent>
                <SidebarGroup>
                    <SidebarGroupLabel>Chats</SidebarGroupLabel>
                    <SidebarGroupContent>
                        {sidebar.chats.length === 0 ? (
                            <p className="px-2 py-1 text-xs text-muted-foreground">No Chats yet.</p>
                        ) : (
                            <SidebarMenu className="gap-px">
                                {sidebar.chats.map((chat) => (
                                    <ChatItem
                                        key={chat.id}
                                        chat={chat}
                                        active={path === `/sessions/${chat.id}`}
                                        onDelete={() => askToDelete({ chat })}
                                    />
                                ))}
                            </SidebarMenu>
                        )}
                    </SidebarGroupContent>
                </SidebarGroup>

                <SidebarGroup>
                    <SidebarGroupLabel>Projects</SidebarGroupLabel>
                    <SidebarGroupContent>
                        {sidebar.projects.length === 0 ? (
                            <p className="px-2 py-1 text-xs text-muted-foreground">
                                No Projects yet.{' '}
                                <Link href="/projects" className="underline underline-offset-3 hover:text-foreground">
                                    Register one
                                </Link>
                            </p>
                        ) : (
                            <SidebarMenu className="gap-px">
                                {sidebar.projects.map((project) => (
                                    <ProjectItem
                                        key={project.id}
                                        project={project}
                                        path={path}
                                        onDelete={(effort) => askToDelete({ effort })}
                                    />
                                ))}
                            </SidebarMenu>
                        )}
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>

            <SidebarFooter>
                <UpdateNotice />
                <LoginNotice />
                <LoginDialog />
                <ProfileSwitcher />
                <UsageMeter />
                <p
                    role="status"
                    className={cn(
                        'flex items-center gap-2 px-2 py-1 text-xs',
                        sidebar.needs_you > 0 ? cn('font-medium', attentionText) : 'text-muted-foreground',
                    )}
                >
                    {sidebar.needs_you > 0 ? (
                        <>
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />
                            {plural(sidebar.needs_you, 'item needs you', 'items need you')}
                        </>
                    ) : (
                        'Nothing needs you'
                    )}
                </p>
                {loom?.served && page.props.user && (
                    <div className="flex items-center gap-2 px-2 text-xs text-muted-foreground">
                        <Link
                            href="/settings"
                            title="Settings"
                            aria-current={path === '/settings' ? 'page' : undefined}
                            className="flex min-w-0 items-center gap-1.5 hover:text-foreground"
                        >
                            <Settings className="size-3.5 shrink-0" />
                            <span className="truncate">{page.props.user.name}</span>
                        </Link>
                        <Link
                            href="/users"
                            aria-current={path === '/users' ? 'page' : undefined}
                            className="ml-auto shrink-0 hover:text-foreground"
                        >
                            Users
                        </Link>
                        <Link href="/sign-in" method="delete" as="button" className="shrink-0 hover:text-foreground">
                            Sign out
                        </Link>
                    </div>
                )}
                {loom && <p className="px-2 pb-1 text-[0.6875rem] text-muted-foreground/70">Loom {loom.version}</p>}
            </SidebarFooter>
            <SidebarRail />

            <ConfirmDialog
                open={deleting !== null}
                onOpenChange={(open) => !open && setDeleting(null)}
                title={shownDeletion?.title ?? ''}
                description={shownDeletion?.description}
                confirmLabel={shownDeletion?.confirmLabel ?? ''}
                destructive
                onConfirm={() => deleting && deletionOf(deleting).send()}
            />
        </Sidebar>
    );
}
