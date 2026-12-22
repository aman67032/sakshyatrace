"""JPEG JFIF bitstream fingerprinting and 8x8 DCT Double-Quantization (DJPEG) forensics.

Recovers pre-WhatsApp compression history (primary quality Q1) and localizes pre-WhatsApp
spliced/edited patches (single-quantized blocks inside a double-quantized background)
even after APP1 EXIF/XMP metadata has been permanently stripped.
"""

from __future__ import annotations

import io
import math
import re
import struct
from typing import Any, Dict, List, Optional

import numpy as np
from PIL import Image

ZIGZAG = [
    (0, 0), (0, 1), (1, 0), (2, 0), (1, 1), (0, 2), (0, 3), (1, 2),
    (2, 1), (3, 0), (4, 0), (3, 1), (2, 2), (1, 3), (0, 4), (0, 5),
    (1, 4), (2, 3), (3, 2), (4, 1), (5, 0), (6, 0), (5, 1), (4, 2),
    (3, 3), (2, 4), (1, 5), (0, 6), (0, 7), (1, 6), (2, 5), (3, 4),
    (4, 3), (5, 2), (6, 1), (7, 0), (7, 1), (6, 2), (5, 3), (4, 4),
    (3, 5), (2, 6), (1, 7), (2, 7), (3, 6), (4, 5), (5, 4), (6, 3),
    (7, 2), (7, 3), (6, 4), (5, 5), (4, 6), (3, 7), (4, 7), (5, 6),
    (6, 5), (7, 4), (7, 5), (6, 6), (5, 7), (6, 7), (7, 6), (7, 7),
]

_STD_IJG_LUMA = np.array(
    [
        [16, 11, 10, 16, 24, 40, 51, 61],
        [12, 12, 14, 19, 26, 58, 60, 55],
        [14, 13, 16, 24, 40, 57, 69, 56],
        [14, 17, 22, 29, 51, 87, 80, 62],
        [18, 22, 37, 56, 68, 109, 103, 77],
        [24, 35, 55, 64, 81, 104, 113, 92],
        [49, 64, 78, 87, 103, 121, 120, 101],
        [72, 92, 95, 98, 112, 100, 103, 99],
    ],
    dtype=np.float64,
)

_ERF_VEC = np.vectorize(math.erf)
_EDITOR_BYTES_RE = re.compile(
    rb"(photoshop|canva|gimp|illustrator|lightroom|picsart|snapseed|8bim|figma|affinity)",
    re.IGNORECASE,
)


def ijg_luma_dqt(quality: int) -> np.ndarray:
    """Return standard IJG 8x8 luminance quantization matrix for Q in [1..100]."""
    scale = 5000.0 / quality if quality < 50 else 200.0 - 2.0 * quality
    q = np.floor((_STD_IJG_LUMA * scale + 50.0) / 100.0)
    return np.clip(q, 1, 255).astype(np.int32)


def estimate_ijg_quality_from_dqt(q2_mat: np.ndarray) -> int:
    """Fit closest IJG quality factor Q in [10..100] to an 8x8 luminance DQT."""
    best_q = 75
    best_err = 1e18
    for q in range(10, 101):
        err = float(np.mean(np.abs(ijg_luma_dqt(q).astype(np.float64) - q2_mat)))
        if err < best_err:
            best_err = err
            best_q = q
    return best_q


