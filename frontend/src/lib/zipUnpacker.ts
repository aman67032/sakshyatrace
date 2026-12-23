/**
 * Zero-dependency client-side ZIP reader using built-in Web DecompressionStream("deflate-raw").
 * Safely extracts stored (method 0) and deflated (method 8) entries with bomb-protection caps.
 */

export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}

const MAX_ZIP_ENTRIES = 60;
const MAX_SINGLE_ENTRY_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES = 80 * 1024 * 1024;

function u16(view: DataView, off: number): number {
  return view.getUint16(off, true);
}

function u32(view: DataView, off: number): number {
  return view.getUint32(off, true);
}

async function inflateRawBytes(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream is unavailable in this environment.");
  }
  const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([ab]).stream().pipeThrough(ds);
  const out = await new Response(stream).arrayBuffer();
  return new Uint8Array(out);
}

export async function readZipEntries(
  zipBytes: Uint8Array,
  opts: { filter?: (name: string) => boolean; maxEntries?: number } = {}
): Promise<ZipEntry[]> {
  const maxEntries = opts.maxEntries ?? MAX_ZIP_ENTRIES;
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from tail
  let eocdOffset = -1;
  const searchStart = Math.max(0, zipBytes.length - 65558);
  for (let i = zipBytes.length - 22; i >= searchStart; i--) {
    if (u32(view, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return [];

  const cdCount = u16(view, eocdOffset + 10);
  let cdOffset = u32(view, eocdOffset + 16);
  const dec = new TextDecoder("utf-8", { fatal: false });
  const results: ZipEntry[] = [];
  let totalBytes = 0;

  for (let i = 0; i < cdCount && results.length < maxEntries; i++) {
    if (cdOffset + 46 > zipBytes.length) break;
    if (u32(view, cdOffset) !== 0x02014b50) break;

    const method = u16(view, cdOffset + 10);
    const compSize = u32(view, cdOffset + 20);
    const uncompSize = u32(view, cdOffset + 24);
    const nameLen = u16(view, cdOffset + 28);
    const extraLen = u16(view, cdOffset + 30);
    const commentLen = u16(view, cdOffset + 32);
    const localHeaderOff = u32(view, cdOffset + 42);

    const name = dec.decode(zipBytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    // Skip directories, macOS metadata, and hidden junk
    if (!name || name.endsWith("/") || name.startsWith("__MACOSX/") || name.split("/").pop()?.startsWith("._")) {
      continue;
    }
    if (opts.filter && !opts.filter(name)) continue;
    if (uncompSize > MAX_SINGLE_ENTRY_BYTES || totalBytes + uncompSize > MAX_TOTAL_BYTES) continue;
    if (localHeaderOff + 30 > zipBytes.length || u32(view, localHeaderOff) !== 0x04034b50) continue;

    const lNameLen = u16(view, localHeaderOff + 26);
    const lExtraLen = u16(view, localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zipBytes.length) continue;

    const slice = zipBytes.subarray(dataStart, dataEnd);
    try {
      let bytes: Uint8Array;
      if (method === 0) {
        bytes = new Uint8Array(slice);
      } else if (method === 8) {
        bytes = await inflateRawBytes(slice);
      } else {
        continue;
      }
      if (bytes.length > MAX_SINGLE_ENTRY_BYTES || totalBytes + bytes.length > MAX_TOTAL_BYTES) continue;
      totalBytes += bytes.length;
      results.push({ name, bytes });
    } catch {
      // Skip corrupted or unsupported entry safely
    }
  }

  return results;
}
