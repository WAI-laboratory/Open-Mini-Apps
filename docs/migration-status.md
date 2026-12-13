# Migration status: MyBlog on Vercel → Open Mini Apps on Cloudflare

Hand-off notes for whoever continues this work (person or coding agent). Last updated 2026-12-06.
Read this file, then [deploy.md](deploy.md) (the full procedure) and [security.md](security.md).

## Goal

Mini-apps used to live inside MyBlog, the owner's Next.js site at `sobabear.com` on Vercel's Hobby
plan (non-commercial use only). They now live in this public repository so anyone can contribute a
mini-app by pull request, and they will be served by Cloudflare. Later, dedicated Open Mini Apps host
apps for iOS and Android will join Snapnote.

## Fixed facts (do not change without the owner)

- **Snapnote 8.14.0 (2026-12-04) and 8.15.0 (2026-12-11) are on the App Store.** Every build compiles in
  `https://sobabear.com/mini-apps/v1/catalog.json` and only accepts packages from the same origin.
  So the origin stays `https://sobabear.com` (`site.config.json`). Do not move it.
- **Snapnote 8.15.0 enables the Runtime 2–5 operations** in its approved-capability list, so the
  catalog's Runtime 2, 4 and 5 listings (Media Prep, Voxel Studio, Golden Hour) install and run there.
- `sobabear.com` is shared. The blog stays on Vercel. The Cloudflare Worker routes cover `/mini-apps*`
  and `/api/mini-apps/*`. `/.well-known/apple-app-site-association`
  stays on Vercel (MyBlog `public/.well-known/`).
- The live catalog is **sequence 30** (2026-12-14) and is byte-identical to `public/mini-apps/v1/catalog.json` here.
- The catalog signing key exists only on the owner's Mac (`~/.config/sobabear-miniapps/keys/`).
  Never generate a new key, never put a key in GitHub, CI or Cloudflare, and never run `publish` or
  `catalog` without the owner's explicit go-ahead.

## Done

