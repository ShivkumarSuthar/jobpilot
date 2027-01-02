# Deploying ApplyAlter

**Live setup (2026-12): [C. Oracle Free + Vercel + GitHub Actions](#c-oracle-free--vercel--github-actions-auto-deploy-private-repo-supported)**
(API + Postgres on Oracle in `api` mode, web app on Vercel). B (Render + Neon, `render.yaml`) is **legacy and not
used**; it is kept only for reference.

There are two ready ways to run ApplyAlter for real users. Pick one:

| | **A. One server with Docker** | **B. Render + Vercel + Neon (legacy, unused)** |
|---|---|---|
| What runs where | API, web app, HTTPS (Caddy) and daily backups on one Linux server | API on Render, web app on Vercel, database on Neon Postgres |
| Database | Postgres 17 in its own container (Docker volume) | Neon Postgres (`DATABASE_URL`) |
| Cost to start | A small VPS (2 GB RAM) | Free plans (the API sleeps when idle) |
| Daily search | Built-in scheduler | An outside cron calls `/api/cron/daily` |
| Files | `docker-compose.yml`, `deploy/` | `render.yaml` |

Both use the same code. Nothing extra has to be installed for resume and cover-letter PDFs: the fonts ship in
`backend/agent/fonts` and the PDF packages (fpdf2, HarfBuzz) are in `backend/requirements.txt`.

## What you need (both ways)

- A **domain**.
- **Resend** (account emails: confirmation, password reset) and **Brevo** (daily matches, reminders,
  announcements), both with your domain verified. See [Email: Resend and Brevo](#email-resend-and-brevo).
- An **AI key**: Anthropic (Claude) or Google AI Studio (Gemini). Set a monthly spend limit there.
- Optional keys for job sources: Adzuna and Jooble (free), JSearch (RapidAPI, paid), Serper (recruiter and alumni
  search, paid).
- For selling coins: a **Razorpay** account (see [Payments](#payments-coin-packs)).

All keys, the email setup, Razorpay and OAuth apps are entered in the **admin panel** after the first login, and
stored encrypted. The server environment only needs a few settings (below).

---

## A. One server with Docker

One command starts Postgres, the API, the web app, HTTPS with automatic certificates, and daily database backups.

### A1. The server

- Linux (Ubuntu 22.04 / 24.04), **2 GB RAM**, 1-2 CPUs, 25 GB disk. Enough for a few hundred active users.
- The domain's `A` record (and `www`, if you want it) pointing at the server's IP.
- Ports **80** and **443** open.

Install Docker:

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # log out and back in after this
```

### A2. Configure

Copy the project folder to the server (for example to `/opt/applyalter`), then:

```bash
cd /opt/applyalter
cp backend/.env.example backend/.env
cp deploy/.env.example deploy/.env
```

**`deploy/.env`** (read by `docker-compose.yml`):

| Setting | Value |
|---|---|
| `DOMAIN` | Your domain, e.g. `applyalter.in`. Also used as the site's public address in page metadata and the sitemap |
| `POSTGRES_PASSWORD` | The database password: `openssl rand -hex 24` (letters and digits only, it goes inside a URL). Set it once: the database keeps the password it was first started with. The database is not reachable from outside the server |
| `ACME_EMAIL` | Your email, for Let's Encrypt certificate notices |
| `CHROME_STORE_URL` | Optional. The extension's Chrome Web Store listing, once it's published |

**`backend/.env`**:

| Setting | Value |
|---|---|
| `ADMIN_EMAILS` | Your email (comma-separate several). Only these accounts become admin; nobody is admin automatically |
| `APP_SECRET` | Recommended. `openssl rand -hex 32`. Left empty, one is generated in the data volume. **Keep a copy off the server**: without it, backups' saved keys can't be decrypted and everyone is logged out |

`DATABASE_URL` (the `db` container), `COOKIE_SECURE`, `APP_URL` and the data folder (`/data`, a Docker volume
holding `secret.key`) are set by `docker-compose.yml`. Don't put `DATABASE_URL` in `backend/.env`: the compose
value wins anyway.

### A3. Start and check

```bash
docker compose --env-file deploy/.env up -d --build
docker compose ps                              # all "Up", db and backend "healthy"
curl -s https://your-domain/api/health         # {"ok": true, ...}
```

The first start takes a minute while Caddy gets the certificate. Then open `https://your-domain` and **sign up with
an `ADMIN_EMAILS` address**: that account is the admin. To make an admin later:
`docker compose exec backend python -m agent.admin_cli add you@example.com` (`list` and `remove` work too).

Then set up the [admin panel](#after-the-first-login-admin-panel).

### A4. Backups

The `backup` service (`deploy/backup.sh`) makes a `pg_dump` of the database every day into `./backups`
(`app-YYYYmmdd-HHMMSS.dump`). Each dump is checked with `pg_restore --list` before it gets its final name, and
dumps older than 14 days are deleted. `docker compose logs backup` shows each one written (or `BACKUP FAILED`).
A server can die with its disk, so **copy `./backups` off the server** too:

```bash
# from your own computer, daily (cron) or weekly
rsync -az user@server:/opt/applyalter/backups/ ~/applyalter-backups/
```

#### Off-site backups (rclone) and alerts

The `backup` service can copy each dump off the server itself and tell you when a backup fails. Everything is set
in `deploy/.env` (read by the backup service; see `deploy/.env.example`), nothing to install on the host: the
service installs `rclone` and `curl` into its own container the first time they are needed.

1. **A bucket.** Cloudflare R2 (10 GB free), Backblaze B2 or OCI Object Storage (S3-compatible). Make a private
   bucket (e.g. `applyalter-backups`) and an API token that can only write to it. Add a **lifecycle rule** on the
   bucket that deletes objects older than 30 days: the script only adds files there, it never deletes remote ones.
2. **The remote, as rclone environment config** in `deploy/.env` (here an R2 remote called `r2`):
   ```bash
   RCLONE_REMOTE=r2:applyalter-backups
   RCLONE_CONFIG_R2_TYPE=s3
   RCLONE_CONFIG_R2_PROVIDER=Cloudflare
   RCLONE_CONFIG_R2_ACCESS_KEY_ID=...
   RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=...
   RCLONE_CONFIG_R2_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
   RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
   ```
   For B2 or another provider, run `rclone config` once on any machine (install: `curl https://rclone.org/install.sh
   | sudo bash`, or `sudo apt install rclone`), then turn each `key = value` of that remote in
   `~/.config/rclone/rclone.conf` into `RCLONE_CONFIG_<REMOTE NAME>_<KEY>=value`. Check it from a machine with
   rclone and the same settings: `rclone lsd r2:` lists the bucket.
3. **Alerts.** `BACKUP_ALERT_URL` gets a POST with a plain-text message when a dump or its upload fails (an
   [ntfy.sh](https://ntfy.sh) topic URL for phone notifications, or a healthchecks.io `.../fail` URL).
   `HEALTHCHECK_PING_URL` gets a GET after every good backup: make a healthchecks.io check with a 1-day period and
   a few hours' grace, and it emails you when backups stop altogether (container gone, server down).
4. Apply: `docker compose --env-file deploy/.env up -d backup` (Oracle `api` mode: add
   `-p applyalter -f deploy/docker-compose.api.yml`), then `docker compose logs -f backup` shows
   `backup written` and `backup uploaded`. After a failure the service tries again in an hour.

A one-off backup with the same checks, upload and alerts (from cron or before risky work), exits non-zero on
failure:

```bash
# crontab -e on the server: an extra backup at 03:30 every day, logged next to the dumps
30 3 * * * cd /opt/applyalter && docker compose -p applyalter -f deploy/docker-compose.api.yml --env-file deploy/.env run --rm --no-deps -T -e ONCE=1 backup >> backups/cron.log 2>&1
```

Restore from the bucket: `rclone copy r2:applyalter-backups/app-YYYYmmdd-HHMMSS.dump ./backups/` (or download it
in the provider's console), then the restore commands below.

A backup right now (before an update, say):

```bash
docker compose --env-file deploy/.env exec -T db pg_dump -U applyalter -Fc applyalter > backups/manual-$(date +%F).dump
```

Restore (stops the app for a minute; the dump replaces what is in the database):

```bash
docker compose --env-file deploy/.env stop backend backup
docker compose --env-file deploy/.env exec -T db pg_restore -U applyalter -d applyalter --clean --if-exists --no-owner \
  < backups/app-YYYYmmdd-HHMMSS.dump
docker compose --env-file deploy/.env start backend backup
```

Keep `APP_SECRET` (or the data volume's `secret.key`) separately from the backups: saved API keys in a dump are
encrypted with it.

### A5. Updating

```bash
cd /opt/applyalter
# replace the code with the new version, then:
docker compose --env-file deploy/.env up -d --build
```

Run the tests before (`npm test` on your machine). Database changes (new tables and columns) are applied
automatically when the API starts. Users get the new extension from `/extension/download`, or from the store
after you publish it ([Chrome extension](#chrome-extension)).

Logs: `docker compose logs -f backend` (or `db`, `frontend`, `caddy`, `backup`).

---

## B. Render + Vercel + Neon

> **Legacy / unused.** This is not how ApplyAlter runs today (see C). `render.yaml` and this section are kept only
> for reference and are not kept in step with the live setup: don't follow them for production.

The API runs on Render (Docker, Singapore), the web app on Vercel, the database on Neon. The browser only talks
to Vercel; Vercel forwards `/api/*` to Render.

### B1. Neon (database)

Create a project in the Singapore region (`aws-ap-southeast-1`) and copy its connection string
(`postgresql://...?sslmode=require`). The tables are created on the API's first start.

### B2. Render (API)

New → **Blueprint** → this repository. `render.yaml` creates the `applyalter-api` web service. Set:

| Variable | Value |
|---|---|
| `DATABASE_URL` | The Neon connection string |
| `ADMIN_EMAILS` | Your email |
| `APP_URL` | `https://your-domain` (the blueprint has `https://applyalter.in`; change it for another domain) |

Already set by the blueprint: `APPLYALTER_ENV=production`, `APP_SECRET` and `CRON_SECRET` (generated: **copy
`APP_SECRET` somewhere safe**), `COOKIE_SECURE=true`, `PROXY_HOPS=2` (Vercel and Render both add to
`X-Forwarded-For`), and the data folder in `/tmp`. The `/tmp` folder is wiped on every restart; that's fine here
because the database is on Neon and the secret is in the environment. The API **refuses to start** in
production if either is missing, rather than lose data on the next restart.

Check `https://applyalter-api.onrender.com/api/health` (your service's address).

### B3. Vercel (web app)

New project → this repository, **Root Directory `frontend`** (Next.js is detected). Environment variables, for
Production (they are read at build time, so redeploy after changing them):

| Variable | Value |
|---|---|
| `BACKEND_URL` | The Render service's address, e.g. `https://applyalter-api.onrender.com` |
| `NEXT_PUBLIC_SITE_URL` | `https://your-domain` (page metadata, sitemap, share previews) |
| `NEXT_PUBLIC_CHROME_STORE_URL` | Optional: the extension's store listing, once published |

Add your domain in Vercel → Domains and point DNS as it says. Open `https://your-domain` and sign up with an
`ADMIN_EMAILS` address. To make an admin from your computer: `npm run admin:prod -- add you@example.com` (needs
`backend/.env.production` with the Neon `DATABASE_URL`).

### B4. Daily search and reminders (cron)

The free Render plan sleeps, so its built-in scheduler can't be trusted to wake up at 6 AM. Use an outside cron
(cron-job.org is free):

- **POST** `https://your-domain/api/cron/daily`, header `X-Cron-Secret: <CRON_SECRET from Render>`, every
  **5-10 minutes**. Each user picks the hour their daily list should be ready by, and their search starts at a fixed
  minute in the hour before it; every call starts the searches that are due (each user once a day) and sends the
  reminder emails. With 15 minutes between calls a list can arrive a few minutes after the chosen hour.

### B5. Keep it awake (optional)

The free API sleeps after 15 idle minutes and takes 30-60 seconds to wake. A monitor on
`https://your-domain/api/ping` every 5-10 minutes keeps it awake; `/api/ping` doesn't touch the database, so it
doesn't keep Neon's compute running too. A paid Render instance doesn't sleep.

### B6. Backups

Neon keeps a restore history (how far back depends on the plan): restore from its console. For your own copies,
from any computer with the Postgres client:

```bash
pg_dump "$DATABASE_URL" -Fc -f applyalter-$(date +%F).dump        # restore: pg_restore -d "$DATABASE_URL" --clean file.dump
```

Keep `APP_SECRET` separately from the dumps.

### B7. Updating

Push to the branch Render and Vercel deploy from: both rebuild. Database changes apply when the API starts.

---

## After the first login: admin panel

Open **Admin** (the sidebar) as the admin. The page lists anything still missing under **Fix before going live**.

1. **Email & site:** the site address (`https://your-domain`), the no-reply sender (Resend), the general sender
   and the reply-to inbox (Brevo); under **Email secrets** the Resend and Brevo API keys. Press **Send me a test
   email** on both channels. Fill in the operator name, address, phone and privacy contact email: they
   appear on `/privacy`, `/terms`, `/refund-policy` and `/contact`.
2. **AI & Job sources:** the Claude or Gemini key (checked with a free call before saving), the models for scoring
   and for writing, the **daily AI budget**, per-run limits, and the job-source keys (Adzuna, Jooble, JSearch,
   Serper) with their request limits.
3. **Coins & Payments:** coin rates (including **Application answer**, the AI answers on application forms),
   packs, welcome coins and expiry. Turn on **Sell coins** once Razorpay is set up (below).
4. After the first daily search (6:00 AM India time by default), check **Ops & Health**: every job source should
   return jobs, and errors users hit are listed there.

## Every key in the admin panel

Keys and secrets are entered in the web app (Admin), stored encrypted in the database; none of them go in `.env`.
Only `ADMIN_EMAILS`, `DATABASE_URL`, `APP_SECRET` (and `CRON_SECRET` if an outside cron starts the daily search)
belong on the server.

**Needed for the main features:**

| Key | What stops working without it |
|---|---|
| `anthropic_key` **or** `gemini_key` (at least one) | Every AI feature: match score, tailored resume, cover letter, recruiter email |
| `razorpay_key_id`, `razorpay_key_secret`, `razorpay_webhook_secret` (live mode) | Buying spark packs; without the webhook secret a paid order adds no sparks |
| `resend_api_key` | Sign-up confirmation and password reset (nobody can confirm an account) |
| `brevo_api_key` | Daily job emails, spark reminders, announcements |
| `adzuna_app_id` + `adzuna_app_key`, `jooble_key`, `jsearch_key`, `serper_key` | The daily job search (each one is a source; more sources, more jobs) |
| `google_client_id` + `google_client_secret` | "Continue with Google" and sending recruiter mail from the user's Gmail |

**Optional:**

| Key | Used for |
|---|---|
| `hunter_key` | Finding a recruiter's verified email |
| `linkedin_client_id` + `linkedin_client_secret` | "Continue with LinkedIn" |
| `github_client_id` + `github_client_secret` | "Continue with GitHub" |
| `anthropic_admin_key` | Showing the Claude bill in Admin |
| `pagespeed_api_key` | Admin → PageSpeed |
| `google_service_account_json` | Search Console data in Admin |
| `dataforseo_login` + `dataforseo_password` | Keyword data in the SEO tools |
| `inbound_email_secret` | Job-alert forwarding (below) |

For each paid provider (AI, job sources, Hunter), check the plan's monthly quota and set a spend limit at the
provider: the daily search stops finding jobs when a source's quota runs out.

## Email: Resend and Brevo

Two providers, each with one job, never standing in for each other:

| | Resend | Brevo |
|---|---|---|
| Sends | Sign-up confirmation, password reset, error alerts | Daily job emails, coin reminders, announcements |
| From | `ApplyAlter <no-reply@applyalter.in>` | `ApplyAlter <hello@applyalter.in>` |
| Replies | Not read (no Reply-To) | Go to the **Replies go to** inbox |
| Admin panel | No-reply sender + **Resend API key** | General sender, reply-to + **Brevo API key** |

**Replies need a real inbox.** Sending from `hello@` doesn't create a mailbox. Create one (e.g. Hostinger Email) or
forward `hello@` to an inbox you read, and send a test reply before launch. Nothing ever needs to receive mail at
`no-reply@`.

### DNS (done by hand, at your DNS host)

Neither the app nor this guide changes DNS. Take a screenshot of the current records first and **don't delete or
overwrite existing ones** (website, Hostinger mail, earlier Resend records). Copy the exact values from each
provider's dashboard; the names below show what to expect.

1. **Resend** (Domains → Add domain → `applyalter.in`): a DKIM TXT record `resend._domainkey`, and an MX + SPF
   TXT record on the `send` subdomain. These don't touch the root domain's SPF, so they can't clash with it.
2. **Brevo** (Senders, domains & dedicated IPs → Domains → Add): a `brevo-code` TXT verification record on the root,
   and DKIM records (`brevo1._domainkey` / `brevo2._domainkey` CNAMEs, or a `mail._domainkey` TXT on older
   accounts). Then add `hello@applyalter.in` as a sender.
3. **SPF: one record only.** The root domain may have exactly one TXT record starting with `v=spf1`. If Brevo asks
   for `include:spf.brevo.com` and Hostinger mail already has a record, merge them into one:
   `v=spf1 include:_spf.mail.hostinger.com include:spf.brevo.com ~all`. Two `v=spf1` records make SPF fail for
   every email.
4. **DMARC: one record** at `_dmarc`. Start with `v=DMARC1; p=none; rua=mailto:<an inbox you read>`; after a few
   weeks of reports where Resend and Brevo both pass, move to `p=quarantine`.
5. Press **Verify** in both dashboards, then send both test emails from the admin panel and check the headers
   (Gmail → Show original): SPF, DKIM and DMARC should say PASS.

**Bounced codes (optional, once).** So that a wrong address shows "This email address didn't work" on the sign-up
screen: Resend → Webhooks → Add Webhook → `https://<your site>/api/email/resend-webhook`, with the events
`email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.suppressed`, `email.complained`, `email.failed`.
Save, open the webhook, copy its signing secret (`whsec_…`) into Admin → Settings → Email → Email secrets.

**Daily limits.** Set each provider's daily limit under **Email & site** to match your plan (free plans: Resend
100, Brevo 300 a day; check their current pricing). Brevo emails over the limit wait in the queue for the next day
(the providers' day starts at midnight UTC, 5:30 AM India time); account emails are never held back, only counted,
with a warning on the Admin page at 80%. The queue is sent by the server's scheduler every minute and by
`/api/cron/daily` on Render, so keep that cron running. Today's figures and the latest failures are under
**Email & site**.

**Unsubscribe and contact form.** Job emails and announcements carry a one-click unsubscribe link (Gmail and Yahoo
expect one from bulk senders). The Contact page form appears once Brevo is set up; its messages arrive in the
**Replies go to** inbox, and replying answers the visitor.

## Payments: coin packs

Every account gets free welcome coins once its email is confirmed. AI actions cost coins, and users buy more as
coin packs with one payment (UPI, card, netbanking; nothing renews). Defaults: Starter ₹99 / 450 coins, Popular
₹199 / 1,000, Pro ₹499 / 2,700, bought coins valid 365 days. Rules: `backend/agent/coins.py`.

1. Fill in the operator details under Admin → Email & site first. Razorpay's KYC reviews these public pages:
   `/terms`, `/privacy`, `/refund-policy` (refunds, cancellation, delivery) and `/contact`. Give Razorpay those URLs.
2. Create a Razorpay account and complete KYC.
3. Admin → Coins & Payments → **Razorpay keys**: start with **test** keys (`rzp_test_...`) and pay with
   Razorpay's test cards / UPI to try it; switch to **live** keys after activation.
4. Razorpay dashboard → Webhooks → add `https://your-domain/api/billing/webhook` with the events **order.paid**,
   **payment.captured** and **refund.processed**, and a secret; paste the same secret in Admin → Coins & Payments
   → **Razorpay webhook secret** (no restart needed). order.paid / payment.captured add the coins even if the user
   closes the tab right after paying; refund.processed takes the pack's coins back after a full refund (also for
   Razorpay's automatic refunds).
5. Admin → Coins & Payments: **Sell coins** → On, and check the pack prices, coin rates and expiry.
6. Sales, profit and payments show under Admin → Revenue. A user's detail panel (Admin → Users) gives coins.
   Refund rule shown to users: within 24 hours of buying, if less than 10% of the pack was used. Make refunds in the
   Razorpay dashboard; the refund.processed webhook updates ApplyAlter (or press **Mark refunded** on the payment).

## Chrome extension

Users get the extension from the site at `/extension/download`: a zip of `frontend/extension` with your site's
address written in. They unzip it, open `chrome://extensions`, turn on Developer mode and press **Load unpacked**.
This works as soon as the site is up.

To publish it on the **Chrome Web Store** (easier for users, and it updates itself):

1. Bump `version` in `frontend/extension/manifest.json` (the store refuses a version it has already seen).
2. `npm run build:extension -- https://your-domain` writes `dist/applyalter-extension-<version>.zip` with your
   address as the default and without the `localhost` permissions.
3. In the Chrome Web Store developer dashboard, upload the zip. For the listing:
   - **Privacy policy:** `https://your-domain/privacy` (its "Chrome extension" section describes what the extension
     reads, fills and sends).
   - **Single purpose:** helping the user save jobs and apply to them with their ApplyAlter account.
   - **Permissions:** `sidePanel` (the panel), `activeTab` / `tabs` (the job on the open tab), `scripting` (read
     the job post and fill the application form the user asks it to fill), `storage` (the site address and theme),
     host access to all `https` sites (job posts and application forms are on any company's careers site, Workday,
     Greenhouse, LinkedIn, Indeed...).
   - **Remote code:** none; all code ships in the package.
4. Once the listing is live, set `CHROME_STORE_URL` (Docker, `deploy/.env`) or `NEXT_PUBLIC_CHROME_STORE_URL`
   (Vercel) and rebuild: the site links to the store instead of the zip.

If the extension starts reading or sending anything new, update the "Chrome extension" section of
`frontend/src/app/privacy/page.tsx` before publishing.

## Login with Google (optional)

Make an OAuth app and paste its client ID and secret in Admin → Email & site → **Login with Google**. The
"Continue with Google" button appears on the login and sign-up pages once both are saved. The redirect (callback)
URL to register is `https://your-domain/api/auth/oauth/google/callback`, exactly, and the **Site address** in Email
& site must be `https://your-domain`.

- console.cloud.google.com → APIs & Services → OAuth consent screen (External, then Publish), then Credentials →
  Create OAuth client ID → Web application → add the redirect URI.

Only emails Google has verified are accepted. An existing account with that email is logged in; otherwise a new,
already-verified account is made (no password: "Forgot password" sets one).

GitHub and LinkedIn login were removed (2026-12-24). People who joined with them log in with Google (same email) or
set a password with "Forgot password" on the login page.

## Sending recruiter mail from the user's Gmail

The Outreach tab can send the recruiter email from the user's own Gmail (scope `gmail.send` only: it can send,
not read). It uses the same Google OAuth client as "Continue with Google". In Google Cloud:

1. Enable the **Gmail API** for the project.
2. Add one more redirect URI: `https://your-domain/api/mail/google/callback`.
3. On the OAuth consent screen, add the `gmail.send` scope and **Publish** the app.
4. **Apply for Google verification.** `gmail.send` is a sensitive scope: until Google verifies the app, only the
   test users listed on the consent screen (up to 100) can connect Gmail; everyone else sees an "unverified app"
   error. Verification asks for a verified domain, the privacy policy link (`https://your-domain/privacy`), why the
   scope is needed and a short demo video, and can take several weeks: start it before launch.

## Job-alert forwarding (optional)

Users can always paste or upload alert emails. Automatic forwarding gives each user a private address
(`alerts+<token>@your-domain`) that their Gmail forwards Naukri/LinkedIn/Indeed alerts to. You need an email
service that receives mail for your domain and POSTs it to ApplyAlter. The guided setup ("Set up your job sites") shows
its job-alert part only once this works. With **Cloudflare Email Routing** (free):

**Use a subdomain (`in.your-domain`), never the root, when the root already has a mailbox somewhere else** (applyalter.in:
Hostinger). Turning Email Routing on for the root wants that provider's MX records deleted, and its mail stops. If Cloudflare
asks to delete or replace existing MX records: stop. Write down the root's MX records first and compare them afterwards
(`nslookup -type=MX your-domain`). When in doubt use a separate cheap domain only for this.

1. Cloudflare → Compute → Email Service → **Email Routing** → your domain → **Settings** → **Subdomains**: add `in.your-domain`.
   In the same Settings switch on **Subaddressing** (the `+token` part).
2. Create an **Email Worker** with this code, and set its variables `URL` = `https://your-domain/api/alerts/inbound`,
   `SECRET` = a long random string (type: Secret), and `FALLBACK` = an inbox of yours (e.g. your Gmail; add it under
   Email Routing → Destination addresses and confirm it first):

   ```js
   // Sends each alert email to ApplyAlter. The server may be waking up (free hosting sleeps), so it tries 3 times
   // over about 40 seconds; if it still fails, the email goes to your FALLBACK inbox instead of being lost.
   export default {
     async email(message, env) {
       const body = await new Response(message.raw).arrayBuffer();
       for (const wait of [0, 10000, 30000]) {
         if (wait) await new Promise((r) => setTimeout(r, wait));
         try {
           const res = await fetch(env.URL, {
             method: "POST",
             // x-recipient: mail that Gmail forwards keeps its old "To", only message.to says whose address it is
             headers: { "content-type": "message/rfc822", "x-inbound-secret": env.SECRET, "x-recipient": message.to },
             body,
           });
           if (res.ok) return;                         // delivered (an unknown address also answers 200)
           if (res.status === 403 || res.status === 413) break; // wrong secret / too large: retrying won't help
         } catch (e) {
           // network error or server asleep: try again
         }
       }
       if (env.FALLBACK) await message.forward(env.FALLBACK);
     },
   };
   ```
   Don't reject (bounce) failed emails: Gmail switches forwarding off for an address that bounces repeatedly.
3. Routing rules: `alerts@in.your-domain` → **Send to a Worker** → that worker. (A subdomain has no catch-all; with subaddressing
   on, `alerts+token@` goes by this rule.)
4. Admin → Email & site: **Job-alert forwarding domain** = `in.your-domain`, and **Job-alert forwarding secret** = the
   same string. No restart needed.
5. Try it with one account: Job sources → Jobs from your email → Connect Gmail. Google's email has to arrive within a minute.

Only mail signed (DKIM) by LinkedIn, Naukri, Indeed or Google is accepted; anything else answers 200 and is dropped. 503 = the
signature couldn't be checked just now, try again (the worker does). What doesn't fit the user's roles, cities and years is left out.

Mailgun (form posts) and Postmark (JSON) inbound webhooks work too: point them at
`https://inbound:SECRET@your-domain/api/alerts/inbound` (HTTP Basic auth, the password is the secret).
A `?secret=...` in the URL is **not** accepted: URLs are written to access logs. Gmail's forwarding-confirmation
email arrives like any other; the extension opens its confirm link, and the user presses Confirm.

## Cloudflare (speed and AI crawlers)

When the site is behind Cloudflare:

- **Cache public pages.** Without a cache rule every visit and every crawler reaches the server (a check on
  2026-12-11 saw the live home page take 1–10 s, once over 60 s, with `cf-cache-status: DYNAMIC`). Add a Cache
  Rule for the public pages (`/`, `/features`, `/pricing`, the free tools, `/blog`, `/guides`, `/jobs-in`...):
  eligible for cache, **respect the origin's Cache-Control** (the site sends `s-maxage=60`), and **bypass when the
  `session` cookie is present**. Never cache `/api/*` or the app pages.
- **Don't block AI crawlers.** Security → Bots / **AI Crawl Control**: make sure GPTBot, OAI-SearchBot,
  PerplexityBot, ClaudeBot and Google-Extended are allowed, and that Cloudflare's "managed robots.txt" is off (the
  site serves its own `robots.txt` and `llms.txt`).
- SSL/TLS mode **Full (strict)**.

## Search engines and AI search

1. Google Search Console and Bing Webmaster Tools: verify the site (Admin → SEO has fields for the verification
   codes) and submit `https://your-domain/sitemap.xml`. ChatGPT search uses Bing's index, so Bing matters.
2. Admin → SEO → IndexNow key: new and changed pages are then sent to Bing and others automatically.
3. Admin → SEO → Organization: **founder name** (`Shivkumar Suthar`), **founding date** (`2026-12`), and the
   **social profile URLs** (Instagram, LinkedIn, the Chrome Web Store listing), one per line. These become the
   Organization schema (`founder`, `foundingDate`, `sameAs`) and the profile buttons on `/about`. Until they are
   filled, `/about` and `llms.txt` show the founder and date from code.
4. Admin → Pages → `/about`: the CMS title and description win over the code's. Set title
   `About ApplyAlter: who built it and why` and description `ApplyAlter was founded in December 2026 by Shivkumar
   Suthar to help job seekers in India stand out in an AI-filtered hiring market. Our story and principles.`
5. Optional: add an author named Shivkumar Suthar (bio and profile links) so the founder links to an author page.

## Monitoring

- **Uptime:** add `https://your-domain/api/health` to an uptime monitor (UptimeRobot, Better Stack). It answers
  200 when the app and the database work.
- **Errors:** errors users hit are listed under Admin → Ops & Health, and admins get an email for each new one.
  Users can press "Report this problem" on an error; it reaches the admin at once.
- **AI spend:** Admin → Revenue shows the AI cost against sales; the daily AI budget (Admin → AI & Job sources)
  caps it.
- **Logs:** `docker compose logs -f backend` (Docker), or the Render and Vercel dashboards.

## Go-live checklist

**Required settings** (the app refuses to start, or the build fails, without them):

| Where | Setting | Why |
|---|---|---|
| Backend | `APPLYALTER_ENV=production` | Strict startup checks. Set in both compose files. |
| Backend | `APP_URL=https://your-domain` (or Admin → site address) | Email links, Google login, canonical URLs. The backend won't start in production with a non-https address. |
| Backend | `DATABASE_URL`, `ADMIN_EMAILS`, `APP_SECRET` | Database; the owner's address; a fixed secret (losing it logs everyone out and makes saved keys unreadable). |
| Frontend (Vercel / CI) | `BACKEND_URL`, `NEXT_PUBLIC_SITE_URL` | Without them every `/api` call, the sitemap, canonical and OpenGraph tags point at localhost. A Vercel/CI build now fails if they're missing. |
| Frontend **and** backend, recommended | `SITE_REFRESH_SECRET` (the same long random text on both) | Public pages are kept for a day and refreshed right after an admin's save. Without it they are rebuilt every hour, and a save shows after up to an hour. Rebuilding every minute used up Vercel's free server time and paused the site (2027-01-01). Test: `curl -X POST -H "X-Refresh-Secret: <secret>" https://your-domain/site-refresh` answers `{"ok":true}`. |
| Backend, optional | `AI_TIMEOUT_SECONDS` (default 180), `DB_POOL_MAX` (code default 20; both compose files set 40, with `DB_POOL_TIMEOUT` 10 s) | One AI call never holds a database connection longer than this. |

**Before opening signups:** set up the account email (Resend). On a public site, new accounts must confirm their
email before they get welcome Sparks or can use AI; without Resend nobody can confirm. An `ADMIN_EMAILS` address
also becomes admin only after its confirmation link is opened (so nobody can claim it by signing up first).
Without email set up, only the very first admin on a public site is trusted: sign up with your owner address
before you share the link.

**Chrome extension:** upload the zip that `npm run build` (or `npm run build:extension -- https://your-domain`)
writes to `frontend/dist/`. The `applyalter-extension/` folder and `applyalter-extension.zip` at the repo root
are an old build (3.5.0, still says "coins"): don't upload those.

- [ ] HTTPS works, `https://your-domain/api/health` answers 200.
- [ ] `APP_SECRET` is fixed and a copy is kept off the server, away from the backups.
- [ ] Signed up with an `ADMIN_EMAILS` address; the Admin page shows nothing under "Fix before going live".
- [ ] Both test emails received (account: from no-reply via Resend; general: from hello via Brevo, and a reply
      to it reaches the support inbox); a new account gets its confirmation email.
- [ ] SPF, DKIM and DMARC pass for both providers (Gmail: "Show original").
- [ ] AI key saved, spend limit set at the provider, daily AI budget set in the admin panel.
- [ ] A search finds jobs; tailoring a resume and its PDF download work.
- [ ] The extension, downloaded from `/extension/download`, logs in, saves a job and fills an application form.
- [ ] Backups run (Docker: a file appears in `./backups` the next day; Neon: restore history on) and are copied
      somewhere else.
- [ ] Payments: a test-mode purchase adds Sparks, then live keys and **Sell coins** on.
- [ ] Render + Vercel: the cron calls `/api/cron/daily` every 15 minutes.
- [ ] Gmail sending: Gmail API on, `/api/mail/google/callback` added, Google verification for `gmail.send` applied
      for (until approved only consent-screen test users can connect).
- [ ] Razorpay in live mode with the webhook URL and secret; a real purchase adds Sparks.
- [ ] Each provider's quota and spend limit checked (AI, job sources, Hunter).
- [ ] Cloudflare: cache rule for public pages, AI crawlers allowed, SSL Full (strict).
- [ ] Search Console and Bing: site verified, sitemap submitted; IndexNow key set.
- [ ] Admin → SEO: founder, founding date and social profile URLs filled in; `/about` title and description set.
- [ ] Extension 3.8.1 (from `frontend/dist/`) uploaded to the Chrome Web Store.
- [ ] An outside uptime monitor watches `/api/health`.

## Limits of this setup

- **One API process.** The daily scheduler and the login rate limits live in that process (the Dockerfile runs
  uvicorn with `--workers 1`). Comfortable for a few hundred active users; for more, a bigger machine first,
  before adding workers (the rate limits would then need a shared store).
- **No content security policy header yet** (Next.js inline scripts need a nonce setup first).
- **The extension's form filling** is checked on the common application systems, but every company configures its
  forms a little differently. Check it on a few real applications after each extension update.

---

## C. Oracle Free + Vercel + GitHub Actions Auto-Deploy (Private Repo Supported)

Run the database and FastAPI API 24/7 on an Oracle Cloud Free Tier Ubuntu VM (same-box Postgres = `<1ms` SQL queries
and built-in daily scheduler with zero cold starts) and host the Next.js frontend on Vercel — or run everything on
Oracle if you have an ARM `A1.Flex` (4+ GB RAM) instance. Your GitHub repository stays **private**.

### C1. Oracle VM One-Time Setup

1. Open firewall ports **80** and **443** in both the Oracle Cloud VCN Security List **and** Ubuntu (`sudo iptables` /
   `ufw` if enabled).
2. Install Docker + Git, generate a **read-only Deploy Key**, and add the `.pub` key in GitHub repo **Settings → Deploy
   keys**:
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER
   ssh-keygen -t ed25519 -C "oracle-deploy" -f ~/.ssh/id_ed25519 -N ""
   cat ~/.ssh/id_ed25519.pub   # add this in GitHub -> Settings -> Deploy keys (read-only)
   ```
3. Clone your private repo into `/opt/applyalter` and create `deploy/.env` + `backend/.env`:
   ```bash
   sudo mkdir -p /opt/applyalter && sudo chown $USER:$USER /opt/applyalter
   git clone git@github.com:<YOUR_USER>/<YOUR_REPO>.git /opt/applyalter
   cd /opt/applyalter
   cp deploy/.env.example deploy/.env
   cp backend/.env.example backend/.env
   ```
4. Set `DOMAIN`, `API_DOMAIN` (e.g. `api.applyalter.in`, DNS `A` record → Oracle public IP), `POSTGRES_PASSWORD`, and
   `ACME_EMAIL` in `deploy/.env`, plus `ADMIN_EMAILS` and `APP_SECRET` in `backend/.env`.
5. Start the stack once:
   - **Oracle API + Vercel Frontend (`api` mode):**
     `docker compose -f deploy/docker-compose.api.yml --env-file deploy/.env up -d --build`
   - **Everything on Oracle (`full` mode, recommended on ARM A1 4+ GB RAM):**
     `docker compose --env-file deploy/.env up -d --build`

### C2. Vercel Setup (If using Vercel for Frontend)

1. Import the **private** GitHub repository in Vercel with **Root Directory: `frontend`**.
2. Set Environment Variables (Production):
   - `BACKEND_URL` = `https://api.applyalter.in`
   - `NEXT_PUBLIC_SITE_URL` = `https://applyalter.in`
   - `SITE_REFRESH_SECRET` = the same value as in `backend/.env` on the server (see the go-live checklist)
   - `NEXT_PUBLIC_CHROME_STORE_URL` = optional Chrome Web Store URL
3. Vercel automatically deploys the frontend on every `git push` to `main`.

### C3. GitHub Actions Auto-Deploy for Oracle (Fast GHCR Builds, Private Repo = 2,000 Free Min/Mo)

`.github/workflows/deploy-oracle.yml` builds Docker images on GitHub's fast cloud runners (auto-detecting `amd64` vs
`arm64` on your Oracle VM), pushes them to private **GHCR (`ghcr.io`)**, and makes Oracle simply **pull & restart**
in ~10 seconds (eliminating slow 20-minute `next build` runs on Oracle):

1. In GitHub repo **Settings → Secrets and variables → Actions → Secrets**, add:
   - `ORACLE_HOST`: Oracle VM public IP
   - `ORACLE_USER`: `ubuntu`
   - `ORACLE_SSH_KEY`: private SSH key that can log into the Oracle VM
2. Optional **Variables** tab:
   - `ORACLE_DEPLOY_MODE`: `full` (default — pulls both frontend + backend on Oracle using `docker-compose.yml`) or `api` (backend + DB only using `deploy/docker-compose.api.yml`, paired with Vercel frontend)
   - `ORACLE_APP_DIR`: `/opt/applyalter` (default)
   - `NEXT_PUBLIC_SITE_URL`: auto-read from `DOMAIN` in Oracle's `deploy/.env` if left empty
3. **Only tested code goes live.** `.github/workflows/ci.yml` (backend pytest on Postgres, `tsc`, ESLint, the
   extension's form-fill test) runs on every pull request and every push to `main`; the deploy starts only when CI
   **succeeds for a push to `main`** (`workflow_run`). A manual run (Actions → Auto-Deploy to Oracle → Run
   workflow) skips that wait and rebuilds everything. Turn on **branch protection** for `main` (Settings →
   Branches): require a pull request and the `backend` + `frontend` checks, so red code (auto-fix PRs too) can't
   merge. Vercel deploys the web app on its own on every push; to make it wait for CI as well, use Vercel's
   "Ignored Build Step" or deploy checks.
4. **What gets rebuilt:** the server records the commit it runs in `.git/applyalter-deployed-sha`; the workflow
   diffs that against the new commit (all commits in between, not only the last). No record = everything is built.
5. **Safety on every deploy:**
   - Images are tagged `:sha-<commit>` (plus `:latest`); the server runs the sha tag and keeps the 3 newest per
     image, so earlier versions stay on disk to go back to.
   - Before a new backend starts (it runs the database migrations), a checked `pg_dump` is written to
     `backups/predeploy-*.dump` (kept 3 days). If that dump fails, the deploy stops before anything changes.
   - After `up -d` the workflow polls `/api/health` inside the backend for up to 90 s. If it never answers, it puts
     back the previous images and compose files, waits for health again, and fails the run (red in Actions).
     Migrations the new version already ran stay; restore the predeploy dump only if they broke the old version.
   - Deploys are graceful: uvicorn gets 50 s to finish open requests and streams (`--timeout-graceful-shutdown`),
     Docker waits 60 s (`stop_grace_period`). The `autoheal` service restarts the backend when its health check
     says unhealthy (a hang that `restart: unless-stopped` would not catch).
   - Needs Docker Compose 2.24+ on the server (`env_file` with `required: false`): `docker compose version`.
6. **Roll back by hand** to any kept version:
   ```bash
   cd /opt/applyalter
   docker image ls | grep backend                  # the sha-<commit> tags on the server
   git reset --hard <commit>
   BACKEND_IMAGE=ghcr.io/<owner>/<repo>-backend:sha-<commit> \
     docker compose -p applyalter -f deploy/docker-compose.api.yml --env-file deploy/.env up -d --no-deps --no-build backend
   echo <commit> > .git/applyalter-deployed-sha
   ```

## Client IP (rate limits and location)

Rate limits (sign-up, failed logins, free tools, SMS codes) and the sign-up location use the visitor's IP. Behind
Vercel -> Cloudflare -> Caddy the API may see the proxy's address for everyone instead; then one person's failed
logins block logins for all.

1. Logged in as admin, open `https://applyalter.in/api/admin/ip-check`. It shows `you_are` (what the API thinks
   your IP is), `peer` and the forwarding headers it received.
2. Compare `you_are` with your real IP (search "what is my ip"). If they match, nothing to do.
3. If not, find the header that holds your real IP (often `x-vercel-forwarded-for` or `x-real-ip`) and set it in
   `deploy/.env`: `TRUSTED_IP_HEADER=x-vercel-forwarded-for`, then restart the backend and check again.
4. Anyone can send that header straight to `api.applyalter.in`. To stop that, also set `TRUSTED_IP_SECRET` and make
   the proxy send it as `x-applyalter-proxy` (not done yet: the Next.js rewrite can't add headers; it needs the
   middleware to handle `/api/*`). Until then rate limits can be dodged by calling the API address directly with a
   fake header, which is still better than everyone sharing one limit.

Code: `backend/agent/geo.py` `client_ip`.

