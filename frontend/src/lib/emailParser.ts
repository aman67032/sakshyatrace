/**
 * Lightweight local .eml email header & body parser (pure TS, 0 dependencies).
 * Extracts sender/recipient routing, SPF/DKIM/DMARC hints, Received hops, and attachment names.
 */

export interface ParsedEmail {
  from: string;
  to: string;
  returnPath: string;
  subject: string;
  dateRaw: string;
  receivedCount: number;
  authResults: string;
  spfFail: boolean;
  dkimFail: boolean;
  dmarcFail: boolean;
  spoofMismatch: boolean;
  attachments: string[];
  bodyPreview: string;
}

function unfoldHeaders(rawHeader: string): Map<string, string[]> {
  const lines = rawHeader.replace(/\r?\n([ \t]+)/g, " ").split(/\r?\n/);
  const map = new Map<string, string[]>();
  for (const ln of lines) {
    const colon = ln.indexOf(":");
    if (colon <= 0) continue;
    const key = ln.slice(0, colon).trim().toLowerCase();
    const val = ln.slice(colon + 1).trim();
    if (!key) continue;
    const list = map.get(key) ?? [];
    list.push(val);
    map.set(key, list);
  }
  return map;
}

function extractDomain(addr: string): string | null {
  const m = /@([a-z0-9.-]+\.[a-z]{2,})/i.exec(addr);
  return m ? m[1].toLowerCase() : null;
}

export function parseEmailEml(rawText: string): ParsedEmail {
  const splitIdx = rawText.search(/\r?\n\r?\n/);
  const headerBlock = splitIdx >= 0 ? rawText.slice(0, splitIdx) : rawText;
  const bodyBlock = splitIdx >= 0 ? rawText.slice(splitIdx).trim() : "";
  const headers = unfoldHeaders(headerBlock);

  const from = headers.get("from")?.[0] ?? "";
  const to = headers.get("to")?.[0] ?? "";
  const returnPath = headers.get("return-path")?.[0] ?? "";
  const subject = headers.get("subject")?.[0] ?? "";
  const dateRaw = headers.get("date")?.[0] ?? "";
  const receivedCount = (headers.get("received") ?? []).length;
  const authResults = (headers.get("authentication-results") ?? []).join(" | ");

  const spfFail = /spf=(fail|softfail)/i.test(authResults);
  const dkimFail = /dkim=fail/i.test(authResults);
  const dmarcFail = /dmarc=fail/i.test(authResults);

  const fromDom = extractDomain(from);
  const rpDom = extractDomain(returnPath);
  const spoofMismatch = Boolean(fromDom && rpDom && fromDom !== rpDom && !rpDom.endsWith(`.${fromDom}`) && !fromDom.endsWith(`.${rpDom}`));

  const attachments: string[] = [];
  for (const m of bodyBlock.matchAll(/filename="?([^"\r\n;]+)"?/gi)) {
    const fn = m[1].trim();
    if (fn && !attachments.includes(fn)) attachments.push(fn);
  }

  return {
    from,
    to,
    returnPath,
    subject,
    dateRaw,
    receivedCount,
    authResults,
    spfFail,
    dkimFail,
    dmarcFail,
    spoofMismatch,
    attachments,
    bodyPreview: bodyBlock.slice(0, 4000),
  };
}
