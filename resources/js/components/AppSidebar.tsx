import { Link, usePage } from '@inertiajs/react';
import { FolderGit2, Settings, SquarePen } from 'lucide-react';
import { LoomLogo } from '@/components/Logo';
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
import type { SidebarChat, SidebarData, SidebarProject } from '@/types';

const emptySidebar: SidebarData = { chats: [], projects: [], needs_you: 0 };

function AttentionDot({ label }: { label: string }) {
    return <span role="img" aria-label={label} className="size-1.5 shrink-0 rounded-full bg-amber-500" />;
}

function ChatItem({ chat, active }: { chat: SidebarChat; active: boolean }) {
    const showsState = chat.state === 'working' || chat.state === 'needs_you' || chat.state === 'interrupted';

    return (
        <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={active} size="sm" className="text-[0.8125rem]">
                <Link
                    href={`/sessions/${chat.id}`}
                    title={chat.project_name ? `${chat.title} · ${chat.project_name}` : chat.title}
                    aria-current={active ? 'page' : undefined}
                >
                    <span className={cn('truncate', chat.state === 'ended' && 'text-muted-foreground')}>
                        {chat.title}
                    </span>
                    {showsState && <SessionStateIcon state={chat.state} className="ml-auto size-3" />}
                </Link>
            </SidebarMenuButton>
        </SidebarMenuItem>
    );
}

function ProjectItem({ project, path }: { project: SidebarProject; path: string }) {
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
                            <SidebarMenuSubItem key={effort.id}>
                                <SidebarMenuSubButton asChild size="sm" isActive={path === effortPath}>
                                    <Link
                                        href={effortPath}
                                        title={effort.title}
                                        aria-current={path === effortPath ? 'page' : undefined}
                                    >
                                        <span className="truncate">{effort.title}</span>
                                        <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-1 text-[0.6875rem] text-muted-foreground">
                                            {effort.needs_you && <AttentionDot label="Needs you" />}
                                            {effort.ended ? 'Ended' : stageLabels[effort.stage]}
                                        </span>
                                    </Link>
                                </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                        );
                    })}
                </SidebarMenuSub>
            )}
        </SidebarMenuItem>
    );
}

export function AppSidebar() {
    const page = usePage();
    const sidebar = page.props.sidebar ?? emptySidebar;
    const loom = page.props.loom;
    const path = page.url.split(/[?#]/)[0];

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
                                    <ChatItem key={chat.id} chat={chat} active={path === `/sessions/${chat.id}`} />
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
                                    <ProjectItem key={project.id} project={project} path={path} />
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
        </Sidebar>
    );
}
