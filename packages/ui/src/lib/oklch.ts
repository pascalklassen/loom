// OKLCH colours as plain maths: to linear sRGB, to hex, and WCAG contrast.
// Used where a literal colour is needed (Monaco takes only hex) and by the
// contrast tests.

export type LinearRgb = readonly [number, number, number];

/** `oklch(L C H)` or `oklch(L C H / A)`; alpha as a 0–1 number when present. */
export function parseOklch(value: string): { l: number; c: number; h: number; alpha?: number } {
  const match = /^oklch\(([^)]+)\)$/.exec(value.trim());
  if (!match) throw new Error(`Not an oklch() colour: ${value}`);
  const parts = match[1]!.split(/[\s/]+/).filter(Boolean);
  const [l, c, h] = parts.slice(0, 3).map(Number.parseFloat) as [number, number, number];
  const alphaPart = parts[3];
  if (alphaPart === undefined) return { l, c, h };
  const alpha = alphaPart.endsWith("%")
    ? Number.parseFloat(alphaPart) / 100
    : Number.parseFloat(alphaPart);
  return { l, c, h, alpha };
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** OKLCH to linear sRGB (Björn Ottosson's OKLab matrices), clamped to gamut. */
export function oklchToLinearSrgb(l: number, c: number, hue: number): LinearRgb {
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

export function linearSrgbOf(value: string): LinearRgb {
  const { l, c, h } = parseOklch(value);
  return oklchToLinearSrgb(l, c, h);
}

/** Linear light to the sRGB transfer curve. */
const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

const byte = (x: number) =>
  Math.round(clamp(x) * 255)
    .toString(16)
    .padStart(2, "0");

/** `#rrggbb`, or `#rrggbbaa` when the colour has alpha. */
export function oklchToHex(value: string): string {
  const { l, c, h, alpha } = parseOklch(value);
  const hex = oklchToLinearSrgb(l, c, h)
    .map((channel) => byte(encode(channel)))
    .join("");
  return `#${hex}${alpha === undefined ? "" : byte(alpha)}`;
}

/** The sRGB transfer curve back to linear light. */
const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

/**
 * `top` (an oklch() colour, often translucent) painted over the opaque `under`,
 * blended in sRGB as a browser does.
 */
export function over(top: string, under: LinearRgb): LinearRgb {
  const { l, c, h, alpha = 1 } = parseOklch(top);
  const colour = oklchToLinearSrgb(l, c, h);
  return colour.map((channel, index) =>
    decode(alpha * encode(channel) + (1 - alpha) * encode(under[index]!)),
  ) as unknown as LinearRgb;
}

/** `#rrggbb` of an opaque linear colour. */
export function linearToHex(colour: LinearRgb): string {
  return `#${colour.map((channel) => byte(encode(channel))).join("")}`;
}

/** WCAG 2 contrast ratio between two opaque colours. */
export function contrastRatio(x: LinearRgb, y: LinearRgb): number {
  const luminance = ([r, g, b]: LinearRgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const [hi, lo] = [luminance(x), luminance(y)].toSorted((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
