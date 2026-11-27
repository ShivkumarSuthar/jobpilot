# JobPilot API (FastAPI). One worker on purpose: the daily scheduler and the in-memory rate limits live in this
# process, and SQLite is happiest with a single writer. Scale up the machine before adding workers.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 JOBPILOT_DATA_DIR=/data
WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY agent ./agent
COPY default_config.yaml main.py ./

# Run as a normal user; the database lives on the /data volume.
RUN useradd --create-home --uid 10001 jobpilot && mkdir -p /data /backups && chown jobpilot /data /backups
USER jobpilot
VOLUME ["/data"]
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200 else 1)"

CMD ["uvicorn", "agent.api:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
