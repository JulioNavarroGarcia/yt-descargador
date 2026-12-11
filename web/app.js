(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const token = new URLSearchParams(location.hash.slice(1)).get("t");
  if (token) sessionStorage.setItem("ytd_t", token);
  const TOKEN = token || sessionStorage.getItem("ytd_t");

  const QUALITIES = {
    MP4: [["best", "Máxima"], ["1080", "1080p", "HD"], ["720", "720p"], ["480", "480p"], ["360", "360p"]],
    MP3: [["320", "320", "kbps"], ["256", "256", "kbps"], ["192", "192", "kbps"], ["128", "128", "kbps"]],
  };
  const ICONS = {
    folder: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
    save: '<svg viewBox="0 0 24 24"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19h14"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    retry: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/></svg>',
  };

  const saved = JSON.parse(localStorage.getItem("ytd_settings") || "{}");
  const state = {
    mode: "web",
    fmt: saved.fmt || "MP4",
    q: { MP4: saved.qMP4 || "best", MP3: saved.qMP3 || "192" },
    folder: saved.folder || "",
    jobs: [],          // {id, ...datos del servidor}
    lastInfoUrl: "",
    info: null,
  };

  const save = () => localStorage.setItem("ytd_settings", JSON.stringify({
    fmt: state.fmt, qMP4: state.q.MP4, qMP3: state.q.MP3, folder: state.folder,
  }));

  // ---------- API ----------
  async function api(path, body) {
    const opts = { headers: { "Content-Type": "application/json" } };
    if (TOKEN) opts.headers["X-Token"] = TOKEN;
    if (body !== undefined) { opts.method = "POST"; opts.body = JSON.stringify(body); }
    const r = await fetch(path, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
    return data;
  }
  const native = () => window.pywebview && window.pywebview.api;

  // ---------- UI util ----------
  let toastT;
  function toast(msg, warn = false) {
    const t = $("toast");
    t.textContent = msg;
    t.className = "toast show" + (warn ? " warn" : "");
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.className = "toast" + (warn ? " warn" : "")), 3200);
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDur = (s) => {
    s = Math.round(s || 0);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return s ? (h ? `${h}:${String(m).padStart(2, "0")}` : m) + ":" + String(sec).padStart(2, "0") : "";
  };
  const fmtViews = (n) => !n ? "" : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".0", "")} M vistas` : n >= 1e3 ? `${Math.round(n / 1e3)} mil vistas` : `${n} vistas`;

  // ---------- formato y calidad ----------
  function renderFormat() {
    document.querySelectorAll(".fmt").forEach((b) => b.setAttribute("aria-checked", b.dataset.fmt === state.fmt));
    $("chips").innerHTML = QUALITIES[state.fmt].map(([v, label, sub]) =>
      `<button class="chip" role="radio" data-q="${v}" aria-checked="${state.q[state.fmt] === v}">${label}${sub ? `<small>${sub}</small>` : ""}</button>`
    ).join("");
    $("goTxt").textContent = `Descargar ${state.fmt}`;
  }
  document.querySelectorAll(".fmt").forEach((b) => b.addEventListener("click", () => {
    state.fmt = b.dataset.fmt; save(); renderFormat();
  }));
  $("chips").addEventListener("click", (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    state.q[state.fmt] = c.dataset.q; save(); renderFormat();
  });

  // ---------- URL y vista previa ----------
  const urlInput = $("url");
  let infoTimer, infoSeq = 0;

  function setPreview(st, title, meta, thumb, dur) {
    const p = $("preview");
    p.dataset.state = st;
    $("pTitle").textContent = title;
    $("pMeta").textContent = meta;
    $("pDur").textContent = dur || "";
    const img = $("pThumb");
    img.classList.remove("on");
    if (thumb) { img.onload = () => img.classList.add("on"); img.src = thumb; } else img.removeAttribute("src");
  }
  const emptyPreview = () => setPreview("empty", "La vista previa aparecerá aquí", "Acepta videos, Shorts y listas de reproducción");

  function looksLikeUrl(u) { return /^https?:\/\/\S+\.\S+/.test(u); }

  function onUrlChange() {
    const u = urlInput.value.trim();
    $("clear").hidden = !u;
    $("urlBar").classList.remove("bad");
    clearTimeout(infoTimer);
    if (!u) { state.lastInfoUrl = ""; state.info = null; emptyPreview(); return; }
    if (!looksLikeUrl(u)) return;
    const key = u + "|" + $("playlist").checked;
    if (key === state.lastInfoUrl) return;
    infoTimer = setTimeout(() => loadInfo(u, key), 350);
  }

  async function loadInfo(u, key) {
    state.lastInfoUrl = key;
    const seq = ++infoSeq;
    setPreview("loading", "Cargando", "Buscando el video");
    try {
      const info = await api("/api/info", { url: u, playlist: $("playlist").checked });
      if (seq !== infoSeq) return;
      state.info = info;
      if (info.type === "playlist") {
        setPreview("ready", info.title, `Lista · ${info.count} videos${info.uploader ? " · " + info.uploader : ""}`, info.thumbnail);
      } else {
        setPreview("ready", info.title, [info.uploader, fmtViews(info.views)].filter(Boolean).join(" · "), info.thumbnail, fmtDur(info.duration));
      }
    } catch (e) {
      if (seq !== infoSeq) return;
      state.info = null;
      state.lastInfoUrl = "";
      $("urlBar").classList.add("bad");
      setPreview("error", "No se pudo leer ese enlace", e.message);
    }
  }

  urlInput.addEventListener("input", onUrlChange);
  urlInput.addEventListener("keydown", (e) => { if (e.key === "Enter") startDownload(); });
  $("playlist").addEventListener("change", onUrlChange);
  $("clear").addEventListener("click", () => { urlInput.value = ""; onUrlChange(); urlInput.focus(); });
  $("paste").addEventListener("click", async () => {
    let txt = "";
    try {
      txt = native() ? await native().paste() : await navigator.clipboard.readText();
    } catch { /* sin permiso */ }
    if (!txt) { urlInput.focus(); toast("Presiona Ctrl+V para pegar el enlace"); return; }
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
    const u = urlInput.value.trim();
    if (!u) { urlInput.focus(); $("urlBar").classList.add("bad"); toast("Primero pega un enlace de YouTube", true); return; }
    go.disabled = true;
    try {
      const job = await api("/api/download", {
        url: u, fmt: state.fmt, quality: state.q[state.fmt],
        playlist: $("playlist").checked, folder: state.folder,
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
      toast(e.message, true);
    } finally {
      go.disabled = false;
    }
  }
  go.addEventListener("click", startDownload);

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
      toast("¡Listo! Tu descarga empezó");
      triggerFile(j);
    } else {
      toast(`¡Listo! ${j.fmt} guardado`);
    }
  }
  function triggerFile(j) {
    const a = document.createElement("a");
    a.href = `/api/jobs/${j.id}/file`;
    a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  }

  function statusLine(j) {
    if (j.status === "downloading") {
      const pct = Math.round((j.progress || 0) * 100);
      return `<span class="pct">${pct}%</span>${j.speed ? `<span>${esc(j.speed)}</span>` : ""}${j.eta ? `<span>· ${esc(j.eta)}</span>` : ""}${j.playlist && j.count ? `<span class="msg">· ${esc(j.index)}/${esc(j.count)}</span>` : ""}`;
    }
    return `<span class="msg">${esc(j.message)}</span>`;
  }

  function actions(j) {
    if (ACTIVE.has(j.status)) return `<button class="act" data-a="cancel" title="Cancelar">${ICONS.x}</button>`;
    if (j.status === "done") {
      if (state.mode === "desktop") {
        const one = j.files && j.files.length === 1;
        return (one ? `<button class="act primary" data-a="play" title="Abrir">${ICONS.play}</button>` : "") +
          `<button class="act" data-a="reveal" title="Mostrar en carpeta">${ICONS.folder}</button>`;
      }
      return j.has_file ? `<button class="act primary" data-a="save" title="Guardar otra vez">${ICONS.save}</button>` : "";
    }
    return `<button class="act" data-a="retry" title="Reintentar">${ICONS.retry}</button>` +
      `<button class="act" data-a="remove" title="Quitar">${ICONS.x}</button>`;
  }

  function renderJobs() {
    $("dlSec").hidden = !state.jobs.length;
    $("dlCount").textContent = state.jobs.length;
    const ul = $("jobs");
    const existing = new Map([...ul.children].map((li) => [li.dataset.id, li]));
    state.jobs.forEach((j, i) => {
      let li = existing.get(j.id);
      if (!li) {
        li = document.createElement("li");
        li.dataset.id = j.id;
        li.innerHTML = `<div class="jt"><img alt=""><span class="badge"></span></div>
          <div class="body"><div class="title"></div><div class="status"></div><div class="bar"><i></i></div></div>
          <div class="acts"></div>`;
      }
      existing.delete(j.id);
      if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null);
      li.className = `job ${j.status}`;
      const thumb = j.thumbnail || j._thumb;
      const img = li.querySelector("img");
      if (thumb && img.getAttribute("src") !== thumb) img.src = thumb;
      li.querySelector(".badge").textContent = j.fmt;
      li.querySelector(".title").textContent = j.title || j._title || j.url;
      li.querySelector(".status").innerHTML = statusLine(j);
      li.querySelector(".bar i").style.width = `${Math.round((j.status === "done" ? 1 : j.progress || 0) * 100)}%`;
      const acts = actions(j);
      if (li._acts !== acts) { li.querySelector(".acts").innerHTML = acts; li._acts = acts; }
    });
    existing.forEach((li) => li.remove());
  }

  $("jobs").addEventListener("click", async (e) => {
    const b = e.target.closest(".act");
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
        $("playlist").checked = j.playlist; renderFormat(); onUrlChange(); startDownload();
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

  // Pegar con Ctrl+V en cualquier parte
  document.addEventListener("paste", (e) => {
    if (document.activeElement === urlInput) return;
    const t = e.clipboardData.getData("text");
    if (t) { urlInput.value = t.trim(); onUrlChange(); }
  });

  // ---------- inicio ----------
  async function init() {
    renderFormat();
    emptyPreview();
    try {
      const cfg = await api("/api/config");
      state.mode = cfg.mode;
      $("ver").textContent = "v" + cfg.version;
      $("modeTag").textContent = cfg.mode === "desktop" ? "Escritorio" : "Web";
      if (cfg.mode === "desktop") {
        state.folder = state.folder || cfg.default_folder;
        $("folderRow").hidden = false;
        renderFolder();
        state.jobs = JSON.parse(localStorage.getItem("ytd_history") || "[]");
        renderJobs();
      } else if (cfg.max_playlist) {
        $("plHint").textContent = `hasta ${cfg.max_playlist} videos, se descargan en un .zip`;
      }
      if (!cfg.ffmpeg) toast("Falta ffmpeg: MP3 no funcionará", true);
    } catch (e) {
      toast("No se pudo conectar con el servidor", true);
    }
    urlInput.focus();
  }
  init();
})();
