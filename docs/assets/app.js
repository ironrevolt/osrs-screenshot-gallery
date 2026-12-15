// OSRS screenshot dashboard + gallery. No build step, no dependencies.
// All state lives in the URL hash so any view (filters, a single shot) is linkable:
//   #/dashboard?acct=MyAccount
//   #/gallery?acct=MyAccount&q=nex&cat=Collection%20Log&from=2026-01-01&to=2026-12-31&shot=<id>

import { parsePath, idFor } from "./parse.js";
import * as local from "./local.js";

const root = document.getElementById("osrs-gallery");
const MANIFEST_URL = root.dataset.manifest || ""; // empty = no published set
const MEDIA = (root.dataset.media || "media/").replace(/\/?$/, "/");
const $ = (s, el = root) => el.querySelector(s);

// ---------- Categories & colour (fixed slot order = validated CVD-safe order) ----------
const CAT_SLOTS = ["Boss Kills", "Combat Achievements", "Collection Log", "Chest Loot", "Levels", "Clue Scroll Rewards"];
const STACK = [...CAT_SLOTS, "Other"];
const group = (c) => (CAT_SLOTS.includes(c) ? c : "Other");
const color = (g) => (CAT_SLOTS.includes(g) ? `var(--cat-${CAT_SLOTS.indexOf(g) + 1})` : "var(--cat-other)");
const VALUE_PREFIX = { "Boss Kills": "KC ", Levels: "Lvl ", "Clue Scroll Rewards": "#" };
const SERIES_NOUN = { "Boss Kills": "kill count", Levels: "level", "Clue Scroll Rewards": "clues completed" };

// ---------- Formatting ----------
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtDate = (d) => `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtMonth = (k) => `${MON[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
const fmtNum = (n) => n.toLocaleString("en-US");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const plural = (n, w) => `${fmtNum(n)} ${w}${n === 1 ? "" : "s"}`;
function ago(d) {
  const s = (Date.now() - d) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return plural(Math.round(s / 3600), "hour") + " ago";
  if (s < 86400 * 60) return plural(Math.round(s / 86400), "day") + " ago";
  return plural(Math.round(s / 86400 / 30.4), "month") + " ago";
}
const title = (i) => (i.category === "Clue Scroll Rewards" ? `${i.subject} clue` : i.category === "Uncategorized" ? "Screenshot" : i.subject);
const badge = (i) => (i.value == null ? "" : `${VALUE_PREFIX[i.category] ?? ""}${fmtNum(i.value)}`);
// Images are written as <img data-img=id data-kind=thumb|full> and given a src
// when they near the viewport: a static path for the published set, or an
// object URL made from the file on disk for a local folder.
const img = (i, attrs = "", kind = "thumb") => `<img data-img="${i.id}" data-kind="${kind}" ${attrs}>`;
async function urlFor(i, kind) {
  if (source.kind === "published") return `${MEDIA}${kind}/${i.id}.webp`;
  return kind === "full" ? local.fullURL(i) : local.thumbURL(i);
}
const imgIO = new IntersectionObserver((es) => {
  for (const e of es) if (e.isIntersecting) {
    imgIO.unobserve(e.target);
    const i = BYID.get(e.target.dataset.img);
    if (i) urlFor(i, e.target.dataset.kind).then((u) => (e.target.src = u)).catch(() => e.target.classList.add("broken"));
  }
}, { rootMargin: "600px" });
new MutationObserver((ms) => {
  for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) {
    if (n.matches("img[data-img]")) imgIO.observe(n);
    n.querySelectorAll?.("img[data-img]").forEach((x) => imgIO.observe(x));
  }
}).observe(root, { childList: true, subtree: true });
const lastDayOfMonth = (k) => `${k}-${pad(new Date(+k.slice(0, 4), +k.slice(5, 7), 0).getDate())}`;

// ---------- State (mirrors the hash) ----------
const NONE = "-"; // cat=- in the URL: no categories selected
let gCats = [];   // categories shown as chips for the current account
const state = { view: "dashboard", acct: "all", q: "", cats: [], from: "", to: "", sort: "new", shot: "", series: "" };
const DEFAULTS = { ...state };
const GRID_VIEWS = new Set(["gallery", "favorites"]); // views that use the filterable grid
const isGrid = (v) => GRID_VIEWS.has(v);

// ---------- Favorites (kept in this browser, by screenshot id) ----------
// Ids come from account/category/filename, so a favorite sticks across reloads,
// rescans, the saved copy and the published set.
const FAV_KEY = "osrs-favorites";
const FAVS = new Set((() => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { return []; } })());
const isFav = (id) => FAVS.has(id);
const STAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.5 6 .9-4.35 4.25 1 6L12 17l-5.4 2.85 1-6L3.3 9.6l6-.9z"/></svg>`;
const starBtn = (id, extra = "") =>
  `<button class="fav${extra}" data-fav="${id}" aria-pressed="${isFav(id)}" aria-label="${isFav(id) ? "Remove from favorites" : "Add to favorites"}" title="${isFav(id) ? "Remove from favorites" : "Add to favorites"} (F)">${STAR}</button>`;
function toggleFav(id) {
  isFav(id) ? FAVS.delete(id) : FAVS.add(id);
  try { localStorage.setItem(FAV_KEY, JSON.stringify([...FAVS])); } catch {}
  const on = isFav(id), label = on ? "Remove from favorites" : "Add to favorites";
  root.querySelectorAll(`[data-fav="${id}"]`).forEach((b) => {
    b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-label", label); b.title = `${label} (F)`;
    b.closest(".shot-wrap")?.classList.toggle("unfaved", state.view === "favorites" && !on);
  });
  renderFavCount();
}
function renderFavCount() {
  const n = byAccount().filter((i) => isFav(i.id)).length;
  $("#fav-count").textContent = n ? fmtNum(n) : "";
}

