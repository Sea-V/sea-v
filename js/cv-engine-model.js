// /js/cv-engine.js
(function () {
  "use strict";

  if (!window.SeavData) {
    console.warn("[SEA-V] cv-engine requires seav-data.js");
    return;
  }

  const {
    KEYS,
    MANDATORY_CERTS,
    RECOMMENDED_CERTS,
    isSavedCert,
    formatDatePretty,
    getSpecialistCategoryLabel,
    getOnboardCategoryLabel
  } = window.SeavData;

  const LOGO_SRC = "img/logo.png?v=10";

  function normalizeCode(code) {
    return String(code || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, " ");
  }

  function escapeHtml(str) {
    if (window.Seav?.escapeHtml) return window.Seav.escapeHtml(str);
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  // Plain dates read as local calendar days -- see parseDateOnly in
  // js/seav-data.js (a UTC parse printed the previous day west of the UK).
  const parseDateOnly = window.SeavData?.parseDateOnly || ((value) => new Date(value));

  function formatCvDate(value) {
    if (!value) return "";
    const date = parseDateOnly(value);
    if (Number.isNaN(date.getTime())) return formatDatePretty(value) || value;
    return date.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  }

  function formatCvDateRange(from, to) {
    const start = formatCvDate(from) || "—";
    const end = to ? formatCvDate(to) : "Present";
    return `${start} – ${end}`;
  }

  function formatYear(value) {
    if (!value) return "";
    const date = parseDateOnly(value);
    if (Number.isNaN(date.getTime())) {
      const match = String(value).match(/\d{4}/);
      return match ? match[0] : value;
    }
    return String(date.getFullYear());
  }

  function splitParagraphs(text) {
    return String(text || "")
      .split(/\n\s*\n/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function splitBullets(text) {
    return String(text || "")
      .split(/\n+/)
      .map((part) => part.replace(/^[-•*]\s*/, "").trim())
      .filter(Boolean);
  }

  function sortByDateDesc(items, field) {
    return [...items].sort((a, b) => {
      const da = a[field] ? new Date(a[field]) : new Date(0);
      const db = b[field] ? new Date(b[field]) : new Date(0);
      return db - da;
    });
  }

  function compareVesselsChronologicalDesc(a, b) {
    const aCurrent = !a?.to;
    const bCurrent = !b?.to;
    if (aCurrent !== bCurrent) return aCurrent ? -1 : 1;

    const aEnd = a?.to ? new Date(a.to) : new Date();
    const bEnd = b?.to ? new Date(b.to) : new Date();
    if (!Number.isNaN(aEnd.getTime()) && !Number.isNaN(bEnd.getTime()) && aEnd - bEnd !== 0) {
      return bEnd - aEnd;
    }

    const aStart = a?.from ? new Date(a.from) : new Date(0);
    const bStart = b?.from ? new Date(b.from) : new Date(0);
    return bStart - aStart;
  }

  function getVesselRole(vessel) {
    return String(vessel?.vessel_role || vessel?.role || "").trim();
  }

  function getVesselType(vessel) {
    return String(vessel?.vessel_type || vessel?.type || "").trim();
  }

  function formatVesselSize(vessel) {
    const parts = [];
    const length = vessel?.vessel_length || vessel?.length || vessel?.size || "";
    const gt = vessel?.gt || "";

    if (length) {
      const raw = String(length).trim();
      parts.push(/\bm|meter|metre/i.test(raw) ? raw : `${raw} m`);
    }

    if (gt) {
      const raw = String(gt).trim().replace(/,/g, "");
      if (/\bgt/i.test(raw)) {
        parts.push(raw);
      } else if (/^\d+(\.\d+)?$/.test(raw)) {
        parts.push(`${Number(raw).toLocaleString("en-GB")} GT`);
      } else {
        parts.push(`${raw} GT`);
      }
    }

    return parts.join(" · ");
  }

  function formatVesselMeta(vessel) {
    return [vessel?.program, vessel?.flag, getVesselType(vessel), formatVesselSize(vessel)]
      .map((part) => String(part || "").trim())
      .filter(Boolean)
      .join(" · ");
  }

  function formatVesselSubline(vessel) {
    const length = vessel?.vessel_length || vessel?.length || "";
    const gt = vessel?.gt || "";
    const sizeParts = [];

    if (length) {
      const raw = String(length).trim();
      sizeParts.push(/\bft|m|meter|metre/i.test(raw) ? raw : `${raw} m`);
    }

    if (gt) {
      const raw = String(gt).trim().replace(/,/g, "");
      if (/\bgt/i.test(raw)) {
        sizeParts.push(raw);
      } else if (/^\d+(\.\d+)?$/.test(raw)) {
        sizeParts.push(`${Number(raw).toLocaleString("en-GB")} GT`);
      } else {
        sizeParts.push(`${raw} GT`);
      }
    }

    const lead = sizeParts.length === 2 ? `${sizeParts[0]} / ${sizeParts[1]}` : sizeParts.join(" ");
    const tail = [vessel?.builder, vessel?.program, vessel?.flag, getVesselType(vessel)]
      .map((part) => String(part || "").trim())
      .filter(Boolean);

    const combined = [lead, ...tail].filter(Boolean);
    if (!combined.length) return "";
    return `${combined.join(", ")}.`;
  }

  function formatProfileDob(value) {
    if (!value) return "";
    return formatCvDate(value) || formatDatePretty(value) || value;
  }

  function getReferenceItems(source, draft) {
    const vesselMap = new Map((source.vessels || []).map((v) => [v.id, v.name || ""]));
    return (source.refs || [])
      // Only put verified references in front of employers — a Draft (never
      // sent), "Sent for Verification" (not yet confirmed), or Declined
      // reference has no business appearing on an exported CV as if it
      // vouches for the crew member. See js/references.js for the status
      // lifecycle (Draft -> Sent for Verification -> Verified/Declined).
      .filter((ref) => ref?.name && ref.status === "Verified")
      // v561: and only the ones ticked in the CV generator (default: on).
      .filter((ref) => isChosen(draft, "refs", ref.id))
      .slice(0, 8)
      .map((ref) => ({
        name: ref.name,
        detail: [
          ref.title,
          ref.role,
          ref.vessel || vesselMap.get(ref.vesselId) || "",
          ref.period
        ]
          .filter(Boolean)
          .join(" | "),
        email: ref.email || ""
      }));
  }

  function splitProfileLines(value) {
    return String(value || "")
      .split(/\n+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  // Passports Held moved from a free-text textarea to the profile page's
  // country-chip picker, which stores multiple passports as one comma-joined
  // string (e.g. "United Kingdom, Ireland") rather than one-per-line. This
  // still handles old newline-separated data too, so nothing already saved
  // gets dropped. Visas Held is still a plain textarea, so it stays on
  // splitProfileLines (newline-only) below.
  function splitProfileList(value) {
    return String(value || "")
      .split(/[\n,]+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function certPriority(cert) {
    const code = normalizeCode(cert?.code || "");
    if (code === "STCW A-II/1") return 0;
    if (code === "ENG1") return 1;
    if (code === "PST") return 2;
    if (code === "FPFF") return 3;
    if (code === "EFA") return 4;
    if (code === "PSSR") return 5;
    if (code === "PSA") return 6;
    if (code === "GMDSS") return 7;
    if (code === "STCW A-VI/6-2") return 8;
    if (code === "STCW A-VI/3") return 9;
    if (code === "STCW A-VI/2") return 10;
    if (code === "STCW A-VI/4-1") return 11;
    if (MANDATORY_CERTS.some((item) => normalizeCode(item.code) === code)) return 12;
    return 9;
  }

  function getCertDisplayName(cert) {
    const savedName = String(cert?.name || "").trim();
    if (savedName) return savedName;

    const code = normalizeCode(cert?.code || "");
    const template = [...(MANDATORY_CERTS || []), ...(RECOMMENDED_CERTS || [])].find(
      (item) => normalizeCode(item.code) === code
    );
    if (template?.name) return template.name;

    return String(cert?.code || "").trim() || "Certificate";
  }

  function getPhotoUrl(profile) {
    const photo = profile?.photo;
    if (!photo) return "";
    if (typeof photo === "string") return photo.trim();
    return (
      window.Seav?.getFileDisplayUrl?.(
        photo,
        window.SeavApiCore?.STORAGE_BUCKETS?.PROFILE_PHOTOS || "profile-photos"
      ) || ""
    );
  }

  function buildCvSource(state) {
    const profile = state?.profile || {};
    const vessels = sortByDateDesc(state?.vessels || [], "from").sort(
      compareVesselsChronologicalDesc
    );
    // Mandatory CoC/STCW certificates always appear on the CV regardless
    // of the "Display on CV Generator" checkbox (certificates.html) —
    // that checkbox only controls additional/optional certificates. See
    // 2026-09-22: mandatory certs are NO LONGER force-included. They used to
    // be, on the reasoning that a yacht CV without STCW basics reads as
    // incomplete — but the checkbox that was supposed to be hidden for them
    // never actually was (.modal-check carried `display: flex !important`,
    // which beats the UA's `[hidden] { display: none }`), so the box stayed
    // visible and tickable, the untick saved `show_on_cv = false` correctly,
    // and then this line silently ignored it while the next modal open forced
    // the tick back on. Three of Jack's certs sat in that state. Honouring the
    // tickbox for every cert is the only version where the control means what
    // it says. To restore the old rule, put `!!cert.isMandatory ||` back.
    //
    // v561 (Jack, 2026-10-02): the CV generator is now the ONE place that
    // decides what goes on the CV. Every saved cert is in the source; the
    // per-item choice lives in draft.choices.certs (see isChosen). The old
    // show_on_cv=false values are carried into the draft once by
    // seedChoices(), and the Certificates page no longer shows the tickbox.
    const certs = (state?.certs || []).filter((cert) =>
      typeof isSavedCert === "function" ? isSavedCert(cert) : !!cert?.name
    );
    const specialist = sortByDateDesc(state?.specialistQualifications || [], "dateObtained");
    const onboard = state?.onboardExperiences || [];
    const achievements = state?.achievements || [];
    const navigation = state?.navigationAreas || [];
    const refs = state?.refs || [];
    const hobbies = state?.hobbiesInterests || [];
    // v572: land-based roles — current first, then most recent start.
    const land = [...(state?.landExperiences || [])]
      .filter((entry) => entry?.id && String(entry.role || "").trim())
      .sort((a, b) => {
        if (!!b.isCurrent !== !!a.isCurrent) return b.isCurrent ? 1 : -1;
        return String(b.dateFrom || "").localeCompare(String(a.dateFrom || ""));
      });

    // Sea service summary (Jack's audit, 2026-12): every sea time entry.
    const seatimes = (state?.seatimes || []).filter((entry) => entry && entry.id);

    return { profile, vessels, certs, specialist, onboard, achievements, navigation, refs, hobbies, land, seatimes };
  }

  function getVesselExperience(vessel) {
    return String(vessel?.experience_onboard || vessel?.desc || "").trim();
  }

  function buildAutoBullets(vessel, onboardEntries) {
    const bullets = [];

    onboardEntries
      .filter((entry) => entry.vesselId === vessel.id)
      .slice(0, 4)
      .forEach((entry) => {
        const label = entry.title || getOnboardCategoryLabel(entry.category);
        if (label) {
          bullets.push(entry.description ? `${label}: ${entry.description}` : label);
        }
      });

    if (!bullets.length) {
      const role = getVesselRole(vessel) || "crew member";
      bullets.push(`Served as ${role} aboard ${vessel.name || "yacht"}.`);
    }

    return bullets.slice(0, 5);
  }

  // Starting-point prose paragraph for the per-vessel "experience" editor
  // when the vessel has no saved experience_onboard/desc text yet — a
  // flowing sentence or two, not a bullet fragment, since this text now
  // renders as the CV's main descriptive paragraph for that role.
  function buildAutoExperienceText(vessel, onboardEntries) {
    const role = getVesselRole(vessel) || "crew member";
    const sentences = [`Served as ${role} aboard ${vessel.name || "the yacht"}.`];

    onboardEntries
      .filter((entry) => entry.vesselId === vessel.id)
      .slice(0, 3)
      .forEach((entry) => {
        const label = entry.title || getOnboardCategoryLabel(entry.category);
        if (!label) return;
        sentences.push(entry.description ? `${label}: ${entry.description}` : `${label}.`);
      });

    return sentences.join(" ");
  }

  function getProfileCareerOverview(source) {
    return String(source?.profile?.bio || "").trim();
  }

  function buildFallbackSummary(source) {
    const bits = [];
    if (source.profile.rank) bits.push(source.profile.rank);
    if (source.profile.qualification) bits.push(source.profile.qualification);
    if (source.vessels.length) {
      bits.push(
        `${source.vessels.length} yacht${source.vessels.length === 1 ? "" : "s"} of experience`
      );
    }
    if (bits.length) {
      return `Experienced maritime professional — ${bits.join(" • ")}.`;
    }

    return "";
  }

  function buildAutoSummary(source) {
    const fromProfile = getProfileCareerOverview(source);
    if (fromProfile) return fromProfile;

    return buildFallbackSummary(source);
  }

  function normalizeOverviewText(text) {
    return String(text || "").trim().replace(/\s+/g, " ");
  }

  function shouldUseProfileCareerOverview(draft, source, profileOverview) {
    if (!profileOverview) return false;

    const currentSummary = String(draft?.summary ?? "").trim();
    const syncedBio = String(draft?.profileBioSynced ?? "").trim();

    if (!currentSummary) return true;
    if (normalizeOverviewText(currentSummary) === normalizeOverviewText(profileOverview)) return true;
    if (syncedBio && normalizeOverviewText(currentSummary) === normalizeOverviewText(syncedBio)) {
      return true;
    }
    if (draft?.profileBioSynced === undefined && profileOverview) return true;
    if (draft?.profileBioSynced === undefined && currentSummary === buildFallbackSummary(source)) {
      return true;
    }

    return false;
  }

  function buildAutoHeadline(source) {
    const { qualification, rank } = source.profile;
    if (qualification && rank) return `${rank} · ${qualification}`;
    return qualification || rank || "Maritime Professional";
  }

  function getDefaultSections() {
    return {
      showCerts: true,
      showEducation: true,
      showHighlights: true,
      showContact: true,
      showReferences: true,
      showSeavBranding: true,
      showQrCode: true,
      // v561: finer personal-info switches and the new hobbies block.
      // v562: showNavigation = the one "Navigation: <countries>" line (it
      // replaced the per-passage "Navigation: port, country" milestone lines).
      showDob: true,
      showNationality: true,
      showAvailability: true,
      showNavigation: true,
      showHobbies: true,
      // v572 (Jack, 2026-10-05: "use the current layout to be able to tick
      // to show or not"): qualities block, highlights under each interest,
      // and a land-based experience section.
      showQualities: true,
      showHobbyHighlights: true,
      showLand: true,
      // Site audit 2026-12 (what agents and captains look for first): a sea
      // service table per vessel, expiry dates beside each certificate, and
      // the languages from the profile.
      showSeaService: true,
      showCertExpiry: true,
      showLanguages: true
    };
  }

  /* ---- Per-item CV choices (v561, Jack 2026-10-02) ----------------------
     draft.choices[group][itemId] = true | false. Anything without a stored
     choice uses the group default, so a NEW cert / milestone / hobby shows up
     on the CV automatically (Jack's call). References default to verified
     only, and an unverified one can never be shown (see getReferenceItems). */
  const CHOICE_GROUPS = [
    "certs", "specialist", "achievements", "refs", "hobbies", "countries", "qualities", "land", "seaService"
  ];

  function isChosen(draft, group, id, fallback = true) {
    const stored = draft?.choices?.[group]?.[id];
    return typeof stored === "boolean" ? stored : fallback;
  }

  function emptyChoices() {
    return Object.fromEntries(CHOICE_GROUPS.map((g) => [g, {}]));
  }

  // First run for a draft without choices: carry over the certificates that
  // were unticked on the Certificates page (show_on_cv = false) so nothing
  // that was hidden suddenly reappears on the CV.
  function seedChoices(source) {
    const choices = emptyChoices();
    (source.certs || []).forEach((cert) => {
      if (cert?.id && cert.showOnCv === false) choices.certs[cert.id] = false;
    });
    return choices;
  }

  function normalizeChoices(choices) {
    const next = emptyChoices();
    CHOICE_GROUPS.forEach((g) => {
      const stored = choices?.[g];
      if (stored && typeof stored === "object") {
        Object.entries(stored).forEach(([id, value]) => {
          if (typeof value === "boolean") next[g][id] = value;
        });
      }
    });
    return next;
  }

  // Milestones can be earned more than once (one per vessel); the CV lists a
  // title once, so the choice is keyed by the first record with that title.
  function uniqueAchievements(source) {
    const seen = new Set();
    return (source.achievements || []).filter((item) => {
      const key = String(item?.title || "").trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // v562 (Jack, 2026-10-02): the countries from the Navigation page — both
  // ends of every logged passage — each listed once, A–Z. Choices are keyed
  // by the lower-cased name (countries have no record id); the label keeps
  // the first spelling seen. `count` = passages touching that country.
  function getNavigationCountries(source) {
    const byKey = new Map();
    (source.navigation || []).forEach((area) => {
      const names = new Set(
        [area?.fromCountry, area?.country]
          .map((name) => String(name || "").trim())
          .filter(Boolean)
      );
      names.forEach((name) => {
        const key = name.toLowerCase();
        const entry = byKey.get(key) || { id: key, label: name, count: 0 };
        entry.count += 1;
        byKey.set(key, entry);
      });
    });
    return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
  }

  // What the CV generator lists under each group, in CV order.
  function getChoiceItems(source) {
    const certs = [...(source.certs || [])]
      .sort((a, b) => certPriority(a) - certPriority(b))
      .map((cert) => ({
        id: cert.id,
        label: getCertDisplayName(cert),
        sub: cert.expiry && !cert.noExpiry ? `Expires ${formatCvDate(cert.expiry)}` : ""
      }));
    const specialist = (source.specialist || [])
      .filter((e) => e?.id && String(e.title || "").trim())
      .map((e) => ({ id: e.id, label: e.title, sub: e.issuingBody || "" }));
    const achievements = uniqueAchievements(source).map((a) => ({
      id: a.id,
      label: a.title,
      sub: a.category || ""
    }));
    const refs = (source.refs || [])
      .filter((ref) => ref?.id && ref?.name)
      .map((ref) => {
        const verified = ref.status === "Verified";
        return {
          id: ref.id,
          label: ref.name,
          sub: verified ? ref.title || "" : `${ref.status || "Draft"} — only verified references go on a CV`,
          disabled: !verified,
          fallback: verified
        };
      });
    const hobbies = (source.hobbies || [])
      .filter((h) => h?.id && String(h.title || "").trim())
      .map((h) => ({ id: h.id, label: h.title, sub: "" }));
    const countries = getNavigationCountries(source).map((c) => ({
      id: c.id,
      label: c.label,
      sub: `${c.count} passage${c.count === 1 ? "" : "s"}`
    }));
    // v572: every quality tagged on an interest, a specialist
    // qualification or a land-based role, most-shown first.
    const qualities = getCvQualities(source).map((q) => ({
      id: q.value,
      label: q.label,
      sub: `Shown by ${q.count} ${q.count === 1 ? "item" : "items"}`
    }));
    const land = (source.land || []).map((entry) => ({
      id: entry.id,
      label: [entry.role, entry.employer].filter(Boolean).join(" · "),
      sub: formatCvDateRange(entry.dateFrom, entry.isCurrent ? "" : entry.dateTo)
    }));
    const seaService = getSeaServiceRows(source).map((row) => ({
      id: row.id,
      label: [row.vessel, row.position].filter(Boolean).join(" · "),
      sub: `${row.dateRange} · ${row.total.toLocaleString("en-GB")} logged day${row.total === 1 ? "" : "s"}`
    }));
    return { certs, specialist, achievements, refs, hobbies, countries, qualities, land, seaService };
  }

  function getCvQualities(source) {
    const collect = window.SeavData?.collectCrewQualities;
    if (!collect) return [];
    return collect({
      hobbiesInterests: source.hobbies || [],
      specialistQualifications: source.specialist || [],
      landExperiences: source.land || []
    });
  }

  // Hardcoded to the real production domain rather than window.location —
  // same reasoning as js/seav-share.js's profileShareLine: a CV is exported
  // as a file and opened/scanned somewhere else entirely (printed, emailed,
  // read months later), so it needs a real absolute URL regardless of
  // whether it happened to be generated from localhost during testing.
  // Returns "" (no QR) when the profile isn't actually reachable at that
  // URL yet -- no username, or the public profile toggle is off -- so the
  // CV never ships a QR code that leads nowhere.
  const CV_QR_DOMAIN = "sea-v.com";

  function getCvProfileQrUrl(profile) {
    const username = String(profile?.username || "").trim();
    if (!username || !profile?.publicEnabled) return "";
    return `https://${CV_QR_DOMAIN}/u/${encodeURIComponent(username)}`;
  }

  const CV_TEMPLATE = "seav";

  // One layout, five colour schemes — internal ids stay stable (matching
  // the "cv-color-<id>" CSS classes and the docx colour lookup) while the
  // label shown in the picker carries the fun/on-brand name.
  const CV_TEMPLATES = [
    { id: "seav", label: "Sea-V Original" },
    { id: "ocean-blue", label: "Ocean Blue" },
    { id: "simple-green", label: "Simple Green" },
    { id: "pearl-grey", label: "Pearl Grey" },
    { id: "night-watch", label: "Night Watch" }
  ];

  function isValidTemplate(id) {
    return CV_TEMPLATES.some((t) => t.id === id);
  }

  function createDefaultDraft(source, template = CV_TEMPLATE) {
    const vesselEntries = {};
    source.vessels.forEach((vessel) => {
      vesselEntries[vessel.id] = {
        included: true,
        includeText: true,
        experienceText: getVesselExperience(vessel) || buildAutoExperienceText(vessel, source.onboard)
      };
    });

    const profileOverview = getProfileCareerOverview(source);

    return {
      template: isValidTemplate(template) ? template : CV_TEMPLATE,
      summary: buildAutoSummary(source),
      profileBioSynced: profileOverview,
      headline: buildAutoHeadline(source),
      sections: getDefaultSections(),
      choices: seedChoices(source),
      vessels: vesselEntries,
      vesselOrder: source.vessels.map((v) => v.id),
      updatedAt: new Date().toISOString()
    };
  }

  function syncDraftWithSource(draft, source) {
    const next = {
      ...draft,
      sections: { ...getDefaultSections(), ...(draft.sections || {}) },
      choices: draft.choices ? normalizeChoices(draft.choices) : seedChoices(source),
      vessels: { ...(draft.vessels || {}) },
      vesselOrder: Array.isArray(draft.vesselOrder) ? [...draft.vesselOrder] : []
    };

    const sourceIds = new Set(source.vessels.map((v) => v.id));

    source.vessels.forEach((vessel) => {
      const entry = next.vessels[vessel.id];
      if (!entry) {
        next.vessels[vessel.id] = {
          included: true,
          includeText: true,
          experienceText: getVesselExperience(vessel) || buildAutoExperienceText(vessel, source.onboard)
        };
        next.vesselOrder.unshift(vessel.id);
        return;
      }

      // Migrate drafts saved before the per-vessel box was switched from
      // "CV highlights" bullets to an editable experience-notes paragraph —
      // carry over anything the crew member already customised rather than
      // discarding it.
      if (entry.experienceText === undefined) {
        const legacyBullets = typeof entry.bullets === "string" ? entry.bullets.trim() : "";
        entry.experienceText =
          legacyBullets || getVesselExperience(vessel) || buildAutoExperienceText(vessel, source.onboard);
        // Old drafts auto-set includeBio:false whenever the vessel simply had
        // no saved experience text yet (nothing to show, not a deliberate
        // hide) — that default no longer applies now the box is freely
        // editable. Only honour a stored false as an intentional "hide" when
        // the vessel actually had text at the time, otherwise default on.
        const hadSavedText = Boolean(getVesselExperience(vessel));
        entry.includeText =
          entry.includeBio !== undefined && hadSavedText ? entry.includeBio !== false : true;
        delete entry.bullets;
        delete entry.includeBio;
      }

      // Self-heal drafts that already went through an earlier, buggy version
      // of the migration above (before it distinguished "nothing to show"
      // from "deliberately hidden") and got left with includeText:false. A
      // vessel with no saved experience text has no realistic reason to have
      // its now-editable experience box hidden — that combination can only
      // be a hangover from the old auto-default, never an intentional choice.
      if (entry.includeText === false && !getVesselExperience(vessel)) {
        entry.includeText = true;
      }
    });

    next.vesselOrder = next.vesselOrder.filter((id) => sourceIds.has(id));
    source.vessels.forEach((vessel) => {
      if (!next.vesselOrder.includes(vessel.id)) {
        next.vesselOrder.push(vessel.id);
      }
    });

    const vesselMap = new Map(source.vessels.map((v) => [v.id, v]));
    next.vesselOrder.sort((a, b) =>
      compareVesselsChronologicalDesc(vesselMap.get(a), vesselMap.get(b))
    );

    const profileOverview = getProfileCareerOverview(source);

    if (shouldUseProfileCareerOverview(draft, source, profileOverview)) {
      next.summary = profileOverview;
    } else if (!next.summary) {
      next.summary = buildAutoSummary(source);
    }

    if (profileOverview) {
      next.profileBioSynced = profileOverview;
    }

    if (!next.headline) next.headline = buildAutoHeadline(source);
    next.template = isValidTemplate(next.template) ? next.template : CV_TEMPLATE;

    return next;
  }

  function loadDraft() {
    try {
      const scopedKey = cvDraftStorageKey();
      const raw = localStorage.getItem(scopedKey) || localStorage.getItem(KEYS.CV_DRAFT);
      if (!raw) return null;
      const draft = JSON.parse(raw);
      if (scopedKey !== KEYS.CV_DRAFT && !localStorage.getItem(scopedKey)) {
        localStorage.setItem(scopedKey, JSON.stringify(draft));
      }
      return draft;
    } catch {
      return null;
    }
  }

  function saveDraft(draft) {
    const payload = { ...draft, updatedAt: new Date().toISOString() };
    localStorage.setItem(cvDraftStorageKey(), JSON.stringify(payload));
    return payload;
  }

  function cvDraftStorageKey() {
    const userId = window.SeavAuth?.getUserId?.();
    return userId ? `${KEYS.CV_DRAFT}_${userId}` : KEYS.CV_DRAFT;
  }

  // "Refresh from SEA-V" rebuilds the TEXT (headline, overview, vessel
  // notes) from the records. Since v561 it keeps which sections and items
  // are on the CV — those are deliberate selections, not derived text.
  function resetDraftFromSource(source, template, keep = {}) {
    const draft = createDefaultDraft(source, template);
    if (keep.sections) draft.sections = { ...draft.sections, ...keep.sections };
    if (keep.choices) draft.choices = normalizeChoices(keep.choices);
    return saveDraft(draft);
  }

  function getOrderedVessels(source, draft) {
    const order = draft.vesselOrder?.length
      ? draft.vesselOrder
      : source.vessels.map((v) => v.id);

    const map = new Map(source.vessels.map((v) => [v.id, v]));
    return order
      .map((id) => map.get(id))
      .filter(Boolean)
      .filter((vessel) => draft.vessels?.[vessel.id]?.included !== false)
      .sort(compareVesselsChronologicalDesc);
  }

  function getCertStrip(certs, maxCount = 8) {
    return getCertList(certs, { maxCount, withExpiry: false }).map((item) => item.label);
  }

  /* ---- Certificate expiry on the CV (audit 2026-12) -------------------
     "exp. Mar 2027", "No expiry", or nothing. A medical fitness certificate
     (ENG1, ML5) never shows a date (v579: health data). A certificate read
     from a document with no date ("Date to confirm", v626) shows nothing —
     it cannot honestly claim "No expiry". Month names are fixed, not
     toLocaleDateString: en-GB prints September as "Sept" on newer engines. */
  const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function formatShortMonthYear(value) {
    if (!value) return "";
    const date = parseDateOnly(value);
    if (Number.isNaN(date.getTime())) return "";
    return `${SHORT_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
  }

  function getCertExpiryText(cert) {
    const D = window.SeavData || {};
    if (D.isMedicalFitnessCert?.(cert)) return "";
    if (D.isCertDateToConfirm?.(cert)) return "";
    if (cert?.expiry) {
      const text = formatShortMonthYear(cert.expiry);
      return text ? `exp. ${text}` : "";
    }
    const noExpiry = D.isCertNoExpiry ? D.isCertNoExpiry(cert) : !!cert?.noExpiry;
    return noExpiry ? "No expiry" : "";
  }

  // One entry per certificate (by code, else name). When the same
  // certificate is saved twice (a renewal kept beside the old one), the one
  // with the later expiry wins so the CV shows the current date.
  function getCertList(certs, { maxCount = 100, withExpiry = true } = {}) {
    const byKey = new Map();
    (certs || []).forEach((cert) => {
      const label = getCertDisplayName(cert);
      if (!label) return;
      const key = normalizeCode(cert?.code || label);
      const existing = byKey.get(key);
      if (existing) {
        const a = String(existing.cert?.expiry || "");
        const b = String(cert?.expiry || "");
        if (!(b && a && b > a)) return;
      }
      byKey.set(key, { cert, label });
    });

    return [...byKey.values()]
      .sort((a, b) => certPriority(a.cert) - certPriority(b.cert))
      .slice(0, maxCount)
      .map((item) => ({
        label: item.label,
        expiry: withExpiry ? getCertExpiryText(item.cert) : ""
      }));
  }

  /* ---- Sea service summary (audit 2026-12) -----------------------------
     One row per vessel + position, from the Sea Time entries. Figures are
     the same day buckets the Sea Time page totals (getSeatimeTotals), and
     the total is sea + standby + yard: watchkeeping days are sea days spent
     on watch, so they are shown but never added (v568). Entries not linked
     to a vessel still count, under "Vessel not linked", so the totals row
     matches the site. */
  function getEntryPosition(entry, vesselMap) {
    const own = String(entry?.capacityServed || "").trim();
    if (own) return own;
    return getVesselRole(vesselMap.get(entry?.vesselId));
  }

  function sumSeaDays(entries) {
    const D = window.SeavData || {};
    if (typeof D.getSeatimeTotals === "function") return D.getSeatimeTotals(entries);
    const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const totals = { sea: 0, standby: 0, yard: 0, watchkeeping: 0, total: 0 };
    (entries || []).forEach((e) => {
      totals.sea += n(e.actualSeaServiceDays);
      totals.standby += n(e.standbyServiceDays);
      totals.yard += n(e.yardServiceDays);
      totals.watchkeeping += n(e.watchkeepingDays);
    });
    totals.total = totals.sea + totals.standby + totals.yard;
    return totals;
  }

  function formatSeaServiceRange(from, to, open) {
    const start = formatShortMonthYear(from) || "—";
    const end = open ? "Present" : formatShortMonthYear(to) || "—";
    return `${start} – ${end}`;
  }

  function getSeaServiceRows(source) {
    const vesselMap = new Map((source.vessels || []).map((v) => [v.id, v]));
    const groups = new Map();
    (source.seatimes || []).forEach((entry) => {
      const vessel = vesselMap.get(entry.vesselId);
      const position = getEntryPosition(entry, vesselMap);
      const vesselKey = vessel ? vessel.id : "unlinked";
      const id = `${vesselKey}|${position.toLowerCase()}`;
      const group = groups.get(id) || {
        id,
        vessel: vessel ? String(vessel.name || "").trim() || "Vessel" : "Vessel not linked",
        position,
        entries: []
      };
      group.entries.push(entry);
      groups.set(id, group);
    });

    return [...groups.values()]
      .map((group) => {
        const joined = group.entries.map((e) => String(e.dateJoined || "")).filter(Boolean).sort();
        const left = group.entries.map((e) => String(e.dateLeft || "")).filter(Boolean).sort();
        const open = group.entries.some((e) => e.dateJoined && !e.dateLeft);
        const from = joined[0] || "";
        const to = open ? "" : left[left.length - 1] || "";
        const totals = sumSeaDays(group.entries);
        return {
          id: group.id,
          vessel: group.vessel,
          position: group.position,
          from,
          to,
          open,
          dateRange: formatSeaServiceRange(from, to, open),
          sea: totals.sea,
          standby: totals.standby,
          yard: totals.yard,
          watchkeeping: totals.watchkeeping,
          total: totals.total,
          entries: group.entries
        };
      })
      .sort((a, b) => {
        if (a.open !== b.open) return a.open ? -1 : 1;
        const byEnd = String(b.to || b.from).localeCompare(String(a.to || a.from));
        return byEnd || String(b.from).localeCompare(String(a.from));
      });
  }

  // The CV's table: the chosen rows, plus a totals row over exactly those
  // rows' entries (so with every row ticked it equals the Sea Time page).
  function getSeaServiceSummary(source, draft) {
    const rows = getSeaServiceRows(source).filter((row) => isChosen(draft, "seaService", row.id));
    if (!rows.length) return null;
    const totals = sumSeaDays(rows.flatMap((row) => row.entries));
    return {
      rows: rows.map(({ entries: _entries, ...row }) => row),
      totals: {
        sea: totals.sea,
        standby: totals.standby,
        yard: totals.yard,
        watchkeeping: totals.watchkeeping,
        total: totals.total
      }
    };
  }

  // Free text on the profile ("English (native), Spanish (conversational)").
  // Split on commas and new lines that are not inside brackets.
  function getLanguageList(profile) {
    const text = String(profile?.languages || "").trim();
    if (!text) return [];
    const out = [];
    let depth = 0;
    let current = "";
    for (const ch of text) {
      if (ch === "(" || ch === "[") depth += 1;
      if ((ch === ")" || ch === "]") && depth > 0) depth -= 1;
      if ((ch === "," || ch === "\n" || ch === ";") && depth === 0) {
        if (current.trim()) out.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    if (current.trim()) out.push(current.trim());
    return out;
  }

  function getSpecialistQualificationItems(source, draft) {
    return source.specialist
      .filter((entry) => isChosen(draft, "specialist", entry.id))
      .filter((entry) => {
        const title = String(entry.title || getSpecialistCategoryLabel(entry.category) || "").trim();
        return title.length > 0;
      })
      .map((entry) => ({
        year: formatYear(entry.dateObtained),
        title: entry.title || getSpecialistCategoryLabel(entry.category) || "Qualification",
        org: entry.issuingBody || getSpecialistCategoryLabel(entry.category) || "",
        detail: entry.notes || ""
      }));
  }

  function getHighlightLines(source, draft) {
    const seen = new Set();
    const lines = [];

    const addLine = (line) => {
      const text = String(line || "").trim();
      const key = text.toLowerCase();
      if (!text || seen.has(key)) return;
      seen.add(key);
      lines.push(text);
    };

    // v561: every milestone ticked in the CV generator (no longer "the first
    // four"). v562: the "Navigation: port, country" lines that followed (one
    // per early passage, so the word repeated) moved to their own single
    // line of chosen countries — getNavigationLine.
    uniqueAchievements(source)
      .filter((item) => isChosen(draft, "achievements", item.id))
      .forEach((item) => addLine(item.title));

    return lines;
  }

  function getNavigationCountryNames(source, draft) {
    return getNavigationCountries(source)
      .filter((c) => isChosen(draft, "countries", c.id))
      .map((c) => c.label);
  }

  // v572: each interest is {title, highlights[]}; highlights are
  // "Completed the UTMB CCC (2024)" lines, empty when the switch is off.
  function getHobbyItems(source, draft, { withHighlights = true } = {}) {
    const normalize = window.SeavData?.normalizeHighlights || ((list) => list || []);
    return (source.hobbies || [])
      .filter((h) => String(h?.title || "").trim())
      .filter((h) => isChosen(draft, "hobbies", h.id))
      .map((h) => ({
        title: h.title.trim(),
        highlights: withHighlights
          ? normalize(h.highlights).map((item) => (item.year ? `${item.title} (${item.year})` : item.title))
          : []
      }));
  }

  function getQualityLabels(source, draft) {
    return getCvQualities(source)
      .filter((q) => isChosen(draft, "qualities", q.value))
      .map((q) => q.label);
  }

  function getLandItems(source, draft) {
    return (source.land || [])
      .filter((entry) => isChosen(draft, "land", entry.id))
      .map((entry) => ({
        role: entry.role,
        employer: entry.employer,
        location: entry.location,
        description: entry.description,
        dateRange: formatCvDateRange(entry.dateFrom, entry.isCurrent ? "" : entry.dateTo)
      }));
  }

  function buildCvDocument(source, draft) {
    const sections = { ...getDefaultSections(), ...(draft?.sections || {}) };
    const profile = source.profile;
    const vessels = getOrderedVessels(source, draft).map((vessel) => {
      const entry = draft?.vessels?.[vessel.id] || {};
      const includeText = entry.includeText !== false;
      // Draft experience text is a per-CV override — it starts out equal to
      // the vessel's saved experience_onboard/desc field but can be rewritten
      // here for a specific employer without touching the vessel record.
      const experienceText =
        String(entry.experienceText ?? "").trim() || getVesselExperience(vessel);

      return {
        ...vessel,
        cvRole: getVesselRole(vessel),
        cvMeta: formatVesselMeta(vessel),
        cvDescription: includeText && experienceText ? experienceText : "",
        dateRange: formatCvDateRange(vessel.from, vessel.to)
      };
    });

    const summaryText = String(draft?.summary ?? "").trim() || buildAutoSummary(source);
    const headline =
      String(draft?.headline ?? "").trim() || buildAutoHeadline(source);

    return {
      profile,
      photoUrl: getPhotoUrl(profile),
      template: isValidTemplate(draft?.template) ? draft.template : CV_TEMPLATE,
      headline,
      summaryParagraphs: splitParagraphs(summaryText).length
        ? splitParagraphs(summaryText)
        : summaryText
          ? [summaryText]
          : ["Add a career overview in the CV editor."],
      certStrip: sections.showCerts
        ? getCertStrip(source.certs.filter((c) => isChosen(draft, "certs", c.id)), 100)
        : [],
      // Same certificates as certStrip, with "exp. Mar 2027" / "No expiry"
      // when showCertExpiry is on ("" otherwise).
      certList: sections.showCerts
        ? getCertList(source.certs.filter((c) => isChosen(draft, "certs", c.id)), {
          withExpiry: sections.showCertExpiry !== false
        })
        : [],
      seaService: sections.showSeaService !== false ? getSeaServiceSummary(source, draft) : null,
      languages: sections.showLanguages !== false ? getLanguageList(profile) : [],
      specialistQualifications: sections.showEducation
        ? getSpecialistQualificationItems(source, draft)
        : [],
      highlights: sections.showHighlights ? getHighlightLines(source, { ...draft, sections }) : [],
      references: sections.showReferences ? getReferenceItems(source, draft) : [],
      hobbies: sections.showHobbies
        ? getHobbyItems(source, draft, { withHighlights: sections.showHobbyHighlights !== false })
        : [],
      qualities: sections.showQualities !== false ? getQualityLabels(source, draft) : [],
      landExperience: sections.showLand !== false ? getLandItems(source, draft) : [],
      navigationCountries: sections.showNavigation ? getNavigationCountryNames(source, draft) : [],
      vessels,
      qrUrl: sections.showQrCode ? getCvProfileQrUrl(profile) : "",
      sections
    };
  }


  /* ---- Published CV (audit 2026-12) -------------------------------------
     The doc a crew member publishes to their public profile (public_cvs)
     and that cv.html renders with renderCvHtml. Built from the SAME doc the
     preview shows, but every field is copied by name so nothing the CV does
     not print can leak: no vessel salary / SEA files, no signed storage
     URLs, no private profile fields. The photo is dropped (signed URLs
     expire, and they are private) and `hasPhoto` tells the public page to
     put the public profile photo in `photoUrl`. Referee email addresses are
     left off too: anon may never read sea_references.email. */
  function pickStrings(obj, keys) {
    const out = {};
    keys.forEach((key) => {
      const value = obj?.[key];
      if (value === undefined || value === null || value === "") return;
      out[key] = typeof value === "number" || typeof value === "boolean" ? value : String(value);
    });
    return out;
  }

  function buildPublishedDoc(doc) {
    if (!doc) return null;
    const sections = { ...getDefaultSections(), ...(doc.sections || {}) };
    const p = doc.profile || {};
    const profileKeys = ["name"];
    if (sections.showContact) profileKeys.push("phone", "email", "location");
    if (sections.showDob !== false) profileKeys.push("dob");
    if (sections.showNationality !== false) profileKeys.push("nationality", "passportsHeld", "visasHeld");
    if (sections.showAvailability !== false) profileKeys.push("availability");

    const vesselKeys = [
      "name", "cvRole", "cvMeta", "cvDescription", "dateRange",
      "vessel_length", "length", "gt", "builder", "program", "flag", "vessel_type", "type"
    ];

    const published = {
      publishedVersion: 1,
      template: doc.template || CV_TEMPLATE,
      profile: pickStrings(p, profileKeys),
      photoUrl: "",
      hasPhoto: !!doc.photoUrl,
      headline: String(doc.headline || ""),
      summaryParagraphs: (doc.summaryParagraphs || []).map(String),
      certStrip: (doc.certStrip || []).map(String),
      certList: (doc.certList || []).map((c) => ({ label: String(c.label || ""), expiry: String(c.expiry || "") })),
      specialistQualifications: (doc.specialistQualifications || []).map((q) =>
        pickStrings(q, ["year", "title", "org", "detail"])
      ),
      highlights: (doc.highlights || []).map(String),
      references: (doc.references || []).map((r) => pickStrings(r, ["name", "detail"])),
      hobbies: (doc.hobbies || []).map((h) =>
        typeof h === "string"
          ? { title: h, highlights: [] }
          : { title: String(h.title || ""), highlights: (h.highlights || []).map(String) }
      ),
      qualities: (doc.qualities || []).map(String),
      landExperience: (doc.landExperience || []).map((l) =>
        pickStrings(l, ["role", "employer", "location", "description", "dateRange"])
      ),
      navigationCountries: (doc.navigationCountries || []).map(String),
      seaService: doc.seaService
        ? {
          rows: doc.seaService.rows.map((r) =>
            pickStrings(r, ["vessel", "position", "dateRange", "sea", "standby", "yard", "watchkeeping", "total"])
          ),
          totals: pickStrings(doc.seaService.totals, ["sea", "standby", "yard", "watchkeeping", "total"])
        }
        : null,
      languages: (doc.languages || []).map(String),
      vessels: (doc.vessels || []).map((v) => pickStrings(v, vesselKeys)),
      qrUrl: String(doc.qrUrl || ""),
      sections
    };
    return published;
  }

  // JSON with sorted keys: Postgres jsonb reorders object keys, so a plain
  // JSON.stringify comparison of the stored doc would always "differ".
  function stableStringify(value) {
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
    if (value && typeof value === "object") {
      return `{${Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
        .join(",")}}`;
    }
    return JSON.stringify(value ?? null);
  }

  window.SeavCvModel = {
    normalizeCode, escapeHtml, formatCvDate, formatCvDateRange, formatYear,
    splitParagraphs, splitBullets, sortByDateDesc, compareVesselsChronologicalDesc,
    getVesselRole, getVesselType, formatVesselSize, formatVesselMeta, formatVesselSubline,
    formatProfileDob, getReferenceItems, splitProfileLines, splitProfileList, certPriority, getCertDisplayName,
    getPhotoUrl, buildCvSource, getVesselExperience, buildAutoBullets, buildAutoExperienceText,
    getProfileCareerOverview, buildFallbackSummary, buildAutoSummary, normalizeOverviewText,
    shouldUseProfileCareerOverview, buildAutoHeadline, getDefaultSections, getCvProfileQrUrl,
    createDefaultDraft, syncDraftWithSource, loadDraft, saveDraft, resetDraftFromSource,
    getOrderedVessels, getCertStrip, getSpecialistQualificationItems, getHighlightLines,
    getHobbyItems, getChoiceItems, isChosen, CHOICE_GROUPS,
    getCvQualities, getQualityLabels, getLandItems,
    getNavigationCountries, getNavigationCountryNames,
    getCertList, getCertExpiryText, formatShortMonthYear,
    getSeaServiceRows, getSeaServiceSummary, getLanguageList,
    buildPublishedDoc, stableStringify,
    buildCvDocument, CV_TEMPLATE, CV_TEMPLATES, isValidTemplate, LOGO_SRC
  };
})();