#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * npm run miniapps -- <command>
 *
 *   new <slug> [--id com.sobabear.x] [--name "Name"]  scaffold apps/<slug> from the template
 *   preview <slug> [--port 4300]   serve the source with the kit and the runtime CSP
 *   dev [slug...] [--apps <slug,...>] [--port 4310] [--local]   serve unpublished apps to a host's developer mode (docs/host-developer-mode.md)
 *   dev [slug...] [--apps <slug,...>] --out <dir> [--packages-only]   write the same dev catalog and packages as static files
 *   build [slug...]                build packages into .mini-apps/build and print sizes (no publishing)
 *   publish [slug...]              build, write immutable packages, sign the catalog (needs a signing key)
 *   catalog                        re-sign the catalog after a metadata-only change (needs a signing key)
 *   revoke <id> <version|*> --reason "..."   withdraw a release (needs a signing key)
 *   verify                         check catalog, signatures, packages and sources (no key needed; run in CI)
 *   keygen <keyId>                 create a signing key in ~/.config/sobabear-miniapps/keys
 *   screenshots <slug>             render store screenshots with Puppeteer
 */

const fs = require('fs');
const path = require('path');
const { ContractError } = require('./lib/contract');
const platform = require('./lib/platform');
const { DEFAULT_KEY_DIR, generateKey, loadSigningKeys } = require('./lib/signing');

function option(args, name, fallback) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = args[index + 1];
  args.splice(index, 2);
  return value;
}

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

async function main(argv) {
  const [command, ...args] = argv;
  switch (command) {
    case 'keygen': {
      const keyId = args[0];
      if (!keyId || !/^[a-z0-9-]{3,40}$/.test(keyId)) throw new ContractError('Usage: keygen <keyId> (lower-case letters, digits, hyphens)');
      const dir = option(args, 'dir', DEFAULT_KEY_DIR);
      const file = path.join(dir, `${keyId}.json`);
      if (fs.existsSync(file)) throw new ContractError(`${file} already exists`);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const key = generateKey(keyId);
      fs.writeFileSync(file, `${JSON.stringify(key, null, 2)}\n`, { mode: 0o600 });
      console.log(`Private key written to ${file} (mode 600). Back it up somewhere safe; it never goes in git.`);
      console.log('Add this entry to contract/trusted-keys.json and to MiniAppTrust.swift in Snapnote:');
      console.log(JSON.stringify({ keyId, algorithm: 'ed25519', publicKey: key.publicKey }, null, 2));
      return;
    }
    case 'new': {
      require('./scaffold').scaffold(args[0], { id: option(args, 'id'), name: option(args, 'name') });
      return;
    }
    case 'preview': {
      const port = Number(option(args, 'port', '4300'));
      await require('./preview').serve(args[0], { port });
      return;
    }
    case 'dev': {
      const out = option(args, 'out');
      const port = Number(option(args, 'port', '4310'));
      const local = args.includes('--local');
      const packagesOnly = args.includes('--packages-only');
      // `--apps` is for CI: it names the apps to build even when the list is
      // empty (`--apps ""`), where no argument at all means every app.
      const appsIndex = args.indexOf('--apps');
      const onlyApps = appsIndex === -1 ? null : (args[appsIndex + 1] || '').split(',').map((slug) => slug.trim()).filter(Boolean);
      if (appsIndex !== -1) {
        if (args[appsIndex + 1] === undefined || args[appsIndex + 1].startsWith('--')) {
          throw new ContractError('Usage: --apps <slug,...> (use --apps "" to build no app)');
        }
        args.splice(appsIndex, 2);
      }
      const positional = args.filter((arg) => !arg.startsWith('--'));
      if (onlyApps !== null && positional.length) throw new ContractError('Use app names or --apps, not both');
      const slugs = onlyApps !== null ? onlyApps : positional.length ? positional : null;
      const dev = require('./dev-server');
      if (out) {
        const { root, doc } = dev.exportDevCatalog(new dev.DevBuilds({ slugs }), path.resolve(out), { web: !packagesOnly });
        console.log(`Wrote ${doc.catalog.apps.length} apps to ${path.relative(process.cwd(), root) || root}; serve ${path.resolve(out)} over https and enter that address in the host.`);
        doc.problems.forEach((problem) => console.log(`  ✗ ${problem.slug}: ${problem.messages.join('; ')}`));
        if (doc.problems.length) process.exitCode = 1;
        return;
      }
      await dev.serve({ slugs, port, host: local ? '127.0.0.1' : '0.0.0.0' });
      return;
    }
    case 'build': {
      const sources = platform.listSources().filter((s) => !args.length || args.includes(s.slug));
      const outRoot = path.join(platform.ROOT, '.mini-apps', 'build');
      for (const source of sources) {
        const build = platform.buildApp(source);
        if (build.remote) {
          console.log(`${source.slug.padEnd(14)} remote-web ${source.manifest.remote.url}`);
          continue;
        }
        const out = path.join(outRoot, source.manifest.id, source.manifest.version);
        fs.rmSync(out, { recursive: true, force: true });
        for (const file of build.files) {
          const target = path.join(out, 'web', ...file.path.split('/'));
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, file.data);
        }
        fs.writeFileSync(path.join(out, 'package.zip'), build.zip);
        console.log(`${source.slug.padEnd(14)} ${source.manifest.version.padEnd(8)} package ${kb(build.size).padStart(9)}  unpacked ${kb(build.unpackedSize).padStart(9)}  ${build.files.length} files  sha256 ${build.sha256.slice(0, 12)}…`);
        build.warnings.forEach((warning) => console.log(`  warning: ${warning}`));
      }
      console.log(`Output: ${path.relative(process.cwd(), outRoot)}`);
      return;
    }
    case 'publish': {
      platform.publish({ slugs: args, log: (line) => console.log(line) });
      const { errors } = platform.verify();
      if (errors.length) throw new ContractError('Published, but verify found problems', errors);
      console.log('verify: ok. Commit releases.json and public/mini-apps, then deploy.');
      return;
    }
    case 'catalog': {
      const paths = platform.pathsFor();
      const ledger = platform.loadLedger(paths);
      const result = platform.updateCatalog({ paths, ledger, sources: platform.listSources(paths), keys: loadSigningKeys() });
      console.log(result.changed ? `catalog signed as sequence ${result.sequence}` : `catalog unchanged at sequence ${result.sequence}`);
      return;
    }
    case 'revoke': {
      const reason = option(args, 'reason');
      const [id, version] = args;
      if (!id || !version || !reason) throw new ContractError('Usage: revoke <id> <version|*> --reason "why"');
      platform.revoke({ id, versions: [version], reason, log: (line) => console.log(line) });
      return;
    }
    case 'verify': {
      const { errors, notes } = platform.verify();
      notes.forEach((note) => console.log(`note: ${note}`));
      if (errors.length) throw new ContractError('verify failed', errors);
      console.log('verify: ok');
      return;
    }
    case 'screenshots': {
      await require('./screenshots').capture(args[0]);
      return;
    }
    default:
      console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace('#!/usr/bin/env node', '').replace(/^\/\*\*?|^ \* ?/gm, ''));
      if (command) process.exitCode = 1;
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof ContractError ? error.message : error);
  process.exitCode = 1;
});