function readHash() {
  const [path, qs = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const p = new URLSearchParams(qs);
  Object.assign(state, DEFAULTS, {
    view: GRID_VIEWS.has(path) ? path : "dashboard",
    acct: p.get("acct") || "all",
    q: p.get("q") || "",
    cats: (p.get("cat") || "").split(",").filter(Boolean),
    from: p.get("from") || "",
    to: p.get("to") || "",
    sort: p.get("sort") || "new",
    shot: p.get("shot") || "",
    series: p.get("series") || "",
  });
}
function hashFor(s) {
  const p = new URLSearchParams();
  if (s.acct !== "all") p.set("acct", s.acct);
  if (isGrid(s.view)) {
    if (s.q) p.set("q", s.q);
    if (s.cats.length) p.set("cat", s.cats.join(","));
    if (s.from) p.set("from", s.from);
    if (s.to) p.set("to", s.to);
    if (s.sort !== "new") p.set("sort", s.sort);
  } else if (s.series) p.set("series", s.series);
  if (s.shot) p.set("shot", s.shot);
  const qs = p.toString().replace(/\+/g, "%20");
  return `#/${s.view}${qs ? "?" + qs : ""}`;
}
// replace=true updates the URL without a history entry and renders directly.
function navigate(patch, { replace = false, render: doRender = true } = {}) {
  const next = { ...state, ...patch };
  const h = hashFor(next);
  if (replace || h === location.hash) {
    Object.assign(state, next);
    history.replaceState(null, "", h);
    if (doRender) render();
  } else location.hash = h; // hashchange -> readHash -> render
}

// ---------- Data ----------
let ALL = [], BYID = new Map(), ACCOUNTS = [], NOW = new Date();
let source = { kind: "none" };

function prepare(items, accounts, now) {
  NOW = now;
  ALL = items.map((i) => {
    const d = new Date(+i.ts.slice(0, 4), +i.ts.slice(5, 7) - 1, +i.ts.slice(8, 10), +i.ts.slice(11, 13), +i.ts.slice(14, 16), +i.ts.slice(17, 19));
    return {
      ...i, d, day: i.ts.slice(0, 10), month: i.ts.slice(0, 7), group: group(i.category),
      hay: `${i.subject} ${i.category} ${i.account} ${i.value ?? ""} ${i.ts.slice(0, 10)} ${MON[d.getMonth()]}`.toLowerCase(),
    };
  }).sort((a, b) => b.ts.localeCompare(a.ts) || a.id.localeCompare(b.id));
  BYID = new Map(ALL.map((i) => [i.id, i]));
  ACCOUNTS = accounts ?? [...countBy(ALL, (i) => i.account)].sort((a, b) => b[1] - a[1]).map(([a]) => a);
}
const byAccount = () => (state.acct === "all" ? ALL : ALL.filter((i) => i.account === state.acct));
const favBase = () => (state.view === "favorites" ? byAccount().filter((i) => isFav(i.id)) : byAccount());
function galleryItems() {
  const tokens = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  const cats = new Set(state.cats);
  const out = favBase().filter((i) =>
    (!cats.size || cats.has(i.category)) &&
    (!state.from || i.ts >= state.from) &&
    (!state.to || i.ts.slice(0, state.to.length) <= state.to) &&
    tokens.every((t) => i.hay.includes(t)));
  return state.sort === "old" ? out.slice().reverse() : out; // ALL is newest-first
}

// ---------- Tooltip ----------
const tip = $("#tooltip");
function placeTip(x, y) {
  const r = tip.getBoundingClientRect(), off = 14;
  let left = x + off, top = y + off;
  if (left + r.width > innerWidth - 8) left = x - r.width - off;
  if (top + r.height > innerHeight - 8) top = y - r.height - off;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, top)}px`;
}
function showTip(html, x, y) { tip.innerHTML = html; tip.hidden = false; placeTip(x, y); }
function hideTip() { tip.hidden = true; }
function wireTips(el, tips, onClick) {
  const target = (e) => { const t = e.target.closest("[data-tip]"); return t && el.contains(t) ? t : null; };
  el.onpointermove = (e) => { const t = target(e); t ? showTip(tips[+t.dataset.tip], e.clientX, e.clientY) : hideTip(); };
  el.onpointerleave = hideTip;
  el.onfocusin = (e) => { const t = target(e); if (t) { const r = t.getBoundingClientRect(); showTip(tips[+t.dataset.tip], r.right, r.bottom); } };
  el.onfocusout = hideTip;
  el.onclick = (e) => { const t = target(e); if (t && onClick) { hideTip(); onClick(+t.dataset.tip); } };
  el.onkeydown = (e) => { const t = target(e); if (t && onClick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); hideTip(); onClick(+t.dataset.tip); } };
}
const tipRow = (label, value, sw) =>
  `<div class="r"><span class="k">${sw ? `<i class="swatch" style="background:${sw}"></i>` : ""}${esc(label)}</span><span class="v">${esc(value)}</span></div>`;

// ---------- Chart helpers ----------
function ticks(min, max, count = 4, integer = true) {
  if (max <= min) max = min + 1;
  const raw = (max - min) / count, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  let step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  if (integer) step = Math.max(1, step);
  const out = [];
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 2; v += step) out.push(+v.toFixed(8));
  return out;
}
const topRounded = (x, y, w, h, r) => {
  r = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h}Z`;
};
const tableMode = {};
let heatAllYears = false;
function table(head, rows, numCols = []) {
  const th = head.map((h, i) => `<th${numCols.includes(i) ? ' class="num"' : ""}>${esc(h)}</th>`).join("");
  const tr = rows.map((r) => `<tr>${r.map((c, i) => `<td${numCols.includes(i) ? ' class="num"' : ""}>${esc(c)}</td>`).join("")}</tr>`).join("");
  return `<div class="table-wrap"><table class="data"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}
const countBy = (arr, f) => arr.reduce((m, x) => m.set(f(x), (m.get(f(x)) || 0) + 1), new Map());

// ---------- Dashboard ----------
function sessionsOf(items) {
  const asc = items.slice().sort((a, b) => a.d - b.d);
  const out = [];
  for (const i of asc) {
    const s = out.at(-1);
    if (s && i.d - s.end <= 3 * 3600e3) { s.items.push(i); s.end = i.d; } else out.push({ start: i.d, end: i.d, items: [i] });
  }
  return out;
}

function renderTiles(items, sessions) {
  const days = [...new Set(items.map((i) => i.day))].sort();
  let streak = 0, run = 0, prev = null;
  for (const k of days) {
    const d = new Date(k + "T12:00:00");
    run = prev && (d - prev) / 86400e3 < 1.5 ? run + 1 : 1;
    streak = Math.max(streak, run); prev = d;
  }
  const clog = items.filter((i) => i.category === "Collection Log");
  const latest = items[0];
  const tiles = [
    { hero: true, label: "Screenshots", value: fmtNum(items.length), note: items.length ? `since ${fmtDate(items.at(-1).d)}` : "" },
    { label: "Days with screenshots", value: fmtNum(days.length), note: `longest run: ${plural(streak, "day")} in a row` },
    { label: "Play sessions", value: fmtNum(sessions.length), note: sessions.length ? `${(items.length / sessions.length).toFixed(1)} screenshots per session` : "" },
    { label: "Collection log items", value: fmtNum(clog.length), note: clog[0] ? `latest: ${clog[0].subject}` : "" },
    { label: "Last screenshot", value: latest ? ago(latest.d) : "–", note: latest ? `${title(latest)} ${badge(latest)}` : "" },
  ];
  $("#tiles").innerHTML = tiles.map((t) =>
    `<div class="tile${t.hero ? " hero" : ""}"><div class="label">${esc(t.label)}</div><div class="value">${esc(t.value)}</div><div class="note">${esc(t.note)}</div></div>`).join("");
}

function renderHeatmap(items) {
  const el = $("#heatmap");
  const perDay = new Map();
  for (const i of items) (perDay.get(i.day) ?? perDay.set(i.day, []).get(i.day)).push(i);
  if (tableMode.heatmap) {
    const rows = [...perDay.entries()].sort((a, b) => b[0].localeCompare(a[0]))
      .map(([k, arr]) => [fmtDate(arr[0].d), arr.length, [...countBy(arr, (i) => i.category)].map(([c, n]) => `${c} ${n}`).join(", ")]);
    el.innerHTML = table(["Day", "Screenshots", "Categories"], rows, [1]);
    return;
  }
  if (!items.length) { el.innerHTML = `<p class="empty">No screenshots.</p>`; return; }
  const level = (n) => (n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 7 ? 3 : 4);
  const L = 34, TOP = 16, S = Math.max(13, Math.min(18, Math.floor((el.clientWidth - L) / 54))), C = S - 2, BLOCK = TOP + 7 * S + 14;
  const today = NOW;
  const allYears = [];
  for (let y = items[0].d.getFullYear(); y >= items.at(-1).d.getFullYear(); y--) allYears.push(y);
  const years = heatAllYears ? allYears : allYears.slice(0, 3);
  const more = allYears.length - years.length;
  const tips = [], keys = [];
  let svg = "";
  years.forEach((y, yi) => {
    const oy = yi * BLOCK, jan1 = new Date(y, 0, 1), off = jan1.getDay();
    svg += `<text x="0" y="${oy + 11}" style="fill:var(--text-primary);font-weight:600">${y}</text>`;
    for (let m = 0; m < 12; m++) {
      const d = new Date(y, m, 1);
      const col = Math.floor((Math.round((d - jan1) / 86400e3) + off) / 7);
      svg += `<text x="${L + col * S}" y="${oy + 11}">${MON[m]}</text>`;
    }
    [1, 3, 5].forEach((r) => (svg += `<text x="0" y="${oy + TOP + r * S + 9}">${DOW[r]}</text>`));
    for (let d = new Date(jan1); d.getFullYear() === y && d <= today; d.setDate(d.getDate() + 1)) {
      const doy = Math.round((d - jan1) / 86400e3), col = Math.floor((doy + off) / 7), row = d.getDay();
      const k = dayKey(d), arr = perDay.get(k) || [];
      const lv = level(arr.length);
      let attrs = "";
      if (arr.length) {
        const n = tips.length;
        keys.push(k);
        const breakdown = [...countBy(arr, (i) => i.group)].sort((a, b) => STACK.indexOf(a[0]) - STACK.indexOf(b[0]));
        tips.push(`<div class="t">${fmtDate(d)} · ${plural(arr.length, "screenshot")}</div>` +
          breakdown.map(([g, c]) => tipRow(g, c, color(g))).join("") + img(arr[0], 'alt=""'));
        attrs = ` data-tip="${n}" tabindex="0" role="button" aria-label="${fmtDate(d)}: ${plural(arr.length, "screenshot")}" class="cell" style="cursor:pointer;fill:var(--heat-${lv})"`;
      } else attrs = ` style="fill:var(--heat-0)"`;
      svg += `<rect x="${L + col * S}" y="${oy + TOP + row * S}" width="${C}" height="${C}" rx="2"${attrs}/>`;
    }
  });
  const W = L + 54 * S, H = years.length * BLOCK;
  const legend = `<div class="heat-legend">Fewer ${[0, 1, 2, 3, 4].map((l, i) => `<i class="swatch" title="${["0", "1", "2–3", "4–7", "8+"][i]}" style="background:var(--heat-${l})"></i>`).join("")} More <span style="margin-left:6px">(0 · 1 · 2–3 · 4–7 · 8+)</span></div>`;
  const toggle = allYears.length > 3
    ? `<button class="link-btn" data-act="heat-years">${more ? `Show ${plural(more, "earlier year")}` : "Show fewer years"}</button>` : "";
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Screenshots per day calendar">${svg}</svg><div class="heat-foot">${toggle}${legend}</div>`;
  wireTips(el, tips, (n) => navigate({ view: "gallery", q: "", cats: [], from: keys[n], to: keys[n], shot: "" }));
}

