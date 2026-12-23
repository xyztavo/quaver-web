'use strict';

// ============================================================
// 6. LEITOR DE .QP (JSZip + js-yaml)
// ============================================================

const QpLoader = (() => {
  function cleanPath(p) {
    return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  }

  function cleanString(value) {
    if (value == null) return '';
    return String(value).trim();
  }

  function parseQuaText(text, fileLabel) {
    let data;
    try {
      data = window.jsyaml.load(text.replace(/^\uFEFF/, ''));
    } catch (e) {
      console.warn('[QpLoader] YAML inválido em', fileLabel, e);
      return null;
    }
    if (!data || typeof data !== 'object') return null;

    const rawObjects = Array.isArray(data.HitObjects) ? data.HitObjects : [];

    // Modo: Keys4/Keys7 (aceita também 1/2/4/7, como em versões antigas)
    const modeRaw = cleanString(data.Mode).toLowerCase();
    let laneCount = 0;
    if (['keys4', 'key4', 'k4', '4', '1'].includes(modeRaw)) laneCount = 4;
    else if (['keys7', 'key7', 'k7', '7', '2'].includes(modeRaw)) laneCount = 7;
    else {
      // Se não houver Mode reconhecido, tenta inferir pelas lanes presentes.
      let maxLane = 0;
      for (const obj of rawObjects) {
        const lane = Number(obj && obj.Lane);
        if (Number.isFinite(lane) && lane > maxLane) maxLane = lane;
      }
      if (maxLane >= 1 && maxLane <= 4) laneCount = 4;
      else if (maxLane >= 5 && maxLane <= 7) laneCount = 7;
      else return null;
    }
    if (laneCount !== 4 && laneCount !== 7) return null;

    const notes = [];
    let lnCount = 0;
    let lastTime = 0;
    let firstTime = Infinity;

    for (const obj of rawObjects) {
      if (!obj || typeof obj !== 'object') continue;
      const start = Number(obj.StartTime);
      const lane = Number(obj.Lane);
      if (!Number.isFinite(start) || !Number.isInteger(lane) || lane < 1 || lane > laneCount) continue;
      const rawEnd = obj.EndTime == null ? NaN : Number(obj.EndTime);
      const isLN = Number.isFinite(rawEnd) && rawEnd > start;
      const end = isLN ? rawEnd : start;
      notes.push({ lane: lane - 1, start, end, isLN });
      if (isLN) lnCount++;
      if (end > lastTime) lastTime = end;
      if (start < firstTime) firstTime = start;
    }
    if (!notes.length) return null;

    notes.sort((a, b) => a.start - b.start || a.lane - b.lane || a.end - b.end);

    const timingPoints = (Array.isArray(data.TimingPoints) ? data.TimingPoints : [])
      .map(tp => ({ startTime: Number(tp && tp.StartTime), bpm: Number(tp && tp.Bpm) }))
      .filter(tp => Number.isFinite(tp.startTime) && Number.isFinite(tp.bpm) && tp.bpm > 0)
      .sort((a, b) => a.startTime - b.startTime);

    const bpms = timingPoints.map(tp => tp.bpm);
    const bpm = bpms.length ? bpms[0] : 0;
    const bpmMin = bpms.length ? Math.min(...bpms) : 0;
    const bpmMax = bpms.length ? Math.max(...bpms) : 0;

    return {
      laneCount,
      mode: laneCount === 4 ? 'Keys4' : 'Keys7',
      diffName: cleanString(data.DifficultyName) || 'Unnamed',
      creator: cleanString(data.Creator) || 'Unknown',
      title: cleanString(data.Title) || 'Untitled',
      artist: cleanString(data.Artist) || 'Unknown artist',
      source: cleanString(data.Source),
      audioFile: cleanString(data.AudioFile),
      backgroundFile: cleanString(data.BackgroundFile),
      mapId: data.MapId == null ? null : data.MapId,
      mapSetId: data.MapSetId == null ? null : data.MapSetId,
      notes,
      noteCount: notes.length,
      lnCount,
      totalJudgements: notes.length + lnCount,
      timingPoints,
      bpm,
      bpmMin,
      bpmMax,
      firstTime: Number.isFinite(firstTime) ? firstTime : 0,
      lastTime
    };
  }

  async function parse(arrayBuffer, fileName) {
    if (typeof window.JSZip === 'undefined' || typeof window.jsyaml === 'undefined') {
      throw new UserError('JSZip/js-yaml could not be loaded. Check your internet connection and reload the page.');
    }

    let zip;
    try {
      zip = await window.JSZip.loadAsync(arrayBuffer);
    } catch (e) {
      throw new UserError('This file does not look like a valid .qp: the ZIP package could not be opened.');
    }

    const entries = Object.values(zip.files).filter(file => {
      if (file.dir) return false;
      const name = cleanPath(file.name);
      if (!name) return false;
      if (name.endsWith('/')) return false;
      if (/(^|\/)__MACOSX\//.test(name)) return false;
      if (/(^|\/)\._/.test(name)) return false;
      return true;
    });

    const byPath = new Map();
    for (const entry of entries) {
      const normalized = cleanPath(entry.name);
      if (!byPath.has(normalized)) byPath.set(normalized, entry);
      const lower = normalized.toLowerCase();
      if (!byPath.has(lower)) byPath.set(lower, entry);
    }

    const quaFiles = entries.filter(entry => /\.qua$/i.test(entry.name));
    if (!quaFiles.length) {
      throw new UserError('No .qua files were found inside this .qp. It does not look like a Quaver mapset.');
    }

    function findEntry(ref, baseDir) {
      if (!ref) return null;
      const raw = cleanPath(ref);
      if (!raw) return null;
      let decoded = raw;
      try { decoded = decodeURIComponent(raw); } catch (e) { /* mantém o original */ }
      const dir = baseDir ? baseDir.replace(/\/?$/, '/') : '';
      const candidates = [
        dir + raw,
        raw,
        raw.split('/').pop(),
        dir + decoded,
        decoded,
        decoded.split('/').pop()
      ];
      for (const candidate of candidates) {
        const key = cleanPath(candidate);
        if (!key) continue;
        const found = byPath.get(key) || byPath.get(key.toLowerCase());
        if (found) return found;
      }
      // Último recurso: compara apenas o nome do arquivo, sem diferenciar maiúsculas.
      const base = (decoded.split('/').pop() || '').toLowerCase();
      if (!base) return null;
      const matches = entries.filter(entry => {
        const lower = cleanPath(entry.name).toLowerCase();
        return lower === base || lower.endsWith('/' + base);
      });
      return matches.length ? matches[0] : null;
    }

    const charts = [];
    const skipped = [];
    let order = 0;

    for (const file of quaFiles) {
      const currentOrder = order++;
      let text;
      try {
        text = await file.async('string');
      } catch (e) {
        skipped.push(file.name);
        continue;
      }
      const parsed = parseQuaText(text, file.name);
      if (!parsed) {
        skipped.push(file.name);
        continue;
      }
      const quaPath = cleanPath(file.name);
      const quaDir = quaPath.includes('/') ? quaPath.replace(/\/[^/]*$/, '') : '';
      const audioEntry = findEntry(parsed.audioFile, quaDir);
      const backgroundEntry = findEntry(parsed.backgroundFile, quaDir);
      charts.push({
        ...parsed,
        uid: `c${currentOrder}_${charts.length}`,
        order: currentOrder,
        quaFile: quaPath,
        audioEntry,
        backgroundEntry,
        audioKey: audioEntry ? cleanPath(audioEntry.name).toLowerCase() : null
      });
    }

    if (!charts.length) {
      throw new UserError('The .qua files in this archive have no playable notes or are corrupted.' + (skipped.length ? ` (${skipped.length} skipped)` : ''));
    }

    // 4K primeiro, depois 7K; dentro de cada modo, mais fácil primeiro.
    charts.sort((a, b) => a.laneCount - b.laneCount || a.noteCount - b.noteCount || a.order - b.order);

    const first = charts[0];
    const modes = Array.from(new Set(charts.map(chart => chart.laneCount))).sort((a, b) => a - b);

    return {
      fileName: fileName || 'mapset.qp',
      title: first.title,
      artist: first.artist,
      creator: first.creator,
      modes,
      charts,
      skipped,
      backgroundCache: new Map(),
      objectUrls: []
    };
  }

  return { parse };
})();
