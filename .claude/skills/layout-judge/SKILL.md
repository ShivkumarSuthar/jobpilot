---
name: layout-judge
description: Judges whether an ApplyAlter screen is laid out well, with a fixed yardstick (10 questions, measured numbers, the "move it" test, comparison with how strong products solve the same screen) instead of a feeling. Use before calling any screen good or premium, when the user says a screen looks odd or empty, and before drawing samples for a redesign.
---

# Is this screen really well made?

"No bugs" is not "good". The user (2027-01-02): "how can you call something right if you have no base to compare with?"
Never say a screen is fine without the score below and the reason for it.

## 1. Say what the screen is for (before looking)
One sentence: who comes here, with which question, and what they do next. E.g. Jobs: "Which of these should I apply to
first?" -> open one. If that takes two sentences, the screen does two jobs: that is the first finding.

## 2. Look, then measure
`node measure.cjs [page,page] [desktop|phone] out=<folder>` (example backend of the `ui-walk` skill must run). It saves each
page whole, a small blurred copy (the squint picture), and prints numbers. Look at the blurred one FIRST: what stands out
there is what the page says is important. Write it down, then compare with step 1.

## 3. Ten questions, 0 / 1 / 2 points each
| # | Question | Good (2) | Bad (0) |
|---|---|---|---|
| 1 | Does the strongest thing = the next step? | the blurred picture shows the one answer or button from step 1 | a number, a tip or decoration is strongest; or two or more equal ones |
| 2 | Is the answer on the first screen? | real content starts above 35% of the window; no scrolling for the next step | title, filters, notes and tabs fill the first half |
| 3 | Is each button beside the thing it acts on? | same row or directly under, gap < 320px | the eye must cross an empty row (`far pairs`), or the button sits on top while the thing is below |
| 4 | Is the space doing something? | gap inside a group < gap between groups (about 1:2); no hole over 12% of the content area | holes beside a short card, a card stretched to match its neighbour, half a row empty |
| 5 | Do things line up? | at most 4 left edges that matter | every block starts somewhere else |
| 6 | Is the order of importance readable? | at most 5 text sizes; title > value > label without reading | all the same size, or everything bold |
| 7 | One filled button, accent colour rare? | 1 filled button in view | 2 or more, or green used as decoration |
| 8 | Same thing, same place? | same kind of row, filter, title and button sits where the sister pages have it | each page invents its own |
| 9 | Could something go? | nothing is said twice; each word helps to decide | a fact shown twice, a help line that repeats the title, controls nobody needs yet |
| 10 | Does it hold with little and with much? | good with 0, 1 and 60 items, long names, phone | made for the perfect example only |

18-20 = leave it alone. 14-17 = fix the named points, keep the layout. Under 14 = the layout is wrong: draw it new.
A 0 on question 1, 2 or 3 is never "fine", whatever the sum.

## 4. The "move it" test (what a designer does with the eyes)
For the main button and every block that lost a point, name TWO other places it could be (beside the title, at the end of
the row, under the thing, in the list itself, behind a menu, gone) and what each costs: distance, attention, a line of
height. Keep the best, also when that is where it is now. Same for text: shorter, as a value instead of a sentence, gone.
Nobody is allowed to write "looks better" as the reason; the reason is one of the ten questions.

## 5. Compare with a solved example
What kind of screen is it? Take the matching row; a difference needs a reason.
| Kind | How strong products do it |
|---|---|
| Work list (Jobs) - Linear, Gmail, Superhuman | rows start almost at the top, one thin filter line, whole row opens, actions appear on the row, 10+ rows on a laptop, details open beside the list |
| Start page (Dashboard) - Linear inbox, Stripe home | one "do this now" first, numbers small in one band, lists with a link to the full page; never two places for one job |
| Board or pipeline (Tracker) - Trello, HubSpot, Greenhouse | stages as columns or groups with counts, empty stages small, next date on each card |
| One thing (Job page) - Stripe payment, Linear issue | wide main column for the thing, narrow side column for facts and state, the button stays in view |
| Settings - Stripe, Notion, Vercel | menu left, form max about 720px wide, label above the field, Save beside what changed, a changed page says so |
| Tool (Resume) - Notion, Canva | the document in the middle and large, controls around it, result of a change visible at once |
| Price or account | plan and balance as one fact, one way to buy, history as a plain table |
These come from knowing the products, not from a login of ours: say so when it matters. Look rules of the brand itself: CLAUDE.md "Look".

## 6. Then
- Small (order, distance, holes, double words): fix it, measure again, show before and after.
- A new layout: PNG samples first (2-3, real size, real data of the example account), the user picks, then code.
- Report per screen: score before -> after, the one biggest reason in one line. No score without a picture looked at.
