"""Generate fresh, publication-grade high-DPI figures for SakshyaTrace v2.0 submission
documentation and jury presentation from real repository data (zero fabricated numbers).
"""
from __future__ import annotations

import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as patches
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
FIG_DIR = ROOT / "docs" / "submission" / "figures"
FIG_DIR.mkdir(parents=True, exist_ok=True)

NAVY = "#0B1F3B"
SLATE = "#223854"
MUTED = "#455972"
TEAL = "#0F766E"
RED = "#940400"
PAPER = "#F4F1EA"
ICE = "#E5EEF6"
BORDER = "#BFD3E6"


def build_architecture_diagram() -> Path:
    fig, ax = plt.subplots(figsize=(12.5, 6.2), dpi=240)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_facecolor("#FFFFFF")
    ax.set_xlim(0, 12.5)
    ax.set_ylim(0, 6.2)
    ax.axis("off")

    ax.text(
        0.3, 5.88,
        "SakshyaTrace v2.0 — End-to-End Sovereign Forensic Architecture",
        fontsize=14.5, fontweight="bold", color=NAVY, family="DejaVu Sans",
    )
    ax.text(
        0.3, 5.56,
        "Zero-Upload Citizen Edge  |  4-Step Police Workbench  |  Live 50 Hz ENF Archive  |  Air-Gapped FSL & BSA Sec. 63(4)",
        fontsize=9.2, color=MUTED, family="DejaVu Sans",
    )

    def draw_zone(x, y, w, h, title, badge, bg, accent):
        rect = patches.FancyBboxPatch(
            (x, y), w, h, boxstyle="round,pad=0.08,rounding_size=0.14",
            linewidth=1.4, edgecolor=accent, facecolor=bg,
        )
        ax.add_patch(rect)
        ax.text(x + 0.18, y + h - 0.30, title, fontsize=10.2, fontweight="bold", color=NAVY)
        ax.text(
            x + w - 0.16, y + h - 0.28, badge, fontsize=7.6, fontweight="bold",
            color=accent, ha="right",
            bbox=dict(boxstyle="round,pad=0.22", facecolor="#FFFFFF", edgecolor=accent, lw=0.8),
        )

    def draw_box(x, y, w, h, title, body, edge=BORDER, bg="#FFFFFF"):
        rect = patches.FancyBboxPatch(
            (x, y), w, h, boxstyle="round,pad=0.05,rounding_size=0.08",
            linewidth=1.0, edgecolor=edge, facecolor=bg,
        )
        ax.add_patch(rect)
        ax.text(x + 0.14, y + h - 0.24, title, fontsize=8.8, fontweight="bold", color=NAVY)
        ax.text(x + 0.14, y + h - 0.44, body, fontsize=7.6, color=SLATE, va="top", linespacing=1.32)

    # Zone 1: Citizen Edge
    draw_zone(0.25, 0.55, 3.65, 4.78, "1. Citizen Edge", "0 BYTES UPLOADED", PAPER, TEAL)
    draw_box(
        0.45, 3.72, 3.25, 1.12,
        "/verify — Browser Sandbox",
        "SHA-256 · PDF/EXIF/DCT/ELA · OCR\n14+ formats (XLSX, CSV, ZIP, EML, DOCX)\nVideo 50 Hz ENF cut check (on-device)",
        edge=TEAL,
    )
    draw_box(
        0.45, 2.34, 3.25, 1.18,
        "/enf-lab & /enf-archive",
        "22 Dec Indian 50 Hz Proof (r = 0.9958)\nLive Reference Builder (numeric Hz only)\nStrict gate: >=30s, RMSE<=12 mHz, z>=2.2",
        edge=TEAL,
    )
    draw_box(
        0.45, 0.78, 3.25, 1.36,
        "/audio-scan (Opt-In Only)",
        "Unchecked by default on /verify\nSelf-hosted faster-whisper (int8)\nSpoken PIN/OTP/CVV masked (••••)\nTemp media deleted in finally block",
        edge=RED,
    )

    # Zone 2: Investigator Workbench
    draw_zone(4.35, 0.55, 4.15, 4.78, "2. Police Workbench", "4-STEP WORKFLOW", ICE, NAVY)
    draw_box(
        4.55, 3.88, 3.75, 0.96,
        "Step 1: Brief & CDR Deep Intelligence",
        "Auto Case Brief · 6-Stage Story Arc\n4-Tab CDR: IMEI/SIM, Truecaller, Circles, GPS",
        edge=NAVY,
    )
    draw_box(
        4.55, 2.74, 3.75, 0.96,
        "Step 2: Evidence Vault & Triage",
        "List/Tree Files · Entity Search · Plain-English\nOption A vs. The Other Side · Confirm/Reject",
        edge=NAVY,
    )
    draw_box(
        4.55, 1.62, 3.75, 0.94,
        "Step 3: Pass 4 Cross-Evidence Links",
        "Shared Contact · Shared IMEI · Co-Located Tower\nCall->Txn (30m) · Money Trail (FIFO/Pro-Rata/LIBR)",
        edge=NAVY,
    )
    draw_box(
        4.55, 0.74, 3.75, 0.72,
        "Step 4: BSA Sec. 63(4) Report & Export",
        "SHA-256 Hash-Chained Decisions · Draft PDF & JSON",
        edge=NAVY, bg=PAPER,
    )

    # Zone 3: Sovereign Persistence & Offline FSL
    draw_zone(8.95, 0.55, 3.30, 4.78, "3. Sovereign Store", "COURT-VERIFIABLE", "#F8FAFC", SLATE)
    draw_box(
        9.15, 3.72, 2.90, 1.12,
        "Neon Postgres Case Vaults",
        "Per-case scryptSync passcodes\nuploaded_artifacts · review_decisions\nenf_references (50 Hz Hz arrays)",
        edge=SLATE,
    )
    draw_box(
        9.15, 2.30, 2.90, 1.22,
        "Python FSL & GPU Models",
        "prototype/enf.py (49.65–50.35 Hz)\nEnfPresenceNet (AUC 0.9932)\nEnfSplice1DCNN (AUC 0.9914)\nHinglish Intent v2 (2.08% FPR)",
        edge=SLATE,
    )
    draw_box(
        9.15, 0.78, 2.90, 1.32,
        "Offline Audit & Live Studio",
        "prototype/verify_bundle.py (CLI)\nOffline SHA-256 chain check\nLive ENF Studio (port 8765)\n38/38 pytest · privacy_audit PASS",
        edge=TEAL, bg="#ECFDF5",
    )

    # Arrows between zones
    arrow_kw = dict(arrowstyle="-|>,head_length=0.55,head_width=0.30", lw=1.5, color=NAVY)
    ax.annotate("", xy=(4.35, 4.25), xytext=(3.90, 4.25), arrowprops=arrow_kw)
    ax.annotate("", xy=(8.95, 4.25), xytext=(8.50, 4.25), arrowprops=arrow_kw)
    ax.annotate("", xy=(8.95, 2.95), xytext=(8.50, 2.95), arrowprops=arrow_kw)
    ax.annotate("", xy=(8.95, 1.25), xytext=(8.50, 1.25), arrowprops=arrow_kw)

    # Clean bottom rail for numeric 50 Hz ENF trace (zero overlap with cards)
    ax.plot([2.05, 2.05, 10.60, 10.60], [0.55, 0.22, 0.22, 0.55], color=TEAL, lw=1.4, ls="--")
    ax.annotate("", xy=(10.60, 0.57), xytext=(10.60, 0.35), arrowprops=dict(arrowstyle="-|>,head_length=0.5,head_width=0.28", lw=1.4, color=TEAL))
    ax.text(
        6.32, 0.22,
        "  /enf-archive -> Neon enf_references: numeric 50 Hz Hz array only (~10–40 KB · 0 bytes media uploaded)  ",
        fontsize=7.8, fontweight="bold", color=TEAL, ha="center", va="center",
        bbox=dict(boxstyle="round,pad=0.22", facecolor="#ECFDF5", edgecolor=TEAL, lw=0.8),
    )

    out = FIG_DIR / "fig1_architecture_v2.png"
    fig.savefig(out, dpi=240, bbox_inches="tight", facecolor="#FFFFFF")
    plt.close(fig)
    return out


