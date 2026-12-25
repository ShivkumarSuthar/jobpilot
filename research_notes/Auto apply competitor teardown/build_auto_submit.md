# Building a safe "auto apply that goes all the way to Submit, with human review" for ApplyAlter

Scope: (A) what ApplyAlter's extension and backend do today (read from the local repo on 2026-12-24, nothing edited), and (B) what other tools and documents say about pressing Submit automatically: how each ATS works, the official APIs and their terms, Chrome MV3 limits, captchas, human-in-the-loop patterns, and safety rails. File references are relative to `/home/dev/Desktop/Desktop/aie/aie/aie`.

Note: `COMPETITOR-AUTOAPPLYMAX.md` is named in CLAUDE.md but is **not in the repo**. A file search found no match. Only `COMPETITOR-SEO-2026-12.md` exists.

## Part A: What ApplyAlter's extension does today (fill, answers, steps, tracking, never Submit)

### Takeaway
ApplyAlter already has most of what a "submit-ready" pipeline needs. It fills forms in every frame, including shadow DOM and custom dropdowns. It answers questions from saved answers and from AI. It follows multi-step forms, detects Submit and the thank-you page, and marks the job Applied in the Tracker. What it lacks is the final click. The code says in several places that it never presses Submit or Next, and the product copy promises "You press Submit".

### Cited Findings (local code)
- **Manifest**: MV3, v3.12.4. Permissions are `activeTab, scripting, storage, tabs, sidePanel, webNavigation`, and host permissions are `https://*/*`. There is **no `debugger` permission**, so every event it sends is a script event with `isTrusted=false`. — `frontend/extension/manifest.json:2-19`
- **Contract of the form filler** (`applyForm(mode, payload)`, injected with `chrome.scripting.executeScript({allFrames:true})`):
  - Modes are `scan`, `fill`, `answer`, `check` and `focus`.
  - It runs "in every frame of the tab (Greenhouse forms often sit in an iframe…)".
  - It handles custom dropdowns on Workday, SuccessFactors and iCIMS.
  - The header comment says: **"Never submits, never presses Next, never answers personal questions (gender, caste, disability, birth date...)"**.
  - Inside an open dialog (LinkedIn / Indeed Easy Apply), only the dialog is read.
  - Source: `frontend/extension/panel.js:1211-1225`.
- **SENSITIVE regex (client)** skips these question topics: gender, race, veteran, disability, caste, category, religion, birth/DOB/age, marital status, pronouns, nationality, passport, Aadhaar, PAN, SSN, password, signature, "I certify/agree/declare/consent", terms, criminal record, medical. — `panel.js:1226`
- **Profile field RULES** map questions to profile fields: expected/current CTC (LPA), notice period, total experience, name, email, phone + country code, LinkedIn/GitHub/portfolio, current company and title, graduation month/year, college, degree, relocate, PIN code, address, state, city, country. A per-skill years question ("years of React") is kept apart from total experience. — `panel.js:1227-1256`
- **Shadow DOM**: forms that draw fields inside web components (SmartRecruiters, SuccessFactors) are walked through `el.shadowRoot`. — `panel.js:1274-1283`
- **Other form handling**:
  - Labels for Lever/Ashby come from the nearest ancestor that holds the field. — `panel.js:1297, 1314`
  - Custom dropdowns are opened and clicked. — `panel.js:1398`
  - Repeating work/education blocks ("Add another") are handled. — `panel.js:1419`
  - Workday numbered blocks (`workExperience-3--jobTitle`) are handled. — `panel.js:1915`
- **Setting values**: uses the native `value` setter, then dispatches `input`/`change`/`blur` (the React-safe pattern). — `panel.js:1540-1549`
- **Attaching the resume or cover letter**:
  - A `DataTransfer` with the PDF goes into `input.files`, followed by `input`/`change` events. — `panel.js:1708-1720`
  - Drop zones get synthetic `dragenter`/`dragover`/`drop` events. — `panel.js:1696-1706`
