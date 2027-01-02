# ApplyAlter Chrome extension

A Manifest V3 extension (Chrome 120+, also Edge and Brave) that opens as **a box on the page**, not in Chrome's side
panel. Click the ApplyAlter icon (or Alt+A, or the small button on job pages) and the panel opens on the right of the
page. It comes back on the next page of that tab, and fills the job's application form when they ask. It uses the same account and API as the
website (the site's login cookie), so there is nothing to sign in to separately.

## What the panel does

The top of the panel shows the job (score, verdict, scam / ghost-job / closed badges), the application status
(Saved → Applied → Interview → Offer, Rejected, Skipped) and links to the job in ApplyAlter. The spark bar shows the
balance. Below that is the job's path, one step open at a time (done steps fold to one line, and a button pinned at the
bottom always opens the next step to do):

| Step | What it does | Sparks |
|---|---|---|
| **Match** | AI score, matching and missing skills, trust warnings, the next step, a ready follow-up message when nobody replied | Score: 1 |
| **Apply** | Fills the job's application form (see below), lists what's left, records what was sent | Free; AI answers 1 each |
| **Resume** | A resume tailored to this job, its keywords and what changed; edit on the site, download the PDF | 3 |
| **Outreach** | Recruiters and hiring managers, alumni and ex-colleagues, a LinkedIn note for each, a recruiter email and a cover letter, with copy buttons | Per action |
| **Interview** | A prep pack (likely questions with STAR outlines, weak spots, questions to ask) and the mock interview on the site | 3 |

**Reading the job.** `extractFromPage()` reads, in order: LinkedIn's public job record (by the job id), a
schema.org `JobPosting` (Greenhouse, Lever, Ashby, Naukri and most career pages), the job pane of split views
(Indeed, LinkedIn, Naukri), or text the user selected. A page that doesn't look like a job post isn't offered for
saving. A job already in ApplyAlter (same link, or same title and company) opens straight away.

## Filling application forms

On a saved job's application form the panel opens the **Apply** step. It needs the user's **Apply profile**
(website → Settings → Apply profile), which starts pre-filled from the resume.

1. The user picks the resume (tailored for this job, or the main one) and whether to add the cover letter.
2. **Fill this form** asks the API for the PDFs (`POST /api/jobs/{id}/apply/fill`, which also records the
   application), then fills the page in every frame:
   - empty fields it recognises from the Apply profile: **green** outline;
   - the resume and cover letter into upload fields (or the letter into a cover-letter box);
   - other questions answered on earlier forms, from **saved answers**: **blue** outline.
3. The panel lists what's left: open questions with **Write N answers with AI** (purple outline when filled),
   choice questions and required fields for the user. Each new step of a multi-step form is filled as it opens.
   When the form goes to a new page, the panel asks once; after that yes every next page of the same form is
   filled as it opens ("Stop filling the next pages" ends it). A sign-in page in between is left alone.
4. The user checks everything and presses Next / Submit on the page.
5. When the page confirms ("Thank you for applying", "Your application was sent"), the job becomes **Applied**
   with an Undo, and the answers the user typed are saved for next time. If the page doesn't say clearly, the
   panel asks "Did your application go through?".

**It never:** submits or presses Next, creates accounts or touches passwords, fills a field that already has a
value, or answers personal questions (gender, caste / category, disability, date of birth, religion, nationality,
ID numbers, consent and legal declarations). Skill-specific questions ("years of experience with React") are not
filled with total experience. A question it isn't sure about stays empty: a wrong answer is worse than none. So do
"if yes, ..." follow-ups, one part of the pay (fixed only, in hand), and "authorized to work there?" for a job or
country abroad. `test/questions.json` holds 507 real questions with the right answer for each.

### Where it works

| Forms | How |
|---|---|
| Greenhouse, Lever, Ashby, Recruitee, most career pages | Native fields, matched by label, `name`, `id`, placeholder, `aria-label` and `autocomplete`. Greenhouse forms inside an iframe on the company site work (every frame is filled) |
| LinkedIn Easy Apply, Indeed | Inside an open dialog, only the dialog is read. New steps are filled as they appear |
| Workday, SuccessFactors, iCIMS, Taleo | Custom dropdowns (a button that opens a list) and search boxes with suggestions are opened, the matching option is clicked, and the list closed. A separate country-code field gets "India (+91)" and the phone goes in without "+91". Address, state and PIN come from the Apply profile |
| An apply page on another site | Opened within 45 minutes of viewing a saved job, it's offered for that job, with **Not this job** to refuse |

