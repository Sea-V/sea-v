// /js/seatime.js
(function () {
  "use strict";

  if (!window.Seav) {
    console.warn("[SEA-V] Seav core not found. Did you include js/core.js before seatime.js?");
    return;
  }

  if (!window.SeavData) {
    console.warn("[SEA-V] SeavData not found. Did you include js/seav-data.js before seatime.js?");
    return;
  }

  if (!window.SeavAPI) {
    console.warn("[SEA-V] SeavAPI not found. Did you include js/api.js before seatime.js?");
    return;
  }

  if (!window.SeavState) {
    console.warn("[SEA-V] SeavState not found. Did you include js/state.js before seatime.js?");
    return;
  }

  const {
    KEYS,
    createId,
    toNumber,
    totalQualifyingDays,
    getSeatimeTotals,
    getSeatimeVerificationDisplay,
    getSortedVesselOptions,
    getVesselColor,
    formatDatePretty,
    computeOowSeaService
  } = window.SeavData;

  const STORAGE_KEY = KEYS.SEATIMES;
  const SEATIME_FILE_BUCKET =
    window.SeavApiCore?.STORAGE_BUCKETS?.SEATIME_FILES || "seatime-files";

  async function ensureSeatimeAttachmentsHydrated() {
    const seatimes = getSeatimes();
    if (!seatimes.length || !window.SeavApiCore?.hydrateItemsFileField) return;

    await window.SeavApiCore.hydrateItemsFileField(
      seatimes,
      "attachment",
      SEATIME_FILE_BUCKET
    );
    window.SeavState?.syncCache?.();
  }

  function getSeatimeAttachmentUrl(attachment) {
    return Seav.getFileDisplayUrl(attachment, SEATIME_FILE_BUCKET);
  }

  function hasSeatimeAttachment(attachment) {
    return (
      window.SeavApiCore?.hasStoredFile?.(attachment) ??
      !!getSeatimeAttachmentUrl(attachment)
    );
  }

  // Mirrors the Profile/Vessels upload-box pattern — previously st_attachment
  // was a bare <input type="file"> with no indication an entry already had a
  // testimonial attached before re-uploading.
  function renderSeatimeAttachmentHint(attachmentMeta, { isNewSelection = false } = {}) {
    const hint = document.getElementById("stAttachmentHint");
    const btn = document.getElementById("stAttachmentBtn");

    if (isNewSelection) {
      if (hint) {
        hint.textContent = attachmentMeta?.filename
          ? `New file selected: ${attachmentMeta.filename} — click Save service entry to apply`
          : "New file selected — click Save service entry to apply";
      }
      if (btn) btn.textContent = "Change file";
      return;
    }

    const docUrl = attachmentMeta ? getSeatimeAttachmentUrl(attachmentMeta) : "";
    const filename = attachmentMeta?.filename || "";

    if (hint) {
      hint.textContent = docUrl
        ? (filename ? `Current file: ${filename}` : "Current file uploaded")
        : "No file uploaded yet";
    }

    if (btn) {
      btn.textContent = docUrl ? "Change file" : "Choose file";
    }
  }

  function getSeatimes() {
    return window.SeavState?.seatimes || [];
  }

  function getVessels() {
    return window.SeavState?.vessels || [];
  }

  function getVesselById(vesselId) {
    if (!vesselId) return null;
    return getVessels().find((v) => v.id === vesselId) || null;
  }

  function getDisplayVesselName(entry) {
    const vessel = getVesselById(entry.vesselId);
    return vessel?.name || "—";
  }

  // Blank stays null ("not recorded") so 0 can still be a real answer.
  function optionalNumber(value) {
    const text = String(value ?? "").trim();
    if (!text) return null;
    const n = Math.round(Number(text));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  // v586: miles and owner / guest days sit under the total, so the table
  // keeps its MCA columns.
  function extrasLine(entry) {
    const parts = [];
    if (entry?.nauticalMiles != null) parts.push(`${Number(entry.nauticalMiles).toLocaleString("en-GB")} NM`);
    if (entry?.ownerGuestDays != null) parts.push(`${entry.ownerGuestDays} owner / guest days`);
    return parts.length ? `<br><small class="muted">${Seav.escapeHtml(parts.join(" · "))}</small>` : "";
  }

  function getSeatimeDayValue(entry, longKey, shortKey) {
  return toNumber(entry?.[longKey] ?? entry?.[shortKey] ?? 0);
}

  function updateServiceKpisFromData(seatimes) {
    const kpiSea = document.getElementById("kpiSea");
    const kpiStandby = document.getElementById("kpiStandby");
    const kpiYard = document.getElementById("kpiYard");
    const kpiWatchkeeping = document.getElementById("kpiWatchkeeping");
    const kpiTotalDays = document.getElementById("kpiTotalDays");
    const kpiOowCapped = document.getElementById("kpiOowCapped");

    if (!kpiSea && !kpiStandby && !kpiYard && !kpiWatchkeeping && !kpiTotalDays && !kpiOowCapped) return;

    const totals = getSeatimeTotals(seatimes);

    if (kpiSea) kpiSea.textContent = String(totals.sea);
    if (kpiStandby) kpiStandby.textContent = String(totals.standby);
    if (kpiYard) kpiYard.textContent = String(totals.yard);
    if (kpiWatchkeeping) kpiWatchkeeping.textContent = String(totals.watchkeeping);
    if (kpiTotalDays) kpiTotalDays.textContent = String(totals.total);

    // 2026-08-05, Jack: raw total above isn't capped to any MCA route, so it
    // was reading as "qualifying" when it isn't. This box reuses the
    // already-verified capped OOW <3000GT calculator (shared with the
    // Milestones page via js/seav-data.js) so a real, standards-based figure
    // sits next to the raw one instead of replacing it.
    if (kpiOowCapped) {
      const oow = computeOowSeaService(seatimes, getVessels());
      kpiOowCapped.textContent = String(oow.totalQualifying15m);
    }
  }

  // The OOW <3000GT and Master <3000GT eligibility trackers (updateOowTracker,
  // updateMasterTracker, and the seav_oow_master_confirmed localStorage tick
  // box) were removed 2026-08-21. Every deck route now has its own milestone
  // on achievements.html driven by the same computeOowSeaService /
  // computeMasterSeaService helpers in js/seav-data.js, so this page duplicated
  // one route's progress. The capped KPI above still uses computeOowSeaService.

  const SEATIME_TABLE_HEAD = `
    <thead>
      <tr>
        <th colspan="3">Vessel &amp; capacity</th>
        <th colspan="2">Service period</th>
        <th colspan="5">Qualifying days</th>
        <th colspan="2">Evidence</th>
        <th></th>
      </tr>
      <tr>
        <th>Vessel</th>
        <th>Flag / GT</th>
        <th>Capacity</th>
        <th>Signed on</th>
        <th>Signed off</th>
        <th>Sea</th>
        <th>Standby</th>
        <th>Yard</th>
        <th>Watch</th>
        <th>Total</th>
        <th>Status</th>
        <th>SST file</th>
        <th class="seatime-actions-head" aria-label="Actions"></th>
      </tr>
    </thead>
  `;

  function buildSeatimeRowHtml(x) {
    const seatimeId = x.id || "";
    const linkedVessel = getVesselById(x.vesselId);

    const displayVesselName = getDisplayVesselName(x);
    const flag = x.flag || linkedVessel?.flag || "—";
    const gt = x.gt || linkedVessel?.gt || "";

    const flagGt = [
      flag ? Seav.escapeHtml(flag) : "—",
      gt ? `${Seav.escapeHtml(gt)} GT` : "—"
    ].join(" • ");

    const total = totalQualifyingDays(x);
    const verificationDisplay = getSeatimeVerificationDisplay(x.verificationStatus || "Logged");

    const attachmentUrl = getSeatimeAttachmentUrl(x.attachment);
    const hasAttachment = hasSeatimeAttachment(x.attachment);

    const attachCell = attachmentUrl
      ? `<a class="seatime-file-link" href="${Seav.escapeHtml(attachmentUrl)}" target="_blank" rel="noopener">View</a>`
      : hasAttachment
        ? `<small class="seatime-no-file">Loading…</small>`
        : `<small class="seatime-no-file" title="No sea service testimonial uploaded">None</small>`;

    return `
      <tr data-seatime-id="${Seav.escapeHtml(seatimeId)}">
        <td>${Seav.escapeHtml(displayVesselName)}</td>
        <td>${flagGt}</td>
        <td>${Seav.escapeHtml(x.capacityServed || "—")}</td>
        <td>${formatDatePretty(x.dateJoined)}${x.locationJoined ? `<br><small class="muted">${Seav.escapeHtml(x.locationJoined)}</small>` : ""}</td>
        <td>${x.dateLeft ? formatDatePretty(x.dateLeft) : "Present"}${x.locationLeft ? `<br><small class="muted">${Seav.escapeHtml(x.locationLeft)}</small>` : ""}</td>
        <td>${getSeatimeDayValue(x, "actualSeaServiceDays", "actualSea")}</td>
        <td>${getSeatimeDayValue(x, "standbyServiceDays", "standby")}</td>
        <td>${getSeatimeDayValue(x, "yardServiceDays", "yard")}</td>
        <td>${getSeatimeDayValue(x, "watchkeepingDays", "watchkeeping")}</td>
        <td>${total}${extrasLine(x)}</td>
        <td><div class="seatime-status-cell"><span class="${Seav.escapeHtml(verificationDisplay.className)}">${Seav.escapeHtml(verificationDisplay.label)}</span>${window.SeavTestimonial?.statusHtml(x) || ""}</div></td>
        <td>${attachCell}</td>
        <td class="seatime-actions-cell">
          <button type="button" class="seav-row-menu-btn" id="stMenu-${Seav.escapeHtml(seatimeId)}" data-row-menu aria-haspopup="menu" aria-expanded="false" aria-label="Actions for ${Seav.escapeHtml(displayVesselName)}, ${Seav.escapeHtml(formatDatePretty(x.dateJoined))}">Actions</button>
          <template class="seav-row-menu-items">
            <button type="button" class="seav-row-menu-item" data-edit-seatime-id="${Seav.escapeHtml(seatimeId)}">Edit entry</button>
            <a class="seav-row-menu-item" href="navigation.html?seatime=${encodeURIComponent(seatimeId)}">Add passage plan</a>
            ${window.SeavTestimonial?.actionHtml(x) || ""}
            <div class="seav-row-menu-sep" role="separator"></div>
            <button type="button" class="seav-row-menu-item seav-row-menu-item--danger" data-del-seatime-id="${Seav.escapeHtml(seatimeId)}">Delete entry</button>
          </template>
        </td>
      </tr>
    `;
  }

  // Groups entries by linked vessel so the entries table can render a
  // collapsible section per vessel (same shape as js/tenders.js
  // buildTenderVesselGroups). Vessel order matches the vessel dropdown
  // (getSortedVesselOptions — most recently active first); entries within
  // a group keep whatever order they arrive in (already date-sorted by
  // renderSeatimes before this runs). Purely a rendering change — the
  // flat `seatimes` array passed in is untouched, so the service-summary KPI
  // math (updateServiceKpisFromData) and CSV export (exportSeatimeCsv), which
  // both read straight from getSeatimes(), are unaffected by how entries are
  // grouped for display.
  function buildSeatimeVesselGroups(seatimes) {
    const vessels = getVessels();
    const groups = new Map();

    seatimes.forEach((entry) => {
      const key = entry.vesselId || "";
      if (!groups.has(key)) {
        groups.set(key, {
          vesselId: key,
          vesselName: key ? getDisplayVesselName(entry) : "Unlinked entries",
          vesselColor: key ? getVesselColor(key, vessels) : "",
          entries: []
        });
      }
      groups.get(key).entries.push(entry);
    });

    const vesselOrder = getSortedVesselOptions(vessels).map((v) => v.id);

    return [...groups.values()].sort((a, b) => {
      if (!a.vesselId && !b.vesselId) return 0;
      if (!a.vesselId) return 1;
      if (!b.vesselId) return -1;

      const ai = vesselOrder.indexOf(a.vesselId);
      const bi = vesselOrder.indexOf(b.vesselId);
      return (ai === -1 ? Infinity : ai) - (bi === -1 ? Infinity : bi);
    });
  }

  function renderSeatimeRows(seatimes) {
    const container = document.getElementById("seatimeGroups");
    if (!container) return;

    if (!seatimes.length) {
      container.innerHTML = `
        <div class="seatime-table-wrap">
          <div class="seatime-empty-state">
            <strong>No sea time yet</strong>
            <span>Add each time you signed on a yacht: the dates, and how the days were spent.</span>
          </div>
        </div>
      `;
      return;
    }

    const groups = buildSeatimeVesselGroups(seatimes);

    container.innerHTML = groups
      .map((group) => {
        const totalDays = group.entries.reduce(
          (sum, entry) => sum + totalQualifyingDays(entry),
          0
        );

        return `
          <details class="seatime-vessel-group">
            <summary class="seatime-vessel-group-summary">
              ${group.vesselColor ? `<span class="vessel-color-dot" style="background:${Seav.escapeHtml(group.vesselColor)}"></span>` : ""}
              <span class="seatime-vessel-group-title">
                <strong>${Seav.escapeHtml(group.vesselName)}</strong>
                <small>${totalDays} logged days</small>
              </span>
              <span class="seatime-vessel-group-count">${group.entries.length}</span>
            </summary>
            <div class="seatime-table-wrap">
              <table class="seatime-table">
                ${SEATIME_TABLE_HEAD}
                <tbody>${group.entries.map(buildSeatimeRowHtml).join("")}</tbody>
              </table>
            </div>
          </details>
        `;
      })
      .join("");
  }

  function renderSeatimes() {
    const seatimes = [...getSeatimes()].sort((a, b) => {
      const aDate = a.dateJoined ? new Date(a.dateJoined) : new Date(0);
      const bDate = b.dateJoined ? new Date(b.dateJoined) : new Date(0);
      return bDate - aDate;
    });

    renderSeatimeRows(seatimes);
    updateServiceKpisFromData(seatimes);
  }

  function populateSeattimeVesselOptions() {
    const select = document.getElementById("st_vessel");
    if (!select || select.tagName !== "SELECT") return;

    const currentValue = select.value || "";
    const vessels = getSortedVesselOptions(getVessels());

    select.innerHTML = `
      <option value="">Choose from your vessel list</option>
      ${vessels
        .map((v) => `<option value="${Seav.escapeHtml(v.id)}">${Seav.escapeHtml(v.name)}</option>`)
        .join("")}
    `;

    if (currentValue) {
      select.value = currentValue;
    }

    // Sea Time requires a vessel to submit (see readSeatimeForm validation) --
    // with zero vessels on file the select is empty and the form can't be
    // completed, so surface that plainly instead of letting the user hit a
    // silent validation error after filling in everything else.
    const notice = document.getElementById("stNoVesselNotice");
    if (notice) notice.hidden = vessels.length > 0;
  }

  function csvEscape(value) {
    const str = String(value ?? "");
    return `"${str.replace(/"/g, '""')}"`;
  }

  function downloadCsv(filename, rows) {
    const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();

    URL.revokeObjectURL(url);
  }

  function exportSeatimeCsv() {
    const seatimes = getSeatimes();

    const rows = [[
      "Vessel Name",
      "Flag",
      "Gross Tonnage (GT)",
      "IMO / Official Number",
      "Capacity Served",
      "Date Joined",
      "Location Signed On",
      "Date Left",
      "Location Signed Off",
      "Actual Sea Service (Days)",
      "Standby Service (Days)",
      "Yard Service (Days)",
      "Watchkeeping Service (Days)",
      "Total Qualifying Service (Days)",
      "Verification Status",
      "Notes"
    ]];

    seatimes.forEach((x) => {
      const linkedVessel = getVesselById(x.vesselId);

      rows.push([
        getDisplayVesselName(x),
        x.flag || linkedVessel?.flag || "",
        x.gt || linkedVessel?.gt || "",
        x.imoOfficialNumber || linkedVessel?.imoOfficialNumber || "",
        x.capacityServed || "",
        x.dateJoined || "",
        x.locationJoined || "",
        x.dateLeft || "",
        x.locationLeft || "",
        getSeatimeDayValue(x, "actualSeaServiceDays", "actualSea"),
        getSeatimeDayValue(x, "standbyServiceDays", "standby"),
        getSeatimeDayValue(x, "yardServiceDays", "yard"),
        getSeatimeDayValue(x, "watchkeepingDays", "watchkeeping"),
        totalQualifyingDays(x),
        x.verificationStatus || "Logged",
        x.notes || ""
      ]);
    });

    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(`sea-service-export-${today}.csv`, rows);
  }

  // v600: offers the total of the passages linked to this entry. Jack: an
  // option, not automatic, as a captain signs this figure, and the links may
  // not cover the whole contract. The button only fills the normal field, so
  // nothing changes until Save, and a later link never changes a saved figure.
  // A new entry has no id yet, so no passages can be linked to it.
  let linkedMilesEntryId = "";
  let linkedMilesFigure = null;

  function syncLinkedMilesButton() {
    const button = document.getElementById("stLinkedMilesUse");
    if (!button) return;
    const inUse = document.getElementById("st_miles")?.value === String(linkedMilesFigure);
    button.disabled = inUse;
    button.textContent = inUse ? "In use" : "Use this figure";
  }

  async function renderLinkedPassageMiles(entryId) {
    linkedMilesEntryId = entryId || "";
    const requestedFor = linkedMilesEntryId;
    const box = document.getElementById("stLinkedMiles");
    if (!box) return;

    const linked = requestedFor
      ? (window.SeavState?.navigationAreas || []).filter((area) => area.seatimeId === requestedFor)
      : [];
    const distance = linked.length
      ? await window.SeavNavigationPassage?.getEntriesDistance?.(linked)
      : null;
    if (requestedFor !== linkedMilesEntryId) return;

    if (!distance?.measured) {
      linkedMilesFigure = null;
      box.hidden = true;
      return;
    }

    linkedMilesFigure = Math.min(Math.round(distance.nm), 200000);
    const count = `${linked.length} linked passage${linked.length === 1 ? "" : "s"}`;
    const notMeasured = linked.length - distance.measured;
    document.getElementById("stLinkedMilesText").textContent = [
      count,
      notMeasured ? `${notMeasured} with no route, not counted` : "",
      `${linkedMilesFigure.toLocaleString("en-GB")} NM`
    ].filter(Boolean).join(" · ");
    box.hidden = false;
    syncLinkedMilesButton();
  }

  function initLinkedPassageMiles() {
    const miles = document.getElementById("st_miles");
    document.getElementById("stLinkedMilesUse")?.addEventListener("click", () => {
      if (!miles || linkedMilesFigure == null) return;
      miles.value = String(linkedMilesFigure);
      miles.dispatchEvent(new Event("input", { bubbles: true }));
    });
    miles?.addEventListener("input", syncLinkedMilesButton);
    document.addEventListener("seav:data-updated", () => {
      if (linkedMilesEntryId) renderLinkedPassageMiles(linkedMilesEntryId);
    });
  }

  // v647: "I'm still onboard" hides the sign-off date and saves none.
  function isStillOnboard() {
    return !!document.getElementById("st_current")?.checked;
  }

  function setStillOnboard(on) {
    const box = document.getElementById("st_current");
    if (box) box.checked = !!on;
    const wrap = document.getElementById("st_left_wrap");
    if (wrap) wrap.hidden = !!on;
    if (on) Seav.clearDateTriplet("st_date_left");
  }

  function fillSeatimeForm(entry) {
    populateSeattimeVesselOptions();

    const vesselField = document.getElementById("st_vessel");
    if (vesselField) {
      vesselField.value = entry.vesselId || "";
    }

    document.getElementById("st_flag").value = entry.flag || "";
    document.getElementById("st_gt").value = entry.gt || "";
    document.getElementById("st_imo").value = entry.imoOfficialNumber || "";
    fillPositionSelect(entry.capacityServed || "");
    Seav.fillDateTriplet("st_date_joined", entry.dateJoined || "");
    Seav.fillDateTriplet("st_date_left", entry.dateLeft || "");
    setStillOnboard(!!entry.id && !entry.dateLeft);

    const locationJoinedEl = document.getElementById("st_location_joined");
    const locationLeftEl = document.getElementById("st_location_left");
    if (locationJoinedEl) locationJoinedEl.value = entry.locationJoined || "";
    if (locationLeftEl) locationLeftEl.value = entry.locationLeft || "";

    renderSeatimeAttachmentHint(entry.attachment || null, { isNewSelection: false });

    document.getElementById("st_actual_sea").value =
      entry.actualSeaServiceDays > 0 ? String(entry.actualSeaServiceDays) : "";
    document.getElementById("st_standby").value =
      entry.standbyServiceDays > 0 ? String(entry.standbyServiceDays) : "";
    document.getElementById("st_yard").value =
      entry.yardServiceDays > 0 ? String(entry.yardServiceDays) : "";
    document.getElementById("st_watchkeeping").value =
      entry.watchkeepingDays > 0 ? String(entry.watchkeepingDays) : "";
    document.getElementById("st_owner_guest").value =
      entry.ownerGuestDays == null ? "" : String(entry.ownerGuestDays);
    document.getElementById("st_miles").value =
      entry.nauticalMiles == null ? "" : String(entry.nauticalMiles);
    renderLinkedPassageMiles(entry.id);
    document.getElementById("st_status").value =
      entry.verificationStatus === "Pending Verification" ? "Pending Verification" : "Logged";
    document.getElementById("st_notes").value = entry.notes || "";
    const fullCharge = document.getElementById("st_engine_full_charge");
    if (fullCharge) fullCharge.checked = !!entry.engineWatchFullCharge;
    syncEngineBlock();

    const editId = document.getElementById("st_edit_index");
    if (editId) editId.value = entry.id || "";

    if (window.SeavModals?.openModal) {
      window.SeavModals.openModal("seatimeModal");
    }
  }

  // Rebuilt on every fill/reset so an old free-text value gets its own
  // "(saved earlier)" option instead of the select blanking it.
  function fillPositionSelect(value) {
    const select = document.getElementById("st_role");
    if (!select || !window.SeavData?.getPositionOptionsHtml) return;
    select.innerHTML = window.SeavData.getPositionOptionsHtml(value);
  }

  // v641: the engineer tick and the missing-kW prompt, only for an
  // engineering position.
  function syncEngineBlock() {
    const block = document.getElementById("stEngineBlock");
    if (!block) return;
    const role = document.getElementById("st_role")?.value || "";
    const kind = window.SeavData?.engineRoleKind?.({ capacityServed: role }, getVessels()) || "";
    block.hidden = !kind;
    const vessel = getVessels().find((v) => v.id === document.getElementById("st_vessel")?.value);
    const note = document.getElementById("stEngineKwNote");
    if (note) note.hidden = !kind || !vessel || !!String(vessel.engine_kw || "").trim();
  }

  function resetSeatimeForm(form) {
    form.reset();
    fillPositionSelect("");

    document.getElementById("st_edit_index").value = "";
    Seav.clearDateTriplet("st_date_joined");
    Seav.clearDateTriplet("st_date_left");
    setStillOnboard(false);
    document.getElementById("st_actual_sea").value = "";
    document.getElementById("st_standby").value = "";
    document.getElementById("st_yard").value = "";
    document.getElementById("st_watchkeeping").value = "";
    document.getElementById("st_owner_guest").value = "";
    document.getElementById("st_miles").value = "";
    renderLinkedPassageMiles("");

    renderSeatimeAttachmentHint(null, { isNewSelection: false });
    syncEngineBlock();

    populateSeattimeVesselOptions();
  }

  function applyVesselDefaultsToForm(vesselId) {
    const vessel = getVesselById(vesselId);
    if (!vessel) return;

    const flagEl = document.getElementById("st_flag");
    const gtEl = document.getElementById("st_gt");
    const imoEl = document.getElementById("st_imo");

    if (flagEl) flagEl.value = vessel.flag || "";
    if (gtEl) gtEl.value = vessel.gt || "";
    if (imoEl) imoEl.value = vessel.imoOfficialNumber || vessel.imo || "";

    // Start the position from the vessel's role when none is chosen yet.
    const roleEl = document.getElementById("st_role");
    if (roleEl && !roleEl.value && (vessel.vessel_role || vessel.role)) {
      fillPositionSelect(vessel.vessel_role || vessel.role);
    }
  }

  function readSeatimeForm() {
    const vesselValue = document.getElementById("st_vessel")?.value || "";

    return {
      id: document.getElementById("st_edit_index")?.value || "",
      vesselId: vesselValue,
      flag: document.getElementById("st_flag")?.value.trim() || "",
      gt: document.getElementById("st_gt")?.value.trim() || "",
      imoOfficialNumber: document.getElementById("st_imo")?.value.trim() || "",
      capacityServed: document.getElementById("st_role")?.value.trim() || "",
      dateJoined: Seav.readDateTriplet("st_date_joined"),
      dateLeft: isStillOnboard() ? "" : Seav.readDateTriplet("st_date_left"),
      stillOnboard: isStillOnboard(),
      locationJoined: document.getElementById("st_location_joined")?.value.trim() || "",
      locationLeft: document.getElementById("st_location_left")?.value.trim() || "",
      actualSeaServiceDays: toNumber(document.getElementById("st_actual_sea")?.value),
      standbyServiceDays: toNumber(document.getElementById("st_standby")?.value),
      yardServiceDays: toNumber(document.getElementById("st_yard")?.value),
      watchkeepingDays: toNumber(document.getElementById("st_watchkeeping")?.value),
      // v586: blank = not recorded (null), unlike the MCA day fields.
      ownerGuestDays: optionalNumber(document.getElementById("st_owner_guest")?.value),
      nauticalMiles: optionalNumber(document.getElementById("st_miles")?.value),
      // Saved only while the tick is shown (an engineering position).
      engineWatchFullCharge:
        !document.getElementById("stEngineBlock")?.hidden &&
        !!document.getElementById("st_engine_full_charge")?.checked,
      verificationStatus: document.getElementById("st_status")?.value || "Logged",
      notes: document.getElementById("st_notes")?.value.trim() || "",
      file: document.getElementById("st_attachment")?.files?.[0] || null
    };
  }

  async function buildSeatimeAttachment(file, existingAttachment, seatimeId) {
    return window.SeavUpload?.uploadToStorage({
      bucket: "seatime-files",
      entityId: seatimeId,
      file,
      existingMeta: existingAttachment,
      kind: "Sea time attachment"
    }) ?? existingAttachment ?? null;
  }

  async function saveSeatimeData(seatimeData) {
    await SeavAPI.upsertItemById(STORAGE_KEY, seatimeData);
  }

  // The Training Record Book form lived here until 2026-08-16. It moved to
  // the Milestones page (achievements.html #trbModal, js/achievements.js)
  // because the TRB is an OOW <3000GT requirement on MCA form MSF 4343,
  // not a measure of sea time. The data is unchanged — still profile.trbStatus
  // / trbTargetQualification / trbNotes, saved through the same profile path.

  // Guards against double-initialization when this file is lazy-loaded onto
  // a page other than seatime.html (see Dashboard's "Log sea time" quick
  // action, js/dashboard.js) -- mirrors the same guard added to
  // js/vessels.js for the equivalent Add Vessel flow. Checked AFTER the
  // DOM-readiness guard below so an early call (before the modal markup has
  // actually landed in the DOM) doesn't block a later, real init.
  let seatimeInited = false;

  // Mirrors js/vessels.js's openAddVesselModal() / js/certificates.js's
  // openAddModal() -- public entry point Dashboard calls after lazy-loading
  // this file and injecting #seatimeModal, so the form always starts clean.
  function openAddSeatimeModal() {
    const form = document.getElementById("seatimeForm");
    if (form) resetSeatimeForm(form);
    if (window.SeavModals?.openModal) {
      window.SeavModals.openModal("seatimeModal");
    } else {
      const modal = document.getElementById("seatimeModal");
      if (modal) modal.hidden = false;
    }
  }

  function initSeatime() {
    if (seatimeInited) return;
    if (
      !document.getElementById("seatimeBody") &&
      !document.getElementById("seatimeForm") &&
      !document.getElementById("btnExportSeatimeCsv")
    ) return;
    seatimeInited = true;
    initLinkedPassageMiles();
    fillPositionSelect("");

    const runRefresh = async () => {
      try {
        await ensureSeatimeAttachmentsHydrated();
      } catch (err) {
        console.warn("[SEA-V] Sea time attachment hydration failed:", err);
      }
      populateSeattimeVesselOptions();
      renderSeatimes();
    };

    Seav.bindStateRefresh(runRefresh, { label: "Sea time refresh" });

    const exportBtn = document.getElementById("btnExportSeatimeCsv");
    if (exportBtn) {
      exportBtn.addEventListener("click", (e) => {
        e.preventDefault();
        exportSeatimeCsv();
      });
    }

    const seatimeForm = document.getElementById("seatimeForm");
    const vesselSelect = document.getElementById("st_vessel");

    const stAttachmentInput = document.getElementById("st_attachment");
    const stAttachmentBtn = document.getElementById("stAttachmentBtn");
    if (stAttachmentBtn && stAttachmentInput) {
      stAttachmentBtn.addEventListener("click", () => stAttachmentInput.click());
    }
    if (stAttachmentInput) {
      stAttachmentInput.addEventListener("change", () => {
        const file = stAttachmentInput.files?.[0] || null;
        renderSeatimeAttachmentHint(file ? { filename: file.name } : null, { isNewSelection: !!file });
      });
    }

    if (vesselSelect) {
      vesselSelect.addEventListener("change", () => {
        applyVesselDefaultsToForm(vesselSelect.value);
        syncEngineBlock();
      });
    }
    document.getElementById("st_role")?.addEventListener("change", syncEngineBlock);
    document.getElementById("st_current")?.addEventListener("change", (e) => setStillOnboard(e.target.checked));

    if (seatimeForm) {
      seatimeForm.addEventListener("submit", async (e) => {
        e.preventDefault();

        const formData = readSeatimeForm();

        if (
          !formData.vesselId ||
          !formData.capacityServed ||
          !formData.dateJoined ||
          (!formData.dateLeft && !formData.stillOnboard)
        ) {
          Seav.notify(
            "error",
            "Add the details",
            "Add the vessel, your position, and the dates you joined and left (or tick \"I'm still onboard\")."
          );
          return;
        }

        const todayIso = new Date().toISOString().slice(0, 10);
        if (formData.stillOnboard && formData.dateJoined > todayIso) {
          Seav.notify("error", "Check the dates", "You can't be onboard now from a date that hasn't come yet.");
          return;
        }
        // An open entry counts up to today in every check below.
        const effectiveLeft = formData.dateLeft || todayIso;

        if (new Date(effectiveLeft) < new Date(formData.dateJoined)) {
          Seav.notify(
            "error",
            "Check the dates",
            "The date you left can't be before the date you joined."
          );
          return;
        }

        // v572, from the 2026-10-04 audit: watchkeeping days are sea days
        // spent on watch (MSN 1858 §4.2), so they can never exceed the sea
        // days, and the day breakdown can never add up to more days than
        // the crew member was signed on. Both used to save silently.
        if (formData.watchkeepingDays > formData.actualSeaServiceDays) {
          Seav.notify(
            "error",
            "Check watchkeeping days",
            `Watchkeeping days (${formData.watchkeepingDays}) are sea days spent on watch, so they can't be more than your actual sea days (${formData.actualSeaServiceDays}).`
          );
          return;
        }

        const signedOn =
          Math.round((new Date(effectiveLeft) - new Date(formData.dateJoined)) / 86400000) + 1;
        const loggedDays =
          formData.actualSeaServiceDays + formData.standbyServiceDays + formData.yardServiceDays;
        if (signedOn > 0 && formData.ownerGuestDays != null && formData.ownerGuestDays > signedOn) {
          Seav.notify(
            "error",
            "Check owner / guest days",
            `Owner / guest days (${formData.ownerGuestDays}) can't be more than the ${signedOn} days you were signed on.`
          );
          return;
        }

        if (signedOn > 0 && loggedDays > signedOn) {
          Seav.notify(
            "error",
            "Too many days for these dates",
            `Sea, standby and yard days add up to ${loggedDays}, but you were signed on for ${signedOn} days. Check the numbers or the dates.`
          );
          return;
        }

        // v589: you can only be signed on one yacht on any day. Two entries
        // that share more than a changeover day (leave one yacht and join
        // the next on the same date) are a duplicate or a mistake, and the
        // day buckets (sea / standby / yard) of both would count twice.
        // The onboard totals already count each day once
        // (SeavData.uniqueSignedOnDays); this stops the overlap at source.
        const clash = getSeatimes().find((item) => {
          if (item.id === formData.id || !item.dateJoined) return false;
          const start = item.dateJoined > formData.dateJoined ? item.dateJoined : formData.dateJoined;
          const itemLeft = item.dateLeft || todayIso;
          const end = itemLeft < effectiveLeft ? itemLeft : effectiveLeft;
          return start < end;
        });
        if (clash) {
          Seav.notify(
            "error",
            "Dates overlap another entry",
            `These dates overlap your ${getDisplayVesselName(clash)} entry (${formatDatePretty(clash.dateJoined)} – ${clash.dateLeft ? formatDatePretty(clash.dateLeft) : "Present"}). You can only be signed on one vessel at a time; one shared changeover day is fine.`
          );
          return;
        }

        const existingEntry = formData.id
          ? getSeatimes().find((item) => item.id === formData.id) || null
          : null;

        await Seav.withSaving(async () => {
        const seatimeId = formData.id || createId("seatime");

        const attachment = await buildSeatimeAttachment(
          formData.file,
          existingEntry?.attachment || null,
          seatimeId
        );

        if (formData.file && !attachment) return;

        const now = new Date().toISOString();

        const seatimeData = {
          id: seatimeId,
          vesselId: formData.vesselId,
          flag: formData.flag,
          gt: formData.gt,
          imoOfficialNumber: formData.imoOfficialNumber,
          capacityServed: formData.capacityServed,
          dateJoined: formData.dateJoined,
          dateLeft: formData.dateLeft,
          locationJoined: formData.locationJoined,
          locationLeft: formData.locationLeft,
          actualSeaServiceDays: formData.actualSeaServiceDays,
          standbyServiceDays: formData.standbyServiceDays,
          yardServiceDays: formData.yardServiceDays,
          watchkeepingDays: formData.watchkeepingDays,
          ownerGuestDays: formData.ownerGuestDays,
          nauticalMiles: formData.nauticalMiles,
          engineWatchFullCharge: formData.engineWatchFullCharge,
          verificationStatus: formData.verificationStatus,
          notes: formData.notes,
          attachment,
          createdAt: existingEntry?.createdAt || now,
          updatedAt: now
        };

        await saveSeatimeData(seatimeData);

        resetSeatimeForm(seatimeForm);

        if (window.SeavModals?.closeAllModals) {
          window.SeavModals.closeAllModals();
        }

        Seav.notify("success", "Sea time saved", "");

        if (window.Seav.app?.refreshAll) {
          await window.Seav.app.refreshAll();
        } else {
          renderSeatimes();
        }
        }, { sub: "Saving sea time entry" });
      });
    }

    document.addEventListener("click", async (e) => {
      const editBtn = e.target.closest("[data-edit-seatime-id]");
      if (editBtn) {
        e.preventDefault();

        const seatimeId = editBtn.getAttribute("data-edit-seatime-id");
        const entry = getSeatimes().find((item) => item.id === seatimeId);

        if (!entry) return;

        fillSeatimeForm(entry);
        return;
      }

      const delBtn = e.target.closest("[data-del-seatime-id]");
      if (!delBtn) return;

      e.preventDefault();

      const seatimeId = delBtn.getAttribute("data-del-seatime-id");
      const entry = getSeatimes().find((item) => item.id === seatimeId);
      const vesselName = entry ? getDisplayVesselName(entry) : "this sea service entry";

      if (
        !Seav.confirmDelete({
          itemName: vesselName !== "—" ? vesselName : "",
          itemLabel: "sea service entry"
        })
      ) {
        return;
      }

      await SeavAPI.deleteItemById(STORAGE_KEY, seatimeId);

      if (window.Seav.app?.refreshAll) {
        await window.Seav.app.refreshAll();
      } else {
        renderSeatimes();
      }
    });

  }

  window.SeavSeatime = { initSeatime, openAddSeatimeModal };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSeatime);
  } else {
    initSeatime();
  }
})();