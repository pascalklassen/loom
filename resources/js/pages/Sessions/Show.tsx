import { Head, router } from '@inertiajs/react';
import { Ellipsis } from 'lucide-react';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { choiceLabel } from '@/components/ModelPicker';
import { PageHeader, type Crumb } from '@/components/PageHeader';
import { SessionView } from '@/components/session/SessionView';
import { SessionStateBadge } from '@/components/SessionStateBadge';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { sessionKindLabels } from '@/lib/labels';
import type { ClaudeInfo, SessionSummary } from '@/types';

type ShowProps = {
    session: SessionSummary;
    project: { id: number; name: string } | null;
    effort: { id: number; title: string } | null;
    /** The Account the Session runs under, for good. */
    account: string | null;
    claude: ClaudeInfo;
};

export default function Show({ session, project, effort, account, claude }: ShowProps) {
    const [ending, setEnding] = useState(false);
    const menuButton = useRef<HTMLButtonElement>(null);

    const crumbs: Crumb[] = [];
    if (project) {
        crumbs.push({ label: project.name, href: `/projects/${project.id}` });
    }
    if (effort) {
        crumbs.push({ label: effort.title, href: `/efforts/${effort.id}` });
    }

    const model =
        session.model === null
            ? null
            : choiceLabel(claude.models, { model: session.model, reasoningLevel: session.reasoning_level });

    return (
        <>
            <Head title={session.title} />
            <PageHeader
                title={session.title}
                crumbs={crumbs}
                meta={
                    <>
                        <SessionStateBadge state={session.state} />
                        {session.kind !== 'chat' && (
                            <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                                {sessionKindLabels[session.kind]} Session
                            </span>
                        )}
                    </>
                }
            >
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            ref={menuButton}
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Session details and actions"
                        >
                            <Ellipsis />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-72">
                        <DropdownMenuLabel className="flex flex-col gap-1.5 font-normal">
                            <span className="text-xs text-muted-foreground">Working directory</span>
                            <span className="font-mono text-xs break-all">{session.cwd}</span>
                            {model && (
                                <>
                                    <span className="mt-1 text-xs text-muted-foreground">Model</span>
                                    <span className="text-xs">{model}</span>
                                </>
                            )}
                            {account && (
                                <>
                                    <span className="mt-1 text-xs text-muted-foreground">Account</span>
                                    <span className="text-xs">{account}</span>
                                </>
                            )}
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            variant="destructive"
                            disabled={session.state === 'ended'}
                            onSelect={() => setEnding(true)}
                        >
                            End Session…
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </PageHeader>

            <SessionView session={session} claude={claude} />

            <ConfirmDialog
                open={ending}
                onOpenChange={setEnding}
                title="End this Session?"
                description="Claude Code stops and the Session can no longer be continued. Its Transcript stays."
                confirmLabel="End Session"
                destructive
                returnFocusTo={menuButton}
                onConfirm={() => router.delete(`/sessions/${session.id}`)}
            />
        </>
    );
}
