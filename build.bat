@echo off
REM Construye "YT Descargador.exe" con la ultima version de yt-dlp.
REM Ejecutalo de nuevo si YouTube deja de funcionar (YouTube cambia seguido).
cd /d "%~dp0"
python -m pip install --upgrade -r requirements.txt
python -m PyInstaller --noconfirm --onefile --windowed --name "YT Descargador" ^
  --icon icon.ico --add-data "icon.ico;." --add-data "web;web" ^
  --collect-all yt_dlp_ejs --collect-all webview ^
  desktop.py
if not exist "dist\ffmpeg.exe" (
  for /f "delims=" %%F in ('where ffmpeg') do (
    copy /y "%%F" "dist\ffmpeg.exe" >nul
    copy /y "%%~dpFffprobe.exe" "dist\ffprobe.exe" >nul
    goto :done
  )
)
:done
echo.
echo Listo: dist\YT Descargador.exe
