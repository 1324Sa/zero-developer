// 0 Developer collector.
// Reads employers' own career boards and a few public job feeds, keeps only internship / co-op
// openings and graduate-program / trainee (training-to-employment) openings, screens out scams,
// removes duplicates and expired posts, and writes public/data/openings.json (+ sources.json).
//
// Run: node scripts/fetch-openings.mjs
// Optional keys (GitHub repository secrets): JOOBLE_API_KEY, ADZUNA_APP_ID, ADZUNA_APP_KEY

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { classifyLocation, looksLikeScam, isClinical, stripHtml, toDate } from "./lib.mjs";

const OUT_DIR = new URL("../public/data/", import.meta.url);
const LIVE = "https://1324sa.github.io/zero-developer/data/openings.json";
const MAX_AGE_DAYS = 90;
const UA = "ZeroDeveloper/1.0 (+https://github.com/1324Sa/zero-developer)";
const env = process.env;
const report = {};
const diagnostics = {};

async function getJSON(url, opts = {}, retry = true) {
  const res = await fetch(url, {
    ...opts,
    headers: { "User-Agent": UA, Accept: "application/json", ...(opts.headers || {}) },
    signal: AbortSignal.timeout(25000),
  });
  if (res.status === 429 && retry && !/jooble/.test(url)) {
    await new Promise((r) => setTimeout(r, 3000 + Math.random() * 3000));
    return getJSON(url, opts, false);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx]).catch(() => null); }
  }));
  return out;
}

// ---------------- What counts as training ----------------
// coop = internship / cooperative training; tte = graduate program, trainee or apprenticeship (training that leads to a job).
const COOP_RE = /\b(intern|internship|internships|co-?op|cooperative (training|education|student)|placement (year|student)|industrial placement|summer (analyst|associate|intern|program|programme|student)|working student|werkstudent|praktikum|praktikant\w*|stagiaire|student (worker|assistant|job))\b|تدريب تعاوني|التدريب التعاوني|تدريب صيفي|متدرب صيفي/i;
const TTE_RE = /\b(graduate (program|programme|trainee|scheme|development|rotational)|grad program|management trainee|trainee|traineeship|apprentice|apprenticeship|ausbildung|early careers? (program|programme)|new grad(uate)?|university grad(uate)?|fresh graduate|development (program|programme)|rotational (program|programme)|leadership development program|young professionals?|tamheer|cadet)\b|تمهير|تطوير الخريجين|حديثي التخرج|منتهي بالتوظيف|مبتدئ بالتوظيف|متدرب/i;
// Senior roles that only mention interns ("Intern Program Manager") are not training openings.
const NOT_TRAINING = /\b(manager|director|head of|lead|principal|senior|sr\.?|coordinator|recruiter|supervisor|mentor|instructor|teacher|trainer)\b/i;

function kindOf(title, hint = "") {
  const t = String(title || "");
  const senior = t.search(NOT_TRAINING);
  const training = Math.min(...[t.search(COOP_RE), t.search(TTE_RE)].map((i) => (i < 0 ? Infinity : i)));
  // "Internship Program Manager" is a staff role; "Product Manager Intern" is a training opening.
  if (senior >= 0 && (training === Infinity || training < senior)) return null;
  if (COOP_RE.test(t)) return "coop";
  if (TTE_RE.test(t)) return "tte";
  const h = String(hint || "");
  if (/\bintern(ship)?\b|praktikum|werkstudent|working student/i.test(h)) return "coop";
  if (/\b(apprentice|trainee|graduate)\b/i.test(h)) return "tte";
  return null;
}

function make(raw) {
  const loc = classifyLocation(raw.l, raw.remote);
  return {
    id: createHash("sha1").update(raw.u).digest("hex").slice(0, 12),
    t: stripHtml(raw.t).slice(0, 160),
    c: stripHtml(raw.c || "").slice(0, 80),
    l: stripHtml(raw.l || (raw.remote ? "Remote" : "Not stated")).slice(0, 120),
    r: loc.region, ci: loc.city,
    k: raw.k,
    p: toDate(raw.p), d: toDate(raw.d),
    u: raw.u, s: raw.s, v: raw.v ? 1 : 0,
    _text: stripHtml(raw.text || "").slice(0, 3000),
  };
}

// ---------------- Employer career boards (direct apply) ----------------

