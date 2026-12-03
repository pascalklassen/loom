import type { ReactNode } from 'react';
import { ChangedFiles } from '@/components/changes/ChangedFiles';
import { choiceLabel } from '@/components/ModelPicker';
import { SessionStateBadge } from '@/components/SessionStateBadge';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { sessionKindLabels } from '@/lib/labels';
import type { ClaudeInfo, SessionChanges, SessionDetails, SessionSummary } from '@/types';

export type SessionSidePanelProps = {
    session: SessionSummary;
    details: SessionDetails;
    changes: SessionChanges;
    claude: ClaudeInfo;
    /** Opens the Changes sheet on the Session's whole Change, scrolled to this file. */
    onOpenFile: (path: string) => void;
    /** Sections shown after Changed files. */
    children?: ReactNode;
};

function PanelSection({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-3">
            <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
            {children}
        </section>
    );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm">{children}</dd>
        </div>
    );
}

function About({ session, details, claude }: Pick<SessionSidePanelProps, 'session' | 'details' | 'claude'>) {
    return (
        <PanelSection title="About">
            <dl className="flex flex-col gap-3">
                <Detail label="State">
                    <SessionStateBadge state={session.state} />
                </Detail>
                <Detail label="Kind">{sessionKindLabels[session.kind]} Session</Detail>
                <Detail label="Model">
                    {session.model === null
                        ? "Claude Code's default"
                        : choiceLabel(claude.models, { model: session.model, reasoningLevel: session.reasoning_level })}
                </Detail>
                {details.account && <Detail label="Account">{details.account}</Detail>}
                <Detail label="Working directory">
                    <span className="font-mono text-xs break-all">{session.cwd}</span>
                </Detail>
                {details.branch && (
                    <Detail label="Branch">
                        <span className="font-mono text-xs break-all">{details.branch}</span>
                    </Detail>
                )}
            </dl>
        </PanelSection>
    );
}

function Changes({ changes, onOpenFile }: Pick<SessionSidePanelProps, 'changes' | 'onOpenFile'>) {
    return (
        <PanelSection title="Changed files">
            {!changes.kept ? (
                <p className="text-sm text-muted-foreground">This Session was recorded before Loom kept Changes.</p>
            ) : changes.files.length === 0 ? (
                <p className="text-sm text-muted-foreground">Claude Code hasn't changed any files yet.</p>
            ) : (
                <ChangedFiles files={changes.files} onOpen={onOpenFile} />
            )}
        </PanelSection>
    );
}

function PanelBody(props: SessionSidePanelProps) {
    return (
        <div className="flex flex-col gap-6 p-4">
            <About {...props} />
            <Changes changes={props.changes} onOpenFile={props.onOpenFile} />
            {props.children}
        </div>
    );
}

/** The Session's side panel, beside its Transcript on a wide window. */
export function SessionSidePanel(props: SessionSidePanelProps) {
    return (
        <aside aria-label="Session details" className="min-h-0 w-80 shrink-0 overflow-y-auto border-l">
            <PanelBody {...props} />
        </aside>
    );
}

/** The same panel as a sheet: on a narrow window, or from a page that shows the Session in a pane. */
export function SessionSidePanelSheet({
    open,
    onOpenChange,
    ...props
}: SessionSidePanelProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="gap-0 overflow-y-auto">
                <SheetHeader className="border-b pr-12">
                    <SheetTitle className="truncate">{props.session.title}</SheetTitle>
                    <SheetDescription className="sr-only">The Session's details</SheetDescription>
                </SheetHeader>
                <PanelBody {...props} />
            </SheetContent>
        </Sheet>
    );
}
