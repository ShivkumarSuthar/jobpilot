# Social Posts Plan

Status: saved for later. Post only after the site is live and the tool links work.

Main pain we solve: **"Apply kiya par call nahi aa raha"**

## Post order

| # | Tool | Hook | Link |
|---|---|---|---|
| 1 | ATS resume checker | "50 jagah apply kiya, ek bhi call nahi?" | /ats-resume-checker |
| 2 | LinkedIn profile checker | "Recruiter aapki profile kyun skip karta hai" | /linkedin-profile-checker |
| 3 | Fake job checker | "Job confirm hai, bas ₹1,500 fee bhejo" 🚩 | /fake-job-checker |
| 4 | Resume keyword checker | "Ek resume, sab jobs pe? Yahi galti hai" | /resume-keyword-checker |
| 5 | Resume score | "Aapka resume market me kitna strong hai?" | /resume-score |
| 6 | Myth vs fact (no tool push) | Job search ke 3 myths | link in bio |

Gap: 2–3 days between posts. After post 6, repeat the cycle with new hooks.

Pin post 1 on every platform.

## ✅ Ready images (in `marketing/`)

| Post | Files | Size |
|---|---|---|
| 1 ATS checker | `post1-ats.png` | 1080x1080 |
| 2 Profile checker | `post2-profile.png` | 1080x1080 |
| 3 Fake job checker | `post3-fakejob.png` | 1080x1080 |
| 4 Keyword checker (carousel) | `post4-keywords-1.png` … `-5.png` | 1080x1350 (4:5) |
| 5 Resume score | `post5-score.png` | 1080x1080 |
| 6 Myth vs fact (carousel) | `post6-myths-1.png` … `-4.png` | 1080x1350 (4:5) |

To change text in posts 2–6: edit `marketing/build.py`, then run `python3 marketing/build.py` (needs google-chrome). All scores, names and messages in the images are made-up examples.
Carousels: upload all slides in order as one Instagram/LinkedIn post. On LinkedIn, a PDF of the slides ("document post") often gets more reach than images.

---

## Post 1: ATS resume checker

Link: `applyalter.in/ats-resume-checker`

### Poster (AI image prompt)

> Clean, modern social media poster, 1080x1080. Left side: a tired young Indian job seeker at night looking at a laptop, the screen shows an email inbox with zero replies. Right side: a big bold Hinglish headline "50 jagah apply kiya… ek bhi call nahi?" Below it a smaller line: "Galti aapki nahi, resume ki ho sakti hai." Bottom: a small resume card with a score "48/100" in orange and a green arrow going to "82/100". Brand colors dark green #12372a, green #3fa66b and off-white #fafbf7, minimal, no clutter, no real logos.

Tip: AI image tools often misspell Hindi/Hinglish text. Generate the image without text and add the headline in Canva.

### Reel / video (15 seconds)

| Time | On screen | Text / voice |
|---|---|---|
| 0–3s | Empty inbox on a phone | "50 jagah apply kiya… ek bhi call nahi?" |
| 3–7s | Red marks on a resume | "Aksar resume me wo keywords nahi hote jo job maangti hai" |
| 7–12s | Resume uploaded to ApplyAlter, score appears | "Free me check karo, kya missing hai" |
| 12–15s | Logo and link | "applyalter.in/ats-resume-checker" |

### Caption

> 50 jagah apply kiya, ek bhi call nahi aaya? 😓
>
> Har baar galti aapki nahi hoti. Kai baar resume me wo skills aur keywords hi nahi hote jo job me maange gaye hain.
>
> Apna resume aur job description daalo, aur free me dekho ki kya missing hai 👇
> applyalter.in/ats-resume-checker
>
> Us dost ko tag karo jo abhi job dhoondh raha hai 🙏

### ✅ Ready poster

Already made: `marketing/post1-ats.png` (1080x1080, brand colors). Source: `marketing/post1-ats.html`. To change text, edit the HTML and re-render:

```
google-chrome --headless=new --no-sandbox --hide-scrollbars --virtual-time-budget=5000 \
  --window-size=1080,1080 --screenshot=marketing/post1-ats.png marketing/post1-ats.html
```

