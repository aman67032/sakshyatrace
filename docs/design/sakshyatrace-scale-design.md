# SakshyaTrace — National-Scale System Design Dossier (India 1930 Cyber Crime Network)

> **Method:** Built with the 6-step `system-design-skills` reasoning loop (*Clarify → Estimate → Design → Trade-offs → Failure Modes → Scaling Evolution*) and verified with deterministic `botec.py` capacity math.
> **Companion Diagram:** Open [sakshyatrace-architecture.html](sakshyatrace-architecture.html) in any browser (works offline; includes 1-click **Copy / PNG / PDF** export for pitch decks).

---

## 1. Requirements & Scope (`requirements-scoping`)

### Functional Requirements
1. **Zero-Upload Citizen Triage (`/verify`):** Citizens check suspicious WhatsApp screenshots, PDFs, or videos for tampering, EXIF/metadata stripping, Hinglish scam intent, and optical/audio ENF signals **100% inside the browser** with zero file upload.
2. **Investigator Evidence Vault (`/workbench`):** Cyber-crime officers upload multi-modal case files (screenshots, bank CSVs, PDFs, WhatsApp videos/audio), lock them in a **SHA-256 read-only vault**, and generate **BSA §63(4) draft certificates** + offline-verifiable audit bundles.
3. **Forensic & AI Analysis Pipeline:**
   - **Evidence Firewall:** Detects PDF white-text/3-Tr/micro-font hiding, prompt injection, bidi overrides, and Devanagari/Latin UPI homographs.
   - **Victim-Rupee Money Trail Tracer:** Computes FIFO, Pro-Rata, and LIBR proportional lien ranges across multi-hop mule accounts.
   - **Claim Ledger & "The Other Side":** Separates verified evidence from AI hypotheses (`DECISION_SUPPORT_ONLY`) with competing-explanation counter-claims.
   - **Indian 50 Hz ENF Authentication:** Recovers blind recording timestamps (even after WhatsApp metadata stripping) and detects multi-cut splices using SNR-weighted harmonic fusion (`50/100/150/200 Hz`) + GPU `EnfPresenceNet` / `EnfSplice1DCNN` + national 50 Hz grid reference.
4. **Continuous 50 Hz Grid Reference Network:** Distributed sensors across India's 5 regional grids stream 1-Hz ENF readings into a consensus national reference archive.

### Non-Functional Requirements
- **Zero-Exfiltration Privacy (`/verify`):** Hard invariant enforced by automated Playwright privacy audit (`0` bytes of citizen media ever leave the browser).
- **Courtroom Admissibility (BSA §63(4)):** Immutable WORM (Write-Once-Read-Many) evidence storage, cryptographic SHA-256 chain of custody, hash-chained investigator review decisions, and standalone offline verifier (`verify_bundle.py`).
- **Latency Targets:** Citizen triage `< 3 s` (local WASM/Canvas); Investigator upload acknowledgment `< 500 ms` (async forensic pipeline); Blind ENF timestamp search `< 2 s` across 30 days of grid data.
- **Availability & Data Residency:** `99.95%` availability for 1930 Cyber Cells; 100% India data residency (`ap-south-1` / Mumbai + Hyderabad DR).
- **Explicit Out of Scope:** Autonomous legal verdicts (all AI is strictly `DECISION_SUPPORT_ONLY`), street-level GPS triangulation from ENF (ENF proves **grid + timestamp + splices**, never sub-grid street coordinates), and direct bank freeze execution (outputs proportional lien recommendations for officer/bank action).

---

## 2. Back-of-the-Envelope Sizing (`back-of-the-envelope` via `botec.py`)

Numbers below were computed deterministically with `botec.py` for **India National 1930 Cyber-Cell Scale** (1,000+ police stations / Cyber Cells, 25,000 active investigators, 500,000 daily citizens):