- **Apply button helper**: `applyButtonOnPage` clicks only the job's own "Apply / Easy Apply / Apply now / I'm interested" button, "(never a "Submit" button)". After that, "the user presses Next, we keep looking… attach the PDF. The user checks the form and submits." — `panel.js:6900-6906`
- **Naukri**: Naukri applies with the resume on the user's Naukri profile, so "Upload to my Naukri profile" opens `naukri.com/mnjuser/profile` and puts the PDF there. — `panel.js:6950-6971, 7056-7058`
- **Fill pass** (`fillPass`):
  1. Fills profile fields, the resume and the cover letter.
  2. Sends up to 80 other questions to `POST /api/jobs/{id}/apply/match` (saved answers, free).
  3. Puts the matches in frame by frame.
  4. Reports totals to `/applications/{appId}/filled`: fields, resume_attached, from_memory, by_ai, left_empty.
  - Source: `panel.js:8950-8994`
- **AI answers** (`answerWithAI`):
  - Takes batches of 8 open text/textarea questions and sends them to `POST /api/jobs/{id}/apply/ai-answers`.
  - AI-filled fields are outlined in purple.
  - The toast says: "Read and edit them before you submit." Questions the AI can't answer go to `left_to_you` ("These need facts only you know").
  - Source: `panel.js:9007-9028`
- **Backend: how AI answers are charged** (`routes_apply.py:268-332`):
  - Only `text`/`textarea` questions are sent, and never SENSITIVE ones.
  - The user needs a resume on file.
  - It charges `coins.spend("form_answer", units=len(qs))` up front.
  - It refunds the full charge if the AI fails or writes nothing.
  - `give_back` returns the rate for each question left to the user.
  - `settle_extra` charges the real token cost when it is above the per-answer price.
  - The AI gets the user's resume plus profile details: name, city, company, title, experience, degree, college, graduation year.
  - The rate is `form_answer: 1` spark per answer. — `backend/agent/coins.py:52`
- **Saved answers** (`apply.match`):
  - Matching is fuzzy on the question key (`similar` ≥ `MATCH_AT`), and an answer from the same company wins.
  - A select/radio question only gets an answer that is one of its options.
  - SENSITIVE questions are skipped.
  - Source: `backend/agent/apply.py:603-645`
  - Remembering is opt-in (`remember_on`). It skips SENSITIVE questions and identifiers. — `apply.py:538-572`
- **ATS detection by host** (`ats_of`): Workday, Greenhouse, Lever, Ashby, iCIMS, Taleo, SuccessFactors, SmartRecruiters, Recruitee, LinkedIn Easy Apply, Indeed, Naukri, Zoho Recruit, Keka, Darwinbox, Freshteam, with "Company careers page" as the fallback. — `apply.py:647-671`
  - The job-site regex in the panel also covers workable, bamboohr, jobvite, applytojob, rippling, `careers.`/`jobs.` hosts. — `panel.js:2878`
- **Multi-step forms**:
  - The in-page watcher's MutationObserver notices that new empty fields appeared (LinkedIn/Indeed Easy Apply, Workday) and tells the panel, which fills them. It stops after 30 minutes or once the application is sent. — `panel.js:2194-2200`
  - When the form goes to a new URL on the same site, `askFormStep` shows a SweetAlert: "The form moved to its next page — Fill this page too? Your job (…) and your answers stay as they are." The buttons are "Fill this page" / "Not now". — `panel.js:13236-13265`
  - It isn't asked if the step watcher filled the page in the last 15 s.
  - It isn't asked on a job board where the job id changed. Before that check, it filled job B with job A's answers. — `panel.js:13338-13347`