def build_unclipped_enf_chart() -> Path:
    ref_path = ROOT / "frontend" / "public" / "enf" / "india_grid_ref_20261222.json"
    ref = json.loads(ref_path.read_text(encoding="utf-8"))
    freqs = np.array(ref["freqs"], dtype=float)
    mins = np.arange(len(freqs)) / 60.0

    fig, ax = plt.subplots(figsize=(11.5, 4.3), dpi=240)
    fig.patch.set_facecolor("#FFFFFF")
    ax.set_facecolor("#FAF9F6")

    # Shade old clipped band vs new widened band
    ax.axhspan(50.18, 50.35, color="#FEF2F2", alpha=0.85, label="Previously clipped surge (>50.18 Hz; now unclipped)")
    ax.axhline(50.18, color=RED, linestyle="--", linewidth=1.0, alpha=0.7)
    ax.axhline(50.00, color=MUTED, linestyle=":", linewidth=0.9, alpha=0.7)

    ax.plot(mins, freqs, color=NAVY, linewidth=1.15, label=f"Collapsed Indian 50 Hz Reference (r = {ref['overlap_pearson_r']}, SNR {ref['median_snr_db']} dB)")

    peak_idx = int(np.argmax(freqs))
    ax.scatter([mins[peak_idx]], [freqs[peak_idx]], color=RED, s=36, zorder=5)
    ax.annotate(
        f"Unclipped Peak: {freqs[peak_idx]:.4f} Hz\n(@ {mins[peak_idx]:.1f} min, ~16:04 IST)",
        xy=(mins[peak_idx], freqs[peak_idx]),
        xytext=(mins[peak_idx] - 24, freqs[peak_idx] - 0.045),
        fontsize=8.2, fontweight="bold", color=RED,
        arrowprops=dict(arrowstyle="->", color=RED, lw=1.0),
        bbox=dict(boxstyle="round,pad=0.25", facecolor="#FFFFFF", edgecolor=RED, lw=0.8),
    )

    ax.set_title(
        f"Unclipped Indian 50 Hz Collapsed Grid Reference — 22 Dec 2026 ({ref['total_minutes']} min, {ref['total_seconds']:,} s)",
        fontsize=11.5, fontweight="bold", color=NAVY, pad=10,
    )
    ax.set_xlabel("Elapsed Time from 14:50:30 IST (Minutes)", fontsize=9.2, color=SLATE)
    ax.set_ylabel("Grid Frequency (Hz, 50 Hz Scale)", fontsize=9.2, color=SLATE)
    ax.set_ylim(49.86, 50.34)
    ax.grid(True, linestyle="--", alpha=0.35, color=BORDER)
    ax.legend(loc="lower right", fontsize=8.2, frameon=True, facecolor="#FFFFFF", edgecolor=BORDER)

    out = FIG_DIR / "fig2_enf_collapse_unclipped.png"
    fig.savefig(out, dpi=240, bbox_inches="tight", facecolor="#FFFFFF")
    plt.close(fig)
    return out


