# Versión web de YT Descargador
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
# yt-dlp necesita un motor de JavaScript para YouTube
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno
WORKDIR /app
COPY requirements-web.txt .
RUN pip install --no-cache-dir -r requirements-web.txt
COPY core.py server.py ./
COPY web ./web
ENV YTD_MODE=web PORT=8000
EXPOSE 8000
CMD ["python", "server.py"]
