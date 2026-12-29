// A zip file, made as it is sent: nothing of it lies on the disk, and no more than one
// Page of it in memory. Text is packed; pictures and PDFs are packed already, so files
// go in as they are, read twice, as their checksum comes before them. That way every
// program can read it, also one that never looks at the end first.
//
// Beyond 4 GB, or 65,535 files, the list at the end is written in the larger form
// (zip64), which today's systems read.

import { promisify } from "node:util";
import { crc32, deflateRaw } from "node:zlib";
import type { ExportedFile } from "./exported-files.ts";

const packed = promisify(deflateRaw);

const most16 = 0xffff;
const most32 = 0xffffffff;
/** The version of the format a reader needs: folders and packing, or zip64. */
const usual = 20;
const large = 45;
/** The names are UTF-8. */
const flags = 0x0800;

export async function* zipOf(
  files: AsyncIterable<ExportedFile>,
  madeAt: Date,
): AsyncGenerator<Uint8Array> {
  const listed: Buffer[] = [];
  let count = 0;
  let at = 0;
  for await (const { path, content } of files) {
    const name = Buffer.from(path);
    const text = typeof content === "string" ? Buffer.from(content) : null;
    const body = text && (await packed(text));
    let sum = 0;
    let size = 0;
    if (text) {
      sum = crc32(text);
      size = text.length;
    } else {
      for await (const chunk of (content as Exclude<typeof content, string>).read()) {
        sum = crc32(chunk, sum);
        size += chunk.length;
      }
    }
    const about = numbers(
      [2, flags],
      [2, body ? 8 : 0],
      [4, dosTime(madeAt)],
      [4, sum],
      [4, body ? body.length : size],
      [4, size],
      [2, name.length],
    );
    const head = Buffer.concat([
      numbers([4, 0x04034b50], [2, usual]),
      about,
      numbers([2, 0]),
      name,
    ]);
    yield head;
    if (body) yield body;
    else {
      let sent = 0;
      for await (const chunk of (content as Exclude<typeof content, string>).read()) {
        sent += chunk.length;
        yield chunk;
      }
      if (sent !== size) throw new Error(`${path} changed while it was read`);
    }
    const far = at >= most32;
    const place = far ? numbers([2, 1], [2, 8], [8, at]) : Buffer.alloc(0);
    listed.push(
      numbers([4, 0x02014b50], [2, (3 << 8) | (far ? large : usual)], [2, far ? large : usual]),
      about,
      // No comment, all in one part, and a plain file the person may read and write.
      numbers([2, place.length], [2, 0], [2, 0], [2, 0], [4, 0o100644 * 0x10000]),
      numbers([4, Math.min(at, most32)]),
      name,
      place,
    );
    at += head.length + (body ? body.length : size);
    count += 1;
  }
  const list = Buffer.concat(listed);
  const { length } = list;
  yield list;
  if (count >= most16 || at >= most32 || length >= most32) {
    yield numbers(
      [4, 0x06064b50],
      [8, 44],
      [2, (3 << 8) | large],
      [2, large],
      [4, 0],
      [4, 0],
      [8, count],
      [8, count],
      [8, length],
      [8, at],
    );
    yield numbers([4, 0x07064b50], [4, 0], [8, at + length], [4, 1]);
  }
  const shown = Math.min(count, most16);
  yield numbers(
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, shown],
    [2, shown],
    [4, Math.min(length, most32)],
    [4, Math.min(at, most32)],
    [2, 0],
  );
}

/** Numbers one after the other, each in so many bytes, the lowest first. */
function numbers(...parts: readonly (readonly [bytes: 2 | 4 | 8, value: number])[]): Buffer {
  const buffer = Buffer.alloc(parts.reduce((sum, [bytes]) => sum + bytes, 0));
  let at = 0;
  for (const [bytes, value] of parts) {
    if (bytes === 8) buffer.writeBigUInt64LE(BigInt(value), at);
    else buffer.writeUIntLE(value, at, bytes);
    at += bytes;
  }
  return buffer;
}

/** A moment as MS-DOS wrote it, on the clock at this place, in steps of two seconds. */
function dosTime(at: Date): number {
  const day = ((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  return day * 0x10000 + time;
}
