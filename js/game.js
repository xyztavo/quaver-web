'use strict';

// ============================================================
// Game engine — Canvas 2D, native Quaver HUD & scoring
// ============================================================

const Game = (() => {
  const canvas = document.getElementById('game-canvas');
  const mainCtx = canvas.getContext('2d', { alpha: !!perfFix('bg') });
  let ctx = mainCtx;
  const hudCanvas = document.getElementById('hud-canvas');
  const hudCtx = hudCanvas ? hudCanvas.getContext('2d') : null;
  const bgCanvas = document.createElement('canvas');
  const bgCtx = bgCanvas.getContext('2d', { alpha: false });
  const TAU = Math.PI * 2;
  let bgDirty = true;
  let rendererReady = false;
  let gpuActive = false;

  // Optional performance caches / ?perf=1 overlay
  const particlePool = [];
  const judgeWidthCache = Object.create(null);
  const judgeGradCache = Object.create(null);
  const judgeColorRgb = Object.create(null);
  const textSprites = Object.create(null);
  let laneLabels = [];
  let laneRgb255 = [];
  let perfOverlay = null;
  let fpsOverlay = null;
  const fpsClock = { frames: 0, elapsed: 0 };
  const perfClock = { start: 0, frames: 0, dtSum: 0, dtMax: 0, jsSum: 0, jsMax: 0, keys: 0, drops: 0 };
  const PARTICLE_COUNTS = { marvelous: 5, perfect: 4, great: 3, good: 2, okay: 1, miss: 0 };
  const WHITE_RGB = { r: 255, g: 255, b: 255 };

  // ?fix=bg: keep the static background+stage in its own composited layer instead of
  // re-blitting a full-screen canvas every frame. Main canvas becomes transparent.
  if (perfFix('bg')) {
    bgCanvas.id = 'game-bg-canvas';
    bgCanvas.setAttribute('aria-hidden', 'true');
    bgCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
    if (canvas.parentNode) canvas.parentNode.insertBefore(bgCanvas, canvas);
  }

  // Optional WebGPU canvas layer (created lazily so Canvas 2D keeps working everywhere)
  const gpuCanvas = document.createElement('canvas');
  gpuCanvas.id = 'webgpu-canvas';
  gpuCanvas.setAttribute('aria-hidden', 'true');
  if (hudCanvas && hudCanvas.parentNode) hudCanvas.parentNode.insertBefore(gpuCanvas, hudCanvas);
  else canvas.parentNode.appendChild(gpuCanvas);

  // Geometry (CSS pixels)
  let viewW = 1, viewH = 1, dpr = 1;
  let laneCount = 4;
  let laneW = 80, totalW = 320, laneX = 0, hitLineY = 600;
  let noteW = 64, noteH = 25;
  let laneColors = LANE_COLORS[4].slice();
  let laneTheme = getLaneTheme(4);
  let scrollFactor = 0.45, lookaheadMs = 2000;

  // Cached per-run draw data (avoids per-frame allocations and per-note lookups)
  let laneLefts = [];
  let laneCenters = [];
  let laneGlowGrads = [];
  let laneRgbList = [];
  let laneHoldOverlays = [];
  let laneSprites = null; // { head, tail, body, recUp, recDown } -> per-lane baked canvas sprites
  let holdBodyW = 0;
  let noteRenderCursor = 0;
  let healthGrad = null;
  let labelFont = '600 11px Inter, sans-serif';

  // Run data
  let chart = null;
  let notes = [];
  let laneNotes = [];
  let cursors = [];
  let activeHolds = [];
  let bindings = [];
  let keyToLane = new Map();
  const heldKeys = new Set();
  const activePointers = new Map();
  const pointerLaneCounts = new Array(8).fill(0);
  let bgImage = null;
  let skinPack = null;
  let runToken = 0;
  let rafId = 0;
  let running = false;
  let lastFrameTs = 0;
  let g = null;

  function clearTextCache() {
    for (const key in textSprites) delete textSprites[key];
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      clearTextCache();
      for (const key in judgeWidthCache) delete judgeWidthCache[key];
      for (const key in judgeGradCache) delete judgeGradCache[key];
    });
  }

  function resetDrawCaches() {
    for (const key in judgeWidthCache) delete judgeWidthCache[key];
    for (const key in judgeGradCache) delete judgeGradCache[key];
    clearTextCache();
  }

  function hudIsMerged() {
    return !gpuActive && (perfFix('hud') || perfFix('bg'));
  }

  // ------------------------------------------------------------
  // Drawing helpers
  // ------------------------------------------------------------

  function rrOn(c, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + rad, y);
    c.lineTo(x + w - rad, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rad);
    c.lineTo(x + w, y + h - rad);
    c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    c.lineTo(x + rad, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rad);
    c.lineTo(x, y + rad);
    c.quadraticCurveTo(x, y, x + rad, y);
    c.closePath();
  }

  function rr(x, y, w, h, r) {
    rrOn(ctx, x, y, w, h, r);
  }

  function drawCoverImage(c, img, W, H) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    const ir = iw / ih;
    const cr = W / H;
    let dw, dh, dx, dy;
    if (ir > cr) { dh = H; dw = H * ir; dx = (W - dw) / 2; dy = 0; }
    else { dw = W; dh = W / ir; dx = 0; dy = (H - dh) / 2; }
    c.drawImage(img, dx, dy, dw, dh);
  }

  function useTextures() {
    return Boolean(skinPack && skinPack.hasMode(laneCount));
  }

  function receptorHalfHeight() {
    if (useTextures() && g) {
      if (g.skinId === 'bar') return laneW * 0.714;
      if (g.skinId === 'arrow') return laneW * 0.45;
      if (skinPack && skinPack.custom) return laneW * 0.44;
      return laneW * 0.42;
    }
    return laneW * 0.38;
  }

  function imgDims(img) {
    return [img.naturalWidth || img.width || 1, img.naturalHeight || img.height || 1];
  }

  // Bake a sprite into a canvas rendered at exact device-pixel size so the render loop can
  // blit it 1:1 with a plain drawImage (no per-note transforms / rescaling).
  function makeSprite(w, h, painter) {
    const cw = Math.max(1, w), ch = Math.max(1, h);
    const pw = Math.max(1, Math.ceil(cw * dpr));
    const ph = Math.max(1, Math.ceil(ch * dpr));
    const c = document.createElement('canvas');
    c.width = pw;
    c.height = ph;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    x.scale(pw / cw, ph / ch);
    painter(x, cw, ch);
    return { canvas: c, w: cw, h: ch };
  }

  function buildHeadSprite(lane, info, textured) {
    if (textured && info) {
      if (info.type === 'sheet') {
        const size = laneW * 0.86;
        return makeSprite(size, size, c => {
          const img = info.img;
          const cellH = img.height / info.rows;
          c.translate(size / 2, size / 2);
          c.rotate(info.rotation);
          c.drawImage(img, 0, info.row * cellH, img.width, cellH, -size / 2, -size / 2, size, size);
        });
      }
      const img = info.img;
      const [iw, ih] = imgDims(img);
      if (skinPack && skinPack.custom) {
        const w = noteW, h = Math.max(noteW * 0.25, Math.min(noteW * 1.6, noteW * ih / iw));
        return makeSprite(w, h, (c, W, H) => c.drawImage(img, 0, 0, W, H));
      }
      if (g && g.skinId === 'circle') {
        const size = laneW * 0.8;
        return makeSprite(size, size, (c, W, H) => c.drawImage(img, 0, 0, W, H));
      }
      return makeSprite(noteW, noteH, (c, W, H) => c.drawImage(img, 0, 0, W, H));
    }
    const w = laneW * 0.78, h = w / 2.56;
    return makeSprite(w, h, (c, W, H) => {
      c.fillStyle = laneColors[lane];
      rrOn(c, 0, 0, W, H, 3);
      c.fill();
    });
  }

  function buildTailSprite(lane, img, textured) {
    if (textured && img) {
      const [iw, ih] = imgDims(img);
      if (skinPack && skinPack.custom) {
        const w = laneW * 0.62, h = Math.max(w * 0.25, Math.min(w * 1.6, w * ih / iw));
        return makeSprite(w, h, (c, W, H) => c.drawImage(img, 0, 0, W, H));
      }
      if (g && g.skinId === 'arrow') {
        const w = laneW * 0.46, h = w * 122 / 128;
        const rot = ((ARROW_STYLE[laneCount] && ARROW_STYLE[laneCount].rotations[lane]) || 0) * Math.PI / 180;
        const side = Math.ceil(Math.hypot(w, h));
        return makeSprite(side, side, c => {
          c.translate(side / 2, side / 2);
          c.rotate(rot);
          c.drawImage(img, -w / 2, -h / 2, w, h);
        });
      }
      if (g && g.skinId === 'circle') {
        const w = laneW * 0.44, h = w * 234 / 256;
        return makeSprite(w, h, (c, W, H) => c.drawImage(img, 0, 0, W, H));
      }
      const w = noteW * 0.88, h = w / 2.56;
      return makeSprite(w, h, (c, W, H) => c.drawImage(img, 0, 0, W, H));
    }
    const w = laneW * 0.66, h = w / 2.56;
    return makeSprite(w, h, (c, W, H) => {
      c.fillStyle = laneColors[lane];
      rrOn(c, 0, 0, W, H, 3);
      c.fill();
    });
  }

  function buildBodySprite(lane, img, textured) {
    if (textured && img) {
      const [iw, ih] = imgDims(img);
      const w = holdBodyW;
      const bh = clamp(w * ih / iw, 8, 512);
      const sp = makeSprite(w, bh, c => c.drawImage(img, 0, 0, w, bh));
      sp.alphaIdle = 0.86;
      sp.alphaHeld = 0.96;
      sp.overlay = true;
      return sp;
    }
    const sp = makeSprite(holdBodyW, 16, (c, W, H) => {
      c.fillStyle = laneColors[lane];
      c.fillRect(0, 0, W, H);
    });
    sp.alphaIdle = 0.62;
    sp.alphaHeld = 0.75;
    sp.overlay = false;
    return sp;
  }

  function buildReceptorSprite(lane, img, active) {
    if (img) {
      const [iw, ih] = imgDims(img);
      if (g && g.skinId === 'bar') {
        const w = laneW * 1.32, h = w * ih / iw;
        return makeSprite(w, h, (c, W, H) => c.drawImage(img, 0, 0, W, H));
      }
      if (skinPack && skinPack.custom) {
        const w = laneW * 0.92, h = w * Math.max(0.35, Math.min(1.6, ih / iw));
        return makeSprite(w, h, (c, W, H) => c.drawImage(img, 0, 0, W, H));
      }
      const size = laneW * (g && g.skinId === 'arrow' ? 0.9 : 0.76);
      return makeSprite(size, size, (c, W, H) => c.drawImage(img, 0, 0, W, H));
    }
    const w = laneW * 0.66;
    return makeSprite(w, w, (c, W, H) => {
      rrOn(c, 0, 0, W, H, 4);
      c.fillStyle = active ? laneColors[lane] : '#101010';
      c.fill();
      c.strokeStyle = active ? '#ffffff' : laneColors[lane];
      c.lineWidth = active ? 2.5 : 1.5;
      c.stroke();
    });
  }

  function setupGeometry() {
    viewW = Math.max(320, window.innerWidth || 1280);
    viewH = Math.max(360, window.innerHeight || 720);
    // Internal render resolution: fixed at DPR capped at 2 (never downscaled).
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.max(1, Math.round(viewW * dpr));
    const pxH = Math.max(1, Math.round(viewH * dpr));
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    if (gpuCanvas.width !== pxW) gpuCanvas.width = pxW;
    if (gpuCanvas.height !== pxH) gpuCanvas.height = pxH;
    if (hudCanvas) {
      if (hudCanvas.width !== pxW) hudCanvas.width = pxW;
      if (hudCanvas.height !== pxH) hudCanvas.height = pxH;
    }

    const widthCap = (viewW * 0.92) / laneCount;
    laneW = laneCount === 4 ? clamp(viewH * 0.122, 60, 132) : clamp(viewH * 0.076, 38, 84);
    laneW = Math.min(laneW, widthCap);
    totalW = laneW * laneCount;
    laneX = Math.round((viewW - totalW) / 2);

    const halfFactor = g && g.skinId === 'bar' ? 0.72 : g && g.skinId === 'arrow' ? 0.45 : (skinPack && skinPack.custom) ? 0.45 : 0.40;
    hitLineY = Math.round(viewH - Math.max(84, laneW * halfFactor + 44));
    noteW = laneW * 0.82;
    noteH = noteW / 2.56;
    laneTheme = getLaneTheme(laneCount);
    laneColors = [];
    for (let i = 0; i < laneCount; i++) {
      const fallbackPalette = (g && g.skinId === 'circle') ? CIRCLE_COLORS[laneCount] : LANE_COLORS[laneCount];
      laneColors.push(skinPack && useTextures() ? skinPack.laneColor(laneCount, i) : fallbackPalette[i]);
    }
    scrollFactor = g ? g.scrollFactor : 0.45;
    lookaheadMs = (hitLineY + 160) / Math.max(0.05, scrollFactor);

    // Precompute everything the render loop needs per lane.
    laneLefts = []; laneCenters = []; laneGlowGrads = []; laneRgbList = []; laneRgb255 = []; laneHoldOverlays = [];
    const beamH = Math.min(hitLineY, 300);
    for (let i = 0; i < laneCount; i++) {
      const lx = laneX + i * laneW;
      const col = laneColors[i];
      laneLefts.push(lx);
      laneCenters.push(lx + laneW / 2);
      const beam = mainCtx.createLinearGradient(0, hitLineY, 0, hitLineY - beamH);
      beam.addColorStop(0, rgba(col, 0.26));
      beam.addColorStop(0.5, rgba(col, 0.09));
      beam.addColorStop(1, rgba(col, 0));
      laneGlowGrads.push(beam);
      laneHoldOverlays.push(rgba(col, 0.2));
      const rgb = hexToRgb(col);
      laneRgbList.push([rgb.r / 255, rgb.g / 255, rgb.b / 255]);
      laneRgb255.push(rgb);
    }

    holdBodyW = skinPack && skinPack.custom ? laneW * 0.42 : g && g.skinId === 'arrow' ? laneW * 0.3 : g && g.skinId === 'circle' ? laneW * 0.36 : noteW * 0.5;
    const textured = Boolean(skinPack && skinPack.hasMode(laneCount));
    const sprites = { head: [], tail: [], body: [], recUp: [], recDown: [] };
    for (let i = 0; i < laneCount; i++) {
      const noteInfo = textured ? skinPack.note(laneCount, i) : null;
      const tailImg = textured ? skinPack.tail(laneCount, i) : null;
      const bodyImg = textured ? skinPack.body(laneCount, i) : null;
      const recUpImg = textured ? skinPack.receptor(laneCount, i, false) : null;
      const recDownImg = textured ? skinPack.receptor(laneCount, i, true) : null;
      sprites.head.push(buildHeadSprite(i, noteInfo, textured));
      sprites.tail.push(buildTailSprite(i, tailImg, textured));
      sprites.body.push(buildBodySprite(i, bodyImg, textured));
      sprites.recUp.push(buildReceptorSprite(i, recUpImg, false));
      sprites.recDown.push(buildReceptorSprite(i, recDownImg, true));
    }
    laneSprites = sprites;
    if (gpuActive && GameGPU.isActive()) GameGPU.uploadSprites(laneSprites);
    laneLabels = bindings.map(code => keyLabel(code));
    resetDrawCaches();
    healthGrad = null;
    bgDirty = true;
  }

  function computeSummedScore(total) {
    const maxMultiplierCount = 150;
    const step = 10;
    let sum = 0;
    for (let i = 1; i <= total && i < maxMultiplierCount; i++) sum += 100 + step * Math.floor(i / step);
    if (total >= maxMultiplierCount) sum += (total - (maxMultiplierCount - 1)) * (100 + maxMultiplierCount);
    return sum;
  }

  function makeRuntime(speed, offsetMs, bindingsSnapshot, skinId, rating) {
    const total = chart.totalJudgements;
    return {
      phase: 'starting',
      rawTime: -LEAD_IN_SECONDS * 1000,
      playTime: -LEAD_IN_SECONDS * 1000 + offsetMs,
      pauseRawMs: 0,
      resuming: false,
      speed,
      offsetMs,
      bindings: bindingsSnapshot,
      skinId: skinId || 'quixotic',
      rating: (rating === null || rating === undefined || rating === '') ? null : (Number.isFinite(Number(rating)) ? Number(rating) : null),
      scrollFactor: speed * SCROLL_SPEED_BASE / 1000,
      smoothTiming: settings.smoothTiming !== false,
      visualTime: null,
      displayScore: 0,
      displayAccuracy: 100,
      displayHealth: 100,
      laneLight: new Array(laneCount).fill(0),
      stats: { marvelous: 0, perfect: 0, great: 0, good: 0, okay: 0, miss: 0 },
      processed: 0,
      accSum: 0,
      accuracy: 100,
      combo: 0,
      maxCombo: 0,
      comboPopAt: 0,
      comboBreakAt: 0,
      multiplierCount: 0,
      scoreCount: 0,
      score: 0,
      summedScore: computeSummedScore(total),
      total,
      health: 100,
      hitTimes: [],
      hitStats: [],
      history: [],
      flashes: new Array(laneCount).fill(0),
      particles: [],
      lastJudgement: null,
      serial: 0,
      endRawMs: 0
    };
  }

  // ------------------------------------------------------------
  // Lifecycle
  // ------------------------------------------------------------

  async function initRenderer() {
    if (rendererReady) return;
    rendererReady = true;
    try {
      const forced = (new URLSearchParams(location.search).get('renderer') || '').toLowerCase();
      if (forced === '2d' || forced === 'canvas') return;
      if (typeof GameGPU === 'undefined' || !GameGPU.isSupported()) return;
      const ok = await GameGPU.init(gpuCanvas);
      if (!ok) return;
      gpuActive = true;
      canvas.style.display = 'none';
      gpuCanvas.style.display = 'block';
      if (perfFix('bg')) bgCanvas.style.display = 'none';
    } catch (err) {
      console.warn('[QuaverWeb] WebGPU unavailable, using Canvas 2D:', err && err.message ? err.message : err);
    }
  }

  function disableGpu(reason) {
    if (!gpuActive) return;
    gpuActive = false;
    gpuCanvas.style.display = 'none';
    canvas.style.display = 'block';
    ctx = mainCtx;
    healthGrad = null;
    if (perfFix('bg')) bgCanvas.style.display = 'block';
    if (hudCanvas) hudCanvas.style.display = hudIsMerged() ? 'none' : '';
    if (reason) console.warn('[QuaverWeb] WebGPU disabled:', reason);
  }

  async function start(opts) {
    const token = ++runToken;
    stopLoop();
    AudioEngine.stopSource();

    chart = opts.chart;
    laneCount = chart.laneCount;
    skinPack = opts.skinPack || null;
    const requestedBindings = opts.settings && opts.settings.bindings ? opts.settings.bindings[modeKey(laneCount)] : null;
    bindings = (Array.isArray(requestedBindings) && requestedBindings.length === laneCount
      ? requestedBindings
      : DEFAULT_BINDINGS[modeKey(laneCount)]).slice();
    keyToLane = new Map();
    bindings.forEach((code, lane) => keyToLane.set(code, lane));
    heldKeys.clear();
    resetPointerInput();

    notes = chart.notes.map(n => ({
      lane: n.lane, start: n.start, end: n.end, isLN: n.isLN, status: 0, autoHold: false
    }));
    laneNotes = Array.from({ length: laneCount }, () => []);
    for (const n of notes) laneNotes[n.lane].push(n);
    cursors = new Array(laneCount).fill(0);
    activeHolds = Array.from({ length: laneCount }, () => []);
    noteRenderCursor = 0;

    bgImage = null;
    bgDirty = true;
    if (opts.bgPromise && typeof opts.bgPromise.then === 'function') {
      opts.bgPromise.then(img => {
        if (img && token === runToken) { bgImage = img; bgDirty = true; }
      }).catch(() => { /* no background */ });
    }

    g = makeRuntime(
      opts.settings.speed, opts.settings.offsetMs, bindings.slice(),
      opts.settings.skin || 'bar', opts.rating
    );

    AudioEngine.setTrack(opts.buffer);
    AudioEngine.setVolume(opts.settings.volume);
    AudioEngine.loadHitsound().catch(() => {});

    g.endRawMs = Math.max(AudioEngine.getBufferDurationMs(), chart.lastTime + 250) + 600 + Math.max(0, g.offsetMs);
    particlePool.length = 0;
    perfClock.start = 0;
    fpsClock.frames = 0;
    fpsClock.elapsed = 0;
    await initRenderer();
    setupGeometry();
    if (hudCanvas) hudCanvas.style.display = hudIsMerged() ? 'none' : '';
    if (perfFix('bg')) bgCanvas.style.display = gpuActive ? 'none' : 'block';
    if (perfOverlay) perfOverlay.style.display = SHOW_PERF_HUD ? 'block' : 'none';
    setFpsOverlayVisible(Boolean(settings.showFps));

    await AudioEngine.playFrom(-LEAD_IN_SECONDS);
    if (token !== runToken) return;
    g.phase = 'playing';
    lastFrameTs = performance.now();
    startLoop();
  }

  function stop() {
    runToken++;
    stopLoop();
    AudioEngine.stopSource();
    heldKeys.clear();
    resetPointerInput();
    if (hudCanvas) hudCanvas.style.display = '';
    if (perfOverlay) perfOverlay.style.display = 'none';
    setFpsOverlayVisible(false);
    particlePool.length = 0;
    g = null;
    chart = null;
    notes = [];
    laneNotes = [];
    activeHolds = [];
    cursors = [];
    bgImage = null;
    skinPack = null;
  }

  function pause() {
    if (!g || g.phase !== 'playing') return false;
    const pausedRaw = AudioEngine.pauseTimeMs();
    g.pauseRawMs = pausedRaw;
    g.rawTime = pausedRaw;
    g.playTime = pausedRaw + g.offsetMs;
    g.visualTime = g.playTime;
    g.phase = 'paused';
    stopLoop();
    resetPointerInput();
    heldKeys.clear();
    render();
    return true;
  }

  async function resume() {
    if (!g || g.phase !== 'paused' || g.resuming) return false;
    g.resuming = true;
    const token = runToken;
    for (let lane = 0; lane < laneCount; lane++) {
      const keyDown = heldKeys.has(bindings[lane]);
      for (const n of activeHolds[lane]) if (!keyDown) n.autoHold = true;
    }
    try {
      await AudioEngine.playFrom(g.pauseRawMs / 1000);
    } catch (e) {
      g.resuming = false;
      return false;
    }
    if (token !== runToken || !g || g.phase !== 'paused') {
      if (g) g.resuming = false;
      return false;
    }
    g.resuming = false;
    g.visualTime = null;
    g.phase = 'playing';
    lastFrameTs = performance.now();
    startLoop();
    return true;
  }

  function clearHeldKeys() { heldKeys.clear(); resetPointerInput(); }

  // ------------------------------------------------------------
  // Touch / mouse lane input (mobile + tablets)
  // ------------------------------------------------------------

  function resetPointerInput() {
    activePointers.clear();
    pointerLaneCounts.fill(0);
  }

  function laneFromClientX(clientX) {
    const target = gpuActive ? gpuCanvas : canvas;
    const rect = target.getBoundingClientRect();
    const cssX = rect.width > 0 ? (clientX - rect.left) * (viewW / rect.width) : clientX;
    return clamp(Math.floor((cssX - laneX) / Math.max(1, laneW)), 0, Math.max(0, laneCount - 1));
  }

  function onPointerDown(event) {
    if (!g || g.phase !== 'playing') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    if (activePointers.has(event.pointerId)) return;
    const lane = laneFromClientX(event.clientX);
    activePointers.set(event.pointerId, lane);
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch (e) { /* ok */ }
    pointerLaneCounts[lane]++;
    if (pointerLaneCounts[lane] === 1) handleKeyDown(bindings[lane], event.timeStamp);
  }

  function releasePointer(event) {
    const lane = activePointers.get(event.pointerId);
    if (lane === undefined) return;
    activePointers.delete(event.pointerId);
    pointerLaneCounts[lane] = Math.max(0, pointerLaneCounts[lane] - 1);
    if (pointerLaneCounts[lane] === 0) handleKeyUp(bindings[lane], event.timeStamp);
  }

  [canvas, gpuCanvas].forEach(target => {
    target.addEventListener('pointerdown', onPointerDown, { passive: false });
    target.addEventListener('pointerup', releasePointer);
    target.addEventListener('pointercancel', releasePointer);
    target.addEventListener('contextmenu', event => event.preventDefault());
  });

  // ------------------------------------------------------------
  // Loop
  // ------------------------------------------------------------

  function startLoop() {
    stopLoop();
    running = true;
    lastFrameTs = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  function stopLoop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function frame(ts) {
    if (!running) return;
    rafId = 0;
    if (!g || g.phase !== 'playing') { running = false; return; }
    const rawDt = Math.max(0, (ts - lastFrameTs) / 1000);
    const dt = Math.min(0.05, rawDt);
    lastFrameTs = ts;
    const jsStart = performance.now();
    update(dt, rawDt);
    if (g && g.phase === 'playing') {
      render();
      const jsMs = performance.now() - jsStart;
      updatePerfOverlay(rawDt, jsMs);
      updateFpsCounter(rawDt);
      rafId = requestAnimationFrame(frame);
    } else {
      running = false;
    }
  }

  function setFpsOverlayVisible(visible) {
    if (visible) {
      if (!fpsOverlay) {
        fpsOverlay = document.createElement('div');
        fpsOverlay.id = 'fps-counter';
        fpsOverlay.style.cssText = 'position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:10000;font:600 11px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;color:#9fe8f2;background:rgba(8,10,12,.6);border:1px solid rgba(38,219,233,.28);border-radius:3px;padding:2px 7px;pointer-events:none;white-space:nowrap;contain:layout paint;';
        document.body.appendChild(fpsOverlay);
      }
      fpsClock.frames = 0;
      fpsClock.elapsed = 0;
      fpsOverlay.textContent = '';
      fpsOverlay.style.display = 'block';
    } else if (fpsOverlay) {
      fpsOverlay.style.display = 'none';
    }
  }

  function updateFpsCounter(rawDt) {
    if (!settings.showFps || !fpsOverlay || fpsOverlay.style.display === 'none') return;
    fpsClock.frames += 1;
    fpsClock.elapsed += rawDt;
    if (fpsClock.elapsed < 0.5) return;
    const fps = fpsClock.frames / fpsClock.elapsed;
    fpsOverlay.textContent = `${fps.toFixed(0)} FPS · ${(1000 / Math.max(1, fps)).toFixed(1)} ms`;
    fpsClock.frames = 0;
    fpsClock.elapsed = 0;
  }

  function updatePerfOverlay(rawDt, jsMs) {
    if (!SHOW_PERF_HUD) return;
    if (!perfOverlay) {
      perfOverlay = document.createElement('div');
      perfOverlay.id = 'perf-hud';
      perfOverlay.style.cssText = 'position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:10000;font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;color:#9fe8f2;background:rgba(8,10,12,.78);border:1px solid rgba(38,219,233,.45);border-radius:4px;padding:4px 8px;pointer-events:none;white-space:pre;text-align:center;contain:layout paint;';
      document.body.appendChild(perfOverlay);
    }
    const pc = perfClock;
    const now = performance.now();
    if (!pc.start) pc.start = now;
    pc.frames += 1;
    pc.dtSum += rawDt * 1000;
    if (rawDt * 1000 > pc.dtMax) pc.dtMax = rawDt * 1000;
    pc.jsSum += jsMs;
    if (jsMs > pc.jsMax) pc.jsMax = jsMs;
    if (rawDt > 0.025) pc.drops += 1;
    const elapsed = now - pc.start;
    if (elapsed < 500) return;
    const fps = pc.frames * 1000 / elapsed;
    const avg = pc.dtSum / pc.frames;
    const jsAvg = pc.jsSum / pc.frames;
    const flags = PERF_ONLY.size ? ` · only ${Array.from(PERF_ONLY).join(',')}` : (PERF_OFF.size ? ` · off ${Array.from(PERF_OFF).join(',')}` : '');
    perfOverlay.textContent =
      `FPS ${fps.toFixed(0)} · frame ${avg.toFixed(1)}ms (max ${pc.dtMax.toFixed(1)}) · >25ms ${pc.drops}\n` +
      `JS ${jsAvg.toFixed(2)}ms (max ${pc.jsMax.toFixed(1)}) · particles ${g ? g.particles.length : 0} · keys/s ${(pc.keys * 1000 / elapsed).toFixed(0)}\n` +
      `renderer ${gpuActive ? 'webgpu' : 'canvas2d'} · dpr ${dpr.toFixed(2)}${flags}`;
    pc.start = now; pc.frames = 0; pc.dtSum = 0; pc.dtMax = 0; pc.jsSum = 0; pc.jsMax = 0; pc.keys = 0; pc.drops = 0;
  }

  // ------------------------------------------------------------
  // Judgement & scoring (Quaver ScoreProcessorKeys rules)
  // ------------------------------------------------------------

  function judgePressDelta(delta) {
    const abs = Math.abs(delta);
    if (abs <= JUDGEMENTS.marvelous.window) return 'marvelous';
    if (abs <= JUDGEMENTS.perfect.window) return 'perfect';
    if (abs <= JUDGEMENTS.great.window) return 'great';
    if (abs <= JUDGEMENTS.good.window) return 'good';
    if (abs <= JUDGEMENTS.okay.window) return 'okay';
    return null;
  }

  function judgeReleaseDiff(diff) {
    if (diff > RELEASE_WINDOW_OKAY) return 'good';
    const abs = Math.abs(diff);
    if (abs <= JUDGEMENTS.marvelous.releaseWindow) return 'marvelous';
    if (abs <= JUDGEMENTS.perfect.releaseWindow) return 'perfect';
    if (abs <= JUDGEMENTS.great.releaseWindow) return 'great';
    if (abs <= JUDGEMENTS.good.releaseWindow) return 'good';
    if (abs <= RELEASE_WINDOW_OKAY) return 'good';
    return 'miss';
  }

  const HEALTH_DELTA = { marvelous: 0.55, perfect: 0.45, great: 0.25, good: -2.5, okay: -4.5, miss: -5.5 };

  function applyJudgement(j) {
    if (!g) return;
    const meta = JUDGEMENTS[j];
    g.stats[j] += 1;
    g.processed += 1;
    g.accSum += meta.acc;
    g.accuracy = g.processed > 0 ? Math.max(g.accSum / g.processed, 0) : 100;
    g.hitTimes.push(performance.now() / 1000);
    if (g.hitTimes.length > 64) g.hitTimes.splice(0, g.hitTimes.length - 64);
    g.health = clamp(g.health + (HEALTH_DELTA[j] || 0), 0, 100);

    if (j === 'miss') {
      g.multiplierCount = Math.max(0, g.multiplierCount - 20);
      g.combo = 0;
      g.comboBreakAt = performance.now();
    } else {
      if (j === 'good') g.multiplierCount = Math.max(0, g.multiplierCount - 10);
      else g.multiplierCount = Math.min(150, g.multiplierCount + 1);
      g.combo += 1;
      if (g.combo > g.maxCombo) g.maxCombo = g.combo;
      g.comboPopAt = performance.now();
    }

    const multIndex = Math.floor(g.multiplierCount / 10);
    g.scoreCount += meta.score + multIndex * 10;
    g.score = g.summedScore > 0 ? Math.min(1000000, Math.floor(1000000 * g.scoreCount / g.summedScore)) : 0;

    // History for the native results graphs (accuracy / health / rating over song time).
    if (g.history.length < 20000) g.history.push({ t: g.playTime, acc: g.accuracy, health: g.health });
  }

  function registerHit(j, lane, opts = {}) {
    if (!g) return;
    g.lastJudgement = { key: j, at: performance.now(), release: Boolean(opts.release), serial: ++g.serial };
    g.flashes[lane] = 1;
    // Statistics for the native deviance graph / hit stats (mean + std. dev).
    if (g.hitStats.length < 20000) {
      g.hitStats.push({
        t: Number.isFinite(opts.at) ? opts.at : g.playTime,
        dev: (opts.deviance !== undefined && opts.deviance !== null && Number.isFinite(Number(opts.deviance))) ? Number(opts.deviance) : null,
        j,
        release: Boolean(opts.release),
        miss: j === 'miss'
      });
    }
    if (j !== 'miss') {
      spawnParticles(lane, j);
      if (!opts.release) AudioEngine.playHitsound();
    }
  }

  function spawnParticles(lane, j) {
    const color = laneColors[lane] || '#ffffff';
    const cx = laneCenters[lane] !== undefined ? laneCenters[lane] : laneX + lane * laneW + laneW / 2;
    const count = PARTICLE_COUNTS[j] || 0;
    if (!count) return;
    const cached = perfFix('cache');
    let colors = null;
    let lanePc = null, judgePc = null;
    if (cached) {
      lanePc = laneRgb255[lane] || WHITE_RGB;
      judgePc = judgeColorRgb[j];
      if (!judgePc) judgePc = judgeColorRgb[j] = hexToRgb(JUDGEMENTS[j].color);
    } else {
      colors = [color, '#ffffff', JUDGEMENTS[j].color];
    }
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.0;
      const speed = 80 + Math.random() * 210;
      const life = 0.24 + Math.random() * 0.28;
      const ci = i % 3;
      const pc = cached ? (ci === 0 ? lanePc : ci === 1 ? WHITE_RGB : judgePc) : hexToRgb(colors[ci]);
      const p = cached ? (particlePool.pop() || {}) : {};
      p.x = cx + (Math.random() - 0.5) * laneW * 0.5;
      p.y = hitLineY + (Math.random() - 0.5) * 6;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 20;
      p.life = life;
      p.maxLife = life;
      p.size = 1.4 + Math.random() * 2;
      p.color = cached ? (ci === 0 ? color : ci === 1 ? '#ffffff' : JUDGEMENTS[j].color) : colors[ci];
      p.r = pc.r / 255;
      p.g = pc.g / 255;
      p.b = pc.b / 255;
      g.particles.push(p);
    }
    if (g.particles.length > 160) {
      const removed = g.particles.splice(0, g.particles.length - 160);
      if (cached) for (const p of removed) particlePool.push(p);
    }
  }

  function finishHold(n, lane, j, opts = {}) {
    if (!n || n.status !== 1) return;
    n.status = 2;
    const holds = activeHolds[lane];
    const idx = holds.indexOf(n);
    if (idx !== -1) holds.splice(idx, 1);
    applyJudgement(j);
    registerHit(j, lane, {
      release: true,
      auto: Boolean(opts.auto),
      deviance: opts.deviance,
      at: n.end
    });
  }

  function processMisses(t) {
    for (let lane = 0; lane < laneCount; lane++) {
      const arr = laneNotes[lane];
      while (cursors[lane] < arr.length) {
        const n = arr[cursors[lane]];
        if (n.status !== 0) { cursors[lane]++; continue; }
        if (t > n.start + WINDOW_OKAY) {
          n.status = 3;
          cursors[lane]++;
          if (n.isLN) {
            applyJudgement('miss');
            applyJudgement('miss');
          } else {
            applyJudgement('miss');
          }
          registerHit('miss', lane, { at: n.start, deviance: null });
        } else {
          break;
        }
      }
    }
  }

  // Frame-rate independent smoothing (native NumberDisplay / HealthBar lerps).
  function approach(cur, target, dtMs, tauMs) {
    if (!Number.isFinite(target)) return cur;
    const diff = target - cur;
    if (Math.abs(diff) <= 0.001) return target;
    const k = tauMs <= 0 ? 1 : 1 - Math.exp(-dtMs / tauMs);
    const next = cur + diff * k;
    return Math.abs(target - next) <= 0.001 ? target : next;
  }

  function update(dt, rawDt) {
    if (!g || g.phase !== 'playing') return;
    g.rawTime = AudioEngine.getSongTimeMs();
    g.playTime = g.rawTime + g.offsetMs;
    const t = g.playTime;
    const dtMs = Math.min(100, Math.max(0, (rawDt === undefined ? dt : rawDt) * 1000));

    // Smooth visual clock (native "Smooth Audio/Frame Timing"): integrate frame delta so
    // note motion is not quantised to Web Audio render quanta, and gently pull it back
    // toward the audio clock. Judgements and scoring still use the audio clock directly.
    g.smoothTiming = settings.smoothTiming !== false;
    if (!g.smoothTiming) {
      g.visualTime = t;
    } else if (g.visualTime == null) {
      g.visualTime = t;
    } else {
      let v = g.visualTime + dtMs;
      const err = t - v;
      if (Math.abs(err) > 80) v = t;
      else v += err * Math.min(1, dtMs / 80);
      g.visualTime = v;
    }

    // Smoothed HUD values and column lighting (native NumberDisplay / HealthBar / ColumnLighting).
    g.displayScore = approach(g.displayScore, g.score, dtMs, 90);
    g.displayAccuracy = approach(g.displayAccuracy, g.accuracy, dtMs, 90);
    g.displayHealth = approach(g.displayHealth, g.health, dtMs, 30);
    for (let i = 0; i < laneCount; i++) {
      const active = heldKeys.has(bindings[i]) || activeHolds[i].length > 0;
      const target = active ? 1 : 0;
      g.laneLight[i] += (target - g.laneLight[i]) * Math.min(1, dtMs / (active ? 2 : 60));
      if (active && g.laneLight[i] > 0.999) g.laneLight[i] = 1;
      if (!active && g.laneLight[i] < 0.001) g.laneLight[i] = 0;
      if (g.flashes[i] > 0) g.flashes[i] = Math.max(0, g.flashes[i] - dt * 5.6);
    }

    processMisses(t);

    for (let lane = 0; lane < laneCount; lane++) {
      const holds = activeHolds[lane];
      if (!holds.length) continue;
      const keyDown = heldKeys.has(bindings[lane]);
      for (let i = holds.length - 1; i >= 0; i--) {
        const n = holds[i];
        if (n.status !== 1) { holds.splice(i, 1); continue; }
        if (!n.autoHold && !keyDown) n.autoHold = true;
        if (t > n.end + RELEASE_WINDOW_OKAY) finishHold(n, lane, 'good', { auto: true, deviance: (t - n.end) / 1.5 });
      }
    }

    const particles = g.particles;
    const pooled = perfFix('cache');
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (pooled) {
          particlePool.push(p);
          particles[i] = particles[particles.length - 1];
          particles.pop();
        } else {
          particles.splice(i, 1);
        }
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 920 * dt;
      p.vx *= Math.max(0, 1 - 1.6 * dt);
    }

    if (g.rawTime >= g.endRawMs) finish();
  }

  function finish() {
    if (!g || g.phase !== 'playing') return;
    g.rawTime = AudioEngine.getSongTimeMs();
    g.playTime = g.rawTime + g.offsetMs;

    for (let lane = 0; lane < laneCount; lane++) {
      while (cursors[lane] < laneNotes[lane].length) {
        const n = laneNotes[lane][cursors[lane]++];
        if (n.status === 0) {
          n.status = 3;
          if (n.isLN) { applyJudgement('miss'); applyJudgement('miss'); }
          else applyJudgement('miss');
        }
      }
      for (const n of activeHolds[lane].slice()) {
        if (n.status === 1) { n.status = 2; applyJudgement('good'); }
      }
      activeHolds[lane].length = 0;
    }

    const snapshot = {
      chart,
      stats: { ...g.stats },
      score: g.score,
      accuracy: g.accuracy,
      accSum: g.accSum,
      processed: g.processed,
      totalJudgements: g.total,
      maxCombo: g.maxCombo,
      combo: g.combo,
      speed: g.speed,
      offsetMs: g.offsetMs,
      skinId: g.skinId,
      rating: g.rating,
      songLengthMs: g.endRawMs,
      hitStats: g.hitStats.slice(),
      history: g.history.slice(),
      failed: false
    };
    g.phase = 'results';
    stopLoop();
    setFpsOverlayVisible(false);
    AudioEngine.stopSource();
    if (window.App && typeof App.onGameFinished === 'function') App.onGameFinished(snapshot);
  }

  // ------------------------------------------------------------
  // Input
  // ------------------------------------------------------------

  // Use the event's own timestamp (corrected for any handler delay) when judging so a
  // slow frame never makes an on-time key press look late.
  function eventSongTime(eventTs) {
    const raw = AudioEngine.getSongTimeMs();
    if (!Number.isFinite(eventTs) || eventTs <= 0) return raw + g.offsetMs;
    const now = performance.now();
    const lag = now - eventTs;
    if (!Number.isFinite(lag) || lag <= 0 || lag > 50) return raw + g.offsetMs;
    return raw - lag + g.offsetMs;
  }

  function handleKeyDown(code, eventTs) {
    if (!g || g.phase !== 'playing') return false;
    const lane = keyToLane.get(code);
    if (lane === undefined) return false;
    if (heldKeys.has(code)) return true;
    if (AudioEngine.getSongTimeMs() < 0) return true;
    heldKeys.add(code);
    if (SHOW_PERF_HUD) perfClock.keys += 1;

    const t = eventSongTime(eventTs);
    g.playTime = t;
    processMisses(t);

    const arr = laneNotes[lane];
    if (cursors[lane] < arr.length) {
      const n = arr[cursors[lane]];
      if (n && n.status === 0) {
        const diff = t - n.start;
        const abs = Math.abs(diff);
        if (abs <= WINDOW_OKAY) {
          const j = judgePressDelta(diff);
          if (n.isLN) {
            n.status = 1;
            n.autoHold = false;
            activeHolds[lane].push(n);
          } else {
            n.status = 2;
          }
          cursors[lane]++;
          applyJudgement(j);
          registerHit(j, lane, { deviance: diff, at: n.start });
        }
      }
    }
    return true;
  }

  function handleKeyUp(code, eventTs) {
    const lane = keyToLane.get(code);
    if (lane === undefined) return;
    heldKeys.delete(code);
    if (!g || g.phase !== 'playing') return;

    const holds = activeHolds[lane];
    if (!holds.length) return;
    const t = eventSongTime(eventTs);
    for (let i = holds.length - 1; i >= 0; i--) {
      const n = holds[i];
      if (!n || n.status !== 1) continue;
      if (n.autoHold) continue;
      const diff = t - n.end;
      finishHold(n, lane, judgeReleaseDiff(diff), { deviance: diff / 1.5 });
    }
  }

  // ------------------------------------------------------------
  // Render
  // ------------------------------------------------------------

  function render() {
    if (!g) return;
    if (gpuActive && !GameGPU.isActive()) disableGpu('device lost or unavailable');

    const needW = Math.max(1, Math.round(viewW * dpr));
    const needH = Math.max(1, Math.round(viewH * dpr));
    if (bgDirty || bgCanvas.width !== needW || bgCanvas.height !== needH) rebuildBackgroundCache(needW, needH);

    if (gpuActive) {
      GameGPU.beginFrame(viewW, viewH);
      if (GameGPU.isActive()) {
        drawLaneGlowGpu();
        drawNotesGpu();
        drawReceptorsGpu();
        drawParticlesGpu();
        GameGPU.endFrame();
      } else {
        disableGpu('device lost');
        renderScene2d();
        if (hudIsMerged()) { renderHud(true); return; }
      }
    } else if (hudIsMerged()) {
      renderScene2d();
      renderHud(true);
      return;
    } else {
      renderScene2d();
    }
    renderHud();
  }

  function reset2dTarget() {
    ctx = mainCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
  }

  function renderScene2d() {
    reset2dTarget();
    if (perfFix('bg')) ctx.clearRect(0, 0, viewW, viewH);
    else ctx.drawImage(bgCanvas, 0, 0, viewW, viewH);
    drawLaneGlow();
    drawNotes();
    drawReceptors();
    drawParticles();
  }

  function renderHud(merged) {
    if (!hudCtx) return;
    if (merged) {
      ctx = mainCtx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    } else {
      ctx = hudCtx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    if (!merged) ctx.clearRect(0, 0, viewW, viewH);
    drawReceptorLabels();
    drawHUD();
    drawCombo();
    drawJudgementFeedback();
    drawCountdown();
    ctx = mainCtx;
  }

  function rebuildBackgroundCache(pixelW, pixelH) {
    if (bgCanvas.width !== pixelW) bgCanvas.width = pixelW;
    if (bgCanvas.height !== pixelH) bgCanvas.height = pixelH;
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bgCtx.globalAlpha = 1;
    bgCtx.globalCompositeOperation = 'source-over';
    bgCtx.shadowBlur = 0;
    bgCtx.shadowColor = 'transparent';
    paintBackground(bgCtx);
    paintStage(bgCtx);
    if (gpuActive && GameGPU.isActive()) GameGPU.uploadBackground(bgCanvas);
    bgDirty = false;
  }

  function paintBackground(c) {
    const W = viewW, H = viewH;
    c.fillStyle = '#151515';
    c.fillRect(0, 0, W, H);
    if (bgImage && (bgImage.naturalWidth || bgImage.width)) {
      drawCoverImage(c, bgImage, W, H);
      // 75% dim, like the native background filter
      c.fillStyle = 'rgba(4, 4, 6, 0.75)';
      c.fillRect(0, 0, W, H);
    } else {
      // Native-style dark wallpaper with faint triangle outlines
      c.fillStyle = '#191919';
      c.fillRect(0, 0, W, H);
      c.strokeStyle = 'rgba(255,255,255,0.028)';
      c.lineWidth = 1;
      const step = 92;
      for (let row = 0; row * step * 0.86 < H + step; row++) {
        const y = row * step * 0.86 - step;
        const offset = (row % 2) * (step / 2);
        for (let x = -step + offset; x < W + step; x += step) {
          c.beginPath();
          c.moveTo(x, y + 26);
          c.lineTo(x + 24, y + 68);
          c.lineTo(x + 48, y + 26);
          c.closePath();
          c.stroke();
        }
      }
    }
    const vg = c.createRadialGradient(W / 2, H * 0.46, Math.min(W, H) * 0.22, W / 2, H * 0.5, Math.max(W, H) * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.5)');
    c.fillStyle = vg;
    c.fillRect(0, 0, W, H);
  }

  function paintStage(c) {
    const H = viewH;
    c.fillStyle = 'rgba(20, 20, 20, 0.92)';
    c.fillRect(laneX, 0, totalW, H);
    for (let i = 0; i < laneCount; i++) {
      if (i % 2 === 1) {
        c.fillStyle = 'rgba(255, 255, 255, 0.013)';
        c.fillRect(laneX + i * laneW, 0, laneW, H);
      }
    }
    c.fillStyle = 'rgba(255, 255, 255, 0.055)';
    for (let i = 1; i < laneCount; i++) c.fillRect(Math.round(laneX + i * laneW), 0, 1, H);

    const lx = Math.round(laneX), rx = Math.round(laneX + totalW) - 2;
    c.fillStyle = '#26dbe9';
    c.fillRect(lx - 2, 0, 2, H);
    c.fillRect(rx + 2, 0, 2, H);
    c.fillStyle = 'rgba(38, 219, 233, 0.14)';
    c.fillRect(lx - 5, 0, 3, H);
    c.fillRect(rx + 4, 0, 3, H);
  }

  function drawLaneGlow() {
    const beamH = Math.min(hitLineY, 300);
    let drew = false;
    for (let i = 0; i < laneCount; i++) {
      const strength = laneGlowStrength(i);
      if (strength <= 0.015) continue;
      ctx.globalAlpha = Math.min(1, strength);
      ctx.fillStyle = laneGlowGrads[i];
      ctx.fillRect(laneLefts[i] + 1, hitLineY - beamH, laneW - 2, beamH);
      drew = true;
    }
    if (drew) ctx.globalAlpha = 1;
  }

  function laneGlowStrength(i) {
    const light = g.laneLight ? g.laneLight[i] : 0;
    const flash = g.flashes[i] || 0;
    return light * 0.8 + flash * (light > 0.5 ? 0.4 : 0.9);
  }

  function drawLaneGlowGpu() {
    const beamH = Math.min(hitLineY, 300);
    for (let i = 0; i < laneCount; i++) {
      const strength = laneGlowStrength(i);
      if (strength <= 0.015) continue;
      const rgb = laneRgbList[i];
      GameGPU.pushGlow(rgb[0], rgb[1], rgb[2], laneLefts[i] + 1, hitLineY - beamH, laneW - 2, beamH, Math.min(1, strength));
    }
  }

  // ---- Skins: note drawing (baked sprites, plain 1:1 blits) ----

  function drawHeadNote(lane, cx, y) {
    const sp = laneSprites.head[lane];
    ctx.drawImage(sp.canvas, cx - sp.w / 2, y - sp.h / 2, sp.w, sp.h);
  }

  function pushHeadNoteGpu(lane, cx, y) {
    const sp = laneSprites.head[lane];
    GameGPU.pushSprite(sp, cx - sp.w / 2, y - sp.h / 2, sp.w, sp.h, 1);
  }

  function drawTailNote(lane, cx, y) {
    const sp = laneSprites.tail[lane];
    ctx.drawImage(sp.canvas, cx - sp.w / 2, y - sp.h / 2, sp.w, sp.h);
  }

  function pushTailNoteGpu(lane, cx, y) {
    const sp = laneSprites.tail[lane];
    GameGPU.pushSprite(sp, cx - sp.w / 2, y - sp.h / 2, sp.w, sp.h, 1);
  }

  function drawHoldBody(lane, cx, topY, bottomY, held) {
    if (bottomY - topY < 1) return;
    const y0 = Math.max(topY, -40);
    const y1 = Math.min(bottomY, hitLineY + 20);
    if (y1 - y0 < 1) return;
    const sp = laneSprites.body[lane];
    ctx.globalAlpha = held ? sp.alphaHeld : sp.alphaIdle;
    ctx.drawImage(sp.canvas, cx - holdBodyW / 2, y0, holdBodyW, y1 - y0);
    ctx.globalAlpha = 1;
    if (held && sp.overlay) {
      ctx.fillStyle = laneHoldOverlays[lane];
      ctx.fillRect(cx - holdBodyW / 2, y0, holdBodyW, y1 - y0);
    }
  }

  function pushHoldBodyGpu(lane, cx, topY, bottomY, held) {
    if (bottomY - topY < 1) return;
    const y0 = Math.max(topY, -40);
    const y1 = Math.min(bottomY, hitLineY + 20);
    if (y1 - y0 < 1) return;
    const sp = laneSprites.body[lane];
    const x = cx - holdBodyW / 2;
    GameGPU.pushSprite(sp, x, y0, holdBodyW, y1 - y0, held ? sp.alphaHeld : sp.alphaIdle);
    if (held && sp.overlay) {
      const rgb = laneRgbList[lane];
      GameGPU.pushSolid(rgb[0], rgb[1], rgb[2], x, y0, holdBodyW, y1 - y0, 0.2);
    }
  }

  function drawNotes() {
    const t = g.visualTime != null ? g.visualTime : g.playTime;
    const limit = t + lookaheadMs;
    const sf = g.scrollFactor;
    // Skip notes that are already finished/missed at the front of the sorted list.
    while (noteRenderCursor < notes.length && notes[noteRenderCursor].status >= 2) noteRenderCursor++;
    for (let i = noteRenderCursor; i < notes.length; i++) {
      const n = notes[i];
      if (n.start > limit) break;
      if (n.status >= 2) continue;
      const cx = laneCenters[n.lane];
      const headY = hitLineY - (n.start - t) * sf;
      if (n.status === 0) {
        if (!n.isLN) {
          if (headY + noteH < -20) continue;
          if (headY - noteH > hitLineY + 30) continue;
          drawHeadNote(n.lane, cx, headY);
          continue;
        }
        const tailY = hitLineY - (n.end - t) * sf;
        if (headY + noteH < -20) continue;
        if (tailY - 30 > hitLineY + 30) continue;
        drawHoldBody(n.lane, cx, tailY, headY, false);
        drawTailNote(n.lane, cx, tailY);
        drawHeadNote(n.lane, cx, headY);
      } else if (n.status === 1) {
        const tailY = hitLineY - (n.end - t) * sf;
        if (tailY < hitLineY) drawHoldBody(n.lane, cx, tailY, hitLineY, true);
        if (tailY < hitLineY + 170) drawTailNote(n.lane, cx, tailY);
      }
    }
  }

  function drawNotesGpu() {
    const t = g.visualTime != null ? g.visualTime : g.playTime;
    const limit = t + lookaheadMs;
    const sf = g.scrollFactor;
    while (noteRenderCursor < notes.length && notes[noteRenderCursor].status >= 2) noteRenderCursor++;
    for (let i = noteRenderCursor; i < notes.length; i++) {
      const n = notes[i];
      if (n.start > limit) break;
      if (n.status >= 2) continue;
      const cx = laneCenters[n.lane];
      const headY = hitLineY - (n.start - t) * sf;
      if (n.status === 0) {
        if (!n.isLN) {
          if (headY + noteH < -20) continue;
          if (headY - noteH > hitLineY + 30) continue;
          pushHeadNoteGpu(n.lane, cx, headY);
          continue;
        }
        const tailY = hitLineY - (n.end - t) * sf;
        if (headY + noteH < -20) continue;
        if (tailY - 30 > hitLineY + 30) continue;
        pushHoldBodyGpu(n.lane, cx, tailY, headY, false);
        pushTailNoteGpu(n.lane, cx, tailY);
        pushHeadNoteGpu(n.lane, cx, headY);
      } else if (n.status === 1) {
        const tailY = hitLineY - (n.end - t) * sf;
        if (tailY < hitLineY) pushHoldBodyGpu(n.lane, cx, tailY, hitLineY, true);
        if (tailY < hitLineY + 170) pushTailNoteGpu(n.lane, cx, tailY);
      }
    }
  }

  function drawReceptors() {
    for (let i = 0; i < laneCount; i++) {
      const active = heldKeys.has(bindings[i]) || activeHolds[i].length > 0;
      const sp = active ? laneSprites.recDown[i] : laneSprites.recUp[i];
      ctx.drawImage(sp.canvas, laneCenters[i] - sp.w / 2, hitLineY - sp.h / 2, sp.w, sp.h);
    }
  }

  function drawReceptorsGpu() {
    for (let i = 0; i < laneCount; i++) {
      const active = heldKeys.has(bindings[i]) || activeHolds[i].length > 0;
      const sp = active ? laneSprites.recDown[i] : laneSprites.recUp[i];
      GameGPU.pushSprite(sp, laneCenters[i] - sp.w / 2, hitLineY - sp.h / 2, sp.w, sp.h, 1);
    }
  }

  function drawReceptorLabels() {
    const half = receptorHalfHeight();
    const labelY = hitLineY + half + 16;
    if (!(viewW > 420 && labelY < viewH - 34)) return;
    if (perfFix('text')) {
      for (let i = 0; i < laneCount; i++) {
        const active = heldKeys.has(bindings[i]) || activeHolds[i].length > 0;
        drawTextSprite(`label-${i}`, laneLabels[i] || keyLabel(bindings[i]), laneCenters[i], labelY, labelFont,
          active ? '#ffffff' : 'rgba(225, 225, 225, 0.42)', 'center', { baseline: 'middle' });
      }
      return;
    }
    ctx.font = labelFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < laneCount; i++) {
      const active = heldKeys.has(bindings[i]) || activeHolds[i].length > 0;
      ctx.fillStyle = active ? '#ffffff' : 'rgba(225, 225, 225, 0.42)';
      ctx.fillText(keyLabel(bindings[i]), laneCenters[i], labelY);
    }
  }

  function drawParticles() {
    const particles = g.particles;
    if (!particles.length) return;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const a = p.life > 0 ? Math.min(1, p.life / p.maxLife) : 0;
      const s = p.size * (0.6 + 0.5 * a);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  function drawParticlesGpu() {
    const particles = g.particles;
    if (!particles.length) return;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const a = p.life > 0 ? Math.min(1, p.life / p.maxLife) : 0;
      const s = p.size * (0.6 + 0.5 * a);
      GameGPU.pushSolid(p.r, p.g, p.b, p.x - s / 2, p.y - s / 2, s, s, a);
    }
  }

  // ---- Native HUD ----

  function gradeLetter(acc) {
    if (acc >= 100 - 1e-9) return 'X';
    if (acc >= 99) return 'SS';
    if (acc >= 95) return 'S';
    if (acc >= 90) return 'A';
    if (acc >= 80) return 'B';
    if (acc >= 70) return 'C';
    if (acc >= 60) return 'D';
    return 'F';
  }

  function getKps() {
    if (!g) return 0;
    const now = performance.now() / 1000;
    while (g.hitTimes.length && now - g.hitTimes[0] > 2.5) g.hitTimes.shift();
    let count = 0;
    for (const t of g.hitTimes) if (now - t <= 1.0) count++;
    return count;
  }

  function hudText(text, x, y, color) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillText(text, x, y + 2);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  // ?fix=text: rasterise each HUD string into a tiny offscreen canvas only when its text changes,
  // then just blit the cached sprite each frame.
  function drawTextSprite(id, text, x, y, font, color, align, opts) {
    opts = opts || {};
    const baseline = opts.baseline || 'alphabetic';
    const outline = opts.outline || null;
    const key = `${text}\u0001${font}\u0001${color}\u0001${align}\u0001${baseline}\u0001${opts.shadow ? 1 : 0}\u0001${outline ? `${outline.color}|${outline.width}|${outline.lineJoin || 'miter'}` : ''}`;
    let sp = textSprites[id];
    if (!sp) {
      sp = textSprites[id] = { key: '', canvas: document.createElement('canvas'), w: 0, h: 0, pad: 0, by: 0 };
    }
    if (sp.key !== key) {
      const c = sp.canvas;
      let g = c.getContext('2d');
      g.font = font;
      g.textBaseline = baseline;
      const m = g.measureText(text);
      const px = /([0-9.]+)px/.exec(font);
      const fontSize = px ? parseFloat(px[1]) : 12;
      const outlinePad = outline ? Math.ceil(outline.width / 2) + 1 : 0;
      const pad = Math.max(outlinePad, opts.shadow ? 2 : 0) + 1;
      const asc = Math.max(1, Math.ceil(m.actualBoundingBoxAscent !== undefined ? m.actualBoundingBoxAscent : fontSize * 0.8));
      const desc = Math.max(1, Math.ceil(m.actualBoundingBoxDescent !== undefined ? m.actualBoundingBoxDescent : fontSize * 0.25));
      const bw = Math.max(1, Math.ceil(m.width)) + pad * 2;
      const bh = asc + desc + pad * 2;
      const pw = Math.max(1, Math.ceil(bw * dpr));
      const ph = Math.max(1, Math.ceil(bh * dpr));
      // Only resize the backing canvas when the dimensions really change: assigning
      // canvas.width/height always reallocates it and would hitch on every hit while the
      // score/accuracy counters are tweening.
      if (c.width !== pw) c.width = pw;
      if (c.height !== ph) c.height = ph;
      g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, pw, ph);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.font = font;
      g.textAlign = 'left';
      g.textBaseline = baseline;
      const by = pad + asc;
      if (opts.shadow) {
        g.fillStyle = 'rgba(0, 0, 0, 0.72)';
        g.fillText(text, pad, by + 2);
      }
      if (outline) {
        g.strokeStyle = outline.color;
        g.lineWidth = outline.width;
        g.lineJoin = outline.lineJoin || 'miter';
        g.strokeText(text, pad, by);
      }
      g.fillStyle = color;
      g.fillText(text, pad, by);
      sp.key = key; sp.w = bw; sp.h = bh; sp.pad = pad; sp.by = by;
    }
    let dx;
    if (align === 'right') dx = x - (sp.w - sp.pad);
    else if (align === 'center') dx = x - sp.w / 2;
    else dx = x - sp.pad;
    ctx.drawImage(sp.canvas, dx, y - sp.by, sp.w, sp.h);
  }

  function drawHUD() {
    const W = viewW, H = viewH;
    const shownScore = String(Math.ceil(g.displayScore)).padStart(7, '0');
    const shownAcc = (g.displayAccuracy == null ? g.accuracy : g.displayAccuracy).toFixed(2);
    if (perfFix('text')) {
      drawTextSprite('hud-score', shownScore, 22, 40, '600 30px Inter, sans-serif', '#f4f4f4', 'left', { shadow: true });
      drawTextSprite('hud-rating', g.rating != null ? formatRating(g.rating) : '—', 22, 67, '500 20px Inter, sans-serif', '#e4e4e4', 'left', { shadow: true });
      drawTextSprite('hud-acc', `${gradeLetter(g.accuracy)} ${shownAcc}%`, W - 22, 40, '600 28px Inter, sans-serif', '#f4f4f4', 'right', { shadow: true });
      drawTextSprite('hud-kps', String(getKps()), W - 22, 67, '500 20px Inter, sans-serif', '#e4e4e4', 'right', { shadow: true });
      drawTextSprite('hud-elapsed', formatTime(Math.max(0, g.rawTime)), 22, H - 14, '500 18px Inter, sans-serif', 'rgba(242, 242, 242, 0.94)', 'left', { shadow: true });
      drawTextSprite('hud-remaining', `-${formatTime(Math.max(0, g.endRawMs - Math.max(0, g.rawTime)))}`, W - 22, H - 14, '500 18px Inter, sans-serif', 'rgba(242, 242, 242, 0.94)', 'right', { shadow: true });
      drawHealthBar();
      return;
    }
    ctx.textBaseline = 'alphabetic';

    // Top-left: score + map rating
    ctx.textAlign = 'left';
    ctx.font = '600 30px Inter, sans-serif';
    hudText(shownScore, 22, 40, '#f4f4f4');
    ctx.font = '500 20px Inter, sans-serif';
    hudText(g.rating != null ? formatRating(g.rating) : '—', 22, 67, '#e4e4e4');

    // Top-right: accuracy with grade + KPS
    ctx.textAlign = 'right';
    ctx.font = '600 28px Inter, sans-serif';
    hudText(`${gradeLetter(g.accuracy)} ${shownAcc}%`, W - 22, 40, '#f4f4f4');
    ctx.font = '500 20px Inter, sans-serif';
    hudText(String(getKps()), W - 22, 67, '#e4e4e4');

    // Bottom corners: elapsed / remaining
    ctx.font = '500 18px Inter, sans-serif';
    ctx.textAlign = 'left';
    hudText(formatTime(Math.max(0, g.rawTime)), 22, H - 14, 'rgba(242, 242, 242, 0.94)');
    ctx.textAlign = 'right';
    hudText(`-${formatTime(Math.max(0, g.endRawMs - Math.max(0, g.rawTime)))}`, W - 22, H - 14, 'rgba(242, 242, 242, 0.94)');

    drawHealthBar();
  }

  function drawHealthBar() {
    const barX = laneX + totalW + 16;
    if (barX + 30 > viewW) return;
    const top = 118;
    const bottom = hitLineY + 26;
    const height = Math.max(80, bottom - top);
    rr(barX, top, 7, height, 3.5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.17)';
    ctx.fill();
    const pct = clamp((g.displayHealth == null ? g.health : g.displayHealth) / 100, 0, 1);
    const fh = Math.max(5, height * pct);
    const fy = bottom - fh;
    if (!healthGrad) {
      healthGrad = ctx.createLinearGradient(0, top, 0, bottom);
      healthGrad.addColorStop(0, '#22d3ee');
      healthGrad.addColorStop(0.55, '#4b8bf5');
      healthGrad.addColorStop(1, '#9a5cff');
    }
    rr(barX, fy, 7, fh, 3.5);
    ctx.fillStyle = healthGrad;
    ctx.fill();
    ctx.fillStyle = '#ff4d8d';
    ctx.font = '600 14px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('♥', barX + 3.5, bottom + 15);
    ctx.save();
    ctx.translate(barX + 22, bottom - 4);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(244, 244, 244, 0.88)';
    ctx.font = '500 12px Inter, sans-serif';
    ctx.fillText('Health', 0, 0);
    ctx.restore();
  }

  function drawCombo() {
    if (g.combo <= 0) return;
    const now = performance.now();
    const age = Math.max(0, now - g.comboPopAt) / 1000;
    const popP = Math.min(1, age / 0.24);
    const settle = Math.pow(2, -10 * popP); // native EaseOutExpo settle
    const scale = 1 + 0.1 * settle;
    const size = clamp(viewW * 0.044, 38, 62);
    const cy = viewH * 0.5 - 44 - 6 * settle;
    if (perfFix('text')) {
      ctx.save();
      ctx.translate(viewW / 2, cy);
      ctx.scale(scale, scale);
      drawTextSprite('combo', String(g.combo), 0, 0, `700 ${Math.round(size)}px Inter, sans-serif`, 'rgba(17, 25, 32, 0.74)', 'center', {
        baseline: 'middle',
        outline: { color: '#25c8e2', width: Math.max(2.5, size * 0.05), lineJoin: 'round' }
      });
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.translate(viewW / 2, cy);
    ctx.scale(scale, scale);
    ctx.font = `700 ${Math.round(size)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2.5, size * 0.05);
    ctx.strokeStyle = '#25c8e2';
    ctx.strokeText(String(g.combo), 0, 0);
    ctx.fillStyle = 'rgba(17, 25, 32, 0.74)';
    ctx.fillText(String(g.combo), 0, 0);
    ctx.restore();
  }

  function drawJudgementFeedback() {
    const lj = g.lastJudgement;
    if (!lj) return;
    const age = Math.max(0, performance.now() - lj.at) / 1000;
    const dur = 0.68;
    if (age > dur) return;
    const p = age / dur;
    const alpha = p < 0.62 ? 1 : Math.max(0, 1 - (p - 0.62) / 0.38);
    const popP = Math.min(1, age / 0.18);
    const settle = Math.pow(2, -10 * popP);
    const scale = 1 + 0.16 * settle;
    const meta = JUDGEMENTS[lj.key];
    const y = hitLineY - 122 - 6 * settle;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(viewW / 2, y);
    ctx.scale(scale, scale);
    ctx.translate(-viewW / 2, -y);
    ctx.font = '700 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cached = perfFix('cache');
    let w;
    if (cached) {
      w = judgeWidthCache[lj.key];
      if (w === undefined) {
        w = ctx.measureText(meta.short).width + 28;
        judgeWidthCache[lj.key] = w;
      }
    } else {
      w = ctx.measureText(meta.short).width + 28;
    }
    const h = 23;
    const x = viewW / 2 - w / 2;
    rr(x, y - h / 2, w, h, h / 2);
    ctx.fillStyle = 'rgba(13, 15, 19, 0.8)';
    ctx.fill();
    if (lj.key === 'marvelous') {
      if (cached) {
        const gk = `${x.toFixed(2)}|${w.toFixed(2)}`;
        let grad = judgeGradCache[gk];
        if (!grad) {
          grad = ctx.createLinearGradient(x, 0, x + w, 0);
          grad.addColorStop(0, '#22d3ee');
          grad.addColorStop(0.5, '#f6e36b');
          grad.addColorStop(1, '#fb7185');
          judgeGradCache[gk] = grad;
        }
        ctx.strokeStyle = grad;
      } else {
        const grad = ctx.createLinearGradient(x, 0, x + w, 0);
        grad.addColorStop(0, '#22d3ee');
        grad.addColorStop(0.5, '#f6e36b');
        grad.addColorStop(1, '#fb7185');
        ctx.strokeStyle = grad;
      }
    } else {
      ctx.strokeStyle = meta.color;
    }
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.fillStyle = meta.color;
    ctx.fillText(meta.short, viewW / 2, y + 0.5);
    ctx.restore();
  }

  function drawCountdown() {
    const raw = g.rawTime;
    if (raw > 0.42) return;
    const cx = viewW / 2;
    const cy = viewH * 0.44;
    const size = Math.round(clamp(viewW * 0.095, 60, 110));
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (raw < 0) {
      const segDur = (LEAD_IN_SECONDS * 1000) / 3;
      const num = Math.min(3, Math.ceil(-raw / segDur));
      const segElapsed = segDur - (-raw - (num - 1) * segDur);
      const q = clamp(segElapsed / segDur, 0, 1);
      const alpha = 1 - Math.max(0, (q - 0.7) / 0.3) * 0.55;
      const scale = 1.16 - 0.16 * Math.min(1, q * 4);
      ctx.globalAlpha = 0.92;
      ctx.font = '700 13px Inter, sans-serif';
      ctx.fillStyle = '#cfcfcf';
      ctx.fillText('R E A D Y', cx, cy - size * 0.74);
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.font = `700 ${size}px Inter, sans-serif`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#25c8e2';
      ctx.fillStyle = 'rgba(15, 24, 31, 0.72)';
      ctx.strokeText(String(num), 0, 0);
      ctx.fillText(String(num), 0, 0);
    } else {
      const p = clamp(raw / 0.42, 0, 1);
      ctx.globalAlpha = 1 - p;
      ctx.translate(cx, cy);
      ctx.scale(1 + p * 0.18, 1 + p * 0.18);
      ctx.font = `700 ${Math.round(size * 0.72)}px Inter, sans-serif`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#25c8e2';
      ctx.fillStyle = 'rgba(15, 24, 31, 0.72)';
      ctx.strokeText('GO!', 0, 0);
      ctx.fillText('GO!', 0, 0);
    }
    ctx.restore();
  }

  function handleResize() {
    if (!g) return;
    setupGeometry();
    if (g.phase === 'paused' || g.phase === 'results') render();
  }

  function getDebugState() {
    const out = { phase: g ? g.phase : 'idle' };
    if (!g) return out;
    const upcoming = [];
    for (let lane = 0; lane < laneCount; lane++) {
      const arr = laneNotes[lane];
      let added = 0;
      for (let i = cursors[lane]; i < arr.length && added < 3; i++) {
        const n = arr[i];
        if (n.status === 0) { upcoming.push({ lane, start: n.start, end: n.end, isLN: n.isLN }); added++; }
      }
    }
    upcoming.sort((a, b) => a.start - b.start || a.lane - b.lane);
    return {
      phase: g.phase,
      rawTime: g.rawTime,
      playTime: g.playTime,
      visualTime: g.visualTime,
      smoothTiming: g.smoothTiming !== false,
      audioLatencyMs: AudioEngine.getLatencyMs(),
      displayScore: g.displayScore,
      displayAccuracy: g.displayAccuracy,
      displayHealth: g.displayHealth,
      combo: g.combo,
      maxCombo: g.maxCombo,
      score: g.score,
      accuracy: g.accuracy,
      processed: g.processed,
      total: g.total,
      stats: { ...g.stats },
      health: g.health,
      upcoming: upcoming.slice(0, 12),
      endRawMs: g.endRawMs,
      laneCount,
      bindings: bindings.slice(),
      heldKeys: Array.from(heldKeys),
      skinId: g.skinId,
      rating: g.rating,
      scrollFactor: g.scrollFactor,
      renderScale: 1,
      renderer: gpuActive ? 'webgpu' : 'canvas2d',
      gpu: typeof GameGPU !== 'undefined' ? GameGPU.getStatus() : null,
      touches: activePointers.size,
      hitLineY,
      laneX,
      laneW,
      totalW
    };
  }

  return {
    start, stop, pause, resume,
    handleKeyDown, handleKeyUp, clearHeldKeys, handleResize,
    getPhase: () => (g ? g.phase : 'idle'),
    getChart: () => chart,
    getDebugState
  };
})();
