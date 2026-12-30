'use strict';

// ============================================================
// QUAVER WEB PLAYER — core constants, utils, settings, UI helpers
// ============================================================

const RES_CDN = 'https://cdn.jsdelivr.net/gh/Quaver/Quaver.Resources@master/Quaver.Resources/';
const FA = name => `${RES_CDN}Textures/FontAwesome/${name}.png`;
const UI_TEX = path => `${RES_CDN}Textures/UI/${path}`;
const SKIN_TEX = path => `${RES_CDN}Textures/Skins/${path}`;
const LEAD_IN_SECONDS = 2.0;
const RESUME_GAP_SECONDS = 0.06;
const MAX_AUDIO_LATENCY_SECONDS = 0.15;

// Performance optimisations are ON by default. ?nofix=a,b (or ?fix=none) turns them off;
// ?fix=a,b restricts them to only the listed ones for A/B testing; ?perf=1 shows the overlay.
const QUERY_FLAGS = new URLSearchParams(location.search);
const PERF_ONLY = new Set((QUERY_FLAGS.get('fix') || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean));
const PERF_OFF = new Set((QUERY_FLAGS.get('nofix') || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean));
function perfFix(name) {
  if (PERF_OFF.has(name) || PERF_OFF.has('all') || PERF_ONLY.has('none')) return false;
  if (PERF_ONLY.size === 0 || PERF_ONLY.has('all') || PERF_ONLY.has(name)) return true;
  return false;
}
const SHOW_PERF_HUD = QUERY_FLAGS.has('perf') || PERF_ONLY.has('perf');
const SCROLL_SPEED_BASE = 18; // px/s per speed unit: 25 => 450 px/s, 70 => 1260 px/s, 200 => 3600 px/s
const SPEED_MIN = 10;
const SPEED_MAX = 200;
const STORAGE_KEY = 'quaver-web.settings.v6';
const OFFICIAL_REPO_BASE = 'https://raw.githubusercontent.com/Quaver/Quaver.Resources/master/Quaver.Resources/DefaultMaps/';
const OFFICIAL_CDN_BASE = 'https://cdn.jsdelivr.net/gh/Quaver/Quaver.Resources@master/Quaver.Resources/DefaultMaps/';
const COMMUNITY_API = 'https://api.quavergame.com/v2/mapset/search';
const QUAVER_SITE = 'https://quavergame.com';
const COMMUNITY_PAGE_SIZE = 24;

class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
    this.userMessage = message;
  }
}

// Quaver Standard judgement windows and ScoreProcessorKeys weights.
const JUDGEMENTS = {
  marvelous: { key: 'marvelous', label: 'Marvelous', short: 'MARV', window: 18, releaseWindow: 27, acc: 100, score: 100, color: '#fef08a', icon: 'judge-marv.png' },
  perfect:   { key: 'perfect',   label: 'Perfect',   short: 'PERF', window: 43, releaseWindow: 64.5, acc: 98.25, score: 50, color: '#fde047', icon: 'judge-perf.png' },
  great:     { key: 'great',     label: 'Great',     short: 'GREAT', window: 76, releaseWindow: 114, acc: 65, score: 25, color: '#4ade80', icon: 'judge-great.png' },
  good:      { key: 'good',      label: 'Good',      short: 'GOOD', window: 106, releaseWindow: 159, acc: 25, score: 10, color: '#38bdf8', icon: 'judge-good.png' },
  okay:      { key: 'okay',      label: 'Okay',      short: 'OKAY', window: 127, releaseWindow: 190.5, acc: -100, score: 5, color: '#c084fc', icon: 'judge-okay.png' },
  miss:      { key: 'miss',      label: 'Miss',      short: 'MISS', window: Infinity, releaseWindow: 0, acc: -50, score: 0, color: '#fb7185', icon: 'judge-miss.png' }
};
const JUDGEMENT_ORDER = ['marvelous', 'perfect', 'great', 'good', 'okay', 'miss'];
const WINDOW_OKAY = JUDGEMENTS.okay.window;
const RELEASE_WINDOW_OKAY = JUDGEMENTS.okay.releaseWindow;

// Quaver "Bar" default skin column colors (used for lighting & previews).
const LANE_COLORS = {
  4: ['#f1f5f9', '#81c4f8', '#81c4f8', '#f1f5f9'],
  7: ['#f1f5f9', '#21d6e6', '#f1f5f9', '#f24a8e', '#f1f5f9', '#21d6e6', '#f1f5f9']
};

