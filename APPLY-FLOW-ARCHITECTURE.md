# Sign-up se Submit tak: poora workflow aur architecture

**Status (2026-12-26):** sirf plan, is file ke liye koi code nahi badla. **Portal:** abhi sirf LinkedIn.

**Purane plan se rishta:** [APPLY-READY-PLAN.md](APPLY-READY-PLAN.md) aur [APPLY-READY-DEV-PLAN.md](APPLY-READY-DEV-PLAN.md)
isi feature ke hain. Jahan farq ho, **ye file sahi maani jayegi**. Order ke niyam, group aur follow-up ki detail wahin hai.

**Ek line me:** user sign up kare, Start dabaye, aur ek-ek karke apni sabse achhi jobs par apply karta jaye. Resume, cover
letter, recruiter mail, LinkedIn note aur form hum taiyar karein. User har job me sirf **dekhe, manzoor kare aur Submit dabaye**.

---

## 1. Pehle ye 4 faisle chahiye

Aapki 4 baatein waisi ki waisi nahi ban sakti, ya unme bada risk hai. Har ek ka sabse kareebi raasta neeche hai, aur
baaki poora plan isi raaste par likha hai.

| # | Aapne kaha | Dikkat | Plan me kya hai |
|---|---|---|---|
| **D1** | LinkedIn se saari jobs automatic fetch ho aur ek-ek khulti jaye | LinkedIn aise extension mana karta hai jo data copy karein ya activity automate karein. User ka **account restrict ya band** ho sakta hai [1][2] | Search hum kholte hain, **scroll user karta hai**, jo load hua wo hum padhte hain. Job "Next job" ke click par khulti hai. Risk kam hota hai, **zero nahi** |
| **D2** | LinkedIn par recruiter ko note apne aap jaye | Automated message mana hai [2]. Bina Premium ke mahine me **sirf 3 personal note**, 200 akshar tak [3] | Note taiyar, ek click me copy + profile khule, Send user dabaye. Premium na ho to 3 note sabse achhi jobs ke liye |
| **D3** | Mail user ke account se apne aap jaye | Chrome Store: user message **aur kise ja raha hai** confirm kare, tabhi extension bhej sakta hai [4] | Ek "Approve" button. Uske baad mail **apne aap** jati hai, alag Send nahi |
| **D4** | Sign up karte hi process apne aap shuru | Chrome side panel **sirf user ke click par** khulne deta hai [5] | Sign-up ke turant baad Start screen. **Ek click**, phir sab chalta hai |

**Meri rai:** chaaron aise hi manzoor karein. Agar D1 me phir bhi auto-scroll chahiye, to wo sirf "List padhna" wale hisse
(section 6) ko badlega, par main iski salah nahi deta: nuksan user ke LinkedIn account ka hoga, aur wahi uska job dhoondhne ka zariya hai.

### "100% accuracy" ka sach

| 100% pakka kar sakte hain (code ke niyam) | 100% ka vaada nahi kar sakte |
|---|---|
| Submit kabhi khud nahi dabega | LinkedIn ki har job mil gayi |
| Bina Approve ke koi mail nahi jayegi | Recruiter ka email hamesha milega |
| Ek job ki pehli mail do baar nahi jayegi | Har fake job pakdi jayegi |
| Ek kaam ke sparks do baar nahi katenge | Har company ka form poora bharega |
| Personal sawal (gender, caste...) hum nahi bharenge | LinkedIn apna page nahi badlega |

Daayen wali har cheez ke liye section 9 me likha hai ki fail hone par kya hoga.

---

## 2. Poora flow ek nazar me

