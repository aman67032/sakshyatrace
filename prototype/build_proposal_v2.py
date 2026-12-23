"""Build Surakshit_Bharat_SakshyaTrace_Proposal_v2.pptx:
- Preserves Slide 1 (official Surakshit Bharat Innovation Challenge cover) verbatim.
- Completely redesigns Slides 2–11 in a clean, anti-slop warm archival editorial aesthetic
  (#F7F6F2 paper, #142A4A navy, #0E6675 teal, #111827 charcoal ink, #9B1C1C crimson accent).
- Uses the 4 Nano Banana editorial visuals already generated in this workspace +
  the 3 real experimental ENF proof charts + live ENF Studio screenshot.
"""
from __future__ import annotations

from copy import deepcopy
from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parents[1]
SRC_PPTX = ROOT / "Surakshit_Bharat_SakshyaTrace_Proposal.pptx"
OUT_PPTX = ROOT / "Surakshit_Bharat_SakshyaTrace_Proposal_v2.pptx"

ILLUS = ROOT / "frontend" / "public" / "illustrations"
FIGS = ROOT / "docs" / "submission" / "figures"

# Editorial archival print palette (no neon, no dark-mode slop)
PAPER = RGBColor(0xF7, 0xF6, 0xF2)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
NAVY = RGBColor(0x14, 0x2A, 0x4A)
TEAL = RGBColor(0x0E, 0x66, 0x75)
INK = RGBColor(0x11, 0x18, 0x27)
BODY = RGBColor(0x33, 0x41, 0x55)
MUTED = RGBColor(0x64, 0x74, 0x8B)
RULE = RGBColor(0xD6, 0xD3, 0xC9)
CRIMSON = RGBColor(0x9B, 0x1C, 0x1C)


def _bg(slide) -> None:
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = PAPER


def _header(slide, section: str, title: str, num: int) -> None:
    # Subtle top hairline rule
    top_bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(13.333), Inches(0.07))
    top_bar.fill.solid()
    top_bar.fill.fore_color.rgb = NAVY
    top_bar.line.fill.background()

    # Kicker
    tb_k = slide.shapes.add_textbox(Inches(0.65), Inches(0.32), Inches(10.5), Inches(0.26))
    tfk = tb_k.text_frame
    tfk.margin_left = tfk.margin_top = tfk.margin_right = tfk.margin_bottom = 0
    rk = tfk.paragraphs[0].add_run()
    rk.text = section.upper()
    rk.font.name = "Calibri"
    rk.font.size = Pt(10)
    rk.font.bold = True
    rk.font.color.rgb = TEAL

    # Title
    tb_t = slide.shapes.add_textbox(Inches(0.65), Inches(0.56), Inches(11.6), Inches(0.55))
    tft = tb_t.text_frame
    tft.margin_left = tft.margin_top = tft.margin_right = tft.margin_bottom = 0
    rt = tft.paragraphs[0].add_run()
    rt.text = title
    rt.font.name = "Calibri"
    rt.font.size = Pt(28)
    rt.font.bold = True
    rt.font.color.rgb = INK

    # Hairline divider under title
    div = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0.65), Inches(1.18), Inches(12.03), Inches(0.015))
    div.fill.solid()
    div.fill.fore_color.rgb = RULE
    div.line.fill.background()

    # Slide number
    tb_n = slide.shapes.add_textbox(Inches(12.05), Inches(0.32), Inches(0.63), Inches(0.26))
    tfn = tb_n.text_frame
    tfn.margin_left = tfn.margin_top = tfn.margin_right = tfn.margin_bottom = 0
    pn = tfn.paragraphs[0]
    pn.alignment = PP_ALIGN.RIGHT
    rn = pn.add_run()
    rn.text = f"{num:02d}"
    rn.font.name = "Calibri"
    rn.font.size = Pt(11)
    rn.font.bold = True
    rn.font.color.rgb = MUTED


def _footer(slide, text: str) -> None:
    tb = slide.shapes.add_textbox(Inches(0.65), Inches(7.04), Inches(12.03), Inches(0.28))
    tf = tb.text_frame
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
    r = tf.paragraphs[0].add_run()
    r.text = text
    r.font.name = "Calibri"
    r.font.size = Pt(9.5)
    r.font.color.rgb = MUTED


