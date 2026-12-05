import { router } from '@inertiajs/react';
import {
    Ban,
    Check,
    Layers,
    Maximize2,
    MessageCircleQuestion,
    ShieldQuestion,
    Star,
    TriangleAlert,
    X,
    type LucideIcon,
} from 'lucide-react';
import { useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Markdown } from '@/components/Markdown';
import { MermaidDiagram } from '@/components/session/MermaidDiagram';
import { ToolInput } from '@/components/session/ToolDetails';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { deepeningStrengthLabels, plural } from '@/lib/labels';
import { summarizeToolInput, toolDisplayName } from '@/lib/tools';
import type { WaitingEntry } from '@/lib/transcript';
import { cn } from '@/lib/utils';
import type {
    AskedQuestion,
    DeepeningOpportunity,
    PermissionWaitingPoint,
    QuestionWaitingPoint,
    RoundAnswer,
    RoundQuestion,
    RoundWaitingPoint,
    ScanWaitingPoint,
    WaitingPoint,
    WaitingPointAnswer,
    WaitingPointOutcome,
} from '@/types';

type Answer = (answer: WaitingPointAnswer) => void;

/** Sends the user's response. The card collapses when the stream reports the Waiting point resolved. */
function useAnswer(id: number): { answer: Answer; sending: boolean } {
    const [sending, setSending] = useState(false);

    const answer: Answer = (data) => {
        router.put(`/waiting-points/${id}`, data, {
            preserveScroll: true,
            preserveState: true,
            onStart: () => setSending(true),
            onFinish: () => setSending(false),
        });
    };

    return { answer, sending };
}

/** Ctrl+Enter (or Cmd+Enter) submits the form it is typed in. */
function submitOnModEnter(event: KeyboardEvent<HTMLFormElement>): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        event.currentTarget.requestSubmit();
    }
}

function Card({
    icon: Icon,
    title,
    open = true,
    action,
    children,
}: {
    icon: LucideIcon;
    title: ReactNode;
    /** Whether it still waits for the user, rather than standing in the Transcript as a record. */
    open?: boolean;
    /** A button beside the title. */
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section
            data-entry="waiting"
            className={cn('rounded-xl border bg-card p-3.5 shadow-xs', open && 'border-amber-500/50')}
        >
            <h3 className="flex items-center gap-2 text-sm font-medium">
                <Icon aria-hidden="true" className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="min-w-0 flex-1">{title}</span>
                {action}
            </h3>
            <div className="mt-3 flex min-w-0 flex-col gap-3">{children}</div>
        </section>
    );
}

/** A radio or checkbox with its text, as one clickable row. */
function ChoiceRow({ control, children }: { control: ReactNode; children: ReactNode }) {
    return (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 text-sm has-data-checked:border-foreground/30 has-data-checked:bg-muted/50">
            <span className="mt-0.5 flex shrink-0">{control}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">{children}</span>
        </label>
    );
}

/* Permission */

function PermissionCard({ point }: { point: PermissionWaitingPoint }) {
    const { answer, sending } = useAnswer(point.id);
    const [explaining, setExplaining] = useState(false);
    const [message, setMessage] = useState('');

    const deny = (event: FormEvent) => {
        event.preventDefault();
        answer(message.trim() === '' ? { decision: 'deny' } : { decision: 'deny', message: message.trim() });
    };

    return (
        <Card
            icon={ShieldQuestion}
            title={
                <>
                    Claude Code wants to use <span className="font-mono">{toolDisplayName(point.tool_name)}</span>
                </>
            }
        >
            {point.description && <p className="text-sm text-muted-foreground">{point.description}</p>}
            <ToolInput name={point.tool_name} input={point.input} />

            {explaining ? (
                <form onSubmit={deny} className="flex flex-wrap items-center gap-2">
                    <Input
                        autoFocus
                        aria-label="What Claude Code should do instead"
                        placeholder="Tell Claude Code what to do instead (optional)"
                        value={message}
                        onChange={(event) => setMessage(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                                event.stopPropagation();
                                setExplaining(false);
                            }
                        }}
                        className="min-w-48 flex-1"
                    />
                    <Button type="submit" variant="destructive" size="sm" disabled={sending}>
                        Deny
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setExplaining(false)}>
                        Back
                    </Button>
                </form>
            ) : (
                <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" disabled={sending} onClick={() => answer({ decision: 'allow' })}>
                        Allow
                    </Button>
                    {point.can_always_allow && (
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={sending}
                            onClick={() => answer({ decision: 'allow_always' })}
                        >
                            Always allow
                        </Button>
                    )}
                    <Button variant="outline" size="sm" disabled={sending} onClick={() => answer({ decision: 'deny' })}>
                        Deny
                    </Button>
                    <Button variant="ghost" size="sm" disabled={sending} onClick={() => setExplaining(true)}>
                        Deny with a message…
                    </Button>
                </div>
            )}
        </Card>
    );
}

