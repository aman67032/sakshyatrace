"""ENF validation harness (SYNTHETIC corpus).

Measures false-positive / false-negative behaviour of the splice detector and the
UNCERTAIN gate across SNR levels. This is NOT a substitute for a lab-validated
corpus of real recordings; it quantifies the detector's operating envelope.

Run: python prototype/validate_enf.py [--n 20]
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from enf import assess_enf, detect_enf_splices, detect_phase_breaks, extract_enf_trace  # noqa: E402

FS = 8000
DUR = 120


def _freq_walk(rng, n_ctrl, mean=50.0):
    f = np.empty(n_ctrl)
    f[0] = mean + rng.normal(0, 0.02)
    for i in range(1, n_ctrl):
        f[i] = f[i - 1] + 0.15 * (mean - f[i - 1]) * 0.1 + rng.normal(0, 0.0025)
    return f


def _synth(freq_ctrl, snr_db, rng, ctrl_hz=10):
    t = np.arange(int(len(freq_ctrl) / ctrl_hz * FS)) / FS
    f = np.interp(t, np.arange(len(freq_ctrl)) / ctrl_hz, freq_ctrl)
    phase = 2 * np.pi * np.cumsum(f) / FS
    hum = np.sin(phase) + 0.5 * np.sin(2 * phase)
    sig_p = float(np.mean(hum**2))
    if snr_db is None:  # pure noise, no hum
        return rng.normal(0, 1.0, len(t))
    noise = rng.normal(0, np.sqrt(sig_p / (10 ** (snr_db / 10))), len(t))
    return hum + noise


def _write(path: Path, x):
    x = x / (np.max(np.abs(x)) + 1e-9) * 0.8
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(FS)
        w.writeframes((x * 32767).astype("<i2").tobytes())


def _run(path: Path):
    """Return (freq_only_verdict, phase_only_flag, combined_verdict)."""
    tr = extract_enf_trace(path)
    sp = detect_enf_splices(tr.times_sec, tr.freqs_hz)
    a = assess_enf(tr, sp)
    if a["verdict"] == "UNCERTAIN":
        return a["verdict"], False, a["verdict"]
    pb = detect_phase_breaks(path, tr.harmonic_used_hz // 50, float(np.median(tr.freqs_hz)))
    comb = "CANDIDATE_SPLICE" if (sp or pb) else "CONSISTENT"
    return a["verdict"], bool(pb), comb


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=20)
    ap.add_argument("--out", default=str(Path(__file__).parent / "results" / "enf_validation_report.json"))
    a = ap.parse_args()
    rng = np.random.default_rng(20261219)
    n_ctrl = DUR * 10
    report = {"corpus": "SYNTHETIC (not lab-validated)", "clip_sec": DUR, "fs_hz": FS, "n_per_cell": a.n, "cells": []}
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        for snr in (30, 20, 10, 0):
            cell = {"snr_db": snr}
            # genuine: untouched
            fp = fp_f = unc_g = 0
            for _ in range(a.n):
                _write(td / "g.wav", _synth(_freq_walk(rng, n_ctrl), snr, rng))
                vf, vp, vc = _run(td / "g.wav")
                fp += vc == "CANDIDATE_SPLICE"
                fp_f += vf == "CANDIDATE_SPLICE"
                unc_g += vc == "UNCERTAIN"
            # spliced: 25 s deleted from middle of a longer walk (realistic cut)
            det = det_f = unc_s = 0
            for _ in range(a.n):
                # cut the WAVEFORM (25 s removed): phase is not preserved across the join
                full = _synth(_freq_walk(rng, n_ctrl + 250), snr, rng)
                a0, a1 = (n_ctrl // 2) * FS // 10, (n_ctrl // 2 + 250) * FS // 10
                _write(td / "s.wav", np.concatenate([full[:a0], full[a1:]]))
                vf, vp, vc = _run(td / "s.wav")
                det += vc == "CANDIDATE_SPLICE"
                det_f += vf == "CANDIDATE_SPLICE"
                unc_s += vc == "UNCERTAIN"
            # foreign insert: second half from an independent recording (offset mean)
            fdet = fdet_f = 0
            for _ in range(a.n):
                w1 = _freq_walk(rng, n_ctrl // 2, 49.98)
                w2 = _freq_walk(rng, n_ctrl // 2, 50.06)
                _write(td / "f.wav", np.concatenate([_synth(w1, snr, rng), _synth(w2, snr, rng)]))
                vf, vp, vc = _run(td / "f.wav")
                fdet += vc == "CANDIDATE_SPLICE"
                fdet_f += vf == "CANDIDATE_SPLICE"
            n = a.n
            cell.update(
                genuine_false_positive_rate=round(fp / n, 3),
                genuine_false_positive_rate_freq_only=round(fp_f / n, 3),
                deletion_splice_detection_rate_freq_only=round(det_f / n, 3),
                foreign_insert_detection_rate_freq_only=round(fdet_f / n, 3),
                genuine_uncertain_rate=round(unc_g / n, 3),
                deletion_splice_detection_rate=round(det / n, 3),
                deletion_splice_uncertain_rate=round(unc_s / n, 3),
                foreign_insert_detection_rate=round(fdet / n, 3),
            )
            report["cells"].append(cell)
            print(cell)
        # no-hum control
        nh = 0
        for _ in range(a.n):
            _write(td / "n.wav", _synth(np.zeros(n_ctrl), None, rng))
            nh += _run(td / "n.wav")[2] == "UNCERTAIN"
        report["no_hum_control_uncertain_rate"] = round(nh / a.n, 3)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("no-hum control UNCERTAIN rate:", report["no_hum_control_uncertain_rate"])
    print("wrote", a.out)


if __name__ == "__main__":
    main()
