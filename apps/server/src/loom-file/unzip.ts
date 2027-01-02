// A zip file on the disk, read from the list at its end: a file in it is read where it
// lies, as it is asked for, so that one of many gigabytes takes no more memory than the
// list. It may come from anywhere, so nothing in it is believed: a name is only looked up
// and never a place on the disk, and what is unpacked ends where the list says it does.
//
// What writes one is `zipOf` (export/zip.ts). One that another program packed again is
// read as well.

import type { FileHandle } from "node:fs/promises";
import { Readable } from "node:stream";
import { crc32, createInflateRaw } from "node:zlib";

/** It is no zip file, or not all of one, or something in it isn't what the list says. */
export class DamagedZipError extends Error {
  override name = "DamagedZipError";
}

interface Entry {
  packed: boolean;
  sum: number;
  /** As it lies there, and unpacked. */
  length: number;
  size: number;
  at: number;
}

const most16 = 0xffff;
const most32 = 0xffffffff;
const endLength = 22;
const headLength = 30;
const listedLength = 46;
/** The list names each file in about a hundred bytes: this is enough for two million. */
const longestList = 256 * 1024 * 1024;

export class Unzip {
  readonly #file: FileHandle;
  readonly #entries: ReadonlyMap<string, Entry>;

  private constructor(file: FileHandle, entries: ReadonlyMap<string, Entry>) {
    this.#file = file;
    this.#entries = entries;
  }

  /** Reads the list. The file stays open for as long as whoever opened it wants. */
  static async of(file: FileHandle): Promise<Unzip> {
    return new Unzip(file, await listIn(file));
  }

  /** How long a file in it is, unpacked; null when there is none by this name. */
  sizeOf(name: string): number | null {
    return this.#entries.get(name)?.size ?? null;
  }

  /** What a file in it holds. Throws before it gives more than the list says, or at its end when it isn't that. */
  async *read(name: string): AsyncGenerator<Uint8Array> {
    const entry = this.#entries.get(name);
    if (!entry) throw new DamagedZipError(`${name} isn't in it`);
    const head = await part(this.#file, entry.at, headLength);
    if (head.readUInt32LE(0) !== 0x04034b50) throw new DamagedZipError(`${name} isn't there`);
    const from = entry.at + headLength + head.readUInt16LE(26) + head.readUInt16LE(28);
    const raw = bytesOf(this.#file, from, entry.length);
    const bytes = entry.packed ? unpacked(raw) : raw;
    let size = 0;
    let sum = 0;
    for await (const chunk of bytes) {
      size += chunk.length;
      if (size > entry.size) break;
      sum = crc32(chunk, sum);
      yield chunk;
    }
    if (size !== entry.size || sum !== entry.sum) throw new DamagedZipError(`${name} is damaged`);
  }

  /** The same as one text, of at most so many bytes. */
  async text(name: string, most: number): Promise<string> {
    if ((this.sizeOf(name) ?? 0) > most) throw new DamagedZipError(`${name} is too long`);
    const chunks: Uint8Array[] = [];
    for await (const chunk of this.read(name)) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8");
  }
}

async function* unpacked(raw: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  const inflate = createInflateRaw();
  const from = Readable.from(raw, { objectMode: false });
  from.once("error", (error) => inflate.destroy(error));
  try {
    yield* from.pipe(inflate) as AsyncIterable<Uint8Array>;
  } catch (error) {
    if (error instanceof DamagedZipError) throw error;
    throw new DamagedZipError("It can't be unpacked", { cause: error });
  } finally {
    from.destroy();
    inflate.destroy();
  }
}

async function* bytesOf(file: FileHandle, from: number, length: number): AsyncGenerator<Buffer> {
  for (let at = 0; at < length;) {
    const chunk = await part(file, from + at, Math.min(64 * 1024, length - at));
    yield chunk;
    at += chunk.length;
  }
}

async function part(file: FileHandle, at: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  for (let read = 0; read < length;) {
    const { bytesRead } = await file.read(buffer, read, length - read, at + read);
    if (bytesRead === 0) throw new DamagedZipError("It ends too early");
    read += bytesRead;
  }
  return buffer;
}

async function listIn(file: FileHandle): Promise<Map<string, Entry>> {
  const { size } = await file.stat();
  if (size < endLength) throw new DamagedZipError("It is no zip file");
  // A remark of up to 64 KB may stand behind the end.
  const tail = await part(
    file,
    Math.max(0, size - endLength - most16),
    Math.min(size, endLength + most16),
  );
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end === -1 || end + endLength > tail.length) throw new DamagedZipError("It has no end");
  let count = tail.readUInt16LE(end + 10);
  let length = tail.readUInt32LE(end + 12);
  let at = tail.readUInt32LE(end + 16);
  const endAt = size - tail.length + end;
  if ((count === most16 || length === most32 || at === most32) && endAt >= 20) {
    const pointer = await part(file, endAt - 20, 20);
    if (pointer.readUInt32LE(0) === 0x07064b50) {
      const large = await part(file, whole(pointer, 8), 56);
      if (large.readUInt32LE(0) !== 0x06064b50)
        throw new DamagedZipError("Its larger end isn't there");
      count = whole(large, 32);
      length = whole(large, 40);
      at = whole(large, 48);
    }
  }
  if (length > longestList || at + length > size) throw new DamagedZipError("Its list isn't there");
  const list = await part(file, at, length);
  const entries = new Map<string, Entry>();
  let next = 0;
  for (let index = 0; index < count; index += 1) {
    if (next + listedLength > length || list.readUInt32LE(next) !== 0x02014b50) {
      throw new DamagedZipError("Its list is broken");
    }
    const method = list.readUInt16LE(next + 10);
    const nameEnd = next + listedLength + list.readUInt16LE(next + 28);
    const extraEnd = nameEnd + list.readUInt16LE(next + 30);
    const name = list.toString("utf8", next + listedLength, nameEnd);
    const large = largeIn(list.subarray(nameEnd, extraEnd), [
      list.readUInt32LE(next + 24),
      list.readUInt32LE(next + 20),
      list.readUInt32LE(next + 42),
    ]);
    const entry = {
      packed: method === 8,
      sum: list.readUInt32LE(next + 16),
      size: large[0],
      length: large[1],
      at: large[2],
    };
    const isReadable = method === 0 || method === 8;
    if (!isReadable || entry.at + entry.length > size || entries.has(name)) {
      throw new DamagedZipError(`${name} can't be read`);
    }
    entries.set(name, entry);
    next = extraEnd + list.readUInt16LE(next + 32);
  }
  return entries;
}

/** The unpacked size, the packed one and the place, from the larger form where they stand there. */
function largeIn(extra: Buffer, small: [number, number, number]): [number, number, number] {
  for (let at = 0; at + 4 <= extra.length; at += 4 + extra.readUInt16LE(at + 2)) {
    if (extra.readUInt16LE(at) !== 1) continue;
    let next = at + 4;
    return small.map((value) => {
      if (value !== most32) return value;
      if (next + 8 > extra.length) throw new DamagedZipError("Its list is broken");
      next += 8;
      return whole(extra, next - 8);
    }) as [number, number, number];
  }
  return small;
}

function whole(buffer: Buffer, at: number): number {
  const value = Number(buffer.readBigUInt64LE(at));
  if (!Number.isSafeInteger(value)) throw new DamagedZipError("It names a place that can't be");
  return value;
}