async function greenhouse(slug) {
  const j = await getJSON(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`);
  const company = (await getJSON(`https://boards-api.greenhouse.io/v1/boards/${slug}`).catch(() => ({}))).name || slug;
  return (j.jobs || []).map((x) => ({
    t: x.title, c: company, l: x.location?.name, p: x.first_published || x.updated_at,
    u: x.absolute_url, s: "Greenhouse", v: true, catHint: x.departments?.[0]?.name,
    text: x.content?.replace(/&lt;/g, "<").replace(/&gt;/g, ">"),
    tyHint: (x.metadata || []).map((m) => m.value).join(" "),
  }));
}

async function lever(slug) {
  const j = await getJSON(`https://api.lever.co/v0/postings/${slug}?mode=json`);
  if (!Array.isArray(j)) return [];
  return j.map((x) => ({
    t: x.text, c: slug.charAt(0).toUpperCase() + slug.slice(1), l: x.categories?.location || x.country,
    remote: x.workplaceType === "remote", p: x.createdAt, u: x.applyUrl || x.hostedUrl,
    s: "Lever", v: true, catHint: x.categories?.team || x.categories?.department,
    tyHint: x.categories?.commitment, text: x.descriptionPlain,
  }));
}

async function ashby(slug) {
  const j = await getJSON(`https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`);
  return (j.jobs || []).filter((x) => x.isListed !== false).map((x) => ({
    t: x.title, c: slug.charAt(0).toUpperCase() + slug.slice(1),
    l: [x.location, x.address?.postalAddress?.addressCountry].filter(Boolean).join(", "),
    remote: x.isRemote, p: x.publishedAt, u: x.applyUrl || x.jobUrl, s: "Ashby", v: true,
    catHint: x.department, tyHint: x.employmentType, text: x.descriptionPlain,
    sal: x.compensation?.compensationTierSummary,
  }));
}

async function workable(slug) {
  // Workable has two public job lists; some companies only publish one of them.
  const widget = await getJSON(`https://apply.workable.com/api/v1/widget/accounts/${slug}`).catch(() => null);
  if (widget?.jobs?.length) {
    return widget.jobs.map((x) => ({
      t: x.title, c: widget.name || slug,
      l: [x.city, x.state, x.country].filter(Boolean).join(", ") || (x.locations || []).map((l) => [l.city, l.country].filter(Boolean).join(", ")).join(" / "),
      remote: x.telecommuting, p: x.published_on || x.created_at, u: x.application_url || x.url,
      s: "Workable", v: true, catHint: x.department || x.function, tyHint: x.employment_type,
    }));
  }
  const out = [];
  let token;
  for (let page = 0; page < 10; page++) {
    const j = await getJSON(`https://apply.workable.com/api/v3/accounts/${slug}/jobs`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "", location: [], department: [], worktype: [], remote: [], ...(token ? { token } : {}) }),
    });
    for (const x of j.results || []) {
      if (x.state && x.state !== "published") continue;
      const loc = x.location || x.locations?.[0] || {};
      out.push({
        t: x.title, c: widget?.name || slug,
        l: [loc.city, loc.region, loc.country].filter(Boolean).join(", "),
        remote: x.remote || x.workplace === "remote", p: x.published, s: "Workable", v: true,
        u: `https://apply.workable.com/${slug}/j/${x.shortcode}/apply`,
        catHint: [].concat(x.department || []).join(" "), tyHint: x.type,
      });
    }
    token = j.nextPage;
    if (!token) break;
  }
  if (out.length && (!widget || !widget.name)) {
    const acct = await getJSON(`https://apply.workable.com/api/v1/accounts/${slug}`).catch(() => null);
    if (acct?.name) for (const o of out) o.c = acct.name;
  }
  return out;
}

async function smartrecruiters(slug) {
  const j = await getJSON(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100`);
  // SmartRecruiters answers for unknown names too, so keep only postings from the company itself.
  return (j.content || []).filter((x) => (x.company?.identifier || "").toLowerCase() === slug.toLowerCase()).map((x) => ({
    t: x.name, c: x.company?.name || slug,
    l: x.location?.fullLocation || [x.location?.city, x.location?.country?.toUpperCase()].filter(Boolean).join(", "),
    remote: x.location?.remote, p: x.releasedDate,
    u: `https://jobs.smartrecruiters.com/${x.company?.identifier || slug}/${x.id}`,
    s: "SmartRecruiters", v: true, catHint: x.department?.label || x.function?.label, tyHint: x.typeOfEmployment?.label,
  }));
}