```mermaid
flowchart TD
    A[Sign up + email OTP] --> B[Onboarding: resume, roles, city, experience]
    B --> C{Computer par Chrome?}
    C -- Nahi --> C1[Link email karo, tab tak Dashboard]
    C -- Haan --> D{Extension laga hai?}
    D -- Nahi --> D1[Add to Chrome] --> E
    D -- Haan --> E[Start screen: Gmail, LinkedIn note, sparks limit]
    E -- Start click --> F[LinkedIn search + side panel khula]
    F --> G[User scroll kare, list best-first banti jaye]
    G --> H[Job khuli: poora text, fake check, score]
    H --> I{Score 70+?}
    I -- Nahi --> I1[Wajah dikhao: Skip ya Phir bhi karo]
    I1 -- Skip --> N
    I1 -- Phir bhi --> J
    I -- Haan --> J[Resume, cover letter, recruiter, mail, note taiyar]
    J --> K[Review: ek screen, ek Approve]
    K --> L[Form bharo, Submit par ruko]
    L -- User Submit dabaye --> M[Saboot save, mail bhejo, note ka card, Tracker me Applied]
    M --> N[Next job click]
    N --> O{Aur job baaki?}
    O -- Haan --> H
    O -- Nahi --> P[Aaj ka report]
```

**Ek job me user ke click:** Next job, Approve, Easy Apply, form ke Next, Submit. Baaki sab hum.

---

## 3. Step by step

### Step 1: Sign-up se Start tak
1. User sign up karta hai, email OTP se verify hota hai, onboarding me resume, roles, city aur experience deta hai. **Ye bana hua hai.**
2. Onboarding ka aakhri button Dashboard ki jagah **Start screen** (`/apply`) kholta hai.
3. Hum resume se skills ko **Strong / Theek / Weak** me baant dete hain (free, AI nahi). User wahin badal sakta hai.
4. Role ke milte-julte naam khud judte hain: MERN Developer -> Full Stack, React, Frontend, Node.js Developer.

Koi baad me aaye to Dashboard aur menu me bhi Start milega. Onboarding dobara nahi hogi.

### Step 2: Extension jodna
| Haalat | User ko kya dikhega |
|---|---|
| Laga hai, sahi version | "Connected ✓" |
| Nahi laga | "Chrome me ApplyAlter jodo" popup, button se Store khule. Lagte hi page **khud** Connected ho, refresh nahi |
| Purana version | "Update karo" aur tareeka |
| Phone ya Firefox/Safari | "Ye computer ke Chrome par chalta hai" + link apne email par bhejo |
| Extension me doosra account | Kaam ruke, dono account ke naam, "Is account se chalao" |

Extension aur website ek hi login use karte hain. Password ya code dobara nahi.

### Step 3: Start screen
Ek hi screen, sab pehle se bhara:
- **Dhoondh rahe hain:** roles, city, kitne din purani jobs tak.
- **Gmail jodo:** ek baar. Hum sirf bhej sakte hain, inbox nahi padh sakte. Skip karne par mail copy karne ko milegi.
- **LinkedIn Premium hai?** Haan/Nahi. Isse note ki ginti aur lambai tay hoti hai.
- **Aaj ka target** (default 10 jobs) aur **max sparks**, live rate se.
- **LinkedIn ka risk:** pehli baar saaf note + tick. Bina tick LinkedIn nahi khulega.
- Button: **Start**

### Step 4: LinkedIn par list
1. Start ke usi click me panel khulta hai aur LinkedIn ki search khulti hai (roles + city + date filter, nayi pehle).
2. LinkedIn par login na ho to panel: "LinkedIn me login karo, phir yahin se chalega".
3. User scroll karta hai. Panel me ginti badhti hai: **"42 jobs mili, 11 achhi lag rahi hain"**.
4. Duplicate, applied, skipped aur pehle dekhi jobs hat jaati hain.
5. List **sabse zyada match upar, sabse kam neeche** lagti hai.
6. User "Best job kholo" dabata hai. Kabhi bhi laut kar aur jobs jod sakta hai.

**Order do baar kyun:** LinkedIn ki list me sirf title, company, city aur date hoti hai, poora description nahi. Isliye
list ka order andaza hai. Asli score job khulne par banta hai.

### Step 5: Job ki jaanch
1. Job usi tab me khulti hai aur panel poora description padhta hai.
2. **Free jaanch pehle:** scam (paise/OTP maangna), band job, experience ka bada farq, main skill Weak. Yahan ruke to spark nahi katta.
3. **AI score (1 spark):**