| Workload | Assumptions | Avg QPS | Peak QPS | Peak Bandwidth | Storage / Day | 7-Year BSA Total | Architectural Consequence |
|---|---|---:|---:|---:|---:|---:|---|
| **1. Citizen `/verify` Edge** | 500k DAU · 2 checks/day · 3× peak · 0% upload | `12` | `35` | `121.5 MB/s` (CDN static) | **`0 B`** | **`0 B`** | Zero backend compute/storage cost; scales infinitely on CDN edge |
| **2. Investigator Evidence Vault** | 25k investigators · 4 files/day (100k/day) · 8 MB avg · 3× peak · 7-yr BSA | `1.16` | `3.47` | `27.8 MB/s` (`222 Mbps`) | **`800 GB/day`** | **`2.0 PB`** | **Must** use direct-to-S3/R2 presigned multipart uploads + WORM Object Lock (never proxy 50 MB videos through Vercel/API or store in Postgres) |
| **3. National 50 Hz ENF Network** | 50 sensors (10 per Indian regional grid) · 1 Hz · 64 B/row · 7-yr | `50` | `100` | `6.4 KB/s` | **`276.5 MB/day`** | **`706.4 GB`** | Trivial ingest; **collapsed 1-Hz national consensus** is only **`5.5 MB/day` (`14.1 GB` / 7 yrs)** — fits in RAM for sub-second blind search! |
| **4. Async GPU Forensic Workers** | 30% of uploads are video/audio (30k/day) · ~0.5 s GPU + 2 s FFmpeg | `0.35` | `1.1` | — | — | — | **2–4 mid-range GPUs** (L4 / T4 / RTX 4060 class) handle all of India with 3× headroom |

---

## 3. High-Level Architecture & Data Flow

See [sakshyatrace-architecture.html](sakshyatrace-architecture.html) for the full visual topology across trust boundaries.

### Request Flows
1. **Citizen Zero-Upload Path (`①`):** Citizen opens `/verify` from CDN Edge (`Vercel / CloudFront`). All OCR, EXIF, ELA, Hinglish scam detection, and optical/audio ENF extraction execute locally in the browser sandbox. Zero evidence bytes cross the network.
2. **Investigator Auth & Case Isolation (`②`):** Officer authenticates via HMAC-SHA256 / OIDC Gateway (`ap-south-1`). Every case vault is cryptographically scoped by workspace ID.
3. **Presigned WORM Evidence Upload (`③`):** Workbench requests a presigned upload URL from the API, hashes the file client-side (`SHA-256`), and uploads large MP4/PDF blobs **directly to S3/R2 WORM Object Lock** (bypassing serverless 4.5 MB payload caps).
4. **Async Forensic Fan-Out (`④`):** Object-created event enqueues a job on **Kafka / SQS**. Stateless CPU workers run Evidence Firewall, Money Tracer, and FFmpeg audio extraction; GPU workers run `EnfPresenceNet`, `EnfSplice1DCNN`, and sliding-window ENF correlation.
5. **Continuous 50 Hz ENF Ingestion (`⑤`):** 50 redundant sensors across India's 5 regional grids push 1-Hz harmonic readings (`100 Hz` + `200 Hz` SNR-weighted) via HTTPS/MQTT to the ENF Ingest Hub, which writes raw streams to **TimescaleDB** and updates the **Redis/in-memory 1-Hz Consensus Grid Ring Buffer**.
6. **Chain-of-Custody & Offline Verification (`⑥`):** Findings, competing hypotheses, and officer review decisions are appended to **PostgreSQL** with an immutable SHA-256 hash chain. Exported BSA §63(4) bundles are independently verifiable offline via `verify_bundle.py`.

---

## 4. Key Architectural Trade-Offs (`tradeoff-framework`)

| Decision | Chosen Option | What It Solves | What It Worsens | Trigger to Change |
|---|---|---|---|---|
| **Citizen Triage Execution** | **100% Client-Side Browser** (`/verify`) | Zero PII liability, `0 B` server storage, works on 500k DAU for pennies | Limited to browser CPU/RAM (slower on >100 MB raw 4K video) | Only if citizens explicitly opt-in to escalate a case to 1930 Cyber Cell |
| **Evidence Blob Upload** | **Direct Presigned Upload to WORM Object Store** | Eliminates serverless 4.5 MB / 10 s timeout limits; enforces legal WORM immutability (`2.0 PB` / 7 yrs) | Extra client-side presign + finalize handshake; requires CORS & hash verification | Never revert to API-proxied uploads; add multipart resume for >100 MB clips |
| **ENF Reference Architecture** | **50-Sensor Median Consensus → 1-Hz In-Memory Grid** | Eliminates single-device/local-load noise; `14.1 GB` 7-yr footprint fits in RAM for `< 1 s` search | Needs NTP/GPS clock sync (`< 200 ms`) across sensors | If sub-regional grid splits occur (e.g., islanding event), index per regional grid |
| **Forensic Compute** | **Async Queue + Separate CPU/GPU Worker Pools** | Prevents slow FFmpeg/GPU jobs from blocking investigator UI; absorbs 3× daytime spikes | Eventual consistency (2–8 s job delay instead of synchronous HTTP response) | Keep synchronous fast-path only for `< 2 MB` screenshots/CSVs |
| **AI vs. Classical Forensics** | **Classical Signal/Math Primary + AI Triage (`DECISION_SUPPORT_ONLY`)** | Court-defensible explainability (Pearson `r`, RMSE mHz, FIFO/LIBR math) | Requires dual maintenance of classical DSP + PyTorch models | Never replace auditable classical proof with black-box neural verdicts |

