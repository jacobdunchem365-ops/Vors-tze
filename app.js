(() => {
  'use strict';

  const STORAGE_KEY = 'vorsaetze_pwa_v2';
  const CATEGORIES = ['Gesundheit', 'Lernen', 'Finanzen', 'Alltag', 'Persönlich'];
  const RING_CIRCUMFERENCE = 2 * Math.PI * 23; // ~144.51

  // Determine target year: in December, default to upcoming year (e.g. 2027)
  const now = new Date();
  const TARGET_YEAR = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();

  function formatDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getISOWeekKey(date) {
    const temp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = temp.getUTCDay() || 7;
    temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((temp - yearStart) / 86400000) + 1) / 7);
    return `${temp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  function getTodayKey() {
    return formatDateKey(new Date());
  }

  function getThisWeekKey() {
    return getISOWeekKey(new Date());
  }

  function uid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return `id_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function createSampleResolutions() {
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const twoDaysAgo = new Date(today);
    twoDaysAgo.setDate(today.getDate() - 2);

    return [
      {
        id: uid(),
        title: '12 Bücher lesen',
        note: 'Ein Buch pro Monat, ganz ohne Druck',
        type: 'counter',
        category: 'Lernen',
        current: 2,
        target: 12,
        step: 1,
        unit: 'Bücher',
        createdAt: Date.now() - 300000,
      },
      {
        id: uid(),
        title: '20 Min. an die frische Luft',
        note: 'Spaziergang statt Handy-Scrollen',
        type: 'streak',
        category: 'Gesundheit',
        cadence: 'daily',
        history: [formatDateKey(twoDaysAgo), formatDateKey(yesterday)],
        createdAt: Date.now() - 200000,
      },
      {
        id: uid(),
        title: 'Steuererklärung erledigen',
        note: 'Bis Ende Mai abhaken',
        type: 'checklist',
        category: 'Finanzen',
        done: false,
        createdAt: Date.now() - 100000,
      },
    ];
  }

  // State
  let state = loadState();
  let activeCategory = 'Alle';
  let editingId = null;
  let editorType = 'checklist';
  let editorCadence = 'daily';
  let editorCategory = CATEGORIES[0];
  let deleteConfirmTimer = null;
  let toastTimer = null;
  let undoCallback = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.items)) {
          return {
            items: parsed.items,
            hideCompleted: Boolean(parsed.hideCompleted),
          };
        }
      }
    } catch (_) {
      // ignore corrupted storage
    }
    return {
      items: [],
      hideCompleted: false,
    };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      showToast('Speichern fehlgeschlagen');
    }
  }

  // DOM refs
  const el = {
    yearCountdown: document.getElementById('yearCountdown'),
    yearLabel: document.getElementById('yearLabel'),
    ringProgress: document.getElementById('ringProgress'),
    overallPercent: document.getElementById('overallPercent'),
    summaryHeadline: document.getElementById('summaryHeadline'),
    summaryStats: document.getElementById('summaryStats'),
    statDone: document.getElementById('statDone'),
    statStreaks: document.getElementById('statStreaks'),
    statBestStreak: document.getElementById('statBestStreak'),
    categoryFilters: document.getElementById('categoryFilters'),
    resolutionList: document.getElementById('resolutionList'),
    emptyState: document.getElementById('emptyState'),
    emptyTitle: document.getElementById('emptyTitle'),
    emptyText: document.getElementById('emptyText'),
    addBtn: document.getElementById('addBtn'),
    menuBtn: document.getElementById('menuBtn'),

    editorOverlay: document.getElementById('editorOverlay'),
    editorTitle: document.getElementById('editorTitle'),
    closeEditorBtn: document.getElementById('closeEditorBtn'),
    form: document.getElementById('resolutionForm'),
    titleInput: document.getElementById('titleInput'),
    noteInput: document.getElementById('noteInput'),
    typeSelector: document.getElementById('typeSelector'),
    counterFields: document.getElementById('counterFields'),
    targetInput: document.getElementById('targetInput'),
    stepInput: document.getElementById('stepInput'),
    unitInput: document.getElementById('unitInput'),
    currentInput: document.getElementById('currentInput'),
    streakFields: document.getElementById('streakFields'),
    cadenceSelector: document.getElementById('cadenceSelector'),
    categorySelector: document.getElementById('categorySelector'),
    deleteBtn: document.getElementById('deleteBtn'),

    menuOverlay: document.getElementById('menuOverlay'),
    closeMenuBtn: document.getElementById('closeMenuBtn'),
    toggleCompletedBtn: document.getElementById('toggleCompletedBtn'),
    hideCompletedState: document.getElementById('hideCompletedState'),
    exportBtn: document.getElementById('exportBtn'),
    importBtn: document.getElementById('importBtn'),
    importFileInput: document.getElementById('importFileInput'),
    seedBtn: document.getElementById('seedBtn'),
    clearAllBtn: document.getElementById('clearAllBtn'),

    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toastMessage'),
    toastAction: document.getElementById('toastAction'),
  };

  // Calculations
  function isStreakCompletedNow(item) {
    const history = Array.isArray(item.history) ? item.history : [];
    const key = item.cadence === 'weekly' ? getThisWeekKey() : getTodayKey();
    return history.includes(key);
  }

  function computeStreak(item) {
    const set = new Set(Array.isArray(item.history) ? item.history : []);
    if (set.size === 0) return 0;

    let streak = 0;
    const cursor = new Date();

    if (item.cadence === 'weekly') {
      if (!set.has(getISOWeekKey(cursor))) {
        cursor.setDate(cursor.getDate() - 7);
      }
      while (set.has(getISOWeekKey(cursor))) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 7);
      }
    } else {
      if (!set.has(formatDateKey(cursor))) {
        cursor.setDate(cursor.getDate() - 1);
      }
      while (set.has(formatDateKey(cursor))) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
      }
    }
    return streak;
  }

  function getItemProgress(item) {
    if (item.type === 'checklist') {
      return item.done ? 1 : 0;
    }
    if (item.type === 'counter') {
      const target = Math.max(1, Number(item.target) || 1);
      const current = Math.max(0, Number(item.current) || 0);
      return Math.min(1, current / target);
    }
    if (item.type === 'streak') {
      return isStreakCompletedNow(item) ? 1 : 0;
    }
    return 0;
  }

  function isItemDone(item) {
    if (item.type === 'checklist') return Boolean(item.done);
    if (item.type === 'counter') return (Number(item.current) || 0) >= Math.max(1, Number(item.target) || 1);
    return false;
  }

  function getRecentPeriods(cadence, count = 7) {
    const periods = [];
    const today = new Date();
    const dayLabels = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(today);
      if (cadence === 'weekly') {
        d.setDate(today.getDate() - i * 7);
        const key = getISOWeekKey(d);
        periods.push({
          key,
          label: `KW${key.split('-W')[1]}`,
          isToday: i === 0,
        });
      } else {
        d.setDate(today.getDate() - i);
        periods.push({
          key: formatDateKey(d),
          label: dayLabels[d.getDay()],
          isToday: i === 0,
        });
      }
    }
    return periods;
  }

  // Rendering
  function renderHeader() {
    el.yearLabel.textContent = String(TARGET_YEAR);
    document.title = `Vorsätze ${TARGET_YEAR}`;

    const today = new Date();
    const startOfTarget = new Date(TARGET_YEAR, 0, 1);
    const diffDays = Math.ceil((startOfTarget - today) / 86400000);

    if (today.getFullYear() < TARGET_YEAR) {
      if (diffDays === 1) {
        el.yearCountdown.textContent = `Morgen startet ${TARGET_YEAR}`;
      } else {
        el.yearCountdown.textContent = `Noch ${diffDays} Tage bis ${TARGET_YEAR}`;
      }
    } else {
      const startOfYear = new Date(today.getFullYear(), 0, 1);
      const dayOfYear = Math.floor((today - startOfYear) / 86400000) + 1;
      const isLeap = (today.getFullYear() % 4 === 0 && today.getFullYear() % 100 !== 0) || today.getFullYear() % 400 === 0;
      const totalDays = isLeap ? 366 : 365;
      el.yearCountdown.textContent = `Tag ${dayOfYear} von ${totalDays}`;
    }
  }

  function renderSummary() {
    const items = state.items;
    const total = items.length;
    const doneCount = items.filter(isItemDone).length;
    const streaksOpenToday = items.filter((i) => i.type === 'streak' && !isStreakCompletedNow(i)).length;
    const bestStreak = items.reduce((max, i) => (i.type === 'streak' ? Math.max(max, computeStreak(i)) : max), 0);

    const avg = total === 0
      ? 0
      : Math.round((items.reduce((sum, item) => sum + getItemProgress(item), 0) / total) * 100);

    const offset = RING_CIRCUMFERENCE * (1 - avg / 100);
    el.ringProgress.style.strokeDashoffset = String(offset);
    el.overallPercent.textContent = `${avg}%`;

    if (total === 0) {
      el.summaryHeadline.textContent = 'Bereit für dein Jahr';
      el.summaryStats.textContent = 'Füge deinen ersten Vorsatz hinzu';
    } else if (avg === 100) {
      el.summaryHeadline.textContent = 'Alles im grünen Bereich';
      el.summaryStats.textContent = `${total} ${total === 1 ? 'Vorsatz' : 'Vorsätze'} komplett erfüllt`;
    } else if (avg >= 60) {
      el.summaryHeadline.textContent = 'Starker Kurs';
      el.summaryStats.textContent = `${total} ${total === 1 ? 'Vorsatz' : 'Vorsätze'} · ${doneCount} erledigt`;
    } else {
      el.summaryHeadline.textContent = 'Schritt für Schritt';
      el.summaryStats.textContent = `${total} ${total === 1 ? 'Vorsatz' : 'Vorsätze'} · ${doneCount} erledigt`;
    }

    el.statDone.textContent = String(doneCount);
    el.statStreaks.textContent = String(streaksOpenToday);
    el.statBestStreak.textContent = String(bestStreak);
  }

  function renderFilters() {
    const used = new Set(state.items.map((i) => i.category).filter(Boolean));
    const chips = ['Alle', ...CATEGORIES.filter((c) => used.has(c))];

    if (!chips.includes(activeCategory)) {
      activeCategory = 'Alle';
    }

    el.categoryFilters.innerHTML = '';
    chips.forEach((cat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-chip${cat === activeCategory ? ' active' : ''}`;
      btn.textContent = cat;
      btn.addEventListener('click', () => {
        activeCategory = cat;
        renderFilters();
        renderList();
      });
      el.categoryFilters.appendChild(btn);
    });
  }

  function escapeHTML(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function createCheckSvg() {
    return `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-6.5"></path></svg>`;
  }

  function renderList() {
    let filtered = state.items.slice();
    if (activeCategory !== 'Alle') {
      filtered = filtered.filter((i) => i.category === activeCategory);
    }
    if (state.hideCompleted) {
      filtered = filtered.filter((i) => !isItemDone(i));
    }

    // Keep open items above completed ones, preserve creation order within group
    filtered.sort((a, b) => {
      const da = isItemDone(a) ? 1 : 0;
      const db = isItemDone(b) ? 1 : 0;
      if (da !== db) return da - db;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    el.resolutionList.innerHTML = '';

    if (filtered.length === 0) {
      el.emptyState.hidden = false;
      if (state.items.length === 0) {
        el.emptyTitle.textContent = 'Noch keine Vorsätze';
        el.emptyText.textContent = 'Tippe auf das Plus unten rechts, um deinen ersten Vorsatz anzulegen.';
      } else {
        el.emptyTitle.textContent = 'Nichts in dieser Ansicht';
        el.emptyText.textContent = 'Wechsle den Filter oder blende erledigte Vorsätze wieder ein.';
      }
      return;
    }

    el.emptyState.hidden = true;

    filtered.forEach((item) => {
      const li = document.createElement('li');
      const done = isItemDone(item);
      li.className = `card${done ? ' is-done' : ''}`;

      const top = document.createElement('div');
      top.className = 'card-top';

      if (item.type === 'checklist') {
        const checkBtn = document.createElement('button');
        checkBtn.type = 'button';
        checkBtn.className = `check-btn${item.done ? ' checked' : ''}`;
        checkBtn.setAttribute('aria-label', item.done ? 'Als offen markieren' : 'Als erledigt markieren');
        if (item.done) checkBtn.innerHTML = createCheckSvg();
        checkBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          toggleChecklist(item.id);
        });
        top.appendChild(checkBtn);
      }

      const body = document.createElement('div');
      body.className = 'card-body';
      body.addEventListener('click', () => openEditor(item.id));

      let metaHtml = '';
      if (item.category) {
        metaHtml += `<span class="tag">${escapeHTML(item.category)}</span>`;
      }
      if (item.type === 'streak') {
        const streak = computeStreak(item);
        const unitLabel = item.cadence === 'weekly'
          ? (streak === 1 ? 'Woche' : 'Wochen')
          : (streak === 1 ? 'Tag' : 'Tage');
        metaHtml += `<span class="tag tag-accent">${streak > 0 ? `Serie: ${streak} ${unitLabel}` : 'Starte deine Serie'}</span>`;
      }

      body.innerHTML = `
        <div class="card-title-row">
          <h3 class="card-title">${escapeHTML(item.title)}</h3>
        </div>
        ${item.note ? `<p class="card-note">${escapeHTML(item.note)}</p>` : ''}
        ${metaHtml ? `<div class="card-meta">${metaHtml}</div>` : ''}
      `;
      top.appendChild(body);
      li.appendChild(top);

      if (item.type === 'counter') {
        const target = Math.max(1, Number(item.target) || 1);
        const current = Math.max(0, Number(item.current) || 0);
        const step = Math.max(1, Number(item.step) || 1);
        const pct = Math.min(100, Math.round((current / target) * 100));
        const unit = item.unit ? ` ${item.unit}` : '';

        const counterRow = document.createElement('div');
        counterRow.className = 'counter-row';
        counterRow.innerHTML = `
          <div class="progress-bar-wrap">
            <div class="progress-stats">
              <span class="progress-value">${current} / ${target}${escapeHTML(unit)}</span>
              <span class="progress-pct">${pct}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${pct}%"></div>
            </div>
          </div>
          <div class="stepper">
            <button type="button" class="step-btn minus" aria-label="Weniger"${current <= 0 ? ' disabled' : ''}>−</button>
            <button type="button" class="step-btn plus" aria-label="Mehr">+</button>
          </div>
        `;
        counterRow.querySelector('.minus').addEventListener('click', (e) => {
          e.stopPropagation();
          adjustCounter(item.id, -step);
        });
        counterRow.querySelector('.plus').addEventListener('click', (e) => {
          e.stopPropagation();
          adjustCounter(item.id, step);
        });
        li.appendChild(counterRow);
      }

      if (item.type === 'streak') {
        const completedNow = isStreakCompletedNow(item);
        const historySet = new Set(Array.isArray(item.history) ? item.history : []);
        const periods = getRecentPeriods(item.cadence, item.cadence === 'weekly' ? 5 : 7);

        const streakRow = document.createElement('div');
        streakRow.className = 'streak-row';

        const dotsHtml = periods.map((p) => {
          const filled = historySet.has(p.key);
          return `
            <div class="dot-col">
              <span class="dot${filled ? ' filled' : ''}${p.isToday ? ' today' : ''}" title="${p.key}"></span>
              <span class="dot-label">${p.label}</span>
            </div>
          `;
        }).join('');

        const btnLabel = item.cadence === 'weekly'
          ? (completedNow ? 'Diese Woche ✓' : 'Erledigt')
          : (completedNow ? 'Heute ✓' : 'Heute erledigt');

        streakRow.innerHTML = `
          <div class="dots">${dotsHtml}</div>
          <button type="button" class="streak-checkin-btn${completedNow ? ' done' : ''}">${btnLabel}</button>
        `;
        streakRow.querySelector('.streak-checkin-btn').addEventListener('click', (e) => {
          e.stopPropagation();
          toggleStreakToday(item.id);
        });
        li.appendChild(streakRow);
      }

      el.resolutionList.appendChild(li);
    });
  }

  function renderAll() {
    renderHeader();
    renderSummary();
    renderFilters();
    renderList();
    el.hideCompletedState.textContent = state.hideCompleted ? 'An' : 'Aus';
  }

  // Actions
  function toggleChecklist(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    item.done = !item.done;
    saveState();
    renderAll();
    if (item.done) {
      showToast('Erledigt', () => {
        item.done = false;
        saveState();
        renderAll();
      });
    }
  }

  function adjustCounter(id, delta) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    const prev = Math.max(0, Number(item.current) || 0);
    const target = Math.max(1, Number(item.target) || 1);
    const next = Math.max(0, prev + delta);
    if (next === prev) return;
    item.current = next;
    saveState();
    renderAll();
    if (prev < target && next >= target) {
      showToast('Ziel erreicht!');
    }
  }

  function toggleStreakToday(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    if (!Array.isArray(item.history)) item.history = [];
    const key = item.cadence === 'weekly' ? getThisWeekKey() : getTodayKey();
    const idx = item.history.indexOf(key);
    if (idx >= 0) {
      item.history.splice(idx, 1);
    } else {
      item.history.push(key);
    }
    saveState();
    renderAll();
  }

  // Editor modal
  function renderCategoryChips() {
    el.categorySelector.innerHTML = '';
    CATEGORIES.forEach((cat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `form-chip${cat === editorCategory ? ' active' : ''}`;
      btn.textContent = cat;
      btn.addEventListener('click', () => {
        editorCategory = cat;
        renderCategoryChips();
      });
      el.categorySelector.appendChild(btn);
    });
  }

  function updateEditorTypeUI() {
    el.typeSelector.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.type === editorType);
    });
    el.counterFields.hidden = editorType !== 'counter';
    el.streakFields.hidden = editorType !== 'streak';
  }

  function updateCadenceUI() {
    el.cadenceSelector.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cadence === editorCadence);
    });
  }

  function resetDeleteConfirm() {
    clearTimeout(deleteConfirmTimer);
    el.deleteBtn.classList.remove('confirming');
    el.deleteBtn.textContent = 'Löschen';
  }

  function openEditor(id = null) {
    editingId = id;
    resetDeleteConfirm();

    if (id) {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      el.editorTitle.textContent = 'Vorsatz bearbeiten';
      el.titleInput.value = item.title || '';
      el.noteInput.value = item.note || '';
      editorType = item.type || 'checklist';
      editorCadence = item.cadence || 'daily';
      editorCategory = item.category || CATEGORIES[0];
      el.targetInput.value = String(item.target || 12);
      el.stepInput.value = String(item.step || 1);
      el.unitInput.value = item.unit || '';
      el.currentInput.value = String(item.current || 0);
      el.deleteBtn.hidden = false;
    } else {
      el.editorTitle.textContent = 'Neuer Vorsatz';
      el.titleInput.value = '';
      el.noteInput.value = '';
      editorType = 'checklist';
      editorCadence = 'daily';
      editorCategory = activeCategory !== 'Alle' ? activeCategory : CATEGORIES[0];
      el.targetInput.value = '12';
      el.stepInput.value = '1';
      el.unitInput.value = '';
      el.currentInput.value = '0';
      el.deleteBtn.hidden = true;
    }

    updateEditorTypeUI();
    updateCadenceUI();
    renderCategoryChips();
    el.editorOverlay.hidden = false;
    setTimeout(() => el.titleInput.focus(), 60);
  }

  function closeEditor() {
    el.editorOverlay.hidden = true;
    editingId = null;
    resetDeleteConfirm();
  }

  function handleSave(e) {
    e.preventDefault();
    const title = el.titleInput.value.trim();
    if (!title) {
      el.titleInput.focus();
      showToast('Bitte gib einen Vorsatz ein');
      return;
    }

    const note = el.noteInput.value.trim();
    const base = {
      title,
      note,
      type: editorType,
      category: editorCategory,
    };

    if (editorType === 'counter') {
      base.target = Math.max(1, parseInt(el.targetInput.value, 10) || 1);
      base.step = Math.max(1, parseInt(el.stepInput.value, 10) || 1);
      base.current = Math.max(0, parseInt(el.currentInput.value, 10) || 0);
      base.unit = el.unitInput.value.trim();
    } else if (editorType === 'streak') {
      base.cadence = editorCadence;
    }

    if (editingId) {
      const existing = state.items.find((i) => i.id === editingId);
      if (existing) {
        const preservedHistory = existing.history || [];
        const preservedDone = existing.done || false;
        Object.keys(existing).forEach((k) => {
          if (k !== 'id' && k !== 'createdAt') delete existing[k];
        });
        Object.assign(existing, base);
        if (existing.type === 'streak') existing.history = preservedHistory;
        if (existing.type === 'checklist') existing.done = preservedDone;
      }
      showToast('Aktualisiert');
    } else {
      const newItem = { id: uid(), createdAt: Date.now(), ...base };
      if (newItem.type === 'streak') newItem.history = [];
      if (newItem.type === 'checklist') newItem.done = false;
      state.items.push(newItem);
      showToast('Vorsatz gespeichert');
    }

    saveState();
    closeEditor();
    renderAll();
  }

  function handleDelete() {
    if (!editingId) return;
    if (!el.deleteBtn.classList.contains('confirming')) {
      el.deleteBtn.classList.add('confirming');
      el.deleteBtn.textContent = 'Wirklich löschen?';
      deleteConfirmTimer = setTimeout(resetDeleteConfirm, 3000);
      return;
    }

    const idx = state.items.findIndex((i) => i.id === editingId);
    if (idx === -1) return;
    const [removed] = state.items.splice(idx, 1);
    saveState();
    closeEditor();
    renderAll();

    showToast('Vorsatz gelöscht', () => {
      state.items.splice(idx, 0, removed);
      saveState();
      renderAll();
    });
  }

  // Menu actions
  function openMenu() {
    el.menuOverlay.hidden = false;
  }

  function closeMenu() {
    el.menuOverlay.hidden = true;
  }

  function exportBackup() {
    const payload = JSON.stringify({
      app: 'vorsaetze',
      year: TARGET_YEAR,
      exportedAt: new Date().toISOString(),
      items: state.items,
    }, null, 2);

    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vorsaetze-${TARGET_YEAR}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    closeMenu();
    showToast('Backup heruntergeladen');
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.items)) {
          throw new Error('Ungültiges Format');
        }
        state.items = parsed.items;
        saveState();
        closeMenu();
        renderAll();
        showToast(`${parsed.items.length} Vorsätze importiert`);
      } catch (_) {
        showToast('Datei konnte nicht gelesen werden');
      }
    };
    reader.readAsText(file);
  }

  // Toast
  function showToast(message, onUndo = null) {
    clearTimeout(toastTimer);
    undoCallback = onUndo;
    el.toastMessage.textContent = message;
    el.toastAction.hidden = !onUndo;
    el.toast.hidden = false;

    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
      undoCallback = null;
    }, onUndo ? 4000 : 2200);
  }

  // Event bindings
  el.addBtn.addEventListener('click', () => openEditor(null));
  el.closeEditorBtn.addEventListener('click', closeEditor);
  el.editorOverlay.addEventListener('click', (e) => {
    if (e.target === el.editorOverlay) closeEditor();
  });
  el.form.addEventListener('submit', handleSave);
  el.deleteBtn.addEventListener('click', handleDelete);

  el.typeSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    editorType = btn.dataset.type;
    updateEditorTypeUI();
  });

  el.cadenceSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    editorCadence = btn.dataset.cadence;
    updateCadenceUI();
  });

  el.menuBtn.addEventListener('click', openMenu);
  el.closeMenuBtn.addEventListener('click', closeMenu);
  el.menuOverlay.addEventListener('click', (e) => {
    if (e.target === el.menuOverlay) closeMenu();
  });

  el.toggleCompletedBtn.addEventListener('click', () => {
    state.hideCompleted = !state.hideCompleted;
    saveState();
    renderAll();
    closeMenu();
  });

  el.exportBtn.addEventListener('click', exportBackup);
  el.importBtn.addEventListener('click', () => el.importFileInput.click());
  el.importFileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) importBackup(file);
    e.target.value = '';
  });

  el.seedBtn.addEventListener('click', () => {
    state.items.push(...createSampleResolutions());
    saveState();
    renderAll();
    closeMenu();
    showToast('Beispiele hinzugefügt');
  });

  el.clearAllBtn.addEventListener('click', () => {
    if (state.items.length === 0) {
      closeMenu();
      return;
    }
    const backup = state.items.slice();
    state.items = [];
    saveState();
    renderAll();
    closeMenu();
    showToast('Alle Vorsätze gelöscht', () => {
      state.items = backup;
      saveState();
      renderAll();
    });
  });

  el.toastAction.addEventListener('click', () => {
    if (undoCallback) {
      const fn = undoCallback;
      undoCallback = null;
      el.toast.hidden = true;
      fn();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!el.editorOverlay.hidden) closeEditor();
      if (!el.menuOverlay.hidden) closeMenu();
    }
  });

  // Register Service Worker for offline PWA use
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  renderAll();
})();
