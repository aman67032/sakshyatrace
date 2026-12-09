"""Generate quiet-chrome, high-DPI (300 DPI) diagrams and real-data benchmark charts for SakshyaTrace."""

from __future__ import annotations

import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch
import numpy as np

ROOT = Path(__file__).resolve().parent
ASSETS_DIR = ROOT / "assets"
REPORT_PATH = ROOT / "results" / "benchmark_report.json"

NAVY = "#1F497D"
INK = "#0F172A"
SLATE = "#334155"
MUTED = "#475569"
TEAL = "#0E7490"
AMBER = "#B45309"
CRIMSON = "#B91C1C"
EMERALD = "#15803D"
BG_SUBTLE = "#F8FAFC"
BG_CANVAS = "#F1F5F9"
BORDER = "#CBD5E1"


def _rounded_box(ax, x, y, w, h, fc="#FFFFFF", ec=BORDER, lw=1.0, r=0.018, zorder=2):
    patch = FancyBboxPatch(
        (x, y),
        w,
        h,
        boxstyle=f"round,pad=0,rounding_size={r}",
        facecolor=fc,
        edgecolor=ec,
        linewidth=lw,
        zorder=zorder,
    )
    ax.add_patch(patch)
    return patch


def make_workbench_mockup(report: dict) -> Path:
    fig, ax = plt.subplots(figsize=(7.2, 4.8), dpi=300)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")

    # Outer app surface
    _rounded_box(ax, 0.01, 0.07, 0.98, 0.91, fc=BG_CANVAS, ec=BORDER, lw=1.1, r=0.018, zorder=1)
    # Quiet white header bar
    _rounded_box(ax, 0.01, 0.90, 0.98, 0.08, fc="#FFFFFF", ec=BORDER, lw=1.0, r=0.012, zorder=2)
    ax.text(0.035, 0.94, "SakshyaTrace", color=INK, fontsize=9.5, fontweight="bold", va="center", zorder=3)
    ax.text(0.24, 0.94, "CASE-SYN-001 · Offline", color=MUTED, fontsize=7.3, va="center", zorder=3)
    _rounded_box(ax, 0.77, 0.918, 0.20, 0.044, fc="#ECFDF5", ec="#A7F3D0", lw=0.8, r=0.01, zorder=3)
    ax.text(0.87, 0.94, "Audit chain valid", color=EMERALD, fontsize=6.7, fontweight="bold", ha="center", va="center", zorder=4)

    # Pane 1: Evidence vault
    _rounded_box(ax, 0.025, 0.095, 0.23, 0.785, fc="#FFFFFF", ec=BORDER, lw=0.9, r=0.014, zorder=2)
    ax.text(0.04, 0.85, "Evidence vault", color=INK, fontsize=8.0, fontweight="bold", va="center", zorder=3)
    vault_items = [
        ("bank_statement.csv", "SHA verified"),
        ("telecom_cdr.csv", "1 missing TZ"),
        ("whatsapp_chat.txt", "Hinglish"),
        ("receipt_forged_45k.pdf", "PDF flags"),
        ("IMG-...-WA0004.jpg", "WA re-encode"),
        ("real_whu_spliced.wav", f"{report['enf_harmonic_hz']} Hz ENF"),
    ]
    vy = 0.775
    for fname, badge in vault_items:
        _rounded_box(ax, 0.035, vy - 0.055, 0.21, 0.092, fc=BG_SUBTLE, ec="#E2E8F0", lw=0.7, r=0.01, zorder=3)
        ax.text(0.045, vy + 0.008, fname, color=INK, fontsize=6.2, fontweight="bold", va="center", zorder=4)
        b_col = TEAL if "ENF" in badge else MUTED
        ax.text(0.045, vy - 0.027, badge, color=b_col, fontsize=5.9, fontweight="bold", va="center", zorder=4)
        vy -= 0.112

    # Pane 2: Findings & timeline
    _rounded_box(ax, 0.27, 0.095, 0.37, 0.785, fc="#FFFFFF", ec=BORDER, lw=0.9, r=0.014, zorder=2)
    ax.text(0.285, 0.85, "All findings (8)", color=INK, fontsize=8.0, fontweight="bold", va="center", zorder=3)

    events = [
        ("11:05 IST", "Contradiction", "#FEF2F2", CRIMSON, "Chat ₹45,000 vs Bank ₹4,500 (UTR...921)"),
        ("11:05 IST", "Metadata tamper", "#FEF2F2", CRIMSON, "Canva PDF +79.6h ModDate, mixed fonts"),
        ("11:12 IST", "ENF timestamp", "#F0FDFA", TEAL, f"ENF-WHU 003 matched r={report['enf_correlation_r']:.2f}"),
        ("11:13+31s", "ENF splice", "#FEF2F2", CRIMSON, f"100 Hz grid jump at {report['enf_detected_splice_sec']:.1f}s"),
        ("05:37 ?", "Ambiguous TZ", "#FFFBEB", AMBER, "CDR row 4 missing TZ (UTC vs IST)"),
        ("11:51 IST", "Benign re-encode", "#EFF6FF", NAVY, "WA image EXIF=0 (inconclusive)"),
    ]
    ey = 0.775
    for ts, tag, bg_tag, col, desc in events:
        _rounded_box(ax, 0.282, ey - 0.055, 0.346, 0.095, fc="#FFFFFF", ec="#E2E8F0", lw=0.8, r=0.01, zorder=3)
        ax.text(0.295, ey + 0.013, ts, color=MUTED, fontsize=6.0, fontweight="bold", va="center", zorder=4)
        _rounded_box(ax, 0.39, ey - 0.002, 0.165, 0.032, fc=bg_tag, ec=col, lw=0.5, r=0.006, zorder=4)
        ax.text(0.472, ey + 0.013, tag, color=col, fontsize=5.6, fontweight="bold", ha="center", va="center", zorder=5)
        ax.text(0.295, ey - 0.028, desc, color=SLATE, fontsize=6.0, va="center", zorder=4)
        ey -= 0.112

    # Pane 3: Source inspector (light forensic wells, zero dark terminal chrome)
    _rounded_box(ax, 0.655, 0.095, 0.32, 0.785, fc="#FFFFFF", ec=BORDER, lw=0.9, r=0.014, zorder=2)
    ax.text(0.67, 0.85, "Source inspector", color=INK, fontsize=8.0, fontweight="bold", va="center", zorder=3)

    _rounded_box(ax, 0.668, 0.63, 0.294, 0.185, fc="#FFFFFF", ec=BORDER, lw=0.8, r=0.01, zorder=3)
    ax.text(0.68, 0.79, "whatsapp_chat.txt · line:9", color=NAVY, fontsize=6.2, fontweight="bold", va="center", zorder=4)
    _rounded_box(ax, 0.678, 0.678, 0.274, 0.085, fc=BG_SUBTLE, ec="#E2E8F0", lw=0.6, r=0.006, zorder=4)
    ax.text(0.686, 0.745, "11:05 am - Suspect_Syn:\n\"Sir ₹45,000 bhej diya UTR4288109921\"", color=INK, fontsize=5.8, va="top", zorder=5)
    ax.text(0.68, 0.652, "SHA-256: verified (read-only copy)", color=MUTED, fontsize=5.5, va="center", zorder=4)

    _rounded_box(ax, 0.668, 0.43, 0.294, 0.175, fc="#FFFFFF", ec=BORDER, lw=0.8, r=0.01, zorder=3)
    ax.text(0.68, 0.58, "bank_statement.csv · row:6", color=NAVY, fontsize=6.2, fontweight="bold", va="center", zorder=4)
    _rounded_box(ax, 0.678, 0.478, 0.274, 0.078, fc=BG_SUBTLE, ec="#E2E8F0", lw=0.6, r=0.006, zorder=4)
    ax.text(0.686, 0.542, "2026-10-14T05:37:12Z | DEBIT\nUTR4288109921 | INR 4,500.00", color=INK, fontsize=5.8, va="top", zorder=5)
    ax.text(0.68, 0.453, "Mismatch: ₹40,500 difference", color=CRIMSON, fontsize=5.9, fontweight="bold", va="center", zorder=4)

    _rounded_box(ax, 0.668, 0.24, 0.294, 0.165, fc=BG_SUBTLE, ec="#E2E8F0", lw=0.8, r=0.01, zorder=3)
    ax.text(0.678, 0.382, f"ENF-WHU trace (splice at {report['enf_detected_splice_sec']:.1f}s)", color=TEAL, fontsize=5.7, fontweight="bold", va="center", zorder=4)
    t_mini = np.linspace(0.685, 0.945, 40)
    y_mini = 0.295 + 0.018 * np.sin(np.linspace(0, 8, 40))
    y_mini[20:] += 0.032
    ax.plot(t_mini[:20], y_mini[:20], color=TEAL, lw=1.5, zorder=4)
    ax.plot(t_mini[20:], y_mini[20:], color=CRIMSON, lw=1.5, zorder=4)
    ax.plot([t_mini[20], t_mini[20]], [0.255, 0.36], color=CRIMSON, ls="--", lw=1.0, zorder=4)

    _rounded_box(ax, 0.668, 0.12, 0.105, 0.08, fc=NAVY, ec="none", r=0.01, zorder=3)
    ax.text(0.720, 0.16, "Confirm lead", color="white", fontsize=6.1, fontweight="bold", ha="center", va="center", zorder=4)
    _rounded_box(ax, 0.783, 0.12, 0.085, 0.08, fc="#FFFFFF", ec=BORDER, lw=0.8, r=0.01, zorder=3)
    ax.text(0.825, 0.16, "False alarm", color=SLATE, fontsize=6.0, fontweight="bold", ha="center", va="center", zorder=4)
    _rounded_box(ax, 0.878, 0.12, 0.084, 0.08, fc="#FFFBEB", ec="#FCD34D", lw=0.8, r=0.01, zorder=3)
    ax.text(0.920, 0.16, "Inconclusive", color=AMBER, fontsize=5.8, fontweight="bold", ha="center", va="center", zorder=4)

    ax.text(
        0.5,
        0.025,
        "Prototype UI mock-up  ·  Real ENF-WHU audio (MIT) and zero-PII Case-SYN-001",
        color=MUTED,
        fontsize=6.9,
        fontweight="bold",
        ha="center",
        va="center",
    )

    out = ASSETS_DIR / "workbench_mockup.png"
    plt.tight_layout(pad=0.1)
    fig.savefig(out, dpi=300, facecolor="#FFFFFF")
    plt.close(fig)
    return out