function renderMonthly(items) {
  const el = $("#monthly");
  const present = STACK.filter((g) => items.some((i) => i.group === g));
  const others = [...new Set(items.filter((i) => i.group === "Other").map((i) => i.category))];
  $("#monthly-legend").innerHTML = present.map((g) =>
    `<span><i class="swatch" style="background:${color(g)}"></i>${esc(g === "Other" && others.length ? `Other (${others.join(", ")})` : g)}</span>`).join("");
  if (!items.length) { el.innerHTML = `<p class="empty">No screenshots.</p>`; return; }
  const months = [];
  for (let d = new Date(items.at(-1).d.getFullYear(), items.at(-1).d.getMonth(), 1); d <= items[0].d; d.setMonth(d.getMonth() + 1))
    months.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  const counts = new Map(months.map((m) => [m, Object.fromEntries(STACK.map((g) => [g, 0]))]));
  for (const i of items) counts.get(i.month)[i.group]++;
  const totals = months.map((m) => Object.values(counts.get(m)).reduce((a, b) => a + b, 0));

  if (tableMode.monthly) {
    el.innerHTML = table(["Month", ...present, "Total"],
      months.map((m, k) => [fmtMonth(m), ...present.map((g) => counts.get(m)[g]), totals[k]]).reverse(),
      present.map((_, k) => k + 1).concat(present.length + 1));
    return;
  }
  const W = Math.max(560, el.clientWidth), H = 240, M = { l: 36, r: 8, t: 18, b: 36 };
  const pw = W - M.l - M.r, ph = H - M.t - M.b;
  const yt = ticks(0, Math.max(...totals), 4), yMax = yt.at(-1);
  const y = (v) => M.t + ph - (v / yMax) * ph;
  const band = pw / months.length, bw = Math.min(24, band * 0.72);
  let svg = yt.map((v) => `<line class="${v ? "gridline" : "baseline"}" x1="${M.l}" x2="${W - M.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${M.l - 6}" y="${y(v) + 4}" text-anchor="end">${fmtNum(v)}</text>`).join("");
  const tips = [];
  const every = band >= 34 ? 1 : band >= 16 ? 3 : 6;
  const maxIdx = totals.indexOf(Math.max(...totals));
  months.forEach((m, k) => {
    const cx = M.l + band * k + band / 2, x0 = cx - bw / 2;
    let cum = 0, segs = present.filter((g) => counts.get(m)[g]);
    segs.forEach((g, si) => {
      const v = counts.get(m)[g];
      const yTop = y(cum + v), yBot = y(cum) - (si > 0 ? 2 : 0); // 2px surface gap between segments
      const h = Math.max(1, yBot - yTop);
      svg += si === segs.length - 1
        ? `<path d="${topRounded(x0, yTop, bw, h, 4)}" style="fill:${color(g)}"/>`
        : `<rect x="${x0}" y="${yTop}" width="${bw}" height="${h}" style="fill:${color(g)}"/>`;
      cum += v;
    });
    if (k === maxIdx) svg += `<text x="${cx}" y="${y(totals[k]) - 5}" text-anchor="middle" style="fill:var(--text-primary)">${totals[k]}</text>`;
    const mo = +m.slice(5, 7);
    if ((mo - 1) % every === 0 || k === 0) svg += `<text x="${cx}" y="${H - M.b + 14}" text-anchor="middle">${MON[mo - 1]}</text>`;
    if (mo === 1 || k === 0) svg += `<text x="${cx}" y="${H - M.b + 28}" text-anchor="middle" style="fill:var(--text-primary)">${m.slice(0, 4)}</text>`;
    tips.push(`<div class="t">${fmtMonth(m)} · ${plural(totals[k], "screenshot")}</div>` +
      present.filter((g) => counts.get(m)[g]).map((g) => tipRow(g, counts.get(m)[g], color(g))).join(""));
    if (totals[k]) svg += `<rect class="hit" data-tip="${k}" tabindex="0" role="button" aria-label="${fmtMonth(m)}: ${plural(totals[k], "screenshot")}" x="${M.l + band * k}" y="${M.t}" width="${band}" height="${ph}"/>`;
  });
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Screenshots per month, stacked by category">${svg}</svg>`;
  wireTips(el, tips, (k) => navigate({ view: "gallery", q: "", cats: [], from: `${months[k]}-01`, to: lastDayOfMonth(months[k]), shot: "" }));
}

