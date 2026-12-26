# ApplyAlter: industry standard aur mobile report (26 Dec 2026)

**Update (26 Dec):** no. 1, 2, 3, 4, 5, 6 aur 13 theek ho gaye. Job sources par phone mein pehle 6 sites dikhti hain, baaki "Show all"
se. Raaste mein ek purani bug bhi theek hui: app ke links dabane par kabhi-kabhi poora page dobara load hota tha. Neeche
purani report waisi hi hai.

**Kaise dekha:** phone size (375 x 760, aur chhota 320) mein 22 pages, onboarding ke 4 steps, menu, job sheet, "Add a job"
aur bina tick ka sign-up khol kar. Baaki cheezein code aur live site se.
Browser Edge tha (local site, light theme), asli phone nahi. Aakhir mein likha hai kya check nahi hua.

## Faisla

- **Mobile: 6.5 / 10 (mera andaza).** Dekhna, jobs chunna aur tracker theek chalta hai. Sign-up, form bharna aur Job sources mein dikkat hai.
- **Industry standard:** security, error messages aur legal pages ka base accha hai. Kami zyada tar account ki
  chhoti-chhoti suvidhaon mein hai (email badalna, receipt, Terms ka record).

## A. Pehle theek karne wali cheezein

| # | Kahan | Kya dikha | Kyun zaroori | Kya karein |
|---|---|---|---|---|
| 1 | Sign-up (phone) | Email ka box page par ~1100px neeche hai, yaani pehli screen ke bhi neeche. Upar jobs ka preview aata hai | Naya user pehle form dhoondhega; kuch log yahin chhod denge | Phone par form upar, preview uske neeche ya chhota |
| 2 | Saare forms (phone) | Boxes ka text 14-15px hai | iPhone 16px se chhote box par tap karte hi page zoom kar deta hai | Phone par sab boxes 16px |
| 3 | Job kholne wali sheet (phone) | Phone ka Back dabane par sheet band nahi hoti, poora page peeche chala jaata hai | Android par log Back se hi band karte hain | Back pehle sheet band kare |
| 4 | Job sources (phone) | Cards screen se bahar nikal kar right side se kat rahe hain. Page ~9 screen lamba, 129 buttons/links | Tuta hua lagta hai, aur bahut thakane wala hai | Card ko screen mein fit karein, list chhoti karein |
| 5 | Home aur extension page (phone) | "Add to Chrome" button phone par bhi hai, extension page par wahi main button hai | Phone ke Chrome mein ye install nahi hota | Phone par "Link apne email par bhejein" ya "Start free" |
| 6 | Sign-up (Terms) | Tick zaroori hai, par server par save nahi hota ki kisne, kab aur kaunsi Terms maani | Jhagda ho toh saboot nahi | Sign-up par tareekh + Terms ka version save karein (Google sign-up bhi) |

## B. Uske baad

| # | Kahan | Kya dikha | Kya karein |
|---|---|---|---|
| 7 | Account | Email khud nahi badal sakte, Contact page se likhna padta hai | Naye email par code bhej kar badalne dein |
| 8 | Billing | Payment ki receipt download nahi hoti, maangni padti hai | Har payment ke saamne "Receipt" button. GST wali invoice ke liye pehle CA se poochhein |
| 9 | Resume score aur ATS tools | Box mein Word (.docx) nahi chun sakte, jabki server Word padh leta hai | .docx allow karein, text bhi badlein |
| 10 | Onboarding | Purani .doc file chunne deta hai, phir server mana karta hai | List se .doc hatayein |
| 11 | Onboarding (phone) | Upar ke step wale button apne aap nahi sarakte: step 4 par "4" dikhta hi nahi | Chalu step ko screen mein laayein |
| 12 | Onboarding | 6 steps; step 3 akela 2 screen lamba (CTC, notice, offer, visa...) | Sirf zaroori sawal pehle, baaki "baad mein" |
| 13 | Dashboard (phone) | "Continue where you left off" ka card apne dabbe se bahar nikalta hai | Card ko sikudne dein |
| 14 | Cookie notice (phone) | Login par email aur password ka box dhak deta hai, menu ke links bhi | Phone par 1-2 line ki patli patti |
| 15 | Chhote buttons (phone) | Kai links 16-24px unche: dashboard ka "No", "Check match", "Fix", "Show password", sign-up ke city chips | Tap ki jagah kam se kam 44px |
| 16 | Chhota text (phone) | Dashboard par 27 aur Job sources par 68 jagah text 12px se chhota | Phone par kam se kam 12px |
| 17 | Public pages (phone) | Home 16 screen, extension page 18, ATS page 15 screen lamba | Lambe hisse band (accordion) rakhein, text rehne dein taaki SEO na bigde |

## C. Chhoti cheezein

- Ek hi kaam ke do naam: list mein "Saved", job sheet mein "Shortlist". Ek rakhein.
- Kahin-kahin company ka naam "level-ai" aur source "ashby" jaisa kachcha dikhta hai. "Level AI" jaisa saaf dikhayein.
- Tracker mein "Avg. reply 0d" aata hai. Data kam ho toh "abhi kam data" likhein.
- Settings ka "Full name" khali tha jabki account mein naam tha. Wahan se bhar dein.
- "Job sources" ki bhasha mushkil hai: "Precision Ready", "OR expansion", "zero strict AND gates". Aam user nahi samjhega.
- Do settings pages (Settings aur Account) alag hain; naya user dhoondhega ki kya kahan hai.
- `/auto-apply` par heading nahi hai, aur Resume page par do main headings hain (screen reader ke liye galat).
- `/.well-known/security.txt` nahi hai (security ki galti batane ka standard pata).

## D. Jo pehle se accha hai

- Phone par neeche 5 button wala menu, ek haath se chalta hai. Job sheet ke main buttons neeche fixed hain.
- 320px ke chhote phone par bhi Jobs, job page aur Account mein kuch nahi katta.
- Bina tick sign-up ruk jaata hai aur saaf batata hai kya karna hai. Login na ho toh wahi page yaad rehta hai.
- Khule 22 pages mein koi browser error nahi aaya. Galat pata kholne par sahi 404 page aata hai.
- Live site ka jawab 0.5-0.9 second mein shuru hua; home page ka code ~280 KB (theek hai).
- HTTPS, security headers, data download, account delete, cookie ki manzoori, password badalne par baaki devices logout: sab hai.

## E. Phone par ek badi seema

Form apne aap bharna sirf computer ke Chrome extension mein hai. Phone par user job dekh sakta hai aur resume bana sakta
hai, par company ka form khud bharna padega. Isliye phone par saaf raasta chahiye: "resume tayyar karo -> save karo ->
computer par apply karo", ya resume PDF aur jawab copy karne ke button.

## F. Kya check nahi hua

- Asli iPhone/Android, phone ka keyboard, screen reader, dheema internet.
- iPhone ka zoom (no. 2) box ke size se nikala hai, iPhone par dekha nahi.
- Asli payment, SMS code, Google login, AI se resume banna.
- Onboarding ke step 5 aur 6, dark theme mein mobile, admin (wo sirf computer ke liye hai), extension ki screens.

## Mera sujhaya kram

1. No. 1, 2, 3, 4, 5, 13, 14: phone ka anubhav.
2. No. 6, 9, 10, 11: chhote aur zaroori.
3. No. 7, 8, 12: bade kaam.