| Step | Result |
|---|---|
| Android host | [OpenMiniApp 1.1.0](https://play.google.com/store/apps/details?id=com.sobabear.openminiapp) is on Google Play and uses the signed catalog. |
| Repository created from MyBlog's mini-app files, fresh history | `main`, commits `486958a` … `042d6af` |
| Flat layout: `apps/ kit/ template/ contract/ tools/ test/ worker/` | `verify: ok`; Jest 173 pass; browser 17 pass |
| Origin and host settings in one file | `site.config.json` (origin `https://sobabear.com`) |
| Static site build for Cloudflare | `npm run build` → `dist/` (pages from the signed catalog, `_headers`, `_redirects`); page assets under `/mini-apps/_site/` so they work when only `/mini-apps*` is routed |
| Worker | `worker/`: `/api/mini-apps/v1/fx` (ECB rates, edge-cached) and the association file on its own hostnames |
| `wrangler.jsonc` | `workers_dev: true` and two Worker routes for the mini-app paths on the active zone |
| Local check | `wrangler dev` on 8787: catalog, packages, per-release CSP, launch redirects, fx, AASA all correct. `wrangler deploy --dry-run` passes. No Cloudflare account was used |
| Contributor docs | README, CONTRIBUTING, SECURITY, LICENSE (MIT), PR template, "Report a mini-app" issue template |
| CI (`.github/workflows/ci.yml`) | Green on `main`. Jobs `test` (verify, Jest, browser, build all apps, build site) and `scope` (PRs only: flags changes outside `apps/<slug>/`, fails if outsiders touch maintainer files). No secrets |
| GitHub hardening (applied 2026-12-05) | Actions token read-only and cannot approve PRs; fork PR workflows need approval for all external contributors; secret scanning + push protection; Dependabot alerts; private vulnerability reporting; wiki and projects off; delete branch on merge; ruleset **"Protect main"** (PR, 1 approval, code owner review, checks `test` and `scope`, no force push or deletion; repository admins bypass, so the owner can push directly) |

## DNS cutover (checked 2026-12-06 KST)

- Cloudflare reports the zone active and Full (strict) saved. On December 6 at 14:39 KST, the
  `.com` registry, Cloudflare DNS, Google DNS, and Quad9 all returned the Cloudflare nameservers.
  The new delegation was first verified at the registry on December 5 at 16:15 KST. The owner added
  the new DS at Squarespace on December 6. At 14:48 KST, Verisign RDAP reported signed delegation,
  and Cloudflare and Google DoH returned the matching DS and validated the apex, `www`, and `api`.
- The blog, catalog, exchange-rate API, and association file return HTTP 200 from Vercel through
  Cloudflare. `www` returns 308 to the apex. `api.sobabear.com` returns HTTP 200 directly from its
  separate server. The live catalog still matches the repository's bytes. Before the DNS cutover,
  the Units 1.1.0 ZIP also matched the repository and the browser copy had the expected CSP.
- The owner added `sobabear.com` to the Cloudflare Free plan. Before the nameserver switch, both
  assigned nameservers (`bella.ns.cloudflare.com` and `ivan.ns.cloudflare.com`) returned the same
  values as the existing DNS provider for all eight imported records. The Vercel origin presented
  valid HTTPS certificates for both the apex and `www`.
- The first Worker build (`49195d73`) succeeded. On the `workers.dev` endpoint, the signed catalog
  and Units 1.1.0 ZIP matched the repository bytes. The catalog cache lifetime, ZIP immutability,
  browser CSP, launch redirect, exchange-rate API, and association file also passed.

## Next steps, in order

Owner = needs the owner's accounts. Agent = can be done in this repository.

1. **Owner: Cloudflare account (sign-in confirmed).** Turn on two-factor authentication if it is
   still disabled.
2. **Owner: turn off DNSSEC at Squarespace (done).** The DS record has been removed. Check that public
   resolvers can resolve `sobabear.com` normally before switching nameservers.
3. **Owner: add `sobabear.com` to Cloudflare** (Free). Compare every record with Squarespace's DNS page
   and copy what is missing. Apex and `www` → Vercel (`A 76.76.21.21`), **Proxied**. The `api`
   subdomain points at a separate server: keep it **DNS only**. SSL/TLS mode **Full (strict)**.
4. **Owner: complete DNSSEC setup (done).** Squarespace published the Cloudflare DS record with
   key tag `2371`, algorithm `13`, and digest type `2`. Public DNSSEC and HTTPS checks passed.
5. **Owner: connect the repository (done).** `open-mini-apps` builds from `main` in Cloudflare.
   Review **Enable Preview Builds** under Settings → Build → Branch control and keep it off.
6. **Agent: check the workers.dev deploy (done).** See the first Worker build results above. The
   smoke test commands are in deploy.md step 3.
7. **Agent: deploy and check the routes.** `wrangler.jsonc` declares both routes. Run the checks in
   deploy.md step 4 after deployment. The catalog, packages, and fx endpoint should come from the
   Worker, and the AASA and blog should come from Vercel. Ask the owner to open Snapnote → Explore →
   Mini-App Store and install or update an app. Rollback: remove the two routes from `wrangler.jsonc`
   and push.
8. **Owner + agent, about a week later: clean up MyBlog.** Remove `mini-apps/`, `public/mini-apps/`,
   `scripts/mini-apps/`, `lib/mini-apps/`, `pages/mini-apps/`, `pages/api/mini-apps/`, the mini-app test
   files and the `miniapps` npm scripts. Keep `public/.well-known/apple-app-site-association`.
   MyBlog's product research (`docs/mini-apps/` research, opportunity matrix, ecosystem backlog) stays
   there, private.

## Publishing freeze until step 7

Until the routes serve `sobabear.com/mini-apps*`, the live files come from MyBlog on Vercel. Do not
publish from either repository in that window: publishing here would not reach users, and publishing in
MyBlog would split `releases.json`. After step 7, publish only from this repository.

Ready to publish once the freeze ends (owner runs `npm run miniapps -- publish <slug>`):
countdowns 1.2.1, devtools 1.0.2, pick 1.1.1, split 1.1.1, units 1.1.1.

## Owner to-dos outside the steps

- Require two-factor authentication for the `WAI-laboratory` organization. First confirm the other
  member has 2FA, or they are removed from the organization.
- Move the backup signing key (`~/.config/sobabear-miniapps/backup-keys/`) off the Mac to offline storage.
- The blog and Snapnote's other endpoints (for example `/api/class/catalog`) stay on Vercel Hobby, whose
  terms exclude commercial use. Separate decision.

## Later work (not started)

- **Contract changes for third-party apps** (needs a Snapnote release): a `publisher` field and
  "hide this developer" on devices (Guideline 4.7.1), and enforcing the `io.github.<user>.<name>` id
  namespace in CI.
- **Open Mini Apps iOS app**: a new Tuist project in Edison reusing `Projects/MiniAppKit` (host id such as
  `openminiapp-ios` added to `HOSTS` in `tools/lib/contract.js`); its App ID goes into
  `site.config.json` → `appLinks.appIDs` and into MyBlog's association file.
- **Scale**: Workers Free allows 20,000 files per deploy (about 1,000 published versions); move
  `public/mini-apps/v1/apps/` to R2 before then. The whole-catalog signature should be split into an
  index plus per-app listings once there are a few hundred apps.

## Related repositories

- **MyBlog** (private, sibling checkout `../MyBlog`): the blog on Vercel; still serves the live mini-app
  files until step 7.
- **Edison** (private iOS monorepo): Snapnote and `Projects/MiniAppKit`, the iOS host runtime. Its
  catalog URL is in `Sources/Platform/MiniAppCatalogClient.swift`. Do not change it.
