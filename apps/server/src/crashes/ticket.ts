// The issue a crash becomes. Loom's repository is public and an error can quote what the
// person wrote ("Invalid content for node doc: <paragraph("…")>"), so nothing goes out
// because it looks harmless: a message only if it is one that says nothing but names in
// the code, a file only by its place in the repository, and of the address its pattern
// (docs/adr/0015-a-crash-report-holds-only-code.md).

import { createHash } from "node:crypto";
import type { CrashReport } from "@loom/contract";
import type { Build } from "./build.ts";

export interface Ticket {
  title: string;
  body: string;
  /** In its body: by this the same crash is found again. */
  mark: string;
}

/** `reader.from`, `items.map(...)`: quotes and spaces would be the person's, or could be. */
const code = String.raw`(?:\(intermediate value\))?[\w$.?()[\]]{1,80}`;
/** A name in the code. What a person calls something mostly starts with a capital. */
const name = String.raw`(?:[a-z_$][\w$]{0,40}|\d{1,6}|Symbol\([\w.]{1,40}\))`;

/** What Chromium, Firefox, Safari and React say, all of it from the code. */
const sayable = [
  `Cannot (?:read|set) properties of (?:null|undefined) \\((?:reading|setting) '${name}'\\)`,
  `(?:null|undefined) is not an object \\(evaluating '${code}'\\)`,
  `undefined is not a function \\(near '\\.\\.\\.${code}\\.\\.\\.'\\)`,
  `${code} is (?:null|undefined)`,
  `can't access property "${name}", ${code} is (?:null|undefined)`,
  `${code} is not (?:a function|a constructor|iterable|defined)`,
  `Can(?:'t|not) (?:access|find) (?:variable: )?'?${name}'?(?: before initialization)?`,
  "Maximum call stack size exceeded",
  "too much recursion",
  "Assignment to constant variable\\.?",
  "Invalid (?:array length|time value|date)",
  "Rendered (?:more|fewer) hooks than (?:expected|during the previous render)\\.",
  "Maximum update depth exceeded\\.",
  "Minified React error #\\d+",
].map((pattern) => new RegExp(`^(?:${pattern})$`));

/** The message where it is known to say nothing of the person's, or null. */
export function sayableMessage(message: string): string | null {
  // React goes on with an address that holds the arguments, or with advice.
  const start = /^(?:Minified React error #\d+|(?:Maximum|Rendered) [a-z ]+\.)/.exec(message);
  const said = start?.[0] ?? message;
  return sayable.some((pattern) => pattern.test(said)) ? said : null;
}

interface Frame {
  /** The function or the component; "" for one without a name. */
  name: string;
  /** In the repository, in a library or in the build; null for any other place, such as a browser's extension. */
  file: string | null;
  at: string;
}

/** Chromium's "    at name (address:1:2)" and "    at address:1:2"; the others' "name@address:1:2". */
const frameShapes = [
  /^\s*at (?:(?<name>.+?) \()?(?<address>[a-z-]+:\/\/.+?):(?<at>\d+:\d+)\)?$/i,
  /^(?<name>[^@]*)@(?<address>[a-z-]+:\/\/.+?):(?<at>\d+:\d+)$/i,
];

/** By its place in the repository, without the folder that is in, which names the person. */
function fileOf(address: string): string | null {
  const path = address.replace(/[?#].*$/, "");
  const library = path.lastIndexOf("/node_modules/");
  const file =
    library >= 0
      ? path.slice(library + 1)
      : (/^.*\/((?:apps|packages)\/[\w-]+\/src\/.+)$/.exec(path)?.[1] ??
        /^https?:\/\/[^/]+\/((?:src|assets)\/.+)$/
          .exec(path)?.[1]
          ?.replace(/^src/, "apps/web/src"));
  return file !== undefined && /^[\w$@.+/-]{1,200}$/.test(file) ? file : null;
}

function framesOf(stack: string): Frame[] {
  return stack.split("\n").flatMap((line) => {
    const groups = frameShapes.map((shape) => shape.exec(line)?.groups).find(Boolean);
    if (!groups) return [];
    const { name: called = "", address = "", at = "" } = groups;
    const isName = /^(?:async |new |get |set )?[\w$.<>/]{1,80}(?: \[as [\w$.]{1,60}\])?$/;
    return [{ name: isName.test(called) ? called : "", file: fileOf(address), at }];
  });
}

const inWords = ({ name: called, file, at }: Frame): string =>
  [called, file === null ? "(elsewhere)" : `${file}:${at}`].filter(Boolean).join(" ");

/** Loom's own, and not a library's. */
const isOwn = ({ file }: Frame) => file !== null && !file.startsWith("node_modules/");

const mostFrames = 25;

const listed = (title: string, frames: readonly Frame[]): string[] =>
  frames.length === 0
    ? []
    : ["", `### ${title}`, "", "```", ...frames.slice(0, mostFrames).map(inWords), "```"];

/**
 * What stays the same when the same thing crashes again, also in another build: the lines
 * move, and a build names its files by what is in them.
 */
function fingerprint(kind: string, message: string | null, frames: readonly Frame[]): string {
  const places = [...frames.slice(0, 3), ...frames.filter(isOwn).slice(0, 1)];
  const files = places.map(({ file }) => file?.replace(/-[\w-]{8}(?=\.js$)/, "") ?? "");
  return createHash("sha256")
    .update([kind, message ?? "", ...files].join("\n"))
    .digest("hex")
    .slice(0, 16);
}

export function ticketOf(
  report: CrashReport,
  build: Build,
  { system, before }: { system: string; before?: number },
): Ticket {
  const kind = /^[A-Z][A-Za-z]{0,40}$/.test(report.name) ? report.name : "Error";
  const message = sayableMessage(report.message);
  const route = report.route !== null && /^\/[\w/$.-]*$/.test(report.route) ? report.route : null;
  const asked = report.asked.filter((each) => /^[a-z][A-Za-z]{0,30}$/.test(each));
  const frames = framesOf(report.stack);
  const components = framesOf(report.components).filter((each) => isOwn(each) && each.name !== "");
  const mark = `loom-crash: ${fingerprint(kind, message, frames)}`;
  return {
    title: `Crash${route === null ? "" : ` on ${route}`}: ${message ?? kind}`,
    mark,
    body: [
      "A screen crashed, and Loom filed this by itself. It holds only what is in Loom's code:",
      "nothing from Pages, no titles and no addresses.",
      ...(before === undefined ? [] : ["", `It happened before, in #${before}, which is closed.`]),
      "",
      `- Error: \`${kind}\`${message === null ? ", whose message is left out as it may quote a Page" : `, \`${message}\``}`,
      ...(route === null ? [] : [`- Place: \`${route}\``]),
      ...(asked.length === 0 ? [] : [`- With: ${asked.map((each) => `\`${each}\``).join(", ")}`]),
      `- Loom: ${build.is === "unknown" ? "unknown build" : build.name}${build.is === "changed" ? ", with changes of its own" : ""}`,
      `- Window: ${report.window === "desktop" ? "the desktop app" : "a browser"}, server on ${system}`,
      ...listed("Stack", frames),
      ...listed("Components", components),
      "",
      `<!-- ${mark} -->`,
    ].join("\n"),
  };
}
