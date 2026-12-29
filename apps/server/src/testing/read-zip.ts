// Test helper: reads a zip file as programs do, from the list at its end, and checks
// that each file is what the list and its own head say.

import { crc32, inflateRawSync } from "node:zlib";

/** What is in it, by path, in its order. Throws on anything that doesn't fit together. */
export function readZip(zip: Buffer): Map<string, Buffer> {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end === -1) throw new Error("This is no whole zip file");
  let count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) {
    const large = Number(zip.readBigUInt64LE(end - 20 + 8));
    if (zip.readUInt32LE(large) !== 0x06064b50) throw new Error("The larger end isn't there");
    count = Number(zip.readBigUInt64LE(large + 32));
    at = Number(zip.readBigUInt64LE(large + 48));
  }
  const files = new Map<string, Buffer>();
  for (let index = 0; index < count; index += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("The list is broken");
    const [method, sum, packed, size] = [
      zip.readUInt16LE(at + 10),
      zip.readUInt32LE(at + 16),
      zip.readUInt32LE(at + 20),
      zip.readUInt32LE(at + 24),
    ];
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const head = zip.readUInt32LE(at + 42);
    // The head of the file says the same as the list.
    if (
      zip.readUInt32LE(head) !== 0x04034b50 ||
      !zip.subarray(head + 6, head + 26).equals(zip.subarray(at + 8, at + 28)) ||
      zip.toString("utf8", head + 30, head + 30 + zip.readUInt16LE(head + 26)) !== name
    ) {
      throw new Error(`The head of ${name} is broken`);
    }
    const from = head + 30 + zip.readUInt16LE(head + 26) + zip.readUInt16LE(head + 28);
    const bytes = zip.subarray(from, from + packed);
    const content = method === 8 ? inflateRawSync(bytes) : bytes;
    if (content.length !== size || crc32(content) !== sum) throw new Error(`${name} is damaged`);
    if (files.has(name)) throw new Error(`${name} is there twice`);
    files.set(name, content);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files;
}
