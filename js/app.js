'use strict';

// ============================================================
// Web app UI — native-style HOME / MAPS / SKINS / options / results
// ============================================================

const App = (() => {
  const ICONS = {
    home: 'fa-home', maps: 'fa-cloud-storage-download', skins: 'fa-tint-drop', single: 'fa-gamepad-console',
    download: 'fa-download-to-storage-drive', options: 'fa-settings', source: 'fa-github-character',
    search: 'fa-magnifying-glass', play: 'fa-play-button', pause: 'fa-pause-symbol', refresh: 'fa-refresh-arrow',
    external: 'fa-external-link-square-with-an-arrow-in-right-diagonal', close: 'fa-times', upload: 'fa-upload',
    back: 'fa-chevron-pointing-to-the-left', viewMap: 'fa-eye-open', random: 'fa-exchange-arrows',
    jukebox: 'fa-music-note-black-symbol', prev: 'fa-step-backward', next: 'fa-step-forward', volume: 'fa-volume-up-interface-symbol'
  };

  const state = {
    screen: 'home',
    loading: false,
    optionsOpen: false,
    loginOpen: false,
    homeIndex: 0,
    optionsIndex: 0,
    pauseSelected: 0,
    keybindCapture: null,
    entries: new Map(),
    localUids: [],
    officialUids: [],
    maps: {
      initialized: false, list: [], officialList: [], communityUids: [], localList: [],
      selectedUid: null, chartIndex: 0, query: '', mode: 'all', source: 'all', sort: 'popular',
      page: 0, total: 0, loading: false, loadingMore: false, hasMore: false, error: null, token: 0,
      previewId: null, packsStatus: 'idle',
      view: 'mapsets', previewPanel: false, lbCache: new Map(), lbCurrent: null, lbToken: 0, lbTimer: 0
    },
    currentRun: null,
    results: null,
    skins: { selectedId: settings.skin || 'bar', previewMode: 7, downloading: null },
    auth: { checked: false, loggedIn: false, configured: false, user: null },
    dragDepth: 0,
    localCounter: 0
  };

  const previewAudio = new Audio();
  previewAudio.preload = 'none';
  const bgFallbackCache = new Map();

  // ------------------------------------------------------------
  // Jukebox (auto-playing preview mix)
  // ------------------------------------------------------------
  const JB_STORE_KEY = 'quaver-web.jukebox.v1';
  const jukeboxAudio = new Audio();
  jukeboxAudio.preload = 'auto';
  const jukebox = {
    tracks: [], index: 0, current: null, loaded: false, token: 0,
    shuffle: false, savedId: null, savedTrack: null, skipStreak: 0, autoplayWarned: false,
    communityRequested: false, unlockAttached: false, blockedAutoplay: false, resumeAfterMaps: false
  };
  try {
    const saved = JSON.parse(localStorage.getItem(JB_STORE_KEY) || '{}');
    if (saved && typeof saved === 'object') {
      jukebox.savedId = saved.lastId != null ? Number(saved.lastId) : null;
      jukebox.savedTrack = saved.lastTrack && typeof saved.lastTrack === 'object' ? saved.lastTrack : null;
      jukebox.shuffle = Boolean(saved.shuffle);
    }
  } catch (e) { /* ignore */ }
  let communityDebounce = 0;
  let searchDebounce = 0;

  // ------------------------------------------------------------
  // Small helpers
  // ------------------------------------------------------------

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  const faUrl = name => FA(name);
  const iconTag = (name, cls = 'icon-img') => `<img class="${cls}" src="${faUrl(name)}" alt="">`;
  const resUrl = path => RES_CDN + path;

  function setImg(id, name) {
    const el = document.getElementById(id);
    if (el) el.src = faUrl(name);
  }

  function snapshotSettings() {
    return {
      speed: settings.speed,
      offsetMs: settings.offsetMs,
      volume: settings.volume,
      skin: settings.skin,
      smoothTiming: settings.smoothTiming !== false,
      showFps: Boolean(settings.showFps),
      bindings: { Keys4: settings.bindings.Keys4.slice(), Keys7: settings.bindings.Keys7.slice() }
    };
  }

  function isTypingTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  function isInteractive(el) {
    return Boolean(el && el.closest && el.closest('button, a, input, select, textarea, [role="button"]'));
  }

  function bannerUrlFor(entry) {
    if (!entry) return '';
    if (entry.bannerUrl) return entry.bannerUrl;
    return '';
  }

  function defaultChartIndex(entry) {
    if (!entry || !entry.charts || !entry.charts.length) return 0;
    // Prefer the first 4K chart if present? Native starts with the easiest chart; charts are pre-sorted.
    return 0;
  }

  function findChartIndex(entry, laneCount, diffName, fallbackNotes) {
    if (!entry || !entry.charts || !entry.charts.length) return 0;
    const norm = normalizeText(diffName || '');
    let idx = entry.charts.findIndex(c => c.laneCount === laneCount && normalizeText(c.diffName) === norm);
    if (idx >= 0) return idx;
    let candidates = entry.charts.map((c, i) => ({ c, i })).filter(x => x.c.laneCount === laneCount);
    if (!candidates.length) candidates = entry.charts.map((c, i) => ({ c, i }));
    candidates.sort((a, b) => Math.abs((a.c.notes || 0) - (fallbackNotes || 0)) - Math.abs((b.c.notes || 0) - (fallbackNotes || 0)));
    return candidates.length ? candidates[0].i : 0;
  }

  function entrySearchText(entry) {
    return entry._search || normalizeText([
      entry.title, entry.artist, entry.creator, entry.source,
      (entry.modes || []).map(m => m + 'k').join(' '),
      (entry.charts || []).map(c => c.diffName).join(' ')
    ].join(' '));
  }

  // ------------------------------------------------------------
  // Entries / library
  // ------------------------------------------------------------

  function makeOfficialEntry(item) {
    return {
      uid: `official:${item.id}`, source: 'official', id: item.id, title: item.title, artist: item.artist,
      creator: item.creator, bpm: item.bpm, lengthMs: item.lengthMs, modes: item.modes.slice(),
      bannerUrl: `https://cdn.quavergame.com/mapsets/${item.id}.jpg`,
      charts: item.charts.map(c => ({
        laneCount: c.laneCount, diffName: c.diffName, creator: c.creator, notes: c.notes, lns: c.lns,
        rating: c.rating, totalJudgements: c.notes + c.lns
      })),
      file: item.file, sizeBytes: item.sizeBytes, _search: item._search,
      qp: null, loaded: false, official: item
    };
  }

  function makeCommunityEntry(ms) {
    const maps = Array.isArray(ms.maps) ? ms.maps : [];
    const charts = maps.map(x => {
      const laneCount = Number(x.game_mode) === 2 ? 7 : 4;
      const notes = (Number(x.count_hitobject_normal) || 0) + (Number(x.count_hitobject_long) || 0);
      const lns = Number(x.count_hitobject_long) || 0;
      const rating = Number(x.difficulty_rating);
      return {
        laneCount, diffName: String(x.difficulty_name || 'Unnamed'),
        creator: String(x.creator_username || ms.creator_username || ''),
        notes, lns, rating: Number.isFinite(rating) ? rating : null, totalJudgements: notes + lns,
        md5: String(x.md5 || '')
      };
    }).sort((a, b) => a.laneCount - b.laneCount || ((a.rating == null ? 999 : a.rating) - (b.rating == null ? 999 : b.rating)) || a.notes - b.notes);
    const modes = Array.from(new Set(charts.map(c => c.laneCount))).sort((a, b) => a - b);
    const firstMap = maps[0] || {};
    const lengthMs = maps.reduce((max, x) => Math.max(max, Number(x.length) || 0), 0);
    const bpm = Number(firstMap.bpm) || 0;
    return {
      uid: `community:${ms.id}`, source: 'community', id: Number(ms.id), title: String(ms.title || 'Untitled'),
      artist: String(ms.artist || 'Unknown artist'), creator: String(ms.creator_username || 'Unknown mapper'),
      bpm, lengthMs, modes, charts,
      bannerUrl: `https://cdn.quavergame.com/mapsets/${Number(ms.id)}.jpg`,
      raw: ms, rankStatus: 1, qp: null, loaded: false
    };
  }

  function refreshEntrySearch(entry) {
    entry._search = normalizeText([
      entry.title, entry.artist, entry.creator, entry.source,
      (entry.modes || []).map(m => m + 'k').join(' '),
      (entry.charts || []).map(c => c.diffName).join(' ')
    ].join(' '));
  }

  function applyParsedQp(entry, qp, keepSelection) {
    const prev = keepSelection === undefined
      ? (state.maps.selectedUid === entry.uid ? getSelectedChart(entry) : null)
      : keepSelection;
    const ratingLookup = new Map();
    const md5Lookup = new Map();
    for (const c of (entry.charts || [])) {
      const k = `${c.laneCount}|${normalizeText(c.diffName)}`;
      ratingLookup.set(k, c.rating);
      if (c.md5) md5Lookup.set(k, c.md5);
    }
    entry.qp = qp;
    entry.loaded = true;
    entry.title = qp.title || entry.title;
    entry.artist = qp.artist || entry.artist;
    entry.creator = qp.creator || entry.creator;
    entry.charts = qp.charts.map(c => {
      const k = `${c.laneCount}|${normalizeText(c.diffName)}`;
      return {
        laneCount: c.laneCount, diffName: c.diffName, creator: c.creator, notes: c.noteCount, lns: c.lnCount,
        rating: ratingLookup.has(k) ? ratingLookup.get(k) : null,
        totalJudgements: c.totalJudgements, parsed: c, md5: md5Lookup.get(k) || ''
      };
    }).sort((a, b) => a.laneCount - b.laneCount || ((a.rating == null ? 999 : a.rating) - (b.rating == null ? 999 : b.rating)) || a.notes - b.notes);
    entry.modes = Array.from(new Set(entry.charts.map(c => c.laneCount))).sort((a, b) => a - b);
    refreshEntrySearch(entry);
    if (prev) {
      const idx = findChartIndex(entry, prev.laneCount, prev.diffName, prev.notes);
      state.maps.chartIndex = idx;
    }
    if (entry.source === 'local' && qp.charts.length) {
      // use the first chart's background as banner
      const c = qp.charts[0];
      if (c.backgroundEntry) {
        backgroundForEntry(entry, c).then(bg => {
          if (bg && bg.url) { entry.bannerUrl = bg.url; if (state.maps.selectedUid === entry.uid) { renderMapsLeft(); if (state.maps.previewPanel) renderPreviewPanel(); } }
        }).catch(() => {});
      }
    }
  }

  function initEntries() {
    OFFICIAL_MAPS.forEach(item => {
      const entry = makeOfficialEntry(item);
      state.entries.set(entry.uid, entry);
      state.officialUids.push(entry.uid);
    });
  }

  function backgroundForEntry(entry, chart) {
    const qp = entry && entry.qp;
    if (!qp || !chart || !chart.backgroundEntry) return Promise.resolve(null);
    const key = String(chart.backgroundEntry.name || chart.backgroundFile);
    if (!qp.backgroundCache) qp.backgroundCache = new Map();
    if (!qp.objectUrls) qp.objectUrls = [];
    if (qp.backgroundCache.has(key)) return qp.backgroundCache.get(key);
    const promise = (async () => {
      try {
        const ab = await chart.backgroundEntry.async('arraybuffer');
        const blob = new Blob([ab], { type: mimeFromFileName(chart.backgroundFile) });
        const url = URL.createObjectURL(blob);
        qp.objectUrls.push(url);
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
        const ok = await new Promise(resolve => {
          if (img.complete && img.naturalWidth) { resolve(true); return; }
          img.onload = () => resolve(true);
          img.onerror = () => resolve(false);
        });
        return ok ? { url, img } : null;
      } catch (e) {
        console.warn('[QuaverWeb] Could not load background:', e);
        return null;
      }
    })();
    qp.backgroundCache.set(key, promise);
    return promise;
  }

  // ------------------------------------------------------------
  // Availability
  // ------------------------------------------------------------

  function packInfo(entry) {
    if (!entry || entry.source !== 'community') return null;
    return PackIndex.getEntry(entry.id);
  }

  function availabilityOf(entry) {
    if (!entry) return { kind: 'none', label: '' };
    if (entry.source === 'local') return { kind: 'instant', label: 'Local mapset · plays instantly' };
    if (entry.source === 'official') {
      return entry.loaded
        ? { kind: 'instant', label: 'In library · plays instantly' }
        : { kind: 'official', label: `Official mapset · downloads from Quaver.Resources (${formatBytes(entry.official.sizeBytes)})` };
    }
    if (entry.loaded) return { kind: 'instant', label: 'In library · plays instantly' };
    const pi = packInfo(entry);
    if (pi) {
      const size = pi[3] ? formatBytes(pi[3]) : '';
      return { kind: 'pack', label: `Direct download available · public map packs${size ? ` (${size})` : ''}` };
    }
    const ps = PackIndex.getStatus();
    if (ps.status === 'loading' || ps.status === 'idle') return { kind: 'checking', label: 'Checking public map packs…' };
    if (ps.status === 'failed') return { kind: 'site', label: 'Direct downloads need the /api/pack proxy · open this map on quavergame.com' };
    return { kind: 'site', label: 'Not in the public map packs · log in with Steam or download from quavergame.com' };
  }

  function canPlay(entry) {
    if (!entry) return false;
    if (entry.source === 'official') return true;
    if (entry.source === 'local') return Boolean(entry.qp);
    if (entry.loaded) return true;
    return PackIndex.has(entry.id);
  }

  function rowDirectBadge(entry) {
    if (!entry) return '';
    if (entry.source === 'local') return '<span class="pill local">LOCAL</span>';
    if (entry.source === 'official') return '<span class="pill official">1-CLICK</span>';
    if (entry.loaded) return '<span class="pill official">LIBRARY</span>';
    const ps = PackIndex.getStatus();
    if (PackIndex.has(entry.id)) return '<span class="pill official">DIRECT</span>';
    if (ps.status === 'loading' || ps.status === 'idle') return '<span class="pill pending">CHECKING</span>';
    return '<span class="pill site">SITE ONLY</span>';
  }

  // ------------------------------------------------------------
  // Screens / navigation
  // ------------------------------------------------------------

  function showScreen(name) {
    if (!['home', 'maps', 'skins', 'jukebox'].includes(name)) return;
    if (state.optionsOpen) closeOptions();
    if (state.loginOpen) closeLoginDialog();
    if (state.screen === 'game') { hideGameOverlays(); document.body.classList.remove('in-game'); }
    const prevScreen = state.screen;
    if (prevScreen === 'maps' && name !== 'maps') stopPreview();
    if (name === 'jukebox') stopPreview();
    if (name === 'maps') {
      // MAPS auto-plays its own preview, so pause the jukebox and remember to resume it afterwards.
      if (jukebox.current && !jukeboxAudio.paused) jukebox.resumeAfterMaps = true;
      pauseJukebox();
    } else if (prevScreen === 'maps') {
      if (jukebox.resumeAfterMaps) {
        jukebox.resumeAfterMaps = false;
        if (jukebox.current) playJukebox();
      }
    }
    state.screen = name;
    $$('.menu-screen').forEach(sec => sec.classList.toggle('active', sec.id === `screen-${name}`));
    const game = $('#screen-game');
    if (game) game.classList.remove('active');
    $$('.nav-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.nav === name));
    window.scrollTo(0, 0);
    if (name === 'maps') onEnterMaps();
    if (name === 'skins') onEnterSkins();
    if (name === 'jukebox') onEnterJukebox();
    if (name === 'home') { updateHomeStats(); setHomeSelection(state.homeIndex); }
    tickClock();
  }

  function showGameScreen() {
    state.screen = 'game';
    document.body.classList.add('in-game');
    $$('.menu-screen').forEach(sec => sec.classList.remove('active'));
    const game = $('#screen-game');
    if (game) game.classList.add('active');
    const stack = $('#toast-stack');
    if (stack) stack.innerHTML = '';
  }

  function hideGameScreen() {
    const game = $('#screen-game');
    if (game) game.classList.remove('active');
    document.body.classList.remove('in-game');
    hideGameOverlays();
    tickClock();
  }

  function hideGameOverlays() {
    ['pause-overlay', 'results-overlay'].forEach(id => { const el = document.getElementById(id); if (el) el.classList.remove('show'); });
    const pause = document.getElementById('pause-overlay');
    if (pause) { pause.inert = true; pause.setAttribute('aria-hidden', 'true'); }
    if (resultsView.raf) { cancelAnimationFrame(resultsView.raf); resultsView.raf = 0; }
    document.body.classList.remove('results-open');
    resultsView.snapshot = null;
    setMobilePauseVisible(true);
  }

  function updateHomeStats() {
    const countEl = $('#home-pack-count');
    if (countEl) countEl.textContent = PackIndex.count() > 0 ? `+${formatNumber(PackIndex.count())}` : '—';
  }

  // ------------------------------------------------------------
  // Auth (Steam sign-in happens on quavergame.com; direct downloads use the public packs)
  // ------------------------------------------------------------

  function initAuth() {
    // Quaver's public API requires a website/Steam session for mapset downloads and does not
    // expose a download-capable OAuth flow for third-party clients. Direct downloads therefore
    // use the public ranked map packs; older/newer maps outside the packs can be fetched from
    // quavergame.com after signing in with Steam and dropped into this player.
    state.auth.checked = true;
    state.auth.loggedIn = false;
    state.auth.configured = false;
    updateAuthUI();
  }

  function updateAuthUI() {
    const btn = $('#btn-login');
    const label = $('#login-label');
    if (!btn || !label) return;
    btn.classList.toggle('logged', state.auth.loggedIn);
    if (state.auth.loggedIn && state.auth.user) {
      label.textContent = String(state.auth.user.username || 'STEAM').toUpperCase();
      btn.title = 'Logged in with Steam — click to manage session';
    } else {
      label.textContent = 'LOGIN WITH STEAM';
      btn.title = 'Sign in with Steam on quavergame.com to download maps outside the public packs';
    }
  }

  function openLoginDialog() {
    if (state.optionsOpen) closeOptions();
    const body = $('#login-body');
    const actions = $('#login-actions');
    if (!body || !actions) return;
    body.innerHTML = `<p>Downloading community mapsets in Quaver normally requires a Quaver account. Quaver Web skips that: <b>${formatNumber(PackIndex.count() || 3827)} ranked mapsets</b> from the public map packs download and start directly in this app.</p>
      <div class="login-status">Newer ranked maps that were not in those packs (or anything unranked) can still be downloaded from quavergame.com after signing in with Steam, then dragged anywhere into this window.</div>
      <p>Sign in on Quaver's website to download the remaining mapsets.</p>`;
    actions.innerHTML = `<a class="native-btn primary" href="https://quavergame.com/login/steam" target="_blank" rel="noopener noreferrer">SIGN IN WITH STEAM</a><button type="button" class="native-btn" id="btn-login-dismiss">CLOSE</button>`;
    const dismiss = $('#btn-login-dismiss');
    if (dismiss) dismiss.addEventListener('click', closeLoginDialog);
    state.loginOpen = true;
    $('#login-overlay').classList.add('show');
  }

  function closeLoginDialog() {
    state.loginOpen = false;
    $('#login-overlay').classList.remove('show');
  }

  // ------------------------------------------------------------
  // MAPS: search / downloads / selection
  // ------------------------------------------------------------

  function getSelectedEntry() {
    return state.maps.selectedUid ? (state.entries.get(state.maps.selectedUid) || null) : null;
  }

  function getSelectedChart(entry = getSelectedEntry()) {
    if (!entry || !entry.charts || !entry.charts.length) return null;
    return entry.charts[clamp(state.maps.chartIndex, 0, entry.charts.length - 1)] || null;
  }

  function includesFilters(entry) {
    const m = state.maps;
    if (m.mode !== 'all' && !(entry.modes || []).includes(Number(m.mode))) return false;
    // Community text search runs server-side (Elasticsearch also matches tags/descriptions),
    // so only filter official/local entries by search text locally.
    if (entry.source !== 'community') {
      const q = normalizeText(m.query);
      if (q && !entrySearchText(entry).includes(q)) return false;
    }
    return true;
  }

  function sortEntryList(list, sort) {
    const arr = list.slice();
    if (sort === 'title') arr.sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
    else if (sort === 'artist') arr.sort((a, b) => a.artist.localeCompare(b.artist, 'en', { sensitivity: 'base' }) || a.title.localeCompare(b.title));
    else if (sort === 'rating') {
      const maxR = e => Math.max(...(e.charts || []).map(c => c.rating == null ? -1 : c.rating), -1);
      arr.sort((a, b) => maxR(b) - maxR(a));
    }
    return arr;
  }

  function updateMapsHeaderCount() {
    const m = state.maps;
    const officialCount = m.officialList.length;
    const localCount = m.localList.length;
    let found = 0;
    if (m.source === 'official') found = officialCount;
    else if (m.source === 'local') found = localCount;
    else if (m.source === 'community') found = m.total || 0;
    else found = officialCount + localCount + (m.total || 0);
    const el = $('#maps-count');
    if (el) el.textContent = `${formatNumber(found)} ${found === 1 ? 'MAP' : 'MAPS'} FOUND`;
  }

  function rebuildMapsList() {
    const m = state.maps;
    const all = Array.from(state.entries.values());
    const official = sortEntryList(all.filter(e => e.source === 'official' && includesFilters(e)), m.sort);
    const local = sortEntryList(all.filter(e => e.source === 'local' && includesFilters(e)), m.sort);
    const community = sortEntryList(m.communityUids.map(uid => state.entries.get(uid)).filter(e => e && includesFilters(e)), m.sort);
    m.officialList = official.map(e => e.uid);
    m.localList = local.map(e => e.uid);
    let ordered;
    if (m.source === 'official') ordered = official;
    else if (m.source === 'local') ordered = local;
    else if (m.source === 'community') ordered = community;
    else ordered = [...local, ...official, ...community];
    // Preserve API order for community when the sort is handled by the API
    if (!['title', 'artist'].includes(m.sort) && (m.source === 'community' || m.source === 'all')) {
      const rawCommunity = m.communityUids.map(uid => state.entries.get(uid)).filter(e => e && includesFilters(e));
      if (m.source === 'community') ordered = rawCommunity;
      else ordered = [...local, ...official, ...rawCommunity];
    }
    m.list = ordered.map(e => e.uid);
    if (!m.selectedUid || !m.list.includes(m.selectedUid)) {
      const first = m.list[0] || null;
      m.selectedUid = first;
      m.chartIndex = first ? defaultChartIndex(state.entries.get(first)) : 0;
    } else {
      const sel = state.entries.get(m.selectedUid);
      if (sel) m.chartIndex = clamp(m.chartIndex, 0, Math.max(0, sel.charts.length - 1));
    }
  }

  function refreshMaps() {
    const m = state.maps;
    const token = ++m.token;
    m.initialized = true;
    m.loading = true;
    m.loadingMore = false;
    m.error = null;
    m.hasMore = false;
    m.communityUids = [];
    m.page = 0;
    m.total = 0;
    if (m.view === 'difficulties') setMapsView('mapsets', { instant: true });
    // Pre-select official/local results immediately
    rebuildMapsList();
    renderMapList();
    renderMapsLeft();
    renderListStatus();
    updateMapsHeaderCount();
    const pane = $('#mapset-pane');
    if (pane) { cancelScrollAnim(pane); pane.scrollTop = 0; }
    if (m.source === 'official' || m.source === 'local') {
      m.loading = false;
      renderListStatus();
      renderDifficultyPane();
      requestLeaderboard();
      if (state.screen === 'maps') previewForSelection();
      return;
    }
    fetchCommunityPage(0, token);
  }

  async function fetchCommunityPage(page, token, append) {
    const m = state.maps;
    const params = new URLSearchParams();
    params.set('ranked_status', '2');
    if (m.mode !== 'all') params.set('mode', m.mode === '4' ? '1' : '2');
    const q = m.query.trim();
    if (q) params.set('search', q);
    if (m.sort === 'oldest') { params.set('sort_by', 'date_submitted'); params.set('sort_order', 'asc'); }
    else if (m.sort === 'newest') { params.set('sort_by', 'date_submitted'); params.set('sort_order', 'desc'); }
    else if (m.sort === 'popular') { params.set('sort_by', 'play_count'); params.set('sort_order', 'desc'); }
    params.set('page', String(page));
    params.set('limit', String(COMMUNITY_PAGE_SIZE));
    if (append) { m.loadingMore = true; renderListStatus(); }
    try {
      const res = await fetch(`${COMMUNITY_API}?${params.toString()}`, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(res.status === 429 ? 'Quaver API rate limit reached. Wait a few seconds and try again.' : `Quaver API returned HTTP ${res.status}.`);
      const data = await res.json();
      if (token !== m.token) return;
      const mapsets = Array.isArray(data.mapsets) ? data.mapsets : [];
      for (const ms of mapsets) {
        if (!ms || ms.id == null) continue;
        const uid = `community:${ms.id}`;
        let entry = state.entries.get(uid);
        if (entry && entry.qp) {
          // keep the parsed archive, update metadata only (and restore per-chart md5s)
          const md5Map = new Map((entry.raw && entry.raw.maps ? entry.raw.maps : []).map(x => [`${Number(x.game_mode) === 2 ? 7 : 4}|${normalizeText(x.difficulty_name)}`, String(x.md5 || '')]));
          entry.title = String(ms.title || entry.title);
          entry.artist = String(ms.artist || entry.artist);
          entry.creator = String(ms.creator_username || entry.creator);
          entry.raw = ms;
          entry.bannerUrl = `https://cdn.quavergame.com/mapsets/${Number(ms.id)}.jpg`;
          (entry.charts || []).forEach(c => { c.md5 = c.md5 || md5Map.get(`${c.laneCount}|${normalizeText(c.diffName)}`) || ''; });
        } else {
          entry = makeCommunityEntry(ms);
          state.entries.set(uid, entry);
        }
        if (!m.communityUids.includes(uid)) m.communityUids.push(uid);
      }
      m.page = page;
      m.total = Number(data.total) || 0;
      m.hasMore = (page + 1) * COMMUNITY_PAGE_SIZE < m.total && mapsets.length > 0;
      m.loading = false;
      m.loadingMore = false;
      m.error = null;
      rebuildMapsList();
      if (append) {
        if (['title', 'artist'].includes(m.sort)) renderMapList({ animate: false });
        else appendNewMapRows();
      } else {
        renderMapList();
      }
      renderMapsLeft();
      renderListStatus();
      updateMapsHeaderCount();
      renderDifficultyPane();
      if (!append) requestLeaderboard();
      if (!append && state.screen === 'maps') previewForSelection();
    } catch (err) {
      if (token !== m.token) return;
      m.loading = false;
      m.loadingMore = false;
      m.error = err && err.message ? err.message : 'Network error';
      renderListStatus();
      updateMapsHeaderCount();
      renderLeaderboard();
    }
  }

  function loadMoreMaps() {
    const m = state.maps;
    if (m.loading || m.loadingMore || !m.hasMore || m.source === 'official' || m.source === 'local') return;
    fetchCommunityPage(m.page + 1, m.token, true);
  }

  // ------------------------------------------------------------
  // Local best scores (personal best panel)
  // ------------------------------------------------------------

  const BESTS_KEY = 'quaver-web.bests.v1';
  let bestsCache = null;

  function loadBests() {
    if (bestsCache) return bestsCache;
    try {
      const parsed = JSON.parse(localStorage.getItem(BESTS_KEY) || '{}');
      bestsCache = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) { bestsCache = {}; }
    return bestsCache;
  }

  function bestKeyFor(entry, chart) {
    if (!entry || !chart) return '';
    if (chart.md5) return `md5:${chart.md5}`;
    return `${entry.uid}|${chart.laneCount}|${normalizeText(chart.diffName || '')}`;
  }

  function getBestFor(entry, chart) {
    const key = bestKeyFor(entry, chart);
    return key ? (loadBests()[key] || null) : null;
  }

  function saveLocalBest(entry, chart, snapshot) {
    const key = bestKeyFor(entry, chart);
    if (!key || !snapshot) return;
    const bests = loadBests();
    const prev = bests[key];
    if (prev && Number(prev.score) >= Number(snapshot.score)) return;
    const grade = rankFromAccuracy(snapshot.accuracy).letter;
    bests[key] = {
      score: snapshot.score, accuracy: snapshot.accuracy, grade,
      rating: snapshot.rating != null ? snapshot.rating : null, maxCombo: snapshot.maxCombo, at: Date.now()
    };
    try { localStorage.setItem(BESTS_KEY, JSON.stringify(bests)); } catch (e) { /* storage full/blocked */ }
  }

  function timeAgo(value) {
    const t = typeof value === 'number' ? value : Date.parse(value || '');
    if (!Number.isFinite(t)) return '';
    const sec = Math.max(0, (Date.now() - t) / 1000);
    if (sec < 60) return 'just now';
    const min = sec / 60;
    if (min < 60) return `${Math.floor(min)}m ago`;
    const hr = min / 60;
    if (hr < 24) return `${Math.floor(hr)}h ago`;
    const day = hr / 24;
    if (day < 30) return `${Math.floor(day)}d ago`;
    const mo = day / 30.44;
    if (mo < 12) return `${Math.floor(mo)}mo ago`;
    return `${Math.floor(mo / 12)}y ago`;
  }

  // ------------------------------------------------------------
  // List HTML (mapsets + difficulties)
  // ------------------------------------------------------------

  function mapRowHtml(entry, index = 0, animate = true) {
    const m = state.maps;
    const selected = m.selectedUid === entry.uid;
    const modes = (entry.modes && entry.modes.length ? entry.modes : [4]).map(l => `<span class="pill ${l === 4 ? 'mode-4' : 'mode-7'}">${modeLabel(l)}</span>`).join('');
    let statusPill;
    if (entry.source === 'official') statusPill = '<span class="pill official">OFFICIAL</span>';
    else if (entry.source === 'local') statusPill = '<span class="pill local">LOCAL</span>';
    else statusPill = '<span class="pill ranked">RANKED</span>';
    const direct = rowDirectBadge(entry);
    const banner = bannerUrlFor(entry);
    const chartCount = entry.charts ? entry.charts.length : 0;
    return `
      <div class="map-row${selected ? ' selected' : ''}${animate === false ? ' no-anim' : ''}" data-uid="${escapeHtml(entry.uid)}" style="--i:${Math.min(index, 12)}" role="option" aria-selected="${selected ? 'true' : 'false'}" tabindex="-1">
        <div class="map-row-content">
          <div class="map-row-title">${escapeHtml(entry.title)}</div>
          <div class="map-row-sub">
            <span class="art">${escapeHtml(entry.artist)}</span><span class="by">| By:</span><span class="mapper">${escapeHtml(entry.creator)}</span>
            <span class="extra">· ${chartCount} ${chartCount === 1 ? 'chart' : 'charts'}</span>
          </div>
        </div>
        <div class="map-row-pills">
          <div class="pill-row">${modes}</div>
          <div class="pill-row">${statusPill}${direct}</div>
        </div>
        <div class="map-row-banner">
          <div class="fallback">${escapeHtml(initials(entry.title))}</div>
          ${banner ? `<img src="${escapeHtml(banner)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">` : ''}
        </div>
      </div>`;
  }

  function renderMapList(opts = {}) {
    const m = state.maps;
    const listEl = $('#map-list');
    if (!listEl) return;
    const animate = opts.animate !== false;
    const list = m.list.map(uid => state.entries.get(uid)).filter(Boolean);
    if (!list.length) {
      if (m.loading) listEl.innerHTML = '';
      else if (m.error) listEl.innerHTML = '';
      else {
        listEl.innerHTML = `<div class="maps-empty"><h3>No mapsets found</h3><p>Try a different search term, change the mode filter, or switch the source.</p><button type="button" class="native-btn small" data-action="clear-filters">CLEAR FILTERS</button></div>`;
      }
    } else {
      listEl.innerHTML = list.map((entry, i) => mapRowHtml(entry, i, animate)).join('');
    }
    updateMapsHeaderCount();
  }

  // Appends only the newly fetched mapsets so "Load more" never replays the entrance animation
  // or makes the already visible rows disappear/reappear.
  function appendNewMapRows() {
    const listEl = $('#map-list');
    if (!listEl) return;
    const existing = new Set($$('#map-list .map-row').map(r => r.dataset.uid));
    const entries = state.maps.list.map(uid => state.entries.get(uid)).filter(e => e && !existing.has(e.uid));
    if (!entries.length) return;
    const empty = listEl.querySelector('.maps-empty');
    if (empty) empty.remove();
    const startIndex = $$('#map-list .map-row').length;
    listEl.insertAdjacentHTML('beforeend', entries.map((e, i) => mapRowHtml(e, startIndex + i, false)).join(''));
  }

  function renderListStatus() {
    const m = state.maps;
    const status = $('#list-status');
    if (!status) return;
    if (m.loading) {
      status.innerHTML = '<span class="spinner"></span><span>SEARCHING MAPS…</span>';
    } else if (m.loadingMore) {
      status.innerHTML = '<span class="spinner"></span><span>LOADING MORE MAPS…</span>';
    } else if (m.error) {
      status.innerHTML = `<span style="color:#ff9c9c;text-transform:none;letter-spacing:0">${escapeHtml(m.error)}</span><button type="button" class="native-btn small" data-action="retry-maps">RETRY</button>`;
    } else if (m.hasMore) {
      const shown = m.communityUids.length;
      status.innerHTML = `<span>SHOWING ${formatNumber(shown)} OF ${formatNumber(m.total)}</span><button type="button" class="native-btn small" data-action="load-more">LOAD MORE MAPS</button>`;
    } else if (m.list.length) {
      status.innerHTML = '<span>END OF RESULTS</span>';
    } else {
      status.innerHTML = '';
    }
  }

  // ------------------------------------------------------------
  // Smooth scroll + selection (animated like the native list)
  // ------------------------------------------------------------

  const scrollAnims = new WeakMap();

  function cancelScrollAnim(pane) {
    if (pane) scrollAnims.delete(pane);
  }

  function rowTopInPane(pane, row) {
    const pr = pane.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    return rr.top - pr.top + pane.scrollTop;
  }

  function smoothScrollRow(pane, row, opts = {}) {
    if (!pane || !row) return;
    const max = Math.max(0, pane.scrollHeight - pane.clientHeight);
    const rowH = row.offsetHeight || 94;
    const idx = row.parentElement ? Array.from(row.parentElement.children).indexOf(row) : 0;
    const anchor = rowH * 4 + 30;
    let target = idx >= 4 ? rowTopInPane(pane, row) - anchor : 0;
    target = clamp(target, 0, max);
    if (opts.instant) {
      cancelScrollAnim(pane);
      pane.scrollTop = target;
      return;
    }
    const from = pane.scrollTop;
    if (Math.abs(target - from) < 2) return;
    const token = {};
    scrollAnims.set(pane, token);
    const t0 = performance.now();
    const dur = 460;
    const ease = t => 1 - Math.pow(1 - t, 5); // OutQuint (native scroll easing)
    function step(now) {
      if (scrollAnims.get(pane) !== token) return;
      const p = clamp((now - t0) / dur, 0, 1);
      pane.scrollTop = from + (target - from) * ease(p);
      if (p < 1) requestAnimationFrame(step);
      else scrollAnims.delete(pane);
    }
    requestAnimationFrame(step);
  }

  function highlightSelectedRow(scrollIntoView) {
    const uid = state.maps.selectedUid;
    let selectedRow = null;
    $$('#map-list .map-row').forEach(row => {
      const sel = row.dataset.uid === uid;
      row.classList.toggle('selected', sel);
      row.setAttribute('aria-selected', sel ? 'true' : 'false');
      if (sel) selectedRow = row;
    });
    if (scrollIntoView && selectedRow) smoothScrollRow($('#mapset-pane'), selectedRow);
  }

  function selectMap(uid, opts = {}) {
    const entry = state.entries.get(uid);
    if (!entry) return;
    if (state.maps.selectedUid === uid && !opts.force) {
      renderMapsLeft();
      previewForSelection();
      return;
    }
    state.maps.selectedUid = uid;
    state.maps.chartIndex = defaultChartIndex(entry);
    highlightSelectedRow(opts.scroll !== false);
    renderMapsLeft();
    renderDifficultyPane();
    requestLeaderboard();
    previewForSelection();
  }

  // ------------------------------------------------------------
  // MAPS header, leaderboard and map preview panels
  // ------------------------------------------------------------

  function renderMapsHeader() {
    const entry = getSelectedEntry();
    const chart = getSelectedChart(entry);
    const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    const bgEl = $('#maps-subheader-bg');
    const banner = entry ? bannerUrlFor(entry) : '';
    if (bgEl) bgEl.style.backgroundImage = banner ? `url("${banner.replace(/"/g, '%22')}")` : 'none';
    if (!entry || !chart) {
      setText('ms-title', 'No map selected');
      setText('ms-diff', '—');
      const diffEl = $('#ms-diff');
      if (diffEl) diffEl.style.color = '';
      $('#ms-meta').innerHTML = '';
      return;
    }
    const lengthMs = Number(chart.lengthMs) || Number(entry.lengthMs) || 0;
    const bpm = entry.bpm || (entry.qp && entry.qp.charts[0] && entry.qp.charts[0].bpm) || 0;
    const lnPct = chart.notes > 0 ? (chart.lns / chart.notes) * 100 : 0;
    const nps = lengthMs > 0 ? chart.notes / (lengthMs / 1000) : 0;
    setText('ms-title', `${entry.artist} - ${entry.title}`);
    setText('ms-diff', `[${chart.diffName}]`);
    const diffEl = $('#ms-diff');
    if (diffEl) diffEl.style.color = ratingColor(chart.rating);
    $('#ms-meta').innerHTML = [
      `Mode: <b>${modeLabel(chart.laneCount)}</b>`,
      `Length: <b>${formatDuration(lengthMs)}</b>`,
      `BPM: <b>${formatBpm(bpm)}</b>`,
      `LNs: <b>${Math.round(lnPct)}%</b>`,
      `NPS: <b>${nps >= 10 ? Math.round(nps) : nps.toFixed(1)}</b>`
    ].map(x => `<span>${x}</span>`).join('');
  }

  function requestLeaderboard() {
    const entry = getSelectedEntry();
    const chart = getSelectedChart(entry);
    window.clearTimeout(state.maps.lbTimer);
    const token = ++state.maps.lbToken;
    if (!entry || !chart) {
      state.maps.lbCurrent = null;
      renderLeaderboard();
      return;
    }
    const key = bestKeyFor(entry, chart);
    const md5 = chart.md5 || '';
    if (!md5) {
      state.maps.lbCurrent = { key, md5: '', status: 'none', scores: [] };
      renderLeaderboard();
      return;
    }
    const cached = state.maps.lbCache.get(md5);
    if (cached) {
      state.maps.lbCurrent = Object.assign({ key, md5 }, cached);
      renderLeaderboard();
      return;
    }
    state.maps.lbCurrent = { key, md5, status: 'loading', scores: [] };
    renderLeaderboard();
    window.clearTimeout(state.maps.lbTimer);
    state.maps.lbTimer = window.setTimeout(async () => {
      if (token !== state.maps.lbToken) return;
      try {
        const res = await fetch(`https://api.quavergame.com/v2/scores/${encodeURIComponent(md5)}/global`, { headers: { Accept: 'application/json' } });
        let data = null;
        try { data = await res.json(); } catch (e) { /* ignore bad json */ }
        const scores = res.ok && data && Array.isArray(data.scores) ? data.scores : [];
        const result = { status: res.ok ? 'ready' : 'error', scores, error: res.ok ? null : ((data && data.error) || `HTTP ${res.status}`) };
        state.maps.lbCache.set(md5, result);
        if (token !== state.maps.lbToken) return;
        state.maps.lbCurrent = Object.assign({ key, md5 }, result);
        renderLeaderboard();
      } catch (err) {
        if (token !== state.maps.lbToken) return;
        state.maps.lbCurrent = { key, md5, status: 'error', scores: [], error: 'Network error' };
        renderLeaderboard();
      }
    }, 100);
  }

  function leaderboardRowHtml(score, index) {
    const gradeKey = String(score.grade || 'f').toLowerCase();
    const gradeSrc = ASSETS.grades[gradeKey] || '';
    const user = score.user || {};
    const uname = user.username || 'Unknown';
    const avatar = user.avatar_url || '';
    const cc = typeof user.country === 'string' ? user.country : '';
    const flag = /^[a-zA-Z]{2}$/.test(cc) ? `https://flagcdn.com/w24/${cc.toLowerCase()}.png` : '';
    const acc = Number(score.accuracy);
    return `<div class="lb-row">
      <span class="lb-pos">${index + 1}.</span>
      ${gradeSrc ? `<img class="lb-grade" src="${gradeSrc}" alt="${escapeHtml(score.grade || '')}" loading="lazy" onerror="this.style.visibility='hidden'">` : ''}
      <span class="lb-avatar">${avatar ? `<img src="${escapeHtml(avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : escapeHtml(initials(uname))}</span>
      <span class="lb-main">
        <span class="lb-user">${flag ? `<img class="lb-flag" src="${flag}" alt="" loading="lazy" onerror="this.style.display='none'">` : ''}${escapeHtml(uname)}</span>
        <span class="lb-stats">${formatNumber(score.total_score || 0)} · ${Number.isFinite(acc) ? acc.toFixed(2) : '0.00'}% · ${timeAgo(score.timestamp)}</span>
      </span>
      <span class="lb-rating">${formatRating(score.performance_rating)}</span>
    </div>`;
  }

  function personalBestHtml(best) {
    const gradeSrc = ASSETS.grades[String(best.grade || 'f').toLowerCase()] || '';
    const acc = Number(best.accuracy);
    return `<div class="lb-row">
      <span class="lb-pos">★</span>
      ${gradeSrc ? `<img class="lb-grade" src="${gradeSrc}" alt="${escapeHtml(best.grade || '')}" onerror="this.style.visibility='hidden'">` : ''}
      <span class="lb-avatar">${escapeHtml(initials('Local Player'))}</span>
      <span class="lb-main">
        <span class="lb-user">Local best</span>
        <span class="lb-stats">${formatNumber(best.score || 0)} · ${Number.isFinite(acc) ? acc.toFixed(2) : '0.00'}% · ${timeAgo(best.at)}</span>
      </span>
      <span class="lb-rating">${best.rating != null ? formatRating(best.rating) : ''}</span>
    </div>`;
  }

  function renderLeaderboard() {
    const entry = getSelectedEntry();
    const chart = getSelectedChart(entry);
    const listEl = $('#lb-list');
    const pbEl = $('#lb-pb');
    if (!listEl || !pbEl) return;
    if (!entry || !chart) {
      listEl.innerHTML = '<div class="lb-msg">Select a mapset to see the leaderboard.</div>';
      pbEl.innerHTML = '<div class="lb-msg">No map selected.</div>';
      return;
    }
    const key = bestKeyFor(entry, chart);
    const cur = state.maps.lbCurrent;
    if (!cur || cur.key !== key || cur.status === 'loading') {
      listEl.innerHTML = '<div class="lb-msg"><span class="spinner"></span>Loading global scores…</div>';
    } else if (cur.status === 'none') {
      const why = entry.source === 'official'
        ? 'Official Quaver charts are not tracked on the online leaderboard.'
        : entry.source === 'local'
          ? 'Local charts are not tracked on the online leaderboard.'
          : 'This chart has no online leaderboard entry.';
      listEl.innerHTML = `<div class="lb-msg"><span><span class="lb-empty-title">No global leaderboard</span>${why}</span></div>`;
    } else if (cur.status === 'error') {
      listEl.innerHTML = `<div class="lb-msg"><span><span class="lb-empty-title">Could not load leaderboard</span>${escapeHtml(cur.error || 'Network error')}</span></div>`;
    } else if (!cur.scores.length) {
      listEl.innerHTML = '<div class="lb-msg"><span><span class="lb-empty-title">No scores yet</span>Be the first to set a global score on this chart.</span></div>';
    } else {
      listEl.innerHTML = cur.scores.slice(0, 12).map((s, i) => leaderboardRowHtml(s, i)).join('');
    }
    const best = getBestFor(entry, chart);
    pbEl.innerHTML = best
      ? personalBestHtml(best)
      : '<div class="lb-msg"><span><span class="lb-empty-title">No personal best yet</span>Play this difficulty to set a local best score.</span></div>';
  }

  function availabilityHtml(av) {
    if (av.kind === 'site' || av.kind === 'checking') {
      const parts = av.label.split('·');
      return `<b>${escapeHtml(parts[0].trim())}</b>${parts.length > 1 ? ' · ' + escapeHtml(parts.slice(1).join('·').trim()) : ''}`;
    }
    return escapeHtml(av.label);
  }

  function renderPreviewPanel() {
    const entry = getSelectedEntry();
    const chart = getSelectedChart(entry);
    const body = $('#mp-body');
    const src = $('#mp-source');
    if (!body) return;
    if (!entry || !chart) {
      if (src) src.textContent = '—';
      body.innerHTML = '<div class="lb-msg">Select a mapset to preview it.</div>';
      return;
    }
    if (src) src.textContent = entry.source === 'official' ? 'OFFICIAL MAPSET' : entry.source === 'local' ? 'LOCAL MAPSET' : 'COMMUNITY MAPSET';
    const banner = bannerUrlFor(entry);
    const sourceLabel = entry.source === 'official' ? 'OFFICIAL' : entry.source === 'local' ? 'LOCAL' : 'RANKED';
    const sourceClass = entry.source === 'official' ? 'official' : entry.source === 'local' ? 'local' : 'ranked';
    let desc = entry.source === 'community' && entry.raw && entry.raw.description ? String(entry.raw.description).replace(/\s+/g, ' ').trim() : '';
    if (/^Created at \d+$/i.test(desc)) desc = '';
    if (!desc) desc = entry.source === 'official' ? 'Official Quaver mapset, available directly from the open-source Quaver.Resources repository.' : entry.source === 'local' ? `Imported from ${entry.file || 'local file'} · kept in memory for this session.` : 'Community mapset from the official Quaver catalogue.';
    const av = availabilityOf(entry);
    const lengthMs = Number(chart.lengthMs) || Number(entry.lengthMs) || 0;
    const bpm = entry.bpm || (entry.qp && entry.qp.charts[0] && entry.qp.charts[0].bpm) || 0;
    body.innerHTML = `
      <div class="mp-banner">
        <div class="fallback">${escapeHtml(initials(entry.title))}</div>
        ${banner ? `<img src="${escapeHtml(banner)}" alt="" onerror="this.style.display='none'">` : ''}
        <div class="mp-banner-cap"><h2>${escapeHtml(entry.title)}</h2><p>${escapeHtml(entry.artist)}</p></div>
      </div>
      <div class="mp-tags">${modeBadgeHtml(chart.laneCount)}<span class="pill ${sourceClass}">${sourceLabel}</span>${entry.loaded ? '<span class="pill official">IN LIBRARY</span>' : ''}</div>
      <div class="mp-info-row">
        <span>Mapper <b>${escapeHtml(entry.creator || '—')}</b></span>
        <span>BPM <b>${entry.bpm ? formatBpm(entry.bpm) : '—'}</b></span>
        <span>Length <b>${formatDuration(lengthMs)}</b></span>
        <span>Charts <b>${entry.charts.length}</b></span>
      </div>
      <p class="mp-desc">${escapeHtml(desc)}</p>
      <div class="mp-actions">
        <button type="button" class="native-btn small" id="btn-preview">${iconTag(ICONS.play)} PLAY PREVIEW</button>
        <span class="mp-avail ${av.kind === 'site' ? 'warn' : ''}" id="map-avail">${availabilityHtml(av)}</span>
      </div>`;
    updatePreviewButton();
  }

  function renderMapsLeft() {
    renderMapsHeader();
    renderLeaderboard();
    if (state.maps.previewPanel) renderPreviewPanel();
    updatePlayButton();
  }

  function updatePlayButton() {
    const btn = $('#btn-play');
    const hint = $('#maps-play-hint');
    const entry = getSelectedEntry();
    const chart = getSelectedChart(entry);
    if (!btn || !hint) return;
    if (!entry || !chart) {
      btn.disabled = true; btn.innerHTML = `${iconTag(ICONS.play)} PLAY`; hint.textContent = 'Select a mapset'; return;
    }
    const av = availabilityOf(entry);
    if (av.kind === 'checking') {
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> CHECKING…'; hint.textContent = 'Checking public map packs'; return;
    }
    if (av.kind === 'site') {
      btn.disabled = false; btn.innerHTML = `${iconTag(ICONS.external)} OPEN SITE`;
      hint.textContent = PackIndex.getStatus().status === 'failed'
        ? 'Direct downloads unavailable without the pack proxy · opens quavergame.com'
        : 'Not in public packs · opens quavergame.com (Steam login required there)';
      return;
    }
    btn.disabled = false;
    btn.innerHTML = `${iconTag(ICONS.play)} PLAY`;
    if (state.maps.view === 'mapsets') {
      hint.textContent = `${modeLabel(chart.laneCount)} ${chart.diffName} · Enter to choose difficulty`;
    } else if (av.kind === 'official') hint.textContent = `${formatBytes(entry.official.sizeBytes)} download · ${modeLabel(chart.laneCount)} ${chart.diffName}`;
    else if (av.kind === 'pack') hint.textContent = `Direct download · ${modeLabel(chart.laneCount)} ${chart.diffName}`;
    else hint.textContent = `${modeLabel(chart.laneCount)} ${chart.diffName} · ${formatNumber(chart.notes)} notes · Enter to play`;
  }

  // ------------------------------------------------------------
  // Difficulty pane (slides in from the right over the mapset list)
  // ------------------------------------------------------------

  // Native Quaver ColorHelper.DifficultyToColor tiers.
  function ratingColor(rating) {
    if (rating == null || !Number.isFinite(Number(rating))) return '#B7B7B7';
    const r = Number(rating);
    if (r < 1) return '#D1FFFA';
    if (r < 2.5) return '#5EFF75';
    if (r < 10) return '#5EC4FF';
    if (r < 20) return '#F5B25B';
    if (r < 30) return '#F9645D';
    if (r < 40) return '#D761EB';
    if (r < 50) return '#7B61EB';
    return '#B7B7B7';
  }

  function chartRowHtml(entry, c, index) {
    const selected = index === clamp(state.maps.chartIndex, 0, Math.max(0, entry.charts.length - 1));
    const best = getBestFor(entry, c);
    const gradeKey = best ? String(best.grade || '').toLowerCase() : '';
    const gradeSrc = gradeKey ? (ASSETS.grades[gradeKey] || '') : '';
    const lengthMs = Number(c.lengthMs) || Number(entry.lengthMs) || 0;
    const bpm = entry.bpm || (entry.qp && entry.qp.charts[0] && entry.qp.charts[0].bpm) || 0;
    const lnPct = c.notes > 0 ? Math.round((c.lns / c.notes) * 100) : 0;
    const nps = lengthMs > 0 ? c.notes / (lengthMs / 1000) : 0;
    const ratingText = c.rating == null ? '—' : formatRating(c.rating);
    const color = ratingColor(c.rating);
    const barPct = c.rating == null ? 0 : clamp(Number(c.rating) / 50, 0, 1) * 100;
    return `<button type="button" class="diff-row${selected ? ' selected' : ''}" data-chart-index="${index}" style="--i:${Math.min(index, 12)};--diff-color:${color}" role="option" aria-selected="${selected ? 'true' : 'false'}">
      <span class="diff-row-grade">${gradeSrc ? `<img src="${gradeSrc}" alt="${escapeHtml(best.grade || '')}" onerror="this.style.visibility='hidden'">` : '<span class="none"></span>'}</span>
      <span class="diff-row-main">
        <span class="diff-row-name"><span class="diff-rating">${ratingText}</span>${escapeHtml(c.diffName)}</span>
        <span class="diff-row-bar" aria-hidden="true"><i class="diff-row-bar-fill" style="--diff-pct:${barPct.toFixed(2)}%"></i></span>
        <span class="diff-row-sub">
          <span>By: <b>${escapeHtml(c.creator || entry.creator || '—')}</b></span>
          <span><b>${formatNumber(c.notes)}</b> notes</span>
          <span><b>${formatNumber(c.lns)}</b> LNs</span>
          <span>BPM <b>${formatBpm(bpm)}</b></span>
          <span><b>${formatDuration(lengthMs)}</b></span>
          <span>LN <b>${lnPct}%</b></span>
          <span>NPS <b>${nps >= 10 ? Math.round(nps) : nps.toFixed(1)}</b></span>
        </span>
      </span>
      <span class="diff-row-pills">${modeBadgeHtml(c.laneCount)}${rowDirectBadge(entry)}</span>
    </button>`;
  }

  function renderDifficultyPane() {
    const entry = getSelectedEntry();
    const listEl = $('#chart-list');
    const hint = $('#diff-hint');
    if (!listEl) return;
    if (!entry || !entry.charts.length) {
      listEl.innerHTML = `<div class="maps-empty"><h3>No difficulties</h3><p>This mapset has no playable charts.</p></div>`;
      if (hint) hint.innerHTML = '';
      return;
    }
    listEl.innerHTML = entry.charts.map((c, i) => chartRowHtml(entry, c, i)).join('');
    if (hint) hint.innerHTML = `<span><kbd>↑</kbd><kbd>↓</kbd> navigate</span><span><kbd>ENTER</kbd> play selected difficulty</span><span><kbd>ESC</kbd> back to mapsets</span>`;
  }

  function updateChartHighlight(scrollIntoView) {
    const entry = getSelectedEntry();
    if (!entry) return;
    let selectedRow = null;
    $$('#chart-list .diff-row').forEach(row => {
      const sel = Number(row.dataset.chartIndex) === state.maps.chartIndex;
      row.classList.toggle('selected', sel);
      row.setAttribute('aria-selected', sel ? 'true' : 'false');
      if (sel) selectedRow = row;
    });
    if (scrollIntoView && selectedRow) smoothScrollRow($('#difficulty-pane'), selectedRow);
  }

  function selectChart(index, opts = {}) {
    const entry = getSelectedEntry();
    if (!entry || !entry.charts.length) return;
    const idx = clamp(Number(index) || 0, 0, entry.charts.length - 1);
    const changed = state.maps.chartIndex !== idx;
    state.maps.chartIndex = idx;
    updateChartHighlight(opts.scroll !== false);
    if (changed) {
      renderMapsHeader();
      requestLeaderboard();
      updatePlayButton();
    }
  }

  function chartClick(index) {
    const entry = getSelectedEntry();
    if (!entry) return;
    const idx = clamp(Number(index) || 0, 0, entry.charts.length - 1);
    if (state.maps.chartIndex === idx && state.maps.view === 'difficulties') {
      playSelected();
      return;
    }
    selectChart(idx, { scroll: true });
  }

  function mapsetClick(uid) {
    if (state.maps.selectedUid === uid) {
      enterDifficultyView();
      return;
    }
    selectMap(uid, { scroll: false });
  }

  function setMapsView(view, opts = {}) {
    const m = state.maps;
    const next = view === 'difficulties' ? 'difficulties' : 'mapsets';
    const changed = m.view !== next;
    m.view = next;
    const track = $('#maps-track');
    if (track) track.classList.toggle('show-diffs', next === 'difficulties');
    const diffPane = $('#difficulty-pane');
    const mapPane = $('#mapset-pane');
    if (diffPane) diffPane.setAttribute('aria-hidden', next === 'difficulties' ? 'false' : 'true');
    if (next === 'difficulties') {
      renderDifficultyPane();
      requestAnimationFrame(() => {
        const pane = $('#difficulty-pane');
        if (!pane) return;
        cancelScrollAnim(pane);
        pane.scrollTop = 0;
        const row = $('#chart-list .diff-row.selected');
        if (row) smoothScrollRow(pane, row, { instant: true });
      });
    } else if (changed || opts.force) {
      const row = $$('#map-list .map-row').find(r => r.dataset.uid === m.selectedUid);
      if (row) smoothScrollRow(mapPane, row);
    }
    updateFooterButtons();
    updatePlayButton();
  }

  function enterDifficultyView() {
    if (!getSelectedEntry()) return;
    setMapsView('difficulties');
  }

  function leaveDifficultyView() {
    if (state.maps.view === 'mapsets') return;
    setMapsView('mapsets');
  }

  function updateFooterButtons() {
    const viewBtn = $('#btn-view-map');
    if (viewBtn) viewBtn.classList.toggle('active', Boolean(state.maps.previewPanel));
    const backLabel = $('#foot-maps-back-label');
    if (backLabel) backLabel.textContent = state.maps.view === 'difficulties' ? 'MAPS' : 'BACK';
  }

  function togglePreviewPanel() {
    state.maps.previewPanel = !state.maps.previewPanel;
    const lb = $('#lb-panel');
    const mp = $('#preview-panel');
    if (lb) lb.classList.toggle('hidden', state.maps.previewPanel);
    if (mp) mp.classList.toggle('hidden', !state.maps.previewPanel);
    if (state.maps.previewPanel) renderPreviewPanel();
    updateFooterButtons();
  }

  function handleMapsBack() {
    if (state.maps.view === 'difficulties') { leaveDifficultyView(); return; }
    if (state.maps.previewPanel) { togglePreviewPanel(); return; }
    showScreen('home');
  }

  // ------------------------------------------------------------
  // Preview audio (auto-looping native jukebox behaviour)
  // ------------------------------------------------------------

  const PREVIEW_VOLUME_FACTOR = 0.65;
  let previewTimer = 0;

  function previewUrlFor(entry) {
    return entry && entry.source !== 'local' && entry.id ? `https://cdn.quavergame.com/audio-previews/${entry.id}.mp3` : '';
  }

  function previewVolume() {
    return clamp((settings.volume / 100) * PREVIEW_VOLUME_FACTOR, 0, 0.9);
  }

  function stopPreview() {
    window.clearTimeout(previewTimer);
    previewTimer = 0;
    try { previewAudio.pause(); } catch (e) { /* ok */ }
    if (state.maps.previewId != null) {
      state.maps.previewId = null;
      updatePreviewButton();
    }
  }

  function startPreview(entry, opts = {}) {
    window.clearTimeout(previewTimer);
    previewTimer = 0;
    const url = previewUrlFor(entry);
    if (!url) { stopPreview(); return; }
    if (state.maps.previewId === entry.id && !previewAudio.paused) { updatePreviewButton(); return; }
    try { previewAudio.pause(); } catch (e) { /* ok */ }
    state.maps.previewId = entry.id;
    previewAudio.loop = true;
    previewAudio.preload = 'auto';
    previewAudio.src = url;
    previewAudio.volume = previewVolume();
    try { previewAudio.currentTime = 0; } catch (e) { /* ok */ }
    updatePreviewButton();
    const playNow = () => {
      if (state.maps.previewId !== entry.id) return;
      if (state.screen !== 'maps') { stopPreview(); return; }
      let p;
      try { p = previewAudio.play(); } catch (e) { p = null; }
      if (p && p.then) p.then(() => {
        if (state.maps.previewId === entry.id) updatePreviewButton();
      }).catch(err => {
        if (state.maps.previewId !== entry.id) return;
        state.maps.previewId = null;
        updatePreviewButton();
        if (opts.explicit && err && err.name === 'NotAllowedError') UI.toast('The browser blocked the preview. Click PLAY PREVIEW again.', 'error', 2800);
      });
    };
    if (opts.immediate) playNow();
    else previewTimer = window.setTimeout(playNow, 90);
  }

  function togglePreview() {
    const entry = getSelectedEntry();
    if (!entry || entry.source === 'local' || !entry.id) return;
    if (state.maps.previewId === entry.id && !previewAudio.paused) { stopPreview(); return; }
    startPreview(entry, { immediate: true, explicit: true });
  }

  function previewForSelection() {
    const entry = getSelectedEntry();
    if (!entry || entry.source === 'local' || !entry.id) { stopPreview(); return; }
    if (state.maps.previewId === entry.id && !previewAudio.paused) { updatePreviewButton(); return; }
    startPreview(entry, { immediate: false });
  }

  function updatePreviewButton() {
    const btn = document.querySelector('#mp-body #btn-preview');
    const entry = getSelectedEntry();
    if (!btn) return;
    const isPreview = Boolean(entry && entry.source !== 'local' && state.maps.previewId === entry.id && !previewAudio.paused);
    btn.disabled = !entry || entry.source === 'local';
    btn.innerHTML = `${iconTag(isPreview ? ICONS.pause : ICONS.play)} ${isPreview ? 'STOP PREVIEW' : 'PLAY PREVIEW'}`;
  }

  function onEnterMaps() {
    if (!state.maps.initialized) {
      state.maps.initialized = true;
      refreshMaps();
    } else {
      updateFooterButtons();
      setMapsView(state.maps.view, { force: true, instant: true });
      renderMapList({ animate: false });
      renderMapsLeft();
      renderListStatus();
      updateMapsHeaderCount();
      renderDifficultyPane();
      requestLeaderboard();
      if (state.screen === 'maps') previewForSelection();
    }
  }

  function applyFilterControls() {
    const m = state.maps;
    $('#maps-search').value = m.query;
    $('#filter-mode').value = m.mode;
    $('#filter-source').value = m.source;
    $('#filter-sort').value = m.sort;
  }

  // ------------------------------------------------------------
  // Progress helpers + mapset loading
  // ------------------------------------------------------------

  async function fetchWithProgress(url, onProgress) {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !res.body.getReader || !total) {
      const ab = await res.arrayBuffer();
      onProgress(100);
      return ab;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.length) {
        chunks.push(value);
        received += value.length;
        onProgress(Math.min(99, Math.round((received / total) * 100)));
      }
    }
    const out = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) { out.set(c, offset); offset += c.length; }
    onProgress(100);
    return out.buffer;
  }

  async function parseEntryBuffer(entry, buffer, fileName) {
    UI.updateLoading(95, 'Unpacking mapset…');
    await nextFrame();
    let qp;
    try {
      qp = await QpLoader.parse(buffer, fileName);
    } catch (err) {
      throw new UserError(err && err.userMessage ? err.userMessage : 'This mapset could not be unpacked.');
    }
    applyParsedQp(entry, qp);
    return qp;
  }

  async function loadOfficialEntry(entry) {
    const urls = [
      OFFICIAL_REPO_BASE + encodeURIComponent(entry.file),
      OFFICIAL_CDN_BASE + encodeURIComponent(entry.file)
    ];
    let buffer = null;
    let lastErr = null;
    for (let i = 0; i < urls.length && !buffer; i++) {
      try {
        buffer = await fetchWithProgress(urls[i], pct => UI.updateLoading(Math.round(pct * 0.9), `Downloading "${entry.title}" (${formatBytes(entry.official.sizeBytes)})… ${pct}%`));
      } catch (e) {
        lastErr = e;
        if (i === 0) UI.updateLoading(null, 'Trying an alternative mirror (jsDelivr)…');
      }
    }
    if (!buffer) throw new UserError(`Could not download this official mapset. ${lastErr && lastErr.message ? lastErr.message : 'Check your connection and try again.'}`);
    return parseEntryBuffer(entry, buffer, entry.file);
  }

  async function loadCommunityEntry(entry) {
    let lastErr = null;
    if (PackIndex.has(entry.id)) {
      try {
        UI.showLoading('Downloading mapset', `Reading "${entry.title}" from the public map packs…`, { progress: 0 });
        await nextFrame();
        const buffer = await PackIndex.fetchMapset(entry.id, pct => UI.updateLoading(Math.round(pct * 0.9), `Downloading "${entry.title}" from the public map packs… ${Math.round(pct)}%`));
        return await parseEntryBuffer(entry, buffer, `${entry.id}.qp`);
      } catch (e) {
        lastErr = e;
        console.warn('[QuaverWeb] Pack download failed:', e);
      }
    }
    throw new UserError(lastErr && lastErr.message ? `Could not download this mapset automatically (${lastErr.message}). Open it on quavergame.com, download the .qp and drop it here.` : 'This mapset is not available in the public packs. Log in with Steam or download it from quavergame.com and drop the .qp here.');
  }

  function pickParsedChart(qp, meta) {
    if (!meta || !qp || !qp.charts.length) return qp ? qp.charts[0] : null;
    const norm = normalizeText(meta.diffName || '');
    let found = qp.charts.find(c => c.laneCount === meta.laneCount && normalizeText(c.diffName) === norm);
    if (found) return found;
    let same = qp.charts.filter(c => c.laneCount === meta.laneCount);
    if (!same.length) same = qp.charts.slice();
    same.sort((a, b) => Math.abs(a.noteCount - (meta.notes || 0)) - Math.abs(b.noteCount - (meta.notes || 0)));
    return same[0] || qp.charts[0];
  }

  async function playSelected() {
    if (state.loading) return;
    const entry = getSelectedEntry();
    const chartMeta = getSelectedChart(entry);
    if (!entry || !chartMeta) return;
    if (!canPlay(entry)) {
      if (entry.source === 'community') {
        const ps = PackIndex.getStatus();
        if (ps.status === 'idle' || ps.status === 'loading') {
          UI.toast('Still checking the public map packs…', 'info', 2200);
          PackIndex.load().then(() => { if (state.screen === 'maps') { renderMapList(); renderMapsLeft(); } });
          return;
        }
        // Not in public packs and no Steam session: open official page as fallback
        window.open(`${QUAVER_SITE}/download/mapset/${entry.id}`, '_blank', 'noopener');
        return;
      }
      return;
    }

    state.loading = true;
    stopPreview();
    jukebox.resumeAfterMaps = false;
    pauseJukebox();
    const audioReady = AudioEngine.ensureRunning();
    audioReady.catch(() => {});
    UI.showLoading('Preparing', `Loading "${entry.title}"…`, { indeterminate: true });
    await nextFrame();

    try {
      await audioReady;
      if (AudioEngine.getState() !== 'running') throw new UserError('Audio playback was blocked by the browser. Click PLAY again or check this tab\'s sound permission.');

      let qp = entry.qp;
      if (!qp) {
        if (entry.source === 'official') qp = await loadOfficialEntry(entry);
        else if (entry.source === 'community') qp = await loadCommunityEntry(entry);
        else throw new UserError('The local mapset is not available.');
      }
      const meta = getSelectedChart(entry) || chartMeta;
      const parsedChart = pickParsedChart(qp, meta);
      if (!parsedChart) throw new UserError('This difficulty could not be found in the mapset.');
      if (!parsedChart.audioEntry) throw new UserError(`The audio file "${parsedChart.audioFile || '?'}" was not found inside the .qp.`);

      // Skin assets (best effort; procedural fallback if download fails)
      let skinPack = null;
      UI.updateLoading(null, `Loading ${SKIN_DEFS[settings.skin] ? SKIN_DEFS[settings.skin].name : 'note'} skin…`);
      try { skinPack = await Skins.ensure(settings.skin); } catch (skinErr) { console.warn('[QuaverWeb] Skin unavailable, using fallback:', skinErr.message); }
      if (skinPack && !skinPack.hasMode(parsedChart.laneCount)) skinPack = null;

      AudioEngine.clearCache();
      UI.updateLoading(null, `Decoding "${parsedChart.audioFile}"…`);
      await nextFrame();
      const audioArrayBuffer = await parsedChart.audioEntry.async('arraybuffer');
      const buffer = await AudioEngine.decodeAudio(audioArrayBuffer, parsedChart.audioKey, parsedChart.audioFile);

      const bgPromise = backgroundForEntry(entry, parsedChart).then(bg => (bg ? bg.img : null)).catch(() => null);
      const run = {
        entry, meta, chart: parsedChart, buffer, bgPromise,
        skinPack, rating: meta.rating,
        settings: snapshotSettings()
      };
      state.currentRun = run;
      state.results = null;
      hideGameOverlays();
      showGameScreen();
      UI.updateLoading(100, 'Ready!');
      await Game.start({
        chart: parsedChart, buffer, bgPromise,
        skinPack: (skinPack && skinPack.hasMode(parsedChart.laneCount)) ? skinPack : null,
        rating: meta.rating, settings: run.settings
      });
      state.loading = false;
      UI.hideLoading();
    } catch (err) {
      console.error('[QuaverWeb] Play failed:', err);
      state.loading = false;
      if (state.screen === 'game') { Game.stop(); state.currentRun = null; hideGameOverlays(); hideGameScreen(); showScreen('maps'); }
      UI.showLoadingError('Could not start the song', err && err.userMessage ? err.userMessage : 'An unexpected error occurred while preparing the audio.');
    }
  }

  // ------------------------------------------------------------
  // Local .qp import (drag & drop)
  // ------------------------------------------------------------

  async function importLocalFile(file) {
    if (!file || state.loading) return null;
    const name = file.name || 'mapset.qp';
    if (!/\.(qp|zip)$/i.test(name)) {
      UI.toast('Unsupported file. Drop a Quaver .qp mapset.', 'error', 4200);
      return null;
    }
    if (file.size > 220 * 1024 * 1024) {
      UI.toast('This file is larger than 220 MB — too large to open in the browser.', 'error', 4500);
      return null;
    }
    state.loading = true;
    stopPreview();
    pauseJukebox();
    if (state.screen === 'game' && Game.getPhase() === 'playing') pauseGame();
    UI.showLoading('Importing mapset', `Reading "${name}"…`, { indeterminate: true });
    await nextFrame();
    let qp;
    try {
      const buffer = await file.arrayBuffer();
      qp = await QpLoader.parse(buffer, name);
    } catch (err) {
      state.loading = false;
      UI.showLoadingError('Could not import the .qp', err && err.userMessage ? err.userMessage : 'The file could not be read.');
      return null;
    }
    const uid = `local:${Date.now().toString(36)}_${++state.localCounter}`;
    const entry = {
      uid, source: 'local', id: 0, title: qp.title, artist: qp.artist, creator: qp.creator,
      bpm: qp.charts[0].bpm || 0, lengthMs: Math.max(...qp.charts.map(c => c.lastTime)), modes: [],
      bannerUrl: '', charts: [], qp: null, loaded: false, file: name, _search: ''
    };
    applyParsedQp(entry, qp, null);
    state.entries.set(uid, entry);
    state.localUids.unshift(uid);
    state.loading = false;
    UI.hideLoading();
    if (state.screen !== 'maps') showScreen('maps');
    if (state.maps.view === 'difficulties') setMapsView('mapsets', { instant: true });
    state.maps.source = 'all'; applyFilterControls();
    state.maps.selectedUid = uid;
    state.maps.chartIndex = defaultChartIndex(entry);
    rebuildMapsList();
    renderMapList({ animate: false });
    renderMapsLeft();
    renderListStatus();
    updateMapsHeaderCount();
    renderDifficultyPane();
    requestLeaderboard();
    if (state.maps.previewPanel) renderPreviewPanel();
    previewForSelection();
    UI.toast(`Added "${entry.title}" (${entry.charts.length} ${entry.charts.length === 1 ? 'difficulty' : 'difficulties'}) to your library.`, 'success', 3200);
    return entry;
  }

  // ------------------------------------------------------------
  // Chartools hand-off: receive a generated .qp via postMessage and
  // import it into the local library (no download needed).
  // ------------------------------------------------------------

  function isChartoolsOrigin(origin) {
    if (origin === 'https://chartools.gustavocluna81.workers.dev') return true;
    if (origin === 'https://chartools.lunai.monster') return true;
    return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '');
  }

  function initChartoolsIntegration() {
    window.addEventListener('message', async event => {
      if (!isChartoolsOrigin(event.origin)) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      const reply = payload => {
        try {
          if (event.source && event.source.postMessage) event.source.postMessage(payload, event.origin);
        } catch (e) { /* opener window gone */ }
      };
      if (data.type === 'chartools:ping') {
        reply({ type: 'chartools:ready', app: 'quaver-web' });
        return;
      }
      if (data.type !== 'chartools:import-qp') return;
      const buffer = data.buffer;
      if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength) {
        reply({ type: 'chartools:import-result', ok: false, error: 'empty_buffer' });
        return;
      }
      const filename = typeof data.filename === 'string' && data.filename.trim() ? data.filename.trim() : 'chartools.qp';
      let entry = null;
      try {
        entry = await importLocalFile(new File([buffer], filename, { type: 'application/octet-stream' }));
      } catch (err) {
        console.warn('[QuaverWeb] Chartools import failed:', err);
        entry = null;
      }
      reply({
        type: 'chartools:import-result',
        ok: Boolean(entry),
        title: entry ? entry.title : '',
        charts: entry ? entry.charts.length : 0,
        error: entry ? '' : 'import_failed'
      });
    });
  }

  // ------------------------------------------------------------
  // Game flow: pause, resume, restart, quit, results
  // ------------------------------------------------------------

  function updatePauseSelection() {
    $$('#pause-buttons .pause-native-btn').forEach((btn, i) => {
      btn.classList.toggle('selected', i === state.pauseSelected);
    });
  }

  function pauseMove(delta) {
    if (Game.getPhase() !== 'paused') return;
    const n = $$('#pause-buttons .pause-native-btn').length || 3;
    state.pauseSelected = (state.pauseSelected + delta + n) % n;
    updatePauseSelection();
  }

  function pauseActivate() {
    if (Game.getPhase() !== 'paused') return;
    if (state.pauseSelected === 0) resumeGame();
    else if (state.pauseSelected === 1) restartRun();
    else quitToMaps();
  }

  function setMobilePauseVisible(visible) {
    const btn = $('#btn-mobile-pause');
    if (btn) btn.style.visibility = visible ? '' : 'hidden';
  }

  function hidePauseOverlay() {
    const overlay = $('#pause-overlay');
    if (!overlay) return;
    overlay.classList.remove('show');
    overlay.inert = true;
    overlay.setAttribute('aria-hidden', 'true');
    setMobilePauseVisible(true);
  }

  function pauseGame() {
    if (!Game.pause()) return;
    state.pauseSelected = 0;
    updatePauseSelection();
    setMobilePauseVisible(false);
    const overlay = $('#pause-overlay');
    if (overlay) {
      overlay.inert = false;
      overlay.removeAttribute('inert');
      overlay.setAttribute('aria-hidden', 'false');
      overlay.classList.add('show');
    }
  }

  async function resumeGame() {
    if (Game.getPhase() !== 'paused') return;
    const ok = await Game.resume();
    if (ok) hidePauseOverlay();
    else UI.toast('Could not resume audio. Try again.', 'error', 3000);
  }

  async function restartRun() {
    const run = state.currentRun;
    if (!run || state.loading) return;
    const btnR = $('#btn-res-retry');
    if (btnR) btnR.disabled = true;
    state.pauseSelected = 0;
    hideGameOverlays();
    const freshSettings = snapshotSettings();
    run.settings = freshSettings;
    try {
      await Game.start({
        chart: run.chart, buffer: run.buffer, bgPromise: run.bgPromise,
        skinPack: (run.skinPack && run.skinPack.hasMode(run.chart.laneCount)) ? run.skinPack : null,
        rating: run.rating, settings: freshSettings
      });
    } catch (err) {
      console.error('[QuaverWeb] Restart failed:', err);
      Game.stop();
      state.currentRun = null;
      hideGameScreen();
      showScreen('maps');
      UI.showLoadingError('Could not restart the song', err && err.userMessage ? err.userMessage : 'An unexpected error occurred.');
    }
  }

  function quitToMaps() {
    hideGameOverlays();
    closeOptions();
    Game.stop();
    state.currentRun = null;
    state.results = null;
    hideGameScreen();
    showScreen('maps');
  }

  function rankFromAccuracy(acc) {
    if (acc >= 100 - 1e-9) return { key: 'x', letter: 'X' };
    if (acc >= 99) return { key: 'ss', letter: 'SS' };
    if (acc >= 95) return { key: 's', letter: 'S' };
    if (acc >= 90) return { key: 'a', letter: 'A' };
    if (acc >= 80) return { key: 'b', letter: 'B' };
    if (acc >= 70) return { key: 'c', letter: 'C' };
    if (acc >= 60) return { key: 'd', letter: 'D' };
    return { key: 'f', letter: 'F' };
  }

  // ------------------------------------------------------------
  // Results screen (native Quaver overview tab, 1:1)
  // ------------------------------------------------------------

  const resultsView = { snapshot: null, graph: 'deviance', raf: 0 };

  const RS_JUDGE_COLORS = {
    marvelous: '#ffffff', perfect: '#FFE76B', great: '#56FE6E', good: '#00D1FF', okay: '#D96BCE', miss: '#F9645D'
  };
  const RS_JUDGE_IMAGES = {
    marvelous: 'judge-marv.png', perfect: 'judge-perf.png', great: 'judge-great.png', good: 'judge-good.png', okay: 'judge-okay.png', miss: 'judge-miss.png'
  };

  function resultsScale() {
    return clamp(Math.min(window.innerWidth / 1920, (window.innerHeight - 56) / 1045), 0.55, 1.15);
  }

  function updateResultsScale() {
    const panel = $('#results-panel');
    const rs = resultsScale();
    if (panel) panel.style.setProperty('--rs', rs.toFixed(4));
    return rs;
  }

  function computeHitStats(snapshot) {
    const vals = [];
    for (const h of (snapshot.hitStats || [])) {
      if (h.dev !== null && h.dev !== undefined && Number.isFinite(Number(h.dev))) vals.push(Number(h.dev));
    }
    if (!vals.length) return { mean: 0, std: 0, count: 0 };
    let sum = 0;
    for (const v of vals) sum += v;
    const mean = sum / vals.length;
    let sq = 0;
    for (const v of vals) sq += (v - mean) * (v - mean);
    return { mean, std: Math.sqrt(sq / vals.length), count: vals.length };
  }

  function formatAccuracyPct(acc) {
    return `${Number.isFinite(acc) ? acc.toFixed(2) : '0.00'}%`;
  }

  function ratioText(stats) {
    const marv = stats.marvelous || 0;
    const perf = stats.perfect || 0;
    if (marv === 0) return '0';
    if (perf === 0) return '∞';
    return `${(marv / perf).toFixed(1)}:1`;
  }

  function resultsHtml(s) {
    const chart = s.chart;
    const entry = state.currentRun ? state.currentRun.entry : null;
    const acc = Number.isFinite(s.accuracy) ? s.accuracy : 0;
    const rank = rankFromAccuracy(acc);
    const total = Math.max(1, s.totalJudgements);
    const banner = entry ? bannerUrlFor(entry) : '';
    const gradeSrc = ASSETS.grades[rank.key] || '';
    const ratingText = s.rating != null ? formatRating(s.rating) : '—';
    const diffColor = ratingColor(s.rating);
    const stats = computeHitStats(s);
    const now = new Date();
    const dateStr = `${now.toLocaleDateString('en-US')} ${now.toLocaleTimeString('en-US')}`;
    const order = ['marvelous', 'perfect', 'great', 'good', 'okay', 'miss'];
    const judgeRows = order.map(k => {
      const count = s.stats[k] || 0;
      const frac = clamp(count / total, 0, 1);
      return `<div class="rs-judge-row" data-judge="${k}" data-count="${count}" data-target="${frac.toFixed(8)}" style="--jc:${RS_JUDGE_COLORS[k]}">
        <span class="rs-judge-flag"></span>
        <span class="rs-judge-bar" style="width:${(frac * 100).toFixed(4)}%;transform:scaleX(0)"></span>
        <img class="rs-judge-icon" src="${ASSETS.judge(k)}" alt="${escapeHtml(JUDGEMENTS[k].label)}" onerror="this.style.visibility='hidden'">
        <span class="rs-judge-pct">(${(frac * 100).toFixed(2)}%)</span>
        <span class="rs-judge-count">${formatNumber(count)}</span>
      </div>`;
    }).join('');

    return `
    <div class="results-header">
      ${banner ? `<div class="results-header-bg" style="background-image:url('${escapeHtml(banner)}')"></div>` : ''}
      <div class="results-header-filter"></div>
      <div class="results-header-content">
        <div class="rs-avatar"><img src="${UI_TEX('unknown-avatar.png')}" alt="" onerror="this.style.visibility='hidden'"></div>
        <div class="rs-head-info">
          <div class="rs-song">${escapeHtml(chart.artist)} - ${escapeHtml(chart.title)}</div>
          <div class="rs-diff" style="color:${diffColor}">[${escapeHtml(chart.diffName)}]${s.rating != null ? ` (${escapeHtml(formatRating(s.rating))})` : ''}</div>
          <div class="rs-mapped">Mapped by: <b>${escapeHtml(chart.creator || (entry && entry.creator) || '—')}</b></div>
        </div>
        <div class="rs-grade">${gradeSrc ? `<img src="${gradeSrc}" alt="${rank.letter}" onerror="this.style.display='none'">` : ''}</div>
        <div class="rs-tabs">
          <span class="rs-tab active">Overview</span>
          <span class="rs-tab disabled">Multiplayer</span>
          <img class="rs-mods" src="${UI_TEX('Mods/None.png')}" alt="No Mods" onerror="this.style.display='none'">
        </div>
      </div>
    </div>

    <div class="results-main" id="results-main">
      <div class="rs-meta-row">
        <div>
          <span>Played by: <b class="cyan">Player</b></span>
          <span class="rs-date">Played on ${escapeHtml(dateStr)}</span>
        </div>
        <div class="rs-meta-right">Judgement Preset: <b class="yellow">Standard</b></div>
      </div>

      <div class="rs-score-panel">
        <div class="rs-metric"><div class="rs-metric-val">${formatNumber(s.maxCombo)}x</div><div class="rs-metric-label">Max Combo</div></div>
        <div class="rs-metric"><div class="rs-metric-val">${formatAccuracyPct(acc)}</div><div class="rs-metric-label">Accuracy</div></div>
        <div class="rs-metric"><div class="rs-metric-val yellow">${escapeHtml(ratingText)}</div><div class="rs-metric-label">Performance Rating</div></div>
        <div class="rs-metric"><div class="rs-metric-val">${formatAccuracyPct(acc)}</div><div class="rs-metric-label">Ranked Accuracy</div></div>
        <div class="rs-metric"><div class="rs-metric-val">${escapeHtml(ratioText(s.stats))}</div><div class="rs-metric-label">Ratio</div></div>
      </div>

      <div class="rs-graph-panel">
        <div class="rs-left" id="rs-judge-graph">${judgeRows}</div>
        <div class="rs-right">
          <div class="rs-right-head">
            <div class="rs-graph-stats">
              <span>Mine Miss: <b class="red">0</b></span>
              <span>Mean: <b class="cyan">${stats.mean.toFixed(2)} ms</b></span>
              <span>Std. Dev: <b class="cyan">${stats.std.toFixed(2)} ms</b></span>
            </div>
            <label class="rs-graph-select">Graph:
              <select id="rs-graph-select" aria-label="Result graph">
                <option value="deviance">Deviance</option>
                <option value="accuracy">Accuracy</option>
                <option value="health">Health</option>
                <option value="rating">Rating</option>
              </select>
            </label>
          </div>
          <div class="rs-graph-wrap"><canvas id="rs-graph-canvas"></canvas></div>
        </div>
      </div>
    </div>

    <footer class="rs-footer">
      <div class="rs-footer-left">
        <button type="button" class="action-btn" id="btn-res-select">${iconTag(ICONS.back)} BACK</button>
        <button type="button" class="action-btn" id="btn-res-options">${iconTag(ICONS.options)} OPTIONS</button>
      </div>
      <div class="rs-footer-right">
        <button type="button" class="action-btn play-retry" id="btn-res-retry">${iconTag(ICONS.play)} RETRY MAP</button>
      </div>
    </footer>`;
  }

  function rsColorForAccuracy(acc) {
    const key = rankFromAccuracy(acc).key;
    if (key === 'x') return '#FBFFB6';
    if (key === 'ss') return '#FFF189';
    if (key === 's') return '#FFE76B';
    if (key === 'a') return '#56FE6E';
    if (key === 'b') return '#00D1FF';
    if (key === 'c' || key === 'd') return '#D96BCE';
    return '#F9645D';
  }

  function rsColorForHealth(hp) {
    if (hp >= 60) return '#FBFFB6';
    if (hp >= 40) return '#FFE76B';
    if (hp >= 1) return '#FF9C6B';
    return '#F9645D';
  }

  function drawResultsGraph() {
    const s = resultsView.snapshot;
    const canvas = $('#rs-graph-canvas');
    if (!s || !canvas) return;
    const wrap = canvas.parentElement;
    const W = Math.max(120, wrap.clientWidth);
    const H = Math.max(80, wrap.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const fontPx = clamp(H * 0.045, 10, 19);
    ctx.font = `600 ${fontPx}px InterQ, Inter, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.lineCap = 'butt';

    const graph = resultsView.graph || 'deviance';

    if (graph === 'deviance') {
      const stats = s.hitStats || [];
      const leftPad = clamp(W * 0.065, 34, 54) + 16;
      const rightPad = 8, topPad = 8, bottomPad = 8;
      const plotX = leftPad, plotW = Math.max(10, W - leftPad - rightPad);
      const plotTop = topPad, plotH = Math.max(10, H - topPad - bottomPad);
      const midY = plotTop + plotH / 2;
      const half = plotH / 2;
      const largest = 127;
      const scaleY = (dev) => midY + (clamp(dev, -largest, largest) / largest) * half;
      const startT = 0;
      const endT = Math.max(1, Number(s.songLengthMs) || Number(s.chart && s.chart.lastTime) || ((stats[stats.length - 1] || {}).t || 1));
      const scaleX = (t) => plotX + clamp(Number(t) / endT, 0, 1) * plotW;

      // Judgement window boundary lines
      const windows = [
        ['marvelous', 18], ['perfect', 43], ['great', 76], ['good', 106], ['okay', 127]
      ];
      ctx.save();
      ctx.lineWidth = Math.max(1, Math.round(fontPx * 0.12));
      for (const [j, w] of windows) {
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = RS_JUDGE_COLORS[j];
        for (const sign of [-1, 1]) {
          const y = Math.round(midY + sign * (w / largest) * half) + 0.5;
          ctx.beginPath(); ctx.moveTo(plotX, y); ctx.lineTo(plotX + plotW, y); ctx.stroke();
        }
      }
      // 0 ms line
      ctx.globalAlpha = 0.18;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(plotX, Math.round(midY) + 0.5); ctx.lineTo(plotX + plotW, Math.round(midY) + 0.5); ctx.stroke();
      // Axis labels (early/late windows)
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#808080';
      ctx.textAlign = 'right';
      for (const sign of [-1, 1]) {
        for (const w of [76, 127]) {
          const y = midY + sign * (w / largest) * half;
          ctx.fillText(String(w), leftPad - 8, y);
        }
      }
      ctx.fillText('0', leftPad - 8, midY);

      // Miss vertical lines
      for (const h of stats) {
        if (h.j !== 'miss') continue;
        const x = Math.round(scaleX(h.t)) + 0.5;
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = RS_JUDGE_COLORS.miss;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, plotTop); ctx.lineTo(x, plotTop + plotH); ctx.stroke();
      }
      // Dots
      ctx.globalAlpha = 1;
      const dotR = Math.max(1.2, fontPx * 0.11);
      for (const h of stats) {
        const color = RS_JUDGE_COLORS[h.j] || '#ffffff';
        const x = scaleX(h.t);
        const meaningful = h.j !== 'miss' && h.dev !== null && h.dev !== undefined && Math.abs(Number(h.dev)) <= largest;
        let y = midY;
        let r = dotR;
        if (meaningful) y = scaleY(Number(h.dev));
        else if (h.j === 'miss') r = dotR * 1.7;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      return;
    }

    const history = s.history || [];
    if (!history.length || (graph === 'rating' && (s.rating == null || !Number.isFinite(Number(s.rating))))) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${fontPx * 1.15}px InterQ, Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('Statistics Not Available', W / 2, H / 2);
      return;
    }

    const leftPad = clamp(W * 0.11, 60, 94);
    const rightPad = 6, topPad = 6, bottomPad = 8;
    const plotX = leftPad, plotW = Math.max(10, W - leftPad - rightPad);
    const plotTop = topPad, plotH = Math.max(10, H - topPad - bottomPad);
    const startT = history[0].t;
    const lastT = history[history.length - 1].t;
    const endT = Math.max(startT + 1, Number(s.songLengthMs) || Number(s.chart && s.chart.lastTime) || lastT, lastT);

    let points = [];
    let lo = 0, hi = 100;
    let isRating = false;

    if (graph === 'health') {
      points = history.map(h => ({ t: h.t, v: clamp(h.health, 0, 100), c: rsColorForHealth(clamp(h.health, 0, 100)) }));
      lo = 0; hi = 100;
    } else if (graph === 'accuracy') {
      let minAcc = 100;
      for (let i = 0; i < history.length; i++) {
        const v = clamp(history[i].acc, 0, 100);
        if (i > 20) minAcc = Math.min(minAcc, v);
      }
      let step = 10;
      let startVal = 0, count = 0;
      for (const candidate of [0.10, 0.25, 0.5, 1, 2, 5, 10]) {
        step = candidate;
        startVal = minAcc - step - (minAcc % step);
        count = Math.round((100 - startVal) / step);
        if (count <= 10) break;
      }
      lo = startVal; hi = 100;
      points = history.map(h => ({ t: h.t, v: clamp(h.acc, 0, 100), c: rsColorForAccuracy(h.acc), acc: h.acc }));
    } else {
      isRating = true;
      const base = Number(s.rating);
      const maxRating = base * Math.pow(100 / 98, 6);
      let minRating = maxRating;
      const values = history.map((h, i) => {
        const v = base * Math.pow(Math.max(0, h.acc) / 98, 6);
        if (i > 20) minRating = Math.min(minRating, v);
        return { t: h.t, v, acc: h.acc };
      });
      let step = 10;
      let startVal = 0, count = 0;
      for (const candidate of [0.10, 0.25, 0.5, 1, 2, 5, 10]) {
        step = candidate;
        startVal = minRating - step - (minRating % step);
        count = Math.ceil((maxRating - startVal) / step);
        if (count <= 10) break;
      }
      lo = startVal; hi = Math.max(maxRating, startVal + 1e-6);
      points = values.map(p => ({ t: p.t, v: p.v, c: rsColorForAccuracy(p.acc), acc: p.acc }));
    }

    // Grid lines + labels
    ctx.save();
    ctx.fillStyle = '#808080';
    ctx.strokeStyle = '#808080';
    ctx.textAlign = 'right';
    const thick = Math.max(1, Math.round(plotH / 140));
    if (graph === 'health') {
      for (let i = 0; i <= 10; i++) {
        const val = 100 - i * 10;
        const y = plotTop + (i / 10) * plotH;
        const sub = val % 25 !== 0;
        ctx.globalAlpha = sub ? 0.5 / 3 : 0.5;
        ctx.fillRect(plotX, y, plotW, sub ? Math.max(1, thick - 1) : thick);
        ctx.globalAlpha = sub ? 0.5 : 1;
        ctx.fillText(`${val}%`, plotX - 8, y);
      }
    } else {
      // top line
      ctx.globalAlpha = 0.5;
      ctx.fillRect(plotX, plotTop, plotW, thick);
      ctx.globalAlpha = 1;
      ctx.fillText(isRating ? hi.toFixed(2) : '100.00%', plotX - 8, plotTop);
      // remaining lines from top to bottom
      let step = 1, count = 1;
      if (graph === 'accuracy') {
        // recompute grid settings identically to above
        let minAcc = 100;
        for (let i = 0; i < history.length; i++) { const v = clamp(history[i].acc, 0, 100); if (i > 20) minAcc = Math.min(minAcc, v); }
        for (const candidate of [0.10, 0.25, 0.5, 1, 2, 5, 10]) {
          step = candidate; const startVal = minAcc - step - (minAcc % step); count = Math.round((100 - startVal) / step);
          if (count <= 10) break;
        }
        for (let i = 1; i <= count; i++) {
          const val = Math.round((100 - i * step) * 100) / 100;
          const y = plotTop + (i / count) * plotH;
          const sub = (step < 0.25 && val % 0.5 > 0) || (step >= 0.25 && step < 1 && val % 1 > 0) || (step >= 1 && step < 5 && val % 5 > 0) || (step >= 5 && step < 10 && val % 10 > 0) || (step >= 10 && step < 50 && val % 50 > 0);
          ctx.globalAlpha = sub ? 0.5 / 3 : 0.5;
          ctx.fillRect(plotX, y, plotW, sub ? Math.max(1, thick - 1) : thick);
          ctx.globalAlpha = sub ? 0.5 : 1;
          ctx.fillText(`${val.toFixed(2)}%`, plotX - 8, y);
        }
      } else {
        const base = Number(s.rating);
        const maxRating = base * Math.pow(100 / 98, 6);
        let minRating = maxRating;
        for (let i = 0; i < history.length; i++) { const v = base * Math.pow(Math.max(0, history[i].acc) / 98, 6); if (i > 20) minRating = Math.min(minRating, v); }
        let startVal = 0;
        for (const candidate of [0.10, 0.25, 0.5, 1, 2, 5, 10]) {
          step = candidate; startVal = minRating - step - (minRating % step); count = Math.ceil((maxRating - startVal) / step);
          if (count <= 10) break;
        }
        for (let i = 1; i <= count; i++) {
          const val = Math.round((startVal + (count - i) * step) * 100) / 100;
          const relY = 1 - (val - startVal) / (maxRating - startVal);
          const y = plotTop + clamp(relY, 0, 1) * plotH;
          const sub = (step < 0.25 && val % 0.5 > 0) || (step >= 0.25 && step < 1 && val % 1 > 0) || (step >= 1 && step < 5 && val % 5 > 0) || (step >= 5 && step < 10 && val % 10 > 0) || (step >= 10 && step < 50 && val % 50 > 0);
          ctx.globalAlpha = sub ? 0.5 / 3 : 0.5;
          ctx.fillRect(plotX, y, plotW, sub ? Math.max(1, thick - 1) : thick);
          ctx.globalAlpha = sub ? 0.5 : 1;
          ctx.fillText((Math.round(val * 100) / 100).toFixed(2), plotX - 8, y);
        }
      }
    }
    ctx.restore();

    // Filled area bars (one bar per judgement, width up to the next judgement)
    ctx.save();
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const nextT = i === points.length - 1 ? p.t : points[i + 1].t;
      const x0 = plotX + clamp((p.t - startT) / (endT - startT), 0, 1) * plotW;
      const x1 = plotX + clamp((nextT - startT) / (endT - startT), 0, 1) * plotW;
      const w = Math.max(1, x1 - x0);
      const yNorm = clamp((p.v - lo) / (hi - lo), 0, 1);
      const h = Math.max(1, yNorm * plotH);
      ctx.fillStyle = p.c;
      ctx.fillRect(x0, plotTop + plotH - h, w, h);
    }
    ctx.restore();
  }

  function animateResultsBars() {
    const panel = $('#results-panel');
    if (!panel) return;
    const rows = $$('.rs-judge-row', panel);
    if (resultsView.raf) cancelAnimationFrame(resultsView.raf);
    const t0 = performance.now();
    const dur = 1000;
    const ease = t => 1 - Math.pow(1 - t, 5); // OutQuint
    const apply = (e) => {
      for (const row of rows) {
        const full = Number(row.dataset.count || 0);
        const bar = row.querySelector('.rs-judge-bar');
        if (bar) bar.style.transform = `scaleX(${e.toFixed(4)})`;
        const cnt = row.querySelector('.rs-judge-count');
        if (cnt) cnt.textContent = formatNumber(Math.round(full * e));
      }
    };
    const step = (now) => {
      const p = clamp((now - t0) / dur, 0, 1);
      apply(ease(p));
      if (p < 1) resultsView.raf = requestAnimationFrame(step);
      else { apply(1); resultsView.raf = 0; }
    };
    apply(0);
    resultsView.raf = requestAnimationFrame(step);
  }

  function setupResults(s) {
    resultsView.snapshot = s;
    resultsView.graph = 'deviance';
    updateResultsScale();
    const select = $('#rs-graph-select');
    if (select) {
      select.value = 'deviance';
      select.addEventListener('change', () => { resultsView.graph = select.value; drawResultsGraph(); });
    }
    const retry = $('#btn-res-retry');
    const sel = $('#btn-res-select');
    const optionsBtn = $('#btn-res-options');
    if (retry) retry.addEventListener('click', restartRun);
    if (sel) sel.addEventListener('click', quitToMaps);
    if (optionsBtn) optionsBtn.addEventListener('click', openOptions);
    animateResultsBars();
    requestAnimationFrame(() => drawResultsGraph());
  }

  function showResults(s) {
    state.results = s;
    const panel = $('#results-panel');
    if (!panel) return;
    if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
    panel.innerHTML = resultsHtml(s);
    const overlay = $('#results-overlay');
    overlay.classList.add('show');
    document.body.classList.add('results-open');
    tickClock();
    setMobilePauseVisible(false);
    setupResults(s);
  }

  // ------------------------------------------------------------
  // Options dialog + key rebinding
  // ------------------------------------------------------------

  function syncOptionsUI() {
    $$('input[type="range"][data-setting]').forEach(input => {
      const key = input.dataset.setting;
      input.value = settings[key];
    });
    const speedOut = $('#opt-speed-value');
    if (speedOut) speedOut.textContent = String(settings.speed);
    const offOut = $('#opt-offset-value');
    if (offOut) offOut.textContent = `${settings.offsetMs > 0 ? '+' : ''}${settings.offsetMs} ms`;
    const volOut = $('#opt-volume-value');
    if (volOut) volOut.textContent = `${settings.volume}%`;
    $$('input[type="checkbox"][data-toggle]').forEach(input => {
      const key = input.dataset.toggle;
      input.checked = Boolean(settings[key]);
      const out = document.getElementById(`${input.id}-value`);
      if (out) out.textContent = input.checked ? 'ON' : 'OFF';
    });
  }

  function onRangeInput(event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== 'range' || !input.dataset.setting) return;
    const key = input.dataset.setting;
    const value = Number(input.value);
    if (!Number.isFinite(value)) return;
    if (key === 'speed') settings.speed = clamp(Math.round(value), SPEED_MIN, SPEED_MAX);
    else if (key === 'offsetMs') settings.offsetMs = clamp(Math.round(value / 5) * 5, -150, 150);
    else if (key === 'volume') {
      settings.volume = clamp(Math.round(value), 0, 100);
      AudioEngine.setVolume(settings.volume);
      try { previewAudio.volume = previewVolume(); } catch (e) { /* ok */ }
      try { jukeboxAudio.volume = clamp(settings.volume / 100, 0, 1); } catch (e) { /* ok */ }
      const jbv = $('#jb-volume'); if (jbv) jbv.value = String(settings.volume);
    }
    saveSettings();
    syncOptionsUI();
    if (state.currentRun && key === 'volume') AudioEngine.setVolume(settings.volume);
  }

  function onToggleChange(event) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== 'checkbox' || !input.dataset.toggle) return;
    const key = input.dataset.toggle;
    if (key === 'smoothTiming') settings.smoothTiming = Boolean(input.checked);
    else if (key === 'showFps') settings.showFps = Boolean(input.checked);
    else return;
    saveSettings();
    syncOptionsUI();
  }

  function renderOptionKeys() {
    const hint = $('#opt-keys-hint');
    let listeningText = '';
    for (const mode of ['Keys4', 'Keys7']) {
      const laneCount = mode === 'Keys4' ? 4 : 7;
      const box = document.getElementById(mode === 'Keys4' ? 'opt-keys-4k' : 'opt-keys-7k');
      if (!box) continue;
      box.innerHTML = settings.bindings[mode].map((code, lane) => {
        const listening = state.keybindCapture && state.keybindCapture.mode === mode && state.keybindCapture.lane === lane;
        if (listening) listeningText = `Press a new key for ${modeLabel(laneCount)} lane ${lane + 1}… (ESC cancels)`;
        return `<button type="button" class="key-bind-native${listening ? ' listening' : ''}" data-mode="${mode}" data-lane="${lane}" title="${modeLabel(laneCount)} lane ${lane + 1}">${escapeHtml(listening ? '…' : keyLabel(code))}</button>`;
      }).join('');
    }
    if (hint) {
      hint.textContent = listeningText || 'Click a key to rebind it. Press ESC to cancel. Default 4K: A S K L · 7K: S D F SPACE J K L.';
      hint.style.color = listeningText ? '#22c8e0' : '';
    }
  }

  function openOptions() {
    if (state.loginOpen) closeLoginDialog();
    state.optionsOpen = true;
    state.optionsIndex = 0;
    state.keybindCapture = null;
    syncOptionsUI();
    renderOptionKeys();
    setOptionsSelection(0);
    const overlay = $('#options-overlay');
    if (overlay) overlay.classList.add('show');
  }

  function closeOptions() {
    if (!state.optionsOpen) return;
    state.optionsOpen = false;
    state.keybindCapture = null;
    const overlay = $('#options-overlay');
    if (overlay) overlay.classList.remove('show');
  }

  function onCaptureKeyDown(event) {
    if (!state.keybindCapture) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const { mode, lane } = state.keybindCapture;
    if (event.code === 'Escape' || event.code === 'Tab') {
      state.keybindCapture = null;
      renderOptionKeys();
      return;
    }
    const arr = settings.bindings[mode].slice();
    const dup = arr.findIndex((code, i) => i !== lane && code === event.code);
    if (dup !== -1) {
      UI.toast(`"${keyLabel(event.code)}" is already bound to lane ${dup + 1}.`, 'error', 2600);
      return;
    }
    arr[lane] = event.code;
    settings.bindings[mode] = arr;
    state.keybindCapture = null;
    saveSettings();
    renderOptionKeys();
    UI.toast(`${modeLabel(mode === 'Keys4' ? 4 : 7)} lane ${lane + 1} is now ${keyLabel(event.code)}.`, 'success', 2200);
  }

  // ------------------------------------------------------------
  // SKINS screen
  // ------------------------------------------------------------

  function selectedSkinId() { return state.skins.selectedId; }

  function onEnterSkins() {
    if (!SKIN_DEFS[state.skins.selectedId]) state.skins.selectedId = settings.skin || 'bar';
    renderSkinsList();
    renderSkinPreviewPanel();
    // Try to ensure current-applied skin assets are available for preview (if already cached, this is instant)
    tryDrawSelectedPreview();
  }

  function previewModeForSkin(def) {
    const modes = def && def.modes ? def.modes : [4, 7];
    return modes.includes(state.skins.previewMode) ? state.skins.previewMode : modes[0];
  }

  function tryDrawSelectedPreview() {
    const id = selectedSkinId();
    const def = SKIN_DEFS[id] || SKIN_DEFS.bar;
    const canvas = $('#skin-preview-canvas');
    if (canvas) Skins.drawPreview(canvas, id, previewModeForSkin(def));
  }

  function skinRowHtml(def, applied) {
    const selected = state.skins.selectedId === def.id;
    const available = Skins.isAvailable(def.id);
    const isApplied = applied === def.id;
    const downloading = state.skins.downloading === def.id;
    const stateClass = isApplied ? 'applied' : available ? 'downloaded' : '';
    const stateLabel = downloading ? 'DOWNLOADING' : isApplied ? 'APPLIED' : available ? 'DOWNLOADED' : 'NOT DOWNLOADED';
    return `<button type="button" class="skin-row${selected ? ' selected' : ''}" data-skin-id="${def.id}">
      <canvas width="240" height="144" data-skin-thumb="${def.id}"></canvas>
      <span class="skin-row-info"><b>${escapeHtml(def.name)}</b><span>${escapeHtml(def.tagline)} · by ${escapeHtml(def.author)}</span></span>
      <span class="skin-state ${stateClass}">${stateLabel}</span>
    </button>`;
  }

  function renderSkinsList() {
    const box = $('#skins-list');
    if (!box) return;
    const applied = settings.skin;
    const official = Skins.officialIds.map(id => SKIN_DEFS[id]).filter(Boolean);
    const community = Skins.communityIds.map(id => SKIN_DEFS[id]).filter(Boolean);
    box.innerHTML = '<div class="skin-group-title">Official note skins</div>'
      + official.map(def => skinRowHtml(def, applied)).join('')
      + '<div class="skin-group-title community">Community skins · Steam Workshop / GitHub</div>'
      + community.map(def => skinRowHtml(def, applied)).join('');
    // draw thumbnails
    $$('#skins-list canvas[data-skin-thumb]').forEach(c => {
      const id = c.dataset.skinThumb;
      drawSkinThumb(c, id);
    });
  }

  function drawSkinThumb(canvas, id) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#161616'; ctx.fillRect(0, 0, W, H);
    const pack = Skins.getPack(id);
    const laneCount = 4;
    const laneW = 32;
    const x0 = (W - laneW * laneCount) / 2;
    ctx.fillStyle = 'rgba(255,255,255,.04)'; ctx.fillRect(x0, 0, laneW * laneCount, H);
    const colors = id === 'bar' ? LANE_COLORS[4] : id === 'arrow' ? ARROW_STYLE[4].colors : id === 'circle' ? Skins.circleColors[4] : ['#22d3ee', '#22d3ee', '#22d3ee', '#22d3ee'];
    for (let i = 0; i < laneCount; i++) {
      const cx = x0 + i * laneW + laneW / 2;
      const y = 48 + (i % 2) * 34;
      const color = colors[i];
      ctx.fillStyle = color;
      if (id === 'circle') {
        ctx.beginPath(); ctx.arc(cx, y, laneW * 0.34, 0, Math.PI * 2); ctx.fill();
      } else if (id === 'arrow') {
        const rot = ARROW_STYLE[4].rotations[i] * Math.PI / 180;
        ctx.save(); ctx.translate(cx, y); ctx.rotate(rot);
        const s = laneW * 0.8;
        ctx.beginPath(); ctx.moveTo(0, s * 0.42); ctx.lineTo(-s * 0.42, 0); ctx.lineTo(-s * 0.18, 0); ctx.lineTo(-s * 0.18, -s * 0.4); ctx.lineTo(s * 0.18, -s * 0.4); ctx.lineTo(s * 0.18, 0); ctx.lineTo(s * 0.42, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
      } else {
        const w = laneW * 0.82, h = w / 2.56;
        ctx.fillRect(cx - w / 2, y - h / 2, w, h);
      }
    }
    // receptors
    for (let i = 0; i < laneCount; i++) {
      const cx = x0 + i * laneW + laneW / 2;
      const pressed = i === 1;
      ctx.strokeStyle = pressed ? colors[i] : '#e8e8e8';
      ctx.lineWidth = 2;
      if (pack && pack.hasMode(4)) {
        const img = pack.receptor(4, i, pressed);
        if (img) {
          if (id === 'bar') { const w = laneW * 1.15; ctx.drawImage(img, cx - w / 2, 106 - w * 0.54, w, w * 1.08); }
          else { const s = laneW * (id === 'arrow' ? 0.86 : 0.72); ctx.drawImage(img, cx - s / 2, 106 - s / 2, s, s); }
          continue;
        }
      }
      ctx.strokeRect(cx - laneW * 0.3, 106 - laneW * 0.3, laneW * 0.6, laneW * 0.6);
    }
  }

  function renderSkinPreviewPanel() {
    const def = SKIN_DEFS[selectedSkinId()] || SKIN_DEFS.bar;
    const pMode = previewModeForSkin(def);
    const title = $('#skin-preview-title'); if (title) title.textContent = `${def.name.toUpperCase()} — PREVIEW`;
    const sub = $('#skin-preview-sub'); if (sub) sub.textContent = `${modeLabel(pMode)} NOTES & RECEPTORS · ${def.group === 'community' ? 'COMMUNITY' : 'OFFICIAL'}`;
    const desc = $('#skin-preview-desc'); if (desc) desc.textContent = def.description;
    const shot = $('#skin-preview-shot');
    if (shot) {
      if (def.previewUrl) {
        shot.classList.remove('hidden');
        if (shot.getAttribute('src') !== def.previewUrl) shot.src = def.previewUrl;
        shot.onerror = () => shot.classList.add('hidden');
      } else {
        shot.classList.add('hidden');
        shot.removeAttribute('src');
      }
    }
    const meta = $('#skin-preview-meta');
    if (meta) {
      const count = Skins.getAssets(def.id).length;
      const links = [];
      if (def.sourceUrl) links.push(`<a href="${escapeHtml(def.sourceUrl)}" target="_blank" rel="noopener noreferrer">source ↗</a>`);
      if (def.workshopUrl) links.push(`<a href="${escapeHtml(def.workshopUrl)}" target="_blank" rel="noopener noreferrer">Steam Workshop ↗</a>`);
      meta.innerHTML = `<span>Author <b>${escapeHtml(def.author)}</b></span><span>Source <b>${escapeHtml(def.source)}</b></span><span>Files <b>${count}</b></span>${def.license ? `<span>License <b>${escapeHtml(def.license)}</b></span>` : ''}<span>Status <b id="skin-meta-status">${Skins.isAvailable(def.id) ? 'Downloaded' : 'Not downloaded'}</b></span>${links.length ? `<span>${links.join(' · ')}</span>` : ''}`;
    }
    const dl = $('#btn-skin-download');
    const apply = $('#btn-skin-apply');
    const avail = Skins.isAvailable(def.id);
    if (dl) {
      dl.disabled = avail || Boolean(state.skins.downloading);
      dl.textContent = state.skins.downloading === def.id ? 'DOWNLOADING…' : avail ? 'DOWNLOADED' : 'DOWNLOAD SKIN';
    }
    if (apply) {
      const applied = settings.skin === def.id;
      apply.disabled = applied || Boolean(state.skins.downloading);
      apply.textContent = applied ? 'APPLIED' : 'APPLY SKIN';
    }
    const progress = $('#skin-progress');
    if (progress) progress.classList.toggle('hidden', state.skins.downloading !== def.id);
    tryDrawSelectedPreview();
  }

  async function downloadSelectedSkin() {
    const id = selectedSkinId();
    if (state.skins.downloading) return;
    state.skins.downloading = id;
    renderSkinsList();
    renderSkinPreviewPanel();
    const bar = $('#skin-progress-bar');
    const label = $('#skin-progress-label');
    try {
      await Skins.ensure(id, (done, total) => {
        const pct = total ? Math.round((done / total) * 100) : 0;
        if (bar) bar.style.width = `${pct}%`;
        if (label) label.textContent = `Downloading ${SKIN_DEFS[id].name} skin… ${done}/${total} files`;
      });
      state.skins.downloading = null;
      UI.toast(`${SKIN_DEFS[id].name} skin downloaded (${Skins.getAssets(id).length} files).`, 'success', 2600);
    } catch (err) {
      state.skins.downloading = null;
      UI.toast(err && err.userMessage ? err.userMessage : 'Could not download the skin. Check your connection and try again.', 'error', 4200);
    }
    renderSkinsList();
    renderSkinPreviewPanel();
  }

  async function applySelectedSkin() {
    const id = selectedSkinId();
    if (state.skins.downloading) return;
    if (!Skins.isAvailable(id)) {
      await downloadSelectedSkin();
      if (!Skins.isAvailable(id)) return;
    }
    try { await Skins.ensure(id); } catch (e) {
      UI.toast(e && e.userMessage ? e.userMessage : 'Could not load the skin assets.', 'error', 3600);
      return;
    }
    settings.skin = id;
    saveSettings();
    renderSkinsList();
    renderSkinPreviewPanel();
    UI.toast(`${SKIN_DEFS[id].name} skin applied. It will be used in your next play.`, 'success', 3000);
  }

  // ------------------------------------------------------------
  // Jukebox
  // ------------------------------------------------------------

  function formatClock(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function persistJukebox() {
    try {
      localStorage.setItem(JB_STORE_KEY, JSON.stringify({
        lastId: jukebox.current ? jukebox.current.id : jukebox.savedId,
        lastTrack: jukebox.current || jukebox.savedTrack,
        shuffle: jukebox.shuffle
      }));
    } catch (e) { /* ignore */ }
  }

  function jukeboxTrackFromEntry(entry) {
    if (!entry || !entry.id) return null;
    const id = Number(entry.id);
    return {
      id,
      uid: entry.uid || `community:${id}`,
      title: String(entry.title || 'Untitled'),
      artist: String(entry.artist || 'Unknown artist'),
      creator: String(entry.creator || 'Unknown mapper'),
      bannerUrl: entry.bannerUrl || `https://cdn.quavergame.com/mapsets/${id}.jpg`,
      lengthMs: Number(entry.lengthMs) || 0,
      source: entry.source || 'community'
    };
  }

  function ensureJukeboxTracks() {
    if (jukebox.loaded) return;
    jukebox.loaded = true;
    const seen = new Set();
    const list = [];
    const addTrack = (t) => {
      if (!t || !t.id || seen.has(t.id)) return;
      seen.add(t.id);
      list.push(t);
    };
    state.officialUids.forEach(uid => addTrack(jukeboxTrackFromEntry(state.entries.get(uid))));
    // Put the last played track back in the queue even if it came from the community fetch,
    // so reopening the jukebox resumes it immediately.
    if (jukebox.savedTrack) addTrack(jukeboxTrackFromEntry(jukebox.savedTrack));
    jukebox.tracks = list;
  }

  async function fetchJukeboxCommunity() {
    if (jukebox.communityRequested) return;
    jukebox.communityRequested = true;
    const token = ++jukebox.token;
    try {
      const params = new URLSearchParams({ ranked_status: '2', sort_by: 'play_count', sort_order: 'desc', page: '0', limit: '50' });
      const res = await fetch(`${COMMUNITY_API}?${params.toString()}`, { headers: { Accept: 'application/json' } });
      if (!res.ok) return;
      const data = await res.json();
      if (token !== jukebox.token) return;
      const seen = new Set(jukebox.tracks.map(t => t.id));
      let added = 0;
      for (const ms of (data.mapsets || [])) {
        if (!ms || ms.id == null) continue;
        const t = jukeboxTrackFromEntry(makeCommunityEntry(ms));
        if (!t || seen.has(t.id)) continue;
        seen.add(t.id);
        jukebox.tracks.push(t);
        added++;
      }
      if (added) {
        if (jukebox.current) jukebox.index = Math.max(0, jukebox.tracks.findIndex(t => t.id === jukebox.current.id));
        renderJukeboxQueue();
      }
    } catch (e) {
      jukebox.communityRequested = false;
      /* offline: official tracks remain available */
    }
  }

  function renderJukeboxNow() {
    const t = jukebox.current;
    const bg = $('#jb-bg'), cover = $('#jb-cover');
    const title = $('#jb-title'), artist = $('#jb-artist'), sub = $('#jb-sub');
    const vol = $('#jb-volume');
    if (vol) vol.value = String(settings.volume);
    if (!t) {
      if (bg) bg.style.backgroundImage = 'none';
      if (cover) { cover.style.backgroundImage = 'none'; cover.textContent = 'Q'; }
      if (title) title.textContent = 'Nothing playing';
      if (artist) artist.textContent = '—';
      if (sub) sub.textContent = 'Pick a song from the queue to start listening.';
      updateJukeboxButtons();
      return;
    }
    const banner = t.bannerUrl || '';
    if (bg) bg.style.backgroundImage = banner ? `url("${banner}")` : 'none';
    if (cover) {
      cover.style.backgroundImage = banner ? `url("${banner}")` : 'none';
      cover.textContent = banner ? '' : initials(t.title);
    }
    if (title) title.textContent = t.title;
    if (artist) artist.textContent = t.artist;
    if (sub) {
      const src = t.source === 'official' ? 'Official Quaver mapset' : 'Community mapset';
      sub.textContent = `Mapped by ${t.creator || '—'} · ${formatDuration(t.lengthMs || 0)} · ${src} · preview clip`;
    }
    renderMiniplayer();
  }

  function updateJukeboxButtons() {
    const playing = Boolean(jukebox.current && !jukeboxAudio.paused && !jukeboxAudio.ended);
    for (const id of ['jb-icon-toggle', 'mp-icon-toggle']) {
      const img = document.getElementById(id);
      if (img) img.src = faUrl(playing ? ICONS.pause : ICONS.play);
    }
    const toggleBtn = $('#jb-toggle');
    if (toggleBtn) {
      toggleBtn.title = playing ? 'Pause' : 'Play';
      toggleBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    const shuffleBtn = $('#jb-shuffle');
    if (shuffleBtn) shuffleBtn.classList.toggle('active', jukebox.shuffle);
    const mini = $('#miniplayer');
    if (mini) mini.classList.toggle('playing', playing);
  }

  function renderMiniplayer() {
    const t = jukebox.current;
    const title = $('#mp-title'), artist = $('#mp-artist'), cover = $('#mp-cover');
    if (title) title.textContent = t ? t.title : 'Jukebox';
    if (artist) artist.textContent = t ? t.artist : 'Nothing playing';
    if (cover) {
      if (t && t.bannerUrl) {
        if (cover.getAttribute('src') !== t.bannerUrl) {
          cover.onload = () => { cover.style.display = 'block'; };
          cover.onerror = () => { cover.style.display = 'none'; };
          cover.src = t.bannerUrl;
        }
        if (cover.complete && cover.naturalWidth) cover.style.display = 'block';
      } else {
        cover.style.display = 'none';
        cover.removeAttribute('src');
      }
    }
    updateJukeboxButtons();
    updateJukeboxProgress();
  }

  let jukeboxProgressRaf = 0;
  function updateJukeboxProgress() {
    const cur = $('#jb-cur'), dur = $('#jb-dur'), prog = $('#jb-progress');
    const d = jukeboxAudio.duration;
    const t = jukeboxAudio.currentTime || 0;
    const hasDur = Number.isFinite(d) && d > 0;
    const pct = hasDur ? clamp(t / d, 0, 1) * 100 : 0;
    for (const id of ['jb-progress-fill', 'mp-progress-fill']) {
      const fill = document.getElementById(id);
      if (fill) fill.style.width = `${pct.toFixed(2)}%`;
    }
    const curText = formatClock(t);
    if (cur && cur.textContent !== curText) cur.textContent = curText;
    const durText = hasDur ? formatClock(d) : '0:00';
    if (dur && dur.textContent !== durText) dur.textContent = durText;
    if (prog) {
      const v = String(Math.round(pct));
      if (prog.getAttribute('aria-valuenow') !== v) prog.setAttribute('aria-valuenow', v);
    }
  }

  // Drive the progress bars from rAF while playing instead of the coarse (~4 Hz) timeupdate
  // event so the footer jukebox and full-screen progress glide smoothly like native Quaver.
  function jukeboxProgressTick() {
    jukeboxProgressRaf = 0;
    if (!jukebox.current || jukeboxAudio.paused || jukeboxAudio.ended) return;
    updateJukeboxProgress();
    jukeboxProgressRaf = requestAnimationFrame(jukeboxProgressTick);
  }

  function ensureJukeboxProgressLoop() {
    if (jukeboxProgressRaf) return;
    jukeboxProgressRaf = requestAnimationFrame(jukeboxProgressTick);
  }

  function renderJukeboxQueue() {
    const box = $('#jb-queue');
    if (!box) return;
    const searchEl = $('#jb-search');
    const q = normalizeText(searchEl ? searchEl.value : '');
    const list = jukebox.tracks.filter(t => !q || normalizeText(`${t.title} ${t.artist} ${t.creator || ''}`).includes(q));
    const countEl = $('#jb-queue-count');
    if (countEl) countEl.textContent = `${formatNumber(list.length)} ${list.length === 1 ? 'TRACK' : 'TRACKS'} · AUTO-PLAY`;
    if (!jukebox.tracks.length) {
      box.innerHTML = '<div class="jb-empty"><b>Building your jukebox…</b><br>Loading official and community tracks.</div>';
      return;
    }
    if (!list.length) {
      box.innerHTML = `<div class="jb-empty">No tracks match “${escapeHtml(searchEl ? searchEl.value : '')}”.</div>`;
      return;
    }
    const curId = jukebox.current ? jukebox.current.id : -1;
    const playing = Boolean(jukebox.current && !jukeboxAudio.paused);
    box.innerHTML = list.map(t => {
      const active = t.id === curId;
      const bannerStyle = t.bannerUrl ? ` style="background-image:url('${escapeHtml(t.bannerUrl)}')"` : '';
      return `<button type="button" class="jb-row${active ? ' active' : ''}${active && !playing ? ' paused' : ''}" data-jb-id="${t.id}">
        <span class="jb-row-cover"${bannerStyle}>${t.bannerUrl ? '' : escapeHtml(initials(t.title))}</span>
        <span class="jb-row-main"><b>${escapeHtml(t.title)}</b><span>${escapeHtml(t.artist)} · by ${escapeHtml(t.creator || '—')}</span></span>
        <span class="jb-row-eq"><i></i><i></i><i></i></span>
        <span class="jb-row-len">${formatDuration(t.lengthMs || 0)}</span>
      </button>`;
    }).join('');
  }

  function jukeboxLoadTrack(index, autoplay = true) {
    const track = jukebox.tracks[index];
    if (!track) return;
    jukebox.index = index;
    jukebox.current = track;
    persistJukebox();
    try { jukeboxAudio.pause(); } catch (e) { /* ok */ }
    jukeboxAudio.src = `https://cdn.quavergame.com/audio-previews/${track.id}.mp3`;
    jukeboxAudio.volume = clamp(settings.volume / 100, 0, 1);
    try { jukeboxAudio.currentTime = 0; } catch (e) { /* ok */ }
    renderJukeboxNow();
    renderJukeboxQueue();
    if (autoplay) playJukebox();
  }

  function playJukebox() {
    if (!jukebox.current) {
      if (!jukebox.tracks.length) return;
      jukeboxLoadTrack(0, true);
      return;
    }
    stopPreview();
    jukebox.blockedAutoplay = false;
    jukeboxAudio.muted = false;
    jukeboxAudio.volume = clamp(settings.volume / 100, 0, 1);
    let p;
    try { p = jukeboxAudio.play(); } catch (e) { p = null; }
    if (p && p.catch) {
      p.catch(err => {
        updateJukeboxButtons();
        renderJukeboxQueue();
        if (err && err.name === 'NotAllowedError' && !jukebox.autoplayWarned) {
          jukebox.autoplayWarned = true;
          UI.toast('The browser blocked autoplay. Press the play button to start the jukebox.', 'info', 3200);
        }
      });
    }
  }

  function attachJukeboxUnlock() {
    if (jukebox.unlockAttached) return;
    jukebox.unlockAttached = true;
    const unlock = () => {
      ['pointerdown', 'keydown', 'touchstart'].forEach(ev => window.removeEventListener(ev, unlock, true));
      jukebox.unlockAttached = false;
      if (!jukebox.blockedAutoplay) { jukeboxAudio.muted = false; return; }
      jukebox.blockedAutoplay = false;
      jukeboxAudio.muted = false;
      jukeboxAudio.volume = clamp(settings.volume / 100, 0, 1);
      if (jukeboxAudio.paused) playJukebox();
      else updateJukeboxButtons();
    };
    ['pointerdown', 'keydown', 'touchstart'].forEach(ev => window.addEventListener(ev, unlock, true));
  }

  // Attempts to start the jukebox when the app opens. If the browser blocks audible autoplay,
  // it starts muted and unmutes automatically on the very first click/key press anywhere.
  function attemptAutoplayJukebox() {
    if (!jukebox.current) return;
    jukeboxAudio.muted = false;
    jukeboxAudio.volume = clamp(settings.volume / 100, 0, 1);
    let p;
    try { p = jukeboxAudio.play(); } catch (e) { p = null; }
    if (!p || !p.then) { updateJukeboxButtons(); return; }
    p.then(() => {
      jukebox.blockedAutoplay = false;
      updateJukeboxButtons();
    }).catch(err => {
      if (err && err.name === 'NotAllowedError') {
        jukebox.blockedAutoplay = true;
        jukeboxAudio.muted = true;
        let pm;
        try { pm = jukeboxAudio.play(); } catch (e) { pm = null; }
        if (pm && pm.catch) pm.catch(() => { jukeboxAudio.muted = false; updateJukeboxButtons(); });
        attachJukeboxUnlock();
      }
      updateJukeboxButtons();
    });
  }

  function startJukeboxOnLaunch() {
    ensureJukeboxTracks();
    if (!jukebox.tracks.length) return;
    let idx = 0;
    if (jukebox.savedId != null) {
      const savedIdx = jukebox.tracks.findIndex(t => t.id === jukebox.savedId);
      if (savedIdx >= 0) idx = savedIdx;
    }
    jukeboxLoadTrack(idx, false);
    renderMiniplayer();
    attemptAutoplayJukebox();
    fetchJukeboxCommunity();
  }

  function pauseJukebox() {
    try { jukeboxAudio.pause(); } catch (e) { /* ok */ }
    updateJukeboxButtons();
    renderJukeboxQueue();
  }

  function toggleJukebox() {
    if (jukebox.blockedAutoplay) {
      jukebox.blockedAutoplay = false;
      jukeboxAudio.muted = false;
      jukeboxAudio.volume = clamp(settings.volume / 100, 0, 1);
      if (jukeboxAudio.paused) playJukebox(); else updateJukeboxButtons();
      return;
    }
    if (!jukebox.current) {
      if (jukebox.tracks.length) jukeboxLoadTrack(0, true);
      return;
    }
    if (jukeboxAudio.paused || jukeboxAudio.ended) playJukebox();
    else pauseJukebox();
  }

  function seekJukeboxFromEvent(event) {
    const d = jukeboxAudio.duration;
    if (!Number.isFinite(d) || d <= 0) return;
    const r = event.currentTarget.getBoundingClientRect();
    const ratio = clamp((event.clientX - r.left) / Math.max(1, r.width), 0, 1);
    try { jukeboxAudio.currentTime = ratio * d; } catch (e) { /* ok */ }
    updateJukeboxProgress();
  }

  function jukeboxStep(delta) {
    const n = jukebox.tracks.length;
    if (!n) return;
    let next;
    if (jukebox.shuffle && n > 1) {
      const cur = jukebox.current ? jukebox.current.id : -1;
      do { next = Math.floor(Math.random() * n); } while (jukebox.tracks[next].id === cur);
    } else {
      next = ((jukebox.index + delta) % n + n) % n;
    }
    jukeboxLoadTrack(next, true);
  }

  function jukeboxPrev() {
    if (!jukebox.current) { jukeboxStep(-1); return; }
    if (jukeboxAudio.currentTime > 3 && !jukeboxAudio.paused) {
      try { jukeboxAudio.currentTime = 0; } catch (e) { /* ok */ }
      updateJukeboxProgress();
      return;
    }
    jukeboxStep(-1);
  }

  function jukeboxHandleError() {
    if (!jukebox.tracks.length) return;
    jukebox.skipStreak = (jukebox.skipStreak || 0) + 1;
    if (jukebox.skipStreak > jukebox.tracks.length) {
      jukebox.skipStreak = 0;
      jukebox.current = null;
      updateJukeboxButtons();
      renderJukeboxNow();
      renderJukeboxQueue();
      UI.toast('Jukebox previews are unavailable right now.', 'error', 3000);
      return;
    }
    jukeboxStep(1);
  }

  function onEnterJukebox() {
    ensureJukeboxTracks();
    renderJukeboxNow();
    renderJukeboxQueue();
    if (jukebox.tracks.length && state.screen === 'jukebox') {
      const curIdx = jukebox.current ? jukebox.tracks.findIndex(t => t.id === jukebox.current.id) : -1;
      if (curIdx < 0) {
        let idx = 0;
        if (jukebox.savedId != null) {
          const savedIdx = jukebox.tracks.findIndex(t => t.id === jukebox.savedId);
          if (savedIdx >= 0) idx = savedIdx;
        }
        jukeboxLoadTrack(idx, true);
      } else {
        jukebox.index = curIdx;
        if (jukeboxAudio.paused || jukeboxAudio.ended) {
          if (!jukeboxAudio.src) jukeboxLoadTrack(curIdx, true);
          else playJukebox();
        } else {
          updateJukeboxButtons();
        }
      }
    }
    fetchJukeboxCommunity();
  }

  function syncJukeboxVolumeUI() {
    const vol = $('#jb-volume');
    if (vol) vol.value = String(settings.volume);
  }

  // ------------------------------------------------------------
  // Global keyboard
  // ------------------------------------------------------------

  function setHomeSelection(index) {
    const btns = $$('#screen-home .home-nav-btn');
    if (!btns.length) return;
    const n = btns.length;
    state.homeIndex = ((index % n) + n) % n;
    btns.forEach((b, i) => b.classList.toggle('selected', i === state.homeIndex));
  }

  function homeActivate() {
    const btns = $$('#screen-home .home-nav-btn');
    const el = btns[state.homeIndex];
    if (!el) return;
    const action = el.dataset.homeAction || '';
    if (action === 'single') showScreen('maps');
    else if (action === 'download') { showScreen('maps'); window.setTimeout(() => { const s = $('#maps-search'); if (s) s.focus(); }, 80); }
    else if (action === 'skins') showScreen('skins');
    else if (action === 'options') openOptions();
    else if (el.tagName === 'A') el.click();
  }

  function setOptionsSelection(index) {
    const rows = $$('#options-overlay .opt-row');
    if (!rows.length) return;
    const n = rows.length;
    state.optionsIndex = ((index % n) + n) % n;
    rows.forEach((r, i) => r.classList.toggle('selected', i === state.optionsIndex));
  }

  function adjustSelectedOption(dir) {
    const rows = $$('#options-overlay .opt-row');
    const row = rows[state.optionsIndex];
    if (!row) return;
    const toggle = row.querySelector('input[type="checkbox"][data-toggle]');
    if (toggle) {
      toggle.checked = !toggle.checked;
      toggle.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const input = row.querySelector('input[type="range"]');
    if (!input) return;
    const step = Number(input.step) || 1;
    const min = Number(input.min), max = Number(input.max);
    const current = Number(input.value);
    const next = clamp(current + dir * step, min, max);
    if (next === current) return;
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function moveSelection(delta) {
    const m = state.maps;
    if (!m.list.length) return;
    const idx = m.list.indexOf(m.selectedUid);
    const next = clamp((idx < 0 ? 0 : idx) + delta, 0, m.list.length - 1);
    if (m.list[next] && m.list[next] !== m.selectedUid) selectMap(m.list[next], { scroll: true, force: true });
    else {
      const row = $$('#map-list .map-row').find(r => r.dataset.uid === m.selectedUid);
      if (row) smoothScrollRow($('#mapset-pane'), row);
    }
  }

  function moveChartSelection(delta) {
    const entry = getSelectedEntry();
    if (!entry || !entry.charts.length) return;
    const next = clamp(state.maps.chartIndex + delta, 0, entry.charts.length - 1);
    if (next !== state.maps.chartIndex) selectChart(next, { scroll: true });
    else {
      const row = $$('#chart-list .diff-row').find(r => Number(r.dataset.chartIndex) === next);
      if (row) smoothScrollRow($('#difficulty-pane'), row);
    }
  }

  function mapsMove(delta) {
    if (state.maps.view === 'difficulties') moveChartSelection(delta);
    else moveSelection(delta);
  }

  function onWindowKeyDown(event) {
    if (state.keybindCapture) return; // capture listener handles it
    const code = event.code;
    const phase = Game.getPhase();

    if (state.optionsOpen) {
      if (code === 'Escape') { event.preventDefault(); if (!event.repeat) closeOptions(); return; }
      if (code === 'ArrowDown') { event.preventDefault(); if (!event.repeat) setOptionsSelection(state.optionsIndex + 1); return; }
      if (code === 'ArrowUp') { event.preventDefault(); if (!event.repeat) setOptionsSelection(state.optionsIndex - 1); return; }
      if (code === 'ArrowLeft') { event.preventDefault(); if (!event.repeat) adjustSelectedOption(-1); return; }
      if (code === 'ArrowRight') { event.preventDefault(); if (!event.repeat) adjustSelectedOption(1); return; }
      if (code === 'PageUp') { event.preventDefault(); if (!event.repeat) adjustSelectedOption(-5); return; }
      if (code === 'PageDown') { event.preventDefault(); if (!event.repeat) adjustSelectedOption(5); return; }
      return;
    }
    if (state.loginOpen) {
      if (code === 'Escape') { event.preventDefault(); closeLoginDialog(); }
      return;
    }
    if (state.loading) return;

    if (state.screen === 'home') {
      if (code === 'ArrowDown' || code === 'ArrowRight') { event.preventDefault(); if (!event.repeat) setHomeSelection(state.homeIndex + 1); return; }
      if (code === 'ArrowUp' || code === 'ArrowLeft') { event.preventDefault(); if (!event.repeat) setHomeSelection(state.homeIndex - 1); return; }
      if (code === 'Enter' || code === 'NumpadEnter') { event.preventDefault(); if (!event.repeat) homeActivate(); return; }
      return;
    }

    if (state.screen === 'jukebox') {
      if (isTypingTarget(event.target)) {
        if (code === 'Escape') event.target.blur();
        return;
      }
      if (code === 'Escape' && !event.repeat) { event.preventDefault(); showScreen('home'); return; }
      if (code === 'Space' && !event.repeat) { event.preventDefault(); toggleJukebox(); return; }
      if (code === 'ArrowRight' && !event.repeat) { event.preventDefault(); jukeboxStep(1); return; }
      if (code === 'ArrowLeft' && !event.repeat) { event.preventDefault(); jukeboxPrev(); return; }
      return;
    }

    if (state.screen === 'game') {
      if (phase === 'playing') {
        if (code === 'Escape') { event.preventDefault(); if (!event.repeat) pauseGame(); return; }
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.repeat) { event.preventDefault(); return; }
        const handled = Game.handleKeyDown(code, event.timeStamp);
        if (handled) event.preventDefault();
        return;
      }
      if (phase === 'paused') {
        if (code === 'Escape') { event.preventDefault(); if (!event.repeat) resumeGame(); return; }
        if (code === 'ArrowDown') { event.preventDefault(); if (!event.repeat) pauseMove(1); return; }
        if (code === 'ArrowUp') { event.preventDefault(); if (!event.repeat) pauseMove(-1); return; }
        if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') { event.preventDefault(); if (!event.repeat) pauseActivate(); return; }
        if (code === 'Backquote') { event.preventDefault(); if (!event.repeat) restartRun(); return; }
        return;
      }
      if (phase === 'results') {
        if (code === 'Escape' && !event.repeat) { event.preventDefault(); quitToMaps(); return; }
        if (code === 'Enter' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
          if (!isTypingTarget(event.target)) { event.preventDefault(); restartRun(); }
        }
      }
      return;
    }

    if (state.screen === 'maps') {
      if (isTypingTarget(event.target)) {
        if (code === 'Escape') { event.target.blur(); }
        return;
      }
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const input = $('#maps-search'); if (input) input.focus();
        return;
      }
      // Start typing anywhere on the maps screen to search immediately.
      if (event.key && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const input = $('#maps-search');
        if (input) {
          event.preventDefault();
          input.focus();
          input.value = input.value + event.key;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        return;
      }
      if (code === 'Backspace' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const input = $('#maps-search');
        if (input && input.value) {
          event.preventDefault();
          input.focus();
          input.value = input.value.slice(0, -1);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        return;
      }
      if (code === 'Escape' && !event.repeat) { event.preventDefault(); handleMapsBack(); return; }
      if (code === 'Enter' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (state.maps.view === 'mapsets') enterDifficultyView();
        else playSelected();
        return;
      }
      if ((code === 'ArrowDown' || code === 'ArrowRight') && !event.repeat) { event.preventDefault(); mapsMove(1); return; }
      if ((code === 'ArrowUp' || code === 'ArrowLeft') && !event.repeat) { event.preventDefault(); mapsMove(-1); return; }
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const input = $('#maps-search'); if (input) input.focus();
      }
      return;
    }

    if (state.screen === 'skins') {
      if (code === 'Escape' && !event.repeat) { event.preventDefault(); showScreen('home'); }
    }
  }

  function onWindowKeyUp(event) {
    if (state.screen === 'game') Game.handleKeyUp(event.code, event.timeStamp);
  }

  // ------------------------------------------------------------
  // Drag & drop (local .qp → library)
  // ------------------------------------------------------------

  function hasFiles(event) {
    return Boolean(event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files'));
  }

  function showDropOverlay(show) {
    const el = $('#drop-overlay');
    if (!el) return;
    el.classList.toggle('show', Boolean(show));
    el.setAttribute('aria-hidden', show ? 'false' : 'true');
  }

  function bindEvents() {
    // Navigation
    $$('[data-nav]').forEach(el => el.addEventListener('click', event => {
      event.preventDefault();
      if (state.loading) return;
      showScreen(el.dataset.nav);
    }));
    $$('[data-home-action]').forEach(el => el.addEventListener('click', () => {
      if (state.loading) return;
      const action = el.dataset.homeAction;
      if (action === 'single') showScreen('maps');
      else if (action === 'download') { showScreen('maps'); setTimeout(() => { const s = $('#maps-search'); if (s) s.focus(); }, 80); }
      else if (action === 'skins') showScreen('skins');
      else if (action === 'options') openOptions();
    }));
    $$('.home-nav-btn').forEach((btn, i) => {
      btn.addEventListener('mouseenter', () => setHomeSelection(i));
      btn.addEventListener('focus', () => setHomeSelection(i));
    });

    // Any OPTIONS button anywhere (home, maps footer, skins footer, results footer)
    document.addEventListener('click', event => {
      const el = event.target.closest('[data-action="options"]');
      if (!el || state.loading) return;
      event.preventDefault();
      openOptions();
    });

    // Topbar auth
    $('#btn-login').addEventListener('click', openLoginDialog);
    $('#login-close').addEventListener('click', closeLoginDialog);
    $('#login-overlay').addEventListener('click', event => { if (event.target === event.currentTarget) closeLoginDialog(); });

    // Options
    $('#options-close').addEventListener('click', closeOptions);
    $('#options-overlay').addEventListener('click', event => { if (event.target === event.currentTarget) closeOptions(); });
    document.addEventListener('input', onRangeInput);
    document.addEventListener('change', onToggleChange);
    const selectOptionRow = event => {
      const row = event.target.closest && event.target.closest('.opt-row');
      if (!row) return;
      const rows = $$('#options-overlay .opt-row');
      const idx = rows.indexOf(row);
      if (idx >= 0) setOptionsSelection(idx);
    };
    $('#options-overlay').addEventListener('pointerdown', selectOptionRow);
    $('#options-overlay').addEventListener('focusin', selectOptionRow);
    $('#options-overlay').addEventListener('click', event => {
      const btn = event.target.closest('.key-bind-native');
      if (!btn) return;
      const mode = btn.dataset.mode;
      const lane = Number(btn.dataset.lane);
      if (state.keybindCapture && state.keybindCapture.mode === mode && state.keybindCapture.lane === lane) state.keybindCapture = null;
      else state.keybindCapture = { mode, lane };
      renderOptionKeys();
      const listening = $('#options-overlay .key-bind-native.listening');
      if (listening) listening.focus({ preventScroll: true });
    });
    $('#options-reset-keys').addEventListener('click', () => {
      settings.bindings.Keys4 = DEFAULT_BINDINGS.Keys4.slice();
      settings.bindings.Keys7 = DEFAULT_BINDINGS.Keys7.slice();
      state.keybindCapture = null;
      saveSettings();
      renderOptionKeys();
      UI.toast('Key bindings restored to defaults.', 'success', 2200);
    });

    // Maps toolbar
    const searchInput = $('#maps-search');
    searchInput.addEventListener('input', () => {
      window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(() => {
        const value = searchInput.value;
        if (value.trim() === state.maps.query.trim()) return;
        state.maps.query = value;
        refreshMaps();
      }, 260);
    });
    searchInput.addEventListener('keydown', event => {
      if (event.code === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        window.clearTimeout(searchDebounce);
        state.maps.query = searchInput.value;
        refreshMaps();
      }
    });
    const onFilterChanged = () => refreshMaps();
    $('#filter-mode').addEventListener('change', e => { state.maps.mode = e.target.value; onFilterChanged(); });
    $('#filter-source').addEventListener('change', e => { state.maps.source = e.target.value; onFilterChanged(); });
    $('#filter-sort').addEventListener('change', e => {
      state.maps.sort = e.target.value;
      if (['title', 'artist'].includes(state.maps.sort)) {
        if (state.maps.view === 'difficulties') setMapsView('mapsets', { instant: true });
        rebuildMapsList(); renderMapList({ animate: false }); renderMapsLeft(); renderListStatus(); updateMapsHeaderCount();
        renderDifficultyPane(); requestLeaderboard();
        if (state.screen === 'maps') previewForSelection();
      } else onFilterChanged();
    });

    // Maps panes: smooth scrolling, infinite scroll and pointer actions
    const mapsetPane = $('#mapset-pane');
    const diffPaneEl = $('#difficulty-pane');
    const mapsRight = $('#maps-right');
    [mapsetPane, diffPaneEl].forEach(pane => {
      if (!pane) return;
      ['wheel', 'touchstart', 'pointerdown'].forEach(ev => pane.addEventListener(ev, () => cancelScrollAnim(pane), { passive: true }));
    });
    if (mapsetPane) {
      mapsetPane.addEventListener('scroll', () => {
        const m = state.maps;
        if (!m.hasMore || m.loading || m.loadingMore) return;
        if (mapsetPane.scrollTop + mapsetPane.clientHeight >= mapsetPane.scrollHeight - 240) loadMoreMaps();
      }, { passive: true });
    }
    mapsRight.addEventListener('click', event => {
      const actionEl = event.target.closest('[data-action]');
      if (actionEl) {
        const action = actionEl.dataset.action;
        if (action === 'load-more') loadMoreMaps();
        else if (action === 'retry-maps') refreshMaps();
        else if (action === 'clear-filters') {
          state.maps.query = ''; state.maps.mode = 'all'; state.maps.source = 'all'; state.maps.sort = 'popular';
          applyFilterControls(); refreshMaps();
        }
        return;
      }
      const diffRow = event.target.closest('.diff-row');
      if (diffRow) { chartClick(Number(diffRow.dataset.chartIndex)); return; }
      const mapRow = event.target.closest('.map-row');
      if (mapRow) mapsetClick(mapRow.dataset.uid);
    });
    $('#mp-body').addEventListener('click', event => {
      if (event.target.closest('#btn-preview')) togglePreview();
    });
    $('#btn-maps-back').addEventListener('click', handleMapsBack);
    $('#btn-view-map').addEventListener('click', togglePreviewPanel);
    $('#btn-play').addEventListener('click', playSelected);
    $('#btn-random').addEventListener('click', () => {
      const m = state.maps;
      if (!m.list.length) { UI.toast('No mapsets loaded yet.', 'info', 1800); return; }
      const pick = m.list[Math.floor(Math.random() * m.list.length)];
      selectMap(pick, { scroll: true, force: true });
    });

    previewAudio.addEventListener('error', () => {
      if (state.maps.previewId != null) {
        state.maps.previewId = null;
        updatePreviewButton();
      }
    });

    // Mobile pause button
    const mobilePauseBtn = $('#btn-mobile-pause');
    if (mobilePauseBtn) {
      mobilePauseBtn.addEventListener('click', () => {
        if (state.screen === 'game' && Game.getPhase() === 'playing' && !state.loading) pauseGame();
      });
    }

    // Game overlays — native pause menu (hover selects, click activates)
    $$('#pause-buttons .pause-native-btn').forEach((btn, i) => {
      btn.addEventListener('mouseenter', () => {
        if (Game.getPhase() === 'paused') { state.pauseSelected = i; updatePauseSelection(); }
      });
      btn.addEventListener('click', () => {
        if (Game.getPhase() !== 'paused') return;
        state.pauseSelected = i;
        updatePauseSelection();
        pauseActivate();
      });
    });

    // Skins
    $('#skins-list').addEventListener('click', event => {
      const row = event.target.closest('.skin-row');
      if (!row) return;
      state.skins.selectedId = row.dataset.skinId;
      renderSkinsList();
      renderSkinPreviewPanel();
    });
    $('#btn-skin-download').addEventListener('click', downloadSelectedSkin);
    $('#btn-skin-apply').addEventListener('click', applySelectedSkin);
    const previewModeBtn = $('#btn-skin-apply');
    // toggle 4K/7K preview with a double click on the canvas title is unnecessary; keep 7K

    // Jukebox
    jukeboxAudio.volume = clamp(settings.volume / 100, 0, 1);
    jukeboxAudio.addEventListener('playing', () => {
      jukebox.skipStreak = 0;
      updateJukeboxButtons();
      renderJukeboxQueue();
      ensureJukeboxProgressLoop();
    });
    jukeboxAudio.addEventListener('play', () => { updateJukeboxButtons(); renderJukeboxQueue(); ensureJukeboxProgressLoop(); });
    jukeboxAudio.addEventListener('pause', () => { updateJukeboxButtons(); renderJukeboxQueue(); updateJukeboxProgress(); });
    jukeboxAudio.addEventListener('ended', () => jukeboxStep(1));
    jukeboxAudio.addEventListener('error', () => { if (jukebox.current) jukeboxHandleError(); });
    jukeboxAudio.addEventListener('seeked', updateJukeboxProgress);
    jukeboxAudio.addEventListener('timeupdate', updateJukeboxProgress);
    jukeboxAudio.addEventListener('loadedmetadata', updateJukeboxProgress);
    jukeboxAudio.addEventListener('durationchange', updateJukeboxProgress);
    $('#jb-toggle').addEventListener('click', toggleJukebox);
    $('#jb-prev').addEventListener('click', jukeboxPrev);
    $('#jb-next').addEventListener('click', () => jukeboxStep(1));
    $('#jb-shuffle').addEventListener('click', () => {
      jukebox.shuffle = !jukebox.shuffle;
      persistJukebox();
      updateJukeboxButtons();
    });
    $('#jb-queue').addEventListener('click', event => {
      const row = event.target.closest('.jb-row');
      if (!row) return;
      const id = Number(row.dataset.jbId);
      const idx = jukebox.tracks.findIndex(t => t.id === id);
      if (idx >= 0) jukeboxLoadTrack(idx, true);
    });
    $('#jb-search').addEventListener('input', () => renderJukeboxQueue());
    $('#jb-progress').addEventListener('click', seekJukeboxFromEvent);
    $('#mp-progress').addEventListener('click', seekJukeboxFromEvent);
    $('#mp-prev').addEventListener('click', jukeboxPrev);
    $('#mp-toggle').addEventListener('click', toggleJukebox);
    $('#mp-next').addEventListener('click', () => jukeboxStep(1));
    const openJukeboxFromMini = () => { if (state.screen !== 'jukebox' && !state.loading) showScreen('jukebox'); };
    $('#mp-open-info').addEventListener('click', openJukeboxFromMini);
    $('#mp-open-jukebox').addEventListener('click', openJukeboxFromMini);
    $('#jb-volume').addEventListener('input', () => {
      const volEl = $('#jb-volume');
      settings.volume = clamp(Math.round(Number(volEl.value) || 0), 0, 100);
      saveSettings();
      syncOptionsUI();
      AudioEngine.setVolume(settings.volume);
      jukeboxAudio.volume = clamp(settings.volume / 100, 0, 1);
      try { previewAudio.volume = previewVolume(); } catch (e) { /* ok */ }
    });

    // Global keyboard
    window.addEventListener('keydown', onCaptureKeyDown, true);
    window.addEventListener('keydown', onWindowKeyDown);
    window.addEventListener('keyup', onWindowKeyUp);

    // Drag & drop
    window.addEventListener('dragenter', event => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      state.dragDepth++;
      showDropOverlay(true);
    });
    window.addEventListener('dragover', event => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', event => {
      if (!hasFiles(event)) return;
      state.dragDepth = Math.max(0, state.dragDepth - 1);
      if (state.dragDepth === 0) showDropOverlay(false);
    });
    window.addEventListener('drop', event => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      state.dragDepth = 0;
      showDropOverlay(false);
      const file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) importLocalFile(file);
    });

    // Focus loss → pause
    window.addEventListener('blur', () => {
      if (state.screen === 'game' && Game.getPhase() === 'playing' && !state.optionsOpen) {
        Game.clearHeldKeys();
        pauseGame();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state.screen === 'game' && Game.getPhase() === 'playing' && !state.optionsOpen) {
        Game.clearHeldKeys();
        pauseGame();
      }
    });
    window.addEventListener('resize', () => { Game.handleResize(); if (resultsView.snapshot && $('#results-overlay').classList.contains('show')) { updateResultsScale(); drawResultsGraph(); } });

    // Pack index updates
    PackIndex.onUpdate(() => {
      updateHomeStats();
      if (state.screen === 'maps') { rebuildMapsList(); renderMapList({ animate: false }); renderMapsLeft(); renderListStatus(); updateMapsHeaderCount(); }
    });
  }

  // ------------------------------------------------------------
  // Clock (UI only — never used for gameplay timing)
  // ------------------------------------------------------------

  function tickClock() {
    const el = $('#top-clock');
    if (!el) return;
    // Don't mutate the header DOM every second while it is hidden behind the playfield:
    // that text/layout invalidation can cost a frame (most noticeable on 144 Hz displays).
    if (document.body.classList.contains('in-game') && !document.body.classList.contains('results-open')) return;
    const d = new Date();
    const text = [d.getHours(), d.getMinutes(), d.getSeconds()].map(v => String(v).padStart(2, '0')).join(':');
    if (el.textContent !== text) el.textContent = text;
  }

  // ------------------------------------------------------------
  // Init
  // ------------------------------------------------------------

  function init() {
    // images from the official Quaver.Resources repository
    $('#brand-logo').src = ASSETS.logo;
    $('#home-logo').src = ASSETS.logo;
    $('#loading-wheel').src = ASSETS.loadingWheel;
    $('#drop-icon').src = faUrl('fa-upload');
    setImg('nav-icon-home', ICONS.home);
    setImg('nav-icon-maps', ICONS.maps);
    setImg('nav-icon-jukebox', ICONS.jukebox);
    setImg('nav-icon-skins', ICONS.skins);
    setImg('jb-search-icon', ICONS.search);
    setImg('jb-icon-shuffle', ICONS.random);
    setImg('jb-icon-prev', ICONS.prev);
    setImg('jb-icon-toggle', ICONS.play);
    setImg('jb-icon-next', ICONS.next);
    setImg('jb-icon-volume', ICONS.volume);
    setImg('foot-jb-back', ICONS.back);
    setImg('foot-jb-maps', ICONS.maps);
    setImg('mp-icon-prev', ICONS.prev);
    setImg('mp-icon-toggle', ICONS.play);
    setImg('mp-icon-next', ICONS.next);
    setImg('mobile-pause-icon', ICONS.pause);
    setImg('hi-single', ICONS.single);
    setImg('hi-download', ICONS.download);
    setImg('hi-skins', ICONS.skins);
    setImg('hi-options', ICONS.options);
    setImg('hi-source', ICONS.source);
    setImg('maps-search-icon', ICONS.search);
    setImg('options-close-icon', ICONS.close);
    setImg('login-close-icon', ICONS.close);
    setImg('foot-home-maps', ICONS.maps);
    setImg('foot-home-skins', ICONS.skins);
    setImg('foot-home-options', ICONS.options);
    setImg('foot-home-play', ICONS.play);
    setImg('foot-maps-back', ICONS.back);
    setImg('foot-maps-options', ICONS.options);
    setImg('foot-view-map', ICONS.viewMap);
    setImg('foot-random', ICONS.random);
    setImg('foot-skins-back', ICONS.back);
    setImg('foot-skins-options', ICONS.options);
    const pauseImg = (id, file) => { const el = document.getElementById(id); if (el) el.src = SKIN_TEX(`Shared/Pause/${file}`); };
    pauseImg('pause-img-continue', 'pause-continue.png');
    pauseImg('pause-img-retry', 'pause-retry.png');
    pauseImg('pause-img-back', 'pause-back.png');

    initEntries();
    tickClock();
    window.setInterval(tickClock, 1000);
    bindEvents();
    syncOptionsUI();
    updateHomeStats();

    showScreen('home');
    initAuth();
    startJukeboxOnLaunch();

    // Background warm-up: pack index (direct community downloads) and current skin assets.
    PackIndex.load().catch(() => {});
    Skins.ensure(settings.skin).then(() => {
      if (state.screen === 'skins') { renderSkinsList(); renderSkinPreviewPanel(); }
    }).catch(() => { /* procedural fallback will be used */ });

    initChartoolsIntegration();
  }

  // Called by the game engine when a run finishes
  function onGameFinished(snapshot) {
    state.loading = false;
    UI.hideLoading();
    const run = state.currentRun;
    if (run && run.entry && run.meta) {
      try { saveLocalBest(run.entry, run.meta, snapshot); } catch (e) { /* ignore */ }
    }
    showResults(snapshot);
  }

  window.App = { onGameFinished };
  window.QuaverWeb = {
    getDebugState() {
      const m = state.maps;
      const entry = getSelectedEntry();
      const chart = getSelectedChart(entry);
      const gs = Game.getDebugState();
      return {
        screen: state.screen,
        loading: state.loading,
        optionsOpen: state.optionsOpen,
        loginOpen: state.loginOpen,
        auth: { loggedIn: state.auth.loggedIn, configured: state.auth.configured, user: state.auth.user ? { username: state.auth.user.username } : null },
        settings: snapshotSettings(),
        preview: { id: m.previewId, playing: Boolean(m.previewId != null && !previewAudio.paused), loop: previewAudio.loop },
        hitsound: AudioEngine.getHitsoundStats(),
        jukebox: {
          loaded: jukebox.loaded,
          tracks: jukebox.tracks.length,
          index: jukebox.index,
          current: jukebox.current ? { id: jukebox.current.id, title: jukebox.current.title, artist: jukebox.current.artist } : null,
          playing: Boolean(jukebox.current && !jukeboxAudio.paused),
          shuffle: jukebox.shuffle,
          muted: Boolean(jukeboxAudio.muted),
          blockedAutoplay: Boolean(jukebox.blockedAutoplay),
          time: Number.isFinite(jukeboxAudio.currentTime) ? jukeboxAudio.currentTime : 0,
          duration: Number.isFinite(jukeboxAudio.duration) ? jukeboxAudio.duration : 0,
          src: jukeboxAudio.src || ''
        },
        maps: {
          view: m.view, previewPanel: m.previewPanel, query: m.query, mode: m.mode, source: m.source, sort: m.sort,
          leaderboard: m.lbCurrent ? { status: m.lbCurrent.status, count: (m.lbCurrent.scores || []).length, key: m.lbCurrent.key || '' } : null,
          initialized: m.initialized, loading: m.loading, loadingMore: m.loadingMore, error: m.error,
          total: m.total, loaded: m.list.length, officialCount: m.officialList.length, localCount: m.localList.length,
          communityLoaded: m.communityUids.length, page: m.page, hasMore: m.hasMore,
          selectedUid: m.selectedUid, chartIndex: m.chartIndex,
          selected: entry ? { uid: entry.uid, source: entry.source, id: entry.id, title: entry.title, loaded: entry.loaded, charts: entry.charts.length, chart: chart ? { laneCount: chart.laneCount, diffName: chart.diffName, rating: chart.rating, notes: chart.notes, lns: chart.lns } : null } : null,
          list: m.list.slice(0, 40)
        },
        packs: Object.assign(PackIndex.getStatus(), { hasSelected: entry && entry.source === 'community' ? PackIndex.has(entry.id) : null }),
        skins: {
          selectedId: state.skins.selectedId,
          applied: settings.skin,
          available: Object.fromEntries(Object.keys(SKIN_DEFS).map(id => [id, Skins.isAvailable(id)]))
        },
        game: gs,
        results: state.results ? {
          score: state.results.score, accuracy: state.results.accuracy, maxCombo: state.results.maxCombo,
          processed: state.results.processed, total: state.results.totalJudgements, stats: { ...state.results.stats },
          rating: state.results.rating, skinId: state.results.skinId
        } : null
      };
    }
  };

  return { init, onGameFinished };
})();
