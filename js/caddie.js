// "Given a target carry, recommend a club and aim offset."
(function (global) {
  'use strict';

  // Prefer a club whose mean carry is at or just above target (so you can
  // swing within yourself) — but if the nearest under-club is much closer
  // than the over-club, pick the under-club.
  function recommend(clubStats, targetYds) {
    const candidates = clubStats
      .filter(c => c.carry.mean != null && c.n >= 3)
      .map(c => ({ ...c, diff: c.carry.mean - targetYds }));

    if (candidates.length === 0) return null;

    const overs = candidates.filter(c => c.diff >= 0).sort((a, b) => a.diff - b.diff);
    const unders = candidates.filter(c => c.diff < 0).sort((a, b) => b.diff - a.diff);

    let pick;
    let alt = null;
    if (overs.length === 0) {
      pick = unders[0];
    } else if (unders.length === 0) {
      pick = overs[0];
    } else {
      // If the closest under-club is meaningfully closer than the over-club,
      // pick it; otherwise prefer the over-club so a slight mishit still
      // gets there.
      if (Math.abs(unders[0].diff) + 2 < overs[0].diff) {
        pick = unders[0];
        alt = overs[0];
      } else {
        pick = overs[0];
        alt = unders[0];
      }
    }

    // Detect a "gap" — target falls more than ~10 yds from any club's
    // mean carry.
    const closest = candidates.slice().sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff))[0];
    const inGap = Math.abs(closest.diff) > 10;

    return {
      pick,
      alt,
      target: targetYds,
      inGap,
    };
  }

  global.GolfCaddie = { recommend };
})(window);