"""Render a crisp, strictly black-and-white academic-style PDF matching
docs/submission/sakshyatrace_documentation.tex (Times serif + booktabs rules +
Courier code blocks + numbered headings/tables/equations, zero color).
"""
from __future__ import annotations

from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (
    HRFlowable,
    Image as RLImage,
    PageBreak,
    Paragraph,
    Preformatted,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from PIL import Image as PILImage

ROOT = Path(__file__).resolve().parents[1]
FIG_DIR = ROOT / "docs" / "submission" / "figures"
OUT_PDF = ROOT / "docs" / "submission" / "sakshyatrace_documentation_v4.pdf"
LATEST_PDF = ROOT / "docs" / "submission" / "sakshyatrace_documentation.pdf"

BLACK = colors.black
GRAY = colors.HexColor("#444444")


def _booktabs_table(data, col_widths, font_size=8.6) -> Table:
    tbl = Table(data, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, 0), "Times-Bold"),
                ("FONTNAME", (0, 1), (-1, -1), "Times-Roman"),
                ("FONTSIZE", (0, 0), (-1, -1), font_size),
                ("LEADING", (0, 0), (-1, -1), font_size + 2.6),
                ("TEXTCOLOR", (0, 0), (-1, -1), BLACK),
                ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LINEABOVE", (0, 0), (-1, 0), 1.1, BLACK),
                ("LINEBELOW", (0, 0), (-1, 0), 0.7, BLACK),
                ("LINEBELOW", (0, -1), (-1, -1), 1.1, BLACK),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return tbl


def _figure(path: Path, max_w: float, max_h: float, caption: str, cap_style: ParagraphStyle) -> list:
    if not path.exists():
        return []
    with PILImage.open(path) as im:
        iw, ih = im.size
    ratio = min(max_w / iw, max_h / ih)
    img = RLImage(str(path), width=iw * ratio, height=ih * ratio)
    img.hAlign = "CENTER"
    return [
        Spacer(1, 6),
        Table(
            [[img]],
            colWidths=[max_w],
            style=TableStyle(
                [
                    ("BOX", (0, 0), (-1, -1), 0.5, GRAY),
                    ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ]
            ),
        ),
        Paragraph(caption, cap_style),
        Spacer(1, 6),
    ]


def _page_number(canvas, doc) -> None:
    canvas.saveState()
    canvas.setFont("Times-Roman", 9.5)
    canvas.setFillColor(BLACK)
    canvas.drawCentredString(A4[0] / 2.0, 0.55 * inch, str(doc.page))
    canvas.restoreState()


