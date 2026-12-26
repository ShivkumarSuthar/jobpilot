# Job coverage audit (2026-12-26)

Live database se sirf padhkar nikala gaya. Koi setting, code ya data nahi badla.

**Sawal:** kya hum market ki 90%+ jobs apne paas la sakte hain, taaki user ko LinkedIn/Naukri na jaana pade?

**Jawab:**
- **Abhi:** market ka andazan 6-20% hamare paas hai.
- **Poore India ki har job ka 90%:** realistic nahi, aur saabit bhi nahi ho sakta.
- **Ek field (web developers, India) ka bada hissa:** licensed job data kharidkar mumkin lagta hai. Pehle chhota test zaroori.
- **Ginti se badi dikkat:** India ki 74% jobs ka poora description hamare paas nahi hai.

## 1. Aaj hamare paas kya hai

Pool me 45,186 rows. Usme se India ki **11,967 alag jobs** (title + company se duplicate hataakar).

| Source | Pool me | India ki | Description | Haal |
|---|---|---|---|---|
| Adzuna | 10,957 | 10,645 | **Hamesha 500 akshar par kata** | Chal raha, sabse bada source |
| Company boards (6 systems, 151 companies) | 25,965 | 3,804 | Poora | Chal raha, 0 error |
| Google Jobs: DataForSEO | 1,680 | 615 | **Nahi aata** | Chal raha, kuch search late ya khaali |
| Google Jobs: JSearch | 1,238 | 298 | Poora | **22 Dec se band**, mahine ki 200 limit khatam |
| Himalayas | 1,553 | 173 | Poora | Chal raha |
| Remote sites (Jobicy, WWR, RemoteOK, Remotive) | 3,770 | 3 | Poora | Chal raha, India ke liye lagbhag bekaar |
| Hacker News | 23 | 9 | Poora | Chal raha |
| **Careerjet** | **0** | 0 | - | **404 me se 404 call fail** |
| Jooble | 0 | 0 | - | Key hai, par default me band |
| Alert emails | - | - | - | Auto-forward domain set nahi |

India = location me India ya bade sheher/state ka naam. Isliye sirf "Remote" likhi jobs isme nahi hain.

### Web developer (React, Frontend, Node, MERN, Full stack, Angular) India

| | Jobs |
|---|---|
| Kul alag jobs | 1,290 |
| Pichhle 7 din me post hui | 296 |
| **Poore description wali** | **220 (17%)** |

| Sheher | Kul | 7 din me post | Unme non-senior | 7 din wali me poora description |
|---|---|---|---|---|
| Bengaluru | 310 | 75 | 48 | 3 |
| Pune | 174 | 38 | 25 | 0 |
| Hyderabad | 147 | 39 | 26 | 1 |
| Mumbai | 66 | 16 | 10 | 0 |
| Delhi NCR | 33 | 11 | 8 | 0 |

Yaani Pune ke junior/mid developer ko **din me 3-4 nayi jobs**, wo bhi skills milane se pehle. 10 roz ka target aaj poora nahi hoga.

## 2. Market ka kitna %

India ki kul jobs ki koi bharosemand public ginti nahi mili. Isliye teen tareeke se naapa:

| Tareeka | Nateeja |
|---|---|
| Google Jobs se mili web dev jobs me se kitni hamare baaki sources me bhi thi | 250 me se 15 = **6%** |
| Do sources ke overlap se poora market andaza karna (capture-recapture), web dev | Hamare paas **8-20%** |
| Sirf Adzuna: 30 din me uske paas 70,805 India jobs, hamare paas 10,645 | **15%** |

**Bharosa: medium se kam.** Sample chhota hai. Google par wahi job doosri site ke naam se bhi aati hai, isliye overlap asal se kam dikhta hai.
Pool sirf 21 users ke searches se bana hai. Par teeno tareeke ek hi baat bolte hain: hum 90% ke aas-paas bhi nahi hain.

