// Rendering: summary table, dispersion scatter, gap chart, caddie result.
(function (global) {
  'use strict';

  // Distinct color palette for clubs.
  const PALETTE = [
    '#4ade80', '#60a5fa', '#f59e0b', '#f472b6', '#a78bfa',
    '#22d3ee', '#fb7185', '#facc15', '#34d399', '#818cf8',
    '#fb923c', '#e879f9', '#2dd4bf', '#fbbf24', '#93c5fd',
    '#fca5a5', '#86efac', '#c084fc', '#f9a8d4', '#5eead4',
    '#fdba74',
  ];

  let colorByClub = {};
  function colorFor(club, allClubs) {
    if (!colorByClub[club]) {
      const i = allClubs.indexOf(club);
      colorByClub[club] = PALETTE[(i >= 0 ? i : Object.keys(colorByClub).length) % PALETTE.length];
    }
    return colorByClub[club];
  }
  function resetColors() { colorByClub = {}; }

  function fmt(v, digits = 1) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    return v.toFixed(digits);
  }
  function signed(v, digits = 1) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(digits);
  }
  function lateralLabel(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const abs = Math.abs(v).toFixed(1);
    if (Math.abs(v) < 0.5) return '~0';
    return `${abs} ${v < 0 ? 'L' : 'R'}`;
  }
  function aimLabel(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    if (Math.abs(v) < 0.5) return 'On target';
    return `Aim ${Math.abs(v).toFixed(1)} yds ${v < 0 ? 'L' : 'R'}`;
  }

  function renderSummary(clubStats) {
    const tbody = document.querySelector('#summary-table tbody');
    tbody.innerHTML = '';
    if (clubStats.length === 0) return;

    for (const c of clubStats) {
      const tr = document.createElement('tr');
      const lowN = c.n < 10;
      const enoughForAim = c.aim.enoughData;
      const conf = c.aim.confidence;
      const confClass = conf === 'Tight' ? 'good' : conf === 'Wide' ? 'bad' : conf === 'Medium' ? 'warn' : '';

      tr.innerHTML = `
        <td><strong>${c.club}</strong></td>
        <td class="${lowN ? 'warn' : ''}">${c.n}${lowN ? ' ⚠' : ''}</td>
        <td>${fmt(c.carry.mean)}</td>
        <td>${fmt(c.carry.p10)}–${fmt(c.carry.p90)}</td>
        <td>${fmt(c.carry.sd)}</td>
        <td>${fmt(c.total.mean)}</td>
        <td>${fmt(c.rollout)}</td>
        <td>${lateralLabel(c.lateral.mean)}</td>
        <td class="${confClass}">${fmt(c.lateral.sd)}</td>
        <td>${enoughForAim ? aimLabel(c.aim.offset) : '—'}${conf ? ` <span class="${confClass}">(${conf})</span>` : ''}</td>
        <td>${c.shape ? c.shape.dominant : '—'}</td>
        <td>${fmt(c.smash.mean, 2)}</td>
        <td>${c._mishits ?? 0}</td>
        <td><button class="row-toggle" data-club="${c.club}">More</button></td>
      `;
      tbody.appendChild(tr);

      const adv = document.createElement('tr');
      adv.className = 'advanced hidden';
      adv.dataset.advFor = c.club;
      adv.innerHTML = `
        <td colspan="14">
          Ball speed ${fmt(c.ballSpeed.mean)} ± ${fmt(c.ballSpeed.sd)} mph ·
          Club speed ${fmt(c.clubSpeed.mean)} ± ${fmt(c.clubSpeed.sd)} mph ·
          Launch ${fmt(c.launchAngle.mean)}° ± ${fmt(c.launchAngle.sd)}° ·
          Spin ${fmt(c.spin.mean, 0)} ± ${fmt(c.spin.sd, 0)} rpm ·
          Apex ${fmt(c.apex.mean)} ft ·
          Shape ${c.shape ? `${Math.round(c.shape.drawPct*100)}% draw / ${Math.round(c.shape.straightPct*100)}% straight / ${Math.round(c.shape.fadePct*100)}% fade` : '—'}
        </td>
      `;
      tbody.appendChild(adv);
    }

    tbody.querySelectorAll('.row-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const club = btn.dataset.club;
        const row = tbody.querySelector(`tr.advanced[data-adv-for="${CSS.escape(club)}"]`);
        if (row) row.classList.toggle('hidden');
        btn.textContent = row && !row.classList.contains('hidden') ? 'Less' : 'More';
      });
    });
  }

  let dispersionChart = null;
  function renderDispersion(clubStats) {
    const ctx = document.getElementById('dispersion-chart').getContext('2d');
    const allClubs = clubStats.map(c => c.club);

    const datasets = [];
    for (const c of clubStats) {
      const color = colorFor(c.club, allClubs);
      datasets.push({
        label: c.club,
        data: c.shots
          .filter(s => Number.isFinite(s.carry) && Number.isFinite(s.carrySide))
          .map(s => ({ x: s.carrySide, y: s.carry })),
        backgroundColor: color,
        borderColor: color,
        pointRadius: 3,
        pointHoverRadius: 5,
        type: 'scatter',
      });
      if (c.ellipse) {
        datasets.push({
          label: `${c.club} 90%`,
          data: c.ellipse.points,
          borderColor: color,
          backgroundColor: color + '22',
          borderWidth: 1.5,
          borderDash: [4, 4],
          pointRadius: 0,
          showLine: true,
          fill: false,
          type: 'line',
          // Hide from legend — legend already shows the club color.
          legend: { display: false },
        });
      }
    }

    if (dispersionChart) dispersionChart.destroy();
    dispersionChart = new Chart(ctx, {
      type: 'scatter',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: {
            labels: {
              color: '#e6edf3',
              filter: (item) => !/ 90%$/.test(item.text),
            },
        },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.x.toFixed(1)} side, ${ctx.parsed.y.toFixed(1)} carry`,
            },
          },
        },
        scales: {
          x: {
            title: { display: true, text: 'Offline (yds) — left ←  → right', color: '#8b97a3' },
            grid: { color: '#2a323b' },
            ticks: { color: '#8b97a3' },
          },
          y: {
            title: { display: true, text: 'Carry (yds)', color: '#8b97a3' },
            grid: { color: '#2a323b' },
            ticks: { color: '#8b97a3' },
          },
        },
      },
    });
  }

  let gapChart = null;
  function renderGaps(clubStats, gaps) {
    const ctx = document.getElementById('gap-chart').getContext('2d');
    const sorted = clubStats
      .filter(c => c.carry.mean != null)
      .slice()
      .sort((a, b) => b.carry.mean - a.carry.mean);

    const labels = sorted.map(c => c.club);
    const ranges = sorted.map(c => [c.carry.p10 ?? c.carry.mean, c.carry.p90 ?? c.carry.mean]);
    const means = sorted.map(c => c.carry.mean);
    const colors = sorted.map(c => colorFor(c.club, labels));

    const gapClubs = new Set();
    gaps.forEach(g => { gapClubs.add(g.from); gapClubs.add(g.to); });
    const borderColors = sorted.map(c => gapClubs.has(c.club) ? '#ef4444' : '#2a323b');

    if (gapChart) gapChart.destroy();
    gapChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'p10–p90 carry',
            data: ranges,
            backgroundColor: colors.map(c => c + '55'),
            borderColor: borderColors,
            borderWidth: borderColors.map(c => c === '#ef4444' ? 2 : 1),
          },
          {
            label: 'Mean carry',
            data: means.map((m, i) => ({ x: m, y: labels[i] })),
            backgroundColor: '#e6edf3',
            borderColor: '#e6edf3',
            pointRadius: 4,
            type: 'scatter',
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: { labels: { color: '#e6edf3' } },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                if (ctx.dataset.label === 'Mean carry') {
                  return `Mean: ${ctx.parsed.x.toFixed(1)} yds`;
                }
                const [lo, hi] = ctx.raw;
                return `${lo.toFixed(1)} – ${hi.toFixed(1)} yds`;
              },
            },
          },
        },
        scales: {
          x: {
            title: { display: true, text: 'Carry (yds)', color: '#8b97a3' },
            grid: { color: '#2a323b' },
            ticks: { color: '#8b97a3' },
          },
          y: { grid: { color: '#2a323b' }, ticks: { color: '#e6edf3' } },
        },
      },
    });

    const ul = document.getElementById('gap-warnings');
    ul.innerHTML = '';
    for (const g of gaps) {
      const li = document.createElement('li');
      li.textContent = `${g.gap.toFixed(1)} yd gap between ${g.from} (${g.fromCarry.toFixed(1)}) and ${g.to} (${g.toCarry.toFixed(1)})`;
      ul.appendChild(li);
    }
  }

  function renderCaddie(result) {
    const box = document.getElementById('caddie-result');
    if (!result) {
      box.classList.remove('show');
      return;
    }
    const { pick, alt, target, inGap } = result;
    const diff = pick.carry.mean - target;
    const overUnder = diff >= 0 ? `+${diff.toFixed(1)} yds long` : `${diff.toFixed(1)} yds short`;
    const aim = pick.aim.enoughData ? aimLabel(pick.aim.offset) : 'aim straight (not enough data)';
    const trust = `${fmt(pick.carry.p10)}–${fmt(pick.carry.p90)} yds`;
    const altLine = alt
      ? `<div class="detail">Alt: <strong>${alt.club}</strong> (${alt.carry.mean.toFixed(1)} yds mean)</div>`
      : '';
    const gapLine = inGap
      ? `<div class="gap">⚠ Target falls in a gap — closest club is ${Math.abs(diff).toFixed(1)} yds off. Consider a partial swing.</div>`
      : '';
    box.innerHTML = `
      <div class="pick">${pick.club} <span class="muted">→ ${target} yds</span></div>
      <div class="detail">Mean carry ${pick.carry.mean.toFixed(1)} yds (${overUnder}) · Trust ${trust} · ${aim}</div>
      ${altLine}
      ${gapLine}
    `;
    box.classList.add('show');
  }

  function renderClubFilter(allClubs, active, onChange) {
    const root = document.getElementById('club-filter');
    root.innerHTML = '';
    const make = (label, fn, cls = 'bulk') => {
      const b = document.createElement('button');
      b.className = cls;
      b.textContent = label;
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    };
    root.appendChild(make('All', () => onChange(new Set(allClubs))));
    root.appendChild(make('None', () => onChange(new Set())));
    for (const club of allClubs) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'club-chip' + (active.has(club) ? ' active' : '');
      chip.innerHTML = `${club}`;
      chip.addEventListener('click', () => {
        const next = new Set(active);
        if (next.has(club)) next.delete(club);
        else next.add(club);
        onChange(next);
      });
      root.appendChild(chip);
    }
  }

  global.GolfRender = {
    renderSummary,
    renderDispersion,
    renderGaps,
    renderCaddie,
    renderClubFilter,
    resetColors,
  };
})(window);