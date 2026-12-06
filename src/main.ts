import "./style.css";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { STRINGS, type Lang, type Strings } from "./i18n";

type Region = "SA" | "GULF" | "REMOTE" | "INTL";
type Item = { g: string; en: string; ar: string; url: string; note?: string; noteAr?: string; r?: Region; kind?: "site" };
type Section = {
  id: string; en: string; ar: string; icon: string; intro?: string; introAr?: string;
  groups: { id: string; en: string; ar: string }[]; items: Item[];
};
type Opening = { id: string; t: string; c: string; l: string; r: Region; ci: string | null; k: "coop" | "tte"; p: string | null; d: string | null; u: string; s: string; v: 0 | 1 };
type Openings = { updated: string; total: number; items: Opening[] };

const LIVE_ROOT = "https://1324sa.github.io/zero-developer/";
const native = Capacitor.isNativePlatform();
const PAGE = 40;

const CITY_AR: Record<string, string> = {
  Riyadh: "الرياض", Jeddah: "جدة", Makkah: "مكة المكرمة", Madinah: "المدينة المنورة", Dammam: "الدمام",
  Khobar: "الخبر", Dhahran: "الظهران", Jubail: "الجبيل", "Al Ahsa": "الأحساء", Qatif: "القطيف", Yanbu: "ينبع",
  Taif: "الطائف", Tabuk: "تبوك", Abha: "أبها", "Khamis Mushait": "خميس مشيط", Jazan: "جازان", Najran: "نجران",
  Hail: "حائل", Buraidah: "بريدة / القصيم", "Al Kharj": "الخرج", NEOM: "نيوم", "KAEC / Rabigh": "رابغ / مدينة الملك عبدالله",
  "Al Ula": "العلا", "Thuwal (KAUST)": "ثول (كاوست)",
};