const DEFAULT_BINDINGS = {
  Keys4: ['KeyA', 'KeyS', 'KeyK', 'KeyL'],
  Keys7: ['KeyS', 'KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK', 'KeyL']
};

const KNOWN_SKIN_IDS = ['circle', 'bar', 'arrow', 'quixotic', 'logskin', 'mach2'];

const DEFAULT_SETTINGS = {
  speed: 70,
  offsetMs: 0,
  volume: 80,
  skin: 'quixotic',
  smoothTiming: true,
  showFps: false,
  bindings: {
    Keys4: DEFAULT_BINDINGS.Keys4.slice(),
    Keys7: DEFAULT_BINDINGS.Keys7.slice()
  }
};

// ============================================================
// Utilities
// ============================================================

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeText(value) {
  return String(value == null ? '' : value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

OFFICIAL_MAPS.forEach(item => {
  item._search = normalizeText([
    item.title, item.artist, item.creator, 'official', 'quaver',
    item.modes.map(m => m + 'k').join(' '),
    item.charts.map(c => c.diffName).join(' ')
  ].join(' '));
});

function hashNumber(value) {
  let hash = 0;
  const str = String(value || '');
  for (let i = 0; i < str.length; i++) hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

function initials(value) {
  const words = String(value || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'Q';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function formatDuration(ms) {
  const total = Math.max(0, Math.round(Number(ms || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatTime(ms) {
  const total = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatNumber(value) {
  const n = Number(value || 0);
  try { return n.toLocaleString('en-US'); } catch (e) { return String(Math.round(n)); }
}

function formatBytes(bytes) {
  const mb = Number(bytes || 0) / 1048576;
  return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;
}

function formatBpm(bpm) {
  const n = Number(bpm || 0);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 100) return String(Math.round(n));
  return (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');
}

function formatRating(rating) {
  const n = Number(rating);
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(2);
}

function modeLabel(laneCount) {
  return laneCount === 4 ? '4K' : '7K';
}

function modeKey(laneCount) {
  return laneCount === 4 ? 'Keys4' : 'Keys7';
}

// KeyboardEvent.code -> readable key label
const KEY_NAMES = {
  Space: 'SPACE', Enter: 'ENTER', NumpadEnter: 'NUM ENTER', Backspace: 'BKSP', Tab: 'TAB', CapsLock: 'CAPS',
  ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT', ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL',
  AltLeft: 'L-ALT', AltRight: 'R-ALT', MetaLeft: 'META', MetaRight: 'META', ContextMenu: 'MENU',
  Escape: 'ESC', ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', Insert: 'INS', Delete: 'DEL',
  Home: 'HOME', End: 'END', PageUp: 'PGUP', PageDown: 'PGDN', NumpadAdd: 'NUM +', NumpadSubtract: 'NUM -',
  NumpadMultiply: 'NUM *', NumpadDivide: 'NUM /', NumpadDecimal: 'NUM .', Semicolon: ';', Quote: "'",
  Backquote: '`', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.', Slash: '/',
  Minus: '-', Equal: '=', IntlBackslash: '\\', PrintScreen: 'PRTSC', ScrollLock: 'SCRLK', Pause: 'PAUSE',
  NumLock: 'NUMLOCK'
};

function keyLabel(code) {
  if (!code) return '?';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return 'NUM ' + code.slice(6);
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  return code.replace(/(Left|Right)$/, '').toUpperCase();
}

function modeBadgeHtml(laneCount) {
  return `<span class="pill ${laneCount === 4 ? 'mode-4' : 'mode-7'}">${modeLabel(laneCount)}</span>`;
}

// Colors
function hexToRgb(hex) {
  let h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const num = parseInt(h, 16);
  if (!Number.isFinite(num)) return { r: 255, g: 255, b: 255 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgba(hex, alpha) {
  const c = hexToRgb(hex);
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${clamp(alpha, 0, 1)})`;
}

const LANE_THEME_CACHE = {};
function getLaneTheme(laneCount) {
  if (LANE_THEME_CACHE[laneCount]) return LANE_THEME_CACHE[laneCount];
  const list = (LANE_COLORS[laneCount] || LANE_COLORS[4]).map(base => ({ base, light: base, dark: base }));
  LANE_THEME_CACHE[laneCount] = list;
  return list;
}

function mimeFromFileName(name) {
  const ext = String(name || '').toLowerCase().split('.').pop();
  const map = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif' };
  return map[ext] || 'application/octet-stream';
}

// ============================================================
// Settings (localStorage)
// ============================================================

function sanitizeSettings(raw) {
  const result = {
    speed: DEFAULT_SETTINGS.speed,
    offsetMs: 0,
    volume: 80,
    skin: DEFAULT_SETTINGS.skin,
    smoothTiming: DEFAULT_SETTINGS.smoothTiming,
    showFps: DEFAULT_SETTINGS.showFps,
    bindings: { Keys4: DEFAULT_BINDINGS.Keys4.slice(), Keys7: DEFAULT_BINDINGS.Keys7.slice() }
  };
  if (!raw || typeof raw !== 'object') return result;
  const speed = Number(raw.speed);
  if (Number.isFinite(speed)) result.speed = clamp(Math.round(speed), SPEED_MIN, SPEED_MAX);
  const offset = Number(raw.offsetMs);
  if (Number.isFinite(offset)) result.offsetMs = clamp(Math.round(offset / 5) * 5, -150, 150);
  const volume = Number(raw.volume);
  if (Number.isFinite(volume)) result.volume = clamp(Math.round(volume), 0, 100);
  if (KNOWN_SKIN_IDS.includes(raw.skin)) result.skin = raw.skin;
  if (raw.smoothTiming !== undefined) result.smoothTiming = Boolean(raw.smoothTiming);
  if (raw.showFps !== undefined) result.showFps = Boolean(raw.showFps);
  if (raw.bindings && typeof raw.bindings === 'object') {
    ['Keys4', 'Keys7'].forEach(mode => {
      const expected = mode === 'Keys4' ? 4 : 7;
      const candidate = raw.bindings[mode];
      if (!Array.isArray(candidate) || candidate.length !== expected) return;
      if (!candidate.every(code => typeof code === 'string' && code.length > 0)) return;
      if (new Set(candidate).size !== expected) return;
      result.bindings[mode] = candidate.slice();
    });
  }
  return result;
}

function loadSettings() {
  try {
    const current = localStorage.getItem(STORAGE_KEY);
    if (current) return sanitizeSettings(JSON.parse(current));
    // Migrate v5 settings to the new defaults:
    // - old default skin ("circle") becomes "quixotic"
    // - old default scroll speed (50) becomes 70
    const previous = localStorage.getItem('quaver-web.settings.v5');
    if (previous) {
      const parsed = JSON.parse(previous);
      if (parsed && typeof parsed === 'object') {
        if (parsed.skin === 'circle' || parsed.skin === 'bar' || !parsed.skin) parsed.skin = 'quixotic';
        if (Number(parsed.speed) === 50) parsed.speed = 70;
      }
      return sanitizeSettings(parsed);
    }
    // Migrate older settings to the new defaults:
    // - old default note skins become "quixotic"
    // - old default scroll speeds (25 / 50) become 70
    const legacy = localStorage.getItem('quaver-web.settings.v4') || localStorage.getItem('quaver-web.settings.v3') || localStorage.getItem('quaver-web.settings.v2') || localStorage.getItem('quaver-web.settings.v1');
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (parsed && typeof parsed === 'object') {
        if (parsed.skin === 'bar' || parsed.skin === 'circle' || !parsed.skin) parsed.skin = 'quixotic';
        if (parsed.speed === undefined || parsed.speed === null || Number(parsed.speed) === 25 || Number(parsed.speed) === 50) parsed.speed = 70;
        // Old default 4K keys D F J K become A S K L.
        if (parsed.bindings && Array.isArray(parsed.bindings.Keys4) && parsed.bindings.Keys4.join(',') === 'KeyD,KeyF,KeyJ,KeyK') {
          parsed.bindings = Object.assign({}, parsed.bindings, { Keys4: ['KeyA', 'KeyS', 'KeyK', 'KeyL'] });
        }
      }
      return sanitizeSettings(parsed);
    }
    return sanitizeSettings(null);
  } catch (e) {
    return sanitizeSettings(null);
  }
}

let settings = loadSettings();

function saveSettings() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (e) { /* storage unavailable */ }
}

// ============================================================
// Global UI helpers: toasts + loading overlay
// ============================================================

const UI = {
  toast(message, type = 'info', duration = 4200) {
    const stack = $('#toast-stack');
    if (!stack) return;
    while (stack.children.length >= 4) stack.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    stack.appendChild(el);
    window.setTimeout(() => {
      if (!el.isConnected) return;
      el.classList.add('leaving');
      window.setTimeout(() => el.remove(), 200);
    }, duration);
  },

  showLoading(title, sub = '', options = {}) {
    const overlay = $('#loading-overlay');
    if (!overlay) return;
    overlay.classList.add('show');
    overlay.classList.remove('error', 'indeterminate');
    overlay.setAttribute('aria-hidden', 'false');
    const titleEl = $('#loading-title');
    const subEl = $('#loading-sub');
    if (titleEl) titleEl.textContent = title || 'Loading';
    if (subEl) subEl.textContent = sub || '';
    this._loadingIsError = false;
    if (options.indeterminate || options.progress == null) {
      overlay.classList.add('indeterminate');
      const pct = $('#loading-pct');
      if (pct) pct.textContent = '';
    } else {
      this.updateLoading(clamp(options.progress, 0, 100), undefined);
    }
  },

  updateLoading(progress, sub) {
    const overlay = $('#loading-overlay');
    if (!overlay || overlay.classList.contains('error')) return;
    if (sub !== undefined) {
      const subEl = $('#loading-sub');
      if (subEl) subEl.textContent = sub;
    }
    const bar = $('#loading-bar');
    const pct = $('#loading-pct');
    if (progress == null) {
      overlay.classList.add('indeterminate');
      if (bar) bar.style.width = '';
      if (pct) pct.textContent = '';
    } else {
      const value = clamp(progress, 0, 100);
      overlay.classList.remove('indeterminate');
      if (bar) bar.style.width = `${value}%`;
      if (pct) pct.textContent = `${Math.round(value)}%`;
    }
  },

  hideLoading() {
    const overlay = $('#loading-overlay');
    if (!overlay) return;
    overlay.classList.remove('show', 'error', 'indeterminate');
    overlay.setAttribute('aria-hidden', 'true');
    this._loadingIsError = false;
  },

  showLoadingError(title, message) {
    const overlay = $('#loading-overlay');
    if (!overlay) return;
    overlay.classList.add('show', 'error');
    overlay.classList.remove('indeterminate');
    overlay.setAttribute('aria-hidden', 'false');
    const titleEl = $('#loading-title');
    const subEl = $('#loading-sub');
    if (titleEl) titleEl.textContent = title || 'Something went wrong';
    if (subEl) subEl.textContent = message || 'Please try again.';
    this._loadingIsError = true;
    window.setTimeout(() => {
      const btn = $('#loading-close');
      if (btn && overlay.classList.contains('show')) btn.focus({ preventScroll: true });
    }, 50);
  },

  isLoadingError() {
    return Boolean(this._loadingIsError);
  }
};

// Asset URL helpers used by templates
const ASSETS = {
  logo: UI_TEX('MainMenu/logo.png'),
  logoFull: UI_TEX('quaver-logo-full.png'),
  logoMono: UI_TEX('quaver-logo.png'),
  triangles: UI_TEX('triangles.png'),
  menuLogoBg: UI_TEX('MainMenu/menu-logo-background.png'),
  navButton: UI_TEX('MainMenu/navigation-button.png'),
  navButtonHover: UI_TEX('MainMenu/navigation-button-hovered.png'),
  navButtonSelected: UI_TEX('MainMenu/navigation-button-selected.png'),
  notes: UI_TEX('MainMenu/notes.png'),
  loadingWheel: UI_TEX('loading-wheel.png'),
  grades: {
    x: UI_TEX('Results/grade-large-x.png'),
    ss: UI_TEX('Results/grade-large-ss.png'),
    s: UI_TEX('Results/grade-large-s.png'),
    a: UI_TEX('Results/grade-large-a.png'),
    b: UI_TEX('Results/grade-large-b.png'),
    c: UI_TEX('Results/grade-large-c.png'),
    d: UI_TEX('Results/grade-large-d.png'),
    f: UI_TEX('Results/grade-large-f.png')
  },
  judge: key => UI_TEX(`Results/${JUDGEMENTS[key].icon}`),
  fa: FA
};
