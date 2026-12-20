# Test: Invite a friend (referral)

Local: `npm run db:local`, `npm run dev:api`, `npm run dev:web`. Use two browsers (or one normal + one incognito).

## 1. The invite link
1. Browser A: log in, open **Account**. The "Invite friends, get sparks" card is open near the top.
2. The link looks like `http://localhost:3000/?ref=ABC2345`. **Copy link** shows "Invite link copied".
3. **Share**: on a phone it opens the share sheet; on a laptop it opens WhatsApp Web with the message filled in.
4. The line under it says "No friends have joined with your link yet."

## 2. Friend signs up
1. Browser B (logged out): open the copied link. Then go anywhere on the site (pricing, sign up).
2. Sign up with a new account (email or Google).
3. Before verifying the mobile number, nobody gets sparks yet.
4. Verify the number (dev mode: the code is in the server log / Admin -> Site).
5. B's **Sparks history** shows "+50 Invite bonus: Joined with <A's name>'s invite".
6. Browser A: refresh **Account**. It shows "1 joined · 1 verified · 50 sparks earned", the history has "+50", and the
   bell shows "<B's name> joined with your invite: +50 sparks".

## 3. Things that must NOT pay
- A opens their own link and signs up again with the same account: nothing happens.
- An account older than 2 days opens someone's link: no link, no sparks.
- B refreshes many times: the bonus is given only once.
- Admin -> Sparks -> "Invite a friend" set to Off: the Account card and the extension row say nothing / "Invites
  are paused", and no new bonuses are paid.
- Set "Most bonuses per user a month" to 1 and invite a second friend: the friend still gets sparks, A gets a bell
  note saying the monthly limit was reached, and no sparks.

## 4. Extension
1. Me tab -> **Invite friends**: shows the same link, **Copy link** and **Share on WhatsApp** (opens a new tab).

## 5. Admin
- Admin -> Sparks: "Invite a friend" card (On, sparks for each, monthly limit). Changing the values and pressing
  Save keeps them after a reload.
