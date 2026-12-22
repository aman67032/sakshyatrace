"""ISO-BMFF (MP4/MOV) container & H.264 bitstream forensics.

Recovers pre-WhatsApp compression & provenance signals even when container metadata
(GPS ©xyz, creation_time, camera Make/Model) is permanently stripped:
  1. ISO-BMFF atom tree (ftyp major/compat brands, mvhd UTC timestamps, hdlr handler strings).
  2. H.264 avcC profile/level, ctts B-frame presence, and mdat unregistered SEI encoder strings
     (e.g. x264, x265, Lavc, OpenH264).
  3. stss sync-sample keyframe cadence & splice anomalies.
  4. stsz inter-frame size FFT Double-GOP detector: recovers hidden pre-transcode GOP period
     G1 (or its 2nd harmonic) after a secondary GOP G2 transcode.
"""

from __future__ import annotations

import re
import struct
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import numpy as np

_CONTAINER_BOXES = {b"moov", b"trak", b"mdia", b"minf", b"stbl", b"edts", b"dinf", b"udta"}
_MAC_EPOCH_OFFSET = 2082844800  # seconds between 1904-01-01 and 1970-01-01
_ISO6709_RE = re.compile(rb"([+-]\d{2,3}\.\d{3,8})([+-]\d{2,3}\.\d{3,8})")
_WA_NAME_RE = re.compile(r"(?:^|[-_])wa\d+|whatsapp\s+video", re.IGNORECASE)

_AVC_PROFILE_NAMES = {
    66: "Baseline",
    77: "Main",
    88: "Extended",
    100: "High",
    110: "High 10",
    122: "High 4:2:2",
    244: "High 4:4:4",
}


