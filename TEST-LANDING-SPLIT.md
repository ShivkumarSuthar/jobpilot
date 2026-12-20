# Test: two landing pages + extension subdomain (2026-12-19)

What changed
- `frontend/src/app/page.tsx`: web-app landing, restored from commit 81caa96.
- `frontend/src/app/chrome-extension/page.tsx`: the extension landing (was the home page).
- `frontend/src/middleware.ts`: host `extension.*` serves `/chrome-extension` at `/`; any other path 308s to the main domain.

## 1. Build checks (run in `frontend/`)
- `npx tsc --noEmit`: no errors.
- `npx eslint src/app/page.tsx src/app/chrome-extension/page.tsx src/middleware.ts`: no errors.
- Build without touching the running dev server: `NEXT_DIST_DIR=.next-buildcheck npx next build`. It must pass.

## 2. Pages (dev server, logged out)
- `http://localhost:3000/` shows the web-app landing ("Get more interview calls…", Start free buttons). Every link
  works (tools, /features, /how-it-works, /chrome-extension, /signup). Check pricing and the FAQ.
- `http://localhost:3000/chrome-extension` shows the extension landing: hero, side-panel preview, features, steps,
  Sparks calculator, pricing, FAQ, Add to Chrome. "How the extension works" scrolls to the demo. The FAQ link
  "how it works guide" opens /how-it-works.
- View the source of both pages: `<link rel="canonical">` is `/` on the home page and `/chrome-extension` on the
  extension page, and the titles differ.
- Laptop, tablet and phone widths: no overflow, header OK.

## 3. Extension subdomain (local)
Add `127.0.0.1 extension.localhost` to the hosts file if it does not resolve. Then:
- `http://extension.localhost:3000/` shows the extension landing, and the address bar still says extension.localhost.
- `http://extension.localhost:3000/signup` redirects (308) to `https://localhost:3000/signup`. Locally that address
  is https, so the browser may show an error page. What matters is that the redirect target is right:
  `curl -I http://extension.localhost:3000/signup`.
- `http://localhost:3000/` is unchanged. `www.` still redirects to the apex.

## 4. Logged in
- Opening `/` or `/login` while logged in still goes to the dashboard.

## 5. Production (after deploy)
- In Vercel, add the domain `extension.applyalter.in` to the frontend project. In Cloudflare, add a CNAME
  `extension` -> `cname.vercel-dns.com` (DNS only / grey cloud, like the apex).
- https://extension.applyalter.in shows the extension landing. Its buttons (Sign up, Add to Chrome) land on
  applyalter.in or the Chrome Web Store.
- https://applyalter.in shows the web-app landing.
- Admin -> SEO: if a custom title, description or schema was saved for "/", check that it suits the web-app
  page. The extension page reads slug "/chrome-extension".
