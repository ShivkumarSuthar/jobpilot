# Apply Ready: development plan

**Status (2026-12-25):** hissa 0 se 6 ka code ban gaya aur nakli LinkedIn, form, AI aur Gmail par chala. Asli LinkedIn login, asli forms, asli AI aur Gmail par test owner ke saath baaki. Hissa 7 baaki. Chalane ka tareeka: [apply-ready/README.md](apply-ready/README.md). Kya banana hai aur kyun: [APPLY-READY-PLAN.md](APPLY-READY-PLAN.md).
Ye file batati hai **kaise** banega: folder, data, API, order, hisse aur test.

## 1. Bade faisle

1. **Current app ki koi file nahi badlegi.** Sab naya code `apply-ready/` folder me. Jodna alag, aakhri hissa hai.
2. **AI ka kaam dobara nahi likhenge.** Score, resume, cover letter, email aur sparks current app ki APIs se honge.
3. **Mehnat wali job current `jobs` table me ek row banegi.** Resume, mail, form aur Tracker sab `job_id` se chalte hain.
   Isse Tracker apne aap kaam karta hai aur data do jagah nahi rehta. Sirf dekhi hui jobs wahan nahi jayengi.
4. **Queue extension chalayega,** ek waqt me ek job. Status server par save hoga. Panel band ho to nayi job shuru nahi
   hogi, khulne par wahin se chalegi. (Server ko user ka login save karke rakhna na pade, isliye.)
5. **Scroll, job kholna, Easy Apply, Next, Submit aur pehla mail: hamesha user ke click se.**

## 2. Folder

```
apply-ready/
  api/         FastAPI service (port 8100): routes, order ka logic, follow-up worker, apni tables, tests
  web/         Next.js pages (port 3100): setup, Start, list, report
  extension/   test extension: panel, bridge, LinkedIn padhna, form bharna
  README.md    chalane ka tareeka
```

- `api` current `backend/agent` ko library ki tarah **sirf import** karegi: `deps`, `db`, `skills`, `dedupe`, `trust`,
  `prefilter`, `mail_send`, `followup`, `notify`.
- Local par login cookie `localhost` ke sab ports par chalti hai, isliye alag login nahi chahiye.
- Form bharne ka code (`applyForm`, `extractFromPage`, `injectResumePdfToPage`) current `panel.js` se **build ke waqt**
  nikala jayega. Haath se copy nahi, warna do versions ho jayenge.

## 3. Kaun kisse baat karega

```
web  --Start (session id)-->  bridge  -->  extension  -->  LinkedIn / company site
web, extension  -->  apply-ready api   (roles, list, order, status, proof, report)
web, extension  -->  current app api   (login, score, resume, cover letter, mail, sparks)
apply-ready api -->  wahi Postgres     (apni ar_ tables; jobs me row sirf mehnat wali job ki)
```

**Bridge** sirf ApplyAlter ki site par chalega aur do message samjhega: `ping` (installed? version?) aur `start(session_id)`.

## 4. Apni tables

Sab me `user_id`, aur account delete hone par sab delete (`ON DELETE CASCADE`).

| Table | Kya |
|---|---|
| `ar_prefs` | mode, cover letter, din ka target, date filter, city, experience |
| `ar_roles` | role, alag naam (aliases), order, on/off |
| `ar_skills` | skill, strong / theek / weak, resume se aaya ya user ne badla |
| `ar_sessions` | portal, current role, max sparks, chal raha / ruka / khatam |
| `ar_items` | kholi hui job: URL, company site URL, title, company, city, roles, group, wajah, step, `job_id` |
| `ar_role_days` | har role ki din me ek line: dekhi, kaam ki, apply, baaki |
| `ar_proofs` | bheje gaye jawab + source, kaunsa resume, time, confirmation |
| `ar_followups` | kaunsa mail, kab due, poocha ya nahi, status |

Sirf list me dikhi jobs aur "dekhi hui" ki yaad: extension ke browser storage me (90 din).

**Dhyan:** current `POST /api/jobs/manual` har job ko admin ke paas "sabko dikhane" ke liye bhi bhejta hai. LinkedIn ki
jobs ke saath ye nahi chahiye, isliye row `db.insert_job` se banegi, us API se nahi.

## 5. Apply Ready ki API

| API | Kaam |
|---|---|
| `GET/PUT /api/ar/setup` | roles, skills, mode |
| `POST /api/ar/setup/suggest` | resume se skills aur roles ka suggestion (AI nahi, free) |
| `POST /api/ar/sessions`, `PATCH /api/ar/sessions/{id}` | Start, pause, agla role, khatam |
| `POST /api/ar/check` | list ki chhoti details -> duplicate, pehle apply kiya, pehla order. **Save kuch nahi** |
| `POST /api/ar/items` | user ne job kholi -> fake check, group, wajah, changes |
| `POST /api/ar/items/{id}/work` | mehnat shuru -> `jobs` me row, `job_id` wapas |
| `PATCH /api/ar/items/{id}` | step: skip, taiyar, fail, applied |
| `POST /api/ar/items/{id}/proof` | kya bheja gaya |
| `POST /api/ar/items/{id}/followup` | Auto / Pehle poochho / Nahi |
| `GET /api/ar/report` | aaj ka hisaab, reply rate, skill gap |

