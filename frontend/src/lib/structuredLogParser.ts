/**
 * Local parser for Telegram Desktop result.json, Android SMS/Call-Log XML, and JSON/JSONL logs.
 * Pure TypeScript, zero dependencies.
 */

export interface StructuredRecord {
  locator: string;
  tsRaw: string;
  actorFrom: string;
  actorTo: string;
  text: string;
  kind: "TELEGRAM_MSG" | "SMS_XML" | "CALL_XML" | "JSON_LOG";
}

function xmlAttr(tag: string, name: string): string {
  const m = new RegExp(`${name}="([^"]*)"`, "i").exec(tag);
  return m ? m[1] : "";
}

export function parseStructuredLog(fileName: string, rawText: string): StructuredRecord[] {
  const lower = fileName.toLowerCase();
  const records: StructuredRecord[] = [];
  const CAP = 2000;

  // Android SMS / Call Log Backup XML
  if (lower.endsWith(".xml") || /<(?:smses|calls)\b/i.test(rawText.slice(0, 1024))) {
    let idx = 0;
    for (const m of rawText.matchAll(/<sms\b[^>]*>/gi)) {
      if (records.length >= CAP) break;
      idx++;
      const tag = m[0];
      const addr = xmlAttr(tag, "address");
      const body = xmlAttr(tag, "body");
      const dateMs = Number(xmlAttr(tag, "date"));
      const readable = xmlAttr(tag, "readable_date");
      const tsRaw = readable || (Number.isFinite(dateMs) && dateMs > 0 ? new Date(dateMs).toISOString() : "");
      records.push({
        locator: `xml:sms_${idx}`,
        tsRaw,
        actorFrom: addr,
        actorTo: "",
        text: body,
        kind: "SMS_XML",
      });
    }
    let cIdx = 0;
    for (const m of rawText.matchAll(/<call\b[^>]*>/gi)) {
      if (records.length >= CAP) break;
      cIdx++;
      const tag = m[0];
      const num = xmlAttr(tag, "number");
      const dur = xmlAttr(tag, "duration");
      const dateMs = Number(xmlAttr(tag, "date"));
      const tsRaw = Number.isFinite(dateMs) && dateMs > 0 ? new Date(dateMs).toISOString() : "";
      records.push({
        locator: `xml:call_${cIdx}`,
        tsRaw,
        actorFrom: num,
        actorTo: "",
        text: `Call duration ${dur || 0}s`,
        kind: "CALL_XML",
      });
    }
    return records;
  }

  // JSONL
  if (lower.endsWith(".jsonl")) {
    const lines = rawText.split(/\r?\n/).filter((l) => l.trim().startsWith("{"));
    for (let i = 0; i < Math.min(lines.length, CAP); i++) {
      try {
        const obj = JSON.parse(lines[i]) as Record<string, unknown>;
        records.push({
          locator: `line:${i + 1}`,
          tsRaw: String(obj.timestamp ?? obj.date ?? obj.time ?? obj.ts ?? ""),
          actorFrom: String(obj.from ?? obj.sender ?? obj.src_ip ?? obj.user ?? ""),
          actorTo: String(obj.to ?? obj.dst_ip ?? ""),
          text: String(obj.message ?? obj.text ?? obj.body ?? obj.event ?? lines[i].slice(0, 200)),
          kind: "JSON_LOG",
        });
      } catch {
        // skip invalid jsonl line
      }
    }
    return records;
  }

  // JSON (Telegram Desktop export OR array of objects)
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      // Telegram Desktop result.json
      if (Array.isArray(obj.messages)) {
        const msgs = obj.messages.slice(0, CAP);
        msgs.forEach((mRaw, i) => {
          if (!mRaw || typeof mRaw !== "object") return;
          const m = mRaw as Record<string, unknown>;
          const textVal = Array.isArray(m.text)
            ? m.text.map((p) => (typeof p === "string" ? p : String((p as Record<string, unknown>)?.text ?? ""))).join("")
            : String(m.text ?? "");
          records.push({
            locator: `json:msg_${String(m.id ?? i + 1)}`,
            tsRaw: String(m.date ?? ""),
            actorFrom: String(m.from ?? m.actor ?? m.from_id ?? ""),
            actorTo: String(obj.name ?? ""),
            text: textVal.trim(),
            kind: "TELEGRAM_MSG",
          });
        });
        return records;
      }
    }
    if (Array.isArray(parsed)) {
      parsed.slice(0, CAP).forEach((item, i) => {
        if (!item || typeof item !== "object") return;
        const obj = item as Record<string, unknown>;
        records.push({
          locator: `json:${i + 1}`,
          tsRaw: String(obj.timestamp ?? obj.date ?? obj.time ?? obj.ts ?? ""),
          actorFrom: String(obj.from ?? obj.sender ?? obj.src_ip ?? obj.calling_party ?? ""),
          actorTo: String(obj.to ?? obj.dst_ip ?? obj.called_party ?? ""),
          text: String(obj.message ?? obj.text ?? obj.body ?? obj.narration ?? JSON.stringify(obj).slice(0, 200)),
          kind: "JSON_LOG",
        });
      });
    }
  } catch {
    // invalid JSON returns empty list
  }

  return records;
}
