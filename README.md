# 0 Developer

Professional development and training in one dark, blue-accented app: **training courses**, **training-to-employment programs** and **cooperative training (internships)**, from Saudi, Gulf and international companies. Every card opens the official site.

- **Web:** https://1324sa.github.io/zero-developer/
- **Android:** https://github.com/1324Sa/zero-developer/releases/latest/download/ZeroDeveloper.apk

## Sections
The app opens on a page of blue icons. Each icon opens its own independent section:

| Section | What's in it |
|---|---|
| **Training Courses** | Saudi national platforms (Doroob, FutureX, Tuwaiq, SDAIA Academy, NCA bootcamps…), executive and leadership programs (IPA, MBSC, Harvard, INSEAD, LBS, MIT Sloan…), company academies (Google, Microsoft, AWS, Cisco, Oracle, Huawei, SAP…), online platforms and professional certification bodies |
| **Training-to-Employment** | Tamheer, Aramco apprenticeship / vocational / college programs, graduate programs at SABIC, Ma'aden, SEC, stc, Elm, banks, PIF, NEOM and more, plus **live graduate-program, trainee and apprenticeship openings** |
| **Cooperative Training** | HRDF's co-op platform and the co-op / internship pages of Saudi, Gulf and international companies (filter by Saudi Arabia / Gulf / International), plus **live internship and co-op openings** |

The app refreshes by itself: new data is published about every 2 hours, and the app fetches it when it opens, when you switch back to it, and every 30 minutes while it is open. When a newer APK is released, the Android app shows a banner to update.

Search, a Saved list (☆) and English / Arabic are available everywhere. On Android, links open in a Chrome tab so you stay signed in.

## Editing the lists
All programs and companies live in `public/directory.json` (three sections, each with groups and items). Add or edit an item and push; the website and the app pick it up on the next update — no reinstall.

## Live openings
`.github/workflows/update-site.yml` runs `scripts/fetch-openings.mjs` every 2 hours (Jooble is searched once a day). It reads employers' own career boards (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee — company list in `sources/employers.json`) and public feeds (Remotive, Arbeitnow, Jobicy, Himalayas, Remote OK, and optionally Jooble and Adzuna), and keeps only:
- **Co-op / internship** openings (intern, internship, co-op, working student, summer analyst, تدريب تعاوني…)
- **Training-to-employment** openings (graduate program, trainee, apprentice, new grad, تمهير، تطوير الخريجين…)

Staff roles that merely mention interns ("Internship Program Manager") are skipped. Postings that ask for fees, use chat-app or short links, have passed their deadline or are older than 90 days are removed, as are medical/nursing roles.

Optional secrets for wider Saudi/Gulf coverage: `JOOBLE_API_KEY` (the bare key or the full `https://jooble.org/api/...` address), `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` (the same free keys used in Director Jobs work here).

## Build
- Vite + TypeScript; the Android app is packaged with Capacitor 9 (`com.saleh.zerodeveloper`).
- `npm run fetch-openings` collects openings locally. `npm run dev` previews the site.
- On every push, GitHub Actions builds the APK and publishes it as a release (`.github/workflows/android-apk.yml`).

## Link check
Each update also checks every link in `public/directory.json` and publishes the result at `/data/links.json` (ok / blocked by the site / unreachable from abroad / broken).
