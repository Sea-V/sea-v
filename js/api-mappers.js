// /js/api-mappers.js — Supabase row mappers
(function () {
  "use strict";

  const {
    STORAGE_BUCKETS, getAuthUserId, sanitizeFileForStorage, sanitizeFileArrayForStorage,
    sanitizePhotoForStorage
  } = window.SeavApiCore;

function readPublicEnabledFromRow(p) {
  if (!p || typeof p !== "object") return false;

  const value = p.public_enabled ?? p.is_public ?? p.publicEnabled;

  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value === null || value === undefined) return false;

  const text = String(value).trim().toLowerCase();
  return text === "true" || text === "t" || text === "yes" || text === "1";
}

function mapProfileFromSupabase(p) {
  const firstName = p.first_name || "";
  const lastName = p.last_name || "";
  return {
    id: p.id,
    userId: p.user_id || p.userId || null,
    username: p.username || "",
    firstName,
    lastName,
    // Derived, not a separate saved value — kept for every existing reader
    // of profile.name (get_public_profile RPC, dashboard, CV generator,
    // public profile, share cards, etc.) so none of them needed to change
    // when the Profile form split into First/Last Name (2026-08-05). Falls
    // back to the raw name column for any row a pre-migration client wrote
    // without first_name/last_name populated.
    name: [firstName, lastName].filter(Boolean).join(" ") || p.name || "",
    rank: p.rank || "",
    qualification: p.qualification || "",
    nationality: p.nationality || "",
    dob: p.dob || "",
    // age comes from the get_public_profile() RPC for the public-profile
    // path (p.dob is never present there — anon has no SELECT on it). Owner
    // reads still get real dob and no age; that's fine, the owner's own
    // edit form never needs age.
    age: typeof p.age === "number" ? p.age : null,
    location: p.location || "",
    email: p.email || "",
    phone: p.phone || "",
    passportsHeld: p.passports_held || "",
    visasHeld: p.visas_held || "",
    dischargeBookNumber: p.discharge_book_number || "",
    availability: p.availability || "",
    bio: p.bio || "",
    photo: p.photo || null,
    publicEnabled: readPublicEnabledFromRow(p),
    trbStatus: p.trb_status || "not_started",
    trbTargetQualification: p.trb_target_qualification || "",
    trbNotes: p.trb_notes || "",
    expiryReminders: p.expiry_reminders !== false,
    // Public profile palette (v590). The RPC returns it for visitors; the
    // owner's own row read returns it too.
    publicTheme: p.public_theme || "seav",
    // Public profile layout (v595), same path as the palette.
    publicLayout: p.public_layout || "current",
    // v648, private (owner row only).
    crewPath: p.crew_path || "",
    languages: p.languages || "",
    createdAt: p.created_at || "",
    updatedAt: p.updated_at || ""
  };
}

function mapProfileToSupabase(item) {
  const userId = getAuthUserId() || item.id;
  return {
    id: userId || item.id || "default-profile",
    user_id: userId || item.user_id || item.id || null,
    // null (not "") when unset: the DB unique index on lower(username) only
    // excludes NULL rows, so an empty string would collide across every
    // profile that hasn't set one yet.
    username: item.username ? item.username.toLowerCase() : null,
    first_name: item.firstName || "",
    last_name: item.lastName || "",
    // Kept in sync so existing readers of the name column (see the comment
    // in mapProfileFromSupabase) keep working unchanged.
    name: [item.firstName, item.lastName].filter(Boolean).join(" ") || item.name || "",
    rank: item.rank || "",
    qualification: item.qualification || "",
    nationality: item.nationality || "",
    dob: item.dob || "",
    location: item.location || "",
    email: item.email || "",
    phone: item.phone || "",
    passports_held: item.passportsHeld || "",
    visas_held: item.visasHeld || "",
    discharge_book_number: item.dischargeBookNumber || "",
    availability: item.availability || "",
    bio: item.bio || "",
    photo: sanitizePhotoForStorage(item.photo),
    public_enabled: !!item.publicEnabled,
    trb_status: item.trbStatus || "not_started",
    trb_target_qualification: item.trbTargetQualification || "",
    trb_notes: item.trbNotes || "",
    updated_at: new Date().toISOString(),
    // Only when supplied (v590): SeavAPI.save is also called with partial
    // profiles (username, public toggle), and sending the default there
    // would reset a crew member's chosen palette.
    ...(item.publicTheme ? { public_theme: item.publicTheme } : {}),
    ...(item.publicLayout ? { public_layout: item.publicLayout } : {}),
    // v648: only when the caller carries it (the profile form does), so a
    // partial save never blanks it.
    ...(typeof item.languages === "string" ? { languages: item.languages.trim().slice(0, 300) } : {})
  };
}

  function mapVesselFromSupabase(v) {
  return {
    id: v.id,
    name: v.name || "",
    flag: v.flag || "",
    gt: v.gt || "",

    vessel_length: v.vessel_length || "",
    builder: v.builder || "",

    imo: v.imo || "",
    mmsi: v.mmsi || "",

    official_number: v.official_number || "",
    call_sign: v.call_sign || "",
    year_built: v.year_built || "",
    net_tonnage: v.net_tonnage || "",
    engine_kw: v.engine_kw || "",
    classification_society: v.classification_society || "",

    vessel_role: v.vessel_role || "",
    vessel_type: v.vessel_type || "",

    contract_type: v.contract_type || "",

    program: v.program || "",
    salary: v.salary || "",
    leave_package: v.leave_package || "",
    additional_duties: v.additional_duties || "",

    experience_onboard: v.experience_onboard || "",

    from: v.date_from || "",
    to: v.date_to || "",

    photo: v.photo || null,

    sea_attachment: v.sea_attachment || null,
    // v609: link to the shared yacht directory. Private, no anon grant.
    directory_id: v.directory_id || "",
    sea_addendums: Array.isArray(v.sea_addendums) ? v.sea_addendums : [],

    createdAt: v.created_at || "",
    updatedAt: v.updated_at || ""
  };
}

function mapVesselToSupabase(item) {
  return {
    id: item.id,
    name: item.name || "",
    flag: item.flag || "",
    gt: item.gt || "",
    vessel_length: item.vessel_length || item.length || "",
    builder: item.builder || "",
    imo: item.imo || "",
    mmsi: item.mmsi || "",
    official_number: item.official_number || "",
    call_sign: item.call_sign || "",
    year_built: item.year_built || "",
    net_tonnage: item.net_tonnage || "",
    engine_kw: item.engine_kw || "",
    classification_society: item.classification_society || "",
    vessel_role: item.vessel_role || item.role || "",
    vessel_type: item.vessel_type || item.type || "",
    contract_type: item.contract_type || item.contractType || "",
    program: item.program || "",
    salary: item.salary || "",
    leave_package: item.leave_package || "",
    additional_duties: item.additional_duties || "",
    experience_onboard: item.experience_onboard || item.desc || "",
    date_from: item.from || item.date_from || "",
    date_to: item.to || item.date_to || "",
    photo: sanitizeFileForStorage(item.photo, STORAGE_BUCKETS.VESSEL_PHOTOS),
    sea_attachment: sanitizeFileForStorage(
      item.sea_attachment || item.seaAttachment,
      STORAGE_BUCKETS.VESSEL_DOCUMENTS
    ),
    // Max 10 (vessels_sea_addendums_is_array); each keeps its `label`.
    sea_addendums: sanitizeFileArrayForStorage(
      item.sea_addendums,
      STORAGE_BUCKETS.VESSEL_DOCUMENTS
    ).slice(0, 10),
    // Only when supplied, so a save that does not know the link cannot clear it.
    ...("directory_id" in item ? { directory_id: item.directory_id || null } : {}),
    updated_at: new Date().toISOString()
  };
}

  function mapSeatimeFromSupabase(s) {
    return {
      id: s.id,
      vesselId: s.vessel_id || "",
      flag: s.flag || "",
      gt: s.gt || "",
      imoOfficialNumber: s.imo_official_number || "",
      capacityServed: s.capacity_served || "",
      dateJoined: s.date_joined || "",
      dateLeft: s.date_left || "",
      locationJoined: s.location_joined || "",
      locationLeft: s.location_left || "",
      actualSeaServiceDays: Number(s.actual_sea_service_days || 0),
      standbyServiceDays: Number(s.standby_service_days || 0),
      yardServiceDays: Number(s.yard_service_days || 0),
      watchkeepingDays: Number(s.watchkeeping_days || 0),
      // v586: optional extras (not MCA figures). null = not recorded.
      ownerGuestDays: s.owner_guest_days == null ? null : Number(s.owner_guest_days),
      nauticalMiles: s.nautical_miles == null ? null : Number(s.nautical_miles),
      // v641: MSN 1904 §5.4, an engineer in full charge of the engine-room watch.
      engineWatchFullCharge: !!s.engine_watch_full_charge,
      verificationStatus: s.verification_status || "Logged",
      // v579: the captain's online confirmation (read-only for the member;
      // never sent back by mapSeatimeToSupabase — a DB trigger guards it).
      testimonial: s.testimonial || null,
      testimonialStatus: s.testimonial_status || "",
      notes: s.notes || "",
      attachment: s.attachment || null,
      createdAt: s.created_at || "",
      updatedAt: s.updated_at || ""
    };
  }

  // A blank optional figure stays null ("not recorded"), not 0.
  function optionalCount(value) {
    if (value === "" || value == null) return null;
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function mapSeatimeToSupabase(item) {
    return {
      id: item.id,
      vessel_id: item.vesselId || null,
      flag: item.flag || "",
      gt: item.gt || "",
      imo_official_number: item.imoOfficialNumber || "",
      capacity_served: item.capacityServed || "",
      date_joined: item.dateJoined || "",
      date_left: item.dateLeft || "",
      location_joined: item.locationJoined || "",
      location_left: item.locationLeft || "",
      actual_sea_service_days: Number(item.actualSeaServiceDays || 0),
      standby_service_days: Number(item.standbyServiceDays || 0),
      yard_service_days: Number(item.yardServiceDays || 0),
      watchkeeping_days: Number(item.watchkeepingDays || 0),
      owner_guest_days: optionalCount(item.ownerGuestDays),
      nautical_miles: optionalCount(item.nauticalMiles),
      engine_watch_full_charge: !!item.engineWatchFullCharge,
      verification_status: item.verificationStatus || "Logged",
      notes: item.notes || "",
      attachment: sanitizeFileForStorage(item.attachment, STORAGE_BUCKETS.SEATIME_FILES),
      updated_at: new Date().toISOString()
    };
  }

  function parseJsonField(value) {
    if (!value) return null;
    if (typeof value === "object") return value;
    if (typeof value !== "string") return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  function mapCertFromSupabase(c) {
    return {
      id: c.id,
      code: c.code || "",
      name: c.name || "",
      issued: c.issue_date || "",
      expiry: c.expiry_date || "",
      status: c.status || "",
      issuingAuthority: c.issuing_authority || "",
      trainingProvider: c.training_provider || "",
      certificateNumber: c.certificate_number || "",
      attachment: parseJsonField(c.attachment),
      isMandatory: !!c.is_mandatory,
      isTemplate: !!c.is_template,
      // Defaults to true (matches the DB column default) so certificates
      // saved before this field existed still show on the CV Generator.
      showOnCv: c.show_on_cv !== false,
      noExpiry: !c.expiry_date,
      createdAt: c.created_at || "",
      updatedAt: c.updated_at || ""
    };
  }

  function mapCertToSupabase(item) {
    return {
      id: item.id,
      code: item.code || "",
      name: item.name || "",
      issue_date: item.issued || "",
      expiry_date: item.expiry || "",
      status: item.status || "",
      issuing_authority: item.issuingAuthority || "",
      training_provider: item.trainingProvider || "",
      certificate_number: item.certificateNumber || "",
      attachment: sanitizeFileForStorage(item.attachment, STORAGE_BUCKETS.CERTIFICATE_FILES),
      is_mandatory: !!item.isMandatory,
      is_template: !!item.isTemplate,
      show_on_cv: item.showOnCv !== false,
      updated_at: new Date().toISOString()
    };
  }

  function mapRefFromSupabase(r) {
    return {
      id: r.id,
      name: r.name || "",
      title: r.title || "",
      email: r.email || "",
      vesselId: r.vessel_id || "",
      role: r.role || "",
      period: r.period || "",
      periodFrom: r.period_from || "",
      periodTo: r.period_to || "",
      docType: r.doc_type || "reference",
      text: r.reference_text || "",
      date: r.reference_date || "",
      messageToReferee: r.message_to_referee || "",
      status: r.status || "Draft",
      attachment: r.attachment || null,
      // Owner reads (select("*")) carry the real `verification`, which wins
      // here. Public/anon reads only ever carry `verification_public` (the
      // raw column isn't in their SELECT list at all — see
      // PUBLIC_ARRAY_COLUMNS.sea_references in js/api.js), where cocNumber
      // has been replaced with boolean `true` rather than the real number.
      verification: r.verification || r.verification_public || null,
      createdAt: r.created_at || "",
      updatedAt: r.updated_at || ""
    };
  }

  function mapRefToSupabase(item) {
    return {
      id: item.id,
      name: item.name || "",
      title: item.title || "",
      email: item.email || "",
      vessel_id: item.vesselId || null,
      role: item.role || "",
      period: item.period || "",
      period_from: item.periodFrom || null,
      period_to: item.periodTo || null,
      doc_type: item.docType || "reference",
      reference_text: item.text || "",
      reference_date: item.date || "",
      message_to_referee: item.messageToReferee || "",
      status: item.status || "Draft",
      attachment: sanitizeFileForStorage(item.attachment, STORAGE_BUCKETS.REFERENCE_FILES),
      verification: item.verification || null,
      updated_at: new Date().toISOString()
    };
  }

  function mapTenderFromSupabase(t) {
  return {
    id: t.id,
    name: t.name || "",
    vesselId: t.vessel_id || "",
    type: t.type || "",
    model: t.model || "",
    length: t.length || "",
    engine: t.engine || "",
    capacity: t.capacity || "",
    reg: t.reg || "",
    proficiencyLevel: t.proficiency_level || "",
    desc: t.description || "",
    photo: t.photo || null,
    createdAt: t.created_at || "",
    updatedAt: t.updated_at || ""
  };
}

function mapTenderToSupabase(item) {
  return {
    id: item.id,
    name: item.name || "",
    vessel_id: item.vesselId || null,
    type: item.type || "",
    model: item.model || "",
    length: item.length || "",
    engine: item.engine || "",
    capacity: item.capacity || "",
    reg: item.reg || "",
    proficiency_level: item.proficiencyLevel || "",
    description: item.desc || "",
    photo: sanitizeFileForStorage(item.photo, STORAGE_BUCKETS.TENDER_PHOTOS),
    updated_at: new Date().toISOString()
  };
}

function mapAchievementFromSupabase(a) {
  return {
    id: a.id,
    code: a.code || "",
    title: a.title || "",
    category: a.category || "",
    dashboardSection: a.dashboard_section || "",
    badgeKey: a.badge_key || "",
    badgeFileName: a.badge_file_name || "",
    badgeTier: a.badge_tier || "",
    badgeLabel: a.badge_label || "",
    badgeImage: a.badge_image || "",
    badgeLockedImage: a.badge_locked_image || "",
    vesselId: a.vessel_id || "",
    vessel: a.vessel || "",
    date: a.achievement_date || "",
    status: a.status || "Draft",
    witnessName: a.witness_name || "",
    witnessPosition: a.witness_position || "",
    witnessEmail: a.witness_email || "",
    witnessCocNumber: a.witness_coc_number || "",
    description: a.description || "",
    attachment: a.attachment || null,
    autoAwarded: !!a.auto_awarded,
    // v636: the logged passage a crossing was made on ("" = none).
    navigationAreaId: a.navigation_area_id || "",
    createdAt: a.created_at || "",
    updatedAt: a.updated_at || ""
  };
}

function mapAchievementToSupabase(item) {
  return {
    id: item.id,
    code: item.code || "",
    title: item.title || "",
    category: item.category || "",
    dashboard_section: item.dashboardSection || "",
    badge_key: item.badgeKey || "",
    badge_file_name: item.badgeFileName || "",
    badge_tier: item.badgeTier || "",
    badge_label: item.badgeLabel || "",
    badge_image: item.badgeImage || "",
    badge_locked_image: item.badgeLockedImage || "",
    vessel_id: item.vesselId || null,
    vessel: item.vessel || "",
    achievement_date: item.date || null,
    status: item.status || "Draft",
    witness_name: item.witnessName || "",
    witness_position: item.witnessPosition || "",
    witness_email: item.witnessEmail || "",
    witness_coc_number: item.witnessCocNumber || "",
    description: item.description || "",
    attachment: sanitizeFileForStorage(item.attachment, STORAGE_BUCKETS.ACHIEVEMENT_FILES),
    auto_awarded: !!item.autoAwarded,
    navigation_area_id: item.navigationAreaId || null,
    updated_at: new Date().toISOString()
  };
}

function mapNavigationAreaFromSupabase(n) {
  const toCountry = n.to_country || n.country || "";
  const toPort = n.to_port || n.port || "";
  const toLat = Number(n.to_lat ?? n.lat ?? 0);
  const toLng = Number(n.to_lng ?? n.lng ?? 0);

  return {
    id: n.id,
    country: toCountry,
    port: toPort,
    fromCountry: n.from_country || "",
    fromPort: n.from_port || "",
    fromLat: Number(n.from_lat || 0),
    fromLng: Number(n.from_lng || 0),
    toCountry,
    toPort,
    toLat,
    toLng,
    vesselId: n.vessel_id || "",
    seatimeId: n.seatime_id || "",
    operationType: n.operation_type || "",
    passageName: n.passage_name || "",
    visitedDate: n.visited_date || "",
    departureDate: n.departure_date || n.visited_date || "",
    arrivalDate: n.arrival_date || "",
    lat: toLat,
    lng: toLng,
    waypoints: normalizeWaypoints(n.waypoints),
    note: n.note || "",
    isTidal: !!n.is_tidal,
    passageRole: n.passage_role || "",
    oceanOffshore: !!n.ocean_offshore,
    createdAt: n.created_at || "",
    updatedAt: n.updated_at || ""
  };
}

function normalizeWaypoints(value) {
  let list = value;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((wp) => ({
      lat: Number(wp?.lat),
      lng: Number(wp?.lng),
      label: wp?.label ? String(wp.label) : ""
    }))
    .filter((wp) => Number.isFinite(wp.lat) && Number.isFinite(wp.lng));
}

function mapNavigationAreaToSupabase(item) {
  const toCountry = item.toCountry || item.country || "";
  const toPort = item.toPort || item.port || "";
  const toLat = Number(item.toLat ?? item.lat ?? 0);
  const toLng = Number(item.toLng ?? item.lng ?? 0);

  const payload = {
    id: item.id,
    country: toCountry,
    port: toPort,
    from_country: item.fromCountry || "",
    from_port: item.fromPort || "",
    from_lat: Number(item.fromLat || 0),
    from_lng: Number(item.fromLng || 0),
    to_country: toCountry,
    to_port: toPort,
    to_lat: toLat,
    to_lng: toLng,
    vessel_id: item.vesselId || null,
    operation_type: item.operationType || "",
    passage_name: item.passageName || "",
    visited_date: item.visitedDate || item.departureDate || item.arrivalDate || null,
    departure_date: item.departureDate || null,
    arrival_date: item.arrivalDate || null,
    lat: toLat,
    lng: toLng,
    waypoints: normalizeWaypoints(item.waypoints),
    note: item.note || "",
    is_tidal: !!item.isTidal,
    passage_role: item.passageRole || null,
    ocean_offshore: !!item.oceanOffshore,
    // Always sent, null when unlinked. It used to be added only when set,
    // so clearing the link sent no seatime_id at all and the row kept the
    // old one -- a passage could never be unlinked from its sea time.
    seatime_id: item.seatimeId || null,
    updated_at: new Date().toISOString()
  };

  return payload;
}

function mapSignoffFromSupabase(signoff) {
  const s = signoff || {};
  return {
    confirmed: !!s.confirmed,
    note: s.note || "",
    signatoryName: s.signatory_name || s.signatoryName || "",
    signatoryRank: s.signatory_rank || s.signatoryRank || "",
    signatoryEmail: s.signatory_email || s.signatoryEmail || "",
    cocNumber: s.coc_number || s.cocNumber || "",
    signatureName: s.signature_name || s.signatureName || "",
    signedAt: s.signed_at || s.signedAt || ""
  };
}

function mapSignoffToSupabase(signoff) {
  const s = signoff || {};
  return {
    confirmed: !!s.confirmed,
    note: s.note || "",
    signatory_name: s.signatoryName || "",
    signatory_rank: s.signatoryRank || "",
    signatory_email: s.signatoryEmail || "",
    coc_number: s.cocNumber || "",
    signature_name: s.signatureName || "",
    signed_at: s.signedAt || ""
  };
}

function isImageFileMeta(file) {
  const mime = String(file?.mime || "").toLowerCase();
  if (mime) return mime.startsWith("image/");
  return /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(String(file?.filename || file?.path || ""));
}

// Before v536 an entry held ONE file in `attachment`, usually a photo. It
// is now presented as the first gallery photo (labelled with the entry
// title, since a label is required) and moves into `photos` the next time
// the entry is saved -- see docs/schema-onboard-experiences-photos.sql for
// why there was no data backfill. Documents (PDF) stay in `attachment`.
function mapOnboardExperiencePhotos(row) {
  const photos = Array.isArray(row.photos) ? row.photos : [];
  const attachment = row.attachment || null;
  if (!photos.length && attachment?.path && isImageFileMeta(attachment)) {
    return {
      photos: [{ ...attachment, label: row.title || "Photo", caption: "" }],
      attachment: null
    };
  }
  return { photos, attachment };
}

function mapOnboardExperienceFromSupabase(row) {
  const { photos, attachment } = mapOnboardExperiencePhotos(row);
  return {
    id: row.id,
    vesselId: row.vessel_id || "",
    category: row.category || "",
    title: row.title || "",
    description: row.description || "",
    locationOnboard: row.location_onboard || "",
    positionHeld: row.position_held || "",
    dateFrom: row.date_from || "",
    dateTo: row.date_to || "",
    hours: Number(row.hours || 0),
    isFamiliarisation: !!row.is_familiarisation,
    status: row.status || "Draft",
    signoff: mapSignoffFromSupabase(row.signoff),
    attachment,
    photos,
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

function mapOnboardExperienceToSupabase(item) {
  return {
    id: item.id,
    vessel_id: item.vesselId || null,
    category: item.category || "",
    title: item.title || "",
    description: item.description || "",
    location_onboard: item.locationOnboard || "",
    position_held: item.positionHeld || "",
    date_from: item.dateFrom || null,
    date_to: item.dateTo || null,
    hours: Number(item.hours || 0),
    is_familiarisation: !!item.isFamiliarisation,
    status: item.status || "Draft",
    signoff: mapSignoffToSupabase(item.signoff),
    attachment: sanitizeFileForStorage(item.attachment, STORAGE_BUCKETS.ONBOARD_EXPERIENCE_FILES),
    photos: sanitizeFileArrayForStorage(item.photos, STORAGE_BUCKETS.ONBOARD_EXPERIENCE_FILES).slice(0, 4),
    updated_at: new Date().toISOString()
  };
}

function mapOnboardSkillFromSupabase(row) {
  return {
    id: row.id,
    category: row.category || "",
    skill: row.skill || "",
    rating: row.rating || 0,
    note: row.note || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

function mapOnboardSkillToSupabase(item) {
  return {
    id: item.id,
    category: item.category || "",
    skill: item.skill || "",
    rating: item.rating || 0,
    note: item.note || "",
    updated_at: new Date().toISOString()
  };
}

const SD = () => window.SeavData || {};

function mapHobbyInterestFromSupabase(row) {
  return {
    id: row.id,
    category: SD().normalizeCategoryValue
      ? SD().normalizeCategoryValue(SD().HOBBIES_INTEREST_CATEGORIES, row.category)
      : row.category || "",
    title: row.title || "",
    description: row.description || "",
    dateFrom: row.date_from || "",
    dateTo: row.date_to || "",
    status: row.status || "Published",
    photos: Array.isArray(row.photos) ? row.photos : [],
    years: row.years ?? "",
    highlights: Array.isArray(row.highlights) ? row.highlights : [],
    qualities: Array.isArray(row.qualities) ? row.qualities : [],
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

function mapHobbyInterestToSupabase(item) {
  return {
    id: item.id,
    category: item.category || "",
    title: item.title || "",
    description: item.description || "",
    date_from: item.dateFrom || null,
    date_to: item.dateTo || null,
    status: item.status || "Published",
    photos: sanitizeFileArrayForStorage(item.photos, STORAGE_BUCKETS.HOBBIES_INTEREST_PHOTOS),
    years: item.years === "" || item.years == null ? null : Math.max(0, Math.min(80, parseInt(item.years, 10) || 0)),
    highlights: SD().normalizeHighlights ? SD().normalizeHighlights(item.highlights) : [],
    qualities: SD().normalizeQualities ? SD().normalizeQualities(item.qualities) : [],
    updated_at: new Date().toISOString()
  };
}

function mapSpecialistQualificationFromSupabase(row) {
  return {
    id: row.id,
    category: SD().normalizeCategoryValue
      ? SD().normalizeCategoryValue(SD().SPECIALIST_QUALIFICATION_CATEGORIES, row.category)
      : row.category || "",
    title: row.title || "",
    issuingBody: row.issuing_body || "",
    dateObtained: row.date_obtained || "",
    expiry: row.expiry || "",
    status: row.status || "Self-declared",
    notes: row.notes || "",
    attachment: row.attachment || null,
    photos: Array.isArray(row.photos) ? row.photos : [],
    qualities: Array.isArray(row.qualities) ? row.qualities : [],
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

function mapSpecialistQualificationToSupabase(item) {
  return {
    id: item.id,
    category: item.category || "",
    title: item.title || "",
    issuing_body: item.issuingBody || "",
    date_obtained: item.dateObtained || null,
    expiry: item.expiry || null,
    status: item.status || "Self-declared",
    notes: item.notes || "",
    attachment: sanitizeFileForStorage(item.attachment, STORAGE_BUCKETS.SPECIALIST_QUALIFICATION_FILES),
    // v652: captioned photos, public. Only sent when the caller carries
    // them, so a save from a path that never loaded photos (document
    // reading, CV upload) cannot blank them.
    ...(Array.isArray(item.photos)
      ? { photos: sanitizeFileArrayForStorage(item.photos, STORAGE_BUCKETS.SPECIALIST_QUALIFICATION_FILES).slice(0, 4) }
      : {}),
    qualities: SD().normalizeQualities ? SD().normalizeQualities(item.qualities) : [],
    updated_at: new Date().toISOString()
  };
}

// v572: land-based experience (jobs ashore). attachment = an optional
// reference letter, private (no anon grant). photos (v652) are public.
function mapLandExperienceFromSupabase(row) {
  return {
    id: row.id,
    role: row.role || "",
    employer: row.employer || "",
    location: row.location || "",
    dateFrom: row.date_from || "",
    dateTo: row.date_to || "",
    isCurrent: !!row.is_current,
    description: row.description || "",
    qualities: Array.isArray(row.qualities) ? row.qualities : [],
    attachment: row.attachment || null,
    photos: Array.isArray(row.photos) ? row.photos : [],
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

function mapLandExperienceToSupabase(item) {
  return {
    id: item.id,
    role: item.role || "",
    employer: item.employer || "",
    location: item.location || "",
    date_from: item.dateFrom || null,
    date_to: item.isCurrent ? null : item.dateTo || null,
    is_current: !!item.isCurrent,
    description: item.description || "",
    qualities: SD().normalizeQualities ? SD().normalizeQualities(item.qualities) : [],
    attachment: sanitizeFileForStorage(item.attachment, STORAGE_BUCKETS.LAND_EXPERIENCE_FILES),
    // v652: captioned photos, PUBLIC (the attachment stays private).
    ...(Array.isArray(item.photos)
      ? { photos: sanitizeFileArrayForStorage(item.photos, STORAGE_BUCKETS.LAND_EXPERIENCE_FILES).slice(0, 4) }
      : {}),
    updated_at: new Date().toISOString()
  };
}

function mapPayslipFromSupabase(row) {
  return {
    id: row.id,
    taxYear: row.tax_year || "",
    payPeriod: row.pay_period || "",
    paymentDate: row.payment_date || "",
    employer: row.employer || "",
    vesselId: row.vessel_id || "",
    grossAmount: row.gross_amount ?? "",
    netAmount: row.net_amount ?? "",
    currency: row.currency || "GBP",
    notes: row.notes || "",
    attachment: row.attachment || null,
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

function mapPayslipToSupabase(item) {
  return {
    id: item.id,
    tax_year: item.taxYear || "",
    pay_period: item.payPeriod || "",
    payment_date: item.paymentDate || null,
    employer: item.employer || "",
    vessel_id: item.vesselId || null,
    gross_amount:
      item.grossAmount === "" || item.grossAmount == null
        ? null
        : Number(item.grossAmount),
    net_amount:
      item.netAmount === "" || item.netAmount == null ? null : Number(item.netAmount),
    currency: item.currency || "GBP",
    notes: item.notes || "",
    attachment: sanitizeFileForStorage(item.attachment, STORAGE_BUCKETS.PAYSLIP_FILES),
    updated_at: new Date().toISOString()
  };
}


  window.SeavApiMappers = {
    readPublicEnabledFromRow,
    mapProfileFromSupabase, mapProfileToSupabase,
    mapVesselFromSupabase, mapVesselToSupabase,
    mapSeatimeFromSupabase, mapSeatimeToSupabase,
    mapCertFromSupabase, mapCertToSupabase,
    mapRefFromSupabase, mapRefToSupabase,
    mapTenderFromSupabase, mapTenderToSupabase,
    mapAchievementFromSupabase, mapAchievementToSupabase,
    mapNavigationAreaFromSupabase, mapNavigationAreaToSupabase, normalizeWaypoints,
    mapSignoffFromSupabase, mapSignoffToSupabase,
    mapOnboardExperienceFromSupabase, mapOnboardExperienceToSupabase,
    mapOnboardSkillFromSupabase, mapOnboardSkillToSupabase,
    mapHobbyInterestFromSupabase, mapHobbyInterestToSupabase,
    mapSpecialistQualificationFromSupabase, mapSpecialistQualificationToSupabase,
    mapLandExperienceFromSupabase, mapLandExperienceToSupabase,
    mapPayslipFromSupabase, mapPayslipToSupabase
  };
})();
