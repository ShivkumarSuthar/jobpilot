# Deploying ApplyAlter

One server, one command: the API, the web app, HTTPS (Caddy, automatic certificates) and daily database backups,
all in Docker. Tested end to end with `docker compose` (HTTPS, security headers, secure login cookie, backups).

## What you need

- A Linux server (Ubuntu 22.04/24.04) with **2 GB RAM**, 1-2 CPUs, 25 GB disk. Enough for a few hundred users.
- A **domain** with an `A` record pointing at the server's IP (and `www` too, if you want it).
- Ports **80** and **443** open in the server's firewall.
- An **SMTP** account for email (password reset, verification, daily digests): Brevo, Resend, Amazon SES or
  a Gmail app password for a small beta.

## 1. Install Docker on the server

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # log out and back in after this
```

## 2. Put the code on the server and configure it

Copy the project folder to the server (for example to `/opt/applyalter`), then:

```bash
cd /opt/applyalter
cp backend/.env.example backend/.env
cp deploy/.env.example deploy/.env
```

Edit **`deploy/.env`**: `DOMAIN` (e.g. `applyalter.in`) and `ACME_EMAIL`.

Edit **`backend/.env`**:

| Setting | Value |
|---|---|
| `ADMIN_EMAILS` | Your email (comma-separate several). Only these accounts become admin; nobody is admin automatically. |
| `APP_SECRET` | Optional. Run `openssl rand -hex 32` and paste the result (or leave it empty: one is generated in the data volume). **Save a copy somewhere off the server**: backups can't be decrypted without it. |

That's all for `.env`. Every API key, the Razorpay keys and webhook secret, and email (SMTP) are entered in the admin
panel after the first login (step 4). `COOKIE_SECURE`, `APP_URL` and the data folder are set by `docker-compose.yml`.

## 3. Start it

```bash
docker compose --env-file deploy/.env up -d --build
docker compose ps          # all services "Up", backend "healthy"
```

Open `https://your-domain`. The first start takes a minute while Caddy gets the certificate.

**Sign up with an `ADMIN_EMAILS` address**: that account becomes the admin. Without `ADMIN_EMAILS` nobody is admin; make one on the server with `npm run admin -- add you@example.com` (`list` and `remove` work too). With Docker: `docker compose exec backend python -m agent.admin_cli add you@example.com`.

## 4. In the admin panel

First, **Email & site**: the site address (`https://your-domain`), SMTP host, port, user, password and from
address; press **Send me a test email**. Then:

1. **Platform API keys**: Claude or Gemini (AI matching), JSearch, Adzuna, Serper. Set a monthly spend limit in
   the Anthropic console.
2. **Platform settings**: your name or company as the site operator, a privacy contact email, daily limits,
   and the JSearch/Adzuna request limits that match your plans.
3. Check **Job sources** after the first daily search (6:00 AM India time) to see that every source returns jobs.

## 5. Monitoring

- **Uptime**: add `https://your-domain/api/health` to a free uptime monitor (UptimeRobot, Better Stack).
  On Render's free plan the API sleeps after 15 idle minutes and takes 30–60 s to wake; a second monitor on
  `https://your-domain/api/ping` every 5–10 minutes keeps it awake. `/api/ping` doesn't touch the database, so it
  doesn't keep Neon's compute running too.
  It answers 200 when the app and database work.
- **Errors**: unexpected errors appear under Admin → Errors, and admins get an email for each new one.
- **Logs**: `docker compose logs -f backend` (or `frontend`, `caddy`, `backup`).

## 6. Backups

The `backup` service writes a checked copy of the database to `./backups` every day and keeps 14 days.
A server can die with its disk, so **copy `./backups` off the server** regularly, for example:

```bash
# from your own computer, daily (cron) or weekly
rsync -az user@server:/opt/applyalter/backups/ ~/applyalter-backups/
```

Restore (stops the app for a minute):

```bash
docker compose stop backend backup
docker run --rm -v applyalter_applyalter-data:/data -v "$PWD/backups":/b alpine \
  sh -c 'cp /b/app-YYYYmmdd-HHMMSS.db /data/app.db && rm -f /data/app.db-wal /data/app.db-shm && chown 10001 /data/app.db'
docker compose start backend backup
```

