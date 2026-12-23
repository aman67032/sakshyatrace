import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import caseSeedRaw from "@/data/case_seed.json";
import { scanArtifactBatch, type BankLedgerEntry, type RawArtifactInput } from "@/lib/forensicScanner";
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
const ALLOWED_UPLOAD_EXTS = new Set([
  ".csv",
  ".tsv",
  ".xlsx",
  ".xls",
  ".ods",
  ".txt",
  ".pdf",
  ".docx",
  ".eml",
  ".json",
  ".jsonl",
  ".xml",
  ".zip",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".bmp",
  ".wav",
  ".mp4",
  ".mov",
  ".webm",
]);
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
          workspace_id TEXT NOT NULL DEFAULT 'legacy_global',
          case_id TEXT NOT NULL DEFAULT 'CASE-SYN-001',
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
      await sql`ALTER TABLE review_decisions ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy_global'`;
      await sql`ALTER TABLE review_decisions ADD COLUMN IF NOT EXISTS case_id TEXT NOT NULL DEFAULT 'CASE-SYN-001'`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_review_workspace_prev_hash ON review_decisions (workspace_id, prev_hash)`;

      await sql`
        CREATE TABLE IF NOT EXISTS uploaded_artifacts (
          seq SERIAL PRIMARY KEY,
          workspace_id TEXT NOT NULL DEFAULT 'legacy_global',
          case_id TEXT NOT NULL DEFAULT 'CASE-SYN-001',
          file_id TEXT NOT NULL,
          original_name TEXT NOT NULL,
          source_type TEXT NOT NULL,
          sha256_hash TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          uploaded_at_utc TEXT NOT NULL,
          finding_json JSONB,
          findings_json JSONB,
          events_json JSONB
        )
      `;
      await sql`ALTER TABLE uploaded_artifacts ADD COLUMN IF NOT EXISTS workspace_id TEXT NOT NULL DEFAULT 'legacy_global'`;
      await sql`ALTER TABLE uploaded_artifacts ADD COLUMN IF NOT EXISTS case_id TEXT NOT NULL DEFAULT 'CASE-SYN-001'`;
      await sql`ALTER TABLE uploaded_artifacts ADD COLUMN IF NOT EXISTS findings_json JSONB`;
      await sql`ALTER TABLE uploaded_artifacts ADD COLUMN IF NOT EXISTS events_json JSONB`;
      await sql`ALTER TABLE uploaded_artifacts ADD COLUMN IF NOT EXISTS raw_bytes BYTEA`;
      await sql`ALTER TABLE uploaded_artifacts DROP CONSTRAINT IF EXISTS uploaded_artifacts_file_id_key`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_uploaded_workspace_file ON uploaded_artifacts (workspace_id, file_id)`;

      await sql`
        CREATE TABLE IF NOT EXISTS cases (
          case_id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL DEFAULT 'IO_ANALYST_01',
          passcode_salt TEXT NOT NULL,
          passcode_hash TEXT NOT NULL,
          created_at_utc TEXT NOT NULL
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS enf_references (
          id TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          start_ist TEXT NOT NULL,
          end_ist TEXT NOT NULL,
          duration_sec INTEGER NOT NULL,
          harmonic_hz INTEGER NOT NULL,
          snr_db REAL NOT NULL,
          mean_freq_hz REAL NOT NULL,
          min_freq_hz REAL NOT NULL,
          max_freq_hz REAL NOT NULL,
          freqs_json JSONB NOT NULL,
          source_name TEXT NOT NULL,
          source_sha256 TEXT NOT NULL,
          created_at_utc TEXT NOT NULL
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

function hashPasscode(passcode: string, saltHex: string): string {
  return scryptSync(passcode, saltHex, 32).toString("hex");
}

export async function createCaseVault(
  caseId: string,
  passcode: string,
  title = "",
  createdBy = "IO_ANALYST_01"
): Promise<{ case_id: string; workspace_id: string; title: string; created_by: string }> {
  await ensureSchema();
  const sql = getSql();
  const existing = await sql`SELECT case_id FROM cases WHERE case_id = ${caseId} LIMIT 1`;
  if (existing.length > 0) {
    throw new Error(`Case ID "${caseId}" already exists. Switch to "Unlock Existing Case" or choose a new Case ID.`);
  }
  const salt = randomBytes(16).toString("hex");
  const digest = hashPasscode(passcode, salt);
  const workspaceId = `case:${caseId}`;
  const createdAt = new Date().toISOString();
  await sql`
    INSERT INTO cases (case_id, workspace_id, title, created_by, passcode_salt, passcode_hash, created_at_utc)
    VALUES (${caseId}, ${workspaceId}, ${title.slice(0, 120)}, ${createdBy.slice(0, 64)}, ${salt}, ${digest}, ${createdAt})
  `;
  return { case_id: caseId, workspace_id: workspaceId, title: title.slice(0, 120), created_by: createdBy.slice(0, 64) };
}

export async function verifyCaseVault(
  caseId: string,
  passcode: string
): Promise<{ case_id: string; workspace_id: string; title: string; created_by: string } | null> {
  await ensureSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT case_id, workspace_id, title, created_by, passcode_salt, passcode_hash
    FROM cases
    WHERE case_id = ${caseId}
    LIMIT 1
  `;
  if (rows.length === 0) return null;
  const row = rows[0];
  const expectedHex = String(row.passcode_hash);
  const candidateHex = hashPasscode(passcode, String(row.passcode_salt));
  const a = Buffer.from(expectedHex, "hex");
  const b = Buffer.from(candidateHex, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return {
    case_id: String(row.case_id),
    workspace_id: String(row.workspace_id),
    title: String(row.title ?? ""),
    created_by: String(row.created_by ?? "IO_ANALYST_01"),
  };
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

export async function fetchReviews(workspaceId: string): Promise<ReviewDecision[]> {
  await ensureSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT decision_id, finding_id, reviewer_id, action, note, decided_at_utc, prev_hash, entry_hash
    FROM review_decisions
    WHERE workspace_id = ${workspaceId}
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
  findings: Finding[];
  events: TimelineEvent[];
}

async function fetchUploadedArtifacts(workspaceId: string): Promise<UploadedRow[]> {
  await ensureSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT file_id, original_name, source_type, sha256_hash, finding_json, findings_json, events_json
    FROM uploaded_artifacts
    WHERE workspace_id = ${workspaceId}
    ORDER BY seq ASC
  `;
  return rows.map((r) => {
    const findingsList = Array.isArray(r.findings_json)
      ? (r.findings_json as Finding[])
      : r.finding_json
        ? [r.finding_json as Finding]
        : [];
    const eventsList = Array.isArray(r.events_json) ? (r.events_json as TimelineEvent[]) : [];
    return {
      file: {
        file_id: String(r.file_id),
        original_name: String(r.original_name),
        vault_copy_path: `/api/files/${encodeURIComponent(String(r.file_id))}/raw`,
        sha256_hash: String(r.sha256_hash),
        source_type: r.source_type as EvidenceFile["source_type"],
      },
      findings: findingsList,
      events: eventsList,
    };
  });
}

export async function composeCasePayload(
  workspaceId: string,
  caseId: string = CASE_SEED.case_id
): Promise<CasePayload> {
  const [reviews, uploaded] = await Promise.all([
    fetchReviews(workspaceId),
    fetchUploadedArtifacts(workspaceId),
  ]);

  const latestByFinding = new Map<string, ReviewDecision>();
  for (const rev of reviews) {
    latestByFinding.set(rev.finding_id, rev);
  }

  const includeSeed = caseId === CASE_SEED.case_id;
  const allFiles: EvidenceFile[] = [
    ...(includeSeed ? CASE_SEED.evidence_files : []),
    ...uploaded.map((u) => u.file),
  ];
  const allEvents: TimelineEvent[] = [
    ...(includeSeed ? CASE_SEED.events : []),
    ...uploaded.flatMap((u) => u.events),
  ];
  const baseFindings: Finding[] = [
    ...(includeSeed ? CASE_SEED.findings : []),
    ...uploaded.flatMap((u) => u.findings),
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
    case_id: caseId,
    evidence_files: allFiles,
    events: allEvents,
    findings: enrichedFindings,
    reviews,
    audit_chain_valid: verifyAuditChain(reviews),
    enf_plot: includeSeed ? CASE_SEED.enf_plot : null,
    metrics: {
      files_count: allFiles.length,
      events_count: allEvents.length,
      findings_count: findingsCount,
      alerts_count: alertsCount,
      controls_count: findingsCount - alertsCount,
      source_linkage_pct: Number(((100 * linkedCount) / Math.max(1, findingsCount)).toFixed(1)),
      reviewed_count: latestByFinding.size,
    },
  };
}

export async function findingExists(
  workspaceId: string,
  caseId: string,
  findingId: string
): Promise<boolean> {
  if (caseId === CASE_SEED.case_id && CASE_SEED.findings.some((f) => f.finding_id === findingId)) {
    return true;
  }
  await ensureSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT 1
    FROM uploaded_artifacts
    WHERE workspace_id = ${workspaceId}
      AND (
        finding_json->>'finding_id' = ${findingId}
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(findings_json) = 'array' THEN findings_json ELSE '[]'::jsonb END
          ) AS elem
          WHERE elem->>'finding_id' = ${findingId}
        )
      )
    LIMIT 1
  `;
  return rows.length > 0;
}

export async function recordReviewDecision(
  workspaceId: string,
  caseId: string,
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
  const cleanNote = note.trim() || `${action} via Workbench UI`;
  if (findingId.includes("|") || reviewerId.includes("|") || cleanNote.includes("|")) {
    throw new Error("Pipe character '|' is reserved in the SHA-256 hash-chain ledger.");
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    const latest = await sql`
      SELECT entry_hash FROM review_decisions
      WHERE workspace_id = ${workspaceId}
      ORDER BY seq DESC LIMIT 1
    `;
    const prevHash = latest.length > 0 ? String(latest[0].entry_hash) : "GENESIS_00000000";
    const decidedAt = new Date().toISOString();
    const decisionId = `DEC-${sha256Hex(`${workspaceId}:${findingId}:${decidedAt}:${attempt}:${Math.random()}`).slice(0, 10)}`;
    const payload = `${decisionId}|${findingId}|${reviewerId}|${action}|${cleanNote}|${decidedAt}|${prevHash}`;
    const entryHash = sha256Hex(payload);

    try {
      await sql`
        INSERT INTO review_decisions (
          workspace_id, case_id, decision_id, finding_id, reviewer_id, action, note, decided_at_utc, prev_hash, entry_hash
        )
        VALUES (
          ${workspaceId}, ${caseId}, ${decisionId}, ${findingId}, ${reviewerId}, ${action}, ${cleanNote}, ${decidedAt}, ${prevHash}, ${entryHash}
        )
      `;

      const reviews = await fetchReviews(workspaceId);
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
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const msg = err instanceof Error ? err.message : "";
      if ((code === "23505" || msg.includes("duplicate key")) && attempt < 9) {
        await new Promise((r) => setTimeout(r, 25 + Math.floor(Math.random() * 55)));
        continue;
      }
      throw err;
    }
  }
  throw new Error("Could not append review decision due to concurrent chain updates.");
}

export async function resetCaseInDb(workspaceId: string, caseId: string): Promise<CasePayload> {
  await ensureSchema();
  const sql = getSql();
  await sql`DELETE FROM review_decisions WHERE workspace_id = ${workspaceId}`;
  await sql`DELETE FROM uploaded_artifacts WHERE workspace_id = ${workspaceId}`;
  return composeCasePayload(workspaceId, caseId);
}

function buildWorkspaceBankLedger(
  caseId: string,
  uploaded: UploadedRow[]
): Map<string, BankLedgerEntry> {
  const map = new Map<string, BankLedgerEntry>();
  const allFiles = [
    ...(caseId === CASE_SEED.case_id ? CASE_SEED.evidence_files : []),
    ...uploaded.map((u) => u.file),
  ];
  const fileMap = new Map(allFiles.map((f) => [f.file_id, f]));
  const allEvents = [
    ...(caseId === CASE_SEED.case_id ? CASE_SEED.events : []),
    ...uploaded.flatMap((u) => u.events),
  ];
  for (const ev of allEvents) {
    if (ev.source_type === "BANK_CSV" && ev.utr_ref && typeof ev.amount_inr === "number") {
      const bf = fileMap.get(ev.file_id);
      if (!bf) continue;
      map.set(ev.utr_ref.toUpperCase(), {
        utr: ev.utr_ref.toUpperCase(),
        amountInr: ev.amount_inr,
        fileId: bf.file_id,
        fileName: bf.original_name,
        sha256: bf.sha256_hash,
        locator: ev.source_locator,
        rawExcerpt: ev.raw_excerpt,
      });
    }
  }
  return map;
}

export async function saveUploadedArtifact(
  workspaceId: string,
  caseId: string,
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

  // Fetch all existing uploaded artifacts (including raw_bytes) so every new file triggers
  // whole-case cross-file re-correlation (Chat <-> PDF <-> Bank CSV <-> CDR <-> Audio ENF)
  const existingRows = await sql`
    SELECT file_id, original_name, raw_bytes
    FROM uploaded_artifacts
    WHERE workspace_id = ${workspaceId}
    ORDER BY seq ASC
  `;

  const rawInputs: RawArtifactInput[] = [];
  const rawBytesByFileId = new Map<string, Buffer>();

  for (const r of existingRows) {
    const raw = r.raw_bytes;
    let buf: Buffer | null = null;
    if (Buffer.isBuffer(raw)) buf = raw;
    else if (raw instanceof Uint8Array) buf = Buffer.from(raw);
    else if (typeof raw === "string" && raw.startsWith("\\x")) buf = Buffer.from(raw.slice(2), "hex");
    if (buf) {
      rawInputs.push({ name: String(r.original_name), bytes: new Uint8Array(buf) });
      rawBytesByFileId.set(String(r.file_id), buf);
    }
  }

  const newSha = sha256Hex(bytes);
  const newFileId = `UPL-${newSha.slice(0, 8).toUpperCase()}`;
  if (!rawBytesByFileId.has(newFileId)) {
    rawInputs.push({ name: safeName, bytes: new Uint8Array(bytes) });
    rawBytesByFileId.set(newFileId, bytes);
  }

  const seedBank =
    caseId === CASE_SEED.case_id ? buildWorkspaceBankLedger(caseId, []) : new Map<string, BankLedgerEntry>();
  const batch = await scanArtifactBatch(rawInputs, seedBank);

  if (batch.expandedBytesByFileId) {
    for (const [fid, u8] of Object.entries(batch.expandedBytesByFileId)) {
      if (!rawBytesByFileId.has(fid)) {
        rawBytesByFileId.set(fid, Buffer.from(u8));
      }
    }
  }

  const newEf = batch.files.find((f) => f.file_id === newFileId);
  if (!newEf) {
    throw new Error(`Could not classify evidence file: ${safeName}`);
  }

  const uploadedAt = new Date().toISOString();

  // Group re-correlated findings & events by their primary evidence file
  const findingsByFile = new Map<string, Finding[]>();
  const eventsByFile = new Map<string, TimelineEvent[]>();
  for (const ef of batch.files) {
    findingsByFile.set(ef.file_id, []);
    eventsByFile.set(ef.file_id, []);
  }
  for (const ev of batch.events) {
    const list = eventsByFile.get(ev.file_id);
    if (list) list.push(ev);
  }
  for (const fnd of batch.findings) {
    const ownerId = fnd.evidence_pointers?.[0]?.file_id ?? newEf.file_id;
    const list = findingsByFile.get(ownerId) ?? findingsByFile.get(newEf.file_id)!;
    list.push(fnd);
  }

  // Persist every artifact in the re-correlated batch so cross-file links stay up to date
  for (const ef of batch.files) {
    const fileBuf = rawBytesByFileId.get(ef.file_id);
    if (!fileBuf) continue;
    const fList = findingsByFile.get(ef.file_id) ?? [];
    const eList = eventsByFile.get(ef.file_id) ?? [];
    const finalFindings: Finding[] =
      fList.length > 0
        ? fList
        : [
            {
              finding_id: `FND-UPL-${ef.sha256_hash.slice(0, 6).toUpperCase()}`,
              category: "BENIGN_REENCODE_WARNING",
              is_alert: false,
              confidence: "INCONCLUSIVE",
              uncertainty_reason: "Artifact hashed into read-only vault with zero anomalies detected.",
              summary: `Vaulted ${ef.original_name} (${fileBuf.length} bytes, ${ef.source_type}) with verified SHA-256 fingerprint.`,
              evidence_pointers: [
                {
                  file_id: ef.file_id,
                  original_name: ef.original_name,
                  sha256: ef.sha256_hash,
                  locator: `${ef.original_name}@vault:${fileBuf.length}B`,
                  raw_excerpt: `${ef.original_name} (${ef.source_type}, ${fileBuf.length} bytes)`,
                },
              ],
              metadata: { size_bytes: fileBuf.length, source_type: ef.source_type },
            },
          ];
    const primaryFinding = finalFindings[0] ?? null;

    await sql`
      INSERT INTO uploaded_artifacts (
        workspace_id, case_id, file_id, original_name, source_type, sha256_hash, size_bytes, uploaded_at_utc, finding_json, findings_json, events_json, raw_bytes
      )
      VALUES (
        ${workspaceId}, ${caseId}, ${ef.file_id}, ${ef.original_name}, ${ef.source_type}, ${ef.sha256_hash}, ${fileBuf.length}, ${uploadedAt},
        ${primaryFinding ? JSON.stringify(primaryFinding) : null}::jsonb,
        ${JSON.stringify(finalFindings)}::jsonb,
        ${JSON.stringify(eList)}::jsonb,
        ${fileBuf}
      )
      ON CONFLICT (workspace_id, file_id) DO UPDATE SET
        finding_json = EXCLUDED.finding_json,
        findings_json = EXCLUDED.findings_json,
        events_json = EXCLUDED.events_json,
        raw_bytes = EXCLUDED.raw_bytes
    `;
  }

  return composeCasePayload(workspaceId, caseId);
}

export async function fetchUploadedRawFile(
  workspaceId: string,
  fileId: string
): Promise<{ original_name: string; raw_bytes: Buffer } | null> {
  await ensureSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT original_name, raw_bytes
    FROM uploaded_artifacts
    WHERE workspace_id = ${workspaceId} AND file_id = ${fileId}
    LIMIT 1
  `;
  if (rows.length === 0 || !rows[0].raw_bytes) return null;
  const raw = rows[0].raw_bytes;
  let buf: Buffer;
  if (Buffer.isBuffer(raw)) {
    buf = raw;
  } else if (raw instanceof Uint8Array) {
    buf = Buffer.from(raw);
  } else if (typeof raw === "string" && raw.startsWith("\\x")) {
    buf = Buffer.from(raw.slice(2), "hex");
  } else {
    return null;
  }
  return { original_name: String(rows[0].original_name), raw_bytes: buf };
}

export async function purgeExpiredSandboxes(maxAgeHours = 24): Promise<void> {
  try {
    await ensureSchema();
    const sql = getSql();
    const cutoff = new Date(Date.now() - maxAgeHours * 3600_000).toISOString();
    await sql`
      DELETE FROM uploaded_artifacts
      WHERE workspace_id LIKE 'sandbox:%' AND uploaded_at_utc < ${cutoff}
    `;
    await sql`
      DELETE FROM review_decisions
      WHERE workspace_id LIKE 'sandbox:%' AND decided_at_utc < ${cutoff}
    `;
  } catch {
    // Best-effort cleanup; never block session creation
  }
}

export function getSeedFileById(fileId: string): EvidenceFile | undefined {
  return CASE_SEED.evidence_files.find((f) => f.file_id === fileId);
}

export interface StoredEnfReference {
  id: string;
  label: string;
  start_ist: string;
  end_ist: string;
  duration_sec: number;
  harmonic_hz: number;
  snr_db: number;
  mean_freq_hz: number;
  min_freq_hz: number;
  max_freq_hz: number;
  freqs: number[];
  source_name: string;
  source_sha256: string;
  created_at_utc: string;
  storage?: "neon" | "local";
}

export async function listEnfReferences(): Promise<StoredEnfReference[]> {
  await ensureSchema();
  const sql = getSql();
  const rows = await sql`
    SELECT id, label, start_ist, end_ist, duration_sec, harmonic_hz, snr_db,
           mean_freq_hz, min_freq_hz, max_freq_hz, freqs_json,
           source_name, source_sha256, created_at_utc
    FROM enf_references
    ORDER BY created_at_utc DESC
    LIMIT 60
  `;
  return rows.map((r) => ({
    id: String(r.id),
    label: String(r.label),
    start_ist: String(r.start_ist),
    end_ist: String(r.end_ist),
    duration_sec: Number(r.duration_sec),
    harmonic_hz: Number(r.harmonic_hz),
    snr_db: Number(r.snr_db),
    mean_freq_hz: Number(r.mean_freq_hz),
    min_freq_hz: Number(r.min_freq_hz),
    max_freq_hz: Number(r.max_freq_hz),
    freqs: Array.isArray(r.freqs_json) ? (r.freqs_json as number[]) : [],
    source_name: String(r.source_name),
    source_sha256: String(r.source_sha256),
    created_at_utc: String(r.created_at_utc),
    storage: "neon",
  }));
}

export async function saveEnfReference(input: {
  label: string;
  start_ist: string;
  end_ist: string;
  harmonic_hz: number;
  snr_db: number;
  freqs: number[];
  source_name: string;
  source_sha256: string;
}): Promise<StoredEnfReference> {
  await ensureSchema();
  const sql = getSql();
  const roundedFreqs = input.freqs.map((v) => Number(v.toFixed(5)));
  const duration_sec = roundedFreqs.length;
  const mean_freq_hz = Number(
    (roundedFreqs.reduce((a, b) => a + b, 0) / Math.max(1, duration_sec)).toFixed(5)
  );
  const min_freq_hz = Math.min(...roundedFreqs);
  const max_freq_hz = Math.max(...roundedFreqs);
  const created_at_utc = new Date().toISOString();
  const id = `ENF-${sha256Hex(`${input.source_sha256}:${input.start_ist}:${created_at_utc}`).slice(0, 10).toUpperCase()}`;

  await sql`
    INSERT INTO enf_references (
      id, label, start_ist, end_ist, duration_sec, harmonic_hz, snr_db,
      mean_freq_hz, min_freq_hz, max_freq_hz, freqs_json,
      source_name, source_sha256, created_at_utc
    )
    VALUES (
      ${id}, ${input.label}, ${input.start_ist}, ${input.end_ist},
      ${duration_sec}, ${input.harmonic_hz}, ${input.snr_db},
      ${mean_freq_hz}, ${min_freq_hz}, ${max_freq_hz},
      ${JSON.stringify(roundedFreqs)}::jsonb,
      ${input.source_name}, ${input.source_sha256}, ${created_at_utc}
    )
  `;

  return {
    id,
    label: input.label,
    start_ist: input.start_ist,
    end_ist: input.end_ist,
    duration_sec,
    harmonic_hz: input.harmonic_hz,
    snr_db: input.snr_db,
    mean_freq_hz,
    min_freq_hz,
    max_freq_hz,
    freqs: roundedFreqs,
    source_name: input.source_name,
    source_sha256: input.source_sha256,
    created_at_utc,
    storage: "neon",
  };
}

export async function deleteEnfReference(id: string): Promise<boolean> {
  await ensureSchema();
  const sql = getSql();
  const rows = await sql`
    DELETE FROM enf_references WHERE id = ${id} RETURNING id
  `;
  return rows.length > 0;
}