| Score | Kya hoga |
|---|---|
| **70+** | Taiyari khud shuru |
| **40-69** | Ruko. Wajah dikhao: "Skip" (bada button) ya "Phir bhi karo" |
| **40 se kam** | "Skip" ki salah, saaf wajah ke saath |

70 admin setting me hoga. Experience match nahi ho to score 70+ hone par bhi pehle poochenge.

### Step 6: Taiyari
Panel me live checklist, har line poori hote hi ✓:

1. **Resume** is job ke hisaab se. Milti-julti job ka resume pehle bana ho to usi se (3 ki jagah 1 spark).
2. **Cover letter**, agar user ne on rakha ho.
3. **Sahi insaan**, is kram me:
   a. Job post par dikhne wala "Meet the hiring team" ka naam. Sabse sahi aur free.
   b. Recruiter search (Google results se).
   c. Koi na mile to mail aur note chhod do, apply phir bhi hoga.
4. **Email address**, sirf verified. Na mile to spark wapas, kabhi andaze se address nahi.
5. **Mail** aur **LinkedIn note** ka text.

Resume aur cover letter fail hon to job rukti hai ("Try again"). Insaan, email, mail ya note fail ho to **job nahi rukti**.

### Step 7: Review aur ek Approve
```
┌─ Frontend Developer · Acme ────────── 86% ─┐
│ ✓ Resume         4 badlav         Dekho     │
│ ✓ Cover letter                    Dekho     │
│ ✉ Mail                                      │
│   To: Priya Sharma, HR · priya@acme.com     │
│   Subject: Frontend Developer application   │
│   Hi Priya, I just applied for...    Badlo  │
│ in Note  Priya ke liye taiyar        Badlo  │
│                                             │
│ [ Approve karo aur form kholo ]             │
│   Submit ke baad mail apne aap jayegi       │
│   Mail mat bhejo                            │
└─────────────────────────────────────────────┘
```
(Asli app me text English me hoga, baaki app ki tarah.)

- To, subject aur **poora message** isi screen par dikhta hai, chhupa nahi. Tabhi Approve ko asli confirm maana jayega.
- Approve ke baad text ya address badle to Approve dobara chahiye.
- AI ne resume me jo badla wo alag dikhta hai. Jo skill user me nahi, wo kabhi nahi jodi jayegi.

### Step 8: Form
1. Panel bolta hai "Easy Apply dabao". User dabata hai.
2. Hum profile, resume, cover letter aur saved jawab bharte hain. Har naye page par dobara.
3. Khule sawal: AI likh sakta hai (1 spark per jawab, pehle poochkar). User ka jawab agli baar ke liye save, agar usne on rakha ho.
4. Gender, caste, disability jaise sawal **user khud** bharta hai.
5. Aakhir me panel: "3 cheezein check karo", khaali required field par le jaane wala link ke saath.
6. **Submit par hum ruk jaate hain.** User review karke dabata hai.
7. "Apply" company ki website kholta ho to wahan bhi yahi flow, us job ka panel saath chalta hai.

### Step 9: Submit ke baad
1. Page par "Application sent" dikhe to **Applied** pakka. Na dikhe to panel poochta hai: "Submit ho gaya?" Haan / Nahi.
2. Pakka hote hi:
   - **Mail user ke Gmail se jaati hai**, resume (aur cover letter) ke saath. 10 second ka "Undo".
   - Tracker me Applied. Saboot save: kaunsa resume, kaunse jawab, kab.
   - **LinkedIn note card:** "Copy karo aur Priya ki profile kholo". User Connect -> Add a note -> paste -> Send karta hai.
   - Referral: company me kaam karne wale jaankar (college / purani company) alag button se, kyunki 3 sparks aur lagte hain.
3. Follow-up: 7 din baad, max 2. Default "Pehle poochho".

**Mail Submit ke baad kyun, pehle kyun nahi:** mail me "maine apply kiya hai" likha hota hai. Pehle bhej di aur user ne form
chhod diya to wo jhooth ban jayega. User ke click utne hi rehte hain.