function seriesOptions(items) {
  const map = new Map();
  for (const i of items) if (i.value != null && SERIES_NOUN[i.category]) {
    const key = `${i.category}|${i.subject}`;
    (map.get(key) ?? map.set(key, []).get(key)).push(i);
  }
  return [...map.entries()].filter(([, a]) => a.length >= 2).sort((a, b) => b[1].length - a[1].length)
    .map(([key, arr]) => ({ key, arr: arr.slice().sort((a, b) => a.d - b.d), cat: arr[0].category, subject: arr[0].subject }));
}
const seriesTitle = (o) => (o.cat === "Clue Scroll Rewards" ? `${o.subject} clues completed` : `${o.subject} ${SERIES_NOUN[o.cat]}`);

function renderProgress(items) {
  const el = $("#progress"), pick = $("#progress-pick");
  const opts = seriesOptions(items);
  if (!opts.length) { pick.hidden = true; $("#progress-title").textContent = "Progress"; el.innerHTML = `<p class="empty">Nothing with a kill count or level yet.</p>`; return; }
  pick.hidden = false;
  const cur = opts.find((o) => o.key === state.series) || opts[0];
  pick.innerHTML = ["Boss Kills", "Levels", "Clue Scroll Rewards"].map((c) => {
    const os = opts.filter((o) => o.cat === c);
    return os.length ? `<optgroup label="${esc(c)}">${os.map((o) => `<option value="${esc(o.key)}"${o === cur ? " selected" : ""}>${esc(o.subject)} (${o.arr.length})</option>`).join("")}</optgroup>` : "";
  }).join("");
  pick.onchange = () => navigate({ series: pick.value }, { replace: true });
  $("#progress-title").textContent = seriesTitle(cur);
  const pts = cur.arr;
  if (tableMode.progress) {
    el.innerHTML = table(["Date", "Time", SERIES_NOUN[cur.cat]], pts.slice().reverse().map((i) => [fmtDate(i.d), fmtTime(i.d), fmtNum(i.value)]), [2]);
    return;
  }
  const W = Math.max(380, el.clientWidth), H = 230, M = { l: 44, r: 40, t: 14, b: 28 };
  const pw = W - M.l - M.r, ph = H - M.t - M.b;
  const vals = pts.map((i) => i.value);
  const yt = ticks(Math.min(...vals), Math.max(...vals), 4);
  const y = (v) => M.t + ph - ((v - yt[0]) / (yt.at(-1) - yt[0])) * ph;
  const t0 = +pts[0].d, t1 = Math.max(+pts.at(-1).d, t0 + 3600e3);
  const x = (d) => M.l + ((d - t0) / (t1 - t0)) * pw;
  const span = (t1 - t0) / 86400e3;
  const fx = (d, first) => (first && span < 300 ? `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` : span < 2 ? `${MON[d.getMonth()]} ${d.getDate()} ${fmtTime(d)}` : span < 300 ? `${MON[d.getMonth()]} ${d.getDate()}` : `${MON[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`);
  let svg = yt.map((v, k) => `<line class="${k ? "gridline" : "baseline"}" x1="${M.l}" x2="${W - M.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${M.l - 6}" y="${y(v) + 4}" text-anchor="end">${fmtNum(v)}</text>`).join("");
  const nx = Math.min(5, Math.max(2, Math.floor(pw / 110)));
  for (let k = 0; k < nx; k++) {
    const d = new Date(t0 + ((t1 - t0) * k) / (nx - 1));
    svg += `<text x="${x(d)}" y="${H - 8}" text-anchor="${k === 0 ? "start" : k === nx - 1 ? "end" : "middle"}">${fx(d, k === 0)}</text>`;
  }
  svg += `<path d="${pts.map((i, k) => `${k ? "L" : "M"}${x(i.d)},${y(i.value)}`).join("")}" fill="none" style="stroke:var(--cat-1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const tips = [];
  pts.forEach((i, k) => {
    svg += `<circle cx="${x(i.d)}" cy="${y(i.value)}" r="4" style="fill:var(--cat-1);stroke:var(--surface-1)" stroke-width="2"/>`;
    svg += `<circle class="hit" data-tip="${k}" tabindex="0" role="button" aria-label="${esc(badge(i))} on ${fmtDate(i.d)}" cx="${x(i.d)}" cy="${y(i.value)}" r="10"/>`;
    tips.push(`<div class="t">${esc(badge(i))}</div><div>${fmtDate(i.d)} ${fmtTime(i.d)}</div>` + img(i, 'alt=""'));
  });
  const last = pts.at(-1);
  svg += `<text x="${x(last.d) + 8}" y="${y(last.value) + 4}" style="fill:var(--text-primary)">${fmtNum(last.value)}</text>`;
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(seriesTitle(cur))} over time">${svg}</svg>`;
  wireTips(el, tips, (k) => openShot(pts[k], pts));
}

