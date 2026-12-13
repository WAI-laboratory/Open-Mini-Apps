# Deploying on Cloudflare

The catalog, the packages and the directory pages are static files. A small Worker answers
`/api/mini-apps/v1/fx` (exchange rates for Units), `/api/mini-apps/v1/discover` (advisory store
sections), the [analytics APIs](analytics.md), and, on its own hostnames,
`/.well-known/apple-app-site-association`. Everything is configured in [`wrangler.jsonc`](../wrangler.jsonc).

```
npm run build      tools/site.js: public/ + generated pages + _headers + _redirects → dist/
npm run dev        build, then serve the Worker and dist/ on http://localhost:8787
npm run deploy     build, then `wrangler deploy` (needs `npx wrangler login` once)
```

`dist/` is never committed. Pages come only from the signed catalog, so merging a pull request changes
nothing on the site until a maintainer publishes.

## How sobabear.com is shared

The catalog's URL, `https://sobabear.com/mini-apps/v1/catalog.json`, is compiled into Snapnote 8.14.0
and later (8.15.0 on the App Store since 2026-12-11), and packages must come from the same origin.
So the origin stays
`sobabear.com`, which also serves the blog on Vercel. Cloudflare runs the domain's DNS and proxies it;
two Worker routes take the mini-app paths, and every other request goes on to Vercel:

```
https://sobabear.com/mini-apps*          → Worker "open-mini-apps" (this repository)
https://sobabear.com/api/mini-apps/*     → Worker "open-mini-apps"
https://sobabear.com/everything else     → Vercel (MyBlog), through the Cloudflare proxy
https://www.sobabear.com/*               → Vercel, which 308-redirects to the apex
```

`/.well-known/apple-app-site-association` stays with the blog on Vercel: it belongs to the whole domain.

Rollback is removing the routes: the requests fall through to Vercel, which still has the same files
until MyBlog's copy is deleted. Keep that copy until the Cloudflare routes have run for a while.

## Cost

Free plan. Static asset requests are served without running the Worker. The API routes share the
Workers Free limit of 100,000 requests a day, and fx responses are cached at the edge for six hours. Workers Free allows 20,000 files
per deployment; each published version adds about 14, so move `public/mini-apps/v1/apps/` to R2 before
roughly 1,000 versions. `_headers` allows 100 rules; `npm run build` fails before that limit.

## Setup, in order

### 1. Cloudflare account

Sign up (Free plan) and turn on two-factor authentication (My Profile → Authentication).

### 2. Move sobabear.com's DNS to Cloudflare (the blog keeps working)

The domain is registered at Squarespace (formerly Google Domains); only the nameservers change.

1. **Turn off DNSSEC first.** sobabear.com has DNSSEC on (a DS record at the registrar). Changing
   nameservers while it is on makes the domain fail to resolve for validating resolvers, blog included.
   Squarespace → Domains → sobabear.com → DNS → DNSSEC → off, then wait until `dig +short DS sobabear.com`
   prints nothing (up to a day or two).
2. Cloudflare → Add a domain → `sobabear.com` → Free. Compare the imported records with Squarespace's DNS
   page **before** changing anything: the apex and `www` point at Vercel (`A 76.76.21.21`), and
   subdomains such as `api` point at other servers. Copy every record Cloudflare missed (subdomains,
   mail, verification TXT records). Keep subdomains that are not on Vercel **DNS only** (grey cloud)
   unless you mean to proxy them.
3. Set the apex and `www` records to **Proxied** (orange cloud). Worker routes only run on proxied hostnames.
4. SSL/TLS → Overview → **Full (strict)**. Vercel keeps its own certificate behind the proxy.
5. Squarespace → Domains → sobabear.com → DNS → Nameservers → use custom nameservers → the two that
   Cloudflare shows. Wait until Cloudflare says the domain is **Active** (minutes to a day).
6. Turn DNSSEC back on in Cloudflare (DNS → Settings → Enable DNSSEC) and add the DS record it shows
   at Squarespace.
7. Check the blog still works: `curl -sI https://sobabear.com | grep -i server` shows `cloudflare`, and
   pages load. Vercel's Domains page may warn that the domain is not pointing at Vercel; with the proxy
   that is expected. If Vercel later cannot renew its certificate, add a Configuration Rule that turns
   off "Always Use HTTPS" for `/.well-known/acme-challenge/*`.

