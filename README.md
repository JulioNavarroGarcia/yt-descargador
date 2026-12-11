# YT Descargador

Descarga videos de YouTube en **MP4** o música en **MP3** con una interfaz de cristal translúcido, inspirada en iOS.
Funciona como **app de escritorio para Windows** (.exe) o como **página web**.

Por dentro usa [yt-dlp](https://github.com/yt-dlp/yt-dlp) y [ffmpeg](https://ffmpeg.org/).

## Funciones

- Vista previa con miniatura, título, canal y duración
- MP4 (H.264 + AAC, se reproduce en cualquier programa) de 360p a la máxima calidad
- MP3 de 128 a 320 kbps con portada y datos del artista
- Listas de reproducción completas
- Varias descargas a la vez, con progreso, velocidad y tiempo restante
- Escritorio: eliges la carpeta destino y abres el archivo al terminar
- Web: el archivo se descarga en tu navegador (las listas, en un .zip)

## App de escritorio (Windows)

Requisitos: Python 3.10+, ffmpeg (`winget install Gyan.FFmpeg`) y Node.js o Deno.

```bat
build.bat
```

Crea `dist\YT Descargador.exe` y copia `ffmpeg.exe` a su lado.
Si YouTube deja de funcionar, vuelve a ejecutar `build.bat` para actualizar yt-dlp.

Para probar sin compilar: `pip install -r requirements.txt` y `python desktop.py`.

## Versión web

```bash
pip install -r requirements-web.txt
python server.py          # http://localhost:8000
```

O con Docker:

```bash
docker build -t yt-descargador .
docker run -p 8000:8000 yt-descargador
```

Variables opcionales: `PORT`, `YTD_MAX_PARALLEL` (descargas simultáneas, 2),
`YTD_MAX_DURATION` (segundos, 10800), `YTD_MAX_PLAYLIST` (50), `YTD_FILE_TTL` (segundos que se guardan los archivos, 3600).

> Nota: YouTube suele bloquear servidores en la nube ("confirma que no eres un bot").
> La versión web funciona mejor en tu propia PC o en un servidor con IP residencial.

## Estructura

| Archivo | Qué hace |
|---|---|
| `core.py` | Motor de descargas (yt-dlp) compartido |
| `server.py` | Servidor web (Flask) y API |
| `desktop.py` | Ventana de escritorio (pywebview) |
| `web/` | Interfaz: `index.html`, `style.css`, `ui.js` (efectos), `app.js` (lógica) |
| `web/vendor/`, `web/fonts/` | GSAP, Lenis y fuentes locales (funciona sin internet) |

---

Desarrollado por [bySofto](https://bysofto.com).

## Aviso legal

Úsalo solo con contenido que tengas derecho a descargar (tuyo, con licencia libre o con permiso del autor).
Respeta los términos de servicio de YouTube y los derechos de autor.