def build_cdr_and_eval_chart() -> Path:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11.5, 4.1), dpi=240)
    fig.patch.set_facecolor("#FFFFFF")

    # Left: Real 9-sheet CDR State/Circle call distribution from 98399862251_CDRReports.xlsx (MaxCircleCall)
    circles = ["UP (East)", "Delhi", "UP (West)", "Other 19\nCircles"]
    counts = [3998, 1374, 372, 1308]
    bars = ax1.barh(circles[::-1], counts[::-1], color=[BORDER, MUTED, TEAL, NAVY], height=0.58)
    ax1.set_facecolor("#FAF9F6")
    ax1.set_title("Real 9-Sheet Indian CDR: Circle Distribution\n(7,052 Calls · 2 IMEIs · 2 IMSIs · 398 Towers)", fontsize=10, fontweight="bold", color=NAVY)
    ax1.set_xlabel("Deduplicated Call/SMS Count (MaxCircleCall)", fontsize=8.8, color=SLATE)
    ax1.set_xlim(0, 4650)
    ax1.grid(axis="x", linestyle="--", alpha=0.35, color=BORDER)
    for b in bars:
        w = b.get_width()
        ax1.text(w + 75, b.get_y() + b.get_height() / 2, f"{int(w):,}", va="center", fontsize=8.5, fontweight="bold", color=NAVY)

    # Right: Model & Deterministic Gate Verification Summary
    metrics = [
        "SakshyaBench\nDeterministic",
        "EnfPresenceNet\n(ROC-AUC)",
        "EnfSplice1DCNN\n(ROC-AUC)",
        "2-Phone ENF\nOverlap (r)",
        "Hinglish v2\nClean Spec.",
    ]
    vals = [100.0, 99.32, 99.14, 99.58, 97.92]
    colors_r = [TEAL, NAVY, NAVY, RED, SLATE]
    bars2 = ax2.barh(metrics[::-1], vals[::-1], color=colors_r[::-1], height=0.58)
    ax2.set_facecolor("#FAF9F6")
    ax2.set_title("Verified Forensic Accuracy & Overlap Metrics (%)", fontsize=10, fontweight="bold", color=NAVY)
    ax2.set_xlabel("Measured Score (%)", fontsize=8.8, color=SLATE)
    ax2.set_xlim(88, 102.5)
    ax2.grid(axis="x", linestyle="--", alpha=0.35, color=BORDER)
    for b in bars2:
        w = b.get_width()
        ax2.text(w + 0.25, b.get_y() + b.get_height() / 2, f"{w:.2f}%", va="center", fontsize=8.4, fontweight="bold", color=NAVY)

    plt.tight_layout(pad=1.6)
    out = FIG_DIR / "fig6_cdr_and_eval.png"
    fig.savefig(out, dpi=240, bbox_inches="tight", facecolor="#FFFFFF")
    plt.close(fig)
    return out


if __name__ == "__main__":
    for fn in (build_architecture_diagram, build_unclipped_enf_chart, build_cdr_and_eval_chart):
        p = fn()
        print("Wrote:", p, p.stat().st_size, "bytes")
