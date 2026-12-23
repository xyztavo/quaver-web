'use strict';

// ============================================================
// Direct community mapset downloads
//
// Reads the public "All Ranked" bulk map archives (Quaver playlist #1297)
// with HTTP Range requests: only the ZIP index and the selected .qp entry
// are downloaded. Range requests go through the local dev server proxy
// (/api/pack) because Google Drive rejects cross-site browser requests.
// ============================================================

class PackUnavailableError extends Error {
  constructor() {
    super('This mapset is not included in the public map packs yet.');
    this.name = 'PackUnavailableError';
    this.code = 'PACK_UNAVAILABLE';
  }
}

const PACKS = [
  { key: '4k-1', mode: 4, id: '1nY_-ClGyb9s26zAEHsepnS34MdD8_E6f', size: 4818513738, label: '4K Ranked Part 1' },
  { key: '4k-2', mode: 4, id: '1-Lp7D-YIehW5ShyYzPhi2hBGBzUDWUWz', size: 4818454995, label: '4K Ranked Part 2' },
  { key: '4k-3', mode: 4, id: '1sysv_vAhw2CMdQaAC54NePz74LkyJWv8', size: 4818462754, label: '4K Ranked Part 3' },
  { key: '4k-4', mode: 4, id: '1tCdqBYUL0o1efZktCvK7zWehp5C_Ya9K', size: 4819386646, label: '4K Ranked Part 4' },
  { key: '7k', mode: 7, id: '1AwodsZoyBwoUOFLXMvHWcMXCQfcWVo6j', size: 4790331657, label: '7K Ranked' }
];

