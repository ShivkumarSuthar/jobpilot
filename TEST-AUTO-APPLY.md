# Test: Auto apply

Nothing here presses Submit. On real company forms, stop before Submit unless you really want the job.

## 1. Automatic tests

From the project root:

```
npm run db:local
cd backend
.venv\Scripts\python.exe -m pytest tests/auto_apply tests/test_catalog.py tests/test_job_coverage.py tests/test_quota.py tests/test_sources.py tests/test_core.py
cd ../frontend
npm run test:auto-apply
npm run test:autofill
npx tsc --noEmit
```

All must pass. Then the full `npm test` once, because `db.py`, `api.py` and `scheduler.py` changed.

## 2. Set up

1. `npm run dev`.
2. Chrome -> `chrome://extensions` -> Developer mode -> Load unpacked -> `frontend/extension` (or reload it). Version must be 3.14.0.
3. Log in as an admin with a resume and at least 10 new jobs. Turn "user mode" on and off once: the tab must stay visible or hide without an error.

## 3. Switch

| Step | Expected |
|---|---|
| Normal user, switch off | No "Auto apply" in the website menu or the extension; `/auto-apply` says it isn't open yet |
| Admin, switch off | Both are visible |
| Admin -> Settings -> AI -> Auto apply -> On, save; the normal user reloads | Both are visible for the user |

## 4. Website, `/auto-apply`

| Step | Expected |
|---|---|
| First visit | "Roles & skills" is filled from the resume |
| Remove all roles, Save | A popup asks for one role |
| Correct it, Save | "Today" opens with "0 of 15 applications sent today" |

## 4b. From the first list

| Step | Expected |
|---|---|
| New account, "Finish & find my jobs", wait for the list | A popup asks "Start auto apply with your N jobs?" |
| Not now | The list stays, with a "Start auto apply" button |
| Start | The ApplyAlter box opens on the page by itself on Auto apply and gets 5 jobs ready; the first form opens when its resume is done |
| The same without the extension | The popup offers "Add to Chrome" |

## 5. The box on the page

| Step | Expected |
|---|---|
| Click the ApplyAlter icon on any job page, click again | The box opens at the top right, the second click closes it |
| Open a Lever or Greenhouse job without clicking anything | A small "Open ApplyAlter" button at the bottom right; × hides it on that site. Never on LinkedIn |
| – in the box, then go to the next page | It stays folded as a small button; a click opens it, the job is still there |
| Follow the job's Apply link (same tab or a new one) | The box is on that page too, with the same job |
| Auto apply -> Start | "Getting your best jobs ready" with 5 jobs. A job AI scores low is listed under "Left out" and gets no resume |
| Wait | The first ready job opens in a tab, its Apply link is followed, the form fills by itself |
| The page has an Apply button (not a link), or wants a login | The box says "Press Apply on the page" / "wants you to log in"; it fills once the form opens |
| Look at another tab while a form is filled | "This job's form is in another tab" with "Go to the form"; no fill buttons |
| Open another company's form in the job's tab | "Is this the right job?", nothing is filled |
| Skip this job | The next ready job opens, the box moves to its tab |
| Fill the form on Greenhouse, Lever, Ashby and Zoho Recruit | Fields right, resume attached, personal questions empty, Submit NOT pressed |
| Set a low spark limit | It stops at the limit and says so |
| Submit one test application (your own test posting) | Proof under "Sent today", job is Applied in the Tracker once, the next job opens after 5 seconds ("Stay here" stops it) |
| Mail the hiring team, plan a follow-up | It is listed under Follow-ups; "They answered" stops it |
| Log out in the middle, log in as another account | Nothing of the first account is shown |

## 6. Report back

For each failed row: the site, the job link, a screenshot and Admin -> Errors -> Copy details.