def _fit_picture(slide, path: Path, left, top, max_w, max_h, framed: bool = True) -> None:
    if not path.exists():
        return
    with Image.open(path) as im:
        iw, ih = im.size
    ratio = min(max_w / iw, max_h / ih)
    w = int(iw * ratio)
    h = int(ih * ratio)
    ox = left + int((max_w - w) / 2)
    oy = top + int((max_h - h) / 2)
    if framed:
        frame = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, ox - Inches(0.04), oy - Inches(0.04), w + Inches(0.08), h + Inches(0.08))
        frame.fill.solid()
        frame.fill.fore_color.rgb = WHITE
        frame.line.color.rgb = RULE
        frame.line.width = Pt(0.75)
    slide.shapes.add_picture(str(path), ox, oy, width=w, height=h)


def _bullets(slide, left, top, width, height, items: list[tuple[str, str]], font_size: float = 13.5, space_after: float = 12) -> None:
    tb = slide.shapes.add_textbox(left, top, width, height)
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
    for idx, (lead, rest) in enumerate(items):
        p = tf.paragraphs[0] if idx == 0 else tf.add_paragraph()
        p.space_after = Pt(space_after)
        r1 = p.add_run()
        r1.text = f"{lead}  "
        r1.font.name = "Calibri"
        r1.font.size = Pt(font_size)
        r1.font.bold = True
        r1.font.color.rgb = NAVY
        r2 = p.add_run()
        r2.text = rest
        r2.font.name = "Calibri"
        r2.font.size = Pt(font_size)
        r2.font.color.rgb = BODY


def _kpi(slide, left, top, width, label: str, value: str, accent=NAVY) -> None:
    # Editorial unboxed KPI with thin top accent rule only (zero card clutter)
    rule = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, Inches(0.04))
    rule.fill.solid()
    rule.fill.fore_color.rgb = accent
    rule.line.fill.background()

    tb = slide.shapes.add_textbox(left, top + Inches(0.10), width, Inches(0.82))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
    p1 = tf.paragraphs[0]
    r1 = p1.add_run()
    r1.text = label.upper()
    r1.font.name = "Calibri"
    r1.font.size = Pt(9.5)
    r1.font.bold = True
    r1.font.color.rgb = MUTED
    p2 = tf.add_paragraph()
    p2.space_before = Pt(3)
    r2 = p2.add_run()
    r2.text = value
    r2.font.name = "Calibri"
    r2.font.size = Pt(24)
    r2.font.bold = True
    r2.font.color.rgb = INK


