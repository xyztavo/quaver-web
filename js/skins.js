'use strict';

// ============================================================
// Official Quaver note skins (Bar / Arrow / Circle)
// Assets are downloaded from Quaver/Quaver.Resources and cached locally.
// ============================================================

const SKIN_DEFS = {
  bar: {
    id: 'bar', name: 'Bar', author: 'Janko', tagline: 'Default note skin', group: 'official', style: 'bar',
    description: 'The default Quaver skin: flat rectangular bars, smooth long-note bodies and square receptors with a glow when pressed.',
    source: 'Quaver.Resources/Textures/Skins/Bar'
  },
  arrow: {
    id: 'arrow', name: 'Arrow', author: 'Janko', tagline: 'Directional arrows', group: 'official', style: 'arrow',
    description: 'Directional arrows rotated per lane, with rounded long-note bodies. Downloaded from the official Quaver.Resources repository.',
    source: 'Quaver.Resources/Textures/Skins/Arrow'
  },
  circle: {
    id: 'circle', name: 'Circle', author: 'Janko', tagline: 'Circular notes', group: 'official', style: 'circle',
    description: 'Circular cyan notes with ring receptors and rounded long-note pillars. Downloaded from the official Quaver.Resources repository.',
    source: 'Quaver.Resources/Textures/Skins/Circle'
  },
  quixotic: {
    id: 'quixotic', name: 'Quixotic', author: 'danatationn', group: 'community', style: 'custom', community: true,
    tagline: 'Monochrome community skin · 4K / 7K', modes: [4, 7], license: 'WTFPL',
    description: 'A clean monochrome community skin made with lots of #2f2f2f and #d9d9d9. Includes 4K and 7K note sets, hold bodies, tails and receptors from the author\'s GitHub repository.',
    source: 'GitHub · danatationn/Quixotic',
    sourceUrl: 'https://github.com/danatationn/Quixotic',
    workshopUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=3119237347',
    previewUrl: 'https://raw.githubusercontent.com/danatationn/Quixotic/main/steam_workshop_preview.png',
    repoBase: 'https://raw.githubusercontent.com/danatationn/Quixotic/main/',
    cdnBase: 'https://cdn.jsdelivr.net/gh/danatationn/Quixotic@main/'
  },
  logskin: {
    id: 'logskin', name: 'Log-Skin', author: 'lowgain', group: 'community', style: 'custom', community: true,
    tagline: 'Community circle skin · 4K / 7K', modes: [4, 7], license: 'Public GitHub repo',
    description: 'Logan\'s Quaver circle skin: soft circular notes with ring receptors for 4K and 7K, pulled straight from the author\'s GitHub repository.',
    source: 'GitHub · lowgain/log-skin',
    sourceUrl: 'https://github.com/lowgain/log-skin',
    repoBase: 'https://raw.githubusercontent.com/lowgain/log-skin/master/',
    cdnBase: 'https://cdn.jsdelivr.net/gh/lowgain/log-skin@master/'
  },
  mach2: {
    id: 'mach2', name: 'mach2', author: 'prank855', group: 'community', style: 'custom', community: true,
    tagline: 'Community arrow skin · 4K', modes: [4], license: 'Public GitHub repo',
    description: 'mach2, a bold 4K arrow skin from the Steam Workshop. Loaded from the author\'s exported PNGs on GitHub. 7K falls back to the procedural bars.',
    source: 'GitHub · prank855/mach2',
    sourceUrl: 'https://github.com/prank855/mach2',
    workshopUrl: 'https://steamcommunity.com/sharedfiles/filedetails/?id=2551597268',
    previewUrl: 'https://raw.githubusercontent.com/prank855/mach2/master/export/steam_workshop_preview.png',
    repoBase: 'https://raw.githubusercontent.com/prank855/mach2/master/',
    cdnBase: 'https://cdn.jsdelivr.net/gh/prank855/mach2@master/'
  }
};
const OFFICIAL_SKIN_IDS = ['bar', 'arrow', 'circle'];
const COMMUNITY_SKIN_IDS = ['quixotic', 'logskin', 'mach2'];

