import { createHash } from "node:crypto";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import caseSeedRaw from "@/data/case_seed.json";
import type {
  CasePayload,
  EnfPlotData,
  EvidenceFile,
  Finding,
  ReviewDecision,
  TimelineEvent,
} from "@/lib/types";

interface CaseSeedData {
  case_id: string;
  evidence_files: EvidenceFile[];
  events: TimelineEvent[];
  findings: Finding[];
  enf_plot: EnfPlotData | null;
}

const CASE_SEED = caseSeedRaw as CaseSeedData;
const ALLOWED_UPLOAD_EXTS = new Set([".csv", ".txt", ".pdf", ".jpg", ".jpeg", ".png", ".wav"]);
export const VALID_REVIEW_ACTIONS = new Set<ReviewDecision["action"]>([
  "CONFIRMED",
  "EDITED",
  "REJECTED_FALSE_ALARM",
  "DISMISSED_BENIGN",
  "MARKED_INCONCLUSIVE",
]);

let schemaPromise: Promise<void> | null = null;

function sanitizeDbUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    // neon() HTTP fetch rejects channel_binding in some runtimes; keep sslmode=require
    parsed.searchParams.delete("channel_binding");
    return parsed.toString();
  } catch {
    return rawUrl.trim();
  }
}

export function getSql(): NeonQueryFunction<false, false> {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    throw new Error("DATABASE_URL is not configured in the environment.");
  }
  return neon(sanitizeDbUrl(raw));
}

