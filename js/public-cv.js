// /js/public-cv.js — v648: the published CV page (cv.html?u=<username>).
// Reads only public data: get_public_profile() for the owner and photo,
// get_public_cv() for the CV they chose to publish. Every string in the CV
// is escaped by the CV engine's renderer.
(function () {
  "use strict";

  const message = document.getElementById("pcvMessage");
  const docEl = document.getElementById("pcvDocument");
  const actions = document.getElementById("pcvActions");

  function show(text) {
    if (message) {
      message.textContent = text;
      message.hidden = !text;
    }
  }

  function safeFileName(name) {
    const base = String(name || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return base ? `${base}-CV` : "SEA-V-CV";
  }

  function drawQr(url) {
    const el = document.getElementById("cvQrCode");
    if (!el || !url || typeof window.QRCode !== "function") return;
    el.textContent = "";
    new window.QRCode(el, {
      text: url,
      width: 132,
      height: 132,
      colorDark: "#0b1c2e",
      colorLight: "#ffffff",
      correctLevel: window.QRCode.CorrectLevel.M
    });
  }

  function waitForImages(root) {
    const imgs = [...root.querySelectorAll("img")];
    const loads = imgs.map((img) =>
      img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; })
    );
    return Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 4000))]);
  }

  async function init() {
    const username = new URLSearchParams(location.search).get("u");
    const back = document.getElementById("pcvBack");
    if (!username) {
      show("No CV was named in this link.");
      return;
    }
    if (back) back.href = `/u/${encodeURIComponent(username)}`;

    try {
      await window.SeavAuth?.whenReady?.();
    } catch {
      /* visitors are not signed in; that is fine */
    }

    let profile = null;
    let published = null;
    try {
      profile = await window.SeavAPI.getPublicProfile(username);
      if (profile?.publicEnabled !== false && profile?.userId) {
        published = await window.SeavAPI.getPublicCv(profile.userId);
      }
    } catch (err) {
      console.error("[SEA-V] Published CV load failed:", err);
      show("This CV couldn't be loaded. Check your connection and try again.");
      return;
    }

    if (!profile || profile.publicEnabled === false) {
      show("This profile is private or doesn't exist.");
      return;
    }
    if (!published?.doc) {
      show(`${profile.name || "This crew member"} hasn't published a CV yet.`);
      return;
    }

    const doc = { ...published.doc };
    const photoUrl =
      window.Seav?.getFileDisplayUrl?.(profile.photo, window.SeavApiCore?.STORAGE_BUCKETS?.PROFILE_PHOTOS || "profile-photos") ||
      profile.photo?.url ||
      "";
    doc.photoUrl = doc.hasPhoto ? photoUrl : "";
    doc.sections = doc.sections || {};
    doc.profile = doc.profile || {};

    docEl.innerHTML = window.SeavCvEngine.renderCvHtml(doc);
    docEl.hidden = false;
    drawQr(doc.qrUrl);
    show("");

    const name = doc.profile.name || profile.name || "";
    document.title = `${name || "CV"} · CV · SEA-V`;
    const dateEl = document.getElementById("pcvDate");
    if (dateEl && published.publishedAt) {
      dateEl.textContent = `Published ${new Date(published.publishedAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric"
      })}`;
      dateEl.hidden = false;
    }

    // Contact only when the crew member left contact details on their CV.
    const contact = document.getElementById("pcvContact");
    const email = String(doc.profile.email || "").trim();
    const phone = String(doc.profile.phone || "").replace(/[^\d+]/g, "");
    if (contact && (email || phone)) {
      contact.href = email ? `mailto:${encodeURIComponent(email).replace(/%40/g, "@")}` : `tel:${phone}`;
      contact.hidden = false;
    }

    const printBtn = document.getElementById("pcvPrint");
    if (printBtn) {
      printBtn.addEventListener("click", async () => {
        printBtn.disabled = true;
        await waitForImages(docEl);
        const oldTitle = document.title;
        document.title = safeFileName(name);
        const restore = () => { document.title = oldTitle; };
        window.addEventListener("afterprint", restore, { once: true });
        window.print();
        setTimeout(restore, 1000);
        printBtn.disabled = false;
      });
    }
    if (actions) actions.hidden = false;
  }

  document.addEventListener("DOMContentLoaded", () => {
    init().catch((err) => {
      console.error("[SEA-V] Published CV:", err);
      show("This CV couldn't be loaded.");
    });
  });
})();