### 3. Deploy the Worker from GitHub

1. Workers & Pages → Create application → GitHub. When GitHub asks which
   repositories the Cloudflare app may access, choose **Only select repositories →
   WAI-laboratory/Open-Mini-Apps**.
2. Use Worker name `open-mini-apps`, build command `npm run build`, deploy command
   `npx wrangler deploy`, repository root `/`, and production branch `main`.
3. Settings → Build → Branch control → **turn off Enable Preview Builds**. Pull requests come from forks;
   their code must never run with Cloudflare credentials. GitHub CI already builds every pull request.
4. After the first build, check the workers.dev address it prints:
   ```bash
   W='https://open-mini-apps.<your-subdomain>.workers.dev'
   units=/mini-apps/v1/apps/com.sobabear.units/1.1.0
   curl -fsSI "$W/mini-apps/v1/catalog.json"   # 200, max-age=60
   curl -fsSI "$W$units/package.zip"            # 200, immutable
   curl -fsSL -D - -o /dev/null "$W$units/web/"  # 200, CSP with connect-src 'self' https://sobabear.com
   curl -fsS "$W/api/mini-apps/v1/fx"          # JSON with base, date, rates and source
   curl -fsS "$W/api/mini-apps/v1/discover"    # JSON sections; status may be insufficient_data
   curl -fsS "$W/mini-apps/v1/catalog.json" | cmp - public/mini-apps/v1/catalog.json
   curl -fsS "$W$units/package.zip" | cmp - "public$units/package.zip"
   ```
   Both `cmp` commands should exit successfully. Run them from the repository root.

### 4. Take over the mini-app paths

Declare `routes` in `wrangler.jsonc`, commit and push. The next deploy attaches:

- `sobabear.com/mini-apps*`
- `sobabear.com/api/mini-apps/*`

Then check that Cloudflare, not Vercel, answers:

```bash
curl -sI https://sobabear.com/mini-apps/v1/catalog.json   # 200, max-age=60, no x-vercel-id header
curl -sI https://sobabear.com/mini-apps/v1/apps/com.sobabear.units/1.1.0/package.zip   # immutable
curl -sI https://sobabear.com/mini-apps/v1/apps/com.sobabear.units/1.1.0/web/          # CSP, connect-src https://sobabear.com
curl -s  https://sobabear.com/api/mini-apps/v1/fx | head -c 80
curl -s  https://sobabear.com/api/mini-apps/v1/discover | head -c 120
curl -sI https://sobabear.com/mini-apps/units/launch       # 302 to the browser copy
curl -sI https://sobabear.com/.well-known/apple-app-site-association   # still Vercel, application/json
curl -sI https://sobabear.com/                              # the blog, via Vercel
```

Open Snapnote → Explore → Mini-App Store and install or update an app.

### 5. Clean up MyBlog (after a week or so)

Remove `mini-apps/`, `public/mini-apps/`, `scripts/mini-apps/`, `lib/mini-apps/`, `pages/mini-apps/` and
`pages/api/mini-apps/` from MyBlog, and keep `public/.well-known/apple-app-site-association`. From step 4
on, publish only from this repository; publishing from both would split `releases.json`.

## Moving the catalog origin

`site.config.json` → `origin` decides where hosts fetch the catalog, which origin packages and remote
apps must come from, and every listing's `canonicalUrl` (signed). Host release builds compile the
catalog URL in, so the old origin must keep serving the same files until every build that reads it has
aged out. With Snapnote 8.14.0 live, `https://sobabear.com` stays the origin for the foreseeable future.

If it ever moves:

1. **This repository:** `site.config.json` (`origin`, `appLinks`); apps that call the platform's API
   declare the origin in `network` (Units), which needs a new version; the `platformOrigin` fallback in
   `kit/kit.js` (new versions only); then publish the changed apps and run
   `npm run miniapps -- catalog` to re-sign every listing.
2. **Each host** (Snapnote: Edison `Projects/MiniAppKit`): `MiniAppCatalogClient.swift` (production
   `catalogURL`, `remoteOrigins`), `MiniAppStoreView.swift` (universal-link host check, directory link,
   developer line), and `applinks:` in both entitlements files.
3. **The old origin** keeps serving until no build that reads it remains, then redirects its
   `/mini-apps` pages.
