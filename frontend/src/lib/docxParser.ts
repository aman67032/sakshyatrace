/**
 * Minimal client-side DOCX text extractor using readZipEntries() (0 extra dependencies).
 * Extracts plain text from word/document.xml.
 */
import { readZipEntries } from "@/lib/zipUnpacker";

export async function extractDocxText(bytes: Uint8Array): Promise<string> {
  const entries = await readZipEntries(bytes, {
    filter: (name) => name === "word/document.xml" || /^word\/(?:header|footer)\d*\.xml$/i.test(name),
    maxEntries: 8,
  });
  if (entries.length === 0) return "";
  const dec = new TextDecoder("utf-8", { fatal: false });
  const parts: string[] = [];
  for (const entry of entries) {
    const xml = dec.decode(entry.bytes);
    const cleaned = xml
      .replace(/<w:p\b[^>]*>/gi, "\n")
      .replace(/<w:tab\/>/gi, "\t")
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
    if (cleaned.trim()) parts.push(cleaned.trim());
  }
  return parts.join("\n").trim();
}