def build_pdf() -> None:
    OUT_PDF.parent.mkdir(parents=True, exist_ok=True)
    doc = SimpleDocTemplate(
        str(OUT_PDF),
        pagesize=A4,
        leftMargin=0.85 * inch,
        rightMargin=0.85 * inch,
        topMargin=0.85 * inch,
        bottomMargin=0.85 * inch,
        title="SakshyaTrace Technical Submission Documentation",
        author="Team Dev Forge — Surakshit Bharat Innovation Challenge",
    )

    content_w = A4[0] - 1.70 * inch

    st_title = ParagraphStyle(
        "Title", fontName="Times-Bold", fontSize=16.5, leading=21, alignment=TA_CENTER, spaceAfter=8
    )
    st_author = ParagraphStyle(
        "Author", fontName="Times-Roman", fontSize=11, leading=14.5, alignment=TA_CENTER, spaceAfter=4
    )
    st_date = ParagraphStyle(
        "Date", fontName="Times-Roman", fontSize=10.5, leading=13, alignment=TA_CENTER, spaceAfter=18
    )
    st_abs_hdr = ParagraphStyle(
        "AbsHdr", fontName="Times-Bold", fontSize=10.5, leading=13, alignment=TA_CENTER, spaceAfter=5
    )
    st_abs = ParagraphStyle(
        "Abs",
        fontName="Times-Roman",
        fontSize=9.8,
        leading=13.6,
        alignment=TA_JUSTIFY,
        leftIndent=24,
        rightIndent=24,
        spaceAfter=14,
    )
    st_h1 = ParagraphStyle(
        "H1", fontName="Times-Bold", fontSize=13, leading=17, spaceBefore=14, spaceAfter=5, keepWithNext=True
    )
    st_h2 = ParagraphStyle(
        "H2", fontName="Times-Bold", fontSize=11, leading=14.5, spaceBefore=10, spaceAfter=3, keepWithNext=True
    )
    st_body = ParagraphStyle(
        "Body", fontName="Times-Roman", fontSize=10, leading=13.8, alignment=TA_JUSTIFY, spaceAfter=6
    )
    st_bullet = ParagraphStyle(
        "Bullet",
        fontName="Times-Roman",
        fontSize=9.8,
        leading=13.4,
        alignment=TA_JUSTIFY,
        leftIndent=16,
        firstLineIndent=-9,
        spaceAfter=3.5,
    )
    st_eq = ParagraphStyle(
        "Eq", fontName="Times-Italic", fontSize=10.2, leading=14, alignment=TA_CENTER, spaceBefore=5, spaceAfter=6
    )
    st_cap = ParagraphStyle(
        "Cap", fontName="Times-Bold", fontSize=9.2, leading=12, alignment=TA_CENTER, spaceBefore=8, spaceAfter=4, keepWithNext=True
    )
    st_code = ParagraphStyle(
        "Code",
        fontName="Courier",
        fontSize=8.3,
        leading=11,
        leftIndent=8,
        rightIndent=8,
        spaceBefore=4,
        spaceAfter=4,
        textColor=BLACK,
    )
    st_toc_item = ParagraphStyle(
        "Toc", fontName="Times-Roman", fontSize=10.2, leading=15, alignment=TA_LEFT, leftIndent=4
    )
    st_toc_sub = ParagraphStyle(
        "TocSub", fontName="Times-Roman", fontSize=9.6, leading=13.8, alignment=TA_LEFT, leftIndent=20
    )

    S = []

    # ---- TITLE PAGE ----
    S.append(Spacer(1, 0.25 * inch))
    S.append(Paragraph("SakshyaTrace: Verifiable Timeline, Tamper, Money-Trail,<br/>and 50 Hz ENF Forensic Triage System", st_title))
    S.append(Paragraph("Surakshit Bharat Innovation Challenge — Technical Submission Documentation", st_author))
    S.append(Paragraph("<b>Team: Dev Forge</b> &nbsp;|&nbsp; Leader: Ashutosh Yadav", st_author))
    S.append(Paragraph("Members: Aman Pratap Singh, Rashi Katiyar, Arihant Jain, Shagun Khandal", st_author))
    S.append(Paragraph("Contact: ashutoshyadav@jklu.edu.in &nbsp;|&nbsp; +91 92590 68512", st_author))
    S.append(Paragraph("Live Prototype: <font face='Courier' size='9.5'>https://sakshyatrace-7uct.vercel.app</font>", st_author))
    S.append(Paragraph("GitHub Repository: <font face='Courier' size='9.5'>https://github.com/aman67032/sakshyatrace</font>", st_author))
    S.append(Paragraph("December 23, 2026", st_date))

    S.append(Paragraph("Abstract", st_abs_hdr))
    S.append(
        Paragraph(
            "SakshyaTrace is a privacy-preserving, offline-capable digital forensics and cyber-crime triage platform "
            "built for citizens (Helpline 1930) and authorized police investigators. Unlike black-box AI detectors "
            "that produce unexplainable verdicts, SakshyaTrace anchors every finding to verifiable cryptographic "
            "hashes (SHA-256), byte/line/timestamp source locators, deterministic signal and accounting formulas, "
            "and competing alternative explanations (“The Other Side”). All machine-learning outputs are explicitly "
            "scoped as <font face='Courier' size='9'>DECISION_SUPPORT_ONLY</font> and require human sign-off prior "
            "to export into an unsigned Bharatiya Sakshya Adhiniyam (BSA) Section 63(4) Part-A draft worksheet. "
            "This document describes the system architecture, implemented forensic engines, empirical validation "
            "results across real multi-phone Indian 50 Hz recordings and synthetic benchmarks, privacy verification, "
            "known limitations, and reproducibility instructions.",
            st_abs,
        )
    )
    S.append(HRFlowable(width="100%", thickness=0.6, color=BLACK, spaceBefore=6, spaceAfter=12))

    # ---- CONTENTS ----
    S.append(Paragraph("Contents", st_h1))
    toc = [
        ("1", "Introduction and Problem Statement", False),
        ("2", "System Architecture", False),
        ("3", "Core Forensic Modules", False),
        ("3.1", "Multi-Harmonic Indian 50 Hz ENF Engine", True),
        ("3.2", "Self-Hosted Speech-to-Text PIN/OTP/CVV Scanner", True),
        ("3.3", "Evidence Firewall", True),
        ("3.4", "Victim-Rupee Money Trail Tracer", True),
        ("3.5", "Claim Ledger and “The Other Side”", True),
        ("3.6", "Chain of Custody and BSA Section 63(4) Bundle", True),
        ("3.7", "Multi-Sheet Indian CDR Intelligence, 14+ Formats & Pass 4 Cross-Linkers", True),
        ("3.8", "Live Crowdsourced 50 Hz ENF Reference Archive (/enf-archive)", True),
        ("4", "Prototype Experimental Results", False),
        ("4.1", "Real Indian 50 Hz ENF Field Collapse (Multi-Phone Validation)", True),
        ("4.2", "Blind 3rd-Phone Timestamp Recovery and Multi-Cut Splice Detection", True),
        ("4.3", "Synthetic ENF Splice Stress Test", True),
        ("4.4", "Machine-Learning Model Evaluations", True),
        ("4.5", "SakshyaBench-IN v1.0 Deterministic Gate Suite", True),
        ("4.6", "Self-Hosted Speech-to-Text Verification (faster-whisper)", True),
        ("5", "Privacy and Security Verification", False),
        ("6", "Limitations and Honest Boundaries", False),
        ("7", "Reproducibility", False),
        ("8", "Conclusion", False),
    ]
    for num, label, is_sub in toc:
        S.append(Paragraph(f"{num} &nbsp;&nbsp; {label}", st_toc_sub if is_sub else st_toc_item))
    S.append(PageBreak())

    # ---- SECTION 1 ----
    S.append(Paragraph("1 &nbsp; Introduction and Problem Statement", st_h1))
    S.append(
        Paragraph(
            "Cyber-financial fraud investigations in India frequently depend on heterogeneous, user-forwarded digital "
            "evidence: payment screenshots, PDF receipts, bank CSV exports, WhatsApp chat transcripts, voice notes, "
            "and smartphone videos. Investigators face four recurring technical failures:",
            st_body,
        )
    )
    for idx, (lead, rest) in enumerate(
        [
            (
                "Metadata stripping by messaging platforms.",
                "Forwarding an image or video through WhatsApp re-encodes media and removes EXIF/GPS container tags, defeating naive metadata-based tamper detectors.",
            ),
            (
                "Adversarial and deceptive documents.",
                "Forged PDFs may contain hidden white-on-white text, invisible rendering modes (3 Tr), micro-font overlays, bidirectional Unicode overrides, mixed-script UPI homographs, or prompt-injection payloads.",
            ),
            (
                "Mixed funds in mule accounts.",
                "When stolen victim funds commingle with legitimate balances in a mule account, naive account-wide freezes harm innocent account holders; investigators require defensible proportional lien ranges.",
            ),
            (
                "Privacy risk and unexplainable AI.",
                "Uploading sensitive victim call recordings and screenshots to third-party cloud APIs introduces data-leak risk, while ungrounded AI classifications are unsuitable for courtroom scrutiny.",
            ),
        ],
        1,
    ):
        S.append(Paragraph(f"{idx}. &nbsp; <b>{lead}</b> {rest}", st_bullet))
    S.append(
        Paragraph(
            "SakshyaTrace addresses these gaps through a dual-surface architecture: a zero-upload client-side citizen "
            "triage interface (<font face='Courier' size='9'>/verify</font>) paired with an investigator workbench "
            "(<font face='Courier' size='9'>/workbench</font>) backed by deterministic Python forensic modules, "
            "self-hosted GPU-trained ENF models, and an offline-verifiable BSA Section 63(4) audit bundle.",
            st_body,
        )
    )

    # ---- SECTION 2 ----
    S.append(Paragraph("2 &nbsp; System Architecture", st_h1))
    S.append(
        Paragraph(
            "SakshyaTrace separates public citizen triage, authenticated investigation, and sovereign persistence across three trust zones:",
            st_body,
        )
    )
    for lead, rest in [
        (
            "Citizen Zero-Upload Edge (/verify):",
            "Executes SHA-256 hashing, EXIF/PDF/CSV/WhatsApp checks, Hinglish scam intent scoring, pixel/container analysis, and 50/100 Hz ENF audio extraction directly inside the browser sandbox under a strict Content Security Policy (form-action 'none'). An optional, explicitly disclosed speech-to-text toggle allows opt-in PIN/OTP/CVV detection via a self-hosted faster-whisper container.",
        ),
        (
            "Investigator Workbench (/workbench — 4-Step Linear Flow):",
            "Per-case scryptSync passcode vaults in Neon Postgres driving a 4-step workflow: (1) Case Brief + 4-tab Police CDR Deep Intelligence (Handset/SIM switch, Top Contacts with Truecaller & talk time, Circles, Towers & GPS), (2) Evidence Files (List/Tree) + Entities + Plain-English Triage with Option A vs. The Other Side, (3) Pass 4 Cross-Evidence Link Graph (+ Money Trail & Timeline), and (4) SHA-256 Hash-Chained BSA Section 63(4) Report & Export.",
        ),
        (
            "Interactive 50 Hz ENF Lab (/enf-lab) & Live Reference Archive (/enf-archive):",
            "On-device 50/100/150/200 Hz ENF extraction (49.65–50.35 Hz unclipped band), strict physical match gating (>=30 s, offset <=10 mHz, RMSE <=12 mHz, stdRatio 0.60–1.65x, non-overlapping z >= 2.2), persistent 4-second median splice detector, and a live Neon Postgres (+ local fallback) reference builder that stores only ~10–40 KB numeric Hz arrays with zero raw media uploaded.",
        ),
        (
            "Local ENF Live and Forensic Studio (prototype/live_enf_dashboard.py):",
            "Standalone offline desktop application (port 8765) for continuous live 50 Hz grid monitoring from an Android Termux phone and/or laptop microphone, blind timestamp recovery, harmonic SNR visualization, and multi-cut splice detection.",
        ),
        (
            "Offline Audit Verifier (prototype/verify_bundle.py):",
            "Standalone command-line utility that validates exported JSON audit bundles (file SHA-256 digests, finding source pointers, and hash-chained reviewer decisions) without network access.",
        ),
    ]:
        S.append(Paragraph(f"• &nbsp; <b>{lead}</b> {rest}", st_bullet))

    S.append(Paragraph("Table 1: National-Scale Capacity Estimates (India 1930 Cyber-Cell Projection via botec.py)", st_cap))
    S.append(
        _booktabs_table(
            [
                ["Workload", "Avg QPS", "Peak QPS", "Daily Volume", "7-Yr BSA Total", "Design Decision"],
                ["Citizen /verify", "12", "35", "0 B stored", "0 B stored", "Static CDN; browser-side execution"],
                ["Evidence Vault", "1.2", "3.5", "800 GB/day", "2.0 PB", "Presigned WORM Lock + Glacier"],
                ["50 Hz Sensors (50)", "50", "100", "276.5 MB/day", "706.4 GB", "1-Hz consensus ring: 14.1 GB RAM"],
                ["GPU Forensic Pool", "0.35", "1.1", "30k clips/day", "—", "2–4 L4/T4 GPUs; CPU DSP fallback"],
            ],
            [1.35 * inch, 0.65 * inch, 0.72 * inch, 0.95 * inch, 0.90 * inch, content_w - 4.57 * inch],
            font_size=8.2,
        )
    )
    S.extend(
        _figure(
            FIG_DIR / "fig1_architecture_v2.png",
            content_w,
            3.55 * inch,
            "Figure 1: SakshyaTrace v2.0 Sovereign Forensic Architecture across Zero-Upload Citizen Edge, 4-Step Police Workbench, Live 50 Hz Reference Archive, and Neon/WORM/Offline FSL Persistence.",
            st_cap,
        )
    )

    # ---- SECTION 3 ----
    S.append(Paragraph("3 &nbsp; Core Forensic Modules", st_h1))
    S.append(Paragraph("3.1 &nbsp; Multi-Harmonic Indian 50 Hz ENF Engine (prototype/enf.py)", st_h2))
    S.append(
        Paragraph(
            "Electric Network Frequency (ENF) analysis tracks small continuous fluctuations in mains power frequency "
            "around India’s synchronous 50 Hz nominal grid (widened unclipped band 49.65–50.35 Hz to capture real grid "
            "excursions above 50.18 Hz). Modern smartphones apply an "
            "approximately 80 Hz high-pass microphone filter, attenuating the 50 Hz fundamental while preserving higher "
            "harmonics at 100 Hz (2x) and 200 Hz (4x). For each harmonic <i>k</i> in {1, 2, 3, 4}, the system estimates "
            "instantaneous frequency <i>f</i><sub>k</sub>(<i>t</i>) and SNR<sub>k</sub>(<i>t</i>) via STFT/quadratic peak interpolation, normalizes to the "
            "50 Hz scale, and fuses estimates using SNR-weighted averaging:",
            st_body,
        )
    )
    S.append(
        Paragraph(
            "<i>f</i>(<i>t</i>) = [ sum<sub>k</sub> <i>w</i><sub>k</sub>(<i>t</i>) &middot; (<i>f</i><sub>k</sub>(<i>t</i>) / <i>k</i>) ] / [ sum<sub>k</sub> <i>w</i><sub>k</sub>(<i>t</i>) ], &nbsp;&nbsp; <i>w</i><sub>k</sub>(<i>t</i>) = max(0, 10<sup>SNR<sub>k</sub>(<i>t</i>)/10</sup> &minus; 1) &nbsp;&nbsp;&nbsp;&nbsp; (1)",
            st_eq,
        )
    )
    S.append(
        Paragraph(
            "To recover a blind recording timestamp against a reference series r[n], the engine computes sliding-window "
            "Pearson correlation r_corr and root-mean-square frequency error (RMSE, in mHz). Live irregular sensor CSV "
            "streams are resampled onto a uniform 1-Hz grid with gap-safe NaN masking across outages exceeding 25 seconds. "
            "Multi-cut splicing is exposed using a sliding 60-second clock-offset step scan that plots cumulative deleted "
            "duration against video time.",
            st_body,
        )
    )

    S.append(Paragraph("3.2 &nbsp; Self-Hosted Speech-to-Text PIN/OTP/CVV Scanner (prototype/audio_asr.py)", st_h2))
    S.append(
        Paragraph(
            "For audio and video call recordings, SakshyaTrace uses self-hosted faster-whisper (int8, single-pass "
            "task='translate', beam_size=2) with FFmpeg highpass=f=80,loudnorm preprocessing — requiring zero third-party "
            "cloud APIs. The scanner normalizes English, Romanized Hindi, and Devanagari digits/acronyms; detects spoken "
            "PIN, OTP, CVV, and password disclosures across single, 2-segment, and 3-segment rolling windows; masks all "
            "detected secrets (••••) across disclosures, transcript segments, and intent leads; and deletes temporary "
            "uploaded media immediately inside a finally block.",
            st_body,
        )
    )

    S.append(Paragraph("3.3 &nbsp; Evidence Firewall (prototype/firewall.py)", st_h2))
    S.append(
        Paragraph(
            "Runs deterministically prior to any language or classification model to flag white-on-white hidden text, "
            "invisible PDF rendering modes (3 Tr), micro-font overlays, bidirectional Unicode overrides, mixed-script "
            "Devanagari/Latin UPI homographs, and prompt-injection strings.",
            st_body,
        )
    )

    S.append(Paragraph("3.4 &nbsp; Victim-Rupee Money Trail Tracer (prototype/money_tracer.py)", st_h2))
    S.append(
        Paragraph(
            "Implements three established commingled-fund accounting methods — First-In First-Out (FIFO), Pro-Rata, and "
            "Lowest Intermediate Balance Rule (LIBR) — to compute a defensible proportional lien range "
            "[min(FIFO, Pro-Rata, LIBR), max(FIFO, Pro-Rata, LIBR)] capped at the available balance.",
            st_body,
        )
    )

    S.append(Paragraph("3.5 &nbsp; Claim Ledger and “The Other Side” (prototype/claim_ledger.py)", st_h2))
    S.append(
        Paragraph(
            "Every alert pairs the machine-flagged indicator (Option A) with a finding-specific benign alternative "
            "explanation (Option B: The Other Side), evidence that would refute the alert, and the lawful verification "
            "step (e.g., certified bank ledger request under BNSS Section 94).",
            st_body,
        )
    )

    S.append(Paragraph("3.6 &nbsp; Chain of Custody and BSA Section 63(4) Bundle", st_h2))
    S.append(
        Paragraph(
            "Files entering the vault receive a SHA-256 digest and read-only path. Officer review decisions are linked "
            "via an append-only SHA-256 hash chain:",
            st_body,
        )
    )
    S.append(
        Paragraph(
            "<i>H</i><sub>i</sub> = SHA-256( <i>H</i><sub>i&minus;1</sub> || decision_id<sub>i</sub> || finding_id<sub>i</sub> || action<sub>i</sub> || timestamp<sub>i</sub> ) &nbsp;&nbsp;&nbsp;&nbsp; (2)",
            st_eq,
        )
    )

    S.append(Paragraph("3.7 &nbsp; Multi-Sheet Indian CDR Intelligence, 14+ Formats & Pass 4 Cross-Linkers", st_h2))
    S.append(
        Paragraph(
            "Real cyber-cell investigations rely on multi-sheet telecom and banking spreadsheets. SakshyaTrace parses "
            "14+ forensic evidence formats locally — multi-sheet Excel (.xlsx/.xls/.ods), CSV/TSV (auto-delimiter & "
            "UTF-16/BOM safe), IPDR, SDR/CAF, Tower Dump, NCRP 1930 ledgers, .eml email headers (SPF/DKIM/DMARC & "
            "Return-Path spoof checks), .docx, bomb-capped .zip bundles (with parent archive SHA-256 custody), "
            "Telegram result.json, Android SMS/Call XML, PDFs, images, and audio/video. On real 9-sheet Indian Airtel "
            "CDR workbooks (7,052 calls), the scanner auto-detects duplicate OriginalSheet/Corrected sheets and extracts "
            "a 4-tab Police CDR Deep Intelligence view (IMEI/SIM switch timeline, deduplicated Truecaller contacts & "
            "talk time, state/circle distribution, and cell-tower GPS links). Uncapped Pass 4 deterministic cross-file "
            "linkers correlate Shared Contacts (10-digit normalized), Shared IMEIs, Co-Located Towers (60-min window), "
            "Call-Before-Transaction (30-min window), and Possible Amount Matches (48 h) with explicit BSA Sec. 63(4) "
            "Assumed-IST (+05:30) disclosures and dedicated Option B competing hypotheses.",
            st_body,
        )
    )
    S.extend(
        _figure(
            FIG_DIR / "fig6_cdr_and_eval.png",
            content_w,
            2.95 * inch,
            "Figure 2: Real 9-sheet Indian CDR Circle distribution (7,052 deduplicated calls, 2 IMEIs, 2 IMSIs, 398 towers) and verified SakshyaTrace forensic accuracy/overlap metrics.",
            st_cap,
        )
    )

    S.append(Paragraph("3.8 &nbsp; Live Crowdsourced 50 Hz ENF Reference Archive (/enf-archive)", st_h2))
    S.append(
        Paragraph(
            "To enable timestamp verification for new recordings captured on any future date, SakshyaTrace provides "
            "a dedicated /enf-archive workflow backed by Neon Postgres (enf_references table) with automatic browser "
            "localStorage fallback. A contributor records a reference video/audio (>=30 s, SNR >=5 dB), extracts its "
            "1 Hz-sampled 50 Hz curve locally in the browser (0 bytes of raw media uploaded), and saves only the ~10–40 KB "
            "numeric frequency array, IST start window, harmonic metadata, and source SHA-256. Any subsequent video/audio "
            "from another phone recorded during that same window is automatically matched against all saved archives "
            "under the strict physical overlap + correlation + cut gate.",
            st_body,
        )
    )

    S.append(Paragraph("3.9 &nbsp; End-to-End Investigation Flowchart & Level-1 Data Flow Diagram", st_h2))
    S.append(
        Paragraph(
            "Figure 2b summarizes the linear 5-stage operational workflow (Intake → SHA-256 Sealing & Multi-Sheet Parse → "
            "Pass 4 Cross-Linkers & 50 Hz ENF → Human Sign-Off with Competing Hypotheses → BSA 2023 Sec. 63(4) Bundle "
            "Export) alongside the Level-1 Data Flow Diagram separating External Entities (E1–E4), Core Processing "
            "Pipelines (P1–P6), and Persistent Data Stores (D1–D4).",
            st_body,
        )
    )
    S.extend(
        _figure(
            FIG_DIR / "fig7_flowchart_dfd.png",
            content_w,
            3.95 * inch,
            "Figure 2b: End-to-end 5-stage forensic investigation flowchart and Level-1 Data Flow Diagram (DFD) across citizen edge, police vault, live 50 Hz archive, and offline FSL verifier.",
            st_cap,
        )
    )

    S.append(Paragraph("3.10 &nbsp; Practical AI-Assisted ENF Pipeline (Implemented Core vs. Phase-2 Research)", st_h2))
    S.append(
        Paragraph(
            "SakshyaTrace follows a hybrid forensic architecture that keeps deterministic signal processing where "
            "interpretability is legally mandatory and deploys neural pattern recognition where classical heuristics "
            "degrade under noise or missing reference databases. Table 1b maps each stage of modern AI-assisted ENF "
            "research (Multi-HCNet, DeepENF, ENFCL, InterGridNet) to what is implemented and verified in SakshyaTrace "
            "today versus our Phase-2 state-lab roadmap.",
            st_body,
        )
    )
    S.append(Paragraph("Table 1b: Hybrid AI-Assisted ENF Architecture — Implemented Prototype vs. Phase-2 Roadmap", st_cap))
    S.append(
        _booktabs_table(
            [
                ["Pipeline Stage", "Research Paradigm", "Implemented in SakshyaTrace Today", "Phase-2 Enhancement"],
                ["1. AI Triage (Presence)", "Multi-HCNet (multi-harmonic)", "EnfPresenceNet (AUC 0.9932, 97.14% acc, 1.08% FPR) on 100/200 Hz", "Quantized INT8 edge model for mobile intake"],
                ["2. Signal Preprocessing", "Classical bandpass + STFT", "49.65–50.35 Hz SNR-weighted comb fusion (r = 0.9958 baseline)", "Always retained as interpretable court baseline"],
                ["3. Robust Curve Estimation", "DeepENF / Video Flicker CNN", "Classical multi-harmonic SNR fusion (28.78 dB median SNR)", "DeepENF denoiser + rolling-shutter flicker CNN"],
                ["4. Reference-Free Tamper", "1D-CNN & ENFCL contrastive", "EnfSplice1DCNN (AUC 0.9914, 95.30% acc) + multi-cut staircase", "Self-supervised ENFCL cross-device pretraining"],
                ["5. Grid Class & Fast Retrieval", "InterGridNet + Embedding -> NCC", "50 vs 60 Hz zone check + strict NCC/RMSE/z>=2.2 gate", "InterGridNet regional + vector-DB retrieval over multi-year logs"],
                ["6. Human Examiner Review", "Spectrogram + Claim Ledger", "Interactive ENF overlay, Option B alternatives & BSA 63(4) sign-off", "Direct FSL LIMS export & digital DSC signature"],
            ],
            [1.35 * inch, 1.35 * inch, 2.25 * inch, content_w - 4.95 * inch],
            font_size=7.6,
        )
    )

    # ---- SECTION 4 ----
    S.append(Paragraph("4 &nbsp; Prototype Experimental Results", st_h1))

    S.append(Paragraph("4.1 &nbsp; Real Indian 50 Hz ENF Field Collapse (Multi-Phone Validation)", st_h2))
    S.append(
        Paragraph(
            "Two overlapping real-world Android recordings captured in India on December 22, 2026 were aligned and "
            "collapsed into a single 105.75-minute (6,345 s) national reference series (india_grid_ref_20261222.csv). "
            "Widening the 50 Hz search band from 49.82–50.18 Hz to 49.65–50.35 Hz eliminated 111 s of high-grid clipping "
            "and raised the 3,951 s two-phone overlap Pearson correlation from r = 0.9671 to r = 0.9958 (unclipped range "
            "49.89260–50.30127 Hz, median SNR 28.78 dB).",
            st_body,
        )
    )
    S.append(Paragraph("Table 2: Two-Phone Indian 50 Hz ENF Reference Collapse (india_enf_collapse_report.json)", st_cap))
    S.append(
        _booktabs_table(
            [
                ["Recording", "Duration (s)", "50 Hz SNR", "100 Hz SNR", "200 Hz SNR", "Fused SNR"],
                ["Phone 1 (20261222_145024.mp4)", "5,517.4", "4.89 dB", "29.00 dB", "22.90 dB", "29.03 dB"],
                ["Phone 2 (VID20261222151624.mp4)", "4,794.3", "3.32 dB", "22.51 dB", "18.16 dB", "22.67 dB"],
            ],
            [2.45 * inch, 0.85 * inch, 0.82 * inch, 0.85 * inch, 0.85 * inch, content_w - 5.82 * inch],
        )
    )
    S.extend(
        _figure(
            FIG_DIR / "fig2_enf_collapse_unclipped.png",
            content_w,
            3.35 * inch,
            "Figure 3: Unclipped two-phone Indian 50 Hz ENF reference collapse (49.65–50.35 Hz band, 3,951 s overlap, Pearson r = 0.9958, median SNR 28.78 dB; 105.75 min continuous series).",
            st_cap,
        )
    )

    S.append(Paragraph("4.2 &nbsp; Blind 3rd-Phone Timestamp Recovery and Multi-Cut Splice Detection", st_h2))
    S.append(Paragraph("Table 3: Blind Indian 50 Hz Timestamp Recovery and Splice Validation (zero metadata read)", st_cap))
    S.append(
        _booktabs_table(
            [
                ["Test Clip", "Pearson r", "RMSE", "Timing Error", "Result"],
                ["20261222_155611.mp4 (3rd phone)", "0.8618", "—", "0 s", "Exact blind match"],
                ["20261222_161423.mp4 (3rd phone)", "0.9970", "—", "−1 s", "Exact blind match"],
                ["WhatsApp 6:18 PM video (48 s)", "0.8888", "2.43 mHz", "—", "Recovered 15:56:09 IST; 25.16 dB SNR"],
                ["WhatsApp 7:38 PM video (133.5 s)", "0.8495", "10.30 mHz", "—", "Matched live Termux phone1 at 19:32:23 IST"],
                ["Video Project 15.mp4 (edited)", "Staircase", "—", "—", "Exposed 2 cuts (+152 s, +16 s; 168 s deleted)"],
            ],
            [2.20 * inch, 0.72 * inch, 0.78 * inch, 0.82 * inch, content_w - 4.52 * inch],
            font_size=8.2,
        )
    )
    S.extend(
        _figure(
            FIG_DIR / "fig3_3phone_proof.png",
            content_w,
            3.25 * inch,
            "Figure 4: Blind 3rd-phone timestamp recovery against the collapsed Indian 50 Hz reference (zero metadata read; r = 0.8618 to 0.9970).",
            st_cap,
        )
    )
    S.extend(
        _figure(
            FIG_DIR / "fig4_splice_proof.png",
            content_w,
            3.25 * inch,
            "Figure 5: Multi-cut splice staircase proof on Video Project 15.mp4 exposing Cut #1 (+152 s deleted) and Cut #2 (+16 s deleted; 168 s total).",
            st_cap,
        )
    )
    S.extend(
        _figure(
            FIG_DIR / "fig5_enf_studio_ui.png",
            content_w,
            3.15 * inch,
            "Figure 6: Live screenshot of the local SakshyaTrace ENF Forensic Studio (port 8765) showing blind timestamp recovery (15:56:09 IST, r = 0.8888, RMSE = 2.43 mHz), per-harmonic SNR bars, and matched ENF overlay.",
            st_cap,
        )
    )

    S.append(Paragraph("4.3 &nbsp; Synthetic ENF Splice Stress Test", st_h2))
    S.append(Paragraph("Table 4: Synthetic ENF Detection Across SNR Levels (120 s, fs = 8 kHz, n = 10/cell)", st_cap))
    S.append(
        _booktabs_table(
            [
                ["SNR (dB)", "Genuine FPR", "Deletion Splice Recall", "Foreign Insert Recall"],
                ["30", "0.0%", "80.0%", "100.0%"],
                ["20", "0.0%", "40.0%", "90.0%"],
                ["10", "0.0%", "50.0%", "100.0%"],
                ["0", "0.0%", "40.0%", "100.0%"],
            ],
            [1.1 * inch, 1.4 * inch, 2.0 * inch, content_w - 4.5 * inch],
        )
    )
    S.append(Paragraph("No-hum control inconclusive rate: 100.0%.", st_body))

    S.append(Paragraph("4.4 &nbsp; Machine-Learning Model Evaluations", st_h2))
    S.append(
        Paragraph(
            "Neural ENF models were trained on an NVIDIA GeForce RTX 4060 Laptop GPU using strict device-disjoint "
            "splits (trained on Phone 1 + WHU H1/001; blind-validated on unseen Phone 2 + WHU H1/003). The Hinglish "
            "intent model was evaluated via 5-fold cross-validation on a zero-PII corpus (n = 240) with hard negatives.",
            st_body,
        )
    )
    S.append(Paragraph("Table 5: Saved Model Evaluation Summary (enf_ai_eval.json, ai_semantic_eval_v2.json)", st_cap))
    S.append(
        _booktabs_table(
            [
                ["Model", "Val n", "Acc / Macro-F1", "ROC-AUC", "FPR", "Notes"],
                ["EnfPresenceNet", "734", "97.14% / 0.9705", "0.9932", "1.08%", "Device-disjoint presence triage"],
                ["EnfSplice1DCNN", "1,022", "95.30% / 0.9557", "0.9914", "5.79%", "Reference-free splice lead"],
                ["Hinglish Intent v1", "84", "— / 0.6555", "—", "35.00%", "High benign FP baseline"],
                ["Hinglish Intent v2", "240", "— / 0.7791", "—", "2.08%", "benign_weight=1.5; 94/96 clean"],
            ],
            [1.38 * inch, 0.55 * inch, 1.15 * inch, 0.72 * inch, 0.62 * inch, content_w - 4.42 * inch],
            font_size=8.2,
        )
    )

    S.append(Paragraph("4.5 &nbsp; SakshyaBench-IN v1.0 Deterministic Gate Suite", st_h2))
    for b in [
        "<b>Money Tracer exact match:</b> 100.0% across FIFO, Pro-Rata, and LIBR scenarios.",
        "<b>Evidence Firewall attack recall / clean PDF FPR:</b> 100.0% recall, 0.0% false positives.",
        "<b>Claim Ledger unsupported claim rate:</b> 0.0% (1 hallucinated claim blocked).",
        "<b>Offline BSA bundle verifier:</b> Valid bundle passed; tampered bundle rejected.",
    ]:
        S.append(Paragraph(f"• &nbsp; {b}", st_bullet))

    S.append(Paragraph("4.6 &nbsp; Self-Hosted Speech-to-Text Verification (faster-whisper)", st_h2))
    for b in [
        "<b>Synthetic spoken PIN/OTP MP4 (12.59 s):</b> Detected language en (99.4%), latency 5.5 s, flagged and masked PIN_DISCLOSURE (4 digits), OTP_DISCLOSURE (6 digits), and URGENT_PAYMENT_PRESSURE (67.78%).",
        "<b>Noisy real-world Hindi/English WhatsApp MP4 (21.4 s, −34.1 dBFS RMS):</b> faster-whisper small with single-pass task='translate' completed in 18.1 s, recovered spoken segments “Random pen type 311001” and “My static pen is 311 061”, triggering phonetic PIN normalization and 3-segment split masking rules.",
    ]:
        S.append(Paragraph(f"• &nbsp; {b}", st_bullet))

    # ---- SECTION 5: HARDWARE & SOFTWARE REQUIREMENTS ----
    S.append(Paragraph("5 &nbsp; Hardware and Software Requirements", st_h1))
    S.append(
        Paragraph(
            "SakshyaTrace is engineered to run across three deployment tiers: zero-install citizen browsers, "
            "cloud-hosted Vercel + Neon Postgres police workspaces, and optional air-gapped FSL/GPU workstations.",
            st_body,
        )
    )
    S.append(Paragraph("Table 6: Minimum & Recommended Hardware and Software Requirements", st_cap))
    S.append(
        _booktabs_table(
            [
                ["Component Tier", "Minimum Hardware", "Recommended Hardware", "Software / Runtime"],
                ["Citizen / IO Browser", "2-core CPU, 4 GB RAM", "4-core CPU, 8 GB RAM", "Chrome 115+, Edge 115+, Firefox 115+ (Web Audio API)"],
                ["Frontend Web Server", "1 vCPU, 1 GB RAM", "2 vCPU, 2 GB RAM (Vercel)", "Node.js 20+ LTS, Next.js 14.2, TypeScript 5"],
                ["Python API / ENF Studio", "2 vCPU, 4 GB RAM", "4+ CPU, 16 GB RAM, RTX/T4 GPU (8 GB VRAM)", "Python 3.11+, FastAPI, FFmpeg 6+, PyTorch 2+, faster-whisper"],
                ["Database (Vault & ENF)", "Serverless Postgres (0.25 CU)", "Neon Postgres (1+ CU, SSL)", "PostgreSQL 16 (@neondatabase/serverless)"],
            ],
            [1.45 * inch, 1.35 * inch, 1.85 * inch, content_w - 4.65 * inch],
            font_size=8.0,
        )
    )

    # ---- SECTION 6: DATABASE STRUCTURE & CONFIGURATION ----
    S.append(Paragraph("6 &nbsp; Database Structure and Configuration (Neon Postgres)", st_h1))
    S.append(
        Paragraph(
            "Schema provisioning is automatic and idempotent via ensureSchema() in frontend/src/lib/neon.ts on first "
            "authenticated request. Every police case is cryptographically isolated by a unique workspace_id and salted "
            "scryptSync passcode hash; officer decisions are chained via SHA-256 prev_hash/entry_hash pointers with a "
            "unique index (workspace_id, prev_hash) preventing concurrent chain forks.",
            st_body,
        )
    )
    S.append(Paragraph("Table 7: Neon Postgres Relational Schema (frontend/src/lib/neon.ts)", st_cap))
    S.append(
        _booktabs_table(
            [
                ["Table Name", "Primary / Unique Keys", "Key Columns & Types", "Purpose"],
                ["cases", "PK: case_id; UQ: workspace_id", "title, created_by, passcode_salt, passcode_hash (scryptSync), created_at_utc", "Per-case passcode-locked police vault registry"],
                ["uploaded_artifacts", "PK: seq; UQ: (workspace_id, file_id)", "case_id, original_name, source_type, sha256_hash, size_bytes, findings_json (JSONB), events_json (JSONB), raw_bytes (BYTEA)", "Immutable SHA-256 evidence records, parsed events & raw bytes"],
                ["review_decisions", "PK: seq; UQ: decision_id, (workspace_id, prev_hash)", "case_id, finding_id, reviewer_id, action, note, decided_at_utc, prev_hash, entry_hash", "Append-only SHA-256 hash-chained officer sign-off ledger"],
                ["enf_references", "PK: id", "label, start_ist, end_ist, duration_sec, harmonic_hz, snr_db, mean/min/max_freq_hz, freqs_json (JSONB), source_sha256", "Crowdsourced numeric 50 Hz grid traces (0 B media stored)"],
            ],
            [1.22 * inch, 1.45 * inch, 2.38 * inch, content_w - 5.05 * inch],
            font_size=7.8,
        )
    )
    S.append(Paragraph("Table 8: Required Environment Configuration Variables (No Secrets Committed)", st_cap))
    S.append(
        _booktabs_table(
            [
                ["Variable", "Scope", "Required", "Description / Example Format"],
                ["DATABASE_URL", "Frontend (Vercel / .env.local)", "Yes (Workbench)", "Neon Postgres pooled connection URI (postgresql://...?sslmode=require)"],
                ["SAKSHYA_SESSION_SECRET", "Frontend (Vercel / .env.local)", "Yes (Prod)", "32+ byte random HMAC-SHA256 secret for HttpOnly vault cookies"],
                ["NEXT_PUBLIC_AUDIO_API_URL", "Frontend (Optional)", "No", "Self-hosted Python FastAPI URL for opt-in Whisper PIN/OTP scan"],
                ["SAKSHYA_CORS_ORIGINS", "Backend (FastAPI)", "Optional", "Comma-separated allowed frontend origins"],
            ],
            [1.65 * inch, 1.50 * inch, 0.90 * inch, content_w - 4.05 * inch],
            font_size=8.0,
        )
    )

    # ---- SECTION 7: STEP-BY-STEP INSTALLATION & SETUP ----
    S.append(Paragraph("7 &nbsp; Step-by-Step Installation and Setup Procedure", st_h1))
    S.append(
        Paragraph(
            "Any third-party evaluator can deploy and run SakshyaTrace independently from scratch in under 5 minutes:",
            st_body,
        )
    )
    for b in [
        "<b>Step 1 — Clone repository:</b> git clone https://github.com/aman67032/sakshyatrace.git && cd sakshyatrace",
        "<b>Step 2 — Configure Frontend environment:</b> Copy frontend/.env.example to frontend/.env.local and set DATABASE_URL (any free Neon Postgres database) and SAKSHYA_SESSION_SECRET (any 32-char random string). Tables are auto-created on first request.",
        "<b>Step 3 — Start Next.js Web Application (port 3000):</b> cd frontend && npm install && npm run dev — open http://localhost:3000 (or build for production with npm run build && npm start).",
        "<b>Step 4 — Start Optional Python Forensic API (port 8000, for opt-in Whisper & backend tests):</b> pip install -r backend/requirements.txt && uvicorn backend.api:app --host 0.0.0.0 --port 8000",
        "<b>Step 5 — Run Local 50 Hz ENF Forensic Studio (port 8765, unlimited long-file DSP):</b> python prototype/live_enf_dashboard.py --port 8765 — open http://127.0.0.1:8765 (requires FFmpeg on PATH).",
        "<b>Step 6 — Verify Privacy, Tests & Offline Bundles:</b> node scripts/privacy_audit.mjs (must output PASS: true), pytest backend/tests prototype/tests (38 passed), and python prototype/verify_bundle.py <exported_bundle.json>.",
    ]:
        S.append(Paragraph(f"• &nbsp; {b}", st_bullet))

    # ---- SECTION 8: OPERATIONAL USER MANUAL & DEMO CREDENTIALS ----
    S.append(Paragraph("8 &nbsp; Operational User Manual and Demo Access", st_h1))
    S.append(Paragraph("8.1 &nbsp; Live Deployment & Safe Demo Access (No Personal Credentials Required)", st_h2))
    S.append(Paragraph("Table 9: Evaluator Sandbox & Demo Access Guide (https://sakshyatrace-7uct.vercel.app)", st_cap))
    S.append(
        _booktabs_table(
            [
                ["Module / Route", "Access Mode", "Demo Credentials / Action", "What Evaluators Can Test Immediately"],
                ["/verify (Citizen)", "Open (No Login)", "None required (0 B uploaded)", "Drop any PDF, receipt image, chat, WAV, or MP4 for local forensic & ENF check"],
                ["/workbench (Demo)", "1-Click Sandbox", "Click 'Open Pre-Loaded Demo'", "Explore full 8-file FIR-2026-01 case, CDR Intel, Money Trail & BSA 63(4) export"],
                ["/workbench (New Vault)", "Per-Case Passcode", "Case ID: FIR-2026-EVAL / Passcode: demo2026 (or any 4+ chars)", "Create an isolated Neon Postgres vault & upload your own Excel CDR / ZIP / media"],
                ["/enf-lab & /enf-archive", "Open (No Login)", "Pre-loaded 22 Dec 2026 Indian Grid", "Test blind 50 Hz timestamp lock, splice cut detection & save new 50 Hz archives"],
            ],
            [1.35 * inch, 1.05 * inch, 1.85 * inch, content_w - 4.25 * inch],
            font_size=7.9,
        )
    )

    S.append(Paragraph("8.2 &nbsp; Operating the Citizen Edge Quick-Check (/verify)", st_h2))
    for b in [
        "Navigate to https://sakshyatrace-7uct.vercel.app/verify and drag-and-drop any receipt image, PDF, WhatsApp chat export, or audio/video clip into the local dropzone.",
        "Review the instant SHA-256 fingerprint, PDF homograph/hidden-text audit, EXIF status, and 50–100 Hz ENF frequency & splice-cut plot — computed 100% inside the browser (0 bytes uploaded).",
        "Optionally check the unchecked-by-default 'Scan spoken PIN / OTP / CVV (opt-in Whisper)' box only if you wish to run self-hosted speech redaction.",
    ]:
        S.append(Paragraph(f"• &nbsp; {b}", st_bullet))
    S.extend(
        _figure(
            FIG_DIR / "ui_verify.png",
            content_w,
            2.95 * inch,
            "Figure 7: Live screenshot of the zero-upload Citizen Verification Sandbox (/verify) with opt-in speech redaction toggle and browser-side 50 Hz ENF splice check.",
            st_cap,
        )
    )

    S.append(Paragraph("8.3 &nbsp; Operating the 4-Step Police Case Evidence Vault (/workbench)", st_h2))
    for b in [
        "Open /workbench and click 'Open Pre-Loaded Demo' (to inspect the 8-file FIR-2026-01 sandbox) or enter any custom Case ID + passcode (min 4 chars) to create a fresh encrypted Neon Postgres vault.",
        "Step 1 (Intake & Vault): Upload 14+ forensic formats (multi-sheet Excel CDR/Bank statements, IPDR, SDR, Tower Dumps, EML, DOCX, bomb-capped ZIPs, audio/video). Every file is SHA-256 sealed immediately.",
        "Step 2 (Evidence Board & 4-Tab CDR Intel): Inspect auto-extracted entities, top contacts, IMEI/IMSI switches, tower GPS links, Investigator Case Brief, and Pass 4 cross-file correlations.",
        "Step 3 (Problems & Officer Sign-Off): Review every alert paired with 'Option B: The Other Side' benign alternatives, then click Confirm or Reject to append a SHA-256 hash-chained officer decision.",
        "Step 4 (BSA Sec. 63(4) Report): Export the unsigned Part-A draft worksheet and JSON custody bundle for offline verification via prototype/verify_bundle.py.",
    ]:
        S.append(Paragraph(f"• &nbsp; {b}", st_bullet))
    S.extend(
        _figure(
            FIG_DIR / "ui_workbench.png",
            content_w,
            2.95 * inch,
            "Figure 8: Live screenshot of the Case Evidence Vault (/workbench) showing per-case scryptSync passcode lock, 1-click Pre-Loaded Demo, and Empty Story Board intake.",
            st_cap,
        )
    )

    S.append(Paragraph("8.4 &nbsp; Operating the 50 Hz ENF Lab (/enf-lab) & Live Reference Archive (/enf-archive)", st_h2))
    for b in [
        "Open /enf-lab to inspect the unclipped 105.75-minute Indian 50 Hz collapsed grid reference (r = 0.9958) and drop any WAV/MP4 recording to run blind timestamp matching and cut/splice highlighting.",
        "Open /enf-archive to contribute a new 50 Hz reference trace from any indoor recording (>=30 s, SNR >=5 dB): the browser extracts only the numeric Hz array locally and saves it to Neon Postgres (or browser localStorage) with 0 bytes of audio/video uploaded.",
    ]:
        S.append(Paragraph(f"• &nbsp; {b}", st_bullet))
    S.extend(
        _figure(
            FIG_DIR / "ui_enf_lab.png",
            content_w,
            2.85 * inch,
            "Figure 9: Live screenshot of the 50 Hz ENF Lab (/enf-lab) displaying the collapsed Indian grid reference and interactive browser-side matching & splice detection.",
            st_cap,
        )
    )
    S.extend(
        _figure(
            FIG_DIR / "ui_enf_archive.png",
            content_w,
            2.85 * inch,
            "Figure 10: Live screenshot of the Crowdsourced 50 Hz ENF Reference Archive (/enf-archive) for recording and saving zero-media numeric grid references for future dates.",
            st_cap,
        )
    )

    # ---- SECTION 9 ----
    S.append(Paragraph("9 &nbsp; Privacy and Security Verification", st_h1))
    for b in [
        "Zero external analytics SDKs, beacons, XHR, or WebSockets in core local scanning modules (verified via node scripts/privacy_audit.mjs: PASS, opt_in_whisper_defaults_false: true).",
        "Strict Content Security Policy (connect-src 'self' blob:, form-action 'none', no 'unsafe-eval').",
        "Explicit unchecked-by-default opt-in toggle for spoken PIN/OTP/CVV speech scanning targeting the self-hosted SakshyaTrace Python API container.",
        "Per-case scryptSync passcode vaults in Neon Postgres + 38/38 passing Python forensic & API tests + TypeScript & Next.js production build verified.",
    ]:
        S.append(Paragraph(f"• &nbsp; {b}", st_bullet))

    # ---- SECTION 10 ----
    S.append(Paragraph("10 &nbsp; Limitations and Honest Boundaries", st_h1))
    for idx, (lead, rest) in enumerate(
        [
            ("Grid-level, not street-level GPS.", "India operates a single synchronous 50 Hz national grid. ENF establishes mains zone (50 Hz vs. 60 Hz), timestamp matching (with a reference series), and splicing continuity — not street-level coordinates within India."),
            ("Browser PCM decode cap.", "In-browser audio decoding on /verify is capped at approximately 3.8 minutes (~228 s) for memory safety; the UI shades and labels the un-analyzed tail beyond this window."),
            ("Self-hosted CPU speech latency.", "On Vercel Hobby’s 1-vCPU container, faster-whisper small takes roughly 15–20 s for a 21 s clip. High-volume police deployment should use dedicated GPU workers (L4/T4 class) with queue backpressure."),
            ("Synthetic benchmark scope.", "SakshyaBench-IN v1.0, the ENF SNR sweep, and the Hinglish v2 corpus (n = 240) are zero-PII prototype evaluations and must be re-validated on authorized forensic lab ground-truth corpora before operational court use."),
            ("Unsigned BSA draft.", "Exported Section 63(4) Part-A worksheets are unsigned drafts requiring completion, review, and legal signature by the responsible officer or expert."),
        ],
        1,
    ):
        S.append(Paragraph(f"{idx}. &nbsp; <b>{lead}</b> {rest}", st_bullet))

    # ---- SECTION 11 ----
    S.append(Paragraph("11 &nbsp; Reproducibility", st_h1))
    S.append(Paragraph("All key experiments and verification suites can be reproduced offline from the repository root:", st_body))
    code_txt = (
        "# 1. Core Python forensic & API test suites\n"
        "pytest -q prototype/tests backend/test_api.py\n\n"
        "# 2. Static zero-upload privacy audit\n"
        "node scripts/privacy_audit.mjs\n\n"
        "# 3. TypeScript check & Next.js production build\n"
        "cd frontend && npx tsc --noEmit && npm run build\n\n"
        "# 4. Launch local ENF Live & Forensic Visualization Studio (port 8765)\n"
        "python prototype/live_enf_dashboard.py --port 8765"
    )
    code_box = Table([[Preformatted(code_txt, st_code)]], colWidths=[content_w])
    code_box.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 0.7, BLACK),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    S.append(code_box)

    # ---- SECTION 12 ----
    S.append(Paragraph("12 &nbsp; Conclusion", st_h1))
    S.append(
        Paragraph(
            "SakshyaTrace demonstrates that high-trust digital forensics can combine deterministic signal processing, "
            "commingled-fund accounting, adversarial document defense, self-hosted speech redaction, and strict "
            "cryptographic provenance without relying on third-party cloud APIs or unexplainable verdicts. Real "
            "multi-phone Indian 50 Hz recordings confirm robust harmonic survival (r = 0.9958 unclipped overlap; r = 0.8495–0.9970 "
            "blind matches) even after WhatsApp metadata stripping, while EnfPresenceNet (AUC 0.9932), EnfSplice1DCNN "
            "(AUC 0.9914), 14+ forensic format parsers, the Live 50 Hz Reference Archive, and SakshyaBench-IN (100% "
            "deterministic gates) establish a transparent, court-oriented foundation ready for state-level pilot validation.",
            st_body,
        )
    )

    doc.build(S, onFirstPage=_page_number, onLaterPages=_page_number)
    import shutil
    shutil.copy2(OUT_PDF, LATEST_PDF)
    print(f"Generated {OUT_PDF} ({OUT_PDF.stat().st_size} bytes) and updated {LATEST_PDF}")


if __name__ == "__main__":
    build_pdf()
