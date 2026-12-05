/**
 * Reads site.config.json: the origin that serves the catalog, the support
 * address and the host apps. One file, so moving to another domain is one
 * edit followed by a re-signed catalog (docs/deploy.md).
 */

const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '..', '..', 'site.config.json');
const config = JSON.parse(fs.readFileSync(FILE, 'utf8'));

if (!/^https:\/\/[a-z0-9.-]+$/.test(config.origin)) throw new Error('site.config.json: origin must be https://<host> with no path');
if (!/^\/[a-z0-9/-]+[a-z0-9]$/.test(config.distPath)) throw new Error('site.config.json: distPath must be an absolute path such as /mini-apps/v1');

module.exports = config;
