// Checks every link in public/directory.json and writes public/data/links.json.
// ok      = the page answered normally
// blocked = the site refuses automated checks (401/403/429/503); usually fine in a browser
// unreachable = no answer from GitHub's US servers (timeout / DNS); many Saudi sites block foreign traffic, so check these from Saudi Arabia
// broken  = page not found (404/410) or another error page — these need fixing
//
// Run: node scripts/check-links.mjs

import { readFile, writeFile, mkdir } from "node:fs/promises";

const UA = "ZeroDeveloper-LinkCheck/1.0 (+https://github.com/1324Sa/zero-developer)";
const dir = JSON.parse(await readFile(new URL("../public/directory.json", import.meta.url), "utf8"));

const links = [];
for (const sec of dir.sections) for (const it of sec.items) links.push({ section: sec.id, name: it.en, url: it.url });
const unique = [...new Map(links.map((l) => [l.url, l])).values()];

async function check(url) {
  try {
    const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": UA, Accept: "text/html,*/*" }, signal: AbortSignal.timeout(20000) });
    res.body?.cancel().catch(() => {});
    const status = res.status;
    if (status < 400) return { status, result: "ok", finalUrl: res.url !== url ? res.url : undefined };
    if ([401, 403, 405, 429, 503].includes(status)) return { status, result: "blocked" };
    return { status, result: "broken" };
  } catch (e) {
    return { status: 0, result: "unreachable", error: String(e.cause?.code || e.message).slice(0, 80) };
  }
}

const results = [];
let i = 0;
await Promise.all(Array.from({ length: 8 }, async () => {
  while (i < unique.length) {
    const l = unique[i++];
    results.push({ ...l, ...(await check(l.url)) });
  }
}));

const order = { broken: 0, unreachable: 1, blocked: 2, ok: 3 };
results.sort((a, b) => order[a.result] - order[b.result] || a.section.localeCompare(b.section));
const count = (r) => results.filter((x) => x.result === r).length;
const summary = { checked: new Date().toISOString(), total: results.length, ok: count("ok"), blocked: count("blocked"), unreachable: count("unreachable"), broken: count("broken") };
await mkdir(new URL("../public/data/", import.meta.url), { recursive: true });
await writeFile(new URL("../public/data/links.json", import.meta.url), JSON.stringify({ ...summary, links: results }, null, 1));
console.log(JSON.stringify(summary));
for (const r of results.filter((x) => x.result !== "ok")) console.log(`${r.result.toUpperCase()} ${r.status} ${r.section} | ${r.name} | ${r.url}`);
