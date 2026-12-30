'use strict';

// ============================================================
// Web Audio engine — the ONLY source of the song clock
// ============================================================

const AudioEngine = (() => {
  let ctx = null;
  let master = null;
  let source = null;
  let buffer = null;
  let startTimeSec = 0;
  let volumeLevel = clamp(settings.volume / 100, 0, 1);
  const cache = new Map();
  const HITSOUND_URL = RES_CDN + 'SFX/Gameplay/sound-hit.wav';
  const HITSOUND_VOLUME = 0.08; // native hit sound, intentionally very quiet
  let hitBuffer = null;
  let hitPromise = null;
  let hitPlays = 0;
  let hitBus = null;
  let hitVoiceTimes = [];

  function getContext() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new UserError('This browser does not support the Web Audio API. Try a recent version of Chrome, Edge, Firefox or Safari.');
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { ctx = new AC(); }
    master = ctx.createGain();
    master.gain.value = volumeLevel;
    master.connect(ctx.destination);
    return ctx;
  }

  function setVolume(percent) {
    volumeLevel = clamp(Number(percent) / 100, 0, 1);
    if (master && ctx) {
      const now = ctx.currentTime;
      try {
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(volumeLevel, now, 0.012);
      } catch (e) {
        master.gain.value = volumeLevel;
      }
    }
  }

  async function ensureRunning() {
    const c = getContext();
    if (c.state === 'suspended') {
      try { await c.resume(); } catch (e) { /* needs a user gesture */ }
    }
    return c;
  }

  function getCached(key) {
    return key ? (cache.get(key) || null) : null;
  }

  async function decodeAudio(arrayBuffer, key, label) {
    if (key && cache.has(key)) return cache.get(key);
    const c = getContext();
    let decoded;
    try {
      decoded = await c.decodeAudioData(arrayBuffer.slice(0));
    } catch (e) {
      throw new UserError(`Could not decode audio${label ? ` "${label}"` : ''}. This browser may not support the codec used in this .qp.`);
    }
    if (key) cache.set(key, decoded);
    return decoded;
  }

  function stopSource() {
    const current = source;
    source = null;
    if (!current) return;
    current.onended = null;
    try { current.stop(); } catch (e) { /* already stopped */ }
    try { current.disconnect(); } catch (e) { /* ok */ }
  }

  function setTrack(audioBuffer) {
    stopSource();
    buffer = audioBuffer || null;
    startTimeSec = 0;
  }

  function clearCache() {
    stopSource();
    buffer = null;
    cache.clear();
  }

  // The native hitsound (Quaver.Resources/SFX/Gameplay/sound-hit.wav) is decoded once and
  // played through its own tiny gain so it stays subtle under the music.
  function loadHitsound() {
    if (hitBuffer) return Promise.resolve(hitBuffer);
    if (hitPromise) return hitPromise;
    hitPromise = (async () => {
      try {
        const res = await fetch(HITSOUND_URL, { mode: 'cors' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.arrayBuffer();
        const c = getContext();
        const decoded = await c.decodeAudioData(data);
        hitBuffer = decoded;
        return decoded;
      } catch (e) {
        hitPromise = null;
        return null;
      }
    })();
    return hitPromise;
  }

  function disconnectHitsoundNode() {
    try { this.disconnect(); } catch (e) { /* ok */ }
  }

  function playHitsound() {
    if (!hitBuffer) return;
    const c = ctx;
    if (!c || c.state !== 'running') return;
    try {
      if (perfFix('cache')) {
        // Reuse one persistent gain bus and disconnect finished voices via a shared
        // handler (no per-hit GainNode / closure churn, no voice accumulation).
        if (!hitBus) {
          hitBus = c.createGain();
          hitBus.gain.value = HITSOUND_VOLUME;
          hitBus.connect(c.destination);
        }
        const now = c.currentTime;
        while (hitVoiceTimes.length && now - hitVoiceTimes[0] > 0.09) hitVoiceTimes.shift();
        if (hitVoiceTimes.length >= 16) return;
        hitVoiceTimes.push(now);
        const src = c.createBufferSource();
        src.buffer = hitBuffer;
        src.connect(hitBus);
        src.onended = disconnectHitsoundNode;
        hitPlays += 1;
        src.start();
        return;
      }
      const src = c.createBufferSource();
      src.buffer = hitBuffer;
      const gain = c.createGain();
      gain.gain.value = HITSOUND_VOLUME;
      src.connect(gain);
      gain.connect(c.destination);
      hitPlays += 1;
      src.onended = () => { try { gain.disconnect(); } catch (e) { /* ok */ } };
      src.start();
    } catch (e) { /* ignore */ }
  }

  /**
   * Estimate the time (in seconds) between a sample leaving the audio graph and being
   * heard on the output device.  Native Quaver compensates for this output latency so
   * the gameplay clock lines up with the music the player actually hears; browsers
   * expose the same information via AudioContext.baseLatency / outputLatency.
   */
  function getOutputLatencySeconds() {
    if (!ctx) return 0;
    let total = 0;
    const out = Number(ctx.outputLatency);
    const base = Number(ctx.baseLatency);
    if (Number.isFinite(out) && out > 0 && out < 1) total += out;
    if (Number.isFinite(base) && base > 0 && base < 1) total += base;
    return clamp(total, 0, MAX_AUDIO_LATENCY_SECONDS);
  }

  /**
   * Starts or resumes playback so that:
   *   songTimeMs = (audioContext.currentTime - startTimeSec) * 1000
   * represents the audio that is currently audible at the output, not just what has
   * been queued in the audio graph.  songTimeSec < 0 schedules the track to start
   * after -songTimeSec seconds (lead-in).
   */
  async function playFrom(songTimeSec) {
    if (!buffer) throw new UserError('No audio track has been prepared.');
    const c = getContext();
    if (c.state === 'suspended') {
      try { await c.resume(); } catch (e) { /* the clock check in Game.start handles this */ }
    }
    stopSource();
    const now = c.currentTime;
    const latency = getOutputLatencySeconds();
    let when;
    let offset;
    let startAt;
    if (songTimeSec < 0) {
      offset = 0;
      when = now - songTimeSec;
      // The first sample reaches the speakers at when + latency; that is chart time 0.
      startAt = when + latency;
    } else {
      offset = songTimeSec;
      // Keep the same pause/resume gap as before by folding the output latency into it.
      const gap = Math.max(0.01, RESUME_GAP_SECONDS - latency);
      when = now + gap;
      startAt = when + latency - offset;
    }
    if (offset < buffer.duration - 0.01) {
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.connect(master);
      try {
        src.start(when, Math.max(0, offset));
        source = src;
      } catch (e) {
        try { src.disconnect(); } catch (_) { /* ok */ }
      }
    }
    startTimeSec = startAt;
    return (c.currentTime - startTimeSec) * 1000;
  }

  function getSongTimeMs() {
    if (!ctx) return -LEAD_IN_SECONDS * 1000;
    return (ctx.currentTime - startTimeSec) * 1000;
  }

  function pauseTimeMs() {
    const t = getSongTimeMs();
    stopSource();
    return t;
  }

  return {
    getContext,
    ensureRunning,
    setVolume,
    getCached,
    decodeAudio,
    setTrack,
    clearCache,
    stopSource,
    playFrom,
    loadHitsound,
    playHitsound,
    getHitsoundStats: () => ({ loaded: Boolean(hitBuffer), plays: hitPlays, voices: hitVoiceTimes.length, bus: Boolean(hitBus) }),
    getSongTimeMs,
    pauseTimeMs,
    getLatencyMs: () => getOutputLatencySeconds() * 1000,
    getState: () => ctx ? ctx.state : 'uninitialized',
    getBufferDurationMs: () => buffer ? buffer.duration * 1000 : 0
  };
})();
