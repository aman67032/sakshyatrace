"""Local Wi-Fi Live ENF Hub — receives real-time 50 Hz readings from Android Termux & laptop.

Zero cloud, pure local Wi-Fi HTTP server (Python stdlib only).
Writes per-device daily CSVs to `prototype/data/live_enf/` and prints live side-by-side
frequency readings + real-time delta (in mHz) when multiple devices stream together.

Usage:
  python prototype/live_enf_hub.py --port 8765
"""

from __future__ import annotations

import argparse
import csv
import json
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Dict

IST = timezone(timedelta(hours=5, minutes=30))
OUT_DIR = Path(__file__).resolve().parent / "data" / "live_enf"
LATEST: Dict[str, dict] = {}
LOCK = threading.Lock()


def _append_device_row(device: str, row: dict) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    safe_dev = "".join(c if c.isalnum() or c in "-_" else "_" for c in device)[:32] or "phone"
    day = datetime.now(IST).strftime("%Y%m%d")
    csv_path = OUT_DIR / f"live_{safe_dev}_{day}.csv"
    is_new = not csv_path.exists() or csv_path.stat().st_size == 0
    with csv_path.open("a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["timestamp_utc", "timestamp_ist", "grid_freq_hz", "snr_db", "dominant_harmonic_hz", "device"],
        )
        if is_new:
            writer.writeheader()
        writer.writerow(
            {
                "timestamp_utc": row.get("timestamp_utc", ""),
                "timestamp_ist": row.get("timestamp_ist", ""),
                "grid_freq_hz": row.get("grid_freq_hz", ""),
                "snr_db": row.get("snr_db", ""),
                "dominant_harmonic_hz": row.get("dominant_harmonic_hz", ""),
                "device": safe_dev,
            }
        )
    return csv_path


class EnfHubHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        return  # Keep console clean for live frequency lines

    def do_GET(self) -> None:
        if self.path == "/latest":
            with LOCK:
                body = json.dumps(LATEST, indent=2).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write(b"SakshyaTrace Live ENF Hub OK. POST JSON readings to /ingest or GET /latest.\n")

    def do_POST(self) -> None:
        if self.path != "/ingest":
            self.send_response(404)
            self.end_headers()
            return
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(min(length, 16384))
        try:
            data = json.loads(raw.decode("utf-8"))
            device = str(data.get("device", "phone"))
            f_hz = float(data["grid_freq_hz"])
            snr = float(data.get("snr_db", 0.0))
            dom = int(data.get("dominant_harmonic_hz", 100))
            ts_ist = str(data.get("timestamp_ist", datetime.now(IST).isoformat()))
            with LOCK:
                _append_device_row(device, data)
                LATEST[device] = {"grid_freq_hz": f_hz, "snr_db": snr, "dominant_harmonic_hz": dom, "timestamp_ist": ts_ist}

                # Print live comparison delta if >= 2 devices are streaming
                delta_str = ""
                if len(LATEST) >= 2:
                    vals = [v["grid_freq_hz"] for v in LATEST.values()]
                    spread_mhz = (max(vals) - min(vals)) * 1000.0
                    delta_str = f" | multi-device spread={spread_mhz:.1f} mHz"

            print(
                f"[{ts_ist[11:19]} IST] [{device:<10}] {f_hz:.5f} Hz | SNR {snr:5.2f} dB | Dom {dom} Hz{delta_str}",
                flush=True,
            )
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"ok":true}')
        except Exception as exc:
            self.send_response(400)
            self.end_headers()
            self.wfile.write(str(exc).encode("utf-8"))


def main() -> None:
    parser = argparse.ArgumentParser(description="SakshyaTrace Local Wi-Fi Live ENF Hub")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()

    srv = ThreadingHTTPServer((args.host, args.port), EnfHubHandler)
    print(f"SakshyaTrace Live ENF Hub listening on http://{args.host}:{args.port} (POST /ingest, GET /latest)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nHub stopped.")
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
