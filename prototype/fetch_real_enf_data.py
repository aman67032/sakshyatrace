"""Download real MIT-licensed 50 Hz ENF audio & reference WAVs from ghua-ac/ENF-WHU-Dataset."""

from __future__ import annotations

import hashlib
import json
import urllib.request
from pathlib import Path
from typing import Dict

RAW_BASE = "https://raw.githubusercontent.com/ghua-ac/ENF-WHU-Dataset/master"
OUT_DIR = Path(__file__).resolve().parent / "data" / "real_enf_whu"

FILES_TO_FETCH = {
    "LICENSE_ENF_WHU.txt": f"{RAW_BASE}/LICENSE",
    "H1/001.wav": f"{RAW_BASE}/ENF-WHU-Dataset/H1/001.wav",
    "H1/002.wav": f"{RAW_BASE}/ENF-WHU-Dataset/H1/002.wav",
    "H1/003.wav": f"{RAW_BASE}/ENF-WHU-Dataset/H1/003.wav",
    "H1_ref/001_ref.wav": f"{RAW_BASE}/ENF-WHU-Dataset/H1_ref/001_ref.wav",
    "H1_ref/002_ref.wav": f"{RAW_BASE}/ENF-WHU-Dataset/H1_ref/002_ref.wav",
    "H1_ref/003_ref.wav": f"{RAW_BASE}/ENF-WHU-Dataset/H1_ref/003_ref.wav",
    "H0/01.wav": f"{RAW_BASE}/ENF-WHU-Dataset/H0/01.wav",
}


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_all(out_dir: Path = OUT_DIR) -> Dict[str, dict]:
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest: Dict[str, dict] = {
        "dataset": "ghua-ac/ENF-WHU-Dataset",
        "license": "MIT",
        "citation": "G. Hua et al., IEEE Trans. Inf. Forensics Security, vol. 16, pp. 236-248, 2021",
        "files": {},
    }
    for rel_path, url in FILES_TO_FETCH.items():
        dest = out_dir / rel_path
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not dest.exists() or dest.stat().st_size == 0:
            print(f"Downloading {rel_path} ...")
            req = urllib.request.Request(url, headers={"User-Agent": "SakshyaTrace-Research"})
            with urllib.request.urlopen(req, timeout=60) as resp, dest.open("wb") as f:
                while True:
                    chunk = resp.read(65536)
                    if not chunk:
                        break
                    f.write(chunk)
        manifest["files"][rel_path] = {
            "url": url,
            "size_bytes": dest.stat().st_size,
            "sha256": _sha256(dest),
        }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    m = fetch_all()
    for k, v in m["files"].items():
        print(f"  OK {k}: {v['size_bytes']/1024:.1f} KB (sha256={v['sha256'][:12]}...)")
