// Test helper: small PDFs, right or wrong in a chosen way. Written by hand, so that a
// test says what is in them; each was opened in a browser or by pdf.js once.

import { constants, deflateRawSync, deflateSync } from "node:zlib";

type Stream = { dict?: string; bytes: Buffer };

/** A PDF of these objects, the first of which is number 1; `trailer` joins the last dictionary. */
function pdf(objects: (string | Stream)[], trailer = ""): Buffer {
  const parts: Buffer[] = [Buffer.from("%PDF-1.7\n")];
  const at = () => parts.reduce((sum, { length }) => sum + length, 0);
  const offsets = objects.map((object, index) => {
    const start = at();
    parts.push(Buffer.from(`${index + 1} 0 obj\n`));
    if (typeof object === "string") parts.push(Buffer.from(object));
    else {
      const { dict = "", bytes } = object;
      parts.push(Buffer.from(`<< ${dict} /Length ${bytes.length} >>\nstream\n`));
      parts.push(bytes, Buffer.from("\nendstream"));
    }
    parts.push(Buffer.from("\nendobj\n"));
    return start;
  });
  const start = at();
  const rows = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`);
  const count = objects.length + 1;
  parts.push(
    Buffer.from(
      `xref\n0 ${count}\n0000000000 65535 f \n${rows.join("")}trailer\n<< /Size ${count} /Root 1 0 R ${trailer} >>\nstartxref\n${start}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}

/** Pages with these contents, in Helvetica with the letters of Windows, ä and ß among them. */
function withPages(contents: Stream[], trailer = "", more: Stream[] = [], uses = ""): Buffer {
  const kids = contents.map((_, index) => `${4 + index * 2} 0 R`);
  return pdf(
    [
      "<< /Type /Catalog /Pages 2 0 R >>",
      `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      ...contents.flatMap((content, index) => [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> ${uses} >> /Contents ${5 + index * 2} 0 R >>`,
        content,
      ]),
      ...more,
    ],
    trailer,
  );
}

const written = (lines: readonly string[]): Stream => ({
  bytes: Buffer.from(
    `BT /F1 12 Tf 14 TL 50 780 Td ${lines
      .map((line) => `(${line.replaceAll(/[\\()]/g, "\\$&")}) Tj T*`)
      .join("\n")} ET`,
    "latin1",
  ),
});

/** One that says these lines, page by page. */
export const pdfOf = (...pages: (readonly string[])[]): Buffer => withPages(pages.map(written));

/** A page that was scanned: it has something drawn on it, but no text. */
export const scannedPdf = (): Buffer =>
  withPages([{ bytes: Buffer.from("0.9 g 50 50 400 700 re f") }]);

/** One that asks for a password: no key fits what it says of itself. */
export const lockedPdf = (): Buffer =>
  withPages(
    [written(["Nobody reads this"])],
    `/ID [<${"01".repeat(16)}> <${"01".repeat(16)}>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${"ab".repeat(32)}> /U <${"cd".repeat(32)}> >>`,
  );

export const brokenPdf = (): Buffer =>
  Buffer.from(`%PDF-1.7\n${"There is nothing after its first line. ".repeat(50)}`);

/** A small one whose one page unpacks to gigabytes of drawing. */
export function swellingPdf(gigabytes: number): Buffer {
  const once = deflateRawSync(Buffer.alloc(2 ** 24, "0 0 m 9 9 l S\n"), {
    // The end of a block that nothing after it leans on, so it can come again and again.
    finishFlush: constants.Z_FULL_FLUSH,
  });
  const times = gigabytes * 64;
  const swelling = [Buffer.from([0x78, 0x9c]), ...Array.from({ length: times }, () => once)];
  const bytes = deflateSync(Buffer.concat([...swelling, Buffer.from([1, 0, 0, 0xff, 0xff])]));
  return withPages([{ dict: "/Filter [/FlateDecode /FlateDecode]", bytes }]);
}

/** One whose page draws a form ten times, which draws another one ten times, and so on: it never ends. */
export function endlessPdf(): Buffer {
  const deep = 14;
  const first = 6;
  const forms = Array.from({ length: deep }, (_, level): Stream => {
    const isLast = level === deep - 1;
    const inside = isLast ? "" : `/XObject << /X ${first + level + 1} 0 R >>`;
    return {
      dict: `/Type /XObject /Subtype /Form /BBox [0 0 9 9] /Resources << /Font << /F1 3 0 R >> ${inside} >>`,
      bytes: Buffer.from(isLast ? "BT /F1 9 Tf (a) Tj ET" : "/X Do ".repeat(10)),
    };
  });
  return withPages([{ bytes: Buffer.from("/X Do") }], "", forms, `/XObject << /X ${first} 0 R >>`);
}

/** A small one that says one word with this many spaces in the middle: its font says that is what "a" stands for. */
export function spacesPdf(count: number): Buffer {
  const map = deflateSync(
    `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
    1 begincodespacerange <00> <ff> endcodespacerange
    1 beginbfchar <61> <0062${"0020".repeat(count)}0063> endbfchar
    endcmap end end`,
  );
  return pdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [4 0 R] /Count 1 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 6 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
    written(["a"]),
    { dict: "/Filter /FlateDecode", bytes: map },
  ]);
}