// Blue line icons (stroke uses currentColor).
const ICONS: Record<string, string> = {
  courses: `<path d="M3 9.5 12 5l9 4.5-9 4.5-9-4.5Z"/><path d="M7 11.6V16c0 1.4 2.2 3 5 3s5-1.6 5-3v-4.4"/><path d="M21 9.5V15"/>`,
  tte: `<rect x="3" y="7.5" width="18" height="12" rx="2.5"/><path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5"/><path d="M3 12.5h18"/><path d="m10 15.5 1.6 1.5 3-3"/>`,
  coop: `<path d="M4 20V9l5-3v14"/><path d="M9 20V4l7 3.5V20"/><path d="M16 11h4v9"/><path d="M2.5 20h19"/><path d="M12 9.5h1.5M12 12.5h1.5M12 15.5h1.5"/>`,
  saved: `<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.7-5 2.7.9-5.6-4-3.9 5.6-.8L12 3.8Z"/>`,
  info: `<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><path d="M12 7.6v.2"/>`,
  globe: `<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5S9.6 5.9 12 3.5Z"/>`,
  back: `<path d="M15 5l-7 7 7 7"/>`,
  search: `<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>`,
  ext: `<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>`,
  pin: `<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>`,
};
const icon = (name: string, cls = "ic") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`;

const store = {
  get<T>(k: string, fallback: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};

const state = {
  lang: store.get<Lang>("zd.lang", navigator.language?.startsWith("ar") ? "ar" : "en"),
  view: "home", // home | saved | <section id> — the app always opens on the icon page
  tab: {} as Record<string, "programs" | "live">,
  sections: null as Section[] | null,
  openings: null as Openings | null,
  error: false,
  q: "",
  region: "all",
  shown: PAGE,
  savedItems: store.get<Record<string, Item & { sec: string }>>("zd.savedItems", {}),
  savedOpen: store.get<Record<string, Opening>>("zd.savedOpen", {}),
};

let S: Strings = STRINGS[state.lang];
const app = document.getElementById("app")!;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ar = () => state.lang === "ar";
const name = (x: { en: string; ar: string }) => (ar() ? x.ar : x.en);
const todayStr = () => new Date().toISOString().slice(0, 10);
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
const itemKey = (sec: string, it: Item) => `${sec}|${it.url}|${it.en}`;

// ---------- data ----------
async function fetchJSON(url: string) {
  const res = await fetch(`${url}?h=${Math.floor(Date.now() / 36e5)}`, { cache: "no-cache" });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
const roots = () => (native ? [LIVE_ROOT, "./"] : ["./", LIVE_ROOT]);

async function loadSections() {
  for (const r of roots()) {
    try {
      const d = await fetchJSON(r + "directory.json");
      if (Array.isArray(d?.sections) && d.sections.length) { state.sections = d.sections; state.error = false; render(); return; }
    } catch { /* try next */ }
  }
  if (!state.sections) { state.error = true; render(); }
}

async function loadOpenings() {
  for (const r of roots()) {
    try {
      const d = (await fetchJSON(r + "data/openings.json")) as Openings;
      if (d && Array.isArray(d.items)) { state.openings = d; render(); return; }
    } catch { /* try next */ }
  }
}

// ---------- helpers ----------
function timeAgo(iso: string) {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 6e4);
  const rtf = new Intl.RelativeTimeFormat(state.lang, { numeric: "auto" });
  if (mins < 60) return rtf.format(-mins, "minute");
  if (mins < 1440) return rtf.format(-Math.round(mins / 60), "hour");
  return rtf.format(-Math.round(mins / 1440), "day");
}
const words = () => state.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
const liveFor = (secId: string) => (state.openings?.items || []).filter((o) => o.k === secId && !(o.d && o.d < todayStr()));
const hasLive = (secId: string) => secId === "coop" || secId === "tte";

function searchBox(placeholder: string) {
  return `<div class="searchbox">${icon("search")}<input id="q" type="search" placeholder="${esc(placeholder)}" value="${esc(state.q)}" autocomplete="off" /></div>`;
}
function pills(counts: Record<string, number>, keys: string[]) {
  return `<div class="regions" role="tablist">${keys.map((r) =>
    `<button class="pill ${state.region === r ? "on" : ""}" data-region="${r}">${(S as any)[r]} <b>${(counts[r] || 0).toLocaleString(state.lang)}</b></button>`).join("")}</div>`;
}

// ---------- cards ----------
function itemCard(sec: string, it: Item) {
  const key = itemKey(sec, it);
  const saved = !!state.savedItems[key];
  const note = ar() ? it.noteAr || it.note : it.note;
  return `
  <article class="card">
    <a class="card-link" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" data-open="1">
      <div class="card-name">${esc(name(it))}<span>${esc(ar() ? it.en : it.ar)}</span></div>
      ${note ? `<p>${esc(note)}</p>` : ""}
      <div class="card-go">${it.kind === "site" ? S.openSite : S.openPage} ${icon("ext", "ic sm")}</div>
    </a>
    <button class="star ${saved ? "on" : ""}" data-save-item="${esc(key)}" data-sec="${esc(sec)}" aria-label="${saved ? S.unsave : S.save}" title="${saved ? S.unsave : S.save}">${saved ? "★" : "☆"}</button>
  </article>`;
}

function openingCard(o: Opening) {
  const today = todayStr();
  const ago = o.p ? dayDiff(today, o.p) : null;
  const posted = ago === null ? "" : ago <= 0 ? S.today : S.daysAgo(ago);
  const left = o.d ? dayDiff(o.d, today) : null;
  const saved = !!state.savedOpen[o.id];
  const loc = o.ci && ar() ? `${CITY_AR[o.ci] || o.ci} · ${o.l}` : o.l;
  return `
  <article class="job">
    <div class="job-top">
      <div class="job-main">
        <h3 class="title">${esc(o.t)}</h3>
        <div class="company">${esc(o.c)}</div>
      </div>
      <button class="star ${saved ? "on" : ""}" data-save-open="${esc(o.id)}" aria-label="${saved ? S.unsave : S.save}">${saved ? "★" : "☆"}</button>
    </div>
    <div class="chips">
      <span class="chip">${icon("pin", "ic xs")} ${esc(loc)}</span>
      <span class="chip blue">${esc(S.kind[o.k])}</span>
    </div>
    <div class="job-foot">
      <div class="dates">
        ${posted ? `<span>${S.posted} ${posted}</span>` : ""}
        ${left !== null ? `<span class="dl ${left <= 7 ? "soon" : ""}">${S.deadline}: ${esc(o.d)} · ${S.daysLeft(left)}</span>` : ""}
        <span class="src ${o.v ? "verified" : ""}">${o.v ? `✔ ${S.employer}` : `${S.via} ${esc(o.s)}`}</span>
      </div>
      <a class="apply" href="${esc(o.u)}" target="_blank" rel="noopener noreferrer" data-open="1">${S.apply} ${icon("ext", "ic sm")}</a>
    </div>
  </article>`;
}

// ---------- views ----------
function header(home: boolean, title?: string, iconName?: string) {
  return `
  <header class="top">
    ${home ? `
    <div class="brand">
      <div class="logo" aria-hidden="true"><span>0</span></div>
      <div><h1 dir="ltr" class="brand-name">0 <span>Developer</span></h1><p class="tag">${S.tagline}</p></div>
    </div>` : `
    <div class="brand">
      <button class="back" id="home" aria-label="${S.back}">${icon("back")}</button>
      <div class="sec-ic">${icon(iconName || "info")}</div>
      <h1 class="sec-title">${esc(title)}</h1>
    </div>`}
    <div class="top-actions">
      <button class="btn ghost" id="lang">${icon("globe", "ic sm")} ${ar() ? "EN" : "عربي"}</button>
    </div>
  </header>`;
}

function homeView() {
  const secs = state.sections || [];
  const nSaved = Object.keys(state.savedItems).length + Object.keys(state.savedOpen).length;
  const tiles = secs.map((s) => {
    const live = hasLive(s.id) && state.openings ? liveFor(s.id).length : 0;
    return `
    <button class="tile" data-view="${esc(s.id)}">
      <div class="tile-ic">${icon(s.icon)}</div>
      <div class="tile-text">
        <div class="tile-name">${esc(name(s))}</div>
        <div class="tile-sub">${S.programs(s.items.length)}${live ? `<br><b>${S.openingsCount(live)}</b>` : ""}</div>
      </div>
    </button>`;
  }).join("");
  return `
  ${header(true)}
  <p class="hint">${S.homeHint}</p>
  <main class="tiles">
    ${state.sections ? tiles : state.error ? `<div class="state">${S.failed}<br><button class="btn" id="retry">${S.retry}</button></div>` : `<div class="state"><div class="spinner"></div>${S.loading}</div>`}
  </main>
  <nav class="mini">
    <button class="mini-tile" data-view="saved">${icon("saved")}<span>${S.saved}</span>${nSaved ? `<b>${nSaved}</b>` : ""}</button>
    <button class="mini-tile" id="about">${icon("info")}<span>${S.about}</span></button>
  </nav>
  ${state.openings ? `<p class="foot-meta">${S.updated(timeAgo(state.openings.updated))}</p>` : ""}`;
}

function programsBody(sec: Section) {
  const w = words();
  const regionKeys = ["all", "SA", "GULF", "INTL"];
  const usesRegion = sec.items.some((i) => i.r);
  const match = (it: Item) => !w.length || w.every((x) => `${it.en} ${it.ar} ${it.note || ""} ${it.noteAr || ""}`.toLowerCase().includes(x));
  const base = sec.items.filter(match);
  const counts: Record<string, number> = { all: base.length };
  for (const i of base) if (i.r) counts[i.r] = (counts[i.r] || 0) + 1;
  const list = base.filter((i) => !usesRegion || state.region === "all" || i.r === state.region);
  const blocks = sec.groups.map((g) => {
    const items = list.filter((i) => i.g === g.id);
    if (!items.length) return "";
    return `<section class="group"><h2>${esc(name(g))}</h2><div class="grid">${items.map((i) => itemCard(sec.id, i)).join("")}</div></section>`;
  }).join("");
  return `
  <section class="controls">
    ${searchBox(S.search)}
    ${usesRegion ? pills(counts, regionKeys) : ""}
  </section>
  <main>${blocks || `<div class="state">${S.noneMatch}</div>`}</main>`;
}

function liveBody(sec: Section) {
  if (!state.openings) return `<div class="state"><div class="spinner"></div>${S.loading}</div>`;
  const w = words();
  const base = liveFor(sec.id).filter((o) => {
    if (!w.length) return true;
    const hay = `${o.t} ${o.c} ${o.l} ${o.ci ? CITY_AR[o.ci] || "" : ""}`.toLowerCase();
    return w.every((x) => hay.includes(x));
  });
  const counts: Record<string, number> = { all: base.length };
  for (const o of base) counts[o.r] = (counts[o.r] || 0) + 1;
  const keys = ["all", "SA", "GULF", "REMOTE", "INTL"].filter((k) => k === "all" || counts[k]);
  const list = base.filter((o) => state.region === "all" || o.r === state.region);
  return `
  <section class="controls">
    <p class="intro">${esc(S.liveIntro[sec.id])}</p>
    ${searchBox(S.searchOpen)}
    ${pills(counts, keys)}
    <div class="meta"><span>${S.updated(timeAgo(state.openings.updated))}</span></div>
  </section>
  <main class="list">
    ${list.length ? list.slice(0, state.shown).map(openingCard).join("") + (list.length > state.shown ? `<button class="btn more" id="more">${S.more}</button>` : "") : `<div class="state">${S.noneLive}</div>`}
  </main>`;
}

function sectionView(sec: Section) {
  const tab = state.tab[sec.id] || "programs";
  const live = hasLive(sec.id);
  const nLive = live && state.openings ? liveFor(sec.id).length : 0;
  return `
  ${header(false, name(sec), sec.icon)}
  ${tab === "programs" || !live ? `<p class="intro">${esc((ar() ? sec.introAr : sec.intro) || "")}</p>` : ""}
  ${live ? `
  <nav class="tabs" role="tablist">
    <button class="tab ${tab === "programs" ? "on" : ""}" data-tab="programs">${S.tabPrograms} <b>${sec.items.length}</b></button>
    <button class="tab ${tab === "live" ? "on" : ""}" data-tab="live">${S.tabLive} ${state.openings ? `<b>${nLive.toLocaleString(state.lang)}</b>` : ""}</button>
  </nav>` : ""}
  ${tab === "live" && live ? liveBody(sec) : programsBody(sec)}`;
}

function savedView() {
  const items = Object.entries(state.savedItems);
  const opens = Object.values(state.savedOpen);
  const body = !items.length && !opens.length ? `<div class="state">${S.emptySaved}</div>` : `
    ${items.length ? `<section class="group"><h2>${S.savedPrograms}</h2><div class="grid">${items.map(([, it]) => itemCard(it.sec, it)).join("")}</div></section>` : ""}
    ${opens.length ? `<section class="group"><h2>${S.savedOpenings}</h2><div class="list">${opens.map(openingCard).join("")}</div></section>` : ""}`;
  return `${header(false, S.saved, "saved")}<main>${body}</main>`;
}

function render() {
  S = STRINGS[state.lang];
  document.documentElement.lang = state.lang;
  document.documentElement.dir = ar() ? "rtl" : "ltr";
  const focusedId = (document.activeElement as HTMLElement | null)?.id;
  const caret = (document.activeElement as HTMLInputElement | null)?.selectionStart ?? null;

  const sec = state.sections?.find((s) => s.id === state.view);
  let html: string;
  if (state.view === "saved") html = savedView();
  else if (sec) html = sectionView(sec);
  else if (state.view !== "home" && !state.sections) html = `${header(true)}<div class="state"><div class="spinner"></div>${S.loading}</div>`;
  else html = homeView();
  app.innerHTML = html + `<dialog id="aboutDlg"></dialog>`;

  if (focusedId) {
    const el = document.getElementById(focusedId) as HTMLInputElement | null;
    if (el) { el.focus(); if (caret !== null && el.type === "search") el.setSelectionRange(caret, caret); }
  }
}

function go(view: string) {
  state.view = view; state.q = ""; state.region = "all"; state.shown = PAGE;
  if (history.state?.view !== view) history.pushState({ view }, "");
  render(); window.scrollTo({ top: 0 });
}

async function showAbout() {
  const dlg = document.getElementById("aboutDlg") as HTMLDialogElement;
  let rows = "";
  try {
    const rep = await fetchJSON((native ? LIVE_ROOT : "./") + "data/sources.json");
    rows = Object.entries(rep.sources as Record<string, { ok: boolean; found: number; error?: string }>)
      .map(([n, r]) => `<li><span>${esc(n)}</span><span class="${r.ok ? "ok" : "off"}">${r.ok ? r.found.toLocaleString(state.lang) : esc(r.error || "—")}</span></li>`).join("");
  } catch { /* offline */ }
  dlg.innerHTML = `
    <div class="dlg">
      <h2>${S.aboutTitle}</h2>
      <p>${S.aboutBody}</p>
      <h3>${S.safetyTitle}</h3>
      <ul class="safety">${S.safety.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
      ${rows ? `<h3>${S.sourceReport}</h3><ul class="sources">${rows}</ul>` : ""}
      <button class="btn" id="closeDlg">${S.close}</button>
    </div>`;
  dlg.showModal();
  dlg.querySelector("#closeDlg")!.addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
}

function toggleItem(key: string, secId: string) {
  if (state.savedItems[key]) delete state.savedItems[key];
  else {
    const sec = state.sections?.find((s) => s.id === secId);
    const it = sec?.items.find((i) => itemKey(secId, i) === key);
    if (it) state.savedItems[key] = { ...it, sec: secId };
  }
  store.set("zd.savedItems", state.savedItems);
  render();
}

function toggleOpening(id: string) {
  if (state.savedOpen[id]) delete state.savedOpen[id];
  else {
    const o = state.openings?.items.find((x) => x.id === id);
    if (o) state.savedOpen[id] = o;
  }
  store.set("zd.savedOpen", state.savedOpen);
  render();
}

// ---------- events ----------
let qTimer: number | undefined;
app.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id !== "q") return;
  clearTimeout(qTimer);
  qTimer = window.setTimeout(() => { state.q = t.value; state.shown = PAGE; render(); }, 150);
});

app.addEventListener("click", async (e) => {
  const el = (e.target as HTMLElement).closest("button, a") as HTMLElement | null;
  if (!el) return;
  if (el.dataset.view) go(el.dataset.view);
  else if (el.id === "home") go("home");
  else if (el.dataset.tab) {
    state.tab[state.view] = el.dataset.tab as "programs" | "live";
    state.q = ""; state.region = "all"; state.shown = PAGE; render();
  } else if (el.dataset.region) { state.region = el.dataset.region; state.shown = PAGE; render(); }
  else if (el.dataset.saveItem) toggleItem(el.dataset.saveItem, el.dataset.sec || "");
  else if (el.dataset.saveOpen) toggleOpening(el.dataset.saveOpen);
  else if (el.id === "more") { state.shown += PAGE; render(); }
  else if (el.id === "retry") { state.error = false; render(); loadSections(); }
  else if (el.id === "lang") { state.lang = ar() ? "en" : "ar"; store.set("zd.lang", state.lang); render(); }
  else if (el.id === "about") showAbout();
  else if (el.dataset.open && native) {
    e.preventDefault();
    await Browser.open({ url: (el as HTMLAnchorElement).href, toolbarColor: "#030407" });
  }
});

// Back button / gesture returns to the previous page (Android's back button uses the same history).
window.addEventListener("popstate", (e) => { const v = (e.state && e.state.view) || "home"; state.view = v; state.q = ""; state.region = "all"; render(); });
history.replaceState({ view: "home" }, "");

if (!native && "serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
render();
loadSections();
loadOpenings();

// ---------- automatic refresh ----------
// New data is published every 6 hours. The app fetches it on start, every 30 minutes while open,
// and whenever it comes back to the screen (e.g. reopening it from the phone's recent apps).
let lastRefresh = Date.now();
function refresh(force = false) {
  if (!force && Date.now() - lastRefresh < 5 * 60 * 1000) return;
  lastRefresh = Date.now();
  loadSections();
  loadOpenings();
}
setInterval(() => { if (document.visibilityState === "visible") refresh(true); }, 30 * 60 * 1000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
window.addEventListener("focus", () => refresh());

// ---------- new app version notice (Android) ----------
// Data updates never need a reinstall; only changes to the app itself do. When a newer APK is
// published, a banner offers it.
declare const __APP_RUN__: number;
async function checkAppUpdate() {
  if (!native || !__APP_RUN__) return;
  try {
    const res = await fetch("https://api.github.com/repos/1324Sa/zero-developer/releases/latest", { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) return;
    const rel = await res.json();
    const latest = Number(String(rel.tag_name || "").split(".").pop());
    if (latest > __APP_RUN__) {
      const bar = document.createElement("a");
      bar.className = "update-bar";
      bar.href = "https://github.com/1324Sa/zero-developer/releases/latest/download/ZeroDeveloper.apk";
      bar.textContent = ar() ? "يتوفر إصدار جديد من التطبيق — اضغط للتحديث" : "A new version of the app is available — tap to update";
      bar.addEventListener("click", (e) => { e.preventDefault(); Browser.open({ url: bar.href, toolbarColor: "#030407" }); });
      document.body.prepend(bar);
    }
  } catch { /* offline */ }
}
checkAppUpdate();
