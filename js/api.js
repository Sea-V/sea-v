// /js/api.js — Supabase CRUD facade
(function () {
  "use strict";

  const storage = window.localStorage;
  const Core = window.SeavApiCore;
  const M = window.SeavApiMappers;

  const {
    STORAGE_BUCKETS, ENTITY_FILE_FIELDS, getAuthUserId, resolveAuthUserId,
    isVesselKey, isSeatimeKey, isCertKey, isRefKey, isProfileKey,
    isTenderKey, isAchievementKey, isNavigationAreaKey, isOnboardExperienceKey,
    isOnboardSkillKey, isHobbyInterestKey, isSpecialistQualificationKey, isPayslipKey,
    isLandExperienceKey,
    resolveStorageFileUrl, sanitizeFileForStorage, buildUploadedFileMeta,
    hydrateProfilePhoto, withUserId, findIndexById, hydrateArrayFiles
  } = Core;

  const {
    mapProfileFromSupabase, mapProfileToSupabase,
    mapVesselFromSupabase, mapVesselToSupabase,
    mapSeatimeFromSupabase, mapSeatimeToSupabase,
    mapCertFromSupabase, mapCertToSupabase,
    mapRefFromSupabase, mapRefToSupabase,
    mapTenderFromSupabase, mapTenderToSupabase,
    mapAchievementFromSupabase, mapAchievementToSupabase,
    mapNavigationAreaFromSupabase, mapNavigationAreaToSupabase,
    mapOnboardExperienceFromSupabase, mapOnboardExperienceToSupabase,
    mapOnboardSkillFromSupabase, mapOnboardSkillToSupabase,
    mapHobbyInterestFromSupabase, mapHobbyInterestToSupabase,
    mapSpecialistQualificationFromSupabase, mapSpecialistQualificationToSupabase,
    mapLandExperienceFromSupabase, mapLandExperienceToSupabase,
    mapPayslipFromSupabase, mapPayslipToSupabase
  } = M;

  let bulkHydrateFiles = true;

  function setBulkHydrateFiles(enabled) {
    bulkHydrateFiles = enabled === true;
  }

  function keyToStateField(key) {
    const K = window.SeavData?.KEYS;
    if (!K) return null;
    const map = {
      [K.SEATIMES]: "seatimes",
      [K.CERTS]: "certs",
      [K.VESSELS]: "vessels",
      [K.REFS]: "refs",
      [K.ACHIEVEMENTS]: "achievements",
      [K.NAVIGATION_AREAS]: "navigationAreas",
      [K.TENDERS]: "tenders",
      [K.ONBOARD_EXPERIENCES]: "onboardExperiences",
      [K.ONBOARD_SKILLS]: "onboardSkills",
      [K.HOBBIES_INTERESTS]: "hobbiesInterests",
      [K.SPECIALIST_QUALIFICATIONS]: "specialistQualifications",
      [K.LAND_EXPERIENCES]: "landExperiences",
      [K.PAYSLIPS]: "payslips"
    };
    return map[key] || null;
  }

  function getCachedArray(key) {
    const field = keyToStateField(key);
    if (!field || !window.SeavState?.ready) return null;
    const items = window.SeavState.data?.[field];
    return Array.isArray(items) ? items : null;
  }

  function writeCachedArray(key, items) {
    const field = keyToStateField(key);
    if (!field || !window.SeavState?.data) return items;
    window.SeavState.data[field] = items;
    window.SeavState.syncCache?.();
    return items;
  }

  // Mirrors the ON DELETE SET NULL foreign keys in the in-memory state, so
  // the page does not keep showing links to a record that is gone until the
  // next full reload. The database clears these itself -- see
  // docs/schema-vessel-seatime-link-fks.sql for the three added in v538.
  function unlinkCachedChildren(parentKey, parentId) {
    const K = window.SeavData?.KEYS;
    if (!K || !parentId) return;
    const links = {
      [K.VESSELS]: {
        prop: "vesselId",
        keys: [K.SEATIMES, K.TENDERS, K.REFS, K.ACHIEVEMENTS, K.NAVIGATION_AREAS,
          K.ONBOARD_EXPERIENCES, K.PAYSLIPS]
      },
      [K.SEATIMES]: { prop: "seatimeId", keys: [K.NAVIGATION_AREAS] }
    }[parentKey];
    if (!links) return;

    links.keys.forEach((key) => {
      const cached = getCachedArray(key);
      if (!cached?.some((item) => item?.[links.prop] === parentId)) return;
      writeCachedArray(
        key,
        cached.map((item) =>
          item?.[links.prop] === parentId ? { ...item, [links.prop]: "" } : item
        )
      );
    });
  }

  async function resolveArrayAfterMutation(key, mutator) {
    const cached = getCachedArray(key);
    if (cached) {
      return writeCachedArray(key, mutator([...cached]));
    }
    return fetchArrayByKey(key, await resolveAuthUserId());
  }

  function clientForOptions(options = {}) {
    return options.public === true
      ? window.SeavPublicSupabase || window.SeavSupabase
      : window.SeavSupabase;
  }

  const DOC_READ_URL = "https://bnjtrwmwyulvmsautssd.supabase.co/functions/v1/doc-read";
  const CV_READ_URL = "https://bnjtrwmwyulvmsautssd.supabase.co/functions/v1/cv-read";

  const PUBLIC_ARRAY_COLUMNS = {
    vessels: [
      "id", "user_id", "name", "flag", "gt", "vessel_length", "builder", "vessel_role",
      "vessel_type", "contract_type", "program", "experience_onboard", "date_from", "date_to", "photo",
      "imo", "mmsi", "official_number", "call_sign", "year_built", "net_tonnage", "engine_kw",
      "classification_society", "additional_duties", "created_at", "updated_at"
    ].join(","),
    seatimes: [
      "id", "user_id", "vessel_id", "flag", "gt", "capacity_served", "date_joined",
      "date_left", "actual_sea_service_days", "standby_service_days", "yard_service_days",
      "watchkeeping_days", "verification_status", "created_at", "updated_at",
      // v648: the captain's answer only ("Confirmed"...), for the public
      // "Confirmed by Master" mark. The testimonial blob stays private.
      "testimonial_status"
    ].join(","),
    // No "attachment" here on purpose: the public profile never renders a
    // certificate file link (only expiry/issue metadata), and certificate
    // scans can contain PII (full name, DOB, nationality). The matching
    // DB-level anon grant and the certificate-files storage read policy
    // were tightened to match — see docs/schema-phase2-public-hardening.sql.
    certificates: [
      "id", "user_id", "code", "name", "issue_date", "expiry_date", "status",
      "is_mandatory", "is_template", "created_at", "updated_at"
    ].join(","),
    // "verification" (raw) is deliberately excluded — it holds the referee's
    // real CoC number. verification_public is a generated column that keeps
    // rank/signedAt/signatureImage/note but replaces cocNumber with boolean
    // `true` (entered but hidden) instead of the real value. See
    // docs/schema-public-profile-age-and-coc-redaction.sql.
    sea_references: [
      "id", "user_id", "name", "title", "vessel_id", "role", "period", "period_from",
      "period_to", "reference_text", "reference_date", "status", "attachment",
      "verification_public", "doc_type", "created_at", "updated_at"
    ].join(","),
    achievements: [
      "id", "user_id", "code", "title", "category", "dashboard_section", "badge_key",
      "badge_file_name", "badge_tier", "badge_label", "badge_image", "badge_locked_image",
      "vessel_id", "vessel", "achievement_date", "status", "witness_name",
      "witness_position", "description", "attachment", "auto_awarded", "navigation_area_id", "created_at", "updated_at"
    ].join(","),
    navigation_areas: [
      "id", "user_id", "country", "port", "from_country", "from_port", "from_lat",
      "from_lng", "to_country", "to_port", "to_lat", "to_lng", "vessel_id", "seatime_id",
      "operation_type", "passage_name", "visited_date", "departure_date", "arrival_date",
      "lat", "lng", "waypoints", "note", "is_tidal", "passage_role", "ocean_offshore",
      "created_at", "updated_at"
    ].join(","),
    // No "signoff" here on purpose: it's a jsonb blob including the
    // supervisor's signatory_email, which the public profile should never
    // expose. The public onboard-experience row's expandable "Details" panel
    // (js/seav-cards.js's buildOnboardRow, expandable: true) does render
    // description/dates/hours/location/attachment, but deliberately never
    // touches signoff. Matching DB-level anon grant is column-scoped to
    // exclude signoff too (docs/schema-phase2-public-hardening.sql).
    onboard_experiences: [
      "id", "user_id", "vessel_id", "category", "title", "description", "location_onboard",
      "position_held", "date_from", "date_to", "hours", "is_familiarisation", "status",
      "attachment", "photos", "created_at", "updated_at"
    ].join(","),
    onboard_skills: [
      "id", "user_id", "category", "skill", "rating", "note", "created_at", "updated_at"
    ].join(","),
    hobbies_interests: [
      "id", "user_id", "category", "title", "description", "date_from", "date_to",
      "status", "photos", "years", "highlights", "qualities", "created_at", "updated_at"
    ].join(","),
    specialist_qualifications: [
      "id", "user_id", "category", "title", "issuing_body", "date_obtained", "expiry",
      "status", "notes", "attachment", "photos", "qualities", "created_at", "updated_at"
    ].join(","),
    // No "attachment" on purpose: a reference letter from an employer ashore
    // stays private, and anon is not granted it (v572).
    land_experiences: [
      "id", "user_id", "role", "employer", "location", "date_from", "date_to", "is_current",
      "description", "qualities", "photos", "created_at", "updated_at"
    ].join(","),
    tenders: [
      "id", "user_id", "name", "vessel_id", "type", "model", "length", "engine", "capacity",
      "reg", "proficiency_level", "description", "photo", "created_at", "updated_at"
    ].join(",")
  };

  async function fetchSupabaseArray(table, mapper, orderColumn, userId, options = {}) {
    const client = clientForOptions(options);
    if (!client) return [];

    const columns = options.public ? PUBLIC_ARRAY_COLUMNS[table] || "id" : "*";
    let query = client.from(table).select(columns);

    if (userId) {
      query = query.eq("user_id", userId);
    }

    if (orderColumn) {
      query = query.order(orderColumn, { ascending: false });
    }

    const { data, error } = await query;

    if (error) {
      console.error(`[SEA-V] Supabase fetch failed for ${table}:`, error);
      if (!options.public) {
        document.dispatchEvent(
          new CustomEvent("seav:fetch-error", {
            detail: { table, message: error.message || String(error) }
          })
        );
      }
      return [];
    }

    const mapped = (data || []).map(mapper);
    const shouldHydrateFiles = bulkHydrateFiles || options.public === true;
    if (!shouldHydrateFiles) return mapped;
    return hydrateArrayFiles(mapped, table, { client, skipFiles: options.skipFiles });
  }

  async function fetchArrayByKey(key, userId, options = {}) {
    if (isVesselKey(key)) {
      return await fetchSupabaseArray("vessels", mapVesselFromSupabase, "date_from", userId, options);
    }

    if (isSeatimeKey(key)) {
      return await fetchSupabaseArray("seatimes", mapSeatimeFromSupabase, "date_joined", userId, options);
    }

    if (isCertKey(key)) {
      return await fetchSupabaseArray("certificates", mapCertFromSupabase, null, userId, options);
    }

    if (isRefKey(key)) {
      return await fetchSupabaseArray("sea_references", mapRefFromSupabase, null, userId, options);
    }

    if (isTenderKey(key)) {
      return await fetchSupabaseArray("tenders", mapTenderFromSupabase, "created_at", userId, options);
    }

    if (isAchievementKey(key)) {
      return await fetchSupabaseArray("achievements", mapAchievementFromSupabase, "achievement_date", userId, options);
    }

    if (isNavigationAreaKey(key)) {
      return await fetchSupabaseArray("navigation_areas", mapNavigationAreaFromSupabase, "visited_date", userId, options);
    }

    if (isOnboardExperienceKey(key)) {
      return await fetchSupabaseArray("onboard_experiences", mapOnboardExperienceFromSupabase, "date_from", userId, options);
    }

    if (isOnboardSkillKey(key)) {
      return await fetchSupabaseArray("onboard_skills", mapOnboardSkillFromSupabase, "created_at", userId, options);
    }

    if (isHobbyInterestKey(key)) {
      return await fetchSupabaseArray("hobbies_interests", mapHobbyInterestFromSupabase, "date_from", userId, options);
    }

    if (isLandExperienceKey(key)) {
      return await fetchSupabaseArray("land_experiences", mapLandExperienceFromSupabase, "date_from", userId, options);
    }

    if (isSpecialistQualificationKey(key)) {
      return await fetchSupabaseArray(
        "specialist_qualifications",
        mapSpecialistQualificationFromSupabase,
        "date_obtained",
        userId,
        options
      );
    }

    if (isPayslipKey(key)) {
      return await fetchSupabaseArray("payslips", mapPayslipFromSupabase, "payment_date", userId, options);
    }

    return [];
  }

  function getSupabaseErrorText(error) {
    return [error?.message, error?.details, error?.hint].filter(Boolean).join(" ");
  }

  function isMissingSupabaseColumnError(error, column) {
    const text = getSupabaseErrorText(error).toLowerCase();
    const col = String(column || "").toLowerCase();
    return (
      !!col &&
      text.includes(col) &&
      (text.includes("column") || text.includes("schema cache"))
    );
  }

  function emitSchemaWarning(table, message) {
    document.dispatchEvent(
      new CustomEvent("seav:schema-warning", {
        detail: { table, message }
      })
    );
  }

  function stripNavigationSeatimeLink(item) {
    if (!item || !Object.prototype.hasOwnProperty.call(item, "seatime_id")) {
      return item;
    }
    const next = { ...item };
    delete next.seatime_id;
    return next;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // Crew have reported the very first save of a session occasionally
  // failing (a network hiccup, or the auth session still warming up right
  // after login), then succeeding immediately on a manual retry (2026-08-09,
  // Jack: "always fails first try, works on the second, every record").
  // Every write this wraps is idempotent by id -- upsert/update/delete all
  // target the same row -- so silently retrying once here is safe: it
  // either recovers a transient blip automatically, or fails again with the
  // same real error, just ~0.7s later. This does the manual "click Save
  // again" for the user instead of making them do it by hand.
  async function runSupabaseWithRetry(fn) {
    async function attempt() {
      const result = await fn();
      if (result && typeof result === "object" && "error" in result && result.error) {
        throw result.error;
      }
      return result;
    }

    try {
      return await attempt();
    } catch (err) {
      console.warn("[SEA-V] Supabase call failed, retrying once:", err);
      await sleep(700);
      return await fn();
    }
  }

  async function saveNavigationAreaItem(mode, id, item) {
    const payload = withUserId(item);

    if (mode === "upsert") {
      let { error } = await runSupabaseWithRetry(() =>
        window.SeavSupabase.from("navigation_areas").upsert([payload])
      );
      if (
        error &&
        isMissingSupabaseColumnError(error, "seatime_id") &&
        "seatime_id" in payload
      ) {
        ({ error } = await window.SeavSupabase
          .from("navigation_areas")
          .upsert([stripNavigationSeatimeLink(payload)]));
        if (!error) {
          if (payload.seatime_id) emitSchemaWarning(
            "navigation_areas",
            "Passage saved, but it couldn't be linked to your sea time. Try linking it again later."
          );
          return;
        }
      }
      if (error) throw error;
      return;
    }

    let query = window.SeavSupabase
      .from("navigation_areas")
      .update(payload)
      .eq("id", id);

    const userId = getAuthUserId();
    if (userId) query = query.eq("user_id", userId);

    let { error } = await runSupabaseWithRetry(() => query);
    if (
      error &&
      isMissingSupabaseColumnError(error, "seatime_id") &&
      "seatime_id" in payload
    ) {
      query = window.SeavSupabase
        .from("navigation_areas")
        .update(stripNavigationSeatimeLink(payload))
        .eq("id", id);
      if (userId) query = query.eq("user_id", userId);
      ({ error } = await query);
      if (!error) {
        if (payload.seatime_id) emitSchemaWarning(
          "navigation_areas",
          "Passage saved, but it couldn't be linked to your sea time. Try linking it again later."
        );
        return;
      }
    }
    if (error) throw error;
  }

  async function upsertSupabaseItem(table, item) {
    if (!window.SeavSupabase) {
      throw new Error("SEA-V couldn't be reached. Check your connection and try again.");
    }

    if (table === "navigation_areas") {
      try {
        await saveNavigationAreaItem("upsert", null, item);
      } catch (error) {
        console.error(`[SEA-V] Supabase save failed for ${table}:`, error);
        throw error;
      }
      return;
    }

    const { error } = await runSupabaseWithRetry(() =>
      window.SeavSupabase.from(table).upsert([withUserId(item)])
    );

    if (error) {
      console.error(`[SEA-V] Supabase save failed for ${table}:`, error);
      throw error;
    }
  }

  async function updateSupabaseItem(table, id, item) {
    if (!window.SeavSupabase) {
      throw new Error("SEA-V couldn't be reached. Check your connection and try again.");
    }

    if (table === "navigation_areas") {
      try {
        await saveNavigationAreaItem("update", id, item);
      } catch (error) {
        console.error(`[SEA-V] Supabase update failed for ${table}:`, error);
        throw error;
      }
      return;
    }

    let query = window.SeavSupabase
      .from(table)
      .update(withUserId(item))
      .eq("id", id);

    const userId = getAuthUserId();
    if (userId) query = query.eq("user_id", userId);

    const { error } = await runSupabaseWithRetry(() => query);

    if (error) {
      console.error(`[SEA-V] Supabase update failed for ${table}:`, error);
      throw error;
    }
  }

  function collectStoragePathsFromRow(table, row) {
    if (!row) return [];

    const paths = [];
    const fields = ENTITY_FILE_FIELDS[table] || [];

    fields.forEach(({ field, bucket, isArray }) => {
      const value = row[field];
      if (!value) return;

      if (isArray && Array.isArray(value)) {
        value.forEach((fileMeta) => {
          if (fileMeta?.path) {
            paths.push({ bucket: fileMeta.bucket || bucket, path: fileMeta.path });
          }
        });
        return;
      }

      if (value?.path) {
        paths.push({ bucket: value.bucket || bucket, path: value.path });
      }
    });

    return paths;
  }

  async function fetchSupabaseRowById(table, id) {
    if (!window.SeavSupabase || !id) return null;

    let query = window.SeavSupabase
      .from(table)
      .select("*")
      .eq("id", id);

    const userId = getAuthUserId();
    if (userId) query = query.eq("user_id", userId);

    const { data, error } = await query.maybeSingle();

    if (error) {
      console.warn(`[SEA-V] Could not fetch ${table} row before delete:`, error);
      return null;
    }

    return data;
  }

  async function removeStoragePaths(paths) {
    if (!window.SeavSupabase || !paths.length) return;

    const byBucket = {};

    paths.forEach(({ bucket, path }) => {
      if (!bucket || !path) return;
      if (!byBucket[bucket]) byBucket[bucket] = [];
      byBucket[bucket].push(path);
    });

    for (const [bucket, filePaths] of Object.entries(byBucket)) {
      const { error } = await window.SeavSupabase.storage.from(bucket).remove(filePaths);
      if (error) {
        console.warn(`[SEA-V] Storage cleanup failed for ${bucket}:`, error);
      }
    }
  }

  async function deleteSupabaseItem(table, id) {
    if (!window.SeavSupabase) {
      throw new Error("SEA-V couldn't be reached. Check your connection and try again.");
    }

    const row = await fetchSupabaseRowById(table, id);

    // .select("id") returns the rows actually deleted. A delete that RLS
    // refuses (expired session, someone else's row) is NOT an error to
    // PostgREST -- it just matches nothing -- so without this check it
    // reported success and the record stayed put.
    let query = window.SeavSupabase
      .from(table)
      .delete()
      .eq("id", id);

    const userId = getAuthUserId();
    if (userId) query = query.eq("user_id", userId);

    const { data, error } = await runSupabaseWithRetry(() => query.select("id"));

    if (error) {
      console.error(`[SEA-V] Supabase delete failed for ${table}:`, error);
      throw error;
    }

    // Only a row we could see and then failed to remove counts as a failure;
    // one already gone (another tab, the achievements engine) is deleted.
    if (row && Array.isArray(data) && data.length === 0) {
      const refused = new Error("This record could not be deleted. Refresh the page and try again.");
      console.error(`[SEA-V] Supabase delete removed no rows for ${table}:`, id);
      throw refused;
    }

    // Files only after the row is gone. They used to be removed first, so a
    // failed delete left a surviving record pointing at deleted files.
    if (row) {
      await removeStoragePaths(collectStoragePathsFromRow(table, row));
    }
  }

  function notifyDeleteFailure(err) {
    const message =
      window.SeavFeedback?.formatActionError?.(err, "Check your connection and try again.") ||
      "Check your connection and try again.";
    if (window.SeavFeedback?.error) {
      window.SeavFeedback.error("That wasn't deleted", message);
    }
  }

// passports_held/visas_held re-added 2026-07-26 at Jack's explicit request
// (standard fields on a maritime crew CV). dob was re-added at the same time
// but reverted 2026-07-29: raw date of birth is an identity-theft risk to
// publish, so anon's column grant on dob was revoked and the public profile
// now gets a computed `age` instead via the get_public_profile() RPC (see
// docs/schema-public-profile-age-and-coc-redaction.sql) rather than a direct
// table select. This column list is now only used by the OWNER path.

const VESSEL_DIRECTORY_COLUMNS =
  "id,name,imo,mmsi,official_number,flag,call_sign,gt,vessel_length,builder,vessel_type,year_built";

function isValidImo(value) {
  if (!/^\d{7}$/.test(value)) return false;
  const sum = [7, 6, 5, 4, 3, 2].reduce((total, weight, index) => total + Number(value[index]) * weight, 0);
  return sum % 10 === Number(value[6]);
}

const normaliseDirectoryText = (value) => String(value).toLowerCase().replace(/\s+/g, " ").trim();
const normaliseDirectoryName = (value) =>
  normaliseDirectoryText(value).replace(/^(m\/?y|s\/?y|mv|sy)\s+/, "");
const normaliseDirectoryNumber = (value) => {
  const number = parseFloat(String(value).replace(/,/g, "").replace(/[^\d.]/g, ""));
  return Number.isNaN(number) ? normaliseDirectoryText(value) : String(number);
};

// What is compared when a linked record is saved. Disagreements go to the admin list.
const VESSEL_DIRECTORY_COMPARED = [
  ["name", normaliseDirectoryName],
  ["imo", normaliseDirectoryText],
  ["mmsi", normaliseDirectoryText],
  ["official_number", normaliseDirectoryText],
  ["flag", normaliseDirectoryText],
  ["gt", normaliseDirectoryNumber],
  ["vessel_length", normaliseDirectoryNumber]
];

/** Owner read — includes private fields; never use select("*") (blocked after column hardening). */
const OWNER_PROFILE_COLUMNS = [
  "id",
  // v579: private, owner-only (never in the public column list).
  "expiry_reminders",
  "user_id",
  "username",
  "name",
  // first_name/last_name (2026-08-05 split) and discharge_book_number
  // (2026-08-05 banner restructure) were added to the table but never added
  // here — every post-save reload silently dropped them from the form even
  // though the DB row was fine. Fixed 2026-08-06, Jack: "every time I edit
  // the profile page the name, last name and discharge book number
  // disappear."
  "first_name",
  "last_name",
  "discharge_book_number",
  "rank",
  "qualification",
  "nationality",
  "dob",
  "location",
  "email",
  "phone",
  "passports_held",
  "visas_held",
  "salary",
  "availability",
  "bio",
  "photo",
  "public_enabled",
  "trb_status",
  "trb_target_qualification",
  "trb_notes",
  // v590: the public profile palette, picked in Profile settings.
  "public_theme",
  // v595: the public profile layout, same place.
  "public_layout",
  // v648: private. The guide's "worked on a vessel before?" answer, and
  // languages for the CV. docs/schema-published-cv-and-profile-extras.sql
  "crew_path",
  "languages",
  "created_at",
  "updated_at"
].join(",");

async function fetchOwnerProfileRow(userId) {
  if (!window.SeavSupabase || !userId) return { data: null, error: null };

  const [byId, byUserId] = await Promise.all([
    window.SeavSupabase
      .from("profile")
      .select(OWNER_PROFILE_COLUMNS)
      .eq("id", userId)
      .maybeSingle(),
    window.SeavSupabase
      .from("profile")
      .select(OWNER_PROFILE_COLUMNS)
      .eq("user_id", userId)
      .maybeSingle()
  ]);

  if (byId.error) {
    console.warn("[SEA-V] Profile fetch by id failed:", byId.error.message);
  }

  if (byId.data) return byId;
  if (byUserId.data) return byUserId;
  return byId.error ? byId : byUserId;
}

const SeavAPI = {
  // v565: remove files a record no longer points at (e.g. an SEA addendum
  // taken off a vessel). Called AFTER the row is saved, so a failed save
  // never leaves the record pointing at deleted files.
  async removeStoredFiles(files) {
    await removeStoragePaths(
      (files || [])
        .filter((f) => f && typeof f === "object" && f.path)
        .map((f) => ({ bucket: f.bucket, path: f.path }))
    );
  },

  async getPublicProfile(profileId) {
    const client = clientForOptions({ public: true });
    if (!client || !profileId) return null;

    // Routed through the get_public_profile() RPC instead of a direct table
    // select (see docs/schema-public-profile-age-and-coc-redaction.sql).
    // The RPC does the username → id → user_id fallback lookup itself and
    // returns a computed `age` in place of the raw dob column, which anon no
    // longer has SELECT on at all.
    const { data, error } = await client.rpc("get_public_profile", {
      p_lookup: String(profileId)
    });

    if (error) {
      console.error("[SEA-V] Public profile fetch failed:", error);
      return null;
    }

    const row = Array.isArray(data) ? data[0] : data;
    const profile = row ? mapProfileFromSupabase(row) : null;
    return profile ? hydrateProfilePhoto(profile, { client }) : null;
  },

  async resolvePhotoUrl(photo, bucket = STORAGE_BUCKETS.PROFILE_PHOTOS) {
    return resolveStorageFileUrl(photo, bucket);
  },

  async resolveFileUrl(fileMeta, bucket) {
    return resolveStorageFileUrl(fileMeta, bucket);
  },

  buildUploadedFileMeta(bucket, filePath, file) {
    return buildUploadedFileMeta(bucket, filePath, file);
  },

  sanitizeFileForStorage(fileMeta, bucket = null) {
    return sanitizeFileForStorage(fileMeta, bucket);
  },

  buildStoragePath(entityId, fileName) {
    if (window.SeavAuth?.buildStoragePath) {
      return window.SeavAuth.buildStoragePath(entityId, fileName);
    }
    const safeName = String(fileName || "file")
      .replace(/[^\w.\-()+ ]/g, "_")
      .slice(0, 120);
    return `${entityId}/${Date.now()}-${safeName}`;
  },

  getAuthUserId,
  resolveAuthUserId,
  async get(key, fallback = null) {
    if (isProfileKey(key)) {
      if (!window.SeavSupabase) return fallback;

      const userId = await resolveAuthUserId();
      if (!userId) return fallback;

      const { data, error } = await fetchOwnerProfileRow(userId);

      if (error) {
        console.error("[SEA-V] Supabase profile fetch failed:", error);
        if (window.SeavFeedback?.error) {
          window.SeavFeedback.error(
            "Your profile didn't load",
            "Refresh the page. If it keeps happening, sign out and back in."
          );
        }
        return fallback;
      }

      if (!data) {
        console.warn("[SEA-V] No profile row for signed-in user — bootstrap may be needed.");
        return {
          ...(fallback || {}),
          id: userId,
          email: window.SeavAuth?.getUserEmail?.() || fallback?.email || ""
        };
      }

      const profile = mapProfileFromSupabase(data);
      if (!profile) return fallback;
      if (!bulkHydrateFiles) return profile;
      return hydrateProfilePhoto(profile);
    }

    try {
      const raw = storage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      console.warn(`[SEA-V] Failed to read key "${key}" from storage.`, err);
      return fallback;
    }
  },

  // Same as get(), but for callers that have already resolved the auth
  // userId themselves (e.g. SeavState, which resolves it once per load
  // cycle). Skips the redundant resolveAuthUserId() call so a momentary
  // resolution hiccup on one of many concurrent fetches can't silently
  // fall back to `fallback` while sibling fetches succeed. Only handles
  // the profile-key path — non-profile keys should use get() directly.
  async getForUser(key, userId, fallback = null) {
    if (!isProfileKey(key)) return this.get(key, fallback);
    if (!window.SeavSupabase || !userId) return fallback;

    const { data, error } = await fetchOwnerProfileRow(userId);

    if (error) {
      console.error("[SEA-V] Supabase profile fetch failed:", error);
      if (window.SeavFeedback?.error) {
        window.SeavFeedback.error(
          "Your profile didn't load",
          "Refresh the page. If it keeps happening, sign out and back in."
        );
      }
      return fallback;
    }

    if (!data) {
      console.warn("[SEA-V] No profile row for signed-in user — bootstrap may be needed.");
      return {
        ...(fallback || {}),
        id: userId,
        email: window.SeavAuth?.getUserEmail?.() || fallback?.email || ""
      };
    }

    const profile = mapProfileFromSupabase(data);
    if (!profile) return fallback;
    if (!bulkHydrateFiles) return profile;
    return hydrateProfilePhoto(profile);
  },

    async save(key, value) {
  if (isProfileKey(key)) {
    if (!window.SeavSupabase) return value;

    const { error } = await window.SeavSupabase
      .from("profile")
      .upsert([mapProfileToSupabase(value)]);

    if (error) {
      console.error("[SEA-V] Supabase profile save failed:", error);
      // Postgres unique-violation on profile_username_unique_idx (see
      // docs/schema-username.sql) — surface a message worth showing the
      // user directly, instead of the raw constraint-name error text.
      if (error.code === "23505" && /username/i.test(error.message || "")) {
        const friendly = new Error("That username is already taken. Try another.");
        friendly.code = "USERNAME_TAKEN";
        throw friendly;
      }
      throw error;
    }

    return value;
  }

  try {
    storage.setItem(key, JSON.stringify(value));
    return value;
  } catch (err) {
    console.warn(`[SEA-V] Failed to save key "${key}" to storage.`, err);
    throw err;
  }
},

    async remove(key) {
      try {
        storage.removeItem(key);
        return true;
      } catch (err) {
        console.error(`[SEA-V] Failed to remove key "${key}" from storage.`, err);
        throw err;
      }
    },

    async getArray(key) {
      const userId = await resolveAuthUserId();
      if (!userId) {
        console.warn("[SEA-V] getArray skipped — no auth session for", key);
        return [];
      }
      return fetchArrayByKey(key, userId);
    },

    async getArrayForUser(key, userId, options = {}) {
      return fetchArrayByKey(key, userId, options);
    },

    async fetchCertificateCatalog() {
      if (!window.SeavSupabase) return null;

      const { data, error } = await window.SeavSupabase
        .from("certificate_catalog")
        .select("code, name, category, is_mandatory, sort_order, stcw_ref")
        .order("sort_order", { ascending: true });

      if (error) {
        console.warn("[SEA-V] certificate_catalog fetch failed:", error.message);
        return null;
      }

      return Array.isArray(data) && data.length ? data : null;
    },

    async upsertItemById(key, item) {
      if (!item || !item.id) {
        throw new Error("[SEA-V] upsertItemById requires an item with an id.");
      }

      if (isVesselKey(key)) {
        await upsertSupabaseItem("vessels", mapVesselToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isSeatimeKey(key)) {
        await upsertSupabaseItem("seatimes", mapSeatimeToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isCertKey(key)) {
        await upsertSupabaseItem("certificates", mapCertToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isRefKey(key)) {
        await upsertSupabaseItem("sea_references", mapRefToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isTenderKey(key)) {
        await upsertSupabaseItem("tenders", mapTenderToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isAchievementKey(key)) {
        await upsertSupabaseItem("achievements", mapAchievementToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isNavigationAreaKey(key)) {
        await upsertSupabaseItem("navigation_areas", mapNavigationAreaToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isOnboardExperienceKey(key)) {
        await upsertSupabaseItem("onboard_experiences", mapOnboardExperienceToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isOnboardSkillKey(key)) {
        await upsertSupabaseItem("onboard_skills", mapOnboardSkillToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isLandExperienceKey(key)) {
        await upsertSupabaseItem("land_experiences", mapLandExperienceToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isHobbyInterestKey(key)) {
        await upsertSupabaseItem("hobbies_interests", mapHobbyInterestToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isSpecialistQualificationKey(key)) {
        await upsertSupabaseItem(
          "specialist_qualifications",
          mapSpecialistQualificationToSupabase(item)
        );
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      if (isPayslipKey(key)) {
        await upsertSupabaseItem("payslips", mapPayslipToSupabase(item));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, item.id);
          if (index === -1) items.unshift(item);
          else items[index] = item;
          return items;
        });
      }

      return [];
    },

    async updateItemById(key, id, updatedItem) {
      const merged = { ...updatedItem, id };

      if (isVesselKey(key)) {
        await updateSupabaseItem("vessels", id, mapVesselToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isSeatimeKey(key)) {
        await updateSupabaseItem("seatimes", id, mapSeatimeToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isCertKey(key)) {
        await updateSupabaseItem("certificates", id, mapCertToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isRefKey(key)) {
        await updateSupabaseItem("sea_references", id, mapRefToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isTenderKey(key)) {
        await updateSupabaseItem("tenders", id, mapTenderToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isAchievementKey(key)) {
        await updateSupabaseItem("achievements", id, mapAchievementToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isNavigationAreaKey(key)) {
        await updateSupabaseItem("navigation_areas", id, mapNavigationAreaToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isOnboardExperienceKey(key)) {
        await updateSupabaseItem(
          "onboard_experiences",
          id,
          mapOnboardExperienceToSupabase(merged)
        );
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isOnboardSkillKey(key)) {
        await updateSupabaseItem("onboard_skills", id, mapOnboardSkillToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isLandExperienceKey(key)) {
        await updateSupabaseItem("land_experiences", id, mapLandExperienceToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isHobbyInterestKey(key)) {
        await updateSupabaseItem(
          "hobbies_interests",
          id,
          mapHobbyInterestToSupabase(merged)
        );
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isSpecialistQualificationKey(key)) {
        await updateSupabaseItem(
          "specialist_qualifications",
          id,
          mapSpecialistQualificationToSupabase(merged)
        );
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      if (isPayslipKey(key)) {
        await updateSupabaseItem("payslips", id, mapPayslipToSupabase(merged));
        return resolveArrayAfterMutation(key, (items) => {
          const index = findIndexById(items, id);
          if (index === -1) items.unshift(merged);
          else items[index] = merged;
          return items;
        });
      }

      return [];
    },

    // Failures are reported with a toast (notifyDeleteFailure) and, by
    // default, swallowed -- most callers just re-render. Pass
    // { throwOnError: true } to ALSO rethrow, so a caller that shows its own
    // "Deleted" confirmation can skip it when the delete did not happen.
    async deleteItemById(key, id, options = {}) {
      try {
        if (isVesselKey(key)) {
          await deleteSupabaseItem("vessels", id);
          unlinkCachedChildren(key, id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isSeatimeKey(key)) {
          await deleteSupabaseItem("seatimes", id);
          unlinkCachedChildren(key, id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isCertKey(key)) {
          await deleteSupabaseItem("certificates", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isRefKey(key)) {
          await deleteSupabaseItem("sea_references", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isTenderKey(key)) {
          await deleteSupabaseItem("tenders", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isAchievementKey(key)) {
          await deleteSupabaseItem("achievements", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isNavigationAreaKey(key)) {
          await deleteSupabaseItem("navigation_areas", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isOnboardExperienceKey(key)) {
          await deleteSupabaseItem("onboard_experiences", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isOnboardSkillKey(key)) {
          await deleteSupabaseItem("onboard_skills", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isLandExperienceKey(key)) {
          await deleteSupabaseItem("land_experiences", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isHobbyInterestKey(key)) {
          await deleteSupabaseItem("hobbies_interests", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isSpecialistQualificationKey(key)) {
          await deleteSupabaseItem("specialist_qualifications", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        if (isPayslipKey(key)) {
          await deleteSupabaseItem("payslips", id);
          return resolveArrayAfterMutation(key, (items) => items.filter((item) => item.id !== id));
        }

        return [];
      } catch (err) {
        notifyDeleteFailure(err);
        if (options.throwOnError) throw err;
        return resolveArrayAfterMutation(key, (items) => items);
      }
    },

    async addItem(key, item) {
      if (!item.id && window.SeavData?.createId) {
        item.id = window.SeavData.createId("item");
      }

      return await this.upsertItemById(key, item);
    },

    // v579: certificate expiry reminder emails on/off (own column, own save).
    // v590 public profile palette. Saved on its own like expiryReminders, so
    // it never goes through the profile form (see keep() in profile.js).
    async savePublicTheme(theme) {
      const allowed = ["seav", "ocean-blue", "night-watch", "simple-green", "pearl-grey"];
      if (!allowed.includes(theme)) throw new Error("Unknown colour scheme.");
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { error } = await client.from("profile").update({ public_theme: theme }).eq("user_id", userId);
      if (error) throw error;
      window.SeavState?.updateProfile?.({ publicTheme: theme });
      return theme;
    },

    // When this member last opened the dashboard (docs/schema-profile-last-visit.sql).
    // Private, and deliberately not part of the profile form's save.
    async fetchLastVisit() {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { data, error } = await client.from("profile").select("last_visit_at").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return data?.last_visit_at || "";
    },

    async saveLastVisit(iso) {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { error } = await client.from("profile").update({ last_visit_at: iso }).eq("user_id", userId);
      if (error) throw error;
    },

    // The dashboard's public profile switch. One column, so a half-loaded page can
    // never write the rest of the row back blank (the 2026-08-07 data loss).
    async savePublicEnabled(enabled) {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { data, error } = await client.from("profile").update({ public_enabled: !!enabled }).eq("user_id", userId).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Your profile could not be found. Refresh and try again.");
      window.SeavState?.updateProfile?.({ publicEnabled: !!enabled });
    },

    // The public link name, one column for the same reason. It used to save the whole
    // row from page state, so a failed profile load could blank the profile.
    async saveUsername(username) {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { data, error } = await client.from("profile").update({ username }).eq("user_id", userId).select("id");
      if (error) {
        if (error.code === "23505") {
          const friendly = new Error("That username is already taken. Try another.");
          friendly.code = "USERNAME_TAKEN";
          throw friendly;
        }
        throw error;
      }
      if (!data?.length) throw new Error("Your profile could not be found. Refresh and try again.");
      window.SeavState?.updateProfile?.({ username });
    },

    // Needs attention rows the member cleared (docs/schema-profile-attention-cleared.sql).
    // Private, and left out of the profile form's save.
    async fetchAttentionCleared() {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { data, error } = await client.from("profile").select("attention_cleared").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return data?.attention_cleared || null;
    },

    async saveAttentionCleared(value) {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { data, error } = await client.from("profile").update({ attention_cleared: value }).eq("user_id", userId).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Your profile could not be found.");
    },

    // Open to every signed-in member since v631. The read functions check again.
    async canReadCv() {
      const session = (await window.SeavSupabase?.auth.getSession())?.data?.session;
      return !!session;
    },

    async readCv(payload) {
      const client = window.SeavSupabase;
      const session = (await client?.auth.getSession())?.data?.session;
      const fail = (code) => Object.assign(new Error(code), { code });
      if (!session?.access_token) throw fail("signin");
      const res = await fetch(CV_READ_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(payload)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.result) throw fail(body.error || "cannot_read");
      return body.result;
    },

    async readDocument(payload) {
      const client = window.SeavSupabase;
      const session = (await client?.auth.getSession())?.data?.session;
      const fail = (code) => Object.assign(new Error(code), { code });
      if (!session?.access_token) throw fail("signin");
      const res = await fetch(DOC_READ_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(payload)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.result) throw fail(body.error || "cannot_read");
      return body.result;
    },

    // Fills blanks only, in those columns only, and re-reads first: it can never
    // overwrite what a crew member already has (the 2026-08-07 data loss).
    async saveProfileBlanks(values) {
      const COLUMNS = { rank: "rank", location: "location", nationality: "nationality", passportsHeld: "passports_held", visasHeld: "visas_held", bio: "bio" };
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const columns = Object.values(COLUMNS).join(",");
      const { data: row, error: readError } = await client.from("profile").select(columns).eq("user_id", userId).maybeSingle();
      if (readError) throw readError;
      if (!row) throw new Error("Your profile could not be found.");
      const update = {};
      const local = {};
      Object.entries(values).forEach(([key, value]) => {
        const column = COLUMNS[key];
        if (column && !String(row[column] ?? "").trim() && String(value ?? "").trim()) {
          update[column] = value;
          local[key] = value;
        }
      });
      const count = Object.keys(update).length;
      if (!count) return 0;
      const { data, error } = await client.from("profile").update(update).eq("user_id", userId).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Your profile could not be found.");
      window.SeavState?.updateProfile?.(local);
      return count;
    },

    // v609 shared yacht directory (docs/schema-vessel-directory.sql).
    async searchVesselDirectory(query) {
      const client = window.SeavSupabase;
      const safe = String(query || "").replace(/[^\p{L}\p{N} /'.-]/gu, " ").trim();
      if (!client || safe.length < 2) return [];
      const { data, error } = await client
        .from("vessel_directory")
        .select(VESSEL_DIRECTORY_COLUMNS)
        .or(`name.ilike."*${safe}*",imo.eq."${safe}",mmsi.eq."${safe}",official_number.ilike."${safe}"`)
        .order("name")
        .limit(8);
      if (error) throw error;
      return data || [];
    },

    // Facts only: the history holds no user ids.
    async fetchVesselDirectoryHistory(directoryId) {
      const client = window.SeavSupabase;
      if (!client || !directoryId) return [];
      const { data, error } = await client
        .from("vessel_directory_history")
        .select("id,field,old_value,new_value,source,created_at")
        .eq("directory_id", directoryId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data || [];
    },

    // Finds or adds this vessel's directory row and returns its id, or "" when it has
    // no usable number: a name alone is never identity. Any disagreement goes to the
    // admin review list; the crew member's own values are saved regardless.
    async resolveVesselDirectory(vessel) {
      const client = window.SeavSupabase;
      if (!client) return vessel?.directory_id || "";
      const clean = (value) => String(value ?? "").trim();
      const imo = isValidImo(clean(vessel.imo)) ? clean(vessel.imo) : "";
      const mmsi = /^\d{9}$/.test(clean(vessel.mmsi)) ? clean(vessel.mmsi) : "";
      const official = clean(vessel.official_number);
      const flag = clean(vessel.flag);

      const findOne = async (apply) => {
        const { data, error } = await apply(
          client.from("vessel_directory").select(VESSEL_DIRECTORY_COLUMNS)
        ).limit(1);
        if (error) throw error;
        return data?.[0] || null;
      };
      const lookup = async () =>
        (imo && await findOne((q) => q.eq("imo", imo))) ||
        (mmsi && await findOne((q) => q.eq("mmsi", mmsi))) ||
        (official && flag && await findOne((q) => q.ilike("official_number", official).ilike("flag", flag))) ||
        null;

      let entry = vessel.directory_id ? await findOne((q) => q.eq("id", vessel.directory_id)) : null;
      if (!entry) entry = await lookup();
      if (!entry) {
        if (!imo && !mmsi && !(official && flag)) return "";
        const { data, error } = await client
          .from("vessel_directory")
          .insert([{
            name: clean(vessel.name),
            imo: imo || null,
            mmsi: mmsi || null,
            official_number: official || null,
            flag: flag || null,
            call_sign: clean(vessel.call_sign) || null,
            gt: clean(vessel.gt) || null,
            vessel_length: clean(vessel.vessel_length) || null,
            builder: clean(vessel.builder) || null,
            vessel_type: clean(vessel.vessel_type) || null,
            year_built: clean(vessel.year_built) || null
          }])
          .select(VESSEL_DIRECTORY_COLUMNS)
          .single();
        if (error?.code === "23505") {
          // Someone added it a moment ago.
          entry = await lookup();
          if (!entry) return "";
        } else if (error) {
          throw error;
        } else {
          return data.id;
        }
      }

      const flags = VESSEL_DIRECTORY_COMPARED.flatMap(([field, normalise]) => {
        const submitted = clean(vessel[field]);
        const held = clean(entry[field]);
        return submitted && held && normalise(submitted) !== normalise(held)
          ? [{ directory_id: entry.id, field, directory_value: held, submitted_value: submitted.slice(0, 120) }]
          : [];
      });
      for (const flagRow of flags) {
        const { error } = await client.from("vessel_directory_flags").insert([flagRow]);
        if (error && error.code !== "23505") console.warn("[SEA-V] Directory flag failed:", error);
      }
      return entry.id;
    },

    // v595 public profile layout, saved on its own for the same reason.
    async savePublicLayout(layout) {
      if (!["current", "modern"].includes(layout)) throw new Error("Unknown layout.");
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { error } = await client.from("profile").update({ public_layout: layout }).eq("user_id", userId);
      if (error) throw error;
      window.SeavState?.updateProfile?.({ publicLayout: layout });
      return layout;
    },

    // v648: the guide's "Have you worked on a vessel before?" answer, saved
    // on its own so the dashboard can tell experienced crew from green crew.
    async saveCrewPath(path) {
      if (!["yacht", "green"].includes(path)) throw new Error("Unknown path.");
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { error } = await client.from("profile").update({ crew_path: path }).eq("user_id", userId);
      if (error) throw error;
      window.SeavState?.updateProfile?.({ crewPath: path });
      return path;
    },

    // v650: the guide's optional "How did you hear about SEA-V?" answer.
    // One column, private (no anon grant); the admin page sees counts only.
    async saveHeardFrom(value) {
      const allowed = ["instagram", "friend", "training_school", "crew_group", "agency", "search", "other"];
      if (!allowed.includes(value)) throw new Error("Unknown answer.");
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { error } = await client.from("profile").update({ heard_from: value }).eq("user_id", userId);
      if (error) throw error;
      return value;
    },

    // v648: the CV a crew member PUBLISHES for employers (public_cvs). `doc`
    // is the rendered CV model, only what they chose to show. Visitors read
    // it through get_public_cv, which returns nothing while the profile is
    // private.
    async fetchOwnPublishedCv() {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) return null;
      const { data, error } = await client
        .from("public_cvs")
        .select("doc, published_at")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      return data ? { doc: data.doc, publishedAt: data.published_at } : null;
    },

    async publishCv(doc) {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId || !doc) throw new Error("Sign in required.");
      const publishedAt = new Date().toISOString();
      const { error } = await client
        .from("public_cvs")
        .upsert({ user_id: userId, doc, published_at: publishedAt }, { onConflict: "user_id" });
      if (error) throw error;
      return publishedAt;
    },

    async unpublishCv() {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { error } = await client.from("public_cvs").delete().eq("user_id", userId);
      if (error) throw error;
      return true;
    },

    // Visitors (anon). userId comes from get_public_profile.
    async getPublicCv(userId) {
      const client = window.SeavPublicSupabase || window.SeavSupabase;
      if (!client || !userId) return null;
      const { data, error } = await client.rpc("get_public_cv", { p_user_id: String(userId) });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return row?.doc ? { doc: row.doc, publishedAt: row.published_at } : null;
    },

    async saveExpiryReminders(on) {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) throw new Error("Sign in required.");
      const { error } = await client.from("profile").update({ expiry_reminders: !!on }).eq("user_id", userId);
      if (error) throw error;
      window.SeavState?.updateProfile?.({ expiryReminders: !!on });
      return !!on;
    },

    // CV generator draft, one private row per user (docs/schema-cv-drafts.sql,
    // v561). Returns { draft, updatedAt } or null when there is no row yet;
    // throws on a real error so the caller can fall back to the local copy
    // instead of treating "failed" as "empty".
    async fetchCvDraft() {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId) return null;
      const { data, error } = await client
        .from("cv_drafts")
        .select("draft, updated_at")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      return data ? { draft: data.draft || null, updatedAt: data.updated_at || "" } : null;
    },

    async saveCvDraft(draft) {
      const client = window.SeavSupabase;
      const userId = await resolveAuthUserId();
      if (!client || !userId || !draft) return false;
      const result = await runSupabaseWithRetry(() =>
        client
          .from("cv_drafts")
          .upsert({ user_id: userId, draft, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
      );
      // runSupabaseWithRetry returns (not throws) the retry's result.
      if (result?.error) throw result.error;
      return true;
    },

    setBulkHydrateFiles
  };

  
  window.SeavAPI = SeavAPI;
})();
