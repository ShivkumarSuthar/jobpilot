# ApplyAlter API (FastAPI). One worker on purpose: the daily scheduler and the in-memory rate limits live in this
# process. Scale up the machine before adding workers.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 APPLYALTER_DATA_DIR=/data
WORKDIR /app

# LibreOffice (Writer only, no GUI) prints a user's own Word resume as a PDF ("Mera design", agent/docx_fill.py).
# The fonts are free, metric-compatible stand-ins for the Office fonts most resumes use (Carlito = Calibri,
# Caladea = Cambria, Liberation = Arial / Times / Courier), so lines break where they did in Word.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libreoffice-writer-nogui fonts-crosextra-carlito \
      fonts-crosextra-caladea fonts-liberation2 fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY agent ./agent
COPY default_config.yaml main.py ./

# Run as a normal user; the database lives on the /data volume.
RUN useradd --create-home --uid 10001 applyalter && mkdir -p /data /backups && chown applyalter /data /backups
USER applyalter
VOLUME ["/data"]
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200 else 1)"

# PORT: set by hosts like Render; 8000 otherwise (docker compose).
# --timeout-graceful-shutdown: on SIGTERM (a deploy) open requests and streams get 50 s to finish; compose's
# stop_grace_period (60 s) is longer, so Docker never kills it mid-way.
CMD ["sh", "-c", "exec uvicorn agent.api:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1 --timeout-graceful-shutdown 50"]
