"""Tests for collapsed Indian 50 Hz grid reference and GPU-trained ENF AI screener."""

from __future__ import annotations

import csv
import sys
from pathlib import Path

import numpy as np

PROTOTYPE_DIR = Path(__file__).resolve().parents[1]
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from enf_ai import MODEL_PATH, screen_enf_splice_ai


def test_india_grid_ref_csv_integrity() -> None:
    csv_path = PROTOTYPE_DIR / "data" / "india_grid_ref_20261222.csv"
    assert csv_path.exists(), "india_grid_ref_20261222.csv missing"
    with csv_path.open("r", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) >= 6000
    freqs = [float(r["grid_freq_hz"]) for r in rows]
    assert 49.8 <= min(freqs) <= 50.2
    assert 49.8 <= max(freqs) <= 50.2
    assert any(r["source_phones"] == "PHONE1+PHONE2" for r in rows)


def test_reference_free_splice_1dcnn_separates_clean_vs_cut() -> None:
    if not MODEL_PATH.exists():
        return
    t = np.linspace(0, 2 * np.pi, 40)
    clean_f = (50.0 + 0.015 * np.sin(t)).tolist()
    snrs = [24.0] * 40
    spliced_f = clean_f[:20] + [v + 0.08 for v in clean_f[20:]]

    res_clean = screen_enf_splice_ai(clean_f, snrs)
    res_spliced = screen_enf_splice_ai(spliced_f, snrs)
    assert res_clean["available"] is True
    assert res_spliced["max_splice_prob"] > res_clean["max_splice_prob"]
    assert res_spliced["max_splice_prob"] >= 0.65