def build() -> None:
    src = Presentation(str(SRC_PPTX))
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]

    # --------------------------------------------------------------
    # SLIDE 1 — Copy official cover slide from existing proposal PPT
    # --------------------------------------------------------------
    s1_out = prs.slides.add_slide(blank)
    src_s1 = src.slides[0]
    if src_s1.background.fill.type is not None:
        s1_out.background._element.clear()
        s1_out.background._element.append(deepcopy(src_s1.background._element[0]))
    for shape in src_s1.shapes:
        if shape.shape_type == 13:  # PICTURE
            blob = shape.image.blob
            ext = shape.image.ext
            tmp_img = ROOT / "prototype" / "results" / f"_tmp_cover.{ext}"
            tmp_img.write_bytes(blob)
            s1_out.shapes.add_picture(str(tmp_img), shape.left, shape.top, shape.width, shape.height)
            tmp_img.unlink(missing_ok=True)
        else:
            s1_out.shapes._spTree.append(deepcopy(shape._element))

    # --------------------------------------------------------------
    # SLIDE 2 — Executive Overview (Clean 2-column with Citizen Shield art)
    # --------------------------------------------------------------
    s2 = prs.slides.add_slide(blank)
    _bg(s2)
    _header(s2, "Overview", "SakshyaTrace: Privacy-First Cyber Forensics", 2)

    _bullets(
        s2, Inches(0.65), Inches(1.55), Inches(5.8), Inches(4.5),
        [
            ("Zero-Upload Citizen Check.", "Inspect receipts, PDFs, chats, audio & video directly in the browser (/verify)."),
            ("Investigator Workbench.", "SHA-256 read-only vault, money-trail tracing, and hash-chained officer sign-offs."),
            ("WhatsApp-Resilient 50 Hz ENF.", "Recovers timing & splices from 100/200 Hz mains hum even after metadata is stripped."),
            ("Self-Hosted Speech Redaction.", "faster-whisper flags spoken PIN, OTP & CVV with automatic •••• masking — zero cloud APIs."),
            ("Live Deployment.", "sakshyatrace.vercel.app  ·  Local ENF Studio on port 8765."),
        ],
        font_size=14, space_after=16,
    )
    _fit_picture(s2, ILLUS / "citizen-shield-hero.jpg", Inches(6.85), Inches(1.55), Inches(5.83), Inches(4.9))
    _footer(s2, "Surakshit Bharat Innovation Challenge  ·  All AI outputs tagged DECISION_SUPPORT_ONLY")

    # --------------------------------------------------------------
    # SLIDE 3 — The Problem & Forensic Gap
    # --------------------------------------------------------------
    s3 = prs.slides.add_slide(blank)
    _bg(s3)
    _header(s3, "Problem Statement", "Why Current Digital Evidence Triage Breaks", 3)

    _kpi(s3, Inches(0.65), Inches(1.50), Inches(2.8), "Platform Stripping", "EXIF Gone", CRIMSON)
    _kpi(s3, Inches(3.73), Inches(1.50), Inches(2.8), "Mixed Mule Funds", "Unfair Freezes", NAVY)
    _kpi(s3, Inches(6.80), Inches(1.50), Inches(2.8), "Adversarial PDFs", "Hidden Text", TEAL)
    _kpi(s3, Inches(9.88), Inches(1.50), Inches(2.8), "Cloud Privacy Risk", "Zero-API Goal", NAVY)

    _fit_picture(s3, ILLUS / "workbench-vault-gate.jpg", Inches(0.65), Inches(2.78), Inches(5.6), Inches(3.9))
    _bullets(
        s3, Inches(6.65), Inches(2.88), Inches(6.0), Inches(3.8),
        [
            ("WhatsApp Strips Metadata.", "Re-encoding removes GPS/EXIF tags, defeating naive tamper checks."),
            ("Deceptive Documents.", "Forged PDFs hide white-on-white text, 3 Tr overlays & UPI homographs."),
            ("Commingled Mule Accounts.", "Blanket freezes harm innocent money; officers need proportional hold math."),
            ("Black-Box AI Risk.", "Courts reject unexplainable scores — every alert needs hash + locator + counter-hypothesis."),
        ],
        font_size=13.5, space_after=15,
    )
    _footer(s3, "Designed for Helpline 1930 citizens and Cybercrime Police Station Investigating Officers.")

    # --------------------------------------------------------------
    # SLIDE 4 — Technical Approach (Money Trail + Core Engines)
    # --------------------------------------------------------------
    s4 = prs.slides.add_slide(blank)
    _bg(s4)
    _header(s4, "Technical Approach", "Deterministic Forensics + Self-Hosted AI Support", 4)

    _bullets(
        s4, Inches(0.65), Inches(1.55), Inches(5.85), Inches(4.9),
        [
            ("Multi-Harmonic 50 Hz ENF.", "SNR-weighted fusion across 50/100/150/200 Hz inside India’s 49.82–50.18 Hz band."),
            ("Money Trail Tracer.", "FIFO, Pro-Rata & LIBR rules compute defensible proportional lien ranges."),
            ("Evidence Firewall.", "Neutralizes hidden PDF text, bidi overrides & prompt injections before AI runs."),
            ("Claim Ledger & Other Side.", "Every alert pairs evidence pointers with benign alternative explanations."),
            ("BSA §63(4) Offline Verifier.", "verify_bundle.py validates SHA-256 chains offline with zero cloud dependency."),
        ],
        font_size=13.5, space_after=14,
    )
    _fit_picture(s4, ILLUS / "money-trail-flow.jpg", Inches(6.85), Inches(1.55), Inches(5.83), Inches(4.9))
    _footer(s4, "Stack: Next.js · FastAPI · Python 3.12 · PyMuPDF · NumPy/SciPy · PyTorch (CUDA) · faster-whisper (int8)")

    # --------------------------------------------------------------
    # SLIDE 5 — Feasibility & Live Offline Demo
    # --------------------------------------------------------------
    s5 = prs.slides.add_slide(blank)
    _bg(s5)
    _header(s5, "Feasibility & Viability", "Built, Deployed & Verifiable Offline Today", 5)

    _kpi(s5, Inches(0.65), Inches(1.52), Inches(3.75), "Offline Latency", "410 ms", TEAL)
    _kpi(s5, Inches(4.79), Inches(1.52), Inches(3.75), "Unit & API Tests", "30+ PASS", NAVY)
    _kpi(s5, Inches(8.93), Inches(1.52), Inches(3.75), "Citizen /verify Audit", "0 Exfil", TEAL)

    _bullets(
        s5, Inches(0.65), Inches(2.85), Inches(5.7), Inches(3.8),
        [
            ("Single-Laptop Offline Studio.", "live_enf_dashboard.py (:8765) streams Termux phone + laptop mic side-by-side."),
            ("Hybrid Cloud Deployment.", "Frontend on Vercel; self-hosted Docker container runs Whisper + Tesseract OCR."),
            ("Graceful Degradation.", "If GPU is unavailable, ENF falls back cleanly to classical CPU STFT."),
        ],
        font_size=14, space_after=18,
    )
    _fit_picture(s5, FIGS / "fig5_enf_studio_ui.png", Inches(6.65), Inches(2.75), Inches(6.03), Inches(3.95))
    _footer(s5, "Live demo verified on Dec 22, 2026: blind recovery 15:56:09 IST · r = 0.8888 · RMSE = 2.43 mHz")

    # --------------------------------------------------------------
    # SLIDE 6 — Impact & Benefits
    # --------------------------------------------------------------
    s6 = prs.slides.add_slide(blank)
    _bg(s6)
    _header(s6, "Impact & Benefits", "Faster Triage, Fairer Freezes, Stronger Privacy", 6)

    cols = [
        ("For Citizens (1930)", TEAL, [
            "Zero-upload quick check for receipts, PDFs, chats & clips.",
            "Plain-English summary (“In Simple Words”) with 1-click Copy.",
            "Opt-in Whisper speech scan masks PIN, OTP & CVV (••••).",
            "Downloadable unsigned 1930 Part-A draft worksheet.",
        ]),
        ("For Police Investigators", NAVY, [
            "Cross-checks forged PDFs vs. bank CSVs in under a second.",
            "Recovers timing & cuts even after WhatsApp strips EXIF.",
            "Proportional lien ranges protect innocent account holders.",
            "Append-only SHA-256 chain tracks every officer decision.",
        ]),
        ("For Courts & Governance", INK, [
            "Zero third-party cloud APIs for sensitive victim audio.",
            "Offline verify_bundle.py checks integrity without internet.",
            "Every AI lead carries “The Other Side” counter-hypothesis.",
            "100% India data residency (Mumbai + Hyderabad DR).",
        ]),
    ]
    for i, (heading, col, pts) in enumerate(cols):
        cx = Inches(0.65 + i * 4.14)
        top_rule = s6.shapes.add_shape(MSO_SHAPE.RECTANGLE, cx, Inches(1.62), Inches(3.75), Inches(0.05))
        top_rule.fill.solid()
        top_rule.fill.fore_color.rgb = col
        top_rule.line.fill.background()

        th = s6.shapes.add_textbox(cx, Inches(1.78), Inches(3.75), Inches(0.4))
        rh = th.text_frame.paragraphs[0].add_run()
        rh.text = heading
        rh.font.name = "Calibri"
        rh.font.size = Pt(16)
        rh.font.bold = True
        rh.font.color.rgb = col

        tb = s6.shapes.add_textbox(cx, Inches(2.28), Inches(3.75), Inches(3.9))
        tf = tb.text_frame
        tf.word_wrap = True
        tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
        for j, pt_text in enumerate(pts):
            p = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
            p.space_after = Pt(14)
            r = p.add_run()
            r.text = f"•  {pt_text}"
            r.font.name = "Calibri"
            r.font.size = Pt(13)
            r.font.color.rgb = BODY

    _footer(s6, "Aligned with Bharatiya Sakshya Adhiniyam (BSA) 2023 Sec. 63(4) & BNSS Sec. 94 workflows.")

    # --------------------------------------------------------------
    # SLIDE 7 — Real Indian 50 Hz ENF Collapse & Blind 3-Phone Proof
    # --------------------------------------------------------------
    s7 = prs.slides.add_slide(blank)
    _bg(s7)
    _header(s7, "Prototype Experiments · Field Validation", "Indian 50 Hz ENF Collapse & Blind 3-Phone Proof", 7)

    _kpi(s7, Inches(0.65), Inches(1.42), Inches(2.8), "2-Phone Overlap (3,951 s)", "r = 0.9671", TEAL)
    _kpi(s7, Inches(3.73), Inches(1.42), Inches(2.8), "3rd Phone Blind Match", "r = 0.9970", NAVY)
    _kpi(s7, Inches(6.80), Inches(1.42), Inches(2.8), "Timing Error", "0 to −1 s", NAVY)
    _kpi(s7, Inches(9.88), Inches(1.42), Inches(2.8), "Collapsed Grid Ref", "105.75 min", TEAL)

    _fit_picture(s7, FIGS / "fig2_enf_collapse.png", Inches(0.65), Inches(2.58), Inches(5.88), Inches(4.15))
    _fit_picture(s7, FIGS / "fig3_3phone_proof.png", Inches(6.80), Inches(2.58), Inches(5.88), Inches(4.15))
    _footer(s7, "Real Android recordings (Dec 22, 2026) · 100/200 Hz harmonics (18–29 dB SNR) · 49.89–50.18 Hz band.")

    # --------------------------------------------------------------
    # SLIDE 8 — Multi-Cut Splice Detection & WhatsApp Proof
    # --------------------------------------------------------------
    s8 = prs.slides.add_slide(blank)
    _bg(s8)
    _header(s8, "Prototype Experiments · Tamper & Live Proof", "Multi-Cut Splice Proof & WhatsApp Re-Encoded Match", 8)

    _fit_picture(s8, FIGS / "fig4_splice_proof.png", Inches(0.65), Inches(1.48), Inches(7.35), Inches(5.20))
    _bullets(
        s8, Inches(8.30), Inches(1.58), Inches(4.38), Inches(5.0),
        [
            ("2-Cut Staircase Proof.", "Video Project 15.mp4 exposed +152 s and +16 s deletions (168 s removed)."),
            ("WhatsApp 6:18 PM (48 s).", "Metadata stripped — still matched blindly at 15:56:09 IST (r = 0.8888, RMSE = 2.43 mHz)."),
            ("WhatsApp 7:38 PM (133.5 s).", "Matched live Termux phone1 stream at 19:32:23 IST (r = 0.8495, RMSE = 10.30 mHz)."),
            ("Why It Works.", "High-pass mic filters kill 50 Hz, but 100 Hz & 200 Hz harmonics survive compression."),
        ],
        font_size=13, space_after=16,
    )
    _footer(s8, "Zero metadata read during ENF matching · Honest limit: proves grid + time + splices, not street-level GPS.")

    # --------------------------------------------------------------
    # SLIDE 9 — Quantitative Evaluation Table
    # --------------------------------------------------------------
    s9 = prs.slides.add_slide(blank)
    _bg(s9)
    _header(s9, "Prototype Experiments · Evaluation Summary", "AI Models, Deterministic Gates & Self-Hosted Whisper", 9)

    rows = [
        ["Component / Model", "Protocol / Dataset", "Primary Metric", "False-Positive Rate", "Role"],
        ["EnfPresenceNet (RTX 4060)", "Device-disjoint (n=734)", "ROC-AUC 0.9932 · 97.14%", "1.08%", "DECISION_SUPPORT"],
        ["EnfSplice1DCNN (RTX 4060)", "Device-disjoint (n=1,022)", "ROC-AUC 0.9914 · 95.30%", "5.79%", "Ref-free splice lead"],
        ["Hinglish Intent v1 → v2", "5-fold CV (n=240, hard neg.)", "Macro-F1 0.6555 → 0.7791", "35.0% → 2.08%", "94/96 benign clean"],
        ["ENF SNR Sweep (0–30 dB)", "120 s synth (n=10 / cell)", "90–100% insert recall", "0.0% (all SNRs)", "100% no-hum uncertain"],
        ["SakshyaBench-IN v1.0", "Money / Firewall / Claim", "100% exact · 100% recall", "0.0% clean PDF", "All gates PASS"],
        ["faster-whisper (self-hosted)", "MP4 PIN/OTP/CVV (no API)", "5.5 s EN · 18.1 s HI→EN", "Digits masked ••••", "Deleted post-scan"],
        ["Zero-Upload /verify Audit", "scripts/privacy_audit.mjs", "PASS: true · 0 analytics", "0 exfil (core)", "Strict CSP enforced"],
    ]
    tbl_shape = s9.shapes.add_table(len(rows), 5, Inches(0.65), Inches(1.55), Inches(12.03), Inches(4.75))
    tbl = tbl_shape.table
    for i, cw in enumerate([Inches(2.8), Inches(2.55), Inches(2.75), Inches(1.85), Inches(2.08)]):
        tbl.columns[i].width = cw
    for r_idx, row in enumerate(rows):
        for c_idx, val in enumerate(row):
            cell = tbl.cell(r_idx, c_idx)
            cell.text = val
            p = cell.text_frame.paragraphs[0]
            p.alignment = PP_ALIGN.LEFT
            run = p.runs[0]
            run.font.name = "Calibri"
            run.font.size = Pt(11)
            if r_idx == 0:
                cell.fill.solid()
                cell.fill.fore_color.rgb = NAVY
                run.font.bold = True
                run.font.color.rgb = WHITE
            else:
                cell.fill.solid()
                cell.fill.fore_color.rgb = WHITE if r_idx % 2 == 0 else RGBColor(0xF1, 0xF5, 0xF9)
                run.font.bold = (c_idx == 0)
                run.font.color.rgb = INK if c_idx == 0 else BODY

    _footer(s9, "Note: Synthetic benchmarks (SakshyaBench-IN, Hinglish v2, SNR sweep) are prototype evaluations, not court-certified error rates.")

    # --------------------------------------------------------------
    # SLIDE 10 — National-Scale System Architecture (Nano Banana)
    # --------------------------------------------------------------
    s10 = prs.slides.add_slide(blank)
    _bg(s10)
    _header(s10, "Scale Design · India 1930 Projection", "National-Scale Cyber-Forensics Architecture (botec.py)", 10)

    _fit_picture(s10, FIGS / "fig1_architecture.jpg", Inches(0.65), Inches(1.38), Inches(12.03), Inches(4.42))

    _kpi(s10, Inches(0.65), Inches(5.98), Inches(2.8), "Citizen /verify (500k DAU)", "0 B stored", TEAL)
    _kpi(s10, Inches(3.73), Inches(5.98), Inches(2.8), "WORM Vault (7-Yr BSA)", "2.0 PB", NAVY)
    _kpi(s10, Inches(6.80), Inches(5.98), Inches(2.8), "1-Hz ENF Consensus", "14.1 GB RAM", TEAL)
    _kpi(s10, Inches(9.88), Inches(5.98), Inches(2.8), "GPU Forensic Pool", "2–4 GPUs", NAVY)
    _footer(s10, "Companion: docs/design/sakshyatrace-scale-design.md  ·  docs/submission/sakshyatrace_documentation_v3.pdf")

    # --------------------------------------------------------------
    # SLIDE 11 — Research & References
    # --------------------------------------------------------------
    s11 = prs.slides.add_slide(blank)
    _bg(s11)
    _header(s11, "Standards & Citations", "Research, Legal Frameworks & Datasets", 11)

    _bullets(
        s11, Inches(0.65), Inches(1.62), Inches(11.9), Inches(5.0),
        [
            ("Bharatiya Sakshya Adhiniyam (BSA), 2023 · Sec. 63(4).", "Electronic record hash integrity, chain-of-custody logs, and Part-A draft worksheet standard."),
            ("BNSS, 2023 · Sec. 94.", "Lawful production of certified bank statements and NPCI switch logs to verify disputed UTRs."),
            ("NIST SP 800-86 & ISO/IEC 27037.", "Guidelines for digital evidence identification, acquisition, hashing, and preservation."),
            ("SWGDE Digital Audio & ENF Guidance.", "Standard 4-stage Electric Network Frequency extraction, correlation, and interpretation workflow."),
            ("ENF-WHU Dataset (MIT License).", "Public 50 Hz benchmark corpus used alongside our real 3-phone Indian recordings for device-disjoint training."),
            ("Open-Source Core.", "FastAPI · Next.js · PyMuPDF · NumPy/SciPy · PyTorch · faster-whisper (CTranslate2 int8) · Tesseract OCR."),
        ],
        font_size=14, space_after=16,
    )
    _footer(s11, "Repository: github.com/aman67032/sakshyatrace  ·  Live: sakshyatrace.vercel.app")

    prs.save(str(OUT_PPTX))
    print(f"Saved {OUT_PPTX.name}: {len(prs.slides)} slides, {OUT_PPTX.stat().st_size:,} bytes")


if __name__ == "__main__":
    build()
