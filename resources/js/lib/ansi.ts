/**
 * Terminal colours in tool and Gate output. SGR sequences become styled segments; every other escape
 * sequence (cursor moves, titles, hyperlinks) is dropped, since a log can't replay them.
 */

/** One of the 16 terminal colours (0–7 normal, 8–15 bright), or an exact `rgb()` colour. */
export type AnsiColour = number | string;

export interface AnsiStyle {
    fg?: AnsiColour;
    bg?: AnsiColour;
    bold?: boolean;
    dim?: boolean;
    italic?: boolean;
    underline?: boolean;
    inverse?: boolean;
}

export interface AnsiSegment {
    text: string;
    style: AnsiStyle;
}

// CSI (with its final byte), OSC (ended by BEL or ESC \), a character set choice, or any other escape.
// oxlint-disable-next-line no-control-regex -- escape sequences are what this matches.
const escape = /\u001b(?:\[([0-?]*)[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[()].|.)/gs;

const cube = [0, 95, 135, 175, 215, 255];

function colour256(index: number): AnsiColour | undefined {
    if (index < 0 || index > 255) {
        return undefined;
    }

    if (index < 16) {
        return index;
    }

    if (index < 232) {
        const n = index - 16;
        return `rgb(${cube[Math.floor(n / 36)]}, ${cube[Math.floor(n / 6) % 6]}, ${cube[n % 6]})`;
    }

    const grey = 8 + (index - 232) * 10;
    return `rgb(${grey}, ${grey}, ${grey})`;
}

/** Reads an extended colour (`5;n` or `2;r;g;b`) from `codes` after position `at`; returns it and the codes it used. */
function extended(codes: number[], at: number): [AnsiColour | undefined, number] {
    if (codes[at + 1] === 5) {
        return [colour256(codes[at + 2] ?? -1), 2];
    }

    if (codes[at + 1] === 2) {
        const [r, g, b] = codes.slice(at + 2, at + 5);
        const valid = [r, g, b].every((c) => c !== undefined && c >= 0 && c <= 255);
        return [valid ? `rgb(${r}, ${g}, ${b})` : undefined, 4];
    }

    return [undefined, 0];
}

function apply(style: AnsiStyle, parameters: string): AnsiStyle {
    const codes = parameters === '' ? [0] : parameters.split(/[;:]/).map((code) => (code === '' ? 0 : Number(code)));
    const next = { ...style };

    for (let i = 0; i < codes.length; i++) {
        const code = codes[i];

        if (code === 0) {
            for (const key of Object.keys(next) as (keyof AnsiStyle)[]) {
                delete next[key];
            }
        } else if (code === 1) {
            next.bold = true;
        } else if (code === 2) {
            next.dim = true;
        } else if (code === 3) {
            next.italic = true;
        } else if (code === 4) {
            next.underline = true;
        } else if (code === 7) {
            next.inverse = true;
        } else if (code === 22) {
            delete next.bold;
            delete next.dim;
        } else if (code === 23) {
            delete next.italic;
        } else if (code === 24) {
            delete next.underline;
        } else if (code === 27) {
            delete next.inverse;
        } else if (code >= 30 && code <= 37) {
            next.fg = code - 30;
        } else if (code >= 90 && code <= 97) {
            next.fg = code - 90 + 8;
        } else if (code === 39) {
            delete next.fg;
        } else if (code >= 40 && code <= 47) {
            next.bg = code - 40;
        } else if (code >= 100 && code <= 107) {
            next.bg = code - 100 + 8;
        } else if (code === 49) {
            delete next.bg;
        } else if (code === 38 || code === 48) {
            const [colour, used] = extended(codes, i);
            const key = code === 38 ? 'fg' : 'bg';
            if (colour === undefined) {
                delete next[key];
            } else {
                next[key] = colour;
            }
            i += used;
        }
    }

    return next;
}

/** Splits `text` into runs of one style each, without any escape sequences. */
export function parseAnsi(text: string): AnsiSegment[] {
    const segments: AnsiSegment[] = [];
    let style: AnsiStyle = {};
    let from = 0;

    const push = (part: string) => {
        if (part === '') {
            return;
        }

        const last = segments.at(-1);
        if (last !== undefined && last.style === style) {
            last.text += part;
        } else {
            segments.push({ text: part, style });
        }
    };

    for (const match of text.matchAll(escape)) {
        push(text.slice(from, match.index));
        from = match.index + match[0].length;

        const parameters = match[1];
        if (parameters !== undefined && match[0].endsWith('m')) {
            style = apply(style, parameters);
        }
    }

    push(text.slice(from));
    return segments;
}

/** The first `limit` visible characters of `segments`. */
export function takeChars(segments: AnsiSegment[], limit: number): AnsiSegment[] {
    const taken: AnsiSegment[] = [];
    let left = limit;

    for (const segment of segments) {
        if (left <= 0) {
            break;
        }

        const text = segment.text.slice(0, left);
        taken.push({ text, style: segment.style });
        left -= text.length;
    }

    return taken;
}

export function visibleLength(segments: AnsiSegment[]): number {
    return segments.reduce((length, segment) => length + segment.text.length, 0);
}
