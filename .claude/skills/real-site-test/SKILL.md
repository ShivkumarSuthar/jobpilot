---
name: real-site-test
description: Tests what the ApplyAlter extension does on LinkedIn, Naukri and Indeed on the REAL pages (saved once by the user on this computer) instead of pages written from memory. Use before saying anything on those sites works, after every change to setup.js, profile.js, alerts.js, connect.js or followup.js, and when the user sends a screenshot of one of those sites.
---
# Tested on the real page, or not tested

The user (2027-01-02): "I see the problems only because I send screenshots. Test it yourself." Every fault on LinkedIn that week came from test pages
written from memory. So: "it works on <site>" may only be said for a page that is in a recording and was replayed. Otherwise say "not checked on the real site".

Never log in to these sites, never open them with an automated browser (the user's account can be banned). Pages come from the user's own browser only.

## 1. Record (the user, once per site, or when a site changed)
1. Claude: `node .claude/skills/real-site-test/catch.cjs` in the background.
2. User: chrome://extensions -> Load unpacked -> `.claude/skills/real-site-test/recorder` (once), or its ↻ later: it records at once ("REC" on its icon). Then use the sites as usual with
   ApplyAlter beside it. Its switch on chrome://extensions stops it. "!" on the icon = catch.cjs isn't running.
It saves by itself whenever the page changes: the page as drawn + a picture, in `dist/real-pages/<time>/` (not in git, never sent anywhere, never put in a
test file as it is: it holds the user's own data). Messages, notifications, log-in pages and passwords are never saved.

## 2. Replay (Claude, as often as needed)
`node .claude/skills/real-site-test/replay.cjs` = every page with what we read there. For a page: look at its .jpg first, write down what a person sees
(which job, which switch is on, which city), then compare with the answer. Every difference is a fault, also one nobody complained about.
One page: `replay.cjs 012 alertPage '{"kind":"set","place":"Bengaluru"}'`; for an open edit box `setupPage` / `profileStep` with the step's arguments.

## 3. Report, then fix
First a list for the user: page, what stands there, what we did, why. Then fix (after their yes), replay ALL pages again, not only the broken one.
Put a small copy of the page's structure with made-up names into the site's test file, so it stays fixed.
What can't be seen in a saved page: what happens after a press. That needs a recording of the page after it. Say which steps were never recorded.

## Without a recording yet: Naukri
`node .claude/skills/real-site-test/naukri-copy.cjs` = a copy of Naukri's profile (lazy parts, key skills, career profile, the Pro advert) gone through from start to end. Run it after a change to
`profileStep`, `setupPage`, `readSetupPage` or `closeAd`. It is built from screenshots and public scripts: a pass is not "works on Naukri". Employment, education, summary and alerts aren't in it.
