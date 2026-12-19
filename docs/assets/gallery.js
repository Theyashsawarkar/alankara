// Alaṅkāra's gallery: the switches reload a component's live page with their values, the code tabs, search and sort.
// Copy buttons are the family page's own (home.js: .copy).
(function () {
  "use strict";
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  $$(".comp").forEach((card) => {
    const frame = card.querySelector("iframe");
    // a switch: one value per group (a radio group: click, or the arrow keys), then the live page reloads with them all
    const apply = () => {
      const q = new URLSearchParams();
      $$(".seg", card).forEach((g) => { const on = g.querySelector('[aria-checked="true"]'); if (on) q.set(g.dataset.key, on.dataset.value); });
      frame.src = frame.dataset.play + "?" + q;
    };
    $$(".seg", card).forEach((g) => {
      const bs = $$("button", g);
      const pick = (b, focus) => { bs.forEach((x) => { const on = x === b; x.setAttribute("aria-checked", on); x.tabIndex = on ? 0 : -1; }); if (focus) b.focus(); apply(); };
      bs.forEach((b, i) => { b.tabIndex = b.getAttribute("aria-checked") === "true" ? 0 : -1; b.onclick = () => pick(b);
        b.onkeydown = (e) => { const n = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!n) return; e.preventDefault(); pick(bs[(i + n + bs.length) % bs.length], true); }; });
    });
    // the code: one tab open at a time
    const tabs = $$('[role="tab"]', card), panels = $$(".c-panel", card);
    const show = (t, focus) => { tabs.forEach((x) => { const on = x === t; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; });
      panels.forEach((p) => { p.hidden = p.dataset.panel !== t.dataset.tab; }); if (focus) t.focus(); };
    tabs.forEach((t, i) => { t.onclick = () => show(t);
      t.onkeydown = (e) => { const n = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!n) return; e.preventDefault(); show(tabs[(i + n + tabs.length) % tabs.length], true); }; });
  });
  // search and sort
  const q = document.getElementById("g-q"), sort = document.getElementById("g-sort"), list = document.querySelector(".g-list");
  if (!q || !list) return;
  const cards = $$(".comp", list), count = document.querySelector(".g-count"), empty = document.querySelector(".g-empty");
  const run = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    const by = sort.value === "new" ? (a, b) => b.dataset.since.localeCompare(a.dataset.since, undefined, { numeric: true }) || a.dataset.name.localeCompare(b.dataset.name)
      : (a, b) => a.dataset.title.localeCompare(b.dataset.title);
    let n = 0;
    cards.slice().sort(by).forEach((c) => { const hay = (c.dataset.name + " " + c.dataset.title + " " + c.dataset.purpose).toLowerCase();
      const hit = words.every((w) => hay.includes(w)); c.hidden = !hit; if (hit) n++; list.append(c); });
    count.textContent = `${n} component${n === 1 ? "" : "s"}${words.length ? " found" : ""}`;
    empty.hidden = n > 0;
  };
  q.addEventListener("input", run); sort.addEventListener("change", run);
  const clear = document.querySelector(".g-clear"); if (clear) clear.onclick = () => { q.value = ""; run(); q.focus(); };
})();