**Kahan se chhoot rahi hain:** Google Jobs ki India jobs me se LinkedIn wali 91 me 10, Shine wali 147 me 4 hi hamare baaki sources me thi.

## 3. Asli wajah

1. **Hum user ke search par hi laate hain, poora market nahi.** Har search max 150 jobs. Adzuna par "react" ki 30 din ki 2,018 jobs hain.
2. **Description adhoora.** 500 akshar se na sahi score banega na achha resume. Ye auto-apply ko sabse pehle rokega.
3. **Indian portals (Naukri, Foundit, LinkedIn) ka data hai hi nahi**, siwa thoda Google ke zariye.
4. **Careerjet band.** Hamara code `public.api.careerjet.net` use karta hai, jo connection refuse kar raha hai. Unki docs ab `search.api.careerjet.net/v4` batati hain [5].
5. **JSearch ki limit** mahine ke beech khatam.
6. **DataForSEO ki daily limit kaam nahi karti.** Uski calls 0 gini jaati hain, isliye 300 ki limit kabhi nahi rukegi. Kharcha chhota hai, par bug hai.

**Adzuna ki shart:** unki terms ke hisaab se listings login ya paywall ke peeche dikhane, ya poora description lene ke liye **commercial licence** chahiye [4].
Hamara app login ke peeche hai. Adzuna se likhit me poochna zaroori hai.

## 4. Baaki % kahan se aayega

| Raasta | Kya milega | Kharcha | Rai |
|---|---|---|---|
| **A. TheirStack** | Naukri, LinkedIn, Indeed, Glassdoor + hiring systems, 3.8 lakh sites. Apne app me dikhane ki ijazat [1][2] | $19/mahina = 1,500 jobs. Badi quantity par sasta | **Pehle iska test** |
| **B. Fantastic.jobs** | 106 hiring systems, 3.2 lakh career sites, LinkedIn. Poora description dikhane ki ijazat [3]. Naukri ka zikr nahi | 20,000 jobs $95, 50,000 $175, 1 lakh $250 mahina | **Isi ke saath test** |
| **C. Adzuna poora lena** | ~3,000 nayi India jobs roz, andazan 60 calls (aaj ~130 lag rahi hain) | Free ya licence | Licence ke baad. Description phir bhi adhoora |
| **D. Careerjet theek karna** | Extra listings, chhota excerpt | Free, naye API ki key | Chhota kaam |
| **E. Keka, Zoho, Darwinbox** | Seedhi company jobs | Developer time | Keka ki robots.txt `/careers` allow karti hai, par koi asli job list test nahi hui. A/B ke baad |
| **F. Aur company boards** | Poora description, seedha apply | Free | Chalta rahe |
| **G. Naukri/LinkedIn scrape** | Zyada jobs | Legal aur block ka risk | Nahi |

**A aur B ka risk:** ye companies khud portals se data jama karti hain. Hamare paas unka licence hoga, portal ka nahi. Bade paise lagane se pehle vakeel se ek baar dikhana theek rahega.

## 5. Kya karein

### Kadam 1: Test (naya bada code nahi)
Web developer x Bengaluru, Pune, Hyderabad, Mumbai, Delhi NCR, remote. Pichhle 7 din. A aur B dono ke free plan se (350 credits, 500 jobs).

**Kaise naapein:** Naukri aur LinkedIn par haath se 100 asli jobs chuno (role aur sheher barabar baant kar, search me upar wali hi nahi). Dekho kitni A, B aur hamare pool me hain.

| 100 me se mili | Faisla |
|---|---|
| **80+** | Apne portal se hi chalao. LinkedIn ki zaroorat nahi |
| **50-79** | Apna portal main + alert emails + user ki kholi jobs |
| **50 se kam** | LinkedIn/Naukri wala extension flow zaroori |

Saath me: poora description 90%+ me ho, aur 20 link me se kitne ab bhi khule hain.