Note: the 48 → 82 score and missing skills are an example, not a real user's result.

### Step-by-step: making the reel (CapCut, free)

**What to record first (on your phone/laptop):**
1. Screen recording A (5 sec): an email inbox with no replies, scrolling slowly. Use a test inbox, not one with real names.
2. Screen recording B (8 sec): ApplyAlter ATS checker: paste a sample resume and a sample job post, click check, the score and missing skills appear. Use a made-up sample resume, not a real person's.
3. Voiceover: record in a quiet room, phone 15 cm from your mouth.

**Voiceover script (about 14 sec, speak naturally):**
> "50 jagah apply kiya, ek bhi call nahi aaya?
> Aksar problem aap nahi, resume hota hai. Job jo skills maangti hai, wo resume me hoti hi nahi.
> Apna resume aur job post daalo, aur free me dekho kya missing hai.
> Link bio me hai."

**In CapCut:**
1. New project → aspect ratio **9:16**.
2. Clip 1 (0–3s): recording A. Add text "50 jagah apply kiya… ek bhi call nahi? 😓" (big, white with dark green box, top third of the screen).
3. Clip 2 (3–7s): recording A zoomed in, or the poster's inbox card. Text: "Problem: resume me wo skills nahi jo job maangti hai".
4. Clip 3 (7–12s): recording B. Text: "Free me check karo 👇". Use "Zoom in" effect on the score.
5. Clip 4 (12–15s): ending card = `post1-ats.png` (place it in the middle on a dark green #12372a background).
6. Audio → add your voiceover. Text → **Auto captions** → Hindi/English, check the spelling of every line.
7. Background music: CapCut's free library, volume 10–15% so the voice is clear.
8. Export: 1080p, 30fps.

### Posting checklist

| Platform | What to upload | Link |
|---|---|---|
| Instagram | Reel + poster as a separate post. Pin the reel. | Bio link `applyalter.in/ats-resume-checker?utm_source=instagram` |
| YouTube Shorts | Same reel. Title: "50 jagah apply kiya, call nahi? Resume check karo #shorts" | Description, `?utm_source=youtube` |
| LinkedIn (personal) | Poster image + caption | First comment, `?utm_source=linkedin` |
| X | Poster + short caption | In the post, `?utm_source=x` |
| WhatsApp status/groups | Poster | `?utm_source=whatsapp` |

Hashtags (Instagram/YouTube, max 5): `#jobsearch #resume #fresherjobs #jobsinindia #careertips`

Before posting:
- [ ] Site is live and the link opens the checker
- [ ] Ran the checker once yourself
- [ ] Captions spelling checked
- [ ] First hour free to reply to comments

---

## Post 2: LinkedIn profile checker

Link: `applyalter.in/linkedin-profile-checker` (Naukri profiles work too)

### Poster (AI image prompt)

> Clean social media poster, 1080x1080. A recruiter's hand quickly scrolling past profile cards on a laptop screen, motion blur on the cards. One profile card in focus with a generic headline "Looking for opportunities | Hardworking". Brand colors dark green #12372a, green #3fa66b and off-white, minimal, no real logos, no real names.

Text to add in Canva:
- Headline: "Recruiter aapki profile skip kyun karta hai?"
- Small line: "Headline me 'Looking for job' likha hai? Yahi problem hai."

### Reel / video (15 seconds)

| Time | On screen | Text / voice |
|---|---|---|
| 0–3s | Fast scrolling profiles | "Recruiter aapki profile pe kitni der rukta hai? Bas kuch second." |
| 3–7s | Bad headline: "Looking for job \| Fresher \| Hardworking" (red cross) | "Is headline me role nahi, skills nahi." |
| 7–11s | Better headline: "Data Analyst \| SQL, Power BI, Excel" (green tick) | "Role aur skills pehle likho." |
| 11–15s | Checker result screen and link | "Apni profile free me check karo" |

### Caption

> Recruiter aapki LinkedIn/Naukri profile kholta hai… aur aage badh jata hai. 😶
>
> Common galtiyan:
> ❌ Headline me sirf "Looking for job" ya "Fresher"
> ❌ About section me role aur skills nahi
> ❌ "Hardworking, passionate" jaise khali shabd
>
> Apna headline, About aur skills daalo, free me dekho kya theek karna hai 👇
> applyalter.in/linkedin-profile-checker
>
> Koi login ya password nahi maangte, sirf text paste karna hai.

---

## Post 3: Fake job checker

Link: `applyalter.in/fake-job-checker`

### Poster

Image: left side a made-up WhatsApp-style scam message (no real person or company), right side the checker's red "High risk 🚩" result.

AI prompt:

> Social media poster, 1080x1080, split screen. Left: a phone showing a chat bubble style job offer message (blank bubble, text added later). Right: a big red warning badge with a flag icon. Dark background, red and green #3fa66b accents, no real app logos, no real names.

Text to add in Canva (left bubble): "Congratulations! Aapka selection ho gaya hai. Joining ke liye ₹1,500 registration fee bhejo."

### Reel / video (15 seconds)

| Time | On screen | Text / voice |
|---|---|---|
| 0–3s | Phone buzzes, "selection" message | "Job lag gayi! …ya nahi?" |
| 3–7s | "₹1,500 fee" part highlighted red | "Asli company kabhi paise nahi maangti." |
| 7–12s | Message pasted into checker, "High risk 🚩" | "Shak ho to 10 second me check karo." |
| 12–15s | Link | "applyalter.in/fake-job-checker" |

### Caption

> "Job confirm hai, bas ₹1,500 registration fee bhejo" 🚩
>
> Ye job nahi, scam hai. Asli company kabhi paise nahi maangti.
>
> Koi offer aaya hai aur shak hai? Free me check karo, 10 second me:
> 👉 applyalter.in/fake-job-checker
>
> Us dost ko bhejo jo abhi job dhoondh raha hai. 🙏

---

## Post 4: Resume keyword checker

Link: `applyalter.in/resume-keyword-checker`

### Poster (AI image prompt)

> Minimal poster, 1080x1080. One resume document being photocopied into many identical copies flying toward different job cards. Dark green #12372a, green #3fa66b and off-white, flat illustration style, no text, no logos.

Text to add in Canva:
- Headline: "Ek hi resume, sab jobs pe bhej rahe ho?"
- Small line: "Har job ke keywords alag hote hain."

### Carousel (5 slides, works better than a reel here)

1. "Ek hi resume sab jobs pe bhejna = sabse common galti"
2. "Har job description me apne keywords hote hain (tools, skills, role ka naam)"
3. "Wo keywords resume me nahi = resume match kam lagta hai"
4. "Job description paste karo → dekho kaunse keywords missing hain"
5. "Free me check karo: applyalter.in/resume-keyword-checker"

### Caption

> Ek resume, 100 jobs. Phir bhi call nahi? 🤔
>
> Har job alag skills maangti hai. Agar wo shabd aapke resume me nahi hain, to resume us job ke liye kamzor dikhta hai.
>
> Job description paste karo, aur free me dekho kaunse keywords missing hain 👇
> applyalter.in/resume-keyword-checker
>
> Note: sirf wahi skills add karo jo aapko sach me aati hain. ✅

---

## Post 5: Resume score

Link: `applyalter.in/resume-score`

### Poster (AI image prompt)

> Poster 1080x1080, a speedometer-style gauge on a resume card, needle in the middle zone. Dark green #12372a, green #3fa66b and off-white, clean flat design, no text, no logos.

Text to add in Canva:
- Headline: "Aapka resume market me kitna strong hai?"
- Small line: "Role, experience aur city ke hisaab se score."

### Reel / video (12 seconds)

| Time | On screen | Text / voice |
|---|---|---|
| 0–3s | Gauge needle shaking | "Aapka resume 100 me se kitna?" |
| 3–8s | Role, experience, city entered | "Recent job posts se compare hota hai." |
| 8–12s | Score and link | "Free me apna score dekho" |

### Caption

> Aapka resume aapke role ke liye kitna ready hai? 📊
>
> Role, experience aur city daalo. Hum recent job posts se compare karke batate hain kya strong hai aur kya missing hai.
>
> Free score 👇
> applyalter.in/resume-score

---

## Post 6: Myth vs fact (trust post, no hard sell)

Format: carousel, 4 slides. Purpose: give value without asking for a click, so people follow the page.

1. "Job search ke 3 myths 👇"
2. "Myth: Zyada apply = zyada calls. Fact: Sahi jobs pe, sahi resume ke saath apply karna zyada kaam aata hai."
3. "Myth: Lamba resume = accha resume. Fact: Freshers ke liye 1 page kaafi hai."
4. "Myth: Fee dene se job pakki. Fact: Asli company kabhi paise nahi maangti."

Caption:

> Save karo, aur us dost ko bhejo jo abhi job dhoondh raha hai. 📌
> Free tools: link in bio

---

## Rules

- Don't use made-up stats (e.g. "75% resumes get rejected by ATS"). There's no solid source for numbers like that.
- Run each tool on your own resume or a sample once before posting.
- One post = one problem + one free fix.
- Example messages/profiles in images must be made up: no real person, company or app logo.
- Reply to every comment in the first hour; ask people to comment their role and answer with one tip.

---

# Marketing kit

Add `?utm_source=<platform>` to every link (instagram, youtube, linkedin, x, whatsapp, reddit, quora, college).

## ✅ Profile images (in `marketing/brand/`)

| Where | File | How to upload |
|---|---|---|
| All platforms: profile photo | `profile-photo.png` | Platforms crop it to a circle; the logo stays inside |
| LinkedIn company page | `linkedin-company-banner.png` | Page → Edit → Cover image |
| Founder's personal LinkedIn | `linkedin-personal-banner.png` | Profile → camera icon on the background |
| YouTube | `youtube-banner.png` | Customise channel → Branding → Banner. Text sits in the safe area, so it shows on phone, TV and desktop |
| X | `x-header.png` | Edit profile → Header |
| Instagram highlights | `highlight-resume.png`, `highlight-fake-jobs.png`, `highlight-linkedin.png`, `highlight-tips.png` | Add a story → add to highlight → Edit cover. Type the name (Resume, Fake jobs, LinkedIn, Tips) in Instagram |

To change text: edit `marketing/brand.py` and run `python3 marketing/brand.py`.

## Profile bios

Handle: same everywhere if free (e.g. `@applyalter`). Profile photo: logo. Bio link: `applyalter.in`.

**Instagram** (150 chars)
> Apply kiya, call nahi aaya? 📩
> Free tools: ATS resume check, fake job check, LinkedIn profile check 🇮🇳
> 👇 Try free

**YouTube** (channel description)
> ApplyAlter helps Indian job seekers get more interview calls. Short videos on resume mistakes, fake job scams and LinkedIn tips, plus free tools to check your resume against any job description. New Shorts every week.
> Free tools: applyalter.in

**LinkedIn company page** (tagline + about)
> Tagline: Free tools to get more interview calls in India
> About: ApplyAlter is a job search assistant for Indian job seekers. Check your resume against a job description, find missing keywords, spot fake job offers and improve your LinkedIn or Naukri profile. Core checks are free.

**X**
> Helping Indian job seekers get more interview calls. Free ATS resume checker, fake job checker, LinkedIn profile checker. Tips on resumes and job scams.

**Founder's personal LinkedIn headline**
> Founder, ApplyAlter | Building free tools so Indian job seekers get more interview calls

## College / TPO email template

Send to placement cell (TPO) emails from the college website. Personalise the first line. Max 20–30 emails a day from a normal inbox, not bulk.

Subject: Free resume checker for [College name] students

> Dear [TPO name / Placement Cell team],
>
> I'm [Your name], founder of ApplyAlter. We've built free tools that help students prepare for placements:
>
> - **ATS resume checker:** paste a job description and see what the resume is missing
> - **Fake job checker:** check if a job offer message looks like a scam
> - **LinkedIn/Naukri profile checker:** quick tips to improve a profile
>
> These are free for students. No payment is needed for these checks.
>
> If useful, you could share this link with your final-year students: applyalter.in/ats-resume-checker?utm_source=college
>
> I'd also be happy to run a free 30-minute online session on "Resume mistakes that stop interview calls" for your students.
>
> Thank you,
> [Your name]
> Founder, ApplyAlter
> [Phone] | applyalter.in

Follow-up after 5–7 days (one time only):
> Hi [name], just following up on the free resume tools for your students. Happy to share a short demo or run a session whenever convenient.

## ✅ Founder story post: FINAL (personal LinkedIn)

Based on the real story: a friend has been job hunting for 6 months with no calls; other friends said the same, and that's how ApplyAlter started.
Ask the friend before using his name. If he says no, write "mera ek dost" instead of the name.
Image: your own real photo (at your desk/laptop) works best. Second option: `marketing/brand/linkedin-personal-banner.png`.

**Hinglish version**

> Mera dost Kartik pichhle 6 mahine se job dhoondh raha hai.
>
> Jab bhi baat hoti, ek hi line:
> "Bhai, apply to kar raha hoon… par call hi nahi aa raha."
>
> Phir maine baaki doston se poocha.
> Jawab wahi tha. Same line. 😶
>
> Tab laga ki ye ek insaan ki problem nahi hai.
> Hazaron log roz apply kar rahe hain aur unhe pata hi nahi ki call kyun nahi aa rahi.
>
> Wahin se ApplyAlter shuru hua.
>
> Abhi isme free tools hain:
> ✅ Resume ko job post se match karo, dekho kya missing hai
> ✅ Fake job offer check karo
> ✅ LinkedIn/Naukri profile check karo
>
> Ye abhi shuruaat hai, aur main aap logon se seekhna chahta hoon.
> Agar aap bhi job dhoondh rahe ho, ek baar try karo aur comment me batao: kya kaam ka laga, kya bekaar.
>
> Aur agar aapka bhi koi "Kartik" hai, ye post usse share kar do. 🙏
>
> Link pehle comment me 👇

First comment: `applyalter.in?utm_source=linkedin`

**English version** (if most of your LinkedIn network writes in English)

> My friend Kartik has been looking for a job for 6 months.
>
> Every time we talk, it's the same line:
> "I keep applying… but I'm not getting any calls."
>
> So I asked my other friends.
> Same answer. Same line. 😶
>
> That's when I realised this isn't one person's problem.
> Thousands of people apply every day without knowing why the calls don't come.
>
> That's how ApplyAlter started.
>
> Right now it has free tools to:
> ✅ Match your resume to a job post and see what's missing
> ✅ Check if a job offer looks like a scam
> ✅ Check your LinkedIn/Naukri profile
>
> It's early, and I want to learn from you.
> If you're job hunting, try it once and tell me in the comments what helped and what didn't.
>
> And if you know a "Kartik", share this with him. 🙏
>
> Link in the first comment 👇

## Founder story post: TEMPLATE (old, for reference)

Fill the [brackets] with REAL details only. Don't invent a story.

> [Kitne] baar apply kiya. Call aaye: [kitne / zero].
>
> [Ye aapke ya aapke dost/bhai ke saath hua: 2–3 line ki asli kahani.]
>
> Baad me samajh aaya ki problem skills ki nahi thi. Resume us job ke hisaab se likha hi nahi tha. Job me jo skills maangi thi, wo resume me thi hi nahi.
>
> Isliye maine ApplyAlter banaya.
>
> Abhi isme free tools hain:
> ✅ Resume ko job description se match karo, dekho kya missing hai
> ✅ Fake job offer check karo
> ✅ LinkedIn/Naukri profile check karo
>
> Abhi shuruaat hai, aur main aapse seekhna chahta hoon.
> Agar aap job dhoondh rahe ho, ek baar try karo aur comment me batao kya accha laga, kya bekaar.
>
> Link pehle comment me 👇

Tips: put the link in the first comment (LinkedIn shows posts with outside links to fewer people). Post Tue–Thu morning, 8–10 AM. Reply to every comment.
