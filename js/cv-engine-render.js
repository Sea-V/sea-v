// /js/cv-engine-render.js
(function () {
  "use strict";
  const M = window.SeavCvModel;
  if (!M) return;
  const {
    escapeHtml, splitParagraphs,
    getVesselRole, formatVesselSubline,
    formatProfileDob, splitProfileLines, splitProfileList, LOGO_SRC
  } = M;
  function renderBrandMark(showBranding) {
    if (!showBranding) return "";
    return `
      <div class="cv-brand-mark" title="Built with SEA-V">
        <img src="${escapeHtml(LOGO_SRC)}" alt="SEA-V" />
      </div>
    `;
  }

  function renderPhoto(photoUrl, className) {
    if (!photoUrl) return "";
    return `<div class="${className}"><img src="${escapeHtml(photoUrl)}" alt="" /></div>`;
  }

  function renderSeavSidebarBlock(title, bodyHtml) {
    if (!bodyHtml) return "";
    return `
      <section class="cv-seav-side-block">
        <h2 class="cv-seav-side-title">${escapeHtml(title)}</h2>
        <div class="cv-seav-side-body">${bodyHtml}</div>
      </section>
    `;
  }

  function renderSeavContact(profile) {
    const parts = [profile.phone, profile.email, profile.location].filter(Boolean);
    if (!parts.length) return "";
    return `<p class="cv-seav-contact-line">${parts
      .map((part) => `<span>${escapeHtml(part)}</span>`)
      .join("")}</p>`;
  }

  // Each line is tagged with what it actually is (Nationality/Passport/Visa)
  // so e.g. a British nationality + a British passport don't show up as two
  // unlabelled "British" lines with no indication of what either one means.
  function renderSeavNationality(profile) {
    const lines = [];
    if (profile.nationality) lines.push({ label: "Nationality", value: profile.nationality });
    splitProfileList(profile.passportsHeld).forEach((value) =>
      lines.push({ label: "Passport", value })
    );
    splitProfileLines(profile.visasHeld).forEach((value) =>
      lines.push({ label: "Visa", value })
    );
    if (!lines.length) return "";
    return lines
      .map(({ label, value }) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`)
      .join("");
  }

  function renderSeavExperience(vessels) {
    // No vessels yet (green crew): the section is left out of the CV
    // altogether. The editor's "Vessel experience" group says how to add one.
    if (!vessels.length) return "";

    return vessels
      .map((vessel) => {
        const role = vessel.cvRole || getVesselRole(vessel);
        const subline = formatVesselSubline(vessel);
        const descriptionHtml = vessel.cvDescription
          ? splitParagraphs(vessel.cvDescription)
              .map((p) => `<p class="cv-seav-job-desc">${escapeHtml(p)}</p>`)
              .join("")
          : "";

        return `
          <article class="cv-seav-job">
            <h3 class="cv-seav-job-title">
              <span>${escapeHtml(vessel.dateRange)}</span>
              <span class="cv-seav-job-sep">|</span>
              <span>${escapeHtml(role || "Crew member")}</span>
              <span class="cv-seav-job-sep">|</span>
              <span>${escapeHtml(vessel.name || "Yacht")}</span>
            </h3>
            ${subline ? `<p class="cv-seav-job-subline">${escapeHtml(subline)}</p>` : ""}
            ${descriptionHtml}
          </article>
        `;
      })
      .join("");
  }

  // v572: work ashore, laid out like the yacht jobs above it.
  function renderSeavLandExperience(items) {
    if (!items?.length) return "";
    return `
      <section class="cv-seav-main cv-seav-land">
        <h2 class="cv-seav-section-title">Land-Based Experience</h2>
        ${items
          .map(
            (item) => `
              <article class="cv-seav-job">
                <h3 class="cv-seav-job-title">
                  <span>${escapeHtml(item.dateRange)}</span>
                  <span class="cv-seav-job-sep">|</span>
                  <span>${escapeHtml(item.role || "Role")}</span>
                  ${item.employer ? `<span class="cv-seav-job-sep">|</span><span>${escapeHtml(item.employer)}</span>` : ""}
                </h3>
                ${item.location ? `<p class="cv-seav-job-subline">${escapeHtml(item.location)}</p>` : ""}
                ${item.description ? `<p class="cv-seav-job-desc">${escapeHtml(item.description)}</p>` : ""}
              </article>`
          )
          .join("")}
      </section>
    `;
  }

  // Audit 2026-12: the sea service summary agents and captains look for.
  // One row per vessel + position; the total is sea + standby + yard
  // (watchkeeping is part of sea days, shown but never added — v568).
  function formatDays(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString("en-GB") : "0";
  }

  function renderSeavSeaService(summary) {
    if (!summary?.rows?.length) return "";
    const t = summary.totals || {};
    return `
      <section class="cv-seav-main cv-seav-sea-service">
        <h2 class="cv-seav-section-title">Sea Service</h2>
        <table class="cv-seav-sea-table">
          <thead>
            <tr>
              <th scope="col" class="cv-seav-sea-vessel">Vessel / position</th>
              <th scope="col" class="cv-seav-sea-dates">Dates</th>
              <th scope="col" class="cv-seav-sea-num">Sea</th>
              <th scope="col" class="cv-seav-sea-num">Standby</th>
              <th scope="col" class="cv-seav-sea-num">Yard</th>
              <th scope="col" class="cv-seav-sea-num">Watch</th>
              <th scope="col" class="cv-seav-sea-num">Total</th>
            </tr>
          </thead>
          <tbody>
            ${summary.rows
              .map(
                (row) => `
              <tr>
                <td class="cv-seav-sea-vessel">
                  <strong>${escapeHtml(row.vessel || "Vessel")}</strong>
                  ${row.position ? `<small>${escapeHtml(row.position)}</small>` : ""}
                </td>
                <td class="cv-seav-sea-dates">${escapeHtml(row.dateRange || "")}</td>
                <td class="cv-seav-sea-num">${formatDays(row.sea)}</td>
                <td class="cv-seav-sea-num">${formatDays(row.standby)}</td>
                <td class="cv-seav-sea-num">${formatDays(row.yard)}</td>
                <td class="cv-seav-sea-num">${formatDays(row.watchkeeping)}</td>
                <td class="cv-seav-sea-num cv-seav-sea-total">${formatDays(row.total)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colspan="2">Total days</th>
              <td class="cv-seav-sea-num">${formatDays(t.sea)}</td>
              <td class="cv-seav-sea-num">${formatDays(t.standby)}</td>
              <td class="cv-seav-sea-num">${formatDays(t.yard)}</td>
              <td class="cv-seav-sea-num">${formatDays(t.watchkeeping)}</td>
              <td class="cv-seav-sea-num cv-seav-sea-total">${formatDays(t.total)}</td>
            </tr>
          </tfoot>
        </table>
        <p class="cv-seav-sea-note">Days. Watchkeeping days are sea days spent on watch, so they are not added to the total.</p>
      </section>
    `;
  }

  function renderSeavReferences(references) {
    if (!references.length) return "";

    return `
      <section class="cv-seav-references">
        <h2 class="cv-seav-section-title">References</h2>
        <div class="cv-seav-ref-grid">
          ${references
            .map(
              (ref) => `
                <article class="cv-seav-ref">
                  <p class="cv-seav-ref-name">${escapeHtml(ref.name)}</p>
                  ${ref.detail ? `<p class="cv-seav-ref-detail">${escapeHtml(ref.detail)}</p>` : ""}
                  ${ref.email ? `<p class="cv-seav-ref-email">${escapeHtml(ref.email)}</p>` : ""}
                </article>
              `
            )
            .join("")}
        </div>
      </section>
    `;
  }

  // Empty mount div only -- the actual QR canvas is drawn into it by
  // js/cv-generator.js's renderCvQrCode() right after this HTML string is
  // set as innerHTML (qrcodejs needs a live DOM node to mount into, it
  // can't be rendered as part of a plain HTML string like everything
  // else here). Same two-step pattern the dashboard's share panel uses.
  function renderSeavQrFooter(doc) {
    if (!doc.qrUrl) return "";
    return `
      <footer class="cv-seav-qr-footer">
        <div class="cv-seav-qr-code" id="cvQrCode" role="img" aria-label="QR code linking to my SEA-V profile"></div>
        <p class="cv-seav-qr-caption">Scan to see my SEA-V profile</p>
      </footer>
    `;
  }

  function renderSeav(doc) {
    const { profile, sections } = doc;

    // certList carries the expiry text (audit 2026-12); older docs only
    // have certStrip (plain names).
    const certItems = Array.isArray(doc.certList) && doc.certList.length
      ? doc.certList
      : (doc.certStrip || []).map((label) => ({ label, expiry: "" }));
    const certList =
      sections.showCerts && certItems.length
        ? `<ul class="cv-seav-plain-list cv-seav-cert-list">${certItems
            .map(
              (item) =>
                `<li>${escapeHtml(item.label)}${
                  item.expiry ? ` <span class="cv-seav-cert-expiry">${escapeHtml(item.expiry)}</span>` : ""
                }</li>`
            )
            .join("")}</ul>`
        : "";

    const languagesList =
      sections.showLanguages !== false && doc.languages?.length
        ? `<ul class="cv-seav-plain-list">${doc.languages
            .map((item) => `<li>${escapeHtml(item)}</li>`)
            .join("")}</ul>`
        : "";

    const specialistList =
      sections.showEducation && doc.specialistQualifications.length
        ? `<ul class="cv-seav-plain-list">${doc.specialistQualifications
            .map((item) => `<li>${escapeHtml(item.title)}</li>`)
            .join("")}</ul>`
        : "";

    const milestonesHtml =
      sections.showHighlights && doc.highlights.length
        ? `<p class="cv-seav-extra">${doc.highlights
            .map((line) => escapeHtml(line))
            .join("<br />")}</p>`
        : "";

    // v572: an interest may carry its highlights underneath (switchable).
    const hobbiesList =
      sections.showHobbies !== false && doc.hobbies?.length
        ? `<ul class="cv-seav-plain-list">${doc.hobbies
            .map((item) => {
              const title = typeof item === "string" ? item : item.title;
              const lines = typeof item === "string" ? [] : item.highlights || [];
              return `<li>${escapeHtml(title)}${lines
                .map((line) => `<span class="cv-seav-hobby-highlight">${escapeHtml(line)}</span>`)
                .join("")}</li>`;
            })
            .join("")}</ul>`
        : "";

    const qualitiesHtml =
      sections.showQualities !== false && doc.qualities?.length
        ? `<p class="cv-seav-extra">${escapeHtml(doc.qualities.join(", "))}</p>`
        : "";

    const dob = formatProfileDob(profile.dob);

    // v561: date of birth, nationality and availability each have their own
    // switch in the CV generator (default on); hobbies are a new block.
    const sidebarHtml = [
      sections.showContact ? renderSeavSidebarBlock("Contact", renderSeavContact(profile)) : "",
      dob && sections.showDob !== false
        ? renderSeavSidebarBlock("Date of Birth", `<p>${escapeHtml(dob)}</p>`)
        : "",
      sections.showNationality !== false
        ? renderSeavSidebarBlock("Nationality & Visas", renderSeavNationality(profile))
        : "",
      profile.availability && sections.showAvailability !== false
        ? renderSeavSidebarBlock("Availability", `<p>${escapeHtml(profile.availability)}</p>`)
        : "",
      renderSeavSidebarBlock("Languages", languagesList),
      renderSeavSidebarBlock("Yacht Qualifications", certList),
      renderSeavSidebarBlock("Other Qualifications", specialistList),
      renderSeavSidebarBlock("Skills & Qualities", qualitiesHtml),
      renderSeavSidebarBlock("Milestones", milestonesHtml),
      // v562: one Navigation line of the chosen countries.
      renderSeavSidebarBlock(
        "Navigation",
        sections.showNavigation !== false && doc.navigationCountries?.length
          ? `<p class="cv-seav-extra">${escapeHtml(doc.navigationCountries.join(", "))}</p>`
          : ""
      ),
      renderSeavSidebarBlock("Hobbies & Interests", hobbiesList)
    ].join("");

    const photoHtml = doc.photoUrl
      ? `<div class="cv-seav-photo-wrap">${renderPhoto(doc.photoUrl, "cv-seav-photo")}</div>`
      : "";

    const colorClass = `cv-color-${doc.template || "seav"}`;

    return `
      ${renderBrandMark(sections.showSeavBranding)}
      <div class="cv-seav ${escapeHtml(colorClass)}">
        <div class="cv-seav-layout">
          <aside class="cv-seav-sidebar">
            ${photoHtml}
            <div class="cv-seav-sidebar-inner">${sidebarHtml}</div>
          </aside>

          <div class="cv-seav-content">
            <header class="cv-seav-header">
              <h1 class="cv-seav-name">${escapeHtml(profile.name || "Your Name")}</h1>
              <p class="cv-seav-rank">${escapeHtml(doc.headline)}</p>
              <div class="cv-seav-summary">
                ${doc.summaryParagraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}
              </div>
            </header>

            ${doc.vessels.length ? `<section class="cv-seav-main">
              <h2 class="cv-seav-section-title">Yachting Experience</h2>
              ${renderSeavExperience(doc.vessels)}
            </section>` : ""}

            ${sections.showSeaService !== false ? renderSeavSeaService(doc.seaService) : ""}

            ${renderSeavLandExperience(doc.landExperience)}

            ${sections.showReferences ? renderSeavReferences(doc.references) : ""}
          </div>
        </div>

        ${renderSeavQrFooter(doc)}
      </div>
    `;
  }

  function renderCvHtml(document) {
    return renderSeav(document);
  }

  window.SeavCvRender = {
    renderBrandMark,
    renderPhoto,
    renderSeavSidebarBlock,
    renderSeavContact,
    renderSeavNationality,
    renderSeavExperience,
    renderSeavReferences,
    renderSeavLandExperience,
    renderSeavSeaService,
    renderSeav,
    renderCvHtml
  };
})();