### Step 10: Agli job
- Bada button **"Next job: React Developer · Beta (approx 81%)"** aur chhota "Aaj ke liye bas".
- User ke is click par hi agli job khulti hai. Phir Step 5 se.
- User jab form bhar raha ho, agli job **pehle se taiyar nahi** hoti: LinkedIn par khud job kholna D1 todega.
- Achhi jobs khatam: "Aur scroll karo", "Agla role" ya "7 din ki jagah 30 din".
- Target poora ya user roke: report (kitni dekhi, apply, mail, note, sparks) aur kal ka kaam.

---

## 4. Kaun kya karega

```mermaid
flowchart LR
    W[Website<br/>Start, report] -- ping / start session --> BR[Bridge<br/>chhota script]
    BR --> X[Extension panel<br/>list, review, form]
    X -- load hui jobs padhna --> L[LinkedIn / company site]
    W --> S[Server]
    X --> S
    S --> DB[(Postgres)]
    S --> AI[AI: score, resume, text]
    S --> G[User ka Gmail]
    S --> P[Recruiter + email search]
```

| Hissa | Zimmedari | Kabhi nahi |
|---|---|---|
| **Website** | Setup, Start, report | LinkedIn ko chhuna |
| **Bridge** | "Extension hai?" aur "session N shuru karo" | Resume, password ya job data le jaana |
| **Extension** | Page padhna, form bharna, review dikhana | Scroll, Easy Apply, Next, Submit, Connect dabana |
| **Server** | Order, score, resume, mail bhejna, sparks, status | LinkedIn se seedha data lena, LinkedIn password/cookie rakhna |

**4 mool niyam:**
1. **Sach server par hai.** Panel sirf dikhata hai. Browser band ho to wahin se shuru.
2. **Ek waqt me ek job ka ek kaam.** Do tab khule hon tab bhi.
3. **Har paid ya bahar jaane wala kaam pehle server par "claim" hota hai**, phir chalta hai. Double click se do mail ya do charge nahi.
4. **LinkedIn padhne ka code ek hi file me**, taaki page badle to ek jagah theek ho, aur admin turant band kar sake.

---

## 5. Ek job ki haalat (status)

```mermaid
stateDiagram-v2
    [*] --> open: job khuli
    open --> skipped: Skip / scam / band
    skipped --> open: user wapas laaye
    open --> preparing: 70+ ya Phir bhi karo
    preparing --> failed: resume ya letter fail
    failed --> preparing: Try again
    preparing --> review: sab taiyar
    review --> applying: Approve
    applying --> review: mail ya resume badla
    applying --> applied: Submit pakka
    applied --> [*]
```

Mail ka apna alag status, kyunki application chali jaaye aur mail fail ho, ye mumkin hai:

`none -> draft -> approved -> sending -> sent` ya `failed` ya `unknown`

- `approved` me text, address aur attachment ka fingerprint save hota hai. Bhejte waqt match na kare to mail nahi jayegi.
- `sending` sirf ek request le sakti hai.
- `unknown`: Gmail ne jawab nahi diya, shayad chali gayi. **Khud dobara nahi bhejenge.** User ko "Sent folder dekho" bolenge.

---

## 6. LinkedIn wala hissa

| Kaam | Kaise |
|---|---|
| Search | Role + milte naam `OR` se ek search me. Kai city ho to har city ki alag search |
| List padhna | Sirf wo cards jo page par load ho chuke. Job ID se pehchaan |
| Job padhna | Khuli job ka text. Ye current extension me hai |
| Hiring team | Khuli job par dikhta naam, title, profile link. **Naya** |
| Khali list | "Kholkar dekho" ya description paste. Galat data se kabhi aage nahi |
| Band karna | Admin switch: LinkedIn off, baaki app chalti rahe |

**Dhyan:** current extension khuli job ka public page bina login ke load karta hai. Wo sirf user ki kholi job ke liye hi rahega,
poori list ke liye nahi. Extension me apni pehchaan ya activity chhupane wala koi code nahi hoga.

---

## 7. Kharcha (sparks)

Current default rates se. Admin badal sakta hai, screen par hamesha live rate.

