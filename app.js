/* ==========================================================================
   Calm Daylight Daily & Weekly Personal Planner — app.js
   Unified Store + Habit-First Categories + Schedule Slots + Charts & Calendar
   ========================================================================== */

(() => {
  "use strict";

  const STORAGE_KEY = "calm_daylight_planner_v3";

  /* ------------------------------------------------------------------------
     Date & Formatting Helpers
     ------------------------------------------------------------------------ */
  function toIsoDate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function getTodayIso() {
    return toIsoDate(new Date());
  }

  function parseIsoDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function addDaysIso(iso, deltaDays) {
    const dt = parseIsoDate(iso);
    dt.setDate(dt.getDate() + deltaDays);
    return toIsoDate(dt);
  }

  function isPastDate(iso, referenceTodayIso = getTodayIso()) {
    return iso < referenceTodayIso;
  }

  function formatFullDate(iso) {
    const dt = parseIsoDate(iso);
    return dt.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }

  function formatWeekdayLong(iso) {
    return parseIsoDate(iso).toLocaleDateString("en-US", { weekday: "long" });
  }

  function formatWeekdayShort(iso) {
    return parseIsoDate(iso).toLocaleDateString("en-US", { weekday: "short" });
  }

  function formatShortMonthDay(iso) {
    return parseIsoDate(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  }

  function getIsoWeekNumber(iso) {
    const dt = parseIsoDate(iso);
    const utc = new Date(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()));
    const dayNum = utc.getUTCDay() || 7;
    utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
    return Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
  }

  // Monday-based week start (Mon = 0 .. Sun = 6)
  function getMondayStartIso(iso) {
    const dt = parseIsoDate(iso);
    const jsDay = dt.getDay(); // Sun = 0 .. Sat = 6
    const offsetFromMonday = (jsDay + 6) % 7;
    return addDaysIso(iso, -offsetFromMonday);
  }

  function slugifyCategoryId(name) {
    const base = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return base || `cat-${Date.now()}`;
  }

  function normalizeDaysOfWeek(days) {
    if (!Array.isArray(days)) return [];
    const unique = new Set();
    days.forEach((d) => {
      const n = Number(d);
      if (Number.isInteger(n) && n >= 0 && n <= 6) {
        unique.add(n);
      }
    });
    return Array.from(unique);
  }

  function isHabitScheduledOnDate(habit, iso) {
    if (habit.createdAt && iso < habit.createdAt) return false;
    const activeDays = normalizeDaysOfWeek(habit.daysOfWeek);
    if (activeDays.length === 0 || activeDays.length === 7) return true;
    const jsDay = parseIsoDate(iso).getDay(); // 0 = Sun .. 6 = Sat
    return activeDays.includes(jsDay);
  }

  function isTaskCompleted(task) {
    if (task.type === "numeric") {
      return Number(task.currentValue || 0) >= Number(task.target || 1);
    }
    return Boolean(task.completed);
  }

  /* ------------------------------------------------------------------------
     Initial Empty State
     ------------------------------------------------------------------------ */
  function buildDefaultState() {
    const todayIso = getTodayIso();
    const todayDate = parseIsoDate(todayIso);

    return {
      activeTab: "daily",
      selectedDate: todayIso,
      weekAnchorDate: todayIso,
      calendarYear: todayDate.getFullYear(),
      calendarMonth: todayDate.getMonth(),
      calendarSelectedDate: todayIso,
      categoryFilter: "all",
      chartRange: 14,
      chartSort: "default",
      selectedChartHabit: "all",
      categories: [
        { id: "work", tabLabel: "Work", title: "Work & Projects", accent: "#181818" },
        { id: "fitness", tabLabel: "Fitness", title: "Fitness & Movement", accent: "#8C5A3C" },
        { id: "self-care", tabLabel: "Self-care", title: "Self-care", accent: "#2F6F4E" },
      ],
      tasks: [],
      schedule: [],
      habits: [],
      reminders: [],
    };
  }

  function loadState() {
    const fallback = buildDefaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      const todayIso = getTodayIso();
      const validSelected =
        typeof parsed.selectedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.selectedDate)
          ? parsed.selectedDate
          : todayIso;

      const normalizedHabits = Array.isArray(parsed.habits)
        ? parsed.habits.map((h) => ({
            ...h,
            daysOfWeek: normalizeDaysOfWeek(h.daysOfWeek),
          }))
        : [];

      const normalizedTasks = Array.isArray(parsed.tasks)
        ? parsed.tasks.map((t) => ({
            ...t,
            type: t.type === "numeric" ? "numeric" : "binary",
            target: t.type === "numeric" ? Math.max(1, Number(t.target || 1)) : 1,
            unit: t.type === "numeric" ? (t.unit || "") : "",
            currentValue:
              t.type === "numeric"
                ? Math.max(0, Number(t.currentValue ?? (t.completed ? Number(t.target || 1) : 0)))
                : 0,
            completed:
              t.type === "numeric"
                ? Math.max(0, Number(t.currentValue ?? 0)) >= Math.max(1, Number(t.target || 1))
                : Boolean(t.completed),
          }))
        : [];

      return {
        ...fallback,
        ...parsed,
        selectedDate: validSelected,
        weekAnchorDate:
          typeof parsed.weekAnchorDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.weekAnchorDate)
            ? parsed.weekAnchorDate
            : validSelected,
        calendarSelectedDate:
          typeof parsed.calendarSelectedDate === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(parsed.calendarSelectedDate)
            ? parsed.calendarSelectedDate
            : validSelected,
        categories:
          Array.isArray(parsed.categories) && parsed.categories.length > 0
            ? parsed.categories
            : fallback.categories,
        tasks: normalizedTasks,
        habits: normalizedHabits,
        schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
        reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      };
    } catch {
      return fallback;
    }
  }

  let state = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  /* ------------------------------------------------------------------------
     URL Hash Sync for Active Tab
     ------------------------------------------------------------------------ */
  function readTabFromHash() {
    const match = window.location.hash.match(/^#tab=(daily|calendar|charts)$/);
    return match ? match[1] : null;
  }

  function writeTabToHash(tabName) {
    const nextHash = `#tab=${tabName}`;
    if (window.location.hash !== nextHash) {
      history.replaceState(null, "", nextHash);
    }
  }

  const hashTab = readTabFromHash();
  if (hashTab) {
    state.activeTab = hashTab;
  }

  /* ------------------------------------------------------------------------
     DOM References
     ------------------------------------------------------------------------ */
  const htmlEl = document.documentElement;
  const dirToggleBtn = document.getElementById("dirToggleBtn");
  const sectionTabs = document.querySelectorAll(".section-tab");
  const viewPanels = {
    daily: document.getElementById("viewDaily"),
    calendar: document.getElementById("viewCalendar"),
    charts: document.getElementById("viewCharts"),
  };

  // Daily view elements
  const dailyDateLabel = document.getElementById("dailyDateLabel");
  const dailyWeekLabel = document.getElementById("dailyWeekLabel");
  const dailyDayName = document.getElementById("dailyDayName");
  const weekStrip = document.getElementById("weekStrip");
  const categoryTabsContainer = document.getElementById("categoryTabs");
  const categoriesGrid = document.getElementById("categoriesGrid");
  const categoriesEmptyState = document.getElementById("categoriesEmptyState");
  const overallPercentEl = document.getElementById("overallPercent");
  const overallProgressFill = document.getElementById("overallProgressFill");
  const overallProgressTrack = document.querySelector(".progress-track[role='progressbar']");
  const dayMetricsWrap = document.querySelector(".day-header__metrics");
  const dailyHabitsNotice = document.getElementById("dailyHabitsNotice");
  const completedCountEl = document.getElementById("completedCount");
  const activeHabitsCountEl = document.getElementById("activeHabitsCount");
  const remainingCountEl = document.getElementById("remainingCount");
  const scheduleCountLabel = document.getElementById("scheduleCountLabel");
  const scheduleListEl = document.getElementById("scheduleList");
  const dailyHabitListEl = document.getElementById("dailyHabitList");
  const habitSummaryLabel = document.getElementById("habitSummaryLabel");
  const reminderDateLabel = document.getElementById("reminderDateLabel");
  const reminderListEl = document.getElementById("reminderList");

  // Calendar view elements
  const calendarMonthTitle = document.getElementById("calendarMonthTitle");
  const calendarGrid = document.getElementById("calendarGrid");
  const selectedDateHeading = document.getElementById("selectedDateHeading");
  const calDateItemsList = document.getElementById("calDateItemsList");
  const calDateRemindersList = document.getElementById("calDateRemindersList");
  const calDateHabitsList = document.getElementById("calDateHabitsList");

  // Charts view elements
  const rangeBtns = document.querySelectorAll(".range-btn");
  const habitChartSelect = document.getElementById("habitChartSelect");
  const habitSortSelect = document.getElementById("habitSortSelect");
  const habitChartsContainer = document.getElementById("habitChartsContainer");
  const chartTooltip = document.getElementById("chartTooltip");

  // Task / Habit Modal elements
  const taskModal = document.getElementById("taskModal");
  const modalTitle = document.getElementById("modalTitle");
  const taskForm = document.getElementById("taskForm");
  const taskTitleInput = document.getElementById("taskTitleInput");
  const taskDateInput = document.getElementById("taskDateInput");
  const taskCategoryField = document.getElementById("taskCategoryField");
  const taskCategorySelect = document.getElementById("taskCategorySelect");
  const taskScopeSelect = document.getElementById("taskScopeSelect");
  const taskTrackingTypeField = document.getElementById("taskTrackingTypeField");
  const taskTrackingTypeSelect = document.getElementById("taskTrackingTypeSelect");
  const taskTargetField = document.getElementById("taskTargetField");
  const taskTargetInput = document.getElementById("taskTargetInput");
  const taskUnitField = document.getElementById("taskUnitField");
  const taskUnitInput = document.getElementById("taskUnitInput");
  const taskNotesInput = document.getElementById("taskNotesInput");
  const habitDaysField = document.getElementById("habitDaysField");
  const habitDaysHint = document.getElementById("habitDaysHint");
  const dayPillBtns = document.querySelectorAll("#habitDaysGroup .day-pill-btn");

  // Habit Modal elements
  const habitModal = document.getElementById("habitModal");
  const habitForm = document.getElementById("habitForm");
  const habitNameInput = document.getElementById("habitNameInput");
  const habitTypeSelect = document.getElementById("habitTypeSelect");
  const habitTargetField = document.getElementById("habitTargetField");
  const habitTargetInput = document.getElementById("habitTargetInput");
  const habitUnitField = document.getElementById("habitUnitField");
  const habitUnitInput = document.getElementById("habitUnitInput");

  // Category Modal elements
  const categoryModal = document.getElementById("categoryModal");
  const categoryForm = document.getElementById("categoryForm");
  const categoryNameInput = document.getElementById("categoryNameInput");
  const categoryAccentSelect = document.getElementById("categoryAccentSelect");

  // Reminder Modal elements
  const reminderModal = document.getElementById("reminderModal");
  const reminderForm = document.getElementById("reminderForm");
  const reminderTitleInput = document.getElementById("reminderTitleInput");
  const reminderDateInput = document.getElementById("reminderDateInput");
  const reminderTimeInput = document.getElementById("reminderTimeInput");

  // Schedule Modal elements
  const scheduleModal = document.getElementById("scheduleModal");
  const scheduleForm = document.getElementById("scheduleForm");
  const scheduleHabitSelect = document.getElementById("scheduleHabitSelect");
  const scheduleStartInput = document.getElementById("scheduleStartInput");
  const scheduleEndInput = document.getElementById("scheduleEndInput");

  const toastRegion = document.getElementById("toastRegion");

  let editingItemRef = null; // { kind: "habit" | "task", id: string }
  let lastDeletedItem = null;
  let lastDeletedCategory = null;
  let selectedFormDays = [];

  /* ------------------------------------------------------------------------
     Toast Notifications & Past-Date Guard
     ------------------------------------------------------------------------ */
  function showToast(message, undoCallback = null) {
    if (!toastRegion) return;
    const toast = document.createElement("div");
    toast.className = "toast";

    const text = document.createElement("span");
    text.textContent = message;
    toast.appendChild(text);

    if (typeof undoCallback === "function") {
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "toast__action";
      undoBtn.textContent = "Undo";
      undoBtn.addEventListener("click", () => {
        undoCallback();
        toast.remove();
      });
      toast.appendChild(undoBtn);
    }

    toastRegion.appendChild(toast);
    setTimeout(() => toast.remove(), undoCallback ? 4500 : 2600);
  }

  function guardNotPastDate(iso, actionLabel = "modify") {
    const todayIso = getTodayIso();
    if (isPastDate(iso, todayIso)) {
      showToast(`Past dates (${iso}) are locked and read-only. Cannot ${actionLabel}.`);
      return false;
    }
    return true;
  }

  /* ------------------------------------------------------------------------
     Top Section Tab Navigation
     ------------------------------------------------------------------------ */
  function setActiveSection(sectionName, updateHash = true) {
    state.activeTab = sectionName;
    if (updateHash) writeTabToHash(sectionName);
    saveState();

    sectionTabs.forEach((tab) => {
      const isSelected = tab.dataset.section === sectionName;
      tab.classList.toggle("is-active", isSelected);
      tab.setAttribute("aria-selected", String(isSelected));
    });

    Object.entries(viewPanels).forEach(([key, panel]) => {
      if (panel) panel.hidden = key !== sectionName;
    });

    if (sectionName === "calendar") renderCalendar();
    if (sectionName === "charts") renderHabitCharts();
  }

  sectionTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.section;
      if (target) setActiveSection(target, true);
    });
  });

  window.addEventListener("hashchange", () => {
    const next = readTabFromHash();
    if (next && next !== state.activeTab) {
      setActiveSection(next, false);
    }
  });

  /* ------------------------------------------------------------------------
     Category Management Helpers
     ------------------------------------------------------------------------ */
  function syncTaskCategorySelect(selectedId = null) {
    if (!taskCategorySelect) return;
    taskCategorySelect.innerHTML = "";
    state.categories.forEach((cat) => {
      const opt = document.createElement("option");
      opt.value = cat.id;
      opt.textContent = cat.title;
      taskCategorySelect.appendChild(opt);
    });
    if (selectedId && state.categories.some((c) => c.id === selectedId)) {
      taskCategorySelect.value = selectedId;
    } else if (state.categories[0]) {
      taskCategorySelect.value = state.categories[0].id;
    }
  }

  function removeCategoryById(catId) {
    const idx = state.categories.findIndex((c) => c.id === catId);
    if (idx === -1) return;
    const [removedCat] = state.categories.splice(idx, 1);
    const affectedTasks = state.tasks.filter((t) => t.category === catId);
    state.tasks = state.tasks.filter((t) => t.category !== catId);

    if (state.categoryFilter === catId) {
      state.categoryFilter = "all";
    }

    lastDeletedCategory = {
      category: removedCat,
      index: idx,
      tasks: affectedTasks,
    };

    saveState();
    renderAll();

    showToast(`Removed "${removedCat.title}"`, () => {
      if (!lastDeletedCategory) return;
      state.categories.splice(lastDeletedCategory.index, 0, lastDeletedCategory.category);
      state.tasks.push(...lastDeletedCategory.tasks);
      lastDeletedCategory = null;
      saveState();
      renderAll();
    });
  }

  /* ------------------------------------------------------------------------
     Habit Completion & Streak Helpers
     ------------------------------------------------------------------------ */
  function isHabitCompletedOnDate(habit, iso) {
    const val = habit.logs?.[iso];
    if (habit.type === "numeric") {
      return Number(val || 0) >= Number(habit.target || 1);
    }
    return Number(val || 0) >= 1;
  }

  function setHabitCompletedOnDate(habit, iso, done) {
    if (!guardNotPastDate(iso, "update habit status")) return false;
    if (!habit.logs) habit.logs = {};
    if (habit.type === "numeric") {
      habit.logs[iso] = done ? Number(habit.target || 1) : 0;
    } else {
      habit.logs[iso] = done ? 1 : 0;
    }
    return true;
  }

  function recalculateStreaks() {
    const todayIso = getTodayIso();
    state.habits.forEach((habit) => {
      let streak = 0;
      let cursor = todayIso;
      if (!isHabitScheduledOnDate(habit, cursor) || !isHabitCompletedOnDate(habit, cursor)) {
        cursor = addDaysIso(cursor, -1);
      }
      while (cursor >= (habit.createdAt || "2020-01-01")) {
        if (!isHabitScheduledOnDate(habit, cursor)) {
          cursor = addDaysIso(cursor, -1);
          continue;
        }
        if (isHabitCompletedOnDate(habit, cursor)) {
          streak += 1;
          cursor = addDaysIso(cursor, -1);
        } else {
          break;
        }
      }
      habit.streak = streak;
    });
  }

  function getHabitConsistencyRate(habit, days) {
    if (days <= 0) return 0;
    const todayIso = getTodayIso();
    let scheduledDays = 0;
    let hits = 0;
    for (let i = days - 1; i >= 0; i--) {
      const iso = addDaysIso(todayIso, -i);
      if (!isHabitScheduledOnDate(habit, iso)) continue;
      scheduledDays += 1;
      if (isHabitCompletedOnDate(habit, iso)) hits += 1;
    }
    if (scheduledDays === 0) return 0;
    return Math.round((hits / scheduledDays) * 100);
  }

  /* ------------------------------------------------------------------------
     Daily Progress Calculation (Scheduled Habits + Day-Only Tasks + Reminders)
     ------------------------------------------------------------------------ */
  function getDayProgressMetrics(iso) {
    const validCatIds = new Set(state.categories.map((c) => c.id));
    const habitsForDate = state.habits.filter(
      (h) => (!h.category || validCatIds.has(h.category)) && isHabitScheduledOnDate(h, iso)
    );
    const dayTasksForDate = state.tasks.filter(
      (t) => t.date === iso && (!t.category || validCatIds.has(t.category))
    );
    const remindersForDate = state.reminders.filter((r) => r.date === iso);

    const doneHabits = habitsForDate.filter((h) => isHabitCompletedOnDate(h, iso)).length;
    const doneDayTasks = dayTasksForDate.filter((t) => isTaskCompleted(t)).length;
    const doneReminders = remindersForDate.filter((r) => Boolean(r.completed)).length;

    const totalItems = habitsForDate.length + dayTasksForDate.length + remindersForDate.length;
    const completedItems = doneHabits + doneDayTasks + doneReminders;
    const remainingItems = Math.max(0, totalItems - completedItems);
    const percent = totalItems === 0 ? 0 : Math.round((completedItems / totalItems) * 100);

    return {
      percent,
      completedItems,
      remainingItems,
      dailyHabitsCount: habitsForDate.length,
      doneHabits,
      dayTasksCount: dayTasksForDate.length,
      doneDayTasks,
      remindersCount: remindersForDate.length,
      doneReminders,
      habitsForDate,
      dayTasksForDate,
    };
  }

  function getDayProgressPercent(iso) {
    return getDayProgressMetrics(iso).percent;
  }

  /* ------------------------------------------------------------------------
     Render Daily View
     ------------------------------------------------------------------------ */
  function renderDailyView() {
    const todayIso = getTodayIso();
    const iso = state.selectedDate;
    const isLockedPastDay = isPastDate(iso, todayIso);

    if (dailyDateLabel) dailyDateLabel.textContent = formatFullDate(iso);
    if (dailyWeekLabel) dailyWeekLabel.textContent = `Week ${getIsoWeekNumber(iso)}`;
    if (dailyDayName) dailyDayName.textContent = formatWeekdayLong(iso);

    // Weekly strip (Monday through Sunday)
    if (weekStrip) {
      weekStrip.innerHTML = "";
      const mondayIso = getMondayStartIso(state.weekAnchorDate);

      for (let i = 0; i < 7; i++) {
        const dayIso = addDaysIso(mondayIso, i);
        const dt = parseIsoDate(dayIso);
        const pct = getDayProgressPercent(dayIso);
        const isSelected = dayIso === state.selectedDate;
        const isToday = dayIso === todayIso;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "day-chip";
        btn.setAttribute("role", "listitem");
        btn.style.setProperty("--progress", `${pct}%`);
        if (isSelected) {
          btn.classList.add("is-selected");
          btn.setAttribute("aria-current", "date");
        }
        if (isToday) {
          btn.classList.add("is-today");
        }

        btn.innerHTML = `
          <span class="day-chip__weekday">${formatWeekdayShort(dayIso)}</span>
          <span class="day-chip__ring"><span class="day-chip__number tabular-nums">${dt.getDate()}</span></span>
        `;

        btn.addEventListener("click", () => {
          state.selectedDate = dayIso;
          saveState();
          renderAll();
        });

        weekStrip.appendChild(btn);
      }
    }

    const metrics = getDayProgressMetrics(iso);
    const habitsForDate = metrics.habitsForDate;
    const dayTasksForDate = metrics.dayTasksForDate;

    // Render Category Filter Tabs (based on habits + day-only tasks)
    if (categoryTabsContainer) {
      categoryTabsContainer.innerHTML = "";

      const allCount = habitsForDate.length + dayTasksForDate.length;
      const allBtn = document.createElement("button");
      allBtn.type = "button";
      allBtn.className = `category-tab${state.categoryFilter === "all" ? " is-active" : ""}`;
      allBtn.setAttribute("role", "tab");
      allBtn.setAttribute("aria-selected", String(state.categoryFilter === "all"));
      allBtn.innerHTML = `<span>All</span><span class="category-tab__count">${allCount}</span>`;
      allBtn.addEventListener("click", () => {
        state.categoryFilter = "all";
        saveState();
        renderDailyView();
      });
      categoryTabsContainer.appendChild(allBtn);

      state.categories.forEach((cat) => {
        const count =
          habitsForDate.filter((h) => h.category === cat.id).length +
          dayTasksForDate.filter((t) => t.category === cat.id).length;
        const active = state.categoryFilter === cat.id;
        const tabBtn = document.createElement("button");
        tabBtn.type = "button";
        tabBtn.className = `category-tab${active ? " is-active" : ""}`;
        tabBtn.setAttribute("role", "tab");
        tabBtn.setAttribute("aria-selected", String(active));
        tabBtn.innerHTML = `<span>${cat.tabLabel || cat.title}</span><span class="category-tab__count">${count}</span>`;
        tabBtn.addEventListener("click", () => {
          state.categoryFilter = cat.id;
          saveState();
          renderDailyView();
        });
        categoryTabsContainer.appendChild(tabBtn);
      });
    }

    // Render Category Cards (scheduled habits + day-only tasks for selected date)
    if (categoriesGrid) {
      categoriesGrid.innerHTML = "";
      const visibleCategories = state.categories.filter(
        (cat) => state.categoryFilter === "all" || state.categoryFilter === cat.id
      );

      if (categoriesEmptyState) {
        categoriesEmptyState.hidden = state.categories.length > 0;
      }
      categoriesGrid.hidden = visibleCategories.length === 0;

      visibleCategories.forEach((cat) => {
        const catHabits = habitsForDate.filter((h) => h.category === cat.id);
        const catDayTasks = dayTasksForDate.filter((t) => t.category === cat.id);

        const catDoneHabits = catHabits.filter((h) => isHabitCompletedOnDate(h, iso)).length;
        const catDoneTasks = catDayTasks.filter((t) => isTaskCompleted(t)).length;
        const catTotal = catHabits.length + catDayTasks.length;
        const catDone = catDoneHabits + catDoneTasks;
        const catPct = catTotal === 0 ? 0 : Math.round((catDone / catTotal) * 100);

        const card = document.createElement("article");
        card.className = "category-card";
        card.dataset.category = cat.id;
        card.style.setProperty("--cat-progress", `${catPct}%`);
        if (cat.accent) {
          card.style.setProperty("--cat-accent", cat.accent);
        }

        const header = document.createElement("div");
        header.className = "category-card__header";

        const titleGroup = document.createElement("div");
        titleGroup.className = "category-card__title-group";
        titleGroup.innerHTML = `<h2 class="category-card__title">${cat.title}</h2>`;

        const controls = document.createElement("div");
        controls.className = "category-card__controls";

        const badge = document.createElement("span");
        badge.className = `category-card__badge${catTotal > 0 && catPct === 100 ? " is-complete" : ""}`;
        badge.textContent = `${catPct}%`;

        const removeCatBtn = document.createElement("button");
        removeCatBtn.type = "button";
        removeCatBtn.className = "category-remove-btn";
        removeCatBtn.setAttribute("aria-label", `Remove ${cat.title} category`);
        removeCatBtn.title = "Remove category";
        removeCatBtn.textContent = "×";
        removeCatBtn.addEventListener("click", () => removeCategoryById(cat.id));

        controls.append(badge, removeCatBtn);
        header.append(titleGroup, controls);

        const track = document.createElement("div");
        track.className = "category-card__progress-track";
        track.innerHTML = `<div class="category-card__progress-fill"></div>`;

        const ul = document.createElement("ul");
        ul.className = "task-list";

        if (catTotal === 0) {
          const empty = document.createElement("li");
          empty.className = "cal-empty";
          empty.textContent = "No habits or tasks for this day in this category.";
          ul.appendChild(empty);
        } else {
          // 1) Scheduled recurring habits for this day
          catHabits.forEach((habit) => {
            const done = isHabitCompletedOnDate(habit, iso);
            const li = document.createElement("li");
            li.className = `task-item${done ? " is-completed" : ""}`;

            const checkbox = document.createElement("input");
            checkbox.className = "task-checkbox";
            checkbox.type = "checkbox";
            checkbox.checked = done;
            checkbox.disabled = isLockedPastDay;
            checkbox.setAttribute("aria-label", habit.name);
            checkbox.addEventListener("change", () => {
              if (!setHabitCompletedOnDate(habit, iso, checkbox.checked)) {
                checkbox.checked = done;
                return;
              }
              recalculateStreaks();
              saveState();
              renderAll();
            });

            const body = document.createElement("div");
            body.className = "task-item__body";

            const titleSpan = document.createElement("span");
            titleSpan.className = "task-item__title";
            titleSpan.textContent = habit.name;
            body.appendChild(titleSpan);

            const metaParts = [];
            if (habit.streak > 0) metaParts.push(`${habit.streak}d streak`);
            if (habit.meta) metaParts.push(habit.meta);

            if (metaParts.length > 0) {
              const metaDiv = document.createElement("div");
              metaDiv.className = "task-item__meta";
              const metaSpan = document.createElement("span");
              metaSpan.textContent = metaParts.join(" • ");
              metaDiv.appendChild(metaSpan);
              body.appendChild(metaDiv);
            }

            const rightControls = document.createElement("div");
            rightControls.className = "habit-numeric-controls";

            if (habit.type === "numeric") {
              const currentVal = Number(habit.logs?.[iso] || 0);
              const decBtn = document.createElement("button");
              decBtn.type = "button";
              decBtn.className = "habit-step-btn";
              decBtn.disabled = isLockedPastDay;
              decBtn.setAttribute("aria-label", `Decrease ${habit.name}`);
              decBtn.textContent = "−";
              decBtn.addEventListener("click", () => {
                if (!guardNotPastDate(iso, "change habit value")) return;
                if (!habit.logs) habit.logs = {};
                habit.logs[iso] = Math.max(0, currentVal - 1);
                recalculateStreaks();
                saveState();
                renderAll();
              });

              const valBadge = document.createElement("span");
              valBadge.className = "habit-value-pill tabular-nums";
              valBadge.textContent = `${currentVal}/${habit.target} ${habit.unit || ""}`.trim();

              const incBtn = document.createElement("button");
              incBtn.type = "button";
              incBtn.className = "habit-step-btn";
              incBtn.disabled = isLockedPastDay;
              incBtn.setAttribute("aria-label", `Increase ${habit.name}`);
              incBtn.textContent = "+";
              incBtn.addEventListener("click", () => {
                if (!guardNotPastDate(iso, "change habit value")) return;
                if (!habit.logs) habit.logs = {};
                habit.logs[iso] = currentVal + 1;
                recalculateStreaks();
                saveState();
                renderAll();
              });

              rightControls.append(decBtn, valBadge, incBtn);
            }

            const actions = document.createElement("div");
            actions.className = "task-item__actions";

            const editBtn = document.createElement("button");
            editBtn.className = "task-action-btn";
            editBtn.type = "button";
            editBtn.disabled = isLockedPastDay;
            editBtn.setAttribute("aria-label", "Edit");
            editBtn.textContent = "✎";
            editBtn.addEventListener("click", () => openItemModal({ habit, date: iso }));

            const delBtn = document.createElement("button");
            delBtn.className = "task-action-btn";
            delBtn.type = "button";
            delBtn.disabled = isLockedPastDay;
            delBtn.setAttribute("aria-label", "Delete");
            delBtn.textContent = "×";
            delBtn.addEventListener("click", () => deleteHabitById(habit.id));

            actions.append(editBtn, delBtn);
            li.append(checkbox, body, rightControls, actions);
            ul.appendChild(li);
          });

          // 2) Day-only tasks strictly belonging to this selected date
          catDayTasks.forEach((task) => {
            const done = isTaskCompleted(task);
            const li = document.createElement("li");
            li.className = `task-item${done ? " is-completed" : ""}`;

            const checkbox = document.createElement("input");
            checkbox.className = "task-checkbox";
            checkbox.type = "checkbox";
            checkbox.checked = done;
            checkbox.disabled = isLockedPastDay;
            checkbox.setAttribute("aria-label", task.title);
            checkbox.addEventListener("change", () => {
              if (!guardNotPastDate(task.date || iso, "toggle task")) {
                checkbox.checked = done;
                return;
              }
              if (task.type === "numeric") {
                const targetNum = Math.max(1, Number(task.target || 1));
                task.currentValue = checkbox.checked ? targetNum : 0;
                task.completed = checkbox.checked;
              } else {
                task.completed = checkbox.checked;
              }
              saveState();
              renderAll();
            });

            const body = document.createElement("div");
            body.className = "task-item__body";

            const titleSpan = document.createElement("span");
            titleSpan.className = "task-item__title";
            titleSpan.textContent = task.title;
            body.appendChild(titleSpan);

            const metaDiv = document.createElement("div");
            metaDiv.className = "task-item__meta";

            const scopeTag = document.createElement("span");
            scopeTag.className = "task-tag";
            scopeTag.textContent = "Today only";
            metaDiv.appendChild(scopeTag);

            if (task.meta) {
              const metaSpan = document.createElement("span");
              metaSpan.textContent = task.meta;
              metaDiv.appendChild(metaSpan);
            }

            body.appendChild(metaDiv);

            const rightControls = document.createElement("div");
            rightControls.className = "habit-numeric-controls";

            if (task.type === "numeric") {
              const stepVal = Math.max(1, Number(task.step || 1));
              const curVal = Number(task.currentValue || 0);

              const decBtn = document.createElement("button");
              decBtn.type = "button";
              decBtn.className = "habit-step-btn";
              decBtn.disabled = isLockedPastDay;
              decBtn.setAttribute("aria-label", `Decrease ${task.title}`);
              decBtn.textContent = "−";
              decBtn.addEventListener("click", () => {
                if (!guardNotPastDate(task.date || iso, "update task counter")) return;
                const nextVal = Math.max(0, Number(task.currentValue || 0) - stepVal);
                task.currentValue = nextVal;
                task.completed = nextVal >= Math.max(1, Number(task.target || 1));
                saveState();
                renderAll();
              });

              const valBadge = document.createElement("span");
              valBadge.className = "habit-value-pill tabular-nums";
              valBadge.textContent = `${curVal}/${task.target} ${task.unit || ""}`.trim();

              const incBtn = document.createElement("button");
              incBtn.type = "button";
              incBtn.className = "habit-step-btn";
              incBtn.disabled = isLockedPastDay;
              incBtn.setAttribute("aria-label", `Increase ${task.title}`);
              incBtn.textContent = "+";
              incBtn.addEventListener("click", () => {
                if (!guardNotPastDate(task.date || iso, "update task counter")) return;
                const nextVal = Number(task.currentValue || 0) + stepVal;
                task.currentValue = nextVal;
                task.completed = nextVal >= Math.max(1, Number(task.target || 1));
                saveState();
                renderAll();
              });

              rightControls.append(decBtn, valBadge, incBtn);
            }

            const actions = document.createElement("div");
            actions.className = "task-item__actions";

            const editBtn = document.createElement("button");
            editBtn.className = "task-action-btn";
            editBtn.type = "button";
            editBtn.disabled = isLockedPastDay;
            editBtn.setAttribute("aria-label", "Edit");
            editBtn.textContent = "✎";
            editBtn.addEventListener("click", () => openItemModal({ task, date: task.date || iso }));

            const delBtn = document.createElement("button");
            delBtn.className = "task-action-btn";
            delBtn.type = "button";
            delBtn.disabled = isLockedPastDay;
            delBtn.setAttribute("aria-label", "Delete");
            delBtn.textContent = "×";
            delBtn.addEventListener("click", () => deleteTaskById(task.id));

            actions.append(editBtn, delBtn);
            li.append(checkbox, body, rightControls, actions);
            ul.appendChild(li);
          });
        }

        const quickAddBtn = document.createElement("button");
        quickAddBtn.type = "button";
        quickAddBtn.className = "quick-add-btn";
        quickAddBtn.disabled = isLockedPastDay;
        quickAddBtn.textContent = isLockedPastDay
          ? "Past date locked (read-only)"
          : `+ Add item to ${cat.tabLabel || cat.title}`;
        quickAddBtn.addEventListener("click", () => openItemModal({ category: cat.id, date: iso }));

        card.append(header, track, ul, quickAddBtn);
        categoriesGrid.appendChild(card);
      });
    }

    // Daily progress metrics & daily notice
    if (overallPercentEl) overallPercentEl.textContent = `${metrics.percent}%`;
    if (dayMetricsWrap) dayMetricsWrap.style.setProperty("--day-progress", `${metrics.percent}%`);
    if (overallProgressFill) overallProgressFill.style.inlineSize = `${metrics.percent}%`;
    if (overallProgressTrack) overallProgressTrack.setAttribute("aria-valuenow", String(metrics.percent));

    if (dailyHabitsNotice) {
      dailyHabitsNotice.textContent = isLockedPastDay
        ? `Past date (${iso}) is locked and read-only. You had ${metrics.dailyHabitsCount} scheduled habits and ${metrics.dayTasksCount} day tasks.`
        : `You have ${metrics.dailyHabitsCount} scheduled habits and ${metrics.dayTasksCount} day tasks today.`;
    }

    if (completedCountEl) completedCountEl.textContent = String(metrics.completedItems);
    if (activeHabitsCountEl) activeHabitsCountEl.textContent = String(metrics.dailyHabitsCount);
    if (remainingCountEl) remainingCountEl.textContent = String(metrics.remainingItems);

    // Disable add buttons on locked past dates
    const openTaskModalBtn = document.getElementById("openTaskModalBtn");
    const heroAddTaskBtn = document.getElementById("heroAddTaskBtn");
    const openReminderModalBtn = document.getElementById("openReminderModalBtn");
    const openScheduleModalBtn = document.getElementById("openScheduleModalBtn");
    if (openTaskModalBtn) openTaskModalBtn.disabled = isLockedPastDay;
    if (heroAddTaskBtn) heroAddTaskBtn.disabled = isLockedPastDay;
    if (openReminderModalBtn) openReminderModalBtn.disabled = isLockedPastDay;
    if (openScheduleModalBtn) openScheduleModalBtn.disabled = isLockedPastDay;

    // Schedule blocks (Habit time slots across the day)
    if (scheduleCountLabel) {
      scheduleCountLabel.textContent = `${state.schedule.length} time blocks`;
    }

    if (scheduleListEl) {
      scheduleListEl.innerHTML = "";
      if (state.schedule.length === 0) {
        const empty = document.createElement("div");
        empty.className = "cal-empty";
        empty.textContent = "No habit time slots scheduled yet. Use + Schedule Habit to set times.";
        scheduleListEl.appendChild(empty);
      } else {
        state.schedule.forEach((block) => {
          const linkedHabit = block.habitId
            ? state.habits.find((h) => h.id === block.habitId)
            : null;
          const displayTitle = linkedHabit ? linkedHabit.name : block.title;

          const div = document.createElement("div");
          div.className = `time-block${block.isNow ? " is-now" : ""}`;
          div.style.setProperty("--cat-accent", block.accent || "#181818");
          div.innerHTML = `
            <span class="time-block__time tabular-nums">${block.time}</span>
            <div class="time-block__content">
              <span class="time-block__title">${displayTitle}</span>
              <span class="time-block__category">${block.category}</span>
            </div>
          `;

          const delSlotBtn = document.createElement("button");
          delSlotBtn.type = "button";
          delSlotBtn.className = "task-action-btn";
          delSlotBtn.disabled = isLockedPastDay;
          delSlotBtn.setAttribute("aria-label", `Remove time slot ${displayTitle}`);
          delSlotBtn.textContent = "×";
          delSlotBtn.addEventListener("click", () => {
            if (!guardNotPastDate(iso, "remove time slots")) return;
            state.schedule = state.schedule.filter((s) => s.id !== block.id);
            saveState();
            renderDailyView();
            showToast("Time slot removed");
          });

          div.appendChild(delSlotBtn);
          scheduleListEl.appendChild(div);

          if (block.showNowLineAfter) {
            const line = document.createElement("div");
            line.className = "current-time-line";
            line.textContent = "Now";
            scheduleListEl.appendChild(line);
          }
        });
      }
    }

    // Habits list (only habits scheduled for the selected date)
    if (dailyHabitListEl) {
      dailyHabitListEl.innerHTML = "";
      let doneCount = 0;

      habitsForDate.forEach((habit) => {
        const done = isHabitCompletedOnDate(habit, iso);
        if (done) doneCount += 1;

        const li = document.createElement("li");
        li.className = "habit-row";

        const info = document.createElement("div");
        info.className = "habit-row__info";
        info.innerHTML = `
          <span class="habit-row__name">${habit.name}</span>
          <div class="habit-row__meta">
            <span class="habit-streak">${habit.streak} day streak</span>
          </div>
        `;

        const rightControls = document.createElement("div");
        rightControls.className = "habit-numeric-controls";

        if (habit.type === "numeric") {
          const currentVal = Number(habit.logs?.[iso] || 0);
          const decBtn = document.createElement("button");
          decBtn.type = "button";
          decBtn.className = "habit-step-btn";
          decBtn.disabled = isLockedPastDay;
          decBtn.setAttribute("aria-label", `Decrease ${habit.name}`);
          decBtn.textContent = "−";
          decBtn.addEventListener("click", () => {
            if (!guardNotPastDate(iso, "change habit value")) return;
            if (!habit.logs) habit.logs = {};
            habit.logs[iso] = Math.max(0, currentVal - 1);
            recalculateStreaks();
            saveState();
            renderAll();
          });

          const valBadge = document.createElement("span");
          valBadge.className = "habit-value-pill tabular-nums";
          valBadge.textContent = `${currentVal}/${habit.target} ${habit.unit || ""}`.trim();

          const incBtn = document.createElement("button");
          incBtn.type = "button";
          incBtn.className = "habit-step-btn";
          incBtn.disabled = isLockedPastDay;
          incBtn.setAttribute("aria-label", `Increase ${habit.name}`);
          incBtn.textContent = "+";
          incBtn.addEventListener("click", () => {
            if (!guardNotPastDate(iso, "change habit value")) return;
            if (!habit.logs) habit.logs = {};
            habit.logs[iso] = currentVal + 1;
            recalculateStreaks();
            saveState();
            renderAll();
          });

          rightControls.append(decBtn, valBadge, incBtn);
        }

        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = `habit-toggle${done ? " is-done" : ""}`;
        toggleBtn.disabled = isLockedPastDay;
        toggleBtn.setAttribute("aria-pressed", String(done));
        toggleBtn.setAttribute("aria-label", `Toggle ${habit.name}`);
        toggleBtn.textContent = "✓";
        toggleBtn.addEventListener("click", () => {
          if (!setHabitCompletedOnDate(habit, iso, !done)) return;
          recalculateStreaks();
          saveState();
          renderAll();
        });

        rightControls.appendChild(toggleBtn);
        li.append(info, rightControls);
        dailyHabitListEl.appendChild(li);
      });

      if (habitSummaryLabel) {
        habitSummaryLabel.textContent = `${doneCount} of ${habitsForDate.length} done`;
      }
    }

    // Upcoming Reminders for selected date / active week
    if (reminderDateLabel) {
      reminderDateLabel.textContent = "This week";
    }

    if (reminderListEl) {
      reminderListEl.innerHTML = "";
      const mondayIso = getMondayStartIso(state.weekAnchorDate);
      const sundayIso = addDaysIso(mondayIso, 6);
      const weekReminders = state.reminders.filter(
        (r) => !r.date || (r.date >= mondayIso && r.date <= sundayIso)
      );

      if (weekReminders.length === 0) {
        const empty = document.createElement("li");
        empty.className = "cal-empty";
        empty.textContent = "No reminders set for this week.";
        reminderListEl.appendChild(empty);
      } else {
        weekReminders.forEach((rem) => {
          const remLocked = Boolean(rem.date && isPastDate(rem.date, todayIso));
          const li = document.createElement("li");
          li.className = "reminder-item";

          const dateText = rem.timeLabel || (rem.date ? formatWeekdayShort(rem.date) : "");

          const main = document.createElement("div");
          main.className = "reminder-item__main";
          main.innerHTML = `
            <span class="reminder-item__title${rem.completed ? " is-done" : ""}">${rem.title}</span>
            ${dateText ? `<span class="reminder-item__date tabular-nums">${dateText}</span>` : ""}
          `;

          const actions = document.createElement("div");
          actions.className = "reminder-item__actions";

          const doneBtn = document.createElement("button");
          doneBtn.type = "button";
          doneBtn.className = `habit-toggle${rem.completed ? " is-done" : ""}`;
          doneBtn.disabled = remLocked;
          doneBtn.style.inlineSize = "30px";
          doneBtn.style.blockSize = "30px";
          doneBtn.setAttribute("aria-pressed", String(Boolean(rem.completed)));
          doneBtn.setAttribute("aria-label", `Toggle reminder ${rem.title}`);
          doneBtn.textContent = "✓";
          doneBtn.addEventListener("click", () => {
            if (rem.date && !guardNotPastDate(rem.date, "toggle reminder")) return;
            rem.completed = !rem.completed;
            saveState();
            renderAll();
          });

          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "task-action-btn";
          delBtn.disabled = remLocked;
          delBtn.setAttribute("aria-label", `Delete reminder ${rem.title}`);
          delBtn.textContent = "×";
          delBtn.addEventListener("click", () => {
            if (rem.date && !guardNotPastDate(rem.date, "delete reminder")) return;
            state.reminders = state.reminders.filter((item) => item.id !== rem.id);
            saveState();
            renderAll();
            showToast("Reminder removed");
          });

          actions.append(doneBtn, delBtn);
          li.append(main, actions);
          reminderListEl.appendChild(li);
        });
      }
    }
  }

  /* ------------------------------------------------------------------------
     Render Calendar Tab (Monday-First 7-Column Monthly Grid)
     ------------------------------------------------------------------------ */
  function renderCalendar() {
    if (!calendarGrid || !calendarMonthTitle) return;

    const todayIso = getTodayIso();
    const year = state.calendarYear;
    const month = state.calendarMonth;
    const monthDate = new Date(year, month, 1);

    calendarMonthTitle.textContent = monthDate.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });

    const firstDayOfMonth = new Date(year, month, 1);
    const startOffset = (firstDayOfMonth.getDay() + 6) % 7; // Monday = 0
    const gridStartDate = new Date(year, month, 1 - startOffset);

    const lastDayOfMonth = new Date(year, month + 1, 0);
    const totalCells = Math.max(35, Math.ceil((startOffset + lastDayOfMonth.getDate()) / 7) * 7);

    calendarGrid.innerHTML = "";

    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(
        gridStartDate.getFullYear(),
        gridStartDate.getMonth(),
        gridStartDate.getDate() + i
      );
      const cellIso = toIsoDate(cellDate);
      const isCurrentMonth = cellDate.getMonth() === month;
      const isToday = cellIso === todayIso;
      const isSelected = cellIso === state.calendarSelectedDate;

      const dayTasks = state.tasks.filter((t) => t.date === cellIso);
      const dayReminders = state.reminders.filter((r) => r.date === cellIso);
      const completedHabitsCount = state.habits.filter(
        (h) => isHabitScheduledOnDate(h, cellIso) && isHabitCompletedOnDate(h, cellIso)
      ).length;

      const cellBtn = document.createElement("button");
      cellBtn.type = "button";
      cellBtn.className = "cal-day";
      cellBtn.setAttribute("role", "gridcell");
      cellBtn.setAttribute(
        "aria-label",
        `${formatFullDate(cellIso)}, ${dayTasks.length} tasks, ${dayReminders.length} reminders`
      );

      if (!isCurrentMonth) cellBtn.classList.add("is-other-month");
      if (isToday) cellBtn.classList.add("is-today");
      if (isSelected) cellBtn.classList.add("is-selected");

      const topRow = document.createElement("div");
      topRow.className = "cal-day__top";

      const numSpan = document.createElement("span");
      numSpan.className = "cal-day__num";
      numSpan.textContent = String(cellDate.getDate());
      topRow.appendChild(numSpan);

      const activityCount = dayTasks.length + dayReminders.length + (completedHabitsCount > 0 ? 1 : 0);
      if (activityCount > 0) {
        const dotsWrap = document.createElement("span");
        dotsWrap.className = "cal-day__dots";
        dotsWrap.title = `${dayTasks.length} tasks, ${dayReminders.length} reminders, ${completedHabitsCount} habits done`;
        const dotCount = Math.min(3, activityCount);
        for (let d = 0; d < dotCount; d++) {
          const dot = document.createElement("span");
          dot.className = "cal-dot";
          dotsWrap.appendChild(dot);
        }
        topRow.appendChild(dotsWrap);
      }

      const chipsWrap = document.createElement("div");
      chipsWrap.className = "cal-day__chips";
      const combinedChips = [
        ...dayTasks.map((t) => ({ title: t.title, done: isTaskCompleted(t) })),
        ...dayReminders.map((r) => ({ title: `⏰ ${r.title}`, done: Boolean(r.completed) })),
      ];

      combinedChips.slice(0, 2).forEach((item) => {
        const chip = document.createElement("span");
        chip.className = `cal-event-chip${item.done ? " is-done" : ""}`;
        chip.textContent = item.title;
        chipsWrap.appendChild(chip);
      });

      if (combinedChips.length > 2) {
        const more = document.createElement("span");
        more.className = "cal-more-label";
        more.textContent = `+${combinedChips.length - 2} more`;
        chipsWrap.appendChild(more);
      }

      cellBtn.append(topRow, chipsWrap);
      cellBtn.addEventListener("click", () => {
        state.calendarSelectedDate = cellIso;
        if (!isCurrentMonth) {
          state.calendarYear = cellDate.getFullYear();
          state.calendarMonth = cellDate.getMonth();
        }
        saveState();
        renderCalendar();
      });

      calendarGrid.appendChild(cellBtn);
    }

    renderCalendarDetailPanel();
  }

  function renderCalendarDetailPanel() {
    const todayIso = getTodayIso();
    const selIso = state.calendarSelectedDate;
    const selLocked = isPastDate(selIso, todayIso);

    const calAddTaskBtn = document.getElementById("calAddTaskBtn");
    const calAddReminderBtn = document.getElementById("calAddReminderBtn");
    if (calAddTaskBtn) calAddTaskBtn.disabled = selLocked;
    if (calAddReminderBtn) calAddReminderBtn.disabled = selLocked;

    if (selectedDateHeading) {
      const lockSuffix = selLocked ? " (Locked)" : "";
      selectedDateHeading.textContent = `${formatWeekdayShort(selIso)}, ${formatShortMonthDay(selIso)}, ${parseIsoDate(selIso).getFullYear()}${lockSuffix}`;
    }

    if (calDateItemsList) {
      calDateItemsList.innerHTML = "";
      const tasksForDate = state.tasks.filter((t) => t.date === selIso);
      if (tasksForDate.length === 0) {
        calDateItemsList.innerHTML = `<li class="cal-empty">No tasks on this date.</li>`;
      } else {
        tasksForDate.forEach((task) => {
          const done = isTaskCompleted(task);
          const li = document.createElement("li");
          li.className = "cal-detail-item";
          li.innerHTML = `
            <span style="${done ? "text-decoration: line-through; opacity: 0.65;" : ""}">${task.title}</span>
            <span class="task-tag">Today only</span>
          `;
          calDateItemsList.appendChild(li);
        });
      }
    }

    if (calDateRemindersList) {
      calDateRemindersList.innerHTML = "";
      const remindersForDate = state.reminders.filter((r) => r.date === selIso);
      if (remindersForDate.length === 0) {
        calDateRemindersList.innerHTML = `<li class="cal-empty">No reminders on this date.</li>`;
      } else {
        remindersForDate.forEach((rem) => {
          const li = document.createElement("li");
          li.className = "cal-detail-item";
          li.innerHTML = `
            <span style="${rem.completed ? "text-decoration: line-through; opacity: 0.65;" : ""}">${rem.title}</span>
            <span class="reminder-item__date tabular-nums">${rem.timeLabel || "All day"}</span>
          `;
          calDateRemindersList.appendChild(li);
        });
      }
    }

    if (calDateHabitsList) {
      calDateHabitsList.innerHTML = "";
      const activeHabitsOnSel = state.habits.filter((h) => isHabitScheduledOnDate(h, selIso));
      if (activeHabitsOnSel.length === 0) {
        calDateHabitsList.innerHTML = `<li class="cal-empty">No habits scheduled on this date.</li>`;
      } else {
        activeHabitsOnSel.forEach((habit) => {
          const done = isHabitCompletedOnDate(habit, selIso);
          const li = document.createElement("li");
          li.className = "cal-detail-item";
          li.innerHTML = `
            <span>${habit.name}</span>
            <span class="habit-streak">${done ? "Done" : "Pending"}</span>
          `;
          calDateHabitsList.appendChild(li);
        });
      }
    }
  }

  /* ------------------------------------------------------------------------
     Render Charts Tab (Overall Habit Progress Chart + Per-Habit Checkmark Trend)
     ------------------------------------------------------------------------ */
  function hideTooltip() {
    if (chartTooltip) chartTooltip.hidden = true;
  }

  function showTooltip(evt, labelText) {
    if (!chartTooltip) return;
    chartTooltip.textContent = labelText;
    chartTooltip.hidden = false;
    const x = Math.min(window.innerWidth - 180, evt.clientX + 12);
    const y = Math.max(12, evt.clientY - 36);
    chartTooltip.style.insetInlineStart = `${x}px`;
    chartTooltip.style.insetBlockStart = `${y}px`;
  }

  function syncHabitChartSelect() {
    if (!habitChartSelect) return;
    const current = state.selectedChartHabit || "all";
    habitChartSelect.innerHTML = `<option value="all">All ongoing habits</option>`;
    state.habits.forEach((habit) => {
      const opt = document.createElement("option");
      opt.value = habit.id;
      opt.textContent = habit.name;
      habitChartSelect.appendChild(opt);
    });
    if (current !== "all" && !state.habits.some((h) => h.id === current)) {
      state.selectedChartHabit = "all";
    }
    habitChartSelect.value = state.selectedChartHabit;
  }

  function buildDayTicks(coords, maxTicks = 6) {
    if (coords.length <= maxTicks) return coords;
    const step = Math.ceil((coords.length - 1) / (maxTicks - 1));
    const ticks = [];
    for (let i = 0; i < coords.length; i += step) {
      ticks.push(coords[i]);
    }
    const last = coords[coords.length - 1];
    if (ticks[ticks.length - 1]?.iso !== last.iso) {
      ticks.push(last);
    }
    return ticks;
  }

  function buildOverallHabitProgressCard(days) {
    const todayIso = getTodayIso();
    const totalHabits = state.habits.length;
    const dailySeries = [];

    for (let i = days - 1; i >= 0; i--) {
      const iso = addDaysIso(todayIso, -i);
      const eligibleHabits = state.habits.filter((h) => isHabitScheduledOnDate(h, iso));
      const denom = eligibleHabits.length;
      const doneCount = eligibleHabits.filter((h) => isHabitCompletedOnDate(h, iso)).length;
      const pct = denom === 0 ? 0 : Math.round((doneCount / denom) * 100);
      dailySeries.push({ iso, doneCount, totalHabits: denom, pct });
    }

    const avgPct =
      dailySeries.length === 0
        ? 0
        : Math.round(dailySeries.reduce((sum, d) => sum + d.pct, 0) / dailySeries.length);

    const card = document.createElement("article");
    card.className = "habit-chart-card";

    const metaDiv = document.createElement("div");
    metaDiv.className = "habit-chart-card__meta";
    metaDiv.innerHTML = `
      <h2 class="habit-chart-card__name">Overall Habit Progress</h2>
      <div class="habit-chart-card__stats">
        <span class="habit-streak">Avg ${avgPct}%</span>
        <span class="habit-value-pill">${totalHabits} daily habits</span>
      </div>
    `;

    const plotDiv = document.createElement("div");
    plotDiv.className = "habit-chart-card__plot";

    const svgW = 680;
    const svgH = 124;
    const padLeft = 40;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 26;
    const plotW = svgW - padLeft - padRight;
    const plotH = svgH - padTop - padBottom;

    const svgNs = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNs, "svg");
    svg.setAttribute("viewBox", `0 0 ${svgW} ${svgH}`);
    svg.classList.add("habit-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `Overall daily habit completion over ${days} days`);

    const xAxis = document.createElementNS(svgNs, "line");
    xAxis.setAttribute("x1", String(padLeft));
    xAxis.setAttribute("y1", String(padTop + plotH));
    xAxis.setAttribute("x2", String(padLeft + plotW));
    xAxis.setAttribute("y2", String(padTop + plotH));
    xAxis.classList.add("chart-axis-line");
    svg.appendChild(xAxis);

    const topLabel = document.createElementNS(svgNs, "text");
    topLabel.setAttribute("x", String(padLeft - 6));
    topLabel.setAttribute("y", String(padTop + 4));
    topLabel.setAttribute("text-anchor", "end");
    topLabel.classList.add("chart-axis-text");
    topLabel.textContent = "100%";
    svg.appendChild(topLabel);

    const botLabel = document.createElementNS(svgNs, "text");
    botLabel.setAttribute("x", String(padLeft - 6));
    botLabel.setAttribute("y", String(padTop + plotH));
    botLabel.setAttribute("text-anchor", "end");
    botLabel.classList.add("chart-axis-text");
    botLabel.textContent = "0%";
    svg.appendChild(botLabel);

    const coords = dailySeries.map((pt, idx) => {
      const x =
        dailySeries.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (dailySeries.length - 1)) * plotW;
      const y = padTop + plotH - (pt.pct / 100) * plotH;
      return { ...pt, x, y };
    });

    let dPath = "";
    coords.forEach((pt, idx) => {
      dPath += `${idx === 0 ? "M" : " L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    });

    const linePath = document.createElementNS(svgNs, "path");
    linePath.setAttribute("d", dPath);
    linePath.classList.add("chart-line-path");
    svg.appendChild(linePath);

    coords.forEach((pt) => {
      const circle = document.createElementNS(svgNs, "circle");
      circle.setAttribute("cx", String(pt.x.toFixed(1)));
      circle.setAttribute("cy", String(pt.y.toFixed(1)));
      circle.setAttribute("r", days > 30 ? "2.8" : "4");
      circle.setAttribute("tabindex", "0");
      circle.classList.add("chart-point");
      if (pt.totalHabits > 0 && pt.pct === 100) {
        circle.classList.add("is-done");
      } else if (pt.totalHabits > 0 && pt.pct === 0) {
        circle.classList.add("is-missed");
      }

      const detailText = `${formatShortMonthDay(pt.iso)} • ${pt.pct}% done (${pt.doneCount}/${pt.totalHabits} habits)`;
      circle.addEventListener("mouseenter", (e) => showTooltip(e, detailText));
      circle.addEventListener("mousemove", (e) => showTooltip(e, detailText));
      circle.addEventListener("mouseleave", hideTooltip);
      circle.addEventListener("focus", (e) => showTooltip(e, detailText));
      circle.addEventListener("blur", hideTooltip);

      svg.appendChild(circle);
    });

    const ticks = buildDayTicks(coords, days <= 7 ? 7 : 6);
    ticks.forEach((tk, idx) => {
      const label = document.createElementNS(svgNs, "text");
      label.setAttribute("x", String(tk.x.toFixed(1)));
      label.setAttribute("y", String(svgH - 4));
      label.setAttribute(
        "text-anchor",
        idx === 0 ? "start" : idx === ticks.length - 1 ? "end" : "middle"
      );
      label.classList.add("chart-axis-text");
      label.textContent = formatShortMonthDay(tk.iso);
      svg.appendChild(label);
    });

    plotDiv.appendChild(svg);
    card.append(metaDiv, plotDiv);
    return card;
  }

  function renderHabitCharts() {
    if (!habitChartsContainer) return;
    hideTooltip();
    syncHabitChartSelect();
    habitChartsContainer.innerHTML = "";

    const todayIso = getTodayIso();
    const days = Number(state.chartRange) || 14;
    let list = [...state.habits];

    if (state.selectedChartHabit && state.selectedChartHabit !== "all") {
      list = list.filter((h) => h.id === state.selectedChartHabit);
    }

    if (state.chartSort === "streak") {
      list.sort((a, b) => (b.streak || 0) - (a.streak || 0));
    } else if (state.chartSort === "rate") {
      list.sort((a, b) => getHabitConsistencyRate(b, days) - getHabitConsistencyRate(a, days));
    }

    if (state.habits.length === 0) {
      habitChartsContainer.innerHTML = `
        <div class="empty-state">
          <h2 class="empty-state__title">No ongoing habits yet</h2>
          <p class="empty-state__desc">Add habits in the Daily tab to view their completion trends here.</p>
        </div>
      `;
      return;
    }

    // Overall daily habit progress chart across days
    habitChartsContainer.appendChild(buildOverallHabitProgressCard(days));

    const svgW = 680;
    const svgH = 124;
    const padLeft = 36;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 26;
    const plotW = svgW - padLeft - padRight;
    const plotH = svgH - padTop - padBottom;

    list.forEach((habit) => {
      const card = document.createElement("article");
      card.className = "habit-chart-card";

      const rate = getHabitConsistencyRate(habit, days);
      const pointsData = [];
      for (let i = days - 1; i >= 0; i--) {
        const iso = addDaysIso(todayIso, -i);
        const scheduled = isHabitScheduledOnDate(habit, iso);
        const rawVal = Number(habit.logs?.[iso] ?? 0);
        const checked = scheduled && isHabitCompletedOnDate(habit, iso);
        const numericVal = habit.type === "numeric" ? (scheduled ? rawVal : 0) : checked ? 1 : 0;
        pointsData.push({ iso, rawVal, numericVal, checked, scheduled });
      }

      const maxVal =
        habit.type === "numeric"
          ? Math.max(Number(habit.target || 1), ...pointsData.map((p) => p.numericVal), 1)
          : 1;
      const minVal = 0;

      const metaDiv = document.createElement("div");
      metaDiv.className = "habit-chart-card__meta";
      metaDiv.innerHTML = `
        <h2 class="habit-chart-card__name">${habit.name}</h2>
        <div class="habit-chart-card__stats">
          <span class="habit-streak">${habit.streak}d streak</span>
          <span class="habit-value-pill">${rate}% (${days}D)</span>
        </div>
      `;

      const plotDiv = document.createElement("div");
      plotDiv.className = "habit-chart-card__plot";

      const svgNs = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(svgNs, "svg");
      svg.setAttribute("viewBox", `0 0 ${svgW} ${svgH}`);
      svg.classList.add("habit-svg");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", `${habit.name} completion trend over ${days} days`);

      const xAxis = document.createElementNS(svgNs, "line");
      xAxis.setAttribute("x1", String(padLeft));
      xAxis.setAttribute("y1", String(padTop + plotH));
      xAxis.setAttribute("x2", String(padLeft + plotW));
      xAxis.setAttribute("y2", String(padTop + plotH));
      xAxis.classList.add("chart-axis-line");
      svg.appendChild(xAxis);

      const maxLabel = document.createElementNS(svgNs, "text");
      maxLabel.setAttribute("x", String(padLeft - 6));
      maxLabel.setAttribute("y", String(padTop + 4));
      maxLabel.setAttribute("text-anchor", "end");
      maxLabel.classList.add("chart-axis-text");
      maxLabel.textContent = habit.type === "numeric" ? `${maxVal}` : "✓";
      svg.appendChild(maxLabel);

      const minLabel = document.createElementNS(svgNs, "text");
      minLabel.setAttribute("x", String(padLeft - 6));
      minLabel.setAttribute("y", String(padTop + plotH));
      minLabel.setAttribute("text-anchor", "end");
      minLabel.classList.add("chart-axis-text");
      minLabel.textContent = habit.type === "numeric" ? "0" : "×";
      svg.appendChild(minLabel);

      if (habit.type === "numeric" && habit.target) {
        const clampedTarget = Math.min(maxVal, Math.max(minVal, Number(habit.target)));
        const targetY = padTop + plotH - ((clampedTarget - minVal) / (maxVal - minVal || 1)) * plotH;
        const targetLine = document.createElementNS(svgNs, "line");
        targetLine.setAttribute("x1", String(padLeft));
        targetLine.setAttribute("y1", String(targetY));
        targetLine.setAttribute("x2", String(padLeft + plotW));
        targetLine.setAttribute("y2", String(targetY));
        targetLine.classList.add("chart-target-line");
        svg.appendChild(targetLine);
      }

      const coords = pointsData.map((pt, idx) => {
        const x = days === 1 ? padLeft + plotW / 2 : padLeft + (idx / (days - 1)) * plotW;
        const ratio = (pt.numericVal - minVal) / (maxVal - minVal || 1);
        const y = padTop + plotH - ratio * plotH;
        return { ...pt, x, y };
      });

      let dPath = "";
      coords.forEach((pt, idx) => {
        if (idx === 0) {
          dPath += `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
        } else if (habit.type === "binary") {
          const prev = coords[idx - 1];
          dPath += ` L ${pt.x.toFixed(1)} ${prev.y.toFixed(1)} L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
        } else {
          dPath += ` L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
        }
      });

      const linePath = document.createElementNS(svgNs, "path");
      linePath.setAttribute("d", dPath);
      linePath.classList.add("chart-line-path");
      svg.appendChild(linePath);

      coords.forEach((pt) => {
        const circle = document.createElementNS(svgNs, "circle");
        circle.setAttribute("cx", String(pt.x.toFixed(1)));
        circle.setAttribute("cy", String(pt.y.toFixed(1)));
        circle.setAttribute("r", days > 30 ? "2.8" : "4");
        circle.setAttribute("tabindex", "0");
        circle.classList.add("chart-point");
        if (!pt.scheduled) {
          circle.style.opacity = "0.4";
        } else if (pt.checked) {
          circle.classList.add("is-done");
        } else {
          circle.classList.add("is-missed");
        }

        const statusLabel = !pt.scheduled
          ? "Not scheduled"
          : pt.checked
            ? "Checked ✓"
            : "Not checked ×";
        const detailText =
          habit.type === "numeric" && pt.scheduled
            ? `${formatShortMonthDay(pt.iso)} • ${habit.name}: ${pt.rawVal} ${habit.unit || ""} (${statusLabel})`.trim()
            : `${formatShortMonthDay(pt.iso)} • ${habit.name}: ${statusLabel}`;

        circle.addEventListener("mouseenter", (e) => showTooltip(e, detailText));
        circle.addEventListener("mousemove", (e) => showTooltip(e, detailText));
        circle.addEventListener("mouseleave", hideTooltip);
        circle.addEventListener("focus", (e) => showTooltip(e, detailText));
        circle.addEventListener("blur", hideTooltip);

        svg.appendChild(circle);
      });

      const ticks = buildDayTicks(coords, days <= 7 ? 7 : 6);
      ticks.forEach((tk, idx) => {
        const label = document.createElementNS(svgNs, "text");
        label.setAttribute("x", String(tk.x.toFixed(1)));
        label.setAttribute("y", String(svgH - 4));
        label.setAttribute(
          "text-anchor",
          idx === 0 ? "start" : idx === ticks.length - 1 ? "end" : "middle"
        );
        label.classList.add("chart-axis-text");
        label.textContent = formatShortMonthDay(tk.iso);
        svg.appendChild(label);
      });

      plotDiv.appendChild(svg);
      card.append(metaDiv, plotDiv);
      habitChartsContainer.appendChild(card);
    });
  }

  /* ------------------------------------------------------------------------
     Day-of-Week Selector, Tracking Style & Scope Lock Helpers in Item Modal
     ------------------------------------------------------------------------ */
  function syncDayPillButtons() {
    dayPillBtns.forEach((btn) => {
      const dayNum = Number(btn.dataset.day);
      const isSelected = selectedFormDays.includes(dayNum);
      btn.classList.toggle("is-selected", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });

    if (habitDaysHint) {
      if (selectedFormDays.length === 0 || selectedFormDays.length === 7) {
        habitDaysHint.textContent = "All days if none selected";
      } else {
        habitDaysHint.textContent = `${selectedFormDays.length} day(s) selected`;
      }
    }
  }

  function syncTaskNumericFieldsVisibility() {
    const isNumeric = taskTrackingTypeSelect?.value === "numeric";
    if (taskTargetField) taskTargetField.hidden = !isNumeric;
    if (taskUnitField) taskUnitField.hidden = !isNumeric;
  }

  function applyScopeLockState() {
    const isDayOnly = taskScopeSelect?.value === "day-only";

    if (taskCategorySelect) {
      taskCategorySelect.disabled = isDayOnly;
    }
    if (taskCategoryField) {
      taskCategoryField.classList.toggle("is-locked", isDayOnly);
    }

    if (habitDaysField) {
      habitDaysField.classList.toggle("is-locked", isDayOnly);
    }
    dayPillBtns.forEach((btn) => {
      btn.disabled = isDayOnly;
      if (isDayOnly) {
        btn.classList.remove("is-selected");
        btn.setAttribute("aria-pressed", "false");
      }
    });

    if (isDayOnly) {
      selectedFormDays = [];
      if (habitDaysHint) {
        habitDaysHint.textContent = "Locked for day-only task";
      }
    } else {
      syncDayPillButtons();
    }

    syncTaskNumericFieldsVisibility();
  }

  dayPillBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (taskScopeSelect?.value === "day-only" || btn.disabled) return;
      const dayNum = Number(btn.dataset.day);
      if (selectedFormDays.includes(dayNum)) {
        selectedFormDays = selectedFormDays.filter((d) => d !== dayNum);
      } else {
        selectedFormDays = [...selectedFormDays, dayNum];
      }
      syncDayPillButtons();
    });
  });

  taskScopeSelect?.addEventListener("change", () => {
    applyScopeLockState();
  });

  taskTrackingTypeSelect?.addEventListener("change", () => {
    syncTaskNumericFieldsVisibility();
  });

  /* ------------------------------------------------------------------------
     Modal Handlers (Habit/Day-Item, Recurring Habit, Category, Reminder, Schedule)
     ------------------------------------------------------------------------ */
  function openItemModal({
    category = null,
    date = null,
    habit = null,
    task = null,
    scope = null,
  } = {}) {
    const targetDate = date || state.selectedDate || getTodayIso();
    if (!guardNotPastDate(targetDate, "add or edit items")) return;
    if (!taskModal || !taskForm) return;
    if (state.categories.length === 0) {
      showToast("Add a category first");
      openCategoryModal();
      return;
    }

    if (habit) {
      editingItemRef = { kind: "habit", id: habit.id };
      syncTaskCategorySelect(habit.category);
      if (modalTitle) modalTitle.textContent = "Edit Habit";
      if (taskTitleInput) taskTitleInput.value = habit.name;
      if (taskDateInput) taskDateInput.value = targetDate;
      if (taskScopeSelect) {
        taskScopeSelect.value = "habit";
        taskScopeSelect.disabled = true;
      }
      if (taskTrackingTypeSelect) {
        taskTrackingTypeSelect.value = habit.type === "numeric" ? "numeric" : "binary";
      }
      if (taskTargetInput) {
        taskTargetInput.value = String(habit.target || 10);
      }
      if (taskUnitInput) {
        taskUnitInput.value = habit.unit || "";
      }
      if (taskNotesInput) taskNotesInput.value = habit.meta || "";
      selectedFormDays = normalizeDaysOfWeek(habit.daysOfWeek);
      applyScopeLockState();
    } else if (task) {
      editingItemRef = { kind: "task", id: task.id };
      syncTaskCategorySelect(task.category);
      if (modalTitle) modalTitle.textContent = "Edit Day Task";
      if (taskTitleInput) taskTitleInput.value = task.title;
      if (taskDateInput) taskDateInput.value = task.date || targetDate;
      if (taskScopeSelect) {
        taskScopeSelect.value = "day-only";
        taskScopeSelect.disabled = false;
      }
      if (taskTrackingTypeSelect) {
        taskTrackingTypeSelect.value = task.type === "numeric" ? "numeric" : "binary";
      }
      if (taskTargetInput) {
        taskTargetInput.value = String(task.target || 10);
      }
      if (taskUnitInput) {
        taskUnitInput.value = task.unit || "";
      }
      if (taskNotesInput) taskNotesInput.value = task.meta || "";
      selectedFormDays = [];
      applyScopeLockState();
    } else {
      editingItemRef = null;
      taskForm.reset();
      syncTaskCategorySelect(category);
      const initialScope = scope === "day-only" ? "day-only" : "habit";
      if (modalTitle) {
        modalTitle.textContent = initialScope === "day-only" ? "Add Day Task" : "Add Habit";
      }
      if (taskDateInput) taskDateInput.value = targetDate;
      if (taskScopeSelect) {
        taskScopeSelect.value = initialScope;
        taskScopeSelect.disabled = false;
      }
      if (taskTrackingTypeSelect) {
        taskTrackingTypeSelect.value = "binary";
      }
      if (taskTargetInput) {
        taskTargetInput.value = "10";
      }
      if (taskUnitInput) {
        taskUnitInput.value = "";
      }
      selectedFormDays = [];
      applyScopeLockState();
    }

    taskModal.hidden = false;
    taskTitleInput?.focus();
  }

  function closeTaskModal() {
    if (!taskModal) return;
    taskModal.hidden = true;
    editingItemRef = null;
    selectedFormDays = [];
    if (taskScopeSelect) taskScopeSelect.disabled = false;
  }

  function deleteHabitById(habitId) {
    if (!guardNotPastDate(state.selectedDate, "delete habit")) return;
    const idx = state.habits.findIndex((h) => h.id === habitId);
    if (idx === -1) return;
    const [removed] = state.habits.splice(idx, 1);
    lastDeletedItem = { kind: "habit", item: removed, index: idx };
    saveState();
    renderAll();

    showToast("Habit deleted", () => {
      if (!lastDeletedItem || lastDeletedItem.kind !== "habit") return;
      state.habits.splice(lastDeletedItem.index, 0, lastDeletedItem.item);
      lastDeletedItem = null;
      saveState();
      renderAll();
    });
  }

  function deleteTaskById(taskId) {
    if (!guardNotPastDate(state.selectedDate, "delete task")) return;
    const idx = state.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return;
    const [removed] = state.tasks.splice(idx, 1);
    lastDeletedItem = { kind: "task", item: removed, index: idx };
    saveState();
    renderAll();

    showToast("Task deleted", () => {
      if (!lastDeletedItem || lastDeletedItem.kind !== "task") return;
      state.tasks.splice(lastDeletedItem.index, 0, lastDeletedItem.item);
      lastDeletedItem = null;
      saveState();
      renderAll();
    });
  }

  taskForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = taskTitleInput?.value.trim() || "";
    const date = taskDateInput?.value || state.selectedDate || getTodayIso();
    if (!guardNotPastDate(date, "save changes on a past date")) return;

    const scope = taskScopeSelect?.value || "habit";
    const trackingType = taskTrackingTypeSelect?.value === "numeric" ? "numeric" : "binary";
    const targetVal =
      trackingType === "numeric" ? Math.max(1, Number(taskTargetInput?.value || 10)) : 1;
    const unitVal = trackingType === "numeric" ? (taskUnitInput?.value.trim() || "units") : "";

    const category =
      scope === "day-only"
        ? state.categories[0]?.id || "work"
        : taskCategorySelect?.value || state.categories[0]?.id || "work";
    const meta = taskNotesInput?.value.trim() || "";
    const daysOfWeek = scope === "day-only" ? [] : normalizeDaysOfWeek(selectedFormDays);
    if (!title) return;

    if (editingItemRef && editingItemRef.kind === "habit") {
      const existing = state.habits.find((h) => h.id === editingItemRef.id);
      if (existing) {
        existing.name = title;
        existing.category = category;
        existing.meta = meta;
        existing.daysOfWeek = daysOfWeek;
        existing.type = trackingType;
        existing.target = targetVal;
        existing.unit = unitVal;
      }
      recalculateStreaks();
      showToast("Habit updated");
    } else if (editingItemRef && editingItemRef.kind === "task") {
      const existing = state.tasks.find((t) => t.id === editingItemRef.id);
      if (existing) {
        const curNum = Number(existing.currentValue || 0);
        existing.title = title;
        existing.date = date;
        existing.category = category;
        existing.meta = meta;
        existing.scope = "day-only";
        existing.type = trackingType;
        existing.target = targetVal;
        existing.unit = unitVal;
        if (trackingType === "numeric") {
          existing.currentValue = curNum;
          existing.completed = curNum >= targetVal;
        } else {
          existing.currentValue = 0;
        }
      }
      showToast("Day task updated");
    } else if (scope === "day-only") {
      state.tasks.push({
        id: `t-${Date.now()}`,
        date,
        category,
        title,
        meta,
        scope: "day-only",
        type: trackingType,
        target: targetVal,
        unit: unitVal,
        step: 1,
        currentValue: 0,
        completed: false,
      });
      showToast("Added for this day only");
    } else {
      state.habits.push({
        id: `h-${Date.now()}`,
        name: title,
        category,
        scope: "habit",
        meta,
        daysOfWeek,
        type: trackingType,
        target: targetVal,
        unit: unitVal,
        streak: 0,
        createdAt: date,
        logs: {},
      });
      recalculateStreaks();
      showToast("Habit added");
    }

    state.selectedDate = date;
    state.weekAnchorDate = date;
    state.calendarSelectedDate = date;
    saveState();
    closeTaskModal();
    renderAll();
  });

  function openHabitModal() {
    if (!guardNotPastDate(state.selectedDate, "add habit")) return;
    if (!habitModal || !habitForm) return;
    habitForm.reset();
    if (habitTargetField) habitTargetField.hidden = true;
    if (habitUnitField) habitUnitField.hidden = true;
    habitModal.hidden = false;
    habitNameInput?.focus();
  }

  function closeHabitModal() {
    if (!habitModal) return;
    habitModal.hidden = true;
  }

  habitTypeSelect?.addEventListener("change", () => {
    const isNumeric = habitTypeSelect.value === "numeric";
    if (habitTargetField) habitTargetField.hidden = !isNumeric;
    if (habitUnitField) habitUnitField.hidden = !isNumeric;
  });

  habitForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const targetDate = state.selectedDate || getTodayIso();
    if (!guardNotPastDate(targetDate, "add habit")) return;

    const name = habitNameInput?.value.trim() || "";
    if (!name) return;
    const type = habitTypeSelect?.value === "numeric" ? "numeric" : "binary";
    const target = type === "numeric" ? Math.max(1, Number(habitTargetInput?.value || 10)) : 1;
    const unit = type === "numeric" ? (habitUnitInput?.value.trim() || "units") : "";

    state.habits.push({
      id: `h-${Date.now()}`,
      name,
      category: state.categories[0]?.id || "self-care",
      scope: "habit",
      meta: "",
      daysOfWeek: [],
      type,
      target,
      unit,
      streak: 0,
      createdAt: targetDate,
      logs: {},
    });

    recalculateStreaks();
    saveState();
    closeHabitModal();
    renderAll();
    showToast("Habit added");
  });

  function openCategoryModal() {
    if (!categoryModal || !categoryForm) return;
    categoryForm.reset();
    categoryModal.hidden = false;
    categoryNameInput?.focus();
  }

  function closeCategoryModal() {
    if (!categoryModal) return;
    categoryModal.hidden = true;
  }

  categoryForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const rawName = categoryNameInput?.value.trim() || "";
    if (!rawName) return;
    const accent = categoryAccentSelect?.value || "#181818";

    let baseSlug = slugifyCategoryId(rawName);
    let uniqueId = baseSlug;
    let counter = 2;
    while (state.categories.some((c) => c.id === uniqueId)) {
      uniqueId = `${baseSlug}-${counter}`;
      counter += 1;
    }

    const shortLabel = rawName.split("&")[0].trim().split(/\s+/).slice(0, 2).join(" ");

    state.categories.push({
      id: uniqueId,
      tabLabel: shortLabel || rawName,
      title: rawName,
      accent,
    });

    saveState();
    closeCategoryModal();
    renderAll();
    showToast(`Added "${rawName}"`);
  });

  function openReminderModal(dateIso = null) {
    const targetDate = dateIso || state.selectedDate || getTodayIso();
    if (!guardNotPastDate(targetDate, "add reminder")) return;
    if (!reminderModal || !reminderForm) return;
    reminderForm.reset();
    if (reminderDateInput) {
      reminderDateInput.value = targetDate;
    }
    reminderModal.hidden = false;
    reminderTitleInput?.focus();
  }

  function closeReminderModal() {
    if (!reminderModal) return;
    reminderModal.hidden = true;
  }

  reminderForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = reminderTitleInput?.value.trim() || "";
    const date = reminderDateInput?.value || state.selectedDate || getTodayIso();
    if (!guardNotPastDate(date, "add reminder on a past date")) return;

    const rawTime = reminderTimeInput?.value.trim() || "";
    if (!title) return;

    const timeLabel = rawTime || (date ? formatWeekdayShort(date) : "");

    state.reminders.push({
      id: `r-${Date.now()}`,
      date,
      title,
      timeLabel,
      completed: false,
    });

    saveState();
    closeReminderModal();
    renderAll();
    showToast("Reminder added");
  });

  function openScheduleModal() {
    if (!guardNotPastDate(state.selectedDate, "schedule habit")) return;
    if (!scheduleModal || !scheduleForm || !scheduleHabitSelect) return;
    if (state.habits.length === 0) {
      showToast("Add a habit first before scheduling a time slot");
      return;
    }

    scheduleForm.reset();
    scheduleHabitSelect.innerHTML = "";
    state.habits.forEach((h) => {
      const opt = document.createElement("option");
      opt.value = h.id;
      opt.textContent = h.name;
      scheduleHabitSelect.appendChild(opt);
    });
    if (scheduleStartInput) scheduleStartInput.value = "08:00";
    if (scheduleEndInput) scheduleEndInput.value = "09:00";

    scheduleModal.hidden = false;
    scheduleHabitSelect.focus();
  }

  function closeScheduleModal() {
    if (!scheduleModal) return;
    scheduleModal.hidden = true;
  }

  scheduleForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!guardNotPastDate(state.selectedDate, "add time slot")) return;
    const habitId = scheduleHabitSelect?.value;
    const startVal = scheduleStartInput?.value || "08:00";
    const endVal = scheduleEndInput?.value || "09:00";
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) return;

    const catObj = state.categories.find((c) => c.id === habit.category);

    state.schedule.push({
      id: `s-${Date.now()}`,
      habitId: habit.id,
      time: `${startVal} - ${endVal}`,
      title: habit.name,
      category: catObj ? catObj.title : "Habit",
      accent: catObj?.accent || "#181818",
      isNow: false,
      showNowLineAfter: false,
    });

    saveState();
    closeScheduleModal();
    renderDailyView();
    showToast("Habit time slot added");
  });

  /* ------------------------------------------------------------------------
     Event Listeners for Controls & Navigation
     ------------------------------------------------------------------------ */
  document.getElementById("openTaskModalBtn")?.addEventListener("click", () =>
    openItemModal({ date: state.selectedDate })
  );
  document.getElementById("heroAddTaskBtn")?.addEventListener("click", () =>
    openItemModal({ date: state.selectedDate })
  );
  document.getElementById("calAddTaskBtn")?.addEventListener("click", () =>
    openItemModal({ date: state.calendarSelectedDate, scope: "day-only" })
  );
  document.getElementById("closeTaskModalBtn")?.addEventListener("click", closeTaskModal);
  document.getElementById("cancelTaskBtn")?.addEventListener("click", closeTaskModal);
  taskModal?.addEventListener("click", (e) => {
    if (e.target === taskModal) closeTaskModal();
  });

  document.getElementById("closeHabitModalBtn")?.addEventListener("click", closeHabitModal);
  document.getElementById("cancelHabitBtn")?.addEventListener("click", closeHabitModal);
  habitModal?.addEventListener("click", (e) => {
    if (e.target === habitModal) closeHabitModal();
  });

  document.getElementById("openCategoryModalBtn")?.addEventListener("click", openCategoryModal);
  document.getElementById("emptyAddCategoryBtn")?.addEventListener("click", openCategoryModal);
  document.getElementById("closeCategoryModalBtn")?.addEventListener("click", closeCategoryModal);
  document.getElementById("cancelCategoryBtn")?.addEventListener("click", closeCategoryModal);
  categoryModal?.addEventListener("click", (e) => {
    if (e.target === categoryModal) closeCategoryModal();
  });

  document.getElementById("openReminderModalBtn")?.addEventListener("click", () =>
    openReminderModal(state.selectedDate)
  );
  document.getElementById("calAddReminderBtn")?.addEventListener("click", () =>
    openReminderModal(state.calendarSelectedDate)
  );
  document.getElementById("closeReminderModalBtn")?.addEventListener("click", closeReminderModal);
  document.getElementById("cancelReminderBtn")?.addEventListener("click", closeReminderModal);
  reminderModal?.addEventListener("click", (e) => {
    if (e.target === reminderModal) closeReminderModal();
  });

  document.getElementById("openScheduleModalBtn")?.addEventListener("click", openScheduleModal);
  document.getElementById("closeScheduleModalBtn")?.addEventListener("click", closeScheduleModal);
  document.getElementById("cancelScheduleBtn")?.addEventListener("click", closeScheduleModal);
  scheduleModal?.addEventListener("click", (e) => {
    if (e.target === scheduleModal) closeScheduleModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (taskModal && !taskModal.hidden) closeTaskModal();
      if (habitModal && !habitModal.hidden) closeHabitModal();
      if (categoryModal && !categoryModal.hidden) closeCategoryModal();
      if (reminderModal && !reminderModal.hidden) closeReminderModal();
      if (scheduleModal && !scheduleModal.hidden) closeScheduleModal();
    }
  });

  document.getElementById("prevDayBtn")?.addEventListener("click", () => {
    state.selectedDate = addDaysIso(state.selectedDate, -1);
    state.weekAnchorDate = state.selectedDate;
    saveState();
    renderAll();
  });

  document.getElementById("nextDayBtn")?.addEventListener("click", () => {
    state.selectedDate = addDaysIso(state.selectedDate, 1);
    state.weekAnchorDate = state.selectedDate;
    saveState();
    renderAll();
  });

  document.getElementById("jumpTodayBtn")?.addEventListener("click", () => {
    const todayIso = getTodayIso();
    state.selectedDate = todayIso;
    state.weekAnchorDate = todayIso;
    saveState();
    renderAll();
  });

  document.getElementById("prevWeekBtn")?.addEventListener("click", () => {
    state.weekAnchorDate = addDaysIso(state.weekAnchorDate, -7);
    saveState();
    renderDailyView();
  });

  document.getElementById("nextWeekBtn")?.addEventListener("click", () => {
    state.weekAnchorDate = addDaysIso(state.weekAnchorDate, 7);
    saveState();
    renderDailyView();
  });

  // Calendar controls
  document.getElementById("prevMonthBtn")?.addEventListener("click", () => {
    const d = new Date(state.calendarYear, state.calendarMonth - 1, 1);
    state.calendarYear = d.getFullYear();
    state.calendarMonth = d.getMonth();
    saveState();
    renderCalendar();
  });

  document.getElementById("nextMonthBtn")?.addEventListener("click", () => {
    const d = new Date(state.calendarYear, state.calendarMonth + 1, 1);
    state.calendarYear = d.getFullYear();
    state.calendarMonth = d.getMonth();
    saveState();
    renderCalendar();
  });

  document.getElementById("thisMonthBtn")?.addEventListener("click", () => {
    const todayIso = getTodayIso();
    const today = parseIsoDate(todayIso);
    state.calendarYear = today.getFullYear();
    state.calendarMonth = today.getMonth();
    state.calendarSelectedDate = todayIso;
    saveState();
    renderCalendar();
  });

  document.getElementById("openDateInDailyBtn")?.addEventListener("click", () => {
    state.selectedDate = state.calendarSelectedDate;
    state.weekAnchorDate = state.calendarSelectedDate;
    saveState();
    renderDailyView();
    setActiveSection("daily", true);
  });

  // Charts controls
  rangeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.chartRange = Number(btn.dataset.range) || 14;
      rangeBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      saveState();
      renderHabitCharts();
    });
  });

  habitChartSelect?.addEventListener("change", () => {
    state.selectedChartHabit = habitChartSelect.value;
    saveState();
    renderHabitCharts();
  });

  habitSortSelect?.addEventListener("change", () => {
    state.chartSort = habitSortSelect.value;
    saveState();
    renderHabitCharts();
  });

  // LTR / RTL direction toggle
  dirToggleBtn?.addEventListener("click", () => {
    const nextDir = htmlEl.dir === "rtl" ? "ltr" : "rtl";
    htmlEl.dir = nextDir;
    const badge = dirToggleBtn.querySelector("span");
    if (badge) badge.textContent = nextDir === "rtl" ? "LTR" : "RTL";
  });

  /* ------------------------------------------------------------------------
     Master Render & Init
     ------------------------------------------------------------------------ */
  function renderAll() {
    renderDailyView();
    if (!viewPanels.calendar?.hidden) renderCalendar();
    if (!viewPanels.charts?.hidden) renderHabitCharts();
  }

  recalculateStreaks();
  renderDailyView();
  setActiveSection(state.activeTab || "daily", false);
})();