/* Claude Code's own question */

type Reply = { picked: string[]; otherPicked: boolean; other: string };

const otherValue = '__other__';

/** A label, labels joined with ", ", or free text: what the backend passes on for one question. */
function replyText(question: AskedQuestion, reply: Reply): string {
    const other = reply.otherPicked ? reply.other.trim() : '';

    if (!question.multiSelect) {
        return reply.otherPicked ? other : (reply.picked[0] ?? '');
    }

    return [...reply.picked, ...(other === '' ? [] : [other])].join(', ');
}

function AskedQuestionField({
    question,
    reply,
    onChange,
}: {
    question: AskedQuestion;
    reply: Reply;
    onChange: (reply: Reply) => void;
}) {
    const legendId = useId();

    const otherInput = (
        <Input
            aria-label={`Your own answer to: ${question.question}`}
            placeholder="Your own answer"
            value={reply.other}
            onChange={(event) =>
                onChange({
                    picked: question.multiSelect ? reply.picked : [],
                    otherPicked: true,
                    other: event.target.value,
                })
            }
            className="h-7"
        />
    );

    return (
        <div role="group" aria-labelledby={legendId} className="flex flex-col gap-2">
            <div id={legendId} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                {question.header && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
                        {question.header}
                    </span>
                )}
                <span className="text-sm font-medium">{question.question}</span>
            </div>

            {question.multiSelect ? (
                <div className="grid gap-1.5">
                    {question.options.map((option) => (
                        <ChoiceRow
                            key={option.label}
                            control={
                                <Checkbox
                                    checked={reply.picked.includes(option.label)}
                                    onCheckedChange={(checked) =>
                                        onChange({
                                            ...reply,
                                            picked:
                                                checked === true
                                                    ? [...reply.picked, option.label]
                                                    : reply.picked.filter((label) => label !== option.label),
                                        })
                                    }
                                />
                            }
                        >
                            <span>{option.label}</span>
                            {option.description && (
                                <span className="text-xs text-muted-foreground">{option.description}</span>
                            )}
                        </ChoiceRow>
                    ))}
                    <ChoiceRow
                        control={
                            <Checkbox
                                aria-label="Your own answer"
                                checked={reply.otherPicked}
                                onCheckedChange={(checked) => onChange({ ...reply, otherPicked: checked === true })}
                            />
                        }
                    >
                        {otherInput}
                    </ChoiceRow>
                </div>
            ) : (
                <RadioGroup
                    aria-labelledby={legendId}
                    value={reply.otherPicked ? otherValue : (reply.picked[0] ?? '')}
                    onValueChange={(value) =>
                        onChange(
                            value === otherValue
                                ? { ...reply, picked: [], otherPicked: true }
                                : { ...reply, picked: [value], otherPicked: false },
                        )
                    }
                    className="gap-1.5"
                >
                    {question.options.map((option) => (
                        <ChoiceRow key={option.label} control={<RadioGroupItem value={option.label} />}>
                            <span>{option.label}</span>
                            {option.description && (
                                <span className="text-xs text-muted-foreground">{option.description}</span>
                            )}
                        </ChoiceRow>
                    ))}
                    <ChoiceRow control={<RadioGroupItem value={otherValue} aria-label="Your own answer" />}>
                        {otherInput}
                    </ChoiceRow>
                </RadioGroup>
            )}
        </div>
    );
}

