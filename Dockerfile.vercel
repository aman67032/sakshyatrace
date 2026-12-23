FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SAKSHYA_DATA_DIR=/tmp/sakshya_data \
    SAKSHYA_VAULT_DIR=/tmp/sakshya_vault \
    SAKSHYA_RESULTS_DIR=/tmp/sakshya_results \
    SAKSHYA_WHISPER_MODEL=small \
    SAKSHYA_WHISPER_DEVICE=cpu \
    SAKSHYA_WHISPER_COMPUTE=int8 \
    SAKSHYA_WHISPER_DIR=/app/prototype/models/faster_whisper

WORKDIR /app

# Install FFmpeg (audio/video decoding) and Tesseract OCR (document forensics)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend ./backend
COPY prototype ./prototype
COPY frontend/src/data/hinglish_semantic_model.json ./frontend/src/data/hinglish_semantic_model.json

# Pre-download faster-whisper 'small' (int8, beam_size=1) for self-hosted Indian Hindi/Hinglish accuracy
RUN useradd --create-home --shell /bin/sh sakshya \
    && python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root='/app/prototype/models/faster_whisper')" \
    && mkdir -p /app/prototype/results /app/prototype/vault /app/prototype/models/faster_whisper /tmp/sakshya_data /tmp/sakshya_vault /tmp/sakshya_results \
    && chown -R sakshya:sakshya /app /tmp/sakshya_data /tmp/sakshya_vault /tmp/sakshya_results

USER sakshya

# Port 80 default for Vercel Container Runtime (Fluid Compute); Render/Railway inject $PORT automatically
EXPOSE 80 8000

CMD ["sh", "-c", "uvicorn backend.api:app --host 0.0.0.0 --port ${PORT:-80}"]
