// /js/public-profile-sections.js — public CV section renderers
(function () {
  "use strict";

  if (!window.Seav || !window.SeavData || !window.SeavCards) {
    console.warn("[SEA-V] Public profile sections dependencies missing.");
    return;
  }

  const {
    getHobbyInterestCategoryLabel,
    getSpecialistCategoryLabel,
    getReferenceStatus,
    getCertExpiryInfo,
    isSuppressedAdditionalCert,
    isSavedCert,
    ONBOARD_SKILL_CATEGORIES,
    getOnboardSkillCategoryLabel,
    getOnboardSkillRatingLabel
  } = window.SeavData;

  const U = window.SeavPublicProfileUtils || {};
  const {
    LIMITS,
    truncate, setSectionCount, buildShowMoreButton,
    formatNm, getPublicVesselColor, buildPublicNavigationStats,
    getNavigationEndpointMarkers, hasPlottableNavigationData,
    formatExpiryShort, formatDates, formatOnboardDuration,
    isReferenceVerified
  } = U;

  const Seav = window.Seav;

  // Same keyed CARTO URL the Navigation page uses — see js/seav-config.js.
  // public-profile.html loads seav-config.js first, so this resolves for
  // signed-out visitors too.
  const PP_NAV_TILE_URL =
    window.SeavConfig?.CARTO_TILE_URL ||
    "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png";
  const PP_NAV_ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';
  const HI_PHOTO_BUCKET =
    window.SeavApiCore?.STORAGE_BUCKETS?.HOBBIES_INTEREST_PHOTOS ||
    "hobbies-interest-photos";
  // No CERT_FILE_BUCKET here — the public certificate row never links to the
  // attachment file (see js/api.js's certificates PUBLIC_ARRAY_COLUMNS note).

  // Same star glyph as the editable rating widget in js/onboard-experience.js
  // (renderStarButtons) — kept as plain <span> markup here (no <button>, no
  // click handlers) since a stranger viewing a public profile must never be
  // able to interact with someone else's self-assessment.
  const PP_SKILL_STAR_PATH =
    "M12 2.5l2.95 5.98 6.6.96-4.78 4.66 1.13 6.57L12 17.77l-5.9 3.1 1.13-6.57L2.45 9.44l6.6-.96L12 2.5z";

  let ppNavigationChart = null;
  let ppNavigationLayer = null;
  let ppCountryHighlightLayer = null;

  // Whether the "Skills self-assessment" collapsible sub-block is open.
  let ppOnboardSkillsExpanded = false;

  function destroyPublicNavigationChart() {
    if (!ppNavigationChart) return;
    try {
      ppNavigationChart.remove();
    } catch (error) {
      console.warn("[SEA-V] Public nav chart cleanup:", error);
    }
    ppNavigationChart = null;
    ppNavigationLayer = null;
    ppCountryHighlightLayer = null;
  }

  function waitForLeaflet(maxMs = 10000) {
    return new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        if (typeof L !== "undefined") {
          resolve(true);
          return;
        }
        if (Date.now() - started >= maxMs) {
          resolve(false);
          return;
        }
        window.setTimeout(tick, 50);
      };
      tick();
    });
  }

  function whenChartContainerReady(container, callback) {
    const attempt = () => {
      if (!container?.isConnected) return false;
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        callback();
        return true;
      }
      return false;
    };

    if (attempt()) return;

    window.requestAnimationFrame(() => {
      if (attempt()) return;
      window.requestAnimationFrame(() => {
        if (attempt()) return;
        window.setTimeout(callback, 300);
      });
    });
  }

  function settlePublicNavigationChart(bounds) {
    if (!ppNavigationChart) return;

    ppNavigationChart.invalidateSize(true);

    if (bounds.length) {
      ppNavigationChart.fitBounds(L.latLngBounds(bounds), {
        padding: [52, 52],
        maxZoom: 5,
        animate: false
      });
    } else {
      ppNavigationChart.setView([25, 0], 2, { animate: false });
    }
  }

  function paintPublicNavigationChart(stats, vessels, navigationAreas) {
    if (!ppNavigationChart || !ppNavigationLayer) return;

    ppNavigationLayer.clearLayers();

    const H = window.SeavNavigationHelpers;
    if (H?.renderCountryHighlightLayer) {
      // navigationAreas here comes from the public loadPublicData() fetch —
      // camelCase-mapped but not run through H.normalizeNavEntry, so it never
      // gets the name-only port->country backfill that fixed the Iceland/
      // Greenland/Norway/UAE "blank country field" bug on the Navigation
      // page. Without normalizing here too, those same countries would drop
      // out of this overlay again even though the underlying data is fine.
      const normalizedAreas = H.normalizeNavEntry
        ? navigationAreas.map(H.normalizeNavEntry)
        : navigationAreas;
      H.renderCountryHighlightLayer(ppNavigationChart, normalizedAreas, ppCountryHighlightLayer).then(
        (layer) => {
          ppCountryHighlightLayer = layer;
        }
      );
    }

    const bounds = [];
    const routedEntryIds = new Set();

    stats.routes.forEach(({ entry, coords }) => {
      routedEntryIds.add(entry.id);
      const vesselId = entry.vesselId || entry.vessel_id || "";
      const color = getPublicVesselColor(vesselId, vessels);
      const from = entry.fromPort || entry.from_port || "Departure";
      const to = entry.toPort || entry.to_port || entry.port || "Arrival";
      // Same antimeridian handling as the Navigation page (2026-09-26): a
      // Tonga -> New Zealand track steps from -179.8 to +178.9, which Leaflet
      // drew literally -- the long way round the world. Unwrap first, then
      // draw a copy either side so the line survives panning across the date
      // line, exactly as navigation-map.js does. Bounds use only the centre
      // copy, so the chart frames the passage where it actually is.
      const unwrap = H?.unwrapLngs || ((latlngs) => latlngs);
      const unwrapped = unwrap(coords.map((point) => [point[0], point[1]]));
      [-360, 0, 360].forEach((lngOffset) => {
        const line = L.polyline(
          unwrapped.map(([lat, lng]) => [lat, lng + lngOffset]),
          {
            color,
            weight: 2,
            opacity: 0.94,
            lineCap: "round",
            lineJoin: "round"
          }
        );

        // Leaflet writes string tooltips as innerHTML, and port names are free
        // text typed by the profile owner -- escape, or a crafted port name runs
        // script for every visitor (navigation-map.js already escapes its own).
        line.bindTooltip(`${Seav.escapeHtml(from)} → ${Seav.escapeHtml(to)}`, { sticky: true });
        ppNavigationLayer.addLayer(line);
      });
      unwrapped.forEach((coord) => bounds.push(coord));
    });

    navigationAreas.forEach((entry) => {
      if (routedEntryIds.has(entry.id)) return;

      const vesselId = entry.vesselId || entry.vessel_id || "";
      const color = getPublicVesselColor(vesselId, vessels);
      getNavigationEndpointMarkers(entry).forEach(({ coord, label }) => {
        const marker = L.circleMarker(coord, {
          radius: 6,
          color,
          fillColor: color,
          fillOpacity: 0.88,
          weight: 2
        });
        marker.bindTooltip(Seav.escapeHtml(label), { sticky: true });
        ppNavigationLayer.addLayer(marker);
        bounds.push(coord);
      });
    });

    whenChartContainerReady(ppNavigationChart.getContainer(), () => {
      settlePublicNavigationChart(bounds);
      window.setTimeout(() => settlePublicNavigationChart(bounds), 250);
    });
  }

  function mountPublicNavigationMap(container, stats, vessels, navigationAreas) {
    if (!container || typeof L === "undefined") return false;

    destroyPublicNavigationChart();
    container.replaceChildren();

    try {
      ppNavigationChart = L.map(container, {
        center: [25, 0],
        zoom: 2,
        minZoom: 1,
        zoomControl: true,
        attributionControl: true,
        dragging: true,
        scrollWheelZoom: false,
        preferCanvas: true
      });

      L.tileLayer(PP_NAV_TILE_URL, {
        attribution: PP_NAV_ATTRIBUTION,
        maxZoom: 18
      }).addTo(ppNavigationChart);

      ppNavigationLayer = L.layerGroup().addTo(ppNavigationChart);
      paintPublicNavigationChart(stats, vessels, navigationAreas);
      return true;
    } catch (error) {
      console.error("[SEA-V] Public nav chart init failed:", error);
      destroyPublicNavigationChart();
      return false;
    }
  }

  function buildNavigationFallbackList(navigationAreas) {
    const portEntries = [...navigationAreas]
      .filter(
        (item) =>
          item.fromPort ||
          item.toPort ||
          item.port ||
          item.fromCountry ||
          item.toCountry ||
          item.country
      )
      .sort((a, b) => {
        const da = a.visitedDate ? new Date(a.visitedDate) : new Date(0);
        const db = b.visitedDate ? new Date(b.visitedDate) : new Date(0);
        return db - da;
      })
      .slice(0, LIMITS.navigationPorts);

    if (!portEntries.length) {
      return `<div class="muted">Passages logged — add port coordinates in SEA-V to show the chart.</div>`;
    }

    return `
      <div class="public-cv-port-list">
        ${portEntries
          .map((item) => {
            const from = item.fromPort
              ? [item.fromPort, item.fromCountry].filter(Boolean).join(", ")
              : "";
            const to = [item.toPort || item.port, item.toCountry || item.country]
              .filter(Boolean)
              .join(", ");
            const label = from && to ? `${from} → ${to}` : to || from || "Passage";
            return `<div class="public-cv-port-row"><span>${Seav.escapeHtml(label)}</span></div>`;
          })
          .join("")}
      </div>
    `;
  }

  function schedulePublicNavigationChartPaint(container, stats, vessels, navigationAreas) {
    whenChartContainerReady(container, () => {
      mountPublicNavigationMap(container, stats, vessels, navigationAreas);
    });
  }

  // Empty-state block shown for a section with no data instead of hiding it
  // outright — every public-profile section is always rendered now (per
  // Jack's 2026-07-31 request) so the page itself teaches a visiting crew
  // member what to log to build out their profile. The CTA button only
  // renders for `isOwner` (the profile owner previewing their own page) —
  // a stranger viewing someone else's public profile has no use for a link
  // that would just dead-end at a login gate for them, and doesn't need
  // "add yours" copy directed at them.
  // v577 (Jack, 2026-10-06): empty sections are for the OWNER only — a
  // visitor never sees an empty box (each render function hides its section
  // for visitors before reaching here), so this always carries the
  // "Only you can see this" tag.
  function buildEmptyState({ heading, body, ctaLabel, ctaHref, isOwner }) {
    return `
      <div class="public-cv-empty-state">
        ${isOwner ? `<small class="public-cv-empty-owner">Only you can see this</small>` : ""}
        <strong>${Seav.escapeHtml(heading)}</strong>
        <span>${Seav.escapeHtml(body)}</span>
        ${
          isOwner && ctaLabel && ctaHref
            ? `<a class="btn-blue public-cv-empty-cta" href="${Seav.escapeHtml(ctaHref)}">${Seav.escapeHtml(ctaLabel)}</a>`
            : ""
        }
      </div>
    `;
  }

  // Vessel card markup lives in js/seav-cards.js. Every vessel on the public
  // profile gets the same rich "overview" treatment the dashboard reserves
  // for just the current vessel (buildVesselCardFull) rather than the
  // smaller dash-mini-card — vessel history is one of the more attractive
  // parts of a public profile, so it shouldn't look thinner for past boats.
  //
  // 2026-08-05, per Jack: this card only ever renders the vessel's own
  // overview now (photo/stats/experience) — its linked records (originally
  // sea time, tenders, references, onboard experience, Seafarer Awards)
  // render as separate collapsibles directly below it instead, see
  // buildVesselLinkedSections() below. Jack's own words: "the single [sea
  // time] collapsable, onboard experience below the vessel, reference
  // collapsable section below the vessel, the awards collapsable below the
  // vessel, in the rows that they were in before" — a same-day correction to
  // the compact merged-grid version this function used to build.
  // 2026-08-09, per Jack: the Sea Time collapsible was removed entirely —
  // sea time is now private-only. The four remaining collapsibles (Tenders,
  // Onboard Experience, References, Awards) are unchanged.
  function buildVesselCard(v, vessels) {
    return window.SeavCards.buildVesselCardFull(v, {
      photoBucket: window.SeavApiCore?.STORAGE_BUCKETS?.VESSEL_PHOTOS || "vessel-photos",
      vesselColor: getPublicVesselColor(v.id, vessels || [])
    });
  }

  // Generic collapsible shell for one vessel's linked-record section
  // (Tenders / Onboard Experience / References / Awards — Sea Time used to
  // be a fifth entry here too, removed 2026-08-09 per Jack). Reuses the
  // exact same tender-vessel-group CSS the Tenders page's own per-vessel
  // grouping already established (css/pages/tenders.css) rather than
  // inventing a new component. Border is tinted with the vessel's own color
  // (same palette as the vessel-color-dot on the card above and the
  // Navigation map's per-vessel route colors) so a career with several
  // vessels stays visually scannable — per Jack: "i want the respectives
  // colors that border all the sections below the vessel". Hidden entirely
  // (returns "") when this vessel has none of that record type — no empty
  // "Tenders (0)" clutter under every vessel.
  // `stackedBody` disables the base .tender-vessel-group-body's 3-column
  // grid (built for the Tenders page's own mini-cards) — onboard rows,
  // reference quote blocks, and award cards are already full-width
  // flex-column lists in their own right, so nesting one of those single
  // wrapper elements inside a 3-col grid would just squeeze it into the
  // first column at a third of the width. Tenders keeps the grid (its
  // cards were designed for exactly that 3-across layout).
  //
  // No data-pp-more-item here — that attribute drives the vessel-list
  // "Show N more vessels" pagination count (bindExpandToggles in
  // public-profile-utils.js recounts every [data-pp-more-item] descendant
  // inside the hidden block), and it's only meant to mark one element per
  // vessel (the .pp-vessel-block wrapper in renderVessels). Marking every
  // nested collapsible too would inflate that count 6x.
  // sectionType keys a fixed CSS accent class (vessel-linked-section-group--X)
  // to each collapsible — NOT the vessel's own color. Per Jack: these must
  // match the same accent each record type already uses everywhere else on
  // the site (sidebar nav, dashboard card borders, achievement trophy
  // borders) — see .vessel-linked-section-group--* in public-profile.css,
  // which maps each type to its --page-* custom property from
  // css/core/variables.css. An earlier version bordered these in the
  // vessel's own color (getPublicVesselColor) — Jack flagged that as wrong
  // same-day: "the need to match the colors from the page". The vessel's own
  // color is still used elsewhere (the color-dot next to the vessel name,
  // Navigation map routes) — just not here.
  function buildVesselSectionGroup(label, bodyHtml, count, stackedBody = false, sectionType = "") {
    if (!count) return "";
    return `
      <details class="tender-vessel-group vessel-linked-section-group${
        sectionType ? ` vessel-linked-section-group--${sectionType}` : ""
      }">
        <summary class="tender-vessel-group-summary">
          <span class="tender-vessel-group-title">
            <strong>${Seav.escapeHtml(label)}</strong>
          </span>
          <span class="tender-vessel-group-count">${count}</span>
        </summary>
        <div class="tender-vessel-group-body${stackedBody ? " vessel-linked-section-body--stack" : ""}">
          ${bodyHtml}
        </div>
      </details>
    `;
  }

  function buildVesselTenderSection(vesselTenders, vessels) {
    if (!vesselTenders.length) return "";
    const rows = vesselTenders
      .map((t) => window.SeavCards.buildTenderCard(t, vessels).replace(" data-pp-more-item", ""))
      .join("");
    return buildVesselSectionGroup("Tenders", rows, vesselTenders.length, false, "tenders");
  }

  function buildVesselOnboardSection(vesselOnboard, vessels) {
    if (!vesselOnboard.length) return "";
    const rows = vesselOnboard
      .map((entry) =>
        window.SeavCards.buildOnboardRow(entry, vessels, {
          expandable: true,
          hideVesselName: true
        })
      )
      .join("");
    return buildVesselSectionGroup(
      "Onboard Experience",
      `<div class="list">${rows}</div>`,
      vesselOnboard.length,
      true,
      "onboard"
    );
  }

  // Read-only reference "quote card" — same visual language the old
  // top-level References section used (public-cv-ref-block), just without
  // repeating the vessel name in the meta line since it's already the
  // heading one level up now. CoC numbers stay redacted (verification.cocNumber
  // arrives as boolean `true`, never the real number — stripped server-side
  // by the verification_public generated column) per the reinstated privacy
  // rule (see project_seav_public_profile_pii_reversal memory).
  function buildReferenceQuoteBlock(ref) {
    const status = getReferenceStatus(ref);
    // Prefer the periodFrom/periodTo date-range picker (references.js), same
    // as the private References page — the legacy free-text `period` string
    // is only populated for entries saved before that picker existed (or the
    // public column list never carried period_from/period_to at all until
    // 2026-08-06, so every date-range-picker reference silently lost its
    // service period on the public profile even though it was fine on the
    // private page).
    const periodText =
      ref.periodFrom || ref.periodTo ? formatDates(ref.periodFrom, ref.periodTo) : ref.period || "";
    const verification = ref.verification || {};
    const cocNote = verification.cocNumber === true ? "★ CoC on file — hidden for privacy" : "";
    const verifierMeta = [
      verification.rank,
      cocNote,
      verification.signedAt ? formatExpiryShort(verification.signedAt) : ""
    ]
      .filter(Boolean)
      .join(" • ");

    return `
      <div class="public-cv-ref-block">
        <div class="public-cv-ref-top">
          <div>
            <p class="public-cv-ref-name">${Seav.escapeHtml(ref.name || "Referee")}</p>
            <span class="public-cv-verify-badge is-trusted">Verified reference</span>
          </div>
          <span class="public-cv-status-dot is-valid" title="${Seav.escapeHtml(status)}" aria-label="${Seav.escapeHtml(status)}"></span>
        </div>
        <div class="public-cv-ref-meta">
          ${Seav.escapeHtml(ref.title || "—")}
          ${ref.role || periodText ? ` • ${Seav.escapeHtml([ref.role, periodText].filter(Boolean).join(" • "))}` : ""}
        </div>
        <div class="public-cv-ref-quote">“${Seav.escapeHtml(truncate(ref.text, 220))}”</div>
        ${
          verification.signatureName || verifierMeta
            ? `<p class="public-cv-signoff-line">Confirmed by ${Seav.escapeHtml(
                [verification.signatureName, verifierMeta].filter(Boolean).join(" • ")
              )}</p>`
            : ""
        }
      </div>
    `;
  }

  function buildVesselReferenceSection(vesselRefs) {
    if (!vesselRefs.length) return "";
    const rows = vesselRefs.map(buildReferenceQuoteBlock).join("");
    return buildVesselSectionGroup("References", rows, vesselRefs.length, true, "references");
  }

  // Shared badge/title card markup for a single Seafarer Award. hideVesselMeta
  // is always true here — nested one level under the vessel already, so
  // repeating the vessel name on every card would just restate the group
  // heading above it; description (or a generic fallback) is shown instead.
  // 2026-08-22, per Jack: awards render as the Milestones card here too, via
  // the shared SeavCards.buildAwardTile. The old .public-cv-highlight-card
  // markup stays for the in-progress milestones below, which is what that class
  // was really for — the two only ever looked alike because they shared it.
  //
  // hideVesselMeta is gone: the tile always names the vessel (or "Career-wide"),
  // which is the single most useful thing on an employer-facing award. Inside a
  // vessel's own Awards collapsible that repeats the heading one level up, and
  // that is the right trade — the card is also read on its own elsewhere.
  function buildAchievementHighlightCard(item) {
    return window.SeavCards?.buildAwardTile?.(item, [item], { markSelfDeclared: true }) || "";
  }

  function buildVesselAwardsSection(vesselAwards) {
    if (!vesselAwards.length) return "";
    const rows = vesselAwards.map((item) => buildAchievementHighlightCard(item)).join("");
    // Jack 2026-10-03: "Achievements", not "Awards", wherever crew see it.
    // The internal "awards" key / CSS class stays.
    return buildVesselSectionGroup(
      "Achievements",
      `<div class="public-cv-highlight-list public-cv-award-grid">${rows}</div>`,
      vesselAwards.length,
      true,
      "awards"
    );
  }

  // Composes the five per-vessel collapsibles that render below a vessel's
  // own card — see the doc comment on buildVesselCard above for why these
  // moved out of the card's own grid. Order matches Jack's own listed order:
  // onboard experience, references, awards (tenders slotted in first as the
  // other "logbook" record type — sea time used to lead this list too,
  // removed 2026-08-09 per Jack, sea time is private-only now). Each
  // collapsible is bordered in that record TYPE's own fixed site accent
  // (the same color that type already uses everywhere else — sidebar nav,
  // dashboard card borders, achievement trophy borders — via the
  // vessel-linked-section-group--* classes in public-profile.css), not the
  // vessel's own color. Jack flagged an earlier version that used
  // getPublicVesselColor here as wrong, same day: "the need to match the
  // colors from the page". The vessel's own color is still used elsewhere
  // (the color-dot next to the vessel name in buildVesselCard, Navigation
  // map routes) — just not for these borders.
  function buildVesselLinkedSections(vessel, tenders, refs, onboardEntries, achievements, vessels) {
    const vesselTenders = (tenders || []).filter((t) => t.vesselId === vessel.id);
    const vesselRefs = (refs || []).filter((r) => r.vesselId === vessel.id);
    const vesselOnboard = (onboardEntries || []).filter((e) => e.vesselId === vessel.id);
    const vesselAwards = (achievements || []).filter((a) => a.vesselId === vessel.id);

    const sectionsHtml = [
      buildVesselTenderSection(vesselTenders, vessels),
      buildVesselOnboardSection(vesselOnboard, vessels),
      buildVesselReferenceSection(vesselRefs),
      buildVesselAwardsSection(vesselAwards)
    ]
      .filter(Boolean)
      .join("");

    return sectionsHtml ? `<div class="pp-vessel-linked-sections">${sectionsHtml}</div>` : "";
  }

  // Catch-all card for records that carry no vesselId at all (a standalone
  // chase tender, an unlinked onboard entry, a career-wide manual award, or
  // a reference logged without a vessel) — these have nowhere to live once
  // every linked-record type moves under its vessel. Reuses the exact same
  // per-vessel collapsibles a real vessel gets (buildVesselTenderSection
  // etc.) so it reads as one more entry in the list, just without a
  // photo/stats header. Omitted entirely when there's nothing unattached
  // to show.
  function buildUnattachedCard(orphanTenders, orphanOnboard, orphanAchievements, orphanRefs, vessels, options = {}) {
    const hasAny =
      orphanTenders.length ||
      orphanOnboard.length ||
      orphanAchievements.length ||
      orphanRefs.length;
    if (!hasAny) return "";

    const sectionsHtml = [
      buildVesselTenderSection(orphanTenders, vessels),
      buildVesselOnboardSection(orphanOnboard, vessels),
      buildVesselReferenceSection(orphanRefs),
      buildVesselAwardsSection(orphanAchievements)
    ]
      .filter(Boolean)
      .join("");

    return `
      <details class="vessel-history-collapsible" ${options.open ? "open" : ""}>
        <summary class="vessel-history-summary">
          <span class="vessel-history-summary-title">
            <strong>${Seav.escapeHtml(options.title || "Other")}</strong>
            <small>${Seav.escapeHtml(options.note || "Not linked to a specific vessel")}</small>
          </span>
        </summary>
        <div class="vessel-history-collapsible-body">
          <div class="pp-vessel-linked-sections">
            ${sectionsHtml}
          </div>
        </div>
      </details>
    `;
  }

  // v648: per-vessel role progression and "Confirmed by Master", read from
  // the public sea time rows (capacity_served, testimonial_status).
  function vesselRoleLine(vesselId, fallbackRole, seatimes) {
    const roles = [];
    (seatimes || [])
      .filter((s) => s.vesselId === vesselId && String(s.capacityServed || "").trim())
      .sort((a, b) => String(a.dateJoined || "").localeCompare(String(b.dateJoined || "")))
      .forEach((s) => {
        const role = String(s.capacityServed).trim();
        if (roles[roles.length - 1]?.toLowerCase() !== role.toLowerCase()) roles.push(role);
      });
    if (roles.length > 1) return roles.join(" → ");
    return roles[0] || fallbackRole;
  }

  function vesselHasMasterConfirmation(vesselId, seatimes) {
    return (seatimes || []).some((s) => s.vesselId === vesselId && s.testimonialStatus === "Confirmed");
  }

  function renderVessels(vessels, tenders, refs, isOwner, onboardEntries, achievements, seatimes = []) {
    const vesselBox = document.getElementById("ppVesselSnippet");
    const section = document.getElementById("ppVesselSection");
    if (!vesselBox) return;

    const vesselIds = new Set((vessels || []).map((v) => v.id));
    // Onboard experience is self-reported, CV-style — every logged entry is
    // shown on the public profile (no sign-off gate, per Jack 2026-08-09).
    const publicOnboard = (onboardEntries || []).filter(Boolean);
    const manualAchievements = (achievements || []).filter(
      (item) =>
        !item.autoAwarded &&
        (item.status === "Verified" || item.status !== "Declined") &&
        (!item.code || !window.SeavBadges?.getAchievement || !!window.SeavBadges.getAchievement(item.code))
    );
    const verifiedRefs = (refs || []).filter(isReferenceVerified);

    if (!vessels.length) {
      // v577: tenders, onboard experience, references and achievements
      // logged WITHOUT a vessel used to vanish here — the early return came
      // before the "Other" card was built. They now show on their own.
      const unattachedOnly = buildUnattachedCard(
        tenders || [],
        publicOnboard,
        manualAchievements,
        verifiedRefs,
        vessels,
        // The only entry in the list, so open, and not called "Other".
        { open: true, title: "Yacht experience", note: "Not linked to a vessel yet" }
      );
      if (unattachedOnly) {
        vesselBox.innerHTML = `
          ${isOwner ? buildEmptyState({
            heading: "No vessels added yet",
            body: "Add your vessels to show your career history, roles and time onboard. The records below will sit under the right vessel once linked.",
            ctaLabel: "Add a vessel",
            ctaHref: "/vessels.html",
            isOwner
          }) : ""}
          <div class="pp-vessel-full-list pp-vessel-unattached">${unattachedOnly}</div>`;
        setSectionCount("ppVesselCount", 0);
        if (section) section.hidden = false;
        return;
      }
      if (!isOwner) {
        if (section) section.hidden = true;
        return;
      }
      vesselBox.innerHTML = buildEmptyState({
        heading: "No vessel experience yet",
        body:
          "This is the anchor of your profile — add your vessels to show your career history, roles, and time onboard each ship.",
        ctaLabel: "Add a vessel",
        ctaHref: "/vessels.html",
        isOwner
      });
      setSectionCount("ppVesselCount", 0);
      if (section) section.hidden = false;
      return;
    }

    const sorted = [...vessels].sort((a, b) => {
      const da = a.from ? new Date(a.from) : new Date(0);
      const db = b.from ? new Date(b.from) : new Date(0);
      return db - da;
    });

    const visible = sorted.slice(0, LIMITS.vessels);
    const hidden = sorted.slice(LIMITS.vessels);
    const moreId = "ppVesselMore";

    // 2026-08-21, per Jack: each vessel is now a collapsible, the same
    // component the Vessels page uses for its own history list
    // (.vessel-history-collapsible / .vessel-history-summary in
    // css/pages/vessels.css — imported globally via styles.css, so nothing
    // new to define here). Inside it, Jack's 2026-08-05 structure is
    // unchanged: the vessel's own card followed immediately by its Tenders /
    // Onboard Experience / References / Awards collapsibles (Sea Time was a
    // fifth here, removed 2026-08-09 — sea time is private-only).
    //
    // The current vessel opens by default and every other one starts closed.
    // Bodies are still built EAGERLY, unlike the Vessels page's lazy version:
    // a public profile is a document a recruiter skims, prints or Cmd-Fs, and
    // markup that isn't in the DOM does none of those. Vessel photos already
    // carry loading="lazy", which is where the real weight is.
    //
    // Colour follows the Vessels page exactly — the per-vessel colour is on
    // the dot only, never the border. The border stays the shared neutral
    // (--vessel-accent-border), and the four inner collapsibles keep each
    // record TYPE's own site accent, per Jack's 2026-08-05 correction.
    const buildBlock = (v, options = {}) => {
      const isCurrent = window.SeavData.isVesselOpenEnded(v);
      const isOpen = !!options.isOpen;
      const vesselColor = getPublicVesselColor(v.id, vessels || []);
      const role = vesselRoleLine(v.id, String(v.vessel_role || v.role || "").trim(), seatimes);
      const masterConfirmed = vesselHasMasterConfirmation(v.id, seatimes);

      // Role is a free-text field ("Your rank or position on board"), so it
      // can be blank or long — dropped entirely when empty rather than
      // printing a dash, and ellipsised by CSS when it runs on.
      const metaLine = [
        role ? Seav.escapeHtml(role) : "",
        Seav.escapeHtml(formatDates(v.from, v.to)),
        Seav.escapeHtml(formatOnboardDuration(v.from, v.to))
      ]
        .filter(Boolean)
        .join(" &middot; ");

      return `
        <details
          class="vessel-history-collapsible pp-vessel-collapsible"
          data-vessel-id="${Seav.escapeHtml(v.id || "")}"
          data-is-current="${isCurrent ? "1" : "0"}"
          ${isOpen ? "open" : ""}
          ${options.more ? "data-pp-more-item" : ""}
        >
          <summary class="vessel-history-summary">
            ${vesselColor ? `<span class="vessel-color-dot" style="background:${Seav.escapeHtml(vesselColor)}"></span>` : ""}
            <span class="vessel-history-summary-title">
              <strong>${Seav.escapeHtml(v.name || "Unnamed Vessel")}</strong>
              ${metaLine ? `<small class="pp-vessel-summary-meta">${metaLine}</small>` : ""}
            </span>
            ${masterConfirmed ? `<span class="pp-master-badge" title="Sea time on this vessel was confirmed by the Master through SEA-V">✓ Confirmed by Master</span>` : ""}
            <span class="vessel-current-badge vessel-history-summary-badge">${isCurrent ? "Current" : "Previous"}</span>
          </summary>
          <div class="vessel-history-collapsible-body pp-vessel-block">
            ${buildVesselCard(v, vessels)}
            ${buildVesselLinkedSections(v, tenders, verifiedRefs, publicOnboard, manualAchievements, vessels)}
          </div>
        </details>
      `;
    };

    // Most recent vessel with no end date; if the crew member is between
    // jobs and nothing is open-ended, the most recent one overall. Shared
    // with the Vessels page and the Dashboard's single-vessel card via
    // SeavData.getCurrentVessel — written out inline here until 2026-08-21,
    // which is how three pages end up disagreeing about which boat is
    // current. Only ever applied to the visible slice — vessels revealed by
    // "Show N more" stay closed, or expanding that block would dump a wall
    // of open cards on the page.
    const defaultOpenId = window.SeavData.getCurrentVessel(sorted)?.id || "";

    const unattachedHtml = buildUnattachedCard(
      (tenders || []).filter((t) => !t.vesselId || !vesselIds.has(t.vesselId)),
      publicOnboard.filter((e) => !e.vesselId || !vesselIds.has(e.vesselId)),
      manualAchievements.filter((a) => !a.vesselId || !vesselIds.has(a.vesselId)),
      verifiedRefs.filter((r) => !r.vesselId || !vesselIds.has(r.vesselId)),
      vessels
    );

    // Full-width stack, not the small dash-mini-card-grid — every vessel now
    // gets the same wide "overview" card the dashboard reserves for just the
    // current vessel, so a 3-across grid would cramp it badly. The "Other"
    // catch-all always renders after the visible list, never gated behind
    // "Show more vessels" — it isn't part of the vessel pagination unit.
    vesselBox.innerHTML = `
      <div class="pp-vessel-full-list">
        ${visible.map((v) => buildBlock(v, { isOpen: v.id === defaultOpenId })).join("")}
      </div>
      ${
        hidden.length
          ? `<div class="public-cv-more-block pp-vessel-full-list" id="${moreId}" hidden>
              ${hidden.map((v) => buildBlock(v, { more: true })).join("")}
            </div>`
          : ""
      }
      ${hidden.length ? buildShowMoreButton(moreId, hidden.length, "vessels") : ""}
      ${unattachedHtml ? `<div class="pp-vessel-full-list pp-vessel-unattached">${unattachedHtml}</div>` : ""}
    `;

    setSectionCount("ppVesselCount", sorted.length);
    if (section) section.hidden = false;
  }

  async function renderNavigation(navigationAreas, vessels, distanceMap, isOwner) {
    const box = document.getElementById("ppNavigationSnippet");
    const section = document.getElementById("ppNavigationSection");
    if (!box || !section) return;

    destroyPublicNavigationChart();

    if (!navigationAreas.length) {
      if (!isOwner) {
        section.hidden = true;
        return;
      }
      box.innerHTML = buildEmptyState({
        heading: "No passages logged yet",
        body:
          "Add navigation entries to build a visual map of the routes, miles, and countries you've sailed.",
        ctaLabel: "Log a passage",
        ctaHref: "/navigation.html",
        isOwner
      });
      section.hidden = false;
      return;
    }

    const stats = buildPublicNavigationStats(navigationAreas, vessels, distanceMap);
    const canPlotMap = hasPlottableNavigationData(navigationAreas);

    box.innerHTML = `
      <div class="dashboard-navigation-layout">
        <div class="dashboard-navigation-chart-shell">
          <div class="dashboard-navigation-chart" id="ppNavigationChart"></div>
          ${
            !canPlotMap
              ? `<div class="public-profile-navigation-map-note muted">Passage ports logged — map shows once coordinates are available.</div>`
              : ""
          }
        </div>
        <div class="dashboard-navigation-stats">
          <div class="dashboard-navigation-stat">
            <span>Total distance</span>
            <strong>${Seav.escapeHtml(formatNm(stats.totalNm))}</strong>
          </div>
          <div class="dashboard-navigation-stat">
            <span>Passages</span>
            <strong>${Seav.escapeHtml(String(stats.routes.length))}</strong>
          </div>
          <div class="dashboard-navigation-stat">
            <span>Countries</span>
            <strong>${Seav.escapeHtml(String(stats.countries))}</strong>
          </div>
          <div class="dashboard-navigation-stat">
            <span>Vessels</span>
            <strong>${Seav.escapeHtml(String(stats.vessels))}</strong>
          </div>
          <div class="dashboard-navigation-vessel-list">
            ${
              stats.vesselRows.length
                ? stats.vesselRows
                    .map(
                      (row) => `
                  <div class="dashboard-navigation-vessel-row">
                    <i style="background:${Seav.escapeHtml(getPublicVesselColor(row.id, vessels))}"></i>
                    <span>${Seav.escapeHtml(row.name)}</span>
                    <b>${row.passages} / ${row.countries.size} countries</b>
                  </div>
                `
                    )
                    .join("")
                : `<div class="muted">No vessel-linked passages yet.</div>`
            }
          </div>
        </div>
      </div>
      <div class="dashboard-navigation-foot">
        <span>${navigationAreas.length} passage${navigationAreas.length === 1 ? "" : "s"} logged</span>
      </div>
    `;

    section.hidden = false;

    const leafletReady = await waitForLeaflet();
    const container = document.getElementById("ppNavigationChart");
    if (!leafletReady || !container) {
      const chartShell = box.querySelector(".dashboard-navigation-chart-shell");
      if (chartShell) {
        chartShell.innerHTML = `<div class="dashboard-navigation-chart public-profile-navigation-fallback">${buildNavigationFallbackList(navigationAreas)}<p class="muted" style="margin-top:10px;">Map unavailable — passage list shown instead.</p></div>`;
      }
      return;
    }

    schedulePublicNavigationChartPaint(container, stats, vessels, navigationAreas);
  }

  function buildReadOnlyStars(rating) {
    const value = Number(rating) || 0;
    let html = "";
    for (let i = 1; i <= 5; i += 1) {
      const filled = i <= value;
      html += `<span class="public-onboard-skill-star${filled ? " is-filled" : ""}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${PP_SKILL_STAR_PATH}"/></svg></span>`;
    }
    return html;
  }

  function buildSkillRow(entry) {
    const noteHtml = entry.note
      ? `<p class="public-onboard-skill-note">${Seav.escapeHtml(entry.note)}</p>`
      : "";

    return `
      <div class="public-onboard-skill-row">
        <div class="public-onboard-skill-row-top">
          <span class="public-onboard-skill-name">${Seav.escapeHtml(entry.skill)}</span>
          <div class="public-onboard-skill-row-right">
            <div class="public-onboard-skill-stars" role="img" aria-label="${Seav.escapeHtml(
              getOnboardSkillRatingLabel(entry.rating) || `${Number(entry.rating) || 0} out of 5`
            )}">
              ${buildReadOnlyStars(entry.rating)}
            </div>
            <span class="public-onboard-skill-row-label">${Seav.escapeHtml(
              getOnboardSkillRatingLabel(entry.rating)
            )}</span>
          </div>
        </div>
        ${noteHtml}
      </div>
    `;
  }

  function buildSkillCategoryGroup(category, items) {
    return `
      <div class="public-onboard-skill-group">
        <h4 class="public-onboard-skill-group-title">${Seav.escapeHtml(
          getOnboardSkillCategoryLabel(category)
        )}</h4>
        ${items.map(buildSkillRow).join("")}
      </div>
    `;
  }

  // 2026-08-05, per Jack: skills self-assessment now gets its own top-level
  // "Onboard Experience Expanded" card (#ppOnboardSkillsSection in
  // public-profile.html) instead of living tucked inside Specialist
  // Qualifications — onboard experience itself moved into each vessel's own
  // card this same session, but skills self-assessment isn't tied to any one
  // vessel, so it stays career-wide with its own heading rather than being
  // duplicated across every vessel. The inner Skills self-assessment toggle
  // (#ppOnboardSkillsWrap) is unchanged — still its own collapsible list
  // inside that card. Still hidden entirely (not an empty-state CTA) when
  // the profile owner hasn't rated any skills, since this remains a bonus
  // add-on rather than a primary logbook.
  function renderOnboardSkills(skillEntries) {
    const section = document.getElementById("ppOnboardSkillsSection");
    const wrap = document.getElementById("ppOnboardSkillsWrap");
    const body = document.getElementById("ppOnboardSkillsBody");
    const toggle = document.getElementById("ppOnboardSkillsToggle");
    if (!wrap || !body || !toggle) return;

    const entries = skillEntries || [];

    if (!entries.length) {
      if (section) section.hidden = true;
      body.innerHTML = "";
      return;
    }

    const groups = ONBOARD_SKILL_CATEGORIES.map((cat) => ({
      category: cat.value,
      items: entries.filter((entry) => entry.category === cat.value)
    })).filter((group) => group.items.length);

    body.innerHTML = groups
      .map((group) => buildSkillCategoryGroup(group.category, group.items))
      .join("");

    setSectionCount("ppOnboardSkillsCount", entries.length);

    toggle.setAttribute("aria-expanded", ppOnboardSkillsExpanded ? "true" : "false");
    wrap.classList.toggle("is-expanded", ppOnboardSkillsExpanded);
    body.hidden = !ppOnboardSkillsExpanded;
    if (section) section.hidden = false;
  }

  // Single delegated toggle for the whole Skills sub-block (simpler than the
  // per-vessel-group Set used for onboard experience above — there's only
  // ever one collapsible region here).
  document.addEventListener("click", (e) => {
    const toggleBtn = e.target.closest("#ppOnboardSkillsToggle");
    if (!toggleBtn) return;
    e.preventDefault();

    const wrap = document.getElementById("ppOnboardSkillsWrap");
    const body = document.getElementById("ppOnboardSkillsBody");
    if (!wrap || !body) return;

    ppOnboardSkillsExpanded = !ppOnboardSkillsExpanded;
    toggleBtn.setAttribute("aria-expanded", ppOnboardSkillsExpanded ? "true" : "false");
    wrap.classList.toggle("is-expanded", ppOnboardSkillsExpanded);
    body.hidden = !ppOnboardSkillsExpanded;
  });

  function renderHobbiesInterests(entries, isOwner) {
    const box = document.getElementById("ppHobbiesSnippet");
    const section = document.getElementById("ppHobbiesSection");
    if (!box || !section) return;

    const published = entries
      .filter((entry) => entry.status === "Published")
      .sort((a, b) => {
        const da = a.dateFrom ? new Date(a.dateFrom) : new Date(a.updatedAt || 0);
        const db = b.dateFrom ? new Date(b.dateFrom) : new Date(b.updatedAt || 0);
        return db - da;
      });

    if (!published.length) {
      if (!isOwner) {
        section.hidden = true;
        return;
      }
      box.innerHTML = buildEmptyState({
        heading: "No hobbies or interests yet",
        body:
          "A few personal touches help owners and crew agencies get a sense of who you are, not just what you're qualified for.",
        ctaLabel: "Add hobbies & interests",
        ctaHref: "/hobbies-interests.html",
        isOwner
      });
      section.hidden = false;
      return;
    }

    const visible = published.slice(0, LIMITS.hobbies);
    const hidden = published.slice(LIMITS.hobbies);
    const moreId = "ppHobbiesMore";

    box.innerHTML = `
      <div class="pp-interest-list">
        ${visible.map(buildInterestCard).join("")}
        ${
          hidden.length
            ? `<div class="public-cv-more-block pp-interest-list" id="${moreId}" hidden>
                ${hidden.map(buildInterestCard).join("")}
              </div>`
            : ""
        }
      </div>
      ${hidden.length ? buildShowMoreButton(moreId, hidden.length, "interests") : ""}
    `;

    section.hidden = false;
  }

  /* v572 (Jack, 2026-10-05: "a personal side ... pictures, achievements
     within the hobbies"). An interest = up to 3 photos (opening the shared
     photo viewer), title, years, a line about it, its self-declared
     highlights and the qualities it shows. */
  function buildInterestCard(entry) {
    const photos = (entry.photos || [])
      .map((photo) => ({ photo, url: Seav.getFileDisplayUrl(photo, HI_PHOTO_BUCKET) }))
      .filter((item) => item.url)
      .slice(0, 3);
    const years =
      entry.years !== "" && entry.years != null
        ? `${entry.years} year${Number(entry.years) === 1 ? "" : "s"}`
        : "";
    const meta = [getHobbyInterestCategoryLabel(entry.category), years].filter(Boolean).join(" · ");
    const highlights = window.SeavData?.normalizeHighlights?.(entry.highlights) || [];
    const title = entry.title || "Interest";

    const photoHtml = photos.length
      ? `<div class="pp-interest-photos pp-interest-photos--${photos.length}" data-seav-photo-group>
          ${photos
            .map(
              ({ url }, index) => `
                <button type="button" class="pp-interest-photo seav-photo-thumb" data-seav-photo-index="${index}"
                  aria-label="Open photo ${index + 1} of ${Seav.escapeHtml(title)}">
                  <img src="${Seav.escapeHtml(url)}" alt="${Seav.escapeHtml(title)}" loading="lazy" />
                </button>`
            )
            .join("")}
        </div>`
      : "";

    return `
      <article class="pp-interest${photos.length ? "" : " pp-interest--no-photo"}">
        ${photoHtml}
        <div class="pp-interest-body">
          <div class="pp-interest-head">
            <strong class="pp-interest-title">${Seav.escapeHtml(title)}</strong>
            ${meta ? `<small class="pp-interest-meta">${Seav.escapeHtml(meta)}</small>` : ""}
          </div>
          ${entry.description ? `<p class="pp-interest-desc">${Seav.escapeHtml(entry.description)}</p>` : ""}
          ${
            highlights.length
              ? `<div class="seav-highlights">${highlights
                  .map(
                    (item) => `
                      <div class="seav-highlight">
                        <b class="seav-highlight-icon" aria-hidden="true">★</b>
                        <strong>${Seav.escapeHtml(item.title)}</strong>
                        ${item.year ? `<small>${Seav.escapeHtml(item.year)}</small>` : ""}
                        <small class="seav-highlight-tag">Self-declared</small>
                      </div>`
                  )
                  .join("")}</div>`
              : ""
          }
          ${window.SeavQualities?.tagsHtml(entry.qualities) || ""}
        </div>
      </article>
    `;
  }

  /* v572: the Qualities strip — counted across published interests,
     specialist qualifications and land-based roles. Hidden when nothing is
     tagged, so it never shows an empty box. */
  function renderQualities(lists) {
    const box = document.getElementById("ppQualitiesSnippet");
    const section = document.getElementById("ppQualitiesSection");
    if (!box || !section) return;
    const html = window.SeavQualities?.summaryHtml(lists, {
      note: "From interests, qualifications and work ashore"
    }) || "";
    box.innerHTML = html;
    section.hidden = !html;
  }

  /* v572: land-based roles. The reference letter is never fetched here
     (no anon grant on land_experiences.attachment). */
  function renderLandExperience(entries, isOwner) {
    const box = document.getElementById("ppLandSnippet");
    const section = document.getElementById("ppLandSection");
    if (!box || !section) return;

    const sorted = [...(entries || [])]
      .filter((entry) => entry.role)
      .sort((a, b) => {
        if (!!b.isCurrent !== !!a.isCurrent) return b.isCurrent ? 1 : -1;
        return String(b.dateFrom || "").localeCompare(String(a.dateFrom || ""));
      });

    if (!sorted.length) {
      if (!isOwner) {
        section.hidden = true;
        return;
      }
      box.innerHTML = buildEmptyState({
        heading: "No land-based experience yet",
        body: "Work ashore — hospitality, trades, outdoor work — shows how you work and the qualities you'd bring onboard.",
        ctaLabel: "Add a role",
        ctaHref: "/land-experience.html",
        isOwner
      });
      section.hidden = false;
      return;
    }

    const year = (iso) => (iso ? String(iso).slice(0, 4) : "");
    const buildRow = (entry) => {
      const range = entry.isCurrent
        ? `${year(entry.dateFrom) || "—"} – present`
        : [year(entry.dateFrom), year(entry.dateTo)].filter(Boolean).join(" – ");
      const title = [entry.role, entry.employer].filter(Boolean).join(" · ");
      const meta = [range, entry.location].filter(Boolean).join(" · ");
      return `
        <div class="public-cv-mini-row public-cv-mini-row--stacked pp-land-row">
          <div class="public-cv-mini-main">
            <span class="public-cv-mini-title">${Seav.escapeHtml(title)}</span>
            ${meta ? `<span class="public-cv-mini-meta">${Seav.escapeHtml(meta)}</span>` : ""}
            ${entry.description ? `<p class="pp-interest-desc">${Seav.escapeHtml(entry.description)}</p>` : ""}
            ${window.SeavQualities?.tagsHtml(entry.qualities) || ""}
            ${window.SeavPhotoStrip?.buildPhotoStrip(entry.photos || []) || ""}
          </div>
        </div>`;
    };

    const visible = sorted.slice(0, LIMITS.land);
    const hidden = sorted.slice(LIMITS.land);
    const moreId = "ppLandMore";
    box.innerHTML = `
      <div class="public-cv-mini-list">
        ${visible.map(buildRow).join("")}
        ${
          hidden.length
            ? `<div class="public-cv-more-block" id="${moreId}" hidden>${hidden.map(buildRow).join("")}</div>`
            : ""
        }
      </div>
      ${hidden.length ? buildShowMoreButton(moreId, hidden.length, "roles") : ""}
    `;
    section.hidden = false;
  }

  /* Certificates (v563, Jack 2026-10-02: "group the certs as its too much to
     read an understand"). The site's own catalogue has 19 categories, which
     split one crew member's ~20 certs into ~10 tiny boxes; employers read a
     yacht CV in a handful of blocks, so the catalogue categories fold into these.
     Certificates of Competency opens first (what an employer looks for);
     the others stay closed with a count and a status summary, so anything
     expired or expiring is visible without opening a group. */
  // v564 (Jack: "efficient deckhand is a module for oow 3000"): CoC holds
  // LICENCES only; ratings (EDH...), MCA professional exam modules and the
  // engineering steps (AEC, MEOL) are the building blocks towards one, so
  // they get their own group straight after it.
  const PP_CERT_GROUPS = [
    { key: "coc", label: "Certificates of Competency" },
    { key: "modules", label: "Ratings & CoC modules" },
    { key: "stcw", label: "STCW safety & medical" },
    { key: "nav", label: "Navigation & radio" },
    { key: "security", label: "Security" },
    { key: "other", label: "Yachting & other" }
  ];

  // Catalogue category (js/seav-data.js getCertificateCatalogGroups) -> group.
  const PP_CERT_GROUP_BY_CATEGORY = {
    "Certificates of Competency — Deck": "coc",
    "Certificates of Competency — Engineering": "coc",
    "Ratings": "modules",
    "Engineering qualifications": "modules",
    "Professional examination modules (MCA yacht)": "modules",
    "Minimum mandatory (yacht crew)": "stcw",
    "Medical certification (additional)": "stcw",
    "Mandatory Basic Safety (STCW) — combined certificate": "stcw",
    "Advanced STCW": "stcw",
    "Refresher training": "stcw",
    "Passenger operations": "stcw",
    "Health & compliance": "stcw",
    "Navigation & communications": "nav",
    "Security (STCW)": "security"
  };

  // Single certs whose catalogue category is right for the dropdown but not
  // for an employer reading the profile. v564 (Jack: "helm o is an oow
  // module"): HELM Operational is an OOW (Yacht) course and HELM Management
  // its Master-level counterpart — CoC building blocks, not nav/radio tickets.
  const PP_CERT_GROUP_BY_CODE = {
    "HELM-O": "modules",
    "HELM-M": "modules"
  };

  // Certs outside the catalogue (custom names) are placed by their wording.
  function ppCertGroupKey(cert) {
    const code = String(cert?.code || "").trim().toUpperCase();
    if (PP_CERT_GROUP_BY_CODE[code]) return PP_CERT_GROUP_BY_CODE[code];
    const category = window.SeavData?.findCertificateCatalogItem?.(cert?.code)?.group || "";
    if (PP_CERT_GROUP_BY_CATEGORY[category]) return PP_CERT_GROUP_BY_CATEGORY[category];
    if (category) return "other";
    const text = `${cert?.name || ""} ${cert?.code || ""}`;
    if (/security|\bsso\b|pdsd|isps/i.test(text)) return "security";
    if (/module|\bedh\b|deck ?hand|rating|\baec\b|meol|examination|\bexam\b|\bhelm\b/i.test(text)) return "modules";
    if (/gmdss|ecdis|radar|arpa|radio/i.test(text)) return "nav";
    if (/competency|\bcoc\b|officer of the watch|\boow\b|chief mate|master|engineer/i.test(text)) return "coc";
    if (/stcw|\beng1\b|medical|first aid|fire|survival|pssr/i.test(text)) return "stcw";
    return "other";
  }

  // "All valid" unless something is expired or expiring; uses the same
  // getCertExpiryInfo the rows use, so the summary can never disagree.
  function ppCertGroupStatus(certs) {
    // Medical fitness certs never count: "1 expired" would reveal it.
    const isMedical = window.SeavData?.isMedicalFitnessCert || (() => false);
    const badges = certs
      .filter((cert) => !isMedical(cert) && !window.SeavData.isCertDateToConfirm?.(cert))
      .map((cert) => getCertExpiryInfo(cert.noExpiry ? "" : cert.expiry).badge);
    const expired = badges.filter((b) => b === "Expired").length;
    const soon = badges.filter((b) => b === "Expires Soon").length;
    if (expired) return { text: `${expired} expired`, pill: "pill-expired" };
    if (soon) return { text: `${soon} expiring soon`, pill: "pill-warning" };
    return { text: "All valid", pill: "pill-valid" };
  }

  function renderCertificates(certs, isOwner) {
    const box = document.getElementById("ppCertSnippet");
    const section = document.getElementById("ppCertSection");
    if (!box || !section) return;

    // v648: the same certificate saved twice (same name or code, same
    // expiry) shows once — scanned copies often created duplicates (v627).
    const seenCerts = new Set();
    const saved = (certs || []).filter((cert) => {
      if (!(isSavedCert(cert) && (cert.name || cert.code) && !isSuppressedAdditionalCert(cert))) return false;
      const key = [String(cert.code || cert.name || "").trim().toLowerCase(), cert.noExpiry ? "none" : String(cert.expiry || "")].join("|");
      if (seenCerts.has(key)) return false;
      seenCerts.add(key);
      return true;
    });

    if (!saved.length) {
      if (!isOwner) {
        section.hidden = true;
        return;
      }
      box.innerHTML = buildEmptyState({
        heading: "No certificates recorded yet",
        body:
          "Add your CoC and STCW certificates so recruiters can see your compliance status at a glance.",
        ctaLabel: "Add a certificate",
        ctaHref: "/certificates.html",
        isOwner
      });
      section.hidden = false;
      return;
    }

    // Most urgent first inside each group (expired / expiring at the top).
    const isMedical = window.SeavData?.isMedicalFitnessCert || (() => false);
    const sortExpiry = (cert) => (isMedical(cert) || cert.noExpiry ? "" : cert.expiry);
    const sorted = [...saved].sort((a, b) => {
      const infoA = getCertExpiryInfo(sortExpiry(a));
      const infoB = getCertExpiryInfo(sortExpiry(b));
      return infoA.sortValue - infoB.sortValue;
    });

    const byGroup = new Map(PP_CERT_GROUPS.map((g) => [g.key, []]));
    sorted.forEach((cert) => byGroup.get(ppCertGroupKey(cert)).push(cert));
    const groups = PP_CERT_GROUPS.filter((g) => byGroup.get(g.key).length);
    // The first non-empty group opens (normally Certificates of Competency).
    const openKey = groups[0]?.key;

    box.innerHTML = `
      <div class="pp-cert-groups">
        ${groups
          .map((group) => {
            const list = byGroup.get(group.key);
            const status = ppCertGroupStatus(list);
            return `
              <details class="pp-cert-group"${group.key === openKey ? " open" : ""}>
                <summary class="pp-cert-group-summary">
                  <strong class="pp-cert-group-title">${Seav.escapeHtml(group.label)}</strong>
                  <small class="pp-cert-group-count">${list.length}</small>
                  <small class="cert-status-pill ${status.pill}">${Seav.escapeHtml(status.text)}</small>
                </summary>
                <div class="pp-cert-group-body">
                  ${list.map((cert) => window.SeavCards.buildCertRow(cert, { hideDates: isMedical(cert) }).replace(" data-pp-more-item", "")).join("")}
                </div>
              </details>`;
          })
          .join("")}
      </div>
    `;

    setSectionCount("ppCertCount", saved.length);
    section.hidden = false;
  }

  function renderSpecialistQualifications(entries, isOwner) {
    const box = document.getElementById("ppSpecialistSnippet");
    const section = document.getElementById("ppSpecialistSection");
    if (!box || !section) return;

    const sorted = entries
      .filter((entry) => entry.title)
      .sort((a, b) => {
        if (a.status === "Verified" && b.status !== "Verified") return -1;
        if (b.status === "Verified" && a.status !== "Verified") return 1;
        return 0;
      });

    if (!sorted.length) {
      if (!isOwner) {
        section.hidden = true;
        return;
      }
      box.innerHTML = buildEmptyState({
        heading: "No specialist qualifications yet",
        body:
          "Add skills beyond maritime tickets — diving, water sports instructing, wine, massage, languages — and the qualities they show.",
        ctaLabel: "Add a qualification",
        ctaHref: "/specialist-qualifications.html",
        isOwner
      });
      section.hidden = false;
      return;
    }

    const visible = sorted.slice(0, LIMITS.specialist);
    const hidden = sorted.slice(LIMITS.specialist);
    const moreId = "ppSpecialistMore";

    const buildCard = (entry, moreAttr) =>
      window.SeavCards.buildSpecialistRow(entry, {
        variant: "public",
        categoryLabel: getSpecialistCategoryLabel,
        formatExpiry: formatExpiryShort,
        moreAttr
      });

    box.innerHTML = `
      <div class="public-cv-mini-list">
        ${visible.map((entry) => buildCard(entry, false)).join("")}
        ${
          hidden.length
            ? `<div class="public-cv-more-block" id="${moreId}" hidden>
                ${hidden.map((entry) => buildCard(entry, true)).join("")}
              </div>`
            : ""
        }
      </div>
      ${hidden.length ? buildShowMoreButton(moreId, hidden.length, "skills") : ""}
    `;

    section.hidden = false;
  }

  // Compact in-progress card for the public profile — badge + title + short
  // line, plus a real progress bar underneath, since "how far along" is the
  // whole point of this list. certGroupKey is used as the title (not the raw
  // achievement title) so a cert split across multiple catalog definitions
  // — currently only OOW Yachts <3000GT — reads as one certificate, not
  // its internal sub-badge name.
  // v635: a ticket is a tracker row, so no medal art here any more.
  function buildInProgressHighlightCard(entry) {
    const title = entry.certGroupKey;

    return `
      <article class="public-cv-highlight-card public-cv-inprogress-card is-tracker">
        <div class="public-cv-highlight-body">
          <p class="public-cv-highlight-title">${Seav.escapeHtml(title)}</p>
          <p class="public-cv-highlight-desc">${Seav.escapeHtml(entry.label || "")}</p>
          <div class="ach-progress-bar" role="progressbar" aria-label="${Seav.escapeHtml(`${title} progress`)}" aria-valuenow="${entry.percent}" aria-valuemin="0" aria-valuemax="100">
            <span style="width: ${entry.percent}%"></span>
          </div>
        </div>
      </article>
    `;
  }

  // 2026-08-05, per Jack: the public profile's Milestones section no longer
  // shows every earned Deck Progression badge — just what's currently being
  // worked toward (window.SeavData.getInProgressCertGroups(), the same pure
  // function the Dashboard widget uses via achievements-engine.js — see
  // js/seav-data.js) plus Seafarer Awards. public-profile.html never loads
  // achievements-engine.js or window.SeavState (it fetches its own local
  // seatimes/vessels/certs/navigationAreas, see js/public-profile.js), so
  // this calls the shared seav-data.js function directly with that locally-
  // fetched data — same source of truth, no duplicated calculation logic.
  // `context` = { seatimes, certs, navigationAreas } (vessels is already a
  // separate param every other section here takes).
  function renderAchievements(achievements, vessels, isOwner, context) {
    const box = document.getElementById("ppAchievementSnippet");
    const section = document.getElementById("ppAchievementSection");
    if (!box || !section) return;

    // Cross-check against the live badge catalog, same as the private
    // Milestones page (js/achievements.js groupEarnedByCode) — a crew
    // member's older records can still reference a badge code that was
    // later pruned from js/seav-badges.js (see
    // project_seav_badges_pruned_to_real_milestones). Without this check
    // those pruned badges would keep showing here even though they no
    // longer appear anywhere on the private dashboard.
    const approved = achievements.filter(
      (item) =>
        (item.status === "Verified" ||
          item.status === "Self-declared" ||
          (item.status !== "Declined" && item.autoAwarded)) &&
        (!item.code || !window.SeavBadges?.getAchievement || !!window.SeavBadges.getAchievement(item.code))
    );

    const earnedCodes = new Set(approved.map((item) => item.code).filter(Boolean));
    const deckDefinitions = (window.SeavBadges?.listAchievements?.() || []).filter(
      (definition) => definition.approvalRequired === false
    );
    const inProgress = (
      window.SeavData?.getInProgressCertGroups?.({
        definitions: deckDefinitions,
        earnedCodes,
        context: {
          seatimes: context?.seatimes || [],
          vessels: vessels || [],
          certs: context?.certs || [],
          navigationAreas: context?.navigationAreas || []
        }
      }) || []
    )
      .map((entry) => ({ ...entry, full: window.SeavBadges?.getAchievementWithBadge?.(entry.primaryCode) }))
      .filter((entry) => entry.full);

    // 2026-08-05, per Jack: Seafarer Awards (manual, always vessel-linked
    // achievements — crossings etc.) now live inside each vessel's own card
    // (see js/seav-cards.js buildVesselCardFull) instead of grouped here a
    // second time. This section is just the career-wide "what's currently
    // being worked toward" list — nothing here is tied to one vessel, so it
    // stays in the Credentials zone rather than moving into a vessel card.
    if (!inProgress.length) {
      if (!isOwner) {
        section.hidden = true;
        return;
      }
      // This section has no static <h3> in the HTML (unlike the others) —
      // the header is normally built inline below along with the content, so
      // the empty state has to include it too rather than relying on markup
      // that isn't there.
      box.innerHTML = `
        <div class="dashboard-card-headline">
          <h3><span class="public-profile-section-icon" data-pp-icon="achievements" aria-hidden="true"></span>Milestones</h3>
        </div>
        ${buildEmptyState({
          heading: "No milestones in progress",
          body:
            "Career-wide certificate progress will show up here once there's sea time or navigation logged toward it.",
          ctaLabel: "View milestones",
          ctaHref: "/achievements.html",
          isOwner
        })}
      `;
      // populateSectionIcons() in public-profile.js runs once after every
      // section has rendered and fills in every [data-pp-icon] element on
      // the page, including this one — no separate call needed here.
      section.hidden = false;
      return;
    }

    const visibleInProgress = inProgress.slice(0, LIMITS.achievements);
    const hiddenInProgress = inProgress.slice(LIMITS.achievements);
    const inProgressMoreId = "ppAchievementInProgressMore";

    box.innerHTML = `
      <div class="dashboard-card-headline">
        <h3><span class="public-profile-section-icon" data-pp-icon="achievements" aria-hidden="true"></span>Milestones</h3>
        <span class="public-profile-section-count" id="ppAchievementCount" hidden></span>
      </div>
      <p class="public-profile-section-note">What this crew member is currently working toward — a bar shows progress made, not that the qualification is held. Seafarer Achievements (crossings, etc.) are shown under the vessel they were earned on.</p>

      <div class="public-cv-highlight-list">
        ${visibleInProgress.map((entry) => buildInProgressHighlightCard(entry)).join("")}
      </div>
      ${
        hiddenInProgress.length
          ? `<div class="public-cv-more-block public-cv-highlight-list" id="${inProgressMoreId}" hidden>
              ${hiddenInProgress.map((entry) => buildInProgressHighlightCard(entry)).join("")}
            </div>
            ${buildShowMoreButton(inProgressMoreId, hiddenInProgress.length, "highlights")}`
          : ""
      }
    `;

    setSectionCount("ppAchievementCount", inProgress.length);
    section.hidden = false;
  }


  window.SeavPublicProfileSections = {
    buildVesselCard,
    renderVessels,
    renderNavigation,
    renderOnboardSkills,
    renderHobbiesInterests,
    renderCertificates,
    renderSpecialistQualifications,
    renderQualities,
    renderLandExperience,
    renderAchievements
  };
})();