function renderPunch(items) {
  const el = $("#punch");
  const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first
  const grid = ORDER.map(() => Array(24).fill(0));
  for (const i of items) grid[ORDER.indexOf(i.d.getDay())][i.d.getHours()]++;
  if (tableMode.punch) {
    const rows = [];
    grid.forEach((r, ri) => r.forEach((n, h) => n && rows.push([DOW[ORDER[ri]], `${pad(h)}:00`, n])));
    el.innerHTML = table(["Day", "Hour", "Screenshots"], rows.sort((a, b) => b[2] - a[2]), [2]);
    return;
  }
  const max = Math.max(1, ...grid.flat());
  const lv = (n) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)));
  const W = Math.max(380, el.clientWidth), L = 34, TOP = 4;
  const S = Math.min(24, Math.floor((W - L) / 24)), C = S - 2;
  const tips = [];
  let svg = "";
  grid.forEach((r, ri) => {
    svg += `<text x="0" y="${TOP + ri * S + C / 2 + 4}">${DOW[ORDER[ri]]}</text>`;
    r.forEach((n, h) => {
      const k = tips.length;
      tips.push(`<div class="t">${DOW[ORDER[ri]]} ${pad(h)}:00–${pad((h + 1) % 24)}:00</div>${plural(n, "screenshot")}`);
      svg += `<rect data-tip="${k}" x="${L + h * S}" y="${TOP + ri * S}" width="${C}" height="${C}" rx="2" style="fill:var(--heat-${lv(n)})"/>`;
    });
  });
  for (let h = 0; h < 24; h += 3) svg += `<text x="${L + h * S + C / 2}" y="${TOP + 7 * S + 12}" text-anchor="middle">${pad(h)}</text>`;
  el.innerHTML = `<svg width="${L + 24 * S}" height="${TOP + 7 * S + 18}" role="img" aria-label="Screenshots by weekday and hour">${svg}</svg>`;
  wireTips(el, tips);
}

function renderSessions(sessions) {
  const recent = sessions.slice(-8).reverse();
  $("#sessions").innerHTML = recent.map((s, k) => {
    const top = [...countBy(s.items, (i) => (i.category === "Collection Log" ? `New log slot: ${i.subject}` : title(i)))]
      .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, n]) => (n > 1 ? `${t} ×${n}` : t)).join(" · ");
    const sameDay = dayKey(s.start) === dayKey(s.end);
    const when = `${DOW[s.start.getDay()]}, ${fmtDate(s.start)} · ${fmtTime(s.start)}–${sameDay ? "" : fmtDate(s.end) + " "}${fmtTime(s.end)}`;
    const strip = s.items.slice(-4).reverse().map((i, j) => img(i, `alt="${esc(title(i))}" data-s="${k}" data-j="${j}"`)).join("");
    return `<li><div class="meta"><div class="what">${esc(top)}</div><div class="when">${esc(when)} · <button class="go" data-s="${k}">${plural(s.items.length, "screenshot")} →</button></div></div><div class="strip">${strip}</div></li>`;
  }).join("");
  $("#sessions").onclick = (e) => {
    const t = e.target.closest("[data-s]");
    if (!t) return;
    const s = recent[+t.dataset.s], desc = s.items.slice().reverse();
    if (t.tagName === "IMG") openShot(desc[+t.dataset.j], desc);
    else navigate({ view: "gallery", q: "", cats: [], from: s.items[0].ts, to: s.items.at(-1).ts, shot: "" });
  };
}

function renderClog(items) {
  const clog = items.filter((i) => i.category === "Collection Log").slice(0, 10);
  $("#clog").innerHTML = clog.length ? clog.map((i, k) =>
    `<li>${img(i, `alt="" data-k="${k}"`)}<div class="meta"><div>${esc(i.subject)}</div><div class="when">${fmtDate(i.d)}${state.acct === "all" ? ` · ${esc(i.account)}` : ""}</div></div></li>`).join("")
    : `<li class="empty">No collection log screenshots.</li>`;
  $("#clog").onclick = (e) => { const t = e.target.closest("[data-k]"); if (t) openShot(clog[+t.dataset.k], clog); };
}

function renderDashboard() {
  const items = byAccount();
  const sessions = sessionsOf(items);
  renderTiles(items, sessions);
  renderHeatmap(items);
  renderMonthly(items);
  renderProgress(items);
  renderPunch(items);
  renderSessions(sessions);
  renderClog(items);
}