### Kadam 2: Jo jeete use pool me jodo
- **Per-user search nahi, ek roz ka sweep** field ke hisaab se. 10 user ho ya 1,000, kharcha wahi.
- Ek job kai jagah ho to ek hi dikhao. Company ka apna link pehle, phir baaki.
- Poore description wali jobs hi auto-apply list me. Baaki "Kholkar dekho" me.
- Band jobs roz hatao.
- **Server:** live machine me 1 GB RAM hai aur market score ke liye pool memory me rehta hai. 1 lakh+ jobs se pehle ye badalna padega.

### Kadam 3: Chhoti kharabiyan
**Code me theek (2026-12-26, deploy baaki):** Careerjet ka naya API, DataForSEO ki ginti aur khaali search ka dobara kharcha.
**Company boards ki list (2026-12-26, deploy baaki):** 9,935 boards check kiye (Greenhouse, Lever, Ashby). 755 naye boards rakhe (`backend/agent/known_boards.json`): 5,817 jobs India se apply ke layak, 5,421 me poora description, 705 web developer. Pehle 50 boards me hi 2,125 jobs. Admin -> Jobs -> Catalog se 50-50 karke judenge, kyunki server me 1 GB RAM hai.
**Zoho Recruit (2026-12-26, deploy baaki):** 45 Indian company sites khud padh kar verify ki aur isi list me jodi (kul 800); doosre "Add 50" click me aati hain.
**Baaki:** Careerjet ki shartein (apna alag job database banana mana hai, server ka IP batana zaroori), JSearch ki limit, alert email domain, Adzuna se licence ki baat.

### Kadam 4: Phir auto-apply
[APPLY-FLOW-ARCHITECTURE.md](APPLY-FLOW-ARCHITECTURE.md) ka flow: Start -> apni list -> company site -> form -> Submit -> next. LinkedIn sirf extra.

## 5b. Test ka nateeja (2026-12-26, free credits, web developer, India)

**7 din ki ginti:** hamare paas 296 · Fantastic.jobs 970 (LinkedIn 792 + company sites 178) · **TheirStack 1,878** (LinkedIn 618, Naukri 609, Indeed 446).
30 din: hamare paas 1,103, TheirStack 11,174. 24 ghante: TheirStack 142 (chhutti ka hafta).

**Wahi job TheirStack me mili ya nahi** (title ke shabd + company ka naam, 60 din):

| Jobs kahan se li | Sample | TheirStack me mili |
|---|---|---|
| LinkedIn (Fantastic ke zariye) | 32 | 30 (94%) |
| Company sites (Fantastic ke zariye) | 32 | 27 (84%) |
| Hamare company boards | 27 | 23 (85%) |
| Google Jobs: chhote portals (Shine, Jobrapido, Instahyre...) | 50 | 18 (36%) |
| **Naukri** | - | **Naapa nahi gaya.** Naukri ki jobs lene ka koi alag raasta nahi tha |

**Dhyan:** sample chhote hain. Milaan company + title ke shabdon se hua, isliye kabhi milti-julti doosri opening bhi gini gayi ho sakti hai: number thode upar ho sakte hain.
Chhote portals par wahi job doosre title/company naam se bhi hoti hai, wahan number asal se kam ho sakta hai.

**Poora description (1,000+ akshar):** LinkedIn 11/12, Indeed 7/8, **Naukri 10/28**, Fantastic 190/200.
**Unki jobs jo hamare pool me pehle se thi:** Naukri 0/25, LinkedIn 17/100, company sites 66/100.

## 6. Jo pakka nahi pata
- **Naukri ki kitni % jobs TheirStack me hain.** Naukri par haath se ginti dekhkar milana hoga.
- Adzuna ek sweep me poori list tak pages dega ya nahi.
- JSearch ke bade plan ka daam. Page padha nahi gaya.

## Sources
1. https://theirstack.com/en/docs/data/job/sources
2. https://theirstack.com/en/pricing
3. https://developer.fantastic.jobs/terms aur https://fantastic.jobs/api
4. https://developer.adzuna.com/docs/terms_of_service
5. https://www.careerjet.com/partners/api
