import { router } from '@inertiajs/react';
import { Ban, Check, MessageCircleQuestion, ShieldQuestion, X, type LucideIcon } from 'lucide-react';
import { useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Markdown } from '@/components/Markdown';
import { ToolInput } from '@/components/session/ToolDetails';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { plural } from '@/lib/labels';
import { summarizeToolInput, toolDisplayName } from '@/lib/tools';
import type { WaitingEntry } from '@/lib/transcript';
import { cn } from '@/lib/utils';
import type {
    AskedQuestion,
    PermissionWaitingPoint,
    QuestionWaitingPoint,
    RoundAnswer,
    RoundQuestion,
    RoundWaitingPoint,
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

function Card({ icon: Icon, title, children }: { icon: LucideIcon; title: ReactNode; children: ReactNode }) {
    return (
        <section data-entry="waiting" className="rounded-xl border border-amber-500/50 bg-card p-3.5 shadow-xs">
            <h3 className="flex items-center gap-2 text-sm font-medium">
                <Icon aria-hidden="true" className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="min-w-0">{title}</span>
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
    }
}
