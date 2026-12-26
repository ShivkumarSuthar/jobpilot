# Apply Ready: feature plan

**Status:** sirf plan (2026-12-25). Koi code nahi bana. "Apply Ready" kaam-chalau naam hai.
**Kaise banega:** [APPLY-READY-DEV-PLAN.md](APPLY-READY-DEV-PLAN.md).

**Ek line me:** user apne saare roles ek baar bataye, hum job portal par sahi jobs dhoondhne aur application taiyar
karne me madad karein, wo check karke khud Submit kare, aur use bharosa ho ki kuch miss nahi hua.

Nishaan: **[Tay]** = owner ne kaha hai. **[Rai]** = suggestion hai, final nahi.

## 1. Problem

- User kai roles me apply karna chahta hai (Frontend, React, MERN, Node...) aur har role ki search alag karta hai.
- Wahi job baar-baar dikhti hai. Fake, band aur purani jobs time khaati hain.
- Har job ke liye resume badalna padta hai.
- Poora din lagane ke baad bhi darr rehta hai: "kuch miss to nahi hua?"

## 2. Zarooratein [Tay]

1. Auto apply nahi. Apply user karega, hum use aasan aur trusted banayenge.
2. Jobs user ki asli strong skills se aayein. React/Next strong aur Node weak ho to React/Next wali pehle.
3. Kai roles ek saath: UI/UX, Frontend, React, Next, MERN, Backend, Node, Angular...
4. Order: zyada match aur kam changes pehle. Latest ka dhyan.
5. Duplicate aur fake jobs jitna ho sake hatein.
6. Start button user ko job portal par le jaye. Pehle LinkedIn, baad me region ke hisaab se baaki portals.
7. Application submit-ready ho, Manual ya Auto steps se.
8. Search aur resume me baar-baar changes na karne padein.
9. AI ke kaam par sparks lagenge.
10. Jis job par mehnat hui uska data save ho. Server faltu data se na bhare.
11. Chalte hue current app ko nahi chhedna.
12. LinkedIn ke saath company ki website par bhi apply. Maqsad user ko job tak le jaana hai, sirf Submit tak nahi.
13. Recruiter ko mail sirf likhna nahi, bhejna bhi. Follow-up ka auto option.

## 3. Poora flow

### Setup (ek baar)
1. User roles, city aur experience chunta hai. Role ke alag naam hum jodte hain (React Developer, Frontend Engineer...).
2. Resume se skills suggest hoti hain: **Strong / Theek / Weak**. User badal sakta hai.
3. User Manual ya Auto mode chunta hai, aur cover letter chahiye ya nahi.

### Start
4. Start se pehle max sparks dikhte hain aur user ek baar OK karta hai.
5. Extension nahi hai to install, purana hai to update karwaya jata hai.
6. LinkedIn par pehle role ki search khulti hai (city aur date filter ke saath), side me panel aata hai.

### List
7. User scroll karta hai. Screen par load hui jobs panel me judti hain.
8. Duplicate, pehle dekhi, skip ki aur applied jobs alag hoti hain. Pehla order title, city aur level se banta hai.
9. User job kholta hai. Description se fake check hota hai aur job apne group me jati hai.

### Taiyari
10. Score, tailored resume aur cover letter bante hain. User is beech agli job dekh sakta hai.
11. **Manual:** har step ka button user dabata hai. **Auto:** job kholte hi taiyari shuru hoti hai.
12. "Bada gap" wali job par Auto bhi rukkar poochta hai: "Phir bhi banau / Skip".
13. Status: Khuli -> Ban rahi hai -> Taiyar, ya Aapki zaroorat hai.

### Apply
14. User Easy Apply dabata hai. Extension details, resume aur saved jawab bharta hai.
15. Gender, caste jaise personal sawal user khud bharta hai.
16. User check karke Next aur Submit khud dabata hai. Job Tracker me "Applied" hoti hai.
17. Easy Apply ki jagah company ki site khule to wahan bhi form bharne ki koshish hoti hai. Submit user ka.