const SKIN_RAW_BASE = 'https://raw.githubusercontent.com/Quaver/Quaver.Resources/master/Quaver.Resources/Textures/Skins/';
const SKIN_CDN_BASE = 'https://cdn.jsdelivr.net/gh/Quaver/Quaver.Resources@master/Quaver.Resources/Textures/Skins/';

const ARROW_STYLE = {
  4: { rows: [1, 1, 3, 0], rotations: [90, 0, 180, 270], colors: ['#2f88ff', '#2f88ff', '#f7c531', '#ff3b3b'] },
  7: { rows: [1, 6, 3, 4, 3, 6, 1], rotations: [90, 135, 180, 0, 180, 225, 270], colors: ['#2f88ff', '#2fb7e8', '#f7c531', '#f24a8e', '#f7c531', '#2fb7e8', '#2f88ff'] }
};

// Circle lane colours: cyan outer lanes, white circles in the two middle lanes.
const CIRCLE_COLORS = {
  4: ['#22d3ee', '#ffffff', '#ffffff', '#22d3ee'],
  7: ['#22d3ee', '#22d3ee', '#ffffff', '#ffffff', '#ffffff', '#22d3ee', '#22d3ee']
};

const Skins = (() => {
  const memory = new Map();       // id -> pack
  const inflight = new Map();     // id -> Promise<pack>
  const imagePromises = new Map(); // src -> Promise<Image>
  const assetListCache = {};

  function cacheKey(id) { return `quaver-web.skin.v2.${id}`; }

  function encodePath(path) {
    return path.split('/').map(encodeURIComponent).join('/');
  }

  function customPath(id, kind, index, mode) {
    // index is 1-based lane index
    if (id === 'mach2') {
      const i = kind === 'body' ? ((index - 1) % 2) + 1 : kind === 'end' ? ((index - 1) % 2) + 1 : index;
      if (kind === 'note') return `export/note-hitobject-${i}.png`;
      if (kind === 'body') return `export/note-holdbody-${i}.png`;
      if (kind === 'end') return `export/note-holdend-${i}.png`;
      if (kind === 'recUp') return `export/receptor-up-${i}.png`;
      if (kind === 'recDown') return `export/receptor-down-${i}.png`;
    }
    const base = `${mode}k/`;
    if (kind === 'note') return `${base}HitObjects/note-hitobject-${index}.png`;
    if (kind === 'body') return `${base}HitObjects/note-holdbody-${index}.png`;
    if (kind === 'end') return `${base}HitObjects/note-holdend-${index}.png`;
    if (kind === 'recUp') return `${base}Receptors/receptor-up-${index}.png`;
    if (kind === 'recDown') return `${base}Receptors/receptor-down-${index}.png`;
    return `${base}HitObjects/note-hitobject-${index}.png`;
  }

  function getAssets(id) {
    if (assetListCache[id]) return assetListCache[id];
    const def = SKIN_DEFS[id] || SKIN_DEFS.bar;
    const list = [];
    if (def.community) {
      for (const mode of (def.modes || [4])) {
        const laneCount = mode === 7 ? 7 : 4;
        for (let i = 1; i <= laneCount; i++) {
          for (const kind of ['note', 'body', 'end', 'recUp', 'recDown']) {
            list.push({ key: `${mode}:${kind}:${i}`, path: customPath(id, kind, i, mode) });
          }
        }
      }
      assetListCache[id] = list;
      return list;
    }
    const skinFolder = id.charAt(0).toUpperCase() + id.slice(1);
    for (const mode of [4, 7]) {
      const folder = mode === 4 ? 'Keys4' : 'Keys7';
      if (id === 'bar' || id === 'circle') {
        for (let i = 1; i <= mode; i++) {
          list.push({ key: `${mode}:note:${i}`, path: `${skinFolder}/${folder}/HitObjects/note-hitobject-${i}.png` });
          list.push({ key: `${mode}:body:${i}`, path: `${skinFolder}/${folder}/HitObjects/note-holdbody-${i}.png` });
          list.push({ key: `${mode}:end:${i}`, path: `${skinFolder}/${folder}/HitObjects/note-holdend-${i}.png` });
          list.push({ key: `${mode}:recUp:${i}`, path: `${skinFolder}/${folder}/Receptors/receptor-up-${i}.png` });
          list.push({ key: `${mode}:recDown:${i}`, path: `${skinFolder}/${folder}/Receptors/receptor-down-${i}.png` });
        }
      } else if (id === 'arrow') {
        list.push({ key: `${mode}:sheet`, path: `${skinFolder}/${folder}/HitObjects/note-hitobject-sheet@9x1.png` });
        list.push({ key: `${mode}:body:1`, path: `${skinFolder}/${folder}/HitObjects/note-holdbody-1.png` });
        list.push({ key: `${mode}:end:1`, path: `${skinFolder}/${folder}/HitObjects/note-holdend-1.png` });
        for (let i = 1; i <= mode; i++) {
          list.push({ key: `${mode}:recUp:${i}`, path: `${skinFolder}/${folder}/Receptors/receptor-up-${i}.png` });
          list.push({ key: `${mode}:recDown:${i}`, path: `${skinFolder}/${folder}/Receptors/receptor-down-${i}.png` });
        }
      }
    }
    assetListCache[id] = list;
    return list;
  }

  function loadImage(src) {
    if (imagePromises.has(src)) return imagePromises.get(src);
    const promise = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Image failed to load'));
      img.src = src;
    });
    imagePromises.set(src, promise);
    promise.catch(() => imagePromises.delete(src));
    return promise;
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Could not read skin asset'));
      reader.readAsDataURL(blob);
    });
  }

  async function fetchAsset(id, path) {
    const def = SKIN_DEFS[id] || {};
    const bases = def.community
      ? [def.cdnBase, def.repoBase]
      : [SKIN_CDN_BASE, SKIN_RAW_BASE];
    let lastError = null;
    for (const base of bases) {
      if (!base) continue;
      try {
        const res = await fetch(base + encodePath(path), { mode: 'cors' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (blob.size < 24) throw new Error('empty file');
        return await blobToDataUrl(blob);
      } catch (e) { lastError = e; }
    }
    throw new Error(`Could not download ${path} (${lastError ? lastError.message : 'network error'})`);
  }

  function readCache(id) {
    try {
      const raw = localStorage.getItem(cacheKey(id));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.v !== 1 || !parsed.files) return null;
      return parsed.files;
    } catch (e) {
      return null;
    }
  }

  function writeCache(id, files) {
    try {
      localStorage.setItem(cacheKey(id), JSON.stringify({ v: 1, savedAt: Date.now(), files }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function createPack(id, images) {
    const tintCache = new Map();
    const def = SKIN_DEFS[id] || {};
    const style = def.style || (id === 'arrow' || id === 'circle' ? id : 'bar');
    const custom = style === 'custom';
    const pick = (mode, kind, lane, fallbackCount) => {
      const i = lane + 1;
      let img = images.get(`${mode}:${kind}:${i}`);
      if (!img && custom) {
        for (let f = ((i - 1) % Math.max(1, fallbackCount || i)) + 1; f >= 1 && !img; f--) img = images.get(`${mode}:${kind}:${f}`);
        if (!img) img = images.get(`${mode}:${kind}:1`);
      }
      return img || null;
    };

    function tint(img, color, key) {
      if (!img) return null;
      const ck = `${key}|${color}`;
      if (tintCache.has(ck)) return tintCache.get(ck);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const c = canvas.getContext('2d');
      c.drawImage(img, 0, 0);
      c.globalCompositeOperation = 'source-in';
      c.fillStyle = color;
      c.fillRect(0, 0, canvas.width, canvas.height);
      tintCache.set(ck, canvas);
      return canvas;
    }

    function colorize(img, color, key) {
      if (!img) return null;
      const ck = `${key}|${color}`;
      if (tintCache.has(ck)) return tintCache.get(ck);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const c = canvas.getContext('2d');
      c.drawImage(img, 0, 0);
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = color;
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(img, 0, 0);
      tintCache.set(ck, canvas);
      return canvas;
    }

    function laneColor(mode, lane) {
      if (style === 'circle') return (CIRCLE_COLORS[mode] || CIRCLE_COLORS[4])[lane] || '#22d3ee';
      if (style === 'bar') return LANE_COLORS[mode][lane];
      if (style === 'arrow') return ARROW_STYLE[mode].colors[lane];
      return LANE_COLORS[mode] ? LANE_COLORS[mode][lane % LANE_COLORS[mode].length] : '#f1f5f9';
    }

    // Cache per-lane draw results so the render loop does zero allocations / map lookups per note.
    const drawCache = new Map();
    const cached = (key, fn) => {
      if (drawCache.has(key)) return drawCache.get(key);
      const value = fn();
      drawCache.set(key, value);
      return value;
    };

    return {
      id,
      def,
      images,
      style,
      custom,
      mode: 4,
      laneColor,
      hasMode(mode) {
        return cached(`has:${mode}`, () => style === 'arrow' ? images.has(`${mode}:sheet`) : images.has(`${mode}:note:1`));
      },
      note(mode, lane) {
        return cached(`note:${mode}:${lane}`, () => {
          const i = lane + 1;
          if (style === 'arrow') {
            const sheet = images.get(`${mode}:sheet`);
            if (!sheet) return null;
            const st = ARROW_STYLE[mode];
            return {
              type: 'sheet', img: sheet, row: st.rows[lane], rows: 9,
              rotation: st.rotations[lane] * Math.PI / 180
            };
          }
          if (style === 'circle') {
            const base = images.get(`${mode}:note:${i}`) || images.get(`${mode}:note:1`);
            if (!base) return null;
            return { type: 'image', img: tint(base, laneColor(mode, lane), `${mode}:note:${i}:${laneColor(mode, lane)}`) };
          }
          const img = custom ? pick(mode, 'note', lane, mode) : images.get(`${mode}:note:${i}`);
          if (!img) return null;
          return { type: 'image', img };
        });
      },
      body(mode, lane) {
        return cached(`body:${mode}:${lane}`, () => {
          if (style === 'arrow') {
            const img = images.get(`${mode}:body:1`);
            return img ? tint(img, ARROW_STYLE[mode].colors[lane], `${mode}:body:1:${lane}`) : null;
          }
          if (style === 'circle') {
            // Use the grayscale lane-1 hold body as a mask so every lane keeps the shading of the skin.
            const base = images.get(`${mode}:body:1`) || images.get(`${mode}:body:${lane + 1}`);
            return colorize(base, laneColor(mode, lane), `${mode}:body:circle`);
          }
          if (custom) return pick(mode, 'body', lane, 2);
          return images.get(`${mode}:body:${lane + 1}`) || null;
        });
      },
      tail(mode, lane) {
        return cached(`tail:${mode}:${lane}`, () => {
          if (style === 'arrow') {
            const img = images.get(`${mode}:end:1`);
            return img ? tint(img, ARROW_STYLE[mode].colors[lane], `${mode}:end:1:${lane}`) : null;
          }
          if (style === 'circle') {
            const base = images.get(`${mode}:end:1`) || images.get(`${mode}:end:${lane + 1}`);
            return colorize(base, laneColor(mode, lane), `${mode}:end:circle`);
          }
          if (custom) return pick(mode, 'end', lane, 2);
          return images.get(`${mode}:end:${lane + 1}`) || null;
        });
      },
      receptor(mode, lane, pressed) {
        return cached(`rec:${mode}:${lane}:${pressed ? 1 : 0}`, () => {
          if (style === 'circle') {
            const up = images.get(`${mode}:recUp:${lane + 1}`) || images.get(`${mode}:recUp:1`);
            if (!up) return null;
            if (pressed) return tint(up, laneColor(mode, lane), `${mode}:recDown:${lane + 1}:${laneColor(mode, lane)}`);
            return up;
          }
          const kind = pressed ? 'recDown' : 'recUp';
          if (custom) return pick(mode, kind, lane, mode);
          return images.get(`${mode}:${kind}:${lane + 1}`) || null;
        });
      }
    };
  }

  async function buildPackFromFiles(id, files) {
    const assets = getAssets(id);
    const images = new Map();
    await Promise.all(assets.map(async asset => {
      const src = files[asset.path];
      if (!src) return;
      try { images.set(asset.key, await loadImage(src)); } catch (e) { /* skip broken image */ }
    }));
    return createPack(id, images);
  }

  async function fromCache(id) {
    const files = readCache(id);
    if (!files) return null;
    const assets = getAssets(id);
    const complete = assets.every(asset => typeof files[asset.path] === 'string' && files[asset.path].startsWith('data:'));
    if (!complete) return null;
    const pack = await buildPackFromFiles(id, files);
    memory.set(id, pack);
    return pack;
  }

  async function download(id, onProgress) {
    if (!SKIN_DEFS[id]) throw new UserError('Unknown skin.');
    if (memory.has(id)) return memory.get(id);
    if (inflight.has(id)) return inflight.get(id);
    const promise = (async () => {
      const assets = getAssets(id);
      const files = {};
      let done = 0;
      let failed = null;
      const queue = assets.slice();
      async function worker() {
        while (queue.length && !failed) {
          const asset = queue.shift();
          try {
            files[asset.path] = await fetchAsset(id, asset.path);
            done++;
            if (onProgress) onProgress(done, assets.length);
          } catch (e) {
            failed = e;
            throw e;
          }
        }
      }
      try {
        await Promise.all(Array.from({ length: 6 }, () => worker()));
      } catch (e) {
        throw new UserError(`Could not download the ${SKIN_DEFS[id].name} skin. Check your connection and try again.`);
      }
      if (done < assets.length) throw new UserError(`Could not download the ${SKIN_DEFS[id].name} skin completely.`);
      writeCache(id, files);
      const pack = await buildPackFromFiles(id, files);
      memory.set(id, pack);
      return pack;
    })();
    inflight.set(id, promise);
    try {
      return await promise;
    } finally {
      inflight.delete(id);
    }
  }

  async function ensure(id, onProgress) {
    if (!SKIN_DEFS[id]) id = 'circle';
    if (memory.has(id)) return memory.get(id);
    if (inflight.has(id)) return inflight.get(id);
    const p = (async () => {
      const cached = await fromCache(id);
      if (cached) {
        if (onProgress) onProgress(getAssets(id).length, getAssets(id).length);
        return cached;
      }
      return download(id, onProgress);
    })();
    return p;
  }

  function isAvailable(id) {
    return memory.has(id) || Boolean(readCache(id));
  }

  // ------------------------------------------------------------
  // Preview canvas rendering (also works before the skin is downloaded)
  // ------------------------------------------------------------

  const previewTintCache = new Map();
  function previewTinted(img, color, key) {
    const ck = `${key}|${color}`;
    if (previewTintCache.has(ck)) return previewTintCache.get(ck);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const c = canvas.getContext('2d');
    c.drawImage(img, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = color;
    c.fillRect(0, 0, canvas.width, canvas.height);
    previewTintCache.set(ck, canvas);
    return canvas;
  }

  function drawImageRotated(ctx, img, cx, cy, w, h, rotation) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation || 0);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawPreview(canvas, skinId, mode) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#151515';
    ctx.fillRect(0, 0, W, H);

    const laneCount = mode === 7 ? 7 : 4;
    const laneW = mode === 7 ? 84 : 118;
    const totalW = laneW * laneCount;
    const laneX = Math.round((W - totalW) / 2);
    const hitY = Math.round(H - 86);
    const pack = memory.get(skinId) || null;
    const customPack = pack && pack.custom;
    const colors = skinId === 'bar' ? LANE_COLORS[mode] : skinId === 'arrow' ? ARROW_STYLE[mode].colors : skinId === 'circle' ? CIRCLE_COLORS[mode] : customPack ? LANE_COLORS[mode] : new Array(laneCount).fill('#22d3ee');

    // stage
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(laneX, 0, totalW, H);
    for (let i = 0; i < laneCount; i++) {
      if (i % 2 === 1) {
        ctx.fillStyle = 'rgba(255,255,255,0.018)';
        ctx.fillRect(laneX + i * laneW, 0, laneW, H);
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let i = 1; i < laneCount; i++) ctx.fillRect(Math.round(laneX + i * laneW), 0, 1, H);
    ctx.fillStyle = '#25d9e8';
    ctx.fillRect(laneX, 0, 1, H);
    ctx.fillRect(laneX + totalW - 1, 0, 1, H);

    const hasPack = Boolean(pack && pack.hasMode(mode));

    function drawNote(cx, y, lane, scale = 1) {
      const color = colors[lane];
      if (hasPack) {
        const info = pack.note(mode, lane);
        if (info && info.type === 'sheet') {
          const img = info.img;
          const cellH = img.height / info.rows;
          const size = laneW * 0.86 * scale;
          ctx.save();
          ctx.translate(cx, y);
          ctx.rotate(info.rotation);
          ctx.drawImage(img, 0, info.row * cellH, img.width, cellH, -size / 2, -size / 2, size, size);
          ctx.restore();
          return;
        }
        if (info && info.img) {
          if (skinId === 'circle') {
            const size = laneW * 0.8 * scale;
            ctx.drawImage(info.img, cx - size / 2, y - size / 2, size, size);
          } else if (customPack) {
            const iw = info.img.naturalWidth || info.img.width || 1;
            const ih = info.img.naturalHeight || info.img.height || 1;
            const w = laneW * 0.82 * scale;
            const h = Math.min(w * 1.5, Math.max(w * 0.25, w * ih / iw));
            ctx.drawImage(info.img, cx - w / 2, y - h / 2, w, h);
          } else {
            const w = laneW * 0.82 * scale;
            const h = w / 2.56;
            ctx.drawImage(info.img, cx - w / 2, y - h / 2, w, h);
          }
          return;
        }
      }
      // Fallback shapes before the skin is downloaded
      if (skinId === 'circle') {
        const r = laneW * 0.36 * scale;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(cx, y, r, 0, Math.PI * 2); ctx.fill();
      } else if (skinId === 'arrow') {
        const size = laneW * 0.82 * scale;
        const rot = ARROW_STYLE[mode].rotations[lane] * Math.PI / 180;
        ctx.save();
        ctx.translate(cx, y);
        ctx.rotate(rot);
        ctx.fillStyle = color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, size * 0.42);
        ctx.lineTo(-size * 0.42, 0);
        ctx.lineTo(-size * 0.18, 0);
        ctx.lineTo(-size * 0.18, -size * 0.4);
        ctx.lineTo(size * 0.18, -size * 0.4);
        ctx.lineTo(size * 0.18, 0);
        ctx.lineTo(size * 0.42, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        const w = laneW * 0.82 * scale;
        const h = w / 2.56;
        ctx.fillStyle = color;
        roundRect(ctx, cx - w / 2, y - h / 2, w, h, 3);
        ctx.fill();
      }
    }

    function drawHold(lane, topY, bottomY) {
      const cx = laneX + lane * laneW + laneW / 2;
      const color = colors[lane];
      if (hasPack) {
        const img = pack.body(mode, lane);
        if (img) {
          const bodyW = skinId === 'arrow' ? laneW * 0.3 : skinId === 'circle' ? laneW * 0.36 : customPack ? laneW * 0.42 : laneW * 0.46;
          ctx.globalAlpha = 0.92;
          ctx.drawImage(img, cx - bodyW / 2, topY, bodyW, bottomY - topY);
          ctx.globalAlpha = 1;
          const tail = pack.tail(mode, lane);
          if (tail) {
            const tw = skinId === 'arrow' ? laneW * 0.38 : skinId === 'circle' ? laneW * 0.42 : customPack ? laneW * 0.62 : laneW * 0.7;
            const tRatio = customPack ? ((tail.naturalHeight || tail.height || 1) / (tail.naturalWidth || tail.width || 1)) : null;
            const th = customPack ? Math.max(tw * 0.25, Math.min(tw * 1.5, tw * tRatio)) : skinId === 'bar' ? tw / 2.56 : skinId === 'arrow' ? tw * 122 / 128 : tw * 234 / 256;
            if (skinId === 'arrow') {
              const rot = ARROW_STYLE[mode].rotations[lane] * Math.PI / 180;
              ctx.save(); ctx.translate(cx, topY); ctx.rotate(rot); ctx.drawImage(tail, -tw / 2, -th, tw, th); ctx.restore();
            } else if (customPack) {
              ctx.drawImage(tail, cx - tw / 2, topY, tw, th);
            } else {
              ctx.drawImage(tail, cx - tw / 2, topY - th, tw, th);
            }
          }
          return;
        }
      }
      const bw = skinId === 'arrow' ? laneW * 0.28 : skinId === 'circle' ? laneW * 0.36 : laneW * 0.44;
      ctx.fillStyle = color;
      roundRect(ctx, cx - bw / 2, topY, bw, bottomY - topY, bw / 2);
      ctx.fill();
    }

    function drawReceptor(lane, pressed) {
      const cx = laneX + lane * laneW + laneW / 2;
      const color = colors[lane];
      if (hasPack) {
        const img = pack.receptor(mode, lane, pressed);
        if (img) {
          if (skinId === 'bar') {
            const w = laneW * 1.16;
            const h = w * img.height / img.width;
            ctx.drawImage(img, cx - w / 2, hitY - h / 2, w, h);
          } else if (customPack) {
            const iw = img.naturalWidth || img.width || 1;
            const ih = img.naturalHeight || img.height || 1;
            const size = laneW * 0.92;
            const w = size, h = size * Math.max(0.35, Math.min(1.6, ih / iw));
            ctx.drawImage(img, cx - w / 2, hitY - h / 2, w, h);
          } else {
            const size = laneW * (skinId === 'arrow' ? 0.86 : 0.74);
            ctx.drawImage(img, cx - size / 2, hitY - size / 2, size, size);
          }
          return;
        }
      }
      if (skinId === 'arrow') {
        const size = laneW * 0.82;
        const rot = ARROW_STYLE[mode].rotations[lane] * Math.PI / 180;
        ctx.save();
        ctx.translate(cx, hitY);
        ctx.rotate(rot);
        ctx.lineWidth = 3;
        ctx.strokeStyle = pressed ? color : '#f2f2f2';
        if (pressed) ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, size * 0.42);
        ctx.lineTo(-size * 0.42, 0);
        ctx.lineTo(-size * 0.18, 0);
        ctx.lineTo(-size * 0.18, -size * 0.4);
        ctx.lineTo(size * 0.18, -size * 0.4);
        ctx.lineTo(size * 0.18, 0);
        ctx.lineTo(size * 0.42, 0);
        ctx.closePath();
        if (pressed) ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (skinId === 'circle') {
        const r = laneW * 0.33;
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#f4f4f4';
        ctx.beginPath(); ctx.arc(cx, hitY, r, 0, Math.PI * 2); ctx.stroke();
        if (pressed) {
          ctx.fillStyle = color;
          ctx.beginPath(); ctx.arc(cx, hitY, r - 2, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        const w = laneW * 0.62;
        ctx.fillStyle = pressed ? color : '#101010';
        ctx.strokeStyle = pressed ? '#ffffff' : color;
        ctx.lineWidth = pressed ? 2.5 : 1.5;
        roundRect(ctx, cx - w / 2, hitY - w / 2, w, w, 3);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Receptors
    for (let i = 0; i < laneCount; i++) drawReceptor(i, i === 1 || i === laneCount - 2);

    // Long note on lane 1 (or lane 0)
    const lnLane = Math.min(1, laneCount - 1);
    drawHold(lnLane, 120, 232);
    drawNote(laneX + lnLane * laneW + laneW / 2, 232, lnLane);

    // Falling notes
    const positions = [
      [0, 64], [laneCount - 1, 84], [lnLane, 48],
      [2, 128], [laneCount - 2, 168], [1, 268]
    ];
    for (const [lane, y] of positions) {
      if (lane < 0 || lane >= laneCount) continue;
      if (lane === lnLane && y === 48) continue;
      drawNote(laneX + lane * laneW + laneW / 2, y, lane);
    }
  }

  return {
    defs: SKIN_DEFS,
    circleColors: CIRCLE_COLORS,
    officialIds: OFFICIAL_SKIN_IDS,
    communityIds: COMMUNITY_SKIN_IDS,
    getAssets,
    ensure,
    download,
    isAvailable,
    getPack: id => memory.get(id) || null,
    drawPreview
  };
})();
