"""Motor de descargas compartido por la app de escritorio y la versión web.

Envuelve yt-dlp en "trabajos" (jobs) que corren en hilos y reportan progreso.
"""
from __future__ import annotations

import os
import re
import shutil
import sys
import tempfile
import threading
import time
import uuid
import zipfile
from pathlib import Path
from urllib.parse import urlparse

import yt_dlp

VERSION = "2.0.0"

MP4_QUALITIES = {"best": None, "1080": 1080, "720": 720, "480": 480, "360": 360}
MP3_QUALITIES = {"320", "256", "192", "128"}
WEB_ALLOWED_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com",
                     "music.youtube.com", "youtu.be"}


def base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).parent


def resource_dir() -> Path:
    return Path(getattr(sys, "_MEIPASS", base_dir()))


def find_ffmpeg() -> str | None:
    for cand in (base_dir(), base_dir() / "ffmpeg", base_dir() / "ffmpeg" / "bin"):
        if (cand / "ffmpeg.exe").exists() or (cand / "ffmpeg").is_file():
            return str(cand)
    found = shutil.which("ffmpeg")
    return str(Path(found).parent) if found else None


def js_runtimes() -> dict:
    return {name: {} for name in ("deno", "node") if shutil.which(name)}


def strip_ansi(s: str) -> str:
    return re.sub(r"\x1b\[[0-9;]*m", "", s or "").replace("ERROR: ", "").strip()


def friendly_error(e: Exception) -> str:
    msg = strip_ansi(str(e))
    low = msg.lower()
    if "private video" in low:
        return "Este video es privado."
    if "sign in to confirm your age" in low:
        return "Este video tiene restricción de edad."
    if "not a bot" in low:
        return "YouTube bloqueó la descarga temporalmente. Intenta de nuevo más tarde."
    if "unsupported url" in low or "is not a valid url" in low:
        return "Ese enlace no es compatible."
    if "video unavailable" in low:
        return "El video no está disponible."
    return msg[:300]


class Cancelled(Exception):
    pass


class Job:
    def __init__(self, url, fmt, quality, playlist, out_dir: Path):
        self.id = uuid.uuid4().hex
        self.url, self.fmt, self.quality, self.playlist = url, fmt, quality, playlist
        self.out_dir = out_dir
        self.status = "queued"          # queued | downloading | processing | done | error | cancelled
        self.progress = 0.0
        self.speed = ""
        self.eta = ""
        self.message = "En cola…"
        self.title = ""
        self.thumbnail = ""
        self.index = None
        self.count = None
        self.files: list[str] = []
        self.failed = 0
        self.cancel = False
        self.created = time.time()
        self.finished_at = None
        self.deliverable: str | None = None

    def to_dict(self, mode: str) -> dict:
        d = {k: getattr(self, k) for k in (
            "id", "url", "fmt", "quality", "playlist", "status", "progress", "speed",
            "eta", "message", "title", "thumbnail", "index", "count", "failed", "created")}
        if mode == "desktop":
            d["files"] = self.files
            d["folder"] = str(self.out_dir)
        else:
            d["has_file"] = bool(self.deliverable)
        return d