### Ant
18. Panel agla role batata hai. Pehle role me aa chuki job dobara nahi aati.
19. Report: har role me kitni dekhi, kitni kaam ki, kitni apply, kitni baaki.
20. Sab baaki 0 ho to "aaj ka sab ho gaya ✓". Agle din sirf nayi jobs.

### Submit ke baad
21. **Saboot:** kaunsa resume, kaunse jawab (Profile / Saved / AI / user), kab, aur confirmation. [Rai]
22. **Recruiter mail:** sahi insaan aur verified email mile to AI mail likhta hai, user Send dabata hai. Mail user ke apne
    Gmail se resume ke saath jata hai. Email na mile to LinkedIn note. [Tay]
23. **Follow-up:** Auto / Pehle poochho / Nahi. 7 din baad, max 2. Hum inbox nahi padh sakte, isliye Auto me 1 din pehle
    poochenge "Jawab aa gaya?" [Rai]
24. **Seekhna:** kis role se reply aaye, kaunsi skill baar-baar maangi gayi. Interview aaye to taiyari. [Rai]

## 4. Order ke niyam

1. Scam ke saaf nishaan, band aur duplicate jobs main list se bahar.
2. Group:

| Group | Matlab |
|---|---|
| **Ready** | Saari must-have skills Strong |
| **Chhote changes** | Skill aati hai, par resume me saaf nahi dikhti |
| **Bada gap** | Must-have skill Weak hai ya nahi aati |

3. Group ke andar sabse kam changes wali pehle.
4. Barabar ho to sabse nayi pehle.
5. Ghost job ka shak ho to apne group me sabse neeche, warning ke saath.

Har job par wajah dikhegi, jaise "React, Next match, Node weak".

### Duplicate
- Title + company + city se pehchaan. Kai roles me mili job ek baar dikhegi, sab role tags ke saath.
- Alag city ki job alag rahegi.
- Dobara post hui job par user apply kar chuka ho to "Pehle apply kiya" dikhega.

### Fake
- Paise ya OTP maangna: main list se bahar, Auto me sparks kharch nahi.
- Mahino se khuli ya baar-baar post: neeche, warning ke saath.
- Personal Gmail jaisa halka shak: list me, "dhyan se" label ke saath.
- Hatayi hui jobs wajah ke saath alag dikhengi aur user wapas la sakega.
- List me description nahi hota, isliye poori jaanch job khulne par hi hogi.

### Latest [Rai]
- Start par 24 ghante / 3 din / 7 din. Pehli baar 7 din, uske baad 24 ghante default.

## 5. Website, extension aur server

| | Kaam |
|---|---|
| **Website** | Setup, Start, list, report |
| **Extension** | Portal kholna, screen par dikhi jobs padhna, form bharna |
| **Server** | Order, duplicate/fake check, resume banana, sparks, data |
| **User** | Scroll, job kholna, Easy Apply, check, Submit |

Extension zaroori hai, kyunki website LinkedIn ka page na padh sakti hai na wahan form bhar sakti hai.

**Connection:**
- Website aur extension ek hi login use karenge. Password ya code dobara nahi.
- Ek chhota **bridge** sirf ApplyAlter ki site par chalega. Wo batayega ki extension laga hai aur kaunsa version hai.
- Start par website server par session banayegi aur bridge se extension ko sirf session number degi.
- Extension baaki details server se lega aur har result usi waqt server ko dega. Isse browser band hone par kaam nahi khoyega.
- **Test karna hai:** website ke click se panel khud khulta hai ya nahi. Na khule to user ko icon dabane ko bolenge.

**Kuch toot jaye to:**
- Browser ya panel band: session wahin se shuru ho.
- Sparks khatam: queue ruke, bana hua kaam safe rahe.
- Ek resume fail: us par "Try again", baaki chalti rahein.
- LinkedIn par login nahi: panel login karne ko bole.
- Website aur extension me alag account: kaam ruke aur user ko bataya jaye.
- List na padhi jaye: user job khud khole. Job bhi na padhi jaye to description paste kare.

## 6. Data

