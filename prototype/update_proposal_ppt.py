"""Append 4 crisp experimental-results slides to Surakshit_Bharat_SakshyaTrace_Proposal.pptx.

Slides inserted right before the final RESEARCH AND REFERENCES slide:
  - Slide 7: Real Indian 50 Hz ENF Field Validation (3-Phone Proof & Collapse Chart)
  - Slide 8: Multi-Cut Splice Detection & WhatsApp Metadata-Stripped Proof
  - Slide 9: Prototype Experiment Metrics (GPU AI, Hinglish v2, Whisper & SakshyaBench-IN)
  - Slide 10: National-Scale System Architecture (India 1930 + botec.py sizing)
"""
from __future__ import annotations

from pathlib import Path
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parents[1]
PPTX_PATH = ROOT / "Surakshit_Bharat_SakshyaTrace_Proposal.pptx"
RESULTS = ROOT / "prototype" / "results"
ARCH_IMG = ROOT / "docs" / "design" / "sakshyatrace-architecture.jpg"

# Forensic Docket palette (consistent with SakshyaTrace UI)
BG = RGBColor(0xE9, 0xED, 0xF2)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
NAVY = RGBColor(0x1A, 0x3E, 0x6F)
INK = RGBColor(0x0F, 0x17, 0x2A)
SLATE = RGBColor(0x33, 0x41, 0x55)
MUTED = RGBColor(0x47, 0x55, 0x69)
LINE = RGBColor(0xCB, 0xD5, 0xE1)
TEAL = RGBColor(0x0E, 0x6B, 0x7E)
RED = RGBColor(0x99, 0x1B, 0x1B)


def _set_bg(slide, color=BG) -> None:
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = color


def _add_header(slide, kicker: str, title: str) -> None:
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(13.33), Inches(0.10))
    bar.fill.solid()
    bar.fill.fore_color.rgb = NAVY
    bar.line.fill.background()

    tk = slide.shapes.add_textbox(Inches(0.55), Inches(0.24), Inches(12.2), Inches(0.28))
    tfk = tk.text_frame
    tfk.margin_left = tfk.margin_top = tfk.margin_right = tfk.margin_bottom = 0
    pk = tfk.paragraphs[0]
    rk = pk.add_run()
    rk.text = kicker.upper()
    rk.font.size = Pt(10)
    rk.font.bold = True
    rk.font.color.rgb = NAVY

    tt = slide.shapes.add_textbox(Inches(0.55), Inches(0.48), Inches(12.2), Inches(0.52))
    tft = tt.text_frame
    tft.margin_left = tft.margin_top = tft.margin_right = tft.margin_bottom = 0
    pt = tft.paragraphs[0]
    rt = pt.add_run()
    rt.text = title
    rt.font.size = Pt(24)
    rt.font.bold = True
    rt.font.color.rgb = INK


def _add_footer(slide, text: str) -> None:
    tb = slide.shapes.add_textbox(Inches(0.55), Inches(7.08), Inches(12.2), Inches(0.28))
    tf = tb.text_frame
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
    p = tf.paragraphs[0]
    r = p.add_run()
    r.text = text
    r.font.size = Pt(9.5)
    r.font.color.rgb = MUTED


def _add_card(slide, left, top, width, height) -> None:
    rect = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    rect.adjustments[0] = 0.03
    rect.fill.solid()
    rect.fill.fore_color.rgb = WHITE
    rect.line.color.rgb = LINE
    rect.line.width = Pt(1)


def _add_metric_pill(slide, left, top, width, label: str, value: str, color=NAVY) -> None:
    _add_card(slide, left, top, width, Inches(0.95))
    tb = slide.shapes.add_textbox(left + Inches(0.14), top + Inches(0.12), width - Inches(0.28), Inches(0.75))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
    p1 = tf.paragraphs[0]
    r1 = p1.add_run()
    r1.text = label.upper()
    r1.font.size = Pt(9)
    r1.font.bold = True
    r1.font.color.rgb = MUTED
    p2 = tf.add_paragraph()
    p2.space_before = Pt(4)
    r2 = p2.add_run()
    r2.text = value
    r2.font.size = Pt(20)
    r2.font.bold = True
    r2.font.color.rgb = color


