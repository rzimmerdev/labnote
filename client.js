(() => {
  if (window.__wrInstalled) return;
  window.__wrInstalled = true;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  // ---------- tabs ----------
  function selectTab(tabs, id) {
    $$(".wr-tab-bar button", tabs).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === id)));
    $$(":scope > .wr-tab-panel", tabs).forEach((p) => (p.hidden = p.dataset.tab !== id));
  }
  function revealHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    for (const tabs of $$(".wr-tabs")) {
      const panel = $$(":scope > .wr-tab-panel", tabs).find((p) => p.dataset.tab === id || p.querySelector("[id='" + CSS.escape(id) + "']"));
      if (panel) selectTab(tabs, panel.dataset.tab);
    }
    const el = document.getElementById(id);
    if (el && el.closest(".wr-tabs")) {
      el.scrollIntoView({ block: "center" });
      el.classList.add("wr-flash");
      setTimeout(() => el.classList.remove("wr-flash"), 1700);
    }
  }
  function initTabs() {
    for (const tabs of $$(".wr-tabs")) {
      if (tabs.dataset.ready) continue;
      tabs.dataset.ready = "1";
      selectTab(tabs, ($('.wr-tab-bar button[aria-selected="true"]', tabs) ?? $(".wr-tab-bar button", tabs)).dataset.tab);
      $$(".wr-tab-bar button", tabs).forEach((b) =>
        b.addEventListener("click", () => { selectTab(tabs, b.dataset.tab); history.replaceState(null, "", "#" + b.dataset.tab); }));
    }
    revealHash();
  }
  addEventListener("hashchange", revealHash);

  // ---------- Lean hovers ----------
  let tip, hideTimer = 0;
  const getTip = () => {
    if (tip && tip.isConnected) return tip;
    tip = document.createElement("div");
    tip.id = "wr-tip";
    tip.hidden = true;
    tip.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    tip.addEventListener("mouseleave", hide);
    document.body.appendChild(tip);
    return tip;
  };
  const inline = (t) => esc(t).replace(/`([^`]+)`/g, "<code>$1</code>").split(/\n\s*\n/).map((p) => `<p>${p}</p>`).join("");
  function leanHtml(d) {
    if (d.k === "tactic")
      return `<div class="lbl">Goal before</div><pre><code>${esc(d.t)}</code></pre><div class="lbl">Goal after</div><pre><code>${esc(d.d)}</code></pre>`;
    const sig = `<div class="sig"><b>${esc(d.n)}</b> : ${esc(d.t)}</div>`;
    const doc = d.d ? `<div class="doc">${inline(d.d)}</div>` : "";
    const link = d.l
      ? d.l.startsWith("#")
        ? `<a class="link" href="${esc(d.l)}">Jump to declaration ↓</a>`
        : `<a class="link" href="${esc(d.l)}" target="_blank" rel="noopener">Lean reference ↗</a>`
      : "";
    return sig + doc + link;
  }
  function show(target, html) {
    const t = getTip();
    clearTimeout(hideTimer);
    t.innerHTML = html;
    t.hidden = false;
    const r = target.getBoundingClientRect();
    const w = t.offsetWidth, h = t.offsetHeight;
    const x = Math.min(Math.max(8, r.left), innerWidth - w - 8);
    let y = r.bottom + 6;
    if (y + h > innerHeight - 8) y = Math.max(8, r.top - h - 6);
    t.style.left = x + "px";
    t.style.top = y + "px";
  }
  const hide = () => (hideTimer = setTimeout(() => tip && (tip.hidden = true), 140));
  const data = (el) => ({ k: el.dataset.k, n: el.dataset.n, t: el.dataset.t, d: el.dataset.d, l: el.dataset.l });
  document.addEventListener("mouseover", (e) => {
    const h = e.target.closest?.(".wr-h");
    if (h) show(h, leanHtml(data(h)));
  });
  document.addEventListener("mouseout", (e) => { if (e.target.closest?.(".wr-h")) hide(); });
  document.addEventListener("click", (e) => {
    const h = e.target.closest?.(".wr-h.wr-const");
    const l = h?.dataset.l;
    if (!l) return;
    if (l.startsWith("#")) { history.pushState(null, "", l); revealHash(); } else window.open(l, "_blank", "noopener");
  });

  // ---------- generator widget ----------
  function mountGenerator(el) {
    const M = JSON.parse(el.dataset.model);
    const KEY = `wr-demo:${M.version}:generator`;
    const fresh = () => ({ history: [], env: { t: 0, z: [0, 0], rho: 0.9 } });
    let saved = true;
    let state = fresh();
    try { state = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { saved = false; }
    const save = () => {
      try { localStorage.setItem(KEY, JSON.stringify(state)); saved = true; } catch { saved = false; }
      status.textContent = saved ? "History saved in this browser." : "History not saved (storage unavailable).";
    };

    el.innerHTML = `<div class="gen"><canvas></canvas><div>
      <div class="gen-btns"><button data-a="sample">Sample</button><button data-a="run">Run</button>
      <button class="ghost" data-a="clear">Clear</button><button class="ghost" data-a="export">Export</button></div>
      <div class="gen-env"></div><div class="gen-status"></div>
      <div class="gen-list"><table><thead><tr><th>t</th><th>x</th><th>y</th><th>ρ</th></tr></thead><tbody></tbody></table></div></div></div>`;
    const canvas = $("canvas", el), env = $(".gen-env", el), status = $(".gen-status", el), tbody = $("tbody", el);
    const runBtn = $('[data-a="run"]', el);
    let sample = null, timer = 0;

    const randn = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
    const forward = (z) => {
      let h = z;
      M.layers.forEach((L, i) => {
        const out = L.b.map((b, j) => b + L.W[j].reduce((s, w, k) => s + w * h[k], 0));
        h = i < M.layers.length - 1 ? out.map(Math.tanh) : out;
      });
      return h;
    };
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

    function doSample() {
      const x = forward([randn(), randn()]);
      sample = { x: x[0], y: x[1] };
      draw(); info();
    }
    function step() {
      if (!el.isConnected) { clearInterval(timer); return; }
      const e = state.env;
      const s = Math.sqrt(1 - e.rho * e.rho);
      const z = [e.rho * e.z[0] + s * randn(), e.rho * e.z[1] + s * randn()];
      const x = forward(z);
      const prev = state.history[state.history.length - 1];
      let rho = e.rho;
      if (prev) rho = clamp(rho + 0.25 * (Math.hypot(x[0] - prev.x, x[1] - prev.y) - 0.35), 0.05, 0.98);
      state.env = { t: e.t + 1, z, rho };
      state.history.push({ t: e.t + 1, x: +x[0].toFixed(4), y: +x[1].toFixed(4), rho: +rho.toFixed(3) });
      if (state.history.length > 2000) state.history.splice(0, state.history.length - 2000);
      save(); draw(); info(); rows();
    }
    function toggleRun() {
      if (timer) { clearInterval(timer); timer = 0; } else timer = setInterval(step, 120);
      runBtn.textContent = timer ? "Stop" : "Run";
      runBtn.classList.toggle("on", !!timer);
    }
    function info() {
      const last = state.history[state.history.length - 1];
      env.textContent =
        `t = ${state.env.t}   ρ = ${state.env.rho.toFixed(2)}` +
        (last ? `\nlast run  = (${last.x.toFixed(2)}, ${last.y.toFixed(2)})` : "") +
        (sample ? `\nlast sample = (${sample.x.toFixed(2)}, ${sample.y.toFixed(2)})` : "");
      env.style.whiteSpace = "pre";
    }
    function rows() {
      tbody.innerHTML = state.history.slice(-120).reverse()
        .map((r) => `<tr><td>${r.t}</td><td>${r.x.toFixed(3)}</td><td>${r.y.toFixed(3)}</td><td>${r.rho.toFixed(2)}</td></tr>`).join("");
    }

    const xs = M.data.map((p) => p[0]), ys = M.data.map((p) => p[1]);
    const box = [Math.min(...xs) - 0.4, Math.max(...xs) + 0.4, Math.min(...ys) - 0.4, Math.max(...ys) + 0.4];
    function draw() {
      const dpr = devicePixelRatio || 1;
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (!W) return;
      canvas.width = W * dpr; canvas.height = H * dpr;
      const g = canvas.getContext("2d");
      g.scale(dpr, dpr);
      const cs = getComputedStyle(el);
      const col = (n) => cs.getPropertyValue(n).trim();
      const sc = Math.min(W / (box[1] - box[0]), H / (box[3] - box[2]));
      const ox = (W - sc * (box[1] - box[0])) / 2, oy = (H - sc * (box[3] - box[2])) / 2;
      const px = (x) => ox + (x - box[0]) * sc, py = (y) => H - oy - (y - box[2]) * sc;
      g.fillStyle = col("--wr-muted"); g.globalAlpha = 0.28;
      for (const [x, y] of M.data) { g.beginPath(); g.arc(px(x), py(y), 2, 0, 7); g.fill(); }
      const tail = state.history.slice(-300);
      g.strokeStyle = col("--wr-accent"); g.fillStyle = col("--wr-accent");
      tail.forEach((p, i) => {
        const a = 0.15 + 0.85 * (i / tail.length);
        if (i) { g.globalAlpha = a * 0.5; g.beginPath(); g.moveTo(px(tail[i - 1].x), py(tail[i - 1].y)); g.lineTo(px(p.x), py(p.y)); g.stroke(); }
        g.globalAlpha = a; g.beginPath(); g.arc(px(p.x), py(p.y), 2.6, 0, 7); g.fill();
      });
      const last = tail[tail.length - 1];
      if (last) { g.globalAlpha = 1; g.lineWidth = 2; g.beginPath(); g.arc(px(last.x), py(last.y), 6, 0, 7); g.stroke(); }
      if (sample) { g.globalAlpha = 1; g.fillStyle = col("--wr-accent2"); g.beginPath(); g.arc(px(sample.x), py(sample.y), 5, 0, 7); g.fill(); }
    }

    el.addEventListener("click", (e) => {
      const a = e.target.closest("button")?.dataset.a;
      if (a === "sample") doSample();
      else if (a === "run") toggleRun();
      else if (a === "clear") { state = fresh(); sample = null; save(); draw(); info(); rows(); }
      else if (a === "export") {
        const blob = new Blob([JSON.stringify({ model: M.version, ...state }, null, 1)], { type: "application/json" });
        const u = URL.createObjectURL(blob);
        Object.assign(document.createElement("a"), { href: u, download: "generator-history.json" }).click();
        URL.revokeObjectURL(u);
      }
    });
    new ResizeObserver(draw).observe(canvas);
    status.textContent = saved ? "History saved in this browser." : "History not saved (storage unavailable).";
    info(); rows(); draw();
  }
  function initWidgets() {
    for (const w of $$(".wr-widget")) {
      if (w.dataset.ready) continue;
      w.dataset.ready = "1";
      if (w.dataset.widget === "generator") mountGenerator(w);
    }
  }

  // ---------- dark-mode toggle ----------
  // Quartz's own toggle lives in a sidebar, which the "minimal" frame does not render. This one sits in the
  // top-right corner of the page column. It sets the same attribute and storage key as Quartz's darkmode plugin.
  function initThemeToggle() {
    const col = $('.page[data-frame="minimal"] .center.minimal');
    if (!col || $(".wr-theme-toggle", col)) return;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "wr-theme-toggle";
    b.setAttribute("aria-label", "Toggle dark mode");
    b.innerHTML =
      '<svg class="wr-sun" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' +
      '<svg class="wr-moon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
    b.addEventListener("click", () => {
      const next = document.documentElement.getAttribute("saved-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("saved-theme", next);
      try { localStorage.setItem("theme", next); } catch {}
      document.dispatchEvent(new CustomEvent("themechange", { detail: { theme: next } }));
    });
    col.prepend(b);
  }

  const init = () => { initTabs(); initWidgets(); initThemeToggle(); };
  document.addEventListener("nav", init);
  if (document.readyState !== "loading") init(); else document.addEventListener("DOMContentLoaded", init);
})();