| Job | Server par |
|---|---|
| **Sirf list me dikhi** | Kuch nahi. Browser me yaad (90 din) [Rai] |
| **Kholi ya save ki, AI kaam nahi hua** | URL, job ID, title, company, city, status |
| **Mehnat hui** | Upar wala sab + description, poora resume, cover letter, score, must-have skills, form ke save kiye jawab, apply ki date |
| **Report** | Har role ki din me ek chhoti line (ginti) |

**Mehnat wali job ka description kyun:** job band hui to URL khaali ho jata hai, aur resume, cover letter, recruiter
email, form ke jawab aur naya score sab description se bante hain. User ko interview ke waqt bhi chahiye.

**Niyam:**
- PDF save nahi, saved resume se dobara banegi.
- Resume ke sirf badlav nahi, poora resume save hoga. Base resume badalne par purana wapas nahi ban payega.
- Sparks lage kaam ko hum khud delete nahi karenge. User kabhi bhi kar sakta hai.
- Naye jawab tabhi save honge jab user ne jawab save karna on rakha ho.
- Jagah kam pade to apply ke 6 mahine baad sirf description hatayenge [Rai].

**Size (andaza, asli data par napa nahi):** mehnat wali job ~8 KB. 1,000 user x 10 jobs roz = ~2.4 GB mahina.

**Kabhi nahi lenge:** LinkedIn password, cookie ya token, messages, connections, screenshot, personal sawalon ke jawab.

**Nuksan:** computer badalne par "dekhi hui" jobs ki yaad chali jayegi. Mehnat wali aur applied jobs safe rahengi.

## 7. Sparks

Current default rates: score 1 + resume 3 + cover letter 2 = **6 per job**. AI se likha form ka har jawab 1.
10 jobs = 60 tak, form ke jawab alag. Milti-julti job par purana resume 1 spark me badal sakta hai (3 ki jagah).
Recruiter: dhoondhna 3, verified email 1, mail likhna 1. Admin rates badal sakta hai, isliye screen par live rate dikhana hai.

## 8. Jo nahi karega

- Khud scroll, khud page badalna, khud job kholna, khud Easy Apply ya Submit dabana.
- LinkedIn ke page par apne badge banana. Sab kuch panel me dikhega.
- Resume me jhooth jodna ya Weak skill ko Strong likhna.
- "100% fake pakad lenge" ya "LinkedIn ki har job dikha di" ka vaada. Sahi vaada: "tumhare roles ki jo jobs LinkedIn ne
  dikhayi aur tumne load ki, wo sab check hui".

## 9. LinkedIn ka risk

LinkedIn apne page se data copy karne aur activity automate karne wale extensions mana karta hai, aur account restrict
ho sakta hai (User Agreement 8.2, Help a1341387). Sirf load hui jobs padhna aur har click user se karwana risk kam karta
hai, **zero nahi**. User ko ye pehle saaf batana hai. LinkedIn wala hissa banane se pehle owner ko ye risk manzoor karna hai.

## 10. Current app se alag

- Apna folder, apni tables, apna test extension. Current files aur users par koi asar nahi.
- Mehnat wali job ki row current `jobs` table me banegi, taaki Tracker, mail aur resume usi se chalein [Rai].
- Current app se login, resume aur sparks sirf istemal honge, badle nahi jayenge.
- Pehle sirf owner test karega. Pasand aaye to baad me current app aur extension me jodna [Rai], kyunki do extension
  lagwana user ke liye mushkil hai.

## 11. Banane ka order

Hissa 0 se 7 tak, [APPLY-READY-DEV-PLAN.md](APPLY-READY-DEV-PLAN.md) me. Baaki portals uske baad.

## 12. Abhi tay karna hai

| Sawal | Rai |
|---|---|
| Ek din ka target? | 10 achhi jobs |
| Kitne base resume? | Max 3: Frontend, Full stack, UI/UX |
| Default mode? | Auto taiyari, Bada gap par poochna |
| Pehle kiske liye? | 1-5 saal experience wale developers |
| LinkedIn ka risk manzoor hai? | Owner ka faisla, hissa 2 se pehle |
| Final naam? | Abhi "Apply Ready" |
