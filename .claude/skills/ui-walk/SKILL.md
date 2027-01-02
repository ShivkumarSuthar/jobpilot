---
name: ui-walk
description: Clicks every menu and tab of the ApplyAlter website in a real browser and reports what a person would notice (menus that vanish into a skeleton, no active tab, full reloads, crashes, sideways scroll, endless loading). Use after any change to navigation, layout, page loading or a shared component, and before saying a screen is done.
---

# Walk through the app

The user must never be the one who finds these (2027-01-02: no active tab on Account, the whole page turned into a
skeleton when only the right side had to load).

1. Needs: local Postgres on 5433 (`npm run db:local`) and the website on 3000 (`npm run dev`). Use the running ones.
2. Example backend, in the background, from `backend/`: `.venv/Scripts/python ../.claude/skills/ui-walk/server.py`
   Port 8001, its own database `applyalter_walk` (emptied at each start), no keys: no email, SMS or AI. The website stays
   as it is; the browser sends only its `/api` calls there. The developer's own data is never touched. Stop it at the end.
3. From this folder (Git Bash: `export MSYS_NO_PATHCONV=1`), one at a time (the computer is short of memory):
   - `node walk.cjs user desktop light`, `node walk.cjs user phone dark`, `node walk.cjs admin desktop light`, `node walk.cjs new desktop light`
   - one page only: add `only=/settings`; pictures: add `shots=<folder>`
   - `node cases.cjs`: back button, links to another part of the open page, unsaved changes
   - `node buttons.cjs user desktop light`: presses every button inside each page and checks the popups, drawers and menus
   - `node public.cjs`: every public page and link, signed out, at three sizes (about 10 min with the dev server)
   - `node speed.cjs`: how long a click takes until the address changes, the page is there and everything is loaded
     (`lag=120` ms is added to each request; `site=` for a built copy). Address and page must change together.
4. Look at the pictures too: the walker can't see ugly: that is the `layout-judge` skill. Then fix the cause for every page that has it, and walk again.

Don't trust "0 findings": look at the number of pages and clicks it prints, and at a picture. It once said 0 because no
page had opened. When the user finds something it missed, add that check to `inspect`/`watch` or a case first, see it
fail, then fix it.

What a page change must do: the top bar, the menu that was clicked and the title it shares stay; only the part that
changes loads (`AppRouteViewport`, `SettingsFrame`, `pageKey` in `lib/settingsNav.ts`); one item of the main menu is
always marked; typed text is never lost without asking.
