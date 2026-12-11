/* YT Descargador · capa visual (cristal, fondo ambiental y movimiento).
   app.js tiene toda la lógica y llama a window.UI.* cuando la interfaz cambia.
   Todo es opcional: si GSAP o Lenis no cargan, la herramienta sigue funcionando. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const G = window.gsap;
  const ST = window.ScrollTrigger;
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const FINE = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const MOTION = !!G && !REDUCED;
  if (G && ST) G.registerPlugin(ST);

  const root = document.documentElement;
  const DEFAULT_ART = "ambient.svg";
  const DEFAULT_ACCENT = { accent: "#f0a862", soft: "#f6cf9f", ink: "#20140a" };

  // Refracción con filtro SVG en backdrop-filter: solo Chromium (WebView2, Chrome, Edge).
  if (/Chrome\/|Edg\//.test(navigator.userAgent) && !/Firefox\//.test(navigator.userAgent)) root.classList.add("refract");

  /* ================= Fondo ambiental ================= */
  const amb = $("#ambient");
  let ambSrc = null, ambSeq = 0;

  function buildLayer(src) {
    const layer = document.createElement("div");
    layer.className = "amb-layer";
    ["b1", "b2", "b3"].forEach((b) => {
      const blob = document.createElement("div");
      blob.className = `amb-blob ${b}`;
      const img = document.createElement("img");
      img.alt = "";
      img.decoding = "async";
      img.src = src;
      blob.appendChild(img);
      layer.appendChild(blob);
    });
    return layer;
  }

  function ambient(url) {
    const src = url || DEFAULT_ART;
    if (src === ambSrc) return;
    ambSrc = src;
    const seq = ++ambSeq;
    const probe = new Image();
    probe.decoding = "async";
    probe.src = src;
    const show = () => {
      if (seq !== ambSeq) return;
      const layer = buildLayer(src);
      layer.style.opacity = "0";
      amb.appendChild(layer);
      const old = $$(".amb-layer", amb).filter((l) => l !== layer);
      const done = () => old.forEach((l) => l.remove());
      if (MOTION) {
        G.to(layer, { opacity: 1, duration: 1.8, ease: "power2.inOut", onComplete: done });
      } else {
        layer.style.opacity = "1"; done();
      }
      if (url) accentFrom(url); else setAccent(DEFAULT_ACCENT);
    };
    (probe.decode ? probe.decode() : Promise.resolve()).then(show, () => { if (url) { ambSrc = null; ambient(null); } });
  }

  /* Color de acento sacado de la miniatura (si el servidor de imágenes permite CORS) */
  function setAccent(a) {
    root.style.setProperty("--accent", a.accent);
    root.style.setProperty("--accent-soft", a.soft);
    root.style.setProperty("--accent-ink", a.ink);
  }
  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function accentFrom(url) {
    const seq = ambSeq;
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      if (seq !== ambSeq) return;
      try {
        const N = 36, c = document.createElement("canvas");
        c.width = c.height = N;
        const x = c.getContext("2d", { willReadFrequently: true });
        x.drawImage(im, 0, 0, N, N);
        const d = x.getImageData(0, 0, N, N).data;
        const B = 18, w = new Array(B).fill(0), hx = new Array(B).fill(0), hy = new Array(B).fill(0), ss = new Array(B).fill(0);
        for (let i = 0; i < d.length; i += 4) {
          const [h, s, l] = rgb2hsl(d[i], d[i + 1], d[i + 2]);
          if (s < .18 || l < .12 || l > .92) continue;
          const wt = s * (1 - Math.abs(l - .5) * 1.4);
          const k = Math.floor(h / (360 / B)) % B;
          w[k] += wt; ss[k] += s * wt;
          hx[k] += Math.cos(h * Math.PI / 180) * wt; hy[k] += Math.sin(h * Math.PI / 180) * wt;
        }
        let best = -1, bw = 0;
        w.forEach((v, k) => { const sum = v + .5 * (w[(k + 1) % B] + w[(k + B - 1) % B]); if (sum > bw) { bw = sum; best = k; } });
        if (best < 0 || bw < 3) { setAccent(DEFAULT_ACCENT); return; }
        let h = Math.atan2(hy[best], hx[best]) * 180 / Math.PI; if (h < 0) h += 360;
        const s = Math.min(.82, Math.max(.5, ss[best] / w[best] + .1));
        setAccent({
          accent: `hsl(${h.toFixed(0)} ${(s * 100).toFixed(0)}% 66%)`,
          soft: `hsl(${h.toFixed(0)} ${(s * 80).toFixed(0)}% 82%)`,
          ink: `hsl(${h.toFixed(0)} 45% 11%)`,
        });
      } catch { setAccent(DEFAULT_ACCENT); }
    };
    im.onerror = () => setAccent(DEFAULT_ACCENT);
    im.src = url;
  }

  /* ================= Segmented control ================= */
  function pill(animate = true) {
    const seg = $(".segmented");
    if (!seg) return;
    const on = $('.seg[aria-checked="true"]', seg);
    const p = $(".seg-pill", seg);
    if (!on || !p || !on.offsetWidth) return;
    const x = on.offsetLeft - 4, w = on.offsetWidth;
    if (MOTION && animate && p.dataset.ready) {
      G.to(p, { x, width: w, duration: .62, ease: "elastic.out(1, .78)", overwrite: "auto" });
      G.fromTo(p, { scaleX: 1.12, scaleY: .86 }, { scaleX: 1, scaleY: 1, duration: .7, ease: "elastic.out(1.1, .45)" });
    } else if (G) {
      G.set(p, { x, width: w });
    } else {
      p.style.transform = `translateX(${x}px)`; p.style.width = `${w}px`;
    }
    p.dataset.ready = "1";
  }

  /* ================= Menú de calidad ================= */
  const CHECK = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  let qSel = null, menuOpen = false, activeIdx = -1;
  const qBtn = $("#qBtn"), qMenu = $("#qMenu"), qLabel = $("#qBtnLabel");

  function syncSelect(sel) {
    qSel = sel;
    const opts = [...sel.options];
    qMenu.innerHTML = opts.map((o, i) =>
      `<li role="option" id="qo${i}" data-i="${i}" aria-selected="${o.selected}">${CHECK}<span></span></li>`).join("");
    $$("li span", qMenu).forEach((s, i) => { s.textContent = opts[i].textContent; });
    qLabel.textContent = opts[sel.selectedIndex] ? opts[sel.selectedIndex].textContent : "";
  }
  function setActive(i) {
    const items = $$("li", qMenu);
    if (!items.length) return;
    activeIdx = (i + items.length) % items.length;
    items.forEach((li, k) => li.classList.toggle("active", k === activeIdx));
    qMenu.setAttribute("aria-activedescendant", items[activeIdx].id);
  }
  function openMenu() {
    if (menuOpen || !qSel) return;
    menuOpen = true;
    qMenu.hidden = false;
    qBtn.setAttribute("aria-expanded", "true");
    setActive(qSel.selectedIndex);
    qMenu.focus({ preventScroll: true });
    if (MOTION) {
      G.fromTo(qMenu, { opacity: 0, scale: .86, y: -6 }, { opacity: 1, scale: 1, y: 0, duration: .45, ease: "back.out(1.6)" });
      G.fromTo($$("li", qMenu), { opacity: 0, y: -4 }, { opacity: 1, y: 0, duration: .3, stagger: .03, delay: .05 });
    }
  }
  function closeMenu(focusBtn = true) {
    if (!menuOpen) return;
    menuOpen = false;
    qBtn.setAttribute("aria-expanded", "false");
    const end = () => { if (!menuOpen) qMenu.hidden = true; };
    if (MOTION) G.to(qMenu, { opacity: 0, scale: .92, duration: .18, ease: "power2.in", onComplete: end });
    else end();
    if (focusBtn) qBtn.focus({ preventScroll: true });
  }
  function choose(i) {
    if (!qSel || !qSel.options[i]) return;
    qSel.selectedIndex = i;
    qSel.dispatchEvent(new Event("change", { bubbles: true }));
    syncSelect(qSel);
    closeMenu();
  }
  if (qBtn) {
    qBtn.addEventListener("click", () => (menuOpen ? closeMenu() : openMenu()));
    qBtn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); openMenu(); }
    });
    qMenu.addEventListener("click", (e) => {
      const li = e.target.closest("li");
      if (li) choose(+li.dataset.i);
    });
    qMenu.addEventListener("mousemove", (e) => {
      const li = e.target.closest("li");
      if (li) setActive(+li.dataset.i);
    });
    qMenu.addEventListener("keydown", (e) => {
      const k = e.key;
      if (k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); setActive(activeIdx + (k === "ArrowDown" ? 1 : -1)); }
      else if (k === "Home" || k === "End") { e.preventDefault(); setActive(k === "Home" ? 0 : -1); }
      else if (k === "Enter" || k === " ") { e.preventDefault(); e.stopPropagation(); choose(activeIdx); }
      else if (k === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); }
      else if (k === "Tab") { closeMenu(false); }
    });
    document.addEventListener("pointerdown", (e) => {
      if (menuOpen && !e.target.closest("#qPick")) closeMenu(false);
    });
  }

  /* ================= Barras de progreso fluidas ================= */
  function bar(b, pct) {
    const i = b.firstElementChild;
    if (!i) return;
    if (pct == null) {
      if (G) { G.killTweensOf(i); G.set(i, { clearProps: "transform" }); } else i.style.transform = "";
      b.dataset.indet = "1";
      return;
    }
    const s = Math.max(0, Math.min(1, pct / 100));
    if (MOTION) {
      if (b.dataset.indet) G.set(i, { scaleX: 0 });
      G.to(i, { scaleX: s, duration: .75, ease: "power2.out", overwrite: true });
    } else if (G) {
      G.set(i, { scaleX: s });
    } else {
      i.style.transform = `scaleX(${s})`;
    }
    delete b.dataset.indet;
  }

  function enterJob(li) {
    if (!MOTION) return;
    G.from(li, { opacity: 0, y: 18, scale: .97, duration: .7, ease: "expo.out", clearProps: "opacity,transform" });
  }
  function previewIn(el) {
    if (!MOTION || !el) return;
    G.fromTo(el, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: .5, ease: "power3.out", clearProps: "opacity,transform" });
    const t = $(".thumb", el);
    if (t) G.fromTo(t, { scale: .92 }, { scale: 1, duration: .8, ease: "expo.out", clearProps: "transform" });
  }

  function setMode(mode) {
    document.body.classList.toggle("is-desktop", mode === "desktop");
    if (ST) ST.refresh();
  }

  /* ================= Split de títulos ================= */
  function split(el) {
    if (el.dataset.splitDone) return;
    el.dataset.splitDone = "1";
    const walk = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(" ")); return; }
            const w = document.createElement("span"); w.className = "w";
            const inner = document.createElement("span"); inner.textContent = part;
            w.appendChild(inner); frag.appendChild(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1) walk(n);
      });
    };
    walk(el);
    return $$(".w > span", el);
  }

  /* ================= Arranque ================= */
  let lenis = null;
  function init() {
    // Lenis: scroll suave unido al ticker de GSAP
    if (MOTION && window.Lenis) {
      lenis = new window.Lenis({ lerp: .11, smoothWheel: true });
      if (ST) lenis.on("scroll", ST.update);
      G.ticker.add((t) => lenis.raf(t * 1000));
      G.ticker.lagSmoothing(0);
    }

    // Enlaces internos
    document.addEventListener("click", (e) => {
      const a = e.target.closest('a[href^="#"]');
      if (!a) return;
      const id = a.getAttribute("href");
      const target = id === "#top" ? 0 : document.querySelector(id);
      if (target === null) return;
      e.preventDefault();
      closeSheet();
      if (lenis) lenis.scrollTo(target, { offset: id === "#top" ? 0 : -90, duration: 1.4 });
      else if (target === 0) scrollTo({ top: 0, behavior: REDUCED ? "auto" : "smooth" });
      else target.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth" });
      if (id === "#top") setTimeout(() => { const u = $("#url"); if (u && FINE) u.focus({ preventScroll: true }); }, 900);
    });

    // Barra superior: transparente arriba, cristal al bajar
    const bar_ = $("#topbar"), inner = $(".topbar-inner");
    const onScroll = () => {
      const s = (window.scrollY || 0) > 24;
      bar_.classList.toggle("scrolled", s);
      inner.classList.toggle("on-glass", s);
    };
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // Menú móvil
    if ($("#burger")) $("#burger").addEventListener("click", () => (document.body.classList.contains("menu-open") ? closeSheet() : openSheet()));
    addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

    // Recolocar la píldora al cambiar el tamaño o cargar las fuentes
    addEventListener("resize", () => pill(false));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => pill(false));

    // Texto de ayuda más corto en pantallas estrechas
    const u = $("#url"), mq = matchMedia("(max-width: 480px)");
    const ph = () => { if (u) u.placeholder = mq.matches ? "Pega el enlace aquí" : "Pega aquí el enlace del video o la lista"; };
    ph(); mq.addEventListener("change", ph);

    magnetic();
    intro();
    reveals();
  }

  function openSheet() {
    const s = $("#sheet");
    document.body.classList.add("menu-open");
    $("#burger").setAttribute("aria-expanded", "true");
    s.hidden = false;
    if (lenis) lenis.stop();
    if (MOTION) {
      G.fromTo(s, { opacity: 0 }, { opacity: 1, duration: .35 });
      G.fromTo($$(".sheet-nav a", s), { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: .6, stagger: .06, ease: "expo.out" });
    }
  }
  function closeSheet() {
    if (!document.body.classList.contains("menu-open") || !$("#sheet")) return;
    document.body.classList.remove("menu-open");
    $("#burger").setAttribute("aria-expanded", "false");
    const s = $("#sheet");
    const end = () => { s.hidden = true; };
    if (MOTION) G.to(s, { opacity: 0, duration: .25, onComplete: end }); else end();
    if (lenis) lenis.start();
  }

  function magnetic() {
    if (!MOTION || !FINE) return;
    $$("#go, [data-magnetic]").forEach((btn) => {
      const inner = $(".go-inner", btn);
      const xTo = G.quickTo(btn, "x", { duration: .6, ease: "power3.out" });
      const yTo = G.quickTo(btn, "y", { duration: .6, ease: "power3.out" });
      const ixTo = inner && G.quickTo(inner, "x", { duration: .6, ease: "power3.out" });
      const iyTo = inner && G.quickTo(inner, "y", { duration: .6, ease: "power3.out" });
      btn.addEventListener("pointermove", (e) => {
        const r = btn.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const k = Math.min(1, 220 / r.width);
        xTo(dx * .22 * k); yTo(dy * .28);
        if (ixTo) { ixTo(dx * .1); iyTo(dy * .18); }
        btn.style.setProperty("--mx", `${((e.clientX - r.left) / r.width) * 100}%`);
        btn.style.setProperty("--my", `${((e.clientY - r.top) / r.height) * 100}%`);
      });
      btn.addEventListener("pointerleave", () => {
        G.to(btn, { x: 0, y: 0, duration: 1, ease: "elastic.out(1, .4)", overwrite: "auto" });
        if (inner) G.to(inner, { x: 0, y: 0, duration: 1, ease: "elastic.out(1, .4)", overwrite: "auto" });
        btn.style.setProperty("--mx", "50%"); btn.style.setProperty("--my", "0%");
      });
    });
  }

  function intro() {
    document.body.classList.remove("is-loading");
    const heroWords = split($("#heroTitle"));
    if (!MOTION) return;
    const tl = G.timeline({ defaults: { ease: "expo.out" } });
    tl.from(".topbar", { y: -24, opacity: 0, duration: 1 }, 0)
      .from(heroWords, { yPercent: 115, rotate: 4, duration: 1.15, stagger: .055 }, .1)
      .from(".hero-copy [data-intro]", { y: 22, opacity: 0, duration: 1, stagger: .1 }, .35)
      .from(".tool", { y: 40, opacity: 0, scale: .975, duration: 1.3, clearProps: "transform,opacity" }, .2)
      .from(".tool .urlbar, .tool .preview, .tool .opt, .tool .go-wrap", { y: 16, opacity: 0, duration: .9, stagger: .07, clearProps: "transform,opacity" }, .45)
      .from(".downloads", { opacity: 0, y: 12, duration: .8 }, .9)
      .add(() => pill(false), 0);
  }

  function reveals() {
    // Títulos de sección: palabras que suben
    $$("[data-split]").forEach((el) => {
      if (el.id === "heroTitle") return;
      const words = split(el);
      if (!MOTION || !ST) return;
      G.from(words, {
        yPercent: 115, rotate: 3, duration: 1.1, ease: "expo.out", stagger: .05,
        scrollTrigger: { trigger: el, start: "top 86%" },
      });
    });
    if (!MOTION || !ST) return;

    // Fade-up en lote
    const items = $$("[data-reveal]");
    G.set(items, { opacity: 0, y: 40 });
    ST.batch(items, {
      start: "top 88%",
      onEnter: (b) => G.to(b, { opacity: 1, y: 0, duration: 1.1, ease: "expo.out", stagger: .09, overwrite: true }),
    });

    // Chips que se encienden
    $$("[data-chips]").forEach((ul) => {
      G.from(ul.children, {
        scale: .7, opacity: 0, duration: .7, ease: "back.out(2)", stagger: .06,
        scrollTrigger: { trigger: ul, start: "top 92%" },
      });
    });

    // Pila de miniaturas que se abre
    const st = $$(".stack i");
    if (st.length) {
      G.from(st, {
        x: 0, rotate: 0, duration: 1.2, ease: "expo.out", stagger: .08,
        scrollTrigger: { trigger: ".stack", start: "top 90%" },
      });
    }

    // Línea entre pasos
    if ($(".steps-line i")) {
      G.to(".steps-line i", {
        scaleX: 1, ease: "none",
        scrollTrigger: { trigger: ".steps", start: "top 75%", end: "bottom 60%", scrub: .6 },
      });
    }

    // Ventana de la app con parallax
    $$("[data-parallax]").forEach((el) => {
      G.fromTo(el, { yPercent: 8 }, {
        yPercent: -8, ease: "none",
        scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true },
      });
    });

    // Frase del pie
    const fp = $(".foot-phrase");
    if (fp) G.from(fp, { letterSpacing: "0em", duration: 1.6, ease: "expo.out", scrollTrigger: { trigger: fp, start: "top 90%" } });
  }

  window.UI = { ambient, pill, syncSelect, bar, enterJob, previewIn, setMode, closeMenu: () => closeMenu(false) };

  ambient(null);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
