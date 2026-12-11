(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  // Token privado de la app de escritorio (#t=...). Se guarda por si la página se recarga.
  const token = new URLSearchParams(location.hash.slice(1)).get("t");
  if (token) sessionStorage.setItem("ytd_t", token);
  const TOKEN = token || sessionStorage.getItem("ytd_t");

  // [valor, etiqueta, subetiqueta]
  const QUALITIES = {
    MP4: [["best", "Máx.", "la mejor"], ["1080", "1080", "Full HD"], ["720", "720", "HD"], ["480", "480", "SD"], ["360", "360", "ligero"]],
    MP3: [["320", "320", "kbps"], ["256", "256", "kbps"], ["192", "192", "kbps"], ["128", "128", "kbps"]],
  };
  const qLabel = (fmt, q) => fmt === "MP3" ? `${q} kbps` : q === "best" ? "calidad máxima" : `${q}p`;

  const ICONS = {
    folder: '<svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15L19 12z"/></svg>',
    save: '<svg viewBox="0 0 24 24"><path d="M12 4v12m0 0-5-5m5 5 5-5M5 20h14"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><path d="M7.5 7.5h9v9h-9z" fill="currentColor"/></svg>',
    retry: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5"/></svg>',
  };
  const STATUS = {
    queued: "En cola", downloading: "Descargando", processing: "Procesando",
    done: "Listo", error: "Error", cancelled: "Cancelado",
  };

  const saved = JSON.parse(localStorage.getItem("ytd_settings") || "{}");
  const state = {
    mode: "web",
    fmt: saved.fmt === "MP3" ? "MP3" : "MP4",
    q: { MP4: saved.qMP4 || "best", MP3: saved.qMP3 || "192" },
    folder: saved.folder || "",
    jobs: [],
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

  // ---------- utilidades ----------
  let toastT;
  function toast(msg, warn = false) {
    const t = $("toast");
    t.textContent = msg;
    t.className = "toast show" + (warn ? " warn" : "");
    clearTimeout(toastT);
    toastT = setTimeout(() => (t.className = "toast" + (warn ? " warn" : "")), 3400);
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
  const pad2 = (n) => String(n).padStart(2, "0");

  // ---------- formato y calidad ----------
  function renderFormat() {
    document.querySelectorAll(".fmt").forEach((b) => b.setAttribute("aria-checked", b.dataset.fmt === state.fmt));
    $("chips").innerHTML = QUALITIES[state.fmt].map(([v, label, sub]) =>
      `<button type="button" class="tick" role="radio" data-q="${v}" aria-checked="${state.q[state.fmt] === v}">${label}<small>${sub}</small></button>`
    ).join("");
    $("goTxt").textContent = `${state.fmt} · ${qLabel(state.fmt, state.q[state.fmt])}`;
  }
  document.querySelectorAll(".fmt").forEach((b) => b.addEventListener("click", () => {
    state.fmt = b.dataset.fmt; save(); renderFormat();
  }));
  $("chips").addEventListener("click", (e) => {
    const c = e.target.closest(".tick");
    if (!c) return;
    state.q[state.fmt] = c.dataset.q; save(); renderFormat();
  });
  // flechas dentro de los grupos de opciones
  function arrowNav(group, sel, onPick) {
    group.addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      const items = [...group.querySelectorAll(sel)];
      const i = items.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const next = items[(i + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length];
      onPick(next);
      group.querySelector(`${sel}[aria-checked="true"]`)?.focus();
    });
  }
  arrowNav(document.querySelector(".formats"), ".fmt", (b) => { state.fmt = b.dataset.fmt; save(); renderFormat(); });
  arrowNav($("chips"), ".tick", (b) => { state.q[state.fmt] = b.dataset.q; save(); renderFormat(); });

  // ---------- enlace y vista previa ----------
  const COARSE = matchMedia("(pointer: coarse)").matches;
  const urlInput = $("url");
  const urlBar = $("urlBar");
  let infoTimer, infoSeq = 0;

  function setPreview(st, { kicker = "", title = "", meta = "", thumb = "", dur = "" } = {}) {
    const p = $("preview");
    p.dataset.state = st;
    $("pKick").textContent = kicker;
    const t = $("pTitle");
    if (st === "loading") t.innerHTML = '<span class="skel"></span><span class="skel"></span>';
    else t.textContent = title;
    $("pMeta").textContent = meta;
    $("pDur").textContent = dur;
    const img = $("pThumb");
    img.classList.remove("on");
    if (thumb) { img.onload = () => img.classList.add("on"); img.src = thumb; }
    else { img.onload = null; img.removeAttribute("src"); }
  }
  const emptyPreview = () => setPreview("empty", {
    kicker: "Sin enlace",
    meta: COARSE && state.mode !== "desktop" ? "En la app de videos toca Compartir, luego Copiar enlace, y pégalo arriba."
      : "Pega un enlace en el campo de arriba, o pulsa Ctrl+V en cualquier parte de la ventana.",
  });

  const looksLikeUrl = (u) => /^https?:\/\/\S+\.\S+/.test(u);

  function onUrlChange() {
    const u = urlInput.value.trim();
    $("clear").hidden = !u;
    urlBar.classList.remove("bad");
    clearTimeout(infoTimer);
    if (!u) { state.lastInfoUrl = ""; state.info = null; infoSeq++; emptyPreview(); return; }
    if (!looksLikeUrl(u)) {
      state.lastInfoUrl = ""; state.info = null; infoSeq++;
      setPreview("empty", { kicker: "Esperando un enlace completo", meta: "Debe empezar con https:// — por ejemplo, el que copias desde la barra de direcciones o con Compartir." });
      return;
    }
    const key = u + "|" + $("playlist").checked;
    if (key === state.lastInfoUrl) return;
    infoTimer = setTimeout(() => loadInfo(u, key), 350);
  }

  async function loadInfo(u, key) {
    state.lastInfoUrl = key;
    const seq = ++infoSeq;
    setPreview("loading", { kicker: "Leyendo el enlace", meta: "" });
    try {
      const info = await api("/api/info", { url: u, playlist: $("playlist").checked });
      if (seq !== infoSeq) return;
      state.info = info;
      if (info.type === "playlist") {
        setPreview("ready", {
          kicker: `Lista · ${info.count} videos`,
          title: info.title,
          meta: info.uploader || "",
          thumb: info.thumbnail,
        });
      } else {
        setPreview("ready", {
          kicker: "Listo para descargar",
          title: info.title,
          meta: [info.uploader, fmtViews(info.views)].filter(Boolean).join(" · "),
          thumb: info.thumbnail,
          dur: fmtDur(info.duration),
        });
      }
    } catch (e) {
      if (seq !== infoSeq) return;
      state.info = null;
      state.lastInfoUrl = "";
      urlBar.classList.add("bad");
      setPreview("error", { kicker: "No se pudo leer", title: "Revisa el enlace", meta: e.message });
    }
  }

  urlInput.addEventListener("input", onUrlChange);
  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && urlInput.value) { urlInput.value = ""; onUrlChange(); }
  });
  $("playlist").addEventListener("change", onUrlChange);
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
      urlBar.classList.remove("bad"); void urlBar.offsetWidth; urlBar.classList.add("bad");
      toast("Primero pega un enlace", true);
      return;
    }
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
      toast("Listo. Tu navegador está guardando el archivo.");
      triggerFile(j);
    } else {
      toast(`Listo. ${j.fmt} guardado en la carpeta.`);
    }
  }
  function triggerFile(j) {
    const a = document.createElement("a");
    a.href = `/api/jobs/${j.id}/file`;
    a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  }

  function statusLine(j) {
    const parts = [`<span class="st">${STATUS[j.status] || esc(j.status)}</span>`];
    if (j.status === "downloading") {
      if (j.playlist && j.count) parts.push(`<span>${esc(j.index || 1)} de ${esc(j.count)}</span>`);
      if (j.speed) parts.push(`<span>${esc(j.speed)}</span>`);
      if (j.eta) parts.push(`<span>faltan ${esc(j.eta)}</span>`);
      if (!j.speed && !j.eta && j.message) parts.push(`<span class="msg">${esc(j.message)}</span>`);
    } else if (j.status === "done") {
      parts.push(`<span>${esc(j.fmt)} · ${esc(qLabel(j.fmt, j.quality))}</span>`);
      if (j.files && j.files.length > 1) parts.push(`<span>${j.files.length} archivos</span>`);
      if (j.failed) parts.push(`<span class="msg">${esc(j.failed)} no se pudieron bajar</span>`);
    } else if (j.status !== "cancelled" && j.message && j.message !== STATUS[j.status] && j.message.replace(/…$/, "") !== STATUS[j.status]) {
      parts.push(`<span class="msg">${esc(j.message)}</span>`);
    }
    return parts.join("");
  }

  function actions(j) {
    if (ACTIVE.has(j.status)) return `<button type="button" class="act" data-a="cancel" title="Cancelar" aria-label="Cancelar">${ICONS.stop}</button>`;
    if (j.status === "done") {
      let html = "";
      if (state.mode === "desktop") {
        if (j.files && j.files.length === 1) html += `<button type="button" class="act primary" data-a="play" title="Abrir" aria-label="Abrir">${ICONS.play}</button>`;
        html += `<button type="button" class="act" data-a="reveal" title="Mostrar en la carpeta" aria-label="Mostrar en la carpeta">${ICONS.folder}</button>`;
      } else if (j.has_file) {
        html += `<button type="button" class="act primary" data-a="save" title="Guardar otra vez" aria-label="Guardar otra vez">${ICONS.save}</button>`;
      }
      return html + `<button type="button" class="act" data-a="remove" title="Quitar de la lista" aria-label="Quitar de la lista">${ICONS.x}</button>`;
    }
    return `<button type="button" class="act" data-a="retry" title="Reintentar" aria-label="Reintentar">${ICONS.retry}</button>` +
      `<button type="button" class="act" data-a="remove" title="Quitar de la lista" aria-label="Quitar de la lista">${ICONS.x}</button>`;
  }

  function renderJobs() {
    const n = state.jobs.length;
    $("dlCount").textContent = pad2(n);
    $("qEmpty").hidden = n > 0;
    $("clearDone").hidden = !state.jobs.some((j) => !ACTIVE.has(j.status));
    const ol = $("jobs");
    const existing = new Map([...ol.children].map((li) => [li.dataset.id, li]));
    state.jobs.forEach((j, i) => {
      let li = existing.get(j.id);
      if (!li) {
        li = document.createElement("li");
        li.dataset.id = j.id;
        li.innerHTML = `<div class="job-thumb"><img alt=""><span class="badge"></span></div>
          <div class="job-body"><div class="job-title"></div><div class="job-status"></div></div>
          <div class="job-acts"><span class="job-pct"></span><span class="job-btns"></span></div>
          <div class="job-bar" aria-hidden="true"><i></i></div>`;
      }
      existing.delete(j.id);
      if (ol.children[i] !== li) ol.insertBefore(li, ol.children[i] || null);
      li.className = `job ${j.status}`;
      const thumb = j.thumbnail || j._thumb;
      const img = li.querySelector("img");
      if (thumb && img.getAttribute("src") !== thumb) img.src = thumb;
      li.querySelector(".badge").textContent = j.fmt;
      const title = j.title || j._title || j.url;
      const tEl = li.querySelector(".job-title");
      if (tEl.textContent !== title) { tEl.textContent = title; tEl.title = title; }
      const st = statusLine(j);
      if (li._st !== st) { li.querySelector(".job-status").innerHTML = st; li._st = st; }
      const pct = Math.round((j.progress || 0) * 100);
      li.querySelector(".job-pct").innerHTML = j.status === "downloading" && (pct > 0 || j.speed) ? `${pct}<small>%</small>` : "";
      li.querySelector(".job-bar i").style.width = `${j.status === "done" ? 100 : pct}%`;
      const acts = actions(j);
      if (li._acts !== acts) { li.querySelector(".job-btns").innerHTML = acts; li._acts = acts; }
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
        $("playlist").checked = !!j.playlist; renderFormat(); onUrlChange(); startDownload();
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
    renderFormat();
    emptyPreview();
    renderJobs();
    try {
      const cfg = await api("/api/config");
      state.mode = cfg.mode;
      $("ver").textContent = "v" + cfg.version;
      $("modeTag").textContent = cfg.mode === "desktop" ? "Escritorio" : "Web";
      if (cfg.mode === "desktop") {
        state.folder = state.folder || cfg.default_folder;
        $("folderRow").hidden = false;
        renderFolder();
        try { state.jobs = JSON.parse(localStorage.getItem("ytd_history") || "[]"); } catch { state.jobs = []; }
        renderJobs();
      } else if (cfg.max_playlist) {
        $("plHint").textContent = `Hasta ${cfg.max_playlist} videos; llegan juntos en un .zip.`;
      }
      if (!urlInput.value.trim()) emptyPreview();
      if (!cfg.ffmpeg) toast("Falta ffmpeg: MP3 no funcionará", true);
    } catch (e) {
      $("modeTag").textContent = "Sin conexión";
      toast("No se pudo conectar con el servidor", true);
    }
    if (!COARSE) urlInput.focus();
  }
  init();
})();