def make_arch_pipeline() -> Path:
    fig, ax = plt.subplots(figsize=(12.2, 3.0), dpi=300)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")

    stages = [
        (
            0.015,
            NAVY,
            "01  IMMUTABLE INTAKE",
            "Read-only evidence vault",
            [
                "• Bank CSV, CDR CSV, WhatsApp TXT",
                "• UPI PDFs, WA images, WAV audio",
                "• SHA-256 hash on intake",
                "• Originals untouched (BSA Sec. 63)",
            ],
        ),
        (
            0.265,
            TEAL,
            "02  PARSERS & ENF DSP",
            "Offline extraction layer",
            [
                "• TZ normalizer (UTC, IST, ambiguous)",
                "• Indian UTR/INR regex + MiniLM ONNX",
                "• PyMuPDF metadata/font + PIL EXIF",
                "• 50/100/150 Hz multi-harmonic ENF",
            ],
        ),
        (
            0.515,
            NAVY,
            "03  FUSION & UNCERTAINTY",
            "SQLite + DuckDB engine",
            [
                "• Cross-source UTR & amount checks",
                "• Chat silence vs CDR/bank gap rules",
                "• ENF grid match & splice detection",
                "• Explicit inconclusive/uncertain tags",
            ],
        ),
        (
            0.765,
            NAVY,
            "04  HUMAN REVIEW UI",
            "Provenance-locked audit",
            [
                "• Every finding links to SHA + locator",
                "• Split-pane raw source & ENF view",
                "• Confirm, dismiss benign, or reject",
                "• Hash-chained SQLite audit export",
            ],
        ),
    ]

    w = 0.215
    for idx, (x, col, title, sub, bullets) in enumerate(stages):
        _rounded_box(ax, x, 0.08, w, 0.84, fc=BG_SUBTLE, ec=BORDER, lw=1.2, r=0.016, zorder=2)
        _rounded_box(ax, x, 0.72, w, 0.20, fc=col, ec=col, lw=1.0, r=0.014, zorder=3)
        ax.text(x + w / 2, 0.845, title, color="white", fontsize=9.0, fontweight="bold", ha="center", va="center", zorder=4)
        ax.text(x + w / 2, 0.758, sub, color="#E2E8F0", fontsize=7.6, ha="center", va="center", zorder=4)

        by = 0.62
        for b in bullets:
            ax.text(x + 0.012, by, b, color=SLATE, fontsize=7.8, va="center", zorder=4)
            by -= 0.13

        if idx < len(stages) - 1:
            arr = FancyArrowPatch(
                (x + w + 0.004, 0.50),
                (x + w + 0.031, 0.50),
                arrowstyle="-|>,head_length=6,head_width=4",
                color=NAVY,
                linewidth=1.8,
                zorder=5,
            )
            ax.add_patch(arr)

    out = ASSETS_DIR / "arch_pipeline.png"
    plt.tight_layout(pad=0.08)
    fig.savefig(out, dpi=300, facecolor="#FFFFFF")
    plt.close(fig)
    return out


