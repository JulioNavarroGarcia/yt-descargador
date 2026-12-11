"""App de escritorio: arranca el servidor local y lo muestra en una ventana nativa (WebView2)."""
from __future__ import annotations

import ctypes
import os
import secrets
import subprocess
import sys
import threading
import webbrowser
from pathlib import Path

import webview
from waitress import create_server

from core import Manager, resource_dir
from server import create_app

DATA_DIR = Path(os.getenv("APPDATA", Path.home())) / "YTDescargador"


def read_clipboard() -> str:
    """Lee texto del portapapeles de Windows sin depender de permisos del navegador."""
    if sys.platform != "win32":
        return ""
    u32, k32 = ctypes.windll.user32, ctypes.windll.kernel32
    u32.GetClipboardData.restype = ctypes.c_void_p
    k32.GlobalLock.restype = ctypes.c_void_p
    k32.GlobalLock.argtypes = [ctypes.c_void_p]
    k32.GlobalUnlock.argtypes = [ctypes.c_void_p]
    if not u32.OpenClipboard(None):
        return ""
    try:
        h = u32.GetClipboardData(13)  # CF_UNICODETEXT
        if not h:
            return ""
        p = k32.GlobalLock(h)
        try:
            return ctypes.wstring_at(p) if p else ""
        finally:
            k32.GlobalUnlock(h)
    finally:
        u32.CloseClipboard()


class Api:
    """Funciones nativas que la interfaz puede llamar con window.pywebview.api.*"""

    def __init__(self):
        self._window = None

    def paste(self):
        return read_clipboard().strip()

    def pick_folder(self, current=""):
        kind = getattr(getattr(webview, "FileDialog", None), "FOLDER", None) or webview.FOLDER_DIALOG
        res = self._window.create_file_dialog(kind, directory=current or str(Path.home()))
        return res[0] if res else None

    def open_folder(self, path):
        p = Path(path)
        p.mkdir(parents=True, exist_ok=True)
        os.startfile(str(p))

    def reveal(self, path):
        if Path(path).exists():
            subprocess.Popen(["explorer", "/select,", str(Path(path))])
        else:
            self.open_folder(str(Path(path).parent))

    def open_url(self, url):
        if str(url).startswith(("https://", "http://")):
            webbrowser.open(url)

    def open_file(self, path):
        if Path(path).exists():
            os.startfile(path)


def main():
    token = secrets.token_urlsafe(24)
    app = create_app(Manager("desktop"), token=token)
    server = create_server(app, host="127.0.0.1", port=0, threads=8)
    threading.Thread(target=server.run, daemon=True).start()
    url = f"http://127.0.0.1:{server.effective_port}/#t={token}"

    api = Api()
    window = webview.create_window(
        "YT Descargador", url, js_api=api, width=820, height=940,
        min_size=(560, 700), background_color="#0B1824")
    api._window = window
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    icon = resource_dir() / "icon.ico"
    webview.start(private_mode=False, storage_path=str(DATA_DIR / "webview"),
                  icon=str(icon) if icon.exists() else None)


if __name__ == "__main__":
    main()
