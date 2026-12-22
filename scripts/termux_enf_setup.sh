#!/data/data/com.termux/files/usr/bin/bash
# SakshyaTrace — Android Termux 24/7 Indian 50 Hz ENF Grid Logger Setup
set -e

echo "[1/3] Ensuring Python, NumPy, FFmpeg & Termux-API are installed..."
pkg install -y python python-numpy ffmpeg termux-api

echo "[2/3] Acquiring wake-lock & creating output folder..."
termux-setup-storage || true
termux-wake-lock || true
mkdir -p "$HOME/storage/downloads/SakshyaTrace_ENF"

echo "[3/3] Starting continuous 50 Hz ENF logger (via termux-api -> Download/SakshyaTrace_ENF)..."
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LOGGER="$SCRIPT_DIR/../prototype/live_enf_logger.py"
if [ ! -f "$LOGGER" ]; then
  LOGGER="$HOME/live_enf_logger.py"
fi

python "$LOGGER" --mode termux-api --out-dir "$HOME/storage/downloads/SakshyaTrace_ENF"
