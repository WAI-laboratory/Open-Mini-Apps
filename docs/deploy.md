# Deploying on Cloudflare

The website, the signed catalog and the packages are static files. A small Worker answers two paths:
`/api/mini-apps/v1/fx` (exchange rates for Units) and `/.well-known/apple-app-site-association`
(universal links). Everything is configured in [`wrangler.jsonc`](../wrangler.jsonc).

```
npm run build      tools/site.js: public/ + generated pages + _headers + _redirects → dist/
npm run dev        build, then serve the Worker and dist/ on http://localhost:8787
npm run deploy     build, then `wrangler deploy` (needs `npx wrangler login` once)
```

`dist/` is never committed. Pages come only from the signed catalog, so merging a pull request changes
nothing on the site until a maintainer publishes.

## Cost

Workers Free covers this comfortably: static asset requests are served without running the Worker, and
the Worker itself (fx and the association file) gets 100,000 requests a day; fx responses are cached at
the edge for six hours. Workers Free allows 20,000 files per deployment; each published version adds
about 14 files, so move `public/mini-apps/v1/apps/` to R2 before roughly 1,000 versions. Cloudflare's
`_headers` allows 100 rules; `npm run build` fails before that limit (see `tools/lib/published.js`).

## One-time setup

1. **Cloudflare account.** Free plan.
2. **Domain.** Buy it in Cloudflare (Domain Registration → Register Domains; sold at cost), or add a
   domain you already own (Add a domain → change its nameservers at your registrar to the two Cloudflare
   gives you, then wait for "Active").
3. **Connect the repository.** Workers & Pages → Create → Import a repository → GitHub →
   `WAI-laboratory/Open-Mini-Apps`.
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
   - Production branch: `main`
   - **Turn off builds for non-production branches.** Pull requests come from forks; their code must
     never run with Cloudflare credentials. CI on GitHub already builds every pull request.
   The Worker name comes from `wrangler.jsonc` (`open-mini-apps`).
4. **Custom domain.** The Worker → Settings → Domains & Routes → Add → Custom domain → your apex domain
   (for example `example.com`). Cloudflare creates the DNS record and the certificate. If you also add
   `www`, redirect it to the apex with a Redirect Rule: Apple does not follow redirects for the
   association file, so the apex is the canonical host.
5. **Check it:**
   ```bash
   ORIGIN=https://example.com
   curl -sI $ORIGIN/mini-apps/v1/catalog.json                # 200, application/json, max-age=60, ETag
   curl -sI $ORIGIN/mini-apps/v1/apps/com.sobabear.units/1.1.0/package.zip   # 200, immutable
   curl -sI $ORIGIN/mini-apps/v1/apps/com.sobabear.units/1.1.0/web/          # CSP with connect-src for its origin
   curl -sI $ORIGIN/.well-known/apple-app-site-association   # 200, application/json, no redirect
   curl -s  $ORIGIN/api/mini-apps/v1/fx | head -c 100         # rates
   curl -sI $ORIGIN/mini-apps/units/launch                    # 302 to the browser copy
   ```
   Then run Apple's check: `https://app-site-association.cdn-apple.com/a/v1/<domain>` returns the same
   JSON once Apple's CDN has fetched it (it can take a while after the first deploy).

## Moving the catalog origin

`site.config.json` → `origin` decides where hosts fetch the catalog, which origin packages and remote
apps must come from, and every listing's `canonicalUrl` (signed). The catalog's URL is compiled into
each host's release build, so the origin can change freely only while no host build with the old origin
is in users' hands. Once one is, the old origin must keep serving the same files until those builds age
out.

To move it:

1. **This repository**
   - `site.config.json`: set `origin` (and `appLinks.appIDs` if hosts changed).
   - Apps that call the platform's own API declare that origin in `network` (Units). `network` is fixed
     per version, so change it in a version that is not yet published, or bump the version.
   - `kit/kit.js`: the fallback `platformOrigin` (used only when a page is not served over https).
     The kit is copied into packages, so this affects new versions only.
   - `npm run miniapps -- publish <changed apps>` and `npm run miniapps -- catalog` (re-signs every
     listing with the new `canonicalUrl`, new sequence). Then `npm run verify`, commit, push.
2. **Each host** (Snapnote: Edison `Projects/MiniAppKit`)
   - `MiniAppCatalogClient.swift`: the production `catalogURL` and `remoteOrigins`.
   - `MiniAppStoreView.swift`: the universal-link host check, the directory link and the developer line.
   - Both entitlements files: `applinks:<new host>`.
   - Ship that build only after the new origin serves the catalog and the association file.
3. **The old origin**: keep it serving until no build that reads it remains in testers' or users' hands,
   then redirect its `/mini-apps` pages to the new origin.
