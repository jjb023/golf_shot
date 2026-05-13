// Garmin R10 CSV parser. Produces normalized Shot objects.
// Tolerates header casing/whitespace differences and skips junk rows.
(function (global) {
  'use strict';

  // Each field maps a normalized key to a list of acceptable header names
  // (lowercased, whitespace-collapsed). First match wins.
  const HEADER_MAP = {
    club:         ['club type', 'club', 'club name'],
    clubSpeed:    ['club speed', 'club head speed'],
    ballSpeed:    ['ball speed'],
    smash:        ['smash factor'],
    launchAngle:  ['launch angle'],
    launchDir:    ['launch direction'],
    spin:         ['spin rate', 'total spin'],
    spinAxis:     ['spin axis'],
    backspin:     ['backspin'],
    sidespin:     ['sidespin'],
    apex:         ['apex height', 'apex'],
    carry:        ['carry distance', 'carry'],
    carrySide:    ['carry deviation distance', 'carry side', 'carry offline'],
    carryAngle:   ['carry deviation angle'],
    total:        ['total distance', 'total'],
    totalSide:    ['total deviation distance', 'total side', 'total offline'],
    totalAngle:   ['total deviation angle'],
    attackAngle:  ['attack angle'],
    clubPath:     ['club path'],
    clubFace:     ['club face'],
    faceToPath:   ['face to path'],
  };

  // Canonical club names. Keys are normalized (lowercased, no extra spaces).
  const CLUB_ALIASES = {
    'driver': 'Driver', 'dr': 'Driver', '1 wood': 'Driver',
    '3 wood': '3 Wood', '3w': '3 Wood', 'three wood': '3 Wood',
    '4 wood': '4 Wood', '4w': '4 Wood',
    '5 wood': '5 Wood', '5w': '5 Wood',
    '7 wood': '7 Wood', '7w': '7 Wood',
    '2 hybrid': '2 Hybrid', '2h': '2 Hybrid',
    '3 hybrid': '3 Hybrid', '3h': '3 Hybrid', 'hybrid': '3 Hybrid',
    '4 hybrid': '4 Hybrid', '4h': '4 Hybrid',
    '5 hybrid': '5 Hybrid', '5h': '5 Hybrid',
    '2 iron': '2 Iron', '2i': '2 Iron',
    '3 iron': '3 Iron', '3i': '3 Iron',
    '4 iron': '4 Iron', '4i': '4 Iron',
    '5 iron': '5 Iron', '5i': '5 Iron',
    '6 iron': '6 Iron', '6i': '6 Iron',
    '7 iron': '7 Iron', '7i': '7 Iron',
    '8 iron': '8 Iron', '8i': '8 Iron',
    '9 iron': '9 Iron', '9i': '9 Iron',
    'pitching wedge': 'PW', 'pw': 'PW', 'p wedge': 'PW',
    'gap wedge': 'GW', 'gw': 'GW', 'a wedge': 'GW', 'aw': 'GW',
    'sand wedge': 'SW', 'sw': 'SW', 's wedge': 'SW',
    'lob wedge': 'LW', 'lw': 'LW', 'l wedge': 'LW',
  };

  // Display order for clubs from longest to shortest.
  const CLUB_ORDER = [
    'Driver', '3 Wood', '4 Wood', '5 Wood', '7 Wood',
    '2 Hybrid', '3 Hybrid', '4 Hybrid', '5 Hybrid',
    '2 Iron', '3 Iron', '4 Iron', '5 Iron', '6 Iron', '7 Iron',
    '8 Iron', '9 Iron', 'PW', 'GW', 'SW', 'LW',
  ];

  function normKey(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function canonicalClub(raw) {
    if (!raw) return null;
    const k = normKey(raw);
    if (CLUB_ALIASES[k]) return CLUB_ALIASES[k];
    // Loose fallback: try to match "<n> iron|wood|hybrid"
    const m = k.match(/^(\d+)\s*(iron|wood|hybrid|i|w|h)$/);
    if (m) {
      const n = m[1];
      const t = m[2].startsWith('i') ? 'Iron' : m[2].startsWith('w') ? 'Wood' : 'Hybrid';
      const cand = `${n} ${t}`;
      if (CLUB_ORDER.includes(cand)) return cand;
    }
    return raw.trim();
  }

  // Minimal CSV splitter that handles double-quoted fields with embedded commas.
  function splitCsvLine(line) {
    const out = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (inQ) {
        if (c === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else { inQ = false; }
        } else { cur += c; }
      } else {
        if (c === '"') inQ = true;
        else if (c === ',') { out.push(cur); cur = ''; }
        else cur += c;
      }
    }
    out.push(cur);
    return out;
  }

  function buildHeaderIndex(headerRow) {
    const lc = headerRow.map(normKey);
    const idx = {};
    for (const [key, aliases] of Object.entries(HEADER_MAP)) {
      for (const alias of aliases) {
        const i = lc.indexOf(alias);
        if (i >= 0) { idx[key] = i; break; }
      }
    }
    return idx;
  }

  function num(v) {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    if (s === '' || s === '-' || s.toLowerCase() === 'n/a') return null;
    // Garmin sometimes wraps with units like "152.3 yds"
    const m = s.match(/-?\d+(?:\.\d+)?/);
    if (!m) return null;
    const n = parseFloat(m[0]);
    return Number.isFinite(n) ? n : null;
  }

  function parseCsvText(text, sourceFile) {
    const warnings = [];
    // Strip BOM, normalize newlines.
    text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const lines = text.split('\n').filter(l => l.trim() !== '');
    if (lines.length < 2) {
      return { shots: [], warnings: [{ file: sourceFile, msg: 'No data rows found' }] };
    }

    // Find header row: first row with "club" cell. Some R10 exports have a
    // title/date line before the header.
    let headerIdx = -1;
    let header = null;
    for (let i = 0; i < Math.min(lines.length, 5); i++) {
      const cells = splitCsvLine(lines[i]);
      const hasClub = cells.some(c => normKey(c) === 'club type' || normKey(c) === 'club');
      if (hasClub) { headerIdx = i; header = cells; break; }
    }
    if (headerIdx < 0) {
      return { shots: [], warnings: [{ file: sourceFile, msg: 'Could not locate header row (need a "Club Type" column)' }] };
    }

    const idx = buildHeaderIndex(header);
    if (idx.club === undefined || idx.carry === undefined) {
      return { shots: [], warnings: [{ file: sourceFile, msg: 'Missing required columns (Club Type and Carry Distance)' }] };
    }

    const shots = [];
    let skipped = 0;
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const row = splitCsvLine(lines[i]);
      const clubRaw = row[idx.club];
      const carry = num(row[idx.carry]);
      if (!clubRaw || carry == null) { skipped++; continue; }

      const club = canonicalClub(clubRaw);
      const get = (k) => idx[k] !== undefined ? num(row[idx[k]]) : null;

      shots.push({
        club,
        carry,
        total:        get('total'),
        carrySide:    get('carrySide'),
        totalSide:    get('totalSide'),
        carryAngle:   get('carryAngle'),
        totalAngle:   get('totalAngle'),
        ballSpeed:    get('ballSpeed'),
        clubSpeed:    get('clubSpeed'),
        smash:        get('smash'),
        launchAngle:  get('launchAngle'),
        launchDir:    get('launchDir'),
        spin:         get('spin'),
        spinAxis:     get('spinAxis'),
        backspin:     get('backspin'),
        sidespin:     get('sidespin'),
        apex:         get('apex'),
        attackAngle:  get('attackAngle'),
        clubPath:     get('clubPath'),
        clubFace:     get('clubFace'),
        faceToPath:   get('faceToPath'),
        sourceFile,
      });
    }

    if (skipped > 0) {
      warnings.push({ file: sourceFile, msg: `Skipped ${skipped} row(s) with missing club or carry` });
    }
    return { shots, warnings };
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(new Error(`Failed to read ${file.name}`));
      r.onload = () => resolve(r.result);
      r.readAsText(file);
    });
  }

  async function parseFiles(fileList) {
    const allShots = [];
    const warnings = [];
    for (const f of fileList) {
      try {
        const text = await readFile(f);
        const { shots, warnings: w } = parseCsvText(text, f.name);
        if (shots.length === 0 && w.length === 0) {
          warnings.push({ file: f.name, msg: 'No shots parsed', error: true });
        }
        allShots.push(...shots);
        warnings.push(...w);
      } catch (e) {
        warnings.push({ file: f.name, msg: e.message || String(e), error: true });
      }
    }
    return { shots: allShots, warnings };
  }

  global.GolfParser = {
    parseCsvText,
    parseFiles,
    canonicalClub,
    CLUB_ORDER,
  };
})(window);