def make_benchmark_chart(report: dict) -> Path:
    fig = plt.figure(figsize=(6.4, 4.4), dpi=300)
    fig.patch.set_facecolor("#FFFFFF")

    # Quiet unified metric strip (no rainbow boxes)
    ax_top = fig.add_axes([0.03, 0.73, 0.94, 0.23])
    ax_top.set_xlim(0, 1)
    ax_top.set_ylim(0, 1)
    ax_top.axis("off")

    kpis = [
        (f"{report['source_linkage_coverage_pct']:.0f}%", "Source-linked", INK),
        (f"{report['precision']*100:.0f}%", f"Precision ({report['tp']} TP, {report['fp']} FP)", INK),
        (f"{report['recall']*100:.1f}%", f"Recall ({report['fn']} slang FN)", INK),
        (f"r={report['enf_correlation_r']:.2f}", f"Real WHU ({report['enf_harmonic_hz']} Hz)", TEAL),
        (f"{report['runtime_ms']:.0f} ms", "Local CPU time", INK),
    ]
    kw = 0.184
    gap = 0.02
    for i, (val, lbl, col) in enumerate(kpis):
        x = i * (kw + gap)
        ec = TEAL if col == TEAL else BORDER
        _rounded_box(ax_top, x, 0.08, kw, 0.84, fc=BG_SUBTLE, ec=ec, lw=1.0, r=0.018, zorder=2)
        ax_top.text(x + kw / 2, 0.62, val, color=col, fontsize=11.5, fontweight="bold", ha="center", va="center", zorder=3)
        ax_top.text(x + kw / 2, 0.27, lbl, color=MUTED, fontsize=6.1, fontweight="bold", ha="center", va="center", zorder=3)

    # Focal visual: real ENF-WHU trace overlaid on real mains reference
    ax_plot = fig.add_axes([0.12, 0.20, 0.84, 0.48])
    enf_data = report["enf_plot_data"]
    t_sec = np.asarray(enf_data["times_sec"], dtype=float)
    f_ext = np.asarray(enf_data["extracted_freqs_hz"], dtype=float)
    f_pre_ref = np.asarray(enf_data["pre_ref_freqs_hz"], dtype=float)
    f_post_ref = np.asarray(enf_data["post_ref_freqs_hz"], dtype=float)
    cut_sec = float(report["enf_detected_splice_sec"])

    t_pre_ref = 4.0 + np.arange(len(f_pre_ref), dtype=float)
    t_post_ref = 94.0 + np.arange(len(f_post_ref), dtype=float)

    mask_pre = t_sec < cut_sec - 3.0
    mask_post = t_sec > cut_sec + 3.0

    ax_plot.plot(t_pre_ref[:86], f_pre_ref[:86], color="#94A3B8", lw=2.0, ls="--", label="Mains ref (003_ref.wav)")
    ax_plot.plot(t_post_ref[:82], f_post_ref[:82], color="#94A3B8", lw=2.0, ls="--")
    ax_plot.plot(
        t_sec[mask_pre],
        f_ext[mask_pre],
        color=TEAL,
        lw=2.1,
        label=f"Audio 003.wav {report['enf_harmonic_hz']} Hz (r={report['enf_correlation_r']:.4f})",
    )
    ax_plot.plot(t_sec[mask_post], f_ext[mask_post], color=CRIMSON, lw=2.1, label="Post-splice audio (t2=455s)")
    ax_plot.axvline(cut_sec, color=CRIMSON, lw=1.6, ls=":")

    y_min = min(float(np.min(f_ext)), float(np.min(f_pre_ref))) - 0.008
    y_max = max(float(np.max(f_ext)), float(np.max(f_post_ref))) + 0.024
    ax_plot.set_ylim(y_min, y_max)

    ax_plot.text(
        cut_sec + 3.0,
        y_min + 0.008,
        f"Splice detected at {cut_sec:.1f}s\nTimestamp error: 0s",
        color=CRIMSON,
        fontsize=6.9,
        fontweight="bold",
        va="bottom",
    )

    ax_plot.set_title(
        "Real ENF-WHU-Dataset Match & Splice Detection (H1/003.wav vs H1_ref/003_ref.wav)",
        fontsize=7.9,
        fontweight="bold",
        color=NAVY,
        pad=6,
    )
    ax_plot.set_xlabel("Audio timeline (seconds)", fontsize=7.5, color=SLATE)
    ax_plot.set_ylabel("50 Hz norm (Hz)", fontsize=7.5, color=SLATE)
    ax_plot.tick_params(labelsize=7.0, colors=MUTED)
    ax_plot.grid(alpha=0.25, linestyle="-")
    ax_plot.legend(loc="upper left", fontsize=6.0, frameon=True, facecolor="white", framealpha=0.95)

    # Bottom status footer
    ax_bot = fig.add_axes([0.02, 0.01, 0.96, 0.11])
    ax_bot.set_xlim(0, 1)
    ax_bot.set_ylim(0, 1)
    ax_bot.axis("off")
    ax_bot.text(
        0.5,
        0.66,
        f"Controls: WA re-encode (0 FP) · Real H0/01.wav SNR {report['enf_h0_snr_db']:.1f} dB (inconclusive) · Slang FN=1 ('2 peti')",
        color=SLATE,
        fontsize=6.1,
        fontweight="bold",
        ha="center",
        va="center",
    )
    ax_bot.text(
        0.5,
        0.24,
        "Measured prototype results · Real ENF-WHU-Dataset (MIT) and zero-PII Case-SYN-001",
        color=MUTED,
        fontsize=6.2,
        fontweight="bold",
        ha="center",
        va="center",
    )

    out = ASSETS_DIR / "benchmark_chart.png"
    fig.savefig(out, dpi=300, facecolor="#FFFFFF")
    plt.close(fig)
    return out


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    report = json.loads(REPORT_PATH.read_text(encoding="utf-8"))
    p1 = make_workbench_mockup(report)
    p2 = make_arch_pipeline()
    p3 = make_benchmark_chart(report)
    print("Generated charts:", p1, p2, p3, sep="\n  ")


if __name__ == "__main__":
    main()