def inspect_jpeg_bitstream(raw: bytes, file_name: str = "") -> Dict[str, Any]:
    """Parse JPEG markers (APPn, DQT, SOF0/SOF2, chroma subsampling, EOI trailing bytes)."""
    if len(raw) < 4 or raw[:2] != b"\xff\xd8":
        return {"is_jpeg": False}

    i = 2
    markers: List[str] = []
    dqts: List[List[int]] = []
    sof_type = "UNKNOWN"
    width, height = 0, 0
    sampling: List[str] = []
    has_jfif = False
    has_exif_app1 = False
    has_xmp = False
    has_icc = False
    editor_hits: List[str] = []
    eoi_offset = len(raw)

    while i < len(raw) - 1:
        if raw[i] != 0xFF:
            i += 1
            continue
        while i < len(raw) and raw[i] == 0xFF:
            i += 1
        if i >= len(raw):
            break
        m = raw[i]
        i += 1
        if m == 0xD9:  # EOI
            markers.append("EOI")
            eoi_offset = i
            break
        if m == 0xDA:  # SOS
            markers.append("SOS")
            eoi_pos = raw.find(b"\xff\xd9", i)
            eoi_offset = eoi_pos + 2 if eoi_pos != -1 else len(raw)
            break
        if m in (0xD0, 0xD1, 0xD2, 0xD3, 0xD4, 0xD5, 0xD6, 0xD7, 0xD8, 0x01):
            continue
        if i + 2 > len(raw):
            break
        seg_len = struct.unpack(">H", raw[i : i + 2])[0]
        if seg_len < 2 or i + seg_len > len(raw):
            break
        payload = raw[i + 2 : i + seg_len]
        i += seg_len

        if 0xE0 <= m <= 0xEF or m == 0xFE:
            name = "COM" if m == 0xFE else f"APP{m - 0xE0}"
            markers.append(name)
            if m == 0xE0 and payload.startswith(b"JFIF"):
                has_jfif = True
            if m == 0xE1 and payload.startswith(b"Exif\x00\x00"):
                has_exif_app1 = True
            if m == 0xE1 and b"ns.adobe.com/xap" in payload:
                has_xmp = True
            if m == 0xE2 and payload.startswith(b"ICC_PROFILE"):
                has_icc = True
            for hit in _EDITOR_BYTES_RE.findall(payload):
                label = hit.decode("latin1", errors="ignore").lower()
                if label not in editor_hits:
                    editor_hits.append(label)
        elif m == 0xDB:
            markers.append("DQT")
            p = 0
            while p < len(payload):
                prec = payload[p] >> 4
                p += 1
                if prec == 0 and p + 64 <= len(payload):
                    dqts.append(list(payload[p : p + 64]))
                    p += 64
                elif prec != 0 and p + 128 <= len(payload):
                    dqts.append([struct.unpack(">H", payload[p + 2 * k : p + 2 * k + 2])[0] for k in range(64)])
                    p += 128
                else:
                    break
        elif m in (0xC0, 0xC2):
            sof_type = "SOF0_BASELINE" if m == 0xC0 else "SOF2_PROGRESSIVE"
            markers.append(sof_type)
            if len(payload) >= 6:
                _, height, width, ncomp = struct.unpack(">BHHB", payload[:6])
                for c in range(ncomp):
                    if 9 + 3 * c <= len(payload):
                        _, samp, _ = struct.unpack(">BBB", payload[6 + 3 * c : 9 + 3 * c])
                        sampling.append(f"{samp >> 4}x{samp & 0x0F}")

    chroma_subsampling = (
        "4:2:0"
        if sampling == ["2x2", "1x1", "1x1"]
        else "4:4:4"
        if sampling == ["1x1", "1x1", "1x1"]
        else "4:2:2"
        if sampling == ["2x1", "1x1", "1x1"]
        else "GRAYSCALE"
        if len(sampling) == 1
        else ",".join(sampling) or "UNKNOWN"
    )

    q2_est: Optional[int] = None
    q2_mat: Optional[np.ndarray] = None
    if dqts:
        q2_mat = np.zeros((8, 8), dtype=np.float64)
        for zz_idx, val in enumerate(dqts[0]):
            u, v = ZIGZAG[zz_idx]
            q2_mat[u, v] = val
        q2_est = estimate_ijg_quality_from_dqt(q2_mat)

    trailing_bytes = max(0, len(raw) - eoi_offset)
    claims_wa_name = bool(re.search(r"(?:^|[-_])wa\d+", file_name, re.IGNORECASE)) or (
        "whatsapp image" in file_name.lower()
    )

    spoof_reasons: List[str] = []
    container_notes: List[str] = []
    if editor_hits:
        spoof_reasons.append(f"Embedded editor/IRB marker ({', '.join(editor_hits)})")
    if claims_wa_name:
        if has_exif_app1 or has_xmp:
            container_notes.append(
                "Retains APP1 EXIF/XMP block despite -WA filename (possible 'Send as Document', iOS share, or unstripped copy)"
            )
        if chroma_subsampling == "4:4:4":
            spoof_reasons.append(
                f"Chroma subsampling is 4:4:4 (WhatsApp photo transcoder forces 4:2:0; 4:4:4 indicates direct editor/graphics export)"
            )
        elif chroma_subsampling == "4:2:2":
            container_notes.append(
                "Chroma subsampling is 4:2:2 (unusual for WhatsApp standard photos; verify if sent as Document)"
            )
        if q2_est is not None and q2_est >= 95:
            container_notes.append(
                f"Luminance DQT is near-lossless Q≈{q2_est} (verify whether sent as HD / Document or exported from an editor)"
            )
        if max(width, height) > 4200:
            container_notes.append(
                f"Dimensions {width}x{height} exceed WhatsApp HD 4096px ceiling (possible 'Send as Document' original)"
            )
    if trailing_bytes > 16:
        container_notes.append(
            f"{trailing_bytes} trailing bytes after JPEG EOI (0xFFD9) — common in Android Motion Photos/Ultra HDR or appended payloads"
        )

    wa_profile_compatible = (
        has_jfif
        and not editor_hits
        and chroma_subsampling in ("4:2:0", "GRAYSCALE")
        and (q2_est is None or 50 <= q2_est <= 94)
        and max(width, height) <= 4200
    )

    return {
        "is_jpeg": True,
        "markers": markers,
        "sof_type": sof_type,
        "width": width,
        "height": height,
        "chroma_subsampling": chroma_subsampling,
        "estimated_q2": q2_est,
        "luma_dqt_head": dqts[0][:16] if dqts else [],
        "has_jfif": has_jfif,
        "has_exif_app1": has_exif_app1,
        "has_xmp": has_xmp,
        "has_icc": has_icc,
        "editor_signatures": editor_hits,
        "trailing_bytes_after_eoi": trailing_bytes,
        "claims_wa_filename": claims_wa_name,
        "wa_profile_compatible": wa_profile_compatible,
        "spoof_reasons": spoof_reasons,
        "container_notes": container_notes,
        "_q2_mat": q2_mat,
    }