function QuestionCard({ point }: { point: QuestionWaitingPoint }) {
    const { answer, sending } = useAnswer(point.id);
    const [replies, setReplies] = useState<Reply[]>(() =>
        point.questions.map(() => ({ picked: [], otherPicked: false, other: '' })),
    );

    const texts = point.questions.map((question, index) => replyText(question, replies[index]));
    const complete = texts.every((text) => text !== '');

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!complete) {
            return;
        }
        answer({
            decision: 'answer',
            answers: Object.fromEntries(point.questions.map((question, index) => [question.question, texts[index]])),
        });
    };

    return (
        <Card
            icon={MessageCircleQuestion}
            title={point.questions.length === 1 ? 'Claude Code has a question' : 'Claude Code has questions'}
        >
            <form onSubmit={submit} onKeyDown={submitOnModEnter} className="flex flex-col gap-4">
                {point.questions.map((question, index) => (
                    <AskedQuestionField
                        key={question.question}
                        question={question}
                        reply={replies[index]}
                        onChange={(reply) =>
                            setReplies((current) => current.map((old, at) => (at === index ? reply : old)))
                        }
                    />
                ))}
                <div className="flex items-center gap-3">
                    <Button type="submit" size="sm" disabled={!complete || sending}>
                        {point.questions.length === 1 ? 'Send answer' : 'Send answers'}
                    </Button>
                    {!complete && point.questions.length > 1 && (
                        <span className="text-xs text-muted-foreground">Answer every question to send.</span>
                    )}
                </div>
            </form>
        </Card>
    );
}

/* Question round */

type RoundReply = {
    /** 'recommendation', 'own', or the index of a picked option. */
    pick: 'recommendation' | 'own' | number;
    note: string;
    own: string;
};

function toRoundAnswer(question: RoundQuestion, reply: RoundReply): RoundAnswer {
    if (reply.pick === 'recommendation') {
        return { accepted: true, answer: reply.note.trim() };
    }

    return { accepted: false, answer: reply.pick === 'own' ? reply.own.trim() : question.options[reply.pick] };
}

function RoundQuestionField({
    number,
    question,
    reply,
    onChange,
}: {
    number: number;
    question: RoundQuestion;
    reply: RoundReply;
    onChange: (reply: RoundReply) => void;
}) {
    const titleId = useId();
    const value = typeof reply.pick === 'number' ? `option-${reply.pick}` : reply.pick;

    return (
        <li className="flex flex-col gap-2.5 border-t pt-4 first:border-t-0 first:pt-0">
            <h4 id={titleId} className="flex items-baseline gap-2 text-sm font-medium">
                <span className="shrink-0 font-mono text-xs text-muted-foreground">Q{number}</span>
                <span className="min-w-0">{question.title}</span>
            </h4>
            {question.body.trim() !== '' && <Markdown className="text-muted-foreground">{question.body}</Markdown>}

            <RadioGroup
                aria-labelledby={titleId}
                value={value}
                onValueChange={(next) =>
                    onChange({
                        ...reply,
                        pick: next === 'recommendation' || next === 'own' ? next : Number(next.slice('option-'.length)),
                    })
                }
                className="gap-1.5"
            >
                <ChoiceRow control={<RadioGroupItem value="recommendation" />}>
                    <span className="text-xs font-medium text-muted-foreground">Accept recommendation</span>
                    <Markdown>{question.recommendation}</Markdown>
                    {reply.pick === 'recommendation' && (
                        <Input
                            aria-label={`Note on question ${number}`}
                            placeholder="Add a note (optional)"
                            value={reply.note}
                            onChange={(event) => onChange({ ...reply, note: event.target.value })}
                            className="mt-1.5 h-7"
                        />
                    )}
                </ChoiceRow>
                {question.options.map((option, index) => (
                    // Options are a fixed list for the life of the Waiting point.
                    <ChoiceRow key={option} control={<RadioGroupItem value={`option-${index}`} />}>
                        <span>{option}</span>
                    </ChoiceRow>
                ))}
                <ChoiceRow control={<RadioGroupItem value="own" aria-label="Your own answer" />}>
                    <Textarea
                        aria-label={`Your own answer to question ${number}`}
                        placeholder="Your own answer"
                        value={reply.own}
                        onChange={(event) => onChange({ ...reply, pick: 'own', own: event.target.value })}
                        onFocus={() => {
                            if (reply.own !== '') {
                                onChange({ ...reply, pick: 'own' });
                            }
                        }}
                        className="min-h-8 py-1.5"
                    />
                </ChoiceRow>
            </RadioGroup>
        </li>
    );
}

