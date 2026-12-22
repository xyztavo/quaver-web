#!/usr/bin/env node
// Quaver Web — development server (static files + public map-pack range proxy)
// Usage: node dev-server.mjs [port]        (default: 5173)
//
// The /api/pack endpoint streams HTTP Range requests from the public "All Ranked"
// bulk map archives (Quaver playlist #1297). When deploying to Cloudflare, port
// this endpoint to a Worker / Pages Function at the same path.
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const PORT = Number(process.argv[2] || process.env.PORT || 5173);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.qp': 'application/octet-stream'
};

// Public "All Ranked" bulk map archives (Quaver playlist #1297)
const PACKS = {
  '4k-1': { id: '1nY_-ClGyb9s26zAEHsepnS34MdD8_E6f', size: 4818513738 },
  '4k-2': { id: '1-Lp7D-YIehW5ShyYzPhi2hBGBzUDWUWz', size: 4818454995 },
  '4k-3': { id: '1sysv_vAhw2CMdQaAC54NePz74LkyJWv8', size: 4818462754 },
  '4k-4': { id: '1tCdqBYUL0o1efZktCvK7zWehp5C_Ya9K', size: 4819386646 },
  '7k':   { id: '1AwodsZoyBwoUOFLXMvHWcMXCQfcWVo6j', size: 4790331657 }
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}

async function handlePack(res, url) {
  const key = url.searchParams.get('pack');
  const pack = PACKS[key];
  const start = Number(url.searchParams.get('start'));
  const end = Number(url.searchParams.get('end'));
  if (!pack || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end >= pack.size || end - start > 64 * 1024 * 1024) {
    return sendJson(res, 400, { error: 'invalid_range' });
  }
  try {
    const upstream = await fetch(`https://drive.usercontent.google.com/download?id=${pack.id}&export=download&confirm=t`, {
      headers: {
        Range: `bytes=${start}-${end}`,
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36'
      }
    });
    if (upstream.status !== 206 && upstream.status !== 200) throw new Error(`upstream HTTP ${upstream.status}`);
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length !== end - start + 1) throw new Error('unexpected upstream range length');
    res.writeHead(206, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': buf.length,
      'Content-Range': `bytes ${start}-${end}/${pack.size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store'
    });
    res.end(buf);
  } catch (e) {
    sendJson(res, 502, { error: 'pack_proxy_failed', message: String(e && e.message || e) });
  }
}

function safePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const normalized = normalize(decoded).replace(/^([/\\])+/, '');
  const target = resolve(join(ROOT, normalized));
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null;
  return target;
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const method = req.method || 'GET';

  if (url.pathname === '/api/pack') return handlePack(res, url);
  if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'not_found' });

  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method not allowed');
  }

  let filePath = safePath(url.pathname);
  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    const idx = join(filePath, 'index.html');
    if (existsSync(idx)) filePath = idx;
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('404 — Not found');
    log(req, 404, 0, started);
    return;
  }
  const stat = statSync(filePath);
  const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type, 'Content-Length': stat.size,
    'Cache-Control': 'no-store, no-cache, must-revalidate', 'Pragma': 'no-cache', 'Expires': '0', 'X-Content-Type-Options': 'nosniff'
  });
  if (method === 'HEAD') { res.end(); log(req, 200, 0, started); return; }
  const stream = createReadStream(filePath);
  stream.on('error', err => { console.error('[dev-server] read error:', err.message); if (!res.headersSent) res.writeHead(500); res.end('Internal error'); });
  stream.on('end', () => log(req, 200, stat.size, started));
  stream.pipe(res);
});

function log(req, status, bytes, started) {
  const time = new Date().toLocaleTimeString('en-US', { hour12: false });
  const size = bytes ? ` ${(bytes / 1024).toFixed(1)} kB` : '';
  console.log(`[${time}] ${status} ${req.method} ${req.url}${size} ${Date.now() - started}ms`);
}

server.on('error', err => {
  if (err.code === 'EADDRINUSE') console.error(`[dev-server] Port ${PORT} is already in use. Try: node dev-server.mjs ${PORT + 1}`);
  else console.error('[dev-server]', err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  Quaver Web — development server');
  console.log(`  Local:  http://localhost:${PORT}/`);
  console.log('  Packs:  /api/pack (range proxy for public ranked map packs)');
  console.log('');
});
