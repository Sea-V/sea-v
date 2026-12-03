// /js/cv-export-docx.js
// Builds a valid .docx (OOXML) Word document straight from the CV document
// model (the same model used to render the on-screen preview), using JSZip —
// the same client-side archive library already used by
// certificates-export.js and payslips-export.js. No external docx library.
//
// Layout mirrors the on-screen CV: a two-column Word table (sidebar cell +
// main content cell), with the profile photo embedded as a real image.
(function () {
  "use strict";
  const M = window.SeavCvModel;
  if (!M) return;
  const { formatVesselSubline, formatProfileDob, splitProfileLines, splitProfileList, splitParagraphs } = M;

  const ACCENT = "1F3864";
  const MUTED = "555555";

  // Word colours (hex, no leading #) per sidebar colour scheme — mirrors
  // the CSS custom-property overrides in cv-generator.css so the exported
  // Word doc's sidebar matches whatever's shown on screen/PDF.
  const SIDEBAR_COLOR_SCHEMES = {
    seav: { fill: "172438", text: "FFFFFF", heading: "5BBCFF" },
    "ocean-blue": { fill: "123A4A", text: "FFFFFF", heading: "38B2AC" },
    "simple-green": { fill: "DCEDD2", text: "2B3B27", heading: "3D5C34" },
    "pearl-grey": { fill: "D7DADD", text: "1F2933", heading: "2F4858" },
    "night-watch": { fill: "0A0F1A", text: "FFFFFF", heading: "6F93B8" }
  };

  function getSidebarScheme(template) {
    return SIDEBAR_COLOR_SCHEMES[template] || SIDEBAR_COLOR_SCHEMES.seav;
  }

  const SIDEBAR_WIDTH_DXA = 3060;
  const MAIN_WIDTH_DXA = 6578;
  const PHOTO_DISPLAY_WIDTH_PX = 132;
  const QR_DISPLAY_WIDTH_PX = 90;
  const EMU_PER_PX = 9525;

  const RELS_XML =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    "</Relationships>";

  // Built dynamically (not a fixed constant) now that there are two possible
  // embedded images (profile photo, QR code) instead of always exactly one --
  // either, both, or neither may be present depending on what the crew
  // member has uploaded and which "Include on CV" toggles are on.
  function documentRelsXml(photoAsset, qrAsset) {
    const rels = [];
    if (photoAsset) {
      rels.push(
        '<Relationship Id="rIdPhoto" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/photo.png"/>'
      );
    }
    if (qrAsset) {
      rels.push(
        '<Relationship Id="rIdQr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/qr.png"/>'
      );
    }
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      rels.join("") +
      "</Relationships>"
    );
  }

  function contentTypesXml(includeImages) {
    const imageOverride = includeImages ? '<Default Extension="png" ContentType="image/png"/>' : "";
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      imageOverride +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      "</Types>"
    );
  }

  function xmlEscape(str) {
    return String(str ?? "")
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  function rPrXml({ bold, italic, size, color } = {}) {
    const parts = [];
    if (bold) parts.push("<w:b/>");
    if (italic) parts.push("<w:i/>");
    if (color) parts.push(`<w:color w:val="${color}"/>`);
    if (size) parts.push(`<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`);
    return parts.length ? `<w:rPr>${parts.join("")}</w:rPr>` : "";
  }

  function runsFromText(text, runOpts) {
    const lines = String(text ?? "").split(/\n+/);
    const rPr = rPrXml(runOpts);
    return lines
      .map((line, i) => {
        const run = `<w:r>${rPr}<w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r>`;
        return i < lines.length - 1 ? `${run}<w:r><w:br/></w:r>` : run;
      })
      .join("");
  }

  function pPrXml({ spacingBefore, spacingAfter, align, indentLeft } = {}) {
    const parts = [];
    if (spacingBefore !== undefined || spacingAfter !== undefined) {
      const before = spacingBefore !== undefined ? ` w:before="${spacingBefore}"` : "";
      const after = spacingAfter !== undefined ? ` w:after="${spacingAfter}"` : "";
      parts.push(`<w:spacing${before}${after}/>`);
    }
    if (align) parts.push(`<w:jc w:val="${align}"/>`);
    if (indentLeft) parts.push(`<w:ind w:left="${indentLeft}"/>`);
    return parts.length ? `<w:pPr>${parts.join("")}</w:pPr>` : "";
  }

  function paragraph(text, runOpts = {}, paraOpts = {}) {
    return `<w:p>${pPrXml(paraOpts)}${runsFromText(text, runOpts)}</w:p>`;
  }

  function emptyParagraph() {
    return "<w:p/>";
  }

  function bulletParagraph(text, runOpts = {}, paraOpts = {}) {
    return paragraph(`•  ${text}`, runOpts, { indentLeft: 300, ...paraOpts });
  }

  function sectionHeading(text) {
    return paragraph(text, { bold: true, size: 26, color: ACCENT }, { spacingBefore: 220, spacingAfter: 100 });
  }

  function sidebarHeading(text, color = ACCENT) {
    return paragraph(text, { bold: true, size: 19, color }, { spacingBefore: 160, spacingAfter: 50 });
  }

  // Generic embedded-image paragraph, parameterized by which relationship
  // id / media filename it points at -- shared by the profile photo and
  // the QR code paragraph below rather than duplicating this OOXML block.
  function imageParagraph(asset, { relId, fileName, docPrId, docPrName }) {
    if (!asset) return "";
    return (
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="160"/></w:pPr><w:r><w:drawing>` +
      `<wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
      `<wp:extent cx="${asset.emuWidth}" cy="${asset.emuHeight}"/>` +
      `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
      `<wp:docPr id="${docPrId}" name="${xmlEscape(docPrName)}"/>` +
      `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
      `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:nvPicPr><pic:cNvPr id="0" name="${xmlEscape(fileName)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${relId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${asset.emuWidth}" cy="${asset.emuHeight}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
    );
  }

  function photoParagraph(photoAsset) {
    return imageParagraph(photoAsset, {
      relId: "rIdPhoto",
      fileName: "photo.png",
      docPrId: 1,
      docPrName: "Profile Photo"
    });
  }

  function qrParagraph(qrAsset) {
    return imageParagraph(qrAsset, {
      relId: "rIdQr",
      fileName: "qr.png",
      docPrId: 2,
      docPrName: "SEA-V Profile QR Code"
    });
  }

  function buildSidebarCell(doc, photoAsset) {
    const profile = doc.profile || {};
    const sections = doc.sections || {};
    const scheme = getSidebarScheme(doc.template);
    const parts = [];

    if (photoAsset) parts.push(photoParagraph(photoAsset));

    if (sections.showContact) {
      const contactParts = [profile.phone, profile.email, profile.location].filter(Boolean);
      if (contactParts.length) {
        parts.push(sidebarHeading("Contact", scheme.heading));
        contactParts.forEach((p) => parts.push(paragraph(p, { size: 18, color: scheme.text }, { spacingAfter: 30 })));
      }
    }

    // v561: date of birth, nationality and availability follow their CV
    // generator switches (default on), matching the on-screen preview.
    const dob = formatProfileDob ? formatProfileDob(profile.dob) : profile.dob || "";
    if (dob && sections.showDob !== false) {
      parts.push(sidebarHeading("Date of Birth", scheme.heading));
      parts.push(paragraph(dob, { size: 18, color: scheme.text }, { spacingAfter: 30 }));
    }

    // Each line is tagged with what it actually is (Nationality/Passport/Visa)
    // so e.g. a British nationality + a British passport don't show up as two
    // unlabelled "British" lines with no indication of what either one means.
    const nationalityLines = [];
    if (profile.nationality) nationalityLines.push(`Nationality: ${profile.nationality}`);
    (splitProfileList ? splitProfileList(profile.passportsHeld) : []).forEach((l) =>
      nationalityLines.push(`Passport: ${l}`)
    );
    (splitProfileLines ? splitProfileLines(profile.visasHeld) : []).forEach((l) =>
      nationalityLines.push(`Visa: ${l}`)
    );
    if (nationalityLines.length && sections.showNationality !== false) {
      parts.push(sidebarHeading("Nationality & Visas", scheme.heading));
      nationalityLines.forEach((l) => parts.push(paragraph(l, { size: 18, color: scheme.text }, { spacingAfter: 20 })));
    }

    if (profile.availability && sections.showAvailability !== false) {
      parts.push(sidebarHeading("Availability", scheme.heading));
      parts.push(paragraph(profile.availability, { size: 18, color: scheme.text }, { spacingAfter: 30 }));
    }

    if (sections.showLanguages !== false && doc.languages?.length) {
      parts.push(sidebarHeading("Languages", scheme.heading));
      doc.languages.forEach((l) =>
        parts.push(bulletParagraph(l, { size: 18, color: scheme.text }, { spacingAfter: 20 }))
      );
    }

    // certList (audit 2026-12) carries "exp. Mar 2027" / "No expiry".
    const certItems = doc.certList?.length
      ? doc.certList
      : (doc.certStrip || []).map((label) => ({ label, expiry: "" }));
    if (sections.showCerts && certItems.length) {
      parts.push(sidebarHeading("Yacht Qualifications", scheme.heading));
      certItems.forEach((c) =>
        parts.push(
          `<w:p>${pPrXml({ indentLeft: 300, spacingAfter: 20 })}` +
            runsFromText(`•  ${c.label}`, { size: 18, color: scheme.text }) +
            (c.expiry ? runsFromText(`  ${c.expiry}`, { italic: true, size: 16, color: scheme.text }) : "") +
            "</w:p>"
        )
      );
    }

    if (sections.showEducation && doc.specialistQualifications?.length) {
      parts.push(sidebarHeading("Other Qualifications", scheme.heading));
      doc.specialistQualifications.forEach((item) => {
        const label = [item.title, item.year ? `(${item.year})` : ""].filter(Boolean).join(" ");
        parts.push(bulletParagraph(label, { size: 18, color: scheme.text }, { spacingAfter: 20 }));
      });
    }

    if (sections.showQualities !== false && doc.qualities?.length) {
      parts.push(sidebarHeading("Skills & Qualities", scheme.heading));
      parts.push(paragraph(doc.qualities.join(", "), { size: 18, color: scheme.text }, { spacingAfter: 30 }));
    }

    if (sections.showHighlights && doc.highlights?.length) {
      parts.push(sidebarHeading("Milestones", scheme.heading));
      doc.highlights.forEach((h) =>
        parts.push(bulletParagraph(h, { size: 18, color: scheme.text }, { spacingAfter: 20 }))
      );
    }

    if (sections.showNavigation !== false && doc.navigationCountries?.length) {
      parts.push(sidebarHeading("Navigation", scheme.heading));
      parts.push(
        paragraph(doc.navigationCountries.join(", "), { size: 18, color: scheme.text }, { spacingAfter: 30 })
      );
    }

    if (sections.showHobbies !== false && doc.hobbies?.length) {
      parts.push(sidebarHeading("Hobbies & Interests", scheme.heading));
      doc.hobbies.forEach((h) => {
        const title = typeof h === "string" ? h : h.title;
        parts.push(bulletParagraph(title, { size: 18, color: scheme.text }, { spacingAfter: 20 }));
        (typeof h === "string" ? [] : h.highlights || []).forEach((line) =>
          parts.push(paragraph(line, { italic: true, size: 16, color: scheme.text }, { spacingAfter: 20 }))
        );
      });
    }

    if (!parts.length) parts.push(emptyParagraph());
    return parts.join("");
  }

  // Sea service summary (audit 2026-12) as a nested table in the main cell.
  // A table inside a cell is valid OOXML as long as the cell ends with a
  // paragraph — buildMainCell always adds the note paragraph after it.
  const SEA_COLS = [1830, 1330, 560, 680, 560, 620, 640];

  function seaCell(width, contentXml, { fill, align } = {}) {
    const shd = fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : "";
    const content = contentXml || "<w:p/>";
    return (
      `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shd}</w:tcPr>` +
      (align ? content.replace("<w:p>", `<w:p><w:pPr><w:jc w:val="${align}"/></w:pPr>`) : content) +
      "</w:tc>"
    );
  }

  function seaNum(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString("en-GB") : "0";
  }

  function seaServiceTable(summary) {
    const header = ["Vessel / position", "Dates", "Sea", "Standby", "Yard", "Watch", "Total"];
    const line = '<w:{t} w:val="single" w:sz="4" w:space="0" w:color="BFC7D2"/>';
    const border = (tag) => line.replace("{t}", tag);
    const headRow =
      '<w:tr><w:trPr><w:tblHeader/></w:trPr>' +
      header
        .map((h, i) =>
          seaCell(SEA_COLS[i], `<w:p>${runsFromText(h, { bold: true, size: 16, color: ACCENT })}</w:p>`, {
            fill: "EEF2F7",
            align: i > 1 ? "right" : undefined
          })
        )
        .join("") +
      "</w:tr>";
    const nums = (r) => [r.sea, r.standby, r.yard, r.watchkeeping, r.total];
    const bodyRows = summary.rows
      .map((row) => {
        const vesselXml =
          `<w:p>${runsFromText(row.vessel || "Vessel", { bold: true, size: 17 })}</w:p>` +
          (row.position ? `<w:p>${runsFromText(row.position, { size: 16, color: MUTED })}</w:p>` : "");
        return (
          "<w:tr>" +
          seaCell(SEA_COLS[0], vesselXml) +
          seaCell(SEA_COLS[1], `<w:p>${runsFromText(row.dateRange || "", { size: 16 })}</w:p>`) +
          nums(row)
            .map((n, i) =>
              seaCell(SEA_COLS[i + 2], `<w:p>${runsFromText(seaNum(n), { size: 17, bold: i === 4 })}</w:p>`, {
                align: "right"
              })
            )
            .join("") +
          "</w:tr>"
        );
      })
      .join("");
    const t = summary.totals || {};
    const totalRow =
      "<w:tr>" +
      seaCell(SEA_COLS[0] + SEA_COLS[1], `<w:p>${runsFromText("Total days", { bold: true, size: 17 })}</w:p>`, {
        fill: "EEF2F7"
      }).replace(/(<w:tcW [^>]*\/>)/, '$1<w:gridSpan w:val="2"/>') +
      nums(t)
        .map((n, i) =>
          seaCell(SEA_COLS[i + 2], `<w:p>${runsFromText(seaNum(n), { bold: true, size: 17 })}</w:p>`, {
            fill: "EEF2F7",
            align: "right"
          })
        )
        .join("") +
      "</w:tr>";

    return (
      "<w:tbl><w:tblPr>" +
      `<w:tblW w:w="${SEA_COLS.reduce((a, b) => a + b, 0)}" w:type="dxa"/>` +
      `<w:tblBorders>${border("top")}${border("left")}${border("bottom")}${border("right")}${border("insideH")}${border("insideV")}</w:tblBorders>` +
      '<w:tblLayout w:type="fixed"/>' +
      '<w:tblCellMar><w:top w:w="30" w:type="dxa"/><w:left w:w="60" w:type="dxa"/><w:bottom w:w="30" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar>' +
      "</w:tblPr>" +
      `<w:tblGrid>${SEA_COLS.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
      headRow +
      bodyRows +
      totalRow +
      "</w:tbl>"
    );
  }

  function buildMainCell(doc) {
    const profile = doc.profile || {};
    const sections = doc.sections || {};
    const parts = [];

    parts.push(paragraph(profile.name || "Your Name", { bold: true, size: 40, color: ACCENT }, { spacingAfter: 30 }));
    if (doc.headline) {
      parts.push(paragraph(doc.headline, { italic: true, size: 21, color: MUTED }, { spacingAfter: 120 }));
    }

    (doc.summaryParagraphs || []).forEach((p) => {
      parts.push(paragraph(p, { size: 20 }, { spacingAfter: 140 }));
    });

    parts.push(sectionHeading("Yachting Experience"));
    if (!doc.vessels?.length) {
      parts.push(
        paragraph(
          "Include at least one vessel in the CV editor.",
          { italic: true, size: 20, color: MUTED },
          { spacingAfter: 140 }
        )
      );
    } else {
      doc.vessels.forEach((vessel) => {
        const role = vessel.cvRole || "Crew member";
        const titleLine = [vessel.dateRange, role, vessel.name || "Yacht"].filter(Boolean).join("   |   ");
        parts.push(paragraph(titleLine, { bold: true, size: 20 }, { spacingBefore: 140, spacingAfter: 20 }));

        const subline = formatVesselSubline ? formatVesselSubline(vessel) : "";
        if (subline) {
          parts.push(paragraph(subline, { italic: true, size: 18, color: MUTED }, { spacingAfter: 50 }));
        }

        if (vessel.cvDescription) {
          (splitParagraphs ? splitParagraphs(vessel.cvDescription) : [vessel.cvDescription]).forEach((p) => {
            parts.push(paragraph(p, { size: 20 }, { spacingAfter: 70 }));
          });
        }
      });
    }

    if (sections.showSeaService !== false && doc.seaService?.rows?.length) {
      parts.push(sectionHeading("Sea Service"));
      parts.push(seaServiceTable(doc.seaService));
      parts.push(
        paragraph(
          "Days. Watchkeeping days are sea days spent on watch, so they are not added to the total.",
          { italic: true, size: 16, color: MUTED },
          { spacingBefore: 60, spacingAfter: 100 }
        )
      );
    }

    if (doc.landExperience?.length) {
      parts.push(sectionHeading("Land-Based Experience"));
      doc.landExperience.forEach((item) => {
        const titleLine = [item.dateRange, item.role || "Role", item.employer].filter(Boolean).join("   |   ");
        parts.push(paragraph(titleLine, { bold: true, size: 20 }, { spacingBefore: 140, spacingAfter: 20 }));
        if (item.location) {
          parts.push(paragraph(item.location, { italic: true, size: 18, color: MUTED }, { spacingAfter: 50 }));
        }
        if (item.description) parts.push(paragraph(item.description, { size: 20 }, { spacingAfter: 70 }));
      });
    }

    if (sections.showReferences && doc.references?.length) {
      parts.push(sectionHeading("References"));
      doc.references.forEach((ref) => {
        parts.push(paragraph(ref.name, { bold: true, size: 20 }, { spacingBefore: 90, spacingAfter: 20 }));
        if (ref.detail) parts.push(paragraph(ref.detail, { size: 18, color: MUTED }, { spacingAfter: 20 }));
        if (ref.email) parts.push(paragraph(ref.email, { size: 18, color: MUTED }, { spacingAfter: 20 }));
      });
    }

    if (!parts.length) parts.push(emptyParagraph());
    return parts.join("");
  }

  function buildDocumentXml(doc, photoAsset, qrAsset) {
    const sections = doc.sections || {};
    const scheme = getSidebarScheme(doc.template);
    const body = [];

    if (sections.showSeavBranding) {
      body.push(
        paragraph("Built with SEA-V", { italic: true, size: 15, color: MUTED }, { spacingAfter: 100, align: "right" })
      );
    }

    const sidebarCellXml = buildSidebarCell(doc, photoAsset);
    const mainCellXml = buildMainCell(doc);

    const borderNone = (tag) => `<w:${tag} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`;
    const tableXml =
      "<w:tbl>" +
      "<w:tblPr>" +
      `<w:tblW w:w="${SIDEBAR_WIDTH_DXA + MAIN_WIDTH_DXA}" w:type="dxa"/>` +
      "<w:tblBorders>" +
      borderNone("top") +
      borderNone("left") +
      borderNone("bottom") +
      borderNone("right") +
      borderNone("insideH") +
      borderNone("insideV") +
      "</w:tblBorders>" +
      '<w:tblLayout w:type="fixed"/>' +
      '<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="220" w:type="dxa"/></w:tblCellMar>' +
      "</w:tblPr>" +
      `<w:tblGrid><w:gridCol w:w="${SIDEBAR_WIDTH_DXA}"/><w:gridCol w:w="${MAIN_WIDTH_DXA}"/></w:tblGrid>` +
      "<w:tr>" +
      `<w:tc><w:tcPr><w:tcW w:w="${SIDEBAR_WIDTH_DXA}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${scheme.fill}"/><w:vAlign w:val="top"/></w:tcPr>${sidebarCellXml}</w:tc>` +
      `<w:tc><w:tcPr><w:tcW w:w="${MAIN_WIDTH_DXA}" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>${mainCellXml}</w:tc>` +
      "</w:tr>" +
      "</w:tbl>";

    body.push(tableXml);

    // QR code -- centered, full page width, below the two-column table.
    // Mirrors the on-screen preview's cv-seav-qr-footer (js/cv-engine-render.js).
    // Gated on doc.qrUrl (already reflects the "Include on CV" toggle and
    // whether the profile is actually public with a username, see
    // js/cv-engine-model.js getCvProfileQrUrl) as well as qrAsset having
    // actually built successfully -- if QR generation failed for any
    // reason, fail soft and just omit it rather than block the export.
    if (doc.qrUrl && qrAsset) {
      body.push(qrParagraph(qrAsset));
      body.push(
        paragraph(
          "Scan to see my SEA-V profile",
          { size: 16, color: MUTED },
          { align: "center", spacingAfter: 100 }
        )
      );
    }

    body.push(emptyParagraph());

    const sectPr =
      "<w:sectPr>" +
      '<w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/>' +
      "</w:sectPr>";

    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:body>${body.join("")}${sectPr}</w:body>` +
      "</w:document>"
    );
  }

  function safeFileName(name) {
    return String(name || "file")
      .trim()
      .replace(/[<>:"/\\|?*]/g, "")
      .replace(/\s+/g, "-");
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Loads an image blob into whatever the browser can hand to canvas
  // drawImage — createImageBitmap where available, a plain <img> otherwise.
  function loadDrawable(blob) {
    if (typeof createImageBitmap === "function") {
      return createImageBitmap(blob)
        .then((bitmap) => ({ drawable: bitmap, width: bitmap.width, height: bitmap.height }))
        .catch(() => loadDrawableViaImg(blob));
    }
    return loadDrawableViaImg(blob);
  }

  function loadDrawableViaImg(blob) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        resolve({ drawable: img, width: img.naturalWidth, height: img.naturalHeight });
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        resolve(null);
        URL.revokeObjectURL(url);
      };
      img.src = url;
    });
  }

  // Fetches the profile photo and re-encodes it as PNG via canvas so the
  // embedded image is always in a format Word can render, regardless of the
  // original upload format. Fails soft (returns null) — a missing photo
  // should never block the rest of the export.
  async function tryLoadPhotoAsset(photoUrl) {
    if (!photoUrl) return null;
    try {
      const response = await fetch(photoUrl);
      if (!response.ok) return null;
      const blob = await response.blob();
      const loaded = await loadDrawable(blob);
      if (!loaded || !loaded.width || !loaded.height) return null;

      const canvas = document.createElement("canvas");
      canvas.width = loaded.width;
      canvas.height = loaded.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(loaded.drawable, 0, 0);

      const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!pngBlob) return null;
      const arrayBuffer = await pngBlob.arrayBuffer();

      const displayWidth = PHOTO_DISPLAY_WIDTH_PX;
      const displayHeight = Math.round((loaded.height / loaded.width) * displayWidth) || displayWidth;

      return {
        arrayBuffer,
        emuWidth: displayWidth * EMU_PER_PX,
        emuHeight: displayHeight * EMU_PER_PX
      };
    } catch (err) {
      console.warn("[SEA-V] CV Word export: profile photo could not be embedded", err);
      return null;
    }
  }

  // qrcodejs renders synchronously (no load event to await, unlike an
  // <img src="...">) into a <canvas> it creates inside the host element.
  // Rendered off-screen purely to get at that canvas -- detaching the host
  // afterwards doesn't clear the canvas's already-drawn pixel buffer, so
  // it's safe to read from (toBlob) after removal.
  function buildQrCanvas(url, size) {
    return new Promise((resolve) => {
      if (typeof window.QRCode !== "function") {
        resolve(null);
        return;
      }
      const host = document.createElement("div");
      host.style.position = "fixed";
      host.style.left = "-99999px";
      host.style.top = "0";
      document.body.appendChild(host);
      try {
        new window.QRCode(host, {
          text: url,
          width: size,
          height: size,
          colorDark: "#0b1c2e",
          colorLight: "#ffffff",
          correctLevel: window.QRCode.CorrectLevel.M
        });
      } catch (err) {
        console.warn("[SEA-V] CV Word export: QR generation failed", err);
        host.remove();
        resolve(null);
        return;
      }
      window.requestAnimationFrame(() => {
        const canvas = host.querySelector("canvas");
        host.remove();
        resolve(canvas || null);
      });
    });
  }

  // Renders the QR at a higher pixel size than its display width (see
  // QR_DISPLAY_WIDTH_PX) so it stays crisp/scannable in the exported
  // document, same reasoning as the dashboard's share-panel QR. Fails soft
  // (returns null) — same contract as tryLoadPhotoAsset, a QR that can't be
  // built should never block the rest of the export.
  async function tryBuildQrAsset(url) {
    if (!url) return null;
    try {
      const canvas = await buildQrCanvas(url, 240);
      if (!canvas) return null;
      const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!pngBlob) return null;
      const arrayBuffer = await pngBlob.arrayBuffer();
      return {
        arrayBuffer,
        emuWidth: QR_DISPLAY_WIDTH_PX * EMU_PER_PX,
        emuHeight: QR_DISPLAY_WIDTH_PX * EMU_PER_PX
      };
    } catch (err) {
      console.warn("[SEA-V] CV Word export: QR code could not be embedded", err);
      return null;
    }
  }

  async function buildCvDocxBlob(documentModel) {
    if (typeof JSZip === "undefined") {
      throw new Error("Export library not loaded. Refresh the page and try again.");
    }

    const photoAsset = await tryLoadPhotoAsset(documentModel?.photoUrl);
    const qrAsset = await tryBuildQrAsset(documentModel?.qrUrl);

    const zip = new JSZip();
    zip.file("[Content_Types].xml", contentTypesXml(!!(photoAsset || qrAsset)));
    zip.folder("_rels").file(".rels", RELS_XML);

    const wordFolder = zip.folder("word");
    wordFolder.file("document.xml", buildDocumentXml(documentModel, photoAsset, qrAsset));
    if (photoAsset || qrAsset) {
      wordFolder.folder("_rels").file("document.xml.rels", documentRelsXml(photoAsset, qrAsset));
    }
    if (photoAsset) wordFolder.folder("media").file("photo.png", photoAsset.arrayBuffer);
    if (qrAsset) wordFolder.folder("media").file("qr.png", qrAsset.arrayBuffer);

    return zip.generateAsync({
      type: "blob",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    });
  }

  async function exportCvAsDocx(documentModel) {
    const blob = await buildCvDocxBlob(documentModel);
    const name = safeFileName(documentModel?.profile?.name || "sea-v-cv");
    downloadBlob(blob, `${name}-cv.docx`);
  }

  window.SeavCvExportDocx = { exportCvAsDocx, buildCvDocxBlob };
})();