function RoundCard({ point }: { point: RoundWaitingPoint }) {
    const { answer, sending } = useAnswer(point.id);
    const [replies, setReplies] = useState<RoundReply[]>(() =>
        point.questions.map(() => ({ pick: 'recommendation', note: '', own: '' })),
    );

    const missing = replies.filter((reply) => reply.pick === 'own' && reply.own.trim() === '').length;
    const accepted = replies.filter((reply) => reply.pick === 'recommendation').length;

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (missing > 0) {
            return;
        }
        answer({
            decision: 'answer',
            round: point.questions.map((question, index) => toRoundAnswer(question, replies[index])),
        });
    };

    return (
        <Card icon={MessageCircleQuestion} title={`Question round · ${plural(point.questions.length, 'question')}`}>
            <form onSubmit={submit} onKeyDown={submitOnModEnter} className="flex flex-col gap-4">
                <ol className="flex flex-col gap-4">
                    {point.questions.map((question, index) => (
                        <RoundQuestionField
                            // A round's questions keep their order.
                            key={index}
                            number={index + 1}
                            question={question}
                            reply={replies[index]}
                            onChange={(reply) =>
                                setReplies((current) => current.map((old, at) => (at === index ? reply : old)))
                            }
                        />
                    ))}
                </ol>
                <div className="flex flex-wrap items-center gap-3 border-t pt-3">
                    <Button type="submit" size="sm" disabled={missing > 0 || sending}>
                        Submit answers
                    </Button>
                    <span className="text-xs text-muted-foreground">
                        {missing > 0
                            ? `Write your own answer for ${plural(missing, 'question')}, or pick another choice.`
                            : `${accepted} of ${point.questions.length} recommendations accepted · Ctrl+Enter submits`}
                    </span>
                </div>
            </form>
        </Card>
    );
}

/* Architecture scan */

