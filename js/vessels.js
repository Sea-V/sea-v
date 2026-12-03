// /js/vessels.js
(function () {
  "use strict";

  if (!window.Seav) {
    console.warn("[SEA-V] Seav core not found. Did you include js/core.js before vessels.js?");
    return;
  }

  if (!window.SeavAPI) {
    console.warn("[SEA-V] SeavAPI not found. Did you include js/api.js before vessels.js?");
    return;
  }

  if (!window.SeavData) {
    console.warn("[SEA-V] SeavData not found. Did you include js/seav-data.js before vessels.js?");
    return;
  }

  if (!window.SeavState) {
    console.warn("[SEA-V] SeavState not found. Did you include js/state.js before vessels.js?");
    return;
  }

  const { KEYS, createId, totalQualifyingDays, formatDatePretty, PAYSLIP_CURRENCIES, getVesselColor } = window.SeavData;
  const STORAGE_KEY = KEYS.VESSELS;

  /**
   * Vessel salary is stored as a single free-text column (no schema change),
   * but the form now splits it into a currency dropdown + amount input.
   * New saves are written as "<CURRENCY> <amount>" so they round-trip; older
   * free-text values (no recognised currency prefix) fall back to "OTHER"
   * with the full original text preserved in the amount field.
   */
  function parseVesselSalary(raw) {
    const str = String(raw || "").trim();
    if (!str) return { currency: "GBP", amount: "" };
    const match = str.match(/^(GBP|EUR|USD|CHF|AUD|NZD)\s*(.*)$/i);
    if (match) {
      return { currency: match[1].toUpperCase(), amount: match[2].trim() };
    }
    return { currency: "OTHER", amount: str };
  }

  // Onboard duties (Safety Officer, Safety Representative, Ship Security
  // Officer, Person in Charge of Medical Care) are stored as a single
  // comma-joined text column -- same convention as profile.passportsHeld /
  // profile.visasHeld -- so no schema change is needed to add more duties
  // later. The fixed checkboxes cover the roles the REG Yacht Code names
  // as mandatory appointments on commercial yachts; anything typed into
  // "Other duty" is appended as-is.
  const DUTY_CHECKBOX_IDS = [
    "vs_duty_safety_officer",
    "vs_duty_safety_rep",
    "vs_duty_sso",
    "vs_duty_medical"
  ];

  function fillDutiesCheckboxes(dutiesString) {
    const values = String(dutiesString || "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);

    const knownValues = new Set();
    DUTY_CHECKBOX_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const isChecked = values.includes(el.value);
      el.checked = isChecked;
      if (isChecked) knownValues.add(el.value);
    });

    const otherEl = document.getElementById("vs_duty_other");
    if (otherEl) {
      const leftover = values.filter((v) => !knownValues.has(v));
      otherEl.value = leftover.join(", ");
    }
  }

  function readDutiesString() {
    const checked = DUTY_CHECKBOX_IDS
      .map((id) => document.getElementById(id))
      .filter((el) => el?.checked)
      .map((el) => el.value);

    const other = document.getElementById("vs_duty_other")?.value.trim() || "";

    return [...checked, ...(other ? [other] : [])].join(", ");
  }

  function resetDutiesCheckboxes() {
    DUTY_CHECKBOX_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    const otherEl = document.getElementById("vs_duty_other");
    if (otherEl) otherEl.value = "";
  }

  // Renders the Contract type <select> from the single shared vocabulary in
// js/seav-data.js (VESSEL_CONTRACT_TYPES) so the form and the vessel card can
// never offer/display different words. Idempotent — safe to call on every
// modal open. A blank first option is deliberate: contract type is optional,
// and every vessel logged before 2026-08-21 has none, so the field must be
// able to represent "not stated" rather than defaulting everyone to
// "Permanent". A saved value that is no longer in the list (renamed later) is
// re-added so editing an old record never silently rewrites its contract type.
function populateVesselContractTypeOptions(existingValue = null) {
  const select = document.getElementById("vs_contract_type");
  if (!select) return;

  const types = window.SeavData?.VESSEL_CONTRACT_TYPES || [];
  // null (no argument) means "keep whatever is selected" — for the initial
  // wiring, where the control just needs its options. An explicit "" means
  // "clear it", which is what the Add-vessel reset needs; `existingValue ||
  // select.value` would have quietly ignored that and kept the last edited
  // vessel's contract type on the new record.
  const current = existingValue === null ? select.value || "" : existingValue;
  const values = types.includes(current) || !current ? types : [...types, current];

  select.innerHTML = [
    `<option value="">Not stated</option>`,
    ...values.map((t) => `<option value="${Seav.escapeHtml(t)}">${Seav.escapeHtml(t)}</option>`)
  ].join("");

  select.value = current;
}

function populateVesselCurrencyOptions() {
    const select = document.getElementById("vs_salary_currency");
    if (!select || !PAYSLIP_CURRENCIES) return;

    const current = select.value || "GBP";
    select.innerHTML = PAYSLIP_CURRENCIES.map(
      (item) => `<option value="${Seav.escapeHtml(item.value)}">${Seav.escapeHtml(item.label)}</option>`
    ).join("");
    select.value = current;
  }

  function getVessels() {
    return window.SeavState?.vessels || [];
  }

  function getSeatimes() {
  return window.SeavState?.seatimes || [];
}

function getRefs() {
  return window.SeavState?.refs || [];
}

function getOnboardEntries() {
  return window.SeavState?.onboardExperiences || [];
}

function buildExperienceSection(experience) {
  const text = String(experience || "").trim();

  if (!text) {
    return `
      <section class="vessel-experience-card vessel-experience-card--empty">
        <span class="vessel-panel-label">Experience onboard</span>
        <p class="vessel-experience-text">No notes yet.</p>
      </section>
    `;
  }

  // Always shown in full on the Current Vessel card — no read-more clamp.
  return `
    <section class="vessel-experience-card">
      <span class="vessel-panel-label">Experience onboard</span>
      <p class="vessel-experience-text">${Seav.escapeHtml(text)}</p>
    </section>
  `;
}

// Cheap per-vessel info needed for the always-visible collapsed summary row
// (dot, name, dates). Deliberately excludes anything that requires
// filtering the seatime/tender/reference arrays — that work is deferred to
// buildVesselCardBody() below, which only runs for the vessel that's
// actually open (see the lazy-render toggle listener in initVessels()).
function buildVesselSummary(v) {
  const vesselId = v.id || "";
  const vesselName = Seav.escapeHtml(v.name || "Unnamed Vessel");
  const from = v.from ? formatDatePretty(v.from) : "—";
  const to = v.to ? formatDatePretty(v.to) : "Present";
  const dateLine = `${from} → ${to}`;
  const vesselColor = vesselId ? getVesselColor(vesselId, getVessels()) : "";
  return { vesselId, vesselName, dateLine, vesselColor };
}

// The full rich card content — photo, overview, specs, experience, SEA
// document, and linked-record summary. Every vessel (current and history
// alike) renders through this one template now; only the "Current"/
// "Previous" badge differs.
function buildVesselCardBody(v, options = {}) {
  const isCurrent = !!options.isCurrent;
  const vesselId = v.id || "";

  const photoUrl = Seav.getFileDisplayUrl(
    v.photo,
    window.SeavApiCore?.STORAGE_BUCKETS?.VESSEL_PHOTOS || "vessel-photos"
  );
  const seaUrl = Seav.getFileDisplayUrl(
    v.sea_attachment || v.seaAttachment,
    window.SeavApiCore?.STORAGE_BUCKETS?.VESSEL_DOCUMENTS || "vessel-documents"
  );

  // v568: SEA addendums, listed under the agreement by the name given.
  const addendumLinks = (Array.isArray(v.sea_addendums) ? v.sea_addendums : [])
    .map((file) => ({
      url: Seav.getFileDisplayUrl(
        file,
        window.SeavApiCore?.STORAGE_BUCKETS?.VESSEL_DOCUMENTS || "vessel-documents"
      ),
      label: file?.label || file?.filename || "Addendum"
    }))
    .filter((item) => item.url);
  const addendumLinksHtml = addendumLinks.length
    ? `<div class="vessel-addendum-links">
        <small class="vessel-addendum-links-title">Addendums</small>
        ${addendumLinks
          .map(
            (item) =>
              `<a class="vessel-addendum-link" href="${Seav.escapeHtml(item.url)}" target="_blank" rel="noopener">${Seav.escapeHtml(item.label)}</a>`
          )
          .join("")}
      </div>`
    : "";

  const vesselName = Seav.escapeHtml(v.name || "Unnamed Vessel");
  const flag = v.flag ? Seav.escapeHtml(v.flag) : "—";
  const gt = v.gt ? Seav.escapeHtml(v.gt) : "—";
  const length = v.vessel_length || v.length ? Seav.escapeHtml(v.vessel_length || v.length) : "—";
  const builder = v.builder ? Seav.escapeHtml(v.builder) : "—";
  const imo = v.imo ? Seav.escapeHtml(v.imo) : "—";
  const mmsi = v.mmsi ? Seav.escapeHtml(v.mmsi) : "—";
  const officialNumber = v.official_number ? Seav.escapeHtml(v.official_number) : "";
  const callSign = v.call_sign ? Seav.escapeHtml(v.call_sign) : "";
  const yearBuilt = v.year_built ? Seav.escapeHtml(v.year_built) : "";
  const netTonnage = v.net_tonnage ? Seav.escapeHtml(v.net_tonnage) : "";
  const engineKw = v.engine_kw ? Seav.escapeHtml(v.engine_kw) : "";
  const classificationSociety = v.classification_society ? Seav.escapeHtml(v.classification_society) : "";
  const role = v.vessel_role || v.role ? Seav.escapeHtml(v.vessel_role || v.role) : "—";
  const type = v.vessel_type || v.type ? Seav.escapeHtml(v.vessel_type || v.type) : "—";
  const program = v.program ? Seav.escapeHtml(v.program) : "—";
  const contractType = window.SeavData.getVesselContractType(v)
    ? Seav.escapeHtml(window.SeavData.getVesselContractType(v))
    : "—";
  const rawSalary = v.salary ? String(v.salary) : "";
  const leavePackage = v.leave_package ? Seav.escapeHtml(v.leave_package) : "—";
  const additionalDuties = v.additional_duties ? Seav.escapeHtml(v.additional_duties) : "—";
  const experience = v.experience_onboard || v.desc || "";
  const experienceHtml = buildExperienceSection(experience);
  const from = v.from ? formatDatePretty(v.from) : "—";
  const to = v.to ? formatDatePretty(v.to) : "Present";
  const dateLine = `${from} → ${to}`;

  const photoHtml = photoUrl
    ? `<img src="${Seav.escapeHtml(photoUrl)}" alt="${vesselName}" loading="lazy" decoding="async" />`
    : `<div class="vessel-photo-fallback">No Photo</div>`;

  const linkedSeatimes = getSeatimes().filter((item) => item.vesselId === v.id);
  const linkedOnboard = getOnboardEntries().filter((item) => item.vesselId === v.id);
  const linkedRefs = getRefs().filter((item) => item.vesselId === v.id);

  const totalSeaDays = linkedSeatimes.reduce((sum, item) => {
    return sum + totalQualifyingDays(item);
  }, 0);

  // Salary is the one genuinely sensitive field on this card — masked by
  // default behind a text "Tap to reveal" button (no icon-only affordance;
  // Jack prefers legible words over icons here) instead of always showing
  // the number plainly. Toggled in the shared document click handler below.
  const salaryHtml = rawSalary
    ? `<button type="button" class="vessel-salary-reveal" data-salary-value="${Seav.escapeHtml(rawSalary)}" data-revealed="0">
        <strong class="vessel-salary-masked">Hidden</strong>
        <small>Tap to reveal</small>
      </button>`
    : `<strong>—</strong>`;

  return `
    <article class="vessel-profile-card">

      <div class="vessel-profile-top">

        <div class="vessel-image-card">
          ${photoHtml}
        </div>

        <div class="vessel-overview-card">
          <div class="vessel-overview-head">
            <div>
              <div class="vessel-section-label">ⓘ Vessel Overview</div>
              <h2>${vesselName}</h2>
              <p>${type} • ${flag}</p>
            </div>

            ${window.SeavData.buildCurrentBadge(isCurrent)}
          </div>

          <div class="vessel-main-grid">
            <div class="vessel-main-item">
              <span>Role Onboard</span>
              <strong>${role}</strong>
            </div>

            <div class="vessel-main-item">
              <span>Dates Onboard</span>
              <strong>${dateLine}</strong>
            </div>

            <div class="vessel-main-item">
              <span>Program</span>
              <strong>${program}</strong>
            </div>

            <div class="vessel-main-item">
              <span>Salary</span>
              ${salaryHtml}
            </div>

            <div class="vessel-main-item">
              <span>Leave / rotation</span>
              <strong>${leavePackage}</strong>
            </div>
          </div>

          <div class="vessel-stats-grid">
            <div><span>GT</span><strong>${gt}</strong></div>
            <div><span>Length</span><strong>${length}</strong></div>
            <div><span>Contract type</span><strong>${contractType}</strong></div>
          </div>

          <details class="vessel-specs-toggle">
            <summary class="vessel-specs-toggle-summary">Vessel specs</summary>
            <div class="vessel-specs-grid">
              <div><span>Build</span><strong>${builder}</strong></div>
              <div><span>IMO</span><strong>${imo}</strong></div>
              <div><span>MMSI</span><strong>${mmsi}</strong></div>
              ${officialNumber ? `<div><span>Official number</span><strong>${officialNumber}</strong></div>` : ""}
              ${callSign ? `<div><span>Call sign</span><strong>${callSign}</strong></div>` : ""}
              ${yearBuilt ? `<div><span>Year built</span><strong>${yearBuilt}</strong></div>` : ""}
              ${netTonnage ? `<div><span>Net tonnage</span><strong>${netTonnage}</strong></div>` : ""}
              ${engineKw ? `<div><span>Engine power</span><strong>${engineKw} kW</strong></div>` : ""}
              ${classificationSociety ? `<div><span>Classification society</span><strong>${classificationSociety}</strong></div>` : ""}
              <div><span>Onboard duties</span><strong>${additionalDuties}</strong></div>
            </div>
          </details>

          ${v.directory_id ? `
          <details class="vessel-specs-toggle" data-yacht-history="${Seav.escapeHtml(v.directory_id)}">
            <summary class="vessel-specs-toggle-summary">Vessel history</summary>
            <div class="vessel-yacht-history-body">Loading…</div>
          </details>` : ""}
        </div>
      </div>

        <div class="vessel-experience-row">
        ${experienceHtml}

        <aside class="vessel-sea-card">
          <span class="vessel-panel-label">Seafarer Employment Agreement</span>
          ${
            seaUrl
              ? `<a class="vessel-doc-button" href="${Seav.escapeHtml(seaUrl)}" target="_blank" rel="noopener">View document</a>`
              : `<span class="vessel-doc-button vessel-doc-button--empty">Not uploaded</span>`
          }
          ${addendumLinksHtml}
          <p class="vessel-sea-note">Your Seafarer Employment Agreement (SEA) is the signed contract between you and the vessel's employer, covering pay, leave, and repatriation. You should have this signed before joining the vessel, or as soon as possible once onboard.</p>
        </aside>
      </div>

      <div class="vessel-linked-clean-grid">

        <section class="vessel-linked-clean-card sea-card">
          <h3>Sea Time</h3>
          <div class="vessel-linked-summary">
            <strong>${linkedSeatimes.length}</strong>
            <span>${linkedSeatimes.length === 1 ? "entry" : "entries"} · ${totalSeaDays} logged days</span>
          </div>
          <a class="vessel-linked-link" href="seatime.html">View sea time →</a>
        </section>

        <section class="vessel-linked-clean-card onboard-card">
          <h3>Onboard Experience</h3>
          <div class="vessel-linked-summary">
            <strong>${linkedOnboard.length}</strong>
            <span>${linkedOnboard.length === 1 ? "entry" : "entries"} logged</span>
          </div>
          <a class="vessel-linked-link" href="onboard-experience.html">View onboard experience →</a>
        </section>

        <section class="vessel-linked-clean-card reference-card">
          <h3>References</h3>
          <div class="vessel-linked-summary">
            <strong>${linkedRefs.length}</strong>
            <span>${linkedRefs.length === 1 ? "reference" : "references"} on file</span>
          </div>
          <a class="vessel-linked-link" href="references.html">View references →</a>
        </section>

      </div>

      ${Seav.seavActions(
        `${Seav.seavAction(
          "edit",
          "Edit",
          `data-edit-vessel-id="${Seav.escapeHtml(vesselId)}"`
        )}${Seav.seavAction(
          "delete",
          "Delete",
          `data-del-vessel-id="${Seav.escapeHtml(vesselId)}"`
        )}`
      )}

    </article>
  `;
}

// Every vessel — current and history alike — is now one collapsible card
// (previously current was a separate always-open element and history was a
// different, stripped-down template; Jack asked 2026-08-03 to unify these
// into a single consistent list). The current vessel opens by default; the
// rest start closed. Closed cards don't build their (expensive) body markup
// at all until first expanded — see the capture-phase 'toggle' listener in
// initVessels() — so a long vessel history doesn't cost anything up front.
function buildVesselCard(v, options = {}) {
  const isCurrent = !!options.isCurrent;
  // forceOpen keeps a just-saved vessel's card open across the full-list
  // re-render that happens on every save — without this, editing any
  // vessel other than the current one snapped its card shut with no
  // visible change, which read as "the edit didn't save" even though it
  // had (Jack, 2026-08-03). See renderVessels()'s keepOpenId param.
  const isOpen = isCurrent || !!options.forceOpen;
  const { vesselId, vesselName, dateLine, vesselColor } = buildVesselSummary(v);

  return `
    <details
      class="vessel-history-collapsible"
      data-vessel-id="${Seav.escapeHtml(vesselId)}"
      data-is-current="${isCurrent ? "1" : "0"}"
      ${isOpen ? "open" : ""}
    >
      <summary class="vessel-history-summary">
        ${vesselColor ? `<span class="vessel-color-dot" style="background:${Seav.escapeHtml(vesselColor)}"></span>` : ""}
        <span class="vessel-history-summary-title">
          <strong>${vesselName}</strong>
          <small>${dateLine}</small>
        </span>
        <span class="vessel-current-badge vessel-history-summary-badge">${isCurrent ? "Current" : "Previous"}</span>
      </summary>
      <div class="vessel-history-collapsible-body" data-rendered="${isOpen ? "1" : "0"}">
        ${isOpen ? buildVesselCardBody(v, { isCurrent }) : ""}
      </div>
    </details>
  `;
}

  const VESSEL_PHOTO_BUCKET =
    window.SeavApiCore?.STORAGE_BUCKETS?.VESSEL_PHOTOS || "vessel-photos";
  const VESSEL_DOC_BUCKET =
    window.SeavApiCore?.STORAGE_BUCKETS?.VESSEL_DOCUMENTS || "vessel-documents";

  // Shared by both the vessel photo field and the SEA document field below —
  // they used to be two separate, nearly-identical hand-written functions
  // (one with a thumbnail preview, one without). Text/behavior for each
  // caller is unchanged; only the duplicate DOM-update logic is merged.
  function renderAttachmentField(config) {
    const {
      thumbId,
      hintId,
      btnId,
      meta,
      bucket,
      isNewSelection = false,
      emptyText = "No file uploaded yet",
      currentText = () => "Current file",
      newSelectionText = () => "New file selected — click Save vessel to apply",
      chooseLabel = "Choose file",
      changeLabel = "Change file"
    } = config;

    const thumb = thumbId ? document.getElementById(thumbId) : null;
    const hint = hintId ? document.getElementById(hintId) : null;
    const btn = btnId ? document.getElementById(btnId) : null;

    if (thumbId && !thumb) return;

    const url = meta ? Seav.getFileDisplayUrl(meta, bucket) : "";

    if (thumb) {
      if (url) {
        const safeUrl = String(url).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
        thumb.style.backgroundImage = `url("${safeUrl}")`;
      } else {
        thumb.style.backgroundImage = "";
      }
    }

    if (hint) {
      if (isNewSelection) {
        hint.textContent = newSelectionText(meta);
      } else if (url) {
        hint.textContent = currentText(meta);
      } else {
        hint.textContent = emptyText;
      }
    }

    if (btn) {
      btn.textContent = url ? changeLabel : chooseLabel;
    }
  }

  // Mirrors the Profile page's photo-thumb pattern — previously vs_photo/vs_sea
  // were bare <input type="file"> controls with no indication a file already
  // existed, which read as empty even when editing a vessel that had one.
  function renderVesselPhotoThumb(photoMeta, { isNewSelection = false } = {}) {
    renderAttachmentField({
      thumbId: "vsPhotoThumb",
      hintId: "vsPhotoHint",
      btnId: "vsPhotoBtn",
      meta: photoMeta,
      bucket: VESSEL_PHOTO_BUCKET,
      isNewSelection,
      emptyText: "No photo uploaded yet",
      currentText: () => "Current photo",
      newSelectionText: () => "New photo selected — click Save vessel to apply",
      chooseLabel: "Choose photo",
      changeLabel: "Change photo"
    });
  }

  function renderVesselSeaHint(attachmentMeta, { isNewSelection = false } = {}) {
    renderAttachmentField({
      hintId: "vsSeaHint",
      btnId: "vsSeaBtn",
      meta: attachmentMeta,
      bucket: VESSEL_DOC_BUCKET,
      isNewSelection,
      emptyText: "No document uploaded yet",
      currentText: (meta) => (meta?.filename ? `Current document: ${meta.filename}` : "Current document uploaded"),
      newSelectionText: (meta) =>
        meta?.filename
          ? `New file selected: ${meta.filename} — click Save vessel to apply`
          : "New file selected — click Save vessel to apply",
      chooseLabel: "Choose file",
      changeLabel: "Change file"
    });
  }

  /* ---------------------------------------------------------------
     SEA addendums (v568, Simon Lindström's suggestion 2026-08-29).
     The main SEA stays one file in sea_attachment; addendums are a list
     beside it (vessels.sea_addendums, private, max 10). Each draft row is
     { meta } for a saved file or { file } for one picked this session,
     plus the name the crew member gives it. New files upload on Save;
     files taken off are deleted from storage only after the save lands.
  --------------------------------------------------------------- */
  const MAX_SEA_ADDENDUMS = 10;
  let addendumDraft = [];
  let addendumRemoved = [];

  function addendumDefaultLabel(filename) {
    return String(filename || "Addendum").replace(/\.[a-z0-9]{1,5}$/i, "").slice(0, 60);
  }

  function setVesselAddendums(files) {
    addendumDraft = (Array.isArray(files) ? files : []).map((meta) => ({
      meta,
      label: meta?.label || addendumDefaultLabel(meta?.filename)
    }));
    addendumRemoved = [];
    renderVesselAddendums();
  }

  function renderVesselAddendums() {
    const list = document.getElementById("vsAddendumList");
    const btn = document.getElementById("vsAddendumBtn");
    if (!list) return;

    list.innerHTML = addendumDraft
      .map((item, index) => {
        const filename = item.file?.name || item.meta?.filename || "Document";
        const status = item.file ? "New — saved when you click Save vessel" : filename;
        return `
          <li class="vessel-addendum-row">
            <input type="text" class="vessel-addendum-label" maxlength="60"
              data-addendum-index="${index}"
              value="${Seav.escapeHtml(item.label)}"
              placeholder="e.g. Pay rise 2025"
              aria-label="Name for addendum ${index + 1}" />
            <small class="vessel-addendum-file">${Seav.escapeHtml(status)}</small>
            <button type="button" class="vessel-addendum-remove"
              data-addendum-remove="${index}"
              aria-label="Remove addendum ${Seav.escapeHtml(item.label || filename)}">Remove</button>
          </li>
        `;
      })
      .join("");

    if (btn) {
      btn.hidden = addendumDraft.length >= MAX_SEA_ADDENDUMS;
      btn.textContent = addendumDraft.length ? "Add another addendum" : "Add addendum";
    }
  }

  function addVesselAddendumFiles(fileList) {
    const files = Array.from(fileList || []);
    const room = MAX_SEA_ADDENDUMS - addendumDraft.length;
    files.slice(0, Math.max(room, 0)).forEach((file) => {
      addendumDraft.push({ file, label: addendumDefaultLabel(file.name) });
    });
    if (files.length > room) {
      Seav.notify(
        "error",
        "Addendum limit reached",
        `A vessel can hold up to ${MAX_SEA_ADDENDUMS} addendums.`
      );
    }
    renderVesselAddendums();
  }

  function wireVesselAddendums() {
    const input = document.getElementById("vs_addendum");
    const btn = document.getElementById("vsAddendumBtn");
    const list = document.getElementById("vsAddendumList");

    btn?.addEventListener("click", () => input?.click());
    input?.addEventListener("change", () => {
      addVesselAddendumFiles(input.files);
      input.value = "";
    });
    list?.addEventListener("input", (e) => {
      const field = e.target.closest("[data-addendum-index]");
      if (!field) return;
      const item = addendumDraft[Number(field.dataset.addendumIndex)];
      if (item) item.label = field.value;
    });
    list?.addEventListener("click", (e) => {
      const remove = e.target.closest("[data-addendum-remove]");
      if (!remove) return;
      const [item] = addendumDraft.splice(Number(remove.dataset.addendumRemove), 1);
      if (item?.meta) addendumRemoved.push(item.meta);
      renderVesselAddendums();
    });
  }

  // Uploads the new files and returns the list to save. A file that fails
  // to upload (too large, network) is dropped with the upload helper's own
  // toast, rather than saved as a dead entry.
  async function buildSeaAddendums(vesselId) {
    const out = [];
    for (const item of addendumDraft) {
      const label = (item.label || "").trim() || addendumDefaultLabel(item.file?.name || item.meta?.filename);
      if (item.meta) {
        out.push({ ...item.meta, label });
        continue;
      }
      const meta = await window.SeavUpload?.uploadToStorage({
        bucket: VESSEL_DOC_BUCKET,
        entityId: vesselId,
        file: item.file,
        existingMeta: null,
        kind: "SEA addendum"
      });
      if (meta) out.push({ ...meta, label });
    }
    return out;
  }

  async function hydrateVesselFiles(vessels) {
    if (!window.SeavApiCore?.hydrateItemsFileField || !vessels.length) return vessels;
    await window.SeavApiCore.hydrateItemsFileField(vessels, "photo", VESSEL_PHOTO_BUCKET);
    await window.SeavApiCore.hydrateItemsFileField(
      vessels,
      "sea_attachment",
      VESSEL_DOC_BUCKET
    );
    // Addendums are a list; hydrateArrayFiles signs every file field of the
    // table and returns copies, so copy the signed list back in place
    // (callers rely on in-place mutation, as above).
    if (window.SeavApiCore.hydrateArrayFiles && vessels.some((v) => v?.sea_addendums?.length)) {
      const signed = await window.SeavApiCore.hydrateArrayFiles(vessels, "vessels");
      signed.forEach((item, i) => {
        if (vessels[i] && item) vessels[i].sea_addendums = item.sea_addendums;
      });
    }
    return vessels;
  }

async function renderVessels(options = {}) {
  const keepOpenId = options.keepOpenId || "";
  const vesselsGrid = document.getElementById("vesselsGrid");

  if (!vesselsGrid && !document.getElementById("vesselForm")) return;

  const vessels = getVessels();

  if (!vessels.length) {
    if (vesselsGrid) {
      vesselsGrid.innerHTML = `<p class="muted">No vessels yet. Add each vessel you've worked on, starting with the latest.</p>`;
    }
    return;
  }

  await hydrateVesselFiles(vessels);
  window.SeavState?.syncCache?.();

  const sortedVessels = [...vessels].sort((a, b) => {
    const da = a.from ? new Date(a.from) : new Date(0);
    const db = b.from ? new Date(b.from) : new Date(0);
    return db - da;
  });

  // 2026-08-05 fix, Jack: a vessel with a leave date already set was still
  // being badged "Current" and auto-opened whenever it was the ONLY vessel
  // on file (or when every saved vessel already had a leave date) — the old
  // `|| sortedVessels[0]` fallback below picked the most-recent-by-`from`
  // vessel unconditionally, ignoring whether it actually had a `to` date.
  // `current` must now be null (not a fallback guess) when nobody is
  // genuinely open-ended.
  // 2026-08-21: the open-ended test moved to SeavData.isVesselOpenEnded so
  // this page, the Dashboard's single-vessel card and the Public Profile's
  // default-open dropdown all decide "is this vessel current" the same way.
  // It also treats a blank-but-present `to` ("", "   ") as open-ended, which
  // the old bare `!v.to` did not.
  const current = sortedVessels.find((v) => window.SeavData.isVesselOpenEnded(v)) || null;

  // Which card opens on load — genuinely current if there is one, otherwise
  // the most recent, badged "Previous". Same helper the other two pages use.
  const defaultOpenId = window.SeavData.getCurrentVessel(sortedVessels)?.id || "";

  if (!vesselsGrid) return;

  // Current + history are now one unified list — every vessel goes through
  // the same collapsible card (js/vessels.js buildVesselCard), current one
  // opened by default and pinned first since sortedVessels is already
  // most-recent-first. Previously these were two separate render targets
  // with two different templates; consolidating removes that duplicate
  // code path and the visual inconsistency between them.
  vesselsGrid.innerHTML = sortedVessels
    .map((v) =>
      buildVesselCard(v, {
        isCurrent: !!current && v.id === current.id,
        // Keep the "something is open on load" UX even when no vessel is
        // genuinely current — open the most-recent-by-start-date vessel
        // instead, just correctly badged "Previous" rather than "Current".
        forceOpen: (!!keepOpenId && v.id === keepOpenId) || (!current && v.id === defaultOpenId)
      })
    )
    .join("");
}

function fillVesselForm(vessel) {
  window.SeavVesselFinder?.setLink(vessel.directory_id || "");
  document.getElementById("vs_name").value = vessel.name || "";
  document.getElementById("vs_flag").value = vessel.flag || "";
  document.getElementById("vs_gt").value = vessel.gt || "";

  document.getElementById("vs_length").value =
    vessel.vessel_length || vessel.length || "";

  document.getElementById("vs_builder").value = vessel.builder || "";

  const imoEl = document.getElementById("vs_imo");
  const mmsiEl = document.getElementById("vs_mmsi");
  if (imoEl) imoEl.value = vessel.imo || "";
  if (mmsiEl) mmsiEl.value = vessel.mmsi || "";

  const officialNumberEl = document.getElementById("vs_official_number");
  const callSignEl = document.getElementById("vs_call_sign");
  const yearBuiltEl = document.getElementById("vs_year_built");
  const netTonnageEl = document.getElementById("vs_net_tonnage");
  const engineKwEl = document.getElementById("vs_engine_kw");
  const classificationSocietyEl = document.getElementById("vs_classification_society");
  if (officialNumberEl) officialNumberEl.value = vessel.official_number || "";
  if (callSignEl) callSignEl.value = vessel.call_sign || "";
  if (yearBuiltEl) yearBuiltEl.value = vessel.year_built || "";
  if (netTonnageEl) netTonnageEl.value = vessel.net_tonnage || "";
  if (engineKwEl) engineKwEl.value = vessel.engine_kw || "";
  if (classificationSocietyEl) classificationSocietyEl.value = vessel.classification_society || "";

  document.getElementById("vs_desc").value =
    vessel.experience_onboard || vessel.desc || "";

  Seav.fillDateTriplet("vs_date_from", vessel.from || "");
  document.getElementById("vs_current").checked = !vessel.to;
  Seav.fillDateTriplet("vs_date_to", vessel.to || "");

  const toWrap = document.getElementById("vs_to_wrap");
  if (toWrap) {
    toWrap.style.display = !vessel.to ? "none" : "";
  }

  const roleEl = document.getElementById("vs_role");
  const typeEl = document.getElementById("vs_type");
  const programEl = document.getElementById("vs_program");
  const builderEl = document.getElementById("vs_builder");

  if (roleEl && window.SeavData?.getPositionOptionsHtml) {
    roleEl.innerHTML = window.SeavData.getPositionOptionsHtml(vessel.vessel_role || vessel.role || "");
  }
  if (typeEl) typeEl.value = vessel.vessel_type || vessel.type || "";
  if (programEl) programEl.value = vessel.program || "";
  if (builderEl) builderEl.value = vessel.builder || "";

  // The saved value is passed in rather than assigned afterwards: a record
  // holding a contract type that is no longer in VESSEL_CONTRACT_TYPES would
  // otherwise have no matching <option>, and the select would silently snap
  // to "Not stated" — quietly rewriting the crew member's own record the
  // next time they pressed Save on an unrelated field.
  populateVesselContractTypeOptions(window.SeavData.getVesselContractType(vessel));

  populateVesselCurrencyOptions();
  const parsedSalary = parseVesselSalary(vessel.salary);
  const salaryCurrencyEl = document.getElementById("vs_salary_currency");
  const salaryAmountEl = document.getElementById("vs_salary_amount");
  if (salaryCurrencyEl) salaryCurrencyEl.value = parsedSalary.currency;
  if (salaryAmountEl) salaryAmountEl.value = parsedSalary.amount;

  const leavePackageEl = document.getElementById("vs_leave_package");
  if (leavePackageEl) leavePackageEl.value = vessel.leave_package || "";

  fillDutiesCheckboxes(vessel.additional_duties || "");

  renderVesselPhotoThumb(vessel.photo || null, { isNewSelection: false });
  renderVesselSeaHint(vessel.sea_attachment || vessel.seaAttachment || null, { isNewSelection: false });
  setVesselAddendums(vessel.sea_addendums || []);

  // The "Add more details" section is collapsed by default for a brand-new
  // vessel (readVesselForm below), but always opened when editing an
  // existing one — otherwise a vessel that already has specs/salary/leave
  // filled in would look like that data vanished the moment you opened Edit.
  const moreDetails = document.getElementById("vs_more_details");
  if (moreDetails) moreDetails.open = true;

  const editId = document.getElementById("vs_edit_index");
  if (editId) editId.value = vessel.id || "";

  const modal = document.getElementById("vesselModal");

  if (window.SeavModals?.openModal) {
    window.SeavModals.openModal("vesselModal");
  } else if (modal) {
    modal.hidden = false;
  }
}

function resetVesselFormState() {
  const form = document.getElementById("vesselForm");
  if (form) form.reset();
  window.SeavVesselFinder?.setLink("");

  const editId = document.getElementById("vs_edit_index");
  if (editId) editId.value = "";

  Seav.clearDateTriplet("vs_date_from");
  Seav.clearDateTriplet("vs_date_to");

  const currentBox = document.getElementById("vs_current");
  if (currentBox) currentBox.checked = false;

  const toWrap = document.getElementById("vs_to_wrap");
  if (toWrap) {
    toWrap.style.display = "";
  }

  // Blank, not a default: a brand-new vessel has no contract type until the
  // crew member states one, and defaulting to "Permanent" would put a claim
  // on their CV they never made.
  populateVesselContractTypeOptions("");

  const roleSelect = document.getElementById("vs_role");
  if (roleSelect && window.SeavData?.getPositionOptionsHtml) {
    roleSelect.innerHTML = window.SeavData.getPositionOptionsHtml("");
  }

  populateVesselCurrencyOptions();
  const salaryCurrencyEl = document.getElementById("vs_salary_currency");
  if (salaryCurrencyEl) salaryCurrencyEl.value = "GBP";

  resetDutiesCheckboxes();

  renderVesselPhotoThumb(null, { isNewSelection: false });
  renderVesselSeaHint(null, { isNewSelection: false });
  setVesselAddendums([]);

  const moreDetails = document.getElementById("vs_more_details");
  if (moreDetails) moreDetails.open = false;
}

function readVesselForm() {
  const from = Seav.readDateTriplet("vs_date_from");
  const isCurrent = !!document.getElementById("vs_current")?.checked;
  const to = isCurrent ? "" : Seav.readDateTriplet("vs_date_to");

  return {
    id: document.getElementById("vs_edit_index")?.value || "",
    name: document.getElementById("vs_name")?.value.trim(),
    flag: document.getElementById("vs_flag")?.value.trim() || "",
    gt: document.getElementById("vs_gt")?.value.trim() || "",
    length: document.getElementById("vs_length")?.value.trim() || "",
    builder: document.getElementById("vs_builder")?.value.trim() || "",
    imo: document.getElementById("vs_imo")?.value.trim() || "",
    mmsi: document.getElementById("vs_mmsi")?.value.trim() || "",
    officialNumber: document.getElementById("vs_official_number")?.value.trim() || "",
    callSign: document.getElementById("vs_call_sign")?.value.trim() || "",
    yearBuilt: document.getElementById("vs_year_built")?.value.trim() || "",
    netTonnage: document.getElementById("vs_net_tonnage")?.value.trim() || "",
    engineKw: document.getElementById("vs_engine_kw")?.value.trim() || "",
    classificationSociety: document.getElementById("vs_classification_society")?.value.trim() || "",
    desc: document.getElementById("vs_desc")?.value.trim() || "",
    from,
    to,
    role: document.getElementById("vs_role")?.value.trim() || "",
    type: document.getElementById("vs_type")?.value.trim() || "",
    contractType: document.getElementById("vs_contract_type")?.value.trim() || "",
    program: document.getElementById("vs_program")?.value.trim() || "",
    salary: (() => {
      const amount = document.getElementById("vs_salary_amount")?.value.trim() || "";
      if (!amount) return "";
      const currency = document.getElementById("vs_salary_currency")?.value || "GBP";
      return currency === "OTHER" ? amount : `${currency} ${amount}`;
    })(),
    leavePackage: document.getElementById("vs_leave_package")?.value.trim() || "",
    additionalDuties: readDutiesString(),
    file: document.getElementById("vs_photo")?.files?.[0] || null,
    seaFile: document.getElementById("vs_sea")?.files?.[0] || null
  };
}

async function buildVesselPhoto(file, existingPhoto, vesselId) {
  return window.SeavUpload?.uploadToStorage({
    bucket: "vessel-photos",
    entityId: vesselId,
    file,
    existingMeta: existingPhoto,
    kind: "Photo",
    maxBytes: window.SeavUpload?.PHOTO_MAX_BYTES,
    resizeImage: true
  }) ?? existingPhoto ?? null;
}

async function buildSeaAttachment(file, existingAttachment, vesselId) {
  return window.SeavUpload?.uploadToStorage({
    bucket: "vessel-documents",
    entityId: vesselId,
    file,
    existingMeta: existingAttachment,
    kind: "SEA document"
  }) ?? existingAttachment ?? null;
}

async function saveVesselData(vesselData) {
  await SeavAPI.upsertItemById(STORAGE_KEY, vesselData);

  if (window.SeavState?.refresh) {
    await window.SeavState.refresh();
  }

  if (window.SeavAchievementEngine?.runAchievementEvaluation) {
    await window.SeavAchievementEngine.runAchievementEvaluation();
  }

  renderVessels({ keepOpenId: vesselData.id });

  document.dispatchEvent(new CustomEvent("seav:data-updated"));
}

  // Guards against double-initialization when this file is lazy-loaded onto
  // a page other than vessels.html (see Dashboard's "Add vessel" quick
  // action, js/dashboard.js) -- that flow may call initVessels() again after
  // injecting the modal markup, once the fetch that supplies it resolves.
  // Deliberately checked AFTER the DOM-readiness guard below, not before:
  // if the modal markup isn't in the DOM yet, this call doesn't count as a
  // real init and a later retry must still be allowed through.
  let vesselsInited = false;

  function openAddVesselModal() {
    resetVesselFormState();
    if (window.SeavModals?.openModal) {
      window.SeavModals.openModal("vesselModal");
    } else {
      const modal = document.getElementById("vesselModal");
      if (modal) modal.hidden = false;
    }
  }

  function initVessels() {
    if (vesselsInited) return;
    if (
      !document.getElementById("vesselsGrid") &&
      !document.getElementById("vesselForm")
    ) return;
    vesselsInited = true;
    window.SeavVesselFinder?.init();

    const runRefresh = () => {
      renderVessels();
    };

    Seav.bindStateRefresh(runRefresh, { label: "Vessels refresh" });

    // "Add Vessel" used to rely entirely on core.js's generic [data-open]
    // modal handler, which just opens the modal and never touches the
    // form — so closing an in-progress Edit without saving (X, overlay,
    // Escape) left vs_edit_index pointing at that vessel. Clicking
    // "Add Vessel" straight after would silently overwrite that vessel
    // instead of creating a new one. Same fix pattern already used for
    // certModal in js/certificates.js openAddModal(): a dedicated handler
    // that always resets the form before opening, so Add always starts
    // clean regardless of what the modal was doing last.
    document.querySelectorAll('[data-open="vesselModal"]').forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        openAddVesselModal();
      });
    });

    const vesselsGridEl = document.getElementById("vesselsGrid");
    if (vesselsGridEl) {
      // 'toggle' events on <details> don't reliably bubble across browsers,
      // but the capturing phase always fires regardless of the bubbles
      // flag — so capture:true here still catches every card's toggle from
      // one listener instead of needing one per card. Builds a history
      // card's (expensive) full body markup the first time it's opened,
      // then leaves it in place; a nested "Vessel specs" toggle inside an
      // already-rendered body also fires 'toggle' here, but its body is
      // already marked rendered so this is a harmless no-op for it.
      vesselsGridEl.addEventListener("toggle", (e) => {
        const details = e.target.closest?.(".vessel-history-collapsible");
        if (!details || !details.open) return;

        const body = details.querySelector(".vessel-history-collapsible-body");
        if (!body || body.dataset.rendered === "1") return;

        const vesselId = details.getAttribute("data-vessel-id");
        const vessel = getVessels().find((item) => item.id === vesselId);
        if (!vessel) return;

        body.innerHTML = buildVesselCardBody(vessel, {
          isCurrent: details.getAttribute("data-is-current") === "1"
        });
        body.dataset.rendered = "1";
      }, true);
    }

    const vesselForm = document.getElementById("vesselForm");
    const currentCheckbox = document.getElementById("vs_current");
    const toWrap = document.getElementById("vs_to_wrap");

    populateVesselCurrencyOptions();
    populateVesselContractTypeOptions();
    const roleSelectInit = document.getElementById("vs_role");
    if (roleSelectInit && roleSelectInit.options.length <= 1 && window.SeavData?.getPositionOptionsHtml) {
      roleSelectInit.innerHTML = window.SeavData.getPositionOptionsHtml("");
    }

    const vsPhotoInput = document.getElementById("vs_photo");
    const vsPhotoBtn = document.getElementById("vsPhotoBtn");
    if (vsPhotoBtn && vsPhotoInput) {
      vsPhotoBtn.addEventListener("click", () => vsPhotoInput.click());
    }
    // Drag-and-drop, alongside the Choose photo button — same
    // SeavUpload.wireDragDrop() helper as profile.html (2026-08-05
    // rollout, item #2 from the photo/file upload audit spreadsheet).
    const vsPhotoThumbEl = document.getElementById("vsPhotoThumb");
    if (vsPhotoThumbEl && vsPhotoInput) {
      window.SeavUpload?.wireDragDrop?.(vsPhotoThumbEl, vsPhotoInput, { accept: "image/*" });
    }
    if (vsPhotoInput) {
      // A raw createObjectURL() on a HEIC file can't be decoded by Chrome/
      // Firefox/Edge, so the thumbnail would go blank/broken the instant a
      // HEIC photo was picked — well before Save's real HEIC->JPEG
      // conversion ever runs. Routing through SeavUpload.buildPreviewUrl
      // (same conversion Save uses) keeps this preview honest.
      vsPhotoInput.addEventListener("change", async () => {
        const file = vsPhotoInput.files?.[0] || null;
        if (!file) return;

        if (!window.SeavUpload?.isHeicFile?.(file)) {
          renderVesselPhotoThumb({ dataUrl: URL.createObjectURL(file) }, { isNewSelection: true });
          return;
        }

        const hint = document.getElementById("vsPhotoHint");
        if (hint) hint.textContent = "Converting HEIC photo for preview…";
        const url = await window.SeavUpload.buildPreviewUrl(file);
        if (vsPhotoInput.files?.[0] !== file) return; // selection changed mid-conversion

        if (url) {
          renderVesselPhotoThumb({ dataUrl: url }, { isNewSelection: true });
        } else if (hint) {
          hint.textContent =
            "HEIC photo selected — preview unavailable, but Save will still try to convert it. If that fails, switch your camera to JPEG (\"Most Compatible\") and re-upload.";
        }
      });
    }

    wireVesselAddendums();

    const vsSeaInput = document.getElementById("vs_sea");
    const vsSeaBtn = document.getElementById("vsSeaBtn");
    if (vsSeaBtn && vsSeaInput) {
      vsSeaBtn.addEventListener("click", () => vsSeaInput.click());
    }
    if (vsSeaInput) {
      vsSeaInput.addEventListener("change", () => {
        const file = vsSeaInput.files?.[0] || null;
        renderVesselSeaHint(file ? { filename: file.name } : null, { isNewSelection: !!file });
      });
    }

    if (currentCheckbox && toWrap) {
    const syncEndDateVisibility = () => {
    toWrap.style.display = currentCheckbox.checked ? "none" : "";
  };

  currentCheckbox.addEventListener("change", syncEndDateVisibility);
  syncEndDateVisibility();
}
   if (vesselForm) {
  vesselForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const formData = readVesselForm();
    if (!formData.name) {
      Seav.notify("error", "Add the vessel's name", "The vessel needs a name before you save.");
      return;
    }

    const existingVessel = formData.id
      ? getVessels().find((item) => item.id === formData.id) || null
      : null;

    await Seav.withSaving(async () => {
    const vesselId = formData.id || createId("vessel");

    const photo = await buildVesselPhoto(
      formData.file,
      existingVessel?.photo || null,
      vesselId
    );

    const seaAttachment = await buildSeaAttachment(
  formData.seaFile,
  existingVessel?.sea_attachment || existingVessel?.seaAttachment || null,
  vesselId
);

    const seaAddendums = await buildSeaAddendums(vesselId);
    const removedAddendums = addendumRemoved.slice();

    const vesselData = {
  id: vesselId,
  name: formData.name,
  flag: formData.flag,
  gt: formData.gt,
  vessel_length: formData.length,
  builder: formData.builder,
  imo: formData.imo,
  mmsi: formData.mmsi,
  official_number: formData.officialNumber,
  call_sign: formData.callSign,
  year_built: formData.yearBuilt,
  net_tonnage: formData.netTonnage,
  engine_kw: formData.engineKw,
  classification_society: formData.classificationSociety,
  vessel_role: formData.role,
  vessel_type: formData.type,
  // 2026-08-24: contract_type was missing from this list. readVesselForm()
  // read it and mapVesselToSupabase() maps it, so every layer LOOKED wired --
  // but this payload is a hand-written whitelist, so the value never reached
  // the mapper and `item.contract_type || item.contractType || ""` fell through
  // to the empty string. It saved successfully, wrote "", and the card showed
  // an em dash. Anything added to the vessel form has to be added HERE too.
  contract_type: formData.contractType,
  program: formData.program,
  salary: formData.salary,
  leave_package: formData.leavePackage,
  additional_duties: formData.additionalDuties,
  experience_onboard: formData.desc,
  from: formData.from,
  to: formData.to,
  photo: photo || existingVessel?.photo || null,
  sea_attachment: seaAttachment || existingVessel?.sea_attachment || existingVessel?.seaAttachment || null,
  // Like contract_type above: this payload is a whitelist, so the field has
  // to be listed here or it never reaches the mapper.
  sea_addendums: seaAddendums,
  directory_id: document.getElementById("vs_directory_id")?.value || ""
};

      // The directory is a help, never a gate: if it fails, the vessel still saves.
      try {
        vesselData.directory_id = await SeavAPI.resolveVesselDirectory(vesselData);
      } catch (err) {
        console.warn("[SEA-V] Yacht directory link failed:", err);
      }

      await saveVesselData(vesselData);

      // Only now that the row no longer points at them.
      if (removedAddendums.length) {
        await SeavAPI.removeStoredFiles(removedAddendums);
      }

      resetVesselFormState();

      if (window.SeavModals?.closeAllModals) {
        window.SeavModals.closeAllModals();
      } else {
        const modal = document.getElementById("vesselModal");
        if (modal) modal.hidden = true;
      }

      Seav.notify(
        "success",
        "Vessel saved",
        ""
      );
    }, { sub: "Saving vessel" }).catch((err) => {
      console.error("[SEA-V] Vessel save failed:", err);
      Seav.notify("error", "Vessel not saved", "Check your connection and try again.");
    });
  });
}

    document.addEventListener("click", async (e) => {
  const salaryBtn = e.target.closest(".vessel-salary-reveal");
  if (salaryBtn) {
    const strongEl = salaryBtn.querySelector("strong");
    if (strongEl) {
      const revealed = salaryBtn.getAttribute("data-revealed") === "1";
      if (revealed) {
        strongEl.textContent = "Hidden";
        salaryBtn.setAttribute("data-revealed", "0");
      } else {
        strongEl.textContent = salaryBtn.getAttribute("data-salary-value") || "—";
        salaryBtn.setAttribute("data-revealed", "1");
      }
    }
    return;
  }

  const editBtn = e.target.closest("[data-edit-vessel-id]");
  if (editBtn) {
    e.preventDefault();

    const vesselId = editBtn.getAttribute("data-edit-vessel-id");
    const vessel = getVessels().find((item) => item.id === vesselId);

    if (!vessel) return;

    fillVesselForm(vessel);
    return;
  }

  const delBtn = e.target.closest("[data-del-vessel-id]");
  if (delBtn) {
    e.preventDefault();

    const vesselId = delBtn.getAttribute("data-del-vessel-id");
    const vessel = getVessels().find((item) => item.id === vesselId);

    // v647: say what loses its vessel. The records are KEPT and unlinked
    // (ON DELETE SET NULL, v538), which used to happen without a word.
    const state = window.SeavState || {};
    const linked = [
      ["seatimes", "sea time entry", "sea time entries"],
      ["navigationAreas", "passage", "passages"],
      ["tenders", "tender", "tenders"],
      ["onboardExperiences", "onboard experience entry", "onboard experience entries"],
      ["refs", "reference", "references"],
      ["achievements", "crossing stamp", "crossing stamps"],
      ["payslips", "payslip", "payslips"]
    ]
      .map(([key, one, many]) => {
        const count = (state[key] || []).filter((item) => item?.vesselId === vesselId).length;
        return count ? `${count} ${count === 1 ? one : many}` : "";
      })
      .filter(Boolean);
    const name = vessel?.name || "this vessel";
    const message = linked.length
      ? `Delete "${name}"?\n\nThese stay saved but will no longer be linked to a vessel:\n• ${linked.join("\n• ")}\n\nThis can't be undone.`
      : "";

    if (
      !Seav.confirmDelete({
        itemName: linked.length ? "" : vessel?.name || "",
        itemLabel: "vessel",
        message
      })
    ) {
      return;
    }

    await SeavAPI.deleteItemById(STORAGE_KEY, vesselId);

    renderVessels();
    document.dispatchEvent(new CustomEvent("seav:data-updated"));
  }
});

  }

  // Public entry point for pages other than vessels.html that lazy-load this
  // file on demand (Dashboard's "Add vessel" quick action) -- lets them
  // (re)run init once the modal markup they fetched in is actually in the
  // DOM, and open straight into the Add form without a synthetic click.
  window.SeavVessels = { initVessels, openAddVesselModal };

  // Runs immediately if the DOM is already ready by the time this script
  // executes (true when lazy-loaded after page load, e.g. from Dashboard),
  // otherwise waits for DOMContentLoaded as before (vessels.html itself,
  // where this script loads before the page has finished parsing).
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initVessels);
  } else {
    initVessels();
  }
})();