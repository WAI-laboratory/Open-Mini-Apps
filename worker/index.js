/**
 * The Cloudflare Worker in front of the static site (wrangler.jsonc). It only
 * runs for /api/* and /.well-known/* (assets.run_worker_first); everything
 * else, including the signed catalog and packages, is served as static assets
 * with the rules in dist/_headers.
 */
import config from '../site.config.json';
import { appSiteAssociation } from './aasa.js';
import { handleCrypto } from './crypto.js';
import { handleCurrency } from './currency.js';
import { handleDiscover } from './discover.js';
import { handleEarthquakes, handleEonet } from './earth.js';
import { handleEvent } from './events.js';
import { handleFx } from './fx.js';
import { handleStats } from './stats.js';

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/mini-apps/v1/fx') {
      return handleFx(request, { cache: caches.default, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (pathname === '/api/mini-apps/v1/crypto' || pathname.startsWith('/api/mini-apps/v1/crypto/')) {
      return handleCrypto(request, { cache: caches.default, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (pathname === '/api/mini-apps/v1/currency' || pathname.startsWith('/api/mini-apps/v1/currency/')) {
      return handleCurrency(request, { cache: caches.default, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (pathname === '/api/mini-apps/v1/earthquakes') {
      return handleEarthquakes(request, { cache: caches.default, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (pathname === '/api/mini-apps/v1/eonet') {
      return handleEonet(request, { cache: caches.default, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (pathname === '/api/mini-apps/v1/events') return handleEvent(request, env);
    if (pathname === '/api/mini-apps/v1/discover') {
      return handleDiscover(request, env, { cache: caches.default, waitUntil: (p) => ctx.waitUntil(p) });
    }
    if (pathname === '/api/mini-apps/v1/stats') return handleStats(request, env);
    if (pathname === '/.well-known/apple-app-site-association') {
      return new Response(JSON.stringify(appSiteAssociation(config.appLinks.appIDs, config.distPath), null, 2), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
