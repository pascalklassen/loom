import { Link, router } from '@inertiajs/react';
import { ArrowUp, Square } from 'lucide-react';
import { useRef, useState } from 'react';
import { type ModelChoice, ModelPicker } from '@/components/ModelPicker';
import { PermissionModeSelect } from '@/components/PermissionModeSelect';
import { PromptInput } from '@/components/PromptInput';
import { attentionText } from '@/components/SessionStateBadge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { UsageWarning } from '@/components/UsageMeter';
import { useDraft } from '@/hooks/use-stored-state';
import type { LiveStatus } from '@/lib/transcript';
import { cn } from '@/lib/utils';
import type { ClaudeCommand, ClaudeModel, PermissionMode } from '@/types';

const visit = { preserveScroll: true, preserveState: true } as const;

type SessionComposerProps = {
    sessionId: number;
    status: LiveStatus;
    commands: ClaudeCommand[];
    models: ClaudeModel[];
    /** The model and Reasoning level the Session runs at. */
    model: ModelChoice;
    /** Waiting points still open in this Session. */
    openWaitingPoints: number;
    reconnecting: boolean;
    onModeChange: (mode: PermissionMode) => void;
    /** A message was sent: bring the Transcript back to its end. */
    onSend: () => void;
};

function StatusLine({
    status,
    openWaitingPoints,
    reconnecting,
}: Pick<SessionComposerProps, 'status' | 'openWaitingPoints' | 'reconnecting'>) {
    let content: React.ReactNode = null;

    if (reconnecting) {
        content = <span className={attentionText}>Connection lost. Reconnecting…</span>;
    } else {
        switch (status.state) {
            case 'working':
                content = (
                    <>
                        <Spinner aria-hidden="true" aria-label={undefined} role="presentation" className="size-3" />
                        <span>Claude Code is working</span>
                    </>
                );
                break;
            case 'needs_you':
                content = (
                    <span className={cn('font-medium', attentionText)}>
                        {openWaitingPoints > 0
                            ? 'Claude Code needs you: respond above to let it continue'
                            : 'Claude Code needs you'}
                    </span>
                );
                break;
            case 'interrupted':
                content = <span className={attentionText}>Interrupted. It continues when you send a message.</span>;
                break;
            case 'ended':
                content = (
                    <span>
                        This Session has ended.{' '}
                        <Link href="/" className="font-medium text-foreground underline underline-offset-3">
                            Start a new chat
                        </Link>
                    </span>
                );
                break;
            case 'idle':
                break;
        }
    }

    // Always rendered at a fixed height, so a state change never moves the composer.
    return (
        <div role="status" className="flex h-6 items-center gap-1.5 px-1 text-xs text-muted-foreground">
            {content}
        </div>
    );
}

/** The docked message box of a Session: send, Stop, permission mode and slash-command completion. */
export function SessionComposer({
    sessionId,
    status,
    commands,
    models,
    model,
    openWaitingPoints,
    reconnecting,
    onModeChange,
    onSend,
}: SessionComposerProps) {
    const [text, setText] = useDraft(`session:${sessionId}`);
    const [sending, setSending] = useState(false);
    const [stopping, setStopping] = useState(false);
    const inputRef = useRef<HTMLTextAreaElement>(null);

    const ended = status.state === 'ended';
    const running = status.state === 'working' || status.state === 'needs_you';
    const canSend = !ended && !sending && text.trim() !== '';

    const send = () => {
        if (!canSend) {
            return;
        }

        const sent = text;
        setText('');
        onSend();

        router.post(
            `/sessions/${sessionId}/messages`,
            { text: sent },
            {
                ...visit,
                onStart: () => setSending(true),
                onFinish: () => setSending(false),
                // Refused: give the message back rather than lose it.
                onError: () => setText(sent),
            },
        );
    };

    const stop = () => {
        router.post(
            `/sessions/${sessionId}/interrupt`,
            {},
            { ...visit, onStart: () => setStopping(true), onFinish: () => setStopping(false) },
        );
    };

    const changeMode = (mode: PermissionMode) => {
        onModeChange(mode);
        router.put(`/sessions/${sessionId}/mode`, { permission_mode: mode }, visit);
        inputRef.current?.focus();
    };

    const switchModel = (choice: ModelChoice) => {
        router.put(
            `/sessions/${sessionId}/model`,
            { model: choice.model, reasoning_level: choice.reasoningLevel },
            visit,
        );
    };

    return (
        <div className="shrink-0 px-4 pb-4">
            <div className="mx-auto w-full max-w-3xl">
                <StatusLine status={status} openWaitingPoints={openWaitingPoints} reconnecting={reconnecting} />
                <div
                    className={cn(
                        'relative rounded-2xl border bg-background shadow-xs transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30',
                        ended && 'bg-muted/40',
                    )}
                >
                    <PromptInput
                        ref={inputRef}
                        value={text}
                        onChange={setText}
                        onSubmit={send}
                        commands={commands}
                        label="Message Claude Code"
                        disabled={ended}
                        autoFocus={!ended}
                        placeholder={
                            ended
                                ? 'An ended Session takes no more messages'
                                : status.state === 'working'
                                  ? 'Message Claude Code. It is delivered when the current tool calls finish.'
                                  : 'Message Claude Code. Type / for Skills.'
                        }
                    />
                    <div className="flex items-center gap-1.5 px-2 pb-2">
                        <PermissionModeSelect value={status.permission_mode} onChange={changeMode} disabled={ended} />
                        {models.length > 0 && (
                            <ModelPicker
                                models={models}
                                value={model}
                                onChange={switchModel}
                                disabled={ended || running}
                                disabledReason={running ? 'Switch the model once this turn has finished.' : undefined}
                            />
                        )}
                        <div className="ml-auto flex items-center gap-1.5">
                            {running && (
                                <Button variant="outline" size="sm" onClick={stop} disabled={stopping}>
                                    <Square data-icon="inline-start" className="fill-current" />
                                    Stop
                                </Button>
                            )}
                            <Button size="icon-sm" aria-label="Send message" onClick={send} disabled={!canSend}>
                                <ArrowUp />
                            </Button>
                        </div>
                    </div>
                </div>
                {!ended && <UsageWarning className="px-1 pt-1.5" />}
            </div>
        </div>
    );
}
