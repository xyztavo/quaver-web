#!/usr/bin/env node
// Deploys Quaver Web to Cloudflare Workers (static assets + /api/pack range proxy).
// Usage: node cloudflare/deploy.mjs
//
// Requires Wrangler authentication (`npx wrangler login`). The script stages a
// temporary build containing index.html, css/, js/, assets/, worker.mjs and a
// generated wrangler.jsonc, then runs `wrangler deploy`.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('.', import.meta.url)));
const root = resolve(here, '..');
const out = join(tmpdir(), 'quaver-web-cf-build');

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'public'), { recursive: true });
cpSync(join(root, 'index.html'), join(out, 'public', 'index.html'));
for (const dir of ['css', 'js', 'assets']) {
  cpSync(join(root, dir), join(out, 'public', dir), { recursive: true });
}
cpSync(join(here, 'worker.mjs'), join(out, 'worker.mjs'));
writeFileSync(join(out, 'wrangler.jsonc'), `{
  "name": "quaver-web",
  "main": "worker.mjs",
  "compatibility_date": "2026-12-17",
  "workers_dev": true,
  "assets": {
    "directory": "./public",
    "binding": "ASSETS",
    "run_worker_first": ["/api/*"]
  },
  "observability": { "enabled": true },
  "routes": [
    { "pattern": "quaver.lunai.monster", "custom_domain": true }
  ]
}
`);

console.log(`Staged Cloudflare build at ${out}`);
const result = spawnSync('npx', ['--yes', 'wrangler@latest', 'deploy'], {
  cwd: out,
  stdio: 'inherit',
  env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' }
});
process.exit(result.status ?? 1);
