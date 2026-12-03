// /js/state.js
(function () {
  "use strict";

  if (!window.SeavAPI) {
    console.warn("[SEA-V] SeavAPI not found. Did you include js/api.js before state.js?");
    return;
  }

  if (!window.SeavData) {
    console.warn("[SEA-V] SeavData not found. Did you include js/seav-data.js before state.js?");
    return;
  }

  const { KEYS, DEFAULT_PROFILE } = window.SeavData;
  const CACHE_KEY_PREFIX = "seav_state_cache_v102_";
  const CACHE_TTL_MS = 5 * 60 * 1000;
  const SETUP_CHECK_KEY = "seav_setup_checked_v1";
  const PAGE_LOADER_MIN_MS = 0;
  /** Cap on how long the page loader waits for photo/file hydration before
      hiding anyway — keeps a slow connection from trapping the user behind
      the overlay forever. Any hydration still in flight past this point
      keeps running in the background as before. */
  const HYDRATION_LOADER_MAX_WAIT_MS = 8000;

  const FILE_HYDRATION_TABLES = [
    { stateKey: "seatimes", table: "seatimes" },
    { stateKey: "certs", table: "certificates" },
    { stateKey: "vessels", table: "vessels" },
    { stateKey: "refs", table: "sea_references" },
    { stateKey: "achievements", table: "achievements" },
    { stateKey: "tenders", table: "tenders" },
    { stateKey: "onboardExperiences", table: "onboard_experiences" },
    { stateKey: "hobbiesInterests", table: "hobbies_interests" },
    { stateKey: "landExperiences", table: "land_experiences" },
    { stateKey: "specialistQualifications", table: "specialist_qualifications" },
    { stateKey: "payslips", table: "payslips" }
  ];

  const ALL_STATE_KEYS = [
    "profile",
    "seatimes",
    "certs",
    "vessels",
    "refs",
    "achievements",
    "navigationAreas",
    "tenders",
    "onboardExperiences",
    "onboardSkills",
    "hobbiesInterests",
    "specialistQualifications",
    "landExperiences",
    "payslips"
  ];

  /** Profile + achievements power the sidebar on every app page. */
  const CORE_LOAD_KEYS = ["profile", "achievements"];

  const PAGE_LOAD_KEYS = {
    "dashboard.html": [
      "seatimes",
      "certs",
      "vessels",
      "refs",
      "navigationAreas",
      "tenders",
      "onboardExperiences",
      "hobbiesInterests",
      "specialistQualifications",
      "landExperiences",
      "payslips"
    ],
    "profile.html": [],
    "cv-generator.html": [
      "seatimes",
      "certs",
      "vessels",
      "refs",
      "navigationAreas",
      "tenders",
      "onboardExperiences",
      "hobbiesInterests",
      "specialistQualifications",
      "landExperiences"
    ],
    "vessels.html": ["vessels", "seatimes"],
    // certs dropped 2026-08-21 with the OOW/Master eligibility trackers — the
    // only thing on this page that needed them was the cert-issue-date gate in
    // computeMasterSeaService, which now runs on achievements.html instead.
    // navigationAreas: the form's "linked passages" miles (v600).
    "seatime.html": ["seatimes", "vessels", "navigationAreas"],
    "certificates.html": ["certs"],
    "references.html": ["refs"],
    // navigationAreas: Yachtmaster Offshore mileage milestone (computeYacht
    // masterOffshoreMiles). certs: cert-date-gated milestones (Master
    // <200GT/<500GT — seatimesGatedByCertIssueDate needs each cert's issued
    // date). Without these this page can't see the data it needs to
    // evaluate its own badges.
    "achievements.html": ["seatimes", "vessels", "tenders", "navigationAreas", "certs"],
    "tenders.html": ["tenders", "vessels"],
    "navigation.html": ["navigationAreas", "vessels", "seatimes"],
    "onboard-experience.html": ["onboardExperiences", "onboardSkills", "vessels"],
    // v572: each of these pages also shows the profile's Qualities strip,
    // which counts across all three.
    "hobbies-interests.html": ["hobbiesInterests", "specialistQualifications", "landExperiences"],
    "specialist-qualifications.html": ["specialistQualifications", "hobbiesInterests", "landExperiences"],
    "land-experience.html": ["landExperiences", "hobbiesInterests", "specialistQualifications"],
    "payslips.html": ["payslips"],
    "crew-101.html": ["certs", "vessels", "seatimes"]
  };

  const PAGE_FILE_HYDRATION_KEYS = {
    "dashboard.html": FILE_HYDRATION_TABLES.map((t) => t.stateKey),
    "profile.html": [],
    "cv-generator.html": ["vessels", "certs", "refs", "achievements"],
    "vessels.html": ["vessels"],
    "seatime.html": ["seatimes"],
    "certificates.html": ["certs"],
    "references.html": ["refs"],
    "achievements.html": ["achievements"],
    "tenders.html": ["tenders"],
    "navigation.html": [],
    "onboard-experience.html": ["onboardExperiences"],
    "hobbies-interests.html": ["hobbiesInterests"],
    "specialist-qualifications.html": ["specialistQualifications"],
    "land-experience.html": ["landExperiences"],
    "payslips.html": ["payslips"],
    "crew-101.html": []
  };

  // "/" is the LOGIN page, not the dashboard. This returned "dashboard.html"
  // until 2026-08-22, while js/auth.js's own currentPageFile() returned
  // "index.html" for the same path -- two modules, same question, opposite
  // answers. Aligned on auth.js's answer, which is the correct one.
  //
  // Scope, stated honestly: this branch is close to dead today. index.html and
  // signup.html do not load this file at all (only auth/core/feedback/index/
  // seav-config/supabase), so nothing here runs at "/" either way. It was
  // briefly suspected of explaining Vercel Speed Insights showing "/" at RES 69
  // against "/index.html" at 100 -- it does not, because this file is not on
  // that page. That gap is still unexplained and rests on 13 samples.
  //
  // It is fixed anyway because the fallback becomes live the moment any page
  // that DOES load state.js is served at a directory URL, and a wrong answer
  // there silently drops the page into the ALL_STATE_KEYS /
  // all-file-hydration-buckets path -- loading every table and signing every
  // URL for a page that needs a fraction of them.
  //
  // Keep the two implementations in agreement. If one changes, change both.
  function currentPageFile() {
    const part = location.pathname.split("/").pop();
    if (!part || part === "") return "index.html";
    return part.split("?")[0].split("#")[0].toLowerCase();
  }

  function keysForPage(page = currentPageFile()) {
    const pageKeys = PAGE_LOAD_KEYS[page];
    const combined = pageKeys
      ? [...CORE_LOAD_KEYS, ...pageKeys]
      : ALL_STATE_KEYS;
    return [...new Set(combined)];
  }

  function deferredKeysForPage(page = currentPageFile()) {
    const immediate = new Set(keysForPage(page));
    return ALL_STATE_KEYS.filter((key) => !immediate.has(key));
  }

  function fileHydrationTablesForPage(page = currentPageFile()) {
    const allowed = new Set(
      PAGE_FILE_HYDRATION_KEYS[page] || FILE_HYDRATION_TABLES.map((t) => t.stateKey)
    );
    return FILE_HYDRATION_TABLES.filter((entry) => allowed.has(entry.stateKey));
  }

  async function fetchStateKey(key, userId) {
    // Reuse the userId the caller already resolved (loadAll/loadDeferredKeys/
    // refreshKey each resolve it once, up front) instead of letting every
    // individual fetch re-resolve its own auth session independently. That
    // redundant per-key resolution used to race against Supabase's background
    // token refresh — when it momentarily failed, getArray()/get() silently
    // fell back to [] / DEFAULT_PROFILE for that one key only, and the empty
    // result then got written into the 5-minute cache, making entire sections
    // vanish until the cache expired. Falls back to the old (unsafe) path
    // only if no userId was resolved at all, to avoid a plain crash.
    if (!userId) {
      switch (key) {
        case "profile":
          return window.SeavAPI.get(KEYS.PROFILE, DEFAULT_PROFILE);
        case "seatimes":
          return window.SeavAPI.getArray(KEYS.SEATIMES);
        case "certs":
          return window.SeavAPI.getArray(KEYS.CERTS);
        case "vessels":
          return window.SeavAPI.getArray(KEYS.VESSELS);
        case "refs":
          return window.SeavAPI.getArray(KEYS.REFS);
        case "achievements":
          return window.SeavAPI.getArray(KEYS.ACHIEVEMENTS);
        case "navigationAreas":
          return window.SeavAPI.getArray(KEYS.NAVIGATION_AREAS);
        case "tenders":
          return window.SeavAPI.getArray(KEYS.TENDERS);
        case "onboardExperiences":
          return window.SeavAPI.getArray(KEYS.ONBOARD_EXPERIENCES);
        case "onboardSkills":
          return window.SeavAPI.getArray(KEYS.ONBOARD_SKILLS);
        case "hobbiesInterests":
          return window.SeavAPI.getArray(KEYS.HOBBIES_INTERESTS);
        case "landExperiences":
          return window.SeavAPI.getArray(KEYS.LAND_EXPERIENCES);
        case "specialistQualifications":
          return window.SeavAPI.getArray(KEYS.SPECIALIST_QUALIFICATIONS);
        case "payslips":
          return window.SeavAPI.getArray(KEYS.PAYSLIPS);
        default:
          return [];
      }
    }
    switch (key) {
      case "profile":
        return window.SeavAPI.getForUser(KEYS.PROFILE, userId, DEFAULT_PROFILE);
      case "seatimes":
        return window.SeavAPI.getArrayForUser(KEYS.SEATIMES, userId);
      case "certs":
        return window.SeavAPI.getArrayForUser(KEYS.CERTS, userId);
      case "vessels":
        return window.SeavAPI.getArrayForUser(KEYS.VESSELS, userId);
      case "refs":
        return window.SeavAPI.getArrayForUser(KEYS.REFS, userId);
      case "achievements":
        return window.SeavAPI.getArrayForUser(KEYS.ACHIEVEMENTS, userId);
      case "navigationAreas":
        return window.SeavAPI.getArrayForUser(KEYS.NAVIGATION_AREAS, userId);
      case "tenders":
        return window.SeavAPI.getArrayForUser(KEYS.TENDERS, userId);
      case "onboardExperiences":
        return window.SeavAPI.getArrayForUser(KEYS.ONBOARD_EXPERIENCES, userId);
      case "onboardSkills":
        return window.SeavAPI.getArrayForUser(KEYS.ONBOARD_SKILLS, userId);
      case "hobbiesInterests":
        return window.SeavAPI.getArrayForUser(KEYS.HOBBIES_INTERESTS, userId);
      case "landExperiences":
        return window.SeavAPI.getArrayForUser(KEYS.LAND_EXPERIENCES, userId);
      case "specialistQualifications":
        return window.SeavAPI.getArrayForUser(KEYS.SPECIALIST_QUALIFICATIONS, userId);
      case "payslips":
        return window.SeavAPI.getArrayForUser(KEYS.PAYSLIPS, userId);
      default:
        return [];
    }
  }

  function safeArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function cacheStorageKey() {
    const userId = window.SeavAuth?.getUserId?.();
    return userId ? `${CACHE_KEY_PREFIX}${userId}` : null;
  }

  function readCachedData() {
    const key = cacheStorageKey();
    if (!key) return null;

    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return null;

      const parsed = JSON.parse(raw);
      if (!parsed?.savedAt || !parsed?.data) return null;
      if (Date.now() - parsed.savedAt > CACHE_TTL_MS) return null;

      return parsed.data;
    } catch (err) {
      console.warn("[SEA-V] State cache read failed:", err);
      return null;
    }
  }

  function writeCachedData(data) {
    const key = cacheStorageKey();
    if (!key) return;

    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({
          savedAt: Date.now(),
          data
        })
      );
    } catch (err) {
      console.warn("[SEA-V] State cache write failed:", err);
    }
  }

  function clearCachedData() {
    const key = cacheStorageKey();
    if (key) sessionStorage.removeItem(key);
  }

  function applyData(snapshot) {
    return {
      profile: { ...DEFAULT_PROFILE, ...(snapshot.profile || {}) },
      seatimes: safeArray(snapshot.seatimes),
      certs: safeArray(snapshot.certs),
      vessels: safeArray(snapshot.vessels),
      refs: safeArray(snapshot.refs),
      achievements: safeArray(snapshot.achievements),
      navigationAreas: safeArray(snapshot.navigationAreas),
      tenders: safeArray(snapshot.tenders),
      onboardExperiences: safeArray(snapshot.onboardExperiences),
      onboardSkills: safeArray(snapshot.onboardSkills),
      hobbiesInterests: safeArray(snapshot.hobbiesInterests),
      landExperiences: safeArray(snapshot.landExperiences),
      specialistQualifications: safeArray(snapshot.specialistQualifications),
      payslips: safeArray(snapshot.payslips)
    };
  }

  const state = {
    ready: false,

    data: {
      profile: { ...DEFAULT_PROFILE },
      seatimes: [],
      certs: [],
      vessels: [],
      refs: [],
      achievements: [],
      navigationAreas: [],
      tenders: [],
      onboardExperiences: [],
      onboardSkills: [],
      hobbiesInterests: [],
      landExperiences: [],
      specialistQualifications: [],
      payslips: []
    },

    async loadAll(options = {}) {
      const force = options.force === true;
      const loadAllKeys = options.allKeys === true;
      const skipFileHydration = options.skipFileHydration === true;

      if (!force) {
        const cached = readCachedData();
        if (cached) {
          this.data = applyData(cached);
          this.ready = true;
          if (!skipFileHydration) {
            queueBackgroundFileHydration(currentPageFile());
          }
          return this.data;
        }
      }

      let userId = await window.SeavAPI?.resolveAuthUserId?.() || window.SeavAuth?.getUserId?.() || null;
      if (!userId) {
        // A brief session-token refresh (e.g. right after page load, or a
        // background tab being resumed) can leave resolveAuthUserId() unable
        // to answer for a moment. The old retry budget here was only 600ms
        // (4 x 150ms) — too short for that, and on timeout this silently
        // returned the empty default state with nothing telling the user why
        // (Jack reported "everything gone" 2026-08-02, resolved by a reload —
        // consistent with this window being missed once). Give it more
        // margin before giving up.
        for (let attempt = 0; attempt < 8 && !userId; attempt += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 250));
          userId = await window.SeavAPI?.resolveAuthUserId?.() || window.SeavAuth?.getUserId?.() || null;
        }
      }

      if (!userId) {
        console.warn("[SEA-V] No active session — cannot load Supabase records.");
        if (window.SeavFeedback?.error) {
          window.SeavFeedback.error(
            "Couldn't load your records",
            "Refresh the page. Nothing has been lost."
          );
        }
        this.ready = true;
        return this.data;
      }

      try {
      window.SeavAPI?.setBulkHydrateFiles?.(false);

      const page = currentPageFile();
      const loadKeys = loadAllKeys ? ALL_STATE_KEYS : keysForPage(page);
      const catalogPromise =
        loadKeys.includes("certs") && window.SeavAPI?.fetchCertificateCatalog
          ? window.SeavAPI.fetchCertificateCatalog()
          : Promise.resolve(null);
      const [fetched, catalogRows] = await Promise.all([
        Promise.all(loadKeys.map((key) => fetchStateKey(key, userId))),
        catalogPromise
      ]);

      if (catalogRows?.length && window.SeavData?.setCertificateCatalogFromDb) {
        window.SeavData.setCertificateCatalogFromDb(catalogRows);
      }

      const snapshot = {};

      loadKeys.forEach((key, index) => {
        snapshot[key] = fetched[index];
      });

      window.SeavAPI?.setBulkHydrateFiles?.(true);

      this.data = applyData({
        ...this.data,
        profile: {
          ...(snapshot.profile || this.data.profile || {}),
          id: snapshot.profile?.id || userId || DEFAULT_PROFILE.id
        },
        seatimes: snapshot.seatimes ?? this.data.seatimes,
        certs: snapshot.certs ?? this.data.certs,
        vessels: snapshot.vessels ?? this.data.vessels,
        refs: snapshot.refs ?? this.data.refs,
        achievements: snapshot.achievements ?? this.data.achievements,
        navigationAreas: snapshot.navigationAreas ?? this.data.navigationAreas,
        tenders: snapshot.tenders ?? this.data.tenders,
        onboardExperiences: snapshot.onboardExperiences ?? this.data.onboardExperiences,
        onboardSkills: snapshot.onboardSkills ?? this.data.onboardSkills,
        hobbiesInterests: snapshot.hobbiesInterests ?? this.data.hobbiesInterests,
        landExperiences: snapshot.landExperiences ?? this.data.landExperiences,
        specialistQualifications:
          snapshot.specialistQualifications ?? this.data.specialistQualifications,
        payslips: snapshot.payslips ?? this.data.payslips
      });

      writeCachedData(this.data);

      if (!skipFileHydration) {
        queueBackgroundFileHydration(loadAllKeys ? currentPageFile() : page);
      }

      if (!loadAllKeys) {
        queueDeferredPageLoads(page, userId);
      }
      } catch (loadErr) {
        window.SeavAPI?.setBulkHydrateFiles?.(true);
        console.error("[SEA-V] loadAll failed:", loadErr);
        // v648 (audit): a records load that fails for a member is the worst
        // failure the app has; it reached nobody but their console before.
        try {
          window.Sentry?.captureException?.(loadErr, { tags: { area: "state.loadAll" } });
        } catch {
          /* monitoring must never break the page */
        }
        if (window.SeavFeedback?.error) {
          window.SeavFeedback.error(
            "Your records didn't load",
            "Refresh the page to try again. Nothing has been lost."
          );
        }
      }

      this.ready = true;
      return this.data;
    },

    async refresh() {
      clearCachedData();
      await this.loadAll({ force: true, allKeys: true });
      document.dispatchEvent(new CustomEvent("seav:data-updated"));
      return this.data;
    },

    // Pulls one state key fresh from Supabase, bypassing the cache, without
    // touching the rest of the cached snapshot or forcing a full page
    // reload. Meant for data that can change out-of-band from outside this
    // browser tab entirely — e.g. reference verification status, which a
    // referee completes from their own device with no way for an already-
    // open tab to know. Silently keeps the existing (possibly stale) value
    // on any failure rather than surfacing an error for a background check.
    async refreshKey(key) {
      let userId = window.SeavAuth?.getUserId?.() || null;
      if (!userId) {
        userId = await window.SeavAPI?.resolveAuthUserId?.() || null;
      }
      if (!userId) return this.data[key];

      try {
        const fresh = await fetchStateKey(key, userId);
        this.patchData({ [key]: fresh });
        document.dispatchEvent(new CustomEvent("seav:data-updated"));
      } catch (err) {
        console.warn(`[SEA-V] refreshKey(${key}) failed:`, err);
      }

      return this.data[key];
    },

    // The profile counterpart of updateCerts() below. SeavAPI.save() writes the
    // profile straight to Supabase and touches neither this state nor the
    // localStorage snapshot, while loadAll() serves that snapshot for
    // CACHE_TTL_MS (5 min) without revalidating — so an edit could take up to
    // five minutes to appear on the dashboard, the CV or the public profile,
    // and looked exactly like a save that had failed. Added 2026-09-22.
    //
    // Merges onto the existing profile rather than replacing it: the Profile
    // form does not carry every field (username and the trb_* values are
    // edited elsewhere), so a wholesale replace would blank them in the cache
    // until the next fetch.
    updateProfile(profile) {
      if (!profile || typeof profile !== "object") return this.data.profile;

      const next = { ...(this.data.profile || {}), ...profile };
      next.id = profile.id || this.data.profile?.id || DEFAULT_PROFILE.id;

      this.data.profile = next;
      writeCachedData(this.data);
      document.dispatchEvent(new CustomEvent("seav:data-updated"));
      return this.data.profile;
    },

    updateCerts(certs) {
      this.data.certs = safeArray(certs);
      writeCachedData(this.data);
      document.dispatchEvent(new CustomEvent("seav:data-updated"));
      return this.data.certs;
    },

    patchData(partial) {
      if (!partial || typeof partial !== "object") return this.data;
      Object.keys(partial).forEach((key) => {
        if (key in this.data) {
          this.data[key] = partial[key];
        }
      });
      writeCachedData(this.data);
      return this.data;
    },

    syncCache() {
      writeCachedData(this.data);
    },

    get profile() {
      return this.data.profile;
    },

    get seatimes() {
      return this.data.seatimes;
    },

    get certs() {
      return this.data.certs;
    },

    get vessels() {
      return this.data.vessels;
    },

    get refs() {
      return this.data.refs;
    },

    get achievements() {
      return this.data.achievements;
    },

    get navigationAreas() {
      return this.data.navigationAreas;
    },

    get tenders() {
      return this.data.tenders;
    },

    get onboardExperiences() {
      return this.data.onboardExperiences;
    },

    get onboardSkills() {
      return this.data.onboardSkills;
    },

    get landExperiences() {
      return this.data.landExperiences;
    },

    get hobbiesInterests() {
      return this.data.hobbiesInterests;
    },

    get specialistQualifications() {
      return this.data.specialistQualifications;
    },

    get payslips() {
      return this.data.payslips;
    },

    async checkSetup() {
      const issues = [];

      if (!window.SeavSupabase) {
        issues.push("Supabase client not loaded — check CDN and js/supabase.js.");
        return issues;
      }

      const checks = [
        { table: "profile", hint: "Run docs/schema-full.sql" },
        { table: "vessels", hint: "Run docs/schema-full.sql" },
        { table: "hobbies_interests", hint: "Run docs/schema-full.sql" }
      ];

      for (const check of checks) {
        const { error } = await window.SeavSupabase.from(check.table).select("id").limit(1);
        if (error) {
          issues.push(`${check.table}: ${error.message} (${check.hint})`);
        }
      }

      return issues;
    }
  };

  function clearStateCacheForAllUsers() {
    try {
      Object.keys(sessionStorage).forEach((key) => {
        if (key.startsWith(CACHE_KEY_PREFIX)) {
          sessionStorage.removeItem(key);
        }
      });
    } catch (err) {
      console.warn("[SEA-V] Could not clear state cache:", err);
    }
  }

  function isDataLikelyEmpty() {
    const profile = state.data.profile || {};
    const hasProfile =
      !!String(profile.name || "").trim() ||
      !!String(profile.email || "").trim() ||
      (profile.id && profile.id !== DEFAULT_PROFILE.id);
    const hasRecords =
      state.data.vessels.length > 0 ||
      state.data.seatimes.length > 0 ||
      state.data.certs.length > 0 ||
      state.data.refs.length > 0;
    return !hasProfile && !hasRecords;
  }

  let fileHydrationQueued = false;
  let deferredLoadQueued = false;

  async function loadDeferredKeys(page, userId) {
    const deferred = deferredKeysForPage(page);
    if (!deferred.length) return false;

    window.SeavAPI?.setBulkHydrateFiles?.(false);

    const results = await Promise.all(deferred.map((key) => fetchStateKey(key, userId)));
    const partial = {};
    deferred.forEach((key, index) => {
      partial[key] = results[index];
    });

    window.SeavAPI?.setBulkHydrateFiles?.(true);
    state.patchData(applyData({ ...state.data, ...partial }));
    document.dispatchEvent(new CustomEvent("seav:data-updated"));
    return true;
  }

  function queueDeferredPageLoads(page, userId) {
    const deferred = deferredKeysForPage(page);
    if (!deferred.length || deferredLoadQueued) return;
    deferredLoadQueued = true;

    const run = () => {
      loadDeferredKeys(page, userId)
        .catch((err) => {
          console.warn("[SEA-V] Background data load failed:", err);
        })
        .finally(() => {
          deferredLoadQueued = false;
        });
    };

    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(run, { timeout: 4000 });
    } else {
      window.setTimeout(run, 300);
    }
  }

  async function hydrateStoredFilesInBackground(page = currentPageFile()) {
    if (hydrateStoredFilesInBackground._running) {
      return hydrateStoredFilesInBackground._promise;
    }

    hydrateStoredFilesInBackground._running = true;
    hydrateStoredFilesInBackground._promise = (async () => {
      const core = window.SeavApiCore;
      if (!core?.hydrateArrayFiles) return false;

      // Run every table's file hydration concurrently instead of one at a
      // time — each table's createSignedUrl calls are an independent network
      // round trip, and dashboard.html alone hydrates 10 of them. Awaiting
      // them sequentially in a for-loop was the main reason photos could
      // take up to 30s to appear (Jack reported this 2026-08-02): 10 tables
      // x a few seconds each of round-trip latency adds up fast when done
      // one after another, even though within a table Promise.all was
      // already used. Doing all tables at once cuts the worst case down to
      // roughly the slowest single table instead of the sum of all of them.
      const results = await Promise.all(
        fileHydrationTablesForPage(page).map(async ({ stateKey, table }) => {
          const items = state.data[stateKey];
          if (!Array.isArray(items) || !items.length) return null;

          const fields = core.ENTITY_FILE_FIELDS?.[table];
          if (!fields?.length) return null;

          const needsHydration = items.some((item) =>
            fields.some((cfg) => {
              if (cfg.isArray) {
                const files = item[cfg.field];
                return (
                  Array.isArray(files) &&
                  files.some((file) => core.storedFileNeedsHydration?.(file, cfg.bucket))
                );
              }
              const file = item[cfg.field];
              return core.storedFileNeedsHydration?.(file, cfg.bucket);
            })
          );

          if (!needsHydration) return null;

          // Each table's hydration is independent — if one table's signed-URL
          // request fails (bad row, transient network blip), it must not
          // reject this whole Promise.all and block every OTHER table's
          // already-successful photos from applying. Isolate failures per
          // table instead of letting one bad apple block the batch.
          try {
            return { stateKey, snapshot: items, hydrated: await core.hydrateArrayFiles(items, table) };
          } catch (err) {
            console.warn(`[SEA-V] File hydration failed for ${table}:`, err);
            return null;
          }
        })
      );

      // The signing above takes seconds, and the list can change meanwhile
      // (a delete, an add, a save). Writing `hydrated` back wholesale put the
      // pre-signing snapshot over it -- deleted records reappeared, new ones
      // vanished, edits reverted -- and writeCachedData then persisted that.
      // Instead, give each record still in the list, unchanged since the
      // snapshot (same object), its signed copy; leave everything else as is.
      // hydrateArrayFiles maps index-for-index, so snapshot[i] -> hydrated[i].
      let changed = false;
      for (const result of results) {
        if (!result) continue;
        const current = state.data[result.stateKey];
        if (current === result.snapshot) {
          state.data[result.stateKey] = result.hydrated;
        } else if (Array.isArray(current)) {
          const signed = new Map(result.snapshot.map((item, i) => [item, result.hydrated[i]]));
          state.data[result.stateKey] = current.map((item) => signed.get(item) || item);
        } else {
          continue;
        }
        changed = true;
      }

      const profileBefore = state.data.profile;
      if (
        core.storedFileNeedsHydration?.(
          profileBefore?.photo,
          core.STORAGE_BUCKETS?.PROFILE_PHOTOS || "profile-photos"
        ) &&
        core.hydrateProfilePhoto
      ) {
        const signedProfile = await core.hydrateProfilePhoto(profileBefore);
        const profileNow = state.data.profile;
        // Same race for the profile (SeavState.updateProfile replaces the
        // object on save): only the signed photo is carried over, and only
        // if it is still the same photo.
        if (profileNow === profileBefore) {
          state.data.profile = signedProfile;
          changed = true;
        } else if (profileNow?.photo?.path && profileNow.photo.path === signedProfile?.photo?.path) {
          state.data.profile = { ...profileNow, photo: signedProfile.photo };
          changed = true;
        }
      }

      if (changed) {
        writeCachedData(state.data);
        document.dispatchEvent(new CustomEvent("seav:files-hydrated"));
        document.dispatchEvent(new CustomEvent("seav:data-updated"));
      }

      return changed;
    })();

    try {
      return await hydrateStoredFilesInBackground._promise;
    } finally {
      hydrateStoredFilesInBackground._running = false;
      hydrateStoredFilesInBackground._promise = null;
    }
  }

  function queueBackgroundFileHydration(page = currentPageFile()) {
    if (fileHydrationQueued) return;
    fileHydrationQueued = true;

    const run = () => {
      hydrateStoredFilesInBackground(page)
        .catch((err) => {
          console.warn("[SEA-V] Background file hydration failed:", err);
        })
        .finally(() => {
          fileHydrationQueued = false;
        });
    };

    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(run, { timeout: 3000 });
    } else {
      window.setTimeout(run, 150);
    }
  }

  async function ensureUserDataLoaded(force = false) {
    if (!(await shouldLoadUserData())) return state.data;
    if (ensureUserDataLoaded._pending) return ensureUserDataLoaded._pending;

    ensureUserDataLoaded._pending = (async () => {
      if (force && window.SeavAuth?.refreshSession) {
        await window.SeavAuth.refreshSession();
      }

      if (!force && state.ready && !isDataLikelyEmpty()) {
        queueBackgroundFileHydration(currentPageFile());
        return state.data;
      }

      if (force) {
        clearCachedData();
      }

      await state.loadAll({ force });

      return state.data;
    })();

    try {
      return await ensureUserDataLoaded._pending;
    } finally {
      ensureUserDataLoaded._pending = null;
    }
  }

  function shouldLoadAuthenticatedState() {
    const isAppPage = document.body.classList.contains("app-page");
    if (!isAppPage) return false;
    return window.SeavAuth?.isAuthenticated?.() === true;
  }

  async function hasSupabaseSession() {
    if (!window.SeavSupabase) return false;
    try {
      const { data } = await window.SeavSupabase.auth.getSession();
      return !!data.session?.user?.id;
    } catch {
      return false;
    }
  }

  async function shouldLoadUserData() {
    if (!document.body.classList.contains("app-page")) return false;
    if (shouldLoadAuthenticatedState()) return true;
    return await hasSupabaseSession();
  }

  window.SeavState = state;
  window.SeavState.ensureUserDataLoaded = ensureUserDataLoaded;
  window.SeavState.hydrateStoredFiles = hydrateStoredFilesInBackground;
  window.SeavState.isDataLikelyEmpty = isDataLikelyEmpty;
  window.SeavState.clearStateCache = clearStateCacheForAllUsers;

  document.addEventListener("DOMContentLoaded", async () => {
    const isAppPage = document.body.classList.contains("app-page");

    if (isAppPage && window.SeavAuth?.whenReady) {
      await window.SeavAuth.whenReady();
    }

    const loadUserData = await shouldLoadUserData();
    let showedPageLoader = false;
    const pageLoaderStartedAt = Date.now();

    if (loadUserData && window.SeavFeedback?.showPageLoader) {
      window.SeavFeedback.showPageLoader(
        "Setting sail…",
        "Loading your career records"
      );
      showedPageLoader = true;
    }

    try {
      if (loadUserData) {
        await ensureUserDataLoaded(false);

        // ensureUserDataLoaded only awaits the raw record fetch — photo/file
        // signed URLs are hydrated separately in the background (by design,
        // so a slow photo doesn't block the records themselves from
        // rendering). That meant the "Setting sail" loader hid the instant
        // raw data resolved, then photos kept popping in afterwards with no
        // loading indicator at all — confusing, and worse on dashboard.html
        // where up to 10 tables of photos hydrate at once (Jack reported
        // this 2026-08-02). Keep the loader up through that first hydration
        // pass too, with a capped wait so a slow/broken connection can't
        // trap someone behind the overlay indefinitely — remaining photos
        // still finish hydrating in the background after the cap.
        if (showedPageLoader && window.SeavFeedback?.updatePageLoaderText) {
          window.SeavFeedback.updatePageLoaderText(null, "Loading your photos and documents…");
        }
        await Promise.race([
          hydrateStoredFilesInBackground(currentPageFile()).catch((err) => {
            console.warn("[SEA-V] Foreground file hydration wait failed:", err);
          }),
          new Promise((resolve) => window.setTimeout(resolve, HYDRATION_LOADER_MAX_WAIT_MS))
        ]);

        if (window.SeavConfig?.SHOW_DEV_VERIFY_LINK && !sessionStorage.getItem("seav_local_hint_shown")) {
          sessionStorage.setItem("seav_local_hint_shown", "1");
          window.SeavFeedback?.info?.(
            "Local dev",
            "Sign in with the same email as www.sea-v.com — your records live in Supabase, not on this computer."
          );
        }

        if (!sessionStorage.getItem(SETUP_CHECK_KEY)) {
          const runSetupCheck = () => {
            state.checkSetup().then((setupIssues) => {
              if (setupIssues.length) {
                document.dispatchEvent(
                  new CustomEvent("seav:setup-issues", { detail: { issues: setupIssues } })
                );
              } else {
                sessionStorage.setItem(SETUP_CHECK_KEY, "1");
              }
            });
          };

          if (typeof window.requestIdleCallback === "function") {
            window.requestIdleCallback(runSetupCheck, { timeout: 5000 });
          } else {
            window.setTimeout(runSetupCheck, 2000);
          }
        }

        if (isDataLikelyEmpty()) {
          document.dispatchEvent(new CustomEvent("seav:data-empty", { detail: { reason: "no-records" } }));
        }
      }
    } finally {
      if (showedPageLoader && window.SeavFeedback?.hidePageLoader) {
        const elapsed = Date.now() - pageLoaderStartedAt;
        const waitMs = Math.max(0, PAGE_LOADER_MIN_MS - elapsed);
        if (waitMs > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, waitMs));
        }
        window.SeavFeedback.hidePageLoader();
      }
    }

    document.dispatchEvent(new CustomEvent("seav:state-ready"));
    if (loadUserData) {
      document.dispatchEvent(new CustomEvent("seav:data-updated"));
    }
  });

  document.addEventListener("seav:session-active", () => {
    if (state.ready && !isDataLikelyEmpty()) return;
    ensureUserDataLoaded(true).catch((err) => {
      console.warn("[SEA-V] Session data reload failed:", err);
    });
  });

  window.addEventListener("storage", async (ev) => {
    if (!ev.key || !ev.key.startsWith("seav_")) return;
    if (ev.key.startsWith("seav_signed_url_v1:")) return;
    if (ev.key.startsWith("seav_celebrated_badge_codes")) return;
    // Device notes, not records: no reason to reload every table in other tabs.
    if (ev.key.startsWith("seav_mca_notices") || ev.key.startsWith("seav_guide_skipped")) return;
    if (ev.key === KEYS.CV_DRAFT) return;
    await state.refresh();
  });
})();