def _dct2_8x8(luma: np.ndarray) -> np.ndarray:
    n = 8
    k = np.arange(n)[:, None]
    x = np.arange(n)[None, :]
    c_mat = np.cos(np.pi * (2 * x + 1) * k / (2 * n))
    c_mat[0, :] *= math.sqrt(1.0 / n)
    c_mat[1:, :] *= math.sqrt(2.0 / n)
    h, w = luma.shape
    bh, bw = h // 8, w // 8
    cropped = luma[: bh * 8, : bw * 8] - 128.0
    blocks = cropped.reshape(bh, 8, bw, 8).transpose(0, 2, 1, 3)
    return np.einsum("ij,abjk,lk->abil", c_mat, blocks, c_mat)


def _norm_cdf(z: np.ndarray) -> np.ndarray:
    return 0.5 * (1.0 + _ERF_VEC(z / math.sqrt(2.0)))


def _dq_lut(hist: np.ndarray, q1: float, q2: float, c_max: int = 45, sigma: float = 0.85) -> np.ndarray:
    """Laplacian-envelope-normalized Bianchi & Piva (IEEE TIFS 2012) DQ/SQ likelihood ratio."""
    win = max(3, int(round(q1 / q2)) | 1)
    kernel = np.ones(win, dtype=np.float64) / win
    smooth = np.convolve(hist.astype(np.float64) + 0.5, kernel, mode="same")

    c_vals = np.arange(-c_max, c_max + 1, dtype=np.float64)[:, None]
    k_lim = int(math.ceil(((c_max + 2) * q2) / q1)) + 3
    k_vals = np.arange(-k_lim, k_lim + 1, dtype=np.float64)[None, :]
    k_in_c2 = np.clip(np.rint((k_vals * q1) / q2).astype(np.int32) + c_max, 0, 2 * c_max)
    env_at_k = smooth[k_in_c2]

    hi = ((c_vals + 0.5) * q2 - k_vals * q1) / sigma
    lo = ((c_vals - 0.5) * q2 - k_vals * q1) / sigma
    p_dq = (q1 / q2) * np.sum(env_at_k * (_norm_cdf(hi) - _norm_cdf(lo)), axis=1)
    p_sq = np.maximum(smooth, 1e-6)
    nz_mask = np.arange(-c_max, c_max + 1) != 0
    p_dq_n = p_dq / (np.sum(p_dq[nz_mask]) + 1e-12)
    p_sq_n = p_sq / (np.sum(p_sq[nz_mask]) + 1e-12)
    return np.clip(p_dq_n / (p_sq_n + 1e-12), 1e-2, 1e2)


