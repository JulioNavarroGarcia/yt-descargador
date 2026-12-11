(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  // Token privado de la app de escritorio (#t=...). Se guarda por si la página se recarga.
  const token = new URLSearchParams(location.hash.slice(1)).get("t");
  if (token) sessionStorage.setItem("ytd_t", token);
  const TOKEN = token || sessionStorage.getItem("ytd_t");

  // [valor, etiqueta legible]
  const QUALITIES = {
    MP4: [["best", "Máxima disponible"], ["1080", "1080p"], ["720", "720p"], ["480", "480p"], ["360", "360p"]],
    MP3: [["320", "320 kbps"], ["256", "256 kbps"], ["192", "192 kbps (recomendada)"], ["128", "128 kbps"]],
  };
  const qLabel = (fmt, q) => fmt === "MP3" ? `${q} kbps` : q === "best" ? "calidad máxima" : `${q}p`;
  const FMT_DESC = {
    MP4: "Video con imagen y sonido",
    MP3: "Solo audio, con portada y datos del artista",
  };

  // Iconos Lucide (https://lucide.dev, licencia ISC), en línea para funcionar sin internet
  const svg = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    cancel: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
    open: svg('<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>'),
    folder: svg('<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>'),
    save: svg('<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>'),
    retry: svg('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>'),
    remove: svg('<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'),
    video: svg('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/>'),
    music: svg('<path d="M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19"/><circle cx="18" cy="16" r="3"/><circle cx="6" cy="19" r="3"/>'),
  };
  // Iconos de avisos (triángulo, círculo con !, info, círculo con check)
  const BADGE = {
    warn: svg('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>'),
    error: svg('<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>'),
    info: svg('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>'),
    success: svg('<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>'),
  };
  // Capa visual (ui.js). Si no cargó, todo sigue funcionando sin efectos.
  const UI = window.UI || {};
  const ui = (fn, ...a) => { try { if (UI[fn]) UI[fn](...a); } catch (e) { console.warn(e); } };

  const STATUS = {
    queued: "En cola", downloading: "Descargando", processing: "Procesando",
    done: "Completado", error: "Error", cancelled: "Cancelado",
  };

  const saved = JSON.parse(localStorage.getItem("ytd_settings") || "{}");
  const state = {
    mode: "web",
    fmt: saved.fmt === "MP3" ? "MP3" : "MP4",
    q: { MP4: saved.qMP4 || "best", MP3: saved.qMP3 || "192" },
    playlist: !!saved.playlist,
    folder: saved.folder || "",
    jobs: [],
    lastInfoUrl: "",
    info: null,
  };
  const save = () => localStorage.setItem("ytd_settings", JSON.stringify({
    fmt: state.fmt, qMP4: state.q.MP4, qMP3: state.q.MP3, playlist: state.playlist, folder: state.folder,
  }));

  // ---------- API ----------
  async function api(path, body) {
    const opts = { headers: { "Content-Type": "application/json" } };
    if (TOKEN) opts.headers["X-Token"] = TOKEN;
    if (body !== undefined) { opts.method = "POST"; opts.body = JSON.stringify(body); }
    const r = await fetch(path, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.error) throw new Error(data.error || `Error ${r.status}`);
    return data;
  }
  const native = () => window.pywebview && window.pywebview.api;

  // ---------- utilidades ----------
  let toastT;
  function toast(msg, kind = "info") {
    const t = $("toast");
    $("toastIcon").innerHTML = BADGE[kind] || BADGE.info;
    $("toastMsg").textContent = msg;
    t.className = `notice glass ${kind} show`;
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove("show"), 4000);
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDur = (s) => {
    s = Math.round(s || 0);
    if (!s) return "";
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  };
  const fmtViews = (n) => !n ? "" : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".0", "").replace(".", ",")} M de vistas`
    : n >= 1e3 ? `${Math.round(n / 1e3)} mil vistas` : `${n} vistas`;
  // "2.30MiB/s" -> "2,3 MB/s"
  const fmtSpeed = (s) => {
    const m = /([\d.]+)\s*([KMG]?)i?B\/s/i.exec(s || "");
    if (!m) return (s || "").trim();
    const n = parseFloat(m[1]);
    return `${(n >= 100 ? Math.round(n) : n.toFixed(1)).toString().replace(".", ",")} ${m[2].toUpperCase()}B/s`;
  };
  // "00:12" -> "0:12", "01:02:03" -> "1:02:03"
  const fmtEta = (s) => {
    s = (s || "").trim();
    if (!/^\d+(:\d+)+$/.test(s)) return s;
    const parts = s.split(":");
    while (parts.length > 2 && +parts[0] === 0) parts.shift();
    parts[0] = String(+parts[0]);
    return parts.join(":");
  };

  // ---------- formato y calidad ----------
  const qSel = $("quality");
  function renderFormat() {
    document.querySelectorAll(".seg").forEach((b) => {
      const on = b.dataset.fmt === state.fmt;
      b.setAttribute("aria-checked", on);
      b.tabIndex = on ? 0 : -1;
    });
    $("fmtDesc").textContent = FMT_DESC[state.fmt];
    $("fmtIcon").outerHTML = (state.fmt === "MP3" ? ICONS.music : ICONS.video).replace('class="ic"', 'class="ic setting-icon" id="fmtIcon"');
    qSel.innerHTML = QUALITIES[state.fmt].map(([v, label]) =>
      `<option value="${v}"${state.q[state.fmt] === v ? " selected" : ""}>${label}</option>`).join("");
    ui("syncSelect", qSel);
    ui("pill");
    $("qDesc").textContent = state.fmt === "MP4"
      ? "Si no está disponible, se usa la más cercana"
      : "Tasa de bits del archivo de audio";
  }
  function pickFmt(f) { state.fmt = f; save(); renderFormat(); }
  document.querySelectorAll(".seg").forEach((b) => b.addEventListener("click", () => pickFmt(b.dataset.fmt)));
  document.querySelector(".segmented").addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    pickFmt(state.fmt === "MP4" ? "MP3" : "MP4");
    document.querySelector('.seg[aria-checked="true"]').focus();
  });
  qSel.addEventListener("change", () => { state.q[state.fmt] = qSel.value; save(); });

  // ---------- lista de reproducción ----------
  const pl = $("playlist");
  function renderPlaylist() { $("plState").textContent = pl.checked ? "Activado" : "Desactivado"; }

  // ---------- enlace y vista previa ----------
  const COARSE = matchMedia("(pointer: coarse)").matches;
  const urlInput = $("url");
  const urlBar = $("urlBar");
  let infoTimer, infoSeq = 0;

  function setPreview(st, opts = {}) {
    const p = $("preview");
    p.dataset.state = st;
    if (st === "ready") {
      $("pTitle").textContent = opts.title || "";
      $("pTitle").title = opts.title || "";
      $("pMeta").textContent = opts.meta || "";
      const img = $("pThumb");
      if (opts.thumb) img.src = opts.thumb; else img.removeAttribute("src");
      ui("previewIn", p.querySelector(".preview-ready"));
      ui("ambient", opts.thumb || null);
    } else if (st === "warn" || st === "error") {
      $("pBar").className = `infobar ${st}`;
      $("pBarIcon").innerHTML = BADGE[st];
      $("pBarTitle").textContent = opts.title || "";
      $("pBarMsg").textContent = opts.msg || "";
    }
    // Sin video en la vista previa: el fondo vuelve a la descarga en curso o al fondo propio
    if (st !== "ready" && st !== "loading") ui("ambient", activeThumb());
  }
  const activeThumb = () => {
    const j = state.jobs.find((x) => ACTIVE.has(x.status) && (x.thumbnail || x._thumb));
    return j ? (j.thumbnail || j._thumb) : null;
  };

  const looksLikeUrl = (u) => /^https?:\/\/\S+\.\S+/.test(u);

  function onUrlChange() {
    const u = urlInput.value.trim();
    $("clear").hidden = !u;
    urlBar.classList.remove("bad");
    clearTimeout(infoTimer);
    if (!u) { state.lastInfoUrl = ""; state.info = null; infoSeq++; setPreview("none"); return; }
    if (!looksLikeUrl(u)) {
      state.lastInfoUrl = ""; state.info = null; infoSeq++;
      setPreview("warn", { title: "El enlace no está completo", msg: "Debe empezar con https://." });
      return;
    }
    const key = u + "|" + pl.checked;
    if (key === state.lastInfoUrl) return;
    infoTimer = setTimeout(() => loadInfo(u, key), 350);
  }

  async function loadInfo(u, key) {
    state.lastInfoUrl = key;
    const seq = ++infoSeq;
    setPreview("loading");
    try {
      const info = await api("/api/info", { url: u, playlist: pl.checked });
      if (seq !== infoSeq) return;
      state.info = info;
      if (info.type === "playlist") {
        setPreview("ready", {
          title: info.title,
          meta: [`Lista de ${info.count} videos`, info.uploader].filter(Boolean).join(" · "),
          thumb: info.thumbnail,
        });
      } else {
        setPreview("ready", {
          title: info.title,
          meta: [info.uploader, fmtDur(info.duration), fmtViews(info.views)].filter(Boolean).join(" · "),
          thumb: info.thumbnail,
        });
      }
    } catch (e) {
      if (seq !== infoSeq) return;
      state.info = null;
      state.lastInfoUrl = "";
      urlBar.classList.add("bad");
      setPreview("error", { title: "No se pudo leer el enlace", msg: e.message.replace(/^(ERROR:\s*)?\[[^\]]+\]\s*[^:\s]+:\s*/, "") });
    }
  }

  urlInput.addEventListener("input", onUrlChange);
  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && urlInput.value) { urlInput.value = ""; onUrlChange(); }
  });
  pl.addEventListener("change", () => { state.playlist = pl.checked; save(); renderPlaylist(); onUrlChange(); });
  $("clear").addEventListener("click", () => { urlInput.value = ""; onUrlChange(); urlInput.focus(); });
  $("paste").addEventListener("click", async () => {
    let txt = "";
    try {
      txt = native() ? await native().paste() : await navigator.clipboard.readText();
    } catch { /* sin permiso para leer el portapapeles */ }
    if (!txt) { urlInput.focus(); toast("Pulsa Ctrl+V para pegar el enlace"); return; }
    urlInput.value = txt.trim();
    onUrlChange();
  });

  // ---------- carpeta (solo escritorio) ----------
  function renderFolder() { $("folderPath").textContent = state.folder; $("folderPath").title = state.folder; }
  $("pickFolder").addEventListener("click", async () => {
    const f = native() && await native().pick_folder(state.folder);
    if (f) { state.folder = f; save(); renderFolder(); }
  });
  $("openFolder").addEventListener("click", () => native() && native().open_folder(state.folder));

  // ---------- descargas ----------
  const go = $("go");
  async function startDownload() {
    if (go.disabled) return;
    const u = urlInput.value.trim();
    if (!u) {
      urlInput.focus();
      urlBar.classList.add("bad");
      toast("Pega un enlace primero", "warn");
      return;
    }
    go.disabled = true;
    try {
      const job = await api("/api/download", {
        url: u, fmt: state.fmt, quality: state.q[state.fmt],
        playlist: pl.checked, folder: state.folder,
      });
      if (!job.title && state.info) job.title = state.info.title;
      if (!job.thumbnail && state.info) job.thumbnail = state.info.thumbnail;
      job._title = job.title; job._thumb = job.thumbnail;
      state.jobs.unshift(job);
      renderJobs();
      urlInput.value = "";
      onUrlChange();
      poll();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      go.disabled = false;
    }
  }
  $("form").addEventListener("submit", (e) => { e.preventDefault(); startDownload(); });

  const ACTIVE = new Set(["queued", "downloading", "processing"]);
  let pollT;
  async function poll() {
    clearTimeout(pollT);
    const active = state.jobs.filter((j) => ACTIVE.has(j.status));
    if (!active.length) return;
    await Promise.all(active.map(async (j) => {
      try {
        const d = await api(`/api/jobs/${j.id}`);
        const was = j.status;
        Object.assign(j, d);
        if (was !== "done" && d.status === "done") onDone(j);
      } catch { j.status = "error"; j.message = "Se perdió la conexión con el servidor."; }
    }));
    renderJobs();
    persistHistory();
    pollT = setTimeout(poll, 600);
  }

  function onDone(j) {
    if (state.mode === "web" && j.has_file) {
      toast("Descarga completada", "success");
      triggerFile(j);
    } else {
      toast("Descarga completada", "success");
    }
  }
  function triggerFile(j) {
    const a = document.createElement("a");
    a.href = `/api/jobs/${j.id}/file`;
    a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  }

  function statusLine(j) {
    const pct = Math.round((j.progress || 0) * 100);
    const parts = [];
    if (j.status === "downloading") {
      if (j.playlist && j.count) parts.push(`Video ${j.index || 1} de ${j.count}`);
      if (pct > 0 || j.speed) parts.push(`${pct}%`);
      const known = (v) => v && !/unknown/i.test(v);
      if (known(j.speed)) parts.push(fmtSpeed(j.speed));
      if (known(j.eta)) parts.push(`quedan ${fmtEta(j.eta)}`);
      if (parts.length === 0) parts.push(j.message || STATUS.downloading + "…");
      return parts.join(", ");
    } else if (j.status === "processing") {
      parts.push(j.message || "Procesando…");
    } else if (j.status === "queued") {
      parts.push(j.message || "En cola…");
    } else if (j.status === "done") {
      parts.push(STATUS.done, `${j.fmt}, ${qLabel(j.fmt, j.quality)}`);
      if (j.files && j.files.length > 1) parts.push(`${j.files.length} archivos`);
      if (j.failed) parts.push(`${j.failed} no se pudieron descargar`);
    } else if (j.status === "cancelled") {
      parts.push(STATUS.cancelled);
    } else {
      parts.push(j.message && j.message !== STATUS.error ? `Error: ${j.message}` : "Error");
    }
    return parts.join(" · ");
  }

  const iconBtn = (a, tip, icon) =>
    `<button type="button" class="icon-btn" data-a="${a}" data-tip="${tip}" aria-label="${tip}">${icon}</button>`;
  function actions(j) {
    if (ACTIVE.has(j.status)) return iconBtn("cancel", "Cancelar", ICONS.cancel);
    let html = "";
    if (j.status === "done") {
      if (state.mode === "desktop") {
        if (j.files && j.files.length === 1) html += iconBtn("play", "Abrir archivo", ICONS.open);
        html += iconBtn("reveal", "Mostrar en la carpeta", ICONS.folder);
      } else if (j.has_file) {
        html += iconBtn("save", "Guardar otra vez", ICONS.save);
      }
    } else {
      html += iconBtn("retry", "Reintentar", ICONS.retry);
    }
    return html + iconBtn("remove", "Quitar de la lista", ICONS.remove);
  }

  function renderJobs() {
    const n = state.jobs.length;
    const ul = $("jobs");
    ul.hidden = n === 0;
    $("qEmpty").hidden = n > 0;
    $("clearDone").hidden = !state.jobs.some((j) => !ACTIVE.has(j.status));
    const existing = new Map([...ul.children].map((li) => [li.dataset.id, li]));
    state.jobs.forEach((j, i) => {
      let li = existing.get(j.id);
      let fresh = false;
      if (!li) {
        fresh = true;
        li = document.createElement("li");
        li.dataset.id = j.id;
        li.innerHTML = `<div class="job-thumb"><img alt=""></div>
          <div class="job-body"><div class="job-title"></div><div class="job-status secondary"></div>
          <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Progreso"><i></i></div></div>
          <div class="job-acts"></div>`;
      }
      existing.delete(j.id);
      if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null);
      li.className = `job glass ${j.status}`;
      if (fresh) ui("enterJob", li);
      const thumbBox = li.querySelector(".job-thumb");
      const thumb = j.thumbnail || j._thumb;
      const img = li.querySelector("img");
      if (thumb && img.getAttribute("src") !== thumb) img.src = thumb;
      if (!thumb && !thumbBox.querySelector(".ic")) thumbBox.insertAdjacentHTML("beforeend", j.fmt === "MP3" ? ICONS.music : ICONS.video);
      const title = j.title || j._title || j.url;
      const tEl = li.querySelector(".job-title");
      if (tEl.textContent !== title) { tEl.textContent = title; tEl.title = title; }
      const st = statusLine(j);
      const sEl = li.querySelector(".job-status");
      if (sEl.textContent !== st) { sEl.textContent = st; sEl.title = st; }
      const bar = li.querySelector(".bar");
      const pct = Math.round((j.progress || 0) * 100);
      bar.hidden = !ACTIVE.has(j.status);
      const indet = j.status === "processing" || j.status === "queued" || (j.status === "downloading" && !pct);
      bar.classList.toggle("indeterminate", indet);
      if (!bar.hidden) ui("bar", bar, indet ? null : pct);
      if (indet) bar.removeAttribute("aria-valuenow"); else bar.setAttribute("aria-valuenow", pct);
      const acts = actions(j);
      if (li._acts !== acts) { li.querySelector(".job-acts").innerHTML = acts; li._acts = acts; }
    });
    existing.forEach((li) => li.remove());
  }

  $("jobs").addEventListener("click", async (e) => {
    const b = e.target.closest(".icon-btn");
    if (!b) return;
    const id = b.closest(".job").dataset.id;
    const j = state.jobs.find((x) => x.id === id);
    if (!j) return;
    switch (b.dataset.a) {
      case "cancel": await api(`/api/jobs/${id}/cancel`, {}).catch(() => {}); j.message = "Cancelando…"; break;
      case "play": native() && native().open_file(j.files[0]); break;
      case "reveal": native() && native().reveal(j.files && j.files[0] ? j.files[0] : j.folder); break;
      case "save": triggerFile(j); break;
      case "remove": state.jobs = state.jobs.filter((x) => x.id !== id); break;
      case "retry":
        state.jobs = state.jobs.filter((x) => x.id !== id);
        urlInput.value = j.url; state.fmt = j.fmt; state.q[j.fmt] = j.quality;
        pl.checked = !!j.playlist; state.playlist = pl.checked; save();
        renderFormat(); renderPlaylist(); onUrlChange(); startDownload();
        break;
    }
    renderJobs(); persistHistory();
  });
  $("clearDone").addEventListener("click", () => {
    state.jobs = state.jobs.filter((j) => ACTIVE.has(j.status));
    renderJobs(); persistHistory();
  });

  // Historial (solo escritorio: los archivos siguen en tu PC)
  function persistHistory() {
    if (state.mode !== "desktop") return;
    const done = state.jobs.filter((j) => j.status === "done").slice(0, 30);
    localStorage.setItem("ytd_history", JSON.stringify(done));
  }

  // Ctrl+V en cualquier parte pega el enlace
  document.addEventListener("paste", (e) => {
    if (document.activeElement === urlInput) return;
    const t = e.clipboardData.getData("text");
    if (t) { e.preventDefault(); urlInput.value = t.trim(); onUrlChange(); urlInput.focus(); }
  });
  // Enter fuera de un control también descarga
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.ctrlKey || e.altKey || e.metaKey) return;
    const a = document.activeElement;
    if (a && a !== document.body && a.matches("input, button, a, textarea, select")) return;
    e.preventDefault();
    startDownload();
  });

  // ---------- inicio ----------
  async function init() {
    pl.checked = state.playlist;
    renderFormat();
    renderPlaylist();
    setPreview("none");
    renderJobs();
    try {
      const cfg = await api("/api/config");
      state.mode = cfg.mode;
      ui("setMode", cfg.mode);
      if (cfg.version) $("ver").textContent = `Versión ${cfg.version}`;
      if (cfg.mode === "desktop") {
        state.folder = state.folder || cfg.default_folder;
        $("folderRow").hidden = false;
        renderFolder();
        try { state.jobs = JSON.parse(localStorage.getItem("ytd_history") || "[]"); } catch { state.jobs = []; }
        renderJobs();
      } else if (cfg.max_playlist) {
        $("plHint").textContent = `Descargar hasta ${cfg.max_playlist} videos de la lista en un archivo .zip`;
      }
      if (!cfg.ffmpeg) toast("No se encontró ffmpeg. No se puede convertir a MP3.", "warn");
    } catch (e) {
      toast("No se pudo conectar con el servidor", "error");
    }
    if (!COARSE) urlInput.focus();
  }

  // En la app de escritorio, los enlaces externos se abren en el navegador del sistema
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[target="_blank"]');
    if (a && window.pywebview && window.pywebview.api && window.pywebview.api.open_url) {
      e.preventDefault();
      window.pywebview.api.open_url(a.href);
    }
  });

  init();
})();