---

## 5. Failure Modes & Resilience (`resilience-failure`)

| Failure Scenario | Blast Radius Without Mitigation | Mitigation & Graceful Degradation |
|---|---|---|
| **Single ENF Sensor Goes Offline / Phone Sleeps** | Gaps in reference curve break blind matching | 50-sensor quorum across 5 grids + gap-safe 1-Hz NaN interpolation (`live_enf_dashboard.py` already implements gap-safe 1-Hz resampling); alert if active sensors per grid `< 3` |
| **GPU Worker Pool Unavailable / Overloaded** | Video/audio ENF jobs stall | **Degrade cleanly to Classical DSP:** FFmpeg + SNR-weighted `100/200 Hz` STFT + sliding Pearson `r` runs on CPU in `~410 ms–2 s` without GPU; AI splice score marked `DEGRADED_CLASSICAL_ONLY` |
| **Vercel / API Serverless Payload Cap (`4.5 MB`)** | Large WhatsApp MP4 uploads fail with `413` | Direct-to-WORM presigned S3/R2 uploads; local desktop studio (`live_enf_dashboard.py` on port `8765`) provides air-gapped unlimited local fallback |
| **Adversarial PDF / Prompt Injection in Evidence** | Corrupts AI summary or leaks system prompts | **Evidence Firewall** runs *before* any LLM/classifier call, stripping/flagging white-text, `3 Tr`, bidi overrides, and injection phrases |
| **Primary Region Outage (`ap-south-1` Mumbai)** | Active cyber cells lose access | Active-passive DR in `ap-south-2` (Hyderabad) with cross-region S3 WORM replication (`RPO < 5 min`, `RTO < 15 min`); citizen `/verify` stays 100% online on global CDN |

---

## 6. Scaling Evolution: Today (Hackathon) → 10× → 100× (National 1930)

| Stage | Scale | Compute | Storage & Vault | ENF Reference |
|---|---|---|---|---|
| **Stage 0: Today (Built & Verified)** | 1 Cyber Cell / Live Demo | Next.js (Vercel) + FastAPI (`Dockerfile`) + Local ENF Studio (`:8765`, RTX 4060 GPU) | Neon Postgres + local SHA-256 vault + offline `verify_bundle.py` | 3-phone collapsed ref (`105.75 min`, `r = 0.9671`) + live Termux/Laptop stream |
| **Stage 1: State Pilot (10×)** | 100 Police Stations (10k uploads/day) | ECS/Cloud Run autoscaling API + 1 SQS queue + 2 CPU + 1 L4 GPU worker | S3/R2 WORM (`80 GB/day`) + Managed Postgres (read replica) | 10 dedicated GPS-disciplined sensors (2 per regional grid) → TimescaleDB |
| **Stage 2: National 1930 (100×)** | 1,000+ Cyber Cells (100k uploads/day, 500k Citizen DAU) | Multi-AZ `ap-south-1` + `ap-south-2` DR; 4–8 GPU workers + Kafka partitioning by state | S3 WORM (`800 GB/day`, `2.0 PB`/7 yr) with 90-day Glacier lifecycle + sharded Postgres by state | 50 redundant sensors → TimescaleDB + Redis/RAM 1-Hz consensus ring (`14.1 GB` / 7 yrs) |

---

## 7. GUIDE Design Quality Score

| Dimension | Score | Evidence |
|---|---:|---|
| **Clarify (FR/NFR/Out-of-Scope)** | 5/5 | Explicit BSA §63(4), zero-upload `/verify` invariant, honest ENF non-GPS boundary |
| **Quantify (`botec.py`)** | 5/5 | Exact deterministic QPS, bandwidth, `2.0 PB` vault, `14.1 GB` consensus ENF |
| **Trade-offs** | 5/5 | Every major choice includes *Solves / Worsens / Trigger to Change* |
| **Failure Modes** | 5/5 | Covers sensor loss, GPU outage, 4.5 MB limit, prompt injection, region failover |
| **Concrete Architecture & Diagram** | 5/5 | Self-contained HTML+SVG diagram ([sakshyatrace-architecture.html](sakshyatrace-architecture.html)) with trust zones & numbered flows |
| **Weakest Dimension Call-Out** | — | **Multi-tenant RBAC & Aadhaar/CCTNS integration** for 1,000+ state police jurisdictions is sketched at the Gateway boundary and would be the first deep-dive before a state pilot. |
