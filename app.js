(() => {
  'use strict';

  // Keep STORAGE_KEY unchanged so existing user data on GitHub Pages is preserved!
  const STORAGE_KEY = 'vorsaetze_pwa_v2';
  const DEFAULT_CATEGORIES = ['Gesundheit', 'Lernen', 'Finanzen', 'Alltag', 'Persönlich'];
  const RING_CIRCUMFERENCE = 2 * Math.PI * 23; // ~144.51
  const MONTH_NAMES = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
  ];

  const now = new Date();
  const DEFAULT_YEAR = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();

  function formatDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatShortDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const day = d.getDate();
    const month = MONTH_NAMES[d.getMonth()].slice(0, 3);
    return `${day}. ${month}.`;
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

  // State (backward-compatible with existing vorsaetze_pwa_v2 data)
  let state = loadState();
  let activeCategory = 'Alle';
  let expandedSubtasks = new Set();
  let editingId = null;
  let editorType = 'checklist';
  let editorCadence = 'daily';
  let editorCategory = '';
  let editorPinned = false;
  let editorSubtasks = [];
  let deleteConfirmTimer = null;
  let toastTimer = null;
  let undoCallback = null;

  // Calendar sheet state
  let calendarItemId = null;
  let calendarViewYear = now.getFullYear();
  let calendarViewMonth = now.getMonth();

  // Wrapped state
  let wrappedSlideIndex = 0;
  let wrappedPosterBlob = null;
  let wrappedPosterDataUrl = '';
  let wrappedTouchStartX = 0;

  function loadState() {
    let parsed = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch (_) {
      parsed = null;
    }

    const items = Array.isArray(parsed?.items) ? parsed.items : [];
    const categories = Array.isArray(parsed?.categories) && parsed.categories.length > 0
      ? parsed.categories
      : [...DEFAULT_CATEGORIES];

    const settings = {
      theme: ['system', 'light', 'dark'].includes(parsed?.settings?.theme) ? parsed.settings.theme : 'system',
      accent: ['sage', 'slate', 'terracotta', 'mono'].includes(parsed?.settings?.accent) ? parsed.settings.accent : 'sage',
      sortBy: ['default', 'progress-desc', 'progress-asc', 'alpha'].includes(parsed?.settings?.sortBy) ? parsed.settings.sortBy : 'default',
    };

    const inferredYears = new Set([DEFAULT_YEAR]);
    items.forEach((i) => {
      if (Number.isInteger(i.year)) inferredYears.add(i.year);
    });
    if (Array.isArray(parsed?.years)) {
      parsed.years.forEach((y) => {
        if (Number.isInteger(y)) inferredYears.add(y);
      });
    }
    const years = Array.from(inferredYears).sort((a, b) => b - a);
    const activeYear = Number.isInteger(parsed?.activeYear) && years.includes(parsed.activeYear)
      ? parsed.activeYear
      : DEFAULT_YEAR;

    return {
      items,
      hideCompleted: Boolean(parsed?.hideCompleted),
      categories,
      settings,
      years,
      activeYear,
    };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      showToast('Speichern fehlgeschlagen');
    }
  }

  function getItemYear(item) {
    return Number.isInteger(item.year) ? item.year : DEFAULT_YEAR;
  }

  function getActiveYearItems() {
    return state.items.filter((i) => getItemYear(i) === state.activeYear);
  }

  // DOM refs
  const el = {
    themeColorMeta: document.getElementById('themeColorMeta'),
    yearCountdown: document.getElementById('yearCountdown'),
    yearLabel: document.getElementById('yearLabel'),
    yearSwitchBtn: document.getElementById('yearSwitchBtn'),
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
    checklistFields: document.getElementById('checklistFields'),
    subtaskEditorList: document.getElementById('subtaskEditorList'),
    newSubtaskInput: document.getElementById('newSubtaskInput'),
    addSubtaskBtn: document.getElementById('addSubtaskBtn'),
    counterFields: document.getElementById('counterFields'),
    targetInput: document.getElementById('targetInput'),
    stepInput: document.getElementById('stepInput'),
    unitInput: document.getElementById('unitInput'),
    currentInput: document.getElementById('currentInput'),
    streakFields: document.getElementById('streakFields'),
    cadenceSelector: document.getElementById('cadenceSelector'),
    categorySelector: document.getElementById('categorySelector'),
    pinToggleBtn: document.getElementById('pinToggleBtn'),
    calendarExportBtn: document.getElementById('calendarExportBtn'),
    deleteBtn: document.getElementById('deleteBtn'),

    menuOverlay: document.getElementById('menuOverlay'),
    closeMenuBtn: document.getElementById('closeMenuBtn'),
    themeSelector: document.getElementById('themeSelector'),
    accentSelector: document.getElementById('accentSelector'),
    openReviewBtn: document.getElementById('openReviewBtn'),
    openWrappedBtn: document.getElementById('openWrappedBtn'),
    wrappedQuickValue: document.getElementById('wrappedQuickValue'),
    reviewQuickValue: document.getElementById('reviewQuickValue'),
    openCategoriesBtn: document.getElementById('openCategoriesBtn'),
    toggleCompletedBtn: document.getElementById('toggleCompletedBtn'),
    hideCompletedState: document.getElementById('hideCompletedState'),
    exportBtn: document.getElementById('exportBtn'),
    importBtn: document.getElementById('importBtn'),
    importFileInput: document.getElementById('importFileInput'),
    clearAllBtn: document.getElementById('clearAllBtn'),

    yearOverlay: document.getElementById('yearOverlay'),
    closeYearBtn: document.getElementById('closeYearBtn'),
    yearList: document.getElementById('yearList'),
    newYearInput: document.getElementById('newYearInput'),
    addYearBtn: document.getElementById('addYearBtn'),

    categoriesOverlay: document.getElementById('categoriesOverlay'),
    closeCategoriesBtn: document.getElementById('closeCategoriesBtn'),
    manageCategoriesList: document.getElementById('manageCategoriesList'),
    newCategoryInput: document.getElementById('newCategoryInput'),
    addCategoryBtn: document.getElementById('addCategoryBtn'),

    reviewOverlay: document.getElementById('reviewOverlay'),
    closeReviewBtn: document.getElementById('closeReviewBtn'),
    reviewContent: document.getElementById('reviewContent'),

    calendarOverlay: document.getElementById('calendarOverlay'),
    calendarTitle: document.getElementById('calendarTitle'),
    closeCalendarBtn: document.getElementById('closeCalendarBtn'),
    calPrevBtn: document.getElementById('calPrevBtn'),
    calNextBtn: document.getElementById('calNextBtn'),
    calMonthLabel: document.getElementById('calMonthLabel'),
    calGrid: document.getElementById('calGrid'),
    calHint: document.getElementById('calHint'),

    historyOverlay: document.getElementById('historyOverlay'),
    historyTitle: document.getElementById('historyTitle'),
    closeHistoryBtn: document.getElementById('closeHistoryBtn'),
    historySummary: document.getElementById('historySummary'),
    historyList: document.getElementById('historyList'),

    openSortBtn: document.getElementById('openSortBtn'),
    sortOverlay: document.getElementById('sortOverlay'),
    closeSortBtn: document.getElementById('closeSortBtn'),
    sortList: document.getElementById('sortList'),

    wrappedOverlay: document.getElementById('wrappedOverlay'),
    wrappedShell: document.getElementById('wrappedShell'),
    wrappedProgress: document.getElementById('wrappedProgress'),
    wrappedBadge: document.getElementById('wrappedBadge'),
    closeWrappedBtn: document.getElementById('closeWrappedBtn'),
    wrappedStage: document.getElementById('wrappedStage'),
    wrappedPrev: document.getElementById('wrappedPrev'),
    wrappedNext: document.getElementById('wrappedNext'),
    wrappedPrevBtn: document.getElementById('wrappedPrevBtn'),
    wrappedNextBtn: document.getElementById('wrappedNextBtn'),
    wrappedFooter: document.getElementById('wrappedFooter'),

    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toastMessage'),
    toastAction: document.getElementById('toastAction'),
  };

  // Theme & accent application
  function applyAppearance() {
    const root = document.documentElement;
    root.setAttribute('data-theme', state.settings.theme);
    root.setAttribute('data-accent', state.settings.accent);

    const isDark = state.settings.theme === 'dark' ||
      (state.settings.theme === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    el.themeColorMeta.setAttribute('content', isDark ? '#111211' : '#F7F7F5');

    el.themeSelector.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.theme === state.settings.theme);
    });
    el.accentSelector.querySelectorAll('.swatch').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.accent === state.settings.accent);
    });
  }

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) {
      mq.addEventListener('change', () => {
        if (state.settings.theme === 'system') applyAppearance();
      });
    }
  }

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
      if (item.done) return 1;
      if (Array.isArray(item.subtasks) && item.subtasks.length > 0) {
        const doneCount = item.subtasks.filter((s) => s.done).length;
        return doneCount / item.subtasks.length;
      }
      return 0;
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

  function getWeeklyCheckinCount() {
    const items = getActiveYearItems();
    const keys = [];
    const today = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      keys.push(formatDateKey(d));
    }
    const keySet = new Set(keys);
    let total = 0;
    items.forEach((item) => {
      if (item.type === 'streak' && item.cadence !== 'weekly' && Array.isArray(item.history)) {
        item.history.forEach((h) => {
          if (keySet.has(h)) total += 1;
        });
      }
      if (item.type === 'counter' && Array.isArray(item.logs)) {
        item.logs.forEach((log) => {
          if (log.delta > 0 && log.date && keySet.has(formatDateKey(new Date(log.date)))) {
            total += 1;
          }
        });
      }
    });
    return total;
  }

  // Rendering
  function renderHeader() {
    const year = state.activeYear;
    el.yearLabel.textContent = String(year);
    document.title = `Vorsätze ${year}`;

    const today = new Date();
    if (today.getFullYear() < year) {
      const startOfTarget = new Date(year, 0, 1);
      const diffDays = Math.ceil((startOfTarget - today) / 86400000);
      el.yearCountdown.textContent = diffDays === 1 ? `Morgen startet ${year}` : `Noch ${diffDays} Tage bis ${year}`;
    } else if (today.getFullYear() === year) {
      const startOfYear = new Date(today.getFullYear(), 0, 1);
      const dayOfYear = Math.floor((today - startOfYear) / 86400000) + 1;
      const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
      el.yearCountdown.textContent = `Tag ${dayOfYear} von ${isLeap ? 366 : 365}`;
    } else {
      el.yearCountdown.textContent = `Archiv · ${year}`;
    }
  }

  function renderSummary() {
    const items = getActiveYearItems();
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

    const weeklyCount = getWeeklyCheckinCount();
    el.reviewQuickValue.textContent = weeklyCount > 0 ? `${weeklyCount} Check-ins ›` : '›';
    el.wrappedQuickValue.textContent = `${state.activeYear} ›`;
  }

  function renderFilters() {
    const items = getActiveYearItems();
    const used = new Set(items.map((i) => i.category).filter(Boolean));
    const ordered = state.categories.filter((c) => used.has(c));
    used.forEach((c) => {
      if (!ordered.includes(c)) ordered.push(c);
    });
    const chips = ['Alle', ...ordered];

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

  function createCheckSvg(size = 13) {
    return `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-6.5"></path></svg>`;
  }

  function createPinSvg() {
    return `<span class="pin-icon" title="Angepinnt"><svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M16 3H8v2l1 1v5l-2 2v2h4v6l1 1 1-1v-6h4v-2l-2-2V6l1-1V3z"/></svg></span>`;
  }

  function renderList() {
    let filtered = getActiveYearItems();
    if (activeCategory !== 'Alle') {
      filtered = filtered.filter((i) => i.category === activeCategory);
    }
    if (state.hideCompleted) {
      filtered = filtered.filter((i) => !isItemDone(i));
    }

    // Open above done, pinned above unpinned, then selected sort mode
    const sortBy = state.settings.sortBy || 'default';
    filtered.sort((a, b) => {
      const da = isItemDone(a) ? 1 : 0;
      const db = isItemDone(b) ? 1 : 0;
      if (da !== db) return da - db;
      const pa = a.pinned ? 1 : 0;
      const pb = b.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;

      if (sortBy === 'progress-desc') {
        const diff = getItemProgress(b) - getItemProgress(a);
        if (diff !== 0) return diff;
      } else if (sortBy === 'progress-asc') {
        const diff = getItemProgress(a) - getItemProgress(b);
        if (diff !== 0) return diff;
      } else if (sortBy === 'alpha') {
        return (a.title || '').localeCompare(b.title || '', 'de');
      }
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    el.openSortBtn.classList.toggle('active', sortBy !== 'default');

    el.resolutionList.innerHTML = '';

    if (filtered.length === 0) {
      el.emptyState.hidden = false;
      const yearItems = getActiveYearItems();
      if (yearItems.length === 0) {
        el.emptyTitle.textContent = `Noch keine Vorsätze für ${state.activeYear}`;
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
          ${item.pinned ? createPinSvg() : ''}
          <h3 class="card-title">${escapeHTML(item.title)}</h3>
        </div>
        ${item.note ? `<p class="card-note">${escapeHTML(item.note)}</p>` : ''}
        ${metaHtml ? `<div class="card-meta">${metaHtml}</div>` : ''}
      `;
      top.appendChild(body);
      li.appendChild(top);

      // Subtasks for checklist
      if (item.type === 'checklist' && Array.isArray(item.subtasks) && item.subtasks.length > 0) {
        const doneSub = item.subtasks.filter((s) => s.done).length;
        const isOpen = expandedSubtasks.has(item.id);

        const box = document.createElement('div');
        box.className = 'subtasks-box';
        box.innerHTML = `
          <button type="button" class="subtask-toggle-bar${isOpen ? ' open' : ''}">
            <span>Unter-Schritte · ${doneSub} / ${item.subtasks.length}</span>
            <svg class="chev" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"></path></svg>
          </button>
        `;
        box.querySelector('.subtask-toggle-bar').addEventListener('click', (e) => {
          e.stopPropagation();
          if (expandedSubtasks.has(item.id)) expandedSubtasks.delete(item.id);
          else expandedSubtasks.add(item.id);
          renderList();
        });

        if (isOpen) {
          const ul = document.createElement('ul');
          ul.className = 'subtask-list';
          item.subtasks.forEach((st, idx) => {
            const subLi = document.createElement('li');
            subLi.className = `subtask-item${st.done ? ' done' : ''}`;
            subLi.innerHTML = `
              <button type="button" class="sub-check${st.done ? ' checked' : ''}" aria-label="${escapeHTML(st.title)}">${st.done ? createCheckSvg(11) : ''}</button>
              <span>${escapeHTML(st.title)}</span>
            `;
            subLi.addEventListener('click', (e) => {
              e.stopPropagation();
              toggleSubtask(item.id, idx);
            });
            ul.appendChild(subLi);
          });
          box.appendChild(ul);
        }

        li.appendChild(box);
      }

      // Counter controls
      if (item.type === 'counter') {
        const target = Math.max(1, Number(item.target) || 1);
        const current = Math.max(0, Number(item.current) || 0);
        const step = Math.max(1, Number(item.step) || 1);
        const pct = Math.min(100, Math.round((current / target) * 100));
        const unit = item.unit ? ` ${item.unit}` : '';

        const counterRow = document.createElement('div');
        counterRow.className = 'counter-row';
        counterRow.innerHTML = `
          <div class="progress-bar-wrap" role="button" tabindex="0" aria-label="Verlauf anzeigen">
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
        counterRow.querySelector('.progress-bar-wrap').addEventListener('click', (e) => {
          e.stopPropagation();
          openHistorySheet(item.id);
        });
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

      // Streak controls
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
          <button type="button" class="dots-trigger" aria-label="Monatsansicht öffnen">${dotsHtml}</button>
          <button type="button" class="streak-checkin-btn${completedNow ? ' done' : ''}">${btnLabel}</button>
        `;
        streakRow.querySelector('.dots-trigger').addEventListener('click', (e) => {
          e.stopPropagation();
          openCalendarSheet(item.id);
        });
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
    applyAppearance();
    renderHeader();
    renderSummary();
    renderFilters();
    renderList();
    el.hideCompletedState.textContent = state.hideCompleted ? 'An' : 'Aus';
  }

  // Item actions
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

  function toggleSubtask(id, index) {
    const item = state.items.find((i) => i.id === id);
    if (!item || !Array.isArray(item.subtasks) || !item.subtasks[index]) return;
    item.subtasks[index].done = !item.subtasks[index].done;
    saveState();
    renderAll();
  }

  function adjustCounter(id, delta) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    const prev = Math.max(0, Number(item.current) || 0);
    const target = Math.max(1, Number(item.target) || 1);
    const next = Math.max(0, prev + delta);
    if (next === prev) return;
    item.current = next;

    if (!Array.isArray(item.logs)) item.logs = [];
    item.logs.unshift({ date: new Date().toISOString(), delta: next - prev, value: next });
    if (item.logs.length > 50) item.logs.length = 50;

    saveState();
    renderAll();
    if (prev < target && next >= target) {
      showToast('Ziel erreicht!');
    }
  }

  function toggleStreakKey(item, key) {
    if (!Array.isArray(item.history)) item.history = [];
    const idx = item.history.indexOf(key);
    if (idx >= 0) item.history.splice(idx, 1);
    else item.history.push(key);
    saveState();
    renderAll();
  }

  function toggleStreakToday(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    const key = item.cadence === 'weekly' ? getThisWeekKey() : getTodayKey();
    toggleStreakKey(item, key);
  }

  // Editor modal
  function renderCategoryChips() {
    el.categorySelector.innerHTML = '';

    const noneBtn = document.createElement('button');
    noneBtn.type = 'button';
    noneBtn.className = `form-chip${editorCategory === '' ? ' active' : ''}`;
    noneBtn.textContent = 'Ohne';
    noneBtn.addEventListener('click', () => {
      editorCategory = '';
      renderCategoryChips();
    });
    el.categorySelector.appendChild(noneBtn);

    state.categories.forEach((cat) => {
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

  function renderSubtaskEditor() {
    el.subtaskEditorList.innerHTML = '';
    editorSubtasks.forEach((st, idx) => {
      const row = document.createElement('div');
      row.className = 'subtask-editor-item';
      row.innerHTML = `
        <span>${escapeHTML(st.title)}</span>
        <button type="button" class="mini-x" aria-label="Entfernen">×</button>
      `;
      row.querySelector('.mini-x').addEventListener('click', () => {
        editorSubtasks.splice(idx, 1);
        renderSubtaskEditor();
      });
      el.subtaskEditorList.appendChild(row);
    });
  }

  function updateEditorTypeUI() {
    el.typeSelector.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.type === editorType);
    });
    el.checklistFields.hidden = editorType !== 'checklist';
    el.counterFields.hidden = editorType !== 'counter';
    el.streakFields.hidden = editorType !== 'streak';
  }

  function updateCadenceUI() {
    el.cadenceSelector.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cadence === editorCadence);
    });
  }

  function updatePinUI() {
    el.pinToggleBtn.setAttribute('aria-pressed', editorPinned ? 'true' : 'false');
  }

  function resetDeleteConfirm() {
    clearTimeout(deleteConfirmTimer);
    el.deleteBtn.classList.remove('confirming');
    el.deleteBtn.textContent = 'Löschen';
  }

  function openEditor(id = null) {
    editingId = id;
    resetDeleteConfirm();
    el.newSubtaskInput.value = '';

    if (id) {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      el.editorTitle.textContent = 'Vorsatz bearbeiten';
      el.titleInput.value = item.title || '';
      el.noteInput.value = item.note || '';
      editorType = item.type || 'checklist';
      editorCadence = item.cadence || 'daily';
      editorCategory = item.category || '';
      editorPinned = Boolean(item.pinned);
      editorSubtasks = Array.isArray(item.subtasks) ? item.subtasks.map((s) => ({ ...s })) : [];
      el.targetInput.value = String(item.target || 12);
      el.stepInput.value = String(item.step || 1);
      el.unitInput.value = item.unit || '';
      el.currentInput.value = String(item.current || 0);
      el.deleteBtn.hidden = false;
      el.calendarExportBtn.hidden = false;
    } else {
      el.editorTitle.textContent = 'Neuer Vorsatz';
      el.titleInput.value = '';
      el.noteInput.value = '';
      editorType = 'checklist';
      editorCadence = 'daily';
      editorCategory = activeCategory !== 'Alle' ? activeCategory : (state.categories[0] || '');
      editorPinned = false;
      editorSubtasks = [];
      el.targetInput.value = '12';
      el.stepInput.value = '1';
      el.unitInput.value = '';
      el.currentInput.value = '0';
      el.deleteBtn.hidden = true;
      el.calendarExportBtn.hidden = true;
    }

    updateEditorTypeUI();
    updateCadenceUI();
    updatePinUI();
    renderCategoryChips();
    renderSubtaskEditor();
    el.editorOverlay.hidden = false;
    setTimeout(() => el.titleInput.focus(), 60);
  }

  function closeEditor() {
    el.editorOverlay.hidden = true;
    editingId = null;
    resetDeleteConfirm();
  }

  function addEditorSubtask() {
    const title = el.newSubtaskInput.value.trim();
    if (!title) return;
    editorSubtasks.push({ id: uid(), title, done: false });
    el.newSubtaskInput.value = '';
    renderSubtaskEditor();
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
      pinned: editorPinned,
    };

    if (editorType === 'checklist') {
      base.subtasks = editorSubtasks;
    } else if (editorType === 'counter') {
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
        const preservedLogs = existing.logs || [];
        const preservedDone = existing.done || false;
        const preservedYear = getItemYear(existing);
        Object.keys(existing).forEach((k) => {
          if (k !== 'id' && k !== 'createdAt') delete existing[k];
        });
        Object.assign(existing, base, { year: preservedYear });
        if (existing.type === 'streak') existing.history = preservedHistory;
        if (existing.type === 'counter') existing.logs = preservedLogs;
        if (existing.type === 'checklist') existing.done = preservedDone;
      }
      showToast('Aktualisiert');
    } else {
      const newItem = {
        id: uid(),
        createdAt: Date.now(),
        year: state.activeYear,
        ...base,
      };
      if (newItem.type === 'streak') newItem.history = [];
      if (newItem.type === 'counter') newItem.logs = [];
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

  // .ics Calendar reminder export
  function escapeICS(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  }

  function exportICSForCurrent() {
    const item = state.items.find((i) => i.id === editingId);
    if (!item) return;

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const y = tomorrow.getFullYear();
    const m = String(tomorrow.getMonth() + 1).padStart(2, '0');
    const d = String(tomorrow.getDate()).padStart(2, '0');
    const dtStart = `${y}${m}${d}T090000`;
    const dtEnd = `${y}${m}${d}T091500`;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

    let rrule = '';
    if (item.type === 'streak') {
      rrule = item.cadence === 'weekly' ? 'RRULE:FREQ=WEEKLY' : 'RRULE:FREQ=DAILY';
    } else if (item.type === 'counter') {
      rrule = 'RRULE:FREQ=WEEKLY';
    }

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Vorsaetze App//DE',
      'BEGIN:VEVENT',
      `UID:${item.id}@vorsaetze.app`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      ...(rrule ? [rrule] : []),
      `SUMMARY:${escapeICS(item.title)}`,
      `DESCRIPTION:${escapeICS(item.note || `Neujahrsvorsatz ${getItemYear(item)}`)}`,
      'BEGIN:VALARM',
      'TRIGGER:PT0M',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeICS(item.title)}`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ];

    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${item.title.toLowerCase().replace(/[^a-z0-9äöüß]+/gi, '-').replace(/^-|-$/g, '') || 'vorsatz'}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Kalender-Datei geladen');
  }

  // Year switcher sheet
  function openYearSheet() {
    el.yearList.innerHTML = '';
    const sorted = [...state.years].sort((a, b) => b - a);
    sorted.forEach((y) => {
      const count = state.items.filter((i) => getItemYear(i) === y).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `year-item${y === state.activeYear ? ' active' : ''}`;
      btn.innerHTML = `<span>${y}</span><span class="year-count">${count} ${count === 1 ? 'Vorsatz' : 'Vorsätze'}</span>`;
      btn.addEventListener('click', () => {
        state.activeYear = y;
        activeCategory = 'Alle';
        saveState();
        renderAll();
        el.yearOverlay.hidden = true;
      });
      el.yearList.appendChild(btn);
    });
    el.newYearInput.value = String(Math.max(...state.years) + 1);
    el.yearOverlay.hidden = false;
  }

  function addNewYear() {
    const val = parseInt(el.newYearInput.value, 10);
    if (!Number.isInteger(val) || val < 2024 || val > 2099) {
      showToast('Bitte ein gültiges Jahr eingeben');
      return;
    }
    if (!state.years.includes(val)) {
      state.years.push(val);
    }
    state.activeYear = val;
    activeCategory = 'Alle';
    saveState();
    renderAll();
    el.yearOverlay.hidden = true;
    showToast(`Zu ${val} gewechselt`);
  }

  // Categories manager sheet
  function renderManageCategories() {
    el.manageCategoriesList.innerHTML = '';
    state.categories.forEach((cat, idx) => {
      const row = document.createElement('div');
      row.className = 'manage-row';
      row.innerHTML = `
        <span>${escapeHTML(cat)}</span>
        <button type="button" class="mini-x" aria-label="${escapeHTML(cat)} entfernen">×</button>
      `;
      row.querySelector('.mini-x').addEventListener('click', () => {
        state.categories.splice(idx, 1);
        saveState();
        renderManageCategories();
        renderFilters();
      });
      el.manageCategoriesList.appendChild(row);
    });
  }

  function openCategoriesSheet() {
    closeMenu();
    renderManageCategories();
    el.newCategoryInput.value = '';
    el.categoriesOverlay.hidden = false;
  }

  function addCategory() {
    const name = el.newCategoryInput.value.trim();
    if (!name) return;
    if (state.categories.some((c) => c.toLowerCase() === name.toLowerCase())) {
      showToast('Kategorie existiert schon');
      return;
    }
    state.categories.push(name);
    el.newCategoryInput.value = '';
    saveState();
    renderManageCategories();
    renderFilters();
  }

  // Weekly review sheet
  function openReviewSheet() {
    closeMenu();
    const items = getActiveYearItems();
    const dayLabels = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    const today = new Date();
    const days = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = formatDateKey(d);
      let count = 0;
      items.forEach((item) => {
        if (item.type === 'streak' && item.cadence !== 'weekly' && Array.isArray(item.history) && item.history.includes(key)) {
          count += 1;
        }
        if (item.type === 'counter' && Array.isArray(item.logs)) {
          count += item.logs.filter((l) => l.delta > 0 && l.date && formatDateKey(new Date(l.date)) === key).length;
        }
      });
      days.push({ label: dayLabels[d.getDay()], count, isToday: i === 0 });
    }

    const totalCheckins = days.reduce((s, d) => s + d.count, 0);
    const maxCount = Math.max(1, ...days.map((d) => d.count));
    const doneGoals = items.filter(isItemDone).length;
    const activeStreaks = items.filter((i) => i.type === 'streak' && computeStreak(i) > 0).length;

    const barsHtml = days.map((d) => {
      const pct = d.count === 0 ? 6 : Math.max(16, Math.round((d.count / maxCount) * 100));
      return `
        <div class="bar-col">
          <div class="bar-track" title="${d.count} Check-ins">
            <div class="bar-fill" style="height:${pct}%;${d.count === 0 ? 'opacity:0.18;' : ''}"></div>
          </div>
          <span class="bar-day${d.isToday ? ' today' : ''}">${d.label}</span>
        </div>
      `;
    }).join('');

    el.reviewContent.innerHTML = `
      <div class="review-stats">
        <div class="review-stat-card">
          <span class="review-stat-num">${totalCheckins}</span>
          <span class="review-stat-lbl">Check-ins (7 T.)</span>
        </div>
        <div class="review-stat-card">
          <span class="review-stat-num">${activeStreaks}</span>
          <span class="review-stat-lbl">Aktive Serien</span>
        </div>
        <div class="review-stat-card">
          <span class="review-stat-num">${doneGoals}</span>
          <span class="review-stat-lbl">Ziele erledigt</span>
        </div>
      </div>
      <div class="review-bars">${barsHtml}</div>
      <p class="sheet-hint">${totalCheckins > 0 ? 'Bleib ruhig dran – kleine Schritte zählen.' : 'Starte diese Woche mit einem kleinen Check-in.'}</p>
    `;

    el.reviewOverlay.hidden = false;
  }

  // Streak monthly calendar sheet
  function openCalendarSheet(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    calendarItemId = id;
    const t = new Date();
    calendarViewYear = t.getFullYear();
    calendarViewMonth = t.getMonth();
    el.calendarTitle.textContent = item.title;
    renderCalendarSheet();
    el.calendarOverlay.hidden = false;
  }

  function renderCalendarSheet() {
    const item = state.items.find((i) => i.id === calendarItemId);
    if (!item) return;

    el.calMonthLabel.textContent = `${MONTH_NAMES[calendarViewMonth]} ${calendarViewYear}`;
    el.calGrid.innerHTML = '';

    const firstDay = new Date(calendarViewYear, calendarViewMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(calendarViewYear, calendarViewMonth + 1, 0).getDate();
    const todayKey = getTodayKey();
    const historySet = new Set(Array.isArray(item.history) ? item.history : []);
    const isWeekly = item.cadence === 'weekly';

    el.calHint.textContent = isWeekly
      ? 'Tippe auf eine Woche, um sie an- oder abzuwählen.'
      : 'Tippe auf einen Tag, um ihn an- oder abzuwählen.';

    for (let i = 0; i < startOffset; i++) {
      const empty = document.createElement('div');
      empty.className = 'cal-cell empty';
      el.calGrid.appendChild(empty);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(calendarViewYear, calendarViewMonth, day);
      const dateKey = formatDateKey(d);
      const lookupKey = isWeekly ? getISOWeekKey(d) : dateKey;
      const isFuture = dateKey > todayKey;
      const isDone = historySet.has(lookupKey);

      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `cal-cell${isDone ? ' done' : ''}${dateKey === todayKey ? ' today' : ''}${isFuture ? ' future' : ''}`;
      cell.textContent = String(day);
      cell.disabled = isFuture;

      if (!isFuture) {
        cell.addEventListener('click', () => {
          toggleStreakKey(item, lookupKey);
          renderCalendarSheet();
        });
      }
      el.calGrid.appendChild(cell);
    }
  }

  // Counter history sheet
  function openHistorySheet(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;

    const unit = item.unit ? ` ${item.unit}` : '';
    const target = Math.max(1, Number(item.target) || 1);
    const current = Math.max(0, Number(item.current) || 0);
    el.historyTitle.textContent = item.title;
    el.historySummary.textContent = `Aktuell ${current} von ${target}${unit} (${Math.min(100, Math.round((current / target) * 100))}%)`;

    const logs = Array.isArray(item.logs) ? item.logs : [];
    el.historyList.innerHTML = '';

    if (logs.length === 0) {
      el.historyList.innerHTML = `<li class="history-empty">Noch keine Einträge protokolliert.</li>`;
    } else {
      logs.forEach((log) => {
        const li = document.createElement('li');
        li.className = 'history-item';
        const sign = log.delta > 0 ? '+' : '';
        li.innerHTML = `
          <span class="history-delta${log.delta < 0 ? ' neg' : ''}">${sign}${log.delta}${escapeHTML(unit)} <span style="font-weight:400;color:var(--ink-muted)">(→ ${log.value})</span></span>
          <span class="history-date">${formatShortDate(log.date)}</span>
        `;
        el.historyList.appendChild(li);
      });
    }

    el.historyOverlay.hidden = false;
  }

  // Sort sheet
  function openSortSheet() {
    el.sortList.querySelectorAll('.sort-option').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sort === state.settings.sortBy);
    });
    el.sortOverlay.hidden = false;
  }

  // Year Wrapped (Spotify-Wrapped-style summary + shareable PNG)
  function computeWrappedStats() {
    const year = state.activeYear;
    const items = getActiveYearItems();
    const total = items.length;
    const doneCount = items.filter(isItemDone).length;
    const avgProgress = total === 0
      ? 0
      : Math.round((items.reduce((s, i) => s + getItemProgress(i), 0) / total) * 100);

    let totalCheckins = 0;
    let bestStreak = 0;
    let bestStreakItem = null;
    let topCounterItem = null;
    let topCounterRatio = -1;

    items.forEach((item) => {
      if (item.type === 'streak') {
        const len = Array.isArray(item.history) ? item.history.length : 0;
        totalCheckins += len;
        const st = computeStreak(item);
        if (st > bestStreak) {
          bestStreak = st;
          bestStreakItem = item;
        }
      }
      if (item.type === 'counter') {
        const logs = Array.isArray(item.logs) ? item.logs : [];
        totalCheckins += logs.filter((l) => l.delta > 0).length;
        const r = getItemProgress(item);
        if (r > topCounterRatio) {
          topCounterRatio = r;
          topCounterItem = item;
        }
      }
      if (item.type === 'checklist' && item.done) {
        totalCheckins += 1;
      }
    });

    const catMap = new Map();
    items.forEach((item) => {
      const cat = item.category || 'Ohne Kategorie';
      if (!catMap.has(cat)) catMap.set(cat, { name: cat, sum: 0, count: 0 });
      const entry = catMap.get(cat);
      entry.sum += getItemProgress(item);
      entry.count += 1;
    });
    const categoriesRanked = Array.from(catMap.values())
      .map((c) => ({ ...c, pct: Math.round((c.sum / c.count) * 100) }))
      .sort((a, b) => b.pct - a.pct || b.count - a.count);

    return {
      year,
      total,
      doneCount,
      avgProgress,
      totalCheckins,
      bestStreak,
      bestStreakItem,
      topCounterItem,
      topCategory: categoriesRanked[0] || null,
      categoriesRanked: categoriesRanked.slice(0, 4),
    };
  }

  function getWrappedAccentColors() {
    const isDark = state.settings.theme === 'dark' ||
      (state.settings.theme === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

    const palettes = {
      sage: { light: ['#2D6A5B', '#E8F1EE'], dark: ['#5EA894', '#1F302B'] },
      slate: { light: ['#3B5B7C', '#EBF1F6'], dark: ['#7FA4C9', '#1E2A36'] },
      terracotta: { light: ['#A65D43', '#F6ECE8'], dark: ['#D48B70', '#33221C'] },
      mono: { light: ['#1A1C19', '#ECEDE9'], dark: ['#ECEDE9', '#2A2C2A'] },
    };
    const p = palettes[state.settings.accent] || palettes.sage;
    const [accent, soft] = isDark ? p.dark : p.light;
    return {
      isDark,
      bg: isDark ? '#121412' : '#F7F7F5',
      surface: isDark ? '#1B1E1B' : '#FFFFFF',
      border: isDark ? '#2B2F2B' : '#E5E6E1',
      ink: isDark ? '#F0F1ED' : '#1A1C19',
      muted: isDark ? '#9BA099' : '#686D66',
      accent,
      soft,
    };
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function generateWrappedPoster(stats) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    const c = getWrappedAccentColors();

    // Base background
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, 1080, 1920);

    // Subtle editorial glow orbs
    const g1 = ctx.createRadialGradient(880, 260, 40, 880, 260, 560);
    g1.addColorStop(0, c.soft);
    g1.addColorStop(1, 'transparent');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, 1080, 1920);

    const g2 = ctx.createRadialGradient(180, 1680, 40, 180, 1680, 620);
    g2.addColorStop(0, c.soft);
    g2.addColorStop(1, 'transparent');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, 1080, 1920);

    // Outer card frame
    ctx.fillStyle = c.surface;
    roundRect(ctx, 76, 120, 928, 1680, 56);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = c.border;
    ctx.stroke();

    const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

    // Top eyebrow
    ctx.fillStyle = c.accent;
    ctx.font = `700 28px ${font}`;
    ctx.letterSpacing = '6px';
    ctx.textAlign = 'center';
    ctx.fillText(`JAHRESRÜCKBLICK ${stats.year}`, 540, 250);

    // Title
    ctx.fillStyle = c.ink;
    ctx.font = `700 68px ${font}`;
    ctx.fillText(`Vorsätze ${stats.year}`, 540, 340);

    // Progress ring
    const cx = 540;
    const cy = 680;
    const radius = 210;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = c.border;
    ctx.lineWidth = 34;
    ctx.stroke();

    ctx.beginPath();
    const endAngle = -Math.PI / 2 + (Math.PI * 2 * (stats.avgProgress / 100));
    ctx.arc(cx, cy, radius, -Math.PI / 2, endAngle);
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 34;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Percent inside ring
    ctx.fillStyle = c.ink;
    ctx.font = `800 132px ${font}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(`${stats.avgProgress}%`, cx, cy - 8);
    ctx.fillStyle = c.muted;
    ctx.font = `500 32px ${font}`;
    ctx.fillText('GESAMTFORTSCHRITT', cx, cy + 84);
    ctx.textBaseline = 'alphabetic';

    // 3 stat boxes
    const boxY = 1000;
    const boxW = 256;
    const boxH = 196;
    const gap = 24;
    const startX = 540 - (boxW * 3 + gap * 2) / 2;

    const statBoxes = [
      { value: `${stats.doneCount}/${stats.total}`, label: 'ERLEDIGT' },
      { value: `${stats.bestStreak}`, label: 'BESTE SERIE' },
      { value: `${stats.totalCheckins}`, label: 'CHECK-INS' },
    ];

    statBoxes.forEach((sb, i) => {
      const bx = startX + i * (boxW + gap);
      ctx.fillStyle = c.bg;
      roundRect(ctx, bx, boxY, boxW, boxH, 30);
      ctx.fill();
      ctx.strokeStyle = c.border;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = c.ink;
      ctx.font = `760 56px ${font}`;
      ctx.fillText(sb.value, bx + boxW / 2, boxY + 98);

      ctx.fillStyle = c.muted;
      ctx.font = `600 22px ${font}`;
      ctx.fillText(sb.label, bx + boxW / 2, boxY + 148);
    });

    // Highlight box
    ctx.fillStyle = c.soft;
    roundRect(ctx, 128, 1264, 824, 246, 34);
    ctx.fill();

    ctx.fillStyle = c.accent;
    ctx.font = `700 24px ${font}`;
    ctx.fillText('DEIN HIGHLIGHT', 540, 1326);

    const highlightText = stats.topCategory
      ? `Top-Kategorie: ${stats.topCategory.name} (${stats.topCategory.pct}%)`
      : 'Bereit für neue Meilensteine';
    ctx.fillStyle = c.ink;
    ctx.font = `680 42px ${font}`;
    ctx.fillText(highlightText, 540, 1396);

    if (stats.bestStreakItem && stats.bestStreak > 0) {
      const unit = stats.bestStreakItem.cadence === 'weekly'
        ? (stats.bestStreak === 1 ? 'Woche' : 'Wochen')
        : (stats.bestStreak === 1 ? 'Tag' : 'Tage');
      ctx.fillStyle = c.muted;
      ctx.font = `500 30px ${font}`;
      const snippet = stats.bestStreakItem.title.length > 30
        ? `${stats.bestStreakItem.title.slice(0, 29)}…`
        : stats.bestStreakItem.title;
      ctx.fillText(`Längste Serie: ${snippet} · ${stats.bestStreak} ${unit}`, 540, 1456);
    }

    // Footer
    ctx.fillStyle = c.muted;
    ctx.font = `500 28px ${font}`;
    ctx.fillText('Kleine Schritte. Echtes Jahr.', 540, 1690);

    wrappedPosterDataUrl = canvas.toDataURL('image/png');
    canvas.toBlob((blob) => {
      wrappedPosterBlob = blob;
    }, 'image/png');
  }

  function renderWrappedSlide() {
    const stats = computeWrappedStats();
    const totalSlides = 5;
    el.wrappedBadge.textContent = `JAHRESRÜCKBLICK ${stats.year}`;

    // Progress bars
    el.wrappedProgress.innerHTML = '';
    for (let i = 0; i < totalSlides; i++) {
      const seg = document.createElement('div');
      seg.className = `wrapped-seg${i < wrappedSlideIndex ? ' done' : ''}${i === wrappedSlideIndex ? ' active' : ''}`;
      seg.innerHTML = `<div class="wrapped-seg-fill"></div>`;
      el.wrappedProgress.appendChild(seg);
    }

    // Re-trigger animation cleanly
    el.wrappedStage.style.animation = 'none';
    void el.wrappedStage.offsetWidth;
    el.wrappedStage.style.animation = '';

    let html = '';

    if (wrappedSlideIndex === 0) {
      html = `
        <p class="wrapped-eyebrow">Dein Jahr in Zahlen</p>
        <h2 class="wrapped-hero accent">${stats.avgProgress}%</h2>
        <h3 class="wrapped-title">Vorsätze ${stats.year}</h3>
        <p class="wrapped-desc">${stats.total === 0
          ? 'Lege deine ersten Vorsätze an, um deinen persönlichen Rückblick zu füllen.'
          : `Du hast ${stats.total} ${stats.total === 1 ? 'Vorsatz' : 'Vorsätze'} verfolgt und Schritt für Schritt Fortschritt aufgebaut.`}</p>
      `;
    } else if (wrappedSlideIndex === 1) {
      html = `
        <p class="wrapped-eyebrow">Beständigkeit zählt</p>
        <h2 class="wrapped-hero">${stats.totalCheckins}</h2>
        <h3 class="wrapped-title">Check-ins &amp; Haken</h3>
        <p class="wrapped-desc">Jeder einzelne Schritt bringt dich näher an dein Ziel.</p>
        <div class="wrapped-card-box">
          <div class="wrapped-row">
            <span class="wrapped-row-label">Komplett erledigte Ziele</span>
            <span class="wrapped-row-value">${stats.doneCount} von ${stats.total}</span>
          </div>
          <div class="wrapped-row">
            <span class="wrapped-row-label">Aktueller Schnitt</span>
            <span class="wrapped-row-value">${stats.avgProgress}%</span>
          </div>
        </div>
      `;
    } else if (wrappedSlideIndex === 2) {
      const unit = stats.bestStreakItem?.cadence === 'weekly'
        ? (stats.bestStreak === 1 ? 'Woche' : 'Wochen')
        : (stats.bestStreak === 1 ? 'Tag' : 'Tage');
      html = `
        <p class="wrapped-eyebrow">Deine stärkste Serie</p>
        <h2 class="wrapped-hero accent">${stats.bestStreak} ${stats.bestStreak > 0 ? unit : ''}</h2>
        <h3 class="wrapped-title">${stats.bestStreakItem ? escapeHTML(stats.bestStreakItem.title) : 'Noch keine Serie'}</h3>
        <p class="wrapped-desc">${stats.bestStreak > 0
          ? 'Dranbleiben ist leise Arbeit — und genau das hast du hier gezeigt.'
          : 'Starte einen täglichen oder wöchentlichen Streak, damit er hier erscheint.'}</p>
      `;
    } else if (wrappedSlideIndex === 3) {
      const bars = stats.categoriesRanked.length > 0
        ? stats.categoriesRanked.map((c) => `
            <div class="wrapped-cat-bar">
              <div class="wrapped-cat-head">
                <span>${escapeHTML(c.name)}</span>
                <span class="wrapped-row-value">${c.pct}%</span>
              </div>
              <div class="wrapped-cat-track">
                <div class="wrapped-cat-fill" style="width:${Math.max(4, c.pct)}%"></div>
              </div>
            </div>
          `).join('')
        : `<p class="wrapped-desc">Noch keine Kategorien aktiv.</p>`;

      html = `
        <p class="wrapped-eyebrow">Dein Fokus ${stats.year}</p>
        <h2 class="wrapped-title" style="margin-top:0;font-size:32px;">${stats.topCategory ? escapeHTML(stats.topCategory.name) : 'Alles offen'}</h2>
        <p class="wrapped-desc">${stats.topCategory
          ? `In dieser Kategorie bist du aktuell bei ${stats.topCategory.pct}% Fortschritt.`
          : 'Sobald du Vorsätze hinzufügst, siehst du hier deine Stärken.'}</p>
        <div class="wrapped-card-box">${bars}</div>
      `;
    } else {
      if (!wrappedPosterDataUrl) generateWrappedPoster(stats);
      html = `
        <img src="${wrappedPosterDataUrl}" alt="Dein Jahresrückblick ${stats.year}" class="wrapped-poster-preview" />
        <div class="wrapped-share-actions">
          <button type="button" class="wrapped-share-btn" id="wrappedShareBtn">Als Bild teilen</button>
          <button type="button" class="wrapped-dl-btn" id="wrappedDownloadBtn">Bild speichern (PNG)</button>
        </div>
      `;
    }

    el.wrappedStage.innerHTML = html;

    // Show/hide tap areas on final share slide so buttons are always clickable
    const isLast = wrappedSlideIndex === totalSlides - 1;
    el.wrappedPrev.style.display = isLast ? 'none' : 'block';
    el.wrappedNext.style.display = isLast ? 'none' : 'block';
    el.wrappedPrevBtn.disabled = wrappedSlideIndex === 0;
    el.wrappedNextBtn.textContent = isLast ? 'Fertig' : 'Weiter';

    if (isLast) {
      const shareBtn = document.getElementById('wrappedShareBtn');
      const dlBtn = document.getElementById('wrappedDownloadBtn');
      if (shareBtn) shareBtn.addEventListener('click', shareWrappedImage);
      if (dlBtn) dlBtn.addEventListener('click', downloadWrappedImage);
    }
  }

  function downloadWrappedImage() {
    if (!wrappedPosterDataUrl) return;
    const a = document.createElement('a');
    a.href = wrappedPosterDataUrl;
    a.download = `vorsaetze-wrapped-${state.activeYear}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('Bild gespeichert');
  }

  async function shareWrappedImage() {
    if (!wrappedPosterBlob) {
      downloadWrappedImage();
      return;
    }
    const file = new File([wrappedPosterBlob], `vorsaetze-wrapped-${state.activeYear}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `Vorsätze ${state.activeYear}`,
          text: `Mein Jahresrückblick ${state.activeYear}`,
          files: [file],
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    downloadWrappedImage();
  }

  function openWrapped() {
    closeMenu();
    wrappedSlideIndex = 0;
    wrappedPosterBlob = null;
    wrappedPosterDataUrl = '';
    generateWrappedPoster(computeWrappedStats());
    renderWrappedSlide();
    el.wrappedOverlay.hidden = false;
  }

  function closeWrapped() {
    el.wrappedOverlay.hidden = true;
  }

  // Menu & backup
  function openMenu() {
    el.menuOverlay.hidden = false;
  }

  function closeMenu() {
    el.menuOverlay.hidden = true;
  }

  function exportBackup() {
    const payload = JSON.stringify({
      app: 'vorsaetze',
      year: state.activeYear,
      exportedAt: new Date().toISOString(),
      items: state.items,
      categories: state.categories,
      years: state.years,
      settings: state.settings,
    }, null, 2);

    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vorsaetze-backup-${state.activeYear}.json`;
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
        if (!Array.isArray(parsed.items)) throw new Error('Ungültiges Format');
        state.items = parsed.items;
        if (Array.isArray(parsed.categories) && parsed.categories.length > 0) {
          state.categories = parsed.categories;
        }
        if (Array.isArray(parsed.years) && parsed.years.length > 0) {
          state.years = parsed.years;
        }
        if (parsed.settings) {
          state.settings = { ...state.settings, ...parsed.settings };
        }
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

  // Helper for backdrop click close
  function bindOverlayClose(overlay, closeBtn, onClose) {
    closeBtn.addEventListener('click', onClose);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) onClose();
    });
  }

  // Event bindings
  el.addBtn.addEventListener('click', () => openEditor(null));
  bindOverlayClose(el.editorOverlay, el.closeEditorBtn, closeEditor);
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

  el.addSubtaskBtn.addEventListener('click', addEditorSubtask);
  el.newSubtaskInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addEditorSubtask();
    }
  });

  el.pinToggleBtn.addEventListener('click', () => {
    editorPinned = !editorPinned;
    updatePinUI();
  });

  el.calendarExportBtn.addEventListener('click', exportICSForCurrent);

  // Header & Menu
  el.yearSwitchBtn.addEventListener('click', openYearSheet);
  bindOverlayClose(el.yearOverlay, el.closeYearBtn, () => { el.yearOverlay.hidden = true; });
  el.addYearBtn.addEventListener('click', addNewYear);

  el.menuBtn.addEventListener('click', openMenu);
  bindOverlayClose(el.menuOverlay, el.closeMenuBtn, closeMenu);

  el.themeSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    state.settings.theme = btn.dataset.theme;
    saveState();
    applyAppearance();
  });

  el.accentSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('.swatch');
    if (!btn) return;
    state.settings.accent = btn.dataset.accent;
    saveState();
    applyAppearance();
  });

  el.openWrappedBtn.addEventListener('click', openWrapped);
  el.closeWrappedBtn.addEventListener('click', closeWrapped);
  el.wrappedPrev.addEventListener('click', () => {
    if (wrappedSlideIndex > 0) {
      wrappedSlideIndex -= 1;
      renderWrappedSlide();
    }
  });
  el.wrappedNext.addEventListener('click', () => {
    if (wrappedSlideIndex < 4) {
      wrappedSlideIndex += 1;
      renderWrappedSlide();
    }
  });
  el.wrappedPrevBtn.addEventListener('click', () => {
    if (wrappedSlideIndex > 0) {
      wrappedSlideIndex -= 1;
      renderWrappedSlide();
    }
  });
  el.wrappedNextBtn.addEventListener('click', () => {
    if (wrappedSlideIndex < 4) {
      wrappedSlideIndex += 1;
      renderWrappedSlide();
    } else {
      closeWrapped();
    }
  });

  // Swipe left/right on Wrapped story
  el.wrappedShell.addEventListener('touchstart', (e) => {
    wrappedTouchStartX = e.changedTouches[0].screenX;
  }, { passive: true });
  el.wrappedShell.addEventListener('touchend', (e) => {
    const diff = e.changedTouches[0].screenX - wrappedTouchStartX;
    if (Math.abs(diff) < 48) return;
    if (diff < 0 && wrappedSlideIndex < 4) {
      wrappedSlideIndex += 1;
      renderWrappedSlide();
    } else if (diff > 0 && wrappedSlideIndex > 0) {
      wrappedSlideIndex -= 1;
      renderWrappedSlide();
    }
  }, { passive: true });

  el.openSortBtn.addEventListener('click', openSortSheet);
  bindOverlayClose(el.sortOverlay, el.closeSortBtn, () => { el.sortOverlay.hidden = true; });
  el.sortList.addEventListener('click', (e) => {
    const btn = e.target.closest('.sort-option');
    if (!btn) return;
    state.settings.sortBy = btn.dataset.sort;
    saveState();
    el.sortOverlay.hidden = true;
    renderList();
  });

  el.openReviewBtn.addEventListener('click', openReviewSheet);
  bindOverlayClose(el.reviewOverlay, el.closeReviewBtn, () => { el.reviewOverlay.hidden = true; });

  el.openCategoriesBtn.addEventListener('click', openCategoriesSheet);
  bindOverlayClose(el.categoriesOverlay, el.closeCategoriesBtn, () => { el.categoriesOverlay.hidden = true; });
  el.addCategoryBtn.addEventListener('click', addCategory);
  el.newCategoryInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addCategory();
    }
  });

  bindOverlayClose(el.calendarOverlay, el.closeCalendarBtn, () => { el.calendarOverlay.hidden = true; });
  el.calPrevBtn.addEventListener('click', () => {
    calendarViewMonth -= 1;
    if (calendarViewMonth < 0) {
      calendarViewMonth = 11;
      calendarViewYear -= 1;
    }
    renderCalendarSheet();
  });
  el.calNextBtn.addEventListener('click', () => {
    calendarViewMonth += 1;
    if (calendarViewMonth > 11) {
      calendarViewMonth = 0;
      calendarViewYear += 1;
    }
    renderCalendarSheet();
  });

  bindOverlayClose(el.historyOverlay, el.closeHistoryBtn, () => { el.historyOverlay.hidden = true; });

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

  el.clearAllBtn.addEventListener('click', () => {
    const yearItems = getActiveYearItems();
    if (yearItems.length === 0) {
      closeMenu();
      return;
    }
    const backup = state.items.slice();
    state.items = state.items.filter((i) => getItemYear(i) !== state.activeYear);
    saveState();
    renderAll();
    closeMenu();
    showToast(`Vorsätze ${state.activeYear} gelöscht`, () => {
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
      [
        el.editorOverlay,
        el.menuOverlay,
        el.yearOverlay,
        el.categoriesOverlay,
        el.reviewOverlay,
        el.calendarOverlay,
        el.historyOverlay,
        el.sortOverlay,
        el.wrappedOverlay,
      ].forEach((ov) => { ov.hidden = true; });
      editingId = null;
      resetDeleteConfirm();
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