- **Submit detection and tracking**:
  - Clicks are captured: "Next/Continue/Review" collects answers, and "Submit/Apply/Send application" starts a 15-second poll for a thank-you text (`DONE` regex). — `panel.js:2154-2187`
  - Outcomes are `confirmed`, `unsure`, or `left` (the page was left). — `panel.js:2165-2191`
  - After a redirect, `pendingSubmit` (valid 3 min) plus `pageSaysApplied()` decide between `markSubmitted` and asking "Did your application go through?". — `panel.js:3901-3941, 2247-2251`
  - `markSubmitted` calls `POST /api/jobs/{id}/applications/{appId}/submitted`. That sets the job to `applied` with the note "Submitted with the ApplyAlter extension" and offers an undo. — `panel.js:9049-9070`, `routes_apply.py:184-199`
  - The user's typed answers are offered for saving. Values the user changed are offered for the Apply profile (`profileOffer`). — `panel.js:41-42, 9030-9036`
- **User-facing promises** in the UI copy: "Autofill the form — You check, you submit" (`panel.js:2967`), "Fill the form with autofill, you press Submit" (`panel.js:6106`), "Private · Uses only facts on your resume · You press Submit" (`panel.js:6164`), and "…then fill the form. You press Submit." (`panel.js:4489`). CLAUDE.md says the guide pages' product claims must match "what panel.js does today (never presses Submit)".

### Inferences
- The step from "fill" to "submit" is narrow in code: one click on the final Submit button, plus a gate before it. The confirmation detection (`DONE`, `pendingSubmit`, `markSubmitted`) and the audit data (`applications` row, `filled` counts, saved answers) already exist.
- Every user-facing claim ("never presses Submit", "You press Submit") and the guide pages would have to change in the same release. CLAUDE.md also says to keep `lib/compare.ts` and the guides in step.
- SENSITIVE questions, declarations ("I certify…") and terms checkboxes are the exact things that must stay with the human. The current regex is a ready-made list of "never auto-answer" topics.

### Gaps
- I did not run the extension. Behaviour on real Workday, iCIMS and Taleo tenants is taken from code comments only.
- `COMPETITOR-AUTOAPPLYMAX.md` is missing from the repo, so its findings could not be used.

## Part B1: How hard each ATS is to automate, and which have official apply APIs

### Takeaway
Greenhouse, Lever, Ashby and SmartRecruiters all have official "submit application" APIs. All four are **employer-keyed**: a secret API key, or a key with candidate-write permission that the employer gives. They are built for the employer's own career site or for partners, not for a candidate-side tool. For ApplyAlter, an auto-submit is therefore a **browser action in the user's own logged-in tab**. Workday is the hardest flow, with a separate candidate account per employer. LinkedIn's User Agreement bans bots and automated browser plugins.

### Cited Findings
- **Greenhouse Job Board API**:
  - The endpoint is `POST https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs/{id}`. It "requires HTTP Basic Auth over SSL/TLS… the Basic Auth username is your API key." — [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html)
  - The key is secret. Posting from the client side "would reveal your secret key to anybody that views source." — [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html)
  - Required fields are first_name, last_name and email. Greenhouse "does not reject applications missing required custom fields". Files can be pdf/doc/docx/txt/rtf as multipart, base64, URL or plaintext. — [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html)
