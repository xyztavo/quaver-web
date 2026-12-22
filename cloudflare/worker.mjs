// Quaver Web — Cloudflare Worker
// Serves the static app from the ASSETS binding and proxies /api/pack range requests
// for the public "All Ranked" bulk map archives (Quaver playlist #1297).

const PACKS = {
  '4k-1': { id: '1nY_-ClGyb9s26zAEHsepnS34MdD8_E6f', size: 4818513738 },
  '4k-2': { id: '1-Lp7D-YIehW5ShyYzPhi2hBGBzUDWUWz', size: 4818454995 },
  '4k-3': { id: '1sysv_vAhw2CMdQaAC54NePz74LkyJWv8', size: 4818462754 },
  '4k-4': { id: '1tCdqBYUL0o1efZktCvK7zWehp5C_Ya9K', size: 4819386646 },
  '7k':   { id: '1AwodsZoyBwoUOFLXMvHWcMXCQfcWVo6j', size: 4790331657 }
};

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';
const MAX_RANGE = 64 * 1024 * 1024;

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

async function handlePack(request, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const key = url.searchParams.get('pack');
  const pack = PACKS[key];
  const start = Number(url.searchParams.get('start'));
  const end = Number(url.searchParams.get('end'));
  if (!pack || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end >= pack.size || end - start > MAX_RANGE) {
    return json(400, { error: 'invalid_range' });
  }
  try {
    const upstream = await fetch(`https://drive.usercontent.google.com/download?id=${pack.id}&export=download&confirm=t`, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Range: `bytes=${start}-${end}`,
        'Accept-Encoding': 'identity',
        'User-Agent': USER_AGENT
      }
    });
    if (upstream.status !== 206 && upstream.status !== 200) {
      return json(502, { error: 'pack_proxy_failed', status: upstream.status });
    }
    const buf = await upstream.arrayBuffer();
    if (buf.byteLength !== end - start + 1) {
      return json(502, { error: 'pack_proxy_failed', message: `unexpected upstream range length ${buf.byteLength}` });
    }
    return new Response(request.method === 'HEAD' ? null : buf, {
      status: 206,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(buf.byteLength),
        'Content-Range': `bytes ${start}-${end}/${pack.size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=86400'
      }
    });
  } catch (e) {
    return json(502, { error: 'pack_proxy_failed', message: String((e && e.message) || e) });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/pack') return handlePack(request, url);
    if (url.pathname.startsWith('/api/')) return json(404, { error: 'not_found' });
    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  }
};