Choice answers are matched to options by exact text, then starts-with, then a number inside a range ("3-5 years",
"15 days or less"), then contains. React-style inputs get their value through the native setter plus `input` /
`change` events, so the page's own state updates.

## How it's built

```
panel.html / panel.css   the panel (header, bottom tabs Home · Tracker · Resume · Account, palette tokens)
ui.css                   design system v3: type scale, buttons, cards, tabs, job hub. Loaded after panel.css
icons.js                 Lucide icons (ISC), generated from frontend/node_modules/lucide-react; use icon("name")
fonts/                   Golos Text (body) and Cal Sans (titles), latin subsets, same as the website
panel.js                 everything the panel does (no build step, no dependencies besides SweetAlert2)
jobpage.js               the open job: one page, four lines, one button, and a page behind each line
getready.js              "Get this job ready": match, resume, then (on a yes of its own) the recruiter and the mail
connect.js               "Start connecting": the people at the company, one by one on LinkedIn; the user presses Connect and Send
followup.js              "Follow up": who accepted or wrote back on LinkedIn, and the answer to them; the user presses Send
gmail.js                 "Mail the recruiter": opens Gmail, puts in the mail and the resume, sees that it went; the user presses Send
finish.js                the end of a job: "Only Apply is left", then "Applied. This job is done" with the next job
profile.js               "Update your profile": LinkedIn and Naukri edit boxes with our text in them, one after the other; the user presses Save
share.js                 what the box and background.js both need for "Start": when the profile is due, its run, the list of jobs
startlist.js             Home's list with "Start", the first search, "Job 3 of 24", "Find more jobs?"
site.js                  on ApplyAlter's own website only: passes "Start" pressed there on to background.js
box.js                   the box on the page (closed shadow root + an iframe of panel.html), fold/close, the small button
background.js            puts box.js into the page, remembers which tabs have it open
manifest.json            permissions, version
sweetalert2.all.min.js   error and confirm popups
icons/                   16, 48, 128 px
```

`panel.js` talks to the site's API at `state.baseUrl` with `credentials: "include"`. Before each action it checks
that the site is still logged in as the same account (`sameAccount()`), so two people sharing a Chrome never mix
data. GET requests retry while a sleeping server wakes up; changes are never retried, so nothing costs sparks twice.

**Functions that run inside the job's tab** (through `chrome.scripting.executeScript`) must stay self-contained,
with no outside variables:

| Function | Mode | Does |
|---|---|---|
| `extractFromPage()` | | Reads the job post |
| `applyForm(mode, payload)` | `"scan"` | Is there an application form, how many fields it knows, resume upload or not |
| | `"fill"` | Fills from the profile, attaches the files, returns the other questions with a `ref` each, starts the page watcher |
| | `"answer"` | Puts answers (saved or AI) into questions by `ref` |
| `pageSaysApplied()` | | After a submit and a page change: does the new page confirm it? |

`applyForm` is async (custom dropdowns need a moment to open). Question refs are `data-applyalter-ref` attributes;
the panel keys them as `frameId|ref` because every frame numbers its own.

**Messages from the page to the panel** (`chrome.runtime.sendMessage`, from the watcher `applyForm("fill")`
installs once per page):

| `type` | When | Panel does |
|---|---|---|
| `applyalter-step` | New, unseen fields appeared (the next step of a form) | Fills them like the first step |
| `applyalter-answers` | Before a submit or a page change: the user's own answers, across steps | Keeps them until the submit is confirmed, then saves them |
| `applyalter-submit` | `state`: `confirmed` (the page says so), `unsure` (15 s, no confirmation) or `left` (the page changed) | Marks Applied / asks / checks the next page |

The watcher stops after 30 minutes or once the application is confirmed.

## Permissions

| Permission | Why |
|---|---|
| `activeTab`, `tabs` | The job on the open tab, and following the user to the next job |
| `scripting` | Drawing the box on the page, reading the job post, and filling the application form when the user presses Fill |
| `storage` | The user's choices, and until the browser closes the job and form each tab is working on |
| Host access to `https://*/*` | Job posts and application forms are on any company's careers site (and Workday, Greenhouse, LinkedIn, Indeed...); also the API calls to the ApplyAlter site |
| `http://localhost/*`, `http://127.0.0.1/*` | Local development only; removed from the Web Store build |