- **Lever Postings API**:
  - Applying is `POST /v0/postings/SITE/POSTING-ID?key=APIKEY`. The key is generated by a Super Admin of the employer's account. — [lever/postings-api](https://github.com/lever/postings-api)
  - The limit is 2 application POSTs per second, and a 429 that isn't retried means applications are lost.
  - It does not support cross-origin requests from outside the company's own domains.
  - Lever recommends sending candidates to its hosted form.
  - There are optional `consent.marketing`/`consent.store` fields (from Sep 2024).
  - Source for all three points above: [lever/postings-api](https://github.com/lever/postings-api)
- **Ashby**:
  - `applicationForm.submit` is the endpoint "if you're submitting an application as a job board". It needs the `candidatesWrite` permission on an employer API key and uses multipart/form-data. — [Ashby applicationForm.submit](https://developers.ashbyhq.com/reference/applicationformsubmit); [Ashby custom careers page](https://developers.ashbyhq.com/docs/creating-a-custom-careers-page)
  - The access-model summary came from a search snippet. I did not fetch the full Ashby page.
- **SmartRecruiters Application API**:
  - It is for "customers and partners" and works through OAuth scope `candidate_applications_manage`. There are endpoints for a job's screening questions and privacy policy (`GET /postings/:uuid/configuration`), to submit (`POST /postings/:uuid/candidates`) and to check status. — [SmartRecruiters Application API](https://developers.smartrecruiters.com/docs/application-api)
  - Diversity questions must come last, and privacy-policy consent must be shown and recorded. — [SmartRecruiters Application API](https://developers.smartrecruiters.com/docs/application-api)
- **Indeed Apply**:
  - It is a partner integration for employers, ATSs and agencies, which *receive* applications by POST. The page describes no candidate-side or third-party submit API. — [Indeed Apply docs](https://docs.indeed.com/indeed-apply/)
- **Workday**:
  - Workday's blog says candidates "shouldn't have to create another account, remember another password, upload the same resume, retype the same work history". Its fix, Candidate Profile, is "expected to be available in early 2027". — [Workday blog](https://blog.workday.com/en-us/workday-candidate-profile.html)
  - The account per employer tenant comes from vendor or third-party sources. — [Simplify: why candidates hate Workday](https://simplify.jobs/blog/why-candidates-hate-workday); [JobWizard](https://jobwizard.ai/blog/why-workday-creates-a-new-account-for-every-company)
- **Naukri**:
  - A recruiter questionnaire can be shown that "must" be filled for the application to succeed. — [Naukri FAQ](https://www.naukri.com/faq/job-seeker-apply)
  - "Apply on Company Website" jobs can't be applied for with the Naukri profile. — [Naukri FAQ](https://www.naukri.com/faq/job-seeker-apply)
  - Recruiters can make questions mandatory: notice period, years in a skill, relocation, night shifts. Naukri's suggested questionnaire covers experience, key skills, designation, CTC, location, education and notice period. — [Naukri recruiter: custom questions](https://recruiterzone.naukri.com/custom-questions-with-job-posting); [auto questionnaire](https://recruiterzone.naukri.com/?p=5721)
  - Naukri sells its own auto-apply agent, **Naukri Neo** (in Naukri360 Pro), which "runs continuously in the background… applying". This is Naukri's own marketing, seen through a search snippet. Fetching the page gave 403. — [Naukri Neo](https://www.naukri.com/naukri360/neo-auto-apply-job-agent)
- **LinkedIn**:
  - User Agreement 8.2 forbids "software, devices, scripts, robots… (such as browser plugins and add-ons…)" to scrape, and forbids "bots or other unauthorized automated methods to access the Services". It does not name job applications specifically. — [LinkedIn User Agreement](https://www.linkedin.com/legal/user-agreement)
- **Other India-focused auto-appliers** (from their store listings, via search snippets):
  - myjobb says it auto-applies at 6 AM IST on Naukri, Workday, Greenhouse, Ashby, Hirist, Instahyre, IIMJobs and Foundit. — [myjobb Chrome listing](https://chromewebstore.google.com/detail/myjobb-ai-auto-apply-to-j/aeoggmbongnapneiobbkonlicmfagpfg)
  - SmartApplAI auto-applies on LinkedIn, Naukri, Indeed and Foundit. — [SmartApplAI](https://chromewebstore.google.com/detail/smartapplai-auto-apply-jo/bmobpdmhnagmiifameomabplgjpliokf)

### Inferences
- An employer-keyed API is not usable by ApplyAlter unless the employer partners with it. Auto-submit must be done in the user's own browser session, where the user is logged in and creates their own accounts.
- Suggested risk order, from safest and simplest to hardest:
  1. Greenhouse, Lever, Ashby hosted forms: one page, no login.
  2. SmartRecruiters.
  3. Naukri questionnaire.
  4. iCIMS, SuccessFactors, Taleo: login, multi-page.
  5. Workday: an account per tenant, multi-step, resume parsing that must be corrected.
  6. LinkedIn Easy Apply: the user agreement bans bots/automation, so this is the highest account risk for users.
- Naukri now competes directly with its own Neo agent. Third-party auto-apply on Naukri carries an unverified ToS risk. CLAUDE.md also says not to state any Naukri rule, because Naukri's terms couldn't be read.

### Gaps
- I could not read the third-party clauses in Naukri's terms, Workday's candidate-site terms, iCIMS or Taleo apply-API docs, or Ashby's terms about third parties. All need a manual read.
- I found no official SuccessFactors or Taleo candidate-side apply API documentation.

## Part B2: What Chrome MV3 allows an extension that presses Submit, and captchas

### Takeaway
An MV3 extension can fill fields and click Submit from a content script. Those events are `isTrusted=false`, which some sites check. Getting trusted input needs `chrome.debugger`, which shows a warning bar in every window and adds a scary permission. Captchas (reCAPTCHA, hCaptcha, Turnstile) exist to tell people from bots. Solving them automatically means getting around a site's protection, so the design should **stop and hand over to the user**.

### Cited Findings
- Content scripts run in an isolated world, "a private execution environment that isn't accessible to the page". `all_frames` / `allFrames` injects into subframes. `match_about_blank` / `match_origin_as_fallback` cover about:blank, blob: and data: frames. A MAIN-world script runs under the page's CSP. — [Chrome: content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
- `isTrusted` is false for events "dispatched via EventTarget.dispatchEvent()", and `HTMLElement.click()` also gives `isTrusted=false`. — [MDN isTrusted](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted)
- `chrome.debugger` (the Chrome DevTools Protocol, which can send real input):
  - "Chrome displays a warning bar in every browser window in the current profile". It can be dismissed only by Cancel, which ends the session.
  - Not all CDP domains are available.
  - Enterprise `runtime_blocked_hosts` blocks it.
  - Source: [Chrome: debugger API](https://developer.chrome.com/docs/extensions/reference/api/debugger)
- Chrome Web Store policy:
  - "Don't misrepresent the functionality"; "The outcome of any user interaction should match the reasonable expectations that were set with the user". — [Chrome Web Store policies](https://developer.chrome.com/docs/webstore/program-policies/policies)
  - "We don't allow extensions that send messages on behalf of the user without giving the user the ability to confirm the content". — [Chrome Web Store policies](https://developer.chrome.com/docs/webstore/program-policies/policies)
  - "Do not facilitate unauthorized access… circumventing paywalls or login restrictions". — [Chrome Web Store policies](https://developer.chrome.com/docs/webstore/program-policies/policies)
  - Remote code is allowed only through a documented API. — [Chrome Web Store policies](https://developer.chrome.com/docs/webstore/program-policies/policies)
- Cloudflare Turnstile runs "non-interactive JavaScript challenges" including proof-of-work, probing web APIs, and "detecting browser-quirks and human behavior" to "distinguish human visitors from automated traffic". — [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/)
- Anthropic's computer-use docs say to ask a human to confirm tasks "requiring affirmative consent, such as accepting cookies, completing financial transactions, or agreeing to terms of service". — [Claude computer use tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)
- Repo fact: the code already handles shadow DOM, iframes (`allFrames`), and file inputs through `DataTransfer` (see Part A).

### Inferences
- The "message on behalf of the user… ability to confirm the content" store rule fits a job application closely. A per-application review screen, or an explicit pre-approval of exact content, keeps ApplyAlter inside policy. "Submit without review" (the Simplify Autopilot model) is riskier under that rule.
- Recommendations:
  - Stay on content-script `.click()` / `requestSubmit()` and avoid `chrome.debugger`. The warning bar would scare users, and the new permission triggers re-consent and possibly a slower store review.
  - Accept that some forms will reject untrusted clicks. Show "press Submit yourself" there, which is today's flow.
  - On any captcha iframe or widget (`recaptcha`, `hcaptcha`, `challenges.cloudflare.com`), a login wall, or an account-creation page, stop. Do not solve or bypass it.
- A new "Submit" permission is not needed. `scripting` plus host access already allow it, so the safety gate must live in code and UI, not in the manifest.

### Gaps
- I did not fetch reCAPTCHA's or hCaptcha's terms about automated solving.
- I could not confirm which ATSs check `isTrusted` on Submit. This must be tested per ATS.

## Part B3: Human-in-the-loop patterns from AI agents and competitors

### Takeaway
The leading agents ask for confirmation before any consequential or irreversible step and let the user take over at any time. Simplify splits the market in two. Copilot is free: it fills, and the human submits. Autopilot is paid: it submits without a review step, only on supported ATSs, one credit per application. It keeps an exact record of what was sent, uses facts only from the resume and profile, and charges nothing for a failed submit.

### Cited Findings
- ChatGPT agent:
  - "requests permission before taking actions of consequence"; "Certain critical tasks… require your active oversight" (Watch Mode). — [OpenAI: ChatGPT agent](https://openai.com/index/introducing-chatgpt-agent/)
  - "You can interrupt and take control of the browser whenever needed". — [OpenAI: ChatGPT agent](https://openai.com/index/introducing-chatgpt-agent/)
  - "explicit user confirmation before consequential actions further reduces the risk of harm" from prompt injection. — [OpenAI: ChatGPT agent](https://openai.com/index/introducing-chatgpt-agent/)
- Claude computer use:
  - "make that check before each block runs, because a batch can complete a multistep action within one turn". — [Claude computer use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)
  - Instructions on webpages "might override your instructions". — [Claude computer use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)
  - "Inform end users of relevant risks and obtain their consent". — [Claude computer use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)
- Simplify Autopilot:
  - "It submits an application only after you select the job". "Autopilot only works with what's already on your resume and in your profile" and "never adds skills, roles, or accomplishments you don't have". — [Simplify Autopilot](https://simplify.jobs/md/ai-auto-apply)
  - Application History "keeps the exact resume, cover letter, and answers that were sent"; a failed submit means "no credit is used"; "Some application systems aren't supported yet." — [Simplify Autopilot](https://simplify.jobs/md/ai-auto-apply)
  - Its help page says Autopilot can "submit supported applications without a review step". — [Simplify help](https://help.simplify.jobs/en/articles/8045427-how-does-simplify-autofill-work)
- The Autopilot weekly cap is reported differently: 100 a week in Simplify's own blog, 20 a week per LoopCV. The price is reported as $39.99/month by Scoutify and Careery. These come from search snippets and conflict. — [Simplify: why we built Autopilot](https://simplify.jobs/blog/why-we-built-autopilot); [LoopCV review](https://blog.loopcv.pro/simplify-review/); [Scoutify vs Simplify](https://scoutify.com/blog/scoutify-vs-simplify/)
- An agent skill for Naukri ("Naukri Job Auto-Apply", Agensi) "stages applications with human-in-the-loop approval". From a search snippet. — [Agensi skill](https://www.agensi.io/skills/naukri-job-auto-apply)

### Inferences (proposed design for ApplyAlter, grounded in Part A plus the sources above)
- **Approval modes**:
  - (1) **Review each**: fill, show a review sheet, user taps "Submit for me". This is the minimum change from today and fits the store rule.
  - (2) **Approve a batch**: a queue of N jobs (for example the Daily list). Each card shows the fit %, the resume version and every answer, with low-confidence ones flagged. One "Approve these 10" approves *these exact contents*, and the extension submits them one by one in the user's tab.
  - Do not offer a mode with no review. That is the main thing that separates ApplyAlter from Simplify Autopilot and myjobb.
- **Confidence flags**: each answer gets a source: profile, saved answer (with similarity score), AI from resume, or **unknown**. Any unknown required field, SENSITIVE question, declaration or consent box blocks auto-submit and sends the application to "needs you". The existing `left_to_you` and `SENSITIVE` mechanics support this directly.
- **Never invent facts**: keep the AI-answer prompt limited to resume and profile (it already is). Never auto-answer yes/no eligibility questions such as visa, notice period or relocation unless the profile has the value.
- **Stop conditions**: captcha, login or account creation, an unrecognised Submit button, a page with unfilled required fields, or no confirmation text after Submit, which gives "unsure" and asks the user. That last check already exists as `pendingSubmit` → "Did your application go through?".
- **Charging**: copy Simplify's "no credit if the submit fails". Charge a submit fee in sparks only on a `confirmed` result, or refund on `unsure` or `left`, using the existing `coins.spend`/`refund`/`give_back`.

### Gaps
- I did not fetch OpenAI Operator's own docs or Simplify's Autopilot help article in full. Quotes are from the ChatGPT agent launch post and Simplify's public markdown page.
- I found no published accuracy or error rates for any auto-apply product.

## Part B4: Safety rails worth copying

### Takeaway
The rails that matter, as cited by vendors and built from ApplyAlter's own pieces:
- daily and per-company caps
- duplicate detection
- a fit threshold
- answers only from the profile
- consent screens left to the human
- an exact record of what was sent
- confirmation detection
- rate limits that respect each ATS (Lever: 2 POST/s)

### Cited Findings
- Lever: more than 2 application POSTs per second returns 429, and the limit "may also be changed without warning". It also advises "spam mitigations such as captchas and session or IP based rate limits" on custom forms. Employers expect and police volume. — [lever/postings-api](https://github.com/lever/postings-api)
- Naukri tells recruiters that more than 5 questions "can create friction", so questionnaires are usually short. — [Naukri recruiter questionnaire](https://recruiterzone.naukri.com/?p=5721)
- SmartRecruiters requires diversity questions last and recorded privacy consent. Consent is a candidate decision. — [SmartRecruiters Application API](https://developers.smartrecruiters.com/docs/application-api)
- Simplify keeps the exact resume, cover letter and answers sent, and charges no credit on failure. — [Simplify Autopilot](https://simplify.jobs/md/ai-auto-apply)
- myjobb gates auto-apply on a fit score ("scores how well it actually fits, and auto-applies to the strong matches"). From a search snippet. — [myjobb listing](https://chromewebstore.google.com/detail/myjobb-ai-auto-apply-to-j/aeoggmbongnapneiobbkonlicmfagpfg)
- Chrome store: outcomes must "match the reasonable expectations that were set with the user". — [Chrome Web Store policies](https://developer.chrome.com/docs/webstore/program-policies/policies)

### Inferences (concrete rails for ApplyAlter)
- **Caps** (admin settings in `platform_settings`, user-adjustable lower):
  - per day, for example 15-25
  - per company, for example 1 per 30 days, and never 2 roles at the same company in one day without asking
  - a per-ATS pace, for example ≥ 30-60 s between submits on the same host
- **Duplicate check**: check the `applications` table and job status (`applied` or later in the Tracker) and the job key (`lookupUrl` / `boardJobKey`) before any submit. Also warn when the same title and company were applied to through another source.
- **Fit threshold**: only jobs at or above the scorer's 65 "good" band are eligible for batch approval. Lower-scoring ones need individual review. CLAUDE.md fixes the bands at 85/65/40.
- **Honest answers**: answers come only from the Apply profile, saved answers and the resume. The SENSITIVE list, declarations, terms, consent and EEO questions are never filled by AI or auto-checked.
- **Audit record**: per application, store the final field/value list, the resume and cover-letter file (already stored as `applications` snapshot + `/file`), the page URL, a timestamp, the confirmation text matched, and optionally a screenshot of the thank-you page via `chrome.tabs.captureVisibleTab`. That function needs no new permission beyond activeTab, but this is an inference and has not been checked.
- **Confirmation detection**: reuse `DONE` + `pageSaysApplied`. Only `confirmed` marks the job Applied automatically. `unsure` asks the user.
- **Kill switch**: an admin setting to turn auto-submit off globally or per ATS host. Also stop automatically after 2 failures in a row on the same host.

### Gaps
- I found no public figures on per-day application caps used by employers or job boards to flag spam, or on account bans for auto-apply users on Naukri or LinkedIn.
