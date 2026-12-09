# SakshyaTrace — Digital Evidence & 50 Hz ENF Verification Workbench

**Surakshit Bharat Innovation Challenge Prototype**

SakshyaTrace is an offline-first digital forensics triage workbench for cybercrime investigations. It isolates read-only SHA-256 evidence copies, normalizes UTC and IST clocks across heterogeneous case artifacts (bank CSVs, telecom CDRs, Hinglish WhatsApp exports, PDFs, images, and audio), detects cross-source contradictions and document tampering, recovers missing timestamps and splice cuts via **50/100/150 Hz Electric Network Frequency (ENF)** analysis, and records every human verification decision in a tamper-evident **BSA 2023 Sec. 63** SHA-256 hash chain.

## Measured Results (`CASE-SYN-001` + `ENF-WHU-Dataset`)
- **8 files ingested**, **37 timeline events**, **8 findings** (`6` alerts, `2` benign/inconclusive controls) in **410.01 ms** local CPU time
- **100%** source linkage (every finding cites SHA-256 vault file + exact row, line, or audio second)
- **Real `ENF-WHU-Dataset` (`H1/003.wav` vs `H1_ref/003_ref.wav`):** 100 Hz harmonic match **`r = 0.9489`** (`0.0s` offset error) and exact splice detection at **`91.0s`** (`0.0766 Hz` grid jump)
- **0 false positives** on stripped-EXIF WhatsApp screenshots (`IMG-20261014-WA0004.jpg`) and noisy outdoor audio (`H0/01.wav`, SNR `4.23 dB < 6.5 dB` gate)

---

## Deploying to Vercel + Neon Postgres

1. Import **`aman67032/sakshyatrace`** in [Vercel](https://vercel.com/new).
2. Set **Root Directory** to `frontend`.
3. Add **Environment Variable**:
   - `DATABASE_URL`: your Neon Postgres connection string (`postgresql://...?sslmode=require`)
4. Deploy. Native Next.js App Router endpoints under `frontend/src/app/api/**` automatically create `review_decisions` and `uploaded_artifacts` tables in Neon and maintain the append-only SHA-256 audit chain.

---

## Running Locally

### 1. Web Workbench (Next.js + Neon Postgres)
```powershell
cd frontend
cp .env.example .env.local   # fill in your Neon DATABASE_URL
npm install
npm run build
npm run start
```
Open `http://localhost:3000/` (interactive StageShow walkthrough, 3D forensic scan, and 61s 3D + Kokoro-voiced launch video) and `http://localhost:3000/workbench`.

### 2. Full Offline Python Forensic Engine (`prototype/` + FastAPI)
```powershell
pytest prototype/tests/test_engine.py backend/test_api.py -v
.\start_app.ps1   # runs full local Python FFT + PyMuPDF analysis with FastAPI on :8000
```