**Current app se (jaise hai waise):** `/api/jobs/{id}/score`, `/resume`, `/resume/similar`, `/resume/reuse`,
`/cover-letter`, `/email`, `/people`, `/people/email`, `/email/send`, `/followup/send`, `/apply/fill`, `/apply/match`,
`/apply/ai-answers`, `/applications/{id}/submitted`, `/replied`, aur `/api/auth/me`.

## 6. Order ka logic (AI nahi, free)

1. **Hatao:** scam (`trust.text_flags`), band job, duplicate (`dedupe` ke title/company/city niyam), pehle apply ki hui.
2. **Job ki skills nikalo:** `skills.extract`. "Good to have / preferred" wali line ki skill must-have nahi maani jayegi.
3. **Group:**
   - title wali skill Weak/missing, ya job ka 60% se kam cover, ya experience 1 saal se zyada kam, ya sirf India ke bahar
     walon ke liye -> **Bada gap**
   - baaki sab theek, par koi core skill Weak/missing ya resume me nahi likhi -> **Chhote changes** (utni ginti = changes)
   - 85%+ cover aur kuch badalna nahi -> **Ready**
   - skills hi na mile -> "Check yourself", Chhote changes ke neeche
   - Wazan: title 3, language/framework/database 2, side skill 1, Git/Jira/Agile 0.5. "React or Angular" me ek kaafi.
     (Pehla niyam "ek bhi must-have missing = Bada gap" bahut sakht tha: har post me 10-15 skills hoti hain.)
4. **Sort:** group -> ghost ka shak neeche -> doosre sheher ki neeche -> kam changes -> nayi pehle -> zyada match.
5. Har job par wajah, jaise "React, Next match. Node weak."

List me description nahi hota, isliye wahan sirf title, city aur level se kachcha order. Pakka order job khulne par.

## 7. Resume baar-baar na banana pade

Role group ki **pehli** job par poora tailored resume (3 sparks). Agli milti-julti job par current app ka
`/resume/similar` + `/resume/reuse` usi ko thoda badalta hai (**1 spark**). User pehle resume ko achhe se check kare.

Max kharcha (default rates, form ke AI jawab alag): pehli job 1+3+2 = 6, milti-julti job 1+1+2 = 4.
Start par live rates se dikhega, aur session ki limit aate hi nayi job shuru nahi hogi.

## 8. Hisse

Har hissa tab poora hai jab uska "Kaam poora" sach ho. Uske baad owner test karega, tab agla.

### Hissa 0: Neev aur jokhim ki jaanch (bana; asli LinkedIn page par jaanch baaki)
**Nateeja:** Chrome 156 me website ke click se panel khulta hai. List reader abhi sirf haath se bane page par test hua hai.
- Folder, `api` + `web` + extension ka khali dhaancha, apni tables, apna test database.
- Website ke click se side panel khulta hai ya nahi. Na khule to "icon dabao" wala tareeka.
- `panel.js` se form ka code build me nikalna.
- LinkedIn list padhna, owner ke save kiye hue page (HTML file) par. Asli LinkedIn abhi nahi.

**Kaam poora:** website "Extension connected" dikhaye, aur saved page se jobs sahi padhi jayein.

### Hissa 1: Dimaag (bana; owner ka 30 jobs wala test baaki)
- Setup page: roles + alag naam, Strong / Theek / Weak, mode.
- Order, duplicate, fake, latest ka logic aur uske tests.
- Sample jobs ka page, jahan order aur wajah dikhe.

**Kaam poora:** owner 30 sample jobs dekhe aur order se sehmat ho.

### Hissa 2: Start aur LinkedIn list (bana; asli test baaki)
**Pehle owner LinkedIn ka risk manzoor kare.**
- Start, session, role badalna, pause/resume.
- Screen par load hui jobs padhna, panel me list, kholi job ka pakka group.
- Company site ka link: job ke Apply button se. Na mile to current app ki company boards me title + company se dhoondhna.
- "Dekhi / kaam ki / baaki" ginti.

**Kaam poora:** 3 roles ka poora chakkar ho, ek job do baar na aaye, browser band karke wahin se chale.

### Hissa 3: Taiyari (bana; asli test baaki)
- Manual aur Auto, queue, Bada gap par poochna.
- Score -> resume (ya reuse) -> cover letter.
- Sparks ka max, live kharcha, fail par "Try again". Fail hua kaam sparks na kaate, iska test.

**Kaam poora:** 5 jobs Auto me taiyar hon, beech me panel band karne par koi kaam ya spark na khoye.

### Hissa 4: Apply aur saboot (bana; asli test baaki)
- Easy Apply aur company site par form bharna, resume lagana.
- Har jawab ka source: **Profile / Saved / AI / Aapko bharna hai**.
- Submit ke baad saboot: jawab, resume, time, confirmation. Pakka na ho to "Application gayi?" poochna.
- Tracker me Applied. Gender, caste jaise jawab kabhi save nahi.
- Report aur "aaj ka sab ho gaya".

