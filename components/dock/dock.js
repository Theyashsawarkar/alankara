/* Alaṅkāra dock: the floating bottom navbar (theyashsawarkar.dev's, the reference for every site's dock).
   Needs core.js (the dist file carries it). Markup:

     <nav class="dock" aria-label="Pages">
       <a class="home on" href="/" aria-label="Site, home"><img src="logo.svg" alt="" width="34" height="34"></a>
       <div class="tabs">
         <a href="#tour"><svg class="ic" ...></svg><span class="lb">Tour</span></a> ...
       </div>
     </nav>

   const d = Alankara.dock(nav, { mode: "sections" | "pages", home: ".home", tabs: ".tabs a" });
   d.setCurrent(el)   the capsule travels to el (a tab, or the home link; null: nothing is current)
   d.itemFor(path)    the home link or tab whose href is that path (pages mode: for a router)
   d.refresh()        re-measure the names and the capsule after the tabs changed
*/
(function (G) {
  "use strict";
  const A = (G.Alankara = G.Alankara || {});
  if (A.dock) return;

  A.dock = function dock(nav, opts) {
    if (typeof nav === "string") nav = document.querySelector(nav);
    if (!nav) return null;
    if (nav.__alankaraDock) return nav.__alankaraDock;
    const o = Object.assign({ mode: "sections", home: ".home", tabs: ".tabs a", lens: true, spyAt: 0.4, offset: 32 }, opts || {});
    const $$ = (s, r) => Array.from((r || nav).querySelectorAll(s));
    const still = A.still();
    const homeEl = o.home ? nav.querySelector(o.home) : null;
    if (homeEl) homeEl.classList.add("ak-home");
    const tabsEl = nav.querySelector(".tabs");
    const realTabs = () => $$(o.tabs).filter((a) => !a.closest(".pill-ink"));
    const places = () => (homeEl ? [homeEl] : []).concat(realTabs());
    const measure = () => $$(".lb", tabsEl || nav).forEach((lb) => { if (!lb.closest(".pill-ink")) lb.style.setProperty("--lw", Math.ceil(lb.scrollWidth) + 1 + "px"); });

    // names open to exactly their width, so the whole slow-in, slow-out curve is seen
    measure();
    if (o.lens) A.glide(nav, places());

    /* The near-white capsule sits on the place you're on and travels to the next one, carrying a dark copy of the tab
       row (and of the logo) so whatever passes under it reads dark. Home is a place too: arriving there the capsule
       fades out (3x quicker than it travels) and Home wears its hover look instead; leaving Home it fades in on the
       way. It always travels from where it was; it never pops up somewhere. */
    let pillEl = null, pillInk = null, homeInk = null, at = null, vel = { x: 0, w: 0, o: 0 }, running = 0, last = 0, alive = 0, lastGoal = null;
    const current = () => realTabs().find((a) => a.classList.contains("on")) || (homeEl && homeEl.classList.contains("on") ? homeEl : null);
    const goal = () => {
      const el = current();
      if (!el) return lastGoal ? Object.assign({}, lastGoal, { o: 0 }) : null;
      const h = nav.getBoundingClientRect(), r = el.getBoundingClientRect();
      lastGoal = { x: r.left - h.left - nav.clientLeft, y: r.top - h.top - nav.clientTop, w: r.width, h: r.height, o: el === homeEl ? 0 : 1 };
      return lastGoal;
    };
    const draw = (g) => {
      pillEl.style.transform = `translate(${at.x.toFixed(2)}px,${g.y.toFixed(2)}px)`;
      pillEl.style.width = at.w.toFixed(2) + "px"; pillEl.style.height = g.h + "px";
      const h = nav.getBoundingClientRect();
      if (pillInk) { const t = tabsEl.getBoundingClientRect();
        pillInk.style.transform = `translate(${(t.left - h.left - nav.clientLeft - at.x).toFixed(2)}px,${(t.top - h.top - nav.clientTop - g.y).toFixed(2)}px)`; }
      if (homeInk) { const r = homeEl.getBoundingClientRect();
        homeInk.style.transform = `translate(${(r.left - h.left - nav.clientLeft - at.x).toFixed(2)}px,${(r.top - h.top - nav.clientTop - g.y).toFixed(2)}px)`; }
      pillEl.style.opacity = Math.max(0, Math.min(1, at.o)).toFixed(3);
    };
    const step = (now) => {
      let dt = Math.min(0.25, (now - (last || now)) / 1000); last = now;
      const g = goal(); if (!g) { running = 0; return; }
      if (!at) at = { x: g.x, w: g.w, o: g.o };
      const W = 2 * Math.PI, WO = 3 * W;
      while (dt > 0) { const s = Math.min(1 / 120, dt); dt -= s;
        for (const k of ["x", "w", "o"]) { const w = k === "o" ? WO : W; vel[k] += (w * w * (g[k] - at[k]) - 2 * w * vel[k]) * s; at[k] += vel[k] * s; } }
      const quiet = Math.abs(vel.x) < 0.3 && Math.abs(vel.w) < 0.3 && Math.abs(vel.o) < 0.01 && Math.abs(g.x - at.x) < 0.3 && Math.abs(g.w - at.w) < 0.3 && Math.abs(g.o - at.o) < 0.01;
      if (quiet) { at = { x: g.x, w: g.w, o: g.o }; vel = { x: 0, w: 0, o: 0 }; }   // land exactly: no faint capsule left on Home
      draw(g);
      running = now < alive || !quiet ? (A.frame(step), 1) : 0;
    };
    const kick = (ms) => { if (!pillEl) return; alive = performance.now() + (ms || 1400); if (!running) { last = 0; running = 1; A.frame(step); } };

    if (!still && tabsEl) {
      pillEl = document.createElement("span"); pillEl.className = "dock-pill"; pillEl.setAttribute("aria-hidden", "true");
      pillInk = tabsEl.cloneNode(true); pillInk.className = "tabs pill-ink"; pillInk.removeAttribute("id");
      $$("a", pillInk).forEach((a) => { a.removeAttribute("href"); a.removeAttribute("aria-current"); a.tabIndex = -1; });
      pillEl.append(pillInk);
      const copies = $$("a", pillInk);
      new MutationObserver(() => realTabs().forEach((a, i) => { if (copies[i]) copies[i].className = a.className; }))
        .observe(tabsEl, { subtree: true, attributes: true, attributeFilter: ["class"] });
      if (homeEl) {
        homeInk = homeEl.cloneNode(true); homeInk.classList.remove("on", "hot"); homeInk.classList.add("home-ink");
        ["href", "aria-label", "aria-current"].forEach((k) => homeInk.removeAttribute(k)); homeInk.tabIndex = -1;
        pillEl.append(homeInk);
      }
      // last in the nav, so a site's own nav.querySelector(".tabs"), (".home") or (".brand") still finds the real ones,
      // never the copies inside the capsule (it floats above them by its z-index, wherever it sits)
      nav.append(pillEl); nav.classList.add("js-pill");
      kick(600);
      nav.addEventListener("transitionrun", () => kick());
      addEventListener("resize", () => { at = null; kick(300); });
      if ("ResizeObserver" in G) new ResizeObserver(() => kick(600)).observe(nav);
      if (document.fonts) document.fonts.ready.then(() => { measure(); at = null; kick(300); });
    }

    const mark = (el) => {
      const value = o.mode === "pages" ? "page" : "true";
      places().forEach((t) => { const on = t === el; t.classList.toggle("on", on); on ? t.setAttribute("aria-current", value) : t.removeAttribute("aria-current"); });
    };
    const setCurrent = (el) => { mark(el || null); kick(); };
    const page = (p) => p.replace(/index\.html$/, "");
    const itemFor = (path) => places().find((t) => t.href && page(new URL(t.href, location.href).pathname) === page(path)) || null;

    /* One-page sites: the section on screen is current (the top of the page is Home). A click glides the page there
       and the capsule goes straight to the clicked tab; the scroll spy pauses while the page glides. */
    if (o.mode === "sections") {
      const tabs = realTabs().filter((a) => (a.getAttribute("href") || "").startsWith("#") || (a.hash && page(new URL(a.href, location.href).pathname) === page(location.pathname)));
      const secs = tabs.map((a) => ({ a, s: a.hash.length > 1 && document.getElementById(decodeURIComponent(a.hash.slice(1))) })).filter((x) => x.s);
      const spy = () => {
        if (A.isGliding()) return;   // while the page glides to the tab you chose, the capsule is already there
        const y = innerHeight * o.spyAt; let on = null;
        for (const x of secs) if (x.s.getBoundingClientRect().top < y) on = x.a;
        const want = on || homeEl;
        if (want !== current()) setCurrent(want); else kick();
      };
      if (secs.length) { addEventListener("scroll", spy, { passive: true }); spy(); }   // no sections here (a reading page): the markup says where you are
      $$("a[href*='#']").filter((a) => !a.closest(".dock-pill")).forEach((a) => a.addEventListener("click", (e) => {
        const u = new URL(a.href, location.href);
        if (page(u.pathname) !== page(location.pathname) || u.search !== location.search || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
        const t = u.hash.length > 1 && document.getElementById(decodeURIComponent(u.hash.slice(1)));
        if (!t && u.hash !== "#top") return;
        e.preventDefault();
        setCurrent(a === homeEl || !realTabs().includes(a) ? homeEl : a);
        const y = !t || u.hash === "#top" ? 0 : t.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(t).scrollMarginTop) || o.offset);
        A.glideTo(y, () => { history.replaceState(history.state, "", u.hash); spy(); });
      }));
    }

    const api = { el: nav, mode: o.mode, setCurrent, current, itemFor, refresh: () => { measure(); kick(600); } };
    nav.__alankaraDock = api;
    return api;
  };
})(globalThis);
