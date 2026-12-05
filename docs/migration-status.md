# Migration status: MyBlog on Vercel → Open Mini Apps on Cloudflare

Hand-off notes for whoever continues this work (person or coding agent). Last updated 2026-12-05.
Read this file, then [deploy.md](deploy.md) (the full procedure) and [security.md](security.md).

## Goal

Mini-apps used to live inside MyBlog, the owner's Next.js site at `sobabear.com` on Vercel's Hobby
plan (non-commercial use only). They now live in this public repository so anyone can contribute a
mini-app by pull request, and they will be served by Cloudflare. Later, dedicated Open Mini Apps host
apps for iOS and Android will join Snapnote.

## Fixed facts (do not change without the owner)

- **Snapnote 8.14.0 is on the App Store (released 2026-12-04).** It compiles in
  `https://sobabear.com/mini-apps/v1/catalog.json` and only accepts packages from the same origin.
  So the origin stays `https://sobabear.com` (`site.config.json`). Do not move it.
- `sobabear.com` is shared: the blog stays on Vercel; only `/mini-apps*` and `/api/mini-apps/*` will
  be served by the Cloudflare Worker through Worker routes. `/.well-known/apple-app-site-association`
  stays on Vercel (MyBlog `public/.well-known/`).
- The live catalog is **sequence 8** and is byte-identical to `public/mini-apps/v1/catalog.json` here.
- The catalog signing key exists only on the owner's Mac (`~/.config/sobabear-miniapps/keys/`).
  Never generate a new key, never put a key in GitHub, CI or Cloudflare, and never run `publish` or
  `catalog` without the owner's explicit go-ahead.

## Done

| Step | Result |
|---|---|
| Repository created from MyBlog's mini-app files, fresh history | `main`, commits `486958a` … `042d6af` |
| Flat layout: `apps/ kit/ template/ contract/ tools/ test/ worker/` | `verify: ok`; Jest 173 pass; browser 17 pass |
| Origin and host settings in one file | `site.config.json` (origin `https://sobabear.com`) |
| Static site build for Cloudflare | `npm run build` → `dist/` (pages from the signed catalog, `_headers`, `_redirects`); page assets under `/mini-apps/_site/` so they work when only `/mini-apps*` is routed |
| Worker | `worker/`: `/api/mini-apps/v1/fx` (ECB rates, edge-cached) and the association file on its own hostnames |
| `wrangler.jsonc` | `workers_dev: true`; the two `routes` are written but **commented out** until the zone is active |
| Local check | `wrangler dev` on 8787: catalog, packages, per-release CSP, launch redirects, fx, AASA all correct. `wrangler deploy --dry-run` passes. No Cloudflare account was used |
| Contributor docs | README, CONTRIBUTING, SECURITY, LICENSE (MIT), PR template, "Report a mini-app" issue template |
| CI (`.github/workflows/ci.yml`) | Green on `main`. Jobs `test` (verify, Jest, browser, build all apps, build site) and `scope` (PRs only: flags changes outside `apps/<slug>/`, fails if outsiders touch maintainer files). No secrets |
| GitHub hardening (applied 2026-12-05) | Actions token read-only and cannot approve PRs; fork PR workflows need approval for all external contributors; secret scanning + push protection; Dependabot alerts; private vulnerability reporting; wiki and projects off; delete branch on merge; ruleset **"Protect main"** (PR, 1 approval, code owner review, checks `test` and `scope`, no force push or deletion; repository admins bypass, so the owner can push directly) |

## Next steps, in order

Owner = needs the owner's accounts. Agent = can be done in this repository.

1. **Owner: Cloudflare account.** Sign up (Free), turn on two-factor authentication. There is no
   Cloudflare account yet.
2. **Owner: turn off DNSSEC at Squarespace** (the registrar). `sobabear.com` has a DS record today;
   changing nameservers while it is on breaks resolution for the blog too. Wait until
   `dig +short DS sobabear.com` prints nothing.
3. **Owner: add `sobabear.com` to Cloudflare** (Free). Compare every record with Squarespace's DNS page
   and copy what is missing. Apex and `www` → Vercel (`A 76.76.21.21`), **Proxied**. The `api`
   subdomain points at a separate server: keep it **DNS only**. SSL/TLS mode **Full (strict)**.
4. **Owner: switch nameservers** at Squarespace to Cloudflare's two. Wait for "Active". Check the
   blog (`curl -sI https://sobabear.com` shows `server: cloudflare`) and `api.sobabear.com`. Then enable
   DNSSEC in Cloudflare and add its DS record at Squarespace.
5. **Owner: connect the repository** in Workers & Pages → Import a repository. Allow the Cloudflare
   GitHub app access to **only** this repository. Build `npm run build`, deploy `npx wrangler deploy`,
   branch `main`, and **turn off builds for non-production branches**.
6. **Agent: check the workers.dev deploy** (`https://open-mini-apps.<subdomain>.workers.dev`):
   catalog headers, a package, a web copy's CSP, fx. Commands are in deploy.md step 3.
7. **Agent: enable the routes.** Uncomment `routes` in `wrangler.jsonc`, commit, push. Then run the
   checks in deploy.md step 4: catalog and packages answer from Cloudflare (no `x-vercel-id`), fx works,
   the AASA and the blog still come from Vercel. Ask the owner to open Snapnote → Explore → Mini-App Store
   and install or update an app. Rollback: comment the routes out again and push.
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
- **Android host**: nothing exists yet. Port catalog verification (Ed25519), the strict ZIP reader,
  the installer and a WebView runtime with per-app origins and storage; prove it with
  `contract/fixtures/`.
- **Scale**: Workers Free allows 20,000 files per deploy (about 1,000 published versions); move
  `public/mini-apps/v1/apps/` to R2 before then. The whole-catalog signature should be split into an
  index plus per-app listings once there are a few hundred apps.

## Related repositories

- **MyBlog** (private, sibling checkout `../MyBlog`): the blog on Vercel; still serves the live mini-app
  files until step 7.
- **Edison** (private iOS monorepo): Snapnote and `Projects/MiniAppKit`, the iOS host runtime. Its
  catalog URL is in `Sources/Platform/MiniAppCatalogClient.swift`. Do not change it.
