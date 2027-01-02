---
name: extension-scope
description: Decides whether a feature or screen belongs in the ApplyAlter Chrome extension or on the website. Use before adding, moving or redesigning anything in frontend/extension, and when the extension feels overfilled.
---

# Extension or website?

The user (2027-01-02): the extension had every feature twice; a picture of all its old screens with six taken away is not an answer.
Start from nothing and let each thing earn its place. Never start from the list of screens that exist.

## 1. The one question
"Does this need the page that is open beside it?" Reading it, filling it, or telling the user what to press on it = extension.
Everything else = website, even when it is already built in the extension.

## 2. Then, for what stays
| Question | If not |
|---|---|
| Is it needed in the middle of one application (about ten minutes)? | website |
| Can it be a line on a screen that is there already? | only then a screen of its own |
| Does the user decide something here? | do it without asking, show the result |
| Is the button itself the question? | no popup in front of it |

## 3. What a link to the website owes
- It opens the exact place (this job's resume, not the dashboard), and that place exists: check the route and the component first.
- The box still knows the job when the user comes back. Nothing in the middle of an application is sent away.
- What only the extension had is built on the website BEFORE it is taken out of the extension.

## 4. Before showing it
- Count: screens before -> after, and name what went where. Less than half gone = you moved furniture, think again.
- Draw the new screens, not the old ones with parts missing. Score them with `layout-judge`. One button colour everywhere.
- Say what it costs (a tab change loses people) and which earlier decision of the user in CLAUDE.md it turns around. PNG, yes, then code.
