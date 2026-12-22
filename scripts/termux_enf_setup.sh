#!/data/data/com.termux/files/usr/bin/bash
# SakshyaTrace — Android Termux 24/7 Indian 50 Hz ENF Grid Logger Setup
# Run inside Termux (plug phone into a normal wall charger indoors for best 100/200 Hz SNR):
#   bash termux_enf_setup.sh

set -e

echo "[1/4] Updating Termux packages and installing Python, NumPy, FFmpeg, PulseAudio..."
pkg update -y
pkg install -y python python-numpy ffmpeg pulseaudio termux-api

echo "[2/4] Granting storage access (accept popup if prompted)..."
termux-setup-storage || true
mkdir -p "$HOME/sdcard/Download/SakshyaTrace_ENF"

echo "[3/4] Acquiring wake-lock & starting PulseAudio mic bridge..."
termux-wake-lock || true
pulseaudio --start --exit-idle-time=-1 || true
pactl load-module module-sles-source || true

echo "[4/4] Starting continuous 50 Hz ENF logger (1 row/sec -> Download/SakshyaTrace_ENF)..."
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LOGGER="$SCRIPT_DIR/../prototype/live_enf_logger.py"
if [ ! -f "$LOGGER" ]; then
  LOGGER="$HOME/live_enf_logger.py"
fi

python "$LOGGER" --mode pulse --out-dir "$HOME/storage/downloads/SakshyaTrace_ENF"
