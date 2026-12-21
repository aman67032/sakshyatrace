"""Populate official Surakshit Bharat PPTX template (unslopped UI/prose) and export 7-slide PDF."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import List, Tuple

import comtypes
import comtypes.client
from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parent
TEMPLATE_PPTX = ROOT / "Surakshit Bharat Innovation Challenge PPT Template.pptx"
OUT_PPTX = ROOT / "Surakshit_Bharat_SakshyaTrace_Proposal.pptx"
OUT_PDF = ROOT / "Surakshit_Bharat_SakshyaTrace_Proposal.pdf"

REPORT_PATH = ROOT / "prototype" / "results" / "benchmark_report.json"
ASSETS_DIR = ROOT / "prototype" / "assets"

LIVE_SITE_URL = "https://sakshyatrace.vercel.app"
DEMO_VIDEO_URL = "https://drive.google.com/file/d/1j4mNQrOz_Jn9kHRh4fOXD7Bw8ZQzO5Xs/view?usp=sharing"

NAVY = RGBColor(0x1F, 0x49, 0x7D)
INK = RGBColor(0x0F, 0x17, 0x2A)
SLATE = RGBColor(0x33, 0x41, 0x55)
MUTED = RGBColor(0x47, 0x55, 0x69)
TEAL = RGBColor(0x0E, 0x74, 0x90)
AMBER = RGBColor(0xB4, 0x53, 0x09)
BG_CARD = RGBColor(0xFF, 0xFF, 0xFF)
BG_SUBTLE = RGBColor(0xF8, 0xFA, 0xFC)
BORDER_CLR = RGBColor(0xCB, 0xD5, 0xE1)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
SOFT_BLUE = RGBColor(0xEF, 0xF6, 0xFF)
SOFT_AMBER = RGBColor(0xFF, 0xFB, 0xEB)

FONT_BODY = "Calibri"


def _remove_shape(shape) -> None:
    el = shape._element
    el.getparent().remove(el)


def _delete_slide(prs: Presentation, slide_index_0based: int) -> None:
    sldIdLst = prs.slides._sldIdLst
    sldId = list(sldIdLst)[slide_index_0based]
    rId = sldId.rId
    prs.part.drop_rel(rId)
    sldIdLst.remove(sldId)


def _strip_shadow(shape) -> None:
    shape.shadow.inherit = False
    spPr = shape._element.spPr
    effectLst = spPr.find(qn("a:effectLst"))
    if effectLst is not None:
        spPr.remove(effectLst)


def _add_card(
    slide,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    bullets: List[Tuple[str, str]],
    title_color: RGBColor = NAVY,
    fill_color: RGBColor = BG_CARD,
    title_pt: float = 13.0,
    body_pt: float = 11.0,
) -> None:
    card = slide.shapes.add_shape(
        MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h)
    )
    card.adjustments[0] = 0.025
    card.fill.solid()
    card.fill.fore_color.rgb = fill_color
    card.line.color.rgb = BORDER_CLR
    card.line.width = Pt(0.9)
    _strip_shadow(card)

    tb = slide.shapes.add_textbox(
        Inches(x + 0.14), Inches(y + 0.09), Inches(w - 0.28), Inches(h - 0.18)
    )
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = MSO_ANCHOR.TOP
    tf.margin_left = Inches(0.04)
    tf.margin_right = Inches(0.04)
    tf.margin_top = Inches(0.02)
    tf.margin_bottom = Inches(0.02)

    p0 = tf.paragraphs[0]
    p0.space_after = Pt(4)
    r0 = p0.add_run()
    r0.text = title
    r0.font.name = FONT_BODY
    r0.font.size = Pt(title_pt)
    r0.font.bold = True
    r0.font.color.rgb = title_color

    for lead, body in bullets:
        p = tf.add_paragraph()
        p.space_before = Pt(2)
        p.space_after = Pt(3)
        p.line_spacing = 1.12
        if lead:
            rl = p.add_run()
            rl.text = f"• {lead}: "
            rl.font.name = FONT_BODY
            rl.font.size = Pt(body_pt)
            rl.font.bold = True
            rl.font.color.rgb = INK
            rb = p.add_run()
            rb.text = body
        else:
            rb = p.add_run()
            rb.text = f"• {body}"
        rb.font.name = FONT_BODY
        rb.font.size = Pt(body_pt)
        rb.font.bold = False
        rb.font.color.rgb = SLATE


def _add_picture_fit(slide, img_path: Path, x: float, y: float, max_w: float, max_h: float) -> None:
    with Image.open(img_path) as im:
        iw, ih = im.size
    aspect = iw / ih
    w = max_w
    h = w / aspect
    if h > max_h:
        h = max_h
        w = h * aspect
    dx = x + (max_w - w) / 2.0
    dy = y + (max_h - h) / 2.0
    slide.shapes.add_picture(str(img_path), Inches(dx), Inches(dy), Inches(w), Inches(h))


def _set_title_text(slide, text: str, size_pt: float = 25.0) -> None:
    for shp in slide.shapes:
        if shp.name == "Title 1" and shp.has_text_frame:
            tf = shp.text_frame
            p = tf.paragraphs[0]
            p.text = text
            p.alignment = PP_ALIGN.CENTER
            for run in p.runs:
                run.font.name = "Times New Roman"
                run.font.size = Pt(size_pt)
                run.font.bold = True
            break


def _remove_prompt_textbox(slide, target_name: str = "TextBox 8") -> None:
    for shp in list(slide.shapes):
        if shp.name == target_name:
            _remove_shape(shp)


def _add_links_bar(
    slide,
    x: float,
    y: float,
    w: float,
    h: float,
    font_pt: float = 11.0,
    compact: bool = False,
) -> None:
    bar = slide.shapes.add_shape(
        MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h)
    )
    bar.adjustments[0] = 0.08
    bar.fill.solid()
    bar.fill.fore_color.rgb = SOFT_BLUE
    bar.line.color.rgb = NAVY
    bar.line.width = Pt(0.9)
    _strip_shadow(bar)

    tf = bar.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.margin_left = Inches(0.12)
    tf.margin_right = Inches(0.12)
    tf.margin_top = Inches(0.03)
    tf.margin_bottom = Inches(0.03)

    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER

    r_l1 = p.add_run()
    r_l1.text = "Live Web App: " if compact else "Live Deployed Prototype: "
    r_l1.font.name = FONT_BODY
    r_l1.font.size = Pt(font_pt)
    r_l1.font.bold = True
    r_l1.font.color.rgb = INK

    r_u1 = p.add_run()
    r_u1.text = LIVE_SITE_URL
    r_u1.hyperlink.address = LIVE_SITE_URL
    r_u1.font.name = FONT_BODY
    r_u1.font.size = Pt(font_pt)
    r_u1.font.bold = True
    r_u1.font.underline = True
    r_u1.font.color.rgb = NAVY

    r_sep = p.add_run()
    r_sep.text = "   |   "
    r_sep.font.name = FONT_BODY
    r_sep.font.size = Pt(font_pt)
    r_sep.font.color.rgb = MUTED

    r_l2 = p.add_run()
    r_l2.text = "61s Demo Video: " if compact else "61s 3D Walkthrough Video: "
    r_l2.font.name = FONT_BODY
    r_l2.font.size = Pt(font_pt)
    r_l2.font.bold = True
    r_l2.font.color.rgb = INK

    r_u2 = p.add_run()
    r_u2.text = "Watch on Google Drive" if compact else "Watch on Google Drive (1080p 3D)"
    r_u2.hyperlink.address = DEMO_VIDEO_URL
    r_u2.font.name = FONT_BODY
    r_u2.font.size = Pt(font_pt)
    r_u2.font.bold = True
    r_u2.font.underline = True
    r_u2.font.color.rgb = TEAL


def build_presentation() -> Path:
    report = json.loads(REPORT_PATH.read_text(encoding="utf-8"))
    prs = Presentation(str(TEMPLATE_PPTX))

    # --- Slide 1: Keep official event cover untouched ---

    # --- Slide 2: Team Details (balanced 2-column table) ---
    s2 = prs.slides[1]
    _remove_prompt_textbox(s2, "TextBox 2")

    team_rows = [
        ("Registration Field", "Registered Team Details"),
        ("Team Name (Registered on portal)", "[Enter Registered Team Name]"),
        ("Name of the Institution", "[Enter Institution Name]"),
        ("Name of the University", "[Enter University Name]"),
        ("Team Leader Name", "[Enter Team Leader Full Name]"),
        ("Other Team Member Names (5–6 total, incl. ≥ 1 woman)", "[Member 2, Member 3, Member 4, Member 5, Member 6]"),
    ]
    t2_shape = s2.shapes.add_table(len(team_rows), 2, Inches(0.55), Inches(1.48), Inches(12.23), Inches(3.84))
    t2 = t2_shape.table
    t2.columns[0].width = Inches(4.85)
    t2.columns[1].width = Inches(7.38)
    for r_idx, (c1, c2) in enumerate(team_rows):
        for c_idx, txt in enumerate((c1, c2)):
            cell = t2.cell(r_idx, c_idx)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            cell.margin_left = Inches(0.16)
            cell.margin_right = Inches(0.16)
            cell.fill.solid()
            if r_idx == 0:
                cell.fill.fore_color.rgb = NAVY
            elif r_idx % 2 == 1:
                cell.fill.fore_color.rgb = WHITE
            else:
                cell.fill.fore_color.rgb = BG_SUBTLE
            p = cell.text_frame.paragraphs[0]
            run = p.add_run()
            run.text = txt
            run.font.name = FONT_BODY
            if r_idx == 0:
                run.font.size = Pt(12.5)
                run.font.bold = True
                run.font.color.rgb = WHITE
            else:
                run.font.size = Pt(13.0)
                run.font.bold = (c_idx == 0)
                run.font.color.rgb = INK if c_idx == 0 else SLATE

    _add_links_bar(s2, x=0.55, y=5.46, w=12.23, h=0.54, font_pt=11.5)

    banner2 = s2.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.55), Inches(6.14), Inches(12.23), Inches(0.52))
    banner2.adjustments[0] = 0.08
    banner2.fill.solid()
    banner2.fill.fore_color.rgb = SOFT_AMBER
    banner2.line.color.rgb = AMBER
    banner2.line.width = Pt(0.8)
    _strip_shadow(banner2)
    tf2 = banner2.text_frame
    tf2.vertical_anchor = MSO_ANCHOR.MIDDLE
    p2 = tf2.paragraphs[0]
    p2.alignment = PP_ALIGN.CENTER
    r2 = p2.add_run()
    r2.text = "Submission check: replace the bracketed placeholders above with your exact Google Form details before exporting to PDF."
    r2.font.name = FONT_BODY
    r2.font.size = Pt(11.5)
    r2.font.bold = True
    r2.font.color.rgb = AMBER

    # Dev Forge shortlist stamp on Slide 2
    forge_banner = s2.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.55), Inches(6.78), Inches(12.23), Inches(0.48))
    forge_banner.adjustments[0] = 0.08
    forge_banner.fill.solid()
    forge_banner.fill.fore_color.rgb = RGBColor(0x1E, 0x29, 0x3B)
    forge_banner.line.color.rgb = TEAL
    forge_banner.line.width = Pt(1.2)
    _strip_shadow(forge_banner)
    tf_f = forge_banner.text_frame
    tf_f.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf_f.margin_left = Inches(0.1)
    tf_f.margin_right = Inches(0.1)
    pf = tf_f.paragraphs[0]
    pf.alignment = PP_ALIGN.CENTER
    r_f1 = pf.add_run()
    r_f1.text = "Dev Forge (Shortlisted — S.No. 29)  |  Leader: [Enter Leader Full Name]"
    r_f1.font.name = FONT_BODY
    r_f1.font.size = Pt(12.5)
    r_f1.font.bold = True
    r_f1.font.color.rgb = TEAL

    # --- Slide 3: IDEA TITLE ---
    s3 = prs.slides[2]
    _set_title_text(s3, "SakshyaTrace: Verifiable Timeline, Tamper & ENF Triage", size_pt=25.0)
    _remove_prompt_textbox(s3)

    _add_card(
        s3,
        x=0.45,
        y=1.36,
        w=5.88,
        h=1.64,
        title="Who it helps and the problem",
        bullets=[
            ("Intended user", "Cybercrime Police Station Investigating Officers and Evidence Analysts."),
            ("Bottleneck", "Bank CSVs (UTC), telecom CDRs, Hinglish chats, forged UPI PDFs, and stripped audio arrive in separate formats; manual review misses edits and clock skew."),
        ],
        title_color=NAVY,
        title_pt=13.0,
        body_pt=10.8,
    )
    _add_card(
        s3,
        x=0.45,
        y=3.12,
        w=5.88,
        h=1.94,
        title="What goes in, what comes out, what you verify",
        bullets=[
            ("Input", "Read-only SHA-256 hashed copies of CSV, TXT, PDF, image, and WAV files."),
            ("AI & DSP output", "Aligned IST timeline plus contradiction, gap, PDF tamper, and 50/100/150 Hz ENF timestamp/splice flags with uncertainty labels."),
            ("Human review", "Split-pane inspector links every flag to its exact row, line, PDF object, or audio second with one-click confirm, false-alarm, or inconclusive logging."),
        ],
        title_color=TEAL,
        title_pt=13.0,
        body_pt=10.6,
    )
    _add_card(
        s3,
        x=0.45,
        y=5.18,
        w=5.88,
        h=1.60,
        title="What makes this approach distinct",
        bullets=[
            ("Mandatory source links", "Findings without a vault SHA-256 hash and exact source locator are rejected by schema validation."),
            ("ENF + benign controls", "Recovers stripped recording times from mains hum while separating harmless WhatsApp re-compression from real PDF edits (BSA 2023 Sec. 63)."),
        ],
        title_color=NAVY,
        title_pt=13.0,
        body_pt=10.6,
    )
    _add_picture_fit(s3, ASSETS_DIR / "workbench_mockup.png", x=6.48, y=1.40, max_w=6.42, max_h=5.36)

    # --- Slide 4: TECHNICAL APPROACH ---
    s4 = prs.slides[3]
    _remove_prompt_textbox(s4)
    _add_picture_fit(s4, ASSETS_DIR / "arch_pipeline.png", x=0.45, y=1.34, max_w=12.43, max_h=2.98)

    _add_card(
        s4,
        x=0.45,
        y=4.44,
        w=4.02,
        h=2.34,
        title="Offline software stack",
        bullets=[
            ("Backend & store", "Python 3.11, FastAPI, Pydantic v2, SQLite, and DuckDB."),
            ("Forensics & ENF", "SHA-256 vault, PyMuPDF font/ModDate checks, Pillow EXIF, NumPy/SciPy multi-harmonic STFT."),
            ("Local OCR & UI", "Self-hosted Tesseract LSTM OCR + Indian UTR/INR/slang rules; Next.js 3-pane workbench."),
        ],
        title_color=NAVY,
        fill_color=BG_SUBTLE,
        title_pt=12.8,
        body_pt=10.4,
    )
    _add_card(
        s4,
        x=4.65,
        y=4.44,
        w=4.02,
        h=2.34,
        title="Evidence links & uncertainty",
        bullets=[
            ("Provenance rule", "Every finding stores file_id, SHA-256, locator, and raw excerpt."),
            ("Uncertainty labels", "Blank CDR TZ flags ambiguous UTC/IST; WA EXIF=0 flags benign re-encode; noisy audio marks low-SNR inconclusive."),
            ("Audit trail", "Append-only hash-chained SQLite review log."),
        ],
        title_color=TEAL,
        fill_color=BG_SUBTLE,
        title_pt=12.8,
        body_pt=10.3,
    )
    _add_card(
        s4,
        x=8.85,
        y=4.44,
        w=4.03,
        h=2.34,
        title="Real ENF + zero-PII test data",
        bullets=[
            ("Real public audio (MIT)", "ghua-ac/ENF-WHU-Dataset: real 8 kHz indoor audio (H1/003.wav), 400 Hz mains log (003_ref.wav), and no-ENF control (H0/01.wav)."),
            ("Zero-PII Case-SYN-001", "Bank UTC CSV, CDR (1 blank TZ), Hinglish chat (6h gap + '2 peti' slang FN), Canva PDF, WA image."),
        ],
        title_color=NAVY,
        fill_color=BG_SUBTLE,
        title_pt=12.8,
        body_pt=10.2,
    )

    # --- Slide 5: FEASIBILITY AND VIABILITY (2 balanced left cards + right table) ---
    s5 = prs.slides[4]
    _remove_prompt_textbox(s5)

    _add_card(
        s5,
        x=0.45,
        y=1.38,
        w=4.55,
        h=2.28,
        title="36-hour finale live demo",
        bullets=[
            ("Single-laptop offline run", "Ingest the 8-file bundle into the SHA-256 vault, build the aligned IST timeline, surface 6 alerts and 2 controls, and export the signed JSON dossier."),
            ("Current readiness", "Deployed live on Vercel + Neon Postgres, and offline FastAPI + ENF-WHU + pytest suite (10/10 passing) run in 410 ms."),
        ],
        title_color=NAVY,
        title_pt=13.0,
        body_pt=10.3,
    )
    _add_links_bar(s5, x=0.45, y=3.76, w=4.55, h=0.52, font_pt=9.3, compact=True)
    _add_card(
        s5,
        x=0.45,
        y=4.40,
        w=4.55,
        h=2.36,
        title="5–6 member finale work split",
        bullets=[
            ("Backend & ENF DSP (2)", "Audio harmonic tracking, multi-source parser adapters, and audit export."),
            ("OCR & Doc Forensics (1)", "Tesseract LSTM OCR, PDF FlateDecode/object tree, and invoice math checks."),
            ("Workbench & QA (2–3)", "Next.js inspector polish, failure-case testing, and jury pitch."),
        ],
        title_color=TEAL,
        title_pt=13.0,
        body_pt=10.5,
    )

    rows_data = [
        ("Obstacle or Risk", "How We Address It"),
        (
            "Data access and PII rules",
            "ENF is already tested on real public MIT data (ENF-WHU-Dataset). Bank, CDR, and WhatsApp files remain zero-PII synthetic per guidelines, processed on SHA-256 copies.",
        ),
        (
            "Grid-India 1s reference data",
            "Public portals only publish 15-min blocks. Real police or CFSL deployment uses an NLDC feed or a ₹2,000 Raspberry Pi 50 Hz logger; our prototype is proven on 400 Hz WHU mains.",
        ),
        (
            "Hinglish slang and outdoor noise",
            "Deterministic Indian UTR/INR regex handles IDs and amounts; real H0/01.wav outdoor audio (SNR < 6.5 dB) is marked inconclusive; coded slang is logged as a known limit for manual review.",
        ),
        (
            "Venue Wi-Fi, GPU, and false alarms",
            "Everything runs locally on a CPU laptop (410 ms engine run, zero external APIs). WhatsApp EXIF stripping routes to a benign warning instead of a tamper alert.",
        ),
    ]
    tbl_shape = s5.shapes.add_table(len(rows_data), 2, Inches(5.18), Inches(1.38), Inches(7.70), Inches(5.38))
    tbl = tbl_shape.table
    tbl.columns[0].width = Inches(2.35)
    tbl.columns[1].width = Inches(5.35)

    for r_idx, (col1, col2) in enumerate(rows_data):
        for c_idx, txt in enumerate((col1, col2)):
            cell = tbl.cell(r_idx, c_idx)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            cell.margin_left = Inches(0.12)
            cell.margin_right = Inches(0.12)
            cell.fill.solid()
            if r_idx == 0:
                cell.fill.fore_color.rgb = NAVY
            elif r_idx % 2 == 1:
                cell.fill.fore_color.rgb = WHITE
            else:
                cell.fill.fore_color.rgb = BG_SUBTLE
            p = cell.text_frame.paragraphs[0]
            p.line_spacing = 1.12
            run = p.add_run()
            run.text = txt
            run.font.name = FONT_BODY
            if r_idx == 0:
                run.font.size = Pt(12.0)
                run.font.bold = True
                run.font.color.rgb = WHITE
            else:
                run.font.size = Pt(10.6)
                run.font.bold = (c_idx == 0)
                run.font.color.rgb = INK if c_idx == 0 else SLATE

    # --- Slide 6: IMPACT AND BENEFITS ---
    s6 = prs.slides[5]
    _remove_prompt_textbox(s6)

    _add_card(
        s6,
        x=0.45,
        y=1.38,
        w=5.82,
        h=2.52,
        title="Who benefits and practical gains",
        bullets=[
            ("Primary users", "Cybercrime Police Station IOs, BPR&D/CDTI trainees, EOW analysts, and court reviewers."),
            ("Faster initial triage", "Aligns bank, CDR, chat, PDF, and audio timestamps in one view to speed urgent fraud-freeze and charge-sheet checks."),
            ("Zero external upload", "Citizen evidence stays offline on police hardware; hash-chained audit trails reduce false-alarm rework."),
        ],
        title_color=NAVY,
        title_pt=13.0,
        body_pt=10.7,
    )
    _add_card(
        s6,
        x=0.45,
        y=4.04,
        w=5.82,
        h=2.74,
        title="Measured prototype results vs. field targets",
        bullets=[
            (
                "Measured (ENF-WHU + Case-SYN-001)",
                f"{report['source_linkage_coverage_pct']:.0f}% source-linked ({report['findings_count']} findings); "
                f"Precision {report['precision']*100:.0f}% ({report['tp']} TP, {report['fp']} FP); Recall {report['recall']*100:.1f}% "
                f"(1 slang FN); {report['runtime_ms']:.0f} ms CPU.",
            ),
            (
                "Measured real ENF audio",
                f"H1/003.wav ({report['enf_harmonic_hz']} Hz harmonic) matched H1_ref at r={report['enf_correlation_r']:.4f} "
                f"(err {report['enf_timestamp_error_sec']:.0f}s), cut at {report['enf_detected_splice_sec']:.1f}s; "
                f"H0/01.wav SNR {report['enf_h0_snr_db']:.1f} dB marked inconclusive.",
            ),
            ("Field target (to test with IOs)", "Measure verification time per lead compared to manual spreadsheet and chat cross-checks during CDTI trials."),
        ],
        title_color=TEAL,
        title_pt=13.0,
        body_pt=10.3,
    )
    _add_picture_fit(s6, ASSETS_DIR / "benchmark_chart.png", x=6.42, y=1.38, max_w=6.46, max_h=5.38)

    # --- Slide 7: RESEARCH AND REFERENCES ---
    s7 = prs.slides[6]
    _remove_prompt_textbox(s7)

    _add_card(
        s7,
        x=0.45,
        y=1.38,
        w=6.05,
        h=4.08,
        title="Legal, forensic, and ENF standards",
        bullets=[
            ("Bharatiya Sakshya Adhiniyam (BSA), 2023 (Sec. 63)", "Electronic record hash integrity and verifiable chain-of-custody documentation."),
            ("NIST SP 800-86 & ISO/IEC 27037", "Non-destructive processing on read-only copies and traceable source-to-finding links."),
            ("ENF audio forensics (Grigoras, 2005 / 2007)", "50 Hz Electric Network Frequency grid matching and splice discontinuity checks for unlabelled recordings."),
            ("Grid-India (NLDC) & I4C / NCRP", "All-India 50 Hz synchronized grid context and cyber-financial fraud triage workflows."),
            ("Prior forensic tools", "Autopsy / Sleuth Kit and Plaso (log2timeline) timeline concepts, adapted for Hinglish cyber-fraud and human review."),
        ],
        title_color=NAVY,
        fill_color=BG_SUBTLE,
        title_pt=12.5,
        body_pt=10.2,
    )
    _add_card(
        s7,
        x=6.72,
        y=1.38,
        w=6.16,
        h=4.08,
        title="Public datasets, models, and libraries used",
        bullets=[
            ("Real audio & grid dataset (MIT)", "ghua-ac/ENF-WHU-Dataset (Hua et al., IEEE TIFS 2021): real 8 kHz H1/003.wav, 400 Hz mains H1_ref/003_ref.wav, and H0/01.wav."),
            ("Self-hosted ML OCR & Hinglish parser", "Tesseract.js LSTM WASM OCR (same-origin offline) + deterministic Indian UTR/INR/slang rules."),
            ("Backend & signal DSP", "Python 3.11, FastAPI, Pydantic v2, SQLite, NumPy, SciPy (multi-harmonic STFT), pytest (10/10 passing)."),
            ("Document & image checks", "PyMuPDF (fitz) PDF metadata/font inspection, ReportLab, Pillow EXIF and WhatsApp re-encode heuristics."),
            ("Cloud & frontend stack", "Next.js 15, React, Tailwind CSS, Three.js, StageShow, Neon Postgres serverless audit chain; zero-PII Case-SYN-001."),
        ],
        title_color=TEAL,
        fill_color=BG_SUBTLE,
        title_pt=12.5,
        body_pt=10.0,
    )

    _add_links_bar(s7, x=0.45, y=5.56, w=12.43, h=0.42, font_pt=11.0)

    disc = s7.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.45), Inches(6.08), Inches(12.43), Inches(0.68))
    disc.adjustments[0] = 0.06
    disc.fill.solid()
    disc.fill.fore_color.rgb = SOFT_BLUE
    disc.line.color.rgb = BORDER_CLR
    disc.line.width = Pt(0.9)
    _strip_shadow(disc)
    tfd = disc.text_frame
    tfd.word_wrap = True
    tfd.vertical_anchor = MSO_ANCHOR.MIDDLE
    pd = tfd.paragraphs[0]
    pd.alignment = PP_ALIGN.CENTER
    rd1 = pd.add_run()
    rd1.text = "Data and evidence labelling: "
    rd1.font.name = FONT_BODY
    rd1.font.size = Pt(10.8)
    rd1.font.bold = True
    rd1.font.color.rgb = NAVY
    rd2 = pd.add_run()
    rd2.text = (
        "Audio and grid tests use real public data (ENF-WHU-Dataset, MIT). Bank, CDR, and chat files are zero-PII synthetic sample data (Case-SYN-001). "
        "Slide 3 shows a UI mock-up; Slide 6 reports measured offline test results (benchmark.py, 10/10 pytest passing across engine and API)."
    )
    rd2.font.name = FONT_BODY
    rd2.font.size = Pt(10.5)
    rd2.font.color.rgb = INK

    # Delete Slide 8 (IMPORTANT INSTRUCTIONS) cleanly so exactly 7 slides remain
    _delete_slide(prs, 7)

    prs.save(str(OUT_PPTX))
    return OUT_PPTX


def export_pdf_via_powerpoint(pptx_path: Path, pdf_path: Path) -> None:
    comtypes.CoInitialize()
    app = None
    pres = None
    try:
        app = comtypes.client.CreateObject("PowerPoint.Application")
        app.Visible = 1
        pres = app.Presentations.Open(os.path.abspath(str(pptx_path)), WithWindow=False)
        pres.SaveAs(os.path.abspath(str(pdf_path)), 32)
    finally:
        if pres is not None:
            try:
                pres.Close()
            except Exception:
                pass
        if app is not None:
            try:
                app.Quit()
            except Exception:
                pass
        comtypes.CoUninitialize()


if __name__ == "__main__":
    out_pptx = build_presentation()
    print(f"Saved PPTX: {out_pptx}")
    export_pdf_via_powerpoint(out_pptx, OUT_PDF)
    print(f"Exported PDF: {OUT_PDF}")