const PackIndex = (() => {
  const CACHE_KEY = 'quaver-web.pack-index.v1';
  const PROXY = '/api/pack';
  const state = {
    status: 'idle', // idle | loading | ready | failed
    promise: null,
    map: new Map(), // mapset id -> [packIndex, comp, csize, usize, lho, flag, crc]
    loadedPacks: 0,
    failedPacks: 0,
    fromCache: false,
    listeners: []
  };

  function hydrate() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.v !== 1 || !parsed.entries) return false;
      const map = new Map();
      for (const key of Object.keys(parsed.entries)) {
        const id = Number(key);
        const entry = parsed.entries[key];
        if (Number.isInteger(id) && Array.isArray(entry) && entry.length === 7) map.set(id, entry);
      }
      if (map.size < 100) return false;
      state.map = map;
      state.status = 'ready';
      state.loadedPacks = PACKS.length;
      state.fromCache = true;
      return true;
    } catch (e) {
      return false;
    }
  }

  function persist() {
    try {
      const entries = {};
      for (const [id, entry] of state.map) entries[id] = entry;
      localStorage.setItem(CACHE_KEY, JSON.stringify({ v: 1, savedAt: Date.now(), entries }));
    } catch (e) { /* quota / storage unavailable */ }
  }

  function notify() {
    for (const fn of state.listeners.slice()) {
      try { fn(); } catch (e) { /* ignore listener errors */ }
    }
  }

  function packUrl(pack, start, end) {
    return `${PROXY}?pack=${encodeURIComponent(pack.key)}&start=${start}&end=${end}`;
  }

  async function fetchRange(pack, start, end) {
    const s = Math.max(0, Math.floor(start));
    const e = Math.min(pack.size - 1, Math.floor(end));
    const res = await fetch(packUrl(pack, s, e));
    if (!res.ok) throw new Error(`Pack proxy HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength !== e - s + 1) throw new Error('Unexpected range response size');
    return buf;
  }

  function readU64(dv, offset) {
    const lo = dv.getUint32(offset, true);
    const hi = dv.getUint32(offset + 4, true);
    return hi * 4294967296 + lo;
  }

  function parseCentralDirectory(cd) {
    const dv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
    const dec = new TextDecoder('utf-8');
    const entries = [];
    let pos = 0;
    while (pos + 46 <= cd.length && dv.getUint32(pos, true) === 0x02014b50) {
      const comp = dv.getUint16(pos + 10, true);
      const crc = dv.getUint32(pos + 16, true);
      let csize = dv.getUint32(pos + 20, true);
      let usize = dv.getUint32(pos + 24, true);
      const nlen = dv.getUint16(pos + 28, true);
      const elen = dv.getUint16(pos + 30, true);
      const clen = dv.getUint16(pos + 32, true);
      const disk = dv.getUint16(pos + 34, true);
      let lho = dv.getUint32(pos + 42, true);
      const name = dec.decode(cd.subarray(pos + 46, pos + 46 + nlen));
      if (csize === 0xffffffff || usize === 0xffffffff || lho === 0xffffffff || disk === 0xffff) {
        let p = pos + 46 + nlen;
        const end = p + elen;
        while (p + 4 <= end) {
          const eid = dv.getUint16(p, true);
          const esz = dv.getUint16(p + 2, true);
          if (eid === 0x0001) {
            let q = p + 4;
            if (usize === 0xffffffff && q + 8 <= p + 4 + esz) { usize = readU64(dv, q); q += 8; }
            if (csize === 0xffffffff && q + 8 <= p + 4 + esz) { csize = readU64(dv, q); q += 8; }
            if (lho === 0xffffffff && q + 8 <= p + 4 + esz) { lho = readU64(dv, q); q += 8; }
          }
          p += 4 + esz;
        }
      }
      entries.push({ name, comp, csize, usize, lho, crc });
      pos += 46 + nlen + elen + clen;
    }
    return entries;
  }

  async function fetchPackEntries(pack) {
    // 1. End of central directory (+ zip64 records) from the tail
    const tailLen = 131072;
    const tailStart = Math.max(0, pack.size - tailLen);
    const tail = await fetchRange(pack, tailStart, pack.size - 1);
    const tdv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tdv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('ZIP EOCD not found');
    let total = tdv.getUint16(eocd + 10, true);
    let cdSize = tdv.getUint32(eocd + 12, true);
    let cdOffset = tdv.getUint32(eocd + 16, true);
    if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
      let loc = -1;
      for (let i = eocd - 20; i >= 0; i--) {
        if (tdv.getUint32(i, true) === 0x07064b50) { loc = i; break; }
      }
      if (loc < 0) throw new Error('ZIP64 locator not found');
      const z64Offset = readU64(tdv, loc + 8);
      let z64;
      if (z64Offset >= tailStart) {
        z64 = tail.subarray(z64Offset - tailStart, z64Offset - tailStart + 56);
      } else {
        z64 = await fetchRange(pack, z64Offset, z64Offset + 55);
      }
      const zdv = new DataView(z64.buffer, z64.byteOffset, z64.byteLength);
      if (zdv.getUint32(0, true) !== 0x06064b50) throw new Error('Invalid ZIP64 EOCD');
      total = readU64(zdv, 32);
      cdSize = readU64(zdv, 40);
      cdOffset = readU64(zdv, 48);
    }
    // 2. Central directory
    let cd;
    if (cdOffset >= tailStart && cdOffset + cdSize <= pack.size) {
      cd = tail.subarray(cdOffset - tailStart, cdOffset - tailStart + cdSize);
    } else {
      cd = await fetchRange(pack, cdOffset, cdOffset + cdSize - 1);
    }
    // 3. Only keep .qp entries that follow the "<mapsetId> - <mapId>.qp" pattern
    const entries = parseCentralDirectory(cd);
    const out = [];
    for (const entry of entries) {
      const m = /^(\d+) - /.exec(entry.name);
      if (!m) continue;
      out.push([Number(m[1]), entry.comp, entry.csize, entry.usize, entry.lho, 0, entry.crc]);
    }
    return out;
  }

  async function loadAll() {
    if (state.status === 'ready') return state.map;
    if (state.promise) return state.promise;
    state.status = 'loading';
    state.promise = (async () => {
      const results = await Promise.allSettled(PACKS.map(async (pack, packIndex) => {
        const entries = await fetchPackEntries(pack);
        return { packIndex, entries };
      }));
      const map = new Map();
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          state.loadedPacks++;
          for (const [id, comp, csize, usize, lho, flag, crc] of result.value.entries) {
            if (!map.has(id)) map.set(id, [index, comp, csize, usize, lho, flag, crc]);
          }
        } else {
          state.failedPacks++;
          console.warn(`[PackIndex] ${PACKS[index].label} failed:`, result.reason && result.reason.message);
        }
      });
      state.map = map;
      state.status = map.size > 0 ? 'ready' : 'failed';
      if (map.size > 0) {
        if (state.failedPacks === 0) persist();
        notify();
      }
      return state.map;
    })();
    try {
      return await state.promise;
    } finally {
      state.promise = null;
    }
  }

  async function fetchMapset(id, onProgress) {
    await loadAll();
    const entry = state.map.get(Number(id));
    if (!entry) throw new PackUnavailableError();
    const [packIndex, comp, csize, usize, lho, , crc] = entry;
    const pack = PACKS[packIndex];
    if (!pack) throw new PackUnavailableError();

    // Local file header tells us where the compressed bytes start
    const header = await fetchRange(pack, lho, lho + 511);
    const hdv = new DataView(header.buffer, header.byteOffset, header.byteLength);
    if (hdv.getUint32(0, true) !== 0x04034b50) throw new Error('Invalid local ZIP header');
    const nlen = hdv.getUint16(26, true);
    const elen = hdv.getUint16(28, true);
    const dataStart = lho + 30 + nlen + elen;
    const dataEnd = dataStart + csize - 1;

    // Stream the compressed entry (progress is tracked from bytes received)
    const res = await fetch(packUrl(pack, dataStart, dataEnd));
    if (!res.ok) throw new Error(`Pack proxy HTTP ${res.status}`);
    let compressed;
    const total = Number(res.headers.get('content-length')) || csize;
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader();
      const chunks = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length) {
          chunks.push(value);
          received += value.length;
          if (onProgress) onProgress(Math.min(99, Math.round((received / total) * 100)));
        }
      }
      compressed = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) { compressed.set(chunk, offset); offset += chunk.length; }
    } else {
      compressed = new Uint8Array(await res.arrayBuffer());
    }

    let raw = null;
    if (comp === 0) {
      raw = compressed.buffer.slice(compressed.byteOffset, compressed.byteOffset + compressed.byteLength);
    } else if (comp === 8) {
      if (typeof DecompressionStream !== 'undefined') {
        try {
          const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
          raw = await new Response(stream).arrayBuffer();
        } catch (e) { raw = null; }
      }
      if (!raw) raw = await inflateWithJSZip(compressed, usize >>> 0, crc >>> 0);
    } else {
      throw new Error(`Unsupported ZIP compression method ${comp}`);
    }
    const check = new Uint8Array(raw.slice(0, 4));
    if (check[0] !== 0x50 || check[1] !== 0x4b) throw new Error('Downloaded mapset is not a valid .qp archive');
    if (onProgress) onProgress(100);
    return raw;
  }

  // Fallback for browsers without DecompressionStream('deflate-raw'):
  // wraps the raw deflate entry in a tiny valid ZIP so JSZip can inflate it.
  async function inflateWithJSZip(data, usize, crc) {
    const name = new TextEncoder().encode('map.qp');
    const localLen = 30 + name.length;
    const cdLen = 46 + name.length;
    const out = new Uint8Array(localLen + data.length + cdLen + 22);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0, true);
    dv.setUint16(8, 8, true);
    dv.setUint16(10, 0, true);
    dv.setUint16(12, 0, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, data.length, true);
    dv.setUint32(22, usize, true);
    dv.setUint16(26, name.length, true);
    dv.setUint16(28, 0, true);
    out.set(name, 30);
    out.set(data, localLen);
    const cd = localLen + data.length;
    dv.setUint32(cd, 0x02014b50, true);
    dv.setUint16(cd + 4, 20, true);
    dv.setUint16(cd + 6, 20, true);
    dv.setUint16(cd + 8, 0, true);
    dv.setUint16(cd + 10, 8, true);
    dv.setUint16(cd + 12, 0, true);
    dv.setUint16(cd + 14, 0, true);
    dv.setUint32(cd + 16, crc, true);
    dv.setUint32(cd + 20, data.length, true);
    dv.setUint32(cd + 24, usize, true);
    dv.setUint16(cd + 28, name.length, true);
    dv.setUint16(cd + 30, 0, true);
    dv.setUint16(cd + 32, 0, true);
    dv.setUint16(cd + 34, 0, true);
    dv.setUint16(cd + 36, 0, true);
    dv.setUint32(cd + 38, 0, true);
    dv.setUint32(cd + 42, 0, true);
    out.set(name, cd + 46);
    const eocd = cd + cdLen;
    dv.setUint32(eocd, 0x06054b50, true);
    dv.setUint16(eocd + 4, 0, true);
    dv.setUint16(eocd + 6, 0, true);
    dv.setUint16(eocd + 8, 1, true);
    dv.setUint16(eocd + 10, 1, true);
    dv.setUint32(eocd + 12, cdLen, true);
    dv.setUint32(eocd + 16, cd, true);
    dv.setUint16(eocd + 20, 0, true);
    const zip = await window.JSZip.loadAsync(out.buffer);
    const file = zip.file('map.qp');
    if (!file) throw new Error('Could not inflate mapset entry');
    return file.async('arraybuffer');
  }

  function onUpdate(fn) { state.listeners.push(fn); }

  if (!hydrate()) {
    // Rehydrate lazily on first use
  }

  return {
    load: loadAll,
    fetchMapset,
    has: id => state.map.has(Number(id)),
    count: () => state.map.size,
    onUpdate,
    getStatus: () => ({ status: state.status, loadedPacks: state.loadedPacks, failedPacks: state.failedPacks, totalPacks: PACKS.length, count: state.map.size, fromCache: state.fromCache }),
    getEntry: id => state.map.get(Number(id)) || null
  };
})();