// ---------- Gallery ----------
let gList = [], gShown = 0, gMonthCounts = new Map(), gCurrentGrid = null;
const PAGE = 60;
const card = (i) =>
  `<div class="shot-wrap">${starBtn(i.id)}<button class="shot" data-id="${i.id}">${img(i, `alt="${esc(title(i))}"`)}` +
  `<div class="cap"><div class="title">${esc(title(i))}</div><div class="meta"><i class="dot" style="background:${color(i.group)}"></i>${esc(i.category)}${badge(i) ? ` <span class="badge">${esc(badge(i))}</span>` : ""}<span style="margin-left:auto">${MON[i.d.getMonth()]} ${i.d.getDate()}</span></div></div></button></div>`;

// Appends the next page of cards, starting a new month heading + grid whenever
// the month changes.
function renderMore() {
  const host = $("#grid"), end = Math.min(gList.length, gShown + PAGE);
  let buf = "";
  const flush = () => { if (buf) { gCurrentGrid.insertAdjacentHTML("beforeend", buf); buf = ""; } };
  for (; gShown < end; gShown++) {
    const i = gList[gShown];
    if (gCurrentGrid?.dataset.month !== i.month) {
      flush();
      host.insertAdjacentHTML("beforeend",
        `<div class="month-h"><h3>${fmtMonth(i.month)}</h3><span>${plural(gMonthCounts.get(i.month), "screenshot")}</span></div><div class="grid" data-month="${i.month}"></div>`);
      gCurrentGrid = host.lastElementChild;
    }
    buf += card(i);
  }
  flush();
}

function renderGallery() {
  const base = favBase();
  renderFavCount();
  const cats = [...countBy(base, (i) => i.category)].sort((a, b) => b[1] - a[1]);
  gCats = cats.map(([c]) => c);
  const on = (c) => !state.cats.length || state.cats.includes(c);
  const shown = gCats.filter(on).length;
  $("#cat-bulk").innerHTML =
    `<span class="cat-count">${shown === gCats.length ? "All" : shown} of ${gCats.length} ${gCats.length === 1 ? "category" : "categories"}</span>` +
    `<button class="link-btn" data-bulk="all" ${shown === gCats.length ? "disabled" : ""}>Select all</button>` +
    `<button class="link-btn" data-bulk="none" ${shown === 0 ? "disabled" : ""}>Select none</button>` +
    `<button class="link-btn" data-bulk="invert" ${shown === gCats.length || shown === 0 ? "disabled" : ""}>Invert</button>` +
    `<span class="cat-hint">Alt-click a category to show only that one</span>`;
  $("#cat-chips").innerHTML = cats.map(([c, n]) =>
    `<button class="chip" data-cat="${esc(c)}" aria-pressed="${on(c)}" title="Alt-click: show only ${esc(c)}"><i class="swatch" style="background:${color(group(c))}"></i>${esc(c)} <span class="n">${n}</span></button>`).join("");
  const q = $("#q");
  if (document.activeElement !== q) q.value = state.q;
  $("#from").value = state.from.slice(0, 10);
  $("#to").value = state.to.slice(0, 10);
  $("#sort").value = state.sort;

  gList = galleryItems();
  const bits = [];
  if (state.cats.includes(NONE)) bits.push("no categories");
  else if (state.cats.length) {
    const off = gCats.filter((c) => !state.cats.includes(c));
    bits.push(off.length && off.length < state.cats.length ? `all except ${off.join(", ")}` : state.cats.join(", "));
  }
  if (state.from && state.from === state.to) bits.push(fmtDate(new Date(state.from + "T12:00")));
  else if (state.from || state.to) bits.push(`${state.from ? state.from.replace("T", " ") : "start"} → ${state.to ? state.to.replace("T", " ") : "now"}`);
  if (state.q) bits.push(`“${state.q}”`);
  $("#result-count").textContent = `${plural(gList.length, "screenshot")}${bits.length ? " · " + bits.join(" · ") : ""}`;

  $("#grid").innerHTML = gList.length ? ""
    : state.view === "favorites" && !base.length
      ? `<div class="empty fav-empty">${STAR}<p><b>No favorites yet</b></p><p>Click the star on any screenshot, or press <kbd>F</kbd> while viewing one, and it will be kept here.</p></div>`
      : `<p class="empty">Nothing matches. Try clearing the filters.</p>`;
  gShown = 0; gCurrentGrid = null;
  gMonthCounts = countBy(gList, (i) => i.month);
  renderMore();
}

$("#grid").addEventListener("click", (e) => {
  const f = e.target.closest("[data-fav]");
  if (f) { toggleFav(f.dataset.fav); return; }
  const b = e.target.closest(".shot");
  if (b) openShot(gList.find((i) => i.id === b.dataset.id), gList);
});
new IntersectionObserver((es) => {
  if (es[0].isIntersecting && isGrid(state.view) && gShown < gList.length) renderMore();
}, { rootMargin: "800px" }).observe($("#sentinel"));

let qTimer;
$("#q").addEventListener("input", (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => navigate({ q: e.target.value.trim() }, { replace: true }), 150); });
// Category selection: an empty list means every category; NONE means none.
// Chips start all on, so one click hides a category; alt-click shows only it.
const setCats = (sel) => {
  const keep = gCats.filter((c) => sel.has(c));
  navigate({ cats: keep.length === gCats.length ? [] : keep.length ? keep : [NONE] }, { replace: true });
};
$("#cat-chips").addEventListener("click", (e) => {
  const c = e.target.closest(".chip")?.dataset.cat;
  if (!c) return;
  if (e.altKey) return setCats(new Set([c]));
  const sel = new Set(state.cats.length ? state.cats : gCats);
  sel.has(c) ? sel.delete(c) : sel.add(c);
  setCats(sel);
});
$("#cat-bulk").addEventListener("click", (e) => {
  const act = e.target.closest("[data-bulk]")?.dataset.bulk;
  if (act === "all") setCats(new Set(gCats));
  else if (act === "none") setCats(new Set());
  else if (act === "invert") {
    const cur = new Set(state.cats.length ? state.cats : gCats);
    setCats(new Set(gCats.filter((c) => !cur.has(c))));
  }
});
$("#from").addEventListener("change", (e) => navigate({ from: e.target.value }, { replace: true }));
$("#to").addEventListener("change", (e) => navigate({ to: e.target.value }, { replace: true }));
$("#sort").addEventListener("change", (e) => navigate({ sort: e.target.value }, { replace: true }));
$("#clear").addEventListener("click", () => navigate({ q: "", cats: [], from: "", to: "", sort: "new" }, { replace: true }));

