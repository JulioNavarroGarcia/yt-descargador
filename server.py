"""Servidor HTTP (Flask) que expone el motor de descargas y sirve la interfaz web.

- Versión web:       python server.py            (escucha en 0.0.0.0:$PORT, por defecto 8000)
- App de escritorio: desktop.py lo arranca en 127.0.0.1 con un token privado.
"""
from __future__ import annotations

import os
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_file, send_from_directory

from core import VERSION, Manager, resource_dir


def create_app(manager: Manager, token: str | None = None) -> Flask:
    web_dir = resource_dir() / "web"
    app = Flask(__name__, static_folder=None)

    @app.before_request
    def _auth():
        # En escritorio, la API solo responde a la ventana de la app (token secreto).
        if token and request.path.startswith("/api/") and request.headers.get("X-Token") != token:
            abort(403)

    @app.after_request
    def _headers(resp):
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "no-referrer"
        if request.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.get("/")
    def index():
        return send_from_directory(web_dir, "index.html")

    @app.get("/<path:name>")
    def static_files(name):
        return send_from_directory(web_dir, name)

    def body() -> dict:
        return request.get_json(silent=True) or {}

    def err(msg, code=400):
        return jsonify({"error": msg}), code

    @app.get("/api/config")
    def config():
        return jsonify({
            "mode": manager.mode,
            "version": VERSION,
            "ffmpeg": bool(manager.ffmpeg),
            "default_folder": str(Path.home() / "Downloads" / "YT Descargas") if manager.mode == "desktop" else None,
            "max_playlist": manager.max_playlist if manager.mode == "web" else None,
        })

    @app.post("/api/info")
    def info():
        b = body()
        try:
            return jsonify(manager.info(b.get("url", ""), bool(b.get("playlist"))))
        except ValueError as e:
            return err(str(e))

    @app.post("/api/download")
    def download():
        b = body()
        try:
            job = manager.start(b.get("url", ""), b.get("fmt"), b.get("quality"),
                                b.get("playlist"), b.get("folder") if manager.mode == "desktop" else None)
        except ValueError as e:
            return err(str(e))
        return jsonify(job.to_dict(manager.mode))

    @app.get("/api/jobs/<job_id>")
    def job_status(job_id):
        job = manager.get(job_id)
        if not job:
            return err("No encontrada", 404)
        return jsonify(job.to_dict(manager.mode))

    @app.post("/api/jobs/<job_id>/cancel")
    def job_cancel(job_id):
        return jsonify({"ok": manager.cancel(job_id)})

    @app.get("/api/jobs/<job_id>/file")
    def job_file(job_id):
        job = manager.get(job_id)
        if manager.mode != "web" or not job or not job.deliverable or not Path(job.deliverable).exists():
            return err("Archivo no disponible", 404)
        return send_file(job.deliverable, as_attachment=True, download_name=Path(job.deliverable).name)

    return app


if __name__ == "__main__":
    from waitress import serve

    mode = os.getenv("YTD_MODE", "web")
    port = int(os.getenv("PORT", "8000"))
    host = os.getenv("HOST", "0.0.0.0")
    print(f"YT Descargador {VERSION} ({mode}) en http://localhost:{port}")
    serve(create_app(Manager(mode)), host=host, port=port, threads=16)