class Manager:
    def __init__(self, mode: str = "desktop", max_parallel: int | None = None):
        self.mode = mode
        self.jobs: dict[str, Job] = {}
        self.lock = threading.Lock()
        default_parallel = 3 if mode == "desktop" else 2
        self.sem = threading.Semaphore(max_parallel or int(os.getenv("YTD_MAX_PARALLEL", default_parallel)))
        self.ffmpeg = find_ffmpeg()
        self.max_duration = int(os.getenv("YTD_MAX_DURATION", "10800"))  # web: 3 h
        self.max_playlist = int(os.getenv("YTD_MAX_PLAYLIST", "50"))
        self.tmp_root = Path(os.getenv("YTD_TMP", Path(tempfile.gettempdir()) / "ytdescargador"))
        if mode == "web":
            self.tmp_root.mkdir(parents=True, exist_ok=True)
            threading.Thread(target=self._cleaner, daemon=True).start()

    # ---------- validación ----------
    def check_url(self, url: str) -> str:
        url = (url or "").strip()
        p = urlparse(url)
        if p.scheme not in ("http", "https") or not p.netloc:
            raise ValueError("Pega un enlace válido (https://…).")
        if self.mode == "web" and p.hostname not in WEB_ALLOWED_HOSTS:
            raise ValueError("La versión web solo acepta enlaces de YouTube.")
        return url

    def _base_opts(self) -> dict:
        opts = {"quiet": True, "no_warnings": True, "noprogress": True}
        rt = js_runtimes()
        if rt:
            opts["js_runtimes"] = rt
        if self.ffmpeg:
            opts["ffmpeg_location"] = self.ffmpeg
        return opts

    # ---------- vista previa ----------
    def info(self, url: str, playlist: bool) -> dict:
        url = self.check_url(url)
        opts = self._base_opts() | {"skip_download": True, "extract_flat": "in_playlist",
                                     "noplaylist": not playlist}
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=False)
        except Exception as e:
            raise ValueError(friendly_error(e))
        if info.get("_type") == "playlist":
            entries = [e for e in (info.get("entries") or []) if e]
            thumbs = info.get("thumbnails") or []
            thumb = thumbs[-1].get("url") if thumbs else None
            if not thumb and entries:
                t = entries[0].get("thumbnails") or []
                thumb = t[-1].get("url") if t else None
            return {"type": "playlist", "title": info.get("title") or "Lista de reproducción",
                    "uploader": info.get("uploader") or info.get("channel") or "",
                    "count": len(entries), "thumbnail": thumb}
        return {"type": "video", "title": info.get("title", ""),
                "uploader": info.get("uploader") or info.get("channel") or "",
                "duration": info.get("duration") or 0, "thumbnail": info.get("thumbnail"),
                "views": info.get("view_count")}

    # ---------- descargas ----------
    def start(self, url, fmt, quality, playlist, folder=None) -> Job:
        url = self.check_url(url)
        fmt = (fmt or "MP4").upper()
        if fmt not in ("MP4", "MP3"):
            raise ValueError("Formato inválido.")
        quality = str(quality)
        if fmt == "MP4" and quality not in MP4_QUALITIES:
            quality = "best"
        if fmt == "MP3" and quality not in MP3_QUALITIES:
            quality = "192"
        if fmt == "MP3" and not self.ffmpeg:
            raise ValueError("Para MP3 se necesita ffmpeg junto al programa.")

        if self.mode == "desktop":
            out_dir = Path(folder or Path.home() / "Downloads" / "YT Descargas")
        else:
            out_dir = self.tmp_root / uuid.uuid4().hex
        out_dir.mkdir(parents=True, exist_ok=True)

        job = Job(url, fmt, quality, bool(playlist), out_dir)
        with self.lock:
            self.jobs[job.id] = job
        threading.Thread(target=self._run, args=(job,), daemon=True).start()
        return job

    def get(self, job_id: str) -> Job | None:
        return self.jobs.get(job_id)

    def cancel(self, job_id: str) -> bool:
        job = self.jobs.get(job_id)
        if job and job.status in ("queued", "downloading", "processing"):
            job.cancel = True
            if job.status == "queued":
                job.message = "Cancelando…"
            return True
        return False

    def _opts_for(self, job: Job) -> dict:
        tmpl = "%(title)s.%(ext)s"
        if job.playlist:
            tmpl = "%(playlist_title)s/%(playlist_index)02d - %(title)s.%(ext)s"
        opts = self._base_opts() | {
            "outtmpl": str(job.out_dir / tmpl),
            "noplaylist": not job.playlist,
            "progress_hooks": [lambda d: self._hook(job, d)],
            "postprocessor_hooks": [lambda d: self._pp_hook(job, d)],
            "post_hooks": [lambda fn: job.files.append(fn)],
            "windowsfilenames": True,
            "ignoreerrors": job.playlist,
            "retries": 5,
            "fragment_retries": 5,
        }
        if self.mode == "web":
            opts["playlistend"] = self.max_playlist
            max_d = self.max_duration
            opts["match_filter"] = lambda info, *_, **__: (
                "Video demasiado largo para la versión web."
                if (info.get("duration") or 0) > max_d else None)

        if job.fmt == "MP3":
            opts["format"] = "bestaudio/best"
            opts["writethumbnail"] = True
            opts["postprocessors"] = [
                {"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": job.quality},
                {"key": "FFmpegMetadata"},
                {"key": "EmbedThumbnail"},
            ]
        else:
            h = MP4_QUALITIES[job.quality]
            hf = f"[height<={h}]" if h else ""
            if self.ffmpeg:
                opts["format"] = (f"bv*{hf}[vcodec^=avc1]+ba[ext=m4a]/"
                                  f"bv*{hf}[ext=mp4]+ba[ext=m4a]/bv*{hf}+ba/b{hf}")
                opts["merge_output_format"] = "mp4"
                opts["format_sort"] = ["res", "vcodec:h264", "acodec:m4a"]
            else:
                opts["format"] = f"b{hf}[ext=mp4]/b{hf}"
        return opts

    def _hook(self, job: Job, d: dict):
        if job.cancel:
            raise Cancelled()
        info = d.get("info_dict") or {}
        if not job.title:
            job.title = (info.get("playlist_title") if job.playlist else None) or info.get("title") or ""
        if not job.thumbnail:
            job.thumbnail = info.get("thumbnail") or ""
        job.index = info.get("playlist_index")
        job.count = info.get("n_entries") or job.count
        if d["status"] == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            job.status = "downloading"
            job.progress = min(d.get("downloaded_bytes", 0) / total, 1.0) if total else 0.0
            job.speed = strip_ansi(d.get("_speed_str", ""))
            job.eta = strip_ansi(d.get("_eta_str", ""))
            name = info.get("title") or ""
            job.message = f"{job.index}/{job.count} · {name}" if job.playlist and job.count else "Descargando…"
        elif d["status"] == "finished":
            job.status = "processing"
            job.message = "Procesando…"

    def _pp_hook(self, job: Job, d: dict):
        if job.cancel:
            raise Cancelled()
        if d["status"] == "started":
            job.status = "processing"
            job.message = {"FFmpegExtractAudio": "Convirtiendo a MP3…",
                           "FFmpegMerger": "Uniendo video y audio…",
                           "EmbedThumbnail": "Agregando portada…",
                           "FFmpegMetadata": "Escribiendo datos…"}.get(d.get("postprocessor"), "Procesando…")

    def _run(self, job: Job):
        with self.sem:
            if job.cancel:
                self._finish(job, "cancelled", "Cancelada.")
                return
            job.status = "downloading"
            job.message = "Conectando…"
            try:
                with yt_dlp.YoutubeDL(self._opts_for(job)) as ydl:
                    rc = ydl.download([job.url])
                if not job.files:
                    raise RuntimeError("No se descargó ningún archivo.")
                if self.mode == "web":
                    job.deliverable = self._package(job)
                job.progress = 1.0
                if rc and job.playlist:
                    self._finish(job, "done", "Lista terminada, algunos videos fallaron.")
                else:
                    self._finish(job, "done", "¡Listo!")
            except Cancelled:
                self._finish(job, "cancelled", "Cancelada.")
                if self.mode == "web":
                    shutil.rmtree(job.out_dir, ignore_errors=True)
            except Exception as e:
                self._finish(job, "error", friendly_error(e))

    def _finish(self, job: Job, status: str, message: str):
        job.status, job.message = status, message
        job.speed = job.eta = ""
        job.finished_at = time.time()

    def _package(self, job: Job) -> str:
        files = [Path(f) for f in job.files if Path(f).exists()]
        if len(files) == 1:
            return str(files[0])
        zpath = job.out_dir / f"{(job.title or 'descargas')[:80]}.zip"
        with zipfile.ZipFile(zpath, "w", zipfile.ZIP_STORED) as z:
            for f in files:
                z.write(f, f.name)
        return str(zpath)

    def _cleaner(self):
        """Versión web: borra archivos de trabajos terminados hace más de 1 hora."""
        ttl = int(os.getenv("YTD_FILE_TTL", "3600"))
        while True:
            time.sleep(120)
            now = time.time()
            for jid, job in list(self.jobs.items()):
                if job.finished_at and now - job.finished_at > ttl:
                    shutil.rmtree(job.out_dir, ignore_errors=True)
                    self.jobs.pop(jid, None)