def _fit_image(slide, img_path: Path, left, top, max_w, max_h) -> None:
    if not img_path.exists():
        return
    from PIL import Image

    with Image.open(img_path) as im:
        iw, ih = im.size
    ratio = min(max_w / iw, max_h / ih)
    w = int(iw * ratio)
    h = int(ih * ratio)
    ox = left + int((max_w - w) / 2)
    oy = top + int((max_h - h) / 2)
    slide.shapes.add_picture(str(img_path), ox, oy, width=w, height=h)


def _move_slide(prs: Presentation, old_index: int, new_index: int) -> None:
    xml_slides = prs.slides._sldIdLst
    slides_list = list(xml_slides)
    el = slides_list[old_index]
    xml_slides.remove(el)
    xml_slides.insert(new_index, el)


def main() -> None:
    prs = Presentation(str(PPTX_PATH))
    blank = prs.slide_layouts[6] if len(prs.slide_layouts) > 6 else prs.slide_layouts[0]

    # Guard against re-running twice (skip if already has our experimental slides)
    existing_titles = " ".join(
        sh.text.strip()
        for s in prs.slides
        for sh in s.shapes
        if sh.has_text_frame and sh.text.strip()
    )
    if "PROTOTYPE EXPERIMENTS" in existing_titles:
        print("Experimental slides already present; skipping duplicate insertion.")
        return

    orig_count = len(prs.slides)
    refs_index = orig_count - 1  # Keep RESEARCH AND REFERENCES as the very last slide

    # ------------------------------------------------------------------
    # Slide A: Indian 50 Hz ENF Reference Collapse & 3-Phone Proof
    # ------------------------------------------------------------------
    s1 = prs.slides.add_slide(blank)
    _set_bg(s1)
    _add_header(s1, "Prototype Experiments · Field Validation", "Indian 50 Hz ENF Collapse & Blind 3-Phone Proof")

    _add_metric_pill(s1, Inches(0.55), Inches(1.12), Inches(2.90), "2-Phone Overlap (3,951 s)", "r = 0.9671", TEAL)
    _add_metric_pill(s1, Inches(3.65), Inches(1.12), Inches(2.90), "3rd Phone Blind Match", "r = 0.9970", NAVY)
    _add_metric_pill(s1, Inches(6.75), Inches(1.12), Inches(2.90), "Timing Recovery Error", "0 to -1 sec", NAVY)
    _add_metric_pill(s1, Inches(9.85), Inches(1.12), Inches(2.93), "Collapsed Grid Ref", "105.75 min", TEAL)

    _add_card(s1, Inches(0.55), Inches(2.26), Inches(6.0), Inches(4.55))
    _fit_image(s1, RESULTS / "india_enf_collapse_chart.png", Inches(0.70), Inches(2.40), Inches(5.70), Inches(4.0))
    tb = s1.shapes.add_textbox(Inches(0.75), Inches(6.42), Inches(5.60), Inches(0.30))
    tb.text_frame.paragraphs[0].text = "Phone 1 (29.0 dB) + Phone 2 (22.7 dB) fused via 100/200 Hz harmonics."
    tb.text_frame.paragraphs[0].font.size = Pt(10)
    tb.text_frame.paragraphs[0].font.color.rgb = SLATE

    _add_card(s1, Inches(6.78), Inches(2.26), Inches(6.0), Inches(4.55))
    _fit_image(s1, RESULTS / "india_3phone_jury_proof.png", Inches(6.93), Inches(2.40), Inches(5.70), Inches(4.0))
    tb2 = s1.shapes.add_textbox(Inches(6.98), Inches(6.42), Inches(5.60), Inches(0.30))
    tb2.text_frame.paragraphs[0].text = "Blind 3rd-phone clips matched with zero metadata (49.89–50.18 Hz band)."
    tb2.text_frame.paragraphs[0].font.size = Pt(10)
    tb2.text_frame.paragraphs[0].font.color.rgb = SLATE

    _add_footer(s1, "Source: prototype/results/india_enf_collapse_report.json · Real Android recordings (Dec 22, 2026) · Grid proves zone + time, not GPS.")

    # ------------------------------------------------------------------
    # Slide B: Multi-Cut Splice Detection & WhatsApp Metadata-Stripped Proof
    # ------------------------------------------------------------------
    s2 = prs.slides.add_slide(blank)
    _set_bg(s2)
    _add_header(s2, "Prototype Experiments · Tamper & Live Proof", "Multi-Cut Splice Proof & WhatsApp Re-Encoded Match")

    _add_card(s2, Inches(0.55), Inches(1.18), Inches(7.70), Inches(5.58))
    _fit_image(s2, RESULTS / "video_project_15_splice_proof.png", Inches(0.72), Inches(1.36), Inches(7.36), Inches(5.18))

    _add_card(s2, Inches(8.50), Inches(1.18), Inches(4.28), Inches(5.58))
    tx = s2.shapes.add_textbox(Inches(8.78), Inches(1.42), Inches(3.72), Inches(5.10))
    tf = tx.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0

    def _add_block(heading: str, body: str, h_color=NAVY, first=False):
        p_h = tf.paragraphs[0] if first else tf.add_paragraph()
        if not first:
            p_h.space_before = Pt(14)
        rh = p_h.add_run()
        rh.text = heading
        rh.font.size = Pt(12.5)
        rh.font.bold = True
        rh.font.color.rgb = h_color
        p_b = tf.add_paragraph()
        p_b.space_before = Pt(3)
        rb = p_b.add_run()
        rb.text = body
        rb.font.size = Pt(11)
        rb.font.color.rgb = SLATE

    _add_block("1. Edited Video Staircase (2 Cuts)", "Video Project 15.mp4 exposed two exact deletions:\n• Cut #1 (~7m 30s): +152 s removed\n• Cut #2 (~9m 45s): +16 s removed\nTotal deleted: 168 seconds.", RED, first=True)
    _add_block("2. WhatsApp 6:18 PM Video (48 s)", "Metadata stripped by WhatsApp — still matched blindly:\n• Start: 2026-12-22 15:56:09 IST\n• Pearson r = 0.8888 · RMSE = 2.43 mHz\n• Fused SNR = 25.16 dB (200 Hz dom.)", TEAL)
    _add_block("3. WhatsApp 7:38 PM vs Live Termux", "Matched unplugged Termux phone1 stream (1-Hz resampled):\n• Start: 2026-12-22 19:32:23 IST\n• Pearson r = 0.8495 · RMSE = 10.30 mHz\n• 0 splices detected (continuous).", NAVY)
    _add_block("Why Smartphone Mics Work", "High-pass mic filters kill 50 Hz (~1–4 dB), but 100 Hz & 200 Hz harmonics survive compression at 17–29 dB SNR.", SLATE)

    _add_footer(s2, "Source: prototype/live_enf_dashboard.py & prototype/build_india_enf_reference.py · Zero metadata read during matching.")

    # ------------------------------------------------------------------
    # Slide C: AI Models, SakshyaBench-IN & Whisper Results Table
    # ------------------------------------------------------------------
    s3 = prs.slides.add_slide(blank)
    _set_bg(s3)
    _add_header(s3, "Prototype Experiments · Quantitative Evaluation", "AI Models, Deterministic Gates & Self-Hosted Whisper Results")

    rows = [
        ["Component / Model", "Protocol / Dataset", "Primary Metric", "False-Positive Rate", "Guardrail / Role"],
        ["EnfPresenceNet (RTX 4060)", "Device-disjoint (n=734)", "ROC-AUC 0.9932 · Acc 97.14%", "1.08%", "DECISION_SUPPORT"],
        ["EnfSplice1DCNN (RTX 4060)", "Device-disjoint (n=1,022)", "ROC-AUC 0.9914 · Acc 95.30%", "5.79%", "Ref-free splice lead"],
        ["Hinglish Intent v1 → v2", "5-fold CV (n=240, hard neg.)", "Macro-F1 0.6555 → 0.7791", "35.0% → 2.08%", "Conserv. (94/96 clean)"],
        ["ENF SNR Sweep (0–30 dB)", "120 s synth (n=10 / cell)", "90–100% foreign insert recall", "0.0% (all SNRs)", "100% no-hum uncertain"],
        ["SakshyaBench-IN v1.0", "Money / Firewall / Claim", "100% exact · 100% recall", "0.0% clean PDF", "All gates PASS"],
        ["faster-whisper (self-hosted)", "MP4 PIN/OTP/CVV (no API)", "5.5 s EN · 18.1 s noisy HI→EN", "Digits masked ••••", "Deleted post-scan"],
        ["Zero-Upload /verify Audit", "scripts/privacy_audit.mjs", "PASS: true · 0 analytics", "0 exfil (core)", "Strict CSP enforced"],
    ]

    _add_card(s3, Inches(0.55), Inches(1.22), Inches(12.23), Inches(5.38))
    table_shape = s3.shapes.add_table(len(rows), 5, Inches(0.75), Inches(1.48), Inches(11.83), Inches(4.55))
    tbl = table_shape.table
    col_widths = [Inches(2.85), Inches(2.55), Inches(2.70), Inches(1.75), Inches(1.98)]
    for i, cw in enumerate(col_widths):
        tbl.columns[i].width = cw

    for r_idx, row in enumerate(rows):
        for c_idx, val in enumerate(row):
            cell = tbl.cell(r_idx, c_idx)
            cell.text = val
            p = cell.text_frame.paragraphs[0]
            p.alignment = PP_ALIGN.LEFT
            run = p.runs[0]
            run.font.size = Pt(10.5 if r_idx > 0 else 10.5)
            if r_idx == 0:
                cell.fill.solid()
                cell.fill.fore_color.rgb = NAVY
                run.font.bold = True
                run.font.color.rgb = WHITE
            else:
                cell.fill.solid()
                cell.fill.fore_color.rgb = RGBColor(0xF8, 0xFA, 0xFC) if r_idx % 2 == 1 else WHITE
                run.font.bold = (c_idx == 0)
                run.font.color.rgb = INK if c_idx == 0 else SLATE

    note = s3.shapes.add_textbox(Inches(0.75), Inches(6.14), Inches(11.83), Inches(0.36))
    np_ = note.text_frame.paragraphs[0]
    nr = np_.add_run()
    nr.text = "Honest boundary: Synthetic benchmarks (SakshyaBench-IN, Hinglish v2 n=240, ENF SNR sweep) are prototype evaluations — not lab-certified court error rates."
    nr.font.size = Pt(10)
    nr.font.italic = True
    nr.font.color.rgb = MUTED

    _add_footer(s3, "Sources: prototype/results/enf_ai_eval.json, ai_semantic_eval_v2.json, enf_validation_report.json, sakshyabench_report.json.")

    # ------------------------------------------------------------------
    # Slide D: National-Scale System Architecture (India 1930)
    # ------------------------------------------------------------------
    s4 = prs.slides.add_slide(blank)
    _set_bg(s4)
    _add_header(s4, "Prototype Experiments · Scale Design (botec.py)", "National 1930 Cyber-Forensics Architecture & Sizing")

    _add_card(s4, Inches(0.55), Inches(1.16), Inches(12.23), Inches(4.78))
    _fit_image(s4, ARCH_IMG, Inches(0.70), Inches(1.28), Inches(11.93), Inches(4.54))

    _add_metric_pill(s4, Inches(0.55), Inches(6.05), Inches(2.90), "Citizen /verify (500k DAU)", "0 B stored", TEAL)
    _add_metric_pill(s4, Inches(3.65), Inches(6.05), Inches(2.90), "WORM Vault (7-Yr BSA)", "2.0 PB total", NAVY)
    _add_metric_pill(s4, Inches(6.75), Inches(6.05), Inches(2.90), "1-Hz ENF Consensus (7-Yr)", "14.1 GB RAM", TEAL)
    _add_metric_pill(s4, Inches(9.85), Inches(6.05), Inches(2.93), "India GPU Compute Pool", "2–4 L4/T4", NAVY)

    _add_footer(s4, "Companion docs: docs/design/sakshyatrace-scale-design.md & docs/submission/sakshyatrace_documentation.tex")

    # Insert all 4 new slides right before RESEARCH AND REFERENCES
    for offset in range(4):
        _move_slide(prs, orig_count + offset, refs_index + offset)

    prs.save(str(PPTX_PATH))
    print(f"Updated {PPTX_PATH.name}: {orig_count} -> {len(prs.slides)} slides.")


if __name__ == "__main__":
    main()