**Kaam poora:** LinkedIn, Greenhouse aur ek Indian ATS (Keka, Darwinbox ya Zoho Recruit) par ek-ek asli application.

### Hissa 5: Recruiter mail aur follow-up (bana; asli test baaki)
- Sahi insaan dhoondhna, verified email, AI mail, user ka Send. Email na mile to LinkedIn note.
- Follow-up: Auto / Pehle poochho / Nahi. 7 din baad, max 2, kaam ke din 9-18 baje.
- Auto: 1 din pehle bell + email "Kal follow-up jayega. Jawab aa gaya?" Jawab aa gaya to band.
- **Warning na ja paye to follow-up bhi nahi jayega.** Ek follow-up do baar kabhi nahi jaye.

**Kaam poora:** test Gmail par mail, warning, rokna aur follow-up, chaaron sahi chalein.

### Hissa 6: Seekhna (bana; asli test baaki)
- Kis role aur kis tarah ki job se reply aaye.
- Skill gap: "Node 20 me se 14 jobs me maanga gaya".
- Kal ke order ka suggestion. User haan kare tabhi badle.
- Interview taiyari ka link, jab current app me wo chalu ho.

**Kaam poora:** report ke number haath se gine data se milein.

### Hissa 7: Asli users par test, phir jodna
- 20-30 users, 4 hafte: aadhi applications purane tareeke se, aadhi Apply Ready se.
- Achha rahe to current app aur extension me jodna. **Tabhi purani files badlengi, owner ki manzoori se** (section 11).

## 9. Kya kis par ruka hai

```
0 -> 1 -> 2 -> 3 -> 4 -> 6 -> 7
               3 -> 5 ------> 7
```

**Pehla kaam ka version = hissa 0 se 4.** Google verification me waqt lag sakta hai, isliye uska form hissa 1 ke saath
hi bharna chahiye. Tab tak mail sirf 100 test users ke liye chalega.

## 10. Test

- **Order:** har niyam ka unit test. MERN user jiska Node weak hai, wahi main example.
- **Current app se rishta:** jin functions aur APIs par hum tike hain unka test, taaki wahan kuch badle to turant pata chale.
- **LinkedIn padhna:** saved HTML pages par. Page na padha jaye to saaf message aaye, galat data nahi.
- **Paise:** limit, fail, do baar click, beech me band karna.
- **Follow-up:** do worker ek saath, warning fail, reply aa chuka.
- **Suraksha:** ek user doosre ka session ya job na dekh paye.
- Alag test database. Current app ke tests bhi chalein, taaki pakka ho ki kuch nahi badla.

## 11. Jodte waqt kya badlega (abhi nahi)

- Backend me router, Vercel aur Caddy ka raasta agar zaroorat ho, menu me link, admin me on/off (default OFF).
- Extension me naya view, naya version, Chrome Web Store ka review.
- Data export me nayi tables, `CLAUDE.md`, CI.
- **Likhi hui baatein:** `/linkedin-easy-apply-autofill` page kehta hai ki jo job user ne kholi nahi uspar kuch nahi hota.
  List padhna shuru hua to wo sach nahi rahega. Ye page, privacy page aur Store ka text **usi din** badalna hoga.

## 12. Risk

| Risk | Bachav |
|---|---|
| LinkedIn account par rok | Khud koi click/scroll nahi, sirf load hui jobs, pehle saaf batana. Risk zero nahi |
| LinkedIn ka design badle | Saved pages par test, turant band karne ka switch, haath se job kholna phir bhi chale |
| Zyada click lagen, log chhod dein | Hissa 2 aur 4 me click aur time ginna. Lakshya: 15 minute me pehli 5 sahi jobs |
| Reply ke baad follow-up chala jaye | 1 din pehle warning, max 2 |
| User spam bheje | Pehla mail haath se, din ki 25 ki limit, sirf verified email |
| Current app badalne se ye toote | Rishta wale tests |

## 13. Safalta kaise napenge

1. Start ke baad pehli 5 sahi jobs tak ka time.
2. Kitni taiyar applications sach me submit hui.
3. Reply rate: Apply Ready vs purana tareeka.
4. Agle hafte kitne log wapas aaye.
5. Ek reply par kitne sparks lage.

"2x shortlist" abhi andaza hai. Apna data aane se pehle kahin public nahi likhna.

## 14. Shuru karne se pehle owner ke faisle

| Faisla | Rai | Kab tak |
|---|---|---|
| Mehnat wali job ki row current `jobs` table me? | Haan | Hissa 0 |
| Din ka target | 10 jobs | Hissa 1 |
| Default mode | Auto taiyari, Bada gap par poochna | Hissa 1 |
| LinkedIn ka risk | Owner ne 2026-12-25 ko aage badhne ko kaha. Pehle sirf owner ke account par | Hissa 2 |
| Google verification ka form | Jaldi bharna | Hissa 1 ke saath |
| Follow-up default | Pehle poochho | Hissa 5 |
