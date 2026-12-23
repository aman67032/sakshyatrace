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

# 1. System packages + non-root user (cached layer)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    tesseract-ocr \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --shell /bin/sh sakshya \
    && mkdir -p /app/prototype/results /app/prototype/vault /app/prototype/models/faster_whisper \
        /tmp/sakshya_data /tmp/sakshya_vault /tmp/sakshya_results \
    && chown -R sakshya:sakshya /app /tmp/sakshya_data /tmp/sakshya_vault /tmp/sakshya_results

# 2. Python dependencies (cached unless requirements.txt changes)
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

USER sakshya

# 3. Pre-download faster-whisper 'small' BEFORE app code copy so code pushes reuse this ~500 MB layer
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root='/app/prototype/models/faster_whisper')"

# 4. Lightweight app code layers (only a few MB on each git push; no chown -R layer duplication)
COPY --chown=sakshya:sakshya frontend/src/data/hinglish_semantic_model.json ./frontend/src/data/hinglish_semantic_model.json
COPY --chown=sakshya:sakshya prototype ./prototype
COPY --chown=sakshya:sakshya backend ./backend

# Port 80 default for Vercel Container Runtime (Fluid Compute); Render/Railway inject $PORT automatically
EXPOSE 80 8000

CMD ["sh", "-c", "uvicorn backend.api:app --host 0.0.0.0 --port ${PORT:-80}"]
