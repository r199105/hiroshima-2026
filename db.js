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
  const IDB_NAME = "travel_hub_files_v1";
  const IDB_STORE = "files";
  const objectUrlCache = new Map();

  function openFileDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("瀏覽器不支援 IndexedDB")); return; }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("無法開啟本機檔案庫"));
    });
  }

  async function idbPutFile(key, record) {
    const db = await openFileDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(record, key);
      tx.oncomplete = () => resolve(key);
      tx.onerror = () => reject(tx.error || new Error("檔案儲存失敗"));
    });
  }

  async function idbGetFile(key) {
    const db = await openFileDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error("檔案讀取失敗"));
    });
  }

  async function idbDeleteFile(key) {
    if (!key) return;
    const prevUrl = objectUrlCache.get(key);
    if (prevUrl) {
      try { URL.revokeObjectURL(prevUrl); } catch (e) {}
      objectUrlCache.delete(key);
    }
    try {
      const db = await openFileDb();
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (e) {}
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("無法讀取檔案內容"));
      reader.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl).split(",");
    const mimeMatch = (parts[0] || "").match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
    const bin = atob(parts[1] || "");
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  function detectFileKind(file) {
    const mime = String((file && file.type) || "").toLowerCase();
    const name = String((file && file.name) || "").toLowerCase();
    if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name)) return "image";
    if (mime === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
    return "file";
  }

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
    let saved = { url: "", anonKey: "", googleMapsApiKey: "" };
    try {
      const raw = localStorage.getItem(SB_CFG_KEY);
      if (raw) saved = Object.assign(saved, JSON.parse(raw));
    } catch (e) {}
    const def = window.SUPABASE_DEFAULT_CONFIG || {};
    return {
      url: normalizeSbUrl(saved.url || def.url || ""),
      anonKey: (saved.anonKey || def.anonKey || "").trim(),
      googleMapsApiKey: (saved.googleMapsApiKey || def.googleMapsApiKey || "").trim()
    };
  }

  function saveSbCfg(url, anonKey, googleMapsApiKey) {
    try {
      const prev = loadSbCfg();
      const next = {
        url: url !== undefined ? normalizeSbUrl(url) : prev.url,
        anonKey: anonKey !== undefined ? (anonKey || "").trim() : prev.anonKey,
        googleMapsApiKey: googleMapsApiKey !== undefined ? (googleMapsApiKey || "").trim() : prev.googleMapsApiKey
      };
      localStorage.setItem(SB_CFG_KEY, JSON.stringify(next));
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
          if (parsed.url && parsed.anonKey) saveSbCfg(parsed.url, parsed.anonKey, parsed.googleMapsApiKey);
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
        if (parsed && (parsed.url || parsed.googleMapsApiKey)) {
          saveSbCfg(parsed.url, parsed.anonKey, parsed.googleMapsApiKey);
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
      this.hubShares = [];
      this.hubSharesReady = null; // null = unchecked/offline, true = enabled, false = SQL not run yet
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

    saveGoogleMapsKey(key) {
      saveSbCfg(undefined, undefined, key);
      this.cfg = loadSbCfg();
    }

    async saveCloudGoogleMapsKey(key) {
      const clean = (key || "").trim();
      this.saveGoogleMapsKey(clean);
      if (this.isCloudActive() && this.user) {
        try {
          const { error } = await this.sb
            .from("travel_user_settings")
            .upsert({ owner_id: this.user.id, google_maps_api_key: clean, updated_at: new Date().toISOString() });
          if (error) return { synced: false, error: error.message };
          return { synced: true };
        } catch (e) {
          return { synced: false, error: e.message || String(e) };
        }
      }
      return { synced: false };
    }

    async loadCloudAppSettings() {
      if (!this.isCloudActive() || !this.user) return "";
      try {
        const { data, error } = await this.sb
          .from("travel_user_settings")
          .select("owner_id, google_maps_api_key");
        if (error || !Array.isArray(data)) return this.cfg.googleMapsApiKey || "";
        const ownRow = data.find(r => r.owner_id === this.user.id);
        const ownKey = (ownRow && ownRow.google_maps_api_key) || "";
        const sharedRow = data.find(r => r.owner_id !== this.user.id && r.google_maps_api_key);
        const foundKey = ownKey || (sharedRow && sharedRow.google_maps_api_key) || "";
        if (foundKey && foundKey !== this.cfg.googleMapsApiKey) {
          this.saveGoogleMapsKey(foundKey);
        } else if (!foundKey && !ownRow && this.cfg.googleMapsApiKey) {
          await this.saveCloudGoogleMapsKey(this.cfg.googleMapsApiKey);
        }
        return this.cfg.googleMapsApiKey || "";
      } catch (e) {
        return this.cfg.googleMapsApiKey || "";
      }
    }

    connect(url, anonKey, googleMapsApiKey) {
      if (url !== undefined || googleMapsApiKey !== undefined) {
        saveSbCfg(url, anonKey, googleMapsApiKey);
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
      this.hubShares = [];
      this.hubSharesReady = null;
    }

    // ---- Hub Goodies (Coupons & Price Compare) Multi-User Sharing ----
    async loadHubShares() {
      if (!this.isCloudActive() || !this.user) {
        this.hubShares = [];
        this.hubSharesReady = null;
        return [];
      }
      try {
        const { data, error } = await this.sb
          .from("travel_hub_shares")
          .select("*")
          .order("created_at", { ascending: false });
        if (error) {
          const msg = String(error.message || "");
          const code = String(error.code || "");
          if (code === "42P01" || code === "PGRST205" || /travel_hub_shares|does not exist|Could not find/i.test(msg)) {
            this.hubSharesReady = false;
            this.hubShares = [];
            return [];
          }
          return this.hubShares || [];
        }
        this.hubSharesReady = true;
        this.hubShares = data || [];
        return this.hubShares;
      } catch (e) {
        return this.hubShares || [];
      }
    }

    getOutgoingHubShares() {
      if (!this.user) return [];
      return (this.hubShares || []).filter(s => s.owner_id === this.user.id);
    }

    getIncomingHubShares() {
      if (!this.user) return [];
      return (this.hubShares || []).filter(s => s.owner_id !== this.user.id);
    }

    getHubItemPermission(placeObj) {
      if (!this.user || !placeObj || !placeObj.owner_id || placeObj.owner_id === "local" || placeObj.owner_id === this.user.id) {
        return { isMine: true, canEdit: true, ownerLabel: "", role: "owner", scope: "all" };
      }
      const match = this.getIncomingHubShares().find(s => s.owner_id === placeObj.owner_id);
      if (!match) {
        return { isMine: false, canEdit: false, ownerLabel: "其他使用者", role: "viewer", scope: "all" };
      }
      const cat = placeObj.category;
      const scopeOk = match.scope === "all"
        || (match.scope === "prices" && cat === "比價庫")
        || (match.scope === "coupons" && cat === "優惠券")
        || (match.scope === "tools" && cat === "實用庫");
      return {
        isMine: false,
        canEdit: scopeOk && match.role === "editor",
        ownerLabel: match.owner_email || "共享夥伴",
        role: match.role || "viewer",
        scope: match.scope || "all"
      };
    }

    async addOrUpdateHubShare(sharedEmail, role = "editor", scope = "all") {
      if (!this.isCloudActive() || !this.user) throw new Error("請先登入 Supabase 雲端帳號");
      const cleanEmail = String(sharedEmail || "").trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new Error("請輸入正確的 Email 格式");
      }
      const myEmail = String(this.user.email || "").trim().toLowerCase();
      if (myEmail && cleanEmail === myEmail) {
        throw new Error("不需要共享給自己的帳號喔");
      }
      const existing = this.getOutgoingHubShares().find(s => String(s.shared_email || "").trim().toLowerCase() === cleanEmail);
      const nowIso = new Date().toISOString();
      if (existing) {
        const { error } = await this.sb
          .from("travel_hub_shares")
          .update({ role, scope, updated_at: nowIso })
          .eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await this.sb
          .from("travel_hub_shares")
          .insert({
            owner_id: this.user.id,
            owner_email: myEmail,
            shared_email: cleanEmail,
            role,
            scope,
            updated_at: nowIso
          });
        if (error) throw error;
      }
      return await this.loadHubShares();
    }

    async updateHubShare(id, patch) {
      if (!this.isCloudActive() || !this.user) throw new Error("請先登入 Supabase 雲端帳號");
      const next = Object.assign({}, patch, { updated_at: new Date().toISOString() });
      const { error } = await this.sb.from("travel_hub_shares").update(next).eq("id", id);
      if (error) throw error;
      return await this.loadHubShares();
    }

    async removeHubShare(id) {
      if (!this.isCloudActive() || !this.user) throw new Error("請先登入 Supabase 雲端帳號");
      const { error } = await this.sb.from("travel_hub_shares").delete().eq("id", id);
      if (error) throw error;
      return await this.loadHubShares();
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
      await Promise.all([this.loadCloudAppSettings(), this.loadHubShares()]);
      return this.store;
    }

    subscribeRealtime(onRemoteChange) {
      this.unsubscribeRealtime();
      if (!this.isCloudActive()) return;
      const tables = ["trips", "trip_days", "bookings", "places", "expenses", "travel_hub_shares"];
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
      if (d) {
        Object.assign(d, patch);
        if (patch && patch.day_date) {
          this.store.days.sort((a, b) => String(a.day_date).localeCompare(String(b.day_date)));
        }
      }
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
      const target = (this.store.places || []).find(x => x.id === id);
      if (target && typeof target.photo_url === "string" && target.photo_url.startsWith("idb://")) {
        await idbDeleteFile(target.photo_url.slice(6));
      }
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

    // ---- Document / QR / PDF Upload (High-Clarity Images + PDFs + IndexedDB Local Fallback) ----
    async uploadDocument(file, folder = "docs") {
      if (!file) throw new Error("請選擇要上傳的檔案");
      const fileKind = detectFileKind(file);
      const fileName = file.name || (fileKind === "pdf" ? "document.pdf" : fileKind === "image" ? "ticket.png" : "attachment");

      let uploadBlob = file;
      let contentType = file.type || (fileKind === "pdf" ? "application/pdf" : "application/octet-stream");
      let ext = (fileName.includes(".") ? fileName.split(".").pop() : "").toLowerCase().replace(/[^a-z0-9]/g, "") || (fileKind === "pdf" ? "pdf" : "bin");
      let smallDataUrl = "";

      if (fileKind === "image") {
        // Keep small PNGs lossless so QR codes & barcodes remain razor-sharp
        if (contentType === "image/png" && file.size <= 450 * 1024) {
          uploadBlob = file;
          ext = "png";
          if (file.size <= 260 * 1024) smallDataUrl = await blobToDataUrl(file);
        } else {
          const compressed = await compressImage(file, 1600, 0.90);
          uploadBlob = compressed.blob;
          contentType = "image/jpeg";
          ext = "jpg";
          if (uploadBlob.size <= 260 * 1024) smallDataUrl = compressed.dataUrl;
        }
      } else {
        const maxBytes = (this.isCloudActive() && this.user) ? 15 * 1024 * 1024 : 10 * 1024 * 1024;
        if (file.size > maxBytes) {
          throw new Error(`檔案大小超過上限（${Math.round(maxBytes / 1024 / 1024)} MB）`);
        }
      }

      if (this.isCloudActive() && this.user) {
        const path = `${this.user.id}/${folder}/${makeUuid()}.${ext}`;
        const { error } = await this.sb.storage.from("travel-media").upload(path, uploadBlob, {
          contentType,
          upsert: true
        });
        if (!error) {
          const { data } = this.sb.storage.from("travel-media").getPublicUrl(path);
          return { url: data.publicUrl, fileKind, fileName, mimeType: contentType, fallbackLocal: false };
        }
        // Fallback to local IndexedDB if Supabase Storage rejects MIME type (e.g. PDF on image-only bucket)
        const key = makeUuid();
        await idbPutFile(key, { blob: uploadBlob, name: fileName, type: contentType, size: uploadBlob.size });
        return { url: `idb://${key}`, fileKind, fileName, mimeType: contentType, fallbackLocal: true, reason: error.message || "雲端空間拒絕此格式" };
      }

      // Offline / Local / Guest-PIN mode
      if (fileKind === "image" && smallDataUrl) {
        return { url: smallDataUrl, fileKind, fileName, mimeType: contentType, fallbackLocal: false };
      }
      const key = makeUuid();
      await idbPutFile(key, { blob: uploadBlob, name: fileName, type: contentType, size: uploadBlob.size });
      return { url: `idb://${key}`, fileKind, fileName, mimeType: contentType, fallbackLocal: false };
    }

    async resolveFileUrl(url) {
      if (!url) return "";
      if (typeof url === "string" && url.startsWith("idb://")) {
        const key = url.slice(6);
        if (objectUrlCache.has(key)) return objectUrlCache.get(key);
        const rec = await idbGetFile(key);
        if (!rec || !rec.blob) return "";
        const objUrl = URL.createObjectURL(rec.blob);
        objectUrlCache.set(key, objUrl);
        return objUrl;
      }
      return url;
    }

    async getOpenableFileUrl(url) {
      if (!url) return "";
      if (typeof url === "string" && url.startsWith("idb://")) {
        return await this.resolveFileUrl(url);
      }
      if (typeof url === "string" && url.startsWith("data:")) {
        if (objectUrlCache.has(url)) return objectUrlCache.get(url);
        const objUrl = URL.createObjectURL(dataUrlToBlob(url));
        objectUrlCache.set(url, objUrl);
        return objUrl;
      }
      return url;
    }

    // ---- Migrate Local Data to Supabase Cloud ----
    async uploadLocalToCloud() {
      if (!this.isCloudActive()) throw new Error("請先登入 Supabase 帳號");
      const uid = this.user.id;
      const local = loadLocalStore();

      const trips = (local.trips || []).map(t => Object.assign({}, t, { owner_id: uid }));
      const days = local.days || [];
      const bookings = local.bookings || [];
      const places = [];
      for (const rawP of (local.places || [])) {
        // Don't hijack other users' shared hub items cached locally
        if (rawP.owner_id && rawP.owner_id !== "local" && rawP.owner_id !== uid) continue;
        const p = Object.assign({}, rawP, { owner_id: uid });
        if (typeof p.photo_url === "string" && p.photo_url.startsWith("idb://")) {
          try {
            const rec = await idbGetFile(p.photo_url.slice(6));
            if (rec && rec.blob) {
              const ext = (rec.name && rec.name.includes(".")) ? rec.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "") : "bin";
              const path = `${uid}/docs/${makeUuid()}.${ext || "bin"}`;
              const { error: upErr } = await this.sb.storage.from("travel-media").upload(path, rec.blob, {
                contentType: rec.type || "application/octet-stream",
                upsert: true
              });
              if (!upErr) {
                const { data } = this.sb.storage.from("travel-media").getPublicUrl(path);
                p.photo_url = data.publicUrl;
              }
            }
          } catch (e) {}
        }
        places.push(p);
      }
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

    makeDeterministicUuid(seedStr) {
      const str = String(seedStr || "");
      const h = (seed) => {
        let x = seed >>> 0;
        for (let i = 0; i < str.length; i++) {
          x ^= str.charCodeAt(i);
          x = Math.imul(x, 16777619) >>> 0;
        }
        x ^= x >>> 16;
        x = Math.imul(x, 0x85ebca6b) >>> 0;
        x ^= x >>> 13;
        x = Math.imul(x, 0xc2b2ae35) >>> 0;
        x ^= x >>> 16;
        return x >>> 0;
      };
      const a = h(0x811c9dc5);
      const b = h(0x9e3779b9 ^ a);
      const c = h(0x243f6a88 ^ b);
      const d = h(0xb7e15162 ^ c);
      const hex = (n) => (n >>> 0).toString(16).padStart(8, "0");
      const raw = hex(a) + hex(b) + hex(c) + hex(d);
      const variant = ((parseInt(raw.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0");
      return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-${variant}${raw.slice(18, 20)}-${raw.slice(20, 32)}`;
    }

    async batchUpsertExpenses(rows) {
      if (!Array.isArray(rows) || !rows.length) return;
      rows.forEach(eObj => {
        const idx = this.store.expenses.findIndex(x => x.id === eObj.id);
        if (idx >= 0) this.store.expenses[idx] = eObj;
        else this.store.expenses.push(eObj);
      });
      saveLocalStore(this.store);
      if (this.isCloudActive()) {
        const { error } = await this.sb.from("expenses").upsert(rows);
        if (error) throw error;
      }
    }

    // ---- Card Vault Cross-App Expense Reader (Shared Supabase fin_transactions + Same-Origin Local Fallback) ----
    async fetchCardVaultExpenses(fromDate, toDate) {
      if (this.isGuestMode()) {
        return { source: "guest_blocked", rows: [] };
      }
      const fromIso = String(fromDate || "").slice(0, 10);
      const toIso = String(toDate || "").slice(0, 10);

      if (this.isCloudActive() && this.user) {
        const allRows = [];
        const step = 1000;
        let offset = 0;
        while (true) {
          let q = this.sb
            .from("fin_transactions")
            .select("*")
            .eq("tx_type", "expense")
            .order("tx_date", { ascending: true })
            .order("id", { ascending: true });
          if (fromIso) q = q.gte("tx_date", fromIso);
          if (toIso) q = q.lte("tx_date", toIso);
          const { data, error } = await q.range(offset, offset + step - 1);
          if (error) {
            const code = String(error.code || "");
            const msg = String(error.message || "");
            if (code === "42P01" || code === "PGRST205" || /fin_transactions|does not exist|Could not find/i.test(msg)) {
              return { source: "missing_table", rows: [] };
            }
            throw error;
          }
          if (!Array.isArray(data) || !data.length) break;
          allRows.push(...data);
          if (data.length < step) break;
          offset += step;
        }
        return { source: "cloud", rows: allRows };
      }

      // Offline / Local fallback: read Card Vault's same-origin LocalStorage cache if present
      try {
        const raw = localStorage.getItem("wealth_vault_db_v1");
        if (raw) {
          const parsed = JSON.parse(raw);
          const txs = Array.isArray(parsed && parsed.transactions) ? parsed.transactions : [];
          const rows = txs
            .filter(tx => {
              if (!tx || tx.tx_type !== "expense") return false;
              const dt = String(tx.tx_date || "").slice(0, 10);
              if (fromIso && dt < fromIso) return false;
              if (toIso && dt > toIso) return false;
              return true;
            })
            .sort((a, b) => String(a.tx_date || "").localeCompare(String(b.tx_date || "")));
          return { source: "local", rows };
        }
      } catch (e) {}

      return { source: "offline", rows: [] };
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