export async function ensureSchema(): Promise<void> {
  if (!schemaPromise) {
    const sql = getSql();
    schemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS review_decisions (
          seq SERIAL PRIMARY KEY,
          decision_id TEXT NOT NULL UNIQUE,
          finding_id TEXT NOT NULL,
          reviewer_id TEXT NOT NULL,
          action TEXT NOT NULL,
          note TEXT NOT NULL,
          decided_at_utc TEXT NOT NULL,
          prev_hash TEXT NOT NULL,
          entry_hash TEXT NOT NULL
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS uploaded_artifacts (
          seq SERIAL PRIMARY KEY,
          file_id TEXT NOT NULL UNIQUE,
          original_name TEXT NOT NULL,
          source_type TEXT NOT NULL,
          sha256_hash TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          uploaded_at_utc TEXT NOT NULL,
          finding_json JSONB
        )
      `;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function verifyAuditChain(reviews: ReviewDecision[]): boolean {
  let expectedPrev = "GENESIS_00000000";
  for (const r of reviews) {
    if (r.prev_hash !== expectedPrev) return false;
    const payload = `${r.decision_id}|${r.finding_id}|${r.reviewer_id}|${r.action}|${r.note}|${r.decided_at_utc}|${r.prev_hash}`;
    const recomputed = sha256Hex(payload);
    if (recomputed !== r.entry_hash) return false;
    expectedPrev = r.entry_hash;
  }
  return true;
}

export async function fetchReviews(): Promise<ReviewDecision[]> {
  await ensureSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT decision_id, finding_id, reviewer_id, action, note, decided_at_utc, prev_hash, entry_hash
    FROM review_decisions
    ORDER BY seq ASC
  `;
  return rows.map((r) => ({
    decision_id: String(r.decision_id),
    finding_id: String(r.finding_id),
    reviewer_id: String(r.reviewer_id),
    action: r.action as ReviewDecision["action"],
    note: String(r.note),
    decided_at_utc: String(r.decided_at_utc),
    prev_hash: String(r.prev_hash),
    entry_hash: String(r.entry_hash),
  }));
}

interface UploadedRow {
  file: EvidenceFile;
  finding: Finding | null;
}

async function fetchUploadedArtifacts(): Promise<UploadedRow[]> {
  await ensureSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT file_id, original_name, source_type, sha256_hash, finding_json
    FROM uploaded_artifacts
    ORDER BY seq ASC
  `;
  return rows.map((r) => ({
    file: {
      file_id: String(r.file_id),
      original_name: String(r.original_name),
      vault_copy_path: `/case_data/${encodeURIComponent(String(r.original_name))}`,
      sha256_hash: String(r.sha256_hash),
      source_type: r.source_type as EvidenceFile["source_type"],
    },
    finding: r.finding_json ? (r.finding_json as Finding) : null,
  }));
}

export async function composeCasePayload(): Promise<CasePayload> {
  const [reviews, uploaded] = await Promise.all([fetchReviews(), fetchUploadedArtifacts()]);

  const latestByFinding = new Map<string, ReviewDecision>();
  for (const rev of reviews) {
    latestByFinding.set(rev.finding_id, rev);
  }

  const allFiles: EvidenceFile[] = [
    ...CASE_SEED.evidence_files,
    ...uploaded.map((u) => u.file),
  ];
  const baseFindings: Finding[] = [
    ...CASE_SEED.findings,
    ...uploaded.map((u) => u.finding).filter((f): f is Finding => f !== null),
  ];

  const enrichedFindings: Finding[] = baseFindings.map((f) => ({
    ...f,
    review_decision: latestByFinding.get(f.finding_id) ?? null,
  }));

  const linkedCount = enrichedFindings.filter(
    (f) =>
      f.evidence_pointers.length > 0 &&
      f.evidence_pointers.every((ptr) => ptr.sha256 && ptr.locator && ptr.raw_excerpt)
  ).length;
  const findingsCount = enrichedFindings.length;
  const alertsCount = enrichedFindings.filter((f) => f.is_alert).length;

  return {
    case_id: CASE_SEED.case_id,
    evidence_files: allFiles,
    events: CASE_SEED.events,
    findings: enrichedFindings,
    reviews,
    audit_chain_valid: verifyAuditChain(reviews),
    enf_plot: CASE_SEED.enf_plot,
    metrics: {
      files_count: allFiles.length,
      events_count: CASE_SEED.events.length,
      findings_count: findingsCount,
      alerts_count: alertsCount,
      controls_count: findingsCount - alertsCount,
      source_linkage_pct: Number(((100 * linkedCount) / Math.max(1, findingsCount)).toFixed(1)),
      reviewed_count: latestByFinding.size,
    },
  };
}

export async function findingExists(findingId: string): Promise<boolean> {
  if (CASE_SEED.findings.some((f) => f.finding_id === findingId)) return true;
  const uploaded = await fetchUploadedArtifacts();
  return uploaded.some((u) => u.finding?.finding_id === findingId);
}

export async function recordReviewDecision(
  findingId: string,
  reviewerId: string,
  action: ReviewDecision["action"],
  note: string
): Promise<{
  decision: ReviewDecision;
  audit_chain_valid: boolean;
  reviews: ReviewDecision[];
}> {
  await ensureSchema();
  const sql = getSql();

  const latest = await sql`
    SELECT entry_hash FROM review_decisions ORDER BY seq DESC LIMIT 1
  `;
  const prevHash = latest.length > 0 ? String(latest[0].entry_hash) : "GENESIS_00000000";
  const decidedAt = new Date().toISOString();
  const decisionId = `DEC-${sha256Hex(`${findingId}:${decidedAt}`).slice(0, 10)}`;
  const cleanNote = note.trim() || `${action} via Workbench UI`;
  const payload = `${decisionId}|${findingId}|${reviewerId}|${action}|${cleanNote}|${decidedAt}|${prevHash}`;
  const entryHash = sha256Hex(payload);

  await sql`
    INSERT INTO review_decisions (
      decision_id, finding_id, reviewer_id, action, note, decided_at_utc, prev_hash, entry_hash
    )
    VALUES (
      ${decisionId}, ${findingId}, ${reviewerId}, ${action}, ${cleanNote}, ${decidedAt}, ${prevHash}, ${entryHash}
    )
  `;

  const reviews = await fetchReviews();
  const decision: ReviewDecision = {
    decision_id: decisionId,
    finding_id: findingId,
    reviewer_id: reviewerId,
    action,
    note: cleanNote,
    decided_at_utc: decidedAt,
    prev_hash: prevHash,
    entry_hash: entryHash,
  };

  return {
    decision,
    audit_chain_valid: verifyAuditChain(reviews),
    reviews,
  };
}

export async function resetCaseInDb(): Promise<CasePayload> {
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM review_decisions`;
  await sql`DELETE FROM uploaded_artifacts`;
  return composeCasePayload();
}

function detectSourceType(safeName: string): EvidenceFile["source_type"] {
  const lower = safeName.toLowerCase();
  if (lower.endsWith(".csv")) return lower.includes("cdr") ? "CDR_CSV" : "BANK_CSV";
  if (lower.endsWith(".txt")) return "WHATSAPP_TXT";
  if (lower.endsWith(".pdf")) return "PDF_DOC";
  if (lower.endsWith(".wav")) return "AUDIO_WAV";
  return "IMAGE";
}

export async function saveUploadedArtifact(
  rawFileName: string,
  bytes: Buffer
): Promise<CasePayload> {
  const safeName = rawFileName
    .split(/[/\\]/)
    .pop()!
    .replace(/[^A-Za-z0-9._-]/g, "_");
  const dotIdx = safeName.lastIndexOf(".");
  const ext = dotIdx >= 0 ? safeName.slice(dotIdx).toLowerCase() : "";
  if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
    throw new Error(`Unsupported evidence file extension: ${ext || "none"}`);
  }

  await ensureSchema();
  const sql = getSql();
  const fileHash = sha256Hex(bytes);
  const fileId = `UPL-${fileHash.slice(0, 8).toUpperCase()}`;
  const sourceType = detectSourceType(safeName);
  const uploadedAt = new Date().toISOString();

  // Lightweight deterministic triage aligned with prototype rules
  let finding: Finding | null = null;
  if (sourceType === "PDF_DOC") {
    const ascii = bytes.toString("latin1");
    const hasEditor = /canva|photoshop|ilovepdf|foxit/i.test(ascii);
    finding = {
      finding_id: `FND-UPL-${fileHash.slice(0, 6).toUpperCase()}`,
      category: "METADATA_TAMPER",
      is_alert: hasEditor,
      confidence: hasEditor ? "HIGH" : "INCONCLUSIVE",
      uncertainty_reason: hasEditor
        ? null
        : "Uploaded in serverless preview mode; run full local PyMuPDF inspection for font trees.",
      summary: hasEditor
        ? `Uploaded PDF ${safeName} matched editing software strings in byte inspection.`
        : `Uploaded PDF ${safeName} vaulted with SHA-256 ${fileHash.slice(0, 12)}…`,
      evidence_pointers: [
        {
          file_id: fileId,
          original_name: safeName,
          sha256: fileHash,
          locator: `${safeName}@bytes:0-${bytes.length}`,
          raw_excerpt: `Uploaded ${bytes.length} bytes · SHA-256 ${fileHash}`,
        },
      ],
      metadata: {
        producer: hasEditor ? "Detected PDF editor signature" : "Unknown / Clean byte scan",
        mod_delta_hours: 0,
        fonts: ["Serverless byte triage"],
      },
    };
  } else {
    finding = {
      finding_id: `FND-UPL-${fileHash.slice(0, 6).toUpperCase()}`,
      category: "BENIGN_REENCODE_WARNING",
      is_alert: false,
      confidence: "INCONCLUSIVE",
      uncertainty_reason:
        "Uploaded artifact hashed into Neon Postgres vault. Full 50 Hz ENF FFT runs in local Python mode.",
      summary: `Vaulted ${safeName} (${bytes.length} bytes) with verified SHA-256 fingerprint.`,
      evidence_pointers: [
        {
          file_id: fileId,
          original_name: safeName,
          sha256: fileHash,
          locator: `${safeName}@vault:${bytes.length}B`,
          raw_excerpt: `${safeName} (${sourceType}, ${bytes.length} bytes)`,
        },
      ],
      metadata: { size_bytes: bytes.length, source_type: sourceType },
    };
  }

  await sql`
    INSERT INTO uploaded_artifacts (
      file_id, original_name, source_type, sha256_hash, size_bytes, uploaded_at_utc, finding_json
    )
    VALUES (
      ${fileId}, ${safeName}, ${sourceType}, ${fileHash}, ${bytes.length}, ${uploadedAt}, ${JSON.stringify(finding)}::jsonb
    )
    ON CONFLICT (file_id) DO NOTHING
  `;

  return composeCasePayload();
}

export function getSeedFileById(fileId: string): EvidenceFile | undefined {
  return CASE_SEED.evidence_files.find((f) => f.file_id === fileId);
}
