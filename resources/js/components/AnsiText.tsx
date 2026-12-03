import type { CSSProperties } from 'react';
import type { AnsiColour, AnsiSegment, AnsiStyle } from '@/lib/ansi';
import { cn } from '@/lib/utils';

// The 16 terminal colours, readable on Loom's light and dark backgrounds alike.
const foregrounds = [
    'text-zinc-900 dark:text-zinc-500',
    'text-red-700 dark:text-red-400',
    'text-green-700 dark:text-green-400',
    'text-yellow-700 dark:text-yellow-300',
    'text-blue-700 dark:text-blue-400',
    'text-fuchsia-700 dark:text-fuchsia-400',
    'text-cyan-700 dark:text-cyan-400',
    'text-zinc-600 dark:text-zinc-300',
    'text-zinc-500 dark:text-zinc-400',
    'text-red-600 dark:text-red-300',
    'text-green-600 dark:text-green-300',
    'text-yellow-600 dark:text-yellow-200',
    'text-blue-600 dark:text-blue-300',
    'text-fuchsia-600 dark:text-fuchsia-300',
    'text-cyan-600 dark:text-cyan-300',
    'text-zinc-950 dark:text-zinc-50',
];

const backgrounds = [
    'bg-zinc-900/20',
    'bg-red-500/20',
    'bg-green-500/20',
    'bg-yellow-500/20',
    'bg-blue-500/20',
    'bg-fuchsia-500/20',
    'bg-cyan-500/20',
    'bg-zinc-400/20',
    'bg-zinc-500/25',
    'bg-red-400/25',
    'bg-green-400/25',
    'bg-yellow-300/25',
    'bg-blue-400/25',
    'bg-fuchsia-400/25',
    'bg-cyan-400/25',
    'bg-zinc-200/30',
];

function look(style: AnsiStyle): { className: string; css: CSSProperties } {
    const [fg, bg]: (AnsiColour | undefined)[] = style.inverse ? [style.bg, style.fg] : [style.fg, style.bg];
    const css: CSSProperties = {};
    const classes = [
        style.bold && 'font-bold',
        style.dim && 'opacity-60',
        style.italic && 'italic',
        style.underline && 'underline',
        style.inverse && bg === undefined && 'bg-foreground/80',
        style.inverse && fg === undefined && 'text-background',
    ];

    if (typeof fg === 'number') {
        classes.push(foregrounds[fg]);
    } else if (fg !== undefined) {
        css.color = fg;
    }

    if (typeof bg === 'number') {
        classes.push(backgrounds[bg]);
    } else if (bg !== undefined) {
        css.backgroundColor = bg;
    }

    return { className: cn(classes), css };
}

/** Output with its terminal colours shown as colours. */
export function AnsiText({ segments }: { segments: AnsiSegment[] }) {
    return segments.map((segment, index) => {
        const { className, css } = look(segment.style);

        return (
            // Segments never reorder, so the index is a stable key.
            <span key={index} className={className} style={css}>
                {segment.text}
            </span>
        );
    });
}
