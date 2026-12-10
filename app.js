/* ==========================================================================
   2026 廣島冬旅 — 主應用程式邏輯 (app.js)
   依賴：trip-data.js (TRIP_CONFIG, HOTEL_MAP_URL, DAYS, JR_TRAINS, LOCAL_JR, ...)
   ========================================================================== */

(() => {
  "use strict";

  const STORAGE_KEY = TRIP_CONFIG.storageKey;
  const SYNC_CFG_KEY = TRIP_CONFIG.syncCfgKey;

  const MEAL_ICONS = { "早餐": "🥐", "午餐": "🍜", "下午茶": "☕", "晚餐": "🍻", "宵夜": "🍢" };
  const DAY_ORDER = { "12/19": 1, "12/20": 2, "12/21": 3, "12/22": 4, "12/23": 5, "12/24": 6, "12/25": 7, "12/26": 8, "備用": 9 };
  const MEAL_ORDER = { "早餐": 1, "午餐": 2, "下午茶": 3, "晚餐": 4, "宵夜": 5 };
  const EXP_DAY_OPTIONS = [
    { v: "行前", l: "行前預付" },
    { v: "12/19", l: "12/19 (六) D1" },
    { v: "12/20", l: "12/20 (日) D2" },
    { v: "12/21", l: "12/21 (一) D3" },
    { v: "12/22", l: "12/22 (二) D4" },
    { v: "12/23", l: "12/23 (三) D5" },
    { v: "12/24", l: "12/24 (四) D6" },
    { v: "12/25", l: "12/25 (五) D7" },
    { v: "12/26", l: "12/26 (六) D8" }
  ];
  const REST_DAY_OPTIONS = [
    { v: "12/19", l: "12/19 (六) 廣島市區" },
    { v: "12/20", l: "12/20 (日) 尾道・鞆之浦" },
    { v: "12/21", l: "12/21 (一) 秋芳洞・山口" },
    { v: "12/22", l: "12/22 (二) 倉敷・三井Outlet" },
    { v: "12/23", l: "12/23 (三) 吳市・AEON" },
    { v: "12/24", l: "12/24 (四) 岩國・廣島平安夜" },
    { v: "12/25", l: "12/25 (五) 宮島・廣島站" },
    { v: "12/26", l: "12/26 (六) 返台" },
    { v: "備用", l: "備用口袋名單" }
  ];
  const EXP_PAY_OPTIONS = ["💳 信用卡", "💴 現金", "🐧 IC卡"];
  const EXP_CATS = ["餐飲", "交通", "購物", "門票", "住宿", "其他"];

  // Runtime UI state (not persisted)
  let syncCfg = loadSyncCfg();
  let lastSyncTs = 0;
  let syncTimer = null;
  const dirtyKeys = new Set();
  const openJrPanels = new Set();
  const openLocalPanels = new Set();
  let editingRestId = null;
  let editingExpId = null;
  let editingClGroupId = null;
  let editingClItemKey = null; // "groupId::itemId"
  let editingLinkKey = null;   // "dayId::idx"
  let editingStopKey = null;   // "dayId::stopId"
  let editingJpCardId = null;
  let selectedCat = "餐飲";
  let formCustomSplit = [];
  let weatherLoaded = false;
  let weatherCache = {};
  let gpsOverride = null;

  // ---------- Utilities ----------
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, m => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[m]));
  }

  function fmtNum(n) {
    return Math.round(Number(n) || 0).toLocaleString("zh-TW");
  }

  function mapUrl(q) {
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
  }

  function showToast(msg) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  function nowTimeStr() {
    return new Date().toTimeString().slice(0, 8);
  }

  // Accurate Japan Standard Time (Asia/Tokyo) date & minutes-of-day
  function getJstParts() {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tokyo",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).formatToParts(new Date());
      const map = {};
      parts.forEach(p => { map[p.type] = p.value; });
      const h = Number(map.hour === "24" ? 0 : map.hour);
      const m = Number(map.minute);
      return {
        iso: `${map.year}-${map.month}-${map.day}`,
        minutes: h * 60 + m,
        hhmm: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
      };
    } catch (e) {
      const d = new Date();
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      return { iso, minutes: d.getHours() * 60 + d.getMinutes(), hhmm: d.toTimeString().slice(0, 5) };
    }
  }

  function parseStartMinutes(timeStr) {
    const m = String(timeStr || "").match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }

  // ---------- State Management & Backward-Compatible Migration ----------
  function defaultState() {
    return {
      theme: "auto",
      selectedDay: 0,
      moreSubTab: "checklist",
      jr: {},
      localJr: {},
      restaurants: [],
      restFilter: "全部",
      dayNotes: {},
      dayLinks: {},
      dayDone: {},
      dayStops: {},
      expenses: [],
      expFilter: "全部",
      budgetTwd: TRIP_CONFIG.defaultBudgetTwd || 60000,
      travelers: deepClone(TRIP_CONFIG.defaultTravelers || ["我", "旅伴"]),
      checklists: deepClone(DEFAULT_CHECKLISTS),
      jpCards: deepClone(DEFAULT_JP_CARDS),
      deletedIds: { restaurants: [], checklists: [], jpCards: [] },
      rate: TRIP_CONFIG.defaultRate || 0.215
    };
  }

  function normalizeState(rawObj) {
    const merged = Object.assign(defaultState(), rawObj || {});
    if (!Array.isArray(merged.checklists) && (Array.isArray(rawObj && rawObj.pre) || Array.isArray(rawObj && rawObj.pack))) {
      merged.checklists = [
        { id: "cl_pre", icon: "🎟️", title: "行前預訂與準備", items: Array.isArray(rawObj.pre) ? rawObj.pre : deepClone(DEFAULT_PRE) },
        { id: "cl_pack", icon: "🧳", title: "冬季打包清單", items: Array.isArray(rawObj.pack) ? rawObj.pack : deepClone(DEFAULT_PACK) }
      ];
    }
    if (!Array.isArray(merged.travelers) || !merged.travelers.length) {
      merged.travelers = deepClone(TRIP_CONFIG.defaultTravelers || ["我", "旅伴"]);
    }
    if (!Array.isArray(merged.jpCards) || !merged.jpCards.length) {
      merged.jpCards = deepClone(DEFAULT_JP_CARDS);
    }
    if (!merged.dayDone || typeof merged.dayDone !== "object") merged.dayDone = {};
    if (!merged.dayStops || typeof merged.dayStops !== "object") merged.dayStops = {};
    if (!merged.dayLinks || typeof merged.dayLinks !== "object") merged.dayLinks = {};
    if (!merged.dayNotes || typeof merged.dayNotes !== "object") merged.dayNotes = {};
    if (!merged.jr || typeof merged.jr !== "object") merged.jr = {};
    if (!merged.localJr || typeof merged.localJr !== "object") merged.localJr = {};
    if (!merged.deletedIds || typeof merged.deletedIds !== "object") {
      merged.deletedIds = { restaurants: [], checklists: [], jpCards: [] };
    }
    if (typeof merged.budgetTwd !== "number" || isNaN(merged.budgetTwd) || merged.budgetTwd < 0) {
      merged.budgetTwd = TRIP_CONFIG.defaultBudgetTwd || 60000;
    }
    if (typeof merged.rate !== "number" || isNaN(merged.rate) || merged.rate <= 0) {
      merged.rate = TRIP_CONFIG.defaultRate || 0.215;
    }
    return merged;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("hiroshima_2026_v1");
      if (raw) return normalizeState(JSON.parse(raw));
    } catch (e) {}
    return defaultState();
  }

  let state = loadState();
  formCustomSplit = state.travelers.slice();

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function recordDeletedId(bucket, id) {
    if (!state.deletedIds) state.deletedIds = { restaurants: [], checklists: [], jpCards: [] };
    if (!Array.isArray(state.deletedIds[bucket])) state.deletedIds[bucket] = [];
    if (!state.deletedIds[bucket].includes(id)) {
      state.deletedIds[bucket].push(id);
      if (state.deletedIds[bucket].length > 200) state.deletedIds[bucket].shift();
    }
  }

  // ---------- Cloud Sync (Key-Level Merge Safe) ----------
  function loadSyncCfg() {
    try {
      const raw = localStorage.getItem(SYNC_CFG_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return { url: "", pin: "", lastSync: "" };
  }

  function saveSyncCfg() {
    try { localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(syncCfg)); } catch (e) {}
  }

  function isSyncConfigured() {
    return !!(syncCfg.url && syncCfg.url.startsWith("https://") && syncCfg.pin);
  }

  function setSyncUi(mode, msg) {
    const btn = document.getElementById("syncBtn");
    const box = document.getElementById("syncStatusBox");
    const quickBtn = document.getElementById("expQuickSyncBtn");
    const discBtn = document.getElementById("syncDisconnectBtn");
    const configured = isSyncConfigured();
    if (quickBtn) quickBtn.style.display = configured ? "inline-flex" : "none";
    if (discBtn) discBtn.style.display = configured ? "inline-block" : "none";

    btn.className = "sync-btn";
    if (!configured) {
      btn.textContent = "☁️";
      box.textContent = "尚未連線雲端試算表（目前資料僅存於這台裝置的瀏覽器）。";
      return;
    }
    if (mode === "syncing") {
      btn.classList.add("syncing");
      btn.textContent = "☁️…";
      box.textContent = msg || "正在與 Google 試算表同步中...";
    } else if (mode === "error") {
      btn.classList.add("error");
      btn.textContent = "☁️!";
      box.textContent = msg || "同步失敗，請檢查網址、密碼或網路連線。";
    } else {
      btn.classList.add("synced");
      btn.textContent = "☁️✓";
      const ts = syncCfg.lastSync ? `（上次同步：${syncCfg.lastSync}）` : "";
      box.textContent = (msg || "已連線 Google 試算表雲端同步 ✓") + ts;
    }
  }

  function isTypingInside(containerId) {
    const el = document.activeElement;
    const box = document.getElementById(containerId);
    if (!el || !box) return false;
    const tag = (el.tagName || "").toUpperCase();
    return (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") && box.contains(el);
  }

  function applyCloudData(data) {
    if (!data) return;
    if (Array.isArray(data.expenses) && !editingExpId) state.expenses = data.expenses;
    if (data.jr && typeof data.jr === "object" && !isTypingInside("jrList")) state.jr = data.jr;
    if (data.localJr && typeof data.localJr === "object" && !isTypingInside("localJrList")) state.localJr = data.localJr;
    if (Array.isArray(data.restaurants) && !editingRestId) state.restaurants = data.restaurants;
    if (data.dayNotes && typeof data.dayNotes === "object" && !isTypingInside("dayContent")) state.dayNotes = data.dayNotes;
    if (data.dayLinks && typeof data.dayLinks === "object" && !editingLinkKey) state.dayLinks = data.dayLinks;
    if (data.dayDone && typeof data.dayDone === "object") state.dayDone = data.dayDone;
    if (data.dayStops && typeof data.dayStops === "object" && !editingStopKey) state.dayStops = data.dayStops;
    if (Array.isArray(data.travelers) && data.travelers.length) {
      state.travelers = data.travelers;
      formCustomSplit = formCustomSplit.filter(t => state.travelers.includes(t));
      if (!formCustomSplit.length) formCustomSplit = state.travelers.slice();
    }
    if (typeof data.budgetTwd === "number" && data.budgetTwd >= 0) state.budgetTwd = data.budgetTwd;
    if (Array.isArray(data.jpCards) && data.jpCards.length && !editingJpCardId) state.jpCards = data.jpCards;
    if (Array.isArray(data.checklists) && data.checklists.length && !editingClGroupId && !editingClItemKey) {
      state.checklists = data.checklists;
    } else if ((Array.isArray(data.pre) || Array.isArray(data.pack)) && !editingClGroupId && !editingClItemKey) {
      state.checklists = [
        { id: "cl_pre", icon: "🎟️", title: "行前預訂與準備", items: Array.isArray(data.pre) ? data.pre : deepClone(DEFAULT_PRE) },
        { id: "cl_pack", icon: "🧳", title: "冬季打包清單", items: Array.isArray(data.pack) ? data.pack : deepClone(DEFAULT_PACK) }
      ];
    }
    if (typeof data.rate === "number" && data.rate > 0) {
      state.rate = data.rate;
      syncRateInputs();
    }
    saveState();
    if (!isTypingInside("dayContent") && !editingLinkKey && !editingStopKey) renderDayContent();
    if (!isTypingInside("jrList") && !isTypingInside("localJrList")) renderJrList();
    if (!editingRestId) renderRestaurants();
    if (!editingExpId) renderExpenses();
    if (!isTypingInside("checklistsContainer") && !editingClGroupId && !editingClItemKey) renderAllChecklists();
    if (!editingJpCardId) renderJpCards();
  }

  async function cloudPull(silent) {
    if (!isSyncConfigured() || !navigator.onLine) return false;
    setSyncUi("syncing");
    try {
      const sep = syncCfg.url.includes("?") ? "&" : "?";
      const res = await fetch(`${syncCfg.url}${sep}pin=${encodeURIComponent(syncCfg.pin)}&_t=${Date.now()}`);
      const json = await res.json();
      if (!json.ok) {
        const errMsg = json.error === "INVALID_PIN" ? "密碼錯誤（與 Code.gs 的 SECRET_PIN 不符）" : ("錯誤：" + json.error);
        setSyncUi("error", errMsg);
        if (!silent) showToast(errMsg);
        return false;
      }
      applyCloudData(json.data);
      syncCfg.lastSync = nowTimeStr();
      lastSyncTs = Date.now();
      saveSyncCfg();
      setSyncUi("synced");
      if (!silent) showToast("已同步最新雲端資料 ✓");
      return true;
    } catch (err) {
      setSyncUi("error", "連線失敗：請確認網路連線或 Apps Script 權限。");
      if (!silent) showToast("雲端同步失敗，請檢查設定");
      return false;
    }
  }

  async function cloudPost(payload, silent) {
    if (!isSyncConfigured()) return false;
    if (!navigator.onLine) {
      setSyncUi("error", "目前離線（已安全暫存本機），恢復網路後將可同步。");
      return false;
    }
    setSyncUi("syncing");
    try {
      const res = await fetch(syncCfg.url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(Object.assign({ pin: syncCfg.pin, rate: state.rate }, payload))
      });
      const json = await res.json();
      if (!json.ok) {
        const errMsg = json.error === "INVALID_PIN" ? "密碼錯誤（請檢查設定）" : ("同步錯誤：" + json.error);
        setSyncUi("error", errMsg);
        if (!silent) showToast(errMsg);
        return false;
      }
      if (json.data) {
        if (payload.action === "add_expense" || payload.action === "update_expense" || payload.action === "delete_expense") {
          if (Array.isArray(json.data.expenses) && !editingExpId) {
            state.expenses = json.data.expenses;
            saveState();
            renderExpenses();
          }
        } else if (payload.action === "push_all") {
          applyCloudData(json.data);
        }
      }
      syncCfg.lastSync = nowTimeStr();
      lastSyncTs = Date.now();
      saveSyncCfg();
      setSyncUi("synced");
      return true;
    } catch (err) {
      setSyncUi("error", "上傳失敗（已暫存於本機瀏覽器），稍後可重試同步。");
      if (!silent) showToast("雲端上傳失敗，已暫存本機");
      return false;
    }
  }

  function buildFullStatePayload() {
    return {
      jr: state.jr,
      localJr: state.localJr,
      restaurants: state.restaurants,
      dayNotes: state.dayNotes,
      dayLinks: state.dayLinks,
      dayDone: state.dayDone,
      dayStops: state.dayStops,
      checklists: state.checklists,
      jpCards: state.jpCards,
      travelers: state.travelers,
      budgetTwd: state.budgetTwd,
      deletedIds: state.deletedIds,
      rate: state.rate
    };
  }

  function flushStateSync(explicitKey) {
    if (explicitKey) dirtyKeys.add(explicitKey);
    if (!isSyncConfigured()) {
      dirtyKeys.clear();
      return;
    }
    clearTimeout(syncTimer);
    const keysToSend = dirtyKeys.size ? Array.from(dirtyKeys) : Object.keys(buildFullStatePayload());
    dirtyKeys.clear();

    const payload = { action: "save_state", merge: true, deletedIds: state.deletedIds };
    keysToSend.forEach(k => {
      if (state[k] !== undefined) payload[k] = state[k];
    });
    cloudPost(payload, true);
  }

  function scheduleStateSync(key) {
    if (key) dirtyKeys.add(key);
    if (!isSyncConfigured()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => flushStateSync(), 1500);
  }

  function checkSyncHash() {
    const hash = window.location.hash || "";
    if (!hash.startsWith("#sync=")) return false;
    try {
      const b64 = decodeURIComponent(hash.slice(6));
      const decoded = JSON.parse(decodeURIComponent(escape(atob(b64))));
      if (decoded && decoded.url && decoded.pin) {
        syncCfg.url = String(decoded.url).trim();
        syncCfg.pin = String(decoded.pin).trim();
        saveSyncCfg();
        history.replaceState(null, "", window.location.pathname + window.location.search);
        showToast("已自動套用雲端同步設定 ✓");
        return true;
      }
    } catch (e) {}
    return false;
  }

  // ---------- Theme (Auto System + Dark + Light) ----------
  const darkMediaQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function applyTheme() {
    const pref = state.theme || "auto";
    const isDark = pref === "dark" || (pref === "auto" && !!(darkMediaQuery && darkMediaQuery.matches));
    document.body.classList.toggle("dark", isDark);
    const btn = document.getElementById("themeBtn");
    if (btn) {
      btn.textContent = pref === "auto" ? "🌓" : isDark ? "☀️" : "🌙";
      btn.title = pref === "auto" ? "外觀：跟隨系統（點此切換）" : isDark ? "外觀：深色模式（點此切換）" : "外觀：淺色模式（點此切換）";
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isDark ? "#12151C" : "#FAF7F2");
  }

  if (darkMediaQuery && darkMediaQuery.addEventListener) {
    darkMediaQuery.addEventListener("change", () => {
      if ((state.theme || "auto") === "auto") applyTheme();
    });
  }

  document.getElementById("themeBtn").addEventListener("click", () => {
    const order = ["auto", "dark", "light"];
    const next = order[(order.indexOf(state.theme || "auto") + 1) % order.length];
    state.theme = next;
    applyTheme();
    saveState();
    showToast(next === "auto" ? "外觀：自動跟隨系統" : next === "dark" ? "已切換深色模式 🌙" : "已切換淺色模式 ☀️");
  });

  // ---------- Countdown & Auto-Select Today (JST) ----------
  function renderCountdown() {
    const jst = getJstParts();
    const todayIdx = DAYS.findIndex(d => d.id === jst.iso);
    const pill = document.getElementById("countdownPill");
    if (todayIdx >= 0) {
      pill.textContent = `Day ${todayIdx + 1} 今日`;
    } else if (jst.iso < TRIP_CONFIG.startIso) {
      const start = new Date(`${TRIP_CONFIG.startIso}T00:00:00+09:00`);
      const diff = Math.ceil((start - new Date()) / (1000 * 60 * 60 * 24));
      pill.textContent = `倒數 ${Math.max(1, diff)} 天`;
    } else {
      pill.textContent = "美好回憶 ✨";
    }
  }

  document.getElementById("countdownPill").addEventListener("click", () => {
    const jst = getJstParts();
    const todayIdx = DAYS.findIndex(d => d.id === jst.iso);
    if (todayIdx >= 0) {
      state.selectedDay = todayIdx;
      saveState();
      switchTab("itinerary");
      renderDayStrip();
      renderDayContent();
      showToast(`已跳至今日行程（${DAYS[todayIdx].date}）`);
    } else {
      switchTab("itinerary");
    }
  });

  // ---------- Navigation (5 Bottom Tabs + 4 Sub-tabs inside More) ----------
  function switchMoreSub(sub) {
    state.moreSubTab = sub;
    saveState();
    document.querySelectorAll(".sub-nav-btn").forEach(b => b.classList.toggle("active", b.dataset.sub === sub));
    document.querySelectorAll(".sub-view").forEach(v => v.classList.toggle("active", v.id === "sub-" + sub));
    if (sub === "weather" && !weatherLoaded) loadAllWeather(false);
    if (sub === "jpcards") renderJpCards();
  }

  function switchTab(target, subTab) {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === target));
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === "view-" + target));
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (target === "itinerary") renderDayContent();
    if (target === "more") {
      switchMoreSub(subTab || state.moreSubTab || "checklist");
    }
    if ((target === "expenses" || target === "jr" || target === "restaurants") && isSyncConfigured() && Date.now() - lastSyncTs > 15000) {
      cloudPull(true);
    }
  }

  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll(".sub-nav-btn").forEach(btn => {
    btn.addEventListener("click", () => switchMoreSub(btn.dataset.sub));
  });

  // ---------- Cloud Sync Modal Controls ----------
  const syncModal = document.getElementById("syncModal");
  const syncUrlInput = document.getElementById("syncUrlInput");
  const syncPinInput = document.getElementById("syncPinInput");

  document.getElementById("syncBtn").addEventListener("click", () => {
    syncUrlInput.value = syncCfg.url || "";
    syncPinInput.value = syncCfg.pin || "";
    setSyncUi(isSyncConfigured() ? "synced" : "idle");
    syncModal.classList.add("open");
  });
  document.getElementById("syncCloseBtn").addEventListener("click", () => syncModal.classList.remove("open"));
  syncModal.addEventListener("click", e => { if (e.target === syncModal) syncModal.classList.remove("open"); });
  document.getElementById("expQuickSyncBtn").addEventListener("click", () => cloudPull(false));

  document.getElementById("syncSavePullBtn").addEventListener("click", async () => {
    const url = syncUrlInput.value.trim();
    const pin = syncPinInput.value.trim();
    if (!url.startsWith("https://") || !pin) {
      showToast("請輸入正確的 Apps Script 網址與密碼");
      return;
    }
    syncCfg.url = url;
    syncCfg.pin = pin;
    saveSyncCfg();
    const ok = await cloudPull(false);
    if (ok) syncModal.classList.remove("open");
  });

  document.getElementById("syncPushAllBtn").addEventListener("click", async () => {
    const url = syncUrlInput.value.trim();
    const pin = syncPinInput.value.trim();
    if (!url.startsWith("https://") || !pin) {
      showToast("請先填寫 Apps Script 網址與密碼");
      return;
    }
    if (!confirm("確定要把目前這台裝置的全部資料（記帳、JR班次、餐廳、清單、大字卡）上傳覆蓋到 Google 試算表嗎？")) return;
    syncCfg.url = url;
    syncCfg.pin = pin;
    saveSyncCfg();
    const ok = await cloudPost(Object.assign({ action: "push_all", expenses: state.expenses }, buildFullStatePayload()), false);
    if (ok) {
      showToast("已將本機資料全部上傳至試算表 ✓");
      syncModal.classList.remove("open");
    }
  });

  document.getElementById("syncShareBtn").addEventListener("click", () => {
    const url = syncUrlInput.value.trim() || syncCfg.url;
    const pin = syncPinInput.value.trim() || syncCfg.pin;
    if (!url || !pin) {
      showToast("請先填寫網址與密碼");
      return;
    }
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify({ url, pin }))));
    const base = window.location.origin + window.location.pathname;
    const shareUrl = `${base}#sync=${encodeURIComponent(b64)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).then(() => showToast("已複製設定連結，私訊傳給手機或旅伴點開即可！"));
    } else {
      prompt("複製以下設定連結並私訊傳給另一台裝置：", shareUrl);
    }
  });

  document.getElementById("syncDisconnectBtn").addEventListener("click", () => {
    if (!confirm("確定要中斷這台裝置的雲端同步嗎？（試算表內的資料不會被刪除）")) return;
    syncCfg = { url: "", pin: "", lastSync: "" };
    saveSyncCfg();
    syncUrlInput.value = "";
    syncPinInput.value = "";
    setSyncUi("idle");
    showToast("已中斷雲端同步");
  });

  // ---------- Lightbox ----------
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxCap = document.getElementById("lightboxCap");
  lightbox.addEventListener("click", () => lightbox.classList.remove("open"));

  function openLightbox(url, cap) {
    lightboxImg.src = url;
    lightboxImg.alt = cap;
    lightboxCap.textContent = cap;
    lightbox.classList.add("open");
  }

  // ---------- Fullscreen Japanese Point-and-Show Overlay ----------
  const jpOverlay = document.getElementById("jpFullOverlay");
  function openJpOverlay(card) {
    if (!card) return;
    document.getElementById("jpFullCat").textContent = card.cat || "🗣️ 大字卡";
    document.getElementById("jpFullText").textContent = card.jp || "";
    document.getElementById("jpFullSub").textContent = card.sub || "";
    const mapBtn = document.getElementById("jpFullHotelMap");
    mapBtn.style.display = card.hasHotelMap ? "inline-flex" : "none";
    jpOverlay.classList.add("open");
  }
  document.getElementById("jpFullCloseBtn").addEventListener("click", () => jpOverlay.classList.remove("open"));
  document.getElementById("jpFullDoneBtn").addEventListener("click", () => jpOverlay.classList.remove("open"));

  // ---------- Itinerary (Smart Trip-Day Mode + Slot Checkoffs + Custom Stops + Editable Links) ----------
  function renderDayStrip() {
    const jst = getJstParts();
    const strip = document.getElementById("dayStrip");
    strip.innerHTML = DAYS.map((d, idx) => {
      const isToday = d.id === jst.iso;
      return `
        <button type="button" class="day-pill ${idx === state.selectedDay ? "active" : ""} ${isToday ? "is-today" : ""}" data-idx="${idx}" role="tab" aria-selected="${idx === state.selectedDay}">
          <span class="dp-date">${d.date}${isToday ? "●" : ""}</span>
          <span class="dp-dow">週${d.dow}</span>
          <span class="dp-tag ${d.isPass ? "" : "nopass"}">${d.passTag}</span>
        </button>
      `;
    }).join("");

    strip.querySelectorAll(".day-pill").forEach(el => {
      el.addEventListener("click", () => {
        state.selectedDay = Number(el.dataset.idx);
        editingLinkKey = null;
        editingStopKey = null;
        saveState();
        renderDayStrip();
        renderDayContent();
      });
    });
  }

  function renderDayContent() {
    const d = DAYS[state.selectedDay];
    const container = document.getElementById("dayContent");
    const jst = getJstParts();
    const isTodayDay = d.id === jst.iso;
    const todayIdx = DAYS.findIndex(x => x.id === jst.iso);
    const savedNote = state.dayNotes[d.id] || "";
    const doneMap = (state.dayDone && state.dayDone[d.id]) || {};

    const stayBadge = d.hasHotelLink
      ? `<a class="badge badge-glass-link" target="_blank" rel="noopener" href="${HOTEL_MAP_URL}">🏨 住宿導航 ↗</a>`
      : `<span class="badge badge-glass">🏠 ${escapeHtml(d.stay)}</span>`;

    const wBadge = weatherCache[d.id]
      ? `<button type="button" id="heroWeatherBtn" class="badge badge-glass-link">${weatherCache[d.id].icon} ${escapeHtml(d.loc.name)} ${weatherCache[d.id].shortText} ↗</button>`
      : `<button type="button" id="heroWeatherBtn" class="badge badge-glass-link">🌤️ 查看當地天氣 ↗</button>`;

    const jumpTodayBtn = (todayIdx >= 0 && !isTodayDay)
      ? `<button type="button" id="jumpTodayBtn" class="badge badge-glass-link" style="font-size:11px;padding:2px 8px;">📍 跳回今日</button>`
      : (isTodayDay ? `<span class="badge badge-glass" style="font-size:11px;padding:2px 8px;">✨ 今日行程 (${jst.hhmm} JST)</span>` : "");

    let html = `
      <div class="card hero-card">
        <div class="hero-day-label">
          <span>DAY ${state.selectedDay + 1} ・ ${d.fullDate}</span>
          ${jumpTodayBtn}
        </div>
        <div class="hero-title">${escapeHtml(d.theme)}</div>
        <div class="hero-badges">
          <span class="badge badge-glass">🎫 ${escapeHtml(d.passTag)}</span>
          ${stayBadge}
          ${wBadge}
          <button type="button" id="heroJpBtn" class="badge badge-glass-link">🗣️ 大字卡</button>
        </div>
        ${d.tip ? `<div class="alert-box">${escapeHtml(d.tip)}</div>` : ""}
      </div>
    `;

    // Scenic Photos
    if (d.photos && d.photos.length) {
      html += `<div class="photo-grid">`;
      d.photos.forEach((p, i) => {
        html += `
          <div class="photo-card" data-photo-idx="${i}">
            <img src="${escapeHtml(p.url)}" alt="${escapeHtml(p.caption)}" loading="lazy" referrerpolicy="no-referrer" />
            <div class="photo-caption">${escapeHtml(p.caption)}</div>
          </div>
        `;
      });
      html += `</div>`;
    }

    // Flight tracker bar on Day 1 & Day 8
    if (d.flight) {
      html += `
        <div class="flight-banner">
          <div class="flight-banner-head"><span>${escapeHtml(d.flight.label)}</span></div>
          <div class="tracker-links">
            <a class="tracker-btn" target="_blank" rel="noopener" href="${d.flight.fr24}">📡 Flightradar24</a>
            <a class="tracker-btn" target="_blank" rel="noopener" href="${d.flight.fa}">✈️ FlightAware</a>
            <a class="tracker-btn" target="_blank" rel="noopener" href="${d.flight.google}">🔍 Google 即時動態</a>
          </div>
        </div>
      `;
    }

    // Daily JR Timetable Reference Card (with JST Live Countdown on Today!)
    const dayShinkansen = JR_TRAINS.filter(t => t.dayId === d.id);
    const dayLocals = LOCAL_JR.filter(l => l.dayId === d.id);
    const refRows = [];
    dayShinkansen.forEach(t => {
      const rec = state.jr[t.id] || {};
      const isConfirmed = !!(
        (rec.window && rec.window.trim()) ||
        (rec.type && rec.type.trim()) ||
        (rec.seat && rec.seat.trim()) ||
        rec.status === "已網路預訂" ||
        rec.status === "已領取實體票"
      );
      const timeStr = (rec.window && rec.window.trim()) ? rec.window.trim() : t.window;
      const trainStr = (rec.type && rec.type.trim()) ? rec.type.trim() : t.type;
      const seatStr = (rec.seat && rec.seat.trim()) ? `・${rec.seat.trim()}` : "";
      const statusTag = rec.status && rec.status !== "未預訂" ? rec.status : (isConfirmed ? "已填時刻" : "參考時段");
      refRows.push({
        confirmed: isConfirmed,
        title: `🚄 ${t.dir}｜${t.route}`,
        sub: `${trainStr}${seatStr}（${statusTag}）`,
        time: timeStr
      });
    });
    dayLocals.forEach(l => {
      const rec = (state.localJr && state.localJr[l.id]) || {};
      const hasCustom = !!((rec.window && rec.window.trim()) || (rec.line && rec.line.trim()));
      if (!hasCustom && dayShinkansen.length > 0) return;
      const timeStr = (rec.window && rec.window.trim()) ? rec.window.trim() : l.window;
      const lineStr = (rec.line && rec.line.trim()) ? rec.line.trim() : l.line;
      const noteStr = (rec.note && rec.note.trim()) ? `・${rec.note.trim()}` : "";
      refRows.push({
        confirmed: hasCustom,
        title: `🚃 ${l.dir}｜${l.seg}`,
        sub: `${lineStr}${noteStr}${hasCustom ? "（已填時刻）" : "（自由席）"}`,
        time: timeStr
      });
    });

    if (refRows.length) {
      const confirmedCnt = refRows.filter(r => r.confirmed).length;
      html += `
        <div class="jr-ref-card">
          <div class="jr-ref-head">
            <span class="jr-ref-title">🚅 今日 JR 時刻參照 ${confirmedCnt ? `（已確認 ${confirmedCnt} 段）` : ""}</span>
            <button type="button" id="goJrTabBtn" class="jr-edit-toggle">編輯時刻 ↗</button>
          </div>
          ${refRows.map(r => {
            let cdHtml = "";
            if (isTodayDay) {
              const sm = parseStartMinutes(r.time);
              if (sm !== null) {
                const diff = sm - jst.minutes;
                if (diff > 0) {
                  const hh = Math.floor(diff / 60);
                  const mm = diff % 60;
                  cdHtml = `<div class="jr-countdown-tag">⏳ 距發車 ${hh ? hh + "時" : ""}${mm}分</div>`;
                } else if (diff >= -10) {
                  cdHtml = `<div class="jr-countdown-tag">🚄 即將／剛剛發車</div>`;
                } else {
                  cdHtml = `<div class="jr-countdown-tag passed">✓ 已過發車時間</div>`;
                }
              }
            }
            return `
              <div class="jr-ref-row ${r.confirmed ? "confirmed" : ""}">
                <div style="min-width:0;">
                  <div style="font-weight:700;">${escapeHtml(r.title)}</div>
                  <div class="jr-ref-sub">${escapeHtml(r.sub)}</div>
                </div>
                <div class="jr-ref-time">
                  <div>${r.confirmed ? "✅ " : "🕒 "}${escapeHtml(r.time)}</div>
                  ${cdHtml}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `;
    }

    // Inline restaurants helper
    const allDayRests = (state.restaurants || []).filter(r => r.day === d.date);
    function renderMealRestsHtml(meals) {
      const matched = allDayRests.filter(r => meals.includes(r.meal));
      if (!matched.length) return "";
      return `
        <div class="rest-inline-list">
          ${matched.map(r => {
            const href = (r.url && r.url.trim()) ? r.url.trim() : mapUrl(r.name + " 日本");
            const timeTag = r.time ? ` ${r.time}` : "";
            const stTag = r.status === "已訂位" ? "✅已訂位" : r.status === "尚未訂位" ? "📝待訂位" : "🚶現場";
            return `
              <div class="rest-inline-item">
                <div style="min-width:0;">
                  <div style="font-weight:700;">🍽️ ${escapeHtml(r.name)}<span class="small-muted">${escapeHtml(timeTag)}</span></div>
                  ${r.note ? `<div class="small-muted">${escapeHtml(r.note)}</div>` : ""}
                </div>
                <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
                  <span class="badge ${r.status === "已訂位" ? "badge-teal" : "badge-amber"}" style="font-size:10.5px;padding:2px 6px;">${stTag}</span>
                  <a class="map-chip" style="padding:3px 8px;font-size:11px;" target="_blank" rel="noopener" href="${escapeHtml(href)}">導航 ↗</a>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `;
    }

    function doneBtnHtml(slotKey) {
      const isDone = !!doneMap[slotKey];
      return `<button type="button" class="slot-done-btn ${isDone ? "done" : ""}" data-slot-done="${slotKey}">${isDone ? "✅ 已完成（展開）" : "○ 完成"}</button>`;
    }

    // Morning
    html += `
      <div class="slot-card ${doneMap.morning ? "is-done" : ""}">
        <div class="slot-head">
          <span class="slot-label">🌅 早上</span>
          ${doneBtnHtml("morning")}
        </div>
        <div class="slot-content-wrap">
          ${d.morningTransit ? `<div class="transit-bar"><strong>🚆 交通</strong>${escapeHtml(d.morningTransit)}</div>` : ""}
          <p class="slot-body">${escapeHtml(d.morningPlan)}</p>
        </div>
      </div>
    `;

    // Lunch
    if (d.lunch || allDayRests.some(r => r.meal === "午餐" || r.meal === "早餐")) {
      html += `
        <div class="meal-card ${doneMap.lunch ? "is-done" : ""}">
          <div class="meal-top">
            <div class="meal-title">🍜 午餐</div>
            ${doneBtnHtml("lunch")}
          </div>
          <div class="meal-content-wrap">
            <div class="meal-text">${escapeHtml(d.lunch || "尚未安排")}</div>
            ${renderMealRestsHtml(["早餐", "午餐"])}
          </div>
        </div>
      `;
    }

    // Afternoon
    if (d.afternoonTransit || d.afternoonPlan) {
      html += `
        <div class="slot-card ${doneMap.afternoon ? "is-done" : ""}">
          <div class="slot-head">
            <span class="slot-label">☀️ 下午</span>
            ${doneBtnHtml("afternoon")}
          </div>
          <div class="slot-content-wrap">
            ${d.afternoonTransit ? `<div class="transit-bar"><strong>🚆 交通</strong>${escapeHtml(d.afternoonTransit)}</div>` : ""}
            <p class="slot-body">${escapeHtml(d.afternoonPlan)}</p>
            ${renderMealRestsHtml(["下午茶"])}
          </div>
        </div>
      `;
    }

    // Dinner
    if (d.dinner || allDayRests.some(r => r.meal === "晚餐" || r.meal === "宵夜")) {
      html += `
        <div class="meal-card ${doneMap.dinner ? "is-done" : ""}">
          <div class="meal-top">
            <div class="meal-title">🍻 晚餐</div>
            ${doneBtnHtml("dinner")}
          </div>
          <div class="meal-content-wrap">
            <div class="meal-text">${escapeHtml(d.dinner || "尚未安排")}</div>
            ${renderMealRestsHtml(["晚餐", "宵夜"])}
          </div>
        </div>
      `;
    }

    // Evening
    if (d.eveningTransit || d.eveningPlan) {
      html += `
        <div class="slot-card ${doneMap.evening ? "is-done" : ""}">
          <div class="slot-head">
            <span class="slot-label">🌙 晚上</span>
            ${doneBtnHtml("evening")}
          </div>
          <div class="slot-content-wrap">
            ${d.eveningTransit ? `<div class="transit-bar"><strong>🚆 交通</strong>${escapeHtml(d.eveningTransit)}</div>` : ""}
            <p class="slot-body">${escapeHtml(d.eveningPlan)}</p>
          </div>
        </div>
      `;
    }

    // Custom Temporary Stops for this Day (Add / Edit / Check-off / Delete)
    const customStops = (state.dayStops && Array.isArray(state.dayStops[d.id])) ? state.dayStops[d.id] : [];
    html += `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="font-size:13px;font-weight:800;">📌 本日臨時加點行程（${customStops.length}）</span>
          <button type="button" id="dayStopToggleBtn" class="jr-edit-toggle">➕ 插入行程</button>
        </div>
        ${customStops.length ? customStops.map(st => {
          const isEditing = editingStopKey === `${d.id}::${st.id}`;
          if (isEditing) {
            return `
              <div class="inline-edit-box">
                <div class="form-row-2">
                  <input id="editStopTime" class="jr-input" type="text" value="${escapeHtml(st.time || "")}" placeholder="時間（例：15:30）" />
                  <input id="editStopTitle" class="jr-input" type="text" value="${escapeHtml(st.title || "")}" placeholder="地點／行程名稱" />
                </div>
                <div style="margin-bottom:6px;">
                  <input id="editStopNote" class="jr-input" type="text" value="${escapeHtml(st.note || "")}" placeholder="備註（選填）" />
                </div>
                <div class="inline-edit-actions">
                  <button type="button" class="btn-save-sm" data-save-stop="${st.id}">💾 儲存修改</button>
                  <button type="button" class="btn-cancel-sm" data-cancel-stop>取消</button>
                </div>
              </div>
            `;
          }
          return `
            <div class="custom-stop-row ${st.done ? "done" : ""}">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                <label style="display:flex;align-items:flex-start;gap:8px;flex:1;min-width:0;cursor:pointer;">
                  <input type="checkbox" data-toggle-stop="${st.id}" ${st.done ? "checked" : ""} style="margin-top:3px;accent-color:var(--teal);width:17px;height:17px;" />
                  <div style="min-width:0;">
                    <div class="cs-title" style="font-size:13.5px;font-weight:700;">
                      ${st.time ? `<span class="badge badge-navy" style="font-size:10.5px;padding:1px 6px;margin-right:4px;">${escapeHtml(st.time)}</span>` : ""}${escapeHtml(st.title)}
                    </div>
                    ${st.note ? `<div class="small-muted" style="margin-top:2px;">${escapeHtml(st.note)}</div>` : ""}
                  </div>
                </label>
                <div style="display:flex;align-items:center;gap:2px;flex-shrink:0;">
                  <a class="map-chip" style="padding:2px 7px;font-size:11px;" target="_blank" rel="noopener" href="${mapUrl(st.title + " 日本")}">🗺️</a>
                  <button type="button" class="del-btn" data-edit-stop="${st.id}" title="編輯">✏️</button>
                  <button type="button" class="del-btn" data-del-stop="${st.id}" title="刪除">✕</button>
                </div>
              </div>
            </div>
          `;
        }).join("") : `<div class="small-muted" style="margin-top:6px;">旅途中臨時發現想去的咖啡廳或商店，可直接插進今天行程！</div>`}
        <div id="dayStopPanel" class="link-add-panel">
          <div class="form-row-2">
            <input id="newStopTime" class="jr-input" type="text" placeholder="時間（選填 例：15:30）" />
            <input id="newStopTitle" class="jr-input" type="text" placeholder="地點或活動名稱" />
          </div>
          <div class="add-row" style="margin-top:0;">
            <input id="newStopNote" class="jr-input" type="text" placeholder="備註（選填 例：必買檸檬蛋糕）" />
            <button type="button" id="newStopAddBtn" class="add-btn">加入</button>
          </div>
        </div>
      </div>
    `;

    // Quick Maps
    html += `
      <div class="card">
        <div style="font-size:13px;font-weight:800;margin-bottom:4px;">📍 本日景點＆飯店一鍵導航</div>
        <div class="map-chips">
          <a class="map-chip hotel-chip" target="_blank" rel="noopener" href="${HOTEL_MAP_URL}">🏨 回飯店 (Maps)</a>
          ${(d.maps || []).map(m => `<a class="map-chip" target="_blank" rel="noopener" href="${mapUrl(m)}">🗺️ ${escapeHtml(m)}</a>`).join("")}
        </div>
      </div>
    `;

    // Useful Links (Curated + Editable Custom Links)
    const customLinks = (state.dayLinks && Array.isArray(state.dayLinks[d.id])) ? state.dayLinks[d.id] : [];
    const editingLinkIdx = (editingLinkKey && editingLinkKey.startsWith(d.id + "::")) ? Number(editingLinkKey.split("::")[1]) : -1;
    const editingLinkObj = editingLinkIdx >= 0 ? customLinks[editingLinkIdx] : null;
    html += `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
          <span style="font-size:13px;font-weight:800;">🔗 本日實用連結（時刻表／訂票／官網）</span>
          <button type="button" id="dayLinkToggleBtn" class="jr-edit-toggle">➕ 新增連結</button>
        </div>
        <div class="map-chips">
          ${(d.links || []).map(lk => `<a class="map-chip link-chip" target="_blank" rel="noopener" href="${escapeHtml(lk.url)}">${escapeHtml(lk.label)} ↗</a>`).join("")}
          ${customLinks.map((lk, ci) => `
            <span class="map-chip link-chip" style="padding-right:5px;">
              <a target="_blank" rel="noopener" href="${escapeHtml(lk.url)}" style="color:inherit;text-decoration:none;">🔗 ${escapeHtml(lk.label)} ↗</a>
              <button type="button" class="link-del" data-edit-link="${ci}" title="編輯">✏️</button>
              <button type="button" class="link-del" data-del-link="${ci}" title="刪除">✕</button>
            </span>
          `).join("")}
        </div>
        ${editingLinkObj ? `
          <div class="inline-edit-box">
            <div style="margin-bottom:6px;">
              <input id="editLinkLabel" class="jr-input" type="text" value="${escapeHtml(editingLinkObj.label)}" placeholder="連結名稱" />
            </div>
            <div style="margin-bottom:6px;">
              <input id="editLinkUrl" class="jr-input" type="url" value="${escapeHtml(editingLinkObj.url)}" placeholder="https://..." />
            </div>
            <div class="inline-edit-actions">
              <button type="button" id="saveEditLinkBtn" class="btn-save-sm">💾 儲存連結</button>
              <button type="button" id="cancelEditLinkBtn" class="btn-cancel-sm">取消</button>
            </div>
          </div>
        ` : ""}
        <div id="dayLinkPanel" class="link-add-panel">
          <div style="margin-bottom:6px;">
            <input id="customLinkLabel" class="jr-input" type="text" placeholder="連結名稱（例：尾道拉麵 Tabelog、餐廳訂位）" />
          </div>
          <div class="add-row" style="margin-top:0;">
            <input id="customLinkUrl" class="jr-input" type="url" placeholder="貼上網址 https://..." />
            <button type="button" id="customLinkAddBtn" class="add-btn">加入</button>
          </div>
        </div>
      </div>
    `;

    // Personal note
    html += `
      <div class="card note-box">
        <div style="font-size:13px;font-weight:800;">📝 今日隨手筆記（自動存在手機並同步）</div>
        <textarea id="dayNoteInput" placeholder="可記錄餐廳口袋名單、購物備忘或集合時間...">${escapeHtml(savedNote)}</textarea>
      </div>
    `;

    container.innerHTML = html;

    // Bind Hero Quick Buttons
    const heroWBtn = document.getElementById("heroWeatherBtn");
    if (heroWBtn) heroWBtn.addEventListener("click", () => switchTab("more", "weather"));
    const heroJpBtn = document.getElementById("heroJpBtn");
    if (heroJpBtn) heroJpBtn.addEventListener("click", () => switchTab("more", "jpcards"));
    const jumpBtn = document.getElementById("jumpTodayBtn");
    if (jumpBtn) {
      jumpBtn.addEventListener("click", () => {
        state.selectedDay = todayIdx;
        saveState();
        renderDayStrip();
        renderDayContent();
      });
    }
    const goJrBtn = document.getElementById("goJrTabBtn");
    if (goJrBtn) goJrBtn.addEventListener("click", () => switchTab("jr"));

    // Bind Slot Done toggles
    container.querySelectorAll("[data-slot-done]").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.slotDone;
        if (!state.dayDone) state.dayDone = {};
        if (!state.dayDone[d.id]) state.dayDone[d.id] = {};
        state.dayDone[d.id][key] = !state.dayDone[d.id][key];
        saveState();
        scheduleStateSync("dayDone");
        renderDayContent();
      });
    });

    // Bind photo lightbox + fallback
    container.querySelectorAll(".photo-card").forEach(card => {
      const idx = Number(card.dataset.photoIdx);
      const p = d.photos[idx];
      const img = card.querySelector("img");
      img.addEventListener("error", () => {
        card.innerHTML = `<div class="photo-fallback"><span style="font-size:26px;">${p.emoji || "📷"}</span><span>${escapeHtml(p.caption)}</span></div>`;
      });
      card.addEventListener("click", () => {
        if (card.querySelector("img")) openLightbox(p.url, p.caption);
      });
    });

    // Bind custom stops
    const stopToggle = document.getElementById("dayStopToggleBtn");
    const stopPanel = document.getElementById("dayStopPanel");
    if (stopToggle && stopPanel) {
      stopToggle.addEventListener("click", () => {
        const open = stopPanel.classList.toggle("open");
        stopToggle.textContent = open ? "收起" : "➕ 插入行程";
      });
    }
    const addStopBtn = document.getElementById("newStopAddBtn");
    if (addStopBtn) {
      addStopBtn.addEventListener("click", () => {
        const title = document.getElementById("newStopTitle").value.trim();
        if (!title) { showToast("請輸入地點或活動名稱"); return; }
        const time = document.getElementById("newStopTime").value.trim();
        const note = document.getElementById("newStopNote").value.trim();
        if (!state.dayStops) state.dayStops = {};
        if (!Array.isArray(state.dayStops[d.id])) state.dayStops[d.id] = [];
        state.dayStops[d.id].push({ id: "st_" + Date.now(), time, title, note, done: false, _ts: Date.now() });
        saveState();
        flushStateSync("dayStops");
        renderDayContent();
        showToast("已插入臨時行程 ✓");
      });
    }
    container.querySelectorAll("[data-toggle-stop]").forEach(cb => {
      cb.addEventListener("change", () => {
        const st = (state.dayStops[d.id] || []).find(x => x.id === cb.dataset.toggleStop);
        if (st) { st.done = cb.checked; st._ts = Date.now(); }
        saveState();
        flushStateSync("dayStops");
        renderDayContent();
      });
    });
    container.querySelectorAll("[data-edit-stop]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingStopKey = `${d.id}::${btn.dataset.editStop}`;
        renderDayContent();
      });
    });
    container.querySelectorAll("[data-save-stop]").forEach(btn => {
      btn.addEventListener("click", () => {
        const st = (state.dayStops[d.id] || []).find(x => x.id === btn.dataset.saveStop);
        const title = document.getElementById("editStopTitle").value.trim();
        if (!title) { showToast("名稱不能為空"); return; }
        if (st) {
          st.time = document.getElementById("editStopTime").value.trim();
          st.title = title;
          st.note = document.getElementById("editStopNote").value.trim();
          st._ts = Date.now();
        }
        editingStopKey = null;
        saveState();
        flushStateSync("dayStops");
        renderDayContent();
        showToast("已更新臨時行程 ✓");
      });
    });
    container.querySelectorAll("[data-cancel-stop]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingStopKey = null;
        renderDayContent();
      });
    });
    container.querySelectorAll("[data-del-stop]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (state.dayStops && state.dayStops[d.id]) {
          state.dayStops[d.id] = state.dayStops[d.id].filter(x => x.id !== btn.dataset.delStop);
          saveState();
          flushStateSync("dayStops");
          renderDayContent();
          showToast("已刪除該臨時行程");
        }
      });
    });

    // Bind day note
    const noteEl = document.getElementById("dayNoteInput");
    if (noteEl) {
      noteEl.addEventListener("input", () => {
        state.dayNotes[d.id] = noteEl.value;
        saveState();
        scheduleStateSync("dayNotes");
      });
    }

    // Bind custom links (Add / Edit / Delete)
    const linkToggle = document.getElementById("dayLinkToggleBtn");
    const linkPanel = document.getElementById("dayLinkPanel");
    if (linkToggle && linkPanel) {
      linkToggle.addEventListener("click", () => {
        const isOpen = linkPanel.classList.toggle("open");
        linkToggle.textContent = isOpen ? "收起" : "➕ 新增連結";
      });
    }
    const addLinkBtn = document.getElementById("customLinkAddBtn");
    if (addLinkBtn) {
      addLinkBtn.addEventListener("click", () => {
        const lbl = document.getElementById("customLinkLabel").value.trim();
        let url = document.getElementById("customLinkUrl").value.trim();
        if (!lbl || !url) { showToast("請輸入連結名稱與網址"); return; }
        if (!/^https?:\/\//i.test(url)) url = "https://" + url;
        if (!state.dayLinks) state.dayLinks = {};
        if (!Array.isArray(state.dayLinks[d.id])) state.dayLinks[d.id] = [];
        state.dayLinks[d.id].push({ label: lbl, url });
        saveState();
        flushStateSync("dayLinks");
        renderDayContent();
        showToast("已新增本日連結 ✓");
      });
    }
    container.querySelectorAll("[data-edit-link]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingLinkKey = `${d.id}::${btn.dataset.editLink}`;
        renderDayContent();
      });
    });
    const saveLinkBtn = document.getElementById("saveEditLinkBtn");
    if (saveLinkBtn) {
      saveLinkBtn.addEventListener("click", () => {
        const lbl = document.getElementById("editLinkLabel").value.trim();
        let url = document.getElementById("editLinkUrl").value.trim();
        if (!lbl || !url) { showToast("名稱與網址不能為空"); return; }
        if (!/^https?:\/\//i.test(url)) url = "https://" + url;
        if (state.dayLinks && state.dayLinks[d.id] && state.dayLinks[d.id][editingLinkIdx]) {
          state.dayLinks[d.id][editingLinkIdx] = { label: lbl, url };
        }
        editingLinkKey = null;
        saveState();
        flushStateSync("dayLinks");
        renderDayContent();
        showToast("已更新連結 ✓");
      });
    }
    const cancelLinkBtn = document.getElementById("cancelEditLinkBtn");
    if (cancelLinkBtn) {
      cancelLinkBtn.addEventListener("click", () => {
        editingLinkKey = null;
        renderDayContent();
      });
    }
    container.querySelectorAll("[data-del-link]").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.delLink);
        if (state.dayLinks && state.dayLinks[d.id]) {
          state.dayLinks[d.id].splice(idx, 1);
          editingLinkKey = null;
          saveState();
          flushStateSync("dayLinks");
          renderDayContent();
          showToast("已刪除連結");
        }
      });
    });
  }

  // ---------- JR Trains (Shinkansen + Local JR) ----------
  function updateJrProgress() {
    const targetIds = JR_TRAINS.filter(t => t.priority !== "flex").map(t => t.id);
    const bookedCount = targetIds.filter(id => {
      const st = (state.jr[id] && state.jr[id].status) || "未預訂";
      return st === "已網路預訂" || st === "已領取實體票";
    }).length;
    document.getElementById("jrProgressBadge").textContent = `${bookedCount} / ${targetIds.length} 建議段已劃`;
    document.getElementById("jrProgressFill").style.width = `${Math.round((bookedCount / targetIds.length) * 100)}%`;
  }

  function renderJrList() {
    const list = document.getElementById("jrList");
    list.innerHTML = JR_TRAINS.map(t => {
      const rec = state.jr[t.id] || { status: "未預訂", seat: "" };
      const dispType = rec.type && rec.type.trim() ? rec.type : t.type;
      const dispWindow = rec.window && rec.window.trim() ? rec.window : t.window;
      const dispDuration = rec.duration && rec.duration.trim() ? rec.duration : t.duration;
      const isEdited = !!(rec.type || rec.window || rec.duration);
      const badgeCls = t.priority === "high" ? "badge-red" : t.priority === "medium" ? "badge-amber" : "badge-teal";
      const selCls = rec.status === "已領取實體票" ? "status-done" : rec.status === "已網路預訂" ? "status-booked" : "";
      return `
        <div class="jr-card" data-jr-card="${t.id}">
          <div class="jr-top">
            <span class="badge badge-navy">${t.date}・${t.day}・${t.dir}</span>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="badge ${badgeCls}">${t.priorityLabel}</span>
              <button type="button" class="jr-edit-toggle" data-jr-edit-btn="${t.id}">${openJrPanels.has(t.id) ? "完成" : "✏️ 改班次"}</button>
            </div>
          </div>
          <div class="jr-route">${t.route}</div>
          <div class="jr-meta">
            <span data-disp-type="${t.id}">🚄 ${escapeHtml(dispType)}</span>
            <span data-disp-window="${t.id}">🕒 ${escapeHtml(dispWindow)}</span>
            <span data-disp-duration="${t.id}">⏱️ ${escapeHtml(dispDuration)}</span>
          </div>
          <div class="jr-note">${t.note}</div>
          <div class="jr-controls">
            <select class="jr-select ${selCls}" data-jr-status="${t.id}">
              ${["未預訂", "已網路預訂", "已領取實體票", "改搭自由席"].map(opt =>
                `<option value="${opt}" ${rec.status === opt ? "selected" : ""}>${opt}</option>`
              ).join("")}
            </select>
            <input class="jr-input" type="text" data-jr-seat="${t.id}" placeholder="車廂／座位 (例: 6號車 10E)" value="${escapeHtml(rec.seat || "")}" />
          </div>
          <div class="jr-edit-panel ${openJrPanels.has(t.id) ? "open" : ""}" data-jr-panel="${t.id}">
            <div style="margin-bottom:7px;">
              <label class="jr-field-lbl">🚄 車種／實際班次</label>
              <input class="jr-input" type="text" data-jr-field="type" data-jr-id="${t.id}" placeholder="${escapeHtml(t.type)}" value="${escapeHtml(rec.type || "")}" />
            </div>
            <div class="jr-edit-grid">
              <div>
                <label class="jr-field-lbl">🕒 出發–抵達時間</label>
                <input class="jr-input" type="text" data-jr-field="window" data-jr-id="${t.id}" placeholder="例：09:18–09:41" value="${escapeHtml(rec.window || "")}" />
              </div>
              <div>
                <label class="jr-field-lbl">⏱️ 車程</label>
                <input class="jr-input" type="text" data-jr-field="duration" data-jr-id="${t.id}" placeholder="例：23分" value="${escapeHtml(rec.duration || "")}" />
              </div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span class="small-muted">${isEdited ? "✓ 已套用自訂班次（自動存檔）" : "留空則顯示預設建議"}</span>
              <button type="button" class="preset-btn" data-jr-reset="${t.id}">↺ 恢復預設</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    list.querySelectorAll("[data-jr-edit-btn]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.jrEditBtn;
        const panel = list.querySelector(`[data-jr-panel="${id}"]`);
        const open = panel.classList.toggle("open");
        if (open) openJrPanels.add(id);
        else {
          openJrPanels.delete(id);
          flushStateSync("jr");
        }
        btn.textContent = open ? "完成" : "✏️ 改班次";
      });
    });

    list.querySelectorAll("[data-jr-field]").forEach(inp => {
      inp.addEventListener("input", () => {
        const id = inp.dataset.jrId;
        const field = inp.dataset.jrField;
        const def = JR_TRAINS.find(x => x.id === id);
        if (!state.jr[id]) state.jr[id] = { status: "未預訂", seat: "" };
        state.jr[id][field] = inp.value;
        state.jr[id]._ts = Date.now();
        saveState();
        scheduleStateSync("jr");
        const val = inp.value.trim() || def[field];
        const icon = field === "type" ? "🚄 " : field === "window" ? "🕒 " : "⏱️ ";
        const dispEl = list.querySelector(`[data-disp-${field}="${id}"]`);
        if (dispEl) dispEl.textContent = icon + val;
      });
    });

    list.querySelectorAll("[data-jr-reset]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.jrReset;
        if (state.jr[id]) {
          delete state.jr[id].type;
          delete state.jr[id].window;
          delete state.jr[id].duration;
          state.jr[id]._ts = Date.now();
          saveState();
          flushStateSync("jr");
        }
        renderJrList();
        showToast("已恢復該段預設班次");
      });
    });

    list.querySelectorAll("[data-jr-status]").forEach(sel => {
      sel.addEventListener("change", () => {
        const id = sel.dataset.jrStatus;
        if (!state.jr[id]) state.jr[id] = { status: "未預訂", seat: "" };
        state.jr[id].status = sel.value;
        state.jr[id]._ts = Date.now();
        sel.className = "jr-select " + (sel.value === "已領取實體票" ? "status-done" : sel.value === "已網路預訂" ? "status-booked" : "");
        saveState();
        scheduleStateSync("jr");
        updateJrProgress();
      });
    });

    list.querySelectorAll("[data-jr-seat]").forEach(inp => {
      inp.addEventListener("input", () => {
        const id = inp.dataset.jrSeat;
        if (!state.jr[id]) state.jr[id] = { status: "未預訂", seat: "" };
        state.jr[id].seat = inp.value;
        state.jr[id]._ts = Date.now();
        saveState();
        scheduleStateSync("jr");
      });
    });

    const localBox = document.getElementById("localJrList");
    localBox.innerHTML = LOCAL_JR.map(item => {
      const rec = (state.localJr && state.localJr[item.id]) || {};
      const dispLine = (rec.line && rec.line.trim()) ? rec.line : item.line;
      const dispWin = (rec.window && rec.window.trim()) ? rec.window : item.window;
      const dispDur = (rec.duration && rec.duration.trim()) ? rec.duration : item.duration;
      const dispNote = (rec.note && rec.note.trim()) ? rec.note : item.note;
      const isEdited = !!(rec.line || rec.window || rec.duration || rec.note);
      const isOpen = openLocalPanels.has(item.id);
      return `
        <div class="local-jr-card">
          <div class="jr-top" style="margin-bottom:4px;">
            <span class="badge badge-teal">${item.date}・${item.dir}</span>
            <button type="button" class="jr-edit-toggle" data-lj-edit-btn="${item.id}">${isOpen ? "完成" : "✏️ 填時刻"}</button>
          </div>
          <div style="font-size:15px;font-weight:800;margin-bottom:4px;">${escapeHtml(item.seg)}</div>
          <div class="jr-meta" style="margin-bottom:4px;">
            <span data-lj-disp-line="${item.id}">🚃 ${escapeHtml(dispLine)}</span>
            <span data-lj-disp-window="${item.id}">🕒 ${escapeHtml(dispWin)}</span>
            <span data-lj-disp-duration="${item.id}">⏱️ ${escapeHtml(dispDur)}</span>
          </div>
          <div class="small-muted" data-lj-disp-note="${item.id}">${escapeHtml(dispNote)}</div>
          <div class="jr-edit-panel ${isOpen ? "open" : ""}" data-lj-panel="${item.id}">
            <div style="margin-bottom:7px;">
              <label class="jr-field-lbl">🚃 班次／路線名稱</label>
              <input class="jr-input" type="text" data-lj-field="line" data-lj-id="${item.id}" placeholder="${escapeHtml(item.line)}" value="${escapeHtml(rec.line || "")}" />
            </div>
            <div class="jr-edit-grid">
              <div>
                <label class="jr-field-lbl">🕒 出發–抵達時間</label>
                <input class="jr-input" type="text" data-lj-field="window" data-lj-id="${item.id}" placeholder="例：09:48–10:07" value="${escapeHtml(rec.window || "")}" />
              </div>
              <div>
                <label class="jr-field-lbl">⏱️ 車程</label>
                <input class="jr-input" type="text" data-lj-field="duration" data-lj-id="${item.id}" placeholder="${escapeHtml(item.duration)}" value="${escapeHtml(rec.duration || "")}" />
              </div>
            </div>
            <div style="margin-bottom:7px;">
              <label class="jr-field-lbl">📝 備註（月台／轉乘提醒）</label>
              <input class="jr-input" type="text" data-lj-field="note" data-lj-id="${item.id}" placeholder="${escapeHtml(item.note)}" value="${escapeHtml(rec.note || "")}" />
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span class="small-muted">${isEdited ? "✓ 已填寫（自動顯示在每日行程）" : "填好時間後會自動顯示在對應日期行程！"}</span>
              <button type="button" class="preset-btn" data-lj-reset="${item.id}">↺ 恢復預設</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    localBox.querySelectorAll("[data-lj-edit-btn]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.ljEditBtn;
        const panel = localBox.querySelector(`[data-lj-panel="${id}"]`);
        const open = panel.classList.toggle("open");
        if (open) openLocalPanels.add(id);
        else {
          openLocalPanels.delete(id);
          flushStateSync("localJr");
        }
        btn.textContent = open ? "完成" : "✏️ 填時刻";
      });
    });

    localBox.querySelectorAll("[data-lj-field]").forEach(inp => {
      inp.addEventListener("input", () => {
        const id = inp.dataset.ljId;
        const field = inp.dataset.ljField;
        const def = LOCAL_JR.find(x => x.id === id);
        if (!state.localJr) state.localJr = {};
        if (!state.localJr[id]) state.localJr[id] = {};
        state.localJr[id][field] = inp.value;
        state.localJr[id]._ts = Date.now();
        saveState();
        scheduleStateSync("localJr");
        const val = inp.value.trim() || def[field];
        const prefix = field === "line" ? "🚃 " : field === "window" ? "🕒 " : field === "duration" ? "⏱️ " : "";
        const dispEl = localBox.querySelector(`[data-lj-disp-${field}="${id}"]`);
        if (dispEl) dispEl.textContent = prefix + val;
      });
    });

    localBox.querySelectorAll("[data-lj-reset]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.ljReset;
        if (state.localJr && state.localJr[id]) {
          delete state.localJr[id];
          saveState();
          flushStateSync("localJr");
        }
        renderJrList();
        showToast("已恢復該段預設資訊");
      });
    });

    updateJrProgress();
  }

  // ---------- Restaurants Tab (Inline Editable!) ----------
  function renderRestaurants() {
    const all = state.restaurants || [];
    document.getElementById("restCountBadge").textContent = `${all.length} 間`;

    const filters = ["全部", "12/19", "12/20", "12/21", "12/22", "12/23", "12/24", "12/25", "12/26", "備用"];
    const bar = document.getElementById("restFilterBar");
    bar.innerHTML = filters.map(f => `
      <button type="button" class="filter-pill ${state.restFilter === f ? "active" : ""}" data-rf="${f}">${f}</button>
    `).join("");
    bar.querySelectorAll(".filter-pill").forEach(btn => {
      btn.addEventListener("click", () => {
        state.restFilter = btn.dataset.rf;
        saveState();
        renderRestaurants();
      });
    });

    const listEl = document.getElementById("restList");
    const filtered = (state.restFilter === "全部" ? all : all.filter(r => r.day === state.restFilter))
      .slice()
      .sort((a, b) => (DAY_ORDER[a.day] || 99) - (DAY_ORDER[b.day] || 99) || (MEAL_ORDER[a.meal] || 9) - (MEAL_ORDER[b.meal] || 9));

    if (!filtered.length) {
      listEl.innerHTML = `<div class="small-muted" style="text-align:center;padding:18px 0;">還沒有加入餐廳，上方選擇日期與午／晚餐就能開始建立美食清單！</div>`;
      return;
    }

    listEl.innerHTML = filtered.map(r => {
      const href = (r.url && r.url.trim()) ? r.url.trim() : mapUrl(r.name + " 日本");
      const mealCls = r.meal === "午餐" ? "badge-amber" : r.meal === "晚餐" ? "badge-navy" : r.meal === "下午茶" ? "badge-purple" : "badge-teal";
      const selCls = r.status === "已訂位" ? "status-done" : r.status === "尚未訂位" ? "status-booked" : "";
      const isEditing = editingRestId === r.id;

      if (isEditing) {
        return `
          <div class="rest-card">
            <div style="font-size:13px;font-weight:800;color:var(--navy);margin-bottom:8px;">✏️ 編輯餐廳資料</div>
            <div class="form-row-2">
              <select id="erDay" class="jr-select">
                ${REST_DAY_OPTIONS.map(o => `<option value="${o.v}" ${r.day === o.v ? "selected" : ""}>${o.l}</option>`).join("")}
              </select>
              <select id="erMeal" class="jr-select">
                ${["午餐", "晚餐", "下午茶", "早餐", "宵夜"].map(m => `<option value="${m}" ${r.meal === m ? "selected" : ""}>${MEAL_ICONS[m]} ${m}</option>`).join("")}
              </select>
            </div>
            <div style="margin-bottom:8px;">
              <input id="erName" class="jr-input" type="text" value="${escapeHtml(r.name)}" placeholder="餐廳名稱" />
            </div>
            <div class="form-row-2">
              <select id="erStatus" class="jr-select">
                ${["現場排隊", "尚未訂位", "已訂位"].map(st => `<option value="${st}" ${r.status === st ? "selected" : ""}>${st === "已訂位" ? "✅ 已訂位" : st === "尚未訂位" ? "📝 尚未訂位" : "🚶 現場排隊"}</option>`).join("")}
              </select>
              <input id="erTime" class="jr-input" type="text" value="${escapeHtml(r.time || "")}" placeholder="預定時間（例：18:30）" />
            </div>
            <div style="margin-bottom:8px;">
              <input id="erUrl" class="jr-input" type="url" value="${escapeHtml(r.url || "")}" placeholder="連結（留空自動查地圖）" />
            </div>
            <div style="margin-bottom:6px;">
              <input id="erNote" class="jr-input" type="text" value="${escapeHtml(r.note || "")}" placeholder="備註／必點菜色" />
            </div>
            <div class="inline-edit-actions">
              <button type="button" class="btn-save-sm" data-rest-save="${r.id}">💾 儲存變更</button>
              <button type="button" class="btn-cancel-sm" data-rest-cancel>取消</button>
            </div>
          </div>
        `;
      }

      return `
        <div class="rest-card">
          <div class="rest-top">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <span class="badge badge-navy">${escapeHtml(r.day)}</span>
              <span class="badge ${mealCls}">${MEAL_ICONS[r.meal] || "🍽️"} ${escapeHtml(r.meal)}${r.time ? " " + escapeHtml(r.time) : ""}</span>
            </div>
            <div style="display:flex;align-items:center;gap:4px;">
              <button type="button" class="jr-edit-toggle" data-rest-edit="${r.id}">✏️ 編輯</button>
              <button type="button" class="del-btn" data-rest-del="${r.id}" title="刪除" aria-label="刪除">✕</button>
            </div>
          </div>
          <div class="rest-name">${escapeHtml(r.name)}</div>
          ${r.note ? `<div class="small-muted" style="margin-bottom:8px;">📝 ${escapeHtml(r.note)}</div>` : ""}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;">
            <select class="jr-select ${selCls}" style="width:auto;min-width:120px;padding:6px 10px;" data-rest-status="${r.id}">
              ${["現場排隊", "尚未訂位", "已訂位"].map(st => `<option value="${st}" ${r.status === st ? "selected" : ""}>${st === "已訂位" ? "✅ 已訂位" : st === "尚未訂位" ? "📝 尚未訂位" : "🚶 現場排隊"}</option>`).join("")}
            </select>
            <a class="map-chip link-chip" target="_blank" rel="noopener" href="${escapeHtml(href)}">${r.url ? "🔗 開啟連結 ↗" : "🗺️ Google Maps ↗"}</a>
          </div>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("[data-rest-edit]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingRestId = btn.dataset.restEdit;
        renderRestaurants();
      });
    });

    listEl.querySelectorAll("[data-rest-cancel]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingRestId = null;
        renderRestaurants();
      });
    });

    listEl.querySelectorAll("[data-rest-save]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.restSave;
        const item = state.restaurants.find(x => x.id === id);
        const name = document.getElementById("erName").value.trim();
        if (!name) { showToast("餐廳名稱不能為空"); return; }
        let url = document.getElementById("erUrl").value.trim();
        if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
        if (item) {
          item.day = document.getElementById("erDay").value;
          item.meal = document.getElementById("erMeal").value;
          item.status = document.getElementById("erStatus").value;
          item.time = document.getElementById("erTime").value.trim();
          item.name = name;
          item.url = url;
          item.note = document.getElementById("erNote").value.trim();
          item._ts = Date.now();
        }
        editingRestId = null;
        saveState();
        flushStateSync("restaurants");
        renderRestaurants();
        showToast("已更新餐廳資料 ✓");
      });
    });

    listEl.querySelectorAll("[data-rest-status]").forEach(sel => {
      sel.addEventListener("change", () => {
        const item = state.restaurants.find(x => x.id === sel.dataset.restStatus);
        if (item) {
          item.status = sel.value;
          item._ts = Date.now();
          saveState();
          flushStateSync("restaurants");
          renderRestaurants();
        }
      });
    });

    listEl.querySelectorAll("[data-rest-del]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.restDel;
        state.restaurants = state.restaurants.filter(x => x.id !== id);
        recordDeletedId("restaurants", id);
        saveState();
        flushStateSync("restaurants");
        renderRestaurants();
        showToast("已刪除該餐廳");
      });
    });
  }

  document.getElementById("restAddBtn").addEventListener("click", () => {
    const nameEl = document.getElementById("restName");
    const timeEl = document.getElementById("restTime");
    const urlEl = document.getElementById("restUrl");
    const noteEl = document.getElementById("restNote");
    const name = nameEl.value.trim();
    if (!name) { showToast("請輸入餐廳名稱"); return; }
    let url = urlEl.value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    if (!state.restaurants) state.restaurants = [];
    state.restaurants.push({
      id: "r_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      day: document.getElementById("restDay").value,
      meal: document.getElementById("restMeal").value,
      status: document.getElementById("restStatus").value,
      time: timeEl.value.trim(),
      name,
      url,
      note: noteEl.value.trim(),
      _ts: Date.now()
    });
    nameEl.value = "";
    timeEl.value = "";
    urlEl.value = "";
    noteEl.value = "";
    saveState();
    flushStateSync("restaurants");
    renderRestaurants();
    showToast("已加入餐廳清單 ✓");
  });

  // ---------- Expenses + Inline Edit + Budget + Tax-Free Calc + Multi-Person Split ----------
  document.querySelectorAll("#catSelector .cat-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      selectedCat = btn.dataset.cat;
      document.querySelectorAll("#catSelector .cat-btn").forEach(b => b.classList.toggle("active", b === btn));
    });
  });

  function selectCatButton(cat) {
    selectedCat = cat;
    document.querySelectorAll("#catSelector .cat-btn").forEach(b => b.classList.toggle("active", b.dataset.cat === cat));
  }

  function toTwd(exp) {
    const rate = parseFloat(state.rate) || 0.215;
    return exp.currency === "JPY" ? (Number(exp.amount) || 0) * rate : (Number(exp.amount) || 0);
  }

  function getExpensePayer(e) {
    return (e.payer && String(e.payer).trim()) ? String(e.payer).trim() : (state.travelers[0] || "我");
  }

  function getExpenseSplitList(e) {
    if (Array.isArray(e.splitWith) && e.splitWith.length) return e.splitWith;
    if (typeof e.splitWith === "string" && e.splitWith.trim()) {
      return e.splitWith.split(",").map(s => s.trim()).filter(Boolean);
    }
    return [getExpensePayer(e)];
  }

  function renderPayerAndSplitControls() {
    const travelers = state.travelers || ["我", "旅伴"];
    const payerSel = document.getElementById("expPayer");
    const prevPayer = payerSel.value;
    payerSel.innerHTML = travelers.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    if (travelers.includes(prevPayer)) payerSel.value = prevPayer;

    const chipsBox = document.getElementById("expSplitChips");
    chipsBox.innerHTML = travelers.map(t => `
      <button type="button" class="split-chip ${formCustomSplit.includes(t) ? "active" : ""}" data-form-split="${escapeHtml(t)}">${formCustomSplit.includes(t) ? "✓ " : ""}${escapeHtml(t)}</button>
    `).join("");
    chipsBox.querySelectorAll("[data-form-split]").forEach(btn => {
      btn.addEventListener("click", () => {
        const name = btn.dataset.formSplit;
        if (formCustomSplit.includes(name)) {
          if (formCustomSplit.length > 1) formCustomSplit = formCustomSplit.filter(x => x !== name);
        } else {
          formCustomSplit.push(name);
        }
        renderPayerAndSplitControls();
      });
    });

    // Traveler tags in settlement card
    const tagsEl = document.getElementById("travelerTags");
    tagsEl.innerHTML = travelers.map((t, idx) => `
      <span class="split-chip active" style="padding-right:6px;">
        <span data-rename-trav="${idx}" style="cursor:pointer;">👤 ${escapeHtml(t)} ✏️</span>
        ${travelers.length > 1 ? `<button type="button" class="link-del" data-del-trav="${idx}" title="移除">✕</button>` : ""}
      </span>
    `).join("");

    tagsEl.querySelectorAll("[data-rename-trav]").forEach(el => {
      el.addEventListener("click", () => {
        const idx = Number(el.dataset.renameTrav);
        const oldName = state.travelers[idx];
        const next = prompt("修改旅伴顯示名稱：", oldName);
        if (!next || !next.trim() || next.trim() === oldName) return;
        const newName = next.trim();
        if (state.travelers.includes(newName)) { showToast("名稱已存在"); return; }
        state.travelers[idx] = newName;
        // Cascade rename in existing expenses
        (state.expenses || []).forEach(e => {
          if (e.payer === oldName) e.payer = newName;
          if (Array.isArray(e.splitWith)) e.splitWith = e.splitWith.map(s => s === oldName ? newName : s);
        });
        formCustomSplit = formCustomSplit.map(s => s === oldName ? newName : s);
        saveState();
        flushStateSync("travelers");
        renderExpenses();
        showToast(`已改名為「${newName}」✓`);
      });
    });

    tagsEl.querySelectorAll("[data-del-trav]").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.delTrav);
        if (state.travelers.length <= 1) return;
        const name = state.travelers[idx];
        state.travelers.splice(idx, 1);
        formCustomSplit = formCustomSplit.filter(x => x !== name);
        if (!formCustomSplit.length) formCustomSplit = state.travelers.slice();
        saveState();
        flushStateSync("travelers");
        renderExpenses();
      });
    });
  }

  document.getElementById("expSplitMode").addEventListener("change", (e) => {
    document.getElementById("expSplitCustomWrap").style.display = e.target.value === "custom" ? "block" : "none";
  });

  document.getElementById("addTravelerBtn").addEventListener("click", () => {
    const inp = document.getElementById("addTravelerInput");
    const name = inp.value.trim();
    if (!name) return;
    if (state.travelers.includes(name)) { showToast("這位旅伴已經在名單中囉"); return; }
    state.travelers.push(name);
    formCustomSplit = state.travelers.slice();
    inp.value = "";
    saveState();
    flushStateSync("travelers");
    renderExpenses();
    showToast(`已加入旅伴「${name}」✓`);
  });

  function computeSplitSettlement() {
    const rate = parseFloat(state.rate) || 0.215;
    const paid = {};
    const share = {};
    (state.travelers || []).forEach(t => { paid[t] = 0; share[t] = 0; });

    (state.expenses || []).forEach(e => {
      const twd = toTwd(e);
      const p = getExpensePayer(e);
      const splits = getExpenseSplitList(e);
      paid[p] = (paid[p] || 0) + twd;
      const per = twd / (splits.length || 1);
      splits.forEach(s => { share[s] = (share[s] || 0) + per; });
    });

    const names = Array.from(new Set([...Object.keys(paid), ...Object.keys(share)]));
    const balances = names.map(name => ({
      name,
      paid: paid[name] || 0,
      share: share[name] || 0,
      net: (paid[name] || 0) - (share[name] || 0)
    }));

    const debtors = balances.filter(b => b.net < -1).map(b => ({ name: b.name, amt: -b.net })).sort((a, b) => b.amt - a.amt);
    const creditors = balances.filter(b => b.net > 1).map(b => ({ name: b.name, amt: b.net })).sort((a, b) => b.amt - a.amt);

    const transfers = [];
    let i = 0, j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amt = Math.min(debtors[i].amt, creditors[j].amt);
      if (amt >= 1) {
        transfers.push({
          from: debtors[i].name,
          to: creditors[j].name,
          twd: amt,
          jpy: amt / rate
        });
      }
      debtors[i].amt -= amt;
      creditors[j].amt -= amt;
      if (debtors[i].amt < 1) i++;
      if (creditors[j].amt < 1) j++;
    }

    return { balances, transfers };
  }

  function renderExpenses() {
    const rate = parseFloat(state.rate) || 0.215;
    document.getElementById("expRateLabel").textContent = rate;
    renderPayerAndSplitControls();

    const all = state.expenses || [];
    let sumJpy = 0, sumOnlyTwd = 0, grandTwd = 0;
    const catSums = {};

    all.forEach(e => {
      const twd = toTwd(e);
      grandTwd += twd;
      if (e.currency === "JPY") sumJpy += Number(e.amount) || 0;
      else sumOnlyTwd += Number(e.amount) || 0;
      catSums[e.cat] = (catSums[e.cat] || 0) + twd;
    });

    document.getElementById("expCountBadge").textContent = `${all.length} 筆`;
    document.getElementById("expTotalTwd").textContent = `NT$ ${fmtNum(grandTwd)}`;
    document.getElementById("expTotalJpy").textContent = `¥ ${fmtNum(sumJpy)}`;
    document.getElementById("expOnlyTwd").textContent = `NT$ ${fmtNum(sumOnlyTwd)}`;

    // Budget Progress Bar
    const budget = Number(state.budgetTwd) || 0;
    const fill = document.getElementById("budgetFill");
    const lbl = document.getElementById("budgetLabel");
    if (budget > 0) {
      const pct = Math.round((grandTwd / budget) * 100);
      const rem = budget - grandTwd;
      fill.style.width = `${Math.min(100, pct)}%`;
      fill.className = "budget-fill" + (pct > 100 ? " over" : pct >= 80 ? " warn" : "");
      lbl.textContent = rem >= 0
        ? `🎯 預算 NT$ ${fmtNum(budget)}｜已用 ${pct}%（剩 NT$ ${fmtNum(rem)}）`
        : `⚠️ 預算 NT$ ${fmtNum(budget)}｜超支 ${pct}%（多 NT$ ${fmtNum(-rem)}）`;
    } else {
      fill.style.width = "0%";
      lbl.textContent = "🎯 尚未設定總預算（點右側設定）";
    }

    // Split Settlement Summary
    const splitBox = document.getElementById("splitSummary");
    const { balances, transfers } = computeSplitSettlement();
    if (!all.length) {
      splitBox.innerHTML = `<div class="small-muted">開始記帳並選擇「誰先付／分攤方式」後，這裡會自動算出旅伴結算金額！</div>`;
    } else {
      const balRows = balances.map(b => `
        <div style="display:flex;justify-content:space-between;font-size:12.5px;padding:3px 0;">
          <span><b>${escapeHtml(b.name)}</b>：先付 NT$ ${fmtNum(b.paid)}</span>
          <span class="small-muted">應攤 NT$ ${fmtNum(b.share)}</span>
        </div>
      `).join("");
      const transHtml = transfers.length
        ? transfers.map(tr => `
            <div class="settlement-row">
              <span>💸 ${escapeHtml(tr.from)} → 給 ${escapeHtml(tr.to)}</span>
              <span>NT$ ${fmtNum(tr.twd)} <span class="small-muted">(≈¥${fmtNum(tr.jpy)})</span></span>
            </div>
          `).join("")
        : `<div class="settlement-row" style="background:var(--teal-soft);border-color:color-mix(in srgb,var(--teal) 25%,transparent);color:var(--teal);">✅ 目前帳目已結清，無需轉帳！</div>`;
      splitBox.innerHTML = balRows + transHtml;
    }

    // Category breakdown
    const bdCard = document.getElementById("expBreakdownCard");
    const bdEl = document.getElementById("expBreakdown");
    const entries = Object.entries(catSums).sort((a, b) => b[1] - a[1]);
    if (entries.length) {
      bdCard.style.display = "block";
      bdEl.innerHTML = entries.map(([cat, val]) => {
        const pct = grandTwd > 0 ? Math.round((val / grandTwd) * 100) : 0;
        return `
          <div class="cat-bar-row">
            <div class="cat-bar-head">
              <span><b>${CAT_ICONS[cat] || "📦"} ${cat}</b> (${pct}%)</span>
              <span><b>NT$ ${fmtNum(val)}</b></span>
            </div>
            <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${pct}%"></div></div>
          </div>
        `;
      }).join("");
    } else {
      bdCard.style.display = "none";
    }

    // Filter pills
    const dayFilters = ["全部", "行前", "12/19", "12/20", "12/21", "12/22", "12/23", "12/24", "12/25", "12/26"];
    const filterBar = document.getElementById("expFilterBar");
    filterBar.innerHTML = dayFilters.map(f => `
      <button type="button" class="filter-pill ${state.expFilter === f ? "active" : ""}" data-ef="${f}">${f}</button>
    `).join("");
    filterBar.querySelectorAll(".filter-pill").forEach(btn => {
      btn.addEventListener("click", () => {
        state.expFilter = btn.dataset.ef;
        saveState();
        renderExpenses();
      });
    });

    // Expense History List (with Inline Editor!)
    const filtered = state.expFilter === "全部" ? all : all.filter(e => e.day === state.expFilter);
    const listEl = document.getElementById("expList");
    if (!filtered.length) {
      listEl.innerHTML = `<div class="small-muted" style="text-align:center;padding:18px 0;">尚無支出紀錄，上方填入金額就能開始記帳！</div>`;
      return;
    }

    listEl.innerHTML = filtered.slice().reverse().map(e => {
      const origStr = e.currency === "JPY" ? `¥ ${fmtNum(e.amount)}` : `NT$ ${fmtNum(e.amount)}`;
      const subStr = e.currency === "JPY" ? `≈ NT$ ${fmtNum(toTwd(e))}` : "台幣";
      const payer = getExpensePayer(e);
      const splits = getExpenseSplitList(e);
      const splitLabel = splits.length === state.travelers.length && splits.length > 1
        ? "全員平分"
        : (splits.length === 1 && splits[0] === payer ? "自付" : `分攤:${splits.join("/")}`);
      const isEditing = editingExpId === e.id;

      if (isEditing) {
        const allNames = Array.from(new Set([...state.travelers, payer, ...splits]));
        return `
          <div class="exp-item-wrap">
            <div class="inline-edit-box" style="margin-top:0;">
              <div style="font-size:12.5px;font-weight:800;color:var(--navy);margin-bottom:7px;">✏️ 編輯此筆花費</div>
              <div class="form-row-2">
                <select id="eeDay" class="jr-select">
                  ${EXP_DAY_OPTIONS.map(o => `<option value="${o.v}" ${e.day === o.v ? "selected" : ""}>${o.l}</option>`).join("")}
                </select>
                <select id="eePay" class="jr-select">
                  ${EXP_PAY_OPTIONS.map(p => `<option value="${p}" ${e.pay === p ? "selected" : ""}>${p}</option>`).join("")}
                </select>
              </div>
              <div style="margin-bottom:8px;">
                <input id="eeTitle" class="jr-input" type="text" value="${escapeHtml(e.title)}" placeholder="項目名稱" />
              </div>
              <div class="form-row-amt">
                <input id="eeAmount" class="jr-input" type="number" inputmode="decimal" value="${escapeHtml(e.amount)}" />
                <select id="eeCurrency" class="jr-select">
                  <option value="JPY" ${e.currency === "JPY" ? "selected" : ""}>JPY ¥</option>
                  <option value="TWD" ${e.currency === "TWD" ? "selected" : ""}>TWD NT$</option>
                </select>
              </div>
              <div class="form-row-2">
                <select id="eeCat" class="jr-select">
                  ${EXP_CATS.map(c => `<option value="${c}" ${e.cat === c ? "selected" : ""}>${CAT_ICONS[c]} ${c}</option>`).join("")}
                </select>
                <select id="eePayer" class="jr-select">
                  ${allNames.map(n => `<option value="${escapeHtml(n)}" ${payer === n ? "selected" : ""}>付：${escapeHtml(n)}</option>`).join("")}
                </select>
              </div>
              <div style="margin-bottom:6px;">
                <label class="jr-field-lbl">分攤對象（可複選）：</label>
                <div class="split-chip-row" id="eeSplitGroup">
                  ${allNames.map(n => `
                    <label class="split-chip ${splits.includes(n) ? "active" : ""}">
                      <input type="checkbox" value="${escapeHtml(n)}" ${splits.includes(n) ? "checked" : ""} style="display:none;" />
                      ${escapeHtml(n)}
                    </label>
                  `).join("")}
                </div>
              </div>
              <div class="inline-edit-actions">
                <button type="button" class="btn-save-sm" data-exp-save="${e.id}">💾 儲存修改</button>
                <button type="button" class="btn-cancel-sm" data-exp-cancel>取消</button>
              </div>
            </div>
          </div>
        `;
      }

      return `
        <div class="exp-item-wrap">
          <div class="exp-item">
            <div class="exp-left">
              <div class="exp-title">${CAT_ICONS[e.cat] || "📦"} ${escapeHtml(e.title)}</div>
              <div class="exp-meta">${escapeHtml(e.day)}・${escapeHtml(e.cat)}・${escapeHtml(e.pay)}・${escapeHtml(payer)}付(${escapeHtml(splitLabel)})</div>
            </div>
            <div class="exp-right">
              <div>
                <div class="exp-amt">${origStr}</div>
                <div class="exp-twd">${subStr}</div>
              </div>
              <button type="button" class="del-btn" data-exp-edit="${e.id}" title="編輯" aria-label="編輯">✏️</button>
              <button type="button" class="del-btn" data-exp-del="${e.id}" title="刪除" aria-label="刪除">✕</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    // Bind inline split chip toggles inside expense editor
    const eeSplitGroup = document.getElementById("eeSplitGroup");
    if (eeSplitGroup) {
      eeSplitGroup.querySelectorAll("label.split-chip").forEach(lblEl => {
        const cb = lblEl.querySelector("input");
        if (cb) cb.addEventListener("change", () => lblEl.classList.toggle("active", cb.checked));
      });
    }

    listEl.querySelectorAll("[data-exp-edit]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingExpId = btn.dataset.expEdit;
        renderExpenses();
      });
    });

    listEl.querySelectorAll("[data-exp-cancel]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingExpId = null;
        renderExpenses();
      });
    });

    listEl.querySelectorAll("[data-exp-save]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.expSave;
        const item = state.expenses.find(x => x.id === id);
        const title = document.getElementById("eeTitle").value.trim();
        const amount = parseFloat(document.getElementById("eeAmount").value);
        if (!title || isNaN(amount) || amount <= 0) {
          showToast("請輸入正確項目名稱與金額");
          return;
        }
        const checkedSplits = Array.from(document.querySelectorAll("#eeSplitGroup input:checked")).map(cb => cb.value);
        const payer = document.getElementById("eePayer").value;
        if (item) {
          item.day = document.getElementById("eeDay").value;
          item.pay = document.getElementById("eePay").value;
          item.title = title;
          item.amount = amount;
          item.currency = document.getElementById("eeCurrency").value;
          item.cat = document.getElementById("eeCat").value;
          item.payer = payer;
          item.splitWith = checkedSplits.length ? checkedSplits : [payer];
        }
        editingExpId = null;
        saveState();
        renderExpenses();
        showToast(isSyncConfigured() ? "已更新花費並同步試算表 ✓" : "已更新該筆花費 ✓");
        if (isSyncConfigured() && item) cloudPost({ action: "update_expense", expense: item }, true);
      });
    });

    listEl.querySelectorAll("[data-exp-del]").forEach(btn => {
      btn.addEventListener("click", () => {
        const delId = btn.dataset.expDel;
        state.expenses = state.expenses.filter(x => x.id !== delId);
        if (editingExpId === delId) editingExpId = null;
        saveState();
        renderExpenses();
        showToast("已刪除該筆花費");
        if (isSyncConfigured()) cloudPost({ action: "delete_expense", id: delId }, true);
      });
    });
  }

  document.getElementById("setBudgetBtn").addEventListener("click", () => {
    const next = prompt("設定本次旅行總預算（台幣 NT$，填 0 可關閉）：", String(state.budgetTwd || 60000));
    if (next === null) return;
    const val = Math.max(0, Math.round(Number(next) || 0));
    state.budgetTwd = val;
    saveState();
    flushStateSync("budgetTwd");
    renderExpenses();
    showToast(val > 0 ? `已設定預算 NT$ ${fmtNum(val)}` : "已關閉預算條");
  });

  document.getElementById("expAddBtn").addEventListener("click", () => {
    const titleEl = document.getElementById("expTitle");
    const amtEl = document.getElementById("expAmount");
    const title = titleEl.value.trim();
    const amount = parseFloat(amtEl.value);
    if (!title || isNaN(amount) || amount <= 0) {
      showToast("請輸入項目名稱與正確金額");
      return;
    }
    const payer = document.getElementById("expPayer").value || state.travelers[0] || "我";
    const splitMode = document.getElementById("expSplitMode").value;
    let splitWith = state.travelers.slice();
    if (splitMode === "self") splitWith = [payer];
    else if (splitMode === "custom") splitWith = formCustomSplit.length ? formCustomSplit.slice() : [payer];

    const newExp = {
      id: "e_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      day: document.getElementById("expDay").value,
      pay: document.getElementById("expPay").value,
      cat: selectedCat,
      title,
      amount,
      currency: document.getElementById("expCurrency").value,
      payer,
      splitWith
    };
    state.expenses.push(newExp);
    titleEl.value = "";
    amtEl.value = "";
    saveState();
    renderExpenses();
    showToast(isSyncConfigured() ? "已記帳並同步至試算表 ✓" : "已新增花費紀錄 ✓");
    if (isSyncConfigured()) cloudPost({ action: "add_expense", expense: newExp }, true);
  });

  document.getElementById("expCopyBtn").addEventListener("click", () => {
    if (!state.expenses.length) { showToast("目前還沒有記帳資料"); return; }
    const rate = parseFloat(state.rate) || 0.215;
    let totalTwd = 0;
    const lines = [`【${TRIP_CONFIG.title} 支出明細】`];
    state.expenses.forEach(e => {
      const twd = Math.round(toTwd(e));
      totalTwd += twd;
      const orig = e.currency === "JPY" ? `¥${fmtNum(e.amount)} (約NT$${fmtNum(twd)})` : `NT$${fmtNum(e.amount)}`;
      const payer = getExpensePayer(e);
      const splits = getExpenseSplitList(e).join("/");
      lines.push(`• [${e.day}] ${e.cat}｜${e.title}：${orig}（${e.pay}・${payer}付・分攤:${splits}）`);
    });
    lines.push("——————");
    lines.push(`總計約：NT$ ${fmtNum(totalTwd)}（匯率 ${rate}）`);
    const { transfers } = computeSplitSettlement();
    if (transfers.length) {
      lines.push("🤝 分帳結算：");
      transfers.forEach(tr => lines.push(`  • ${tr.from} → ${tr.to}：NT$ ${fmtNum(tr.twd)}（約 ¥${fmtNum(tr.jpy)}）`));
    }
    const text = lines.join("\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast("已複製花費與分帳摘要！")).catch(() => showToast("複製失敗，請改用匯出 CSV"));
    } else {
      showToast("瀏覽器不支援自動複製，請使用匯出 CSV");
    }
  });

  document.getElementById("expCsvBtn").addEventListener("click", () => {
    if (!state.expenses.length) { showToast("目前還沒有記帳資料"); return; }
    const header = ["日期", "分類", "項目", "金額", "幣別", "約略台幣", "付款方式", "付款人", "分攤對象"];
    const rows = state.expenses.map(e => [
      e.day, e.cat, `"${String(e.title).replace(/"/g, '""')}"`, e.amount, e.currency,
      Math.round(toTwd(e)), e.pay, getExpensePayer(e), `"${getExpenseSplitList(e).join("/")}"`
    ].join(","));
    const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "hiroshima_2026_expenses.csv";
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("已匯出 CSV 檔案 ✓");
  });

  // ---------- Shopping Tax-Free (10%) Calc & Currency Converter ----------
  const rateInput = document.getElementById("rateInput");
  const shopRateInput = document.getElementById("shopRateInput");
  const shopJpyInput = document.getElementById("shopJpyInput");
  const jpyInput = document.getElementById("jpyInput");
  const twdInput = document.getElementById("twdInput");

  function syncRateInputs() {
    const r = state.rate || 0.215;
    if (rateInput) rateInput.value = r;
    if (shopRateInput) shopRateInput.value = r;
    updateShopTaxCalc();
  }

  function updateShopTaxCalc() {
    const jpy = parseFloat(shopJpyInput.value);
    const rate = parseFloat(state.rate) || 0.215;
    if (isNaN(jpy) || jpy <= 0) {
      document.getElementById("shopTaxIncludedTwd").textContent = "NT$ 0";
      document.getElementById("shopTaxFreeVal").textContent = "¥0 / NT$ 0";
      return;
    }
    const taxFreeJpy = Math.round(jpy / 1.1);
    document.getElementById("shopTaxIncludedTwd").textContent = `NT$ ${fmtNum(jpy * rate)}`;
    document.getElementById("shopTaxFreeVal").textContent = `¥${fmtNum(taxFreeJpy)} / NT$ ${fmtNum(taxFreeJpy * rate)}`;
  }

  shopJpyInput.addEventListener("input", updateShopTaxCalc);
  shopRateInput.addEventListener("input", () => {
    const r = parseFloat(shopRateInput.value);
    if (r > 0) {
      state.rate = r;
      rateInput.value = r;
      saveState();
      updateShopTaxCalc();
      renderExpenses();
      scheduleStateSync("rate");
    }
  });
  document.querySelectorAll("[data-shop-jpy]").forEach(btn => {
    btn.addEventListener("click", () => {
      shopJpyInput.value = btn.dataset.shopJpy;
      updateShopTaxCalc();
    });
  });

  function prefillFromShopCalc(taxFree) {
    const jpy = parseFloat(shopJpyInput.value);
    if (isNaN(jpy) || jpy <= 0) { showToast("請先輸入商品日幣價格"); return; }
    const finalAmt = taxFree ? Math.round(jpy / 1.1) : Math.round(jpy);
    document.getElementById("expAmount").value = finalAmt;
    document.getElementById("expCurrency").value = "JPY";
    selectCatButton("購物");
    const titleEl = document.getElementById("expTitle");
    if (!titleEl.value.trim()) titleEl.value = taxFree ? "免稅購物" : "購物";
    titleEl.focus();
    showToast(`已帶入 ¥${fmtNum(finalAmt)} 到記帳表單 ✓`);
  }
  document.getElementById("shopUseFullBtn").addEventListener("click", () => prefillFromShopCalc(false));
  document.getElementById("shopUseTaxFreeBtn").addEventListener("click", () => prefillFromShopCalc(true));

  function syncFromJpy() {
    const rate = parseFloat(rateInput.value) || 0.215;
    const val = parseFloat(jpyInput.value);
    twdInput.value = isNaN(val) ? "" : Math.round(val * rate);
  }
  function syncFromTwd() {
    const rate = parseFloat(rateInput.value) || 0.215;
    const val = parseFloat(twdInput.value);
    jpyInput.value = isNaN(val) ? "" : Math.round(val / rate);
  }
  jpyInput.addEventListener("input", syncFromJpy);
  twdInput.addEventListener("input", syncFromTwd);
  rateInput.addEventListener("input", () => {
    const r = parseFloat(rateInput.value);
    if (r > 0) {
      state.rate = r;
      shopRateInput.value = r;
      saveState();
      if (jpyInput.value) syncFromJpy();
      updateShopTaxCalc();
      renderExpenses();
      scheduleStateSync("rate");
    }
  });
  document.querySelectorAll("[data-jpy]").forEach(btn => {
    btn.addEventListener("click", () => {
      jpyInput.value = btn.dataset.jpy;
      syncFromJpy();
    });
  });

  // ---------- Weather (Open-Meteo Free Keyless API) ----------
  function wmoInfo(code) {
    if (code === 0) return { icon: "☀️", text: "晴朗" };
    if (code === 1 || code === 2) return { icon: "🌤️", text: "多雲時晴" };
    if (code === 3) return { icon: "☁️", text: "陰天" };
    if (code === 45 || code === 48) return { icon: "🌫️", text: "起霧" };
    if (code >= 51 && code <= 57) return { icon: "🌦️", text: "毛毛雨" };
    if (code >= 61 && code <= 67) return { icon: "🌧️", text: "下雨" };
    if (code >= 71 && code <= 77) return { icon: "❄️", text: "降雪" };
    if (code >= 80 && code <= 82) return { icon: "🌧️", text: "陣雨" };
    if (code >= 85 && code <= 86) return { icon: "🌨️", text: "陣雪" };
    if (code >= 95) return { icon: "⛈️", text: "雷雨" };
    return { icon: "🌡️", text: "多雲" };
  }

  function dressTip(tMin, tMax, rain, wind) {
    const tips = [];
    if (tMin <= 5) tips.push("早晚偏冷建議發熱衣＋保暖外套");
    else if (tMax <= 12) tips.push("微冷建議洋蔥式防風穿搭");
    else tips.push("白天氣溫舒適");
    if (rain >= 40) tips.push("建議帶摺疊傘");
    if (wind >= 20) tips.push("海邊／山頂風較大注意防風");
    return tips.join("・");
  }

  async function fetchLocationWeather(lat, lon) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,sunset&timezone=Asia%2FTokyo&forecast_days=16`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  }

  async function loadAllWeather(forceGps) {
    const curBox = document.getElementById("wCurrentBox");
    const listBox = document.getElementById("wDaysList");
    const todayIso = getJstParts().iso;
    if (!weatherLoaded) {
      listBox.innerHTML = `<div class="card small-muted" style="text-align:center;">正在抓取 8 個景點城市的即時天氣與 16 天預報...</div>`;
    }

    try {
      const todayDay = DAYS.find(d => d.id === todayIso);
      const curTarget = gpsOverride
        ? { name: "目前 GPS 位置", lat: gpsOverride.lat, lon: gpsOverride.lon, sub: "已透過手機定位對齊" }
        : todayDay
          ? { name: todayDay.loc.name, lat: todayDay.loc.lat, lon: todayDay.loc.lon, sub: `自動對齊今日行程（${todayDay.date}）` }
          : { name: TRIP_CONFIG.defaultCity.name, lat: TRIP_CONFIG.defaultCity.lat, lon: TRIP_CONFIG.defaultCity.lon, sub: "出發前預設顯示廣島即時天氣" };

      document.getElementById("wNowLabel").textContent = `📍 ${curTarget.name}（${curTarget.sub}）`;

      const uniqueCoords = new Map();
      const keyOf = (lat, lon) => `${lat.toFixed(3)},${lon.toFixed(3)}`;
      uniqueCoords.set(keyOf(curTarget.lat, curTarget.lon), { lat: curTarget.lat, lon: curTarget.lon });
      DAYS.forEach(d => uniqueCoords.set(keyOf(d.loc.lat, d.loc.lon), { lat: d.loc.lat, lon: d.loc.lon }));

      const results = {};
      await Promise.all(Array.from(uniqueCoords.entries()).map(async ([k, c]) => {
        results[k] = await fetchLocationWeather(c.lat, c.lon);
      }));

      const curData = results[keyOf(curTarget.lat, curTarget.lon)];
      const cw = curData.current;
      const ci = wmoInfo(cw.weather_code);
      const todayMax = curData.daily && curData.daily.temperature_2m_max ? Math.round(curData.daily.temperature_2m_max[0]) : "--";
      const todayMin = curData.daily && curData.daily.temperature_2m_min ? Math.round(curData.daily.temperature_2m_min[0]) : "--";
      const todayRain = curData.daily && curData.daily.precipitation_probability_max ? (curData.daily.precipitation_probability_max[0] ?? 0) : 0;
      curBox.innerHTML = `
        <div class="weather-big">
          <div>
            <div class="weather-temp">${Math.round(cw.temperature_2m)}°C</div>
            <div style="font-size:13px;opacity:0.92;margin-top:4px;">體感 ${Math.round(cw.apparent_temperature)}°C・今日 ${todayMin}°–${todayMax}°C</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:38px;line-height:1;">${ci.icon}</div>
            <div style="font-size:13px;font-weight:700;margin-top:4px;">${ci.text}・降雨 ${todayRain}%・風速 ${Math.round(cw.wind_speed_10m)} km/h</div>
          </div>
        </div>
      `;

      let rowsHtml = "";
      DAYS.forEach(d => {
        const data = results[keyOf(d.loc.lat, d.loc.lon)];
        const idx = data.daily && Array.isArray(data.daily.time) ? data.daily.time.indexOf(d.id) : -1;
        const isToday = d.id === todayIso;
        if (idx >= 0) {
          const wi = wmoInfo(data.daily.weather_code[idx]);
          const tMax = Math.round(data.daily.temperature_2m_max[idx]);
          const tMin = Math.round(data.daily.temperature_2m_min[idx]);
          const rain = data.daily.precipitation_probability_max[idx] ?? 0;
          const wind = Math.round(data.daily.wind_speed_10m_max[idx] ?? 0);
          const sunset = data.daily.sunset && data.daily.sunset[idx] ? data.daily.sunset[idx].slice(11, 16) : "17:05";
          weatherCache[d.id] = { icon: wi.icon, shortText: `${tMin}°–${tMax}°C・雨${rain}%` };
          rowsHtml += `
            <div class="weather-day-row ${isToday ? "today-hl" : ""}">
              <div class="wd-left">
                <div class="wd-title">${d.date} (週${d.dow})｜${escapeHtml(d.loc.name)} ${isToday ? '<span class="badge badge-red" style="font-size:10px;padding:1px 6px;">今天</span>' : ""}</div>
                <div class="wd-sub">${wi.icon} ${wi.text}・日落 ${sunset}・風速 ${wind} km/h</div>
                <div class="wd-sub" style="color:var(--teal);">${dressTip(tMin, tMax, rain, wind)}</div>
              </div>
              <div class="wd-right">
                <div class="wd-temps">${tMin}° / ${tMax}°</div>
                <div class="wd-rain">☔ ${rain}%</div>
              </div>
            </div>
          `;
        } else {
          const cur = data.current;
          const wi = wmoInfo(cur.weather_code);
          weatherCache[d.id] = { icon: wi.icon, shortText: `目前 ${Math.round(cur.temperature_2m)}°C` };
          rowsHtml += `
            <div class="weather-day-row">
              <div class="wd-left">
                <div class="wd-title">${d.date} (週${d.dow})｜${escapeHtml(d.loc.name)}</div>
                <div class="wd-sub">尚未進入 16 天預報期（目前當地：${wi.icon} ${wi.text} ${Math.round(cur.temperature_2m)}°C）</div>
              </div>
              <div class="wd-right">
                <div class="wd-temps">${Math.round(cur.temperature_2m)}°C</div>
                <div class="wd-rain">即時參考</div>
              </div>
            </div>
          `;
        }
      });
      listBox.innerHTML = rowsHtml;
      weatherLoaded = true;
      if (!isTypingInside("dayContent") && !editingLinkKey && !editingStopKey) renderDayContent();
      if (forceGps) showToast("已更新最新天氣 ✓");
    } catch (err) {
      curBox.innerHTML = `<div style="font-size:13px;">無法載入天氣（可能離線或瀏覽器限制），請在有網路時按右上角「🔄 更新」。</div>`;
      listBox.innerHTML = `<div class="card small-muted" style="text-align:center;">暫時無法取得預報資料，請確認網路連線後重試。</div>`;
    }
  }

  document.getElementById("wRefreshBtn").addEventListener("click", () => loadAllWeather(true));
  document.getElementById("wGpsBtn").addEventListener("click", () => {
    if (!navigator.geolocation) { showToast("此裝置不支援 GPS 定位"); return; }
    showToast("正在取得 GPS 定位...");
    navigator.geolocation.getCurrentPosition(
      pos => {
        gpsOverride = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        loadAllWeather(true);
      },
      () => showToast("無法取得定位權限，改用當日行程地點")
    );
  });

  // ---------- Japanese Point-and-Show Cards (Editable + Fullscreen) ----------
  function renderJpCards() {
    const box = document.getElementById("jpCardsList");
    const cards = state.jpCards || [];
    box.innerHTML = cards.map(c => {
      const isEditing = editingJpCardId === c.id;
      if (isEditing) {
        return `
          <div class="jp-card">
            <div style="font-size:12.5px;font-weight:800;color:var(--navy);margin-bottom:7px;">✏️ 編輯大字卡</div>
            <div class="form-row-2">
              <input id="ejpCat" class="jr-input" type="text" value="${escapeHtml(c.cat || "")}" placeholder="分類" />
              <input id="ejpTitle" class="jr-input" type="text" value="${escapeHtml(c.title || "")}" placeholder="中文說明標題" />
            </div>
            <div style="margin-bottom:7px;">
              <label class="jr-field-lbl">日文放大顯示內容</label>
              <textarea id="ejpText" class="jr-input" rows="3">${escapeHtml(c.jp || "")}</textarea>
            </div>
            <div style="margin-bottom:6px;">
              <label class="jr-field-lbl">下方中文備註／地址提示</label>
              <input id="ejpSub" class="jr-input" type="text" value="${escapeHtml(c.sub || "")}" />
            </div>
            <div class="inline-edit-actions">
              <button type="button" class="btn-save-sm" data-jp-save="${c.id}">💾 儲存</button>
              <button type="button" class="btn-cancel-sm" data-jp-cancel>取消</button>
            </div>
          </div>
        `;
      }
      return `
        <div class="jp-card">
          <div class="rest-top" style="margin-bottom:4px;">
            <span class="badge badge-navy">${escapeHtml(c.cat || "🗣️ 大字卡")}</span>
            <div style="display:flex;align-items:center;gap:4px;">
              <button type="button" class="jr-edit-toggle" data-jp-show="${c.id}">🔍 放大出示</button>
              <button type="button" class="del-btn" data-jp-edit="${c.id}" title="編輯">✏️</button>
              <button type="button" class="del-btn" data-jp-del="${c.id}" title="刪除">✕</button>
            </div>
          </div>
          <div style="font-size:13px;font-weight:700;color:var(--muted);">${escapeHtml(c.title)}</div>
          <div class="jp-card-jp">${escapeHtml(c.jp)}</div>
          ${c.sub ? `<div class="small-muted">${escapeHtml(c.sub)}</div>` : ""}
        </div>
      `;
    }).join("");

    box.querySelectorAll("[data-jp-show]").forEach(btn => {
      btn.addEventListener("click", () => {
        const card = state.jpCards.find(x => x.id === btn.dataset.jpShow);
        openJpOverlay(card);
      });
    });
    box.querySelectorAll("[data-jp-edit]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingJpCardId = btn.dataset.jpEdit;
        renderJpCards();
      });
    });
    box.querySelectorAll("[data-jp-cancel]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingJpCardId = null;
        renderJpCards();
      });
    });
    box.querySelectorAll("[data-jp-save]").forEach(btn => {
      btn.addEventListener("click", () => {
        const card = state.jpCards.find(x => x.id === btn.dataset.jpSave);
        const jp = document.getElementById("ejpText").value.trim();
        if (!jp) { showToast("日文內容不能為空"); return; }
        if (card) {
          card.cat = document.getElementById("ejpCat").value.trim() || "🗣️ 大字卡";
          card.title = document.getElementById("ejpTitle").value.trim() || "自訂大字卡";
          card.jp = jp;
          card.sub = document.getElementById("ejpSub").value.trim();
          card._ts = Date.now();
        }
        editingJpCardId = null;
        saveState();
        flushStateSync("jpCards");
        renderJpCards();
        showToast("已更新大字卡 ✓");
      });
    });
    box.querySelectorAll("[data-jp-del]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.jpDel;
        if (!confirm("確定刪除這張大字卡嗎？")) return;
        state.jpCards = state.jpCards.filter(x => x.id !== id);
        recordDeletedId("jpCards", id);
        saveState();
        flushStateSync("jpCards");
        renderJpCards();
        showToast("已刪除大字卡");
      });
    });
  }

  document.getElementById("jpAddBtn").addEventListener("click", () => {
    const jp = document.getElementById("jpNewText").value.trim();
    const title = document.getElementById("jpNewTitle").value.trim();
    if (!jp || !title) { showToast("請輸入標題與日文內容"); return; }
    if (!state.jpCards) state.jpCards = [];
    state.jpCards.push({
      id: "jp_" + Date.now(),
      cat: document.getElementById("jpNewCat").value.trim() || "🗣️ 自訂",
      title,
      jp,
      sub: document.getElementById("jpNewSub").value.trim(),
      _ts: Date.now()
    });
    document.getElementById("jpNewCat").value = "";
    document.getElementById("jpNewTitle").value = "";
    document.getElementById("jpNewText").value = "";
    document.getElementById("jpNewSub").value = "";
    saveState();
    flushStateSync("jpCards");
    renderJpCards();
    showToast("已新增日文大字卡 ✓");
  });

  document.getElementById("openHotelCardBtn").addEventListener("click", () => {
    const hotelCard = (state.jpCards || []).find(c => c.id === "jp_hotel") || (state.jpCards || [])[0];
    if (hotelCard) openJpOverlay(hotelCard);
    else switchTab("more", "jpcards");
  });

  // ---------- Flexible Checklists (Inline Editable Groups & Items!) ----------
  function renderAllChecklists() {
    const container = document.getElementById("checklistsContainer");
    const groups = state.checklists || [];
    if (!groups.length) {
      container.innerHTML = `<div class="card small-muted" style="text-align:center;padding:18px;">目前沒有任何清單分類，請從上方建立一個！</div>`;
      return;
    }
    container.innerHTML = groups.map(g => {
      const items = g.items || [];
      const doneCount = items.filter(i => i.done).length;
      const isEditingGroup = editingClGroupId === g.id;
      return `
        <div class="card" data-cl-group="${g.id}">
          ${isEditingGroup ? `
            <div class="inline-edit-box" style="margin-top:0;margin-bottom:8px;">
              <div class="form-row-amt" style="margin-bottom:6px;">
                <input id="eclGroupTitle" class="jr-input" type="text" value="${escapeHtml(g.title)}" />
                <input id="eclGroupIcon" class="jr-input" type="text" value="${escapeHtml(g.icon || "✅")}" />
              </div>
              <div class="inline-edit-actions">
                <button type="button" class="btn-save-sm" data-cl-save-group="${g.id}">💾 儲存分類名稱</button>
                <button type="button" class="btn-cancel-sm" data-cl-cancel-group>取消</button>
              </div>
            </div>
          ` : `
            <div class="sec-title" style="margin:0 0 6px;">
              <span>${escapeHtml(g.icon || "✅")} ${escapeHtml(g.title)}</span>
              <div class="cl-head-actions">
                <span class="badge badge-teal">${doneCount} / ${items.length}</span>
                <button type="button" class="jr-edit-toggle" data-cl-rename="${g.id}" title="編輯分類">✏️</button>
                <button type="button" class="del-btn" data-cl-del-group="${g.id}" title="刪除分類" aria-label="刪除分類">🗑️</button>
              </div>
            </div>
          `}
          <div>
            ${items.length ? items.map(item => {
              const itemKey = `${g.id}::${item.id}`;
              if (editingClItemKey === itemKey) {
                return `
                  <div class="inline-edit-box" style="margin:6px 0;">
                    <input id="eclItemText" class="jr-input" type="text" value="${escapeHtml(item.text)}" />
                    <div class="inline-edit-actions">
                      <button type="button" class="btn-save-sm" data-cl-save-item="${g.id}" data-cl-item-id="${item.id}">💾 儲存</button>
                      <button type="button" class="btn-cancel-sm" data-cl-cancel-item>取消</button>
                    </div>
                  </div>
                `;
              }
              return `
                <div class="check-item ${item.done ? "checked" : ""}">
                  <input type="checkbox" data-cl-toggle="${g.id}" data-cl-item="${item.id}" ${item.done ? "checked" : ""} />
                  <span class="check-text" data-cl-text-toggle="${g.id}" data-cl-item="${item.id}">${escapeHtml(item.text)}</span>
                  <button type="button" class="del-btn" data-cl-edit-item="${g.id}" data-cl-item-id="${item.id}" title="編輯">✏️</button>
                  <button type="button" class="del-btn" data-cl-del-item="${g.id}" data-cl-item-id="${item.id}" title="刪除" aria-label="刪除">✕</button>
                </div>
              `;
            }).join("") : `<div class="small-muted" style="padding:8px 2px;">尚無項目，從下方新增吧！</div>`}
          </div>
          <div class="add-row">
            <input class="jr-input" type="text" data-cl-input="${g.id}" placeholder="新增項目到「${escapeHtml(g.title)}」..." />
            <button type="button" class="add-btn" data-cl-add="${g.id}">新增</button>
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll("[data-cl-toggle]").forEach(cb => {
      cb.addEventListener("change", () => {
        const g = state.checklists.find(x => x.id === cb.dataset.clToggle);
        const it = g && g.items.find(x => x.id === cb.dataset.clItem);
        if (it) { it.done = cb.checked; g._ts = Date.now(); }
        saveState();
        flushStateSync("checklists");
        renderAllChecklists();
      });
    });

    container.querySelectorAll("[data-cl-text-toggle]").forEach(sp => {
      sp.addEventListener("click", () => {
        const g = state.checklists.find(x => x.id === sp.dataset.clTextToggle);
        const it = g && g.items.find(x => x.id === sp.dataset.clItem);
        if (it) { it.done = !it.done; g._ts = Date.now(); }
        saveState();
        flushStateSync("checklists");
        renderAllChecklists();
      });
    });

    container.querySelectorAll("[data-cl-edit-item]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingClItemKey = `${btn.dataset.clEditItem}::${btn.dataset.clItemId}`;
        renderAllChecklists();
      });
    });

    container.querySelectorAll("[data-cl-cancel-item]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingClItemKey = null;
        renderAllChecklists();
      });
    });

    container.querySelectorAll("[data-cl-save-item]").forEach(btn => {
      btn.addEventListener("click", () => {
        const g = state.checklists.find(x => x.id === btn.dataset.clSaveItem);
        const it = g && g.items.find(x => x.id === btn.dataset.clItemId);
        const text = document.getElementById("eclItemText").value.trim();
        if (!text) { showToast("內容不能為空"); return; }
        if (it) { it.text = text; g._ts = Date.now(); }
        editingClItemKey = null;
        saveState();
        flushStateSync("checklists");
        renderAllChecklists();
        showToast("已更新清單項目 ✓");
      });
    });

    container.querySelectorAll("[data-cl-del-item]").forEach(btn => {
      btn.addEventListener("click", () => {
        const g = state.checklists.find(x => x.id === btn.dataset.clDelItem);
        if (g) {
          g.items = g.items.filter(x => x.id !== btn.dataset.clItemId);
          g._ts = Date.now();
        }
        saveState();
        flushStateSync("checklists");
        renderAllChecklists();
      });
    });

    container.querySelectorAll("[data-cl-add]").forEach(btn => {
      const gid = btn.dataset.clAdd;
      const inp = container.querySelector(`[data-cl-input="${gid}"]`);
      const add = () => {
        const text = inp.value.trim();
        if (!text) return;
        const g = state.checklists.find(x => x.id === gid);
        if (g) {
          g.items.push({ id: "ci_" + Date.now() + "_" + Math.floor(Math.random() * 1000), text, done: false });
          g._ts = Date.now();
        }
        saveState();
        flushStateSync("checklists");
        renderAllChecklists();
      };
      btn.addEventListener("click", add);
      if (inp) inp.addEventListener("keydown", e => { if (e.key === "Enter") add(); });
    });

    container.querySelectorAll("[data-cl-rename]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingClGroupId = btn.dataset.clRename;
        renderAllChecklists();
      });
    });

    container.querySelectorAll("[data-cl-cancel-group]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingClGroupId = null;
        renderAllChecklists();
      });
    });

    container.querySelectorAll("[data-cl-save-group]").forEach(btn => {
      btn.addEventListener("click", () => {
        const g = state.checklists.find(x => x.id === btn.dataset.clSaveGroup);
        const title = document.getElementById("eclGroupTitle").value.trim();
        if (!title) { showToast("分類名稱不能為空"); return; }
        if (g) {
          g.title = title;
          g.icon = document.getElementById("eclGroupIcon").value.trim() || "✅";
          g._ts = Date.now();
        }
        editingClGroupId = null;
        saveState();
        flushStateSync("checklists");
        renderAllChecklists();
        showToast("已更新清單分類 ✓");
      });
    });

    container.querySelectorAll("[data-cl-del-group]").forEach(btn => {
      btn.addEventListener("click", () => {
        const g = state.checklists.find(x => x.id === btn.dataset.clDelGroup);
        if (!g) return;
        if (!confirm(`確定要刪除「${g.title}」整個分類與裡面所有項目嗎？`)) return;
        state.checklists = state.checklists.filter(x => x.id !== g.id);
        recordDeletedId("checklists", g.id);
        saveState();
        flushStateSync("checklists");
        renderAllChecklists();
        showToast("已刪除清單分類");
      });
    });
  }

  document.getElementById("addClGroupBtn").addEventListener("click", () => {
    const titleEl = document.getElementById("newClTitle");
    const title = titleEl.value.trim();
    if (!title) { showToast("請輸入新的清單分類名稱"); return; }
    const icon = document.getElementById("newClIcon").value;
    if (!state.checklists) state.checklists = [];
    state.checklists.push({ id: "cl_" + Date.now(), icon, title, items: [], _ts: Date.now() });
    titleEl.value = "";
    saveState();
    flushStateSync("checklists");
    renderAllChecklists();
    showToast(`已新增「${title}」分類 ✓`);
  });

  // ---------- JSON Backup / Restore & Reset ----------
  document.getElementById("exportJsonBtn").addEventListener("click", () => {
    const payload = { version: 3, exportedAt: new Date().toISOString(), state };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `hiroshima_2026_backup_${getJstParts().iso.replace(/-/g, "")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("已匯出完整 JSON 備份檔 ✓");
  });

  const importFile = document.getElementById("importJsonFile");
  document.getElementById("importJsonBtn").addEventListener("click", () => importFile.click());
  importFile.addEventListener("change", () => {
    const file = importFile.files && importFile.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const importedState = parsed && parsed.state ? parsed.state : parsed;
        if (!importedState || typeof importedState !== "object") throw new Error("格式錯誤");
        if (!confirm("確定要用這個備份檔還原目前裝置的所有旅遊紀錄嗎？")) return;
        state = normalizeState(importedState);
        formCustomSplit = state.travelers.slice();
        saveState();
        renderAllViews();
        showToast("已從備份檔還原所有資料 ✓");
      } catch (e) {
        showToast("備份檔格式無法辨識，請選擇正確的 JSON 檔");
      } finally {
        importFile.value = "";
      }
    };
    reader.readAsText(file);
  });

  document.getElementById("resetBtn").addEventListener("click", () => {
    if (!confirm("確定要重置所有記帳、餐廳、時刻紀錄、筆記、大字卡與清單狀態嗎？")) return;
    const keepTheme = state.theme;
    state = defaultState();
    state.theme = keepTheme;
    formCustomSplit = state.travelers.slice();
    saveState();
    renderAllViews();
    showToast("已全部重置");
  });

  function renderAllViews() {
    applyTheme();
    syncRateInputs();
    renderCountdown();
    renderDayStrip();
    renderDayContent();
    renderJrList();
    renderRestaurants();
    renderExpenses();
    renderAllChecklists();
    renderJpCards();
  }

  // ---------- Online / Offline Indicator & PWA Service Worker ----------
  function updateOnlineBanner() {
    const banner = document.getElementById("offlineBanner");
    if (banner) banner.classList.toggle("show", !navigator.onLine);
  }
  window.addEventListener("online", () => {
    updateOnlineBanner();
    showToast("網路已恢復 ✓");
    if (isSyncConfigured()) cloudPull(true);
  });
  window.addEventListener("offline", () => {
    updateOnlineBanner();
    showToast("已進入離線模式，資料將安全存於本機");
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  // ---------- Init (Auto-focus today during trip!) ----------
  const initTodayIdx = DAYS.findIndex(d => d.id === getJstParts().iso);
  if (initTodayIdx >= 0) {
    state.selectedDay = initTodayIdx;
  }

  updateOnlineBanner();
  renderAllViews();
  switchMoreSub(state.moreSubTab || "checklist");
  checkSyncHash();
  setSyncUi(isSyncConfigured() ? "synced" : "idle");
  if (isSyncConfigured()) cloudPull(true);
  loadAllWeather(false);
})();
