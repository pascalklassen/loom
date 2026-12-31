// Colours as plain maths: a token's value to linear sRGB, to hex, laid over
// another, and WCAG contrast. Used where a literal colour is needed (Monaco
// takes only hex) and by the contrast tests.

export type LinearRgb = readonly [number, number, number];

/** A colour as the tokens write it: `#rrggbb`, `rgb(r g b / A)` or `oklch(L C H / A)`. */
export interface Colour {
  rgb: LinearRgb;
  /** 0 to 1; 1 when the value names none. */
  alpha: number;
}

/** Reads `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(r g b)` and `oklch(L C H)`, the last two with ` / A` too. */
export function parseColour(value: string): Colour {
  if (value === "transparent") return { rgb: [0, 0, 0], alpha: 0 };
  const short = /^#[0-9a-f]{3}$/i.test(value.trim());
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(
    short ? value.trim().replaceAll(/[0-9a-f]/gi, "$&$&") : value.trim(),
  );
  if (hex) {
    return {
      rgb: triple(
        [0, 2, 4].map((at) => decode(Number.parseInt(hex[1]!.slice(at, at + 2), 16) / 255)),
      ),
      alpha: hex[2] === undefined ? 1 : Number.parseInt(hex[2], 16) / 255,
    };
  }
  const call = /^(rgb|oklch)\(([^)]+)\)$/.exec(value.trim());
  const parts = call?.[2]!.split(/[\s/]+/).filter(Boolean) ?? [];
  if (!call || parts.length < 3) throw new Error(`Not a color Loom reads: ${value}`);
  const [x, y, z] = parts.slice(0, 3).map(Number.parseFloat) as [number, number, number];
  return {
    rgb:
      call[1] === "oklch"
        ? oklchToLinearSrgb(x, y, z)
        : triple([x, y, z].map((c) => decode(c / 255))),
    alpha: clamp(fraction(parts[3] ?? "1")),
  };
}

const triple = (channels: number[]) => channels as unknown as LinearRgb;

/** `0.5` or `50%` as 0.5. */
const fraction = (part: string) =>
  part.endsWith("%") ? Number.parseFloat(part) / 100 : Number.parseFloat(part);

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** OKLCH to linear sRGB (Björn Ottosson's OKLab matrices), clamped to gamut. */
function oklchToLinearSrgb(l: number, c: number, hue: number): LinearRgb {
  const a = c * Math.cos((hue * Math.PI) / 180);
  const b = c * Math.sin((hue * Math.PI) / 180);
  const lms = [
    (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    (l - 0.0894841775 * a - 1.291485548 * b) ** 3,
  ] as const;
  return [
    clamp(4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2]),
    clamp(-1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2]),
    clamp(-0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2]),
  ];
}

/** Linear sRGB to OKLCH, the way back of `oklchToLinearSrgb`. */
function toOklch([r, g, b]: LinearRgb): [lightness: number, chroma: number, hue: number] {
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const medium = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short;
  const red = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short;
  const yellow = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short;
  return [lightness, Math.hypot(red, yellow), (Math.atan2(yellow, red) * 180) / Math.PI];
}

/** How far the lightness moves at a time, too little to tell apart. */
const lightnessStep = 0.01;

/**
 * This colour, or the nearest lighter or darker one of the same hue that has at least
 * `ratio` on every one of these grounds. Null when not even black or white has.
 */
export function readableOn(
  colour: string,
  grounds: readonly LinearRgb[],
  ratio: number,
): string | null {
  const reads = (hex: string) => {
    const text = linearSrgbOf(hex);
    return grounds.every((ground) => contrastRatio(text, ground) >= ratio);
  };
  const itself = linearToHex(linearSrgbOf(colour));
  if (reads(itself)) return itself;
  const [lightness, chroma, hue] = toOklch(linearSrgbOf(colour));
  for (let away = lightnessStep; away < 1 + lightnessStep; away += lightnessStep) {
    for (const next of [lightness - away, lightness + away]) {
      if (next < -lightnessStep || next > 1 + lightnessStep) continue;
      const at = clamp(next);
      // Near black and white there is less colour to be had; past that the hue would turn.
      const most = 0.4 * Math.min(1, Math.min(at, 1 - at) * 4);
      const hex = linearToHex(oklchToLinearSrgb(at, Math.min(chroma, most), hue));
      if (reads(hex)) return hex;
    }
  }
  return null;
}

/** The colour itself, without its alpha. */
export function linearSrgbOf(value: string): LinearRgb {
  return parseColour(value).rgb;
}

/** Linear light to the sRGB transfer curve. */
const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

const byte = (x: number) =>
  Math.round(clamp(x) * 255)
    .toString(16)
    .padStart(2, "0");

/** `#rrggbb`, or `#rrggbbaa` when the colour has alpha. */
export function toHex(value: string): string {
  const { rgb, alpha } = parseColour(value);
  return `${linearToHex(rgb)}${alpha === 1 ? "" : byte(alpha)}`;
}

/** The sRGB transfer curve back to linear light. */
function decode(x: number): number {
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

/**
 * `top` (often translucent) painted over the opaque `under`,
 * blended in sRGB as a browser does.
 */
export function over(top: string, under: LinearRgb): LinearRgb {
  const { rgb, alpha } = parseColour(top);
  return triple(
    rgb.map((channel, index) =>
      decode(alpha * encode(channel) + (1 - alpha) * encode(under[index]!)),
    ),
  );
}

/** `#rrggbb` of an opaque linear colour. */
export function linearToHex(colour: LinearRgb): string {
  return `#${colour.map((channel) => byte(encode(channel))).join("")}`;
}

/** `share` of `other` in `colour`, both opaque, as `color-mix(in srgb)` does. Over 1 goes past `other`. */
export function mix(colour: string, other: string, share: number): string {
  if (share === 0) return colour;
  const from = linearSrgbOf(colour).map(encode);
  const to = linearSrgbOf(other).map(encode);
  return `#${from.map((channel, index) => byte(channel + (to[index]! - channel) * share)).join("")}`;
}

/** A line of `colour` on `page`, at a strength: 0 is none, 1 the colour itself, 2 twice as far from the page. */
export function atStrength(page: string, colour: string, strength: number): string {
  if (strength === 0) return "transparent";
  return strength === 1 ? colour : mix(page, colour, strength);
}

/** `colour` with `share` of its own alpha left, at most 1. */
export function translucent(colour: string, share: number): string {
  const { rgb, alpha } = parseColour(colour);
  const channels = rgb.map((channel) => Math.round(encode(channel) * 255));
  const percent = Number((Math.min(1, alpha * share) * 100).toFixed(2));
  return `rgb(${channels.join(" ")} / ${percent}%)`;
}

/** WCAG 2 contrast ratio between two opaque colours. */
export function contrastRatio(x: LinearRgb, y: LinearRgb): number {
  const luminance = ([r, g, b]: LinearRgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const [hi, lo] = [luminance(x), luminance(y)].toSorted((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