function OpportunityCard({
    position,
    opportunity,
    top,
    carry,
}: {
    position: number;
    opportunity: DeepeningOpportunity;
    top: boolean;
    /** Carries this opportunity, while the report still waits for the user's pick. */
    carry?: { onCarry: () => void; sending: boolean };
}) {
    const sections: [string, string][] = [
        ['Problem', opportunity.problem],
        ['Change', opportunity.change],
        ['Benefits', opportunity.benefits],
    ];

    return (
        <li
            aria-label={top ? `${opportunity.title} (top recommendation)` : opportunity.title}
            className={cn(
                'flex min-w-0 flex-col gap-2.5 rounded-lg border p-3',
                top && 'border-amber-500/60 bg-amber-500/5',
            )}
        >
            <div className="flex flex-wrap items-baseline gap-2">
                <span className="shrink-0 font-mono text-xs text-muted-foreground">{position}</span>
                <h4 className="min-w-0 text-sm font-medium">{opportunity.title}</h4>
                <span className="rounded-full border px-2 py-0.5 text-[0.6875rem] text-muted-foreground">
                    {deepeningStrengthLabels[opportunity.strength]}
                </span>
                {top && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[0.6875rem] font-medium text-amber-700 dark:text-amber-300">
                        <Star aria-hidden="true" className="size-3" />
                        Top recommendation
                    </span>
                )}
            </div>

            <ul aria-label="Files" className="flex flex-wrap gap-1.5">
                {opportunity.files.map((file) => (
                    <li key={file} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs break-all">
                        {file}
                    </li>
                ))}
            </ul>

            {sections.map(([heading, body]) => (
                <div key={heading} className="flex flex-col gap-0.5">
                    <span className="text-xs font-medium text-muted-foreground">{heading}</span>
                    <Markdown>{body}</Markdown>
                </div>
            ))}

            {(opportunity.before || opportunity.after) && (
                <div className="@container">
                    <div className="grid gap-3 @xl:grid-cols-2">
                        {opportunity.before && (
                            <Diagram heading="Before" title={opportunity.title} source={opportunity.before} />
                        )}
                        {opportunity.after && (
                            <Diagram heading="After" title={opportunity.title} source={opportunity.after} />
                        )}
                    </div>
                </div>
            )}

            {opportunity.adr_conflict && (
                <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-2.5 py-2">
                    <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-xs font-medium">Conflicts with an ADR</span>
                        <Markdown>{opportunity.adr_conflict}</Markdown>
                    </div>
                </div>
            )}

            {carry && (
                <div>
                    <Button
                        size="sm"
                        variant={top ? 'default' : 'outline'}
                        disabled={carry.sending}
                        onClick={carry.onCarry}
                        aria-label={`Carry this one: ${opportunity.title}`}
                    >
                        <Check data-icon="inline-start" />
                        Carry this one
                    </Button>
                </div>
            )}
        </li>
    );
}

function Diagram({ heading, title, source }: { heading: 'Before' | 'After'; title: string; source: string }) {
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">{heading}</span>
            <MermaidDiagram source={source} label={`${heading}: ${title}`} />
        </div>
    );
}

/** None of these, with what to scan for instead: sends the scan round again. */
function NoneOfThese({ answer, sending }: { answer: Answer; sending: boolean }) {
    const [writing, setWriting] = useState(false);
    const [feedback, setFeedback] = useState('');

    if (!writing) {
        return (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                <Button variant="outline" size="sm" onClick={() => setWriting(true)}>
                    None of these…
                </Button>
            </div>
        );
    }

    const submit = (event: FormEvent) => {
        event.preventDefault();
        answer({ decision: 'none', message: feedback.trim() });
    };

    return (
        <form onSubmit={submit} onKeyDown={submitOnModEnter} className="flex flex-col gap-2 border-t pt-3">
            <Textarea
                autoFocus
                aria-label="What the scan should look for instead"
                placeholder="What should the scan look for instead?"
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                className="min-h-16"
            />
            <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" disabled={sending}>
                    Scan again
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setWriting(false)}>
                    Back
                </Button>
                <span className="text-xs text-muted-foreground">Ctrl+Enter sends</span>
            </div>
        </form>
    );
}

/** The report's opportunities, each of which the user may carry while it waits for their pick. */
function ScanReport({
    point,
    choice,
}: {
    point: ScanWaitingPoint;
    /** How the user answers, while the report still waits; none once it is a record. */
    choice?: { answer: Answer; sending: boolean };
}) {
    return (
        <>
            <ol className="flex flex-col gap-3">
                {point.opportunities.map((opportunity, index) => (
                    <OpportunityCard
                        // A report's opportunities keep their order.
                        key={index}
                        position={index + 1}
                        opportunity={opportunity}
                        top={index + 1 === point.top}
                        carry={
                            choice && {
                                onCarry: () => choice.answer({ decision: 'pick', pick: index + 1 }),
                                sending: choice.sending,
                            }
                        }
                    />
                ))}
            </ol>
            {choice && <NoneOfThese answer={choice.answer} sending={choice.sending} />}
        </>
    );
}

