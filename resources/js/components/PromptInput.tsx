import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { cn } from '@/lib/utils';
import type { ClaudeCommand } from '@/types';

const maxCompletions = 50;

/** The name without a leading slash, however the backend lists it. */
export function commandName(command: ClaudeCommand): string {
    return command.name.replace(/^\/+/, '');
}

/** Commands whose name starts with the typed text come first, then those that contain it. */
export function matchCommands(commands: ClaudeCommand[], typed: string): ClaudeCommand[] {
    const needle = typed.toLowerCase();
    const starts: ClaudeCommand[] = [];
    const contains: ClaudeCommand[] = [];

    for (const command of commands) {
        const name = commandName(command).toLowerCase();
        if (name.startsWith(needle)) {
            starts.push(command);
        } else if (name.includes(needle)) {
            contains.push(command);
        }
    }

    return [...starts, ...contains].slice(0, maxCompletions);
}

type PromptInputProps = {
    value: string;
    onChange: (value: string) => void;
    /** Enter. Shift+Enter adds a line instead. */
    onSubmit: () => void;
    /** Skills and slash commands offered while the text is a lone `/word`. */
    commands: ClaudeCommand[];
    /** Called with the picked command instead of writing `/name ` into the text. */
    onPickCommand?: (command: ClaudeCommand) => void;
    label: string;
    placeholder?: string;
    disabled?: boolean;
    autoFocus?: boolean;
    /** Which side the completions open on, of the nearest positioned ancestor: give the composer's box `relative`. */
    completions?: 'above' | 'below';
    className?: string;
    ref?: Ref<HTMLTextAreaElement>;
};

/**
 * The message box: grows with its text, sends on Enter, and completes slash commands.
 */
export function PromptInput({
    value,
    onChange,
    onSubmit,
    commands,
    onPickCommand,
    label,
    placeholder,
    disabled = false,
    autoFocus = false,
    completions = 'above',
    className,
    ref,
}: PromptInputProps) {
    const listId = useId();
    const activeRef = useRef<HTMLLIElement>(null);
    const [dismissedAt, setDismissedAt] = useState<string | null>(null);
    const [cursor, setCursor] = useState({ typed: '', index: 0 });

    const typed = /^\/(\S*)$/.exec(value)?.[1];
    const matches = useMemo(() => (typed === undefined ? [] : matchCommands(commands, typed)), [commands, typed]);
    const open = !disabled && matches.length > 0 && dismissedAt !== value;
    const activeIndex = cursor.typed === typed ? Math.min(cursor.index, matches.length - 1) : 0;

    useEffect(() => {
        if (open) {
            activeRef.current?.scrollIntoView({ block: 'nearest' });
        }
    }, [open, activeIndex]);

    const pick = (command: ClaudeCommand) => {
        if (onPickCommand) {
            onPickCommand(command);
        } else {
            onChange(`/${commandName(command)} `);
        }
    };

    const move = (step: number) => {
        setCursor({ typed: typed ?? '', index: (activeIndex + step + matches.length) % matches.length });
    };

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.nativeEvent.isComposing) {
            return;
        }

        if (open) {
            switch (event.key) {
                case 'ArrowDown':
                    event.preventDefault();
                    move(1);
                    return;
                case 'ArrowUp':
                    event.preventDefault();
                    move(-1);
                    return;
                case 'Tab':
                case 'Enter':
                    if (!event.shiftKey) {
                        event.preventDefault();
                        pick(matches[activeIndex]);
                        return;
                    }
                    break;
                case 'Escape':
                    event.preventDefault();
                    event.stopPropagation();
                    setDismissedAt(value);
                    return;
                default:
                    break;
            }
        }

        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            onSubmit();
        }
    };

    return (
        <>
            <textarea
                ref={ref}
                role="combobox"
                aria-label={label}
                aria-autocomplete="list"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                aria-activedescendant={open ? `${listId}-${activeIndex}` : undefined}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                disabled={disabled}
                autoFocus={autoFocus}
                rows={1}
                className={cn(
                    'block field-sizing-content max-h-64 min-h-10 w-full resize-none bg-transparent px-3 py-2.5 text-sm leading-relaxed outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60',
                    className,
                )}
            />
            {open && (
                <ul
                    id={listId}
                    role="listbox"
                    aria-label="Skills and commands"
                    className={cn(
                        'absolute inset-x-0 z-20 max-h-64 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md',
                        completions === 'above' ? 'bottom-full mb-2' : 'top-full mt-2',
                    )}
                >
                    {matches.map((command, index) => (
                        <li
                            key={command.name}
                            id={`${listId}-${index}`}
                            ref={index === activeIndex ? activeRef : undefined}
                            role="option"
                            aria-selected={index === activeIndex}
                            // Keeps the focus, and with it the caret, in the text.
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => pick(command)}
                            onMouseMove={() => {
                                if (index !== activeIndex) {
                                    setCursor({ typed: typed ?? '', index });
                                }
                            }}
                            className={cn(
                                'flex cursor-default items-baseline gap-3 rounded-md px-2 py-1.5 text-sm',
                                index === activeIndex && 'bg-accent text-accent-foreground',
                            )}
                        >
                            <span className="shrink-0 font-mono text-xs">/{commandName(command)}</span>
                            <span className="truncate text-xs text-muted-foreground">{command.description}</span>
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}
