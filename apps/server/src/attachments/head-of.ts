import { open } from "node:fs/promises";

/** The first bytes of a file, `most` of them at most. */
export async function headOf(path: string, most: number): Promise<Buffer> {
  const file = await open(path, "r");
  try {
    const size = Math.min(most, (await file.stat()).size);
    const { buffer, bytesRead } = await file.read(Buffer.alloc(size), 0, size, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}