def inspect_mp4_forensics(raw: bytes, file_name: str = "") -> Dict[str, Any]:
    """Parse ISO-BMFF boxes, H.264 SEI encoder traces, stss GOP, and stsz Double-GOP period."""
    top_boxes: List[str] = []
    major_brand = ""
    compat_brands: List[str] = []
    mvhd_creation_utc: Optional[str] = None
    mvhd_mod_utc: Optional[str] = None
    timescale = 0
    duration_sec = 0.0
    handlers: List[str] = []
    avc_profile: Optional[int] = None
    avc_level: Optional[int] = None
    width, height = 0, 0
    has_b_frames_ctts = False
    stss_keyframes: List[int] = []
    stsz_video_sizes: List[int] = []
    mdat_slice = b""

    cur_track_type: Optional[str] = None
    cur_stss: List[int] = []
    cur_stsz: List[int] = []
    cur_ctts = False

    def flush_track() -> None:
        nonlocal stss_keyframes, stsz_video_sizes, has_b_frames_ctts
        if cur_track_type == "vide":
            stss_keyframes = list(cur_stss)
            stsz_video_sizes = list(cur_stsz)
            has_b_frames_ctts = cur_ctts

    def walk(buf: bytes, start: int, end: int, depth: int) -> None:
        nonlocal major_brand, compat_brands, mvhd_creation_utc, mvhd_mod_utc, timescale, duration_sec
        nonlocal avc_profile, avc_level, width, height, mdat_slice
        nonlocal cur_track_type, cur_stss, cur_stsz, cur_ctts

        pos = start
        while pos + 8 <= end:
            sz, box_type = struct.unpack(">I4s", buf[pos : pos + 8])
            hdr = 8
            if sz == 1:
                if pos + 16 > end:
                    break
                sz = struct.unpack(">Q", buf[pos + 8 : pos + 16])[0]
                hdr = 16
            elif sz == 0:
                sz = end - pos
            if sz < hdr or pos + sz > end:
                break

            bname = box_type.decode("latin1", errors="replace")
            if depth == 0:
                top_boxes.append(bname)
            p0 = pos + hdr
            p1 = pos + sz
            payload = buf[p0:p1]

            if box_type == b"trak":
                cur_track_type = None
                cur_stss = []
                cur_stsz = []
                cur_ctts = False
                walk(buf, p0, p1, depth + 1)
                flush_track()
            elif box_type in _CONTAINER_BOXES:
                walk(buf, p0, p1, depth + 1)
            elif box_type == b"ftyp" and len(payload) >= 8:
                major_brand = payload[:4].decode("latin1", errors="replace")
                compat_brands = [
                    payload[i : i + 4].decode("latin1", errors="replace")
                    for i in range(8, min(len(payload), 64), 4)
                ]
            elif box_type == b"mvhd" and len(payload) >= 20:
                ver = payload[0]
                if ver == 0 and len(payload) >= 20:
                    c_mac, m_mac, ts, dur = struct.unpack(">IIII", payload[4:20])
                elif ver == 1 and len(payload) >= 32:
                    c_mac, m_mac, ts, dur = struct.unpack(">QQIQ", payload[4:32])
                else:
                    c_mac = m_mac = ts = dur = 0
                timescale = ts
                duration_sec = round(dur / ts, 3) if ts else 0.0
                if c_mac > _MAC_EPOCH_OFFSET:
                    mvhd_creation_utc = datetime.fromtimestamp(c_mac - _MAC_EPOCH_OFFSET, tz=timezone.utc).isoformat()
                if m_mac > _MAC_EPOCH_OFFSET:
                    mvhd_mod_utc = datetime.fromtimestamp(m_mac - _MAC_EPOCH_OFFSET, tz=timezone.utc).isoformat()
            elif box_type == b"hdlr" and len(payload) >= 12:
                htype = payload[8:12].decode("latin1", errors="replace")
                cur_track_type = htype
                if len(payload) > 24:
                    hname = payload[24:].rstrip(b"\x00").decode("latin1", errors="ignore").strip()
                    if hname:
                        handlers.append(f"{htype}:{hname}")
            elif box_type == b"stsd" and len(payload) >= 16:
                entry_len = struct.unpack(">I", payload[8:12])[0]
                entry = payload[8 : 8 + entry_len]
                if len(entry) >= 40 and cur_track_type == "vide":
                    w_cand, h_cand = struct.unpack(">HH", entry[32:36])
                    if w_cand and h_cand:
                        width, height = w_cand, h_cand
                    sub = 86
                    while sub + 8 <= len(entry):
                        ssz, stype = struct.unpack(">I4s", entry[sub : sub + 8])
                        if ssz < 8 or sub + ssz > len(entry):
                            break
                        if stype == b"avcC" and ssz >= 12:
                            avc_profile = entry[sub + 9]
                            avc_level = entry[sub + 11]
                        sub += ssz
            elif box_type == b"stss" and len(payload) >= 8:
                cnt = struct.unpack(">I", payload[4:8])[0]
                lim = min(cnt, (len(payload) - 8) // 4)
                cur_stss = list(struct.unpack(f">{lim}I", payload[8 : 8 + 4 * lim]))
            elif box_type == b"stsz" and len(payload) >= 12:
                fixed_sz, cnt = struct.unpack(">II", payload[4:12])
                if fixed_sz == 0:
                    lim = min(cnt, (len(payload) - 12) // 4)
                    cur_stsz = list(struct.unpack(f">{lim}I", payload[12 : 12 + 4 * lim]))
            elif box_type == b"ctts" and len(payload) >= 8:
                cnt = struct.unpack(">I", payload[4:8])[0]
                cur_ctts = cnt > 0
            elif box_type == b"mdat" and not mdat_slice:
                mdat_slice = buf[p0 : min(p1, p0 + 131072)]

            pos += sz

    is_isobmff = len(raw) >= 8 and raw[4:8] in (b"ftyp", b"moov", b"mdat", b"free", b"wide")
    if is_isobmff:
        walk(raw, 0, len(raw), 0)

    # ISO-6709 GPS & encoder token scan (head 2 MB + tail 256 KB)
    scan_bytes = raw[:2_097_152]
    if len(raw) > 2_097_152:
        scan_bytes += b"||" + raw[-262_144:]
    gps_m = _ISO6709_RE.search(scan_bytes)
    gps_coord = f"{gps_m.group(1).decode()},{gps_m.group(2).decode()}" if gps_m else None
    gps_offset = gps_m.start() if gps_m else None

    sei_encoder: Optional[str] = None
    for marker in (b"x264 - core ", b"x265 (build ", b"Lavc", b"OpenH264"):
        idx = mdat_slice.find(marker)
        if idx != -1:
            end_null = mdat_slice.find(b"\x00", idx, idx + 240)
            chunk = mdat_slice[idx : (end_null if end_null != -1 else idx + 140)]
            sei_encoder = chunk.decode("latin1", errors="replace").strip()
            break

    lower = scan_bytes.lower()
    encoders = [
        label
        for token, label in (
            (b"whatsapp", "WhatsApp Transcoder"),
            (b"instagram", "Instagram Re-encoder"),
            (b"capcut", "CapCut Video Editor"),
            (b"premiere", "Adobe Premiere"),
            (b"handbrake", "HandBrake"),
            (b"lavf", "FFmpeg/Lavf"),
        )
        if token in lower
    ]
    if sei_encoder and "x264" in sei_encoder.lower() and "x264 Bitstream SEI" not in encoders:
        encoders.append("x264 Bitstream SEI")

    has_gps_box = (b"\xa9xyz" in scan_bytes) or (b"loci" in lower) or (gps_coord is not None)

    # stss GOP interval analysis
    gop_intervals = [stss_keyframes[i + 1] - stss_keyframes[i] for i in range(len(stss_keyframes) - 1)]
    secondary_gop_g2 = int(np.median(gop_intervals)) if gop_intervals else None

    # stsz inter-frame size FFT Double-GOP detector (recovers pre-transcode GOP ghost)
    double_gop_g1: Optional[int] = None
    double_gop_z = 0.0
    if len(stsz_video_sizes) >= 90 and secondary_gop_g2 and secondary_gop_g2 >= 15:
        sizes = np.array(stsz_video_sizes, dtype=np.float64)
        kf_set = {k - 1 for k in stss_keyframes if 1 <= k <= len(sizes)}
        p_vals = [sizes[i] for i in range(len(sizes)) if i not in kf_set]
        if p_vals:
            med_p = float(np.median(p_vals))
            p_res = sizes.copy()
            for k in kf_set:
                p_res[k] = med_p
            hp = np.maximum(0.0, p_res[1:] - 0.5 * (p_res[:-1] + np.roll(p_res[:-1], -1)))
            hp -= np.mean(hp)
            spec = np.abs(np.fft.rfft(hp))
            freqs = np.fft.rfftfreq(len(hp), d=1.0)
            valid_bins = []
            for b_idx in range(2, len(freqs) - 1):
                period = 1.0 / freqs[b_idx]
                if period < 8 or period > 90:
                    continue
                ratio = secondary_gop_g2 / period
                if abs(ratio - round(ratio)) < 0.08:
                    continue
                valid_bins.append(b_idx)
            if valid_bins:
                cand_vals = spec[valid_bins]
                best_pos = int(np.argmax(cand_vals))
                peak_bin = valid_bins[best_pos]
                med_spec = float(np.median(cand_vals)) + 1e-6
                mad_spec = float(np.median(np.abs(cand_vals - med_spec))) * 1.4826 + 1e-6
                z = (float(spec[peak_bin]) - med_spec) / mad_spec
                if z >= 5.5:
                    double_gop_g1 = int(round(1.0 / freqs[peak_bin]))
                    double_gop_z = round(z, 2)

    claims_wa_name = bool(_WA_NAME_RE.search(file_name))
    avc_profile_name = _AVC_PROFILE_NAMES.get(avc_profile, f"Profile {avc_profile}") if avc_profile else None

    return {
        "is_isobmff": is_isobmff,
        "gps_coordinates": gps_coord,
        "gps_byte_offset": gps_offset,
        "has_gps_atom": has_gps_box,
        "encoder_signatures": encoders or ["Unstripped / Native Camera Container"],
        "gps_stripped_by_platform": (not gps_coord)
        and any(k in encoders for k in ("WhatsApp Transcoder", "Instagram Re-encoder", "FFmpeg/Lavf", "x264 Bitstream SEI")),
        "top_boxes": top_boxes,
        "major_brand": major_brand or None,
        "compat_brands": compat_brands,
        "mvhd_creation_utc": mvhd_creation_utc,
        "mvhd_mod_utc": mvhd_mod_utc,
        "duration_sec": duration_sec or None,
        "width": width or None,
        "height": height or None,
        "avc_profile": avc_profile,
        "avc_profile_name": avc_profile_name,
        "avc_level": avc_level,
        "has_b_frames_ctts": has_b_frames_ctts,
        "handlers": handlers,
        "sei_encoder_head": sei_encoder[:110] if sei_encoder else None,
        "keyframe_count": len(stss_keyframes),
        "secondary_gop_g2": secondary_gop_g2,
        "recovered_pre_transcode_gop_g1": double_gop_g1,
        "double_gop_z": double_gop_z,
        "claims_wa_filename": claims_wa_name,
    }