async function recruitee(slug) {
  const j = await getJSON(`https://${slug}.recruitee.com/api/offers/`);
  return (j.offers || []).filter((x) => !x.status || x.status === "published").map((x) => ({
    t: x.title, c: x.company_name || slug, l: x.location || [x.city, x.country].filter(Boolean).join(", "),
    remote: x.remote, p: x.published_at || x.created_at, u: x.careers_apply_url || x.careers_url,
    s: "Recruitee", v: true, catHint: x.department, tyHint: x.employment_type_code, text: x.description,
  }));
}

// ---------------- Public feeds ----------------

async function remotive() {
  const j = await getJSON("https://remotive.com/api/remote-jobs");
  return (j.jobs || []).map((x) => ({
    t: x.title, c: x.company_name, l: `Remote — ${x.candidate_required_location || "Worldwide"}`, remote: true,
    p: x.publication_date, u: x.url, s: "Remotive", catHint: x.category, tyHint: x.job_type, sal: x.salary, text: x.description,
  }));
}

async function arbeitnow() {
  const all = [];
  for (let page = 1; page <= 5; page++) {
    const j = await getJSON(`https://www.arbeitnow.com/api/job-board-api?page=${page}`);
    for (const x of j.data || []) all.push({
      t: x.title, c: x.company_name, l: x.location, remote: x.remote, p: x.created_at, u: x.url,
      s: "Arbeitnow", catHint: (x.tags || []).join(" "), tyHint: (x.job_types || []).join(" "), text: x.description,
    });
    if (!j.links?.next) break;
  }
  return all;
}


// The Muse was dropped: its API refuses GitHub's servers (HTTP 403).

async function jobicy() {
  const j = await getJSON("https://jobicy.com/api/v2/remote-jobs?count=100");
  return (j.jobs || []).map((x) => ({
    t: x.jobTitle, c: x.companyName, l: `Remote — ${x.jobGeo || "Anywhere"}`, remote: true, p: x.pubDate, u: x.url,
    s: "Jobicy", catHint: [].concat(x.jobIndustry || []).join(" "), tyHint: [].concat(x.jobType || []).join(" "),
    sal: x.annualSalaryMin ? `${x.annualSalaryMin}–${x.annualSalaryMax || ""} ${x.salaryCurrency || ""}/yr` : null, text: x.jobExcerpt,
  }));
}

async function himalayas() {
  const all = [];
  for (let offset = 0; offset < 600; offset += 20) {
    const j = await getJSON(`https://himalayas.app/jobs/api?limit=20&offset=${offset}`);
    const jobs = j.jobs || [];
    for (const x of jobs) all.push({
      t: x.title, c: x.companyName,
      l: `Remote — ${(x.locationRestrictions || []).join(", ") || "Worldwide"}`, remote: true,
      p: x.pubDate, d: x.expiryDate, u: x.applicationLink || x.guid, s: "Himalayas",
      catHint: (x.categories || []).join(" "), tyHint: x.employmentType,
      sal: x.minSalary ? `${x.minSalary}–${x.maxSalary || ""} ${x.currency || ""}` : null, text: x.excerpt,
    });
    if (jobs.length < 20) break;
  }
  return all;
}

async function remoteok() {
  const j = await getJSON("https://remoteok.com/api");
  return (Array.isArray(j) ? j : []).filter((x) => x && x.id && x.position).map((x) => ({
    t: x.position, c: x.company, l: `Remote — ${x.location || "Worldwide"}`, remote: true, p: x.date,
    u: x.apply_url || x.url, s: "Remote OK", catHint: (x.tags || []).join(" "),
    sal: x.salary_min ? `${x.salary_min}–${x.salary_max || ""} USD/yr` : null, text: x.description,
  }));
}