| Kaam | Pehli job | Milti-julti job |
|---|---|---|
| Score | 1 | 1 |
| Resume | 3 | 1 |
| Cover letter | 2 | 2 |
| Recruiter search | 3 | 3 (company pehle dhoondhi ho ya hiring team dikhe to 0) |
| Verified email (mile tabhi) | 1 | 1 |
| Mail likhna | 1 | 1 |
| LinkedIn note | 1 | 1 |
| **Kul** | **12** | **10** |

AI se likha har form jawab: +1. Referral search: +3.

**Iska matlab:** sign-up ke 100 sparks me lagbhag **8-9 jobs**, aur roz ke 5 free sparks me aadhi job. 10 jobs ka target roz
rakhna ho to user ko kharidna padega. Isliye recruiter ka kaam **sirf 70+ jobs** par, aur note tabhi likha jayega jab user use bhej sake.

**Limit jo plan rokegi:**
- **Hunter** (email dhoondhna): app me poore platform ke liye mahine ke 50 emails ki limit set hai. 10 jobs roz wale **ek hi user** ke 5 din. Asli users se pehle paid plan zaroori.
- **Gmail:** ek user din me 25 mail (hamari limit).
- **Google verification:** iske bina poore project ki zindagi me sirf **100 users** Gmail jod sakte hain, aur ye ginti reset nahi hoti [6]. Google ka andaza 2-3 + 10 kaam ke din, guarantee nahi. **Sabse pehle yahi shuru karna hai.**

---

## 8. Data aur API

Sab `ar_*` tables me, current tables nahi badlengi. User delete ho to sab delete.

**Naya / badlega**

| Table | Kya judega |
|---|---|
| `ar_prefs` | `linkedin_premium`, `min_score` (khaali = admin ka 70) |
| `ar_items` | status me `review`, `applying`; `approved_at`, `approved_hash`; hiring team ka naam aur link |
| `ar_mails` (nayi) | `item_id` (unique), to, subject, body, hash, status, `sent_at`, error |
| `ar_notes` (nayi) | `item_id`, kise, text, user ne kab "Bhej diya" kaha. Mahine ke 3 ki ginti yahin se |

**Nayi API**

| API | Kaam |
|---|---|
| `POST /api/ar/items/{id}/approve` | Dikhaya hua text + address + resume lock karo |
| `POST /api/ar/items/{id}/mail/send` | Sirf approved, sirf Applied ke baad, sirf ek baar |
| `POST /api/ar/items/{id}/note-sent` | User ne note bhej diya |
| `GET /api/ar/next` | Agli sabse achhi job |

List ki baaki jobs server par nahi, browser me rehti hain (90 din). Isliye `next` me extension bachi list bhejta hai, server order deta hai.

**Nahi lenge:** LinkedIn password, cookie, messages, connections, screenshot, personal sawalon ke jawab.

---

## 9. Kuch galat ho to

| Kya hua | Kya karenge |
|---|---|
| Browser / panel band | Khulte hi: "Acme wali job Review par thi. Chalu rakhein?" |
| Internet gaya | Kaam ruke, laut kar server se status poocho, dobara charge nahi |
| Sparks khatam | Popup: Add sparks / Not now. Bana hua kaam safe |
| AI fail | Sparks wapas, "Try again" |
| LinkedIn logout / captcha / "unusual activity" | **Turant ruko**, user ko batao. Captcha ko kabhi chhuna nahi |
| LinkedIn ka page badla | List khaali: job khud kholo ya text paste karo. Admin ko error |
| Job band ho chuki | Hatao, spark nahi, agli job |
| Pehle apply kiya | Tareekh dikhao, Next |
| Recruiter / email nahi mila | Mail chhodo, note ka option, apply chalta rahe |
| Gmail nahi juda ya hat gaya | Mail ruki rahe, "Gmail jodo", phir ek click me bhejo |
| Gmail ka jawab nahi aaya | `unknown`: khud dobara nahi bhejna |
| Mail bounce | User bataye to wo address sabke liye hatega. Hum inbox nahi padhte, isliye khud pata nahi chalega |
| Form nahi bhara | Jitna bhara wo rahe, baaki copy buttons, resume download |
| Submit pakka nahi | Poochho. Jawab tak mail nahi jayegi |
| User ne form beech me chhoda | Job "Baaki" me, mail nahi jayegi |
| Account badla | Sab ruke, doosre user ka data kabhi na dikhe |
| 3 note khatam | Bina note Connect, ya sirf mail. Agle mahine ki tareekh |

