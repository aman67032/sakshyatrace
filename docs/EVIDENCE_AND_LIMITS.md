# SakshyaTrace — Evidence, Limits and Open Gaps

Plain statement of what is built, what was measured, and what is NOT claimed.
Reproduce: `python prototype/validate_enf.py`, `python prototype/scale_benchmark.py`, `node scripts/privacy_audit.mjs`.

## 1. Legal validity (BSA 2023 s.63(4))
**Built:** the certificate is an explicit **UNSIGNED DRAFT** worksheet with Part A / Part B, device particulars,
acquisition particulars, a completeness check that lists every missing mandatory field, and a
**particulars JSON + SHA-256 digest** to be signed externally with the signer's own Class 3 DSC.
**Not built / not claimed:** SakshyaTrace does not sign, hold DSC keys, or obtain a licensed RFC 3161 timestamp.
Admissibility is decided by the court; a legal opinion from Indian cyber-law counsel is still required.

## 2. Evidence authenticity / chain of custody
**Built:** acquisition method (with a warning for third-party-forwarded files), acquirer, time, a field for
source-side hash/write-blocker, and a hash-linked append-only custody log (each entry includes previous hash),
printed in the certificate and included in the signed particulars.
**Limit:** this *records* custody; it cannot *prove* it. SHA-256 only proves post-intake integrity.
No hardware write-blocker or mobile acquisition integration exists.

## 3. ENF reliability (`prototype/results/enf_validation_report.json`, SYNTHETIC corpus, n=10/cell, 120 s clips)
Detector = frequency-step cue + new **phase-continuity cue** (`detect_phase_breaks`). Cuts are made on the *waveform*.
| SNR | genuine → false "splice" | 25 s deletion detected (freq-only → combined) | foreign insert detected (freq-only → combined) |
|-----|---|---|---|
| 30 dB | 0% | 60% → 80% | 90% → 100% |
| 20 dB | 0% | 30% → 40% | 90% → 90% |
| 10 dB | 0% | 40% → 50% | 100% → 100% |
| 0 dB | 0% | 40% → 40% | 100% → 100% |

No-hum control → `UNCERTAIN` 100%. Real WHU recording, 4 genuine stretches (0–60, 0–80, 100–180, 110–170 s): 0 flags.
**Correction:** my first validation run reported 0% deletion detection. That was a **harness bug** (the synthesizer kept phase
continuous across the "cut"), not a true measurement. After fixing it, deletions are caught 40–80%, not 0%.
**Honest reading:** no false alarms observed, but a 25 s deletion is still missed in roughly 20–60% of synthetic cases,
and the phase cue adds only +0–20 points. n=10 per cell means ±15–30 points of sampling error; do not quote these as
precise rates. `CONSISTENT` = "no discontinuity found", never "authentic". Phase breaks also fire on recorder pauses/codec
drops, so they are candidates for examiner review. The corpus is synthetic; real-recording rates need a lab-validated corpus.
**Added:** `assess_enf` (CONSISTENT / CANDIDATE_SPLICE / UNCERTAIN with reasons; SNR >= 10 dB and >= 30 s required),
`grid_match_significance` (empirical p-value + z, window count shown so the p-value floor is visible).

## 4. Privacy claims (`docs/privacy_audit_static.json`)
**Static audit PASS:** import graph of `/verify` (6 files) has no external URLs, beacons, XHR, WebSocket, analytics,
FormData uploads; only two same-origin GETs for bundled sample files; no layout `<script>` tags; CSP
`connect-src 'self'`, `form-action 'none'`, no `unsafe-eval`; no analytics dependencies.
**Runtime capture (2026-12-19, Chrome DevTools network log on https://sakshyatrace.vercel.app/verify, "Try sample scam" run):**
20 requests, all to `sakshyatrace.vercel.app`, all `GET`, 0 POST/PUT, 0 third-party origins, 0 analytics/error-reporting calls.
They are: the page + 7 JS/CSS assets, Next.js route prefetches for `/` and `/workbench`, a 404 `favicon.ico`, and the 4 bundled
sample files. The page's own counter read "0 external origins · 0 requests during scan (604 ms)" and the scan flagged
4 problems (Canva edit, ₹45,000 vs ₹4,500, "2 peti" slang, ENF jump at ~1m 31s).
**Scope of this test:** the built-in sample button, not a user-picked file (the capture tool could not read local paths outside
its allowed roots, so a manual drag-and-drop run is still worth doing). One browser, no extensions. Not a third-party pen-test.
**Not yet done:** independent pen-test; DPDP Act review.
Static analysis cannot see browser extensions, Vercel-injected scripts, or third-party CDN behaviour.

## 5. Scalability (`prototype/results/scalability_report.json`, Python engine, 22-core Windows host)
- Baseline case: 8 files, 3.7 MB → ~1.8 s wall (the 410 ms headline is a warm run on this small case).
- 200 files (4 MB total) → 3.4 s, 31 MB heap.
- Long audio: 10 min @8 kHz 1.4 s/82 MB; 30 min @8 kHz 3.9 s/247 MB; 10 min @44.1 kHz (50 MB) 4.1 s/454 MB.
- Ceilings: Vercel serverless POST body 4.5 MB; browser `/verify` practical limit ~150–200 MB (decode expands to float PCM).
**Not measured:** files >50 MB WAV, multi-hour audio, real 2 GB RAM device, browser-side memory profile, concurrent load.
