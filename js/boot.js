'use strict';

// ============================================================
// Boot — CDN fallbacks + initialization
// ============================================================

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => { script.remove(); reject(new Error(`Failed to load ${src}`)); };
    document.head.appendChild(script);
  });
}

async function ensureLibraries() {
  const tasks = [
    {
      name: 'JSZip', test: () => typeof window.JSZip !== 'undefined',
      urls: ['https://unpkg.com/jszip@3.10.1/dist/jszip.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js']
    },
    {
      name: 'js-yaml', test: () => typeof window.jsyaml !== 'undefined',
      urls: ['https://unpkg.com/js-yaml@4.1.0/dist/js-yaml.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/js-yaml/4.1.0/js-yaml.min.js']
    }
  ];
  for (const task of tasks) {
    if (task.test()) continue;
    let loaded = false;
    for (const url of task.urls) {
      try {
        await loadScript(url);
        if (task.test()) { loaded = true; break; }
      } catch (err) {
        console.warn('[QuaverWeb] CDN fallback failed:', err.message);
      }
    }
    if (!loaded) return { ok: false, missing: task.name };
  }
  return { ok: true };
}

async function boot() {
  const closeBtn = $('#loading-close');
  if (closeBtn) closeBtn.addEventListener('click', () => UI.hideLoading());
  const libs = await ensureLibraries();
  if (!libs.ok) {
    UI.showLoadingError('Libraries failed to load', `Could not load ${libs.missing} from jsDelivr, unpkg or cdnjs. Check your internet connection and reload the page.`);
    return;
  }
  try {
    App.init();
  } catch (err) {
    console.error('[QuaverWeb] Boot error:', err);
    UI.showLoadingError('Could not start the player', 'An unexpected error occurred while building the interface. Reload the page to try again.');
  }
}

boot();