(The volume name is `<folder name>_applyalter-data`; `docker volume ls` shows it.)

## 7. Updating

```bash
cd /opt/applyalter
# replace the code with the new version, then:
docker compose --env-file deploy/.env up -d --build
```

Database changes are applied automatically when the API starts. Run the tests before deploying
(`npm test` on your machine).

## Payments: the Pro pass (optional)

Users get a free plan with daily limits; Pro (one payment, default ₹199 for 30 days, no auto-renewal) raises them.

1. Admin → Platform settings: fill in **business name, contact email, phone and address** first. Razorpay's KYC
   reviews these public pages: `/terms`, `/privacy`, `/refund-policy` (refunds, cancellation, delivery) and
   `/contact`. Give Razorpay those URLs. The Admin page lists anything still missing under "Fix before going live".
2. Create a Razorpay account and complete KYC.
3. Admin → Platform API keys → **Razorpay keys**: start with **test** keys (`rzp_test_...`) and pay with
   Razorpay's test cards/UPI to try it; switch to **live** keys after activation.
4. Razorpay dashboard → Webhooks → add `https://your-domain/api/billing/webhook` with the events **order.paid**
   and **refund.processed**, and a secret; paste the same secret in Admin → Plans & Payments → **Razorpay webhook
   secret** (no restart needed). order.paid activates Pro even if the user closes the tab right after paying; refund.processed takes the
   pass's days back after a full refund (also for Razorpay's automatic refunds).
5. Admin → Plans & Payments: **Sell plans** → On, and check the prices and limits under **Plans & prices**.
6. Sales, profit and payments show under Admin → Revenue. A user's detail panel (Admin → Users) gives, extends or
   ends a pass. Refunds: make them in the Razorpay dashboard; the refund.processed webhook updates ApplyAlter (or press
   **Mark refunded** on the payment).

## Login with Google, GitHub, LinkedIn (optional)

Each provider needs an OAuth app; paste its client ID and secret in Admin → Email & site → **Login with Google,
GitHub, LinkedIn**. Its "Continue with..." button appears on the login and sign-up pages once both are saved.
The redirect (callback) URL to register is `https://your-domain/api/auth/oauth/<google|github|linkedin>/callback`,
exactly, and the **Site address** in Email & site must be `https://your-domain`.

- **Google**: console.cloud.google.com → APIs & Services → OAuth consent screen (External, then Publish), then
  Credentials → Create OAuth client ID → Web application → add the redirect URI.
- **GitHub**: Settings → Developer settings → OAuth Apps → New OAuth App → callback URL.
- **LinkedIn**: linkedin.com/developers → Create app (needs a company page) → Products → "Sign In with LinkedIn
  using OpenID Connect" → Auth → add the redirect URL.

Only emails the provider has verified are accepted. An existing account with that email is logged in; otherwise a
new, already-verified account is made (no password: "Forgot password" sets one).

## Job-alert forwarding (optional)

Users can always paste or upload alert emails. Automatic forwarding gives each user a private address
(`alerts+<token>@your-domain`) that their Gmail forwards Naukri/LinkedIn/Indeed alerts to. You need an email
service that receives mail for your domain and POSTs it to ApplyAlter. With **Cloudflare Email Routing** (free):

1. Add your domain to Cloudflare and enable **Email Routing** (it sets the MX records).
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
             headers: { "content-type": "message/rfc822", "x-inbound-secret": env.SECRET },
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
3. Route the **catch-all** address (or a rule matching `alerts+...`) to that worker.
4. Admin → Email & site: **Job-alert forwarding domain** = your domain, and **Job-alert forwarding secret** = the
   same string. No restart needed.

Mailgun (form posts) and Postmark (JSON) inbound webhooks work too: point them at
`https://inbound:SECRET@your-domain/api/alerts/inbound` (HTTP Basic auth, the password is the secret).
A `?secret=...` in the URL is **not** accepted: URLs are written to access logs. Gmail's forwarding-confirmation
email arrives like any other, and its confirm link is shown to the user on the Job portals page.

## Limits of this setup

- One API process with SQLite: comfortable for a few hundred active users. Beyond that, move to Postgres and
  several workers (the scheduler and rate limits then need a shared store).
- No content security policy header yet (Next.js inline scripts need a nonce setup first).