def analyze_jpeg_forensics(raw: bytes, file_name: str = "") -> Dict[str, Any]:
    """Full JPEG container + DCT Double-Quantization history & splice-laundering analysis."""
    hdr = inspect_jpeg_bitstream(raw, file_name)
    q2_mat = hdr.pop("_q2_mat", None)
    if not hdr.get("is_jpeg") or q2_mat is None or hdr["estimated_q2"] is None:
        return {
            **hdr,
            "djpeg_detected": False,
            "dq_log_likelihood_gain": 0.0,
            "estimated_pre_wa_q1": None,
            "laundered_patch": None,
        }

    q2_est = int(hdr["estimated_q2"])
    try:
        with Image.open(io.BytesIO(raw)) as im:
            y_chan = np.asarray(im.convert("YCbCr"), dtype=np.float64)[:, :, 0]
    except Exception:
        return {
            **hdr,
            "djpeg_detected": False,
            "dq_log_likelihood_gain": 0.0,
            "estimated_pre_wa_q1": None,
            "laundered_patch": None,
        }

    # Cap DCT grid scan to central/top-left 2048x2048 for predictable sub-40ms latency
    y_chan = y_chan[:2048, :2048]
    bh, bw = y_chan.shape[0] // 8, y_chan.shape[1] // 8
    if bh < 12 or bw < 12:
        return {
            **hdr,
            "djpeg_detected": False,
            "dq_log_likelihood_gain": 0.0,
            "estimated_pre_wa_q1": None,
            "laundered_patch": None,
        }

    dct_blocks = _dct2_8x8(y_chan)
    c2 = np.rint(dct_blocks / q2_mat[None, None, :, :]).astype(np.int32)

    # Gate 1: Require genuine 2D block texture (excludes flat solid fills and pure 1D UI table borders)
    horiz_ac = np.sum(np.abs(c2[:, :, 0, 1:4]), axis=-1) + np.abs(c2[:, :, 1, 2])
    vert_ac = np.sum(np.abs(c2[:, :, 1:4, 0]), axis=-1) + np.abs(c2[:, :, 2, 1])
    diag_ac = np.abs(c2[:, :, 1, 1]) + np.abs(c2[:, :, 2, 2])
    textured_mask = (horiz_ac >= 2) & (vert_ac >= 2) & (diag_ac >= 1)
    n_textured = int(np.sum(textured_mask))

    if n_textured < 250:
        return {
            **hdr,
            "textured_blocks": n_textured,
            "djpeg_detected": False,
            "dq_log_likelihood_gain": 0.0,
            "estimated_pre_wa_q1": None,
            "laundered_patch": None,
        }

    ac_modes = [
        (0, 1), (1, 0), (1, 1), (0, 2), (2, 0),
        (1, 2), (2, 1), (0, 3), (3, 0), (2, 2),
        (1, 3), (3, 1),
    ]
    c_max = 45

    # Gate 2: Deduplicate identical low-frequency AC tuples so repeated UI glyphs cannot mimic a comb
    tex_indices = np.argwhere(textured_mask)
    sigs = np.stack([c2[tex_indices[:, 0], tex_indices[:, 1], u, v] for (u, v) in ac_modes], axis=-1)
    unique_sigs = np.unique(sigs, axis=0)
    if len(unique_sigs) < 200:
        return {
            **hdr,
            "textured_blocks": n_textured,
            "djpeg_detected": False,
            "dq_log_likelihood_gain": 0.0,
            "estimated_pre_wa_q1": None,
            "laundered_patch": None,
        }

    mode_hists: Dict[int, np.ndarray] = {}
    valid_modes: List[int] = []
    for m_idx in range(len(ac_modes)):
        vals = sigs[:, m_idx]
        clipped = vals[(vals != 0) & (np.abs(vals) <= c_max)]
        if len(clipped) >= 80 and len(np.unique(clipped)) >= 6:
            valid_modes.append(m_idx)
            all_c = vals[np.abs(vals) <= c_max]
            mode_hists[m_idx] = np.bincount(all_c + c_max, minlength=2 * c_max + 1)

    if len(valid_modes) < 4:
        return {
            **hdr,
            "textured_blocks": n_textured,
            "djpeg_detected": False,
            "dq_log_likelihood_gain": 0.0,
            "estimated_pre_wa_q1": None,
            "laundered_patch": None,
        }

    best_q1: Optional[int] = None
    best_gain = -1e18
    best_pos_modes = 0
    for cand_q1 in range(35, max(36, q2_est - 3)):
        q1_mat = ijg_luma_dqt(cand_q1)
        total_log_ll = 0.0
        total_obs = 0
        eval_modes = 0
        pos_modes = 0
        for m_idx in valid_modes:
            u, v = ac_modes[m_idx]
            q1 = float(q1_mat[u, v])
            q2 = float(q2_mat[u, v])
            if q1 <= q2 * 1.12:
                continue
            lut = _dq_lut(mode_hists[m_idx], q1, q2, c_max=c_max)
            vals = sigs[:, m_idx]
            nz = vals[(vals != 0) & (np.abs(vals) <= c_max)]
            log_vals = np.log(lut[nz + c_max])
            g = float(np.mean(log_vals))
            total_log_ll += float(np.sum(log_vals))
            total_obs += int(len(nz))
            eval_modes += 1
            if g > 0.02:
                pos_modes += 1
        if eval_modes < 4 or total_obs < 300:
            continue
        mean_gain = total_log_ll / total_obs
        if mean_gain > best_gain:
            best_gain = mean_gain
            best_q1 = cand_q1
            best_pos_modes = pos_modes

    djpeg_detected = bool(best_q1 is not None and best_gain >= 0.25 and best_pos_modes >= 5)
    if not djpeg_detected or best_q1 is None:
        return {
            **hdr,
            "textured_blocks": n_textured,
            "djpeg_detected": False,
            "dq_log_likelihood_gain": round(max(0.0, best_gain), 4),
            "estimated_pre_wa_q1": None,
            "laundered_patch": None,
        }

    # Localize pre-WhatsApp spliced/edited patch (Single-Compressed patch inside Double-Compressed background)
    q1_mat = ijg_luma_dqt(best_q1)
    sq_log_odds = np.full((bh, bw), np.nan, dtype=np.float64)
    block_score = np.zeros((bh, bw), dtype=np.float64)
    for m_idx in valid_modes:
        u, v = ac_modes[m_idx]
        q1 = float(q1_mat[u, v])
        q2 = float(q2_mat[u, v])
        if q1 <= q2 * 1.12:
            continue
        lut = _dq_lut(mode_hists[m_idx], q1, q2, c_max=c_max)
        c_uv = np.clip(c2[:, :, u, v], -c_max, c_max)
        block_score += np.where(c_uv != 0, -np.log(lut[c_uv + c_max]), 0.0)
    sq_log_odds[textured_mask] = block_score[textured_mask]

    tex_vals = block_score[textured_mask]
    med = float(np.median(tex_vals))
    mad = float(np.median(np.abs(tex_vals - med))) * 1.4826 + 1e-6

    win_b = min(12, max(6, min(bh, bw) // 6))
    best_win: Optional[Dict[str, Any]] = None
    best_win_d = 0.0
    for by in range(0, bh - win_b + 1, 3):
        for bx in range(0, bw - win_b + 1, 3):
            patch = sq_log_odds[by : by + win_b, bx : bx + win_b]
            valid = patch[~np.isnan(patch)]
            if len(valid) < max(16, (win_b * win_b) // 3):
                continue
            w_mean = float(np.mean(valid))
            effect_d = (w_mean - med) / mad
            if med < -0.5 and w_mean >= 3.0 and effect_d >= 3.5 and effect_d > best_win_d:
                best_win_d = effect_d
                best_win = {
                    "x_px": int(bx * 8),
                    "y_px": int(by * 8),
                    "w_px": int(win_b * 8),
                    "h_px": int(win_b * 8),
                    "patch_sq_log_odds": round(w_mean, 3),
                    "bg_dq_median_log_odds": round(med, 3),
                    "effect_size_d": round(effect_d, 2),
                }

    return {
        **hdr,
        "textured_blocks": n_textured,
        "djpeg_detected": True,
        "dq_log_likelihood_gain": round(best_gain, 4),
        "estimated_pre_wa_q1": best_q1,
        "laundered_patch": best_win,
    }
