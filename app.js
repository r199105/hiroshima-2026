/* ==========================================================================
   個人旅遊資料庫 App (Travel Hub PWA) — 主邏輯 (app.js)
   支援：多旅程 Hub、跨旅程美食庫與搜尋、歷年花費統計、單趟旅程 5 Tab 工作區、
        全面就地編輯、照片壓縮上傳、Supabase 即時同步、每趟旅程獨立旅伴密碼連結！
   ========================================================================== */

(() => {
  "use strict";

  const APP_VERSION = "v21";
  const DB = window.TravelDB;
  const DEF = window.TRAVEL_DEFAULTS;
  const CAT_ICONS = DEF.catIcons;
  const MEAL_ICONS = DEF.mealIcons;
  const PLACE_CAT_ICONS = DEF.placeCatIcons;
  const PLACE_SUBCATS = DEF.placeSubcats || {};
  const BK_KIND_LABELS = DEF.bookingKindLabels;
  const EXP_CATS = ["餐飲", "交通", "購物", "門票", "住宿", "其他"];
  const EXP_PAYS = ["💳 信用卡", "💴 現金", "🐧 IC卡"];
  const PLACE_STATUSES = ["想去", "現場排隊", "尚未訂位", "已訂位", "已造訪", "下次再去"];
  const DOW_ZH = ["日", "一", "二", "三", "四", "五", "六"];

  let pref = DB.loadUiPref();
  let activeTripId = pref.activeTripId || null;
  let selectedDayIdx = 0;
  let lastAutoDateIso = "";

  // Filters & inline-edit UI state
  let hubTripFilter = "all";
  let hubPlaceQuery = "";
  let hubPlaceCity = "全部";
  let hubPlaceCat = "全部";
  let hubPlaceSubCat = "全部";
  let hubPlaceStatus = "全部";
  let hubPlaceSort = pref.hubPlaceSort || "time";
  let anYearFilter = "全部";
  let bkFilter = "全部";
  let tpFilter = "全部";
  let tpCatFilter = "全部";
  let tpSubCatFilter = "全部";
  let tpSort = pref.tpSort || "time";
  let activeToolboxTab = "maps"; // "maps" | "links" | "docs" | "note"
  let tripMapInstance = null;
  let tripMapMarkersLayer = null;
  let tripMapRouteLayer = null;
  let tripMapMarkerByKey = new Map();
  let tripMapEngine = "leaflet"; // "gmaps" | "leaflet"
  let gmapInstance = null;
  let gmapMarkers = [];
  let gmapPolyline = null;
  let gmapInfoWindow = null;
  let gmapLoadPromise = null;
  let gmapAuthFailed = false;
  let tripMapLayerFilter = "全部";
  let tripMapShowRoute = true;
  let mapPickTarget = null; // { type: "place", id, name } | { type: "hotel", tripId, name }
  let mapPinModalTarget = null; // { type: "place" | "hotel", id, tripId, name, city, url }
  let swRegRef = null;
  let dismissedUpdateVer = "";
  let lastUpdateCheckAt = 0;
  let expFilter = "全部";
  let selectedExpCat = "餐飲";
  let formCustomSplit = ["我", "旅伴"];

  let editingDayPanel = false;
  let editingSlotKey = null; // "morning" | "lunch" | "afternoon" | "dinner" | "evening"
  let editingStopKey = null;
  let editingLinkKey = null; // "dayId::curated::idx" or "dayId::custom::idx"
  let editingBookingId = null;
  let editingPlaceId = null;
  let editingHubPlaceId = null;
  let editingCouponId = null;
  let editingHubCouponId = null;
  let couponFilter = "全部";
  let couponRegionFilter = "全部";
  let hubCouponMode = pref.hubCouponMode || "coupons"; // "coupons" | "prices" | "tools"
  let priceBasisMode = pref.priceBasisMode || "taxfree"; // "taxfree" | "taxincl"
  let priceFxRate = Number(pref.priceFxRate) || 0.215;
  let hubCpQuery = "";
  let hubCpCountry = "全部";
  let hubCpRegion = "全部";
  let hubCpType = "全部";
  let hubPrQuery = "";
  let hubPrCat = "全部";
  let hubPrStatus = "全部";
  let hubPrStore = "全部";
  let hubPrSort = pref.hubPrSort || "recent";
  let editingPriceId = null;
  let addingEntryForPriceId = null;
  let editingPriceEntryKey = null;
  let hubTlQuery = "";
  let hubTlCountry = "全部";
  let hubTlCat = "全部";
  let editingToolId = null;
  let editingDocId = null;
  let docCatFilter = "全部";
  let docSearchQuery = "";
  let pendingDocFiles = [];
  let editingExpId = null;
  let editingClGroupId = null;
  let editingClItemKey = null;
  let editingJpCardId = null;

  let weatherCache = {};
  let weatherLoadedForTrip = null;
  let gpsOverride = null;
  let realtimeRefreshTimer = null;

  // ---------- Helpers ----------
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
    window.__toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
  }

  function fmtShortDate(iso) {
    if (!iso) return "";
    const parts = String(iso).split("-");
    return parts.length === 3 ? `${parts[1]}/${parts[2]}` : iso;
  }

  function getDowZh(iso) {
    if (!iso) return "";
    const d = new Date(`${iso}T12:00:00`);
    return isNaN(d.getTime()) ? "" : DOW_ZH[d.getDay()];
  }

  function getJstParts() {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tokyo",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).formatToParts(new Date());
      const m = {};
      parts.forEach(p => { m[p.type] = p.value; });
      const h = Number(m.hour === "24" ? 0 : m.hour);
      const min = Number(m.minute);
      return { iso: `${m.year}-${m.month}-${m.day}`, minutes: h * 60 + min, hhmm: `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}` };
    } catch (e) {
      const d = new Date();
      return { iso: d.toISOString().slice(0, 10), minutes: d.getHours() * 60 + d.getMinutes(), hhmm: d.toTimeString().slice(0, 5) };
    }
  }

  function getLocalDateIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getTripTodayIso(trip) {
    const t = trip || getActiveTrip();
    if (!t) return getJstParts().iso;
    const isJapan = String(t.currency || "").toUpperCase() === "JPY"
      || /日本|廣島|東京|大阪|京都|北海道|沖繩|九州|名古屋|福岡|仙台|札幌|神戶|奈良|岡山|倉敷|尾道|山口|宮島|japan/i.test(`${t.country || ""} ${t.title || ""}`);
    return isJapan ? getJstParts().iso : getLocalDateIso();
  }

  function isHidePastDaysEnabled() {
    return pref.hidePastDays !== false;
  }

  function getAutoDayIdx(tripId) {
    const days = getTripDays(tripId);
    if (!days.length) return 0;
    const trip = (DB.store.trips || []).find(t => t.id === tripId) || null;
    const todayIso = getTripTodayIso(trip);
    const exactIdx = days.findIndex(d => d.day_date === todayIso);
    if (exactIdx >= 0) return exactIdx;
    const upcomingIdx = days.findIndex(d => d.day_date > todayIso);
    if (upcomingIdx >= 0) return upcomingIdx;
    return 0;
  }

  function applyAutoDaySelection(tripId) {
    const tid = tripId || activeTripId;
    if (!tid) return;
    const trip = (DB.store.trips || []).find(t => t.id === tid) || null;
    selectedDayIdx = getAutoDayIdx(tid);
    lastAutoDateIso = getTripTodayIso(trip);
  }

  function parseStartMinutes(timeStr) {
    const m = String(timeStr || "").match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const h = Number(m[1]), min = Number(m[2]);
    return (h <= 23 && min <= 59) ? h * 60 + min : null;
  }

  function starsHtml(r) {
    const n = Number(r) || 0;
    if (!n) return "";
    return `<span class="stars-row">${"★".repeat(n)}${"☆".repeat(5 - n)}</span>`;
  }

  function getActiveTrip() {
    return (DB.store.trips || []).find(t => t.id === activeTripId) || null;
  }

  function getTripDays(tripId) {
    return (DB.store.days || []).filter(d => d.trip_id === tripId).sort((a, b) => String(a.day_date).localeCompare(String(b.day_date)));
  }

  function addDaysToIso(iso, deltaDays) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return iso;
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Number(deltaDays || 0)));
    return dt.toISOString().slice(0, 10);
  }

  function diffIsoDays(fromIso, toIso) {
    const a = String(fromIso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const b = String(toIso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!a || !b) return 0;
    const ta = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
    const tb = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
    return Math.round((tb - ta) / 86400000);
  }

  function formatDayOptionLabel(d, idx) {
    if (!d || !d.day_date) return "";
    const dayTag = (typeof idx === "number" && idx >= 0) ? `D${idx + 1} ` : "";
    const base = `${dayTag}${fmtShortDate(d.day_date)} (週${getDowZh(d.day_date)})`;
    const loc = (d.loc_name || "").trim();
    const theme = (d.theme || "").trim();
    let summary = "";
    if (theme && loc && !theme.includes(loc)) summary = `${loc}・${theme}`;
    else summary = theme || loc;
    if (summary.length > 20) summary = summary.slice(0, 19) + "…";
    return summary ? `${base}｜${summary}` : base;
  }

  function buildDaySelectOptionsHtml(days, selectedVal, opts = {}) {
    const mode = opts.mode || "iso";
    const valOf = (d) => (mode === "short" ? fmtShortDate(d.day_date) : d.day_date);
    const validSet = new Set();
    let html = "";
    if (opts.emptyOption && opts.emptyOption.position !== "end") {
      validSet.add(opts.emptyOption.value);
      html += `<option value="${escapeHtml(opts.emptyOption.value)}" ${selectedVal === opts.emptyOption.value ? "selected" : ""}>${escapeHtml(opts.emptyOption.label)}</option>`;
    }
    html += days.map((d, idx) => {
      const v = valOf(d);
      validSet.add(v);
      return `<option value="${escapeHtml(v)}" ${selectedVal === v ? "selected" : ""}>${escapeHtml(formatDayOptionLabel(d, idx))}</option>`;
    }).join("");
    if (opts.emptyOption && opts.emptyOption.position === "end") {
      validSet.add(opts.emptyOption.value);
      html += `<option value="${escapeHtml(opts.emptyOption.value)}" ${selectedVal === opts.emptyOption.value ? "selected" : ""}>${escapeHtml(opts.emptyOption.label)}</option>`;
    }
    if (selectedVal && !validSet.has(selectedVal)) {
      const legacyLabel = mode === "iso" && /^\d{4}-\d{2}-\d{2}$/.test(selectedVal)
        ? `${fmtShortDate(selectedVal)} (原日期)`
        : `${selectedVal} (原日期)`;
      html += `<option value="${escapeHtml(selectedVal)}" selected>${escapeHtml(legacyLabel)}</option>`;
    }
    return html;
  }

  function getSelectedDayDate(tripId) {
    const days = getTripDays(tripId || activeTripId);
    if (!days.length) return "";
    const idx = Math.max(0, Math.min(days.length - 1, selectedDayIdx));
    return days[idx].day_date || "";
  }

  function validateTripDayFilters(tripId) {
    const days = getTripDays(tripId || activeTripId);
    const isoSet = new Set(days.map(d => d.day_date));
    const shortSet = new Set(days.map(d => fmtShortDate(d.day_date)));
    if (tpFilter !== "全部" && tpFilter !== "備用" && !isoSet.has(tpFilter)) {
      tpFilter = "全部";
    }
    if (expFilter !== "全部" && expFilter !== "行前" && !shortSet.has(expFilter)) {
      expFilter = "全部";
    }
  }

  function populateDaySelect(sel, days, opts = {}) {
    if (!sel) return;
    const mode = opts.mode || "iso";
    const valOf = (d) => (mode === "short" ? fmtShortDate(d.day_date) : d.day_date);
    const sameTrip = sel.dataset.syncTripId === (activeTripId || "");
    const hadOptions = sel.options && sel.options.length > 0;
    const prev = sel.value;

    const validValues = new Set(days.map(valOf));
    if (opts.emptyOption) validValues.add(opts.emptyOption.value);

    let nextVal = "";
    if (opts.forceValue !== undefined && validValues.has(opts.forceValue)) {
      nextVal = opts.forceValue;
    } else if (sameTrip && hadOptions && validValues.has(prev)) {
      nextVal = prev;
    } else if (opts.preferredValue !== undefined && validValues.has(opts.preferredValue)) {
      nextVal = opts.preferredValue;
    } else if (opts.defaultValue !== undefined && validValues.has(opts.defaultValue)) {
      nextVal = opts.defaultValue;
    } else if (days.length) {
      nextVal = valOf(days[0]);
    } else if (opts.emptyOption) {
      nextVal = opts.emptyOption.value;
    }

    sel.innerHTML = buildDaySelectOptionsHtml(days, nextVal, { mode, emptyOption: opts.emptyOption });
    sel.value = nextVal;
    sel.dataset.syncTripId = activeTripId || "";
  }

  function syncDayFormDefaults(opts = {}) {
    const days = getTripDays(activeTripId);
    const activeIso = opts.forceDate !== undefined ? opts.forceDate : getSelectedDayDate(activeTripId);
    const activeShort = activeIso ? fmtShortDate(activeIso) : "行前";
    const only = opts.only || null;

    if (!only || only === "tp") {
      const tpDay = document.getElementById("tpDay");
      const tpForce = opts.forceDate !== undefined
        ? opts.forceDate
        : (opts.resetAll ? (tpFilter === "備用" ? "" : (tpFilter !== "全部" ? tpFilter : activeIso)) : undefined);
      const tpPref = tpFilter === "備用" ? "" : (tpFilter !== "全部" ? tpFilter : activeIso);
      populateDaySelect(tpDay, days, {
        mode: "iso",
        emptyOption: { value: "", label: "備用口袋名單", position: "end" },
        forceValue: tpForce,
        preferredValue: tpPref,
        defaultValue: activeIso
      });
    }

    if (!only || only === "nb") {
      const nbDay = document.getElementById("nbDay");
      const nbForce = opts.forceDate !== undefined ? opts.forceDate : (opts.resetAll ? activeIso : undefined);
      populateDaySelect(nbDay, days, {
        mode: "iso",
        emptyOption: { value: "", label: "不限日期", position: "start" },
        forceValue: nbForce,
        preferredValue: activeIso,
        defaultValue: activeIso
      });
    }

    if (!only || only === "exp") {
      const expDay = document.getElementById("expDay");
      const expForce = opts.forceExpLabel !== undefined
        ? opts.forceExpLabel
        : (opts.forceDate ? fmtShortDate(opts.forceDate) : (opts.resetAll ? (expFilter !== "全部" ? expFilter : activeShort) : undefined));
      const expPref = expFilter !== "全部" ? expFilter : activeShort;
      populateDaySelect(expDay, days, {
        mode: "short",
        emptyOption: { value: "行前", label: "行前預付", position: "start" },
        forceValue: expForce,
        preferredValue: expPref,
        defaultValue: activeShort
      });
    }

    if (only === "doc" || opts.includeDoc || opts.resetAll) {
      const docDay = document.getElementById("docDay");
      const docForce = only === "doc" && opts.forceDate !== undefined
        ? opts.forceDate
        : (opts.resetAll ? "" : undefined);
      populateDaySelect(docDay, days, {
        mode: "iso",
        emptyOption: { value: "", label: "📌 全程通用（不綁定單日）", position: "start" },
        forceValue: docForce,
        preferredValue: "",
        defaultValue: ""
      });
    }
  }

  async function syncTripDateSpanAndIndices(tripId, opts = {}) {
    const tid = tripId || activeTripId;
    const trip = (DB.store.trips || []).find(t => t.id === tid);
    const days = getTripDays(tid);
    if (!trip || !days.length) return;

    for (let i = 0; i < days.length; i++) {
      if (days[i].day_index !== i + 1) {
        await DB.updateDay(days[i].id, { day_index: i + 1 });
      }
    }

    const minDate = opts.startDate || days[0].day_date;
    const maxDate = opts.endDate || days[days.length - 1].day_date;
    const nextSubtitle = `${fmtShortDate(minDate)}–${fmtShortDate(maxDate)} ・ ${days.length} 天`;
    if (trip.start_date !== minDate || trip.end_date !== maxDate || trip.subtitle !== nextSubtitle) {
      await DB.updateTrip(trip.id, {
        start_date: minDate,
        end_date: maxDate,
        subtitle: nextSubtitle
      });
    }
    if (activeTripId === trip.id) {
      const brandSub = document.getElementById("brandSub");
      if (brandSub) brandSub.textContent = nextSubtitle;
    }
  }

  async function cascadeDateRename(tripId, dateMap, opts = {}) {
    if (!tripId || !dateMap || !dateMap.size) return { places: 0, bookings: 0, docs: 0, expenses: 0 };
    const counts = { places: 0, bookings: 0, docs: 0, expenses: 0 };
    const includeExpenses = opts.includeExpenses !== false;
    const shortMap = new Map();
    dateMap.forEach((nextIso, oldIso) => {
      if (nextIso) shortMap.set(fmtShortDate(oldIso), fmtShortDate(nextIso));
    });

    const tripPlaces = getTripPlaces(tripId);
    for (const p of tripPlaces) {
      if (p.day_date && dateMap.has(p.day_date)) {
        await DB.upsertPlace(Object.assign({}, p, { day_date: dateMap.get(p.day_date) || null }));
        counts.places++;
      }
    }

    const tripDocs = getTripDocs(tripId);
    for (const doc of tripDocs) {
      if (doc.day_date && dateMap.has(doc.day_date)) {
        await DB.upsertPlace(Object.assign({}, doc, { day_date: dateMap.get(doc.day_date) || null }));
        counts.docs++;
      }
    }

    const tripBookings = getTripBookings(tripId);
    for (const b of tripBookings) {
      if (b.day_date && dateMap.has(b.day_date)) {
        await DB.upsertBooking(Object.assign({}, b, { day_date: dateMap.get(b.day_date) || null }));
        counts.bookings++;
      }
    }

    if (includeExpenses && shortMap.size) {
      const tripExps = getTripExpenses(tripId);
      for (const e of tripExps) {
        if (e.day_label && shortMap.has(e.day_label)) {
          await DB.upsertExpense(Object.assign({}, e, { day_label: shortMap.get(e.day_label) }));
          counts.expenses++;
        }
      }
    }

    if (tpFilter && dateMap.has(tpFilter)) {
      tpFilter = dateMap.get(tpFilter) || "全部";
    }
    if (expFilter && shortMap.has(expFilter)) {
      expFilter = shortMap.get(expFilter) || "全部";
    }
    return counts;
  }

  function refreshAllAfterDayChange(focusDate, opts = {}) {
    editingDayPanel = false;
    editingSlotKey = null;
    editingStopKey = null;
    editingLinkKey = null;
    editingPlaceId = null;
    editingBookingId = null;
    editingDocId = null;
    editingExpId = null;

    const days = getTripDays(activeTripId);
    if (focusDate) {
      const idx = days.findIndex(d => d.day_date === focusDate);
      if (idx >= 0) selectedDayIdx = idx;
    }
    if (selectedDayIdx >= days.length) selectedDayIdx = Math.max(0, days.length - 1);
    validateTripDayFilters(activeTripId);

    weatherLoadedForTrip = null;
    weatherCache = {};

    const trip = getActiveTrip();
    if (trip) {
      const brandSub = document.getElementById("brandSub");
      if (brandSub) brandSub.textContent = trip.subtitle || `${fmtShortDate(trip.start_date)}–${fmtShortDate(trip.end_date)}`;
    }

    renderActiveTripAll();
    const targetDate = (focusDate && days.some(d => d.day_date === focusDate)) ? focusDate : getSelectedDayDate(activeTripId);
    syncDayFormDefaults({ forceDate: targetDate, includeDoc: true });
    if (opts.reloadWeather !== false) loadTripWeather(false);
  }

  function getTripBookings(tripId) {
    return (DB.store.bookings || []).filter(b => b.trip_id === tripId).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || String(a.day_date || "").localeCompare(String(b.day_date || "")));
  }

  const DOC_PLACE_CAT = "憑證資料夾";
  const PRICE_PLACE_CAT = "比價庫";
  const TOOLS_PLACE_CAT = "實用庫";
  const SPECIAL_PLACE_CATS = new Set(["優惠券", DOC_PLACE_CAT, PRICE_PLACE_CAT, TOOLS_PLACE_CAT]);
  function isNormalPlace(p) {
    return !SPECIAL_PLACE_CATS.has(p.category);
  }

  const MEAL_DEFAULT_MINS = {
    "早餐": 480,
    "午餐": 720,
    "下午茶": 900,
    "晚餐": 1110,
    "宵夜": 1290,
    "不限": 1440
  };
  const PLACE_STATUS_RANK = {
    "已訂位": 0,
    "現場排隊": 1,
    "尚未訂位": 2,
    "想去": 3,
    "已造訪": 4,
    "下次再去": 5
  };

  function placeSortMinutes(p) {
    const parsed = parseStartMinutes(p && p.visit_time);
    if (parsed !== null) return parsed;
    const m = p && p.meal;
    return Object.prototype.hasOwnProperty.call(MEAL_DEFAULT_MINS, m) ? MEAL_DEFAULT_MINS[m] : 1440;
  }

  function getDayPlaceOrder(tripId, dayDate) {
    if (!tripId || !dayDate) return null;
    const dayObj = (DB.store.days || []).find(d => d.trip_id === tripId && d.day_date === dayDate);
    const ord = dayObj && dayObj.slots && Array.isArray(dayObj.slots._placeOrder) ? dayObj.slots._placeOrder : null;
    return (ord && ord.length) ? ord : null;
  }

  function comparePlacesByTime(a, b, tripStartById) {
    const dateA = (a.day_date || (tripStartById && a.trip_id && tripStartById[a.trip_id]) || "").trim();
    const dateB = (b.day_date || (tripStartById && b.trip_id && tripStartById[b.trip_id]) || "").trim();
    const hasA = !!dateA;
    const hasB = !!dateB;
    if (hasA !== hasB) return hasA ? -1 : 1; // undated (備用) always at the bottom
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    // Respect per-day manual drag order when both places belong to the same trip & day
    if (a.day_date && a.day_date === b.day_date && a.trip_id && a.trip_id === b.trip_id) {
      const ord = getDayPlaceOrder(a.trip_id, a.day_date);
      if (ord) {
        const ia = ord.indexOf(a.id);
        const ib = ord.indexOf(b.id);
        if (ia >= 0 && ib >= 0 && ia !== ib) return ia - ib;
      }
    }
    const minDiff = placeSortMinutes(a) - placeSortMinutes(b);
    if (minDiff !== 0) return minDiff;
    const explicitA = parseStartMinutes(a.visit_time) !== null ? 0 : 1;
    const explicitB = parseStartMinutes(b.visit_time) !== null ? 0 : 1;
    if (explicitA !== explicitB) return explicitA - explicitB;
    return String(a.name || "").localeCompare(String(b.name || ""), "zh-Hant");
  }

  function sortPlacesList(list, mode, tripStartById) {
    const arr = (list || []).slice();
    const byTime = (a, b) => comparePlacesByTime(a, b, tripStartById);
    if (mode === "time_desc") {
      return arr.sort((a, b) => {
        const hasA = !!(a.day_date || (tripStartById && a.trip_id && tripStartById[a.trip_id]));
        const hasB = !!(b.day_date || (tripStartById && b.trip_id && tripStartById[b.trip_id]));
        if (hasA !== hasB) return hasA ? -1 : 1; // keep undated at bottom
        return -byTime(a, b);
      });
    }
    if (mode === "rating") {
      return arr.sort((a, b) => ((Number(b.rating) || 0) - (Number(a.rating) || 0)) || byTime(a, b));
    }
    if (mode === "status") {
      return arr.sort((a, b) => {
        const ra = Object.prototype.hasOwnProperty.call(PLACE_STATUS_RANK, a.visit_status) ? PLACE_STATUS_RANK[a.visit_status] : 9;
        const rb = Object.prototype.hasOwnProperty.call(PLACE_STATUS_RANK, b.visit_status) ? PLACE_STATUS_RANK[b.visit_status] : 9;
        return (ra - rb) || byTime(a, b);
      });
    }
    if (mode === "city") {
      return arr.sort((a, b) => String(a.city || "zzz").localeCompare(String(b.city || "zzz"), "zh-Hant") || byTime(a, b));
    }
    if (mode === "name") {
      return arr.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "zh-Hant") || byTime(a, b));
    }
    return arr.sort(byTime);
  }

  function getSubcatOptions(cat) {
    const base = PLACE_SUBCATS[cat] || [{ value: "不限", label: "不限" }];
    return base.concat([{ value: "__custom__", label: "✏️ 自訂子分類..." }]);
  }

  function fillSubcatSelect(cat, selEl, currentVal, customWrapEl, customInputEl) {
    if (!selEl) return;
    const opts = getSubcatOptions(cat);
    selEl.innerHTML = opts.map(o => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join("");
    const val = (currentVal || "").trim();
    const match = opts.find(o => o.value !== "__custom__" && o.value === val);
    if (match) {
      selEl.value = match.value;
      if (customWrapEl) customWrapEl.style.display = "none";
      if (customInputEl) customInputEl.value = "";
    } else if (val && val !== "不限") {
      selEl.value = "__custom__";
      if (customWrapEl) customWrapEl.style.display = "block";
      if (customInputEl) customInputEl.value = val;
    } else {
      selEl.value = opts[0].value;
      if (customWrapEl) customWrapEl.style.display = "none";
      if (customInputEl) customInputEl.value = "";
    }
  }

  function readSubcatValue(selEl, customInputEl) {
    if (!selEl) return "不限";
    if (selEl.value === "__custom__") {
      const custom = customInputEl ? customInputEl.value.trim() : "";
      return custom || "不限";
    }
    return selEl.value || "不限";
  }

  function subcatDisplayLabel(cat, subVal) {
    const v = String(subVal || "").trim();
    if (!v || v === "不限") return "";
    const list = PLACE_SUBCATS[cat] || [];
    const found = list.find(o => o.value === v);
    if (found) return found.label;
    if (MEAL_ICONS[v]) return `${MEAL_ICONS[v]} ${v}`;
    return v;
  }

  function formatPlaceCategoryBadge(p) {
    const cat = p.category || "景點";
    const catIc = PLACE_CAT_ICONS[cat] || "📍";
    const sub = subcatDisplayLabel(cat, p.meal);
    return sub ? `${catIc} ${cat}・${sub}` : `${catIc} ${cat}`;
  }

  function getTripPlaces(tripId) {
    return sortPlacesList((DB.store.places || []).filter(p => p.trip_id === tripId && isNormalPlace(p)), "time");
  }

  function getAllCoupons() {
    return (DB.store.places || []).filter(p => p.category === "優惠券");
  }

  function getAllPriceItems() {
    return (DB.store.places || []).filter(p => p.category === PRICE_PLACE_CAT);
  }

  function getAllToolsItems() {
    return (DB.store.places || [])
      .filter(p => p.category === TOOLS_PLACE_CAT)
      .sort((a, b) => ((Number(b.rating) || 0) - (Number(a.rating) || 0)) || String(a.name || "").localeCompare(String(b.name || ""), "zh-Hant"));
  }

  function parseToolMeta(t) {
    const rawCity = String((t && t.city) || "日本").trim();
    const parts = rawCity.split("/").map(s => s.trim());
    const country = parts[0] || "日本";
    const toolType = parts[1] || "🔗 其他實用";
    const rawMeal = String((t && t.meal) || "").trim();
    let fileKind = "";
    let fileName = "";
    if (rawMeal.includes("|")) {
      const idx = rawMeal.indexOf("|");
      fileKind = rawMeal.slice(0, idx).trim();
      fileName = rawMeal.slice(idx + 1).trim();
    } else if (rawMeal === "image" || rawMeal === "pdf" || rawMeal === "file" || rawMeal === "link") {
      fileKind = rawMeal;
    }
    if (!fileKind && t && t.photo_url) {
      const u = String(t.photo_url).toLowerCase();
      if (u.startsWith("data:application/pdf") || u.endsWith(".pdf")) fileKind = "pdf";
      else fileKind = "image";
    }
    return {
      country,
      toolType,
      fileKind,
      fileName: fileName || ((t && t.name) || "qr") + (fileKind === "pdf" ? ".pdf" : ".png"),
      pinned: Number(t && t.rating) > 0
    };
  }

  const PRICE_CUR_SYMBOLS = { JPY: "¥", KRW: "₩", TWD: "NT$", USD: "$", EUR: "€" };
  const PRICE_TAX_LABELS = {
    tax_excl: "未稅",
    tax_incl_10: "含稅10%",
    tax_incl_8: "含稅8%",
    no_tax_free: "含稅不退稅"
  };

  function getPriceCurSymbol(cur) {
    return PRICE_CUR_SYMBOLS[String(cur || "JPY").toUpperCase()] || (cur ? cur + " " : "¥");
  }

  function getPriceCurToTwd(cur, jpyRate) {
    const c = String(cur || "JPY").toUpperCase();
    if (c === "TWD") return 1;
    if (c === "JPY") return Number(jpyRate) || priceFxRate || 0.215;
    if (c === "KRW") return 0.023;
    if (c === "USD") return 32.5;
    if (c === "EUR") return 35.0;
    return Number(jpyRate) || priceFxRate || 0.215;
  }

  function encodePriceNote(payload) {
    return "PRICEV1:" + JSON.stringify(payload);
  }

  function parsePriceItem(p) {
    const raw = String((p && p.note) || "");
    let data = { jpName: "", twPrice: 0, qty: 0, unit: "", memo: "", entries: [] };
    if (raw.startsWith("PRICEV1:")) {
      try {
        const parsed = JSON.parse(raw.slice(8));
        if (parsed && typeof parsed === "object") {
          data = Object.assign(data, parsed);
          if (!Array.isArray(data.entries)) data.entries = [];
        }
      } catch (e) {}
    } else if (raw) {
      data.memo = raw;
    }
    return {
      jpName: String(data.jpName || "").trim(),
      twPrice: Number(data.twPrice) || 0,
      qty: Number(data.qty) || 0,
      unit: String(data.unit || "").trim(),
      memo: String(data.memo || "").trim(),
      entries: data.entries
    };
  }

  function calcEntryPrices(entry, jpyRate) {
    const rawPrice = Number(entry && entry.price) || 0;
    const currency = String((entry && entry.currency) || "JPY").toUpperCase();
    const taxType = (entry && entry.taxType) || "tax_excl";
    const discPct = Math.max(0, Math.min(90, Number(entry && entry.discountPct) || 0));
    const discMult = 1 - discPct / 100;
    let taxFree = rawPrice;
    let taxIncl = rawPrice;
    if (taxType === "tax_excl") {
      taxFree = Math.round(rawPrice * discMult);
      taxIncl = Math.round(rawPrice * 1.10 * discMult);
    } else if (taxType === "tax_incl_10") {
      taxFree = Math.round((rawPrice / 1.10) * discMult);
      taxIncl = Math.round(rawPrice * discMult);
    } else if (taxType === "tax_incl_8") {
      taxFree = Math.round((rawPrice / 1.08) * discMult);
      taxIncl = Math.round(rawPrice * discMult);
    } else {
      // no_tax_free (e.g. OS Drug / supermarket): cannot claim tax refund, effective price is always shelf price * discount
      taxFree = Math.round(rawPrice * discMult);
      taxIncl = Math.round(rawPrice * discMult);
    }
    const rate = getPriceCurToTwd(currency, jpyRate);
    return {
      rawPrice,
      currency,
      symbol: getPriceCurSymbol(currency),
      taxType,
      taxLabel: PRICE_TAX_LABELS[taxType] || "未稅",
      discPct,
      taxFree,
      taxIncl,
      taxFreeTwd: Math.round(taxFree * rate),
      taxInclTwd: Math.round(taxIncl * rate),
      effective: (basis) => (basis === "taxincl" ? taxIncl : taxFree),
      effectiveTwd: (basis) => Math.round((basis === "taxincl" ? taxIncl : taxFree) * rate)
    };
  }

  function formatUnitPrice(effective, qty, unit, symbol) {
    const q = Number(qty) || 0;
    if (!q || !unit || !effective) return "";
    const per = effective / q;
    const numStr = per >= 100 ? Math.round(per).toLocaleString("en-US") : per >= 10 ? per.toFixed(1) : per.toFixed(2);
    return `${symbol}${numStr}/${unit}`;
  }

  function getPriceItemStats(p, basis, jpyRate) {
    const meta = parsePriceItem(p);
    const enriched = meta.entries.map(e => {
      const calc = calcEntryPrices(e, jpyRate);
      const eff = calc.effective(basis);
      const effTwd = calc.effectiveTwd(basis);
      return Object.assign({}, e, { _calc: calc, _eff: eff, _effTwd: effTwd });
    });
    const byPrice = enriched.slice().sort((a, b) => (a._effTwd - b._effTwd) || String(b.date || "").localeCompare(String(a.date || "")));
    const byDate = enriched.slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const best = byPrice[0] || null;
    const highest = byPrice[byPrice.length - 1] || null;
    const latest = byDate[0] || null;
    const spread = (best && highest && best.currency === highest.currency) ? Math.max(0, highest._eff - best._eff) : 0;
    const spreadTwd = (best && highest) ? Math.max(0, highest._effTwd - best._effTwd) : 0;
    const twSave = (meta.twPrice > 0 && best) ? Math.round(meta.twPrice - best._effTwd) : null;
    const twRatioPct = (meta.twPrice > 0 && best) ? Math.round((best._effTwd / meta.twPrice) * 100) : null;
    return { meta, entries: byPrice, best, highest, latest, spread, spreadTwd, twSave, twRatioPct };
  }

  function getTripDocs(tripId) {
    return (DB.store.places || [])
      .filter(p => p.trip_id === tripId && p.category === DOC_PLACE_CAT)
      .sort((a, b) => {
        const pinDiff = (Number(b.rating) || 0) - (Number(a.rating) || 0);
        if (pinDiff !== 0) return pinDiff;
        const usedA = a.visit_status === "已使用" ? 1 : 0;
        const usedB = b.visit_status === "已使用" ? 1 : 0;
        if (usedA !== usedB) return usedA - usedB;
        const da = a.day_date || "9999-99-99";
        const db = b.day_date || "9999-99-99";
        if (da !== db) return da.localeCompare(db);
        return String(a.name || "").localeCompare(String(b.name || ""), "zh-Hant");
      });
  }

  function parseDocMeta(doc) {
    const raw = String((doc && doc.meal) || "").trim();
    let fileKind = "";
    let fileName = "";
    if (raw.includes("|")) {
      const idx = raw.indexOf("|");
      fileKind = raw.slice(0, idx).trim();
      fileName = raw.slice(idx + 1).trim();
    } else if (raw === "image" || raw === "pdf" || raw === "file" || raw === "link") {
      fileKind = raw;
    }
    const u = String((doc && doc.photo_url) || "").toLowerCase();
    if (!fileKind) {
      if (!u) fileKind = "link";
      else if (u.includes(".pdf") || u.startsWith("data:application/pdf")) fileKind = "pdf";
      else fileKind = "image";
    }
    return {
      docType: (doc && doc.city) || "📄 其他文件",
      fileKind,
      fileName: fileName || ((doc && doc.name) || "document") + (fileKind === "pdf" ? ".pdf" : fileKind === "image" ? ".png" : ""),
      status: (doc && doc.visit_status) || "已備妥",
      pinned: Number(doc && doc.rating) > 0
    };
  }

  function encodeDocMeta(fileKind, fileName) {
    if (!fileKind) return "link";
    return fileName ? `${fileKind}|${fileName}` : fileKind;
  }

  function docAccentClass(docType) {
    if (!docType) return "dtype-other";
    if (docType.includes("機票")) return "dtype-flight";
    if (docType.includes("飯店")) return "dtype-hotel";
    if (docType.includes("門票")) return "dtype-ticket";
    if (docType.includes("交通")) return "dtype-transit";
    if (docType.includes("保險") || docType.includes("簽證")) return "dtype-insurance";
    return "dtype-other";
  }

  function parseCouponMeta(c) {
    const rawCity = String(c.city || "").trim();
    const rawMeal = String(c.meal || "").trim();
    // Backward compatibility: older coupons stored storeType in `city` and "不限" in `meal`
    const isOldTypeInCity = rawCity && /^[⚡💊🐧🛍️🍽️🚆🏷️]/.test(rawCity);
    let country = "日本";
    let region = "全國連鎖";
    let storeType = "🏷️ 其他";
    if (isOldTypeInCity) {
      storeType = rawCity;
    } else {
      if (rawCity.includes("/")) {
        const parts = rawCity.split("/").map(s => s.trim());
        country = parts[0] || "日本";
        region = parts[1] || "全國連鎖";
      } else if (rawCity) {
        country = rawCity;
      }
      storeType = (rawMeal && rawMeal !== "不限") ? rawMeal : "🏷️ 其他";
    }
    const expiry = (c.visit_status && c.visit_status !== "可用" && c.visit_status !== "想去") ? c.visit_status : "";
    return { country, region, storeType, expiry };
  }

  function encodeCouponCity(country, region) {
    const c = (country || "日本").trim();
    const r = (region || "全國連鎖").trim();
    return `${c} / ${r}`;
  }

  function countryFlag(country) {
    const map = { "日本": "🇯🇵", "韓國": "🇰🇷", "台灣": "🇹🇼", "泰國": "🇹🇭", "歐洲": "🇪🇺", "美國": "🇺🇸", "香港": "🇭🇰", "新加坡": "🇸🇬" };
    return map[country] ? `${map[country]} ${country}` : `🌍 ${country || "其他"}`;
  }

  function couponAccentClass(storeType) {
    if (storeType.includes("電器")) return "type-elec";
    if (storeType.includes("藥妝")) return "type-drug";
    if (storeType.includes("唐吉")) return "type-donki";
    if (storeType.includes("百貨") || storeType.includes("Outlet")) return "type-mall";
    if (storeType.includes("餐飲")) return "type-food";
    if (storeType.includes("交通")) return "type-transit";
    return "";
  }

  function getCouponsForTrip(tripId) {
    const trip = (DB.store.trips || []).find(t => t.id === tripId);
    const tripCountry = (trip && trip.country) ? trip.country.trim() : "";
    return getAllCoupons().filter(p => {
      if (p.trip_id === tripId) return true;
      if (p.trip_id) return false; // belongs exclusively to another trip
      const meta = parseCouponMeta(p);
      return !tripCountry || meta.country === tripCountry;
    });
  }

  function getTripExpenses(tripId) {
    return (DB.store.expenses || []).filter(e => e.trip_id === tripId);
  }

  function expenseToTwd(e, fallbackRate) {
    const amt = Number(e.amount) || 0;
    if (e.currency === "TWD") return amt;
    const r = Number(e.exchange_rate) || Number(fallbackRate) || 0.215;
    return amt * r;
  }

  function isTypingAnywhere() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = (el.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }

  function savePref() {
    pref.activeTripId = activeTripId;
    DB.saveUiPref(pref);
  }

  // ---------- Unified Collapsible State & Touch/Mouse Drag-to-Reorder ----------
  function ensureCollapsedMap() {
    if (!pref.uiCollapsed || typeof pref.uiCollapsed !== "object") pref.uiCollapsed = {};
    return pref.uiCollapsed;
  }
  function isCollapsed(key, defaultCollapsed = false) {
    const map = ensureCollapsedMap();
    return Object.prototype.hasOwnProperty.call(map, key) ? !!map[key] : defaultCollapsed;
  }
  function toggleCollapsed(key, defaultCollapsed = false) {
    const map = ensureCollapsedMap();
    map[key] = !isCollapsed(key, defaultCollapsed);
    savePref();
    return map[key];
  }
  function setAllCollapsed(keys, collapsed) {
    const map = ensureCollapsedMap();
    keys.forEach(k => { map[k] = !!collapsed; });
    savePref();
  }
  function syncToggleAllBtn(btnId, keys, defaultCollapsed, rerenderFn) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    if (!keys.length) {
      btn.style.display = "none";
      btn.onclick = null;
      return;
    }
    btn.style.display = "inline-flex";
    const anyCollapsed = keys.some(k => isCollapsed(k, defaultCollapsed));
    btn.textContent = anyCollapsed ? "全部展開" : "全部收合";
    btn.onclick = () => {
      setAllCollapsed(keys, !anyCollapsed);
      rerenderFn();
    };
  }

  function attachPointerSortable(container, opts) {
    if (!container) return;
    const { itemSelector, handleSelector, onReorder } = opts;
    container.querySelectorAll(handleSelector).forEach(handle => {
      handle.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });
      handle.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        const dragEl = handle.closest(itemSelector);
        if (!dragEl) return;
        const items = Array.from(container.querySelectorAll(itemSelector)).filter(el => el.parentElement === dragEl.parentElement);
        if (items.length < 2) return;
        const fromIdx = items.indexOf(dragEl);
        if (fromIdx < 0) return;

        e.preventDefault();
        e.stopPropagation();

        const startY = e.clientY;
        let targetIdx = fromIdx;
        let moved = false;

        try { handle.setPointerCapture(e.pointerId); } catch (_) {}
        dragEl.classList.add("is-dragging");

        const clearIndicators = () => {
          items.forEach(it => it.classList.remove("drag-over-before", "drag-over-after"));
        };

        const onMove = (ev) => {
          const dy = ev.clientY - startY;
          if (Math.abs(dy) > 5) moved = true;
          dragEl.style.transform = `translateY(${dy}px)`;

          if (ev.clientY < 75) window.scrollBy(0, -10);
          else if (ev.clientY > window.innerHeight - 95) window.scrollBy(0, 10);

          clearIndicators();
          let nextIdx = fromIdx;
          for (let i = 0; i < items.length; i++) {
            if (i === fromIdx) continue;
            const rect = items[i].getBoundingClientRect();
            const mid = rect.top + rect.height / 2;
            if (ev.clientY < mid) {
              nextIdx = i > fromIdx ? i - 1 : i;
              items[i].classList.add("drag-over-before");
              break;
            }
            if (i === items.length - 1 || (i === items.length - 2 && fromIdx === items.length - 1)) {
              nextIdx = items.length - 1;
              items[i].classList.add("drag-over-after");
            }
          }
          targetIdx = Math.max(0, Math.min(items.length - 1, nextIdx));
        };

        const finish = (commit) => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onCancel);
          clearIndicators();
          dragEl.classList.remove("is-dragging");
          dragEl.style.transform = "";
          if (commit && moved && targetIdx !== fromIdx && typeof onReorder === "function") {
            onReorder(fromIdx, targetIdx);
          }
        };

        const onUp = () => finish(true);
        const onCancel = () => finish(false);

        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
      });
    });
  }

  function showDragSwapHint(text) {
    const el = document.getElementById("dragSwapFloat");
    if (!el) return;
    if (!text) {
      el.classList.remove("show");
      return;
    }
    el.textContent = text;
    el.classList.add("show");
  }

  function attachPointerSwap(container, opts) {
    if (!container) return;
    const { itemSelector, handleSelector, getLabel, verticalOnly = true, onSwap } = opts;
    container.querySelectorAll(handleSelector).forEach(handle => {
      handle.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); });
      handle.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        const dragEl = handle.closest(itemSelector);
        if (!dragEl) return;
        const items = Array.from(container.querySelectorAll(itemSelector)).filter(el => el.parentElement === dragEl.parentElement);
        if (items.length < 2) return;
        const fromIdx = items.indexOf(dragEl);
        if (fromIdx < 0) return;

        e.preventDefault();
        e.stopPropagation();

        const startX = e.clientX;
        const startY = e.clientY;
        const fromLabel = typeof getLabel === "function" ? getLabel(dragEl) : "";
        let targetEl = null;
        let targetIdx = -1;
        let moved = false;

        try { handle.setPointerCapture(e.pointerId); } catch (_) {}
        dragEl.classList.add("is-dragging");
        showDragSwapHint(fromLabel ? `⠿ 拖曳「${fromLabel}」到其他項目上互換` : "⠿ 拖曳到其他項目上放開即可互換");

        const clearTargets = () => {
          items.forEach(it => it.classList.remove("drag-swap-target"));
        };

        const findTarget = (cx, cy) => {
          let hit = null;
          let hitIdx = -1;
          for (let i = 0; i < items.length; i++) {
            if (i === fromIdx) continue;
            const r = items[i].getBoundingClientRect();
            const padY = verticalOnly ? 4 : 6;
            const padX = verticalOnly ? 18 : 6;
            if (cx >= r.left - padX && cx <= r.right + padX && cy >= r.top - padY && cy <= r.bottom + padY) {
              hit = items[i];
              hitIdx = i;
              break;
            }
          }
          if (!hit && verticalOnly) {
            // Soft vertical center proximity check within container bounds
            let bestDist = 42;
            for (let i = 0; i < items.length; i++) {
              if (i === fromIdx) continue;
              const r = items[i].getBoundingClientRect();
              const dist = Math.abs(cy - (r.top + r.height / 2));
              if (dist < bestDist && cy >= r.top - 14 && cy <= r.bottom + 14) {
                bestDist = dist;
                hit = items[i];
                hitIdx = i;
              }
            }
          }
          return { hit, hitIdx };
        };

        const onMove = (ev) => {
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;
          if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true;
          dragEl.style.transform = verticalOnly
            ? `translateY(${dy}px) scale(1.01)`
            : `translate(${dx}px, ${dy}px) scale(1.03)`;

          if (ev.clientY < 75) window.scrollBy(0, -10);
          else if (ev.clientY > window.innerHeight - 95) window.scrollBy(0, 10);

          clearTargets();
          const { hit, hitIdx } = findTarget(ev.clientX, ev.clientY);
          targetEl = hit;
          targetIdx = hitIdx;
          if (targetEl) {
            targetEl.classList.add("drag-swap-target");
            const toLabel = typeof getLabel === "function" ? getLabel(targetEl) : "";
            showDragSwapHint(fromLabel && toLabel ? `⇄ 放開互換：${fromLabel} ⇄ ${toLabel}` : "⇄ 放開立即互換位置");
          } else {
            showDragSwapHint(fromLabel ? `⠿ 拖曳「${fromLabel}」到其他項目上互換` : "⠿ 拖曳到其他項目上放開即可互換");
          }
        };

        const finish = (commit) => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onCancel);
          clearTargets();
          dragEl.classList.remove("is-dragging");
          dragEl.style.transform = "";
          showDragSwapHint("");
          if (commit && moved && targetEl && targetIdx >= 0 && targetIdx !== fromIdx && typeof onSwap === "function") {
            onSwap(dragEl, targetEl, fromIdx, targetIdx);
          }
        };

        const onUp = () => finish(true);
        const onCancel = () => finish(false);

        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
      });
    });
  }

  // ---------- Theme (Auto / Dark / Light) ----------
  const darkMQ = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function applyTheme() {
    const mode = pref.theme || "auto";
    const isDark = mode === "dark" || (mode === "auto" && !!(darkMQ && darkMQ.matches));
    document.body.classList.toggle("dark", isDark);
    const btn = document.getElementById("themeBtn");
    btn.textContent = mode === "auto" ? "🌓" : isDark ? "☀️" : "🌙";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isDark ? "#12151C" : "#FAF7F2");
  }
  if (darkMQ && darkMQ.addEventListener) {
    darkMQ.addEventListener("change", () => { if ((pref.theme || "auto") === "auto") applyTheme(); });
  }
  document.getElementById("themeBtn").addEventListener("click", () => {
    const order = ["auto", "dark", "light"];
    pref.theme = order[(order.indexOf(pref.theme || "auto") + 1) % order.length];
    applyTheme();
    savePref();
    showToast(pref.theme === "auto" ? "外觀：自動跟隨系統" : pref.theme === "dark" ? "已切換深色模式 🌙" : "已切換淺色模式 ☀️");
  });

  // ---------- Lightbox (Zoomable) & Fullscreen JP Overlay ----------
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxStage = document.getElementById("lightboxStage");
  const lightboxZoomBtn = document.getElementById("lightboxZoomBtn");
  const lightboxCloseBtn = document.getElementById("lightboxCloseBtn");
  function setLightboxZoom(zoomed) {
    if (!lightboxImg || !lightboxStage) return;
    lightboxImg.classList.toggle("zoomed", !!zoomed);
    lightboxStage.classList.toggle("is-zoomed", !!zoomed);
    if (lightboxZoomBtn) lightboxZoomBtn.textContent = zoomed ? "🔎 還原大小" : "🔍 放大檢視";
  }
  function closeLightbox() {
    setLightboxZoom(false);
    lightbox.classList.remove("open");
  }
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox || e.target === lightboxStage) closeLightbox();
  });
  if (lightboxCloseBtn) lightboxCloseBtn.addEventListener("click", (e) => { e.stopPropagation(); closeLightbox(); });
  if (lightboxZoomBtn) lightboxZoomBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setLightboxZoom(!lightboxImg.classList.contains("zoomed"));
  });
  if (lightboxImg) lightboxImg.addEventListener("click", (e) => {
    e.stopPropagation();
    setLightboxZoom(!lightboxImg.classList.contains("zoomed"));
  });
  function openLightbox(url, cap) {
    setLightboxZoom(false);
    lightboxImg.src = url;
    document.getElementById("lightboxCap").textContent = cap || "";
    lightbox.classList.add("open");
  }

  const jpOverlay = document.getElementById("jpFullOverlay");
  function openJpOverlay(card, hotelUrl) {
    if (!card) return;
    document.getElementById("jpFullCat").textContent = card.cat || "🗣️ 大字卡";
    document.getElementById("jpFullText").textContent = card.jp || "";
    document.getElementById("jpFullSub").textContent = card.sub || "";
    const mapBtn = document.getElementById("jpFullHotelMap");
    if (card.hasHotelMap && hotelUrl) {
      mapBtn.href = hotelUrl;
      mapBtn.style.display = "inline-flex";
    } else {
      mapBtn.style.display = "none";
    }
    jpOverlay.classList.add("open");
  }
  document.getElementById("jpFullCloseBtn").addEventListener("click", () => jpOverlay.classList.remove("open"));
  document.getElementById("jpFullDoneBtn").addEventListener("click", () => jpOverlay.classList.remove("open"));

  // Fullscreen Pure-White High-Contrast Coupon / Barcode Overlay
  const cpOverlay = document.getElementById("couponFullOverlay");
  let activeOverlayCouponCode = "";
  function openCouponOverlay(cp) {
    if (!cp) return;
    const meta = parseCouponMeta(cp);
    document.getElementById("cpFullBadge").textContent = `${countryFlag(meta.country)}・${meta.region}｜${meta.storeType}`;
    document.getElementById("cpFullTitle").textContent = cp.name || "";
    const code = (cp.visit_time || "").trim();
    activeOverlayCouponCode = code;
    document.getElementById("cpFullCodeWrap").style.display = code ? "block" : "none";
    document.getElementById("cpFullCode").textContent = code;
    document.getElementById("cpFullCopyBtn").style.display = code ? "inline-block" : "none";
    const imgEl = document.getElementById("cpFullImg");
    if (cp.photo_url) {
      imgEl.src = cp.photo_url;
      imgEl.style.display = "block";
    } else {
      imgEl.style.display = "none";
    }
    document.getElementById("cpFullNote").textContent = cp.note || "";
    const lk = document.getElementById("cpFullLinkBtn");
    if (cp.url) {
      lk.href = cp.url;
      lk.style.display = "inline-flex";
    } else {
      lk.style.display = "none";
    }
    cpOverlay.classList.add("open");
  }
  document.getElementById("cpFullCloseBtn").addEventListener("click", () => cpOverlay.classList.remove("open"));
  document.getElementById("cpFullDoneBtn").addEventListener("click", () => cpOverlay.classList.remove("open"));
  document.getElementById("cpFullCopyBtn").addEventListener("click", () => {
    if (activeOverlayCouponCode && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(activeOverlayCouponCode).then(() => showToast(`已複製「${activeOverlayCouponCode}」✓`));
    }
  });

  // Fullscreen Pure-White High-Contrast Document / QR / PDF Overlay
  const docOverlay = document.getElementById("docFullOverlay");
  let activeOverlayDocCode = "";
  async function openDocOverlay(doc) {
    if (!doc) return;
    const meta = parseDocMeta(doc);
    document.getElementById("docFullBadge").textContent = meta.docType;
    const dayBadge = document.getElementById("docFullDayBadge");
    if (doc.day_date) {
      dayBadge.textContent = `📅 ${fmtShortDate(doc.day_date)} (週${getDowZh(doc.day_date)})`;
      dayBadge.style.display = "inline-flex";
    } else {
      dayBadge.style.display = "none";
    }
    document.getElementById("docFullTitle").textContent = doc.name || "";

    const code = (doc.visit_time || "").trim();
    activeOverlayDocCode = code;
    document.getElementById("docFullCodeWrap").style.display = code ? "block" : "none";
    document.getElementById("docFullCode").textContent = code;
    document.getElementById("docFullCopyBtn").style.display = code ? "inline-block" : "none";

    const imgEl = document.getElementById("docFullImg");
    const pdfWrap = document.getElementById("docFullPdfWrap");
    const pdfFrame = document.getElementById("docFullPdfFrame");
    const fileWrap = document.getElementById("docFullFileWrap");
    const openBtn = document.getElementById("docFullOpenBtn");
    const dlBtn = document.getElementById("docFullDownloadBtn");

    imgEl.classList.remove("zoomed");
    imgEl.style.display = "none";
    imgEl.src = "";
    pdfWrap.style.display = "none";
    pdfFrame.src = "about:blank";
    fileWrap.style.display = "none";
    openBtn.style.display = "none";
    dlBtn.style.display = "none";

    if (doc.photo_url) {
      const resolved = await DB.resolveFileUrl(doc.photo_url);
      const openable = await DB.getOpenableFileUrl(doc.photo_url);
      if (!resolved && !openable) {
        fileWrap.style.display = "block";
        document.getElementById("docFullFileName").textContent = `${meta.fileName}（本機暫存檔案未在此裝置找到，請於原上傳裝置同步至雲端）`;
      } else {
        if (meta.fileKind === "image") {
          imgEl.src = resolved || openable;
          imgEl.style.display = "block";
        } else if (meta.fileKind === "pdf") {
          pdfFrame.src = openable || resolved;
          pdfWrap.style.display = "block";
        } else {
          document.getElementById("docFullFileName").textContent = meta.fileName;
          fileWrap.style.display = "block";
        }
        if (openable) {
          openBtn.href = openable;
          openBtn.style.display = "inline-flex";
          dlBtn.href = openable;
          dlBtn.setAttribute("download", meta.fileName);
          dlBtn.style.display = "inline-flex";
        }
      }
    }

    document.getElementById("docFullNote").textContent = doc.note || "";
    const lk = document.getElementById("docFullLinkBtn");
    if (doc.url) {
      lk.href = doc.url;
      lk.style.display = "inline-flex";
    } else {
      lk.style.display = "none";
    }
    docOverlay.classList.add("open");
  }
  function closeDocOverlay() {
    docOverlay.classList.remove("open");
    const pdfFrame = document.getElementById("docFullPdfFrame");
    if (pdfFrame) pdfFrame.src = "about:blank";
  }
  document.getElementById("docFullCloseBtn").addEventListener("click", closeDocOverlay);
  document.getElementById("docFullDoneBtn").addEventListener("click", closeDocOverlay);
  document.getElementById("docFullImg").addEventListener("click", (e) => {
    e.currentTarget.classList.toggle("zoomed");
  });
  document.getElementById("docFullCopyBtn").addEventListener("click", () => {
    if (activeOverlayDocCode && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(activeOverlayDocCode).then(() => showToast(`已複製「${activeOverlayDocCode}」✓`));
    }
  });

  // ---------- Auth & Cloud UI ----------
  function updateAuthUi() {
    const authBtn = document.getElementById("authBtn");
    const statusBox = document.getElementById("authStatusBox");
    const outBox = document.getElementById("authLoggedOutBox");
    const inBox = document.getElementById("authLoggedInBox");
    const guestBox = document.getElementById("authGuestBox");
    const hubBadge = document.getElementById("hubModeBadge");

    authBtn.className = "sync-btn";
    if (DB.user) {
      authBtn.classList.add("synced");
      authBtn.textContent = "☁️✓";
      statusBox.textContent = `已登入 Supabase 雲端資料庫（即時同步中 ✓）`;
      document.getElementById("authUserEmail").textContent = `👤 ${DB.user.email || DB.user.id}`;
      outBox.style.display = "none";
      inBox.style.display = "block";
      guestBox.style.display = "none";
      document.getElementById("sbCfgDetails").open = false;
      if (hubBadge) hubBadge.textContent = "☁️ Supabase 雲端即時同步";
    } else if (DB.isGuestMode()) {
      authBtn.classList.add("syncing");
      authBtn.textContent = "🔑 旅伴";
      statusBox.textContent = "🔑 目前為「單趟旅程旅伴共編模式」（僅能檢視與編輯獲授權的此趟旅程）。";
      document.getElementById("authGuestInfo").textContent = `已透過專屬密碼連線旅程（ID: ${DB.guest.tripId.slice(0, 8)}…）`;
      outBox.style.display = "none";
      inBox.style.display = "none";
      guestBox.style.display = "block";
      document.getElementById("sbCfgDetails").open = false;
    } else if (DB.isConfigured()) {
      authBtn.textContent = "☁️ 登入";
      statusBox.textContent = "已設定 Supabase 連線，請於下方登入帳號（或輸入旅伴密碼）以啟用雲端同步。";
      outBox.style.display = "block";
      inBox.style.display = "none";
      guestBox.style.display = "none";
      document.getElementById("sbCfgDetails").open = false;
      if (hubBadge) hubBadge.textContent = "💾 本機模式（未登入）";
    } else {
      authBtn.textContent = "☁️ 設定";
      statusBox.textContent = "尚未設定 Supabase 連線（目前為本機瀏覽器模式，所有功能都可先體驗！）。";
      outBox.style.display = "block";
      inBox.style.display = "none";
      guestBox.style.display = "none";
      document.getElementById("sbCfgDetails").open = true;
      if (hubBadge) hubBadge.textContent = "💾 本機體驗模式";
    }
  }

  const authModal = document.getElementById("authModal");
  document.getElementById("authBtn").addEventListener("click", () => {
    document.getElementById("sbUrlInput").value = DB.cfg.url || "";
    document.getElementById("sbKeyInput").value = DB.cfg.anonKey || "";
    const gmInp = document.getElementById("gmapsKeyInput");
    if (gmInp) gmInp.value = DB.cfg.googleMapsApiKey || "";
    updateAuthUi();
    authModal.classList.add("open");
  });
  document.getElementById("authCloseBtn").addEventListener("click", () => authModal.classList.remove("open"));
  authModal.addEventListener("click", e => { if (e.target === authModal) authModal.classList.remove("open"); });

  document.getElementById("sbSaveCfgBtn").addEventListener("click", async () => {
    const url = document.getElementById("sbUrlInput").value.trim();
    const key = document.getElementById("sbKeyInput").value.trim();
    const gmKey = (document.getElementById("gmapsKeyInput") && document.getElementById("gmapsKeyInput").value.trim()) || "";
    if (!url.startsWith("https://") || !key) { showToast("請輸入正確的 Supabase Project URL 與 Anon Key"); return; }
    DB.connect(url, key, gmKey);
    await DB.initAuth(onAuthChanged);
    updateAuthUi();
    showToast("已儲存 Supabase 連線設定 ✓");
  });

  document.getElementById("saveGmapsKeyBtn").addEventListener("click", async () => {
    const gmKey = (document.getElementById("gmapsKeyInput") && document.getElementById("gmapsKeyInput").value.trim()) || "";
    const syncRes = await DB.saveCloudGoogleMapsKey(gmKey);
    gmapAuthFailed = false;
    resetMapCanvasEngine();
    if (gmKey) {
      showToast(syncRes.synced ? "已儲存 Google Maps Key 並同步至雲端（你與旅伴登入自動套用）✓" : "已儲存 Google Maps API Key，正在切換至 Google 地圖...");
      await initPreferredMapEngine();
      if (pref.tripTab === "places") renderTripMap(true);
    } else {
      showToast("已清除 API Key，切換回免費區域鎖定地圖模式");
      if (pref.tripTab === "places") renderTripMap(true);
    }
  });

  document.getElementById("sbShareCfgBtn").addEventListener("click", () => {
    const url = document.getElementById("sbUrlInput").value.trim() || DB.cfg.url;
    const key = document.getElementById("sbKeyInput").value.trim() || DB.cfg.anonKey;
    const googleMapsApiKey = (document.getElementById("gmapsKeyInput") && document.getElementById("gmapsKeyInput").value.trim()) || DB.cfg.googleMapsApiKey || "";
    if (!url || !key) { showToast("請先填寫 Project URL 與 Anon Key"); return; }
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify({ url, anonKey: key, googleMapsApiKey }))));
    const link = `${window.location.origin}${window.location.pathname}#sb=${encodeURIComponent(b64)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(() => showToast("已複製專案連線設定連結 ✓"));
    } else {
      prompt("複製以下設定連結：", link);
    }
  });

  document.getElementById("authSignInBtn").addEventListener("click", async () => {
    const email = document.getElementById("authEmail").value.trim();
    const pw = document.getElementById("authPassword").value;
    if (!DB.isConfigured()) { showToast("請先填寫上方 Supabase URL 與 Key 並按儲存"); return; }
    if (!email || !pw) { showToast("請輸入 Email 與密碼"); return; }
    try {
      DB.exitGuestMode();
      await DB.signIn(email, pw);
      await refreshFromCloud(false);
      authModal.classList.remove("open");
      showToast("登入成功！已連線雲端資料庫 ✓");
    } catch (err) {
      showToast("登入失敗：" + (err.message || err));
    }
  });

  document.getElementById("authSignUpBtn").addEventListener("click", async () => {
    const email = document.getElementById("authEmail").value.trim();
    const pw = document.getElementById("authPassword").value;
    if (!DB.isConfigured()) { showToast("請先填寫上方 Supabase URL 與 Key 並按儲存"); return; }
    if (!email || pw.length < 6) { showToast("請輸入有效 Email 與至少 6 碼密碼"); return; }
    try {
      const res = await DB.signUp(email, pw);
      if (res && res.session) {
        await refreshFromCloud(false);
        authModal.classList.remove("open");
        showToast("註冊並登入成功 ✓");
      } else {
        showToast("已寄出驗證信！請到信箱點確認連結後回來登入");
      }
    } catch (err) {
      showToast("註冊失敗：" + (err.message || err));
    }
  });

  document.getElementById("authGoogleBtn").addEventListener("click", async () => {
    if (!DB.isConfigured()) { showToast("請先設定 Supabase URL 與 Key"); return; }
    try {
      await DB.signInWithGoogle();
    } catch (err) {
      showToast("Google 登入失敗：" + (err.message || err));
    }
  });

  document.getElementById("guestEnterBtn").addEventListener("click", async () => {
    const tid = document.getElementById("guestTripIdInput").value.trim();
    const pin = document.getElementById("guestPinInput").value.trim();
    if (!DB.isConfigured()) { showToast("請先設定上方 Supabase URL 與 Key"); return; }
    if (!tid || !pin) { showToast("請輸入旅程 ID 與密碼"); return; }
    try {
      DB.enterGuestMode(tid, pin);
      await DB.loadAll();
      DB.subscribeRealtime(scheduleRealtimeReload);
      openTripWorkspace(tid);
      updateAuthUi();
      authModal.classList.remove("open");
      showToast("已進入旅伴共編模式 ✓");
    } catch (err) {
      DB.exitGuestMode();
      showToast(err.message || "密碼或旅程 ID 錯誤");
    }
  });

  document.getElementById("guestPullNowBtn").addEventListener("click", async () => {
    await refreshFromCloud(false);
    authModal.classList.remove("open");
  });

  document.getElementById("guestExitBtn").addEventListener("click", async () => {
    DB.exitGuestMode();
    activeTripId = null;
    await DB.loadAll();
    updateAuthUi();
    renderScreen();
    authModal.classList.remove("open");
    showToast("已退出旅伴模式");
  });

  document.getElementById("cloudPullNowBtn").addEventListener("click", async () => {
    const ok = await refreshFromCloud(false);
    if (ok) authModal.classList.remove("open");
  });

  document.getElementById("uploadLocalToCloudBtn").addEventListener("click", async () => {
    if (!confirm("確定要把目前本機的所有旅程、記帳與口袋名單同步上傳到你的 Supabase 雲端嗎？")) return;
    try {
      showToast("正在上傳本機資料至 Supabase...");
      await DB.uploadLocalToCloud();
      renderScreen();
      authModal.classList.remove("open");
      showToast("本機旅程已全部同步至雲端 ✓");
    } catch (err) {
      showToast("上傳失敗：" + (err.message || err));
    }
  });

  document.getElementById("authSignOutBtn").addEventListener("click", async () => {
    await DB.signOut();
    updateAuthUi();
    renderScreen();
    authModal.classList.remove("open");
    showToast("已登出雲端帳號");
  });

  async function onAuthChanged(user) {
    updateAuthUi();
    if (user) {
      await refreshFromCloud(true);
    } else {
      renderScreen();
    }
  }

  function scheduleRealtimeReload() {
    clearTimeout(realtimeRefreshTimer);
    realtimeRefreshTimer = setTimeout(async () => {
      if (isTypingAnywhere()) return;
      try {
        await DB.loadAll();
        renderScreen();
      } catch (e) {}
    }, 600);
  }

  async function refreshFromCloud(silent) {
    try {
      await DB.loadAll();
      DB.subscribeRealtime(scheduleRealtimeReload);
      if (DB.isGuestMode() && DB.store.trips.length) {
        activeTripId = DB.store.trips[0].id;
      }
      updateAuthUi();
      renderScreen();
      if (DB.cfg.googleMapsApiKey && !window.google) {
        initPreferredMapEngine().then(() => { if (activeTripId && pref.tripTab === "places") renderTripMap(true); });
      }
      if (!silent) showToast("已同步雲端最新資料 ✓");
      return true;
    } catch (err) {
      const msg = (err && (err.message || err.details || err.hint)) ? `${err.message || ""}${err.details ? " / " + err.details : ""}` : String(err);
      const box = document.getElementById("authStatusBox");
      if (box) box.textContent = `❌ 雲端載入失敗：${msg}`;
      console.error("[TravelHub Cloud Error]", err);
      if (!silent) showToast("雲端載入失敗：" + msg);
      return false;
    }
  }

  // ---------- Mode Switching (Hub <-> Trip Workspace) ----------
  function renderScreen() {
    updateAuthUi();
    const isGuest = DB.isGuestMode();
    if (isGuest && DB.store.trips.length) {
      activeTripId = DB.store.trips[0].id;
    }

    const trip = getActiveTrip();
    const hubShell = document.getElementById("hubShell");
    const tripShell = document.getElementById("tripShell");
    const backBtn = document.getElementById("backToHubBtn");
    const topHotelBtn = document.getElementById("topHotelBtn");

    if (trip) {
      hubShell.style.display = "none";
      tripShell.style.display = "block";
      backBtn.style.display = isGuest ? "none" : "inline-block";
      document.getElementById("brandIcon").textContent = trip.icon || "✈️";
      document.getElementById("brandTitle").textContent = trip.title;
      document.getElementById("brandSub").textContent = trip.subtitle || `${fmtShortDate(trip.start_date)}–${fmtShortDate(trip.end_date)}`;
      if (trip.hotel_url) {
        topHotelBtn.href = trip.hotel_url;
        topHotelBtn.style.display = "inline-flex";
      } else {
        topHotelBtn.style.display = "none";
      }
      renderActiveTripAll();
    } else {
      activeTripId = null;
      hubShell.style.display = "block";
      tripShell.style.display = "none";
      backBtn.style.display = "none";
      topHotelBtn.style.display = "none";
      document.getElementById("brandIcon").textContent = "🧭";
      document.getElementById("brandTitle").textContent = "我的旅遊資料庫";
      document.getElementById("brandSub").textContent = "多旅程雲端手冊";
      switchHubTab(pref.hubTab || "trips");
      renderHubTrips();
      renderHubPlaces();
      renderHubCoupons();
      renderHubPrices();
      renderHubTools();
      renderHubAnalytics();
    }
  }

  function openTripWorkspace(tripId) {
    activeTripId = tripId;
    editingDayPanel = false;
    editingBookingId = null;
    editingPlaceId = null;
    editingDocId = null;
    editingExpId = null;
    editingStopKey = null;
    editingLinkKey = null;
    tpFilter = "全部";
    tpCatFilter = "全部";
    tpSubCatFilter = "全部";
    expFilter = "全部";
    bkFilter = "全部";
    docCatFilter = "全部";
    docSearchQuery = "";
    const docSearchEl = document.getElementById("docSearch");
    if (docSearchEl) docSearchEl.value = "";
    tripMapLayerFilter = "全部";
    stopMapPickMode();
    applyAutoDaySelection(tripId);
    ["tpDay", "nbDay", "expDay", "docDay"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.dataset.syncTripId = "";
    });
    const trip = getActiveTrip();
    formCustomSplit = (trip && Array.isArray(trip.travelers) && trip.travelers.length) ? trip.travelers.slice() : ["我", "旅伴"];
    savePref();
    renderScreen();
    syncDayFormDefaults({ resetAll: true });
    switchTripTab(pref.tripTab || "itinerary");
    if (weatherLoadedForTrip !== tripId) loadTripWeather(false);
  }

  document.getElementById("backToHubBtn").addEventListener("click", () => {
    if (DB.isGuestMode()) return;
    activeTripId = null;
    savePref();
    renderScreen();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // Hub Tabs
  function switchHubTab(tab) {
    pref.hubTab = tab;
    savePref();
    document.querySelectorAll("[data-hub-tab]").forEach(b => b.classList.toggle("active", b.dataset.hubTab === tab));
    document.querySelectorAll("#hubShell .view").forEach(v => v.classList.toggle("active", v.id === "hub-" + tab));
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (tab === "places") renderHubPlaces();
    if (tab === "coupons") { renderHubCoupons(); renderHubPrices(); renderHubTools(); }
    if (tab === "analytics") renderHubAnalytics();
  }
  document.querySelectorAll("[data-hub-tab]").forEach(b => b.addEventListener("click", () => switchHubTab(b.dataset.hubTab)));
  document.querySelectorAll("[data-stat-jump]").forEach(b => b.addEventListener("click", () => switchHubTab(b.dataset.statJump)));

  // Trip Tabs & More Sub-tabs
  function switchMoreSub(sub) {
    pref.moreSubTab = sub;
    savePref();
    document.querySelectorAll(".sub-nav-btn").forEach(b => b.classList.toggle("active", b.dataset.sub === sub));
    document.querySelectorAll(".sub-view").forEach(v => v.classList.toggle("active", v.id === "sub-" + sub));
    if (sub === "docs") renderDocs();
    if (sub === "coupons") renderCoupons();
    if (sub === "weather" && weatherLoadedForTrip !== activeTripId) loadTripWeather(false);
    if (sub === "settings") fillTripSettingsForm();
  }
  function switchTripTab(tab, sub) {
    pref.tripTab = tab;
    savePref();
    document.querySelectorAll("[data-trip-tab]").forEach(b => b.classList.toggle("active", b.dataset.tripTab === tab));
    document.querySelectorAll("#tripShell .view").forEach(v => v.classList.toggle("active", v.id === "trip-" + tab));
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (tab === "itinerary") {
      renderDayStrip();
      renderDayContent();
    }
    if (tab === "bookings") renderBookings();
    if (tab === "places") {
      renderTripPlaces();
      setTimeout(() => { renderTripMap(); }, 60);
    }
    if (tab === "expenses") renderTripExpenses();
    if (tab === "more") switchMoreSub(sub || pref.moreSubTab || "docs");
  }
  document.querySelectorAll("[data-trip-tab]").forEach(b => b.addEventListener("click", () => switchTripTab(b.dataset.tripTab)));
  document.querySelectorAll(".sub-nav-btn").forEach(b => b.addEventListener("click", () => switchMoreSub(b.dataset.sub)));

  // ========================================================================
  // HUB VIEW 1: TRIPS LIBRARY + CREATE NEW TRIP + IMPORT HIROSHIMA
  // ========================================================================
  document.querySelectorAll("#hubTripFilterBar .filter-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      hubTripFilter = btn.dataset.hf;
      document.querySelectorAll("#hubTripFilterBar .filter-pill").forEach(b => b.classList.toggle("active", b === btn));
      renderHubTrips();
    });
  });

  function renderHubTrips() {
    const trips = DB.store.trips || [];
    const places = (DB.store.places || []).filter(isNormalPlace);
    const expenses = DB.store.expenses || [];
    const rateByTrip = {};
    trips.forEach(t => { rateByTrip[t.id] = Number(t.exchange_rate) || 0.215; });
    const grandTwd = expenses.reduce((s, e) => s + expenseToTwd(e, rateByTrip[e.trip_id]), 0);

    document.getElementById("statTrips").textContent = trips.length;
    document.getElementById("statPlaces").textContent = places.length;
    const cpCnt = getAllCoupons().length;
    const prCnt = getAllPriceItems().length;
    const tlCnt = getAllToolsItems().length;
    const parts = [];
    if (cpCnt || (!prCnt && !tlCnt)) parts.push(`${cpCnt}券`);
    if (prCnt) parts.push(`${prCnt}比價`);
    if (tlCnt) parts.push(`${tlCnt}實用`);
    document.getElementById("statCoupons").textContent = parts.join(" · ");
    document.getElementById("statSpend").textContent = `NT$ ${fmtNum(grandTwd)}`;

    const filtered = hubTripFilter === "all" ? trips : trips.filter(t => (t.status || "planned") === hubTripFilter);
    const box = document.getElementById("tripCardsList");
    if (!filtered.length) {
      box.innerHTML = `<div class="card small-muted" style="text-align:center;padding:24px;">目前沒有符合條件的旅程，點上方「➕ 建立新旅程」或「⛩️ 匯入 2026 廣島」開始收藏吧！</div>`;
      return;
    }

    const statusBadge = { planned: ["規劃中", "badge-navy"], ongoing: ["進行中 ✨", "badge-teal"], completed: ["已結束", "badge-amber"] };

    box.innerHTML = filtered.map(t => {
      const tExps = getTripExpenses(t.id);
      const tSpend = tExps.reduce((s, e) => s + expenseToTwd(e, t.exchange_rate), 0);
      const tDays = getTripDays(t.id).length;
      const tPlaces = getTripPlaces(t.id).length;
      const tDocs = getTripDocs(t.id).length;
      const [stText, stCls] = statusBadge[t.status || "planned"] || statusBadge.planned;
      const pct = t.budget_twd > 0 ? Math.min(100, Math.round((tSpend / t.budget_twd) * 100)) : 0;
      const hasPin = !!(t.share_pin && t.share_pin.trim());
      return `
        <div class="trip-card">
          <div class="trip-cover" data-open-trip="${t.id}">
            ${t.cover_url ? `<img src="${escapeHtml(t.cover_url)}" alt="${escapeHtml(t.title)}" loading="lazy" referrerpolicy="no-referrer" />` : ""}
            <div class="trip-cover-overlay">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span class="badge badge-glass">${escapeHtml(t.country || "旅行")}・${tDays} 天</span>
                <div style="display:flex;gap:5px;">
                  ${hasPin ? `<span class="badge badge-glass">🔑 已設旅伴密碼</span>` : ""}
                  <span class="badge ${stCls}">${stText}</span>
                </div>
              </div>
              <div>
                <div class="trip-card-title">${escapeHtml(t.icon || "✈️")} ${escapeHtml(t.title)}</div>
                <div style="font-size:12px;opacity:0.9;">${escapeHtml(t.start_date)} ～ ${escapeHtml(t.end_date)}</div>
              </div>
            </div>
          </div>
          <div class="trip-card-body">
            <div class="trip-card-meta">
              <span>💰 花費 NT$ ${fmtNum(tSpend)}${t.budget_twd ? ` / ${fmtNum(t.budget_twd)} (${pct}%)` : ""}</span>
              <span>🍽️ ${tPlaces} 處地點</span>
              ${tDocs ? `<span>📁 ${tDocs} 份憑證</span>` : ""}
              <span>👥 ${(t.travelers || []).length || 1} 人</span>
            </div>
            <div class="exp-actions" style="margin-top:10px;">
              <button type="button" class="primary-btn" style="margin-top:0;flex:2;padding:8px 10px;font-size:13px;" data-open-trip="${t.id}">進入旅程手冊 →</button>
              <button type="button" class="ghost-btn" style="flex:0.8;padding:8px 6px;" data-edit-trip-settings="${t.id}">⚙️ 設定</button>
              <button type="button" class="ghost-btn" style="flex:0.5;padding:8px 6px;color:var(--accent);" data-del-trip="${t.id}" title="刪除旅程">🗑️</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    box.querySelectorAll("[data-open-trip]").forEach(el => {
      el.addEventListener("click", () => openTripWorkspace(el.dataset.openTrip));
    });
    box.querySelectorAll("[data-edit-trip-settings]").forEach(el => {
      el.addEventListener("click", () => {
        openTripWorkspace(el.dataset.editTripSettings);
        switchTripTab("more", "settings");
      });
    });
    box.querySelectorAll("[data-del-trip]").forEach(el => {
      el.addEventListener("click", async () => {
        const t = (DB.store.trips || []).find(x => x.id === el.dataset.delTrip);
        if (!t || !confirm(`確定要刪除「${t.title}」整趟旅程嗎？（口袋名單會保留在跨旅程庫中）`)) return;
        try {
          await DB.deleteTrip(t.id);
          renderScreen();
          showToast("已刪除旅程");
        } catch (err) { showToast("刪除失敗：" + err.message); }
      });
    });
  }

  // Create New Trip Modal
  const createTripModal = document.getElementById("createTripModal");
  document.getElementById("openCreateTripBtn").addEventListener("click", () => {
    const today = getJstParts().iso;
    if (!document.getElementById("ctStart").value) document.getElementById("ctStart").value = today;
    if (!document.getElementById("ctEnd").value) {
      const d = new Date(`${today}T12:00:00`);
      d.setDate(d.getDate() + 4);
      document.getElementById("ctEnd").value = d.toISOString().slice(0, 10);
    }
    createTripModal.classList.add("open");
  });
  document.getElementById("closeCreateTripBtn").addEventListener("click", () => createTripModal.classList.remove("open"));
  createTripModal.addEventListener("click", e => { if (e.target === createTripModal) createTripModal.classList.remove("open"); });

  document.getElementById("confirmCreateTripBtn").addEventListener("click", async () => {
    const title = document.getElementById("ctTitle").value.trim();
    const start = document.getElementById("ctStart").value;
    const end = document.getElementById("ctEnd").value;
    if (!title || !start || !end || end < start) {
      showToast("請輸入旅程名稱與正確的起訖日期");
      return;
    }
    const tripId = DB.makeUuid();
    const startD = new Date(`${start}T12:00:00`);
    const endD = new Date(`${end}T12:00:00`);
    const diffDays = Math.min(30, Math.round((endD - startD) / 86400000) + 1);
    const travelers = document.getElementById("ctTravelers").value.split(/[,，]/).map(s => s.trim()).filter(Boolean);
    const country = document.getElementById("ctCountry").value.trim() || "日本";

    const trip = {
      id: tripId,
      owner_id: DB.user ? DB.user.id : "local",
      shared_emails: [],
      share_pin: "",
      title,
      subtitle: `${fmtShortDate(start)}–${fmtShortDate(end)} ・ ${diffDays} 天 ${Math.max(0, diffDays - 1)} 夜`,
      country,
      icon: document.getElementById("ctIcon").value.trim() || "✈️",
      cover_url: "",
      start_date: start,
      end_date: end,
      currency: (document.getElementById("ctCurrency").value.trim() || "JPY").toUpperCase(),
      exchange_rate: parseFloat(document.getElementById("ctRate").value) || 0.215,
      budget_twd: Math.round(Number(document.getElementById("ctBudget").value) || 60000),
      hotel_name: "",
      hotel_url: document.getElementById("ctHotelUrl").value.trim(),
      travelers: travelers.length ? travelers : ["我"],
      tags: [country],
      status: "planned",
      checklists: DEF.genericChecklists(),
      jp_cards: DEF.genericJpCards()
    };

    const days = [];
    for (let i = 0; i < diffDays; i++) {
      const cur = new Date(startD.getTime() + i * 86400000);
      const iso = cur.toISOString().slice(0, 10);
      days.push({
        id: DB.makeUuid(),
        trip_id: tripId,
        day_date: iso,
        day_index: i + 1,
        pass_tag: `Day ${i + 1}`,
        is_pass: false,
        stay: country,
        loc_name: country,
        loc_lat: null,
        loc_lon: null,
        theme: i === 0 ? `出發抵達 ${country}` : i === diffDays - 1 ? "返程回家" : `Day ${i + 1} 自由探索`,
        tip: "",
        flight: null,
        photos: [],
        slots: { morningTransit: "", morningPlan: "點擊上方「✏️ 編輯當日行程」開始規劃這一天！", lunch: "", afternoonTransit: "", afternoonPlan: "", dinner: "", eveningTransit: "", eveningPlan: "" },
        done_slots: {},
        custom_stops: [],
        maps: [],
        links: [],
        custom_links: [],
        note: ""
      });
    }

    try {
      await DB.createTripBundle(trip, days, [], [], []);
      createTripModal.classList.remove("open");
      document.getElementById("ctTitle").value = "";
      openTripWorkspace(tripId);
      showToast(`已建立「${title}」（共 ${diffDays} 天）✓`);
    } catch (err) {
      showToast("建立失敗：" + err.message);
    }
  });

  // Unified Import Trip Modal Controls
  const importTripModal = document.getElementById("importTripModal");
  document.getElementById("openImportModalBtn").addEventListener("click", () => {
    updateLegacyMigrateHint();
    importTripModal.classList.add("open");
  });
  document.getElementById("closeImportModalBtn").addEventListener("click", () => importTripModal.classList.remove("open"));
  importTripModal.addEventListener("click", e => { if (e.target === importTripModal) importTripModal.classList.remove("open"); });
  document.getElementById("importJsonModalBtn").addEventListener("click", () => {
    importTripModal.classList.remove("open");
    document.getElementById("anImportJsonFile").click();
  });

  document.getElementById("importHiroshimaBtn").addEventListener("click", async () => {
    const exists = (DB.store.trips || []).some(t => t.title.includes("2026 廣島"));
    if (exists && !confirm("資料庫裡已經有「2026 廣島冬旅」，要再匯入一份全新範本嗎？")) return;
    try {
      const seed = window.buildHiroshimaSeed(DB.makeUuid, DB.user ? DB.user.id : "local");
      await DB.createTripBundle(seed.trip, seed.days, seed.bookings, seed.places, seed.expenses);
      importTripModal.classList.remove("open");
      openTripWorkspace(seed.trip.id);
      showToast("已匯入「2026 廣島冬旅」完整 8 天範本 ✓");
    } catch (err) {
      showToast("匯入失敗：" + err.message);
    }
  });

  // ---- Legacy v1/v2/v3 Hiroshima Data Migrator (from localStorage or old Apps Script!) ----
  const LEGACY_JR_ORDER = ["jr1", "jr2", "jr3", "jr4", "jr7", "jr8", "jr5", "jr6"];
  const LEGACY_LJ_ORDER = ["lj1", "lj2", "lj3", "lj6", "lj7", "lj4", "lj5", "lj8", "lj9"];
  const SHORT_TO_ISO = {
    "12/19": "2026-12-19", "12/20": "2026-12-20", "12/21": "2026-12-21", "12/22": "2026-12-22",
    "12/23": "2026-12-23", "12/24": "2026-12-24", "12/25": "2026-12-25", "12/26": "2026-12-26"
  };

  function readLegacyLocalData() {
    try {
      const raw = localStorage.getItem("hiroshima_2026_v2") || localStorage.getItem("hiroshima_2026_v1");
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }

  function readLegacyGasCfg() {
    try {
      const raw = localStorage.getItem("hiroshima_2026_sync_cfg");
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }

  function updateLegacyMigrateHint() {
    const infoEl = document.getElementById("legacyDetectInfo");
    const localBtn = document.getElementById("migrateLegacyLocalBtn");
    if (!infoEl || !localBtn) return;
    const old = readLegacyLocalData();
    const oldGas = readLegacyGasCfg();
    if (oldGas && oldGas.url && !document.getElementById("legacyGasUrl").value) {
      document.getElementById("legacyGasUrl").value = oldGas.url;
      document.getElementById("legacyGasPin").value = oldGas.pin || "";
    }
    if (old) {
      const expCnt = Array.isArray(old.expenses) ? old.expenses.length : 0;
      const jrCnt = old.jr ? Object.values(old.jr).filter(x => x && (x.status !== "未預訂" || x.seat || x.window || x.type)).length : 0;
      const restCnt = Array.isArray(old.restaurants) ? old.restaurants.length : 0;
      infoEl.textContent = `✅ 偵測到此瀏覽器保有舊版紀錄：${jrCnt} 段 JR 車次紀錄、${expCnt} 筆記帳、${restCnt} 間餐廳！點下方按鈕即可完整搬進 Supabase！`;
      localBtn.style.display = "inline-block";
    } else {
      infoEl.textContent = "此瀏覽器未偵測到本機舊版快取；如果你之前有連過 Google 試算表，請點「☁️ 從舊試算表搬家」一次抓回所有車次與記帳！";
      localBtn.style.display = "none";
    }
  }

  async function importLegacyPayloadToSupabase(legacy) {
    if (!legacy || typeof legacy !== "object") {
      showToast("找不到可匯入的舊版資料");
      return;
    }
    const ownerId = DB.user ? DB.user.id : "local";
    const seed = window.buildHiroshimaSeed(DB.makeUuid, ownerId);
    const rate = Number(legacy.rate) || 0.215;

    // 1. Trip-level settings
    seed.trip.exchange_rate = rate;
    if (typeof legacy.budgetTwd === "number" && legacy.budgetTwd >= 0) seed.trip.budget_twd = legacy.budgetTwd;
    if (Array.isArray(legacy.travelers) && legacy.travelers.length) seed.trip.travelers = legacy.travelers;
    if (Array.isArray(legacy.checklists) && legacy.checklists.length) seed.trip.checklists = legacy.checklists;
    else if (Array.isArray(legacy.pre) || Array.isArray(legacy.pack)) {
      seed.trip.checklists = [
        { id: "cl_pre", icon: "🎟️", title: "行前預訂與準備", items: legacy.pre || seed.trip.checklists[0].items },
        { id: "cl_pack", icon: "🧳", title: "冬季打包清單", items: legacy.pack || seed.trip.checklists[1].items }
      ];
    }
    if (Array.isArray(legacy.jpCards) && legacy.jpCards.length) seed.trip.jp_cards = legacy.jpCards;

    // 2. Days: notes, links, done_slots, custom_stops
    seed.days.forEach(d => {
      if (legacy.dayNotes && legacy.dayNotes[d.day_date]) d.note = String(legacy.dayNotes[d.day_date]);
      if (legacy.dayLinks && Array.isArray(legacy.dayLinks[d.day_date])) d.custom_links = legacy.dayLinks[d.day_date];
      if (legacy.dayDone && legacy.dayDone[d.day_date]) d.done_slots = legacy.dayDone[d.day_date];
      if (legacy.dayStops && Array.isArray(legacy.dayStops[d.day_date])) d.custom_stops = legacy.dayStops[d.day_date];
    });

    // 3. Bookings: merge old jr1..jr8 (first 8) and lj1..lj9 (next 9)
    const shinkansenBks = seed.bookings.filter(b => b.kind === "shinkansen");
    LEGACY_JR_ORDER.forEach((oldId, idx) => {
      const rec = legacy.jr && legacy.jr[oldId];
      const target = shinkansenBks[idx];
      if (!rec || !target) return;
      if (rec.status) target.status = rec.status;
      if (rec.seat) target.seat_or_code = rec.seat;
      if (rec.type && rec.type.trim()) target.carrier = rec.type.trim();
      if (rec.window && rec.window.trim()) target.time_window = rec.window.trim();
      if (rec.duration && rec.duration.trim()) target.duration = rec.duration.trim();
    });

    const localBks = seed.bookings.filter(b => b.kind === "local");
    LEGACY_LJ_ORDER.forEach((oldId, idx) => {
      const rec = legacy.localJr && legacy.localJr[oldId];
      const target = localBks[idx];
      if (!rec || !target) return;
      if (rec.line && rec.line.trim()) target.carrier = rec.line.trim();
      if (rec.window && rec.window.trim()) target.time_window = rec.window.trim();
      if (rec.duration && rec.duration.trim()) target.duration = rec.duration.trim();
      if (rec.note && rec.note.trim()) target.note = rec.note.trim();
    });

    // 4. Restaurants -> places
    if (Array.isArray(legacy.restaurants) && legacy.restaurants.length) {
      seed.places = legacy.restaurants.map(r => ({
        id: DB.makeUuid(),
        owner_id: ownerId,
        trip_id: seed.trip.id,
        day_date: SHORT_TO_ISO[r.day] || null,
        city: "廣島",
        category: "餐飲",
        meal: r.meal || "午餐",
        name: r.name || "未命名餐廳",
        visit_status: r.status || "現場排隊",
        rating: 0,
        visit_time: r.time || "",
        url: r.url || "",
        photo_url: "",
        note: r.note || ""
      }));
    }

    // 5. Expenses -> expenses
    const defPayer = (seed.trip.travelers && seed.trip.travelers[0]) || "我";
    seed.expenses = (Array.isArray(legacy.expenses) ? legacy.expenses : []).map(e => ({
      id: DB.makeUuid(),
      trip_id: seed.trip.id,
      day_label: e.day || "12/19",
      category: e.cat || "其他",
      title: e.title || "花費",
      amount: Number(e.amount) || 0,
      currency: e.currency || "JPY",
      exchange_rate: rate,
      pay_method: e.pay || "💳 信用卡",
      payer: e.payer || defPayer,
      split_with: Array.isArray(e.splitWith) && e.splitWith.length ? e.splitWith : [e.payer || defPayer],
      receipt_url: ""
    }));

    try {
      showToast("正在搬移舊版車次與記帳資料到雲端...");
      await DB.createTripBundle(seed.trip, seed.days, seed.bookings, seed.places, seed.expenses);
      importTripModal.classList.remove("open");
      openTripWorkspace(seed.trip.id);
      showToast(`搬家完成！已匯入 ${seed.expenses.length} 筆記帳與全部 JR 車次 ✓`);
    } catch (err) {
      showToast("搬家失敗：" + (err.message || err));
    }
  }

  document.getElementById("migrateLegacyLocalBtn").addEventListener("click", async () => {
    const old = readLegacyLocalData();
    if (!old) { showToast("此瀏覽器找不到本機舊版資料，請改用「從舊試算表搬家」"); return; }
    await importLegacyPayloadToSupabase(old);
  });

  document.getElementById("migrateLegacyGasBtn").addEventListener("click", async () => {
    const url = document.getElementById("legacyGasUrl").value.trim();
    const pin = document.getElementById("legacyGasPin").value.trim();
    if (!url.startsWith("https://") || !pin) { showToast("請貼上舊版 Apps Script 網址與密碼"); return; }
    try {
      showToast("正在從舊 Google 試算表讀取資料...");
      const sep = url.includes("?") ? "&" : "?";
      const res = await fetch(`${url}${sep}pin=${encodeURIComponent(pin)}&_t=${Date.now()}`);
      const json = await res.json();
      if (!json.ok || !json.data) throw new Error(json.error || "讀取失敗");
      await importLegacyPayloadToSupabase(json.data);
    } catch (err) {
      showToast("讀取舊試算表失敗：" + (err.message || err));
    }
  });

  // ========================================================================
  // HUB VIEW 2: CROSS-TRIP PLACES LIBRARY (Search + Filter + Inline Edit + Photo)
  // ========================================================================
  document.getElementById("hubPlaceSearch").addEventListener("input", (e) => {
    hubPlaceQuery = e.target.value.trim().toLowerCase();
    renderHubPlaces();
  });
  document.getElementById("hubPlaceSort").addEventListener("change", (e) => {
    hubPlaceSort = e.target.value || "time";
    pref.hubPlaceSort = hubPlaceSort;
    savePref();
    renderHubPlaces();
  });

  function renderHubPlaces() {
    const places = (DB.store.places || []).filter(isNormalPlace);
    const trips = DB.store.trips || [];
    const tripNameById = {};
    const tripStartById = {};
    trips.forEach(t => { tripNameById[t.id] = `${t.icon || "✈️"} ${t.title}`; tripStartById[t.id] = t.start_date || ""; });

    const sortSel = document.getElementById("hubPlaceSort");
    if (sortSel && sortSel.value !== hubPlaceSort) sortSel.value = hubPlaceSort;

    // Populate trip select in add form
    const hpTripSel = document.getElementById("hpTrip");
    const prevVal = hpTripSel.value;
    hpTripSel.innerHTML = `<option value="">📌 先放全站口袋庫（不綁定旅程）</option>` +
      trips.map(t => `<option value="${t.id}">${escapeHtml((t.icon || "✈️") + " " + t.title)}</option>`).join("");
    if (prevVal) hpTripSel.value = prevVal;

    // Cities filter bar
    const cities = ["全部", ...Array.from(new Set(places.map(p => (p.city || "").trim()).filter(Boolean)))];
    const cityBar = document.getElementById("hubPlaceCityBar");
    cityBar.innerHTML = cities.map(c => `<button type="button" class="filter-pill ${hubPlaceCity === c ? "active" : ""}" data-hpc="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join("");
    cityBar.querySelectorAll("[data-hpc]").forEach(b => b.addEventListener("click", () => { hubPlaceCity = b.dataset.hpc; renderHubPlaces(); }));

    // Main Category & Dynamic Subcategory filter bars
    const hubCatBar = document.getElementById("hubPlaceCatBar");
    const hubSubBar = document.getElementById("hubPlaceSubCatBar");
    if (hubCatBar) {
      const catOpts = ["全部", ...Object.keys(PLACE_CAT_ICONS)];
      hubCatBar.innerHTML = catOpts.map(c => `<button type="button" class="filter-pill ${hubPlaceCat === c ? "active" : ""}" data-hpcat="${escapeHtml(c)}">${c === "全部" ? "全部分類" : `${PLACE_CAT_ICONS[c] || "📍"} ${c}`}</button>`).join("");
      hubCatBar.querySelectorAll("[data-hpcat]").forEach(b => b.addEventListener("click", () => {
        hubPlaceCat = b.dataset.hpcat;
        hubPlaceSubCat = "全部";
        renderHubPlaces();
      }));
    }
    if (hubSubBar) {
      if (hubPlaceCat === "全部") {
        hubSubBar.style.display = "none";
        hubSubBar.innerHTML = "";
      } else {
        const catPlaces = places.filter(p => p.category === hubPlaceCat);
        const usedSubs = Array.from(new Set(catPlaces.map(p => (p.meal || "").trim()).filter(v => v && v !== "不限")));
        const presetSubs = (PLACE_SUBCATS[hubPlaceCat] || []).map(o => o.value).filter(v => v !== "不限");
        const subOpts = ["全部", ...Array.from(new Set([...usedSubs, ...presetSubs]))];
        if (!subOpts.includes(hubPlaceSubCat)) hubPlaceSubCat = "全部";
        hubSubBar.style.display = "flex";
        hubSubBar.innerHTML = subOpts.map(s => `<button type="button" class="filter-pill ${hubPlaceSubCat === s ? "active" : ""}" data-hpsub="${escapeHtml(s)}">${s === "全部" ? "全部子分類" : escapeHtml(subcatDisplayLabel(hubPlaceCat, s))}</button>`).join("");
        hubSubBar.querySelectorAll("[data-hpsub]").forEach(b => b.addEventListener("click", () => {
          hubPlaceSubCat = b.dataset.hpsub;
          renderHubPlaces();
        }));
      }
    }

    // Status filter bar
    const stBar = document.getElementById("hubPlaceStatusBar");
    stBar.innerHTML = ["全部", ...PLACE_STATUSES].map(s => `<button type="button" class="filter-pill ${hubPlaceStatus === s ? "active" : ""}" data-hps="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join("");
    stBar.querySelectorAll("[data-hps]").forEach(b => b.addEventListener("click", () => { hubPlaceStatus = b.dataset.hps; renderHubPlaces(); }));

    const filtered = sortPlacesList(places.filter(p => {
      if (hubPlaceCity !== "全部" && (p.city || "").trim() !== hubPlaceCity) return false;
      if (hubPlaceCat !== "全部" && p.category !== hubPlaceCat) return false;
      if (hubPlaceCat !== "全部" && hubPlaceSubCat !== "全部" && (p.meal || "").trim() !== hubPlaceSubCat) return false;
      if (hubPlaceStatus !== "全部" && p.visit_status !== hubPlaceStatus) return false;
      if (hubPlaceQuery) {
        const hay = `${p.name} ${p.city} ${p.note} ${p.category} ${p.meal || ""} ${tripNameById[p.trip_id] || ""}`.toLowerCase();
        if (!hay.includes(hubPlaceQuery)) return false;
      }
      return true;
    }), hubPlaceSort, tripStartById);

    document.getElementById("hubPlacesCount").textContent = `${filtered.length} / ${places.length} 筆`;
    syncToggleAllBtn("hubPlacesToggleAllBtn", filtered.map(p => `pl::${p.id}`), true, renderHubPlaces);
    const listEl = document.getElementById("hubPlacesList");
    if (!filtered.length) {
      listEl.innerHTML = `<div class="card small-muted" style="text-align:center;padding:20px;">找不到符合條件的地點，試著清除篩選或新增口袋名單！</div>`;
      return;
    }

    listEl.innerHTML = filtered.map(p => renderPlaceCardHtml(p, true, editingHubPlaceId === p.id, tripNameById)).join("");
    bindPlaceCardEvents(listEl, true);
  }

  const hpCatEl = document.getElementById("hpCat");
  const hpSubEl = document.getElementById("hpSubCat");
  const hpSubWrap = document.getElementById("hpSubCustomWrap");
  const hpSubCustom = document.getElementById("hpSubCustom");
  if (hpCatEl && hpSubEl) {
    fillSubcatSelect(hpCatEl.value, hpSubEl, "", hpSubWrap, hpSubCustom);
    hpCatEl.addEventListener("change", () => fillSubcatSelect(hpCatEl.value, hpSubEl, "", hpSubWrap, hpSubCustom));
    hpSubEl.addEventListener("change", () => {
      if (hpSubWrap) hpSubWrap.style.display = hpSubEl.value === "__custom__" ? "block" : "none";
    });
  }

  document.getElementById("hpAddBtn").addEventListener("click", async () => {
    const name = document.getElementById("hpName").value.trim();
    if (!name) { showToast("請輸入店名或景點名稱"); return; }
    let url = document.getElementById("hpUrl").value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    let photoUrl = "";
    const fileInput = document.getElementById("hpPhotoFile");
    if (fileInput.files && fileInput.files[0]) {
      try {
        showToast("正在壓縮上傳照片...");
        photoUrl = await DB.uploadPhoto(fileInput.files[0], "places");
      } catch (err) { showToast("照片上傳失敗：" + err.message); }
    }
    const pObj = {
      id: DB.makeUuid(),
      owner_id: DB.user ? DB.user.id : "local",
      trip_id: document.getElementById("hpTrip").value || null,
      day_date: null,
      city: document.getElementById("hpCity").value.trim(),
      category: document.getElementById("hpCat").value,
      meal: readSubcatValue(hpSubEl, hpSubCustom),
      name,
      visit_status: document.getElementById("hpStatus").value,
      rating: Number(document.getElementById("hpRating").value) || 0,
      visit_time: "",
      url,
      photo_url: photoUrl,
      note: document.getElementById("hpNote").value.trim()
    };
    try {
      await DB.upsertPlace(pObj);
      document.getElementById("hpName").value = "";
      document.getElementById("hpUrl").value = "";
      document.getElementById("hpNote").value = "";
      if (hpSubCustom) hpSubCustom.value = "";
      fileInput.value = "";
      renderHubTrips();
      renderHubPlaces();
      showToast("已加入跨旅程口袋庫 ✓");
    } catch (err) { showToast("儲存失敗：" + err.message); }
  });

  // Shared Place Card Renderer & Inline Editor (used by both Hub Places and Trip Places!)
  function renderPlaceCardHtml(p, isHub, isEditing, tripNameById, showDragHandle = false) {
    const trips = DB.store.trips || [];
    const curDays = (!isHub && activeTripId) ? getTripDays(activeTripId) : [];
    const href = (p.url && p.url.trim()) ? p.url.trim() : mapUrl(`${p.name} ${p.city || "日本"}`);

    if (isEditing) {
      const curCat = PLACE_CAT_ICONS[p.category] ? p.category : "景點";
      const subOpts = getSubcatOptions(curCat);
      const curSubVal = (p.meal || "").trim();
      const isCustomSub = !!(curSubVal && curSubVal !== "不限" && !subOpts.some(o => o.value !== "__custom__" && o.value === curSubVal));
      return `
        <div class="rest-card">
          <div style="font-size:13px;font-weight:800;color:var(--navy);margin-bottom:8px;">✏️ 編輯景點／餐廳</div>
          <div class="form-row-2">
            <input id="epName" class="jr-input" type="text" value="${escapeHtml(p.name)}" placeholder="名稱" />
            <input id="epCity" class="jr-input" type="text" value="${escapeHtml(p.city || "")}" placeholder="城市" />
          </div>
          <div class="form-row-2">
            <div>
              <label class="jr-field-lbl">主分類</label>
              <select id="epCat" class="jr-select">
                ${Object.keys(PLACE_CAT_ICONS).map(c => `<option value="${c}" ${curCat === c ? "selected" : ""}>${PLACE_CAT_ICONS[c]} ${c}</option>`).join("")}
              </select>
            </div>
            <div>
              <label class="jr-field-lbl">子分類</label>
              <select id="epMeal" class="jr-select">
                ${subOpts.map(o => `<option value="${escapeHtml(o.value)}" ${(isCustomSub ? o.value === "__custom__" : (curSubVal ? o.value === curSubVal : o.value === "不限")) ? "selected" : ""}>${escapeHtml(o.label)}</option>`).join("")}
              </select>
            </div>
          </div>
          <div id="epSubCustomWrap" style="display:${isCustomSub ? "block" : "none"};margin-bottom:8px;">
            <input id="epSubCustom" class="jr-input" type="text" value="${escapeHtml(isCustomSub ? curSubVal : "")}" placeholder="輸入自訂子分類（例：古著、玩具、拉麵）" />
          </div>
          <div class="form-row-2">
            <select id="epStatus" class="jr-select">
              ${PLACE_STATUSES.map(st => `<option value="${st}" ${p.visit_status === st ? "selected" : ""}>${st}</option>`).join("")}
            </select>
            <select id="epRating" class="jr-select">
              <option value="0" ${!p.rating ? "selected" : ""}>尚無評分</option>
              ${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${Number(p.rating) === n ? "selected" : ""}>${"★".repeat(n)} (${n})</option>`).join("")}
            </select>
          </div>
          ${isHub ? `
            <div style="margin-bottom:8px;">
              <label class="jr-field-lbl">指派所屬旅程</label>
              <select id="epTrip" class="jr-select">
                <option value="">📌 全站口袋庫（未指派旅程）</option>
                ${trips.map(t => `<option value="${t.id}" ${p.trip_id === t.id ? "selected" : ""}>${escapeHtml((t.icon || "✈️") + " " + t.title)}</option>`).join("")}
              </select>
            </div>
          ` : `
            <div class="form-row-2">
              <select id="epDayDate" class="jr-select">
                ${buildDaySelectOptionsHtml(curDays, p.day_date || "", { mode: "iso", emptyOption: { value: "", label: "備用（未指定日期）", position: "start" } })}
              </select>
              <input id="epTime" class="jr-input" type="text" value="${escapeHtml(p.visit_time || "")}" placeholder="預定時間（例：18:30）" />
            </div>
          `}
          <div style="margin-bottom:8px;">
            <input id="epUrl" class="jr-input" type="url" value="${escapeHtml(p.url || "")}" placeholder="連結（選填）" />
          </div>
          <div style="margin-bottom:8px;">
            <input id="epNote" class="jr-input" type="text" value="${escapeHtml(p.note || "")}" placeholder="備註／必點菜色／心得" />
          </div>
          <div style="margin-bottom:6px;">
            <label class="jr-field-lbl">📷 更換／上傳照片（選填）</label>
            <input id="epPhotoFile" class="jr-input" type="file" accept="image/*" />
          </div>
          <div class="inline-edit-actions">
            <button type="button" class="btn-save-sm" data-place-save="${p.id}">💾 儲存修改</button>
            <button type="button" class="btn-cancel-sm" data-place-cancel>取消</button>
          </div>
        </div>
      `;
    }

    const collapsed = isCollapsed(`pl::${p.id}`, true);
    const statusCls = (p.visit_status === "已訂位" || p.visit_status === "已造訪") ? "badge-teal" : "badge-amber";
    const hasCoords = p.lat != null && p.lng != null && !isNaN(Number(p.lat)) && !isNaN(Number(p.lng));
    return `
      <div class="rest-card ${collapsed ? "is-collapsed" : ""}" data-place-id="${p.id}" data-place-label="${escapeHtml(p.name)}">
        <div class="cc-head" data-place-toggle="${p.id}">
          ${showDragHandle ? `<span class="drag-handle drag-handle-sm place-drag-handle" data-stop-toggle title="按住拖曳與其他景點互換">⠿</span>` : ""}
          <div class="cc-main">
            <div class="cc-title-row">
              ${p.city ? `<span class="badge badge-navy" style="font-size:10.5px;padding:1px 7px;">${escapeHtml(p.city)}</span>` : ""}
              ${!isHub && p.day_date ? `<span class="badge badge-teal" style="font-size:10.5px;padding:1px 7px;">${fmtShortDate(p.day_date)}</span>` : ""}
              ${isHub && p.trip_id && tripNameById[p.trip_id] ? `<span class="badge badge-purple" style="font-size:10.5px;padding:1px 7px;">${escapeHtml(tripNameById[p.trip_id])}</span>` : ""}
              <span class="badge badge-amber" style="font-size:10.5px;padding:1px 7px;">${escapeHtml(formatPlaceCategoryBadge(p))}${p.visit_time ? " " + escapeHtml(p.visit_time) : ""}</span>
              <span class="badge ${statusCls}" style="font-size:10.5px;padding:1px 7px;">${escapeHtml(p.visit_status)}</span>
            </div>
            <div class="cc-title" style="margin-top:3px;">${escapeHtml(p.name)} ${starsHtml(p.rating)}</div>
            ${collapsed && p.note ? `<div class="cc-sub">📝 ${escapeHtml(p.note)}</div>` : ""}
          </div>
          <div class="cc-actions">
            ${!isHub ? (hasCoords
              ? `<button type="button" class="jr-edit-toggle" style="background:var(--teal-soft);color:var(--teal);padding:3px 7px;" data-place-focus-map="${p.id}" data-stop-toggle title="在地圖上查看">📍</button>`
              : `<button type="button" class="jr-edit-toggle" style="background:var(--amber-soft);color:var(--amber);padding:3px 7px;" data-place-pin-map="${p.id}" data-stop-toggle title="一鍵加圖標到地圖">＋📍</button>`
            ) : ""}
            <a class="map-chip link-chip" style="padding:3px 7px;font-size:11.5px;" target="_blank" rel="noopener" href="${escapeHtml(href)}" data-stop-toggle>${p.url ? "🔗" : "🗺️"}</a>
            <span class="cc-chevron" aria-hidden="true">▾</span>
          </div>
        </div>
        <div class="cc-body">
          <div style="display:flex;gap:10px;align-items:flex-start;">
            <div style="flex:1;min-width:0;">
              ${p.note ? `<div class="small-muted" style="margin-bottom:6px;">📝 ${escapeHtml(p.note)}</div>` : `<div class="small-muted" style="margin-bottom:6px;">尚未填寫備註，可點「✏️ 編輯」補充亮點或心得。</div>`}
              ${!isHub ? `<div class="small-muted" style="margin-bottom:6px;">${hasCoords ? `🗺️ 已標記於旅程地圖（${Number(p.lat).toFixed(4)}, ${Number(p.lng).toFixed(4)}）` : "🗺️ 尚未在地圖標記圖標，點下方即可一鍵定位！"}</div>` : ""}
            </div>
            ${p.photo_url ? `<img class="attach-thumb" src="${escapeHtml(p.photo_url)}" alt="${escapeHtml(p.name)}" data-zoom-img="${escapeHtml(p.photo_url)}" data-zoom-cap="${escapeHtml(p.name)}" />` : ""}
          </div>
          ${!isHub ? `
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              ${hasCoords
                ? `<button type="button" class="jr-edit-toggle" style="background:var(--teal-soft);color:var(--teal);" data-place-focus-map="${p.id}">🗺️ 在地圖查看</button>
                   <button type="button" class="jr-edit-toggle" data-place-pick-map="${p.id}">🎯 重設地圖位置</button>`
                : `<button type="button" class="jr-edit-toggle" style="background:var(--navy);color:#fff;border-color:var(--navy);" data-place-pin-map="${p.id}">📍 一鍵加圖標到地圖</button>
                   <button type="button" class="jr-edit-toggle" data-place-pick-map="${p.id}">🎯 手動點地圖定位</button>`
              }
            </div>
          ` : ""}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:4px;flex-wrap:wrap;">
            <select class="jr-select ${p.visit_status === "已訂位" || p.visit_status === "已造訪" ? "status-done" : ""}" style="width:auto;min-width:110px;padding:5px 9px;" data-place-status="${p.id}">
              ${PLACE_STATUSES.map(st => `<option value="${st}" ${p.visit_status === st ? "selected" : ""}>${st}</option>`).join("")}
            </select>
            <div style="display:flex;align-items:center;gap:4px;">
              <a class="map-chip link-chip" target="_blank" rel="noopener" href="${escapeHtml(href)}">${p.url ? "🔗 開啟連結 ↗" : "🗺️ 導航 ↗"}</a>
              <button type="button" class="jr-edit-toggle" data-place-edit="${p.id}">✏️ 編輯</button>
              <button type="button" class="del-btn" data-place-del="${p.id}" title="刪除">✕</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function bindPlaceCardEvents(listEl, isHub) {
    listEl.querySelectorAll("[data-stop-toggle]").forEach(el => el.addEventListener("click", e => e.stopPropagation()));
    listEl.querySelectorAll("[data-place-toggle]").forEach(head => {
      head.addEventListener("click", () => {
        toggleCollapsed(`pl::${head.dataset.placeToggle}`, true);
        if (isHub) renderHubPlaces();
        else renderTripPlaces();
      });
    });
    listEl.querySelectorAll("[data-place-pin-map]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const p = (DB.store.places || []).find(x => x.id === btn.dataset.placePinMap);
        if (p) await pinPlaceToMap(p, { flyTo: true, offerManualPick: true });
      });
    });
    listEl.querySelectorAll("[data-place-focus-map]").forEach(btn => {
      btn.addEventListener("click", () => {
        const p = (DB.store.places || []).find(x => x.id === btn.dataset.placeFocusMap);
        if (p) focusMapOnPlace(p);
      });
    });
    listEl.querySelectorAll("[data-place-pick-map]").forEach(btn => {
      btn.addEventListener("click", () => {
        const p = (DB.store.places || []).find(x => x.id === btn.dataset.placePickMap);
        if (p) openMapPinModal({ type: "place", id: p.id, name: p.name, city: p.city || "", url: p.url || "" });
      });
    });
    listEl.querySelectorAll("[data-zoom-img]").forEach(img => {
      img.addEventListener("click", () => openLightbox(img.dataset.zoomImg, img.dataset.zoomCap));
    });
    listEl.querySelectorAll("[data-place-edit]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (isHub) { editingHubPlaceId = btn.dataset.placeEdit; renderHubPlaces(); }
        else { editingPlaceId = btn.dataset.placeEdit; renderTripPlaces(); }
      });
    });
    listEl.querySelectorAll("[data-place-cancel]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (isHub) { editingHubPlaceId = null; renderHubPlaces(); }
        else { editingPlaceId = null; renderTripPlaces(); }
      });
    });
    const epCatEl = listEl.querySelector("#epCat");
    const epMealEl = listEl.querySelector("#epMeal");
    const epSubWrap = listEl.querySelector("#epSubCustomWrap");
    const epSubCustom = listEl.querySelector("#epSubCustom");
    if (epCatEl && epMealEl) {
      epCatEl.addEventListener("change", () => fillSubcatSelect(epCatEl.value, epMealEl, "", epSubWrap, epSubCustom));
      epMealEl.addEventListener("change", () => {
        if (epSubWrap) epSubWrap.style.display = epMealEl.value === "__custom__" ? "block" : "none";
      });
    }
    listEl.querySelectorAll("[data-place-save]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const p = (DB.store.places || []).find(x => x.id === btn.dataset.placeSave);
        if (!p) return;
        const name = document.getElementById("epName").value.trim();
        if (!name) { showToast("名稱不能為空"); return; }
        let url = document.getElementById("epUrl").value.trim();
        if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
        let photoUrl = p.photo_url || "";
        const fEl = document.getElementById("epPhotoFile");
        if (fEl && fEl.files && fEl.files[0]) {
          try {
            showToast("正在上傳照片...");
            photoUrl = await DB.uploadPhoto(fEl.files[0], "places");
          } catch (err) { showToast("照片上傳失敗：" + err.message); }
        }
        const updated = Object.assign({}, p, {
          name,
          city: document.getElementById("epCity").value.trim(),
          category: document.getElementById("epCat").value,
          meal: readSubcatValue(document.getElementById("epMeal"), document.getElementById("epSubCustom")),
          visit_status: document.getElementById("epStatus").value,
          rating: Number(document.getElementById("epRating").value) || 0,
          url,
          note: document.getElementById("epNote").value.trim(),
          photo_url: photoUrl
        });
        if (isHub) {
          const nextTripId = document.getElementById("epTrip").value || null;
          updated.trip_id = nextTripId;
          if (nextTripId !== (p.trip_id || null)) {
            const targetDays = nextTripId ? getTripDays(nextTripId) : [];
            if (!nextTripId || !targetDays.some(d => d.day_date === p.day_date)) {
              updated.day_date = null;
            }
          }
        } else {
          updated.day_date = document.getElementById("epDayDate").value || null;
          updated.visit_time = document.getElementById("epTime").value.trim();
        }
        try {
          await DB.upsertPlace(updated);
          if (!isHub && (updated.visit_time !== p.visit_time || updated.day_date !== p.day_date)) {
            const affectedDates = new Set([p.day_date, updated.day_date].filter(Boolean));
            for (const dt of affectedDates) {
              const dayObj = (DB.store.days || []).find(d => d.trip_id === activeTripId && d.day_date === dt);
              if (dayObj && dayObj.slots && Array.isArray(dayObj.slots._placeOrder) && dayObj.slots._placeOrder.includes(p.id)) {
                const nextOrd = dayObj.slots._placeOrder.filter(x => x !== p.id);
                const nextSlots = Object.assign({}, dayObj.slots, { _placeOrder: nextOrd });
                await DB.updateDay(dayObj.id, { slots: nextSlots });
              }
            }
          }
          if (isHub) { editingHubPlaceId = null; renderHubPlaces(); renderHubTrips(); }
          else { editingPlaceId = null; renderTripPlaces(); renderTripMap(); renderDayContent(); }
          showToast("已儲存地點資料 ✓");
        } catch (err) { showToast("儲存失敗：" + err.message); }
      });
    });
    listEl.querySelectorAll("[data-place-status]").forEach(sel => {
      sel.addEventListener("change", async () => {
        const p = (DB.store.places || []).find(x => x.id === sel.dataset.placeStatus);
        if (!p) return;
        try {
          await DB.upsertPlace(Object.assign({}, p, { visit_status: sel.value }));
          if (isHub) renderHubPlaces();
          else { renderTripPlaces(); renderDayContent(); }
        } catch (err) { showToast("更新失敗：" + err.message); }
      });
    });
    listEl.querySelectorAll("[data-place-del]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("確定刪除這個地點嗎？")) return;
        try {
          await DB.deletePlace(btn.dataset.placeDel);
          if (isHub) { renderHubPlaces(); renderHubTrips(); }
          else { renderTripPlaces(); renderTripMap(); renderDayContent(); }
          showToast("已刪除地點");
        } catch (err) { showToast("刪除失敗：" + err.message); }
      });
    });
  }

  // ========================================================================
  // HUB VIEW 3: LIFETIME ANALYTICS & FULL JSON BACKUP
  // ========================================================================
  function renderHubAnalytics() {
    const trips = DB.store.trips || [];
    const expenses = DB.store.expenses || [];
    const tripById = {};
    trips.forEach(t => { tripById[t.id] = t; });

    const years = ["全部", ...Array.from(new Set(trips.map(t => String(t.start_date || "").slice(0, 4)).filter(Boolean))).sort().reverse()];
    const yBar = document.getElementById("anYearBar");
    yBar.innerHTML = years.map(y => `<button type="button" class="filter-pill ${anYearFilter === y ? "active" : ""}" data-any="${y}">${y === "全部" ? "全部年份" : y + " 年"}</button>`).join("");
    yBar.querySelectorAll("[data-any]").forEach(b => b.addEventListener("click", () => { anYearFilter = b.dataset.any; renderHubAnalytics(); }));

    const matchedTripIds = new Set(trips.filter(t => anYearFilter === "全部" || String(t.start_date || "").startsWith(anYearFilter)).map(t => t.id));
    const filteredExps = expenses.filter(e => matchedTripIds.has(e.trip_id));

    let grand = 0;
    const byTrip = {};
    const byCat = {};
    filteredExps.forEach(e => {
      const t = tripById[e.trip_id];
      const twd = expenseToTwd(e, t && t.exchange_rate);
      grand += twd;
      byTrip[e.trip_id] = (byTrip[e.trip_id] || 0) + twd;
      byCat[e.category] = (byCat[e.category] || 0) + twd;
    });

    document.getElementById("anTotalTwd").textContent = `NT$ ${fmtNum(grand)}`;
    document.getElementById("anSubSummary").textContent = `涵蓋 ${matchedTripIds.size} 趟旅程・${filteredExps.length} 筆支出`;

    const tripRows = Object.entries(byTrip).sort((a, b) => b[1] - a[1]);
    document.getElementById("anTripBars").innerHTML = tripRows.length ? tripRows.map(([tid, val]) => {
      const t = tripById[tid] || { icon: "✈️", title: "旅程" };
      const pct = grand > 0 ? Math.round((val / grand) * 100) : 0;
      return `
        <div class="cat-bar-row">
          <div class="cat-bar-head"><span><b>${escapeHtml((t.icon || "✈️") + " " + t.title)}</b> (${pct}%)</span><span><b>NT$ ${fmtNum(val)}</b></span></div>
          <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join("") : `<div class="small-muted">尚無支出紀錄</div>`;

    const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    document.getElementById("anCatBars").innerHTML = catRows.length ? catRows.map(([cat, val]) => {
      const pct = grand > 0 ? Math.round((val / grand) * 100) : 0;
      return `
        <div class="cat-bar-row">
          <div class="cat-bar-head"><span><b>${CAT_ICONS[cat] || "📦"} ${escapeHtml(cat)}</b> (${pct}%)</span><span><b>NT$ ${fmtNum(val)}</b></span></div>
          <div class="cat-bar-track"><div class="cat-bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join("") : `<div class="small-muted">尚無分類統計</div>`;
  }

  document.getElementById("anExportCsvBtn").addEventListener("click", () => {
    const exps = DB.store.expenses || [];
    if (!exps.length) { showToast("目前還沒有記帳資料"); return; }
    const tripMap = {};
    (DB.store.trips || []).forEach(t => { tripMap[t.id] = t; });
    const header = ["旅程", "日期", "分類", "項目", "金額", "幣別", "約略台幣", "付款方式", "付款人", "分攤對象"];
    const rows = exps.map(e => {
      const t = tripMap[e.trip_id] || {};
      const splits = Array.isArray(e.split_with) ? e.split_with.join("/") : "";
      return [`"${String(t.title || "").replace(/"/g, '""')}"`, e.day_label, e.category, `"${String(e.title).replace(/"/g, '""')}"`, e.amount, e.currency, Math.round(expenseToTwd(e, t.exchange_rate)), e.pay_method, e.payer, `"${splits}"`].join(",");
    });
    const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `travel_hub_all_expenses_${getJstParts().iso}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("已匯出全站記帳 CSV ✓");
  });

  document.getElementById("anExportJsonBtn").addEventListener("click", () => {
    const data = DB.exportFullJson();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `travel_hub_backup_${getJstParts().iso}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("已匯出完整 JSON 備份檔 ✓");
  });

  const anImportFile = document.getElementById("anImportJsonFile");
  document.getElementById("anImportJsonBtn").addEventListener("click", () => anImportFile.click());
  anImportFile.addEventListener("change", () => {
    const f = anImportFile.files && anImportFile.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!confirm("確定要從此 JSON 備份檔匯入資料嗎？")) return;
        await DB.importFullJson(parsed);
        renderScreen();
        showToast("已匯入備份檔 ✓");
      } catch (err) {
        showToast("匯入失敗：" + err.message);
      } finally { anImportFile.value = ""; }
    };
    reader.readAsText(f);
  });

  // ========================================================================
  // TRIP WORKSPACE RENDERERS
  // ========================================================================
  function renderActiveTripAll() {
    renderDayStrip();
    renderDayContent();
    renderBookings();
    renderTripPlaces();
    if (pref.tripTab === "places") setTimeout(() => renderTripMap(true), 60);
    renderTripExpenses();
    renderDocs();
    renderChecklists();
    renderCoupons();
    renderJpCards();
    fillTripSettingsForm();
  }

  // ---- Trip View 1: Daily Itinerary (with Auto Date Jump, Hide Past Days, Intraday Drag-Swap & Swap Days!) ----
  function renderDayStrip() {
    const trip = getActiveTrip();
    const days = getTripDays(activeTripId);
    if (selectedDayIdx >= days.length) selectedDayIdx = Math.max(0, days.length - 1);
    const todayIso = getTripTodayIso(trip);
    const hidePast = isHidePastDaysEnabled();
    const pastCount = days.filter(d => d.day_date < todayIso).length;
    const upcomingIdx = days.findIndex(d => d.day_date >= todayIso);
    const hasUpcoming = upcomingIdx >= 0;
    const effectiveHidePast = hidePast && pastCount > 0 && hasUpcoming;

    // If past days are hidden and current selection is in the past, auto-advance to today/upcoming
    if (effectiveHidePast && days[selectedDayIdx] && days[selectedDayIdx].day_date < todayIso) {
      selectedDayIdx = upcomingIdx;
    }

    const todayIdx = days.findIndex(d => d.day_date === todayIso);
    const visibleEntries = days
      .map((d, idx) => ({ d, idx }))
      .filter(({ d }) => !effectiveHidePast || d.day_date >= todayIso);

    const strip = document.getElementById("dayStrip");
    let stripHtml = "";

    // Toggle pill to reveal/hide past days when trip has both past and upcoming days
    if (pastCount > 0 && hasUpcoming) {
      stripHtml += effectiveHidePast
        ? `<button type="button" class="day-pill day-past-toggle" id="togglePastDaysBtn" title="顯示已過去的行程">
            <span class="dp-date">👁️</span>
            <span class="dp-dow">過往${pastCount}天</span>
            <span class="dp-tag nopass">顯示</span>
          </button>`
        : `<button type="button" class="day-pill day-past-toggle is-showing" id="togglePastDaysBtn" title="隱藏已過去的行程">
            <span class="dp-date">🙈</span>
            <span class="dp-dow">藏過往</span>
            <span class="dp-tag nopass">收起</span>
          </button>`;
    }

    stripHtml += visibleEntries.map(({ d, idx }) => {
      const isToday = d.day_date === todayIso;
      const isPast = d.day_date < todayIso;
      return `
        <button type="button" class="day-pill ${idx === selectedDayIdx ? "active" : ""} ${isToday ? "is-today" : ""} ${isPast ? "is-past" : ""}" data-day-idx="${idx}">
          <span class="dp-date">${fmtShortDate(d.day_date)}${isToday ? "●" : ""}</span>
          <span class="dp-dow">週${getDowZh(d.day_date)}${isPast ? "·過" : ""}</span>
          <span class="dp-tag ${d.is_pass ? "" : "nopass"}">${escapeHtml(d.pass_tag || ("D" + (idx + 1)))}</span>
        </button>
      `;
    }).join("");

    if (days.length >= 2) {
      stripHtml += `
        <button type="button" class="day-pill day-util-pill" id="stripSwapDaysBtn" title="互換任意兩天的行程">
          <span class="dp-date">⇄</span>
          <span class="dp-dow">互換日</span>
          <span class="dp-tag nopass">對調</span>
        </button>
      `;
    }

    stripHtml += `
      <button type="button" class="day-pill" id="addTripDayBtn" style="border-style:dashed;">
        <span class="dp-date">➕</span>
        <span class="dp-dow">加一天</span>
        <span class="dp-tag nopass">新增</span>
      </button>
    `;

    strip.innerHTML = stripHtml;

    const togglePastBtn = document.getElementById("togglePastDaysBtn");
    if (togglePastBtn) {
      togglePastBtn.addEventListener("click", () => {
        pref.hidePastDays = !isHidePastDaysEnabled();
        savePref();
        if (isHidePastDaysEnabled() && days[selectedDayIdx] && days[selectedDayIdx].day_date < todayIso && hasUpcoming) {
          selectedDayIdx = upcomingIdx;
        }
        renderDayStrip();
        renderDayContent();
        if (days[selectedDayIdx]) syncDayFormDefaults({ forceDate: days[selectedDayIdx].day_date });
        showToast(isHidePastDaysEnabled() ? `已隱藏 ${pastCount} 天過去行程` : `已顯示 ${pastCount} 天過去行程`);
      });
    }

    const stripSwapBtn = document.getElementById("stripSwapDaysBtn");
    if (stripSwapBtn) {
      stripSwapBtn.addEventListener("click", () => openSwapDaysModal(selectedDayIdx));
    }

    strip.querySelectorAll("[data-day-idx]").forEach(el => {
      el.addEventListener("click", () => {
        selectedDayIdx = Number(el.dataset.dayIdx);
        editingDayPanel = false;
        editingSlotKey = null;
        editingStopKey = null;
        editingLinkKey = null;
        renderDayStrip();
        renderDayContent();
        if (days[selectedDayIdx]) {
          syncDayFormDefaults({ forceDate: days[selectedDayIdx].day_date });
        }
      });
    });
    const activePill = strip.querySelector(".day-pill.active");
    if (activePill && typeof activePill.scrollIntoView === "function") {
      try { activePill.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); } catch (_) {}
    }
    const addDayBtn = document.getElementById("addTripDayBtn");
    if (addDayBtn) {
      addDayBtn.addEventListener("click", async () => {
        const curTrip = getActiveTrip();
        if (!curTrip) return;
        const last = days[days.length - 1];
        const defIso = last ? addDaysToIso(last.day_date, 1) : (curTrip.start_date || getJstParts().iso);
        const inputDate = prompt("請輸入新的一天日期（格式 YYYY-MM-DD）：", defIso);
        if (!inputDate || !/^\d{4}-\d{2}-\d{2}$/.test(inputDate.trim())) {
          if (inputDate !== null) showToast("日期格式請填 YYYY-MM-DD");
          return;
        }
        const iso = inputDate.trim();
        if (days.some(x => x.day_date === iso)) { showToast("這一天已經存在了"); return; }
        try {
          await DB.addDay({
            id: DB.makeUuid(),
            trip_id: curTrip.id,
            day_date: iso,
            day_index: days.length + 1,
            pass_tag: `Day ${days.length + 1}`,
            is_pass: false,
            stay: curTrip.country || "",
            loc_name: curTrip.country || "",
            loc_lat: null,
            loc_lon: null,
            theme: `Day ${days.length + 1} 自由行程`,
            tip: "",
            flight: null,
            photos: [],
            slots: { morningTransit: "", morningPlan: "點右上角「✏️ 編輯」填寫行程", lunch: "", afternoonTransit: "", afternoonPlan: "", dinner: "", eveningTransit: "", eveningPlan: "" },
            done_slots: {},
            custom_stops: [],
            maps: [],
            links: [],
            custom_links: [],
            note: ""
          });
          await syncTripDateSpanAndIndices(curTrip.id);
          if (iso < todayIso && isHidePastDaysEnabled()) {
            pref.hidePastDays = false;
            savePref();
          }
          refreshAllAfterDayChange(iso);
          showToast(`已新增 ${iso} 並同步至各分頁 ✓`);
        } catch (err) { showToast("新增失敗：" + err.message); }
      });
    }
  }

  function renderDayContent() {
    const trip = getActiveTrip();
    const days = getTripDays(activeTripId);
    const container = document.getElementById("dayContent");
    if (!trip || !days.length) {
      container.innerHTML = `<div class="card small-muted">這趟旅程尚未建立每日行程。</div>`;
      return;
    }
    const todayIso = getTripTodayIso(trip);
    const todayIdx = days.findIndex(x => x.day_date === todayIso);
    const d = days[selectedDayIdx] || days[0];
    const jst = getJstParts();
    const isTodayDay = d.day_date === todayIso;
    const isPastDay = d.day_date < todayIso;
    const slots = d.slots || {};
    const doneMap = d.done_slots || {};
    const wBadge = weatherCache[d.day_date]
      ? `<button type="button" id="heroWeatherBtn" class="badge badge-glass-link">${weatherCache[d.day_date].icon} ${escapeHtml(d.loc_name || "")} ${weatherCache[d.day_date].shortText} ↗</button>`
      : `<button type="button" id="heroWeatherBtn" class="badge badge-glass-link">🌤️ 查看當地天氣 ↗</button>`;

    const allTripDocs = getTripDocs(activeTripId);
    const dayDocs = allTripDocs.filter(doc => doc.day_date === d.day_date);
    const dayBookings = getTripBookings(activeTripId).filter(b => b.day_date === d.day_date);

    let html = `
      <div class="card hero-card">
        <div class="hero-day-label">
          <span>DAY ${selectedDayIdx + 1} ・ ${escapeHtml(d.day_date)} (週${getDowZh(d.day_date)})${isTodayDay ? " ・今天" : isPastDay ? " ・已過" : ""}</span>
          <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
            ${todayIdx >= 0 && selectedDayIdx !== todayIdx ? `<button type="button" id="jumpToTodayBtn" class="badge badge-glass-link" style="font-size:11px;padding:2px 7px;">📅 今天</button>` : ""}
            ${days.length >= 2 ? `<button type="button" id="openSwapDaysBtn" class="badge badge-glass-link" style="font-size:11px;padding:2px 7px;">⇄ 互換</button>` : ""}
            <button type="button" id="toggleEditDayBtn" class="badge badge-glass-link" style="font-size:11px;padding:2px 8px;">${editingDayPanel ? "收起編輯" : "✏️ 編輯當日"}</button>
          </div>
        </div>
        <div class="hero-title">${escapeHtml(d.theme || "尚未設定本日主題")}</div>
        <div class="hero-badges">
          ${d.pass_tag ? `<span class="badge badge-glass">🎫 ${escapeHtml(d.pass_tag)}</span>` : ""}
          ${wBadge}
        </div>
        <div class="hero-quick-bar">
          ${trip.hotel_url
            ? `<a class="hero-quick-btn" target="_blank" rel="noopener" href="${escapeHtml(trip.hotel_url)}"><span class="hq-ic">🏨</span>回飯店</a>`
            : `<button type="button" id="heroHotelSetBtn" class="hero-quick-btn"><span class="hq-ic">🏨</span>飯店設定</button>`
          }
          <button type="button" id="heroMapBtn" class="hero-quick-btn"><span class="hq-ic">🗺️</span>行程地圖</button>
          <button type="button" id="heroDocsBtn" class="hero-quick-btn"><span class="hq-ic">📁</span>資料夾${allTripDocs.length ? `(${allTripDocs.length})` : ""}</button>
          <button type="button" id="heroJpBtn" class="hero-quick-btn"><span class="hq-ic">🗣️</span>大字卡</button>
        </div>
        ${d.tip ? `<div class="alert-box">${escapeHtml(d.tip)}</div>` : ""}
      </div>
    `;

    // Full Day Inline Editor (edit date, theme, transit, morning/lunch/afternoon/dinner/evening, tip, weather city!)
    if (editingDayPanel) {
      html += `
        <div class="card" style="border:2px solid var(--navy);">
          <div class="sec-title" style="margin:0 0 8px;">✏️ 編輯 ${fmtShortDate(d.day_date)} 行程內容</div>
          <div class="form-row-2">
            <div><label class="jr-field-lbl">📅 日期（變更將同步景點／交通／憑證／記帳）</label><input id="edDayDate" class="jr-input" type="date" value="${escapeHtml(d.day_date || "")}" /></div>
            <div><label class="jr-field-lbl">本日主題</label><input id="edTheme" class="jr-input" type="text" value="${escapeHtml(d.theme || "")}" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="jr-field-lbl">標籤（例：Pass D1）</label><input id="edPassTag" class="jr-input" type="text" value="${escapeHtml(d.pass_tag || "")}" /></div>
            <div><label class="jr-field-lbl">天氣對齊城市</label><input id="edLocName" class="jr-input" type="text" value="${escapeHtml(d.loc_name || "")}" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="jr-field-lbl">緯度 lat（選填，天氣用）</label><input id="edLat" class="jr-input" type="number" step="0.0001" value="${d.loc_lat != null ? d.loc_lat : ""}" /></div>
            <div><label class="jr-field-lbl">經度 lon（選填，天氣用）</label><input id="edLon" class="jr-input" type="number" step="0.0001" value="${d.loc_lon != null ? d.loc_lon : ""}" /></div>
          </div>
          <div style="margin-bottom:7px;"><label class="jr-field-lbl">💡 本日提醒</label><input id="edTip" class="jr-input" type="text" value="${escapeHtml(d.tip || "")}" /></div>
          <div style="margin-bottom:7px;"><label class="jr-field-lbl">🌅 早上交通</label><input id="edMT" class="jr-input" type="text" value="${escapeHtml(slots.morningTransit || "")}" /></div>
          <div style="margin-bottom:7px;"><label class="jr-field-lbl">🌅 早上行程</label><textarea id="edMP" class="jr-input" rows="2">${escapeHtml(slots.morningPlan || "")}</textarea></div>
          <div style="margin-bottom:7px;"><label class="jr-field-lbl">🍜 午餐</label><input id="edLunch" class="jr-input" type="text" value="${escapeHtml(slots.lunch || "")}" /></div>
          <div style="margin-bottom:7px;"><label class="jr-field-lbl">☀️ 下午交通</label><input id="edAT" class="jr-input" type="text" value="${escapeHtml(slots.afternoonTransit || "")}" /></div>
          <div style="margin-bottom:7px;"><label class="jr-field-lbl">☀️ 下午行程</label><textarea id="edAP" class="jr-input" rows="2">${escapeHtml(slots.afternoonPlan || "")}</textarea></div>
          <div style="margin-bottom:7px;"><label class="jr-field-lbl">🍻 晚餐</label><input id="edDinner" class="jr-input" type="text" value="${escapeHtml(slots.dinner || "")}" /></div>
          <div style="margin-bottom:7px;"><label class="jr-field-lbl">🌙 晚上交通</label><input id="edET" class="jr-input" type="text" value="${escapeHtml(slots.eveningTransit || "")}" /></div>
          <div style="margin-bottom:7px;"><label class="jr-field-lbl">🌙 晚上行程</label><textarea id="edEP" class="jr-input" rows="2">${escapeHtml(slots.eveningPlan || "")}</textarea></div>
          <div style="margin-bottom:8px;"><label class="jr-field-lbl">📍 快速導航景點（逗號分隔）</label><input id="edMaps" class="jr-input" type="text" value="${escapeHtml((d.maps || []).join(", "))}" /></div>
          <div class="inline-edit-actions">
            <button type="button" id="saveEditDayBtn" class="btn-save-sm">💾 儲存本日行程</button>
            <button type="button" id="cancelEditDayBtn" class="btn-cancel-sm">取消</button>
          </div>
          ${days.length > 1 ? `<div style="text-align:right;margin-top:8px;"><button type="button" id="deleteThisDayBtn" class="preset-btn" style="color:var(--accent);font-size:11.5px;">🗑️ 刪除這一天</button></div>` : ""}
        </div>
      `;
    }

    // Scenic Photos
    if (Array.isArray(d.photos) && d.photos.length) {
      html += `<div class="photo-grid">${d.photos.map((p, i) => `
        <div class="photo-card" data-photo-idx="${i}">
          <img src="${escapeHtml(p.url)}" alt="${escapeHtml(p.caption)}" loading="lazy" referrerpolicy="no-referrer" />
          <div class="photo-caption">${escapeHtml(p.caption)}</div>
        </div>
      `).join("")}</div>`;
    }

    // Unified Flight + Daily Transit Bookings Card (only shown when today has flight or bookings)
    if ((d.flight && d.flight.label) || dayBookings.length) {
      const bkSecCol = isCollapsed("daysec::bookings", false);
      const countLbl = dayBookings.length ? `（${dayBookings.length} 筆車次）` : "";
      html += `
        <div class="jr-ref-card ${bkSecCol ? "is-collapsed" : ""}">
          <div class="jr-ref-head sec-card-toggle" data-daysec-toggle="daysec::bookings" style="${bkSecCol ? "margin-bottom:0;" : ""}">
            <span>${d.flight && d.flight.label ? "✈️" : "🚅"} 今日航班與交通時刻${countLbl}</span>
            <div style="display:flex;align-items:center;gap:4px;">
              ${dayBookings.length ? `<button type="button" id="goBkTabBtn" class="jr-edit-toggle">管理 ↗</button>` : ""}
              <span class="cc-chevron">▾</span>
            </div>
          </div>
          <div class="sec-card-body">
            ${d.flight && d.flight.label ? `
              <div style="margin-bottom:${dayBookings.length ? "8px" : "0"};padding:8px 10px;border-radius:10px;background:var(--surface);border:1px solid var(--border);">
                <div style="font-size:12.5px;font-weight:800;color:var(--navy);margin-bottom:6px;">${escapeHtml(d.flight.label)}</div>
                <div class="tracker-links">
                  ${d.flight.fr24 ? `<a class="tracker-btn" target="_blank" rel="noopener" href="${escapeHtml(d.flight.fr24)}">📡 Flightradar24</a>` : ""}
                  ${d.flight.fa ? `<a class="tracker-btn" target="_blank" rel="noopener" href="${escapeHtml(d.flight.fa)}">✈️ FlightAware</a>` : ""}
                  ${d.flight.google ? `<a class="tracker-btn" target="_blank" rel="noopener" href="${escapeHtml(d.flight.google)}">🔍 Google 動態</a>` : ""}
                </div>
              </div>
            ` : ""}
            ${dayBookings.map(b => {
              const confirmed = b.status === "已網路預訂" || b.status === "已領取實體票" || b.status === "已預訂";
              let cdHtml = "";
              if (isTodayDay) {
                const sm = parseStartMinutes(b.time_window);
                if (sm !== null) {
                  const diff = sm - jst.minutes;
                  if (diff > 0) cdHtml = `<div class="jr-countdown-tag">⏳ 距出發 ${Math.floor(diff / 60) ? Math.floor(diff / 60) + "時" : ""}${diff % 60}分</div>`;
                  else if (diff >= -10) cdHtml = `<div class="jr-countdown-tag">🚄 即將發車</div>`;
                  else cdHtml = `<div class="jr-countdown-tag passed">✓ 已發車</div>`;
                }
              }
              return `
                <div class="jr-ref-row ${confirmed ? "confirmed" : ""}">
                  <div style="min-width:0;">
                    <div style="font-weight:700;">${BK_KIND_LABELS[b.kind] || "🚆"} ${b.direction ? b.direction + "｜" : ""}${escapeHtml(b.route)}</div>
                    <div class="jr-ref-sub">${escapeHtml(b.carrier)}${b.seat_or_code ? "・" + escapeHtml(b.seat_or_code) : ""}（${escapeHtml(b.status)}）</div>
                  </div>
                  <div class="jr-ref-time">
                    <div>${confirmed ? "✅ " : "🕒 "}${escapeHtml(b.time_window || "待填")}</div>
                    ${cdHtml}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    }

    // Inline Restaurants matched to this day & meal
    const dayPlaces = getTripPlaces(activeTripId).filter(p => p.day_date === d.day_date);
    function mealPlacesHtml(meals) {
      const matched = dayPlaces.filter(p => meals.includes(p.meal));
      if (!matched.length) return "";
      return `<div class="rest-inline-list">${matched.map(p => {
        const href = (p.url && p.url.trim()) ? p.url.trim() : mapUrl(`${p.name} ${p.city || ""}`);
        return `
          <div class="rest-inline-item">
            <div style="min-width:0;">
              <div style="font-weight:700;">🍽️ ${escapeHtml(p.name)}${p.visit_time ? ` <span class="small-muted">${escapeHtml(p.visit_time)}</span>` : ""}</div>
              ${p.note ? `<div class="small-muted">${escapeHtml(p.note)}</div>` : ""}
            </div>
            <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
              <span class="badge ${p.visit_status === "已訂位" ? "badge-teal" : "badge-amber"}" style="font-size:10.5px;padding:2px 6px;">${escapeHtml(p.visit_status)}</span>
              <a class="map-chip" style="padding:3px 8px;font-size:11px;" target="_blank" rel="noopener" href="${escapeHtml(href)}">導航 ↗</a>
            </div>
          </div>
        `;
      }).join("")}</div>`;
    }

    function doneBtn(slotKey) {
      const done = !!doneMap[slotKey];
      return `
        <div style="display:flex;align-items:center;gap:5px;">
          <button type="button" class="jr-edit-toggle" data-slot-edit="${slotKey}" title="編輯此時段">${editingSlotKey === slotKey ? "收起" : "✏️ 編輯"}</button>
          <button type="button" class="slot-done-btn ${done ? "done" : ""}" data-slot-done="${slotKey}">${done ? "✅ 已完成" : "○ 完成"}</button>
        </div>
      `;
    }

    function slotEditorHtml(slotKey) {
      if (editingSlotKey !== slotKey) return "";
      if (slotKey === "lunch" || slotKey === "dinner") {
        const val = slotKey === "lunch" ? (slots.lunch || "") : (slots.dinner || "");
        return `
          <div class="inline-edit-box">
            <label class="jr-field-lbl">${slotKey === "lunch" ? "🍜 午餐安排" : "🍻 晚餐安排"}</label>
            <textarea id="esPlan" class="jr-input" rows="2">${escapeHtml(val)}</textarea>
            <div class="inline-edit-actions">
              <button type="button" class="btn-save-sm" data-slot-save="${slotKey}">💾 儲存</button>
              <button type="button" class="btn-cancel-sm" data-slot-cancel>取消</button>
            </div>
          </div>
        `;
      }
      const tVal = slots[slotKey + "Transit"] || "";
      const pVal = slots[slotKey + "Plan"] || "";
      return `
        <div class="inline-edit-box">
          <div style="margin-bottom:6px;">
            <label class="jr-field-lbl">🚆 交通方式（選填）</label>
            <input id="esTransit" class="jr-input" type="text" value="${escapeHtml(tVal)}" placeholder="例：搭新幹線／路面電車..." />
          </div>
          <div>
            <label class="jr-field-lbl">📍 行程內容</label>
            <textarea id="esPlan" class="jr-input" rows="3">${escapeHtml(pVal)}</textarea>
          </div>
          <div class="inline-edit-actions">
            <button type="button" class="btn-save-sm" data-slot-save="${slotKey}">💾 儲存</button>
            <button type="button" class="btn-cancel-sm" data-slot-cancel>取消</button>
          </div>
        </div>
      `;
    }

    // Morning / Lunch / Afternoon / Dinner / Evening — Clean Visual Timeline (with Intraday Drag-to-Swap!)
    const slotFolded = (k) => editingSlotKey !== k && isCollapsed(`dayslot::${d.id}::${k}`, false);
    const hasEvening = !!(slots.eveningTransit || slots.eveningPlan || editingSlotKey === "evening");
    const slotHandle = (k) => editingSlotKey === k
      ? ""
      : `<span class="drag-handle drag-handle-sm slot-drag-handle" title="按住拖曳與其他時段互換">⠿</span>`;
    html += `
      <div class="list-toolbar" style="margin-bottom:6px;">
        <span class="small-muted">💡 按住 <b>⠿</b> 可拖曳互換本日時段／景點順序</span>
        ${!hasEvening ? `<button type="button" id="addEveningSlotBtn" class="jr-edit-toggle" style="flex-shrink:0;">＋ 晚上</button>` : ""}
      </div>
    `;
    html += `<div id="dayTimelineList" class="day-timeline">`;
    html += `
      <div class="slot-card ${doneMap.morning ? "is-done" : ""} ${slotFolded("morning") ? "is-folded is-collapsed" : ""}" data-slot-key="morning" data-slot-label="🌅 早上">
        <div class="slot-head"><div class="slot-title-group">${slotHandle("morning")}<span class="slot-label" data-slot-fold="morning">🌅 早上 <span class="cc-chevron" style="width:16px;height:16px;font-size:11px;">▾</span></span></div>${doneBtn("morning")}</div>
        <div class="slot-content-wrap">
          ${slots.morningTransit ? `<div class="transit-bar"><strong>🚆 交通</strong>${escapeHtml(slots.morningTransit)}</div>` : ""}
          <p class="slot-body">${escapeHtml(slots.morningPlan || "（尚未填寫，點右上角 ✏️ 編輯）")}</p>
          ${slotEditorHtml("morning")}
        </div>
      </div>
    `;
    html += `
      <div class="meal-card ${doneMap.lunch ? "is-done" : ""} ${slotFolded("lunch") ? "is-folded is-collapsed" : ""}" data-slot-key="lunch" data-slot-label="🍜 午餐">
        <div class="meal-top"><div class="slot-title-group">${slotHandle("lunch")}<div class="meal-title" data-slot-fold="lunch">🍜 午餐 <span class="cc-chevron" style="width:16px;height:16px;font-size:11px;">▾</span></div></div>${doneBtn("lunch")}</div>
        <div class="meal-content-wrap">
          <div class="meal-text">${escapeHtml(slots.lunch || "尚未安排")}</div>
          ${slotEditorHtml("lunch")}
          ${mealPlacesHtml(["早餐", "午餐"])}
        </div>
      </div>
    `;
    html += `
      <div class="slot-card ${doneMap.afternoon ? "is-done" : ""} ${slotFolded("afternoon") ? "is-folded is-collapsed" : ""}" data-slot-key="afternoon" data-slot-label="☀️ 下午">
        <div class="slot-head"><div class="slot-title-group">${slotHandle("afternoon")}<span class="slot-label" data-slot-fold="afternoon">☀️ 下午 <span class="cc-chevron" style="width:16px;height:16px;font-size:11px;">▾</span></span></div>${doneBtn("afternoon")}</div>
        <div class="slot-content-wrap">
          ${slots.afternoonTransit ? `<div class="transit-bar"><strong>🚆 交通</strong>${escapeHtml(slots.afternoonTransit)}</div>` : ""}
          <p class="slot-body">${escapeHtml(slots.afternoonPlan || "（尚未填寫，點右上角 ✏️ 編輯）")}</p>
          ${slotEditorHtml("afternoon")}
          ${mealPlacesHtml(["下午茶"])}
        </div>
      </div>
    `;
    html += `
      <div class="meal-card ${doneMap.dinner ? "is-done" : ""} ${slotFolded("dinner") ? "is-folded is-collapsed" : ""}" data-slot-key="dinner" data-slot-label="🍻 晚餐">
        <div class="meal-top"><div class="slot-title-group">${slotHandle("dinner")}<div class="meal-title" data-slot-fold="dinner">🍻 晚餐 <span class="cc-chevron" style="width:16px;height:16px;font-size:11px;">▾</span></div></div>${doneBtn("dinner")}</div>
        <div class="meal-content-wrap">
          <div class="meal-text">${escapeHtml(slots.dinner || "尚未安排")}</div>
          ${slotEditorHtml("dinner")}
          ${mealPlacesHtml(["晚餐", "宵夜"])}
        </div>
      </div>
    `;
    if (hasEvening) {
      html += `
        <div class="slot-card ${doneMap.evening ? "is-done" : ""} ${slotFolded("evening") ? "is-folded is-collapsed" : ""}" data-slot-key="evening" data-slot-label="🌙 晚上">
          <div class="slot-head"><div class="slot-title-group">${slotHandle("evening")}<span class="slot-label" data-slot-fold="evening">🌙 晚上 <span class="cc-chevron" style="width:16px;height:16px;font-size:11px;">▾</span></span></div>${doneBtn("evening")}</div>
          <div class="slot-content-wrap">
            ${slots.eveningTransit ? `<div class="transit-bar"><strong>🚆 交通</strong>${escapeHtml(slots.eveningTransit)}</div>` : ""}
            <p class="slot-body">${escapeHtml(slots.eveningPlan || "")}</p>
            ${slotEditorHtml("evening")}
          </div>
        </div>
      `;
    }
    html += `</div>`;

    // Bound Day Attractions / Places (non-meal places assigned to this day — draggable to swap order!)
    const daySpots = dayPlaces.filter(p => !["早餐", "午餐", "下午茶", "晚餐", "宵夜"].includes(p.meal));
    if (daySpots.length) {
      const spotsCol = isCollapsed("daysec::dayspots", false);
      html += `
        <div class="card ${spotsCol ? "is-collapsed" : ""}" style="padding:12px 14px;">
          <div class="sec-card-toggle" data-daysec-toggle="daysec::dayspots" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <span style="font-size:13px;font-weight:800;">📍 本日已排定景點（${daySpots.length}）</span>
            <div style="display:flex;align-items:center;gap:4px;">
              <button type="button" id="goDayPlacesTabBtn" class="jr-edit-toggle">管理 ↗</button>
              <span class="cc-chevron">▾</span>
            </div>
          </div>
          <div class="sec-card-body">
            ${daySpots.length >= 2 ? `<div class="small-muted" style="margin-top:6px;">按住 <b>⠿</b> 可拖曳互換本日景點順序（同步更新景點分頁）</div>` : ""}
            <div id="daySpotsList">
              ${daySpots.map(p => {
                const href = (p.url && p.url.trim()) ? p.url.trim() : mapUrl(`${p.name} ${p.city || ""}`);
                const stCls = (p.visit_status === "已訂位" || p.visit_status === "已造訪") ? "badge-teal" : "badge-amber";
                return `
                  <div class="custom-stop-row day-spot-row" data-place-id="${p.id}" data-place-label="${escapeHtml(p.name)}">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                      <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;">
                        ${daySpots.length >= 2 ? `<span class="drag-handle drag-handle-sm spot-drag-handle" title="按住拖曳互換順序">⠿</span>` : ""}
                        <div style="min-width:0;flex:1;">
                          <div style="font-size:13.5px;font-weight:700;display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
                            ${p.visit_time ? `<span class="badge badge-navy" style="font-size:10.5px;padding:1px 6px;">${escapeHtml(p.visit_time)}</span>` : ""}
                            <span>${escapeHtml(PLACE_CAT_ICONS[p.category] || "📍")} ${escapeHtml(p.name)}</span>
                          </div>
                          ${p.note ? `<div class="small-muted" style="margin-top:2px;">${escapeHtml(p.note)}</div>` : ""}
                        </div>
                      </div>
                      <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
                        <span class="badge ${stCls}" style="font-size:10.5px;padding:1px 6px;">${escapeHtml(p.visit_status)}</span>
                        <a class="map-chip" style="padding:2px 7px;font-size:11px;" target="_blank" rel="noopener" href="${escapeHtml(href)}">🗺️</a>
                      </div>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        </div>
      `;
    }

    // Custom Stops (compact, collapsed by default when empty; supports drag-to-reorder!)
    const stops = Array.isArray(d.custom_stops) ? d.custom_stops : [];
    const stopsCol = isCollapsed("daysec::stops", stops.length === 0) && !editingStopKey;
    html += `
      <div class="card ${stopsCol ? "is-collapsed" : ""}" style="padding:12px 14px;">
        <div class="sec-card-toggle" data-daysec-toggle="daysec::stops" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="font-size:13px;font-weight:800;">📌 本日臨時加點行程${stops.length ? `（${stops.length}）` : ""}</span>
          <div style="display:flex;align-items:center;gap:4px;">
            <button type="button" id="dayStopToggleBtn" class="jr-edit-toggle">➕ 加點</button>
            <span class="cc-chevron">▾</span>
          </div>
        </div>
        <div class="sec-card-body">
        ${stops.length >= 2 && !editingStopKey ? `<div class="small-muted" style="margin-top:6px;">按住 <b>⠿</b> 可拖曳調整順序</div>` : ""}
        <div id="dayStopsList">
        ${stops.map(st => {
          if (editingStopKey === `${d.id}::${st.id}`) {
            return `
              <div class="inline-edit-box">
                <div class="form-row-2">
                  <input id="editStopTime" class="jr-input" type="text" value="${escapeHtml(st.time || "")}" placeholder="時間" />
                  <input id="editStopTitle" class="jr-input" type="text" value="${escapeHtml(st.title || "")}" placeholder="地點" />
                </div>
                <input id="editStopNote" class="jr-input" type="text" value="${escapeHtml(st.note || "")}" placeholder="備註" />
                <div class="inline-edit-actions">
                  <button type="button" class="btn-save-sm" data-save-stop="${st.id}">💾 儲存</button>
                  <button type="button" class="btn-cancel-sm" data-cancel-stop>取消</button>
                </div>
              </div>
            `;
          }
          return `
            <div class="custom-stop-row ${st.done ? "done" : ""}" data-stop-id="${st.id}">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
                ${stops.length >= 2 && !editingStopKey ? `<span class="drag-handle drag-handle-sm stop-drag-handle" title="按住拖曳調整順序">⠿</span>` : ""}
                <label style="display:flex;align-items:flex-start;gap:8px;flex:1;min-width:0;cursor:pointer;">
                  <input type="checkbox" data-toggle-stop="${st.id}" ${st.done ? "checked" : ""} style="margin-top:3px;accent-color:var(--teal);width:17px;height:17px;" />
                  <div style="min-width:0;">
                    <div class="cs-title" style="font-size:13.5px;font-weight:700;">
                      ${st.time ? `<span class="badge badge-navy" style="font-size:10.5px;padding:1px 6px;margin-right:4px;">${escapeHtml(st.time)}</span>` : ""}${escapeHtml(st.title)}
                    </div>
                    ${st.note ? `<div class="small-muted">${escapeHtml(st.note)}</div>` : ""}
                  </div>
                </label>
                <div style="display:flex;align-items:center;gap:2px;">
                  <a class="map-chip" style="padding:2px 7px;font-size:11px;" target="_blank" rel="noopener" href="${mapUrl(st.title + " " + (d.loc_name || ""))}">🗺️</a>
                  <button type="button" class="del-btn" data-edit-stop="${st.id}">✏️</button>
                  <button type="button" class="del-btn" data-del-stop="${st.id}">✕</button>
                </div>
              </div>
            </div>
          `;
        }).join("")}
        </div>
        <div id="dayStopPanel" class="link-add-panel">
          <div class="form-row-2">
            <input id="newStopTime" class="jr-input" type="text" placeholder="時間（例：15:30）" />
            <input id="newStopTitle" class="jr-input" type="text" placeholder="地點或活動名稱" />
          </div>
          <div class="add-row" style="margin-top:0;">
            <input id="newStopNote" class="jr-input" type="text" placeholder="備註（選填）" />
            <button type="button" id="newStopAddBtn" class="add-btn">加入</button>
          </div>
        </div>
        </div>
      </div>
    `;

    // Unified Bottom Day Toolbox Card (Maps | Links | Docs | Note — replaces 4 separate stacked cards!)
    const curatedLinks = Array.isArray(d.links) ? d.links : [];
    const customLinks = Array.isArray(d.custom_links) ? d.custom_links : [];
    let editLinkKind = null, editLinkIdx = -1, editLinkObj = null;
    if (editingLinkKey && editingLinkKey.startsWith(d.id + "::")) {
      const parts = editingLinkKey.split("::");
      editLinkKind = parts[1];
      editLinkIdx = Number(parts[2]);
      editLinkObj = editLinkKind === "curated" ? curatedLinks[editLinkIdx] : customLinks[editLinkIdx];
      activeToolboxTab = "links";
    }
    const dayMaps = Array.isArray(d.maps) ? d.maps : [];
    const mapCount = dayMaps.length + (trip.hotel_url ? 1 : 0);
    const linkCount = curatedLinks.length + customLinks.length;
    const tbCol = isCollapsed("daysec::toolbox", false) && !editLinkObj;

    html += `
      <div class="card day-toolbox ${tbCol ? "is-collapsed" : ""}">
        <div class="sec-card-toggle" data-daysec-toggle="daysec::toolbox" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="font-size:13.5px;font-weight:800;color:var(--navy);">🧰 本日工具箱（導航・連結・憑證・筆記）</span>
          <span class="cc-chevron">▾</span>
        </div>
        <div class="sec-card-body">
          <div class="toolbox-tabs" role="tablist">
            <button type="button" class="toolbox-tab-btn ${activeToolboxTab === "maps" ? "active" : ""}" data-tb-tab="maps">📍 導航${mapCount ? `(${mapCount})` : ""}</button>
            <button type="button" class="toolbox-tab-btn ${activeToolboxTab === "links" ? "active" : ""}" data-tb-tab="links">🔗 連結${linkCount ? `(${linkCount})` : ""}</button>
            <button type="button" class="toolbox-tab-btn ${activeToolboxTab === "docs" ? "active" : ""}" data-tb-tab="docs">📁 憑證${dayDocs.length ? `(${dayDocs.length})` : ""}</button>
            <button type="button" class="toolbox-tab-btn ${activeToolboxTab === "note" ? "active" : ""}" data-tb-tab="note">📝 筆記${d.note ? "●" : ""}</button>
          </div>

          <div class="toolbox-pane ${activeToolboxTab === "maps" ? "active" : ""}" data-tb-pane="maps">
            ${dayMaps.length >= 2 ? `<div class="small-muted" style="margin-bottom:6px;">按住 <b>⠿</b> 可拖曳互換導航景點順序</div>` : ""}
            <div class="map-chips" style="margin-top:0;">
              ${trip.hotel_url ? `<a class="map-chip hotel-chip" target="_blank" rel="noopener" href="${escapeHtml(trip.hotel_url)}">🏨 回飯店 (Maps)</a>` : ""}
              <span id="dayMapsSortable" class="map-chips-sortable">
                ${dayMaps.map((m, mi) => dayMaps.length >= 2
                  ? `<span class="map-chip map-chip-draggable" data-map-idx="${mi}" data-map-label="${escapeHtml(m)}"><span class="drag-handle drag-handle-xs map-drag-handle" title="按住拖曳互換順序">⠿</span><a target="_blank" rel="noopener" href="${mapUrl(m)}" style="color:inherit;text-decoration:none;">🗺️ ${escapeHtml(m)}</a></span>`
                  : `<a class="map-chip" target="_blank" rel="noopener" href="${mapUrl(m)}">🗺️ ${escapeHtml(m)}</a>`
                ).join("")}
              </span>
              ${!mapCount ? `<span class="small-muted">尚未設定本日導航景點，可點上方「✏️ 編輯當日」加入。</span>` : ""}
            </div>
            <div style="margin-top:9px;text-align:right;">
              <button type="button" id="tbOpenTripMapBtn" class="jr-edit-toggle" style="background:var(--navy-soft);color:var(--navy);">🗺️ 開啟本趟互動地圖圖層 ↗</button>
            </div>
          </div>

          <div class="toolbox-pane ${activeToolboxTab === "links" ? "active" : ""}" data-tb-pane="links">
            <div class="map-chips" style="margin-top:0;">
              ${curatedLinks.map((lk, ci) => `
                <span class="map-chip link-chip" style="padding-right:5px;">
                  <a target="_blank" rel="noopener" href="${escapeHtml(lk.url)}" style="color:inherit;text-decoration:none;">${escapeHtml(lk.label)} ↗</a>
                  <button type="button" class="link-del" data-edit-link="curated::${ci}">✏️</button>
                  <button type="button" class="link-del" data-del-link="curated::${ci}">✕</button>
                </span>
              `).join("")}
              ${customLinks.map((lk, ci) => `
                <span class="map-chip link-chip" style="padding-right:5px;">
                  <a target="_blank" rel="noopener" href="${escapeHtml(lk.url)}" style="color:inherit;text-decoration:none;">🔗 ${escapeHtml(lk.label)} ↗</a>
                  <button type="button" class="link-del" data-edit-link="custom::${ci}">✏️</button>
                  <button type="button" class="link-del" data-del-link="custom::${ci}">✕</button>
                </span>
              `).join("")}
              ${!linkCount ? `<span class="small-muted">本日尚無連結，點下方即可新增官網、時刻表或預約網址。</span>` : ""}
            </div>
            ${editLinkObj ? `
              <div class="inline-edit-box">
                <input id="editLinkLabel" class="jr-input" type="text" value="${escapeHtml(editLinkObj.label)}" style="margin-bottom:6px;" />
                <input id="editLinkUrl" class="jr-input" type="url" value="${escapeHtml(editLinkObj.url)}" />
                <div class="inline-edit-actions">
                  <button type="button" id="saveEditLinkBtn" class="btn-save-sm">💾 儲存連結</button>
                  <button type="button" id="cancelEditLinkBtn" class="btn-cancel-sm">取消</button>
                </div>
              </div>
            ` : ""}
            <div style="margin-top:8px;text-align:right;">
              <button type="button" id="dayLinkToggleBtn" class="jr-edit-toggle">➕ 新增連結</button>
            </div>
            <div id="dayLinkPanel" class="link-add-panel">
              <input id="customLinkLabel" class="jr-input" type="text" placeholder="連結名稱" style="margin-bottom:6px;" />
              <div class="add-row" style="margin-top:0;">
                <input id="customLinkUrl" class="jr-input" type="url" placeholder="https://..." />
                <button type="button" id="customLinkAddBtn" class="add-btn">加入</button>
              </div>
            </div>
          </div>

          <div class="toolbox-pane ${activeToolboxTab === "docs" ? "active" : ""}" data-tb-pane="docs">
            ${dayDocs.length ? dayDocs.map(doc => {
              const dm = parseDocMeta(doc);
              return `
                <div class="jr-ref-row confirmed">
                  <div style="min-width:0;flex:1;">
                    <div style="font-weight:700;">${escapeHtml(dm.docType.split(" ")[0])} ${escapeHtml(doc.name)}</div>
                    <div class="jr-ref-sub">${doc.visit_time ? `代號：${escapeHtml(doc.visit_time)}` : escapeHtml(dm.docType)}${doc.note ? "・" + escapeHtml(doc.note) : ""}</div>
                  </div>
                  <button type="button" class="jr-edit-toggle" style="background:var(--teal-soft);color:var(--teal);" data-day-doc-open="${doc.id}">${dm.fileKind === "pdf" ? "📄 檢視" : "🔍 出示"}</button>
                </div>
              `;
            }).join("") : `<div class="small-muted" style="padding:4px 0;">這一天尚未綁定專屬門票或確認信（本趟資料夾共有 ${allTripDocs.length} 份憑證）。</div>`}
            <div style="margin-top:8px;text-align:right;">
              <button type="button" id="goDocsTabBtn" class="jr-edit-toggle" style="background:var(--teal-soft);color:var(--teal);">📁 開啟完整電子資料夾 ↗</button>
            </div>
          </div>

          <div class="toolbox-pane ${activeToolboxTab === "note" ? "active" : ""} note-box" data-tb-pane="note">
            <textarea id="dayNoteInput" style="margin-top:0;" placeholder="可記錄集合時間、臨時想法或戰利品清單（自動同步雲端）...">${escapeHtml(d.note || "")}</textarea>
          </div>
        </div>
      </div>
    `;

    container.innerHTML = html;

    // Bindings
    document.getElementById("heroWeatherBtn").addEventListener("click", () => switchTripTab("more", "weather"));
    const heroHotelSet = document.getElementById("heroHotelSetBtn");
    if (heroHotelSet) heroHotelSet.addEventListener("click", () => switchTripTab("more", "settings"));
    document.getElementById("heroMapBtn").addEventListener("click", () => {
      if (isCollapsed("tripMap::card", false)) toggleCollapsed("tripMap::card", false);
      switchTripTab("places");
    });
    document.getElementById("heroDocsBtn").addEventListener("click", () => switchTripTab("more", "docs"));
    document.getElementById("heroJpBtn").addEventListener("click", () => switchTripTab("more", "jpcards"));
    const goBk = document.getElementById("goBkTabBtn");
    if (goBk) goBk.addEventListener("click", (e) => {
      e.stopPropagation();
      syncDayFormDefaults({ forceDate: d.day_date, only: "nb" });
      switchTripTab("bookings");
    });
    const goDocsBtn = document.getElementById("goDocsTabBtn");
    if (goDocsBtn) goDocsBtn.addEventListener("click", () => {
      syncDayFormDefaults({ forceDate: d.day_date, only: "doc" });
      switchTripTab("more", "docs");
    });
    const tbOpenMapBtn = document.getElementById("tbOpenTripMapBtn");
    if (tbOpenMapBtn) tbOpenMapBtn.addEventListener("click", () => {
      if (isCollapsed("tripMap::card", false)) toggleCollapsed("tripMap::card", false);
      switchTripTab("places");
    });
    container.querySelectorAll("[data-tb-tab]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeToolboxTab = btn.dataset.tbTab;
        container.querySelectorAll("[data-tb-tab]").forEach(b => b.classList.toggle("active", b === btn));
        container.querySelectorAll("[data-tb-pane]").forEach(p => p.classList.toggle("active", p.dataset.tbPane === activeToolboxTab));
      });
    });
    container.querySelectorAll("[data-daysec-toggle]").forEach(el => {
      el.addEventListener("click", () => {
        toggleCollapsed(el.dataset.daysecToggle, false);
        renderDayContent();
      });
    });
    container.querySelectorAll("[data-slot-fold]").forEach(el => {
      el.addEventListener("click", () => {
        toggleCollapsed(`dayslot::${d.id}::${el.dataset.slotFold}`, false);
        renderDayContent();
      });
    });
    container.querySelectorAll("[data-day-doc-open]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = allTripDocs.find(x => x.id === btn.dataset.dayDocOpen);
        if (target) openDocOverlay(target);
      });
    });

    const jumpTodayBtn = document.getElementById("jumpToTodayBtn");
    if (jumpTodayBtn) {
      jumpTodayBtn.addEventListener("click", () => {
        if (todayIdx >= 0) {
          selectedDayIdx = todayIdx;
          editingDayPanel = false;
          editingSlotKey = null;
          editingStopKey = null;
          editingLinkKey = null;
          renderDayStrip();
          renderDayContent();
          syncDayFormDefaults({ forceDate: todayIso });
          showToast(`已跳至今日行程 (${fmtShortDate(todayIso)}) ✓`);
        }
      });
    }
    const openSwapBtn = document.getElementById("openSwapDaysBtn");
    if (openSwapBtn) {
      openSwapBtn.addEventListener("click", () => openSwapDaysModal(selectedDayIdx));
    }
    const addEveningBtn = document.getElementById("addEveningSlotBtn");
    if (addEveningBtn) {
      addEveningBtn.addEventListener("click", () => {
        editingSlotKey = "evening";
        renderDayContent();
      });
    }
    const goDayPlacesBtn = document.getElementById("goDayPlacesTabBtn");
    if (goDayPlacesBtn) {
      goDayPlacesBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        tpFilter = d.day_date;
        syncDayFormDefaults({ forceDate: d.day_date, only: "tp" });
        switchTripTab("places");
      });
    }

    document.getElementById("toggleEditDayBtn").addEventListener("click", () => {
      editingDayPanel = !editingDayPanel;
      renderDayContent();
    });
    const saveDayBtn = document.getElementById("saveEditDayBtn");
    if (saveDayBtn) {
      saveDayBtn.addEventListener("click", async () => {
        const edDateEl = document.getElementById("edDayDate");
        const nextDate = (edDateEl && edDateEl.value ? edDateEl.value.trim() : d.day_date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
          showToast("請選擇有效的日期格式 (YYYY-MM-DD)");
          return;
        }
        const dateChanged = nextDate !== d.day_date;
        if (dateChanged && days.some(x => x.id !== d.id && x.day_date === nextDate)) {
          showToast(`${fmtShortDate(nextDate)} 已有行程！若要對調兩天請點「⇄ 互換」`);
          return;
        }
        const latVal = parseFloat(document.getElementById("edLat").value);
        const lonVal = parseFloat(document.getElementById("edLon").value);
        const nextSlots = {
          morningTransit: document.getElementById("edMT").value.trim(),
          morningPlan: document.getElementById("edMP").value.trim(),
          lunch: document.getElementById("edLunch").value.trim(),
          afternoonTransit: document.getElementById("edAT").value.trim(),
          afternoonPlan: document.getElementById("edAP").value.trim(),
          dinner: document.getElementById("edDinner").value.trim(),
          eveningTransit: document.getElementById("edET").value.trim(),
          eveningPlan: document.getElementById("edEP").value.trim()
        };
        if (d.slots && Array.isArray(d.slots._placeOrder)) {
          nextSlots._placeOrder = d.slots._placeOrder.slice();
        }
        const patch = {
          theme: document.getElementById("edTheme").value.trim(),
          pass_tag: document.getElementById("edPassTag").value.trim(),
          loc_name: document.getElementById("edLocName").value.trim(),
          loc_lat: isNaN(latVal) ? null : latVal,
          loc_lon: isNaN(lonVal) ? null : lonVal,
          tip: document.getElementById("edTip").value.trim(),
          maps: document.getElementById("edMaps").value.split(/[,，]/).map(s => s.trim()).filter(Boolean),
          slots: nextSlots
        };
        if (dateChanged) patch.day_date = nextDate;
        const oldDate = d.day_date;
        const needWeatherReload = dateChanged
          || patch.loc_name !== (d.loc_name || "")
          || patch.loc_lat !== (d.loc_lat ?? null)
          || patch.loc_lon !== (d.loc_lon ?? null);
        try {
          await DB.updateDay(d.id, patch);
          let movedSummary = "";
          if (dateChanged) {
            const moved = await cascadeDateRename(activeTripId, new Map([[oldDate, nextDate]]));
            await syncTripDateSpanAndIndices(activeTripId);
            const totalMoved = moved.places + moved.bookings + moved.docs + moved.expenses;
            if (totalMoved > 0) movedSummary = `，並同步更新 ${totalMoved} 筆綁定資料`;
            if (nextDate < todayIso && isHidePastDaysEnabled()) {
              pref.hidePastDays = false;
              savePref();
            }
          }
          refreshAllAfterDayChange(nextDate, { reloadWeather: needWeatherReload });
          showToast(dateChanged ? `已改為 ${fmtShortDate(nextDate)}${movedSummary} ✓` : "已儲存本日行程並同步各分頁 ✓");
        } catch (err) { showToast("儲存失敗：" + err.message); }
      });
    }
    const cancelDayBtn = document.getElementById("cancelEditDayBtn");
    if (cancelDayBtn) cancelDayBtn.addEventListener("click", () => { editingDayPanel = false; renderDayContent(); });
    const delDayBtn = document.getElementById("deleteThisDayBtn");
    if (delDayBtn) {
      delDayBtn.addEventListener("click", async () => {
        const boundPlaces = getTripPlaces(activeTripId).filter(p => p.day_date === d.day_date).length;
        const boundBookings = getTripBookings(activeTripId).filter(b => b.day_date === d.day_date).length;
        const boundDocs = getTripDocs(activeTripId).filter(doc => doc.day_date === d.day_date).length;
        const totalBound = boundPlaces + boundBookings + boundDocs;
        const extraMsg = totalBound
          ? `\n\n此日已綁定 ${boundPlaces} 筆景點、${boundBookings} 筆交通、${boundDocs} 份憑證，刪除後將自動轉為備用／不限日期。`
          : "";
        if (!confirm(`確定要刪除 ${d.day_date} 這一天的行程嗎？${extraMsg}`)) return;
        try {
          const oldDate = d.day_date;
          await DB.deleteDay(d.id);
          if (totalBound) {
            await cascadeDateRename(activeTripId, new Map([[oldDate, null]]), { includeExpenses: false });
          }
          await syncTripDateSpanAndIndices(activeTripId);
          selectedDayIdx = Math.max(0, selectedDayIdx - 1);
          refreshAllAfterDayChange();
          showToast(totalBound ? "已刪除該日行程，綁定項目已轉為備用 ✓" : "已刪除該日行程並同步各分頁 ✓");
        } catch (err) { showToast("刪除失敗：" + err.message); }
      });
    }

    // Bind per-slot inline editors
    container.querySelectorAll("[data-slot-edit]").forEach(btn => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.slotEdit;
        editingSlotKey = (editingSlotKey === k) ? null : k;
        renderDayContent();
      });
    });
    container.querySelectorAll("[data-slot-cancel]").forEach(btn => {
      btn.addEventListener("click", () => { editingSlotKey = null; renderDayContent(); });
    });
    container.querySelectorAll("[data-slot-save]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const k = btn.dataset.slotSave;
        const nextSlots = Object.assign({}, d.slots || {});
        const planEl = document.getElementById("esPlan");
        const transitEl = document.getElementById("esTransit");
        if (k === "lunch" || k === "dinner") {
          nextSlots[k] = planEl ? planEl.value.trim() : "";
        } else {
          nextSlots[k + "Transit"] = transitEl ? transitEl.value.trim() : "";
          nextSlots[k + "Plan"] = planEl ? planEl.value.trim() : "";
        }
        try {
          await DB.updateDay(d.id, { slots: nextSlots });
          editingSlotKey = null;
          renderDayContent();
          showToast("已儲存此時段行程 ✓");
        } catch (err) { showToast("儲存失敗：" + (err.message || err)); }
      });
    });

    container.querySelectorAll(".photo-card").forEach(card => {
      const p = d.photos[Number(card.dataset.photoIdx)];
      const img = card.querySelector("img");
      img.addEventListener("error", () => { card.innerHTML = `<div class="photo-fallback"><span style="font-size:26px;">${p.emoji || "📷"}</span><span>${escapeHtml(p.caption)}</span></div>`; });
      card.addEventListener("click", () => { if (card.querySelector("img")) openLightbox(p.url, p.caption); });
    });

    container.querySelectorAll("[data-slot-done]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const nextDone = Object.assign({}, d.done_slots || {});
        nextDone[btn.dataset.slotDone] = !nextDone[btn.dataset.slotDone];
        try { await DB.updateDay(d.id, { done_slots: nextDone }); renderDayContent(); } catch (err) { showToast("更新失敗"); }
      });
    });

    // Stops
    document.getElementById("dayStopToggleBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      if (isCollapsed("daysec::stops", false)) {
        toggleCollapsed("daysec::stops", false);
        renderDayContent();
        const p = document.getElementById("dayStopPanel");
        if (p) p.classList.add("open");
        const b = document.getElementById("dayStopToggleBtn");
        if (b) b.textContent = "收起";
        return;
      }
      const open = document.getElementById("dayStopPanel").classList.toggle("open");
      document.getElementById("dayStopToggleBtn").textContent = open ? "收起" : "➕ 加點";
    });
    document.getElementById("newStopAddBtn").addEventListener("click", async () => {
      const title = document.getElementById("newStopTitle").value.trim();
      if (!title) { showToast("請輸入地點名稱"); return; }
      const next = (d.custom_stops || []).concat([{ id: "st_" + Date.now(), time: document.getElementById("newStopTime").value.trim(), title, note: document.getElementById("newStopNote").value.trim(), done: false }]);
      await DB.updateDay(d.id, { custom_stops: next });
      renderDayContent();
      showToast("已插入臨時行程 ✓");
    });
    container.querySelectorAll("[data-toggle-stop]").forEach(cb => {
      cb.addEventListener("change", async () => {
        const next = (d.custom_stops || []).map(x => x.id === cb.dataset.toggleStop ? Object.assign({}, x, { done: cb.checked }) : x);
        await DB.updateDay(d.id, { custom_stops: next });
        renderDayContent();
      });
    });
    container.querySelectorAll("[data-edit-stop]").forEach(btn => btn.addEventListener("click", () => { editingStopKey = `${d.id}::${btn.dataset.editStop}`; renderDayContent(); }));
    container.querySelectorAll("[data-cancel-stop]").forEach(btn => btn.addEventListener("click", () => { editingStopKey = null; renderDayContent(); }));
    container.querySelectorAll("[data-save-stop]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const title = document.getElementById("editStopTitle").value.trim();
        if (!title) { showToast("名稱不能為空"); return; }
        const next = (d.custom_stops || []).map(x => x.id === btn.dataset.saveStop ? Object.assign({}, x, { time: document.getElementById("editStopTime").value.trim(), title, note: document.getElementById("editStopNote").value.trim() }) : x);
        editingStopKey = null;
        await DB.updateDay(d.id, { custom_stops: next });
        renderDayContent();
        showToast("已更新臨時行程 ✓");
      });
    });
    container.querySelectorAll("[data-del-stop]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const next = (d.custom_stops || []).filter(x => x.id !== btn.dataset.delStop);
        await DB.updateDay(d.id, { custom_stops: next });
        renderDayContent();
      });
    });

    // Links
    document.getElementById("dayLinkToggleBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      const open = document.getElementById("dayLinkPanel").classList.toggle("open");
      document.getElementById("dayLinkToggleBtn").textContent = open ? "收起" : "➕ 新增連結";
    });
    document.getElementById("customLinkAddBtn").addEventListener("click", async () => {
      const label = document.getElementById("customLinkLabel").value.trim();
      let url = document.getElementById("customLinkUrl").value.trim();
      if (!label || !url) { showToast("請輸入名稱與網址"); return; }
      if (!/^https?:\/\//i.test(url)) url = "https://" + url;
      const next = (d.custom_links || []).concat([{ label, url }]);
      await DB.updateDay(d.id, { custom_links: next });
      renderDayContent();
      showToast("已新增連結 ✓");
    });
    container.querySelectorAll("[data-edit-link]").forEach(btn => btn.addEventListener("click", () => { editingLinkKey = `${d.id}::${btn.dataset.editLink}`; renderDayContent(); }));
    const cancelLk = document.getElementById("cancelEditLinkBtn");
    if (cancelLk) cancelLk.addEventListener("click", () => { editingLinkKey = null; renderDayContent(); });
    const saveLk = document.getElementById("saveEditLinkBtn");
    if (saveLk) {
      saveLk.addEventListener("click", async () => {
        const label = document.getElementById("editLinkLabel").value.trim();
        let url = document.getElementById("editLinkUrl").value.trim();
        if (!label || !url) { showToast("名稱與網址不能為空"); return; }
        if (!/^https?:\/\//i.test(url)) url = "https://" + url;
        if (editLinkKind === "curated") {
          const next = (d.links || []).slice();
          next[editLinkIdx] = { label, url };
          editingLinkKey = null;
          await DB.updateDay(d.id, { links: next });
        } else {
          const next = (d.custom_links || []).slice();
          next[editLinkIdx] = { label, url };
          editingLinkKey = null;
          await DB.updateDay(d.id, { custom_links: next });
        }
        renderDayContent();
        showToast("已更新連結 ✓");
      });
    }
    container.querySelectorAll("[data-del-link]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const [kind, idxStr] = String(btn.dataset.delLink).split("::");
        const idx = Number(idxStr);
        editingLinkKey = null;
        if (kind === "curated") {
          const next = (d.links || []).slice();
          next.splice(idx, 1);
          await DB.updateDay(d.id, { links: next });
        } else {
          const next = (d.custom_links || []).slice();
          next.splice(idx, 1);
          await DB.updateDay(d.id, { custom_links: next });
        }
        renderDayContent();
        showToast("已刪除連結");
      });
    });

    // Intraday Drag-to-Swap: Timeline Slots (早上 / 午餐 / 下午 / 晚餐 / 晚上)
    const timelineEl = document.getElementById("dayTimelineList");
    if (timelineEl && !editingSlotKey) {
      attachPointerSwap(timelineEl, {
        itemSelector: "[data-slot-key]",
        handleSelector: ".slot-drag-handle",
        getLabel: (el) => el.dataset.slotLabel || el.dataset.slotKey,
        verticalOnly: true,
        onSwap: async (fromEl, toEl) => {
          const kA = fromEl.dataset.slotKey;
          const kB = toEl.dataset.slotKey;
          if (!kA || !kB || kA === kB) return;
          const isMeal = (k) => k === "lunch" || k === "dinner";
          const nextSlots = Object.assign({}, d.slots || {});
          const nextDone = Object.assign({}, d.done_slots || {});

          if (!isMeal(kA) && !isMeal(kB)) {
            const tmpT = nextSlots[kA + "Transit"] || "";
            const tmpP = nextSlots[kA + "Plan"] || "";
            nextSlots[kA + "Transit"] = nextSlots[kB + "Transit"] || "";
            nextSlots[kA + "Plan"] = nextSlots[kB + "Plan"] || "";
            nextSlots[kB + "Transit"] = tmpT;
            nextSlots[kB + "Plan"] = tmpP;
          } else if (isMeal(kA) && isMeal(kB)) {
            const tmp = nextSlots[kA] || "";
            nextSlots[kA] = nextSlots[kB] || "";
            nextSlots[kB] = tmp;
          } else {
            const actKey = isMeal(kA) ? kB : kA;
            const mealKey = isMeal(kA) ? kA : kB;
            const tmpP = nextSlots[actKey + "Plan"] || "";
            nextSlots[actKey + "Plan"] = nextSlots[mealKey] || "";
            nextSlots[mealKey] = tmpP;
          }

          const tmpDone = !!nextDone[kA];
          nextDone[kA] = !!nextDone[kB];
          nextDone[kB] = tmpDone;

          try {
            await DB.updateDay(d.id, { slots: nextSlots, done_slots: nextDone });
            renderDayContent();
            showToast(`已互換「${fromEl.dataset.slotLabel}」與「${toEl.dataset.slotLabel}」行程 ✓`);
          } catch (err) {
            showToast("互換失敗：" + (err.message || err));
          }
        }
      });
    }

    // Intraday Drag-to-Swap: Bound Day Spots (non-meal places assigned to this day)
    const daySpotsEl = document.getElementById("daySpotsList");
    if (daySpotsEl && daySpots.length >= 2) {
      attachPointerSwap(daySpotsEl, {
        itemSelector: ".day-spot-row",
        handleSelector: ".spot-drag-handle",
        getLabel: (el) => el.dataset.placeLabel || "",
        verticalOnly: true,
        onSwap: async (fromEl, toEl) => {
          await swapTwoPlaces(fromEl.dataset.placeId, toEl.dataset.placeId);
        }
      });
    }

    // Intraday Drag-to-Reorder: Custom Stops (本日臨時加點行程)
    const stopsListEl = document.getElementById("dayStopsList");
    if (stopsListEl && stops.length >= 2 && !editingStopKey) {
      attachPointerSortable(stopsListEl, {
        itemSelector: ".custom-stop-row",
        handleSelector: ".stop-drag-handle",
        onReorder: async (fromIdx, toIdx) => {
          const next = stops.slice();
          const [movedItem] = next.splice(fromIdx, 1);
          next.splice(toIdx, 0, movedItem);
          try {
            await DB.updateDay(d.id, { custom_stops: next });
            renderDayContent();
            showToast("已調整本日加點順序 ✓");
          } catch (err) { showToast("排序失敗：" + (err.message || err)); }
        }
      });
    }

    // Intraday Drag-to-Swap: Quick Navigation Map Chips (d.maps)
    const mapsSortEl = document.getElementById("dayMapsSortable");
    if (mapsSortEl && dayMaps.length >= 2) {
      attachPointerSwap(mapsSortEl, {
        itemSelector: ".map-chip-draggable",
        handleSelector: ".map-drag-handle",
        getLabel: (el) => el.dataset.mapLabel || "",
        verticalOnly: false,
        onSwap: async (fromEl, toEl, fromIdx, toIdx) => {
          const nextMaps = dayMaps.slice();
          const tmp = nextMaps[fromIdx];
          nextMaps[fromIdx] = nextMaps[toIdx];
          nextMaps[toIdx] = tmp;
          try {
            await DB.updateDay(d.id, { maps: nextMaps });
            renderDayContent();
            showToast(`已互換「${fromEl.dataset.mapLabel}」與「${toEl.dataset.mapLabel}」導航順序 ✓`);
          } catch (err) { showToast("互換失敗：" + (err.message || err)); }
        }
      });
    }

    // Note (debounced cloud save)
    let noteTimer = null;
    document.getElementById("dayNoteInput").addEventListener("input", (e) => {
      const val = e.target.value;
      clearTimeout(noteTimer);
      noteTimer = setTimeout(() => DB.updateDay(d.id, { note: val }).catch(() => {}), 900);
    });
  }

  // ---- Shared Intraday / Cross-Day Place Swap Helper ----
  async function swapTwoPlaces(idA, idB) {
    if (!idA || !idB || idA === idB) return;
    const allTripPlaces = getTripPlaces(activeTripId);
    const pA = allTripPlaces.find(x => x.id === idA);
    const pB = allTripPlaces.find(x => x.id === idB);
    if (!pA || !pB) return;

    const sameDay = (pA.day_date || "") === (pB.day_date || "");
    try {
      if (sameDay && pA.day_date) {
        // Build full current day order and swap positions of A and B
        const dayObj = (DB.store.days || []).find(d => d.trip_id === activeTripId && d.day_date === pA.day_date);
        const sameDayList = allTripPlaces.filter(x => x.day_date === pA.day_date);
        const ord = sameDayList.map(x => x.id);
        const idxA = ord.indexOf(pA.id);
        const idxB = ord.indexOf(pB.id);
        if (idxA >= 0 && idxB >= 0) {
          ord[idxA] = pB.id;
          ord[idxB] = pA.id;
        }
        // Swap explicit visit_time if either has one
        const hasTime = !!((pA.visit_time || "").trim() || (pB.visit_time || "").trim());
        if (hasTime) {
          const nextA = Object.assign({}, pA, { visit_time: pB.visit_time || "" });
          const nextB = Object.assign({}, pB, { visit_time: pA.visit_time || "" });
          await DB.upsertPlace(nextA);
          await DB.upsertPlace(nextB);
        }
        if (dayObj) {
          const nextSlots = Object.assign({}, dayObj.slots || {}, { _placeOrder: ord });
          await DB.updateDay(dayObj.id, { slots: nextSlots });
        }
        renderDayContent();
        renderTripPlaces();
        if (pref.tripTab === "places") renderTripMap(false);
        showToast(`已互換「${pA.name}」與「${pB.name}」的順序 ✓`);
      } else {
        // Cross-day (or with 備用): swap day_date (and visit_time if either has one)
        const nextA = Object.assign({}, pA, { day_date: pB.day_date || null, visit_time: pB.visit_time || "" });
        const nextB = Object.assign({}, pB, { day_date: pA.day_date || null, visit_time: pA.visit_time || "" });
        await DB.upsertPlace(nextA);
        await DB.upsertPlace(nextB);
        // Clean stale _placeOrder references on both affected days
        for (const dt of [pA.day_date, pB.day_date].filter(Boolean)) {
          const dayObj = (DB.store.days || []).find(d => d.trip_id === activeTripId && d.day_date === dt);
          if (dayObj && dayObj.slots && Array.isArray(dayObj.slots._placeOrder)) {
            const nextOrd = dayObj.slots._placeOrder.map(id => (id === pA.id ? pB.id : id === pB.id ? pA.id : id));
            await DB.updateDay(dayObj.id, { slots: Object.assign({}, dayObj.slots, { _placeOrder: nextOrd }) });
          }
        }
        renderDayContent();
        renderTripPlaces();
        if (pref.tripTab === "places") renderTripMap(true);
        const lblA = nextA.day_date ? fmtShortDate(nextA.day_date) : "備用";
        const lblB = nextB.day_date ? fmtShortDate(nextB.day_date) : "備用";
        showToast(`已互換日期：「${pA.name}」→ ${lblA}、「${pB.name}」→ ${lblB} ✓`);
      }
    } catch (err) {
      showToast("互換失敗：" + (err.message || err));
    }
  }

  // ---- Swap Entire Daily Itineraries Modal & Logic ----
  const swapDaysModal = document.getElementById("swapDaysModal");
  const swapDayASel = document.getElementById("swapDayASel");
  const swapDayBSel = document.getElementById("swapDayBSel");

  function updateSwapDaysPreview() {
    const days = getTripDays(activeTripId);
    const dayA = days.find(x => x.id === swapDayASel.value);
    const dayB = days.find(x => x.id === swapDayBSel.value);
    const prevEl = document.getElementById("swapDaysPreview");
    const confirmBtn = document.getElementById("confirmSwapDaysBtn");
    if (!dayA || !dayB || dayA.id === dayB.id) {
      prevEl.innerHTML = `<div class="small-muted" style="text-align:center;">請選擇兩個不同的日期進行互換。</div>`;
      if (confirmBtn) confirmBtn.disabled = true;
      return;
    }
    if (confirmBtn) confirmBtn.disabled = false;
    const idxA = days.indexOf(dayA) + 1;
    const idxB = days.indexOf(dayB) + 1;

    const tripPlaces = getTripPlaces(activeTripId);
    const placesCnt = tripPlaces.filter(p => p.day_date === dayA.day_date || p.day_date === dayB.day_date).length;
    const bkCnt = getTripBookings(activeTripId).filter(b => b.day_date === dayA.day_date || b.day_date === dayB.day_date).length;
    const docsCnt = getTripDocs(activeTripId).filter(doc => doc.day_date === dayA.day_date || doc.day_date === dayB.day_date).length;

    document.getElementById("swapSyncPlacesLbl").textContent = `同時互換兩日綁定的景點與餐廳（${placesCnt} 筆）`;
    document.getElementById("swapSyncBookingsLbl").textContent = `同時互換兩日綁定的交通車次／票券（${bkCnt} 筆）`;
    document.getElementById("swapSyncDocsLbl").textContent = `同時互換兩日綁定的電子憑證（${docsCnt} 份）`;

    prevEl.innerHTML = `
      <div class="swap-preview-row">
        <span class="badge badge-navy">D${idxA} ${fmtShortDate(dayA.day_date)}</span>
        <span class="swap-preview-arrow">將改為 →</span>
        <strong>${escapeHtml(dayB.theme || "未設定主題")}</strong>
      </div>
      <div class="swap-preview-row">
        <span class="badge badge-teal">D${idxB} ${fmtShortDate(dayB.day_date)}</span>
        <span class="swap-preview-arrow">將改為 →</span>
        <strong>${escapeHtml(dayA.theme || "未設定主題")}</strong>
      </div>
    `;
  }

  function openSwapDaysModal(initialDayIdx) {
    const days = getTripDays(activeTripId);
    if (days.length < 2) {
      showToast("這趟旅程至少需要 2 天行程才能互換");
      return;
    }
    const optsHtml = days.map((d, idx) =>
      `<option value="${d.id}">DAY ${idx + 1}｜${fmtShortDate(d.day_date)} (週${getDowZh(d.day_date)})｜${escapeHtml(d.theme || "未設定主題")}</option>`
    ).join("");
    swapDayASel.innerHTML = optsHtml;
    swapDayBSel.innerHTML = optsHtml;

    const aIdx = Math.max(0, Math.min(days.length - 1, Number(initialDayIdx) || 0));
    const bIdx = (aIdx + 1 < days.length) ? aIdx + 1 : 0;
    swapDayASel.value = days[aIdx].id;
    swapDayBSel.value = days[bIdx].id;
    document.getElementById("swapSyncPlaces").checked = true;
    document.getElementById("swapSyncBookings").checked = true;
    document.getElementById("swapSyncDocs").checked = true;
    document.getElementById("swapSyncPass").checked = false;
    updateSwapDaysPreview();
    swapDaysModal.classList.add("open");
  }

  async function swapTwoDays(dayIdA, dayIdB, opts = {}) {
    const days = getTripDays(activeTripId);
    const dayA = days.find(x => x.id === dayIdA);
    const dayB = days.find(x => x.id === dayIdB);
    if (!dayA || !dayB || dayA.id === dayB.id) return;

    const dateA = dayA.day_date;
    const dateB = dayB.day_date;
    const cloneVal = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
    const contentFields = [
      "theme", "loc_name", "loc_lat", "loc_lon", "stay", "tip",
      "photos", "slots", "done_slots", "custom_stops", "maps", "links", "custom_links", "note"
    ];
    if (opts.syncPass) {
      contentFields.push("pass_tag", "is_pass");
    }

    const patchA = {};
    const patchB = {};
    contentFields.forEach(f => {
      patchA[f] = cloneVal(dayB[f]);
      patchB[f] = cloneVal(dayA[f]);
    });
    if (!opts.syncPlaces) {
      // Keep each day's bound place order on its original date when places are not swapped
      if (patchA.slots) {
        if (dayA.slots && Array.isArray(dayA.slots._placeOrder)) patchA.slots._placeOrder = dayA.slots._placeOrder.slice();
        else delete patchA.slots._placeOrder;
      }
      if (patchB.slots) {
        if (dayB.slots && Array.isArray(dayB.slots._placeOrder)) patchB.slots._placeOrder = dayB.slots._placeOrder.slice();
        else delete patchB.slots._placeOrder;
      }
    }

    await DB.updateDay(dayA.id, patchA);
    await DB.updateDay(dayB.id, patchB);

    const swapDateVal = (dt) => (dt === dateA ? dateB : dt === dateB ? dateA : dt);

    if (opts.syncPlaces) {
      const matchedPlaces = getTripPlaces(activeTripId).filter(p => p.day_date === dateA || p.day_date === dateB);
      for (const p of matchedPlaces) {
        await DB.upsertPlace(Object.assign({}, p, { day_date: swapDateVal(p.day_date) }));
      }
    }
    if (opts.syncBookings) {
      const matchedBookings = getTripBookings(activeTripId).filter(b => b.day_date === dateA || b.day_date === dateB);
      for (const b of matchedBookings) {
        await DB.upsertBooking(Object.assign({}, b, { day_date: swapDateVal(b.day_date) }));
      }
    }
    if (opts.syncDocs) {
      const matchedDocs = getTripDocs(activeTripId).filter(doc => doc.day_date === dateA || doc.day_date === dateB);
      for (const doc of matchedDocs) {
        await DB.upsertPlace(Object.assign({}, doc, { day_date: swapDateVal(doc.day_date) }));
      }
    }

    // Refresh all views, day dropdown labels, map pins, and weather forecasts
    refreshAllAfterDayChange(getSelectedDayDate(activeTripId));
    showToast(`已互換 ${fmtShortDate(dateA)} 與 ${fmtShortDate(dateB)} 的行程並同步各分頁 ✓`);
  }

  swapDayASel.addEventListener("change", updateSwapDaysPreview);
  swapDayBSel.addEventListener("change", updateSwapDaysPreview);
  document.getElementById("closeSwapDaysBtn").addEventListener("click", () => swapDaysModal.classList.remove("open"));
  document.getElementById("cancelSwapDaysBtn").addEventListener("click", () => swapDaysModal.classList.remove("open"));
  swapDaysModal.addEventListener("click", (e) => { if (e.target === swapDaysModal) swapDaysModal.classList.remove("open"); });
  document.getElementById("confirmSwapDaysBtn").addEventListener("click", async () => {
    const idA = swapDayASel.value;
    const idB = swapDayBSel.value;
    if (!idA || !idB || idA === idB) {
      showToast("請選擇兩個不同的日期");
      return;
    }
    const btn = document.getElementById("confirmSwapDaysBtn");
    btn.disabled = true;
    try {
      await swapTwoDays(idA, idB, {
        syncPlaces: document.getElementById("swapSyncPlaces").checked,
        syncBookings: document.getElementById("swapSyncBookings").checked,
        syncDocs: document.getElementById("swapSyncDocs").checked,
        syncPass: document.getElementById("swapSyncPass").checked
      });
      swapDaysModal.classList.remove("open");
    } catch (err) {
      showToast("互換行程失敗：" + (err.message || err));
    } finally {
      btn.disabled = false;
    }
  });

  // ---- Trip View 2: Bookings (Editable + Ticket Screenshot Upload) ----
  function renderBookings() {
    const days = getTripDays(activeTripId);
    syncDayFormDefaults({ only: "nb" });

    const all = getTripBookings(activeTripId);
    const target = all.filter(b => b.priority !== "flex");
    const booked = target.filter(b => b.status === "已網路預訂" || b.status === "已領取實體票" || b.status === "已預訂").length;
    document.getElementById("bkProgressBadge").textContent = `${booked} / ${target.length || all.length} 已預訂`;
    document.getElementById("bkProgressFill").style.width = `${target.length ? Math.round((booked / target.length) * 100) : 0}%`;

    const kinds = ["全部", "shinkansen", "local", "flight", "hotel", "ticket"];
    const fBar = document.getElementById("bkFilterBar");
    fBar.innerHTML = kinds.map(k => `<button type="button" class="filter-pill ${bkFilter === k ? "active" : ""}" data-bkf="${k}">${k === "全部" ? "全部" : BK_KIND_LABELS[k]}</button>`).join("");
    fBar.querySelectorAll("[data-bkf]").forEach(b => b.addEventListener("click", () => { bkFilter = b.dataset.bkf; renderBookings(); }));

    const filtered = bkFilter === "全部" ? all : all.filter(b => b.kind === bkFilter);
    syncToggleAllBtn("bkToggleAllBtn", filtered.map(b => `bk::${b.id}`), true, renderBookings);
    const box = document.getElementById("bookingsList");
    if (!filtered.length) {
      box.innerHTML = `<div class="card small-muted" style="text-align:center;padding:18px;">此分類尚無交通或票券紀錄，可從上方「➕ 新增」建立！</div>`;
      return;
    }

    box.innerHTML = filtered.map(b => {
      const isEditing = editingBookingId === b.id;
      const selCls = b.status === "已領取實體票" || b.status === "已預訂" ? "status-done" : b.status === "已網路預訂" ? "status-booked" : "";
      if (isEditing) {
        return `
          <div class="jr-card">
            <div style="font-size:13px;font-weight:800;color:var(--navy);margin-bottom:8px;">✏️ 編輯交通／票券</div>
            <div class="form-row-2">
              <select id="ebKind" class="jr-select">${Object.keys(BK_KIND_LABELS).map(k => `<option value="${k}" ${b.kind === k ? "selected" : ""}>${BK_KIND_LABELS[k]}</option>`).join("")}</select>
              <select id="ebDay" class="jr-select">${buildDaySelectOptionsHtml(days, b.day_date || "", { mode: "iso", emptyOption: { value: "", label: "不限日期", position: "start" } })}</select>
            </div>
            <div class="form-row-2">
              <input id="ebRoute" class="jr-input" type="text" value="${escapeHtml(b.route)}" placeholder="區間／項目" />
              <input id="ebDir" class="jr-input" type="text" value="${escapeHtml(b.direction || "")}" placeholder="方向" />
            </div>
            <div class="form-row-2">
              <input id="ebCarrier" class="jr-input" type="text" value="${escapeHtml(b.carrier || "")}" placeholder="車種／航空" />
              <input id="ebTime" class="jr-input" type="text" value="${escapeHtml(b.time_window || "")}" placeholder="時間（例：09:18–09:41）" />
            </div>
            <div class="form-row-2">
              <input id="ebDur" class="jr-input" type="text" value="${escapeHtml(b.duration || "")}" placeholder="車程" />
              <input id="ebSeat" class="jr-input" type="text" value="${escapeHtml(b.seat_or_code || "")}" placeholder="座位／代號" />
            </div>
            <div style="margin-bottom:8px;"><input id="ebNote" class="jr-input" type="text" value="${escapeHtml(b.note || "")}" placeholder="備註" /></div>
            <div style="margin-bottom:6px;"><label class="jr-field-lbl">📷 上傳／更換票券截圖</label><input id="ebFile" class="jr-input" type="file" accept="image/*" /></div>
            <div class="inline-edit-actions">
              <button type="button" class="btn-save-sm" data-bk-save="${b.id}">💾 儲存</button>
              <button type="button" class="btn-cancel-sm" data-bk-cancel>取消</button>
            </div>
          </div>
        `;
      }
      const collapsed = isCollapsed(`bk::${b.id}`, true);
      const isBooked = b.status === "已領取實體票" || b.status === "已預訂" || b.status === "已網路預訂";
      return `
        <div class="jr-card ${collapsed ? "is-collapsed" : ""}">
          <div class="cc-head" data-bk-toggle="${b.id}">
            <div class="cc-main">
              <div class="cc-title-row">
                <span class="badge badge-navy" style="font-size:10.5px;padding:1px 7px;">${b.day_date ? fmtShortDate(b.day_date) + " " : ""}${BK_KIND_LABELS[b.kind] || ""}${b.direction ? "・" + escapeHtml(b.direction) : ""}</span>
                <span class="badge ${isBooked ? "badge-teal" : "badge-amber"}" style="font-size:10.5px;padding:1px 7px;">${isBooked ? "✅ " : ""}${escapeHtml(b.status || "未預訂")}</span>
                ${b.priority_label && !collapsed ? `<span class="badge ${b.priority === "high" ? "badge-red" : b.priority === "medium" ? "badge-amber" : "badge-teal"}" style="font-size:10.5px;padding:1px 7px;">${escapeHtml(b.priority_label)}</span>` : ""}
              </div>
              <div class="cc-title" style="margin-top:3px;">${escapeHtml(b.route)}</div>
              <div class="cc-sub">${b.time_window ? `🕒 ${escapeHtml(b.time_window)}` : ""}${b.seat_or_code ? `・💺 ${escapeHtml(b.seat_or_code)}` : ""}${!b.seat_or_code && b.carrier ? `・${escapeHtml(b.carrier)}` : ""}</div>
            </div>
            <div class="cc-actions">
              ${b.attachment_url ? `<button type="button" class="jr-edit-toggle" style="padding:3px 7px;" data-zoom-img="${escapeHtml(b.attachment_url)}" data-zoom-cap="${escapeHtml(b.route)}" data-stop-toggle>📷</button>` : ""}
              <span class="cc-chevron" aria-hidden="true">▾</span>
            </div>
          </div>
          <div class="cc-body">
            <div style="display:flex;gap:10px;align-items:flex-start;">
              <div style="flex:1;min-width:0;">
                <div class="jr-meta" style="margin-bottom:6px;">
                  ${b.carrier ? `<span>🚄 ${escapeHtml(b.carrier)}</span>` : ""}
                  ${b.time_window ? `<span>🕒 ${escapeHtml(b.time_window)}</span>` : ""}
                  ${b.duration ? `<span>⏱️ ${escapeHtml(b.duration)}</span>` : ""}
                </div>
              </div>
              ${b.attachment_url ? `<img class="attach-thumb" src="${escapeHtml(b.attachment_url)}" alt="票券截圖" data-zoom-img="${escapeHtml(b.attachment_url)}" data-zoom-cap="${escapeHtml(b.route)}" />` : ""}
            </div>
            ${b.note ? `<div class="jr-note">${escapeHtml(b.note)}</div>` : ""}
            <div class="jr-controls">
              <select class="jr-select ${selCls}" data-bk-status="${b.id}">
                ${["未預訂", "已網路預訂", "已領取實體票", "已預訂", "改搭自由席"].map(o => `<option value="${o}" ${b.status === o ? "selected" : ""}>${o}</option>`).join("")}
              </select>
              <input class="jr-input" type="text" data-bk-seat="${b.id}" placeholder="車廂座位／訂位代號" value="${escapeHtml(b.seat_or_code || "")}" />
            </div>
            <div style="display:flex;justify-content:flex-end;align-items:center;gap:6px;margin-top:8px;">
              <button type="button" class="jr-edit-toggle" data-bk-edit="${b.id}">✏️ 編輯</button>
              <button type="button" class="del-btn" data-bk-del="${b.id}">✕ 刪除</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    box.querySelectorAll("[data-stop-toggle]").forEach(el => el.addEventListener("click", e => e.stopPropagation()));
    box.querySelectorAll("[data-bk-toggle]").forEach(head => {
      head.addEventListener("click", () => {
        toggleCollapsed(`bk::${head.dataset.bkToggle}`, true);
        renderBookings();
      });
    });
    box.querySelectorAll("[data-zoom-img]").forEach(img => img.addEventListener("click", () => openLightbox(img.dataset.zoomImg, img.dataset.zoomCap)));
    box.querySelectorAll("[data-bk-edit]").forEach(btn => btn.addEventListener("click", () => { editingBookingId = btn.dataset.bkEdit; renderBookings(); }));
    box.querySelectorAll("[data-bk-cancel]").forEach(btn => btn.addEventListener("click", () => { editingBookingId = null; renderBookings(); }));
    box.querySelectorAll("[data-bk-save]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const b = all.find(x => x.id === btn.dataset.bkSave);
        const route = document.getElementById("ebRoute").value.trim();
        if (!b || !route) { showToast("區間／項目不能為空"); return; }
        let attUrl = b.attachment_url || "";
        const fEl = document.getElementById("ebFile");
        if (fEl && fEl.files && fEl.files[0]) {
          try { showToast("正在上傳票券截圖..."); attUrl = await DB.uploadPhoto(fEl.files[0], "tickets"); }
          catch (err) { showToast("截圖上傳失敗：" + err.message); }
        }
        try {
          await DB.upsertBooking(Object.assign({}, b, {
            kind: document.getElementById("ebKind").value,
            day_date: document.getElementById("ebDay").value || null,
            route,
            direction: document.getElementById("ebDir").value.trim(),
            carrier: document.getElementById("ebCarrier").value.trim(),
            time_window: document.getElementById("ebTime").value.trim(),
            duration: document.getElementById("ebDur").value.trim(),
            seat_or_code: document.getElementById("ebSeat").value.trim(),
            note: document.getElementById("ebNote").value.trim(),
            attachment_url: attUrl
          }));
          editingBookingId = null;
          renderBookings();
          renderDayContent();
          showToast("已更新交通／票券 ✓");
        } catch (err) { showToast("儲存失敗：" + err.message); }
      });
    });
    box.querySelectorAll("[data-bk-status]").forEach(sel => {
      sel.addEventListener("change", async () => {
        const b = all.find(x => x.id === sel.dataset.bkStatus);
        if (!b) return;
        await DB.upsertBooking(Object.assign({}, b, { status: sel.value }));
        renderBookings();
        renderDayContent();
      });
    });
    box.querySelectorAll("[data-bk-seat]").forEach(inp => {
      let timer = null;
      inp.addEventListener("input", () => {
        const b = all.find(x => x.id === inp.dataset.bkSeat);
        if (!b) return;
        clearTimeout(timer);
        timer = setTimeout(() => DB.upsertBooking(Object.assign({}, b, { seat_or_code: inp.value })).catch(() => {}), 800);
      });
    });
    box.querySelectorAll("[data-bk-del]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("確定刪除這筆交通／票券嗎？")) return;
        await DB.deleteBooking(btn.dataset.bkDel);
        renderBookings();
        renderDayContent();
        showToast("已刪除");
      });
    });
  }

  document.getElementById("nbAddBtn").addEventListener("click", async () => {
    const route = document.getElementById("nbRoute").value.trim();
    if (!route) { showToast("請輸入區間或票券名稱"); return; }
    let attUrl = "";
    const fEl = document.getElementById("nbFile");
    if (fEl.files && fEl.files[0]) {
      try { showToast("正在上傳截圖..."); attUrl = await DB.uploadPhoto(fEl.files[0], "tickets"); }
      catch (err) { showToast("上傳失敗：" + err.message); }
    }
    const bObj = {
      id: DB.makeUuid(),
      trip_id: activeTripId,
      day_date: document.getElementById("nbDay").value || null,
      kind: document.getElementById("nbKind").value,
      direction: document.getElementById("nbDir").value.trim(),
      route,
      carrier: document.getElementById("nbCarrier").value.trim(),
      time_window: document.getElementById("nbTime").value.trim(),
      duration: document.getElementById("nbDuration").value.trim(),
      priority: "medium",
      priority_label: "",
      status: "未預訂",
      seat_or_code: document.getElementById("nbSeat").value.trim(),
      note: document.getElementById("nbNote").value.trim(),
      attachment_url: attUrl,
      sort_order: getTripBookings(activeTripId).length + 1
    };
    try {
      await DB.upsertBooking(bObj);
      ["nbRoute", "nbDir", "nbCarrier", "nbTime", "nbDuration", "nbSeat", "nbNote"].forEach(id => { document.getElementById(id).value = ""; });
      fEl.value = "";
      renderBookings();
      renderDayContent();
      showToast("已新增交通／票券 ✓");
    } catch (err) { showToast("新增失敗：" + err.message); }
  });

  // ---- Trip View 3: Dual-Engine Trip Map Layer (Google Maps JS API + Trip-Bounded OSM Fallback) ----
  function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = (v) => (v * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function getTripGeoRegion(tripId) {
    const trip = (DB.store.trips || []).find(t => t.id === tripId);
    const pts = [];
    if (trip && trip.hotel_lat != null && trip.hotel_lng != null && !isNaN(Number(trip.hotel_lat)) && !isNaN(Number(trip.hotel_lng))) {
      pts.push({ lat: Number(trip.hotel_lat), lng: Number(trip.hotel_lng) });
    }
    getTripDays(tripId).forEach(d => {
      if (d.loc_lat != null && d.loc_lon != null && !isNaN(Number(d.loc_lat)) && !isNaN(Number(d.loc_lon))) {
        pts.push({ lat: Number(d.loc_lat), lng: Number(d.loc_lon) });
      }
    });
    if (!pts.length) return null;
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity, sumLat = 0, sumLng = 0;
    pts.forEach(pt => {
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lng < minLng) minLng = pt.lng;
      if (pt.lng > maxLng) maxLng = pt.lng;
      sumLat += pt.lat;
      sumLng += pt.lng;
    });
    const centerLat = sumLat / pts.length;
    const centerLng = sumLng / pts.length;
    const spanKm = haversineKm(minLat, minLng, maxLat, maxLng);
    const pad = 0.55; // ~60km buffer around trip stops
    return {
      centerLat,
      centerLng,
      minLat: minLat - pad,
      maxLat: maxLat + pad,
      minLng: minLng - pad,
      maxLng: maxLng + pad,
      maxKm: Math.max(150, Math.round(spanKm / 2 + 95))
    };
  }

  function extractCoordsFromUrl(rawText) {
    const s = String(rawText || "").trim();
    if (!s) return null;
    // Pattern 1: Google Maps !3dLAT!4dLNG
    let m = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
    // Pattern 2: @LAT,LNG
    m = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
    // Pattern 3: q=LAT,LNG or ll=LAT,LNG
    m = s.match(/[?&](?:q|ll|center)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
    // Pattern 4: Plain coordinate pair e.g. "34.3941, 132.4563" (copied directly from Google Maps app!)
    m = s.match(/^\s*\(?(-?\d{1,2}\.\d+)\s*[,，\s]\s*(-?\d{1,3}\.\d+)\)?\s*$/);
    if (m) {
      const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) return { lat, lng };
    }
    return null;
  }

  function isGoogleMapsShortOrWebUrl(rawText) {
    const s = String(rawText || "").trim();
    return /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.|maps\.)?google\.[a-z.]+\/maps)/i.test(s);
  }

  async function resolveCoordsFromInput(rawText) {
    const s = String(rawText || "").trim();
    if (!s) return null;
    // Also support pasting share text that includes a URL inside e.g. "安利美特 廣島店 https://maps.app.goo.gl/xxx"
    const urlMatch = s.match(/https?:\/\/\S+/i);
    const candidate = urlMatch ? urlMatch[0].replace(/[),.;]+$/, "") : s;

    const direct = extractCoordsFromUrl(candidate) || extractCoordsFromUrl(s);
    if (direct) return direct;

    if (!isGoogleMapsShortOrWebUrl(candidate)) return null;

    const sbBase = (DB.cfg && DB.cfg.url) ? DB.cfg.url : "https://vineflfrraoybjvcyvjk.supabase.co";
    try {
      const headers = { "Content-Type": "application/json" };
      if (DB.cfg && DB.cfg.anonKey) headers["apikey"] = DB.cfg.anonKey;
      const res = await fetch(`${sbBase}/functions/v1/resolve-map-url`, {
        method: "POST",
        headers,
        body: JSON.stringify({ url: candidate })
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.ok && data.lat != null && data.lng != null) {
        return { lat: Number(data.lat), lng: Number(data.lng), finalUrl: data.finalUrl || candidate, title: data.title || "" };
      }
    } catch (e) {}
    return null;
  }

  function canUseGoogleMaps() {
    return !!(DB.cfg.googleMapsApiKey && !gmapAuthFailed && window.google && window.google.maps);
  }

  function loadGoogleMapsSdk(apiKey) {
    if (!apiKey || gmapAuthFailed) return Promise.resolve(false);
    if (window.google && window.google.maps) return Promise.resolve(true);
    if (gmapLoadPromise) return gmapLoadPromise;
    window.gm_authFailure = () => {
      gmapAuthFailed = true;
      resetMapCanvasEngine();
      showToast("Google Maps API Key 無效或未啟用 Maps JS / Places API，已切換回區域鎖定免費地圖");
      if (pref.tripTab === "places") renderTripMap(true);
    };
    gmapLoadPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places&language=zh-TW`;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve(!!(window.google && window.google.maps && !gmapAuthFailed));
      script.onerror = () => { gmapAuthFailed = true; resolve(false); };
      document.head.appendChild(script);
    });
    return gmapLoadPromise;
  }

  async function initPreferredMapEngine() {
    if (DB.cfg.googleMapsApiKey && !gmapAuthFailed) {
      const ok = await loadGoogleMapsSdk(DB.cfg.googleMapsApiKey);
      tripMapEngine = ok ? "gmaps" : "leaflet";
    } else {
      tripMapEngine = "leaflet";
    }
    return tripMapEngine;
  }

  function resetMapCanvasEngine() {
    if (tripMapInstance) {
      try { tripMapInstance.remove(); } catch (_) {}
      tripMapInstance = null;
      tripMapMarkersLayer = null;
      tripMapRouteLayer = null;
    }
    if (gmapInstance) {
      gmapMarkers.forEach(m => m.setMap(null));
      gmapMarkers = [];
      if (gmapPolyline) { gmapPolyline.setMap(null); gmapPolyline = null; }
      gmapInstance = null;
      gmapInfoWindow = null;
    }
    tripMapMarkerByKey.clear();
    const el = document.getElementById("tripMapCanvas");
    if (el) el.innerHTML = "";
  }

  async function googlePlacesSearch(query, region) {
    if (!canUseGoogleMaps()) return [];
    const boundsObj = region ? { south: region.minLat, west: region.minLng, north: region.maxLat, east: region.maxLng } : null;

    // 1. Prefer Places API (New): Place.searchByText (default for new Google Cloud projects)
    if (window.google.maps.places && window.google.maps.places.Place && typeof window.google.maps.places.Place.searchByText === "function") {
      try {
        const req = {
          textQuery: query,
          fields: ["displayName", "formattedAddress", "location"],
          maxResultCount: 6,
          language: "zh-TW"
        };
        if (boundsObj) req.locationBias = boundsObj;
        const resp = await window.google.maps.places.Place.searchByText(req);
        const list = (resp && Array.isArray(resp.places)) ? resp.places : [];
        const mapped = list.map(r => {
          const loc = r.location;
          const lat = loc ? (typeof loc.lat === "function" ? loc.lat() : loc.lat) : null;
          const lng = loc ? (typeof loc.lng === "function" ? loc.lng() : loc.lng) : null;
          if (lat == null || lng == null) return null;
          const distKm = region ? haversineKm(region.centerLat, region.centerLng, lat, lng) : null;
          const name = typeof r.displayName === "string" ? r.displayName : (r.displayName && r.displayName.text) || query;
          return { name, address: r.formattedAddress || "", lat, lng, distKm, source: "Google Maps" };
        }).filter(Boolean);
        const inRegion = region ? mapped.filter(c => c.distKm <= region.maxKm) : mapped;
        if (inRegion.length) return inRegion;
      } catch (e) {}
    }

    // 2. Fallback: Legacy PlacesService.textSearch
    if (window.google.maps.places && typeof window.google.maps.places.PlacesService === "function") {
      const legacyHits = await new Promise((resolve) => {
        try {
          const svcHost = gmapInstance || document.createElement("div");
          const svc = new window.google.maps.places.PlacesService(svcHost);
          const req = { query };
          if (region) {
            req.bounds = new window.google.maps.LatLngBounds(
              new window.google.maps.LatLng(region.minLat, region.minLng),
              new window.google.maps.LatLng(region.maxLat, region.maxLng)
            );
          }
          svc.textSearch(req, (results, status) => {
            if (status !== window.google.maps.places.PlacesServiceStatus.OK || !Array.isArray(results)) {
              resolve([]);
              return;
            }
            const mapped = results.slice(0, 6).map(r => {
              const lat = r.geometry && r.geometry.location ? r.geometry.location.lat() : null;
              const lng = r.geometry && r.geometry.location ? r.geometry.location.lng() : null;
              if (lat == null || lng == null) return null;
              const distKm = region ? haversineKm(region.centerLat, region.centerLng, lat, lng) : null;
              return { name: r.name || query, address: r.formatted_address || "", lat, lng, distKm, source: "Google Maps" };
            }).filter(Boolean);
            resolve(region ? mapped.filter(c => c.distKm <= region.maxKm) : mapped);
          });
        } catch (e) { resolve([]); }
      });
      if (legacyHits.length) return legacyHits;
    }

    // 3. Fallback: Google Geocoder
    if (typeof window.google.maps.Geocoder === "function") {
      const geoHits = await new Promise((resolve) => {
        try {
          const geocoder = new window.google.maps.Geocoder();
          const req = { address: query };
          if (region) {
            req.bounds = new window.google.maps.LatLngBounds(
              new window.google.maps.LatLng(region.minLat, region.minLng),
              new window.google.maps.LatLng(region.maxLat, region.maxLng)
            );
          }
          geocoder.geocode(req, (results, status) => {
            if (status !== "OK" || !Array.isArray(results)) { resolve([]); return; }
            const mapped = results.slice(0, 5).map(r => {
              const lat = r.geometry && r.geometry.location ? r.geometry.location.lat() : null;
              const lng = r.geometry && r.geometry.location ? r.geometry.location.lng() : null;
              if (lat == null || lng == null) return null;
              const distKm = region ? haversineKm(region.centerLat, region.centerLng, lat, lng) : null;
              return { name: query, address: r.formatted_address || "", lat, lng, distKm, source: "Google Maps" };
            }).filter(Boolean);
            resolve(region ? mapped.filter(c => c.distKm <= region.maxKm) : mapped);
          });
        } catch (e) { resolve([]); }
      });
      if (geoHits.length) return geoHits;
    }

    return [];
  }

  async function nominatimBoundedSearch(query, region) {
    const q = String(query || "").trim();
    if (!q) return [];
    const params = new URLSearchParams({
      format: "json",
      limit: "6",
      "accept-language": "zh-TW,ja,en",
      q
    });
    if (region) {
      params.set("viewbox", `${region.minLng},${region.maxLat},${region.maxLng},${region.minLat}`);
      params.set("bounded", "1"); // Strictly stay inside trip region — never drift to Tokyo!
    }
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
      if (!res.ok) return [];
      const arr = await res.json();
      if (!Array.isArray(arr)) return [];
      return arr.map(r => {
        const lat = parseFloat(r.lat), lng = parseFloat(r.lon);
        const distKm = region ? haversineKm(region.centerLat, region.centerLng, lat, lng) : null;
        return {
          name: r.name || String(r.display_name || "").split(",")[0] || q,
          address: r.display_name || "",
          lat,
          lng,
          distKm,
          source: "OSM"
        };
      }).filter(c => !isNaN(c.lat) && !isNaN(c.lng) && (!region || c.distKm <= region.maxKm));
    } catch (e) {
      return [];
    }
  }

  async function searchLocationCandidates(query, region) {
    if (canUseGoogleMaps()) {
      const gHits = await googlePlacesSearch(query, region);
      if (gHits.length) return gHits;
    }
    return await nominatimBoundedSearch(query, region);
  }

  async function geocodeLocation(query, fallbackQuery) {
    const region = getTripGeoRegion(activeTripId);
    const tries = [query, fallbackQuery].map(x => String(x || "").trim()).filter((v, i, a) => v && a.indexOf(v) === i);
    for (const q of tries) {
      const hits = await searchLocationCandidates(q, region);
      if (hits.length) return { lat: hits[0].lat, lng: hits[0].lng, candidate: hits[0], totalHits: hits.length };
    }
    return null;
  }

  function makeMapPinIcon(emoji, cls) {
    return window.L.divIcon({
      className: "",
      html: `<div class="custom-map-pin ${cls}"><span>${emoji}</span></div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 32],
      popupAnchor: [0, -30]
    });
  }

  function makeGooglePinIcon(emoji, hexColor) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="38" height="46" viewBox="0 0 38 46"><path d="M19 2C9.6 2 2 9.6 2 19c0 12.2 17 25 17 25s17-12.8 17-25C36 9.6 28.4 2 19 2z" fill="${hexColor}" stroke="#FFFFFF" stroke-width="2.5"/><text x="19" y="24" text-anchor="middle" font-size="16" font-family="sans-serif" fill="#FFFFFF">${emoji}</text></svg>`;
    return {
      url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
      scaledSize: new window.google.maps.Size(34, 42),
      anchor: new window.google.maps.Point(17, 42)
    };
  }

  function placePinStyle(cat) {
    if (cat === "住宿") return { emoji: "🏨", cls: "pin-hotel", hex: "#C83E2B" };
    if (cat === "餐飲") return { emoji: "🍽️", cls: "pin-food", hex: "#D97706" };
    if (cat === "咖啡甜點") return { emoji: "☕", cls: "pin-cafe", hex: "#92400E" };
    if (cat === "購物") return { emoji: "🛍️", cls: "pin-shop", hex: "#7C3AED" };
    if (cat === "交通") return { emoji: "🚆", cls: "pin-day", hex: "#1B365D" };
    return { emoji: "📍", cls: "pin-spot", hex: "#2563EB" };
  }

  async function applyPickedCoords(tgt, lat, lng) {
    try {
      if (tgt.type === "hotel") {
        await DB.updateTrip(tgt.tripId, { hotel_lat: lat, hotel_lng: lng });
        renderTripMap(true);
        showToast("已將飯店標記於地圖 ✓");
      } else if (tgt.type === "place") {
        const p = (DB.store.places || []).find(x => x.id === tgt.id);
        if (p) {
          const updated = Object.assign({}, p, { lat, lng });
          await DB.upsertPlace(updated);
          renderTripPlaces();
          renderTripMap(false);
          focusMapOnPlace(updated);
          showToast(`已將「${p.name}」標記於地圖 ✓`);
        }
      }
    } catch (err) { showToast("儲存座標失敗：" + (err.message || err)); }
  }

  function ensureLeafletMap() {
    if (!window.L) return null;
    const el = document.getElementById("tripMapCanvas");
    if (!el) return null;
    if (gmapInstance) resetMapCanvasEngine();
    if (!tripMapInstance) {
      const region = getTripGeoRegion(activeTripId);
      const center = region ? [region.centerLat, region.centerLng] : [34.395, 132.455];
      tripMapInstance = window.L.map(el, { zoomControl: true, attributionControl: true }).setView(center, 11);
      window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap"
      }).addTo(tripMapInstance);
      tripMapMarkersLayer = window.L.layerGroup().addTo(tripMapInstance);
      tripMapRouteLayer = window.L.layerGroup().addTo(tripMapInstance);
      tripMapInstance.on("click", async (e) => {
        if (!mapPickTarget) return;
        const lat = Number(e.latlng.lat.toFixed(6));
        const lng = Number(e.latlng.lng.toFixed(6));
        const tgt = mapPickTarget;
        stopMapPickMode();
        await applyPickedCoords(tgt, lat, lng);
      });
    }
    return tripMapInstance;
  }

  function ensureGoogleMap() {
    if (!canUseGoogleMaps()) return null;
    const el = document.getElementById("tripMapCanvas");
    if (!el) return null;
    if (tripMapInstance) resetMapCanvasEngine();
    if (!gmapInstance) {
      const region = getTripGeoRegion(activeTripId);
      const center = region ? { lat: region.centerLat, lng: region.centerLng } : { lat: 34.395, lng: 132.455 };
      gmapInstance = new window.google.maps.Map(el, {
        center,
        zoom: 12,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false
      });
      gmapInfoWindow = new window.google.maps.InfoWindow();
      gmapInstance.addListener("click", async (e) => {
        if (!mapPickTarget || !e.latLng) return;
        const lat = Number(e.latLng.lat().toFixed(6));
        const lng = Number(e.latLng.lng().toFixed(6));
        const tgt = mapPickTarget;
        stopMapPickMode();
        await applyPickedCoords(tgt, lat, lng);
      });
    }
    return gmapInstance;
  }

  function startMapPickMode(target) {
    mapPickTarget = target;
    if (isCollapsed("tripMap::card", false)) toggleCollapsed("tripMap::card", false);
    const card = document.getElementById("tripMapCard");
    if (card) {
      card.classList.remove("is-collapsed");
      card.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    const banner = document.getElementById("mapPickBanner");
    const txt = document.getElementById("mapPickText");
    if (banner && txt) {
      txt.textContent = `🎯 點擊地圖任一位置即可標記「${target.name || "地點"}」`;
      banner.style.display = "flex";
    }
    setTimeout(() => { renderTripMap(false); }, 80);
  }

  function stopMapPickMode() {
    mapPickTarget = null;
    const banner = document.getElementById("mapPickBanner");
    if (banner) banner.style.display = "none";
  }

  // ---- Smart Location Pin Modal (Bounded Search + Google Maps URL/Coords Paste) ----
  const mapPinModal = document.getElementById("mapPinModal");
  function closeMapPinModal() {
    if (mapPinModal) mapPinModal.classList.remove("open");
    mapPinModalTarget = null;
  }
  document.getElementById("mapPinCloseBtn").addEventListener("click", closeMapPinModal);
  mapPinModal.addEventListener("click", e => { if (e.target === mapPinModal) closeMapPinModal(); });

  function renderMapPinCandidates(candidates) {
    const box = document.getElementById("mapPinResults");
    if (!box) return;
    if (!candidates.length) {
      box.innerHTML = `<div class="small-muted" style="padding:6px 2px;">在本趟旅程區域內找不到相符地點。建議改搜日文店名（例：アニメイト 広島），或直接用下方「開 Google Maps 查位置」複製座標貼上！</div>`;
      return;
    }
    box.innerHTML = candidates.map((c, i) => `
      <div class="map-candidate-row" data-pick-cand="${i}">
        <div style="min-width:0;flex:1;">
          <div class="map-candidate-name">📍 ${escapeHtml(c.name)} ${c.distKm != null ? `<span class="badge badge-teal" style="font-size:10px;padding:1px 6px;">距中心 ${c.distKm.toFixed(1)} km</span>` : ""}</div>
          <div class="map-candidate-addr">${escapeHtml(c.address)}</div>
        </div>
        <span class="jr-edit-toggle" style="background:var(--teal-soft);color:var(--teal);">選擇</span>
      </div>
    `).join("");
    box.querySelectorAll("[data-pick-cand]").forEach(row => {
      row.addEventListener("click", async () => {
        const c = candidates[Number(row.dataset.pickCand)];
        const tgt = mapPinModalTarget;
        if (!c || !tgt) return;
        closeMapPinModal();
        await applyPickedCoords(tgt, c.lat, c.lng);
      });
    });
  }

  async function runMapPinModalSearch() {
    const q = document.getElementById("mapPinQueryInput").value.trim();
    if (!q) { showToast("請輸入搜尋關鍵字"); return; }
    const box = document.getElementById("mapPinResults");
    if (box) box.innerHTML = `<div class="small-muted" style="padding:6px 2px;">正在本趟旅程範圍內搜尋「${escapeHtml(q)}」...</div>`;
    const region = getTripGeoRegion(activeTripId);
    const hits = await searchLocationCandidates(q, region);
    renderMapPinCandidates(hits);
  }

  function openMapPinModal(target, hintMsg, initialCandidates) {
    const trip = getActiveTrip();
    mapPinModalTarget = target;
    document.getElementById("mapPinModalTitle").textContent = `📍 精準定位：${target.name || "地點"}`;
    const engineHint = canUseGoogleMaps()
      ? "目前使用原生 Google Maps 搜尋引擎（已鎖定本趟區域）。"
      : "目前使用免費區域鎖定地圖（已阻擋跨城市飄移）；若查無中文店名，可改搜日文名、貼上 Google Maps 座標，或在右上角「☁️」填入 Google Maps API Key。";
    document.getElementById("mapPinModalHint").textContent = hintMsg || engineHint;
    const defaultQ = `${target.name || ""} ${target.city || (trip && trip.country) || ""}`.trim();
    document.getElementById("mapPinQueryInput").value = defaultQ;
    document.getElementById("mapPinCoordInput").value = target.url || "";
    document.getElementById("mapPinOpenGmapsLink").href = mapUrl(defaultQ);
    if (Array.isArray(initialCandidates)) renderMapPinCandidates(initialCandidates);
    else document.getElementById("mapPinResults").innerHTML = `<div class="small-muted" style="padding:4px 2px;">點右方「搜尋」列出本趟周邊候選地點，或直接貼上 Google Maps 座標。</div>`;
    mapPinModal.classList.add("open");
  }

  document.getElementById("mapPinSearchBtn").addEventListener("click", runMapPinModalSearch);
  document.getElementById("mapPinQueryInput").addEventListener("keydown", e => { if (e.key === "Enter") runMapPinModalSearch(); });
  document.getElementById("mapPinApplyCoordBtn").addEventListener("click", async () => {
    const raw = document.getElementById("mapPinCoordInput").value.trim();
    if (!raw) { showToast("請貼上 Google Maps 分享短網址或經緯度"); return; }
    showToast("正在解析 Google Maps 座標...");
    const coords = await resolveCoordsFromInput(raw);
    if (!coords) {
      showToast("無法解析座標：請貼上 Google Maps 分享連結（maps.app.goo.gl/...）或經緯度");
      return;
    }
    const tgt = mapPinModalTarget;
    if (!tgt) return;
    closeMapPinModal();
    await applyPickedCoords(tgt, coords.lat, coords.lng);
  });
  document.getElementById("mapPinManualBtn").addEventListener("click", () => {
    const tgt = mapPinModalTarget;
    closeMapPinModal();
    if (tgt) startMapPickMode(tgt);
  });

  async function pinPlaceToMap(place, opts = {}) {
    const trip = getActiveTrip();
    if (!place || !trip) return false;
    const { flyTo = true, offerManualPick = true } = opts;
    if (DB.cfg.googleMapsApiKey && !window.google) await initPreferredMapEngine();
    showToast(`正在定位「${place.name}」...`);
    const urlCoords = await resolveCoordsFromInput(place.url);
    if (urlCoords) {
      await applyPickedCoords({ type: "place", id: place.id, name: place.name }, urlCoords.lat, urlCoords.lng);
      return true;
    }
    const region = getTripGeoRegion(trip.id);
    const q = `${place.name} ${place.city || trip.country || ""}`.trim();
    const hits = await searchLocationCandidates(q, region);
    if (hits.length === 1) {
      await applyPickedCoords({ type: "place", id: place.id, name: place.name }, hits[0].lat, hits[0].lng);
      return true;
    }
    if (offerManualPick) {
      const msg = hits.length > 1
        ? `在附近找到 ${hits.length} 個相符地點，請確認哪一個才是正確位置：`
        : `在本趟行程區域內找不到「${q}」（已阻擋飄移到其他城市）。直接在 Google Maps 按「📤 分享 → 拷貝」貼到下方即可秒定位！`;
      openMapPinModal({ type: "place", id: place.id, name: place.name, city: place.city || "", url: place.url || "" }, msg, hits);
    }
    return false;
  }

  async function pinHotelToMap(trip) {
    if (!trip) return;
    if (DB.cfg.googleMapsApiKey && !window.google) await initPreferredMapEngine();
    showToast("正在定位本趟飯店...");
    const urlCoords = await resolveCoordsFromInput(trip.hotel_url);
    if (urlCoords) {
      await applyPickedCoords({ type: "hotel", tripId: trip.id, name: trip.hotel_name || "住宿飯店" }, urlCoords.lat, urlCoords.lng);
      return;
    }
    const region = getTripGeoRegion(trip.id);
    const q = `${trip.hotel_name || ""} ${trip.country || ""}`.trim();
    const hits = q ? await searchLocationCandidates(q, region) : [];
    if (hits.length === 1) {
      await applyPickedCoords({ type: "hotel", tripId: trip.id, name: trip.hotel_name || "住宿飯店" }, hits[0].lat, hits[0].lng);
      return;
    }
    openMapPinModal(
      { type: "hotel", tripId: trip.id, name: trip.hotel_name || "本趟住宿飯店", city: trip.country || "", url: trip.hotel_url || "" },
      "搜尋飯店名稱、貼上 Google Maps 座標／完整網址，或直接在地圖上點選飯店位置：",
      hits
    );
  }

  function focusMapOnPlace(place) {
    if (!place || place.lat == null || place.lng == null) return;
    if (isCollapsed("tripMap::card", false)) toggleCollapsed("tripMap::card", false);
    const card = document.getElementById("tripMapCard");
    if (card) {
      card.classList.remove("is-collapsed");
      card.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    renderTripMap(false);
    setTimeout(() => {
      const lat = Number(place.lat), lng = Number(place.lng);
      if (tripMapEngine === "gmaps" && gmapInstance) {
        gmapInstance.panTo({ lat, lng });
        gmapInstance.setZoom(16);
        const mk = tripMapMarkerByKey.get(`place::${place.id}`);
        if (mk && mk.__openInfo) setTimeout(() => mk.__openInfo(), 300);
      } else if (tripMapInstance) {
        tripMapInstance.invalidateSize();
        tripMapInstance.flyTo([lat, lng], 15, { duration: 0.6 });
        const mk = tripMapMarkerByKey.get(`place::${place.id}`);
        if (mk) setTimeout(() => mk.openPopup(), 450);
      }
    }, 100);
  }

  function renderTripMap(fitBounds = true) {
    const trip = getActiveTrip();
    const card = document.getElementById("tripMapCard");
    if (!trip || !card) return;
    const mapCollapsed = isCollapsed("tripMap::card", false);
    card.classList.toggle("is-collapsed", mapCollapsed);

    const engBadge = document.getElementById("tripMapEngineBadge");
    if (engBadge) {
      if (canUseGoogleMaps()) {
        engBadge.textContent = "Google Maps";
        engBadge.className = "badge badge-teal";
      } else {
        engBadge.textContent = "OSM 區域鎖定";
        engBadge.className = "badge badge-navy";
      }
    }

    const days = getTripDays(trip.id);
    const places = getTripPlaces(trip.id);
    const pinnedPlaces = places.filter(p => p.lat != null && p.lng != null && !isNaN(Number(p.lat)) && !isNaN(Number(p.lng)));
    const dayCoords = days.filter(d => d.loc_lat != null && d.loc_lon != null && !isNaN(Number(d.loc_lat)) && !isNaN(Number(d.loc_lon)));
    const hasHotel = trip.hotel_lat != null && trip.hotel_lng != null && !isNaN(Number(trip.hotel_lat)) && !isNaN(Number(trip.hotel_lng));
    const totalPins = (hasHotel ? 1 : 0) + dayCoords.length + pinnedPlaces.length;
    const unpinnedCount = places.length - pinnedPlaces.length;

    const badge = document.getElementById("tripMapCountBadge");
    if (badge) badge.textContent = `${totalPins} 個圖標`;
    const sub = document.getElementById("tripMapSub");
    if (sub) sub.textContent = unpinnedCount > 0 ? `已有 ${totalPins} 個地圖圖標（尚有 ${unpinnedCount} 處地點可一鍵加圖標）` : `已標記飯店、${dayCoords.length} 日核心點與 ${pinnedPlaces.length} 處景點餐廳`;

    const layerDefs = [
      { key: "全部", label: "全部圖標" },
      { key: "hotel", label: "🏨 飯店" },
      { key: "days", label: "📅 每日核心" },
      { key: "景點", label: "📍 景點" },
      { key: "餐飲", label: "🍽️ 餐飲" },
      { key: "咖啡甜點", label: "☕ 咖啡" },
      { key: "購物", label: "🛍️ 購物" },
      { key: "交通", label: "🚆 交通" }
    ];
    const lBar = document.getElementById("tripMapLayerBar");
    if (lBar) {
      lBar.innerHTML = layerDefs.map(l => `<button type="button" class="filter-pill ${tripMapLayerFilter === l.key ? "active" : ""}" data-map-layer="${escapeHtml(l.key)}">${escapeHtml(l.label)}</button>`).join("");
      lBar.querySelectorAll("[data-map-layer]").forEach(b => b.addEventListener("click", () => {
        tripMapLayerFilter = b.dataset.mapLayer;
        renderTripMap(true);
      }));
    }

    const routeBtn = document.getElementById("mapRouteToggleBtn");
    if (routeBtn) routeBtn.textContent = tripMapShowRoute ? "〰️ 路線 ✓" : "〰️ 路線";

    if (mapCollapsed) return;

    // Build normalized marker & route descriptors once for either engine
    const items = [];
    if (hasHotel && (tripMapLayerFilter === "全部" || tripMapLayerFilter === "hotel")) {
      const hLat = Number(trip.hotel_lat), hLng = Number(trip.hotel_lng);
      const href = trip.hotel_url || `https://www.google.com/maps/search/?api=1&query=${hLat},${hLng}`;
      items.push({
        key: "hotel", lat: hLat, lng: hLng, emoji: "🏨", cls: "pin-hotel", hex: "#C83E2B",
        title: trip.hotel_name || "本趟住宿飯店",
        popup: `<div class="map-popup-title">🏨 ${escapeHtml(trip.hotel_name || "本趟住宿飯店")}</div><div class="map-popup-meta">本趟主要下榻飯店</div><a class="map-popup-btn" target="_blank" rel="noopener" href="${escapeHtml(href)}">Google Maps 導航 ↗</a>`
      });
    }

    const routePts = [];
    dayCoords.forEach((d) => {
      const dayNum = days.indexOf(d) + 1;
      const lat = Number(d.loc_lat), lng = Number(d.loc_lon);
      routePts.push({ lat, lng });
      if (tripMapLayerFilter === "全部" || tripMapLayerFilter === "days") {
        const href = mapUrl(d.loc_name || d.theme || trip.country || "");
        items.push({
          key: `day::${d.id}`, lat, lng, emoji: `D${dayNum}`, cls: "pin-day", hex: "#1B365D",
          title: `Day ${dayNum} ${d.loc_name || ""}`,
          popup: `<div class="map-popup-title">📅 Day ${dayNum} (${fmtShortDate(d.day_date)})｜${escapeHtml(d.loc_name || "")}</div><div class="map-popup-meta">${escapeHtml(d.theme || "")}</div><a class="map-popup-btn" target="_blank" rel="noopener" href="${escapeHtml(href)}">Google Maps 導航 ↗</a>`
        });
      }
    });

    pinnedPlaces.forEach(p => {
      if (tripMapLayerFilter !== "全部" && p.category !== tripMapLayerFilter && !(tripMapLayerFilter === "hotel" && p.category === "住宿")) return;
      if (tpFilter !== "全部") {
        if (tpFilter === "備用" && p.day_date) return;
        if (tpFilter !== "備用" && p.day_date !== tpFilter) return;
      }
      const lat = Number(p.lat), lng = Number(p.lng);
      const st = placePinStyle(p.category);
      const href = (p.url && p.url.trim()) ? p.url.trim() : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
      items.push({
        key: `place::${p.id}`, lat, lng, emoji: st.emoji, cls: st.cls, hex: st.hex,
        title: p.name,
        popup: `<div class="map-popup-title">${st.emoji} ${escapeHtml(p.name)}</div><div class="map-popup-meta">${p.day_date ? fmtShortDate(p.day_date) + "・" : ""}${escapeHtml(formatPlaceCategoryBadge(p))}${p.visit_time ? " " + escapeHtml(p.visit_time) : ""}・${escapeHtml(p.visit_status || "")}${p.note ? "<br/>" + escapeHtml(p.note) : ""}</div><a class="map-popup-btn" target="_blank" rel="noopener" href="${escapeHtml(href)}">Google Maps 導航 ↗</a>`
      });
    });

    // Engine A: Native Google Maps JS API
    if (canUseGoogleMaps()) {
      tripMapEngine = "gmaps";
      const gmap = ensureGoogleMap();
      if (!gmap) return;
      gmapMarkers.forEach(m => m.setMap(null));
      gmapMarkers = [];
      if (gmapPolyline) { gmapPolyline.setMap(null); gmapPolyline = null; }
      tripMapMarkerByKey.clear();

      const bounds = new window.google.maps.LatLngBounds();
      items.forEach(it => {
        const mk = new window.google.maps.Marker({
          position: { lat: it.lat, lng: it.lng },
          map: gmap,
          title: it.title,
          icon: makeGooglePinIcon(it.emoji, it.hex)
        });
        const openInfo = () => {
          gmapInfoWindow.setContent(it.popup);
          gmapInfoWindow.open(gmap, mk);
        };
        mk.__openInfo = openInfo;
        mk.addListener("click", openInfo);
        gmapMarkers.push(mk);
        tripMapMarkerByKey.set(it.key, mk);
        bounds.extend({ lat: it.lat, lng: it.lng });
      });

      if (tripMapShowRoute && routePts.length >= 2 && (tripMapLayerFilter === "全部" || tripMapLayerFilter === "days")) {
        gmapPolyline = new window.google.maps.Polyline({
          path: routePts,
          geodesic: true,
          strokeColor: "#1B365D",
          strokeOpacity: 0,
          icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 0.7, scale: 3 }, offset: "0", repeat: "14px" }],
          map: gmap
        });
      }

      setTimeout(() => {
        if (!gmapInstance) return;
        window.google.maps.event.trigger(gmapInstance, "resize");
        if (fitBounds && items.length) {
          if (items.length === 1) { gmapInstance.setCenter({ lat: items[0].lat, lng: items[0].lng }); gmapInstance.setZoom(15); }
          else gmapInstance.fitBounds(bounds, 36);
        }
      }, 60);
      return;
    }

    // Engine B: Free Leaflet + OpenStreetMap (with Trip-Bounded Drift Guard)
    tripMapEngine = "leaflet";
    const map = ensureLeafletMap();
    if (!map || !tripMapMarkersLayer || !tripMapRouteLayer) return;

    tripMapMarkersLayer.clearLayers();
    tripMapRouteLayer.clearLayers();
    tripMapMarkerByKey.clear();

    const boundsPts = [];
    items.forEach(it => {
      const mk = window.L.marker([it.lat, it.lng], { icon: makeMapPinIcon(it.emoji, it.cls) }).bindPopup(it.popup);
      mk.addTo(tripMapMarkersLayer);
      tripMapMarkerByKey.set(it.key, mk);
      boundsPts.push([it.lat, it.lng]);
    });
    if (tripMapShowRoute && routePts.length >= 2 && (tripMapLayerFilter === "全部" || tripMapLayerFilter === "days")) {
      window.L.polyline(routePts.map(r => [r.lat, r.lng]), { color: "#1B365D", weight: 2.5, opacity: 0.65, dashArray: "6 6" }).addTo(tripMapRouteLayer);
    }

    setTimeout(() => {
      if (!tripMapInstance) return;
      tripMapInstance.invalidateSize();
      if (fitBounds && boundsPts.length) {
        if (boundsPts.length === 1) tripMapInstance.setView(boundsPts[0], 14);
        else tripMapInstance.fitBounds(window.L.latLngBounds(boundsPts), { padding: [28, 28], maxZoom: 15 });
      }
    }, 50);
  }

  // Bind Trip Map Toolbar Controls
  document.getElementById("tripMapToggleHead").addEventListener("click", () => {
    toggleCollapsed("tripMap::card", false);
    renderTripMap(true);
  });
  document.getElementById("tripMapExpandBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (isCollapsed("tripMap::card", false)) toggleCollapsed("tripMap::card", false);
    const wrap = document.querySelector(".trip-map-wrap");
    const closeBtn = document.getElementById("tripMapCloseFullBtn");
    if (wrap) wrap.classList.add("is-fullscreen");
    if (closeBtn) closeBtn.style.display = "inline-block";
    renderTripMap(false);
    setTimeout(() => {
      if (tripMapEngine === "gmaps" && gmapInstance) window.google.maps.event.trigger(gmapInstance, "resize");
      else if (tripMapInstance) tripMapInstance.invalidateSize();
    }, 100);
  });
  document.getElementById("tripMapCloseFullBtn").addEventListener("click", () => {
    const wrap = document.querySelector(".trip-map-wrap");
    const closeBtn = document.getElementById("tripMapCloseFullBtn");
    if (wrap) wrap.classList.remove("is-fullscreen");
    if (closeBtn) closeBtn.style.display = "none";
    setTimeout(() => {
      if (tripMapEngine === "gmaps" && gmapInstance) window.google.maps.event.trigger(gmapInstance, "resize");
      else if (tripMapInstance) tripMapInstance.invalidateSize();
    }, 100);
  });
  document.getElementById("mapPickCancelBtn").addEventListener("click", stopMapPickMode);
  document.getElementById("mapFitAllBtn").addEventListener("click", () => renderTripMap(true));
  document.getElementById("mapRouteToggleBtn").addEventListener("click", () => {
    tripMapShowRoute = !tripMapShowRoute;
    renderTripMap(false);
  });
  document.getElementById("mapPinHotelBtn").addEventListener("click", () => pinHotelToMap(getActiveTrip()));
  document.getElementById("mapAutoPinAllBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    if (!trip) return;
    if (DB.cfg.googleMapsApiKey && !window.google) await initPreferredMapEngine();
    const unpinned = getTripPlaces(trip.id).filter(p => p.lat == null || p.lng == null);
    const needHotel = (trip.hotel_lat == null || trip.hotel_lng == null) && (trip.hotel_name || trip.hotel_url);
    if (!unpinned.length && !needHotel) {
      showToast("本趟所有景點與飯店都已經標記在地圖上了 ✓");
      renderTripMap(true);
      return;
    }
    showToast(`開始在旅程範圍內定位 ${unpinned.length + (needHotel ? 1 : 0)} 個地點...`);
    let okCount = 0;
    if (needHotel) {
      let c = await resolveCoordsFromInput(trip.hotel_url) || await geocodeLocation(`${trip.hotel_name} ${trip.country || ""}`, trip.hotel_name);
      if (c) {
        await DB.updateTrip(trip.id, { hotel_lat: c.lat, hotel_lng: c.lng });
        okCount++;
      }
    }
    for (let i = 0; i < unpinned.length; i++) {
      const p = unpinned[i];
      let c = await resolveCoordsFromInput(p.url);
      if (!c) {
        if (i > 0 && !canUseGoogleMaps()) await new Promise(r => setTimeout(r, 950));
        c = await geocodeLocation(`${p.name} ${p.city || trip.country || ""}`, p.name);
      }
      if (c) {
        await DB.upsertPlace(Object.assign({}, p, { lat: c.lat, lng: c.lng }));
        okCount++;
      }
    }
    renderTripPlaces();
    renderTripMap(true);
    showToast(okCount > 0 ? `已精準標記 ${okCount} 個圖標到地圖 ✓` : "未在旅程範圍內找到自動座標，請點卡片「＋📍」改搜日文名或貼上 Google Maps 座標");
  });

  const tpCatEl = document.getElementById("tpCat");
  const tpMealEl = document.getElementById("tpMeal");
  const tpSubWrap = document.getElementById("tpSubCustomWrap");
  const tpSubCustom = document.getElementById("tpSubCustom");
  if (tpCatEl && tpMealEl) {
    fillSubcatSelect(tpCatEl.value, tpMealEl, "", tpSubWrap, tpSubCustom);
    tpCatEl.addEventListener("change", () => fillSubcatSelect(tpCatEl.value, tpMealEl, "", tpSubWrap, tpSubCustom));
    tpMealEl.addEventListener("change", () => {
      if (tpSubWrap) tpSubWrap.style.display = tpMealEl.value === "__custom__" ? "block" : "none";
    });
  }

  document.getElementById("tpSort").addEventListener("change", (e) => {
    tpSort = e.target.value || "time";
    pref.tpSort = tpSort;
    savePref();
    renderTripPlaces();
  });

  function renderTripPlaces() {
    const days = getTripDays(activeTripId);
    validateTripDayFilters(activeTripId);
    syncDayFormDefaults({ only: "tp" });

    const all = getTripPlaces(activeTripId);
    document.getElementById("tpCountBadge").textContent = `${all.length} 處`;

    const dayByIso = new Map(days.map((d, idx) => [d.day_date, { d, idx }]));
    const filters = ["全部", ...days.map(d => d.day_date), "備用"];
    const fBar = document.getElementById("tpFilterBar");
    fBar.innerHTML = filters.map(f => {
      const info = dayByIso.get(f);
      const tip = info ? ` title="${escapeHtml(formatDayOptionLabel(info.d, info.idx))}"` : "";
      return `<button type="button" class="filter-pill ${tpFilter === f ? "active" : ""}" data-tpf="${f}"${tip}>${f === "全部" || f === "備用" ? f : fmtShortDate(f)}</button>`;
    }).join("");
    fBar.querySelectorAll("[data-tpf]").forEach(b => b.addEventListener("click", () => {
      tpFilter = b.dataset.tpf;
      if (tpFilter === "備用") {
        syncDayFormDefaults({ forceDate: "", only: "tp" });
      } else if (tpFilter !== "全部") {
        syncDayFormDefaults({ forceDate: tpFilter, only: "tp" });
      }
      renderTripPlaces();
      renderTripMap(true);
    }));

    const catBar = document.getElementById("tpCatFilterBar");
    if (catBar) {
      const catOpts = ["全部", ...Object.keys(PLACE_CAT_ICONS)];
      catBar.innerHTML = catOpts.map(c => `<button type="button" class="filter-pill ${tpCatFilter === c ? "active" : ""}" data-tpcf="${c}">${c === "全部" ? "全部分類" : `${PLACE_CAT_ICONS[c] || "📍"} ${c}`}</button>`).join("");
      catBar.querySelectorAll("[data-tpcf]").forEach(b => b.addEventListener("click", () => {
        tpCatFilter = b.dataset.tpcf;
        tpSubCatFilter = "全部";
        renderTripPlaces();
      }));
    }

    const dayMatched = tpFilter === "全部" ? all : tpFilter === "備用" ? all.filter(p => !p.day_date) : all.filter(p => p.day_date === tpFilter);
    const catMatched = tpCatFilter === "全部" ? dayMatched : dayMatched.filter(p => p.category === tpCatFilter);

    const subBar = document.getElementById("tpSubCatFilterBar");
    if (subBar) {
      if (tpCatFilter === "全部") {
        subBar.style.display = "none";
        subBar.innerHTML = "";
      } else {
        const usedSubs = Array.from(new Set(catMatched.map(p => (p.meal || "").trim()).filter(v => v && v !== "不限")));
        const presetSubs = (PLACE_SUBCATS[tpCatFilter] || []).map(o => o.value).filter(v => v !== "不限");
        const subOpts = ["全部", ...Array.from(new Set([...usedSubs, ...presetSubs]))];
        if (!subOpts.includes(tpSubCatFilter)) tpSubCatFilter = "全部";
        subBar.style.display = "flex";
        subBar.innerHTML = subOpts.map(s => `<button type="button" class="filter-pill ${tpSubCatFilter === s ? "active" : ""}" data-tpsub="${escapeHtml(s)}">${s === "全部" ? "全部子分類" : escapeHtml(subcatDisplayLabel(tpCatFilter, s))}</button>`).join("");
        subBar.querySelectorAll("[data-tpsub]").forEach(b => b.addEventListener("click", () => {
          tpSubCatFilter = b.dataset.tpsub;
          renderTripPlaces();
        }));
      }
    }

    const subMatched = (tpCatFilter === "全部" || tpSubCatFilter === "全部")
      ? catMatched
      : catMatched.filter(p => (p.meal || "").trim() === tpSubCatFilter);
    const filtered = sortPlacesList(subMatched, tpSort);
    const tpSortSel = document.getElementById("tpSort");
    if (tpSortSel && tpSortSel.value !== tpSort) tpSortSel.value = tpSort;
    syncToggleAllBtn("tpToggleAllBtn", filtered.map(p => `pl::${p.id}`), true, renderTripPlaces);
    const listEl = document.getElementById("tripPlacesList");
    if (!filtered.length) {
      listEl.innerHTML = `<div class="small-muted" style="text-align:center;padding:18px;">此條件尚無景點或餐廳，可從上方「➕ 新增」建立！</div>`;
      return;
    }
    const canDragPlaces = (tpSort === "time") && !editingPlaceId && filtered.length >= 2;
    listEl.innerHTML = (canDragPlaces ? `<div class="small-muted" style="margin-bottom:6px;">💡 按住 <b>⠿</b> 可拖曳互換同日景點順序（跨日拖曳可互換日期）</div>` : "")
      + filtered.map(p => renderPlaceCardHtml(p, false, editingPlaceId === p.id, {}, canDragPlaces)).join("");
    bindPlaceCardEvents(listEl, false);
    if (canDragPlaces) {
      attachPointerSwap(listEl, {
        itemSelector: ".rest-card[data-place-id]",
        handleSelector: ".place-drag-handle",
        getLabel: (el) => el.dataset.placeLabel || "",
        verticalOnly: true,
        onSwap: async (fromEl, toEl) => {
          await swapTwoPlaces(fromEl.dataset.placeId, toEl.dataset.placeId);
        }
      });
    }
  }

  document.getElementById("tpAddBtn").addEventListener("click", async () => {
    const name = document.getElementById("tpName").value.trim();
    if (!name) { showToast("請輸入景點或餐廳名稱"); return; }
    let url = document.getElementById("tpUrl").value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    let photoUrl = "";
    const fEl = document.getElementById("tpFile");
    if (fEl.files && fEl.files[0]) {
      try { showToast("正在上傳照片..."); photoUrl = await DB.uploadPhoto(fEl.files[0], "places"); }
      catch (err) { showToast("照片上傳失敗：" + err.message); }
    }
    const trip = getActiveTrip();
    const cityVal = document.getElementById("tpCity").value.trim() || (trip && trip.country) || "";
    const autoPin = document.getElementById("tpAutoPin") && document.getElementById("tpAutoPin").checked;
    let coords = await resolveCoordsFromInput(url);
    if (!coords && autoPin) {
      if (DB.cfg.googleMapsApiKey && !window.google) await initPreferredMapEngine();
      showToast("正在旅程範圍內定位地圖座標...");
      coords = await geocodeLocation(`${name} ${cityVal}`, name);
    }
    const pObj = {
      id: DB.makeUuid(),
      owner_id: DB.user ? DB.user.id : "local",
      trip_id: activeTripId,
      day_date: document.getElementById("tpDay").value || null,
      city: cityVal,
      category: (document.getElementById("tpCat") && document.getElementById("tpCat").value) || "景點",
      meal: readSubcatValue(tpMealEl, tpSubCustom),
      name,
      visit_status: document.getElementById("tpStatus").value,
      rating: 0,
      visit_time: document.getElementById("tpTime").value.trim(),
      url,
      photo_url: photoUrl,
      lat: coords ? coords.lat : null,
      lng: coords ? coords.lng : null,
      note: document.getElementById("tpNote").value.trim()
    };
    try {
      await DB.upsertPlace(pObj);
      ["tpName", "tpTime", "tpUrl", "tpNote"].forEach(id => { document.getElementById(id).value = ""; });
      if (tpSubCustom) tpSubCustom.value = "";
      fEl.value = "";
      const tpDet = document.getElementById("tpAddDetails");
      if (tpDet) tpDet.open = false;
      renderTripPlaces();
      renderTripMap(true);
      renderDayContent();
      showToast(coords ? "已加入景點並自動標記於地圖 ✓" : "已加入景點（可點卡片「＋📍」手動定位）✓");
    } catch (err) { showToast("加入失敗：" + err.message); }
  });

  // ---- Trip View 4: Expenses + Tax-Free Calc + Budget + Multi-Person Split ----
  document.querySelectorAll("#catSelector .cat-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      selectedExpCat = btn.dataset.cat;
      document.querySelectorAll("#catSelector .cat-btn").forEach(b => b.classList.toggle("active", b === btn));
    });
  });

  function renderPayerAndSplitControls(trip) {
    const travelers = (trip.travelers && trip.travelers.length) ? trip.travelers : ["我", "旅伴"];
    const payerSel = document.getElementById("expPayer");
    const prev = payerSel.value;
    payerSel.innerHTML = travelers.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    if (travelers.includes(prev)) payerSel.value = prev;

    const chips = document.getElementById("expSplitChips");
    chips.innerHTML = travelers.map(t => `<button type="button" class="split-chip ${formCustomSplit.includes(t) ? "active" : ""}" data-fs="${escapeHtml(t)}">${formCustomSplit.includes(t) ? "✓ " : ""}${escapeHtml(t)}</button>`).join("");
    chips.querySelectorAll("[data-fs]").forEach(btn => {
      btn.addEventListener("click", () => {
        const n = btn.dataset.fs;
        if (formCustomSplit.includes(n)) { if (formCustomSplit.length > 1) formCustomSplit = formCustomSplit.filter(x => x !== n); }
        else formCustomSplit.push(n);
        renderPayerAndSplitControls(trip);
      });
    });

    const tags = document.getElementById("travelerTags");
    tags.innerHTML = travelers.map((t, idx) => `
      <span class="split-chip active" style="padding-right:6px;">
        <span data-ren-t="${idx}" style="cursor:pointer;">👤 ${escapeHtml(t)} ✏️</span>
        ${travelers.length > 1 ? `<button type="button" class="link-del" data-del-t="${idx}">✕</button>` : ""}
      </span>
    `).join("");
    tags.querySelectorAll("[data-ren-t]").forEach(el => {
      el.addEventListener("click", async () => {
        const idx = Number(el.dataset.renT);
        const oldName = travelers[idx];
        const next = prompt("修改旅伴名稱：", oldName);
        if (!next || !next.trim() || next.trim() === oldName) return;
        const arr = travelers.slice();
        arr[idx] = next.trim();
        await DB.updateTrip(trip.id, { travelers: arr });
        formCustomSplit = arr.slice();
        renderTripExpenses();
      });
    });
    tags.querySelectorAll("[data-del-t]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const arr = travelers.slice();
        arr.splice(Number(btn.dataset.delT), 1);
        await DB.updateTrip(trip.id, { travelers: arr });
        formCustomSplit = arr.slice();
        renderTripExpenses();
      });
    });
  }

  document.getElementById("expSplitMode").addEventListener("change", (e) => {
    document.getElementById("expSplitCustomWrap").style.display = e.target.value === "custom" ? "block" : "none";
  });

  document.getElementById("addTravelerBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    const inp = document.getElementById("addTravelerInput");
    const name = inp.value.trim();
    if (!trip || !name) return;
    const arr = (trip.travelers || ["我"]).slice();
    if (arr.includes(name)) { showToast("名稱已存在"); return; }
    arr.push(name);
    inp.value = "";
    await DB.updateTrip(trip.id, { travelers: arr });
    formCustomSplit = arr.slice();
    renderTripExpenses();
  });

  function computeSplit(trip, exps) {
    const rate = Number(trip.exchange_rate) || 0.215;
    const travelers = trip.travelers || ["我"];
    const paid = {}, share = {};
    travelers.forEach(t => { paid[t] = 0; share[t] = 0; });
    exps.forEach(e => {
      const twd = expenseToTwd(e, rate);
      const p = e.payer || travelers[0] || "我";
      const sp = Array.isArray(e.split_with) && e.split_with.length ? e.split_with : [p];
      paid[p] = (paid[p] || 0) + twd;
      sp.forEach(s => { share[s] = (share[s] || 0) + twd / sp.length; });
    });
    const names = Array.from(new Set([...Object.keys(paid), ...Object.keys(share)]));
    const balances = names.map(name => ({ name, paid: paid[name] || 0, share: share[name] || 0, net: (paid[name] || 0) - (share[name] || 0) }));
    const debtors = balances.filter(b => b.net < -1).map(b => ({ name: b.name, amt: -b.net })).sort((a, b) => b.amt - a.amt);
    const creditors = balances.filter(b => b.net > 1).map(b => ({ name: b.name, amt: b.net })).sort((a, b) => b.amt - a.amt);
    const transfers = [];
    let i = 0, j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amt = Math.min(debtors[i].amt, creditors[j].amt);
      if (amt >= 1) transfers.push({ from: debtors[i].name, to: creditors[j].name, twd: amt, foreign: amt / rate });
      debtors[i].amt -= amt; creditors[j].amt -= amt;
      if (debtors[i].amt < 1) i++;
      if (creditors[j].amt < 1) j++;
    }
    return { balances, transfers };
  }

  function renderTripExpenses() {
    const trip = getActiveTrip();
    if (!trip) return;
    const days = getTripDays(activeTripId);
    validateTripDayFilters(activeTripId);
    const cur = trip.currency || "JPY";
    const rate = Number(trip.exchange_rate) || 0.215;

    document.getElementById("expRateLabel").textContent = rate;
    document.getElementById("expForeignLbl").textContent = cur;
    const cvBtn = document.getElementById("openCvImportBtn");
    if (cvBtn) cvBtn.style.display = DB.isGuestMode() ? "none" : "inline-flex";
    document.getElementById("shopRateInput").value = rate;
    updateShopTaxCalc();

    syncDayFormDefaults({ only: "exp" });

    const expCurSel = document.getElementById("expCurrency");
    expCurSel.options[0].value = cur;
    expCurSel.options[0].textContent = cur === "JPY" ? "JPY ¥" : cur;

    renderPayerAndSplitControls(trip);

    const all = getTripExpenses(activeTripId);
    let sumForeign = 0, sumTwdOnly = 0, grandTwd = 0;
    const catSums = {};
    all.forEach(e => {
      const twd = expenseToTwd(e, rate);
      grandTwd += twd;
      if (e.currency === "TWD") sumTwdOnly += Number(e.amount) || 0;
      else sumForeign += Number(e.amount) || 0;
      catSums[e.category] = (catSums[e.category] || 0) + twd;
    });

    document.getElementById("expCountBadge").textContent = `${all.length} 筆`;
    document.getElementById("expTotalTwd").textContent = `NT$ ${fmtNum(grandTwd)}`;
    document.getElementById("expTotalForeign").textContent = `${cur === "JPY" ? "¥ " : cur + " "}${fmtNum(sumForeign)}`;
    document.getElementById("expOnlyTwd").textContent = `NT$ ${fmtNum(sumTwdOnly)}`;

    // Budget
    const budget = Number(trip.budget_twd) || 0;
    const fill = document.getElementById("budgetFill");
    const bLbl = document.getElementById("budgetLabel");
    if (budget > 0) {
      const pct = Math.round((grandTwd / budget) * 100);
      const rem = budget - grandTwd;
      fill.style.width = `${Math.min(100, pct)}%`;
      fill.className = "budget-fill" + (pct > 100 ? " over" : pct >= 80 ? " warn" : "");
      bLbl.textContent = rem >= 0 ? `🎯 預算 NT$ ${fmtNum(budget)}｜已用 ${pct}%（剩 NT$ ${fmtNum(rem)}）` : `⚠️ 預算超支 ${pct}%（多 NT$ ${fmtNum(-rem)}）`;
    } else {
      fill.style.width = "0%";
      bLbl.textContent = "🎯 尚未設定總預算";
    }

    // Split settlement
    const { balances, transfers } = computeSplit(trip, all);
    const splitBox = document.getElementById("splitSummary");
    if (!all.length) {
      splitBox.innerHTML = `<div class="small-muted">記帳時選擇付款人與分攤對象，這裡就會自動幫你算好旅伴結算！</div>`;
    } else {
      splitBox.innerHTML = balances.map(b => `
        <div style="display:flex;justify-content:space-between;font-size:12.5px;padding:3px 0;">
          <span><b>${escapeHtml(b.name)}</b>：先付 NT$ ${fmtNum(b.paid)}</span>
          <span class="small-muted">應攤 NT$ ${fmtNum(b.share)}</span>
        </div>
      `).join("") + (transfers.length ? transfers.map(tr => `
        <div class="settlement-row">
          <span>💸 ${escapeHtml(tr.from)} → 給 ${escapeHtml(tr.to)}</span>
          <span>NT$ ${fmtNum(tr.twd)} <span class="small-muted">(≈${cur === "JPY" ? "¥" : ""}${fmtNum(tr.foreign)})</span></span>
        </div>
      `).join("") : `<div class="settlement-row" style="background:var(--teal-soft);color:var(--teal);">✅ 目前帳目已結清！</div>`);
    }

    // Breakdown
    const bdCard = document.getElementById("expBreakdownCard");
    const entries = Object.entries(catSums).sort((a, b) => b[1] - a[1]);
    if (entries.length) {
      bdCard.style.display = "block";
      document.getElementById("expBreakdown").innerHTML = entries.map(([cat, val]) => {
        const pct = grandTwd > 0 ? Math.round((val / grandTwd) * 100) : 0;
        return `<div class="cat-bar-row"><div class="cat-bar-head"><span><b>${CAT_ICONS[cat] || "📦"} ${cat}</b> (${pct}%)</span><span><b>NT$ ${fmtNum(val)}</b></span></div><div class="cat-bar-track"><div class="cat-bar-fill" style="width:${pct}%"></div></div></div>`;
      }).join("");
    } else bdCard.style.display = "none";

    // Filter bar
    const dayByShort = new Map(days.map((d, idx) => [fmtShortDate(d.day_date), { d, idx }]));
    const dayFilters = ["全部", "行前", ...days.map(d => fmtShortDate(d.day_date))];
    const fBar = document.getElementById("expFilterBar");
    fBar.innerHTML = dayFilters.map(f => {
      const info = dayByShort.get(f);
      const tip = info ? ` title="${escapeHtml(formatDayOptionLabel(info.d, info.idx))}"` : "";
      return `<button type="button" class="filter-pill ${expFilter === f ? "active" : ""}" data-ef="${f}"${tip}>${f}</button>`;
    }).join("");
    fBar.querySelectorAll("[data-ef]").forEach(b => b.addEventListener("click", () => {
      expFilter = b.dataset.ef;
      if (expFilter !== "全部") {
        syncDayFormDefaults({ forceExpLabel: expFilter, only: "exp" });
      }
      renderTripExpenses();
    }));

    const filtered = expFilter === "全部" ? all : all.filter(e => e.day_label === expFilter);
    const listEl = document.getElementById("tripExpList");
    if (!filtered.length) {
      listEl.innerHTML = `<div class="small-muted" style="text-align:center;padding:18px;">尚無支出紀錄！</div>`;
      return;
    }

    const travelers = trip.travelers || ["我"];
    listEl.innerHTML = filtered.slice().reverse().map(e => {
      const origStr = e.currency === "TWD" ? `NT$ ${fmtNum(e.amount)}` : `${e.currency === "JPY" ? "¥ " : e.currency + " "}${fmtNum(e.amount)}`;
      const subStr = e.currency === "TWD" ? "台幣" : `≈ NT$ ${fmtNum(expenseToTwd(e, rate))}`;
      const payer = e.payer || travelers[0] || "我";
      const splits = Array.isArray(e.split_with) && e.split_with.length ? e.split_with : [payer];
      const splitTag = splits.length === travelers.length && splits.length > 1 ? "全員平分" : (splits.length === 1 && splits[0] === payer ? "自付" : `分攤:${splits.join("/")}`);

      if (editingExpId === e.id) {
        const allNames = Array.from(new Set([...travelers, payer, ...splits]));
        return `
          <div class="exp-item-wrap">
            <div class="inline-edit-box" style="margin-top:0;">
              <div style="font-size:12.5px;font-weight:800;color:var(--navy);margin-bottom:7px;">✏️ 編輯此筆花費</div>
              <div class="form-row-2">
                <select id="eeDay" class="jr-select">${buildDaySelectOptionsHtml(days, e.day_label || "行前", { mode: "short", emptyOption: { value: "行前", label: "行前預付", position: "start" } })}</select>
                <select id="eePay" class="jr-select">${EXP_PAYS.map(p => `<option value="${p}" ${e.pay_method === p ? "selected" : ""}>${p}</option>`).join("")}</select>
              </div>
              <input id="eeTitle" class="jr-input" type="text" value="${escapeHtml(e.title)}" style="margin-bottom:8px;" />
              <div class="form-row-amt">
                <input id="eeAmount" class="jr-input" type="number" inputmode="decimal" value="${escapeHtml(e.amount)}" />
                <select id="eeCurrency" class="jr-select">
                  <option value="${cur}" ${e.currency !== "TWD" ? "selected" : ""}>${cur}</option>
                  <option value="TWD" ${e.currency === "TWD" ? "selected" : ""}>TWD NT$</option>
                </select>
              </div>
              <div class="form-row-2">
                <select id="eeCat" class="jr-select">${EXP_CATS.map(c => `<option value="${c}" ${e.category === c ? "selected" : ""}>${CAT_ICONS[c]} ${c}</option>`).join("")}</select>
                <select id="eePayer" class="jr-select">${allNames.map(n => `<option value="${escapeHtml(n)}" ${payer === n ? "selected" : ""}>付：${escapeHtml(n)}</option>`).join("")}</select>
              </div>
              <div style="margin-bottom:6px;">
                <label class="jr-field-lbl">分攤對象：</label>
                <div class="split-chip-row" id="eeSplitGroup">
                  ${allNames.map(n => `<label class="split-chip ${splits.includes(n) ? "active" : ""}"><input type="checkbox" value="${escapeHtml(n)}" ${splits.includes(n) ? "checked" : ""} style="display:none;" />${escapeHtml(n)}</label>`).join("")}
                </div>
              </div>
              <div style="margin-bottom:6px;"><label class="jr-field-lbl">📷 上傳／更換收據照片</label><input id="eeReceiptFile" class="jr-input" type="file" accept="image/*" /></div>
              <div class="inline-edit-actions">
                <button type="button" class="btn-save-sm" data-exp-save="${e.id}">💾 儲存</button>
                <button type="button" class="btn-cancel-sm" data-exp-cancel>取消</button>
              </div>
            </div>
          </div>
        `;
      }

      return `
        <div class="exp-item-wrap">
          <div class="exp-item">
            <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
              ${e.receipt_url ? `<img class="attach-thumb" style="width:42px;height:42px;" src="${escapeHtml(e.receipt_url)}" alt="收據" data-zoom-img="${escapeHtml(e.receipt_url)}" data-zoom-cap="${escapeHtml(e.title)}" />` : ""}
              <div class="exp-left">
                <div class="exp-title">${CAT_ICONS[e.category] || "📦"} ${escapeHtml(e.title)}</div>
                <div class="exp-meta">${escapeHtml(e.day_label)}・${escapeHtml(e.category)}・${escapeHtml(e.pay_method)}・${escapeHtml(payer)}付(${escapeHtml(splitTag)})</div>
              </div>
            </div>
            <div class="exp-right">
              <div><div class="exp-amt">${origStr}</div><div class="exp-twd">${subStr}</div></div>
              <button type="button" class="del-btn" data-exp-edit="${e.id}">✏️</button>
              <button type="button" class="del-btn" data-exp-del="${e.id}">✕</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("[data-zoom-img]").forEach(img => img.addEventListener("click", () => openLightbox(img.dataset.zoomImg, img.dataset.zoomCap)));
    const sg = document.getElementById("eeSplitGroup");
    if (sg) sg.querySelectorAll("label.split-chip").forEach(l => { const cb = l.querySelector("input"); if (cb) cb.addEventListener("change", () => l.classList.toggle("active", cb.checked)); });
    listEl.querySelectorAll("[data-exp-edit]").forEach(btn => btn.addEventListener("click", () => { editingExpId = btn.dataset.expEdit; renderTripExpenses(); }));
    listEl.querySelectorAll("[data-exp-cancel]").forEach(btn => btn.addEventListener("click", () => { editingExpId = null; renderTripExpenses(); }));
    listEl.querySelectorAll("[data-exp-save]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const item = all.find(x => x.id === btn.dataset.expSave);
        const title = document.getElementById("eeTitle").value.trim();
        const amount = parseFloat(document.getElementById("eeAmount").value);
        if (!item || !title || isNaN(amount) || amount <= 0) { showToast("請輸入正確名稱與金額"); return; }
        let recUrl = item.receipt_url || "";
        const fEl = document.getElementById("eeReceiptFile");
        if (fEl && fEl.files && fEl.files[0]) {
          try { showToast("正在上傳收據..."); recUrl = await DB.uploadPhoto(fEl.files[0], "receipts"); }
          catch (err) { showToast("收據上傳失敗"); }
        }
        const checked = Array.from(document.querySelectorAll("#eeSplitGroup input:checked")).map(cb => cb.value);
        const payer = document.getElementById("eePayer").value;
        await DB.upsertExpense(Object.assign({}, item, {
          day_label: document.getElementById("eeDay").value,
          pay_method: document.getElementById("eePay").value,
          title, amount,
          currency: document.getElementById("eeCurrency").value,
          category: document.getElementById("eeCat").value,
          payer,
          split_with: checked.length ? checked : [payer],
          receipt_url: recUrl
        }));
        editingExpId = null;
        renderTripExpenses();
        showToast("已更新該筆花費 ✓");
      });
    });
    listEl.querySelectorAll("[data-exp-del]").forEach(btn => {
      btn.addEventListener("click", async () => {
        await DB.deleteExpense(btn.dataset.expDel);
        renderTripExpenses();
        showToast("已刪除花費");
      });
    });
  }

  document.getElementById("setBudgetBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    if (!trip) return;
    const next = prompt("設定本趟旅程總預算（台幣 NT$）：", String(trip.budget_twd || 60000));
    if (next === null) return;
    await DB.updateTrip(trip.id, { budget_twd: Math.max(0, Math.round(Number(next) || 0)) });
    renderTripExpenses();
    showToast("已更新總預算 ✓");
  });

  document.getElementById("expAddBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    const titleEl = document.getElementById("expTitle");
    const amtEl = document.getElementById("expAmount");
    const title = titleEl.value.trim();
    const amount = parseFloat(amtEl.value);
    if (!trip || !title || isNaN(amount) || amount <= 0) { showToast("請輸入項目與正確金額"); return; }
    let recUrl = "";
    const fEl = document.getElementById("expReceiptFile");
    if (fEl.files && fEl.files[0]) {
      try { showToast("正在上傳收據..."); recUrl = await DB.uploadPhoto(fEl.files[0], "receipts"); }
      catch (err) { showToast("收據上傳失敗"); }
    }
    const payer = document.getElementById("expPayer").value || (trip.travelers && trip.travelers[0]) || "我";
    const mode = document.getElementById("expSplitMode").value;
    const splitWith = mode === "self" ? [payer] : mode === "custom" ? (formCustomSplit.length ? formCustomSplit.slice() : [payer]) : (trip.travelers || [payer]).slice();

    await DB.upsertExpense({
      id: DB.makeUuid(),
      trip_id: trip.id,
      day_label: document.getElementById("expDay").value,
      category: selectedExpCat,
      title, amount,
      currency: document.getElementById("expCurrency").value,
      exchange_rate: Number(trip.exchange_rate) || 0.215,
      pay_method: document.getElementById("expPay").value,
      payer,
      split_with: splitWith,
      receipt_url: recUrl
    });
    titleEl.value = ""; amtEl.value = ""; fEl.value = "";
    renderTripExpenses();
    showToast("已新增花費紀錄 ✓");
  });

  // Tax-free calc
  function updateShopTaxCalc() {
    const trip = getActiveTrip();
    const rate = parseFloat(document.getElementById("shopRateInput").value) || (trip && trip.exchange_rate) || 0.215;
    const val = parseFloat(document.getElementById("shopJpyInput").value);
    if (isNaN(val) || val <= 0) {
      document.getElementById("shopTaxIncludedTwd").textContent = "NT$ 0";
      document.getElementById("shopTaxFreeVal").textContent = "0 / NT$ 0";
      return;
    }
    const tf = Math.round(val / 1.1);
    document.getElementById("shopTaxIncludedTwd").textContent = `NT$ ${fmtNum(val * rate)}`;
    document.getElementById("shopTaxFreeVal").textContent = `${fmtNum(tf)} / NT$ ${fmtNum(tf * rate)}`;
  }
  document.getElementById("shopJpyInput").addEventListener("input", updateShopTaxCalc);
  document.getElementById("shopRateInput").addEventListener("input", async (e) => {
    const r = parseFloat(e.target.value);
    const trip = getActiveTrip();
    if (trip && r > 0) {
      await DB.updateTrip(trip.id, { exchange_rate: r });
      updateShopTaxCalc();
      renderTripExpenses();
    }
  });
  document.querySelectorAll("[data-shop-jpy]").forEach(b => b.addEventListener("click", () => { document.getElementById("shopJpyInput").value = b.dataset.shopJpy; updateShopTaxCalc(); }));
  function prefillShop(tf) {
    const val = parseFloat(document.getElementById("shopJpyInput").value);
    if (isNaN(val) || val <= 0) { showToast("請先輸入標價"); return; }
    document.getElementById("expAmount").value = tf ? Math.round(val / 1.1) : Math.round(val);
    selectedExpCat = "購物";
    document.querySelectorAll("#catSelector .cat-btn").forEach(b => b.classList.toggle("active", b.dataset.cat === "購物"));
    const tEl = document.getElementById("expTitle");
    if (!tEl.value.trim()) tEl.value = tf ? "免稅購物" : "購物";
    tEl.focus();
    showToast("已帶入記帳表單 ✓");
  }
  document.getElementById("shopUseFullBtn").addEventListener("click", () => prefillShop(false));
  document.getElementById("shopUseTaxFreeBtn").addEventListener("click", () => prefillShop(true));

  document.getElementById("expCopyBtn").addEventListener("click", () => {
    const trip = getActiveTrip();
    const exps = getTripExpenses(activeTripId);
    if (!trip || !exps.length) { showToast("尚無記帳資料"); return; }
    let tot = 0;
    const lines = [`【${trip.title} 支出明細】`];
    exps.forEach(e => {
      const twd = Math.round(expenseToTwd(e, trip.exchange_rate));
      tot += twd;
      lines.push(`• [${e.day_label}] ${e.category}｜${e.title}：${e.currency} ${fmtNum(e.amount)} (≈NT$${fmtNum(twd)}・${e.payer}付)`);
    });
    lines.push(`總計約：NT$ ${fmtNum(tot)}`);
    const { transfers } = computeSplit(trip, exps);
    if (transfers.length) {
      lines.push("🤝 分帳結算：");
      transfers.forEach(tr => lines.push(`  • ${tr.from} → ${tr.to}：NT$ ${fmtNum(tr.twd)}`));
    }
    navigator.clipboard && navigator.clipboard.writeText(lines.join("\n")).then(() => showToast("已複製摘要！"));
  });

  document.getElementById("expCsvBtn").addEventListener("click", () => {
    const trip = getActiveTrip();
    const exps = getTripExpenses(activeTripId);
    if (!trip || !exps.length) { showToast("尚無記帳資料"); return; }
    const header = ["日期", "分類", "項目", "金額", "幣別", "約略台幣", "付款方式", "付款人", "分攤對象"];
    const rows = exps.map(e => [e.day_label, e.category, `"${String(e.title).replace(/"/g, '""')}"`, e.amount, e.currency, Math.round(expenseToTwd(e, trip.exchange_rate)), e.pay_method, e.payer, `"${(e.split_with || []).join("/")}"`].join(","));
    const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${trip.title}_expenses.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("已匯出 CSV ✓");
  });

  // ---- Card Vault -> Travel Hub One-Click Expense Sync ----
  const cvImportModal = document.getElementById("cvImportModal");
  const cvImpStatusBox = document.getElementById("cvImpStatusBox");
  const cvImpFilterSummary = document.getElementById("cvImpFilterSummary");
  const cvImpFilterToggleBtn = document.getElementById("cvImpFilterToggleBtn");
  const cvImpFilterBody = document.getElementById("cvImpFilterBody");
  const cvImpFromEl = document.getElementById("cvImpFrom");
  const cvImpToEl = document.getElementById("cvImpTo");
  const cvImpCatBar = document.getElementById("cvImpCatBar");
  const cvImpSearchEl = document.getElementById("cvImpSearch");
  const cvImpPayerEl = document.getElementById("cvImpPayer");
  const cvImpSplitModeEl = document.getElementById("cvImpSplitMode");
  const cvImpHideImportedEl = document.getElementById("cvImpHideImported");
  const cvImpListEl = document.getElementById("cvImpList");
  const cvImpConfirmBtn = document.getElementById("cvImpConfirmBtn");

  const cvImpState = {
    source: "",
    rawRows: [],
    selectedCats: new Set(),
    travelOnlyMode: true,
    selectedIds: new Set(),
    catOverrides: new Map(),
    search: "",
    hideImported: false,
    filterExpanded: false
  };

  function getCvTxCatInfo(tx) {
    const m = (tx && tx.meta && typeof tx.meta === "object") ? tx.meta : {};
    const sym = String(tx && tx.symbol || "").trim();
    const pnlKey = String(m.pnl_key || m.cat || sym || "").trim();
    const catId = String(m.cat_id || "").trim();
    const rawCatName = String(m.cat_name || tx && tx.name || sym || "其他").trim();
    const plainName = rawCatName.replace(/^[^\u4e00-\u9fffA-Za-z0-9]+/, "").trim() || rawCatName;
    const isTravel = sym === "travel" || pnlKey === "travel" || catId === "travel" || /旅遊|旅行|出國|旅費/.test(plainName);
    const key = catId ? `cat:${catId}` : (isTravel ? "travel" : `sym:${sym || plainName}`);
    let label = rawCatName;
    if (m.cat_name) {
      label = isTravel && !/^[^\u4e00-\u9fffA-Za-z0-9]/.test(rawCatName) ? `✈️ ${rawCatName}` : rawCatName;
    } else if (isTravel && (plainName === "travel" || !plainName)) {
      label = "✈️ 旅遊支出";
    }
    return { key, label, plainName, isTravel };
  }

  function inferTravelExpCatFromCv(tx) {
    const m = (tx && tx.meta && typeof tx.meta === "object") ? tx.meta : {};
    const hay = `${m.cat_name || ""} ${tx.name || ""} ${m.tag || ""} ${tx.note || ""}`;
    if (/餐飲|飲食|美食|拉麵|咖啡|早餐|午餐|晚餐|宵夜|壽司|燒肉|餐廳|居酒屋|甜點|茶|酒|超商|超市|麵包|便當|廣島燒|牛排|海鮮/i.test(hay)) return "餐飲";
    if (/交通|新幹線|JR|地鐵|電車|巴士|公車|機票|航空|航班|計程車|Uber|油資|停車|租車|渡輪|船票|ICOCA|Suica|PASMO|Pass|高鐵|捷運/i.test(hay)) return "交通";
    if (/住宿|飯店|旅館|酒店|民宿|Hotel|Airbnb|訂房|Agoda|Booking|溫泉旅館|Hostel/i.test(hay)) return "住宿";
    if (/門票|票券|入場|纜車|博物館|美術館|遊樂園|樂園|觀景台|體驗|Klook|KKday|展望台|神社|城堡/i.test(hay)) return "門票";
    if (/購物|藥妝|伴手禮|免稅|百貨|Outlet|服飾|電器|松本清|大國|唐吉訶德|日用|禮物|精品|Bic|Uniqlo|GU|Donki|零食/i.test(hay)) return "購物";
    return "其他";
  }

  function inferTravelPayFromCv(tx) {
    const m = (tx && tx.meta && typeof tx.meta === "object") ? tx.meta : {};
    const acct = String(m.account_name || "").trim();
    if (/現金|Cash|鈔|零錢/i.test(acct)) return "💴 現金";
    if (/ICOCA|Suica|PASMO|IC卡|悠遊|一卡通|交通卡/i.test(acct)) return "🐧 IC卡";
    return "💳 信用卡";
  }

  function mapCvTxToTripExpensePreview(tx, trip, days, existingExpIds) {
    const m = (tx && tx.meta && typeof tx.meta === "object") ? tx.meta : {};
    const catInfo = getCvTxCatInfo(tx);
    const txDate = String(tx.tx_date || "").slice(0, 10);
    const tripCur = (trip.currency || "JPY").toUpperCase();
    const tripRate = Number(trip.exchange_rate) || 0.215;

    const origCcy = String(m.orig_ccy || tx.currency || "TWD").toUpperCase();
    const origAmt = Number(m.orig_amt) || 0;
    const twdAmt = Math.round(Number(tx.amount) || 0);
    const rawFx = Number(m.fx_rate) || 0;

    let currency = "TWD";
    let amount = twdAmt;
    let exchange_rate = tripRate;
    let extraCcyHint = "";

    if (origCcy === tripCur && origAmt > 0) {
      currency = tripCur;
      amount = origAmt;
      if (rawFx > 0 && rawFx !== 1) exchange_rate = rawFx;
      else if (twdAmt > 0) exchange_rate = Number((twdAmt / origAmt).toFixed(4));
    } else if (origCcy !== "TWD" && origAmt > 0 && twdAmt > 0) {
      currency = "TWD";
      amount = twdAmt;
      extraCcyHint = `${origCcy} ${fmtNum(origAmt)}`;
    } else if (origCcy === "TWD" && origAmt > 0) {
      currency = "TWD";
      amount = Math.round(origAmt);
    }

    // Clean auto-generated fx prefix from Card Vault ieNote (e.g. "JPY 5,000 × 0.215・松本清")
    let cleanNote = String(tx.note || "").trim();
    cleanNote = cleanNote.replace(/^[A-Z]{3}\s+[\d,.]+\s*[×xX*]\s*[\d.]+\s*[・·\-—]?\s*/, "").trim();
    const tag = String(m.tag || "").trim();
    const acctName = String(m.account_name || "").trim();

    let title = cleanNote || tag || catInfo.plainName || "旅遊消費";
    if (extraCcyHint && !title.includes(origCcy)) {
      title = `${title} (${extraCcyHint})`;
    }

    const startD = trip.start_date || (days[0] && days[0].day_date) || "";
    const day_label = (startD && txDate && txDate < startD) ? "行前" : fmtShortDate(txDate);
    const mappedId = DB.makeDeterministicUuid(`cvimp::${trip.id}::${tx.id}`);
    const alreadyImported = existingExpIds.has(mappedId);
    const estTwd = currency === "TWD" ? amount : Math.round(amount * exchange_rate);
    const travelCat = cvImpState.catOverrides.get(tx.id) || inferTravelExpCatFromCv(tx);

    return {
      tx,
      txId: tx.id,
      mappedId,
      alreadyImported,
      txDate,
      day_label,
      title,
      amount,
      currency,
      exchange_rate,
      estTwd,
      pay_method: inferTravelPayFromCv(tx),
      travelCat,
      cvCatInfo: catInfo,
      acctName,
      tag
    };
  }

  function updateCvImpFilterUi() {
    const trip = getActiveTrip();
    if (!trip) return;
    if (cvImpFilterBody) cvImpFilterBody.classList.toggle("is-collapsed", !cvImpState.filterExpanded);
    if (cvImpFilterToggleBtn) {
      cvImpFilterToggleBtn.textContent = cvImpState.filterExpanded ? "🎛️ 收合條件 ▴" : "🎛️ 調整條件 ▾";
    }
    const fromStr = cvImpFromEl && cvImpFromEl.value ? fmtShortDate(cvImpFromEl.value) : "";
    const toStr = cvImpToEl && cvImpToEl.value ? fmtShortDate(cvImpToEl.value) : "";
    const catDesc = cvImpState.travelOnlyMode
      ? "✈️ 僅旅遊類別"
      : (cvImpState.selectedCats.size ? `🏷️ 已選 ${cvImpState.selectedCats.size} 類` : "🏷️ 未選類別");
    if (cvImpFilterSummary) {
      cvImpFilterSummary.textContent = `📅 ${fromStr}–${toStr} · ${catDesc}${cvImpState.search ? ` · 🔍${cvImpState.search}` : ""}`;
    }
  }

  function getFilteredCvPreviewItems() {
    const trip = getActiveTrip();
    if (!trip) return [];
    const days = getTripDays(trip.id);
    const existingIds = new Set(getTripExpenses(trip.id).map(e => e.id));
    const q = (cvImpState.search || "").trim().toLowerCase();

    return cvImpState.rawRows
      .map(tx => mapCvTxToTripExpensePreview(tx, trip, days, existingIds))
      .filter(it => {
        if (cvImpState.travelOnlyMode) {
          if (!it.cvCatInfo.isTravel) return false;
        } else if (cvImpState.selectedCats.size > 0) {
          if (!cvImpState.selectedCats.has(it.cvCatInfo.key)) return false;
        } else {
          return false;
        }
        if (cvImpState.hideImported && it.alreadyImported) return false;
        if (q) {
          const hay = `${it.title} ${it.txDate} ${it.cvCatInfo.label} ${it.acctName} ${it.tag} ${it.tx.note || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }

  function renderCvImportModal() {
    const trip = getActiveTrip();
    if (!trip) return;
    updateCvImpFilterUi();

    // Build category pills from all rows fetched in current date range
    const catMap = new Map();
    cvImpState.rawRows.forEach(tx => {
      const info = getCvTxCatInfo(tx);
      if (!catMap.has(info.key)) catMap.set(info.key, { key: info.key, label: info.label, isTravel: info.isTravel, count: 0 });
      catMap.get(info.key).count++;
    });
    const catList = Array.from(catMap.values()).sort((a, b) => (b.isTravel - a.isTravel) || (b.count - a.count));

    if (cvImpCatBar) {
      if (!catList.length) {
        cvImpCatBar.innerHTML = `<span class="small-muted">此日期區間尚無消費類別</span>`;
      } else {
        cvImpCatBar.innerHTML = catList.map(c => {
          const active = cvImpState.travelOnlyMode ? c.isTravel : cvImpState.selectedCats.has(c.key);
          return `<button type="button" class="filter-pill ${active ? "active" : ""}" data-cv-cat="${escapeHtml(c.key)}">${escapeHtml(c.label)} (${c.count})</button>`;
        }).join("");
        cvImpCatBar.querySelectorAll("[data-cv-cat]").forEach(btn => {
          btn.addEventListener("click", () => {
            const k = btn.dataset.cvCat;
            if (cvImpState.travelOnlyMode) {
              cvImpState.travelOnlyMode = false;
              cvImpState.selectedCats = new Set(catList.filter(c => c.isTravel).map(c => c.key));
            }
            if (cvImpState.selectedCats.has(k)) cvImpState.selectedCats.delete(k);
            else cvImpState.selectedCats.add(k);
            // Auto-select newly revealed unimported items in clicked category
            const curItems = getFilteredCvPreviewItems();
            curItems.forEach(it => {
              if (it.cvCatInfo.key === k && !it.alreadyImported && cvImpState.selectedCats.has(k)) {
                cvImpState.selectedIds.add(it.txId);
              }
            });
            renderCvImportModal();
          });
        });
      }
    }

    const items = getFilteredCvPreviewItems();
    const visibleIds = new Set(items.map(it => it.txId));
    // Keep confirm totals strictly scoped to currently visible filtered items
    const checkedItems = items.filter(it => cvImpState.selectedIds.has(it.txId));
    const checkedTwd = checkedItems.reduce((s, it) => s + it.estTwd, 0);
    const unimportedCnt = items.filter(it => !it.alreadyImported).length;
    const importedCnt = items.filter(it => it.alreadyImported).length;

    // Status box
    if (cvImpState.source === "guest_blocked") {
      cvImpStatusBox.innerHTML = `🔒 旅伴密碼模式無法讀取個人 Card Vault 帳本。請以本人帳號登入 Supabase 後再使用。`;
    } else if (cvImpState.source === "offline") {
      cvImpStatusBox.innerHTML = `📴 尚未登入 Supabase 雲端帳號（且本機無 Card Vault 快取）。<button type="button" id="cvImpGoLoginBtn" class="jr-edit-toggle" style="margin-left:6px;background:var(--navy);color:#fff;">☁️ 立即登入</button>`;
      const loginBtn = document.getElementById("cvImpGoLoginBtn");
      if (loginBtn) loginBtn.addEventListener("click", () => {
        cvImportModal.classList.remove("open");
        document.getElementById("authModal").classList.add("open");
      });
    } else if (cvImpState.source === "missing_table") {
      cvImpStatusBox.innerHTML = `⚠️ 目前的 Supabase 資料庫尚未找到 Card Vault 的 <code>fin_transactions</code> 資料表。`;
    } else {
      const srcTag = cvImpState.source === "cloud" ? "☁️ Supabase 雲端帳本" : "💾 本機 Card Vault 快取";
      cvImpStatusBox.innerHTML = `${srcTag}｜此區間共 <b>${cvImpState.rawRows.length}</b> 筆支出，符合條件 <b>${items.length}</b> 筆（待帶入 <b style="color:var(--teal);">${unimportedCnt}</b> 筆・已帶入 ${importedCnt} 筆）`;
    }

    if (cvImpConfirmBtn) {
      cvImpConfirmBtn.disabled = checkedItems.length === 0;
      cvImpConfirmBtn.textContent = checkedItems.length
        ? `📥 一鍵帶入已選 ${checkedItems.length} 筆（約 NT$ ${fmtNum(checkedTwd)}）`
        : "📥 請先勾選要帶入的消費";
    }

    if (!items.length) {
      const hasOtherCats = cvImpState.rawRows.length > 0 && cvImpState.travelOnlyMode;
      cvImpListEl.innerHTML = `
        <div class="small-muted" style="text-align:center;padding:18px 10px;line-height:1.6;">
          ${cvImpState.source === "offline" || cvImpState.source === "guest_blocked" || cvImpState.source === "missing_table"
            ? "登入共用 Supabase 帳號後，即可自動讀取 Card Vault 記帳明細。"
            : hasOtherCats
              ? `此日期區間內共有 <b>${cvImpState.rawRows.length}</b> 筆消費，但沒有標記為「✈️ 旅遊」類別的紀錄。<div style="display:flex;justify-content:center;gap:6px;margin-top:8px;flex-wrap:wrap;"><button type="button" id="cvImpShowAllCatsBtn" class="jr-edit-toggle" style="background:var(--teal-soft);color:var(--teal);">👀 顯示此區間全部類別 (${cvImpState.rawRows.length})</button><button type="button" id="cvImpExpandPre90Btn" class="jr-edit-toggle">📅 改抓含行前 90 天</button></div>`
              : `此日期與條件下沒有找到消費紀錄。<div style="margin-top:8px;"><button type="button" id="cvImpExpandPre90Btn" class="jr-edit-toggle">📅 試試擴大含行前 90 天（抓機票／住宿預付）</button></div>`
          }
        </div>
      `;
      const showAllBtn = document.getElementById("cvImpShowAllCatsBtn");
      if (showAllBtn) showAllBtn.addEventListener("click", () => {
        cvImpState.travelOnlyMode = false;
        cvImpState.selectedCats = new Set(catList.map(c => c.key));
        cvImpState.selectedIds = new Set(getFilteredCvPreviewItems().filter(x => !x.alreadyImported).map(x => x.txId));
        renderCvImportModal();
      });
      const pre90Btn = document.getElementById("cvImpExpandPre90Btn");
      if (pre90Btn) pre90Btn.addEventListener("click", () => applyCvRangePreset("pre90"));
      return;
    }

    cvImpListEl.innerHTML = items.map(it => {
      const checked = cvImpState.selectedIds.has(it.txId);
      const amtStr = it.currency === "TWD"
        ? `NT$ ${fmtNum(it.amount)}`
        : `${it.currency === "JPY" ? "¥" : it.currency + " "}${fmtNum(it.amount)} (≈NT$${fmtNum(it.estTwd)})`;
      return `
        <div class="cv-imp-row ${it.alreadyImported ? "is-imported" : ""}">
          <input type="checkbox" data-cv-chk="${escapeHtml(it.txId)}" ${checked ? "checked" : ""} style="margin-top:3px;width:17px;height:17px;accent-color:var(--teal);flex-shrink:0;" />
          <div class="cv-imp-row-main">
            <div class="cv-imp-row-top">
              <div class="cv-imp-title">${escapeHtml(it.title)}</div>
              <div class="cv-imp-amt">${amtStr}</div>
            </div>
            <div class="cv-imp-meta">
              <span class="badge ${it.day_label === "行前" ? "badge-amber" : "badge-navy"}" style="font-size:10px;padding:0 5px;">${escapeHtml(it.day_label)}</span>
              ${escapeHtml(it.txDate)} · ${escapeHtml(it.cvCatInfo.label)}${it.acctName ? ` · 💳 ${escapeHtml(it.acctName)}` : ""}${it.tag ? ` · #${escapeHtml(it.tag)}` : ""}
            </div>
            <div class="cv-imp-row-controls">
              <select class="jr-select cv-imp-cat-sel" data-cv-cat-map="${escapeHtml(it.txId)}" title="帶入後的旅遊記帳分類">
                ${EXP_CATS.map(c => `<option value="${c}" ${it.travelCat === c ? "selected" : ""}>${CAT_ICONS[c] || "📦"} ${c}</option>`).join("")}
              </select>
              ${it.alreadyImported
                ? `<span class="badge badge-teal" style="font-size:10px;padding:1px 6px;">✅ 已帶入（勾選可覆寫更新）</span>`
                : `<span class="small-muted">${escapeHtml(it.pay_method)}</span>`
              }
            </div>
          </div>
        </div>
      `;
    }).join("");

    cvImpListEl.querySelectorAll("[data-cv-chk]").forEach(chk => {
      chk.addEventListener("change", () => {
        const id = chk.dataset.cvChk;
        if (chk.checked) cvImpState.selectedIds.add(id);
        else cvImpState.selectedIds.delete(id);
        renderCvImportModal();
      });
    });
    cvImpListEl.querySelectorAll("[data-cv-cat-map]").forEach(sel => {
      sel.addEventListener("change", () => {
        cvImpState.catOverrides.set(sel.dataset.cvCatMap, sel.value);
      });
    });
  }

  async function loadCvExpensesForModal(autoSelectNew = true) {
    const trip = getActiveTrip();
    if (!trip) return;
    cvImpStatusBox.textContent = "⏳ 正在從 Card Vault 讀取記帳明細...";
    cvImpListEl.innerHTML = `<div class="small-muted" style="text-align:center;padding:18px;">載入中...</div>`;
    if (cvImpConfirmBtn) cvImpConfirmBtn.disabled = true;
    try {
      const res = await DB.fetchCardVaultExpenses(cvImpFromEl.value, cvImpToEl.value);
      cvImpState.source = res.source;
      cvImpState.rawRows = res.rows || [];
      if (autoSelectNew) {
        const items = getFilteredCvPreviewItems();
        cvImpState.selectedIds = new Set(items.filter(it => !it.alreadyImported).map(it => it.txId));
      }
      renderCvImportModal();
    } catch (err) {
      cvImpStatusBox.textContent = `❌ 讀取失敗：${err.message || err}`;
      cvImpListEl.innerHTML = "";
    }
  }

  function applyCvRangePreset(presetKey) {
    const trip = getActiveTrip();
    if (!trip) return;
    const days = getTripDays(trip.id);
    const startD = trip.start_date || (days[0] && days[0].day_date) || getJstParts().iso;
    const endD = trip.end_date || (days[days.length - 1] && days[days.length - 1].day_date) || startD;
    let from = startD;
    if (presetKey === "pre30") from = addDaysToIso(startD, -30);
    else if (presetKey === "pre90") from = addDaysToIso(startD, -90);
    else if (presetKey === "pre180") from = addDaysToIso(startD, -180);
    cvImpFromEl.value = from;
    cvImpToEl.value = endD;
    loadCvExpensesForModal(true);
  }

  function openCvImportModal() {
    const trip = getActiveTrip();
    if (!trip) return;
    const days = getTripDays(trip.id);
    const startD = trip.start_date || (days[0] && days[0].day_date) || getJstParts().iso;
    const endD = trip.end_date || (days[days.length - 1] && days[days.length - 1].day_date) || startD;

    // User default preferences: exact trip start~end date & travel category ONLY; collapsible filter panel starts compact
    cvImpFromEl.value = startD;
    cvImpToEl.value = endD;
    cvImpState.travelOnlyMode = true;
    cvImpState.selectedCats = new Set();
    cvImpState.selectedIds = new Set();
    cvImpState.catOverrides = new Map();
    cvImpState.search = "";
    cvImpState.hideImported = false;
    cvImpState.filterExpanded = false;
    if (cvImpSearchEl) cvImpSearchEl.value = "";
    if (cvImpHideImportedEl) cvImpHideImportedEl.checked = false;

    const travelers = (trip.travelers && trip.travelers.length) ? trip.travelers : ["我", "旅伴"];
    if (cvImpPayerEl) {
      cvImpPayerEl.innerHTML = travelers.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    }
    if (cvImpSplitModeEl) cvImpSplitModeEl.value = "self";

    cvImportModal.classList.add("open");
    loadCvExpensesForModal(true);
  }

  const openCvImportBtn = document.getElementById("openCvImportBtn");
  if (openCvImportBtn) openCvImportBtn.addEventListener("click", openCvImportModal);
  const cvImpCloseBtn = document.getElementById("cvImpCloseBtn");
  const cvImpCancelBtn = document.getElementById("cvImpCancelBtn");
  if (cvImpCloseBtn) cvImpCloseBtn.addEventListener("click", () => cvImportModal.classList.remove("open"));
  if (cvImpCancelBtn) cvImpCancelBtn.addEventListener("click", () => cvImportModal.classList.remove("open"));
  if (cvImportModal) cvImportModal.addEventListener("click", (e) => { if (e.target === cvImportModal) cvImportModal.classList.remove("open"); });

  if (cvImpFilterToggleBtn) {
    cvImpFilterToggleBtn.addEventListener("click", () => {
      cvImpState.filterExpanded = !cvImpState.filterExpanded;
      updateCvImpFilterUi();
    });
  }
  const cvImpRefreshBtn = document.getElementById("cvImpRefreshBtn");
  if (cvImpRefreshBtn) cvImpRefreshBtn.addEventListener("click", () => loadCvExpensesForModal(true));
  if (cvImpFromEl) cvImpFromEl.addEventListener("change", () => loadCvExpensesForModal(true));
  if (cvImpToEl) cvImpToEl.addEventListener("change", () => loadCvExpensesForModal(true));
  document.querySelectorAll("[data-cv-range]").forEach(btn => {
    btn.addEventListener("click", () => applyCvRangePreset(btn.dataset.cvRange));
  });
  const cvImpCatTravelOnlyBtn = document.getElementById("cvImpCatTravelOnlyBtn");
  if (cvImpCatTravelOnlyBtn) cvImpCatTravelOnlyBtn.addEventListener("click", () => {
    cvImpState.travelOnlyMode = true;
    cvImpState.selectedIds = new Set(getFilteredCvPreviewItems().filter(x => !x.alreadyImported).map(x => x.txId));
    renderCvImportModal();
  });
  const cvImpCatAllBtn = document.getElementById("cvImpCatAllBtn");
  if (cvImpCatAllBtn) cvImpCatAllBtn.addEventListener("click", () => {
    cvImpState.travelOnlyMode = false;
    cvImpState.selectedCats = new Set(cvImpState.rawRows.map(tx => getCvTxCatInfo(tx).key));
    cvImpState.selectedIds = new Set(getFilteredCvPreviewItems().filter(x => !x.alreadyImported).map(x => x.txId));
    renderCvImportModal();
  });
  if (cvImpSearchEl) cvImpSearchEl.addEventListener("input", () => {
    cvImpState.search = cvImpSearchEl.value.trim();
    renderCvImportModal();
  });
  if (cvImpHideImportedEl) cvImpHideImportedEl.addEventListener("change", () => {
    cvImpState.hideImported = !!cvImpHideImportedEl.checked;
    renderCvImportModal();
  });
  const cvImpSelectNewBtn = document.getElementById("cvImpSelectNewBtn");
  if (cvImpSelectNewBtn) cvImpSelectNewBtn.addEventListener("click", () => {
    getFilteredCvPreviewItems().forEach(it => {
      if (!it.alreadyImported) cvImpState.selectedIds.add(it.txId);
    });
    renderCvImportModal();
  });
  const cvImpSelectNoneBtn = document.getElementById("cvImpSelectNoneBtn");
  if (cvImpSelectNoneBtn) cvImpSelectNoneBtn.addEventListener("click", () => {
    cvImpState.selectedIds.clear();
    renderCvImportModal();
  });
  if (cvImpConfirmBtn) {
    cvImpConfirmBtn.addEventListener("click", async () => {
      const trip = getActiveTrip();
      if (!trip) return;
      const items = getFilteredCvPreviewItems().filter(it => cvImpState.selectedIds.has(it.txId));
      if (!items.length) { showToast("請至少勾選一筆消費"); return; }

      const payer = (cvImpPayerEl && cvImpPayerEl.value) || (trip.travelers && trip.travelers[0]) || "我";
      const splitMode = (cvImpSplitModeEl && cvImpSplitModeEl.value) || "self";
      const splitWith = splitMode === "all" ? ((trip.travelers && trip.travelers.length) ? trip.travelers.slice() : [payer]) : [payer];

      const rows = items.map(it => ({
        id: it.mappedId,
        trip_id: trip.id,
        day_label: it.day_label,
        category: it.travelCat,
        title: it.title,
        amount: it.amount,
        currency: it.currency,
        exchange_rate: it.exchange_rate,
        pay_method: it.pay_method,
        payer,
        split_with: splitWith.slice(),
        receipt_url: ""
      }));

      const totalTwd = items.reduce((s, it) => s + it.estTwd, 0);
      cvImpConfirmBtn.disabled = true;
      try {
        await DB.batchUpsertExpenses(rows);
        cvImportModal.classList.remove("open");
        renderTripExpenses();
        renderHubTrips();
        showToast(`已從 Card Vault 帶入 ${rows.length} 筆消費（約 NT$ ${fmtNum(totalTwd)}）✓`);
      } catch (err) {
        showToast("帶入失敗：" + (err.message || err));
        cvImpConfirmBtn.disabled = false;
      }
    });
  }

  // ---- Trip View 5 Sub-views: Digital Folder, Checklists, Weather, JP Cards, Settings (+ Per-Trip PIN!) ----
  const DOC_TYPES = ["🎟️ 門票／QR Code", "✈️ 電子機票", "🏨 飯店確認信", "🚆 交通票券", "🛡️ 保險／簽證", "📄 其他文件"];
  const DOC_STATUSES = ["已備妥", "待領取", "已使用"];
  const QUICK_DOC_PRESETS = {
    flight: { cat: "✈️ 電子機票", name: "去程／回程電子機票", note: "建議將航空公司寄來的電子機票 PDF 或登機證 QR 截圖上傳，並填入訂位代號 (PNR)", pinned: true },
    hotel: { cat: "🏨 飯店確認信", name: "飯店訂房確認信", note: "入住出示訂房確認編號或 PDF；可備註入住／退房時間與飯店電話", pinned: true },
    ticket: { cat: "🎟️ 門票／QR Code", name: "預購景點門票 QR", note: "過閘門點「🔍 出示憑證」即切換純白高對比畫面供掃碼", pinned: false },
    transit: { cat: "🚆 交通票券", name: "JR Pass／交通票券憑證", note: "領票記得攜帶護照與當初刷卡的原實體信用卡", pinned: false },
    insurance: { cat: "🛡️ 保險／簽證", name: "Visit Japan Web QR／旅平險保單", note: "入境審查與海關申報 QR 截圖或海外緊急救援電話", pinned: true }
  };

  function stripFileExt(name) {
    return String(name || "").replace(/\.[^.]+$/, "").trim() || "未命名文件";
  }

  function updatePendingFilesPreview() {
    const preview = document.getElementById("docSelectedPreview");
    if (!preview) return;
    if (!pendingDocFiles.length) {
      preview.style.display = "none";
      preview.textContent = "";
      return;
    }
    const labels = pendingDocFiles.map(f => {
      const kb = Math.max(1, Math.round((f.size || 0) / 1024));
      const sizeStr = kb >= 1024 ? `${(kb / 1024).toFixed(1)}MB` : `${kb}KB`;
      return `${f.type === "application/pdf" || /\.pdf$/i.test(f.name) ? "📄" : "🖼️"} ${f.name} (${sizeStr})`;
    });
    preview.style.display = "block";
    preview.innerHTML = `已選取 ${pendingDocFiles.length} 個檔案：${escapeHtml(labels.join("、"))} <button type="button" id="clearPendingDocFilesBtn" class="link-del" style="color:var(--accent);font-weight:800;margin-left:6px;">✕ 清除</button>`;
    const clr = document.getElementById("clearPendingDocFilesBtn");
    if (clr) {
      clr.addEventListener("click", () => {
        pendingDocFiles = [];
        const inp = document.getElementById("docFiles");
        if (inp) inp.value = "";
        updatePendingFilesPreview();
      });
    }
  }

  const docFilesInput = document.getElementById("docFiles");
  const docDropzone = document.getElementById("docDropzone");
  if (docFilesInput) {
    docFilesInput.addEventListener("change", () => {
      pendingDocFiles = Array.from(docFilesInput.files || []);
      const nameEl = document.getElementById("docName");
      if (pendingDocFiles.length === 1 && nameEl && !nameEl.value.trim()) {
        nameEl.value = stripFileExt(pendingDocFiles[0].name);
      }
      updatePendingFilesPreview();
    });
  }
  if (docDropzone) {
    ["dragenter", "dragover"].forEach(evt => {
      docDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        docDropzone.classList.add("dragover");
      });
    });
    ["dragleave", "drop"].forEach(evt => {
      docDropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        docDropzone.classList.remove("dragover");
      });
    });
    docDropzone.addEventListener("drop", (e) => {
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      if (!files.length) return;
      pendingDocFiles = files;
      const nameEl = document.getElementById("docName");
      if (pendingDocFiles.length === 1 && nameEl && !nameEl.value.trim()) {
        nameEl.value = stripFileExt(pendingDocFiles[0].name);
      }
      updatePendingFilesPreview();
      showToast(`已加入 ${files.length} 個檔案，按「💾 存入電子資料夾」即可上傳`);
    });
  }

  document.querySelectorAll("[data-quick-doc]").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = QUICK_DOC_PRESETS[btn.dataset.quickDoc];
      if (!p) return;
      document.getElementById("docCat").value = p.cat;
      document.getElementById("docName").value = p.name;
      document.getElementById("docNote").value = p.note;
      document.getElementById("docPinned").checked = !!p.pinned;
      document.getElementById("docAddDetails").open = true;
      document.getElementById("docName").focus();
      showToast(`已帶入「${p.cat}」範本，選擇截圖或 PDF 即可存入`);
    });
  });

  document.getElementById("docSearch").addEventListener("input", (e) => {
    docSearchQuery = e.target.value.trim().toLowerCase();
    renderDocs();
  });

  function renderDocs() {
    const trip = getActiveTrip();
    const box = document.getElementById("docsList");
    const catBar = document.getElementById("docCatBar");
    if (!trip || !box) return;

    const days = getTripDays(activeTripId);
    syncDayFormDefaults({ only: "doc" });

    const all = getTripDocs(trip.id);
    const imgCount = all.filter(d => parseDocMeta(d).fileKind === "image" && d.photo_url).length;
    const pdfCount = all.filter(d => parseDocMeta(d).fileKind === "pdf" && d.photo_url).length;
    document.getElementById("docTotalBadge").textContent = `${all.length} 份`;
    document.getElementById("docHeroSub").textContent = all.length
      ? `已收納 ${all.length} 份憑證（🖼️ ${imgCount} 張圖片・📄 ${pdfCount} 份 PDF），點開即可純白高對比出示！`
      : "集中上傳預購票券與 PDF，過閘門點開即純白高對比出示！";

    catBar.innerHTML = ["全部", ...DOC_TYPES].map(t => {
      const cnt = t === "全部" ? all.length : all.filter(d => parseDocMeta(d).docType === t).length;
      return `<button type="button" class="filter-pill ${docCatFilter === t ? "active" : ""}" data-doc-cat="${escapeHtml(t)}">${escapeHtml(t)}${cnt ? ` (${cnt})` : ""}</button>`;
    }).join("");
    catBar.querySelectorAll("[data-doc-cat]").forEach(b => b.addEventListener("click", () => {
      docCatFilter = b.dataset.docCat;
      renderDocs();
    }));

    const filtered = all.filter(d => {
      const m = parseDocMeta(d);
      if (docCatFilter !== "全部" && m.docType !== docCatFilter) return false;
      if (docSearchQuery) {
        const hay = `${d.name} ${m.docType} ${m.fileName} ${d.day_date || ""} ${d.visit_time || ""} ${d.note || ""}`.toLowerCase();
        if (!hay.includes(docSearchQuery)) return false;
      }
      return true;
    });

    syncToggleAllBtn("docToggleAllBtn", filtered.map(d => `doc::${d.id}`), true, renderDocs);

    if (!filtered.length) {
      box.innerHTML = `<div class="card small-muted" style="text-align:center;padding:22px;">${all.length ? "找不到符合條件的憑證，試著切換分類或清除搜尋關鍵字。" : "電子資料夾目前是空的！點上方「➕ 上傳憑證／文件」或快速範本，把門票 QR、機票或飯店確認信存進來吧！"}</div>`;
      return;
    }

    box.innerHTML = filtered.map(d => {
      const m = parseDocMeta(d);
      const accentCls = docAccentClass(m.docType);
      const isEditing = editingDocId === d.id;

      if (isEditing) {
        return `
          <div class="doc-card ${accentCls}">
            <div style="font-size:13px;font-weight:800;color:var(--navy);margin-bottom:8px;">✏️ 編輯憑證／文件</div>
            <div class="form-row-2">
              <div>
                <label class="jr-field-lbl">文件分類</label>
                <select id="edDocCat" class="jr-select">${DOC_TYPES.map(t => `<option value="${t}" ${m.docType === t ? "selected" : ""}>${t}</option>`).join("")}</select>
              </div>
              <div>
                <label class="jr-field-lbl">綁定行程日期</label>
                <select id="edDocDay" class="jr-select">
                  ${buildDaySelectOptionsHtml(days, d.day_date || "", { mode: "iso", emptyOption: { value: "", label: "📌 全程通用", position: "start" } })}
                </select>
              </div>
            </div>
            <div class="form-row-2">
              <input id="edDocName" class="jr-input" type="text" value="${escapeHtml(d.name)}" placeholder="文件名稱" />
              <input id="edDocCode" class="jr-input" type="text" value="${escapeHtml(d.visit_time || "")}" placeholder="訂位代號／訂單編號" />
            </div>
            <div class="form-row-2">
              <select id="edDocStatus" class="jr-select">${DOC_STATUSES.map(st => `<option value="${st}" ${m.status === st ? "selected" : ""}>${st}</option>`).join("")}</select>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;cursor:pointer;padding:6px 4px;">
                <input id="edDocPinned" type="checkbox" ${m.pinned ? "checked" : ""} style="width:17px;height:17px;accent-color:var(--amber);" />
                ⭐ 置頂顯示
              </label>
            </div>
            <input id="edDocUrl" class="jr-input" type="url" value="${escapeHtml(d.url || "")}" placeholder="相關連結（選填）" style="margin-bottom:6px;" />
            <input id="edDocNote" class="jr-input" type="text" value="${escapeHtml(d.note || "")}" placeholder="備註／密碼提示" style="margin-bottom:6px;" />
            <div style="margin-bottom:6px;">
              <label class="jr-field-lbl">📤 更換／補上傳檔案（圖片或 PDF，選填）</label>
              <input id="edDocFile" class="jr-input" type="file" accept="image/*,application/pdf,.pdf" />
            </div>
            <div class="inline-edit-actions">
              <button type="button" class="btn-save-sm" data-doc-save="${d.id}">💾 儲存</button>
              <button type="button" class="btn-cancel-sm" data-doc-cancel>取消</button>
            </div>
          </div>
        `;
      }

      const collapsed = isCollapsed(`doc::${d.id}`, true);
      let thumbHtml = "";
      if (d.photo_url) {
        if (m.fileKind === "image") {
          const isIdb = String(d.photo_url).startsWith("idb://");
          thumbHtml = `<img class="attach-thumb" style="width:72px;height:72px;background:#fff;" ${isIdb ? `data-idb-src="${escapeHtml(d.photo_url)}"` : `src="${escapeHtml(d.photo_url)}"`} alt="${escapeHtml(d.name)}" data-doc-open="${d.id}" />`;
        } else if (m.fileKind === "pdf") {
          thumbHtml = `<div class="doc-pdf-thumb" data-doc-open="${d.id}" title="檢視 PDF"><span style="font-size:22px;">📄</span><span>PDF</span></div>`;
        } else {
          thumbHtml = `<div class="doc-file-thumb" data-doc-open="${d.id}" title="開啟檔案"><span style="font-size:22px;">📎</span><span>檔案</span></div>`;
        }
      }

      const primaryBtnText = d.photo_url
        ? (m.fileKind === "pdf" ? "📄 檢視／開啟 PDF" : m.fileKind === "image" ? "🔍 出示 QR／圖片" : "📎 開啟檔案")
        : "🔍 檢視憑證資訊";
      const quickOpenIcon = m.fileKind === "pdf" && d.photo_url ? "📄" : "🔍";

      return `
        <div class="doc-card ${accentCls} ${m.status === "已使用" ? "is-used" : ""} ${collapsed ? "is-collapsed" : ""}">
          <div class="cc-head" data-doc-toggle="${d.id}">
            <div class="cc-main">
              <div class="cc-title-row">
                <span class="badge badge-navy" style="font-size:10.5px;padding:1px 7px;">${escapeHtml(m.docType)}</span>
                ${d.day_date ? `<span class="badge badge-teal" style="font-size:10.5px;padding:1px 7px;">📅 ${fmtShortDate(d.day_date)}</span>` : ""}
                ${m.fileKind === "pdf" && d.photo_url ? `<span class="badge badge-red" style="font-size:10.5px;padding:1px 6px;">PDF</span>` : ""}
                ${m.status === "已使用" ? `<span class="badge badge-amber" style="font-size:10.5px;padding:1px 6px;">✔️ 已使用</span>` : ""}
                ${String(d.photo_url || "").startsWith("idb://") ? `<span class="badge badge-purple" style="font-size:10.5px;padding:1px 6px;" title="存於此裝置本機 IndexedDB">💾 本機</span>` : ""}
              </div>
              <div class="cc-title" style="margin-top:3px;">${m.pinned ? "⭐ " : ""}${escapeHtml(d.name)}</div>
              ${collapsed && (d.visit_time || d.note) ? `<div class="cc-sub">${d.visit_time ? `🔑 ${escapeHtml(d.visit_time)}` : ""}${d.visit_time && d.note ? "・" : ""}${d.note ? escapeHtml(d.note) : ""}</div>` : ""}
            </div>
            <div class="cc-actions">
              <button type="button" class="jr-edit-toggle" style="background:var(--teal-soft);color:var(--teal);padding:4px 8px;" data-doc-open="${d.id}" data-stop-toggle title="直接出示／檢視">${quickOpenIcon}</button>
              <span class="cc-chevron" aria-hidden="true">▾</span>
            </div>
          </div>
          <div class="cc-body">
            <div style="display:flex;gap:10px;align-items:flex-start;">
              <div style="flex:1;min-width:0;">
                ${d.visit_time ? `<button type="button" class="coupon-code-pill" data-doc-copy="${escapeHtml(d.visit_time)}" title="點擊複製">🔑 ${escapeHtml(d.visit_time)} 📋</button>` : ""}
                ${d.photo_url && m.fileName ? `<div class="small-muted" style="margin-top:4px;word-break:break-all;">📎 ${escapeHtml(m.fileName)}</div>` : ""}
                ${d.note ? `<div class="small-muted" style="margin-top:4px;">📝 ${escapeHtml(d.note)}</div>` : ""}
              </div>
              ${thumbHtml}
            </div>
            <hr class="coupon-divider" />
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <select class="jr-select ${m.status === "已備妥" ? "status-done" : m.status === "待領取" ? "status-booked" : ""}" style="width:auto;min-width:96px;padding:6px 8px;font-size:12px;" data-doc-status="${d.id}">
                ${DOC_STATUSES.map(st => `<option value="${st}" ${m.status === st ? "selected" : ""}>${st === "已備妥" ? "✅ 已備妥" : st === "待領取" ? "⏳ 待領取" : "✔️ 已使用"}</option>`).join("")}
              </select>
              <button type="button" class="primary-btn" style="margin-top:0;padding:7px 10px;font-size:12.5px;flex:1.2;" data-doc-open="${d.id}">${primaryBtnText}</button>
              ${d.url ? `<a class="ghost-btn" style="text-align:center;text-decoration:none;flex:0.7;padding:7px 8px;display:inline-flex;align-items:center;justify-content:center;" target="_blank" rel="noopener" href="${escapeHtml(d.url)}">🔗 連結 ↗</a>` : ""}
            </div>
            <div style="display:flex;justify-content:flex-end;align-items:center;gap:5px;margin-top:8px;">
              <button type="button" class="doc-pin-btn ${m.pinned ? "pinned" : ""}" data-doc-pin="${d.id}" title="${m.pinned ? "取消置頂" : "置頂"}">${m.pinned ? "⭐ 已置頂" : "☆ 置頂"}</button>
              <button type="button" class="jr-edit-toggle" data-doc-edit="${d.id}">✏️ 編輯</button>
              <button type="button" class="del-btn" data-doc-del="${d.id}">✕ 刪除</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    // Resolve any IndexedDB image thumbnails asynchronously
    box.querySelectorAll("img[data-idb-src]").forEach(async img => {
      const resolved = await DB.resolveFileUrl(img.dataset.idbSrc);
      if (resolved) img.src = resolved;
    });

    box.querySelectorAll("[data-stop-toggle]").forEach(el => el.addEventListener("click", e => e.stopPropagation()));
    box.querySelectorAll("[data-doc-toggle]").forEach(head => {
      head.addEventListener("click", () => {
        toggleCollapsed(`doc::${head.dataset.docToggle}`, true);
        renderDocs();
      });
    });
    box.querySelectorAll("[data-doc-open]").forEach(el => {
      el.addEventListener("click", () => {
        const target = all.find(x => x.id === el.dataset.docOpen);
        if (target) openDocOverlay(target);
      });
    });
    box.querySelectorAll("[data-doc-copy]").forEach(btn => {
      btn.addEventListener("click", () => {
        const code = btn.dataset.docCopy;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(() => showToast(`已複製「${code}」✓`));
        }
      });
    });
    box.querySelectorAll("[data-doc-pin]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const target = all.find(x => x.id === btn.dataset.docPin);
        if (!target) return;
        const nextPin = Number(target.rating) > 0 ? 0 : 1;
        await DB.upsertPlace(Object.assign({}, target, { rating: nextPin }));
        renderDocs();
        showToast(nextPin ? "已置頂憑證 ⭐" : "已取消置頂");
      });
    });
    box.querySelectorAll("[data-doc-status]").forEach(sel => {
      sel.addEventListener("change", async () => {
        const target = all.find(x => x.id === sel.dataset.docStatus);
        if (!target) return;
        await DB.upsertPlace(Object.assign({}, target, { visit_status: sel.value }));
        renderDocs();
      });
    });
    box.querySelectorAll("[data-doc-edit]").forEach(b => b.addEventListener("click", () => { editingDocId = b.dataset.docEdit; renderDocs(); }));
    box.querySelectorAll("[data-doc-cancel]").forEach(b => b.addEventListener("click", () => { editingDocId = null; renderDocs(); }));
    box.querySelectorAll("[data-doc-save]").forEach(b => {
      b.addEventListener("click", async () => {
        const target = all.find(x => x.id === b.dataset.docSave);
        const name = document.getElementById("edDocName").value.trim();
        if (!target || !name) { showToast("文件名稱不能為空"); return; }
        let url = document.getElementById("edDocUrl").value.trim();
        if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
        let photoUrl = target.photo_url || "";
        let mealMeta = target.meal || "link";
        const fEl = document.getElementById("edDocFile");
        if (fEl && fEl.files && fEl.files[0]) {
          try {
            showToast("正在上傳新檔案...");
            const up = await DB.uploadDocument(fEl.files[0], "docs");
            photoUrl = up.url;
            mealMeta = encodeDocMeta(up.fileKind, up.fileName);
            if (up.fallbackLocal) showToast("檔案已存於本機資料夾（雲端空間不支援此格式）");
          } catch (err) {
            showToast("檔案上傳失敗：" + (err.message || err));
            return;
          }
        }
        try {
          await DB.upsertPlace(Object.assign({}, target, {
            city: document.getElementById("edDocCat").value,
            day_date: document.getElementById("edDocDay").value || null,
            meal: mealMeta,
            name,
            visit_status: document.getElementById("edDocStatus").value,
            rating: document.getElementById("edDocPinned").checked ? 1 : 0,
            visit_time: document.getElementById("edDocCode").value.trim(),
            url,
            photo_url: photoUrl,
            note: document.getElementById("edDocNote").value.trim()
          }));
          editingDocId = null;
          renderDocs();
          renderDayContent();
          showToast("已更新憑證 ✓");
        } catch (err) { showToast("儲存失敗：" + (err.message || err)); }
      });
    });
    box.querySelectorAll("[data-doc-del]").forEach(b => {
      b.addEventListener("click", async () => {
        if (!confirm("確定刪除這份憑證／文件嗎？")) return;
        await DB.deletePlace(b.dataset.docDel);
        renderDocs();
        renderDayContent();
        showToast("已刪除憑證");
      });
    });
  }

  document.getElementById("docAddBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    if (!trip) return;
    const baseName = document.getElementById("docName").value.trim();
    const files = pendingDocFiles.slice();
    let url = document.getElementById("docUrl").value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    const code = document.getElementById("docCode").value.trim();
    const note = document.getElementById("docNote").value.trim();

    if (!files.length && !baseName) {
      showToast("請選擇檔案或輸入文件名稱");
      return;
    }

    const docType = document.getElementById("docCat").value;
    const dayDate = document.getElementById("docDay").value || null;
    const status = document.getElementById("docStatus").value || "已備妥";
    const pinned = document.getElementById("docPinned").checked ? 1 : 0;

    try {
      let localFallbackCount = 0;
      if (!files.length) {
        await DB.upsertPlace({
          id: DB.makeUuid(),
          owner_id: DB.user ? DB.user.id : "local",
          trip_id: trip.id,
          day_date: dayDate,
          city: docType,
          category: DOC_PLACE_CAT,
          meal: "link",
          name: baseName,
          visit_status: status,
          rating: pinned,
          visit_time: code,
          url,
          photo_url: "",
          note
        });
      } else {
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          showToast(files.length > 1 ? `正在上傳 (${i + 1}/${files.length})：${f.name}` : `正在處理上傳：${f.name}...`);
          const up = await DB.uploadDocument(f, "docs");
          if (up.fallbackLocal) localFallbackCount++;
          const itemTitle = files.length === 1
            ? (baseName || stripFileExt(f.name))
            : (baseName ? `${baseName} - ${stripFileExt(f.name)}` : stripFileExt(f.name));
          await DB.upsertPlace({
            id: DB.makeUuid(),
            owner_id: DB.user ? DB.user.id : "local",
            trip_id: trip.id,
            day_date: dayDate,
            city: docType,
            category: DOC_PLACE_CAT,
            meal: encodeDocMeta(up.fileKind, up.fileName),
            name: itemTitle,
            visit_status: status,
            rating: pinned,
            visit_time: code,
            url,
            photo_url: up.url,
            note
          });
        }
      }

      ["docName", "docCode", "docUrl", "docNote"].forEach(id => { document.getElementById(id).value = ""; });
      document.getElementById("docPinned").checked = false;
      pendingDocFiles = [];
      if (docFilesInput) docFilesInput.value = "";
      updatePendingFilesPreview();
      document.getElementById("docAddDetails").open = false;
      renderDocs();
      renderDayContent();
      if (localFallbackCount > 0) {
        showToast(`已存入 ${files.length} 份（${localFallbackCount} 份因雲端格式限制暫存於本機）`);
      } else {
        showToast(files.length > 1 ? `已批次存入 ${files.length} 份憑證至電子資料夾 ✓` : "已存入電子資料夾 ✓");
      }
    } catch (err) {
      showToast("存入失敗：" + (err.message || err));
    }
  });

  function renderChecklists() {
    const trip = getActiveTrip();
    const box = document.getElementById("checklistsContainer");
    if (!trip) return;
    const groups = Array.isArray(trip.checklists) ? trip.checklists : [];
    syncToggleAllBtn("clToggleAllBtn", groups.map(g => `cl::${trip.id}::${g.id}`), false, renderChecklists);
    if (!groups.length) { box.innerHTML = `<div class="card small-muted" style="text-align:center;">尚無清單分類</div>`; return; }

    box.innerHTML = groups.map(g => {
      const items = g.items || [];
      const done = items.filter(i => i.done).length;
      const pct = items.length ? Math.round((done / items.length) * 100) : 0;
      const isEditingThisGroup = editingClGroupId === g.id || (editingClItemKey && editingClItemKey.startsWith(g.id + "::"));
      const collapsed = !isEditingThisGroup && isCollapsed(`cl::${trip.id}::${g.id}`, false);
      return `
        <div class="card cl-group-card ${collapsed ? "is-collapsed" : ""}" data-cl-group="${g.id}">
          ${editingClGroupId === g.id ? `
            <div class="inline-edit-box" style="margin-top:0;margin-bottom:8px;">
              <div class="form-row-amt"><input id="eclGT" class="jr-input" type="text" value="${escapeHtml(g.title)}" /><input id="eclGI" class="jr-input" type="text" value="${escapeHtml(g.icon || "✅")}" /></div>
              <div class="inline-edit-actions"><button type="button" class="btn-save-sm" data-cl-sg="${g.id}">💾 儲存</button><button type="button" class="btn-cancel-sm" data-cl-cg>取消</button></div>
            </div>
          ` : `
            <div class="cc-head" data-cl-toggle="${g.id}">
              <span class="drag-handle" data-drag-group="${g.id}" title="拖曳調整分類順序" aria-label="拖曳調整分類順序">⠿</span>
              <div class="cc-main">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                  <span style="font-size:14.5px;font-weight:800;">${escapeHtml(g.icon || "✅")} ${escapeHtml(g.title)}</span>
                  <span class="badge ${done === items.length && items.length > 0 ? "badge-teal" : "badge-navy"}" style="font-size:11px;padding:1px 7px;">${done}/${items.length}</span>
                </div>
                <div class="cl-mini-bar"><div class="cl-mini-fill" style="width:${pct}%"></div></div>
              </div>
              <div class="cc-actions">
                <button type="button" class="jr-edit-toggle" data-cl-rg="${g.id}" data-stop-toggle>✏️</button>
                <button type="button" class="del-btn" data-cl-dg="${g.id}" data-stop-toggle>🗑️</button>
                <span class="cc-chevron" aria-hidden="true">▾</span>
              </div>
            </div>
          `}
          <div class="cc-body" style="border-top:none;padding-top:4px;margin-top:4px;">
            <div class="cl-items-list" data-cl-list="${g.id}">
              ${items.map(it => {
                const key = `${g.id}::${it.id}`;
                if (editingClItemKey === key) {
                  return `<div class="inline-edit-box" style="margin:6px 0;"><input id="eclIT" class="jr-input" type="text" value="${escapeHtml(it.text)}" /><div class="inline-edit-actions"><button type="button" class="btn-save-sm" data-cl-si="${g.id}" data-it="${it.id}">💾 儲存</button><button type="button" class="btn-cancel-sm" data-cl-ci>取消</button></div></div>`;
                }
                return `
                  <div class="check-item ${it.done ? "checked" : ""}" data-cl-item="${it.id}">
                    <span class="drag-handle drag-handle-sm" data-drag-item="${g.id}::${it.id}" title="拖曳調整項目順序" aria-label="拖曳排序">⠿</span>
                    <input type="checkbox" data-cl-t="${g.id}" data-it="${it.id}" ${it.done ? "checked" : ""} />
                    <span class="check-text" data-cl-t="${g.id}" data-it="${it.id}">${escapeHtml(it.text)}</span>
                    <button type="button" class="del-btn" data-cl-ei="${g.id}" data-it="${it.id}">✏️</button>
                    <button type="button" class="del-btn" data-cl-di="${g.id}" data-it="${it.id}">✕</button>
                  </div>
                `;
              }).join("")}
            </div>
            <div class="add-row">
              <input class="jr-input" type="text" data-cl-in="${g.id}" placeholder="新增項目..." />
              <button type="button" class="add-btn" data-cl-add="${g.id}">新增</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    async function saveCl(next) { await DB.updateTrip(trip.id, { checklists: next }); renderChecklists(); }
    box.querySelectorAll("[data-stop-toggle]").forEach(el => el.addEventListener("click", e => e.stopPropagation()));
    box.querySelectorAll("[data-cl-toggle]").forEach(head => {
      head.addEventListener("click", () => {
        toggleCollapsed(`cl::${trip.id}::${head.dataset.clToggle}`, false);
        renderChecklists();
      });
    });

    // Drag-to-reorder checklist groups
    attachPointerSortable(box, {
      itemSelector: ".cl-group-card",
      handleSelector: "[data-drag-group]",
      onReorder: (fromIdx, toIdx) => {
        const next = groups.slice();
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        saveCl(next).then(() => showToast("已調整清單分類順序 ✓"));
      }
    });

    // Drag-to-reorder items inside each checklist group
    box.querySelectorAll(".cl-items-list").forEach(listEl => {
      const gid = listEl.dataset.clList;
      attachPointerSortable(listEl, {
        itemSelector: ".check-item",
        handleSelector: "[data-drag-item]",
        onReorder: (fromIdx, toIdx) => {
          const next = groups.map(g => {
            if (g.id !== gid) return g;
            const arr = (g.items || []).slice();
            const [moved] = arr.splice(fromIdx, 1);
            arr.splice(toIdx, 0, moved);
            return Object.assign({}, g, { items: arr });
          });
          saveCl(next).then(() => showToast("已調整項目順序 ✓"));
        }
      });
    });

    box.querySelectorAll("[data-cl-t]").forEach(el => {
      el.addEventListener(el.tagName === "INPUT" ? "change" : "click", () => {
        const next = groups.map(g => g.id !== el.dataset.clT ? g : Object.assign({}, g, { items: g.items.map(it => it.id !== el.dataset.it ? it : Object.assign({}, it, { done: el.tagName === "INPUT" ? el.checked : !it.done })) }));
        saveCl(next);
      });
    });
    box.querySelectorAll("[data-cl-ei]").forEach(b => b.addEventListener("click", () => { editingClItemKey = `${b.dataset.clEi}::${b.dataset.it}`; renderChecklists(); }));
    box.querySelectorAll("[data-cl-ci]").forEach(b => b.addEventListener("click", () => { editingClItemKey = null; renderChecklists(); }));
    box.querySelectorAll("[data-cl-si]").forEach(b => b.addEventListener("click", () => {
      const txt = document.getElementById("eclIT").value.trim();
      if (!txt) return;
      editingClItemKey = null;
      saveCl(groups.map(g => g.id !== b.dataset.clSi ? g : Object.assign({}, g, { items: g.items.map(it => it.id !== b.dataset.it ? it : Object.assign({}, it, { text: txt })) })));
    }));
    box.querySelectorAll("[data-cl-di]").forEach(b => b.addEventListener("click", () => saveCl(groups.map(g => g.id !== b.dataset.clDi ? g : Object.assign({}, g, { items: g.items.filter(it => it.id !== b.dataset.it) })))));
    box.querySelectorAll("[data-cl-add]").forEach(b => {
      const gid = b.dataset.clAdd;
      const inp = box.querySelector(`[data-cl-in="${gid}"]`);
      const go = () => {
        const text = inp.value.trim();
        if (!text) return;
        saveCl(groups.map(g => g.id !== gid ? g : Object.assign({}, g, { items: g.items.concat([{ id: "ci_" + Date.now(), text, done: false }]) })));
      };
      b.addEventListener("click", go);
      inp.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
    });
    box.querySelectorAll("[data-cl-rg]").forEach(b => b.addEventListener("click", () => { editingClGroupId = b.dataset.clRg; renderChecklists(); }));
    box.querySelectorAll("[data-cl-cg]").forEach(b => b.addEventListener("click", () => { editingClGroupId = null; renderChecklists(); }));
    box.querySelectorAll("[data-cl-sg]").forEach(b => b.addEventListener("click", () => {
      const title = document.getElementById("eclGT").value.trim();
      if (!title) return;
      const icon = document.getElementById("eclGI").value.trim() || "✅";
      editingClGroupId = null;
      saveCl(groups.map(g => g.id !== b.dataset.clSg ? g : Object.assign({}, g, { title, icon })));
    }));
    box.querySelectorAll("[data-cl-dg]").forEach(b => b.addEventListener("click", () => {
      if (!confirm("確定刪除此清單分類？")) return;
      saveCl(groups.filter(g => g.id !== b.dataset.clDg));
    }));
  }

  document.getElementById("addClGroupBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    const inp = document.getElementById("newClTitle");
    const title = inp.value.trim();
    if (!trip || !title) return;
    const next = (trip.checklists || []).concat([{ id: "cl_" + Date.now(), icon: document.getElementById("newClIcon").value, title, items: [] }]);
    inp.value = "";
    const clDet = document.getElementById("clAddGroupDetails");
    if (clDet) clDet.open = false;
    await DB.updateTrip(trip.id, { checklists: next });
    renderChecklists();
    showToast("已新增清單分類 ✓");
  });

  // Weather
  function wmoInfo(code) {
    if (code === 0) return { icon: "☀️", text: "晴朗" };
    if (code === 1 || code === 2) return { icon: "🌤️", text: "多雲時晴" };
    if (code === 3) return { icon: "☁️", text: "陰天" };
    if (code === 45 || code === 48) return { icon: "🌫️", text: "起霧" };
    if (code >= 51 && code <= 67) return { icon: "🌧️", text: "下雨" };
    if (code >= 71 && code <= 86) return { icon: "❄️", text: "降雪／陣雨" };
    return { icon: "🌡️", text: "多雲" };
  }

  async function loadTripWeather(toastOnDone) {
    const trip = getActiveTrip();
    const days = getTripDays(activeTripId);
    if (!trip || !days.length) return;
    const curBox = document.getElementById("wCurrentBox");
    const listBox = document.getElementById("wDaysList");
    const coords = days.filter(d => d.loc_lat != null && d.loc_lon != null);
    if (!coords.length && !gpsOverride) {
      curBox.innerHTML = `<div style="font-size:13px;">此旅程尚未設定景點經緯度，可點右上角「📍 GPS定位」或於每日「✏️ 編輯當日」填入經緯度！</div>`;
      listBox.innerHTML = "";
      return;
    }
    try {
      const todayIso = getJstParts().iso;
      const todayD = coords.find(d => d.day_date === todayIso) || coords[0];
      const curTarget = gpsOverride
        ? { name: "目前 GPS 位置", lat: gpsOverride.lat, lon: gpsOverride.lon }
        : { name: todayD.loc_name || trip.country, lat: todayD.loc_lat, lon: todayD.loc_lon };
      document.getElementById("wNowLabel").textContent = `📍 ${curTarget.name}`;

      const uniq = new Map();
      const keyOf = (lat, lon) => `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
      uniq.set(keyOf(curTarget.lat, curTarget.lon), { lat: curTarget.lat, lon: curTarget.lon });
      coords.forEach(d => uniq.set(keyOf(d.loc_lat, d.loc_lon), { lat: d.loc_lat, lon: d.loc_lon }));

      const resMap = {};
      await Promise.all(Array.from(uniq.entries()).map(async ([k, c]) => {
        const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTokyo&forecast_days=16`);
        resMap[k] = await res.json();
      }));

      const curData = resMap[keyOf(curTarget.lat, curTarget.lon)];
      const cw = curData.current;
      const ci = wmoInfo(cw.weather_code);
      curBox.innerHTML = `<div class="weather-big"><div><div class="weather-temp">${Math.round(cw.temperature_2m)}°C</div><div style="font-size:13px;opacity:0.9;">體感 ${Math.round(cw.apparent_temperature)}°C</div></div><div style="text-align:right;"><div style="font-size:36px;">${ci.icon}</div><div style="font-size:13px;font-weight:700;">${ci.text}・風速 ${Math.round(cw.wind_speed_10m)} km/h</div></div></div>`;

      weatherCache = {};
      listBox.innerHTML = days.map(d => {
        if (d.loc_lat == null || d.loc_lon == null) return "";
        const data = resMap[keyOf(d.loc_lat, d.loc_lon)];
        const idx = data.daily && data.daily.time ? data.daily.time.indexOf(d.day_date) : -1;
        if (idx >= 0) {
          const wi = wmoInfo(data.daily.weather_code[idx]);
          const tMin = Math.round(data.daily.temperature_2m_min[idx]);
          const tMax = Math.round(data.daily.temperature_2m_max[idx]);
          const rain = data.daily.precipitation_probability_max[idx] ?? 0;
          weatherCache[d.day_date] = { icon: wi.icon, shortText: `${tMin}°–${tMax}°C・雨${rain}%` };
          return `<div class="weather-day-row ${d.day_date === todayIso ? "today-hl" : ""}"><div class="wd-left"><div class="wd-title">${fmtShortDate(d.day_date)} (週${getDowZh(d.day_date)})｜${escapeHtml(d.loc_name)}</div><div class="wd-sub">${wi.icon} ${wi.text}</div></div><div class="wd-right"><div class="wd-temps">${tMin}° / ${tMax}°</div><div class="wd-rain">☔ ${rain}%</div></div></div>`;
        }
        const cur = data.current;
        const wi = wmoInfo(cur.weather_code);
        weatherCache[d.day_date] = { icon: wi.icon, shortText: `目前 ${Math.round(cur.temperature_2m)}°C` };
        return `<div class="weather-day-row"><div class="wd-left"><div class="wd-title">${fmtShortDate(d.day_date)} (週${getDowZh(d.day_date)})｜${escapeHtml(d.loc_name)}</div><div class="wd-sub">尚未進入 16 天預報期（當地目前 ${wi.icon} ${Math.round(cur.temperature_2m)}°C）</div></div><div class="wd-right"><div class="wd-temps">${Math.round(cur.temperature_2m)}°C</div><div class="wd-rain">即時參考</div></div></div>`;
      }).join("");
      weatherLoadedForTrip = activeTripId;
      if (!editingDayPanel && !editingSlotKey && !isTypingAnywhere()) renderDayContent();
      if (toastOnDone) showToast("已更新最新天氣 ✓");
    } catch (e) {
      curBox.innerHTML = `<div style="font-size:13px;">無法載入天氣（可能離線），連網後可按「🔄 更新」。</div>`;
    }
  }
  document.getElementById("wRefreshBtn").addEventListener("click", () => loadTripWeather(true));
  document.getElementById("wGpsBtn").addEventListener("click", () => {
    if (!navigator.geolocation) { showToast("不支援 GPS"); return; }
    navigator.geolocation.getCurrentPosition(pos => { gpsOverride = { lat: pos.coords.latitude, lon: pos.coords.longitude }; loadTripWeather(true); }, () => showToast("無法取得 GPS 定位"));
  });

  // ---- Shopping Coupons & Barcodes Hub + Auto-Synced Trip Wallet ----
  const COUPON_TYPES = ["⚡ 電器", "💊 藥妝", "🐧 唐吉訶德", "🛍️ 百貨Outlet", "🍽️ 餐飲", "🚆 交通票券", "🏷️ 其他"];
  const COUPON_COUNTRIES = ["日本", "韓國", "台灣", "泰國", "歐洲", "其他"];
  const QUICK_COUPON_PRESETS = {
    bic: { country: "日本", region: "全國連鎖", name: "Bic Camera", type: "⚡ 電器", code: "免稅 10% + 最高 7%", url: "", note: "未稅滿 ¥5,000 免稅（家電 7%、藥妝 5%、日本酒 3%），結帳出示條碼與護照。" },
    donki: { country: "日本", region: "全國連鎖", name: "唐吉訶德 Don Quijote", type: "🐧 唐吉訶德", code: "免稅 10% + 5%~7%", url: "", note: "未稅滿 ¥10,000 享 5%、滿 ¥30,000 享 7%；請貼上官方即時優惠券網頁連結，結帳當場點開！" },
    drug: { country: "日本", region: "全國連鎖", name: "松本清 / 大國藥妝 / Sundrug", type: "💊 藥妝", code: "免稅 10% + 3%~7%", url: "", note: "未稅滿 ¥10,000/¥30,000/¥50,000 分級折扣，結帳前出示條碼截圖與護照。" },
    outlet: { country: "日本", region: "全國連鎖", name: "三井 Outlet / AEON MALL", type: "🛍️ 百貨Outlet", code: "外國旅客折價券 / 5% OFF", url: "", note: "到服務台出示護照或此優惠券 QR Code 兌換外國旅客優惠。" },
    olive: { country: "韓國", region: "全國連鎖", name: "Olive Young", type: "💊 藥妝", code: "滿 ₩15,000 即時退稅", url: "", note: "現場出示護照直接退稅，可另疊加官方折扣券條碼。" }
  };

  function renderCouponCardHtml(c, isEditing, isHub) {
    const meta = parseCouponMeta(c);
    const accentCls = couponAccentClass(meta.storeType);
    if (isEditing) {
      return `
        <div class="coupon-card ${accentCls}">
          <div style="font-size:13px;font-weight:800;color:var(--navy);margin-bottom:8px;">✏️ 編輯優惠券／條碼</div>
          <div class="form-row-2">
            <div><label class="jr-field-lbl">國家</label><input id="ecpCountry" class="jr-input" type="text" value="${escapeHtml(meta.country)}" /></div>
            <div><label class="jr-field-lbl">地區（子分類）</label><input id="ecpRegion" class="jr-input" type="text" list="regionDatalist" value="${escapeHtml(meta.region)}" /></div>
          </div>
          <div class="form-row-2">
            <input id="ecpName" class="jr-input" type="text" value="${escapeHtml(c.name)}" placeholder="店家名稱" />
            <select id="ecpType" class="jr-select">${COUPON_TYPES.map(t => `<option value="${t}" ${meta.storeType === t ? "selected" : ""}>${t}</option>`).join("")}</select>
          </div>
          <div class="form-row-2">
            <input id="ecpCode" class="jr-input" type="text" value="${escapeHtml(c.visit_time || "")}" placeholder="折扣碼／內容" />
            <input id="ecpExpiry" class="jr-input" type="text" value="${escapeHtml(meta.expiry)}" placeholder="效期（選填 例：2027/03止）" />
          </div>
          ${!isHub ? `
            <div style="margin-bottom:6px;">
              <select id="ecpScope" class="jr-select">
                <option value="global" ${!c.trip_id ? "selected" : ""}>🌍 全站好康庫通用（跨旅程）</option>
                <option value="trip" ${c.trip_id ? "selected" : ""}>📍 僅限本趟旅程</option>
              </select>
            </div>
          ` : ""}
          <input id="ecpUrl" class="jr-input" type="url" value="${escapeHtml(c.url || "")}" placeholder="優惠券官方網頁連結（選填）" style="margin-bottom:6px;" />
          <input id="ecpNote" class="jr-input" type="text" value="${escapeHtml(c.note || "")}" placeholder="使用條件／滿額門檻" style="margin-bottom:6px;" />
          <div style="margin-bottom:6px;"><label class="jr-field-lbl">📷 更換／上傳條碼圖片</label><input id="ecpFile" class="jr-input" type="file" accept="image/*" /></div>
          <div class="inline-edit-actions">
            <button type="button" class="btn-save-sm" data-cp-save="${c.id}">💾 儲存</button>
            <button type="button" class="btn-cancel-sm" data-cp-cancel>取消</button>
          </div>
        </div>
      `;
    }

    const collapsed = isCollapsed(`cp::${c.id}`, true);
    const perm = DB.getHubItemPermission(c);
    const ownerShort = perm.ownerLabel ? perm.ownerLabel.split("@")[0] : "";
    return `
      <div class="coupon-card ${accentCls} ${collapsed ? "is-collapsed" : ""}">
        <div class="cc-head" data-cp-toggle="${c.id}">
          <div class="cc-main">
            <div class="cc-title-row">
              <span class="badge badge-navy" style="font-size:10.5px;padding:1px 7px;">${escapeHtml(countryFlag(meta.country))}・${escapeHtml(meta.region)}</span>
              <span class="badge badge-amber" style="font-size:10.5px;padding:1px 7px;">${escapeHtml(meta.storeType)}</span>
              ${meta.expiry ? `<span class="badge badge-purple" style="font-size:10.5px;padding:1px 6px;">⏳ ${escapeHtml(meta.expiry)}</span>` : ""}
              ${c.trip_id ? `<span class="badge badge-teal" style="font-size:10.5px;padding:1px 6px;">📍 單趟</span>` : ""}
              ${!perm.isMine ? `<span class="badge badge-purple" style="font-size:10px;padding:1px 6px;">🤝 ${escapeHtml(ownerShort)}${perm.canEdit ? "·共編" : "·檢視"}</span>` : ""}
            </div>
            <div class="cc-title" style="margin-top:3px;">${escapeHtml(c.name)}</div>
            ${collapsed && (c.visit_time || c.note) ? `<div class="cc-sub">${c.visit_time ? `🎟️ ${escapeHtml(c.visit_time)}` : ""}${c.visit_time && c.note ? "・" : ""}${c.note ? escapeHtml(c.note) : ""}</div>` : ""}
          </div>
          <div class="cc-actions">
            <button type="button" class="jr-edit-toggle" style="background:var(--accent-soft);color:var(--accent);padding:4px 8px;" data-cp-show="${c.id}" data-stop-toggle title="立即出示條碼／折扣">🔍</button>
            <span class="cc-chevron" aria-hidden="true">▾</span>
          </div>
        </div>
        <div class="cc-body">
          <div style="display:flex;gap:10px;align-items:flex-start;">
            <div style="flex:1;min-width:0;">
              ${c.visit_time ? `<button type="button" class="coupon-code-pill" data-cp-copy="${escapeHtml(c.visit_time)}" title="點擊複製">🎟️ ${escapeHtml(c.visit_time)} 📋</button>` : ""}
              ${c.note ? `<div class="small-muted" style="margin-top:5px;">📝 ${escapeHtml(c.note)}</div>` : ""}
            </div>
            ${c.photo_url ? `<img class="attach-thumb" style="width:72px;height:72px;background:#fff;" src="${escapeHtml(c.photo_url)}" alt="條碼" data-cp-show="${c.id}" />` : ""}
          </div>
          <hr class="coupon-divider" />
          <div class="exp-actions" style="margin-top:0;">
            <button type="button" class="primary-btn" style="margin-top:0;padding:8px 10px;font-size:12.5px;flex:1.3;" data-cp-show="${c.id}">🔍 結帳出示條碼／折扣</button>
            ${c.url ? `<a class="ghost-btn" style="text-align:center;text-decoration:none;flex:1;display:inline-flex;align-items:center;justify-content:center;" target="_blank" rel="noopener" href="${escapeHtml(c.url)}">🔗 優惠券網頁 ↗</a>` : ""}
          </div>
          ${perm.canEdit ? `
            <div style="display:flex;justify-content:flex-end;align-items:center;gap:5px;margin-top:8px;">
              <button type="button" class="jr-edit-toggle" data-cp-edit="${c.id}">✏️ 編輯</button>
              <button type="button" class="del-btn" data-cp-del="${c.id}">✕ 刪除</button>
            </div>
          ` : `<div class="small-muted" style="text-align:right;margin-top:6px;">👁️ 此為 ${escapeHtml(perm.ownerLabel)} 共享的檢視權限項目</div>`}
        </div>
      </div>
    `;
  }

  function bindCouponEvents(box, sourceList, isHub) {
    box.querySelectorAll("[data-stop-toggle]").forEach(el => el.addEventListener("click", e => e.stopPropagation()));
    box.querySelectorAll("[data-cp-toggle]").forEach(head => {
      head.addEventListener("click", () => {
        toggleCollapsed(`cp::${head.dataset.cpToggle}`, true);
        if (isHub) renderHubCoupons();
        else renderCoupons();
      });
    });
    box.querySelectorAll("[data-cp-show]").forEach(el => el.addEventListener("click", () => openCouponOverlay(sourceList.find(x => x.id === el.dataset.cpShow))));
    box.querySelectorAll("[data-cp-copy]").forEach(btn => btn.addEventListener("click", () => {
      const code = btn.dataset.cpCopy;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => showToast(`已複製「${code}」✓`));
      }
    }));
    box.querySelectorAll("[data-cp-edit]").forEach(b => b.addEventListener("click", () => {
      if (isHub) { editingHubCouponId = b.dataset.cpEdit; renderHubCoupons(); }
      else { editingCouponId = b.dataset.cpEdit; renderCoupons(); }
    }));
    box.querySelectorAll("[data-cp-cancel]").forEach(b => b.addEventListener("click", () => {
      if (isHub) { editingHubCouponId = null; renderHubCoupons(); }
      else { editingCouponId = null; renderCoupons(); }
    }));
    box.querySelectorAll("[data-cp-save]").forEach(b => b.addEventListener("click", async () => {
      const c = sourceList.find(x => x.id === b.dataset.cpSave);
      const name = document.getElementById("ecpName").value.trim();
      if (!c || !name) { showToast("店家名稱不能為空"); return; }
      let url = document.getElementById("ecpUrl").value.trim();
      if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
      let photoUrl = c.photo_url || "";
      const fEl = document.getElementById("ecpFile");
      if (fEl && fEl.files && fEl.files[0]) {
        try { showToast("正在壓縮上傳條碼圖..."); photoUrl = await DB.uploadPhoto(fEl.files[0], "coupons"); }
        catch (err) { showToast("圖片上傳失敗：" + err.message); }
      }
      const country = document.getElementById("ecpCountry").value.trim() || "日本";
      const region = document.getElementById("ecpRegion").value.trim() || "全國連鎖";
      const expiry = document.getElementById("ecpExpiry").value.trim();
      const scopeEl = document.getElementById("ecpScope");
      const nextTripId = scopeEl ? (scopeEl.value === "trip" ? activeTripId : null) : c.trip_id;
      try {
        await DB.upsertPlace(Object.assign({}, c, {
          name,
          city: encodeCouponCity(country, region),
          meal: document.getElementById("ecpType").value,
          trip_id: nextTripId,
          visit_status: expiry || "可用",
          visit_time: document.getElementById("ecpCode").value.trim(),
          url,
          note: document.getElementById("ecpNote").value.trim(),
          photo_url: photoUrl
        }));
        if (isHub) { editingHubCouponId = null; renderHubCoupons(); renderHubTrips(); }
        else { editingCouponId = null; renderCoupons(); }
        showToast("已更新優惠券 ✓");
      } catch (err) { showToast("儲存失敗：" + err.message); }
    }));
    box.querySelectorAll("[data-cp-del]").forEach(b => b.addEventListener("click", async () => {
      if (!confirm("確定刪除這張優惠券嗎？")) return;
      await DB.deletePlace(b.dataset.cpDel);
      if (isHub) { renderHubCoupons(); renderHubTrips(); }
      else renderCoupons();
      showToast("已刪除優惠券");
    }));
  }

  // --- Hub Coupons View (Country -> Region -> Store Type Cascading Filters) ---
  document.getElementById("hubCpSearch").addEventListener("input", (e) => {
    hubCpQuery = e.target.value.trim().toLowerCase();
    renderHubCoupons();
  });

  document.querySelectorAll("[data-hub-quick-cp]").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = QUICK_COUPON_PRESETS[btn.dataset.hubQuickCp];
      if (!p) return;
      document.getElementById("hcpCountry").value = p.country;
      document.getElementById("hcpRegion").value = p.region;
      document.getElementById("hcpName").value = p.name;
      document.getElementById("hcpType").value = p.type;
      document.getElementById("hcpCode").value = p.code;
      document.getElementById("hcpNote").value = p.note;
      document.getElementById("hubCpAddDetails").open = true;
      document.getElementById("hcpFile").focus();
      showToast(`已帶入 ${p.name} 範本，可附條碼截圖後點「💾 收入好康庫」`);
    });
  });

  function renderHubCoupons() {
    const all = getAllCoupons();
    const segCpEl = document.getElementById("hcSegCpCnt");
    if (segCpEl) segCpEl.textContent = all.length;
    syncHubShareControls();
    const withImg = all.filter(c => c.photo_url).length;
    const countriesFound = Array.from(new Set(all.map(c => parseCouponMeta(c).country)));
    document.getElementById("hubCpTotalBadge").textContent = `${all.length} 張券`;
    document.getElementById("hubCpHeroSub").textContent = all.length
      ? `已收錄 ${countriesFound.length} 個國家｜📷 ${withImg} 張已備好結帳條碼圖`
      : "一次收錄，未來每趟同國家旅程自動帶出使用！";

    // Level 1: Country pills
    const countries = ["全部", ...Array.from(new Set([...countriesFound, ...COUPON_COUNTRIES.filter(c => countriesFound.includes(c))]))];
    const cBar = document.getElementById("hubCpCountryBar");
    cBar.innerHTML = countries.map(c => `<button type="button" class="filter-pill ${hubCpCountry === c ? "active" : ""}" data-hcpc="${escapeHtml(c)}">${c === "全部" ? "全部國家" : escapeHtml(countryFlag(c))}</button>`).join("");
    cBar.querySelectorAll("[data-hcpc]").forEach(b => b.addEventListener("click", () => {
      hubCpCountry = b.dataset.hcpc;
      hubCpRegion = "全部";
      renderHubCoupons();
    }));

    // Level 2: Dynamic Region sub-pills based on selected country
    const countryMatched = hubCpCountry === "全部" ? all : all.filter(c => parseCouponMeta(c).country === hubCpCountry);
    const regions = ["全部", ...Array.from(new Set(countryMatched.map(c => parseCouponMeta(c).region)))];
    if (!regions.includes(hubCpRegion)) hubCpRegion = "全部";
    const rBar = document.getElementById("hubCpRegionBar");
    rBar.innerHTML = regions.map(r => `<button type="button" class="filter-pill ${hubCpRegion === r ? "active" : ""}" data-hcpr="${escapeHtml(r)}">${r === "全部" ? "全部地區" : escapeHtml(r)}</button>`).join("");
    rBar.querySelectorAll("[data-hcpr]").forEach(b => b.addEventListener("click", () => { hubCpRegion = b.dataset.hcpr; renderHubCoupons(); }));

    // Level 3: Store Type pills
    const tBar = document.getElementById("hubCpTypeBar");
    tBar.innerHTML = ["全部", ...COUPON_TYPES].map(t => `<button type="button" class="filter-pill ${hubCpType === t ? "active" : ""}" data-hcpt="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join("");
    tBar.querySelectorAll("[data-hcpt]").forEach(b => b.addEventListener("click", () => { hubCpType = b.dataset.hcpt; renderHubCoupons(); }));

    const filtered = countryMatched.filter(c => {
      const m = parseCouponMeta(c);
      if (hubCpRegion !== "全部" && m.region !== hubCpRegion) return false;
      if (hubCpType !== "全部" && m.storeType !== hubCpType) return false;
      if (hubCpQuery) {
        const hay = `${c.name} ${m.country} ${m.region} ${m.storeType} ${c.visit_time || ""} ${c.note || ""}`.toLowerCase();
        if (!hay.includes(hubCpQuery)) return false;
      }
      return true;
    });

    syncToggleAllBtn("hubCpToggleAllBtn", filtered.map(c => `cp::${c.id}`), true, renderHubCoupons);
    const box = document.getElementById("hubCouponsList");
    if (!filtered.length) {
      box.innerHTML = `<div class="card small-muted" style="text-align:center;padding:22px;">此分類尚無好康券，點上方「➕ Bic Camera／唐吉訶德／藥妝」快速收錄一張吧！</div>`;
      return;
    }
    box.innerHTML = filtered.map(c => renderCouponCardHtml(c, editingHubCouponId === c.id, true)).join("");
    bindCouponEvents(box, all, true);
  }

  document.getElementById("hcpAddBtn").addEventListener("click", async () => {
    const name = document.getElementById("hcpName").value.trim();
    if (!name) { showToast("請輸入店家名稱"); return; }
    let url = document.getElementById("hcpUrl").value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    let photoUrl = "";
    const fEl = document.getElementById("hcpFile");
    if (fEl.files && fEl.files[0]) {
      try { showToast("正在壓縮上傳條碼圖..."); photoUrl = await DB.uploadPhoto(fEl.files[0], "coupons"); }
      catch (err) { showToast("圖片上傳失敗：" + err.message); }
    }
    const country = document.getElementById("hcpCountry").value || "日本";
    const region = document.getElementById("hcpRegion").value.trim() || "全國連鎖";
    const expiry = document.getElementById("hcpExpiry").value.trim();
    const ownerSel = document.getElementById("hcpOwnerSel");
    const targetOwnerId = (ownerSel && ownerSel.value) ? ownerSel.value : (DB.user ? DB.user.id : "local");
    const obj = {
      id: DB.makeUuid(),
      owner_id: targetOwnerId,
      trip_id: null, // Global Hub Coupon!
      day_date: null,
      city: encodeCouponCity(country, region),
      category: "優惠券",
      meal: document.getElementById("hcpType").value,
      name,
      visit_status: expiry || "可用",
      rating: 0,
      visit_time: document.getElementById("hcpCode").value.trim(),
      url,
      photo_url: photoUrl,
      note: document.getElementById("hcpNote").value.trim()
    };
    try {
      await DB.upsertPlace(obj);
      ["hcpName", "hcpCode", "hcpExpiry", "hcpUrl", "hcpNote"].forEach(id => { document.getElementById(id).value = ""; });
      fEl.value = "";
      document.getElementById("hubCpAddDetails").open = false;
      renderHubCoupons();
      renderHubTrips();
      showToast("已收入全站好康庫 ✓");
    } catch (err) { showToast("新增失敗：" + err.message); }
  });

  // ========================================================================
  // HUB VIEW 3B: CROSS-TRIP PRICE COMPARE HUB (比價庫)
  // ========================================================================
  const PRICE_CATS = ["💊 醫藥保健", "🧴 美妝保養", "🧼 日用洗護", "🍬 零食伴手禮", "⚡ 電器雜貨", "🛍️ 服飾其他"];
  const PRICE_STATUSES = ["🛒 必買比價", "🎁 幫買代購", "👀 觀察中", "✅ 已購入"];
  const PRICE_PRESETS = {
    alinamin: { name: "合利他命 EX Plus", spec: "270錠", cat: "💊 醫藥保健", jpName: "アリナミンEXプラス 270錠", twPrice: 2100, qty: 270, unit: "錠", taxType: "tax_excl", memo: "常見藥妝必比價指標商品，OS Drug 常有低價（不退稅記得比實付價）" },
    eve: { name: "EVE A錠 止痛藥", spec: "60錠", cat: "💊 醫藥保健", jpName: "イブA錠 60錠", twPrice: 0, qty: 60, unit: "錠", taxType: "tax_excl", memo: "白盒標準版；另有藍盒 Quick DX（40錠）" },
    ryukakusan: { name: "龍角散 Direct 顆粒", spec: "16包", cat: "💊 醫藥保健", jpName: "龍角散ダイレクト スティック 16包", twPrice: 280, qty: 16, unit: "包", taxType: "tax_excl", memo: "薄荷藍盒／水蜜桃粉盒，免配水直接入口" },
    dhc: { name: "DHC 純欖護唇膏", spec: "1.5g", cat: "🧴 美妝保養", jpName: "DHC 薬用リップクリーム", twPrice: 350, qty: 1, unit: "入", taxType: "tax_excl", memo: "藥妝店特價常在 ¥450–¥550 之間" },
    eyedrop: { name: "樂敦 Rohto 眼藥水", spec: "12ml", cat: "💊 醫藥保健", jpName: "ロート目薬 / リセ", twPrice: 260, qty: 12, unit: "ml", taxType: "tax_excl", memo: "小花／Lycee／Z! 涼感等系列" }
  };

  function switchHubCouponMode(mode) {
    hubCouponMode = (mode === "prices" || mode === "tools") ? mode : "coupons";
    pref.hubCouponMode = hubCouponMode;
    savePref();
    document.querySelectorAll("[data-hc-mode]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.hcMode === hubCouponMode);
    });
    const cpPane = document.getElementById("hubCouponsPane");
    const prPane = document.getElementById("hubPricesPane");
    const tlPane = document.getElementById("hubToolsPane");
    if (cpPane) cpPane.classList.toggle("active", hubCouponMode === "coupons");
    if (prPane) prPane.classList.toggle("active", hubCouponMode === "prices");
    if (tlPane) tlPane.classList.toggle("active", hubCouponMode === "tools");
    if (hubCouponMode === "prices") renderHubPrices();
    else if (hubCouponMode === "tools") renderHubTools();
    else renderHubCoupons();
  }

  document.querySelectorAll("[data-hc-mode]").forEach(btn => {
    btn.addEventListener("click", () => switchHubCouponMode(btn.dataset.hcMode));
  });

  function updatePriceFormLivePreview() {
    const box = document.getElementById("prLiveCalcPreview");
    if (!box) return;
    const priceVal = parseFloat(document.getElementById("prPrice").value);
    if (!priceVal || priceVal <= 0) {
      box.style.display = "none";
      return;
    }
    const currency = document.getElementById("prCurrency").value || "JPY";
    const taxType = document.getElementById("prTaxType").value || "tax_excl";
    const discountPct = parseFloat(document.getElementById("prDiscount").value) || 0;
    const qty = parseFloat(document.getElementById("prQty").value) || 0;
    const unit = document.getElementById("prUnit").value || "";
    const twPrice = parseFloat(document.getElementById("prTwPrice").value) || 0;
    const calc = calcEntryPrices({ price: priceVal, currency, taxType, discountPct }, priceFxRate);
    const eff = calc.effective(priceBasisMode);
    const effTwd = calc.effectiveTwd(priceBasisMode);
    const unitStr = formatUnitPrice(eff, qty, unit, calc.symbol);
    let twStr = "";
    if (twPrice > 0) {
      const diff = Math.round(twPrice - effTwd);
      twStr = diff >= 0 ? ` ・ 省 NT$ ${fmtNum(diff)}` : ` ・ 比台灣貴 NT$ ${fmtNum(-diff)}`;
    }
    box.style.display = "block";
    box.innerHTML = `
      <div>🏷️ 免稅實付 <b>${calc.symbol}${fmtNum(calc.taxFree)}</b>（≈ NT$ ${fmtNum(calc.taxFreeTwd)}）｜🧾 含稅實付 <b>${calc.symbol}${fmtNum(calc.taxIncl)}</b>（≈ NT$ ${fmtNum(calc.taxInclTwd)}）</div>
      ${unitStr || twStr ? `<div style="margin-top:2px;font-size:11.5px;opacity:0.9;">${unitStr ? `📐 單價：<b>${escapeHtml(unitStr)}</b>` : ""}${twStr}</div>` : ""}
    `;
  }

  ["prPrice", "prCurrency", "prTaxType", "prDiscount", "prQty", "prUnit", "prTwPrice"].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("input", updatePriceFormLivePreview);
      el.addEventListener("change", updatePriceFormLivePreview);
    }
  });

  document.querySelectorAll("[data-pr-disc]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.getElementById("prDiscount").value = btn.dataset.prDisc;
      updatePriceFormLivePreview();
    });
  });

  document.querySelectorAll("[data-pr-basis]").forEach(btn => {
    btn.addEventListener("click", () => {
      priceBasisMode = btn.dataset.prBasis === "taxincl" ? "taxincl" : "taxfree";
      pref.priceBasisMode = priceBasisMode;
      savePref();
      updatePriceFormLivePreview();
      renderHubPrices();
      showToast(priceBasisMode === "taxfree" ? "已切換為「🏷️ 免稅入手價」比價基準" : "已切換為「🧾 含稅實付價」比價基準");
    });
  });

  document.getElementById("prRateBtn").addEventListener("click", () => {
    const val = prompt("請輸入日幣換算台幣的匯率（例：0.215 代表 ¥1 ≈ NT$ 0.215）：", String(priceFxRate));
    if (val === null) return;
    const num = parseFloat(val);
    if (!num || num <= 0 || num > 10) { showToast("請輸入有效匯率數字"); return; }
    priceFxRate = Math.round(num * 10000) / 10000;
    pref.priceFxRate = priceFxRate;
    savePref();
    updatePriceFormLivePreview();
    renderHubPrices();
    showToast(`已更新比價匯率為 ${priceFxRate} ✓`);
  });

  document.getElementById("prShareMenuBtn").addEventListener("click", () => {
    const panel = document.getElementById("prSharePanel");
    if (!panel) return;
    panel.style.display = panel.style.display === "none" ? "block" : "none";
  });

  document.getElementById("prCopySummaryBtn").addEventListener("click", () => {
    const items = getAllPriceItems();
    if (!items.length) { showToast("比價庫尚無資料可複製"); return; }
    const basisLbl = priceBasisMode === "taxincl" ? "含稅實付價" : "免稅入手價";
    const lines = [`💊 我的日本藥妝比價清單（基準：${basisLbl}｜匯率 ${priceFxRate}）`, ""];
    items.forEach((p, idx) => {
      const st = getPriceItemStats(p, priceBasisMode, priceFxRate);
      const specTxt = p.visit_time ? ` (${p.visit_time})` : "";
      if (st.best) {
        const unitTxt = formatUnitPrice(st.best._eff, st.meta.qty, st.meta.unit, st.best._calc.symbol);
        lines.push(`${idx + 1}. ${p.name}${specTxt}｜🏆 最低 ${st.best._calc.symbol}${fmtNum(st.best._eff)} (≈NT$${fmtNum(st.best._effTwd)})${unitTxt ? ` [${unitTxt}]` : ""} @ ${st.best.store}${st.best.branch ? " " + st.best.branch : ""}${st.entries.length > 1 ? `（共${st.entries.length}筆）` : ""}`);
      } else {
        lines.push(`${idx + 1}. ${p.name}${specTxt}｜尚無報價`);
      }
    });
    const text = lines.join("\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast("已複製比價清單摘要，可直接貼給旅伴 ✓"));
    } else {
      prompt("複製以下比價清單：", text);
    }
  });

  document.getElementById("prExportJsonBtn").addEventListener("click", () => {
    const items = getAllPriceItems();
    if (!items.length) { showToast("比價庫尚無商品可匯出"); return; }
    const payload = {
      type: "travel-hub-prices-v1",
      exportedAt: new Date().toISOString(),
      fxRate: priceFxRate,
      items: items.map(p => ({
        name: p.name,
        spec: p.visit_time || "",
        category: p.meal || "💊 醫藥保健",
        status: p.visit_status || "🛒 必買比價",
        rating: p.rating || 0,
        city: p.city || "日本 / JPY",
        day_date: p.day_date || null,
        url: p.url || "",
        photo_url: p.photo_url || "",
        meta: parsePriceItem(p)
      }))
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `drugstore_prices_${getJstParts().iso}.json`;
    a.click();
    showToast(`已匯出 ${items.length} 項商品比價檔，可傳給旅伴匯入 ✓`);
  });

  document.getElementById("prImportJsonBtn").addEventListener("click", () => {
    document.getElementById("prImportJsonFile").click();
  });

  document.getElementById("prImportJsonFile").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = Array.isArray(parsed && parsed.items) ? parsed.items : [];
      if (!incoming.length) throw new Error("檔案內沒有比價商品資料");
      const existing = getAllPriceItems();
      let addedCount = 0;
      let mergedCount = 0;
      for (const it of incoming) {
        const name = String(it.name || "").trim();
        if (!name) continue;
        const spec = String(it.spec || "").trim();
        const incMeta = it.meta || { jpName: "", twPrice: 0, qty: 0, unit: "", memo: "", entries: [] };
        const incEntries = Array.isArray(incMeta.entries) ? incMeta.entries : [];
        const match = existing.find(x =>
          String(x.name || "").trim().toLowerCase() === name.toLowerCase() &&
          String(x.visit_time || "").trim().toLowerCase() === spec.toLowerCase()
        );
        if (match) {
          const curMeta = parsePriceItem(match);
          const seenIds = new Set(curMeta.entries.map(x => x.id));
          const newEntries = incEntries.filter(en => en && !seenIds.has(en.id));
          if (newEntries.length) {
            curMeta.entries = curMeta.entries.concat(newEntries);
            if (!curMeta.jpName && incMeta.jpName) curMeta.jpName = incMeta.jpName;
            if (!curMeta.twPrice && incMeta.twPrice) curMeta.twPrice = incMeta.twPrice;
            const latestDate = curMeta.entries.map(x => x.date || "").sort().pop() || match.day_date;
            await DB.upsertPlace(Object.assign({}, match, {
              day_date: latestDate || null,
              note: encodePriceNote(curMeta)
            }));
            mergedCount++;
          }
        } else {
          const latestDate = incEntries.map(x => x.date || "").sort().pop() || getJstParts().iso;
          await DB.upsertPlace({
            id: DB.makeUuid(),
            owner_id: DB.user ? DB.user.id : "local",
            trip_id: null,
            day_date: latestDate,
            city: it.city || "日本 / JPY",
            category: PRICE_PLACE_CAT,
            meal: it.category || "💊 醫藥保健",
            name,
            visit_status: it.status || "🛒 必買比價",
            rating: Number(it.rating) || 0,
            visit_time: spec,
            url: it.url || "",
            photo_url: it.photo_url || "",
            note: encodePriceNote(incMeta)
          });
          addedCount++;
        }
      }
      renderHubPrices();
      renderHubTrips();
      showToast(`匯入完成：新增 ${addedCount} 項、合併 ${mergedCount} 項比價紀錄 ✓`);
    } catch (err) {
      showToast("匯入失敗：" + (err.message || err));
    } finally {
      e.target.value = "";
    }
  });

  document.querySelectorAll("[data-pr-preset]").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = PRICE_PRESETS[btn.dataset.prPreset];
      if (!p) return;
      document.getElementById("prName").value = p.name;
      document.getElementById("prSpec").value = p.spec;
      document.getElementById("prCat").value = p.cat;
      document.getElementById("prJpName").value = p.jpName;
      document.getElementById("prTwPrice").value = p.twPrice || "";
      document.getElementById("prQty").value = p.qty || "";
      document.getElementById("prUnit").value = p.unit || "";
      document.getElementById("prTaxType").value = p.taxType || "tax_excl";
      document.getElementById("prNote").value = p.memo || "";
      const dateEl = document.getElementById("prDate");
      if (dateEl && !dateEl.value) dateEl.value = getJstParts().iso;
      document.getElementById("hubPrAddDetails").open = true;
      document.getElementById("prPrice").focus();
      updatePriceFormLivePreview();
      showToast(`已帶入「${p.name}」範本，輸入價格與店家即可儲存！`);
    });
  });

  document.getElementById("hubPrSearch").addEventListener("input", (e) => {
    hubPrQuery = e.target.value.trim().toLowerCase();
    renderHubPrices();
  });
  document.getElementById("hubPrSort").addEventListener("change", (e) => {
    hubPrSort = e.target.value || "recent";
    pref.hubPrSort = hubPrSort;
    savePref();
    renderHubPrices();
  });

  function renderPriceCardHtml(p, isEditing) {
    const st = getPriceItemStats(p, priceBasisMode, priceFxRate);
    const meta = st.meta;
    const cat = p.meal || "💊 醫藥保健";
    const status = p.visit_status || "🛒 必買比價";

    if (isEditing) {
      return `
        <div class="price-card">
          <div style="font-size:13px;font-weight:800;color:var(--navy);margin-bottom:8px;">✏️ 編輯比價商品資訊</div>
          <div class="form-row-2">
            <div><label class="jr-field-lbl">商品名稱 *</label><input id="eprName" class="jr-input" type="text" value="${escapeHtml(p.name)}" /></div>
            <div><label class="jr-field-lbl">規格／容量</label><input id="eprSpec" class="jr-input" type="text" value="${escapeHtml(p.visit_time || "")}" /></div>
          </div>
          <div class="form-row-2">
            <div>
              <label class="jr-field-lbl">分類</label>
              <select id="eprCat" class="jr-select">${PRICE_CATS.map(c => `<option value="${c}" ${cat === c ? "selected" : ""}>${c}</option>`).join("")}</select>
            </div>
            <div>
              <label class="jr-field-lbl">狀態</label>
              <select id="eprStatus" class="jr-select">${PRICE_STATUSES.map(s => `<option value="${s}" ${status === s ? "selected" : ""}>${s}</option>`).join("")}</select>
            </div>
          </div>
          <div class="form-row-2">
            <div><label class="jr-field-lbl">日文名／品牌</label><input id="eprJpName" class="jr-input" type="text" value="${escapeHtml(meta.jpName)}" /></div>
            <div><label class="jr-field-lbl">台灣參考價 (NT$)</label><input id="eprTwPrice" class="jr-input" type="number" inputmode="decimal" value="${meta.twPrice || ""}" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="jr-field-lbl">單價換算數量</label><input id="eprQty" class="jr-input" type="number" inputmode="decimal" value="${meta.qty || ""}" /></div>
            <div>
              <label class="jr-field-lbl">換算單位</label>
              <select id="eprUnit" class="jr-select">
                ${["", "錠", "顆", "包", "片", "入", "ml", "g"].map(u => `<option value="${u}" ${meta.unit === u ? "selected" : ""}>${u || "不換算"}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="form-row-2">
            <div>
              <label class="jr-field-lbl">回購評分</label>
              <select id="eprRating" class="jr-select">
                <option value="0" ${!p.rating ? "selected" : ""}>尚無評分</option>
                ${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${Number(p.rating) === n ? "selected" : ""}>${"★".repeat(n)} (${n})</option>`).join("")}
              </select>
            </div>
            <div><label class="jr-field-lbl">商品備註</label><input id="eprMemo" class="jr-input" type="text" value="${escapeHtml(meta.memo)}" /></div>
          </div>
          <div style="margin-bottom:8px;">
            <label class="jr-field-lbl">📷 更換／上傳商品照片</label>
            <input id="eprFile" class="jr-input" type="file" accept="image/*" />
          </div>
          <div class="inline-edit-actions">
            <button type="button" class="btn-save-sm" data-pr-save="${p.id}">💾 儲存商品</button>
            <button type="button" class="btn-cancel-sm" data-pr-cancel>取消</button>
          </div>
        </div>
      `;
    }

    const editingEntryIdHere = (editingPriceEntryKey && editingPriceEntryKey.startsWith(p.id + "::"))
      ? editingPriceEntryKey.slice(p.id.length + 2)
      : null;
    const collapsed = isCollapsed(`pr::${p.id}`, true) && addingEntryForPriceId !== p.id && !editingEntryIdHere;
    const shelfCollapsed = isCollapsed(`prshelf::${p.id}`, true);
    const perm = DB.getHubItemPermission(p);
    const ownerShort = perm.ownerLabel ? perm.ownerLabel.split("@")[0] : "";
    const statusCls = status === "✅ 已購入" ? "badge-teal" : status === "🎁 幫買代購" ? "badge-purple" : "badge-amber";
    const best = st.best;
    const bestUnit = best ? formatUnitPrice(best._eff, meta.qty, meta.unit, best._calc.symbol) : "";
    const isAddingHere = addingEntryForPriceId === p.id && perm.canEdit;
    const defaultTripTitle = (DB.store.trips && DB.store.trips[0]) ? DB.store.trips[0].title : "";

    return `
      <div class="price-card ${collapsed ? "is-collapsed" : ""}" data-price-card="${p.id}">
        <div class="cc-head" data-pr-toggle="${p.id}">
          ${p.photo_url ? `<img class="price-thumb" src="${escapeHtml(p.photo_url)}" alt="${escapeHtml(p.name)}" data-zoom-img="${escapeHtml(p.photo_url)}" data-zoom-cap="${escapeHtml(p.name + (meta.jpName ? "｜" + meta.jpName : ""))}" data-stop-toggle />` : ""}
          <div class="cc-main">
            <div class="cc-title-row">
              <span class="badge badge-navy" style="font-size:10px;padding:1px 6px;">${escapeHtml(cat)}</span>
              <span class="badge ${statusCls}" style="font-size:10px;padding:1px 6px;">${escapeHtml(status)}</span>
              ${st.twSave !== null && st.twSave > 0 ? `<span class="badge badge-teal" style="font-size:10px;padding:1px 6px;">省 NT$${fmtNum(st.twSave)}</span>` : ""}
              ${!perm.isMine ? `<span class="badge badge-purple" style="font-size:10px;padding:1px 6px;">🤝 ${escapeHtml(ownerShort)}${perm.canEdit ? "·共編" : "·檢視"}</span>` : ""}
              ${p.rating ? starsHtml(p.rating) : ""}
            </div>
            <div class="cc-title" style="margin-top:3px;">
              ${escapeHtml(p.name)}${p.visit_time ? ` <span class="price-spec-pill">${escapeHtml(p.visit_time)}</span>` : ""}
            </div>
            <div class="cc-sub">
              ${meta.jpName ? `🇯🇵 ${escapeHtml(meta.jpName)}` : ""}
              ${meta.jpName && st.entries.length > 1 ? " · " : ""}
              ${st.entries.length > 1 ? `${st.entries.length} 筆比價${st.spread > 0 ? `・價差 ${best._calc.symbol}${fmtNum(st.spread)}` : ""}` : (best ? `${escapeHtml(best.store)}${best.branch ? " " + escapeHtml(best.branch) : ""}` : "尚無報價")}
            </div>
          </div>
          <div class="price-card-right">
            ${best ? `
              <div class="price-card-pricecol">
                <div class="price-best-pill">
                  <span class="pbp-amt">🏆 ${best._calc.symbol}${fmtNum(best._eff)}</span>
                  <span class="pbp-twd">≈NT$${fmtNum(best._effTwd)}${bestUnit ? ` · ${escapeHtml(bestUnit)}` : ""}</span>
                </div>
                <div class="price-best-store">${escapeHtml(best.store)}</div>
              </div>
            ` : ""}
            <span class="cc-chevron" aria-hidden="true">▾</span>
          </div>
        </div>

        <div class="cc-body">
          ${meta.memo ? `<div class="small-muted" style="margin-bottom:8px;">📝 ${escapeHtml(meta.memo)}</div>` : ""}
          ${st.twSave !== null ? `
            <div class="price-tw-bar ${st.twSave >= 0 ? "is-save" : "is-more"}">
              🇹🇼 台灣參考價 NT$ ${fmtNum(meta.twPrice)} → 最低約 <b>NT$ ${fmtNum(best._effTwd)}</b>
              （${st.twSave >= 0 ? `省 <b>NT$ ${fmtNum(st.twSave)}</b>・約 <b>${st.twRatioPct}%</b>` : `比台灣貴 NT$ ${fmtNum(-st.twSave)}`}）
            </div>
          ` : ""}

          <!-- Collapsible Instant Shelf Comparison Tool (現場即時比價小幫手) -->
          ${best ? `
            <div class="shelf-check-box ${shelfCollapsed ? "is-collapsed" : ""}">
              <button type="button" class="shelf-check-head-btn" data-pr-shelf-toggle="${p.id}">
                <span>⚡ 現場即時比價${shelfCollapsed ? "（點此輸入眼前架上價秒算）" : "（輸入架上標價，秒看值不值得買）"}</span>
                <span class="cc-chevron" style="width:16px;height:16px;font-size:11px;">▾</span>
              </button>
              <div class="shelf-check-body">
                <div class="shelf-check-row">
                  <input type="number" inputmode="decimal" class="jr-input shelf-price-in" data-shelf-in="${p.id}" placeholder="架上價 (${best._calc.symbol})" />
                  <select class="jr-select shelf-tax-in" data-shelf-tax="${p.id}">
                    <option value="tax_excl">未稅</option>
                    <option value="tax_incl_10">含稅10%</option>
                    <option value="tax_incl_8">含稅8%</option>
                    <option value="no_tax_free">不退稅</option>
                  </select>
                  <input type="number" inputmode="decimal" class="jr-input shelf-disc-in" data-shelf-disc="${p.id}" value="0" min="0" max="50" title="優惠券折扣%" placeholder="折%" />
                </div>
                <div class="shelf-verdict" id="shelfVerdict_${p.id}" style="display:none;"></div>
              </div>
            </div>
          ` : ""}

          <!-- Price History Sightings List (Sorted Cheapest -> Highest, Every Entry Editable!) -->
          <div class="price-entries-head">
            <span>📊 各店歷史報價（依${priceBasisMode === "taxincl" ? "含稅" : "免稅"}價 低→高）</span>
            ${perm.canEdit ? `<button type="button" class="jr-edit-toggle" style="background:var(--teal-soft);color:var(--teal);" data-pr-open-entry="${p.id}">${isAddingHere ? "收起" : "➕ 記新報價"}</button>` : ""}
          </div>
          <div class="price-entries-list">
            ${st.entries.length ? st.entries.map((en, idx) => {
              if (editingEntryIdHere === en.id && perm.canEdit) {
                return `
                  <div class="inline-edit-box price-entry-edit-box">
                    <div style="font-size:12.5px;font-weight:800;color:var(--navy);margin-bottom:6px;">✏️ 編輯此筆歷史報價</div>
                    <div class="form-row-amt">
                      <div>
                        <label class="jr-field-lbl">標價金額 *</label>
                        <input id="eePrPrice" class="jr-input" type="number" inputmode="decimal" value="${escapeHtml(en.price)}" placeholder="標價金額 *" />
                      </div>
                      <div>
                        <label class="jr-field-lbl">幣別</label>
                        <select id="eePrCur" class="jr-select">
                          <option value="JPY" ${(en.currency || "JPY") === "JPY" ? "selected" : ""}>JPY ¥</option>
                          <option value="KRW" ${en.currency === "KRW" ? "selected" : ""}>KRW ₩</option>
                          <option value="TWD" ${en.currency === "TWD" ? "selected" : ""}>TWD NT$</option>
                          <option value="USD" ${en.currency === "USD" ? "selected" : ""}>USD $</option>
                          <option value="EUR" ${en.currency === "EUR" ? "selected" : ""}>EUR €</option>
                        </select>
                      </div>
                    </div>
                    <div class="form-row-2">
                      <div>
                        <label class="jr-field-lbl">稅制／退稅條件</label>
                        <select id="eePrTax" class="jr-select">
                          <option value="tax_excl" ${(en.taxType || "tax_excl") === "tax_excl" ? "selected" : ""}>未稅價（免稅標價）</option>
                          <option value="tax_incl_10" ${en.taxType === "tax_incl_10" ? "selected" : ""}>含稅 10%（可退稅）</option>
                          <option value="tax_incl_8" ${en.taxType === "tax_incl_8" ? "selected" : ""}>含稅 8%（可退稅）</option>
                          <option value="no_tax_free" ${en.taxType === "no_tax_free" ? "selected" : ""}>含稅不可退稅（OS Drug）</option>
                        </select>
                      </div>
                      <div>
                        <label class="jr-field-lbl">額外優惠券折扣 %</label>
                        <div class="pe-disc-row">
                          <input id="eePrDisc" class="jr-input" type="number" inputmode="decimal" value="${Number(en.discountPct) || 0}" min="0" max="50" />
                          <button type="button" class="preset-btn" data-ee-pr-disc="0">0%</button>
                          <button type="button" class="preset-btn" data-ee-pr-disc="5">5%</button>
                          <button type="button" class="preset-btn" data-ee-pr-disc="7">7%</button>
                        </div>
                      </div>
                    </div>
                    <div class="form-row-2">
                      <div>
                        <label class="jr-field-lbl">店家名稱 *</label>
                        <input id="eePrStore" class="jr-input" type="text" list="jpStoreDatalist" value="${escapeHtml(en.store || "")}" placeholder="店家名稱 *" />
                      </div>
                      <div>
                        <label class="jr-field-lbl">分店／地區</label>
                        <input id="eePrBranch" class="jr-input" type="text" value="${escapeHtml(en.branch || "")}" placeholder="分店／地區（選填）" />
                      </div>
                    </div>
                    <div class="form-row-2">
                      <div>
                        <label class="jr-field-lbl">紀錄日期</label>
                        <input id="eePrDate" class="jr-input" type="date" value="${escapeHtml(en.date || getJstParts().iso)}" />
                      </div>
                      <div>
                        <label class="jr-field-lbl">所屬旅程</label>
                        <input id="eePrTrip" class="jr-input" type="text" list="prTripDatalist" value="${escapeHtml(en.tripName || "")}" placeholder="旅程（選填）" />
                      </div>
                    </div>
                    <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;">
                      <input id="eePrNote" class="jr-input" type="text" value="${escapeHtml(en.note || "")}" placeholder="備註（選填 例：限購 1 盒）" style="flex:1;" />
                      <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:700;white-space:nowrap;cursor:pointer;">
                        <input id="eePrBought" type="checkbox" ${en.bought ? "checked" : ""} style="width:16px;height:16px;accent-color:var(--teal);" /> 已購
                      </label>
                    </div>
                    <div id="eePrPreview" class="price-live-preview" style="display:none;"></div>
                    <div class="inline-edit-actions">
                      <button type="button" class="btn-save-sm" data-pr-save-edit-entry="${p.id}::${en.id}">💾 儲存報價</button>
                      <button type="button" class="btn-cancel-sm" data-pr-cancel-edit-entry>取消</button>
                    </div>
                  </div>
                `;
              }
              const isBestRow = idx === 0 && st.entries.length >= 1;
              const delta = (best && en.currency === best.currency) ? (en._eff - best._eff) : 0;
              const rowUnit = formatUnitPrice(en._eff, meta.qty, meta.unit, en._calc.symbol);
              return `
                <div class="price-entry-row ${isBestRow ? "is-best" : ""}">
                  <div style="min-width:0;flex:1;">
                    <div class="pe-store-line">
                      ${isBestRow ? `<span class="pe-crown">🏆 最低</span>` : ""}
                      <strong>${escapeHtml(en.store || "未填店家")}</strong>
                      ${en.branch ? `<span class="small-muted">${escapeHtml(en.branch)}</span>` : ""}
                      ${en.bought ? `<span class="badge badge-teal" style="font-size:9.5px;padding:0 5px;">已購</span>` : ""}
                    </div>
                    <div class="pe-meta-line">
                      ${en.date ? `📅 ${escapeHtml(en.date)}` : ""}
                      ${en.tripName ? ` · ✈️ ${escapeHtml(en.tripName)}` : ""}
                      · 標價 ${en._calc.symbol}${fmtNum(en._calc.rawPrice)} (${en._calc.taxLabel}${en._calc.discPct ? ` -${en._calc.discPct}%` : ""})
                    </div>
                    ${en.note ? `<div class="pe-note-line">💬 ${escapeHtml(en.note)}</div>` : ""}
                  </div>
                  <div class="pe-right">
                    <div class="pe-eff-amt">${en._calc.symbol}${fmtNum(en._eff)}</div>
                    <div class="pe-eff-sub">≈NT$${fmtNum(en._effTwd)}${rowUnit ? ` · ${escapeHtml(rowUnit)}` : ""}</div>
                    ${delta > 0 ? `<div class="pe-delta">+${en._calc.symbol}${fmtNum(delta)}</div>` : ""}
                  </div>
                  ${perm.canEdit ? `
                    <div class="pe-actions">
                      <button type="button" class="pe-edit-btn" data-pr-edit-entry="${p.id}::${en.id}" title="編輯此筆報價">✏️</button>
                      <button type="button" class="del-btn" style="padding:2px 4px;font-size:12px;" data-pr-del-entry="${p.id}::${en.id}" title="刪除此筆報價">✕</button>
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("") : `<div class="small-muted" style="padding:8px 0;">尚無價格紀錄，點上方「➕ 記新報價」新增第一筆！</div>`}
          </div>

          <!-- Inline Quick-Add New Price Sighting Form -->
          ${isAddingHere ? `
            <div class="inline-edit-box" style="margin-top:8px;">
              <div style="font-size:12.5px;font-weight:800;color:var(--teal);margin-bottom:6px;">➕ 新增一筆「${escapeHtml(p.name)}」報價</div>
              <div class="form-row-amt">
                <input id="aePrice_${p.id}" class="jr-input" type="number" inputmode="decimal" placeholder="標價金額 *" />
                <select id="aeCur_${p.id}" class="jr-select">
                  <option value="JPY" ${(!best || best.currency === "JPY") ? "selected" : ""}>JPY ¥</option>
                  <option value="KRW" ${best && best.currency === "KRW" ? "selected" : ""}>KRW ₩</option>
                  <option value="TWD" ${best && best.currency === "TWD" ? "selected" : ""}>TWD NT$</option>
                  <option value="USD" ${best && best.currency === "USD" ? "selected" : ""}>USD $</option>
                  <option value="EUR" ${best && best.currency === "EUR" ? "selected" : ""}>EUR €</option>
                </select>
              </div>
              <div class="form-row-2">
                <select id="aeTax_${p.id}" class="jr-select">
                  <option value="tax_excl">未稅價（免稅標價）</option>
                  <option value="tax_incl_10">含稅 10%（可退稅）</option>
                  <option value="tax_incl_8">含稅 8%（可退稅）</option>
                  <option value="no_tax_free">含稅不可退稅（OS Drug）</option>
                </select>
                <div class="pe-disc-row">
                  <input id="aeDisc_${p.id}" class="jr-input" type="number" inputmode="decimal" value="0" min="0" max="50" placeholder="券折%" />
                  <button type="button" class="preset-btn" data-ae-pr-disc="0" data-ae-pid="${p.id}">0%</button>
                  <button type="button" class="preset-btn" data-ae-pr-disc="5" data-ae-pid="${p.id}">5%</button>
                  <button type="button" class="preset-btn" data-ae-pr-disc="7" data-ae-pid="${p.id}">7%</button>
                </div>
              </div>
              <div class="form-row-2">
                <input id="aeStore_${p.id}" class="jr-input" type="text" list="jpStoreDatalist" placeholder="店家名稱 *（例：大國藥妝）" />
                <input id="aeBranch_${p.id}" class="jr-input" type="text" placeholder="分店／地區（選填）" />
              </div>
              <div class="form-row-2">
                <input id="aeDate_${p.id}" class="jr-input" type="date" value="${getJstParts().iso}" />
                <input id="aeTrip_${p.id}" class="jr-input" type="text" list="prTripDatalist" value="${escapeHtml(defaultTripTitle)}" placeholder="旅程（選填）" />
              </div>
              <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;">
                <input id="aeNote_${p.id}" class="jr-input" type="text" placeholder="備註（選填 例：限購 1 盒）" style="flex:1;" />
                <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:700;white-space:nowrap;cursor:pointer;">
                  <input id="aeBought_${p.id}" type="checkbox" style="width:16px;height:16px;accent-color:var(--teal);" /> 已購
                </label>
              </div>
              <div id="aePreview_${p.id}" class="price-live-preview" style="display:none;"></div>
              <div class="inline-edit-actions">
                <button type="button" class="btn-save-sm" data-pr-save-entry="${p.id}">💾 存入這筆報價</button>
                <button type="button" class="btn-cancel-sm" data-pr-cancel-entry>取消</button>
              </div>
            </div>
          ` : ""}

          <!-- Footer Actions -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:10px;padding-top:8px;border-top:1px dashed var(--border);flex-wrap:wrap;">
            ${perm.canEdit
              ? `<select class="jr-select ${status === "✅ 已購入" ? "status-done" : ""}" style="width:auto;min-width:118px;padding:4px 8px;font-size:12px;" data-pr-status="${p.id}">
                  ${PRICE_STATUSES.map(s => `<option value="${s}" ${status === s ? "selected" : ""}>${s}</option>`).join("")}
                 </select>`
              : `<span class="small-muted">👁️ ${escapeHtml(perm.ownerLabel)} 共享（僅檢視）</span>`
            }
            <div style="display:flex;align-items:center;gap:4px;">
              ${p.photo_url ? `<button type="button" class="jr-edit-toggle" data-zoom-img="${escapeHtml(p.photo_url)}" data-zoom-cap="${escapeHtml(p.name + (meta.jpName ? "｜" + meta.jpName : ""))}">🖼️ 看大圖</button>` : ""}
              ${perm.canEdit ? `<button type="button" class="jr-edit-toggle" data-pr-edit="${p.id}">✏️ 編輯</button>` : ""}
              ${perm.canEdit ? `<button type="button" class="del-btn" data-pr-del="${p.id}" title="刪除商品">✕</button>` : ""}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function buildInlineEntryPreviewHtml(price, currency, taxType, discPct, meta) {
    if (!price || price <= 0) return "";
    const calc = calcEntryPrices({ price, currency, taxType, discountPct: discPct }, priceFxRate);
    const unitTf = formatUnitPrice(calc.taxFree, meta && meta.qty, meta && meta.unit, calc.symbol);
    const unitTi = formatUnitPrice(calc.taxIncl, meta && meta.qty, meta && meta.unit, calc.symbol);
    return `🧮 試算：免稅實付 <b>${calc.symbol}${fmtNum(calc.taxFree)}</b> (≈NT$${fmtNum(calc.taxFreeTwd)}${unitTf ? ` · ${escapeHtml(unitTf)}` : ""}) ｜ 含稅實付 <b>${calc.symbol}${fmtNum(calc.taxIncl)}</b> (≈NT$${fmtNum(calc.taxInclTwd)}${unitTi ? ` · ${escapeHtml(unitTi)}` : ""})`;
  }

  const hubPrHeroToggleBtn = document.getElementById("hubPrHeroToggleBtn");
  if (hubPrHeroToggleBtn) {
    hubPrHeroToggleBtn.addEventListener("click", () => {
      toggleCollapsed("sec::prHero", false);
      renderHubPrices();
    });
  }
  const hubPrFilterToggleBtn = document.getElementById("hubPrFilterToggleBtn");
  if (hubPrFilterToggleBtn) {
    hubPrFilterToggleBtn.addEventListener("click", () => {
      toggleCollapsed("sec::prFilters", true);
      renderHubPrices();
    });
  }

  function renderHubPrices() {
    const all = getAllPriceItems();
    const segPrEl = document.getElementById("hcSegPrCnt");
    if (segPrEl) segPrEl.textContent = all.length;
    syncHubShareControls();

    // Keep segmented bar & 3 panes in sync
    document.querySelectorAll("[data-hc-mode]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.hcMode === hubCouponMode);
    });
    const cpPane = document.getElementById("hubCouponsPane");
    const prPane = document.getElementById("hubPricesPane");
    const tlPane = document.getElementById("hubToolsPane");
    if (cpPane) cpPane.classList.toggle("active", hubCouponMode === "coupons");
    if (prPane) prPane.classList.toggle("active", hubCouponMode === "prices");
    if (tlPane) tlPane.classList.toggle("active", hubCouponMode === "tools");

    // Sync collapsible Price Hero & Filter Panel
    const prHeroCol = isCollapsed("sec::prHero", false);
    const prHeroCard = document.getElementById("hubPrHeroCard");
    if (prHeroCard) prHeroCard.classList.toggle("is-collapsed", prHeroCol);
    if (hubPrHeroToggleBtn) hubPrHeroToggleBtn.textContent = prHeroCol ? "▸ 展開" : "▾ 收合";

    // Sync basis buttons & rate label
    document.querySelectorAll("[data-pr-basis]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.prBasis === priceBasisMode);
    });
    const rateBtn = document.getElementById("prRateBtn");
    if (rateBtn) rateBtn.textContent = `💱 匯率 ${priceFxRate}`;

    // Populate trip name datalist & default date
    const tripDl = document.getElementById("prTripDatalist");
    if (tripDl) {
      tripDl.innerHTML = (DB.store.trips || []).map(t => `<option value="${escapeHtml(t.title)}"></option>`).join("");
    }
    const prDateEl = document.getElementById("prDate");
    if (prDateEl && !prDateEl.value) prDateEl.value = getJstParts().iso;

    const totalEntries = all.reduce((s, p) => s + parsePriceItem(p).entries.length, 0);
    const mustBuyCnt = all.filter(p => (p.visit_status || "") === "🛒 必買比價" || (p.visit_status || "") === "🎁 幫買代購").length;
    document.getElementById("hubPrTotalBadge").textContent = `${all.length} 項商品`;
    document.getElementById("hubPrHeroSub").textContent = all.length
      ? `累計 ${totalEntries} 筆各店報價｜🛒 待買／代購 ${mustBuyCnt} 項｜目前依「${priceBasisMode === "taxincl" ? "含稅實付價" : "免稅入手價"}」排序比價`
      : "記錄各店未稅／含稅價與優惠券折扣，下次逛藥妝馬上判斷划不划算！";

    // Filter bars: Category, Status, Store
    const catBar = document.getElementById("hubPrCatBar");
    catBar.innerHTML = ["全部", ...PRICE_CATS].map(c => `<button type="button" class="filter-pill ${hubPrCat === c ? "active" : ""}" data-hprc="${escapeHtml(c)}">${c === "全部" ? "全部分類" : escapeHtml(c)}</button>`).join("");
    catBar.querySelectorAll("[data-hprc]").forEach(b => b.addEventListener("click", () => { hubPrCat = b.dataset.hprc; renderHubPrices(); }));

    const stBar = document.getElementById("hubPrStatusBar");
    stBar.innerHTML = ["全部", ...PRICE_STATUSES].map(s => `<button type="button" class="filter-pill ${hubPrStatus === s ? "active" : ""}" data-hprs="${escapeHtml(s)}">${s === "全部" ? "全部狀態" : escapeHtml(s)}</button>`).join("");
    stBar.querySelectorAll("[data-hprs]").forEach(b => b.addEventListener("click", () => { hubPrStatus = b.dataset.hprs; renderHubPrices(); }));

    const allStores = Array.from(new Set(all.flatMap(p => parsePriceItem(p).entries.map(e => (e.store || "").trim()).filter(Boolean))));
    const storeWrap = document.getElementById("hubPrStoreWrap");
    if (allStores.length) {
      if (!allStores.includes(hubPrStore)) hubPrStore = "全部";
      storeWrap.style.display = "block";
      const storeBar = document.getElementById("hubPrStoreBar");
      storeBar.innerHTML = ["全部", ...allStores].map(st => `<button type="button" class="filter-pill ${hubPrStore === st ? "active" : ""}" data-hprst="${escapeHtml(st)}">${st === "全部" ? "全部店家" : escapeHtml(st)}</button>`).join("");
      storeBar.querySelectorAll("[data-hprst]").forEach(b => b.addEventListener("click", () => { hubPrStore = b.dataset.hprst; renderHubPrices(); }));
    } else {
      hubPrStore = "全部";
      storeWrap.style.display = "none";
    }

    const prSortEl = document.getElementById("hubPrSort");
    if (prSortEl && prSortEl.value !== hubPrSort) prSortEl.value = hubPrSort;

    // Collapsible filter panel & active-filter badge/summary
    const prFiltersCol = isCollapsed("sec::prFilters", true);
    const prFiltersBody = document.getElementById("hubPrFiltersBody");
    if (prFiltersBody) prFiltersBody.classList.toggle("is-collapsed", prFiltersCol);
    const activePrTags = [];
    if (hubPrCat !== "全部") activePrTags.push(hubPrCat);
    if (hubPrStatus !== "全部") activePrTags.push(hubPrStatus);
    if (hubPrStore !== "全部") activePrTags.push(`🏪 ${hubPrStore}`);
    const prSortLabels = { lowest: "最低價優先", spread: "價差最大", rating: "評分最高", name: "依名稱" };
    if (hubPrSort && hubPrSort !== "recent" && prSortLabels[hubPrSort]) activePrTags.push(prSortLabels[hubPrSort]);
    if (hubPrFilterToggleBtn) {
      hubPrFilterToggleBtn.textContent = `🎛️ 篩選${activePrTags.length ? `(${activePrTags.length})` : ""} ${prFiltersCol ? "▾" : "▴"}`;
      hubPrFilterToggleBtn.classList.toggle("has-active-filter", activePrTags.length > 0);
    }
    const prActiveStrip = document.getElementById("hubPrActiveFilters");
    if (prActiveStrip) {
      if (prFiltersCol && activePrTags.length) {
        prActiveStrip.style.display = "flex";
        prActiveStrip.innerHTML = `<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">篩選中：${escapeHtml(activePrTags.join(" · "))}</span><button type="button" id="hubPrClearFiltersBtn" class="jr-edit-toggle" style="padding:2px 7px;font-size:11px;flex-shrink:0;">✕ 清除</button>`;
        const clrBtn = document.getElementById("hubPrClearFiltersBtn");
        if (clrBtn) clrBtn.addEventListener("click", () => {
          hubPrCat = "全部";
          hubPrStatus = "全部";
          hubPrStore = "全部";
          hubPrSort = "recent";
          pref.hubPrSort = "recent";
          savePref();
          renderHubPrices();
        });
      } else {
        prActiveStrip.style.display = "none";
      }
    }

    let filtered = all.filter(p => {
      const meta = parsePriceItem(p);
      if (hubPrCat !== "全部" && (p.meal || "💊 醫藥保健") !== hubPrCat) return false;
      if (hubPrStatus !== "全部" && (p.visit_status || "🛒 必買比價") !== hubPrStatus) return false;
      if (hubPrStore !== "全部" && !meta.entries.some(e => (e.store || "").trim() === hubPrStore)) return false;
      if (hubPrQuery) {
        const storesText = meta.entries.map(e => `${e.store || ""} ${e.branch || ""} ${e.tripName || ""} ${e.note || ""}`).join(" ");
        const hay = `${p.name} ${p.visit_time || ""} ${p.meal || ""} ${meta.jpName} ${meta.memo} ${storesText}`.toLowerCase();
        if (!hay.includes(hubPrQuery)) return false;
      }
      return true;
    });

    const statsById = new Map();
    filtered.forEach(p => statsById.set(p.id, getPriceItemStats(p, priceBasisMode, priceFxRate)));
    filtered.sort((a, b) => {
      const sa = statsById.get(a.id);
      const sb = statsById.get(b.id);
      if (hubPrSort === "lowest") {
        const pa = sa.best ? sa.best._effTwd : Number.MAX_SAFE_INTEGER;
        const pb = sb.best ? sb.best._effTwd : Number.MAX_SAFE_INTEGER;
        return pa - pb;
      }
      if (hubPrSort === "spread") {
        return (sb.spreadTwd - sa.spreadTwd) || (sb.entries.length - sa.entries.length);
      }
      if (hubPrSort === "rating") {
        return ((Number(b.rating) || 0) - (Number(a.rating) || 0)) || String(b.day_date || "").localeCompare(String(a.day_date || ""));
      }
      if (hubPrSort === "name") {
        return String(a.name || "").localeCompare(String(b.name || ""), "zh-Hant");
      }
      const da = (sa.latest && sa.latest.date) || a.day_date || "";
      const db = (sb.latest && sb.latest.date) || b.day_date || "";
      return db.localeCompare(da) || String(a.name || "").localeCompare(String(b.name || ""), "zh-Hant");
    });

    syncToggleAllBtn("hubPrToggleAllBtn", filtered.map(p => `pr::${p.id}`), true, renderHubPrices);

    const box = document.getElementById("hubPricesList");
    if (!filtered.length) {
      box.innerHTML = `<div class="card small-muted" style="text-align:center;padding:24px;">
        <div style="font-size:28px;margin-bottom:6px;">💊</div>
        尚無符合條件的比價商品！<br/>點上方「➕ 合利他命 EX／EVE 止痛藥」或展開「➕ 新增比價商品」開始記錄你的藥妝底價吧！
      </div>`;
      return;
    }

    box.innerHTML = filtered.map(p => renderPriceCardHtml(p, editingPriceId === p.id)).join("");

    // Event bindings inside price cards
    box.querySelectorAll("[data-stop-toggle]").forEach(el => el.addEventListener("click", e => e.stopPropagation()));
    box.querySelectorAll("[data-zoom-img]").forEach(el => el.addEventListener("click", (e) => {
      e.stopPropagation();
      openLightbox(el.dataset.zoomImg, el.dataset.zoomCap || "");
    }));
    box.querySelectorAll("[data-pr-toggle]").forEach(head => {
      head.addEventListener("click", () => {
        const pid = head.dataset.prToggle;
        if (editingPriceEntryKey && editingPriceEntryKey.startsWith(pid + "::")) editingPriceEntryKey = null;
        if (addingEntryForPriceId === pid) addingEntryForPriceId = null;
        toggleCollapsed(`pr::${pid}`, true);
        renderHubPrices();
      });
    });
    box.querySelectorAll("[data-pr-shelf-toggle]").forEach(btn => {
      btn.addEventListener("click", () => {
        const pid = btn.dataset.prShelfToggle;
        const wasCollapsed = isCollapsed(`prshelf::${pid}`, true);
        toggleCollapsed(`prshelf::${pid}`, true);
        renderHubPrices();
        if (wasCollapsed) {
          const inp = document.querySelector(`[data-shelf-in="${pid}"]`);
          if (inp) inp.focus();
        }
      });
    });

    // Live Shelf Quick-Comparator inside each card
    const runShelfCalc = (pid) => {
      const item = all.find(x => x.id === pid);
      if (!item) return;
      const st = getPriceItemStats(item, priceBasisMode, priceFxRate);
      const best = st.best;
      const vBox = document.getElementById(`shelfVerdict_${pid}`);
      const pIn = box.querySelector(`[data-shelf-in="${pid}"]`);
      const tIn = box.querySelector(`[data-shelf-tax="${pid}"]`);
      const dIn = box.querySelector(`[data-shelf-disc="${pid}"]`);
      if (!vBox || !pIn || !best) return;
      const rawVal = parseFloat(pIn.value);
      if (!rawVal || rawVal <= 0) {
        vBox.style.display = "none";
        return;
      }
      const taxType = tIn ? tIn.value : "tax_excl";
      const discPct = dIn ? (parseFloat(dIn.value) || 0) : 0;
      const curCalc = calcEntryPrices({ price: rawVal, currency: best.currency, taxType, discountPct: discPct }, priceFxRate);
      const curEff = curCalc.effective(priceBasisMode);
      const curTwd = curCalc.effectiveTwd(priceBasisMode);
      const diff = curEff - best._eff;
      const pct = best._eff > 0 ? ((diff / best._eff) * 100) : 0;
      let cls = "is-fair";
      let msg = "";
      if (diff < 0) {
        cls = "is-cheaper";
        msg = `🎉 破盤新低！實付 <b>${curCalc.symbol}${fmtNum(curEff)}</b> (NT$${fmtNum(curTwd)})，比歷史最低便宜 <b>${curCalc.symbol}${fmtNum(-diff)} (${Math.abs(pct).toFixed(1)}%)</b>！`;
      } else if (diff === 0) {
        cls = "is-cheaper";
        msg = `✨ 平歷史最低價！實付 <b>${curCalc.symbol}${fmtNum(curEff)}</b> (NT$${fmtNum(curTwd)})，直接可買！`;
      } else if (pct <= 5) {
        cls = "is-fair";
        msg = `👍 接近低價！實付 <b>${curCalc.symbol}${fmtNum(curEff)}</b> (NT$${fmtNum(curTwd)})，僅比最低貴 ${curCalc.symbol}${fmtNum(diff)} (+${pct.toFixed(1)}%)`;
      } else {
        cls = "is-pricey";
        msg = `⚠️ 偏貴喔！實付 <b>${curCalc.symbol}${fmtNum(curEff)}</b> (NT$${fmtNum(curTwd)})，比歷史最低 (${best.store}) 貴 <b>${curCalc.symbol}${fmtNum(diff)} (+${pct.toFixed(1)}%)</b>`;
      }
      const canEditItem = DB.getHubItemPermission(item).canEdit;
      vBox.className = `shelf-verdict ${cls}`;
      vBox.style.display = "flex";
      vBox.innerHTML = `<div style="flex:1;min-width:0;">${msg}</div>${canEditItem ? `<button type="button" class="jr-edit-toggle" style="flex-shrink:0;background:#fff;color:#111827;" data-shelf-save="${pid}">💾 記下</button>` : ""}`;
      const saveQuickBtn = vBox.querySelector("[data-shelf-save]");
      if (saveQuickBtn) {
        saveQuickBtn.addEventListener("click", () => {
          editingPriceEntryKey = null;
          addingEntryForPriceId = pid;
          if (isCollapsed(`pr::${pid}`, true)) toggleCollapsed(`pr::${pid}`, true);
          renderHubPrices();
          const aeP = document.getElementById(`aePrice_${pid}`);
          const aeT = document.getElementById(`aeTax_${pid}`);
          const aeD = document.getElementById(`aeDisc_${pid}`);
          const aeS = document.getElementById(`aeStore_${pid}`);
          if (aeP) aeP.value = rawVal;
          if (aeT) aeT.value = taxType;
          if (aeD) aeD.value = discPct;
          if (aeP) aeP.dispatchEvent(new Event("input"));
          if (aeS) aeS.focus();
          showToast("已帶入架上價格，填寫店家後按「💾 存入這筆報價」");
        });
      }
    };
    box.querySelectorAll("[data-shelf-in]").forEach(el => el.addEventListener("input", () => runShelfCalc(el.dataset.shelfIn)));
    box.querySelectorAll("[data-shelf-tax]").forEach(el => el.addEventListener("change", () => runShelfCalc(el.dataset.shelfTax)));
    box.querySelectorAll("[data-shelf-disc]").forEach(el => el.addEventListener("input", () => runShelfCalc(el.dataset.shelfDisc)));

    // Live calculation preview for inline Add Entry form
    if (addingEntryForPriceId) {
      const apid = addingEntryForPriceId;
      const addItem = all.find(x => x.id === apid);
      const addMeta = addItem ? parsePriceItem(addItem) : null;
      const updateAePreview = () => {
        const pv = document.getElementById(`aePreview_${apid}`);
        const pEl = document.getElementById(`aePrice_${apid}`);
        const cEl = document.getElementById(`aeCur_${apid}`);
        const tEl = document.getElementById(`aeTax_${apid}`);
        const dEl = document.getElementById(`aeDisc_${apid}`);
        if (!pv || !pEl) return;
        const html = buildInlineEntryPreviewHtml(parseFloat(pEl.value), cEl ? cEl.value : "JPY", tEl ? tEl.value : "tax_excl", parseFloat(dEl ? dEl.value : 0) || 0, addMeta);
        pv.style.display = html ? "block" : "none";
        if (html) pv.innerHTML = html;
      };
      [`aePrice_${apid}`, `aeDisc_${apid}`].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener("input", updateAePreview); });
      [`aeCur_${apid}`, `aeTax_${apid}`].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener("change", updateAePreview); });
      box.querySelectorAll("[data-ae-pr-disc]").forEach(b => b.addEventListener("click", () => {
        const dEl = document.getElementById(`aeDisc_${b.dataset.aePid}`);
        if (dEl) { dEl.value = b.dataset.aePrDisc; updateAePreview(); }
      }));
      updateAePreview();
    }

    // Live calculation preview for inline Edit Entry form
    if (editingPriceEntryKey) {
      const [epid] = editingPriceEntryKey.split("::");
      const editItem = all.find(x => x.id === epid);
      const editMeta = editItem ? parsePriceItem(editItem) : null;
      const updateEePreview = () => {
        const pv = document.getElementById("eePrPreview");
        const pEl = document.getElementById("eePrPrice");
        const cEl = document.getElementById("eePrCur");
        const tEl = document.getElementById("eePrTax");
        const dEl = document.getElementById("eePrDisc");
        if (!pv || !pEl) return;
        const html = buildInlineEntryPreviewHtml(parseFloat(pEl.value), cEl ? cEl.value : "JPY", tEl ? tEl.value : "tax_excl", parseFloat(dEl ? dEl.value : 0) || 0, editMeta);
        pv.style.display = html ? "block" : "none";
        if (html) pv.innerHTML = html;
      };
      ["eePrPrice", "eePrDisc"].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener("input", updateEePreview); });
      ["eePrCur", "eePrTax"].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener("change", updateEePreview); });
      box.querySelectorAll("[data-ee-pr-disc]").forEach(b => b.addEventListener("click", () => {
        const dEl = document.getElementById("eePrDisc");
        if (dEl) { dEl.value = b.dataset.eePrDisc; updateEePreview(); }
      }));
      updateEePreview();
    }

    // Open/Cancel/Save Inline New Price Sighting
    box.querySelectorAll("[data-pr-open-entry]").forEach(btn => {
      btn.addEventListener("click", () => {
        const pid = btn.dataset.prOpenEntry;
        editingPriceEntryKey = null;
        addingEntryForPriceId = (addingEntryForPriceId === pid) ? null : pid;
        renderHubPrices();
        if (addingEntryForPriceId) {
          const inp = document.getElementById(`aePrice_${pid}`);
          if (inp) inp.focus();
        }
      });
    });
    box.querySelectorAll("[data-pr-cancel-entry]").forEach(btn => {
      btn.addEventListener("click", () => { addingEntryForPriceId = null; renderHubPrices(); });
    });
    box.querySelectorAll("[data-pr-save-entry]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const pid = btn.dataset.prSaveEntry;
        const item = all.find(x => x.id === pid);
        if (!item) return;
        const price = parseFloat(document.getElementById(`aePrice_${pid}`).value);
        const store = document.getElementById(`aeStore_${pid}`).value.trim();
        if (!price || price <= 0) { showToast("請輸入正確的標價金額"); return; }
        if (!store) { showToast("請輸入店家名稱（例：松本清、大國藥妝）"); return; }
        const entry = {
          id: "pe_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          price,
          currency: document.getElementById(`aeCur_${pid}`).value || "JPY",
          taxType: document.getElementById(`aeTax_${pid}`).value || "tax_excl",
          discountPct: parseFloat(document.getElementById(`aeDisc_${pid}`).value) || 0,
          store,
          branch: document.getElementById(`aeBranch_${pid}`).value.trim(),
          date: document.getElementById(`aeDate_${pid}`).value || getJstParts().iso,
          tripName: document.getElementById(`aeTrip_${pid}`).value.trim(),
          bought: !!document.getElementById(`aeBought_${pid}`).checked,
          note: document.getElementById(`aeNote_${pid}`).value.trim()
        };
        const meta = parsePriceItem(item);
        meta.entries.push(entry);
        const latestDate = meta.entries.map(x => x.date || "").sort().pop() || entry.date;
        const nextStatus = entry.bought ? "✅ 已購入" : item.visit_status;
        try {
          await DB.upsertPlace(Object.assign({}, item, {
            day_date: latestDate,
            visit_status: nextStatus,
            note: encodePriceNote(meta)
          }));
          addingEntryForPriceId = null;
          renderHubPrices();
          showToast(`已新增 ${store} 報價紀錄 ✓`);
        } catch (err) { showToast("儲存失敗：" + err.message); }
      });
    });

    // Edit / Save / Cancel Single Historical Price Entry
    box.querySelectorAll("[data-pr-edit-entry]").forEach(btn => {
      btn.addEventListener("click", () => {
        addingEntryForPriceId = null;
        editingPriceId = null;
        editingPriceEntryKey = btn.dataset.prEditEntry;
        renderHubPrices();
        const inp = document.getElementById("eePrPrice");
        if (inp) inp.focus();
      });
    });
    box.querySelectorAll("[data-pr-cancel-edit-entry]").forEach(btn => {
      btn.addEventListener("click", () => {
        editingPriceEntryKey = null;
        renderHubPrices();
      });
    });
    box.querySelectorAll("[data-pr-save-edit-entry]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const [pid, eid] = String(btn.dataset.prSaveEditEntry).split("::");
        const item = all.find(x => x.id === pid);
        if (!item) return;
        const price = parseFloat(document.getElementById("eePrPrice").value);
        const store = document.getElementById("eePrStore").value.trim();
        if (!price || price <= 0) { showToast("請輸入正確的標價金額"); return; }
        if (!store) { showToast("請輸入店家名稱（例：松本清、大國藥妝）"); return; }
        const meta = parsePriceItem(item);
        const idx = meta.entries.findIndex(x => x.id === eid);
        if (idx < 0) return;
        const prevEntry = meta.entries[idx];
        const updatedEntry = {
          id: eid,
          price,
          currency: document.getElementById("eePrCur").value || "JPY",
          taxType: document.getElementById("eePrTax").value || "tax_excl",
          discountPct: parseFloat(document.getElementById("eePrDisc").value) || 0,
          store,
          branch: document.getElementById("eePrBranch").value.trim(),
          date: document.getElementById("eePrDate").value || prevEntry.date || getJstParts().iso,
          tripName: document.getElementById("eePrTrip").value.trim(),
          bought: !!document.getElementById("eePrBought").checked,
          note: document.getElementById("eePrNote").value.trim()
        };
        meta.entries[idx] = updatedEntry;
        const latestDate = meta.entries.map(x => x.date || "").sort().pop() || updatedEntry.date;
        const nextStatus = (updatedEntry.bought && !prevEntry.bought) ? "✅ 已購入" : item.visit_status;
        try {
          await DB.upsertPlace(Object.assign({}, item, {
            day_date: latestDate,
            visit_status: nextStatus,
            note: encodePriceNote(meta)
          }));
          editingPriceEntryKey = null;
          renderHubPrices();
          showToast(`已更新 ${store} 報價紀錄 ✓`);
        } catch (err) { showToast("儲存失敗：" + err.message); }
      });
    });

    // Delete Single Entry
    box.querySelectorAll("[data-pr-del-entry]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const [pid, eid] = String(btn.dataset.prDelEntry).split("::");
        const item = all.find(x => x.id === pid);
        if (!item || !confirm("確定刪除這筆報價紀錄？")) return;
        const meta = parsePriceItem(item);
        meta.entries = meta.entries.filter(x => x.id !== eid);
        if (editingPriceEntryKey === `${pid}::${eid}`) editingPriceEntryKey = null;
        const latestDate = meta.entries.map(x => x.date || "").sort().pop() || item.day_date;
        try {
          await DB.upsertPlace(Object.assign({}, item, { day_date: latestDate || null, note: encodePriceNote(meta) }));
          renderHubPrices();
          showToast("已刪除該筆報價");
        } catch (err) { showToast("刪除失敗：" + err.message); }
      });
    });

    // Quick Status Change
    box.querySelectorAll("[data-pr-status]").forEach(sel => {
      sel.addEventListener("change", async () => {
        const item = all.find(x => x.id === sel.dataset.prStatus);
        if (!item) return;
        try {
          await DB.upsertPlace(Object.assign({}, item, { visit_status: sel.value }));
          renderHubPrices();
        } catch (err) { showToast("更新失敗：" + err.message); }
      });
    });

    // Edit / Save / Delete Product
    box.querySelectorAll("[data-pr-edit]").forEach(btn => btn.addEventListener("click", () => {
      editingPriceEntryKey = null;
      addingEntryForPriceId = null;
      editingPriceId = btn.dataset.prEdit;
      renderHubPrices();
    }));
    box.querySelectorAll("[data-pr-cancel]").forEach(btn => btn.addEventListener("click", () => {
      editingPriceId = null;
      renderHubPrices();
    }));
    box.querySelectorAll("[data-pr-save]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const item = all.find(x => x.id === btn.dataset.prSave);
        const name = document.getElementById("eprName").value.trim();
        if (!item || !name) { showToast("商品名稱不能為空"); return; }
        let photoUrl = item.photo_url || "";
        const fEl = document.getElementById("eprFile");
        if (fEl && fEl.files && fEl.files[0]) {
          try { showToast("正在壓縮上傳商品照..."); photoUrl = await DB.uploadPhoto(fEl.files[0], "prices"); }
          catch (err) { showToast("照片上傳失敗：" + err.message); }
        }
        const meta = parsePriceItem(item);
        meta.jpName = document.getElementById("eprJpName").value.trim();
        meta.twPrice = parseFloat(document.getElementById("eprTwPrice").value) || 0;
        meta.qty = parseFloat(document.getElementById("eprQty").value) || 0;
        meta.unit = document.getElementById("eprUnit").value || "";
        meta.memo = document.getElementById("eprMemo").value.trim();
        try {
          await DB.upsertPlace(Object.assign({}, item, {
            name,
            visit_time: document.getElementById("eprSpec").value.trim(),
            meal: document.getElementById("eprCat").value,
            visit_status: document.getElementById("eprStatus").value,
            rating: Number(document.getElementById("eprRating").value) || 0,
            photo_url: photoUrl,
            note: encodePriceNote(meta)
          }));
          editingPriceId = null;
          renderHubPrices();
          showToast("已更新商品資料 ✓");
        } catch (err) { showToast("儲存失敗：" + err.message); }
      });
    });
    box.querySelectorAll("[data-pr-del]").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("確定刪除這項商品與它的全部歷史比價紀錄嗎？")) return;
        try {
          await DB.deletePlace(btn.dataset.prDel);
          renderHubPrices();
          renderHubTrips();
          showToast("已刪除商品");
        } catch (err) { showToast("刪除失敗：" + err.message); }
      });
    });
  }

  document.getElementById("prAddBtn").addEventListener("click", async () => {
    const name = document.getElementById("prName").value.trim();
    const spec = document.getElementById("prSpec").value.trim();
    const priceVal = parseFloat(document.getElementById("prPrice").value);
    const store = document.getElementById("prStore").value.trim();
    if (!name) { showToast("請輸入商品名稱"); return; }
    if (!priceVal || priceVal <= 0) { showToast("請輸入標價金額"); return; }
    if (!store) { showToast("請輸入店家名稱（例：松本清、大國藥妝）"); return; }

    let photoUrl = "";
    const fEl = document.getElementById("prFile");
    if (fEl && fEl.files && fEl.files[0]) {
      try { showToast("正在壓縮上傳商品照..."); photoUrl = await DB.uploadPhoto(fEl.files[0], "prices"); }
      catch (err) { showToast("照片上傳失敗：" + err.message); }
    }

    const entry = {
      id: "pe_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      price: priceVal,
      currency: document.getElementById("prCurrency").value || "JPY",
      taxType: document.getElementById("prTaxType").value || "tax_excl",
      discountPct: parseFloat(document.getElementById("prDiscount").value) || 0,
      store,
      branch: document.getElementById("prBranch").value.trim(),
      date: document.getElementById("prDate").value || getJstParts().iso,
      tripName: document.getElementById("prTripName").value.trim(),
      bought: !!document.getElementById("prBought").checked,
      note: document.getElementById("prNote").value.trim()
    };

    const jpName = document.getElementById("prJpName").value.trim();
    const twPrice = parseFloat(document.getElementById("prTwPrice").value) || 0;
    const qty = parseFloat(document.getElementById("prQty").value) || 0;
    const unit = document.getElementById("prUnit").value || "";
    const cat = document.getElementById("prCat").value || "💊 醫藥保健";
    const status = entry.bought ? "✅ 已購入" : (document.getElementById("prStatus").value || "🛒 必買比價");
    const rating = Number(document.getElementById("prRating").value) || 0;

    const prOwnerSel = document.getElementById("prOwnerSel");
    const targetOwnerId = (prOwnerSel && prOwnerSel.value) ? prOwnerSel.value : (DB.user ? DB.user.id : "local");

    // Smart merge if an editable item with the same owner, name & spec already exists!
    const existing = getAllPriceItems().find(x =>
      String(x.name || "").trim().toLowerCase() === name.toLowerCase() &&
      String(x.visit_time || "").trim().toLowerCase() === spec.toLowerCase() &&
      DB.getHubItemPermission(x).canEdit &&
      (x.owner_id === targetOwnerId || (!x.owner_id && targetOwnerId === "local"))
    );

    try {
      if (existing) {
        const meta = parsePriceItem(existing);
        meta.entries.push(entry);
        if (jpName && !meta.jpName) meta.jpName = jpName;
        if (twPrice > 0 && !meta.twPrice) meta.twPrice = twPrice;
        if (qty > 0 && !meta.qty) { meta.qty = qty; meta.unit = unit; }
        const latestDate = meta.entries.map(x => x.date || "").sort().pop() || entry.date;
        await DB.upsertPlace(Object.assign({}, existing, {
          day_date: latestDate,
          visit_status: entry.bought ? "✅ 已購入" : existing.visit_status,
          rating: rating || existing.rating || 0,
          photo_url: photoUrl || existing.photo_url || "",
          note: encodePriceNote(meta)
        }));
        if (isCollapsed(`pr::${existing.id}`, true)) toggleCollapsed(`pr::${existing.id}`, true);
        showToast(`已將 ${store} 報價併入「${name}」比價紀錄 ✓`);
      } else {
        const newId = DB.makeUuid();
        const meta = { jpName, twPrice, qty, unit, memo: "", entries: [entry] };
        await DB.upsertPlace({
          id: newId,
          owner_id: targetOwnerId,
          trip_id: null,
          day_date: entry.date,
          city: `日本 / ${entry.currency}`,
          category: PRICE_PLACE_CAT,
          meal: cat,
          name,
          visit_status: status,
          rating,
          visit_time: spec,
          url: "",
          photo_url: photoUrl,
          note: encodePriceNote(meta)
        });
        if (isCollapsed(`pr::${newId}`, true)) toggleCollapsed(`pr::${newId}`, true);
        showToast(`已新增「${name}」到比價庫 ✓`);
      }

      ["prName", "prSpec", "prJpName", "prTwPrice", "prQty", "prPrice", "prStore", "prBranch", "prNote"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      document.getElementById("prDiscount").value = "0";
      document.getElementById("prUnit").value = "";
      document.getElementById("prBought").checked = false;
      document.getElementById("prRating").value = "0";
      if (fEl) fEl.value = "";
      document.getElementById("prLiveCalcPreview").style.display = "none";
      document.getElementById("hubPrAddDetails").open = false;
      renderHubPrices();
      renderHubTrips();
    } catch (err) {
      showToast("新增失敗：" + err.message);
    }
  });

  // ========================================================================
  // HUB VIEW 3C: PRACTICAL TRAVEL UTILITIES HUB (實用庫：退稅連結 / 簽證 / VJW QR)
  // ========================================================================
  const TOOL_CATS = ["🧾 退稅服務", "🛂 入境／簽證", "📱 QR／會員碼", "🚆 交通／訂票", "🛡️ 保險／急難", "🔗 其他實用"];
  const TOOL_COUNTRIES = ["日本", "通用", "韓國", "台灣", "泰國", "歐洲", "美國", "其他"];
  const TOOL_PRESETS = {
    vjw: { country: "日本", cat: "🛂 入境／簽證", name: "Visit Japan Web（入境・海關・免稅 QR）", code: "", url: "https://services.digital.go.jp/zh-hant/visit-japan-web/", note: "出發前填寫入境審查＆海關申報；可把產生的 QR Code 截圖上傳到這裡，過關免網路秒開！", pinned: true },
    globalblue: { country: "日本", cat: "🧾 退稅服務", name: "Global Blue 退稅服務", code: "", url: "https://www.globalblue.com/", note: "日本百貨與精品常見退稅平台；可先綁定信用卡並追蹤退稅進度。", pinned: false },
    pievat: { country: "日本", cat: "🧾 退稅服務", name: "PIE VAT 日本數位退稅", code: "", url: "https://www.pievat.com/", note: "許多日本藥妝、商店街與服飾店使用的數位退稅平台（支援線上登錄護照與退款帳戶）。", pinned: false },
    jtaxfree: { country: "日本", cat: "🧾 退稅服務", name: "J-TaxFree / 日本免稅系統", code: "", url: "https://www.mlit.go.jp/kankocho/tax-free/tw/", note: "日本觀光廳官方免稅須知與各百貨免稅平台備忘（未稅滿 ¥5,000 免稅，消耗品免稅袋勿拆封）。", pinned: false },
    jrwest: { country: "日本", cat: "🚆 交通／訂票", name: "JR 西日本網路訂票（JR-WEST）", code: "", url: "https://www.westjr.co.jp/global/tc/ticket/overview/", note: "預約關西廣島 Pass、山陽新幹線指定席與查詢領票代號（現場領票須帶原刷卡實體信用卡）。", pinned: false },
    boca: { country: "通用", cat: "🛡️ 保險／急難", name: "外交部旅外國人急難救助", code: "+886-800-085-095", url: "https://www.boca.gov.tw/", note: "24 小時全球免付費旅外國人緊急服務專線（護照遺失、急難協助）；駐日代表處亦適用。", pinned: false }
  };

  function toolAccentClass(toolType) {
    if (!toolType) return "tool-other";
    if (toolType.includes("退稅")) return "tool-tax";
    if (toolType.includes("入境") || toolType.includes("簽證")) return "tool-visa";
    if (toolType.includes("QR") || toolType.includes("會員")) return "tool-qr";
    if (toolType.includes("交通")) return "tool-transit";
    if (toolType.includes("保險") || toolType.includes("急難")) return "tool-safety";
    return "tool-other";
  }

  document.getElementById("hubTlSearch").addEventListener("input", (e) => {
    hubTlQuery = e.target.value.trim().toLowerCase();
    renderHubTools();
  });

  document.querySelectorAll("[data-tl-preset]").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = TOOL_PRESETS[btn.dataset.tlPreset];
      if (!p) return;
      document.getElementById("tlCountry").value = p.country;
      document.getElementById("tlCat").value = p.cat;
      document.getElementById("tlName").value = p.name;
      document.getElementById("tlCode").value = p.code || "";
      document.getElementById("tlUrl").value = p.url || "";
      document.getElementById("tlNote").value = p.note || "";
      document.getElementById("tlPinned").checked = !!p.pinned;
      document.getElementById("hubTlAddDetails").open = true;
      document.getElementById("tlFile").focus();
      showToast(`已帶入「${p.name}」，可順便上傳 QR 截圖後按「💾 存入實用庫」`);
    });
  });

  function renderToolCardHtml(t, isEditing) {
    const meta = parseToolMeta(t);
    const perm = DB.getHubItemPermission(t);
    const ownerShort = perm.ownerLabel ? perm.ownerLabel.split("@")[0] : "";
    const accentCls = toolAccentClass(meta.toolType);

    if (isEditing) {
      return `
        <div class="tool-card ${accentCls}">
          <div style="font-size:13px;font-weight:800;color:var(--navy);margin-bottom:8px;">✏️ 編輯實用項目</div>
          <div class="form-row-2">
            <div>
              <label class="jr-field-lbl">適用國家</label>
              <select id="etlCountry" class="jr-select">
                ${TOOL_COUNTRIES.map(c => `<option value="${c}" ${meta.country === c ? "selected" : ""}>${c === "通用" ? "🌍 全球通用" : countryFlag(c)}</option>`).join("")}
              </select>
            </div>
            <div>
              <label class="jr-field-lbl">實用分類</label>
              <select id="etlCat" class="jr-select">
                ${TOOL_CATS.map(c => `<option value="${c}" ${meta.toolType === c ? "selected" : ""}>${c}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="form-row-2">
            <input id="etlName" class="jr-input" type="text" value="${escapeHtml(t.name)}" placeholder="名稱 *" />
            <input id="etlCode" class="jr-input" type="text" value="${escapeHtml(t.visit_time || "")}" placeholder="會員號／參考碼／電話" />
          </div>
          <input id="etlUrl" class="jr-input" type="url" value="${escapeHtml(t.url || "")}" placeholder="官方網站連結" style="margin-bottom:6px;" />
          <input id="etlNote" class="jr-input" type="text" value="${escapeHtml(t.note || "")}" placeholder="使用說明／注意事項" style="margin-bottom:6px;" />
          <div class="form-row-2" style="align-items:center;margin-bottom:6px;">
            <div><label class="jr-field-lbl">📷 更換 QR／PDF 檔案</label><input id="etlFile" class="jr-input" type="file" accept="image/*,application/pdf,.pdf" /></div>
            <div style="padding-top:14px;">
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;cursor:pointer;">
                <input id="etlPinned" type="checkbox" ${meta.pinned ? "checked" : ""} style="width:17px;height:17px;accent-color:var(--amber);" /> ⭐ 置頂
              </label>
            </div>
          </div>
          <div class="inline-edit-actions">
            <button type="button" class="btn-save-sm" data-tl-save="${t.id}">💾 儲存</button>
            <button type="button" class="btn-cancel-sm" data-tl-cancel>取消</button>
          </div>
        </div>
      `;
    }

    const collapsed = isCollapsed(`tl::${t.id}`, true);
    const hasFile = !!t.photo_url;
    const isPdf = meta.fileKind === "pdf";
    return `
      <div class="tool-card ${accentCls} ${collapsed ? "is-collapsed" : ""}">
        <div class="cc-head" data-tl-toggle="${t.id}">
          <div class="cc-main">
            <div class="cc-title-row">
              ${meta.pinned ? `<span class="badge badge-amber" style="font-size:10px;padding:1px 6px;">⭐ 置頂</span>` : ""}
              <span class="badge badge-navy" style="font-size:10px;padding:1px 6px;">${escapeHtml(meta.country === "通用" ? "🌍 通用" : countryFlag(meta.country))}</span>
              <span class="badge badge-teal" style="font-size:10px;padding:1px 6px;">${escapeHtml(meta.toolType)}</span>
              ${hasFile ? `<span class="badge badge-purple" style="font-size:10px;padding:1px 6px;">${isPdf ? "📄 PDF" : "📱 QR"}</span>` : ""}
              ${!perm.isMine ? `<span class="badge badge-purple" style="font-size:10px;padding:1px 6px;">🤝 ${escapeHtml(ownerShort)}${perm.canEdit ? "·共編" : "·檢視"}</span>` : ""}
            </div>
            <div class="cc-title" style="margin-top:3px;">${escapeHtml(t.name)}</div>
            ${collapsed && (t.visit_time || t.note || t.url) ? `<div class="cc-sub">${t.visit_time ? `🔑 ${escapeHtml(t.visit_time)}` : ""}${t.visit_time && t.note ? " · " : ""}${t.note ? escapeHtml(t.note) : (t.url ? escapeHtml(t.url) : "")}</div>` : ""}
          </div>
          <div class="cc-actions">
            ${hasFile ? `<button type="button" class="jr-edit-toggle" style="background:var(--teal-soft);color:var(--teal);padding:4px 8px;" data-tl-show="${t.id}" data-stop-toggle title="全螢幕出示 QR／檢視檔案">${isPdf ? "📄" : "🔍 QR"}</button>` : ""}
            ${t.url ? `<a class="map-chip link-chip" style="padding:4px 8px;font-size:11.5px;" target="_blank" rel="noopener" href="${escapeHtml(t.url)}" data-stop-toggle title="開啟網站">🔗 ↗</a>` : ""}
            <span class="cc-chevron" aria-hidden="true">▾</span>
          </div>
        </div>
        <div class="cc-body">
          <div style="display:flex;gap:10px;align-items:flex-start;">
            <div style="flex:1;min-width:0;">
              ${t.visit_time ? `<button type="button" class="coupon-code-pill" data-tl-copy="${escapeHtml(t.visit_time)}" title="點擊複製">🔑 ${escapeHtml(t.visit_time)} 📋</button>` : ""}
              ${t.note ? `<div class="small-muted" style="margin-top:5px;line-height:1.5;">📝 ${escapeHtml(t.note)}</div>` : ""}
              ${t.url ? `<div class="small-muted" style="margin-top:4px;word-break:break-all;font-size:11px;">🌐 ${escapeHtml(t.url)}</div>` : ""}
            </div>
            ${hasFile && !isPdf ? `<img class="attach-thumb" style="width:72px;height:72px;background:#fff;" src="${escapeHtml(t.photo_url)}" alt="QR Code" data-tl-show="${t.id}" />` : ""}
          </div>
          <hr class="coupon-divider" />
          <div class="exp-actions" style="margin-top:0;">
            ${t.url ? `<a class="primary-btn" style="margin-top:0;padding:8px 10px;font-size:12.5px;flex:1.1;text-align:center;text-decoration:none;" target="_blank" rel="noopener" href="${escapeHtml(t.url)}">🌐 開啟官方網站 ↗</a>` : ""}
            ${hasFile ? `<button type="button" class="${t.url ? "ghost-btn" : "primary-btn"}" style="margin-top:0;padding:8px 10px;font-size:12.5px;flex:1;" data-tl-show="${t.id}">${isPdf ? "📄 檢視 PDF 檔案" : "🔍 全螢幕出示 QR"}</button>` : ""}
          </div>
          ${perm.canEdit ? `
            <div style="display:flex;justify-content:flex-end;align-items:center;gap:5px;margin-top:8px;">
              <button type="button" class="jr-edit-toggle" data-tl-pin="${t.id}">${meta.pinned ? "取消置頂" : "⭐ 置頂"}</button>
              <button type="button" class="jr-edit-toggle" data-tl-edit="${t.id}">✏️ 編輯</button>
              <button type="button" class="del-btn" data-tl-del="${t.id}">✕ 刪除</button>
            </div>
          ` : `<div class="small-muted" style="text-align:right;margin-top:6px;">👁️ 此為 ${escapeHtml(perm.ownerLabel)} 共享的檢視權限項目</div>`}
        </div>
      </div>
    `;
  }

  const hubTlHeroToggleBtn = document.getElementById("hubTlHeroToggleBtn");
  if (hubTlHeroToggleBtn) {
    hubTlHeroToggleBtn.addEventListener("click", () => {
      toggleCollapsed("sec::tlHero", false);
      renderHubTools();
    });
  }
  const hubTlFilterToggleBtn = document.getElementById("hubTlFilterToggleBtn");
  if (hubTlFilterToggleBtn) {
    hubTlFilterToggleBtn.addEventListener("click", () => {
      toggleCollapsed("sec::tlFilters", true);
      renderHubTools();
    });
  }

  function renderHubTools() {
    const all = getAllToolsItems();
    const segTlEl = document.getElementById("hcSegTlCnt");
    if (segTlEl) segTlEl.textContent = all.length;
    syncHubShareControls();

    const tlHeroCol = isCollapsed("sec::tlHero", false);
    const tlHeroCard = document.getElementById("hubTlHeroCard");
    if (tlHeroCard) tlHeroCard.classList.toggle("is-collapsed", tlHeroCol);
    if (hubTlHeroToggleBtn) hubTlHeroToggleBtn.textContent = tlHeroCol ? "▸ 展開" : "▾ 收合";

    const qrCnt = all.filter(t => !!t.photo_url).length;
    const linkCnt = all.filter(t => !!t.url).length;
    document.getElementById("hubTlTotalBadge").textContent = `${all.length} 筆資源`;
    document.getElementById("hubTlHeroSub").textContent = all.length
      ? `已收錄 🌐 ${linkCnt} 個網站連結｜📱 ${qrCnt} 份 QR／檔案（點 🔍 即可全螢幕純白出示）`
      : "集中收藏日本各大退稅商連結、Visit Japan Web QR、簽證網站與急難聯絡，出國秒開！";

    const countriesFound = Array.from(new Set(all.map(t => parseToolMeta(t).country)));
    const countries = ["全部", ...Array.from(new Set([...countriesFound, ...TOOL_COUNTRIES.filter(c => countriesFound.includes(c))]))];
    if (!countries.includes(hubTlCountry)) hubTlCountry = "全部";
    const cBar = document.getElementById("hubTlCountryBar");
    cBar.innerHTML = countries.map(c => `<button type="button" class="filter-pill ${hubTlCountry === c ? "active" : ""}" data-htlc="${escapeHtml(c)}">${c === "全部" ? "全部國家" : c === "通用" ? "🌍 全球通用" : escapeHtml(countryFlag(c))}</button>`).join("");
    cBar.querySelectorAll("[data-htlc]").forEach(b => b.addEventListener("click", () => { hubTlCountry = b.dataset.htlc; renderHubTools(); }));

    const tlFiltersCol = isCollapsed("sec::tlFilters", true);
    const tlFiltersBody = document.getElementById("hubTlFiltersBody");
    if (tlFiltersBody) tlFiltersBody.classList.toggle("is-collapsed", tlFiltersCol);
    const activeTlTags = [];
    if (hubTlCountry !== "全部") activeTlTags.push(hubTlCountry === "通用" ? "🌍 全球通用" : countryFlag(hubTlCountry));
    if (hubTlCat !== "全部") activeTlTags.push(hubTlCat);
    if (hubTlFilterToggleBtn) {
      hubTlFilterToggleBtn.textContent = `🎛️ 篩選${activeTlTags.length ? `(${activeTlTags.length})` : ""} ${tlFiltersCol ? "▾" : "▴"}`;
      hubTlFilterToggleBtn.classList.toggle("has-active-filter", activeTlTags.length > 0);
    }
    const tlActiveStrip = document.getElementById("hubTlActiveFilters");
    if (tlActiveStrip) {
      if (tlFiltersCol && activeTlTags.length) {
        tlActiveStrip.style.display = "flex";
        tlActiveStrip.innerHTML = `<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">篩選中：${escapeHtml(activeTlTags.join(" · "))}</span><button type="button" id="hubTlClearFiltersBtn" class="jr-edit-toggle" style="padding:2px 7px;font-size:11px;flex-shrink:0;">✕ 清除</button>`;
        const clrBtn = document.getElementById("hubTlClearFiltersBtn");
        if (clrBtn) clrBtn.addEventListener("click", () => {
          hubTlCountry = "全部";
          hubTlCat = "全部";
          renderHubTools();
        });
      } else {
        tlActiveStrip.style.display = "none";
      }
    }

    const catBar = document.getElementById("hubTlCatBar");
    catBar.innerHTML = ["全部", ...TOOL_CATS].map(c => `<button type="button" class="filter-pill ${hubTlCat === c ? "active" : ""}" data-htlcat="${escapeHtml(c)}">${c === "全部" ? "全部分類" : escapeHtml(c)}</button>`).join("");
    catBar.querySelectorAll("[data-htlcat]").forEach(b => b.addEventListener("click", () => { hubTlCat = b.dataset.htlcat; renderHubTools(); }));

    const filtered = all.filter(t => {
      const m = parseToolMeta(t);
      if (hubTlCountry !== "全部" && m.country !== hubTlCountry) return false;
      if (hubTlCat !== "全部" && m.toolType !== hubTlCat) return false;
      if (hubTlQuery) {
        const hay = `${t.name} ${m.country} ${m.toolType} ${t.visit_time || ""} ${t.url || ""} ${t.note || ""}`.toLowerCase();
        if (!hay.includes(hubTlQuery)) return false;
      }
      return true;
    });

    syncToggleAllBtn("hubTlToggleAllBtn", filtered.map(t => `tl::${t.id}`), true, renderHubTools);
    const box = document.getElementById("hubToolsList");
    if (!filtered.length) {
      box.innerHTML = `<div class="card small-muted" style="text-align:center;padding:24px;">
        <div style="font-size:28px;margin-bottom:6px;">🧰</div>
        尚無實用連結或 QR Code！<br/>點上方「➕ Visit Japan Web／Global Blue／PIE VAT」一鍵收錄，出國秒開免再找網址！
      </div>`;
      return;
    }

    box.innerHTML = filtered.map(t => renderToolCardHtml(t, editingToolId === t.id)).join("");

    // Resolve any local IndexedDB thumbnails cleanly
    box.querySelectorAll("img[data-tl-show]").forEach(async img => {
      const src = img.getAttribute("src") || "";
      if (src.startsWith("idb://")) {
        const resolved = await DB.resolveFileUrl(src);
        if (resolved) img.src = resolved;
      }
    });

    box.querySelectorAll("[data-stop-toggle]").forEach(el => el.addEventListener("click", e => e.stopPropagation()));
    box.querySelectorAll("[data-tl-toggle]").forEach(head => {
      head.addEventListener("click", () => {
        toggleCollapsed(`tl::${head.dataset.tlToggle}`, true);
        renderHubTools();
      });
    });
    box.querySelectorAll("[data-tl-show]").forEach(el => el.addEventListener("click", () => {
      const item = all.find(x => x.id === el.dataset.tlShow);
      if (!item) return;
      const m = parseToolMeta(item);
      // Reuse pure-white high-contrast doc/QR viewer!
      openDocOverlay(Object.assign({}, item, {
        city: m.toolType,
        meal: encodeDocMeta(m.fileKind || "image", m.fileName),
        day_date: null
      }));
    }));
    box.querySelectorAll("[data-tl-copy]").forEach(btn => btn.addEventListener("click", () => {
      const code = btn.dataset.tlCopy;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => showToast(`已複製「${code}」✓`));
      }
    }));
    box.querySelectorAll("[data-tl-pin]").forEach(btn => btn.addEventListener("click", async () => {
      const item = all.find(x => x.id === btn.dataset.tlPin);
      if (!item) return;
      try {
        await DB.upsertPlace(Object.assign({}, item, { rating: Number(item.rating) > 0 ? 0 : 1 }));
        renderHubTools();
      } catch (err) { showToast("更新失敗：" + err.message); }
    }));
    box.querySelectorAll("[data-tl-edit]").forEach(btn => btn.addEventListener("click", () => {
      editingToolId = btn.dataset.tlEdit;
      renderHubTools();
    }));
    box.querySelectorAll("[data-tl-cancel]").forEach(btn => btn.addEventListener("click", () => {
      editingToolId = null;
      renderHubTools();
    }));
    box.querySelectorAll("[data-tl-save]").forEach(btn => btn.addEventListener("click", async () => {
      const item = all.find(x => x.id === btn.dataset.tlSave);
      const name = document.getElementById("etlName").value.trim();
      if (!item || !name) { showToast("名稱不能為空"); return; }
      let url = document.getElementById("etlUrl").value.trim();
      if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
      const prevMeta = parseToolMeta(item);
      let photoUrl = item.photo_url || "";
      let fileKind = prevMeta.fileKind;
      let fileName = prevMeta.fileName;
      const fEl = document.getElementById("etlFile");
      if (fEl && fEl.files && fEl.files[0]) {
        try {
          showToast("正在上傳 QR／檔案...");
          const res = await DB.uploadDocument(fEl.files[0], "tools");
          photoUrl = res.url;
          fileKind = res.fileKind;
          fileName = res.fileName;
        } catch (err) { showToast("上傳失敗：" + err.message); }
      }
      const country = document.getElementById("etlCountry").value || "日本";
      const toolType = document.getElementById("etlCat").value || "🔗 其他實用";
      try {
        await DB.upsertPlace(Object.assign({}, item, {
          name,
          city: `${country} / ${toolType}`,
          meal: photoUrl ? encodeDocMeta(fileKind, fileName) : "link",
          visit_time: document.getElementById("etlCode").value.trim(),
          url,
          note: document.getElementById("etlNote").value.trim(),
          photo_url: photoUrl,
          rating: document.getElementById("etlPinned").checked ? 1 : 0
        }));
        editingToolId = null;
        renderHubTools();
        showToast("已更新實用項目 ✓");
      } catch (err) { showToast("儲存失敗：" + err.message); }
    }));
    box.querySelectorAll("[data-tl-del]").forEach(btn => btn.addEventListener("click", async () => {
      if (!confirm("確定刪除這個實用項目嗎？")) return;
      try {
        await DB.deletePlace(btn.dataset.tlDel);
        renderHubTools();
        renderHubTrips();
        showToast("已刪除實用項目");
      } catch (err) { showToast("刪除失敗：" + err.message); }
    }));
  }

  document.getElementById("tlAddBtn").addEventListener("click", async () => {
    const name = document.getElementById("tlName").value.trim();
    if (!name) { showToast("請輸入項目名稱"); return; }
    let url = document.getElementById("tlUrl").value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    let photoUrl = "";
    let fileKind = "link";
    let fileName = "";
    const fEl = document.getElementById("tlFile");
    if (fEl && fEl.files && fEl.files[0]) {
      try {
        showToast("正在上傳 QR／檔案...");
        const res = await DB.uploadDocument(fEl.files[0], "tools");
        photoUrl = res.url;
        fileKind = res.fileKind;
        fileName = res.fileName;
      } catch (err) { showToast("檔案上傳失敗：" + err.message); }
    }
    const country = document.getElementById("tlCountry").value || "日本";
    const toolType = document.getElementById("tlCat").value || "🔗 其他實用";
    const tlOwnerSel = document.getElementById("tlOwnerSel");
    const targetOwnerId = (tlOwnerSel && tlOwnerSel.value) ? tlOwnerSel.value : (DB.user ? DB.user.id : "local");
    const newId = DB.makeUuid();
    try {
      await DB.upsertPlace({
        id: newId,
        owner_id: targetOwnerId,
        trip_id: null,
        day_date: null,
        city: `${country} / ${toolType}`,
        category: TOOLS_PLACE_CAT,
        meal: photoUrl ? encodeDocMeta(fileKind, fileName) : "link",
        name,
        visit_status: "可用",
        rating: document.getElementById("tlPinned").checked ? 1 : 0,
        visit_time: document.getElementById("tlCode").value.trim(),
        url,
        photo_url: photoUrl,
        note: document.getElementById("tlNote").value.trim()
      });
      ["tlName", "tlCode", "tlUrl", "tlNote"].forEach(id => { document.getElementById(id).value = ""; });
      document.getElementById("tlPinned").checked = false;
      if (fEl) fEl.value = "";
      document.getElementById("hubTlAddDetails").open = false;
      renderHubTools();
      renderHubTrips();
      showToast(`已收入「${name}」到實用庫 ✓`);
    } catch (err) { showToast("新增失敗：" + err.message); }
  });

  // ========================================================================
  // HUB GOODIES MULTI-USER SHARING PERMISSIONS MODAL (👥 好康庫即時共享權限)
  // ========================================================================
  const HUB_SHARE_SQL_SNIPPET = `-- 好康庫（優惠券＋比價庫＋實用庫）多人即時共享權限升級 SQL (v18)
create table if not exists public.travel_hub_shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_email text not null default '',
  shared_email text not null,
  role text not null default 'editor' check (role in ('editor', 'viewer')),
  scope text not null default 'all' check (scope in ('all', 'prices', 'coupons', 'tools')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.travel_hub_shares drop constraint if exists travel_hub_shares_scope_check;
alter table public.travel_hub_shares add constraint travel_hub_shares_scope_check check (scope in ('all', 'prices', 'coupons', 'tools'));
create unique index if not exists idx_travel_hub_shares_owner_email_uniq on public.travel_hub_shares (owner_id, lower(shared_email));
create index if not exists idx_travel_hub_shares_shared_email on public.travel_hub_shares (lower(shared_email));
alter table public.travel_hub_shares enable row level security;

create or replace function public.current_user_email() returns text language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function public.can_access_hub_place(p_owner_id uuid, p_category text, p_need_write boolean default false)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.travel_hub_shares s
    where s.owner_id = p_owner_id
      and lower(s.shared_email) = public.current_user_email()
      and (not p_need_write or s.role = 'editor')
      and (s.scope = 'all' or (s.scope = 'prices' and p_category = '比價庫') or (s.scope = 'coupons' and p_category = '優惠券') or (s.scope = 'tools' and p_category = '實用庫'))
  );
$$;

drop policy if exists "hub_shares_owner_all" on public.travel_hub_shares;
create policy "hub_shares_owner_all" on public.travel_hub_shares for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "hub_shares_invitee_select" on public.travel_hub_shares;
create policy "hub_shares_invitee_select" on public.travel_hub_shares for select to authenticated using (lower(shared_email) = public.current_user_email());

drop policy if exists "places_hub_shared_select" on public.places;
create policy "places_hub_shared_select" on public.places for select to authenticated using (trip_id is null and category in ('優惠券', '比價庫', '實用庫') and public.can_access_hub_place(owner_id, category, false));

drop policy if exists "places_hub_shared_insert" on public.places;
create policy "places_hub_shared_insert" on public.places for insert to authenticated with check (trip_id is null and category in ('優惠券', '比價庫', '實用庫') and public.can_access_hub_place(owner_id, category, true));

drop policy if exists "places_hub_shared_update" on public.places;
create policy "places_hub_shared_update" on public.places for update to authenticated using (trip_id is null and category in ('優惠券', '比價庫', '實用庫') and public.can_access_hub_place(owner_id, category, true)) with check (trip_id is null and category in ('優惠券', '比價庫', '實用庫') and public.can_access_hub_place(owner_id, category, true));

drop policy if exists "places_hub_shared_delete" on public.places;
create policy "places_hub_shared_delete" on public.places for delete to authenticated using (trip_id is null and category in ('優惠券', '比價庫', '實用庫') and public.can_access_hub_place(owner_id, category, true));

do $$ begin alter publication supabase_realtime add table public.travel_hub_shares; exception when duplicate_object then null; end $$;`;

  const SHARE_SCOPE_LABELS = {
    all: "🌟 全部",
    prices: "💰 比價庫",
    coupons: "🏷️ 優惠券",
    tools: "🧰 實用庫"
  };

  function syncHubShareControls() {
    const outCnt = DB.getOutgoingHubShares().length;
    const inShares = DB.getIncomingHubShares();
    const total = outCnt + inShares.length;
    document.querySelectorAll("[data-open-hub-share]").forEach(btn => {
      btn.textContent = total > 0 ? `👥 共享 (${total})` : "👥 共享權限";
    });

    const fillOwnerSel = (wrapId, selId, scopeKey) => {
      const wrap = document.getElementById(wrapId);
      const sel = document.getElementById(selId);
      if (!wrap || !sel) return;
      const editableIncoming = inShares.filter(s => s.role === "editor" && (s.scope === "all" || s.scope === scopeKey));
      if (!DB.user || !editableIncoming.length) {
        wrap.style.display = "none";
        sel.innerHTML = "";
        return;
      }
      const prev = sel.value;
      wrap.style.display = "block";
      sel.innerHTML = `<option value="${DB.user.id}">👤 我自己的好康庫</option>`
        + editableIncoming.map(s => `<option value="${s.owner_id}">🤝 存入 ${escapeHtml(s.owner_email || "共享夥伴")} 的共享庫</option>`).join("");
      if (prev && Array.from(sel.options).some(o => o.value === prev)) sel.value = prev;
    };
    fillOwnerSel("hcpOwnerWrap", "hcpOwnerSel", "coupons");
    fillOwnerSel("prOwnerWrap", "prOwnerSel", "prices");
    fillOwnerSel("tlOwnerWrap", "tlOwnerSel", "tools");
  }

  const hubShareModal = document.getElementById("hubShareModal");

  function renderHubShareModal() {
    const statusBox = document.getElementById("hubShareStatusBox");
    const sqlGuide = document.getElementById("hubShareSqlGuide");
    const activeBox = document.getElementById("hubShareActiveBox");
    const loginPrompt = document.getElementById("hubShareLoginPrompt");

    if (!DB.isCloudActive() || !DB.user) {
      statusBox.innerHTML = `目前為 <b>本機模式</b>（尚未登入 Supabase）。登入個人雲端帳號後，即可設定親友 Email 即時共享「優惠券、比價庫、實用庫」！`;
      sqlGuide.style.display = "none";
      activeBox.style.display = "none";
      loginPrompt.style.display = "block";
      return;
    }

    loginPrompt.style.display = "none";
    if (DB.hubSharesReady === false) {
      statusBox.innerHTML = `已登入 <b>${escapeHtml(DB.user.email || "")}</b>，尚需在 Supabase 執行一次升級 SQL 以啟用多人共享權限表。`;
      sqlGuide.style.display = "block";
      activeBox.style.display = "none";
      return;
    }

    sqlGuide.style.display = "none";
    activeBox.style.display = "block";
    const outgoing = DB.getOutgoingHubShares();
    const incoming = DB.getIncomingHubShares();
    statusBox.innerHTML = `✅ 已啟用雲端即時共享（目前帳號：<b>${escapeHtml(DB.user.email || "")}</b>）。對方登入自己帳號後，就能即時同步你授權的好康庫項目！`;

    document.getElementById("hsOutCount").textContent = `${outgoing.length} 人`;
    const outBox = document.getElementById("hsOutgoingList");
    if (!outgoing.length) {
      outBox.innerHTML = `<div class="small-muted" style="padding:6px 0;">尚未授權給其他人；在上方輸入親友 Email 即可立即共享！</div>`;
    } else {
      outBox.innerHTML = outgoing.map(s => `
        <div class="hub-share-row">
          <div style="min-width:0;flex:1;">
            <div style="font-size:13px;font-weight:800;word-break:break-all;">${escapeHtml(s.shared_email)}</div>
            <div style="display:flex;gap:5px;margin-top:5px;flex-wrap:wrap;">
              <select class="jr-select" style="width:auto;padding:3px 7px;font-size:11.5px;" data-hs-role="${s.id}">
                <option value="editor" ${s.role === "editor" ? "selected" : ""}>✏️ 可共編</option>
                <option value="viewer" ${s.role === "viewer" ? "selected" : ""}>👁️ 僅檢視</option>
              </select>
              <select class="jr-select" style="width:auto;padding:3px 7px;font-size:11.5px;" data-hs-scope="${s.id}">
                <option value="all" ${s.scope === "all" ? "selected" : ""}>🌟 全部</option>
                <option value="prices" ${s.scope === "prices" ? "selected" : ""}>💰 僅比價庫</option>
                <option value="coupons" ${s.scope === "coupons" ? "selected" : ""}>🏷️ 僅優惠券</option>
                <option value="tools" ${s.scope === "tools" ? "selected" : ""}>🧰 僅實用庫</option>
              </select>
            </div>
          </div>
          <button type="button" class="del-btn" data-hs-del="${s.id}" title="移除共享權限">✕</button>
        </div>
      `).join("");

      outBox.querySelectorAll("[data-hs-role]").forEach(sel => sel.addEventListener("change", async () => {
        try {
          await DB.updateHubShare(sel.dataset.hsRole, { role: sel.value });
          renderHubShareModal();
          syncHubShareControls();
          showToast("已更新權限角色 ✓");
        } catch (err) { showToast("更新失敗：" + err.message); }
      }));
      outBox.querySelectorAll("[data-hs-scope]").forEach(sel => sel.addEventListener("change", async () => {
        try {
          await DB.updateHubShare(sel.dataset.hsScope, { scope: sel.value });
          renderHubShareModal();
          syncHubShareControls();
          showToast("已更新共享範圍 ✓");
        } catch (err) { showToast("更新失敗：" + err.message); }
      }));
      outBox.querySelectorAll("[data-hs-del]").forEach(btn => btn.addEventListener("click", async () => {
        if (!confirm("確定移除這位使用者的好康庫共享權限？")) return;
        try {
          await DB.removeHubShare(btn.dataset.hsDel);
          renderHubShareModal();
          syncHubShareControls();
          showToast("已移除共享權限");
        } catch (err) { showToast("移除失敗：" + err.message); }
      }));
    }

    const inBox = document.getElementById("hsIncomingList");
    if (!incoming.length) {
      inBox.innerHTML = `<div class="small-muted" style="padding:6px 0;">目前沒有其他人共享好康庫給你。</div>`;
    } else {
      inBox.innerHTML = incoming.map(s => `
        <div class="hub-share-row is-incoming">
          <div style="min-width:0;flex:1;">
            <div style="font-size:13px;font-weight:800;">🤝 ${escapeHtml(s.owner_email || "共享夥伴")}</div>
            <div class="small-muted" style="margin-top:2px;">
              權限：<b>${s.role === "editor" ? "✏️ 可共編" : "👁️ 僅檢視"}</b> ｜ 範圍：<b>${escapeHtml(SHARE_SCOPE_LABELS[s.scope] || "🌟 全部")}</b>
            </div>
          </div>
        </div>
      `).join("");
    }
  }

  async function openHubShareModal() {
    hubShareModal.classList.add("open");
    if (DB.isCloudActive() && DB.user) {
      document.getElementById("hubShareStatusBox").textContent = "正在載入雲端共享權限...";
      await DB.loadHubShares();
    }
    syncHubShareControls();
    renderHubShareModal();
  }

  document.querySelectorAll("[data-open-hub-share]").forEach(btn => {
    btn.addEventListener("click", openHubShareModal);
  });
  document.getElementById("closeHubShareBtn").addEventListener("click", () => hubShareModal.classList.remove("open"));
  hubShareModal.addEventListener("click", (e) => { if (e.target === hubShareModal) hubShareModal.classList.remove("open"); });
  document.getElementById("hsGoLoginBtn").addEventListener("click", () => {
    hubShareModal.classList.remove("open");
    document.getElementById("authModal").classList.add("open");
  });
  document.getElementById("copyHubShareSqlBtn").addEventListener("click", () => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(HUB_SHARE_SQL_SNIPPET).then(() => showToast("已複製升級 SQL！請貼到 Supabase SQL Editor 點 Run ✓"));
    } else {
      prompt("複製以下 SQL 貼到 Supabase SQL Editor 執行：", HUB_SHARE_SQL_SNIPPET);
    }
  });
  document.getElementById("recheckHubShareBtn").addEventListener("click", async () => {
    showToast("正在重新檢查 Supabase 權限表...");
    await DB.loadHubShares();
    syncHubShareControls();
    renderHubShareModal();
    if (DB.hubSharesReady) showToast("🎉 已偵測到共享權限表，立即開始設定共享對象！");
    else showToast("尚未偵測到 travel_hub_shares，請確認已在 Supabase SQL Editor 按 Run");
  });
  document.getElementById("hsAddBtn").addEventListener("click", async () => {
    const email = document.getElementById("hsEmailInput").value.trim();
    const role = document.getElementById("hsRoleSel").value || "editor";
    const scope = document.getElementById("hsScopeSel").value || "all";
    try {
      await DB.addOrUpdateHubShare(email, role, scope);
      document.getElementById("hsEmailInput").value = "";
      renderHubShareModal();
      syncHubShareControls();
      showToast(`已授權給 ${email} ✓`);
    } catch (err) {
      showToast("授權失敗：" + (err.message || err));
    }
  });
  document.getElementById("hsRefreshNowBtn").addEventListener("click", async () => {
    await refreshFromCloud(false);
    renderHubShareModal();
  });

  // --- Inside-Trip Coupons Sub-tab (Auto-shows matching Country + Trip Coupons!) ---
  document.getElementById("goHubCouponsBtn").addEventListener("click", () => {
    if (DB.isGuestMode()) { showToast("旅伴模式僅能檢視本趟優惠券"); return; }
    activeTripId = null;
    hubCouponMode = "coupons";
    pref.hubTab = "coupons";
    pref.hubCouponMode = "coupons";
    savePref();
    renderScreen();
    switchHubTab("coupons");
  });

  const goHubPricesBtn = document.getElementById("goHubPricesBtn");
  if (goHubPricesBtn) {
    goHubPricesBtn.addEventListener("click", () => {
      if (DB.isGuestMode()) { showToast("旅伴模式無法檢視個人全站比價庫"); return; }
      activeTripId = null;
      hubCouponMode = "prices";
      pref.hubTab = "coupons";
      pref.hubCouponMode = "prices";
      savePref();
      renderScreen();
      switchHubTab("coupons");
    });
  }

  const goHubToolsBtn = document.getElementById("goHubToolsBtn");
  if (goHubToolsBtn) {
    goHubToolsBtn.addEventListener("click", () => {
      if (DB.isGuestMode()) { showToast("旅伴模式無法檢視個人全站實用庫"); return; }
      activeTripId = null;
      hubCouponMode = "tools";
      pref.hubTab = "coupons";
      pref.hubCouponMode = "tools";
      savePref();
      renderScreen();
      switchHubTab("coupons");
    });
  }

  document.querySelectorAll("[data-quick-coupon]").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = QUICK_COUPON_PRESETS[btn.dataset.quickCoupon];
      if (!p) return;
      document.getElementById("cpName").value = p.name;
      document.getElementById("cpStoreType").value = p.type;
      document.getElementById("cpCountry").value = p.country;
      document.getElementById("cpRegion").value = p.region;
      document.getElementById("cpCode").value = p.code;
      document.getElementById("cpNote").value = p.note;
      document.getElementById("couponAddDetails").open = true;
      document.getElementById("cpFile").focus();
      showToast(`已帶入 ${p.name} 範本，可附條碼截圖後點「加入好康庫」`);
    });
  });

  function renderCoupons() {
    const trip = getActiveTrip();
    const box = document.getElementById("couponsList");
    const rBar = document.getElementById("couponRegionBar");
    const fBar = document.getElementById("couponFilterBar");
    if (!trip || !box) return;

    const tripCountry = (trip.country || "日本").trim();
    document.getElementById("tripCpScopeTitle").textContent = `🏷️ ${countryFlag(tripCountry)} 適用好康券（連動好康庫）`;
    document.getElementById("goHubCouponsBtn").style.display = DB.isGuestMode() ? "none" : "inline-flex";
    const gpBtn = document.getElementById("goHubPricesBtn");
    if (gpBtn) gpBtn.style.display = DB.isGuestMode() ? "none" : "inline-flex";
    const gtBtn = document.getElementById("goHubToolsBtn");
    if (gtBtn) gtBtn.style.display = DB.isGuestMode() ? "none" : "inline-flex";
    const cpCountryEl = document.getElementById("cpCountry");
    if (cpCountryEl && !cpCountryEl.value) cpCountryEl.value = tripCountry;

    const all = getCouponsForTrip(trip.id);
    const regions = ["全部", ...Array.from(new Set(all.map(c => parseCouponMeta(c).region)))];
    if (!regions.includes(couponRegionFilter)) couponRegionFilter = "全部";
    rBar.innerHTML = regions.map(r => `<button type="button" class="filter-pill ${couponRegionFilter === r ? "active" : ""}" data-cpr="${escapeHtml(r)}">${r === "全部" ? "全部地區" : "📍 " + escapeHtml(r)}</button>`).join("");
    rBar.querySelectorAll("[data-cpr]").forEach(b => b.addEventListener("click", () => { couponRegionFilter = b.dataset.cpr; renderCoupons(); }));

    fBar.innerHTML = ["全部", ...COUPON_TYPES].map(f => `<button type="button" class="filter-pill ${couponFilter === f ? "active" : ""}" data-cpf="${escapeHtml(f)}">${escapeHtml(f)}</button>`).join("");
    fBar.querySelectorAll("[data-cpf]").forEach(b => b.addEventListener("click", () => { couponFilter = b.dataset.cpf; renderCoupons(); }));

    const filtered = all.filter(c => {
      const m = parseCouponMeta(c);
      if (couponRegionFilter !== "全部" && m.region !== couponRegionFilter) return false;
      if (couponFilter !== "全部" && m.storeType !== couponFilter) return false;
      return true;
    });
    syncToggleAllBtn("cpToggleAllBtn", filtered.map(c => `cp::${c.id}`), true, renderCoupons);
    if (!filtered.length) {
      box.innerHTML = `<div class="card small-muted" style="text-align:center;padding:20px;">尚無此條件的優惠券，點上方快速範本或到主頁「🏷️ 好康庫」新增即可跨旅程共用！</div>`;
      return;
    }

    box.innerHTML = filtered.map(c => renderCouponCardHtml(c, editingCouponId === c.id, false)).join("");
    bindCouponEvents(box, all, false);
  }

  document.getElementById("cpAddBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    const name = document.getElementById("cpName").value.trim();
    if (!trip || !name) { showToast("請輸入店家名稱"); return; }
    let url = document.getElementById("cpUrl").value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    let photoUrl = "";
    const fEl = document.getElementById("cpFile");
    if (fEl.files && fEl.files[0]) {
      try { showToast("正在上傳條碼圖片..."); photoUrl = await DB.uploadPhoto(fEl.files[0], "coupons"); }
      catch (err) { showToast("圖片上傳失敗：" + err.message); }
    }
    const scope = document.getElementById("cpScope").value;
    const country = document.getElementById("cpCountry").value.trim() || trip.country || "日本";
    const region = document.getElementById("cpRegion").value.trim() || "全國連鎖";
    const obj = {
      id: DB.makeUuid(),
      owner_id: DB.user ? DB.user.id : "local",
      trip_id: (scope === "trip" || DB.isGuestMode()) ? trip.id : null,
      day_date: null,
      city: encodeCouponCity(country, region),
      category: "優惠券",
      meal: document.getElementById("cpStoreType").value,
      name,
      visit_status: "可用",
      rating: 0,
      visit_time: document.getElementById("cpCode").value.trim(),
      url,
      photo_url: photoUrl,
      note: document.getElementById("cpNote").value.trim()
    };
    try {
      await DB.upsertPlace(obj);
      ["cpName", "cpCode", "cpUrl", "cpNote"].forEach(id => { document.getElementById(id).value = ""; });
      fEl.value = "";
      document.getElementById("couponAddDetails").open = false;
      renderCoupons();
      showToast("已加入好康庫 ✓");
    } catch (err) { showToast("新增失敗：" + err.message); }
  });

  // JP Show Cards
  function renderJpCards() {
    const trip = getActiveTrip();
    const box = document.getElementById("jpCardsList");
    if (!trip) return;
    const cards = Array.isArray(trip.jp_cards) ? trip.jp_cards : [];
    syncToggleAllBtn("jpToggleAllBtn", cards.map(c => `jp::${trip.id}::${c.id}`), true, renderJpCards);
    box.innerHTML = cards.map(c => {
      if (editingJpCardId === c.id) {
        return `
          <div class="jp-card">
            <div class="form-row-2"><input id="ejpCat" class="jr-input" type="text" value="${escapeHtml(c.cat || "")}" /><input id="ejpTitle" class="jr-input" type="text" value="${escapeHtml(c.title || "")}" /></div>
            <textarea id="ejpText" class="jr-input" rows="3" style="margin-bottom:6px;">${escapeHtml(c.jp || "")}</textarea>
            <input id="ejpSub" class="jr-input" type="text" value="${escapeHtml(c.sub || "")}" />
            <div class="inline-edit-actions"><button type="button" class="btn-save-sm" data-jp-s="${c.id}">💾 儲存</button><button type="button" class="btn-cancel-sm" data-jp-c>取消</button></div>
          </div>
        `;
      }
      const collapsed = isCollapsed(`jp::${trip.id}::${c.id}`, true);
      return `
        <div class="jp-card ${collapsed ? "is-collapsed" : ""}">
          <div class="cc-head" data-jp-toggle="${c.id}">
            <div class="cc-main">
              <div class="cc-title-row">
                <span class="badge badge-navy" style="font-size:10.5px;padding:1px 7px;">${escapeHtml(c.cat || "🗣️ 大字卡")}</span>
              </div>
              <div class="cc-title" style="margin-top:3px;">${escapeHtml(c.title)}</div>
              ${collapsed && c.jp ? `<div class="cc-sub">${escapeHtml(c.jp.replace(/\n/g, " "))}</div>` : ""}
            </div>
            <div class="cc-actions">
              <button type="button" class="jr-edit-toggle" style="background:var(--navy-soft);color:var(--navy);padding:4px 8px;" data-jp-show="${c.id}" data-stop-toggle title="放大出示">🔍 放大</button>
              <span class="cc-chevron" aria-hidden="true">▾</span>
            </div>
          </div>
          <div class="cc-body">
            <div class="jp-card-jp">${escapeHtml(c.jp)}</div>
            ${c.sub ? `<div class="small-muted">${escapeHtml(c.sub)}</div>` : ""}
            <div style="display:flex;justify-content:flex-end;align-items:center;gap:5px;margin-top:8px;">
              <button type="button" class="jr-edit-toggle" data-jp-show="${c.id}">🔍 全螢幕出示</button>
              <button type="button" class="jr-edit-toggle" data-jp-e="${c.id}">✏️ 編輯</button>
              <button type="button" class="del-btn" data-jp-d="${c.id}">✕ 刪除</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    box.querySelectorAll("[data-stop-toggle]").forEach(el => el.addEventListener("click", e => e.stopPropagation()));
    box.querySelectorAll("[data-jp-toggle]").forEach(head => {
      head.addEventListener("click", () => {
        toggleCollapsed(`jp::${trip.id}::${head.dataset.jpToggle}`, true);
        renderJpCards();
      });
    });
    box.querySelectorAll("[data-jp-show]").forEach(b => b.addEventListener("click", () => openJpOverlay(cards.find(x => x.id === b.dataset.jpShow), trip.hotel_url)));
    box.querySelectorAll("[data-jp-e]").forEach(b => b.addEventListener("click", () => { editingJpCardId = b.dataset.jpE; renderJpCards(); }));
    box.querySelectorAll("[data-jp-c]").forEach(b => b.addEventListener("click", () => { editingJpCardId = null; renderJpCards(); }));
    box.querySelectorAll("[data-jp-s]").forEach(b => b.addEventListener("click", async () => {
      const jp = document.getElementById("ejpText").value.trim();
      if (!jp) return;
      const next = cards.map(c => c.id !== b.dataset.jpS ? c : Object.assign({}, c, { cat: document.getElementById("ejpCat").value.trim(), title: document.getElementById("ejpTitle").value.trim(), jp, sub: document.getElementById("ejpSub").value.trim() }));
      editingJpCardId = null;
      await DB.updateTrip(trip.id, { jp_cards: next });
      renderJpCards();
      showToast("已更新大字卡 ✓");
    }));
    box.querySelectorAll("[data-jp-d]").forEach(b => b.addEventListener("click", async () => {
      if (!confirm("確定刪除這張大字卡？")) return;
      await DB.updateTrip(trip.id, { jp_cards: cards.filter(c => c.id !== b.dataset.jpD) });
      renderJpCards();
    }));
  }

  document.getElementById("jpAddBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    const jp = document.getElementById("jpNewText").value.trim();
    const title = document.getElementById("jpNewTitle").value.trim();
    if (!trip || !jp || !title) { showToast("請輸入標題與外文內容"); return; }
    const next = (trip.jp_cards || []).concat([{ id: "jp_" + Date.now(), cat: document.getElementById("jpNewCat").value.trim() || "🗣️ 自訂", title, jp, sub: document.getElementById("jpNewSub").value.trim() }]);
    ["jpNewCat", "jpNewTitle", "jpNewText", "jpNewSub"].forEach(id => { document.getElementById(id).value = ""; });
    await DB.updateTrip(trip.id, { jp_cards: next });
    renderJpCards();
    showToast("已新增大字卡 ✓");
  });

  // Trip Settings (+ Per-Trip PIN & Guest One-Tap Link!)
  function fillTripSettingsForm() {
    const trip = getActiveTrip();
    if (!trip) return;
    document.getElementById("stTitle").value = trip.title || "";
    document.getElementById("stIcon").value = trip.icon || "✈️";
    document.getElementById("stStartDate").value = trip.start_date || "";
    document.getElementById("stEndDate").value = trip.end_date || "";
    document.getElementById("stCountry").value = trip.country || "";
    document.getElementById("stStatus").value = trip.status || "planned";
    document.getElementById("stCurrency").value = trip.currency || "JPY";
    document.getElementById("stRate").value = trip.exchange_rate || 0.215;
    document.getElementById("stHotelName").value = trip.hotel_name || "";
    document.getElementById("stHotelUrl").value = trip.hotel_url || "";
    document.getElementById("stCoverUrl").value = trip.cover_url || "";
    document.getElementById("stSharePin").value = trip.share_pin || "";
    document.getElementById("stSharedEmails").value = (trip.shared_emails || []).join(", ");

    // Hide destructive & PIN-changing controls in Guest Mode
    const isGuest = DB.isGuestMode();
    document.getElementById("stSharePin").disabled = isGuest;
    document.getElementById("copyGuestLinkBtn").disabled = isGuest;
    document.getElementById("deleteThisTripBtn").style.display = isGuest ? "none" : "inline-block";
  }

  document.getElementById("copyGuestLinkBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    if (!trip) return;
    const pin = document.getElementById("stSharePin").value.trim();
    if (!pin) { showToast("請先在左方輸入本趟專屬旅伴密碼（例：hiroshima1219）"); return; }
    if (!DB.isConfigured()) { showToast("請先點擊右上角「☁️」完成 Supabase 連線並登入"); return; }
    // Ensure PIN is saved to Supabase first!
    if (trip.share_pin !== pin) {
      try { await DB.updateTrip(trip.id, { share_pin: pin }); }
      catch (err) { showToast("儲存密碼失敗：" + err.message); return; }
    }
    const payload = { url: DB.cfg.url, anonKey: DB.cfg.anonKey, tripId: trip.id, pin };
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
    const link = `${window.location.origin}${window.location.pathname}#guest=${encodeURIComponent(b64)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(() => showToast("已複製本趟旅伴專屬連結！對方點開免註冊即可共編（限本趟）✓"));
    } else {
      prompt("複製以下旅伴專屬連結並私訊傳給這趟旅伴：", link);
    }
  });

  document.getElementById("saveTripSettingsBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    if (!trip) return;
    const startD = document.getElementById("stStartDate").value || trip.start_date;
    const endD = document.getElementById("stEndDate").value || trip.end_date;
    if (startD && endD && endD < startD) {
      showToast("結束日期不能早於出發日期");
      return;
    }

    let coverUrl = document.getElementById("stCoverUrl").value.trim();
    const fEl = document.getElementById("stCoverFile");
    if (fEl.files && fEl.files[0]) {
      try { showToast("正在上傳封面照..."); coverUrl = await DB.uploadPhoto(fEl.files[0], "covers"); fEl.value = ""; }
      catch (err) { showToast("封面上傳失敗：" + err.message); }
    }

    let datesMutated = false;
    const dateRangeChanged = (startD !== trip.start_date) || (endD !== trip.end_date);
    try {
      if (dateRangeChanged) {
        const existingDays = getTripDays(trip.id);
        const baseStart = trip.start_date || (existingDays[0] && existingDays[0].day_date) || "";
        const deltaDays = (baseStart && startD) ? diffIsoDays(baseStart, startD) : 0;

        if (deltaDays !== 0 && existingDays.length > 0) {
          const dirLbl = deltaDays > 0 ? `延後 ${deltaDays} 天` : `提前 ${Math.abs(deltaDays)} 天`;
          if (confirm(`旅程出發日變更了（${fmtShortDate(baseStart)} → ${fmtShortDate(startD)}，${dirLbl}）。\n是否將現有 ${existingDays.length} 天每日行程，以及已綁定的景點、交通、憑證與記帳日期一併平移？`)) {
            const dateMap = new Map();
            existingDays.forEach(day => {
              dateMap.set(day.day_date, addDaysToIso(day.day_date, deltaDays));
            });
            // Collision-safe order: reverse when shifting forward, forward when shifting backward
            const ordered = deltaDays > 0 ? existingDays.slice().reverse() : existingDays.slice();
            for (const day of ordered) {
              await DB.updateDay(day.id, { day_date: dateMap.get(day.day_date) });
            }
            await cascadeDateRename(trip.id, dateMap);
            datesMutated = true;
          }
        }

        if (startD && endD) {
          const spanLen = diffIsoDays(startD, endD) + 1;
          if (spanLen >= 1 && spanLen <= 31) {
            const curDays = getTripDays(trip.id);
            const curSet = new Set(curDays.map(d => d.day_date));
            const missingDates = [];
            for (let i = 0; i < spanLen; i++) {
              const iso = addDaysToIso(startD, i);
              if (!curSet.has(iso)) missingDates.push(iso);
            }
            if (missingDates.length > 0) {
              const preview = missingDates.slice(0, 3).map(fmtShortDate).join("、") + (missingDates.length > 3 ? "…" : "");
              if (confirm(`新日期區間（${fmtShortDate(startD)}–${fmtShortDate(endD)}）尚缺 ${missingDates.length} 天行程（${preview}）。\n是否自動建立這些日期的空白行程？`)) {
                const countryVal = document.getElementById("stCountry").value.trim() || trip.country || "";
                for (const iso of missingDates) {
                  await DB.addDay({
                    id: DB.makeUuid(),
                    trip_id: trip.id,
                    day_date: iso,
                    day_index: getTripDays(trip.id).length + 1,
                    pass_tag: "",
                    is_pass: false,
                    stay: countryVal,
                    loc_name: countryVal,
                    loc_lat: null,
                    loc_lon: null,
                    theme: "自由行程",
                    tip: "",
                    flight: null,
                    photos: [],
                    slots: { morningTransit: "", morningPlan: "點右上角「✏️ 編輯」填寫行程", lunch: "", afternoonTransit: "", afternoonPlan: "", dinner: "", eveningTransit: "", eveningPlan: "" },
                    done_slots: {},
                    custom_stops: [],
                    maps: [],
                    links: [],
                    custom_links: [],
                    note: ""
                  });
                }
                datesMutated = true;
              }
            }
          }
        }
      }

      const finalDays = getTripDays(trip.id);
      if (datesMutated && finalDays.length) {
        for (let i = 0; i < finalDays.length; i++) {
          if (finalDays[i].day_index !== i + 1) {
            await DB.updateDay(finalDays[i].id, { day_index: i + 1 });
          }
        }
      }
      const effectiveStart = (datesMutated && finalDays.length) ? finalDays[0].day_date : startD;
      const effectiveEnd = (datesMutated && finalDays.length) ? finalDays[finalDays.length - 1].day_date : endD;

      const patch = {
        title: document.getElementById("stTitle").value.trim() || trip.title,
        icon: document.getElementById("stIcon").value.trim() || "✈️",
        start_date: effectiveStart,
        end_date: effectiveEnd,
        subtitle: `${fmtShortDate(effectiveStart)}–${fmtShortDate(effectiveEnd)} ・ ${finalDays.length} 天`,
        country: document.getElementById("stCountry").value.trim(),
        status: document.getElementById("stStatus").value,
        currency: (document.getElementById("stCurrency").value.trim() || "JPY").toUpperCase(),
        exchange_rate: parseFloat(document.getElementById("stRate").value) || 0.215,
        hotel_name: document.getElementById("stHotelName").value.trim(),
        hotel_url: document.getElementById("stHotelUrl").value.trim(),
        cover_url: coverUrl
      };
      if (!DB.isGuestMode()) {
        patch.share_pin = document.getElementById("stSharePin").value.trim();
        patch.shared_emails = document.getElementById("stSharedEmails").value.split(/[,，]/).map(s => s.trim().toLowerCase()).filter(Boolean);
      }
      await DB.updateTrip(trip.id, patch);
      if (datesMutated) {
        applyAutoDaySelection(trip.id);
        renderScreen();
        refreshAllAfterDayChange(getSelectedDayDate(trip.id));
        showToast("已儲存旅程設定並同步所有行程與日期 ✓");
      } else {
        renderScreen();
        showToast("已儲存旅程設定 ✓");
      }
    } catch (err) { showToast("儲存失敗：" + err.message); }
  });

  document.getElementById("deleteThisTripBtn").addEventListener("click", async () => {
    const trip = getActiveTrip();
    if (!trip || !confirm(`確定要刪除「${trip.title}」整趟旅程嗎？`)) return;
    await DB.deleteTrip(trip.id);
    activeTripId = null;
    savePref();
    renderScreen();
    showToast("已刪除旅程");
  });

  // ---------- Online/Offline + PWA Auto Update Broadcast + SW + Boot ----------
  function showUpdateBanner(remoteVer, notes) {
    const banner = document.getElementById("updateBanner");
    if (!banner) return;
    document.getElementById("updateBannerTitle").textContent = `🚀 發現新版本 ${remoteVer}！（目前 ${APP_VERSION}）`;
    document.getElementById("updateBannerNotes").textContent = notes || "GitHub 已發佈新版旅遊手冊，點擊立即更新套用最新功能";
    banner.classList.add("show");
  }

  async function performAppUpdate() {
    try {
      showToast("正在下載並切換到最新版本...");
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
      }
    } catch (e) {}
    window.location.href = `${window.location.pathname}?reload=${Date.now()}`;
  }

  async function checkForAppUpdate(manual = false) {
    if (!navigator.onLine) {
      if (manual) showToast("目前處於離線狀態，無法檢查更新");
      return;
    }
    const now = Date.now();
    if (!manual && now - lastUpdateCheckAt < 180000) return; // throttle auto-checks to 3 min
    lastUpdateCheckAt = now;
    if (swRegRef) { try { swRegRef.update(); } catch (_) {} }
    try {
      const res = await fetch(`./version.json?_t=${now}`, { cache: "no-store" });
      if (!res.ok) {
        if (manual) showToast("暫時無法取得版本資訊，請稍後再試");
        return;
      }
      const data = await res.json();
      const remoteVer = String((data && data.version) || "").trim();
      if (remoteVer && remoteVer !== APP_VERSION) {
        if (manual || dismissedUpdateVer !== remoteVer) {
          showUpdateBanner(remoteVer, data.notes || "");
        }
        if (manual) showToast(`發現新版本 ${remoteVer}，請點上方「⚡ 立即更新」`);
      } else if (manual) {
        showToast(`目前已經是最新版本 (${APP_VERSION}) ✓`);
      }
    } catch (e) {
      if (manual) showToast("檢查更新失敗：" + (e.message || e));
    }
  }

  function updateOnlineBanner() {
    document.getElementById("offlineBanner").classList.toggle("show", !navigator.onLine);
  }
  window.addEventListener("online", () => {
    updateOnlineBanner();
    if (DB.isCloudActive()) refreshFromCloud(true);
    checkForAppUpdate(false);
  });
  window.addEventListener("offline", updateOnlineBanner);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      checkForAppUpdate(false);
      if (activeTripId) {
        const curToday = getTripTodayIso(getActiveTrip());
        if (curToday && curToday !== lastAutoDateIso) {
          applyAutoDaySelection(activeTripId);
          renderDayStrip();
          renderDayContent();
        }
      }
    }
  });
  setInterval(() => { if (document.visibilityState === "visible") checkForAppUpdate(false); }, 30 * 60 * 1000);

  document.getElementById("updateNowBtn").addEventListener("click", performAppUpdate);
  document.getElementById("updateDismissBtn").addEventListener("click", () => {
    const t = document.getElementById("updateBannerTitle").textContent || "";
    const m = t.match(/v\d+/);
    if (m) dismissedUpdateVer = m[0];
    document.getElementById("updateBanner").classList.remove("show");
  });
  document.getElementById("checkUpdateManualBtn").addEventListener("click", () => checkForAppUpdate(true));
  document.getElementById("forceAppUpdateBtn").addEventListener("click", performAppUpdate);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
        .then(reg => {
          swRegRef = reg;
          reg.addEventListener("updatefound", () => {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener("statechange", () => {
              if (nw.state === "installed" && navigator.serviceWorker.controller) {
                checkForAppUpdate(true);
              }
            });
          });
          try { reg.update(); } catch (e) {}
        })
        .catch(() => {});
    });
  }

  async function boot() {
    applyTheme();
    updateOnlineBanner();
    const hashType = DB.checkSbHash();
    DB.connect();
    await DB.initAuth(onAuthChanged);

    if (hashType === "guest") {
      try {
        await DB.loadAll();
        DB.subscribeRealtime(scheduleRealtimeReload);
        if (DB.store.trips.length) activeTripId = DB.store.trips[0].id;
        showToast("已自動進入旅伴共編模式（限本趟）✓");
      } catch (err) {
        DB.exitGuestMode();
        showToast("旅伴連結無效或密碼已變更：" + (err.message || err));
      }
    } else if (hashType === "sb") {
      showToast("已套用 Supabase 連線設定，請點右上角登入 ✓");
    } else if (DB.isCloudActive()) {
      try {
        await DB.loadAll();
        DB.subscribeRealtime(scheduleRealtimeReload);
      } catch (err) {
        if (DB.isGuestMode()) {
          DB.exitGuestMode();
          showToast("旅伴密碼已變更，已切換回本機模式");
        }
      }
    }

    if (activeTripId) applyAutoDaySelection(activeTripId);
    renderScreen();
    if (DB.cfg.googleMapsApiKey) {
      initPreferredMapEngine().then(() => { if (activeTripId && pref.tripTab === "places") renderTripMap(true); });
    }
    if (activeTripId) loadTripWeather(false);
    setTimeout(() => checkForAppUpdate(false), 2500);
  }

  boot();
})();
