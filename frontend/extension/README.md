# ApplyAlter Chrome extension (Manifest V3, side panel)

Click the ApplyAlter icon on any job post and a side panel opens next to the page. It stays open while you browse,
and follows you when you pick another job on LinkedIn, Indeed or Naukri.

What it does, using the same ApplyAlter account and API as the website:

- **Save & score**: reads the job (LinkedIn, Indeed, Naukri, Internshala, Greenhouse, Lever, Ashby, most career
  pages), saves it and scores it against your resume. Already-saved jobs open straight away.
- **Match**: score, matching and missing skills, scam / ghost-job warnings, application status
  (Shortlisted → Applied → Interview → Offer), and a ready follow-up message when nobody has replied.
- **Resume**: a resume tailored to the job, its keywords, and a PDF download.
- **Outreach**: recruiters and hiring managers, alumni and ex-colleagues, a LinkedIn connection note for each,
  an email to the recruiter and a cover letter, each with copy buttons.
- **Interview**: a prep pack (likely questions with STAR outlines, weak spots, questions to ask) and a link to
  the mock interview.

## Files

- `manifest.json`: permissions and the side panel.
- `background.js`: opens the side panel when the icon is clicked.
- `panel.html`, `panel.css`, `panel.js`: the panel. `extractFromPage()` in `panel.js` runs inside the job tab
  and must stay self-contained.

## Install

Users download it from the landing page (`/extension/download`), which zips this folder with the site's own
address in place of `http://localhost:3000`. Then: unzip, open `chrome://extensions`, turn on Developer mode,
**Load unpacked**, and pick the folder. Needs Chrome 120+ (or Edge / Brave on the same version).

When developing, load this folder directly; the panel's gear icon changes the site address.

## Chrome Web Store

Keep `http://localhost:3000` as the default in `panel.js` (the download route and local development rely on it).
For the store, bump `version` in `manifest.json`, then run `npm run build:extension` from the repo root: it writes
`dist/applyalter-extension-<version>.zip` with `https://applyalter.in` as the default address (pass another
`https://` address as an argument to change it) and without the `localhost` / `127.0.0.1` host permissions, which
only local development needs. The store refuses a version number it has already received, so bump it every upload. Once the listing is live, set `NEXT_PUBLIC_CHROME_STORE_URL` so the
landing page links to the store. If the extension starts reading or sending anything new, update the
"Chrome extension" section of the privacy page (`src/app/privacy/page.tsx`).