// ---------- Lightbox ----------
const lb = $("#lightbox");
let lbList = [], lbIdx = 0;
function openShot(item, list) {
  if (!item) return;
  lbList = list && list.includes(item) ? list : [item];
  lbIdx = lbList.indexOf(item);
  showShot();
  if (!lb.open) lb.showModal();
}
function showShot() {
  const i = lbList[lbIdx];
  const im = $("#lb-img");
  im.removeAttribute("src");
  urlFor(i, "full").then((u) => { if (lbList[lbIdx] === i) { im.src = u; $("#lb-open").href = u; } });
  $("#lb-img").alt = title(i);
  $("#lb-cap").innerHTML = `<div>${starBtn(i.id, " lb-fav")} ${esc(title(i))}${badge(i) ? ` <span class="badge">${esc(badge(i))}</span>` : ""}</div>` +
    `<div class="when">${esc(i.category)} · ${esc(i.account)} · ${DOW[i.d.getDay()]}, ${fmtDate(i.d)} ${fmtTime(i.d)} · ${lbIdx + 1} of ${lbList.length} · <a href="${hashFor({ ...state, view: "gallery", q: "", cats: [], from: i.day, to: i.day, shot: "" })}">That day</a> · <a id="lb-open" target="_blank" rel="noopener">Open image</a></div>` +
    (source.saved ? `<div class="when">Preview from the saved copy. Drop your folder on the page for full size.</div>` : "");
  for (const k of [lbIdx - 1, lbIdx + 1]) if (lbList[k]) urlFor(lbList[k], "full").then((u) => (new Image().src = u));
  lb.querySelector(".lb-prev").hidden = lbIdx === 0;
  lb.querySelector(".lb-next").hidden = lbIdx === lbList.length - 1;
  navigate({ shot: i.id }, { replace: true, render: false });
}
const step = (n) => { const k = lbIdx + n; if (k >= 0 && k < lbList.length) { lbIdx = k; showShot(); } };
lb.querySelector(".lb-prev").onclick = () => step(-1);
lb.querySelector(".lb-next").onclick = () => step(1);
lb.querySelector(".lb-close").onclick = () => lb.close();
lb.addEventListener("click", (e) => { if (e.target === lb || e.target.tagName === "FIGURE") lb.close(); });
lb.addEventListener("close", () => navigate({ shot: "" }, { replace: true, render: false }));
lb.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") step(-1);
  if (e.key === "ArrowRight") step(1);
  if ((e.key === "f" || e.key === "F") && !e.metaKey && !e.ctrlKey && !e.altKey && lbList[lbIdx]) toggleFav(lbList[lbIdx].id);
});
lb.querySelector("figcaption").addEventListener("click", (e) => {
  const f = e.target.closest("[data-fav]");
  if (f) toggleFav(f.dataset.fav);
});
lb.querySelector("figcaption").addEventListener("click", (e) => { if (e.target.closest('a[href^="#"]')) lb.close(); });

// ---------- Sources: published manifest or a local folder ----------
let storedDir = null; // remembered FileSystemDirectoryHandle awaiting permission

function setStatus(msg) { $("#status").textContent = msg || ""; }

function renderSource() {
  const el = $("#source");
  if (source.kind === "local") {
    el.innerHTML = `<span class="src-name" title="Read from your disk. Nothing is uploaded.">🔒 <b>${esc(source.name)}</b> · ${plural(ALL.length, "screenshot")}</span>` +
      (source.saved
        ? `<span class="saved-tag" title="Loaded from this browser's saved copy. Full-size images and new screenshots need the folder again.">saved copy</span>` +
          (storedDir
            ? `<button class="link-btn primary" data-act="reopen">Reopen folder</button>`
            : `<button class="link-btn primary" data-act="choose" title="Or drag the folder onto the page">Load folder</button>`)
        : "") +
      (source.handle ? `<button class="link-btn" data-act="rescan" title="Pick up new screenshots">Rescan</button>` : "") +
      (source.saved ? "" : `<button class="link-btn" data-act="choose">Change folder</button>`) +
      `<button class="link-btn" data-act="close">Close</button>`;
  } else if (source.kind === "published") {
    el.innerHTML = `<span class="src-name">Example set · ${plural(ALL.length, "screenshot")}</span>` +
      (storedDir ? `<button class="link-btn primary" data-act="reopen">Reopen ${esc(storedDir.name)}</button>` : "") +
      `<button class="link-btn" data-act="choose">Open your folder</button>`;
  } else el.innerHTML = "";
}

function renderAccounts() {
  const el = $("#account-ctl");
  if (source.kind === "none" || ACCOUNTS.length < 2) { el.innerHTML = ""; return; }
  const opts = ["all", ...ACCOUNTS];
  const label = (a) => (a === "all" ? "All accounts" : a);
  el.innerHTML = ACCOUNTS.length <= 3
    ? `<div class="seg" role="radiogroup" aria-label="Account">${opts.map((a) =>
        `<button role="radio" aria-checked="${state.acct === a}" data-acct="${esc(a)}">${a === "all" ? "All" : esc(a)}</button>`).join("")}</div>`
    : `<select class="acct-select" aria-label="Account">${opts.map((a) =>
        `<option value="${esc(a)}"${state.acct === a ? " selected" : ""}>${esc(label(a))}</option>`).join("")}</select>`;
}

async function loadLocal({ files, handle, name }) {
  const seen = new Set(), items = [];
  for (const f of files) {
    const p = parsePath(f.segments);
    if (!p) continue;
    const key = `${p.account}/${p.category === "Uncategorized" ? "" : p.category + "/"}${f.segments.at(-1)}`;
    const id = idFor(key);
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ ...p, id, key, getFile: f.getFile });
  }
  if (!items.length) {
    setStatus(`No RuneLite screenshots found in “${name}”. Drop the screenshots folder or one account's folder.`);
    return;
  }
  local.resetImages();
  source = { kind: "local", name, handle };
  if (handle) { local.saveHandle(handle); storedDir = null; }
  local.saveIndex(name, items);
  prepare(items, null, new Date());
  if (state.acct !== "all" && !ACCOUNTS.includes(state.acct)) state.acct = "all";
  setStatus("");
  render();
}