`panel.html` and the logo are `web_accessible_resources` (the box needs them in the page) with `use_dynamic_url`, so a
site can't find out from a fixed address that the extension is installed.

**What it keeps in the browser:** `applyalterBaseUrl` (the site address; the older `jobpilotBaseUrl` is still
read), `applyalterTheme`, small "already seen" notes, `applyalterPillOff`; in session storage the open tabs and each
tab's job and form. Everything else lives in the user's ApplyAlter account. **What it sends:** only to the
ApplyAlter site, and only on the user's actions (saving a job, filling a form, AI answers). The "Chrome extension"
section of the site's privacy page (`src/app/privacy/page.tsx`) describes this; **update it before shipping
anything that reads or sends something new**, and the Web Store listing too.

## Install

**Users** download it from the site at `/extension/download`: a zip of this folder with the site's address
written in place of `http://localhost:3000`. Unzip, open `chrome://extensions`, turn on **Developer mode**, press
**Load unpacked** and pick the folder. Or install it from the Chrome Web Store once it's published there.

## Developing

1. `npm run dev` in the repo root (site on `http://localhost:3000`).
2. `chrome://extensions` → Developer mode → **Load unpacked** → this folder. Log in on the site in the same Chrome.
3. After editing, press the reload icon on the extension's card, then close and reopen the panel. Reload the job
   page too: the watcher `applyForm` leaves on a page (steps, saved answers, submit) runs once per page load, and
   an old copy stays until then.
4. The panel's gear icon changes the site address (to try against a deployed site).
5. Debug: right-click inside the panel → **Inspect** for the panel's console; the page's own DevTools console
   shows errors from code injected into the page.

`node --check frontend/extension/panel.js` catches syntax errors. Tests: `npm run test:autofill` and `node --test extension/test/*.test.mjs` (in `frontend/`);
`applyForm` is easiest to try on a saved HTML copy of a form, calling `await applyForm("fill", payload)` from
DevTools (stub `chrome.runtime.sendMessage` first).

### Before shipping a change to form filling

Try a real application (stop before Submit, or use a test posting) on at least:

- [ ] Greenhouse (also one embedded in a company site), Lever, Ashby
- [ ] LinkedIn Easy Apply with two or more steps
- [ ] Indeed's apply flow
- [ ] A Workday form: country, state, phone device type, country phone code, "How did you hear about us?"
- [ ] A form with a cover-letter upload or box
- [ ] Submit confirmation → Applied with Undo, and saved answers appear in Settings → Apply profile

## Brand colours (3 variants)

The panel and the website share three colour variants: **riso** (A: cream, teal ink, vermilion),
**slate** (B: cool white, ink, indigo, the current one) and **forest** (C: off-white, deep green, lime).

- Panel: change `data-palette="slate"` on `<html>` in `panel.html`. The colours are the palette blocks at
  the top of `panel.css`.
- Website: set `NEXT_PUBLIC_PALETTE=riso|slate|forest` (default `slate`) and rebuild. Colours are in
  `src/app/palettes.css`; images, icons and the manifest read `src/lib/palette.ts`.

**Admin → Email & site → Brand theme** switches both at runtime (setting `brand_palette`): the site reads it
from the public bootstrap, the panel from `/api/auth/me` (and remembers it). The two settings above are only
the defaults when Admin leaves it on "Site default". Keep both defaults on the same variant. `Extension Redesign.html` at the repo root previews all three.

## Releasing

1. Bump `version` in `manifest.json` (the store refuses a version it has seen; users of the zip see it too).
2. The download route (`/extension/download`) serves the new code as soon as the site is deployed.
3. For the **Chrome Web Store**: from the repo root, `npm run build:extension -- https://your-domain` writes
   `dist/applyalter-extension-<version>.zip` with that address as the default (without an argument:
   `https://applyalter.in`, or `EXTENSION_SITE_URL`) and without the localhost permissions. Upload it in the
   developer dashboard. Listing notes (privacy policy, single purpose, permission reasons) are in
   [DEPLOY.md](../../DEPLOY.md#chrome-extension).
4. Once the listing is live, set `NEXT_PUBLIC_CHROME_STORE_URL` (Vercel) or `CHROME_STORE_URL` (Docker,
   `deploy/.env`) and rebuild the site: it then links to the store instead of the zip.

Keep `http://localhost:3000` as `DEFAULT_BASE_URL` in `panel.js`: the download route and the store build replace
exactly that string.
