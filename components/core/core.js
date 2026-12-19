/* Alaṅkāra core: what every component shares. One frame clock, the gliding lens and the page glide.
   Framework-free and dependency-free. It runs as a plain script and inside an ES module alike (strict mode, no
   `this`, no `export`): it fills globalThis.Alankara once, however many components bring it along. */
(function (G) {
  "use strict";
  const A = (G.Alankara = G.Alankara || {});
  if (A.core) return;
  A.core = true;
  A.version = "__ALANKARA_VERSION__";

  const mq = (q) => typeof matchMedia === "function" && matchMedia(q).matches;
  /* Reduced motion: the reader's setting, or the site's own switch (<html data-ak-motion="reduce">) */
  A.still = () => (typeof document !== "undefined" && document.documentElement.dataset.akMotion === "reduce") || mq("(prefers-reduced-motion: reduce)");

  /* A frame that always comes: the next animation frame, or 40 ms at the latest (some views pause animation frames).
     Anything that must happen (a capsule arriving, a page glide) runs on it, never on requestAnimationFrame alone. */
  A.frame = (fn) => {
    let done = false;
    const go = () => { if (!done) { done = true; fn(performance.now()); } };
    requestAnimationFrame(go); setTimeout(go, 40);
  };

  /* The gliding lens: tinted glass that travels to the item under the pointer, in its colour, and fits it (and its
     name, as it opens). A critically damped spring moves it in fixed 1/120 s steps (the same glide at any frame rate;
     it bends toward a new item instead of restarting) and it stretches a little along its path, like a drop. Items open
     only on real pointer movement (host.js-hot, item.hot): an item sliding under a still pointer changes nothing.
     Only for a fine pointer that can hover, and never with reduced motion. */
  A.glide = function glide(host, items, { pill = (el) => el, colour = () => "#f4f4f2" } = {}) {
    if (!host || !items.length || !mq("(hover:hover) and (pointer:fine)") || A.still()) return null;
    const lens = document.createElement("span"); lens.className = "glide-lens"; lens.setAttribute("aria-hidden", "true"); host.append(lens);   // last, so nth-child colours stay
    const W = 2 * Math.PI;   // settles in about a second
    const at = (el) => { const h = host.getBoundingClientRect(), r = pill(el).getBoundingClientRect();
      return { x: r.left - h.left - host.clientLeft, y: r.top - h.top - host.clientTop, w: r.width, h: r.height }; };
    let cur = null, raf = 0, last = 0, idle = 0, live = false, p = null, v = { x: 0, y: 0, w: 0, h: 0 };
    const step = (now) => {
      let dt = Math.min(0.25, (now - (last || now)) / 1000); last = now;
      if (cur) { const g = at(cur);
        while (dt > 0) { const s = Math.min(1 / 120, dt); dt -= s;
          for (const k of ["x", "y", "w", "h"]) { v[k] += (W * W * (g[k] - p[k]) - 2 * W * v[k]) * s; p[k] += v[k] * s; } } }
      const sx = Math.min(22, Math.abs(v.x) * 0.045), sy = Math.min(22, Math.abs(v.y) * 0.045);
      lens.style.transform = `translate(${(p.x - sx / 2).toFixed(2)}px,${(p.y - sy / 2).toFixed(2)}px)`;
      lens.style.width = (p.w + sx).toFixed(2) + "px"; lens.style.height = (p.h + sy).toFixed(2) + "px";
      const settled = !cur || Object.values(v).every((x) => Math.abs(x) < 0.5);
      raf = live || !settled ? requestAnimationFrame(step) : 0;
    };
    host.classList.add("js-hot");
    const pick = (el) => {
      clearTimeout(idle);
      if (!cur) { p = at(el); v = { x: 0, y: 0, w: 0, h: 0 };
        lens.style.transition = "none"; lens.style.setProperty("--lc", colour(el)); void lens.offsetWidth; lens.style.transition = ""; }
      cur = el; live = true; host.classList.add("gliding"); lens.style.setProperty("--lc", colour(el));
      if (!raf) { last = 0; raf = requestAnimationFrame(step); }
      items.forEach((i) => i.classList.toggle("hot", i === el));
    };
    host.addEventListener("pointermove", (e) => { const el = items.find((i) => i.contains(e.target)); if (el && (el !== cur || !host.classList.contains("gliding"))) pick(el); });
    host.addEventListener("pointerleave", () => { host.classList.remove("gliding"); items.forEach((i) => i.classList.remove("hot")); idle = setTimeout(() => { live = false; cur = null; }, 1100); });
    return lens;
  };

  /* Scrolling for you: slow in, slow out, paced by the distance (0.7 to 2.2 s). The reader's own wheel, touch or keys
     take over at once. With reduced motion it jumps. */
  let glideId = 0, gliding = false;
  A.stopGlide = () => { glideId++; gliding = false; };
  A.isGliding = () => gliding;
  if (typeof addEventListener === "function")
    ["wheel", "touchstart", "keydown", "pointerdown"].forEach((t) => addEventListener(t, (e) => {
      if (gliding && !(t === "pointerdown" && e.target.closest && e.target.closest("a,button"))) A.stopGlide(); }, { passive: true }));
  A.glideTo = function glideTo(y, done) {
    A.stopGlide();
    const from = scrollY, to = Math.max(0, Math.min(y, document.documentElement.scrollHeight - innerHeight)), d = to - from;
    if (A.still() || Math.abs(d) < 2) { scrollTo({ top: to, behavior: "instant" }); if (done) done(); return; }
    const dur = Math.min(2200, 700 + Math.sqrt(Math.abs(d)) * 22), t0 = performance.now(), mine = ++glideId;
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    gliding = true;
    const step = (now) => {
      if (mine !== glideId) return;
      const t = Math.min(1, (now - t0) / dur);
      scrollTo({ top: from + d * ease(t), behavior: "instant" });
      if (t < 1) A.frame(step); else { gliding = false; if (done) done(); }
    };
    A.frame(step);
  };
})(globalThis);