// The saved copy of the last folder: list + cached thumbnails, no file access.
async function loadSaved() {
  const idx = await local.loadIndex().catch(() => null);
  if (!idx?.items?.length) return false;
  local.resetImages();
  source = { kind: "local", name: idx.name, handle: null, saved: true };
  prepare(idx.items, null, new Date());
  if (state.acct !== "all" && !ACCOUNTS.includes(state.acct)) state.acct = "all";
  return true;
}

async function openHandle(h) {
  setStatus(`Reading ${h.name}…`);
  await loadLocal({ files: await local.filesFromHandle(h), handle: h, name: h.name });
}

async function chooseFolder() {
  if (local.canRemember) {
    try { await openHandle(await local.pickDirectory()); } catch (e) { if (e.name !== "AbortError") setStatus(e.message); }
  } else $("#folder-input").click();
}

async function loadPublished() {
  try {
    if (!MANIFEST_URL) return false;
    const r = await fetch(MANIFEST_URL);
    if (!r.ok) return false;
    const m = await r.json();
    source = { kind: "published" };
    prepare(m.items, m.accounts, new Date(m.generatedAt));
    return true;
  } catch { return false; }
}

async function closeFolder() {
  await local.forgetHandle();
  await local.clearIndex();
  local.resetImages();
  source = { kind: "none" };
  storedDir = null;
  if (!(await loadPublished())) { ALL = []; BYID = new Map(); }
  render();
}

root.addEventListener("click", async (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  if (act === "choose") chooseFolder();
  if (act === "rescan" && source.handle) openHandle(source.handle);
  if (act === "close") closeFolder();
  if (act === "help") openHelp();
  if (act === "help-close") $("#help").close();
  if (act === "clear-cache") { await local.clearThumbCache(); updateCacheInfo(); }
  if (act === "heat-years") { heatAllYears = !heatAllYears; renderHeatmap(byAccount()); }
  if (act === "reopen" && storedDir) {
    if (await local.regrant(storedDir)) openHandle(storedDir);
  }
});
$("#folder-input").addEventListener("change", (e) => {
  if (e.target.files.length) loadLocal(local.filesFromInput(e.target.files));
  e.target.value = "";
});

// Drag a folder (or PNGs) anywhere onto the window.
const overlay = $("#drop-overlay");
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
addEventListener("dragenter", (e) => { if (hasFiles(e)) { dragDepth++; overlay.hidden = false; } });
addEventListener("dragleave", (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; overlay.hidden = true; } });
addEventListener("dragover", (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
addEventListener("drop", async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0; overlay.hidden = true;
  const take = local.takeDrop(e.dataTransfer); // synchronous: must run before any await
  setStatus("Reading files…");
  try { await loadLocal(await take()); } catch (err) { setStatus(`Couldn't read that: ${err.message}`); }
});

// ---------- Shell ----------
function render() {
  const hasData = source.kind !== "none";
  renderSource();
  $("#view-landing").hidden = hasData;
  $(".tabs").hidden = !hasData;
  renderAccounts();
  if (!hasData) {
    $("#view-dashboard").hidden = $("#view-gallery").hidden = true;
    $("#reopen").hidden = !storedDir;
    if (storedDir) $("#reopen").textContent = `Reopen “${storedDir.name}”`;
    return;
  }
  root.querySelectorAll(".tabs a").forEach((a) => a.setAttribute("aria-selected", String(a.dataset.view === state.view)));
  $("#view-dashboard").hidden = state.view !== "dashboard";
  $("#view-gallery").hidden = !isGrid(state.view);
  $("#view-gallery").classList.toggle("is-fav", state.view === "favorites");
  root.querySelectorAll(".tabs a").forEach((a) => (a.href = hashFor({ ...state, view: a.dataset.view, shot: "" })));
  if (state.view === "dashboard") { renderDashboard(); renderFavCount(); } else renderGallery();
  if (state.shot && !lb.open) {
    const item = BYID.get(state.shot);
    openShot(item, isGrid(state.view) ? gList : byAccount());
  }
}

$("#account-ctl").addEventListener("click", (e) => {
  const a = e.target.closest("[data-acct]")?.dataset.acct;
  if (a) navigate({ acct: a }, { replace: true });
});
$("#account-ctl").addEventListener("change", (e) => navigate({ acct: e.target.value }, { replace: true }));

// How-to: one template, shown on the landing screen and in the help dialog.
for (const host of root.querySelectorAll(".howto-host")) host.append($("#howto-tpl").content.cloneNode(true));
async function updateCacheInfo() {
  const n = await local.thumbCacheCount();
  $("#cache-info").textContent = n ? `${plural(n, "thumbnail")} cached in this browser.` : "No thumbnails cached.";
}
function openHelp() { updateCacheInfo(); $("#help").showModal(); }
$("#help").addEventListener("click", (e) => { if (e.target === $("#help")) $("#help").close(); });

// Keep sticky month headings under the header.
new ResizeObserver(([e]) => root.style.setProperty("--header-h", `${Math.ceil(e.target.getBoundingClientRect().height)}px`)).observe($(".top"));

root.querySelectorAll(".table-btn").forEach((b) => b.addEventListener("click", () => {
  const k = b.dataset.table;
  tableMode[k] = !tableMode[k];
  b.setAttribute("aria-pressed", String(tableMode[k]));
  b.textContent = tableMode[k] ? "Chart" : "Table";
  renderDashboard();
}));
$("#theme-btn").addEventListener("click", () => {
  const dark = getComputedStyle(root).colorScheme === "dark";
  document.documentElement.dataset.theme = dark ? "light" : "dark";
  localStorage.setItem("osrs-theme", document.documentElement.dataset.theme);
});
let rT;
addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => source.kind !== "none" && state.view === "dashboard" && renderDashboard(), 150); });
addEventListener("hashchange", () => { readHash(); if (source.kind !== "none") render(); });

// Startup: a remembered local folder wins if the browser still grants access;
// then the saved copy of the last folder; otherwise the published set (if this deployment has one); otherwise the drop screen.
readHash();
const stored = await local.storedHandle().catch(() => null);
if (stored?.granted) await openHandle(stored.handle).catch(() => {});
if (source.kind === "none") {
  if (stored && !stored.granted) storedDir = stored.handle;
  if (!(await loadSaved())) await loadPublished();
}
render();