// Optional (free key): searches for internships and graduate programs in Saudi Arabia, the Gulf and abroad.
// A free Jooble key allows about 100 requests a day and may be shared with Director Jobs (up to 80 a day),
// so 0 Developer searches Jooble at most once every JOOBLE_EVERY_HOURS, with a small budget, and keeps
// the previous Jooble openings in between.
const JOOBLE_BUDGET = 12;
const JOOBLE_EVERY_HOURS = 22;
const JOOBLE_SEARCHES = [
  ["internship", "Saudi Arabia"], ["cooperative training", "Saudi Arabia"], ["graduate program", "Saudi Arabia"], ["trainee", "Saudi Arabia"],
  ["internship", "Riyadh"], ["internship", "Jeddah"], ["internship", "Dammam"], ["internship", "Dubai"],
  ["internship", "Abu Dhabi"], ["graduate program", "Dubai"], ["internship", "Doha"], ["internship", "Kuwait"],
];
// The secret may hold the bare key or the full API address (https://jooble.org/api/<key>).
// Only the key's shape (never the key) is written to the report, so a mistyped key can be spotted.
function joobleKey() {
  const from = env.JOOBLE_API_KEY ? "JOOBLE_API_KEY" : env.JOOBLE_API_KEY_SA ? "JOOBLE_API_KEY_SA" : null;
  let v = String(env.JOOBLE_API_KEY || env.JOOBLE_API_KEY_SA || "").trim().replace(/^["']|["']$/g, "");
  const m = v.match(/(?:https?:\/\/)?([a-z.]*jooble\.org)\/api\/([^/?#\s]+)/i);
  const shape = { secret: from, wasAddress: !!m, addressHost: m ? m[1].toLowerCase() : undefined };
  if (m) v = m[2];
  v = v.replace(/[/\s]+$/g, "");
  Object.assign(shape, {
    length: v.length,
    looksLikeJoobleKey: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
    hasSpacesOrOddCharacters: /[^0-9a-z-]/i.test(v),
  });
  return { key: v, shape };
}

async function jooble() {
  const { key, shape } = joobleKey();
  diagnostics.jooble = { key: shape };
  if (!key) throw new Error("skipped: the JOOBLE_API_KEY secret did not reach the workflow");
  const all = [];
  const log = {};
  let refused = "";
  for (const [keywords, location] of JOOBLE_SEARCHES.slice(0, JOOBLE_BUDGET)) {
    await new Promise((r) => setTimeout(r, 700));
    const label = `${keywords} @ ${location}`;
    try {
      const res = await fetch(`https://jooble.org/api/${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ keywords, location, page: "1" }),
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) {
        const body = (await res.text().catch(() => "")).split(key).join("<key>").replace(/\s+/g, " ").slice(0, 160);
        log[label] = `HTTP ${res.status}${body ? `: ${body}` : ""}`;
        if ([401, 403, 429].includes(res.status)) { refused = log[label]; break; } // key refused or daily limit reached
        continue;
      }
      const j = await res.json();
      log[label] = (j.jobs || []).length;
      for (const x of j.jobs || []) all.push({
        t: x.title, c: x.company, l: x.location || location, p: x.updated, u: x.link,
        s: x.source ? `Jooble · ${x.source}` : "Jooble", tyHint: `${x.type || ""} ${keywords}`, text: x.snippet,
      });
    } catch (e) { log[label] = String(e.message).slice(0, 80); }
  }
  diagnostics.jooble.searches = log;
  if (!all.length && refused) throw new Error(`Jooble refused the request (${refused.slice(0, 60)})`);
  return all;
}

async function adzuna() {
  const id = env.ADZUNA_APP_ID, key = env.ADZUNA_APP_KEY;
  if (!id || !key) throw new Error("skipped: add ADZUNA_APP_ID and ADZUNA_APP_KEY secrets to enable");
  const all = [];
  for (const cc of ["gb", "us", "ca", "au", "de", "nl", "sg", "in"]) {
    for (const what of ["internship", "graduate programme"]) {
      const j = await getJSON(`https://api.adzuna.com/v1/api/jobs/${cc}/search/1?app_id=${id}&app_key=${key}&results_per_page=50&max_days_old=45&what_phrase=${encodeURIComponent(what)}`).catch(() => ({}));
      for (const x of j.results || []) all.push({
        t: x.title, c: x.company?.display_name, l: x.location?.display_name, p: x.created, u: x.redirect_url,
        s: "Adzuna", tyHint: `${x.contract_time || ""} ${x.contract_type || ""} ${what}`, text: x.description,
      });
    }
  }
  return all;
}

// ---------------- Run ----------------

async function runSource(name, fn) {
  try {
    const items = await fn();
    report[name] = { ok: true, found: items.length };
    return items;
  } catch (e) {
    report[name] = { ok: false, found: 0, error: String(e.message || e).slice(0, 120) };
    return [];
  }
}

async function main() {
  const { slugs } = JSON.parse(await readFile(new URL("../sources/employers.json", import.meta.url), "utf8"));
  const boardFns = { Greenhouse: greenhouse, Lever: lever, Ashby: ashby, Workable: workable, SmartRecruiters: smartrecruiters, Recruitee: recruitee };
  const hits = [];
  const tasks = [];
  for (const slug of slugs) for (const [ats, fn] of Object.entries(boardFns)) tasks.push({ slug, ats, fn });
  const res = await pool(tasks, 6, async ({ slug, ats, fn }) => {
    const items = await fn(slug).catch(() => []);
    if (items.length) hits.push(`${ats}:${slug} (${items.length})`);
    return items;
  });
  const employerItems = res.flat().filter(Boolean);
  report["Employer career boards"] = { ok: true, found: employerItems.length, boards: hits.sort() };

  let previous = null;
  try { previous = await getJSON(LIVE); } catch { /* first run */ }
  const lastJooble = previous?.joobleFetchedAt ? Date.parse(previous.joobleFetchedAt) : 0;
  const joobleDue = env.FORCE_JOOBLE === "1" || !lastJooble || Date.now() - lastJooble > JOOBLE_EVERY_HOURS * 36e5;
  const joobleSource = joobleDue ? jooble : async () => { throw new Error(`waiting: searched ${Math.round((Date.now() - lastJooble) / 36e5)}h ago, searches once a day (previous results kept)`); };

  const feeds = await Promise.all([
    runSource("Remotive", remotive), runSource("Jobicy", jobicy), runSource("Himalayas", himalayas), runSource("Remote OK", remoteok), runSource("Arbeitnow", arbeitnow),
    runSource("Jooble", joobleSource), runSource("Adzuna", adzuna),
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() - MAX_AGE_DAYS * 864e5).toISOString().slice(0, 10);
  const seenUrl = new Set(), seenKey = new Map();
  const items = [];
  const rejected = {};
  let scanned = 0;

  for (const raw of [...employerItems, ...feeds.flat()]) {
    if (!raw || !raw.u || !raw.t) continue;
    scanned++;
    const k = kindOf(raw.t, raw.tyHint);
    if (!k) continue;
    let it;
    try { it = make({ ...raw, k }); } catch { continue; }
    const reason = (isClinical(it.t) ? "medical or nursing role" : null) || looksLikeScam(it, it._text) ||
      (it.d && it.d < today ? "deadline passed" : null) ||
      (!it.v && it.p && it.p < cutoff ? `older than ${MAX_AGE_DAYS} days` : null);
    if (reason) { const r = reason.split(":")[0]; rejected[r] = (rejected[r] || 0) + 1; continue; }
    delete it._text;
    if (seenUrl.has(it.u)) continue;
    seenUrl.add(it.u);
    const key = `${it.t.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, "")}|${it.c.toLowerCase().replace(/[^a-z0-9]+/g, "")}|${it.r}`;
    const prev = seenKey.get(key);
    if (prev !== undefined) { if (it.v && !items[prev].v) items[prev] = it; continue; }
    seenKey.set(key, items.length);
    items.push(it);
  }

  const joobleOk = report.Jooble?.ok && report.Jooble.found > 0;
  // A failed search (e.g. daily limit) leaves the date unchanged, so the next update tries again.
  const joobleFetchedAt = joobleOk ? new Date().toISOString() : previous?.joobleFetchedAt || null;
  if (!joobleOk && previous?.items) {
    let kept = 0;
    for (const j of previous.items) {
      if (!String(j.s).startsWith("Jooble") || seenUrl.has(j.u) || (j.d && j.d < today) || (j.p && j.p < cutoff) || isClinical(j.t)) continue;
      seenUrl.add(j.u); items.push(j); kept++;
    }
    report.Jooble.keptFromLastSearch = kept;
  }
  const previousTotal = previous?.total || 0;
  const health = items.length < 20 ? `only ${items.length} openings found`
    : previousTotal >= 100 && items.length < previousTotal * 0.4 ? `openings dropped from ${previousTotal} to ${items.length}` : null;

  const rank = { SA: 0, GULF: 1, REMOTE: 2, INTL: 3 };
  items.sort((a, b) => rank[a.r] - rank[b.r] || (b.p || "").localeCompare(a.p || ""));
  const by = (f) => items.reduce((m, j) => ((m[j[f]] = (m[j[f]] || 0) + 1), m), {});
  const meta = { updated: new Date().toISOString(), total: items.length, byKind: by("k"), byRegion: by("r"), scanned, joobleFetchedAt };
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(new URL("openings.json", OUT_DIR), JSON.stringify({ ...meta, items }));
  await writeFile(new URL("sources.json", OUT_DIR), JSON.stringify({ ...meta, sources: report, rejected, diagnostics }, null, 1));
  console.log(JSON.stringify({ ...meta, sources: report, rejected, diagnostics }, null, 1));
  if (health) {
    console.error(`HEALTH CHECK FAILED: ${health}. The website keeps its previous list.`);
    process.exit(2);
  }
}

// Exported for tests.
export { kindOf };
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