---

## 10. Premium feel

- **Panel me ek waqt me ek hi kaam.** Upar job aur step (Match · Prepare · Review · Apply), neeche ek bada button.
- **Intezaar ko kaam dikhao:** "Resume me React projects upar la rahe hain", sirf asli step, nakli progress nahi.
- **Har score ke saath wajah:** "React, Next.js match. Node.js kam."
- **Submit ke baad chhota jashn:** ✓, "4 / 10 aaj", phir Next job.
- Current brand hi: Slate palette ke tokens (teeno palette me chale), Golos Text + Cal Sans, icon wale popup. Naya look nahi.
- Website aur extension ke naye text English me, har claim wahi jo sach me hota hai.
- Ek job ke liye extra tab nahi. Sirf recruiter ki profile ya company form nayi tab me.
- Keyboard, screen reader aur 340px panel par sab chale.

---

## 11. Abhi kya bana hua hai

### Current app (production)
| Cheez | Kahan | Haal |
|---|---|---|
| Sign-up, OTP, onboarding | [OnboardingFlow.tsx](frontend/src/components/onboarding/OnboardingFlow.tsx) | Bana. Aakhri kadam badlega: Dashboard ki jagah Start |
| Score, resume, cover letter, reuse | [api.py](backend/agent/api.py) | Bana, waisa hi use hoga |
| Recruiter search, verified email | [people.py](backend/agent/people.py), `contact_email.py` | Bana |
| Gmail se mail | [mail_send.py](backend/agent/mail_send.py) | Bana. Do baar bhejne se rokna baaki. Timeout par "wasn't sent" likhta hai, jo hamesha sach nahi |
| LinkedIn note | [writer.py](backend/agent/writer.py) | Bana, par limit 300. Bina Premium ke 200 chahiye |
| Form bharna, submit pehchanna | [panel.js](frontend/extension/panel.js), [routes_apply.py](backend/agent/routes_apply.py) | Bana |

### Apply Ready ([apply-ready/](apply-ready/))
| Cheez | Haal |
|---|---|
| Skills level, order, duplicate, fake check, session, resume point, sparks limit, saboot, follow-up, report | Bana |
| Bridge aur website ke click se panel khulna | Bana, par sirf `localhost` ke liye |
| **Asli** LinkedIn login, Easy Apply, AI, Gmail | **Test nahi hua**, ab tak sab nakli data par |

**Zaroori:** `apply-ready/` aur dono purane plan abhi git me commit nahi hain. Computer kharab hua to sab jayega.

### Naya banana hai
1. Onboarding se Start screen, extension popup, phone wala raasta.
2. Extension lagte hi khuli tab me bridge chalana. Abhi page refresh karna padta hai.
3. 70+ ka niyam. Abhi sirf Ready / Chhote changes / Bada gap hai.
4. "Meet the hiring team" padhna.
5. Recruiter + mail + note ko taiyari me jodna. Abhi Submit ke baad alag-alag button hain.
6. Review screen, Approve lock, Submit ke baad mail, Undo.
7. Next job button. Abhi user list se khud chunta hai.
8. Note ki 200 akshar aur 3/mahina limit.
9. Search me ek se zyada city. Abhi sirf pehli city jaati hai.
10. Current extension aur website me jodna.

---

## 12. Banane ka order

Har hissa tabhi poora jab uska test sach me pass ho. Uske baad hi agla.

### Hissa 0: Asli duniya ki jaanch (pehle yahi)
- Apply Ready commit karo. D1-D4 tay karo. Google verification ka form bharo.
- Owner apne LinkedIn par current test build chalaye: list, 5 jobs, 3 Easy Apply, 1 company form, 1 asli mail khud ko.
- **Pass:** 25 load hui jobs me se 24+ ka title/company/link sahi, 5/5 job ka text sahi. Fail ho to pehle wahi theek, naya kuch nahi.