/**
 * The scan's report, one card per Deepening opportunity, openable full-size, and each one carried
 * from either. It stays in the Transcript once answered.
 */
function ScanCard({ point, open }: { point: ScanWaitingPoint; open: boolean }) {
    const [fullSize, setFullSize] = useState(false);
    const { answer, sending } = useAnswer(point.id);
    const choice = open ? { answer, sending } : undefined;
    const title = `Architecture scan · ${plural(point.opportunities.length, 'Deepening opportunity', 'Deepening opportunities')}`;

    return (
        <Card
            icon={Layers}
            open={open}
            title={title}
            action={
                <Button variant="ghost" size="sm" className="-my-1 h-7" onClick={() => setFullSize(true)}>
                    <Maximize2 aria-hidden="true" />
                    Full size
                </Button>
            }
        >
            <ScanReport point={point} choice={choice} />

            <Dialog open={fullSize} onOpenChange={setFullSize}>
                <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-3 sm:max-w-[min(90rem,calc(100%-2rem))]">
                    <DialogHeader className="pr-8">
                        <DialogTitle className="flex items-center gap-2">
                            <Layers aria-hidden="true" className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            {title}
                        </DialogTitle>
                        <DialogDescription>
                            Each Deepening opportunity the scan found, with its before and after diagrams.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="-mx-4 flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-1">
                        <ScanReport point={point} choice={choice} />
                    </div>
                </DialogContent>
            </Dialog>
        </Card>
    );
}

/* Resolved */

const outcomes: Record<WaitingPointOutcome, { icon: LucideIcon; verb: string }> = {
    allowed: { icon: Check, verb: 'Allowed' },
    denied: { icon: X, verb: 'Denied' },
    answered: { icon: Check, verb: 'Answered' },
    cancelled: { icon: Ban, verb: 'Cancelled' },
};

function subject(point: WaitingPoint): string {
    switch (point.kind) {
        case 'permission': {
            const summary = summarizeToolInput(point.tool_name, point.input);
            return summary === ''
                ? toolDisplayName(point.tool_name)
                : `${toolDisplayName(point.tool_name)}: ${summary}`;
        }
        case 'question':
            return point.questions.map((question) => question.header || question.question).join(', ');
        case 'round':
            return `Question round of ${plural(point.questions.length, 'question')}`;
        case 'scan':
            return 'Architecture scan';
    }
}

function ResolvedLine({
    point,
    outcome,
    note,
}: {
    point: WaitingPoint;
    outcome: WaitingPointOutcome;
    note: string | null;
}) {
    const { icon: Icon, verb } = outcomes[outcome];

    return (
        <div data-entry="notice" className="flex items-start gap-2 px-1.5 text-xs text-muted-foreground">
            <Icon
                aria-hidden="true"
                className={cn('mt-px size-3.5 shrink-0', outcome === 'denied' && 'text-destructive')}
            />
            <p className="min-w-0 wrap-break-word">
                <span className="font-medium text-foreground">{verb}</span> <span>{subject(point)}</span>
                {note && <span> · {note}</span>}
            </p>
        </div>
    );
}

/** A Waiting point: a card to respond in while it is open, one line once it is resolved. */
export function WaitingPointCard({ entry }: { entry: WaitingEntry }) {
    const { point, resolution } = entry;

    if (resolution !== null && point.kind === 'scan') {
        return (
            <div className="flex flex-col gap-2">
                <ScanCard point={point} open={false} />
                <ResolvedLine point={point} outcome={resolution.outcome} note={resolution.note} />
            </div>
        );
    }

    if (resolution !== null) {
        return <ResolvedLine point={point} outcome={resolution.outcome} note={resolution.note} />;
    }

    switch (point.kind) {
        case 'permission':
            return <PermissionCard point={point} />;
        case 'question':
            return <QuestionCard point={point} />;
        case 'round':
            return <RoundCard point={point} />;
        case 'scan':
            return <ScanCard point={point} open />;
    }
}
