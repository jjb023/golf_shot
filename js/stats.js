// Per-club statistics: distance summaries, dispersion, aim recommendation.
(function (global) {
  'use strict';

  const CLUB_ORDER = global.GolfParser.CLUB_ORDER;

  function cleanNums(arr) {
    return arr.filter(v => v !== null && v !== undefined && Number.isFinite(v));
  }

  function mean(arr) {
    const a = cleanNums(arr);
    if (a.length === 0) return null;
    return a.reduce((s, v) => s + v, 0) / a.length;
  }

  function stdev(arr) {
    const a = cleanNums(arr);
    if (a.length < 2) return null;
    const m = mean(a);
    const v = a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1);
    return Math.sqrt(v);
  }

  function quantile(arr, q) {
    const a = cleanNums(arr).slice().sort((x, y) => x - y);
    if (a.length === 0) return null;
    if (a.length === 1) return a[0];
    const pos = (a.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return a[lo];
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }

  function median(arr) { return quantile(arr, 0.5); }

  // Aim confidence thresholds (lateral SD in yds). Driver/woods get looser
  // thresholds than wedges because a 6-yd SD on a wedge is awful but normal
  // on a driver.
  const SD_THRESHOLDS = {
    long:   { tight: 6,  medium: 12 }, // Driver, woods, hybrids
    mid:    { tight: 4,  medium: 8  }, // 4i-7i
    short:  { tight: 3,  medium: 6  }, // 8i, 9i
    wedge:  { tight: 2.5, medium: 5 }, // PW, GW, SW, LW
  };

  function clubCategory(club) {
    if (/Wedge|^PW$|^GW$|^SW$|^LW$/.test(club)) return 'wedge';
    if (/^8 Iron$|^9 Iron$/.test(club)) return 'short';
    if (/Iron$/.test(club)) return 'mid';
    return 'long';
  }

  function aimConfidence(club, lateralSd) {
    if (lateralSd == null) return null;
    const cat = clubCategory(club);
    const t = SD_THRESHOLDS[cat];
    if (lateralSd <= t.tight) return 'Tight';
    if (lateralSd <= t.medium) return 'Medium';
    return 'Wide';
  }

  function shotShape(shots) {
    // % draw/straight/fade by sign of carrySide, with "straight" being
    // shots inside one quarter of the lateral SD on either side.
    const sides = cleanNums(shots.map(s => s.carrySide));
    if (sides.length === 0) return null;
    const sd = stdev(sides) ?? 0;
    const band = Math.max(sd * 0.25, 1); // at least 1 yd to count as straight
    let draw = 0, straight = 0, fade = 0;
    for (const v of sides) {
      if (v < -band) draw++;
      else if (v > band) fade++;
      else straight++;
    }
    const n = sides.length;
    return {
      drawPct: draw / n,
      straightPct: straight / n,
      fadePct: fade / n,
      // Dominant tendency for the table cell.
      dominant: draw > fade && draw > straight ? 'Draw'
              : fade > draw && fade > straight ? 'Fade'
              : 'Straight',
    };
  }

  // Build the 2D 90% confidence ellipse for (carrySide, carry) assuming a
  // bivariate normal distribution. Returns ellipse parameters for rendering.
  // Chi-squared 2-DOF: 90% -> 4.605, 80% -> 3.219, 95% -> 5.991.
  function dispersionEllipse(shots, confidence = 0.9) {
    const pts = shots
      .filter(s => Number.isFinite(s.carry) && Number.isFinite(s.carrySide))
      .map(s => [s.carrySide, s.carry]);
    if (pts.length < 5) return null;
    const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of pts) {
      const dx = x - mx, dy = y - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
    const n = pts.length - 1;
    sxx /= n; syy /= n; sxy /= n;

    // Eigenvalues of [[sxx, sxy], [sxy, syy]]
    const tr = sxx + syy;
    const det = sxx * syy - sxy * sxy;
    const disc = Math.max(0, (tr / 2) ** 2 - det);
    const root = Math.sqrt(disc);
    const lam1 = tr / 2 + root;
    const lam2 = tr / 2 - root;

    const chi = confidence === 0.8 ? 3.219 : confidence === 0.95 ? 5.991 : 4.605;
    const a = Math.sqrt(Math.max(lam1, 0) * chi); // semi-major
    const b = Math.sqrt(Math.max(lam2, 0) * chi); // semi-minor
    // Angle of major axis (radians) from x-axis
    const theta = Math.atan2(2 * sxy, sxx - syy) / 2;

    // Sample 60 points around the ellipse for chart rendering
    const points = [];
    const steps = 60;
    const cos = Math.cos(theta), sin = Math.sin(theta);
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * 2 * Math.PI;
      const x0 = a * Math.cos(t);
      const y0 = b * Math.sin(t);
      points.push({ x: mx + x0 * cos - y0 * sin, y: my + x0 * sin + y0 * cos });
    }
    return { cx: mx, cy: my, a, b, theta, points };
  }

  function perClub(shots) {
    const groups = {};
    for (const s of shots) (groups[s.club] ||= []).push(s);

    const results = [];
    for (const club of Object.keys(groups)) {
      const cs = groups[club];
      const carry = cs.map(s => s.carry);
      const total = cs.map(s => s.total);
      const side = cs.map(s => s.carrySide);
      const totalSide = cs.map(s => s.totalSide);

      const carryMean = mean(carry);
      const totalMean = mean(total);
      const lateralMean = mean(side);
      const lateralSd = stdev(side);

      results.push({
        club,
        n: cs.length,
        carry: {
          mean: carryMean,
          median: median(carry),
          sd: stdev(carry),
          p10: quantile(carry, 0.10),
          p90: quantile(carry, 0.90),
        },
        total: {
          mean: totalMean,
          sd: stdev(total),
        },
        rollout: totalMean != null && carryMean != null ? totalMean - carryMean : null,
        lateral: {
          mean: lateralMean,
          sd: lateralSd,
          totalMean: mean(totalSide),
        },
        aim: {
          offset: lateralMean != null ? -lateralMean : null,
          confidence: aimConfidence(club, lateralSd),
          enoughData: cs.length >= 5,
        },
        shape: shotShape(cs),
        smash: { mean: mean(cs.map(s => s.smash)), sd: stdev(cs.map(s => s.smash)) },
        ballSpeed: { mean: mean(cs.map(s => s.ballSpeed)), sd: stdev(cs.map(s => s.ballSpeed)) },
        clubSpeed: { mean: mean(cs.map(s => s.clubSpeed)), sd: stdev(cs.map(s => s.clubSpeed)) },
        launchAngle: { mean: mean(cs.map(s => s.launchAngle)), sd: stdev(cs.map(s => s.launchAngle)) },
        spin: { mean: mean(cs.map(s => s.spin)), sd: stdev(cs.map(s => s.spin)) },
        apex: { mean: mean(cs.map(s => s.apex)), sd: stdev(cs.map(s => s.apex)) },
        ellipse: dispersionEllipse(cs, 0.9),
        shots: cs,
      });
    }

    // Sort by canonical club order, then by mean carry descending for
    // anything not in the canonical list.
    results.sort((a, b) => {
      const ia = CLUB_ORDER.indexOf(a.club);
      const ib = CLUB_ORDER.indexOf(b.club);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return (b.carry.mean ?? 0) - (a.carry.mean ?? 0);
    });
    return results;
  }

  // Find adjacent-club gaps in mean carry > threshold.
  function gapAnalysis(clubStats, threshold = 15) {
    const sorted = clubStats
      .filter(c => c.carry.mean != null)
      .slice()
      .sort((a, b) => b.carry.mean - a.carry.mean);
    const gaps = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const diff = sorted[i].carry.mean - sorted[i + 1].carry.mean;
      if (diff > threshold) {
        gaps.push({
          from: sorted[i].club,
          to: sorted[i + 1].club,
          fromCarry: sorted[i].carry.mean,
          toCarry: sorted[i + 1].carry.mean,
          gap: diff,
        });
      }
    }
    return gaps;
  }

  global.GolfStats = {
    perClub,
    gapAnalysis,
    mean, stdev, median, quantile,
    dispersionEllipse, aimConfidence,
  };
})(window);
