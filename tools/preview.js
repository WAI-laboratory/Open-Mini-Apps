/* eslint-disable no-console */
/**
 * A development server that serves one mini-app the way Snapnote does: from
 * the root of its own origin, with the kit at kit/, the generated
 * miniapp.json, and the runtime Content-Security-Policy. Edit a file and
 * reload; nothing is cached.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { MIME_TYPES, extensionOf, packageManifestFor, runtimeCsp } = require('./lib/contract');
const platform = require('./lib/platform');

/**
 * @param {string} slug
 * @param {{port?: number, root?: string, extraConnect?: string[]}} options
 *   root: serve a built web/ directory instead of the live source.
 */
function createServer(slug, { root, extraConnect = [] } = {}) {
  const source = platform.loadSource(slug);
  const manifest = source.manifest;
  // Local API servers, so apps that declare network origins can reach them: `npm run dev` (the Worker) on 8787, a Next dev server on 3000.
  const csp = runtimeCsp([...manifest.network, 'http://localhost:8787', 'http://localhost:3000', ...extraConnect]);

  const resolveFile = (rel) => {
    if (root) return path.join(root, ...rel.split('/'));
    if (rel.startsWith('kit/')) return path.join(platform.pathsFor().kit, ...rel.slice(4).split('/'));
    if (rel === 'icon.svg') return path.join(source.dir, 'icon.svg');
    return path.join(source.dir, 'src', ...rel.split('/'));
  };

  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || manifest.entry;
    if (rel.endsWith('/')) rel += 'index.html';
    if (rel.split('/').includes('..')) {
      res.writeHead(400).end();
      return;
    }
    let body;
    if (rel === 'miniapp.json' && !root) {
      body = Buffer.from(JSON.stringify(packageManifestFor(manifest), null, 2));
    } else {
      const file = resolveFile(rel);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' }).end(`Not in the package: ${rel}`);
        return;
      }
      body = fs.readFileSync(file);
    }
    const type = MIME_TYPES[extensionOf(rel)] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Security-Policy': csp,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
  });
}

function serve(slug, { port = 4300 } = {}) {
  if (!slug) throw new Error('Usage: npm run miniapps -- preview <slug>');
  const server = createServer(slug);
  return new Promise((resolve) => {
    server.listen(port, () => {
      console.log(`Previewing ${slug} at http://localhost:${port}/ (runtime CSP on, kit at /kit/). Ctrl+C to stop.`);
      resolve(server);
    });
  });
}

module.exports = { createServer, serve };
