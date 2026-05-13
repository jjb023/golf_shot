// Entry point: wires UI events to parser/stats/render.
(function () {
  'use strict';

  const state = {
    allShots: [],
    fileNames: [],
    includeMishits: false,
    activeClubs: new Set(),
    mishitsByClub: {},
  };

  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  const fileList = document.getElementById('file-list');
  const warningsBox = document.getElementById('parse-warnings');
  const includeMishitsToggle = document.getElementById('include-mishits');

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files.length) {
      handleFiles(e.dataTransfer.files);
    }
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length) handleFiles(fileInput.files);
  });

  includeMishitsToggle.addEventListener('change', () => {
    state.includeMishits = includeMishitsToggle.checked;
    recompute();
  });

  document.getElementById('caddie-go').addEventListener('click', runCaddie);
  document.getElementById('caddie-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runCaddie();
  });

  async function handleFiles(fileListIn) {
    warningsBox.innerHTML = '';
    const { shots, warnings } = await GolfParser.parseFiles(Array.from(fileListIn));
    state.allShots.push(...shots);
    for (const f of fileListIn) state.fileNames.push(f.name);
    renderFileList();
    renderWarnings(warnings);
    GolfRender.resetColors();
    // New data: default to all clubs active.
    state.activeClubs = new Set(); // will be repopulated in recompute
    recompute(true);
  }

  function renderFileList() {
    fileList.innerHTML = '';
    for (const n of state.fileNames) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = n;
      fileList.appendChild(chip);
    }
  }

  function renderWarnings(warnings) {
    if (!warnings || warnings.length === 0) return;
    for (const w of warnings) {
      const div = document.createElement('div');
      div.className = w.error ? 'err' : '';
      div.textContent = `${w.file}: ${w.msg}`;
      warningsBox.appendChild(div);
    }
  }

  function recompute(resetActiveClubs = false) {
    if (state.allShots.length === 0) return;

    document.getElementById('controls').classList.remove('hidden');
    document.getElementById('summary').classList.remove('hidden');
    document.getElementById('dispersion').classList.remove('hidden');
    document.getElementById('gaps').classList.remove('hidden');
    document.getElementById('caddie').classList.remove('hidden');

    // Outlier filter (per club) on full dataset
    const filtered = state.includeMishits
      ? { kept: state.allShots, dropped: [] }
      : GolfOutliers.filterPerClub(state.allShots);

    // Count mishits per club for the summary
    state.mishitsByClub = {};
    for (const s of filtered.dropped) {
      state.mishitsByClub[s.club] = (state.mishitsByClub[s.club] || 0) + 1;
    }

    const detectedClubs = Array.from(new Set(filtered.kept.map(s => s.club)));
    // Sort detected clubs by canonical order
    detectedClubs.sort((a, b) => {
      const order = GolfParser.CLUB_ORDER;
      const ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b);
    });

    if (resetActiveClubs || state.activeClubs.size === 0) {
      state.activeClubs = new Set(detectedClubs);
    } else {
      // Drop any active clubs no longer present
      for (const c of Array.from(state.activeClubs)) {
        if (!detectedClubs.includes(c)) state.activeClubs.delete(c);
      }
    }

    GolfRender.renderClubFilter(detectedClubs, state.activeClubs, (next) => {
      state.activeClubs = next;
      recompute(false);
    });

    const visibleShots = filtered.kept.filter(s => state.activeClubs.has(s.club));
    document.getElementById('shot-count').textContent = String(filtered.kept.length);
    const totalMishits = filtered.dropped.length;
    document.getElementById('mishit-count').textContent =
      totalMishits > 0 ? ` · ${totalMishits} mishit(s) filtered` : '';

    const clubStats = GolfStats.perClub(visibleShots);
    // Attach mishit counts for the table
    for (const c of clubStats) c._mishits = state.mishitsByClub[c.club] || 0;

    const gaps = GolfStats.gapAnalysis(clubStats, 15);

    GolfRender.renderSummary(clubStats);
    GolfRender.renderDispersion(clubStats);
    GolfRender.renderGaps(clubStats, gaps);

    // Re-run caddie if a value is present
    runCaddie(false);

    // Cache for caddie
    state._allClubStats = GolfStats.perClub(filtered.kept);
  }

  function runCaddie(showError = true) {
    const input = document.getElementById('caddie-input');
    const v = parseFloat(input.value);
    if (!Number.isFinite(v) || v <= 0) {
      if (showError && input.value !== '') {
        const box = document.getElementById('caddie-result');
        box.innerHTML = `<div class="detail">Enter a positive yardage.</div>`;
        box.classList.add('show');
      }
      return;
    }
    if (!state._allClubStats || state._allClubStats.length === 0) return;
    const result = GolfCaddie.recommend(state._allClubStats, v);
    GolfRender.renderCaddie(result);
  }
})();