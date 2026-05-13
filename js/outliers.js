// Per-club mishit detection using Median Absolute Deviation on carry.
(function (global) {
  'use strict';

  function median(arr) {
    if (arr.length === 0) return null;
    const a = arr.slice().sort((x, y) => x - y);
    const n = a.length;
    return n % 2 ? a[(n - 1) >> 1] : (a[n / 2 - 1] + a[n / 2]) / 2;
  }

  // Returns { kept, dropped } arrays. A shot is a "mishit" only if BOTH:
  //   - it is more than `madThreshold` * MAD from the median, AND
  //   - it is more than `pctThreshold` of the median carry off.
  // The second condition prevents over-filtering when MAD is small from a
  // tight cluster of practice swings (common with small samples).
  function filterByMad(shots, madThreshold = 4.0, pctThreshold = 0.20) {
    if (shots.length < 5) return { kept: shots.slice(), dropped: [] };
    const carries = shots.map(s => s.carry);
    const med = median(carries);
    const absDevs = carries.map(c => Math.abs(c - med));
    const mad = median(absDevs);
    const denom = mad > 0 ? mad : 1e-9;
    const minAbs = Math.abs(med) * pctThreshold;
    const kept = [];
    const dropped = [];
    for (const s of shots) {
      const dev = Math.abs(s.carry - med);
      const score = dev / denom;
      if (score > madThreshold && dev > minAbs) dropped.push(s);
      else kept.push(s);
    }
    return { kept, dropped };
  }

  // Split shots by club, then run the MAD filter per club.
  function filterPerClub(shots) {
    const byClub = {};
    for (const s of shots) {
      (byClub[s.club] ||= []).push(s);
    }
    const kept = [];
    const dropped = [];
    for (const club of Object.keys(byClub)) {
      const r = filterByMad(byClub[club]);
      kept.push(...r.kept);
      dropped.push(...r.dropped);
    }
    return { kept, dropped };
  }

  global.GolfOutliers = { filterPerClub, filterByMad, median };
})(window);