### Hissa 1: Job loop
- 70+ niyam, hiring team, poori taiyari ek saath, Review + Approve, Next job.
- **Pass:** 5 jobs lagataar, panel beech me 3 baar band karke, koi kaam ya spark dobara nahi.

### Hissa 2: Mail aur note
- `ar_mails`, lock, Submit ke baad bhejna, Undo, `unknown`, note limit.
- **Pass:** do tab se ek saath bhejne par ek hi mail. Approve ke baad text badla to mail na jaye. Submit "Nahi" par mail na jaye.

### Hissa 3: Current app me jodna
- Backend routes, website par `/apply`, extension me naya view. Admin me on/off, default **OFF**.
- Bridge sirf `applyalter.in` par. Purana extension version bina toote chale.
- **Pass:** switch OFF par current app me kuch na badle, saare purane tests pass.

### Hissa 4: Sign-up se jodna
- Onboarding -> Start, extension popup, phone, Gmail connect.
- **Pass:** bilkul naya user, naya Chrome, sign-up se pehli application tak bina madad ke.

### Hissa 5: Likhi hui baatein + Store
- Privacy page: naya data, list padhna, mail bhejna.
- [linkedin-easy-apply-autofill](frontend/src/app/linkedin-easy-apply-autofill/page.tsx) page ke daave dobara jaancho.
- Data export, CLAUDE.md, extension ka naya version, Store review.
- **Pass:** har public line wahi kahe jo app sach me karti hai. **Ye launch se pehle, baad me nahi.**

### Hissa 6: Dheere launch
- Owner -> 5 log -> 20-30 log -> sab. Har daur me niche ke number dekho.
- LinkedIn restriction ki **ek bhi** khabar par: LinkedIn switch OFF, wajah samjho, phir aage.

```
0 -> 1 -> 2 -> 3 -> 4 -> 5 -> 6      (Google verification: hissa 0 se saath-saath)
```

---

## 13. Test ki list

- **Order aur 70+:** har niyam ka unit test. 69, 70, bina score, experience ka farq.
- **Paise:** double click, fail, timeout, limit, beech me band.
- **Mail:** bina Approve, badla text, do tab, Gmail timeout, Gmail hata hua, 25 ki limit.
- **Submit:** test page par pakka karo ki hamara code Submit, Next ya Connect **kabhi** nahi dabata.
- **LinkedIn padhna:** saved asli pages par, naya aur purana layout, khaali cards.
- **Suraksha:** ek user doosre ki job, mail ya session na dekh paye. Bridge anjaan site ko jawab na de.
- **Job ka text:** post me chhupa "ye email bhejo" jaisa instruction AI ko na bahkaye. Address sirf recruiter search se, job text se kabhi nahi.
- **Panel:** 340px, keyboard, teeno palette.

## 14. Safalta ke number

| Number | Lakshya (andaza) |
|---|---|
| Sign-up se pehli application | 15 min se kam |
| Ek job ka waqt, "Next job" se Submit | 4 min se kam |
| Taiyar jobs me se submit hui | 70%+ |
| Extension install karne wale | Pehle napo, phir lakshya |
| LinkedIn restriction | 0 |
| Reply rate, ek reply par sparks | Pehle napo, phir lakshya |

---

## 15. Abhi nahi

Naukri/Indeed, auto Submit, LinkedIn message bhejna, inbox padhna, mobile app, ek saath kai jobs. Naya portal baad me: sirf
section 6 wali file nayi banegi, baaki flow wahi rahega.

## 16. Sources (2026-12-26 ko padhe)

1. LinkedIn Help, prohibited software: https://www.linkedin.com/help/linkedin/answer/a1341387
2. LinkedIn User Agreement 8.2: https://www.linkedin.com/legal/user-agreement
3. LinkedIn Help, personalised invitations: https://www.linkedin.com/help/linkedin/answer/a563153
4. Chrome Web Store policies, Spam and Abuse: https://developer.chrome.com/docs/webstore/program-policies/policies
5. Chrome sidePanel API: https://developer.chrome.com/docs/extensions/reference/api/sidePanel
6. Google OAuth verification FAQ: https://support.google.com/cloud/answer/13463817
