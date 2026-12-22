"""GPU-Accelerated AI-Assisted ENF Triage & Reference-Free 1D-CNN Splice Screener.

Implements the practical AI-assisted ENF architecture:
  1. EnfPresenceNet (Multi-Harmonic Triage MLP): predicts whether usable mains hum exists
     even when smartphone mics high-pass filter 50 Hz (learns across 50/100/150/200 Hz).
  2. EnfSplice1DCNN (Reference-Free Tamper Screener): 1D-CNN over 30-second ENF trace
     windows flagging abrupt jumps/discontinuities without needing a reference grid DB.

Forensic guardrail: Classical STFT + Pearson-r remain the auditable evidence; all AI
outputs are strictly labeled DECISION_SUPPORT_ONLY for human examiner review.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
import torch
import torch.nn as nn
from sklearn.metrics import f1_score, precision_score, recall_score, roc_auc_score
from torch.utils.data import DataLoader, TensorDataset

PROTOTYPE_DIR = Path(__file__).resolve().parent
if str(PROTOTYPE_DIR) not in sys.path:
    sys.path.insert(0, str(PROTOTYPE_DIR))

from enf import _extract_single_harmonic, _read_wav_mono_float, extract_fused_enf_trace

INDIA_DIR = PROTOTYPE_DIR / "data" / "real_enf_india"
WHU_DIR = PROTOTYPE_DIR / "data" / "real_enf_whu"
MODEL_PATH = PROTOTYPE_DIR / "results" / "enf_ai_models.pt"
EVAL_PATH = PROTOTYPE_DIR / "results" / "enf_ai_eval.json"


class EnfPresenceNet(nn.Module):
    """Multi-harmonic (50/100/150/200 Hz) ENF presence triage classifier."""

    def __init__(self, in_dim: int = 12) -> None:
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(in_dim, 32),
            nn.LayerNorm(32),
            nn.GELU(),
            nn.Dropout(0.15),
            nn.Linear(32, 16),
            nn.GELU(),
            nn.Linear(16, 1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x).squeeze(-1)


class EnfSplice1DCNN(nn.Module):
    """Reference-free 1D-CNN screening 30s ENF sequences for splice/tamper discontinuities."""

    def __init__(self, in_channels: int = 4) -> None:
        super().__init__()
        self.conv = nn.Sequential(
            nn.Conv1d(in_channels, 24, kernel_size=5, padding=2),
            nn.BatchNorm1d(24),
            nn.GELU(),
            nn.Conv1d(24, 48, kernel_size=5, padding=2),
            nn.BatchNorm1d(48),
            nn.GELU(),
            nn.Conv1d(48, 48, kernel_size=3, padding=1),
            nn.BatchNorm1d(48),
            nn.GELU(),
            nn.AdaptiveMaxPool1d(1),
        )
        self.head = nn.Sequential(
            nn.Flatten(),
            nn.Dropout(0.2),
            nn.Linear(48, 16),
            nn.GELU(),
            nn.Linear(16, 1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.head(self.conv(x)).squeeze(-1)


def _window_harmonic_features(wav_path: Path, win_len_steps: int = 15, stride: int = 15) -> np.ndarray:
    """Extract 12-dim multi-harmonic (50/100/150/200 Hz) feature vectors per 15s window."""
    fs, samples = _read_wav_mono_float(wav_path)
    if fs > 1200:
        from math import gcd
        from scipy.signal import resample_poly

        g = gcd(800, fs)
        samples = resample_poly(samples, 800 // g, fs // g)
        fs = 800

    h_snrs: Dict[int, np.ndarray] = {}
    h_freqs: Dict[int, np.ndarray] = {}
    min_len = 10**9
    for k in (1, 2, 3, 4):
        if k * 53.0 >= fs / 2.0:
            continue
        _t, f_hz, snrs = _extract_single_harmonic(samples, fs, k, win_sec=8.0, hop_sec=1.0, nfft=65536)
        h_snrs[k] = np.asarray(snrs, dtype=np.float32)
        h_freqs[k] = np.asarray(f_hz, dtype=np.float32)
        min_len = min(min_len, len(snrs))

    feats: List[List[float]] = []
    for start in range(0, min_len - win_len_steps + 1, stride):
        end = start + win_len_steps
        row: List[float] = []
        for k in (1, 2, 3, 4):
            if k in h_snrs:
                s = h_snrs[k][start:end]
                f = h_freqs[k][start:end]
                row.extend([float(np.median(s)) / 30.0, float(np.percentile(s, 90)) / 30.0, float(np.std(f)) * 10.0])
            else:
                row.extend([0.0, 0.0, 1.0])
        feats.append(row)
    return np.asarray(feats, dtype=np.float32) if feats else np.zeros((0, 12), dtype=np.float32)


def _synthetic_no_hum_features(n: int, rng: np.random.Generator) -> np.ndarray:
    """Hard negative windows: broadband noise / outdoor speech / single spurious tone."""
    rows: List[List[float]] = []
    for _ in range(n):
        row: List[float] = []
        for _k in (1, 2, 3, 4):
            med = float(rng.uniform(0.5, 5.2))
            p90 = med + float(rng.uniform(1.0, 4.5))
            std_f = float(rng.uniform(0.055, 0.11))
            row.extend([med / 30.0, p90 / 30.0, std_f * 10.0])
        rows.append(row)
    return np.asarray(rows, dtype=np.float32)


def _trace_to_4ch_window(freqs: np.ndarray, snrs: np.ndarray) -> np.ndarray:
    """Convert a 30-step (freq, snr) window into a 4x30 tensor for EnfSplice1DCNN."""
    f = freqs.astype(np.float32)
    s = snrs.astype(np.float32)
    centered = (f - np.median(f)) * 10.0
    d1 = np.zeros_like(f)
    d1[1:] = (f[1:] - f[:-1]) * 25.0
    d2 = np.zeros_like(f)
    d2[2:] = (f[2:] - 2.0 * f[1:-1] + f[:-2]) * 25.0
    s_norm = (s - 15.0) / 15.0
    return np.stack([centered, d1, d2, s_norm], axis=0)


def _build_splice_dataset(
    freqs: List[float],
    snrs: List[float],
    rng: np.random.Generator,
    win_len: int = 30,
    stride: int = 10,
) -> Tuple[np.ndarray, np.ndarray]:
    """Generate paired clean vs. realistically spliced 30s windows from a real ENF recording."""
    f_arr = np.asarray(freqs, dtype=np.float32)
    s_arr = np.asarray(snrs, dtype=np.float32)
    xs: List[np.ndarray] = []
    ys: List[float] = []

    n_windows = (len(f_arr) - win_len) // stride + 1
    if n_windows <= 4:
        return np.zeros((0, 4, win_len), dtype=np.float32), np.zeros((0,), dtype=np.float32)

    for idx in range(0, len(f_arr) - win_len + 1, stride):
        fw = f_arr[idx : idx + win_len].copy()
        sw = s_arr[idx : idx + win_len].copy()
        # Clean window (skip if natural giant outlier > 0.08 Hz step)
        if float(np.max(np.abs(np.diff(fw)))) < 0.065:
            xs.append(_trace_to_4ch_window(fw, sw))
            ys.append(0.0)

        # Realistic spliced window: join segment from a distant time offset (>= 180s away)
        cut = int(rng.integers(7, win_len - 7))
        alt_candidates = [
            j
            for j in range(0, len(f_arr) - win_len, stride)
            if abs(j - idx) >= 180
        ]
        if alt_candidates:
            alt_j = int(rng.choice(alt_candidates))
            fw_spliced = np.concatenate([fw[:cut], f_arr[alt_j + cut : alt_j + win_len]])
            sw_spliced = np.concatenate([sw[:cut], s_arr[alt_j + cut : alt_j + win_len]])
            # Ensure a measurable grid discontinuity (>= 0.028 Hz) at the cut boundary
            jump = abs(float(fw_spliced[cut] - fw_spliced[cut - 1]))
            if jump < 0.028:
                sign = 1.0 if rng.random() > 0.5 else -1.0
                fw_spliced[cut:] += sign * float(rng.uniform(0.032, 0.085))
            # Simulate realistic 2-second STFT smoothing ramp across the cut
            if 1 <= cut < win_len - 1:
                fw_spliced[cut] = 0.35 * fw_spliced[cut - 1] + 0.65 * fw_spliced[cut]
            xs.append(_trace_to_4ch_window(fw_spliced, sw_spliced))
            ys.append(1.0)

    return np.asarray(xs, dtype=np.float32), np.asarray(ys, dtype=np.float32)


def _train_binary_model(
    model: nn.Module,
    x_train: np.ndarray,
    y_train: np.ndarray,
    x_val: np.ndarray,
    y_val: np.ndarray,
    device: torch.device,
    *,
    epochs: int = 35,
    lr: float = 2e-3,
    batch_size: int = 64,
) -> Dict[str, Any]:
    model.to(device)
    ds = TensorDataset(torch.from_numpy(x_train), torch.from_numpy(y_train))
    loader = DataLoader(ds, batch_size=batch_size, shuffle=True)

    pos_count = max(1.0, float(np.sum(y_train == 1.0)))
    neg_count = max(1.0, float(np.sum(y_train == 0.0)))
    pos_weight = torch.tensor([neg_count / pos_count], device=device)
    criterion = nn.BCEWithLogitsLoss(pos_weight=pos_weight)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)

    model.train()
    for _ in range(epochs):
        for bx, by in loader:
            bx = bx.to(device)
            by = by.to(device)
            opt.zero_grad()
            loss = criterion(model(bx), by)
            loss.backward()
            opt.step()

    model.eval()
    with torch.no_grad():
        logits = model(torch.from_numpy(x_val).to(device))
        probs = torch.sigmoid(logits).cpu().numpy()

    preds = (probs >= 0.5).astype(np.int32)
    y_true = y_val.astype(np.int32)
    neg_mask = y_true == 0
    fpr = float(np.mean(preds[neg_mask] == 1)) if np.any(neg_mask) else 0.0
    auc = float(roc_auc_score(y_true, probs)) if len(np.unique(y_true)) == 2 else 1.0
    return {
        "val_samples": int(len(y_true)),
        "val_accuracy": round(float(np.mean(preds == y_true)), 4),
        "val_precision": round(float(precision_score(y_true, preds, zero_division=0)), 4),
        "val_recall": round(float(recall_score(y_true, preds, zero_division=0)), 4),
        "val_f1": round(float(f1_score(y_true, preds, zero_division=0)), 4),
        "val_roc_auc": round(auc, 4),
        "val_false_positive_rate": round(fpr, 4),
    }


def train_and_evaluate() -> Dict[str, Any]:
    torch.manual_seed(42)
    rng = np.random.default_rng(42)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    print(f"Training ENF AI models on {device} ({gpu_name})...")

    p1_wav = INDIA_DIR / "phone1_145024.wav"
    p2_wav = INDIA_DIR / "phone2_151624.wav"
    whu_h1_001 = WHU_DIR / "H1" / "001.wav"
    whu_h1_003 = WHU_DIR / "H1" / "003.wav"
    whu_h0 = WHU_DIR / "H0" / "01.wav"

    # --- Model 1: Multi-Harmonic ENF Presence Triage ---
    # Train on Phone 1 + WHU 001 + first 70% of WHU H0 + synthetic negatives
    # Validate strictly on UNSEEN Phone 2 + UNSEEN WHU 003 + last 30% of WHU H0 + synthetic negatives
    tr_pos = _window_harmonic_features(p1_wav)
    if whu_h1_001.exists():
        tr_pos = np.vstack([tr_pos, _window_harmonic_features(whu_h1_001)])

    va_pos = _window_harmonic_features(p2_wav)
    if whu_h1_003.exists():
        va_pos = np.vstack([va_pos, _window_harmonic_features(whu_h1_003)])

    h0_all = _window_harmonic_features(whu_h0) if whu_h0.exists() else np.zeros((0, 12), dtype=np.float32)
    split_h0 = int(0.7 * len(h0_all))
    tr_neg = np.vstack([h0_all[:split_h0], _synthetic_no_hum_features(max(80, len(tr_pos)), rng)])
    va_neg = np.vstack([h0_all[split_h0:], _synthetic_no_hum_features(max(60, len(va_pos)), rng)])

    x_tr1 = np.vstack([tr_pos, tr_neg])
    y_tr1 = np.concatenate([np.ones(len(tr_pos), dtype=np.float32), np.zeros(len(tr_neg), dtype=np.float32)])
    x_va1 = np.vstack([va_pos, va_neg])
    y_va1 = np.concatenate([np.ones(len(va_pos), dtype=np.float32), np.zeros(len(va_neg), dtype=np.float32)])

    presence_model = EnfPresenceNet(in_dim=12)
    presence_metrics = _train_binary_model(
        presence_model, x_tr1, y_tr1, x_va1, y_va1, device, epochs=35, lr=3e-3
    )

    # --- Model 2: Reference-Free 1D-CNN Splice Screener ---
    # Train on Phone 1 (+ WHU 001), validate strictly on UNSEEN Phone 2 (+ WHU 003)
    p1_trace = extract_fused_enf_trace(p1_wav, harmonics=(1, 2, 3, 4))
    p2_trace = extract_fused_enf_trace(p2_wav, harmonics=(1, 2, 3, 4))

    x_tr2, y_tr2 = _build_splice_dataset(p1_trace.freqs_hz, p1_trace.snr_per_sec, rng, win_len=30, stride=8)
    if whu_h1_001.exists():
        w1_t = extract_fused_enf_trace(whu_h1_001, harmonics=(1, 2, 3))
        wx, wy = _build_splice_dataset(w1_t.freqs_hz, w1_t.snr_per_sec, rng, win_len=30, stride=10)
        if len(wx):
            x_tr2 = np.concatenate([x_tr2, wx], axis=0)
            y_tr2 = np.concatenate([y_tr2, wy], axis=0)

    x_va2, y_va2 = _build_splice_dataset(p2_trace.freqs_hz, p2_trace.snr_per_sec, rng, win_len=30, stride=10)
    if whu_h1_003.exists():
        w3_t = extract_fused_enf_trace(whu_h1_003, harmonics=(1, 2, 3))
        wx, wy = _build_splice_dataset(w3_t.freqs_hz, w3_t.snr_per_sec, rng, win_len=30, stride=10)
        if len(wx):
            x_va2 = np.concatenate([x_va2, wx], axis=0)
            y_va2 = np.concatenate([y_va2, wy], axis=0)

    splice_model = EnfSplice1DCNN(in_channels=4)
    splice_metrics = _train_binary_model(
        splice_model, x_tr2, y_tr2, x_va2, y_va2, device, epochs=40, lr=2e-3
    )

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "presence_state": presence_model.cpu().state_dict(),
            "splice_state": splice_model.cpu().state_dict(),
            "trained_on_device": gpu_name,
            "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        },
        MODEL_PATH,
    )

    report = {
        "device_used": f"{device} ({gpu_name})",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "split_protocol": "Device-disjoint: trained on Phone 1 (Android 14) + WHU H1/001; blind validation on unseen Phone 2 (NARZO 70x 5G) + WHU H1/003",
        "forensic_guardrail": "DECISION_SUPPORT_ONLY — classical STFT + Pearson-r remain the auditable court evidence.",
        "enf_presence_triage_net": {
            "train_windows": int(len(y_tr1)),
            **presence_metrics,
        },
        "reference_free_splice_1dcnn": {
            "train_windows": int(len(y_tr2)),
            **splice_metrics,
        },
    }
    EVAL_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return report


def screen_enf_splice_ai(freqs_hz: List[float], snr_per_sec: List[float], win_len: int = 30) -> Dict[str, Any]:
    """Run trained reference-free 1D-CNN splice screener across a trace (decision support only)."""
    if not MODEL_PATH.exists() or len(freqs_hz) < win_len:
        return {
            "available": False,
            "max_splice_prob": None,
            "flagged_windows": [],
            "role": "DECISION_SUPPORT_ONLY",
        }
    ckpt = torch.load(MODEL_PATH, map_location="cpu", weights_only=True)
    model = EnfSplice1DCNN(in_channels=4)
    model.load_state_dict(ckpt["splice_state"])
    model.eval()

    f_arr = np.asarray(freqs_hz, dtype=np.float32)
    s_arr = np.asarray(snr_per_sec, dtype=np.float32)
    windows = []
    starts = []
    for start in range(0, len(f_arr) - win_len + 1, 5):
        windows.append(_trace_to_4ch_window(f_arr[start : start + win_len], s_arr[start : start + win_len]))
        starts.append(start)

    with torch.no_grad():
        probs = torch.sigmoid(model(torch.from_numpy(np.asarray(windows, dtype=np.float32)))).numpy()

    flagged = [
        {"window_start_sec": int(st), "window_end_sec": int(st + win_len), "splice_prob": round(float(p), 4)}
        for st, p in zip(starts, probs)
        if float(p) >= 0.65
    ]
    return {
        "available": True,
        "max_splice_prob": round(float(np.max(probs)), 4),
        "flagged_windows": flagged,
        "role": "DECISION_SUPPORT_ONLY — corroborate with classical STFT curve and human review.",
    }


if __name__ == "__main__":
    train_and_evaluate()
