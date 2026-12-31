// What a PDF is called and how large its sheets are. Pure, so both are testable without
// Electron.

/** Where people print on Letter; everywhere else it is A4. */
const onLetter = new Set(["US", "CA", "MX", "PH", "CL", "CO", "VE"]);

/** `country` is the system's own, two letters, or empty where it has none. */
export const sheetIn = (country: string): "A4" | "Letter" =>
  onLetter.has(country.toUpperCase()) ? "Letter" : "A4";

/** What Windows takes in no file's name; the others take less than all of it. */
// oxlint-disable-next-line no-control-regex
const notInAName = /[<>:"/\\|?*\u0000-\u001f]+/g;

/** A Page's title as a file's name; the save dialog has it to be changed. */
export function pdfFileName(title: string): string {
  const name = title.replace(notInAName, "-").slice(0, 100).trim().replace(/\.+$/, "");
  return `${name || "Loom"}.pdf`;
}
