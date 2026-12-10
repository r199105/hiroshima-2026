/**
 * 雙模式資料層 (db.js)
 * - 未連線／未登入／離線時：完整運作於 LocalStorage
 * - 連線並登入 Supabase 後：自動讀寫 PostgreSQL 5 張表、Storage 照片上傳與 Realtime 即時同步，並同步寫入本機快取以支援離線閱讀！
 */

(() => {
  "use strict";

  const LOCAL_DB_KEY = "travel_hub_db_v1";
  const SB_CFG_KEY = "travel_hub_sb_cfg_v1";
  const GUEST_CFG_KEY = "travel_hub_guest_v1";
  const UI_PREF_KEY = "travel_hub_ui_v1";

  function makeUuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  function normalizeSbUrl(u) {
    const raw = (u || "").trim();
    if (!raw) return "";
    try {
      const parsed = new URL(raw);
      return parsed.origin;
    } catch (e) {
      return raw.replace(/\/+$/, "");
    }
  }

  function loadSbCfg() {
    let saved = { url: "", anonKey: "" };
    try {
      const raw = localStorage.getItem(SB_CFG_KEY);
      if (raw) saved = Object.assign(saved, JSON.parse(raw));
    } catch (e) {}
    const def = window.SUPABASE_DEFAULT_CONFIG || {};
    return {
      url: normalizeSbUrl(saved.url || def.url || ""),
      anonKey: (saved.anonKey || def.anonKey || "").trim()
    };
  }

  function saveSbCfg(url, anonKey) {
    try {
      localStorage.setItem(SB_CFG_KEY, JSON.stringify({ url: normalizeSbUrl(url), anonKey: (anonKey || "").trim() }));
    } catch (e) {}
  }

  function loadGuestSession() {
    try {
      const raw = localStorage.getItem(GUEST_CFG_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }

  function saveGuestSession(g) {
    try {
      if (g) localStorage.setItem(GUEST_CFG_KEY, JSON.stringify(g));
      else localStorage.removeItem(GUEST_CFG_KEY);
    } catch (e) {}
  }

  function checkSbHash() {
    const hash = window.location.hash || "";
    if (hash.startsWith("#guest=")) {
      try {
        const b64 = decodeURIComponent(hash.slice(7));
        const parsed = JSON.parse(decodeURIComponent(escape(atob(b64))));
        if (parsed && parsed.tripId && parsed.pin) {
          if (parsed.url && parsed.anonKey) saveSbCfg(parsed.url, parsed.anonKey);
          saveGuestSession({ tripId: String(parsed.tripId).trim(), pin: String(parsed.pin).trim() });
          history.replaceState(null, "", window.location.pathname + window.location.search);
          return "guest";
        }
      } catch (e) {}
    }
    if (hash.startsWith("#sb=")) {
      try {
        const b64 = decodeURIComponent(hash.slice(4));
        const parsed = JSON.parse(decodeURIComponent(escape(atob(b64))));
        if (parsed && parsed.url && parsed.anonKey) {
          saveSbCfg(parsed.url, parsed.anonKey);
          history.replaceState(null, "", window.location.pathname + window.location.search);
          return "sb";
        }
      } catch (e) {}
    }
    return false;
  }

  function loadUiPref() {
    try {
      const raw = localStorage.getItem(UI_PREF_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return { theme: "auto", activeTripId: null, hubTab: "trips", tripTab: "itinerary", moreSubTab: "checklist" };
  }

  function saveUiPref(pref) {
    try { localStorage.setItem(UI_PREF_KEY, JSON.stringify(pref)); } catch (e) {}
  }

  function emptyStore() {
    return { trips: [], days: [], bookings: [], places: [], expenses: [] };
  }

  function loadLocalStore() {
    try {
      const raw = localStorage.getItem(LOCAL_DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return Object.assign(emptyStore(), parsed);
      }
    } catch (e) {}
    // First-time local launch: seed with 2026 Hiroshima so user sees rich content immediately!
    const seed = window.buildHiroshimaSeed(makeUuid, "local");
    const store = {
      trips: [seed.trip],
      days: seed.days,
      bookings: seed.bookings,
      places: seed.places,
      expenses: seed.expenses
    };
    saveLocalStore(store);
    return store;
  }

  function saveLocalStore(store) {
    try { localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(store)); } catch (e) {}
  }

  // Client-side image compression before uploading to Supabase Storage (saves free quota!)
  function compressImage(file, maxDim = 1280, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
          else { w = Math.round((w * maxDim) / h); h = maxDim; }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (blob) resolve({ blob, dataUrl: canvas.toDataURL("image/jpeg", quality) });
            else reject(new Error("圖片壓縮失敗"));
          },
          "image/jpeg",
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error("無法讀取圖片"));
      };
      img.src = objUrl;
    });
  }

  class TravelDB {
    constructor() {
      this.sb = null;
      this.user = null;
      this.guest = loadGuestSession(); // { tripId, pin } when accessing a single trip via PIN link
      this.cfg = loadSbCfg();
      this.store = loadLocalStore();
      this.realtimeChannel = null;
      this.onlineMode = false;
    }

    makeUuid() { return makeUuid(); }
    loadUiPref() { return loadUiPref(); }
    saveUiPref(p) { saveUiPref(p); }
    checkSbHash() {
      const res = checkSbHash();
      if (res) {
        this.cfg = loadSbCfg();
        this.guest = loadGuestSession();
      }
      return res;
    }

    isGuestMode() {
      return !!(this.guest && this.guest.tripId && this.guest.pin && !this.user);
    }

    enterGuestMode(tripId, pin) {
      this.guest = { tripId: String(tripId).trim(), pin: String(pin).trim() };
      saveGuestSession(this.guest);
      this.connect();
    }

    exitGuestMode() {
      this.unsubscribeRealtime();
      this.guest = null;
      saveGuestSession(null);
      this.connect();
    }

    isConfigured() {
      return !!(this.cfg.url && this.cfg.url.startsWith("https://") && this.cfg.anonKey);
    }

    isCloudActive() {
      return !!(this.sb && (this.user || this.isGuestMode()) && navigator.onLine);
    }

    connect(url, anonKey) {
      if (url !== undefined) {
        saveSbCfg(url, anonKey);
        this.cfg = loadSbCfg();
      }
      this.sb = null;
      if (!this.isConfigured() || !window.supabase || typeof window.supabase.createClient !== "function") {
        return false;
      }
      try {
        const opts = {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        };
        if (this.guest && this.guest.pin) {
          opts.global = { headers: { "x-trip-pin": this.guest.pin } };
        }
        this.sb = window.supabase.createClient(this.cfg.url, this.cfg.anonKey, opts);
        return true;
      } catch (e) {
        this.sb = null;
        return false;
      }
    }

    async initAuth(onAuthChange) {
      if (!this.sb) this.connect();
      if (!this.sb) return null;
      try {
        const { data } = await this.sb.auth.getSession();
        this.user = (data && data.session && data.session.user) ? data.session.user : null;
        this.sb.auth.onAuthStateChange((_evt, session) => {
          const prevId = this.user ? this.user.id : null;
          this.user = (session && session.user) ? session.user : null;
          const nextId = this.user ? this.user.id : null;
          if (onAuthChange && prevId !== nextId) onAuthChange(this.user);
        });
        return this.user;
      } catch (e) {
        this.user = null;
        return null;
      }
    }

    async signUp(email, password) {
      if (!this.sb) throw new Error("尚未設定 Supabase 連線");
      const { data, error } = await this.sb.auth.signUp({ email, password });
      if (error) throw error;
      this.user = data.user || (data.session && data.session.user) || null;
      return data;
    }

    async signIn(email, password) {
      if (!this.sb) throw new Error("尚未設定 Supabase 連線");
      const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      this.user = data.user;
      return data;
    }

    async signInWithGoogle() {
      if (!this.sb) throw new Error("尚未設定 Supabase 連線");
      const redirectTo = window.location.origin + window.location.pathname;
      const { data, error } = await this.sb.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo }
      });
      if (error) throw error;
      return data;
    }

    async signOut() {
      this.unsubscribeRealtime();
      if (this.sb) {
        try { await this.sb.auth.signOut(); } catch (e) {}
      }
      this.user = null;
    }

    async loadAll() {
      if (!this.isCloudActive()) {
        this.store = loadLocalStore();
        return this.store;
      }
      if (this.isGuestMode()) {
        const tid = this.guest.tripId;
        const [tRes, dRes, bRes, pRes, eRes] = await Promise.all([
          this.sb.from("trips").select("*").eq("id", tid),
          this.sb.from("trip_days").select("*").eq("trip_id", tid).order("day_date", { ascending: true }),
          this.sb.from("bookings").select("*").eq("trip_id", tid).order("sort_order", { ascending: true }).order("day_date", { ascending: true }),
          this.sb.from("places").select("*").eq("trip_id", tid).order("updated_at", { ascending: false }),
          this.sb.from("expenses").select("*").eq("trip_id", tid).order("created_at", { ascending: true })
        ]);
        for (const r of [tRes, dRes, bRes, pRes, eRes]) {
          if (r.error) throw r.error;
        }
        if (!tRes.data || !tRes.data.length) {
          throw new Error("旅程代碼或密碼錯誤（或建立者已變更密碼）");
        }
        this.store = {
          trips: tRes.data || [],
          days: dRes.data || [],
          bookings: bRes.data || [],
          places: pRes.data || [],
          expenses: eRes.data || []
        };
        saveLocalStore(this.store);
        return this.store;
      }
      const [tRes, dRes, bRes, pRes, eRes] = await Promise.all([
        this.sb.from("trips").select("*").order("start_date", { ascending: false }),
        this.sb.from("trip_days").select("*").order("day_date", { ascending: true }),
        this.sb.from("bookings").select("*").order("sort_order", { ascending: true }).order("day_date", { ascending: true }),
        this.sb.from("places").select("*").order("updated_at", { ascending: false }),
        this.sb.from("expenses").select("*").order("created_at", { ascending: true })
      ]);
      for (const r of [tRes, dRes, bRes, pRes, eRes]) {
        if (r.error) throw r.error;
      }
      this.store = {
        trips: tRes.data || [],
        days: dRes.data || [],
        bookings: bRes.data || [],
        places: pRes.data || [],
        expenses: eRes.data || []
      };
      saveLocalStore(this.store);
      return this.store;
    }

    subscribeRealtime(onRemoteChange) {
      this.unsubscribeRealtime();
      if (!this.isCloudActive()) return;
      const tables = ["trips", "trip_days", "bookings", "places", "expenses"];
      let ch = this.sb.channel("travel-hub-live");
      tables.forEach((tbl) => {
        ch = ch.on("postgres_changes", { event: "*", schema: "public", table: tbl }, () => {
          if (onRemoteChange) onRemoteChange(tbl);
        });
      });
      this.realtimeChannel = ch.subscribe();
    }

    unsubscribeRealtime() {
      if (this.sb && this.realtimeChannel) {
        try { this.sb.removeChannel(this.realtimeChannel); } catch (e) {}
      }
      this.realtimeChannel = null;
    }

    // ---- Trips ----
    async createTripBundle(trip, days, bookings, places, expenses) {
      const ownerId = this.user ? this.user.id : "local";
      trip.owner_id = ownerId;
      (places || []).forEach(p => { p.owner_id = ownerId; });

      this.store.trips.unshift(trip);
      if (days && days.length) this.store.days.push(...days);
      if (bookings && bookings.length) this.store.bookings.push(...bookings);
      if (places && places.length) this.store.places.push(...places);
      if (expenses && expenses.length) this.store.expenses.push(...expenses);
      saveLocalStore(this.store);

      if (this.isCloudActive()) {
        const { error: e1 } = await this.sb.from("trips").insert(trip);
        if (e1) throw e1;
        if (days && days.length) {
          const { error: e2 } = await this.sb.from("trip_days").insert(days);
          if (e2) throw e2;
        }
        if (bookings && bookings.length) {
          const { error: e3 } = await this.sb.from("bookings").insert(bookings);
          if (e3) throw e3;
        }
        if (places && places.length) {
          const { error: e4 } = await this.sb.from("places").insert(places);
          if (e4) throw e4;
        }
        if (expenses && expenses.length) {
          const { error: e5 } = await this.sb.from("expenses").insert(expenses);
          if (e5) throw e5;
        }
      }
      return trip;
    }

    async updateTrip(tripId, patch) {
      const t = this.store.trips.find(x => x.id === tripId);
      if (t) Object.assign(t, patch);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("trips").update(patch).eq("id", tripId);
        if (error) throw error;
      }
    }

    async deleteTrip(tripId) {
      this.store.trips = this.store.trips.filter(x => x.id !== tripId);
      this.store.days = this.store.days.filter(x => x.trip_id !== tripId);
      this.store.bookings = this.store.bookings.filter(x => x.trip_id !== tripId);
      this.store.expenses = this.store.expenses.filter(x => x.trip_id !== tripId);
      // Places remain in global wishlist with trip_id = null (matching ON DELETE SET NULL)
      this.store.places.forEach(p => { if (p.trip_id === tripId) p.trip_id = null; });
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("trips").delete().eq("id", tripId);
        if (error) throw error;
      }
    }

    // ---- Trip Days ----
    async updateDay(dayId, patch) {
      const d = this.store.days.find(x => x.id === dayId);
      if (d) Object.assign(d, patch);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { data, error } = await this.sb.from("trip_days").update(patch).eq("id", dayId).select("id");
        if (error) throw error;
        if ((!data || !data.length) && d) {
          const { error: upErr } = await this.sb.from("trip_days").upsert(d);
          if (upErr) throw upErr;
        }
      }
    }

    async addDay(dayObj) {
      this.store.days.push(dayObj);
      this.store.days.sort((a, b) => String(a.day_date).localeCompare(String(b.day_date)));
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("trip_days").insert(dayObj);
        if (error) throw error;
      }
    }

    async deleteDay(dayId) {
      this.store.days = this.store.days.filter(x => x.id !== dayId);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("trip_days").delete().eq("id", dayId);
        if (error) throw error;
      }
    }

    // ---- Bookings ----
    async upsertBooking(bObj) {
      const idx = this.store.bookings.findIndex(x => x.id === bObj.id);
      if (idx >= 0) this.store.bookings[idx] = bObj;
      else this.store.bookings.push(bObj);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("bookings").upsert(bObj);
        if (error) throw error;
      }
    }

    async deleteBooking(id) {
      this.store.bookings = this.store.bookings.filter(x => x.id !== id);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("bookings").delete().eq("id", id);
        if (error) throw error;
      }
    }

    // ---- Places (Cross-Trip Library) ----
    async upsertPlace(pObj) {
      if (this.isGuestMode()) {
        delete pObj.owner_id; // Trigger auto-fills trip owner_id in Postgres!
      } else if (!pObj.owner_id || pObj.owner_id === "local") {
        pObj.owner_id = this.user ? this.user.id : "local";
      }
      const idx = this.store.places.findIndex(x => x.id === pObj.id);
      if (idx >= 0) this.store.places[idx] = pObj;
      else this.store.places.unshift(pObj);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("places").upsert(pObj);
        if (error) throw error;
      }
    }

    async deletePlace(id) {
      this.store.places = this.store.places.filter(x => x.id !== id);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("places").delete().eq("id", id);
        if (error) throw error;
      }
    }

    // ---- Expenses ----
    async upsertExpense(eObj) {
      const idx = this.store.expenses.findIndex(x => x.id === eObj.id);
      if (idx >= 0) this.store.expenses[idx] = eObj;
      else this.store.expenses.push(eObj);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("expenses").upsert(eObj);
        if (error) throw error;
      }
    }

    async deleteExpense(id) {
      this.store.expenses = this.store.expenses.filter(x => x.id !== id);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("expenses").delete().eq("id", id);
        if (error) throw error;
      }
    }

    // ---- Photo Upload (Supabase Storage + Client Compression) ----
    async uploadPhoto(file, folder = "misc") {
      const { blob, dataUrl } = await compressImage(file, 1280, 0.82);
      if (!this.isCloudActive() || !this.user) {
        // Offline / Local / Guest-PIN mode fallback: store compressed data URL
        return dataUrl;
      }
      const path = `${this.user.id}/${folder}/${makeUuid()}.jpg`;
      const { error } = await this.sb.storage.from("travel-media").upload(path, blob, {
        contentType: "image/jpeg",
        upsert: true
      });
      if (error) throw error;
      const { data } = this.sb.storage.from("travel-media").getPublicUrl(path);
      return data.publicUrl;
    }

    // ---- Migrate Local Data to Supabase Cloud ----
    async uploadLocalToCloud() {
      if (!this.isCloudActive()) throw new Error("請先登入 Supabase 帳號");
      const uid = this.user.id;
      const local = loadLocalStore();

      const trips = (local.trips || []).map(t => Object.assign({}, t, { owner_id: uid }));
      const days = local.days || [];
      const bookings = local.bookings || [];
      const places = (local.places || []).map(p => Object.assign({}, p, { owner_id: uid }));
      const expenses = local.expenses || [];

      if (trips.length) {
        const { error } = await this.sb.from("trips").upsert(trips);
        if (error) throw error;
      }
      if (days.length) {
        const { error } = await this.sb.from("trip_days").upsert(days);
        if (error) throw error;
      }
      if (bookings.length) {
        const { error } = await this.sb.from("bookings").upsert(bookings);
        if (error) throw error;
      }
      if (places.length) {
        const { error } = await this.sb.from("places").upsert(places);
        if (error) throw error;
      }
      if (expenses.length) {
        const { error } = await this.sb.from("expenses").upsert(expenses);
        if (error) throw error;
      }
      return await this.loadAll();
    }

    exportFullJson() {
      return { version: 1, type: "travel-hub-supabase", exportedAt: new Date().toISOString(), store: this.store };
    }

    async importFullJson(parsed) {
      const incoming = parsed && parsed.store ? parsed.store : parsed;
      if (!incoming || !Array.isArray(incoming.trips)) throw new Error("無效的備份格式");
      this.store = Object.assign(emptyStore(), incoming);
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        await this.uploadLocalToCloud();
      }
      return this.store;
    }
  }

  window.TravelDB = new TravelDB();
})();
