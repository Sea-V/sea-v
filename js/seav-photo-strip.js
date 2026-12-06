// /js/seav-photo-strip.js
//
// Captioned photo evidence: a tight row of thumbnails, each with a short
// label and an optional one-line description, plus a viewer that opens a
// photo large with its caption. Built for onboard experience (v536, per
// Jack: one full-width photo "takes the entire row up", and employers need
// to see what they are looking at). Land-based experience is meant to use
// the same strip, so nothing here is onboard-specific. Since v652 the strip
// and the editor (createEditor) also serve land-based roles and specialist
// qualifications.
//
// Photo shape (stored-file metadata + two text keys, see
// docs/schema-onboard-experiences-photos.sql):
//   { bucket, path, filename, mime, size, uploadedAt, url?, label, caption }
//
// Labels and captions render in <strong>/<small>/<figcaption> on purpose:
// css/core/typography.css forces 14px !important on p/span/label/button,
// which would silently override the caption size.
(function () {
  "use strict";

  if (!window.Seav) return;

  const esc = (value) => window.Seav.escapeHtml(String(value ?? ""));

  function photoUrl(photo, bucket) {
    return window.Seav.getFileDisplayUrl?.(photo, bucket) || photo?.url || "";
  }

  function isImageFile(file) {
    const mime = String(file?.mime || "").toLowerCase();
    if (mime) return mime.startsWith("image/");
    return /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(String(file?.filename || file?.path || ""));
  }

  // The photos an entry should show. js/api-mappers.js already folds a
  // pre-v536 image `attachment` into `photos`, but a localStorage snapshot
  // written by older code can still hold the old shape, so the same rule is
  // applied here rather than rendering an old photo as a file link.
  function getEntryPhotos(entry) {
    if (Array.isArray(entry?.photos) && entry.photos.length) return entry.photos;
    const attachment = entry?.attachment;
    if (attachment && isImageFile(attachment) && (attachment.path || attachment.url)) {
      return [{ ...attachment, label: entry.title || "Photo", caption: "" }];
    }
    return [];
  }

  // A non-image attachment (PDF), which stays a plain link beside the strip.
  function getEntryDocument(entry) {
    const attachment = entry?.attachment;
    if (!attachment || isImageFile(attachment)) return null;
    return attachment;
  }

  function buildPhotoStrip(photos, options = {}) {
    const items = (photos || [])
      .map((photo) => ({ photo, url: photoUrl(photo, options.bucket || null) }))
      .filter((item) => item.url);
    if (!items.length) return "";

    return `
      <div class="seav-photo-strip" data-seav-photo-group>
        ${items
          .map(({ photo, url }, index) => {
            const label = String(photo.label || "").trim() || "Photo";
            const caption = String(photo.caption || "").trim();
            return `
              <figure class="seav-photo-tile">
                <button type="button" class="seav-photo-thumb" data-seav-photo-index="${index}" aria-label="Open photo: ${esc(label)}">
                  <img src="${esc(url)}" alt="${esc(caption ? `${label}: ${caption}` : label)}" loading="lazy" />
                </button>
                <figcaption class="seav-photo-text">
                  <strong class="seav-photo-label">${esc(label)}</strong>
                  ${caption ? `<small class="seav-photo-caption">${esc(caption)}</small>` : ""}
                </figcaption>
              </figure>
            `;
          })
          .join("")}
      </div>
    `;
  }

  /* ---------- viewer ---------- */

  let viewer = null;
  let slides = [];
  let current = 0;

  function ensureViewer() {
    if (viewer) return viewer;
    viewer = document.createElement("dialog");
    viewer.className = "seav-photo-viewer";
    viewer.setAttribute("aria-label", "Photo");
    viewer.innerHTML = `
      <figure class="seav-photo-viewer-figure">
        <img class="seav-photo-viewer-img" alt="" />
        <figcaption class="seav-photo-viewer-text">
          <strong class="seav-photo-label"></strong>
          <small class="seav-photo-caption"></small>
          <small class="seav-photo-viewer-count"></small>
        </figcaption>
      </figure>
      <button type="button" class="seav-photo-viewer-btn seav-photo-viewer-close" data-seav-viewer="close" aria-label="Close photo">&times;</button>
      <button type="button" class="seav-photo-viewer-btn seav-photo-viewer-prev" data-seav-viewer="prev" aria-label="Previous photo">&#8249;</button>
      <button type="button" class="seav-photo-viewer-btn seav-photo-viewer-next" data-seav-viewer="next" aria-label="Next photo">&#8250;</button>
    `;
    document.body.appendChild(viewer);

    viewer.addEventListener("click", (e) => {
      // A click on the dialog box itself (not its contents) is the backdrop.
      if (e.target === viewer) return viewer.close();
      const action = e.target.closest("[data-seav-viewer]")?.getAttribute("data-seav-viewer");
      if (action === "close") viewer.close();
      else if (action === "prev") show(current - 1);
      else if (action === "next") show(current + 1);
    });
    viewer.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") show(current - 1);
      else if (e.key === "ArrowRight") show(current + 1);
    });
    return viewer;
  }

  function show(index) {
    if (!slides.length) return;
    current = (index + slides.length) % slides.length;
    const slide = slides[current];
    viewer.querySelector(".seav-photo-viewer-img").src = slide.src;
    viewer.querySelector(".seav-photo-viewer-img").alt = slide.alt;
    viewer.querySelector(".seav-photo-viewer-text .seav-photo-label").textContent = slide.label;
    const captionEl = viewer.querySelector(".seav-photo-viewer-text .seav-photo-caption");
    captionEl.textContent = slide.caption;
    captionEl.hidden = !slide.caption;
    viewer.querySelector(".seav-photo-viewer-count").textContent =
      slides.length > 1 ? `${current + 1} of ${slides.length}` : "";
    viewer.classList.toggle("is-single", slides.length < 2);
  }

  function openFromThumb(thumb) {
    const group = thumb.closest("[data-seav-photo-group]");
    if (!group) return;
    slides = Array.from(group.querySelectorAll(".seav-photo-tile")).map((tile) => ({
      src: tile.querySelector("img")?.src || "",
      alt: tile.querySelector("img")?.alt || "",
      label: tile.querySelector(".seav-photo-label")?.textContent || "",
      caption: tile.querySelector(".seav-photo-caption")?.textContent || ""
    }));
    ensureViewer();
    show(Number(thumb.getAttribute("data-seav-photo-index")) || 0);
    if (typeof viewer.showModal === "function") viewer.showModal();
    else viewer.setAttribute("open", "");
  }

  document.addEventListener("click", (e) => {
    const thumb = e.target.closest(".seav-photo-thumb");
    if (!thumb) return;
    e.preventDefault();
    openFromThumb(thumb);
  });

  /* ---------- shared photo editor (v652) ----------
     The onboard experience modal's editor (js/onboard-experience.js), made
     reusable for land-based roles and specialist qualifications. Onboard
     keeps its own copy for now; the behaviour is the same:
       - up to `max` photos, a label required on each, a caption optional;
       - nothing uploads until save(), so cancelling leaves storage alone;
       - picked files show a thumbnail straight away.
     Usage: const ed = createEditor(mountEl, { bucket, max });
            ed.load(entry) on open; if (!ed.validate()) return; on submit;
            const photos = await ed.save(entityId); null = an upload failed.
     The mount element should carry data-seav-dropzone so a drag-and-drop
     lands in the file input (js/seav-upload.js). */
  let editorSeq = 0;

  function createEditor(mount, options = {}) {
    if (!mount) return null;
    const max = options.max || 4;
    const bucket = options.bucket || null;
    const labelMax = options.labelMax || 40;
    const captionMax = options.captionMax || 80;
    const labelPlaceholder = options.labelPlaceholder || "Label, e.g. On the job";
    const captionPlaceholder =
      options.captionPlaceholder || "What it shows (optional)";
    const uid = `seavPe${(editorSeq += 1)}`;
    let photos = [];
    let removed = [];
    let keySeq = 0;

    mount.classList.add("seav-photo-editor");
    mount.innerHTML = `
      <div class="seav-photo-editor-head">
        <strong class="seav-photo-editor-title">${esc(options.title || "Photos (optional, public)")}</strong>
        <small class="seav-photo-editor-count" data-pe-count>0 / ${max}</small>
      </div>
      <div class="seav-photo-editor-rows" data-pe-rows></div>
      <div class="profile-photo-actions">
        <button type="button" class="btn-ghost2" data-pe-add>Add photos</button>
        <input type="file" id="${uid}" accept="image/*" multiple hidden aria-label="Add photos" />
        <small class="profile-photo-hint muted">${esc(options.hint || `Up to ${max}. Give each a short label, and a line on what an employer is looking at.`)}</small>
      </div>
    `;
    const rows = mount.querySelector("[data-pe-rows]");
    const count = mount.querySelector("[data-pe-count]");
    const addBtn = mount.querySelector("[data-pe-add]");
    const input = mount.querySelector(`#${uid}`);

    function release() {
      photos.forEach((photo) => {
        if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
      });
    }

    function render() {
      count.textContent = `${photos.length} / ${max}`;
      addBtn.disabled = photos.length >= max;
      rows.innerHTML = photos
        .map((photo) => {
          const src = photo.previewUrl || (photo.stored ? photoUrl(photo.stored, bucket) : "");
          const key = esc(photo.key);
          return `
            <div class="seav-photo-editor-row" data-pe-key="${key}">
              <span class="seav-photo-editor-thumb">${src ? `<img src="${esc(src)}" alt="" />` : ""}</span>
              <div class="seav-photo-editor-fields">
                <input type="text" data-pe-field="label" maxlength="${labelMax}"
                  value="${esc(photo.label)}" aria-label="Photo label" placeholder="${esc(labelPlaceholder)}" />
                <input type="text" data-pe-field="caption" maxlength="${captionMax}"
                  value="${esc(photo.caption)}" aria-label="Photo description (optional)" placeholder="${esc(captionPlaceholder)}" />
              </div>
              <button type="button" class="seav-photo-editor-remove" data-pe-remove="${key}" aria-label="Remove photo">&times;</button>
            </div>
          `;
        })
        .join("");
    }

    async function addFiles(fileList) {
      const files = Array.from(fileList || []).filter(
        (file) => String(file.type || "").startsWith("image/") || window.SeavUpload?.isHeicFile?.(file)
      );
      const room = max - photos.length;
      if (files.length > room) {
        window.Seav.notify("error", "Photo limit reached", `You can add up to ${max} photos.`);
      }
      for (const file of files.slice(0, Math.max(room, 0))) {
        const previewUrl =
          (await window.SeavUpload?.buildPreviewUrl?.(file)) || URL.createObjectURL(file);
        photos.push({ key: `p${(keySeq += 1)}`, file, previewUrl, label: "", caption: "" });
      }
      render();
      const firstBlank = photos.find((photo) => !photo.label.trim());
      if (firstBlank) {
        rows.querySelector(`[data-pe-key="${firstBlank.key}"] [data-pe-field="label"]`)?.focus();
      }
    }

    addBtn.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      await addFiles(input.files);
      input.value = "";
    });
    // Typing updates the working copy without a re-render, so the caret
    // stays put.
    rows.addEventListener("input", (e) => {
      const field = e.target.getAttribute("data-pe-field");
      const key = e.target.closest("[data-pe-key]")?.getAttribute("data-pe-key");
      const photo = photos.find((item) => item.key === key);
      if (photo && field) {
        photo[field] = e.target.value;
        e.target.classList.remove("is-invalid");
      }
    });
    rows.addEventListener("click", (e) => {
      const key = e.target.closest("[data-pe-remove]")?.getAttribute("data-pe-remove");
      if (!key) return;
      const photo = photos.find((item) => item.key === key);
      if (photo?.previewUrl) URL.revokeObjectURL(photo.previewUrl);
      if (photo?.stored?.path) removed.push({ ...photo.stored, bucket: photo.stored.bucket || bucket });
      photos = photos.filter((item) => item.key !== key);
      render();
    });

    return {
      load(entry) {
        release();
        removed = [];
        const saved = Array.isArray(entry?.photos) ? entry.photos : [];
        photos = saved.slice(0, max).map((photo) => ({
          key: `p${(keySeq += 1)}`,
          stored: photo,
          label: String(photo.label || ""),
          caption: String(photo.caption || "")
        }));
        render();
      },
      // Every photo needs a label: it is what an employer reads first.
      validate() {
        const unlabelled = photos.find((photo) => !photo.label.trim());
        if (!unlabelled) return true;
        const field = rows.querySelector(`[data-pe-key="${unlabelled.key}"] [data-pe-field="label"]`);
        field?.classList.add("is-invalid");
        field?.focus();
        window.Seav.notify("error", "Label your photos", "Give each photo a short label before saving.");
        return false;
      },
      // Uploads new files and returns the photos array to store, or null if
      // an upload failed (uploadToStorage has already said why).
      async save(entityId) {
        const result = [];
        for (const photo of photos) {
          const text = { label: photo.label.trim(), caption: photo.caption.trim() };
          if (photo.stored) {
            result.push({ ...photo.stored, ...text });
            continue;
          }
          const uploaded = await window.SeavUpload?.uploadToStorage({
            bucket,
            entityId,
            file: photo.file,
            existingMeta: null,
            kind: "Photo",
            maxBytes: window.SeavUpload?.PHOTO_MAX_BYTES,
            resizeImage: true
          });
          if (!uploaded) return null;
          const hydrated = window.SeavApiCore?.hydrateFileMeta
            ? await window.SeavApiCore.hydrateFileMeta(uploaded, bucket)
            : null;
          result.push({ ...(hydrated || uploaded), ...text });
        }
        return result;
      },
      // Saved photos removed in this edit. Delete their files only AFTER
      // the record saves (SeavAPI.removeStoredFiles), so a failed save never
      // leaves the record pointing at deleted files.
      removedFiles: () => removed.slice(),
      count: () => photos.length
    };
  }

  window.SeavPhotoStrip = {
    getEntryPhotos,
    getEntryDocument,
    buildPhotoStrip,
    isImageFile,
    createEditor
  };
})();
