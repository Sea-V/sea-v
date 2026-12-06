// /js/public-profile.js
(function () {
  "use strict";

  // The new top (wave + role headline) and the depth ladder are the default
  // since v544 (Jack signed them off 2026-09-29). body.pp-look-new is now set
  // in public-profile.html itself; the ?look=new preview flag is gone, though
  // old links carrying it still work and shareableProfileUrl() strips it.

  async function waitForDependency(getter, maxMs = 8000) {
    const started = Date.now();
    while (Date.now() - started < maxMs) {
      const value = getter();
      if (value) return value;
      await new Promise((resolve) => window.setTimeout(resolve, 50));
    }
    return null;
  }

  async function waitForSupabase(maxMs = 8000) {
    return waitForDependency(() => window.SeavSupabase, maxMs);
  }

  // Public profile shows a computed age, never the raw date of birth (dob
  // stays intact and full-precision in the private profile edit form — see
  // docs/schema-public-profile-age-and-coc-redaction.sql). profile.age comes
  // from the get_public_profile() RPC, which is the only path anon has to
  // this data at all now.
  function formatAgePublic(value) {
    return typeof value === "number" && Number.isFinite(value) ? `${value}` : "—";
  }

  function populateSectionIcons() {
    document.querySelectorAll("[data-pp-icon]").forEach((el) => {
      const key = el.getAttribute("data-pp-icon");
      const svg = window.SeavIcons?.[key];
      if (svg) el.innerHTML = svg;
    });
  }

  function showPublicProfileBootstrapError(message) {
    const loading = document.getElementById("ppLoading");
    const gate = document.getElementById("ppGate");
    const content = document.getElementById("ppContent");

    if (loading) loading.hidden = true;
    if (content) content.hidden = true;
    if (!gate) return;

    gate.hidden = false;
    const title = gate.querySelector("h3");
    const body = gate.querySelector("p");
    if (title) title.textContent = "Could not load profile";
    if (body) body.textContent = message;
  }

  async function initPublicProfilePage() {
    const Seav = await waitForDependency(() => window.Seav);
    const SeavAPI = await waitForDependency(() => window.SeavAPI);
    const SeavData = await waitForDependency(() => window.SeavData);
    const utils = await waitForDependency(() => window.SeavPublicProfileUtils);
    const sections = await waitForDependency(() => window.SeavPublicProfileSections);

    if (!Seav || !SeavAPI || !SeavData || !utils || !sections) {
      showPublicProfileBootstrapError(
        "SEA-V scripts did not load completely. Hard refresh the page (Cmd+Shift+R)."
      );
      return;
    }

    const {
      buildCareerTagline,
      renderTrustStrip,
      isReferenceVerified,
      computeNavigationTotalNm,
      buildPublicDistanceMap,
      bindExpandToggles,
      renderSectionNav
    } = utils;

    const {
      KEYS,
      DEFAULT_PROFILE,
      isProfilePublic
    } = SeavData;

    function getProfileOwnerUserId(profile) {
      const userId = profile?.userId || profile?.user_id;
      if (userId) return userId;
      const id = profile?.id;
      if (!id || id === "default-profile") return null;
      return id;
    }

    function wirePublicProfileNav() {
      // Two brand links now: the topbar's, and the new hero's logo.
      const goDashboard = window.SeavAuth?.isAuthenticated?.() === true;
      document.querySelectorAll(".public-profile-brand").forEach((brand) => {
        brand.setAttribute("href", goDashboard ? "dashboard.html" : "index.html");
      });
    }

    // The link employers get: the page they are on, minus the preview flag.
    function shareableProfileUrl() {
      const url = new URL(window.location.href);
      url.searchParams.delete("look");
      url.searchParams.delete("layout");
      url.searchParams.delete("view");
      return url.toString();
    }

    async function shareThisProfile(displayName) {
      const url = shareableProfileUrl();
      if (navigator.share) {
        try {
          await navigator.share({ title: `${displayName} · SEA-V`, url });
          return;
        } catch (err) {
          if (err?.name === "AbortError") return;
          // Any other share failure: fall back to copying the link.
        }
      }
      try {
        await navigator.clipboard.writeText(url);
        Seav.notify("success", "Link copied", "This profile's link is on your clipboard.");
      } catch {
        Seav.notify("error", "Couldn't copy the link", url);
      }
    }

    // Rank · current vessel, plus availability / location / nationality
    // chips. Built with textContent only — every value here is crew-typed.
    // v647: demo accounts that are public, labelled so no visitor mistakes
    // them for real crew (Jack, 2026-12-04: "Label as examples"). Matched by
    // username; add one here if another demo profile is made public.
    const EXAMPLE_PROFILE_USERNAMES = ["daniel-whitfield", "alex-tester", "sam-green"];

    function markExampleProfile(profile) {
      const isExample = EXAMPLE_PROFILE_USERNAMES.includes(String(profile?.username || "").toLowerCase());
      const note = document.getElementById("ppExampleNote");
      if (note) note.hidden = !isExample;
      if (isExample && !document.querySelector('meta[name="robots"]')) {
        const robots = document.createElement("meta");
        robots.name = "robots";
        robots.content = "noindex";
        document.head.appendChild(robots);
      }
    }

    function renderHero(profile, vessels, displayName) {
      const titleEl = document.getElementById("ppHeroTitle");
      const chipsEl = document.getElementById("ppHeroChips");
      const copyEl = document.getElementById("ppHeroCopy");
      const actionsEl = document.getElementById("ppHeroActions");
      if (!titleEl || !chipsEl || !copyEl) return;

      const current = SeavData.getCurrentVessel?.(vessels);
      const title = [profile.rank, current?.name].filter(Boolean).join(" · ");
      titleEl.textContent = title || displayName;

      chipsEl.textContent = "";
      [profile.availability ? `● ${profile.availability}` : "", profile.location, profile.nationality]
        .filter(Boolean)
        .forEach((text) => {
          const chip = document.createElement("small");
          chip.className = "pp-hero-chip";
          chip.textContent = text;
          chipsEl.appendChild(chip);
        });

      copyEl.hidden = false;
      if (actionsEl) actionsEl.hidden = false;

      const shareBtn = document.getElementById("ppHeroShare");
      if (shareBtn && !shareBtn.dataset.wired) {
        shareBtn.dataset.wired = "1";
        shareBtn.addEventListener("click", () => shareThisProfile(displayName));
      }
      // Download CV: never built from public data here (anon cannot read
      // what crew chose for their CV, and contact details are private).
      // v648: shown once the crew member has PUBLISHED a CV from the CV
      // generator; it opens that CV (cv.html), which has Download PDF.
      const cvBtn = document.getElementById("ppHeroCv");
      if (cvBtn) {
        cvBtn.hidden = true;
        const lookup = profile.username || getProfileOwnerUserId(profile);
        const ownerUserId = getProfileOwnerUserId(profile);
        if (lookup && ownerUserId && window.SeavAPI?.getPublicCv) {
          window.SeavAPI.getPublicCv(ownerUserId)
            .then((published) => {
              if (!published?.doc) return;
              cvBtn.hidden = false;
              if (!cvBtn.dataset.wired) {
                cvBtn.dataset.wired = "1";
                cvBtn.addEventListener("click", () => {
                  window.location.href = `/cv.html?u=${encodeURIComponent(lookup)}`;
                });
              }
            })
            .catch((err) => console.warn("[SEA-V] Published CV check failed:", err));
        }
      }

      // v648: the owner can flip between their own view and a visitor's.
      const viewLink = document.getElementById("ppHeroView");
      if (viewLink) {
        const ownerId = getProfileOwnerUserId(profile);
        const owner = isSignedInOwner(ownerId, profile);
        viewLink.hidden = !owner;
        if (owner) {
          const url = new URL(window.location.href);
          if (VIEW_AS_PUBLIC) url.searchParams.delete("view");
          else url.searchParams.set("view", "public");
          viewLink.href = url.pathname + url.search;
          const label = viewLink.querySelector(".pp-hero-btn-label");
          if (label) label.textContent = VIEW_AS_PUBLIC ? "Back to my view" : "View as employer";
          viewLink.setAttribute("aria-label", VIEW_AS_PUBLIC ? "Back to my view" : "View as an employer sees it");
        }
      }
    }

    function renderHeaderProfile(profile, vessels, metrics) {
      const avatar = document.getElementById("ppAvatar");
      const nameEl = document.getElementById("pp_name");
      const taglineEl = document.getElementById("pp_tagline");
      const qualificationEl = document.getElementById("ppProfileQualification");
      const rankEl = document.getElementById("ppProfileRank");
      const availabilityEl = document.getElementById("ppProfileAvailability");
      const nationalityEl = document.getElementById("ppProfileNationality");
      const locationEl = document.getElementById("ppProfileLocation");
      const ageEl = document.getElementById("ppProfileAge");
      const passportsEl = document.getElementById("ppProfilePassports");
      const visasEl = document.getElementById("ppProfileVisas");
      const bioEl = document.getElementById("pp_bio");
      const overviewWrap = document.getElementById("ppCareerOverview");
      const footerNote = document.getElementById("ppFooterNote");

      const displayName = profile.name || "Seafarer";

      if (nameEl) nameEl.textContent = displayName;
      document.title = `${displayName} · Yacht CV · SEA-V`;
      renderHero(profile, vessels, displayName);
      markExampleProfile(profile);

      if (qualificationEl) qualificationEl.textContent = profile.qualification || "—";
      if (rankEl) rankEl.textContent = profile.rank || "—";
      if (availabilityEl) availabilityEl.textContent = profile.availability || "—";
      if (nationalityEl) nationalityEl.textContent = profile.nationality || "—";
      if (locationEl) locationEl.textContent = profile.location || "—";
      if (ageEl) ageEl.textContent = formatAgePublic(profile.age);
      if (passportsEl) passportsEl.textContent = profile.passportsHeld || "—";
      if (visasEl) visasEl.textContent = profile.visasHeld || "—";

      const tagline = buildCareerTagline(vessels);
      if (taglineEl) {
        taglineEl.textContent = tagline;
        taglineEl.hidden = !tagline;
      }

      if (bioEl && overviewWrap) {
        bioEl.textContent = profile.bio || "";
        overviewWrap.hidden = !profile.bio;
      }

      renderTrustStrip(metrics);

      if (footerNote) footerNote.hidden = false;

      if (avatar) {
        const photoUrl =
          Seav.getFileDisplayUrl?.(
            profile.photo,
            window.SeavApiCore?.STORAGE_BUCKETS?.PROFILE_PHOTOS || "profile-photos"
          ) ||
          profile.photo?.url ||
          profile.photo?.dataUrl ||
          "";
        if (photoUrl) {
          const safeUrl = String(photoUrl).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
          avatar.style.backgroundImage = `url("${safeUrl}")`;
          avatar.style.backgroundSize = "cover";
          avatar.style.backgroundPosition = "center";
          avatar.style.backgroundRepeat = "no-repeat";
        } else {
          avatar.style.backgroundImage = "";
        }
      }
    }

    // The /u/:username -> /public-profile.html?u=:username rule (netlify.toml/
    // vercel.json) is a server-side rewrite: the proxy fetches this static
    // file using the rewritten URL, but it never hands that rewritten query
    // string to the browser — window.location (and anything reading it, like
    // URLSearchParams) always reflects the URL actually typed/shared, i.e.
    // "/u/jack-sorrell" with NO query string at all. That's true of every
    // static host (Vercel/Netlify included) doing a query-string rewrite for
    // a plain HTML file, not something we misconfigured. So the username has
    // to be recovered from location.pathname directly — relying on ?u= alone
    // silently fell through to "no profileId", which made this page treat
    // every /u/<username> link (the one people actually share) as if no
    // profile was requested at all: the not-public gate for logged-out
    // visitors, or whichever account happened to be logged in for anyone
    // who was signed in in that browser.
    function getUsernameFromPrettyPath() {
      const match = location.pathname.match(/\/u\/([^/?#]+)\/?$/i);
      return match ? decodeURIComponent(match[1]) : null;
    }

    async function loadProfile() {
      const params = new URLSearchParams(location.search);
      // "u" (query form, or recovered from the /u/<username> pretty path)
      // is the clean link; "p"/"id" are the older raw-UUID link, kept
      // working for anything already shared. SeavAPI.getPublicProfile tries
      // all three column matches regardless of which param supplied the
      // value.
      const profileId =
        params.get("u") || getUsernameFromPrettyPath() || params.get("p") || params.get("id");

      if (profileId) {
        const publicProfile = await SeavAPI.getPublicProfile(profileId);
        if (publicProfile) return { ...DEFAULT_PROFILE, ...publicProfile };
        return { ...DEFAULT_PROFILE, publicEnabled: false };
      }

      if (window.SeavAuth?.isAuthenticated?.()) {
        const ownProfile = await SeavAPI.get(KEYS.PROFILE, DEFAULT_PROFILE);
        return { ...DEFAULT_PROFILE, ...ownProfile };
      }

      return { ...DEFAULT_PROFILE, publicEnabled: false };
    }

    // The crew member's palette (v590, profile.public_theme, picked in
    // Profile settings). css/pages/public-profile-themes.css reads it from
    // <html data-pp-theme>; anything unknown falls back to Sea-V Original.
    const PUBLIC_THEMES = ["seav", "ocean-blue", "night-watch", "simple-green", "pearl-grey"];
    function applyPublicTheme(theme) {
      const id = PUBLIC_THEMES.includes(theme) ? theme : "seav";
      document.documentElement.setAttribute("data-pp-theme", id);
    }

    // v648: "View as employer". ?view=public makes the owner see exactly
    // what a visitor sees: public data only, no "Only you can see this"
    // empty sections, no Add buttons.
    const VIEW_AS_PUBLIC = new URLSearchParams(window.location.search).get("view") === "public";

    function isOwnProfilePreview(ownerUserId, profile) {
      if (VIEW_AS_PUBLIC) return false;
      return isSignedInOwner(ownerUserId, profile);
    }

    function isSignedInOwner(ownerUserId, profile) {
      const authId = window.SeavAuth?.getUserId?.();
      if (!authId || !ownerUserId) return false;
      if (authId === ownerUserId) return true;
      if (profile?.userId === authId || profile?.user_id === authId) return true;
      if (profile?.id === authId) return true;
      return false;
    }

    // Only these sections actually render a photo/attachment on the public
    // profile (vessel/tender photo, hobby photo gallery, and — per-vessel —
    // the onboard-experience "Details" expander's photo/file). Certificates,
    // references, specialist qualifications, payslips, and sea time all
    // carry a file/attachment field too, but this page never displays them —
    // no <img>, no download link, nothing. Before the original 2026-07 fix,
    // every single one of those attachments still got hydrated into a
    // signed URL (one Supabase Storage API round-trip each) on every public
    // profile load, for no visible benefit — pure wasted latency that grows
    // with how much a crew member has logged. Skipping hydration for the
    // fields that are genuinely unused here was the main fix for "public
    // profile photos took ages to load."
    //
    // 2026-08-10, per Jack: onboard-experience photos weren't showing on the
    // public profile at all. Root cause — KEYS.ONBOARD_EXPERIENCES was
    // missing from this set, a leftover from before buildOnboardRow's
    // per-vessel "Details" expander (which does render entry.attachment as
    // an <img>/link, see js/seav-cards.js) existed. skipFiles:true meant
    // every onboard entry's attachment stayed unsigned (path only, no
    // .url), so the `if (attachmentUrl)` check in buildOnboardRow always
    // failed silently. Added below to match what the UI actually renders.
    const PHOTO_RENDERING_KEYS = new Set([
      KEYS.VESSELS,
      KEYS.TENDERS,
      KEYS.HOBBIES_INTERESTS,
      KEYS.ONBOARD_EXPERIENCES,
      // v652: captioned photos on jobs ashore and specialist qualifications.
      KEYS.LAND_EXPERIENCES,
      KEYS.SPECIALIST_QUALIFICATIONS
    ]);

    async function loadPublicData(ownerUserId, key, profile) {
      if (!ownerUserId || !SeavAPI.getArrayForUser) return [];
      const useOwnerAccess = isOwnProfilePreview(ownerUserId, profile);
      const skipFiles = !PHOTO_RENDERING_KEYS.has(key);
      return SeavAPI.getArrayForUser(
        key,
        ownerUserId,
        useOwnerAccess ? { skipFiles } : { public: true, skipFiles }
      );
    }

    async function refreshPublicProfileView() {
      const gate = document.getElementById("ppGate");
      const content = document.getElementById("ppContent");
      const loading = document.getElementById("ppLoading");

      // Every branch below is a finished load — profile shown, profile
      // private, or failed — so the overlay comes down in all three rather
      // than only on success. Added 2026-08-16.
      //
      // Takes the class off directly rather than relying on
      // SeavFeedback.hidePageLoader() alone: that function early-returns
      // while its internal `pageLoader` is null, and it is only assigned by
      // ensurePageLoader(), which nothing on this page triggers because
      // nothing here ever calls showPageLoader(). Leaning on it by itself
      // would have left this overlay up permanently — worse than the bare
      // text line it replaced. hidePageLoader() is still called so
      // feedback.js's own counter stays consistent if it is in use.
      const hideLoader = () => {
        document.getElementById("appPageLoader")?.classList.remove("is-visible");
        document.body.classList.remove("seav-is-loading");
        window.SeavFeedback?.hidePageLoader?.();
      };

      try {
        await waitForSupabase();

        const profile = await loadProfile();
        const isPublic = isProfilePublic(profile);
        applyPublicTheme(profile?.publicTheme);

        if (loading) loading.hidden = true;
        hideLoader();

        if (!isPublic) {
          if (gate) gate.hidden = false;
          if (content) content.hidden = true;
          if (gate) {
            const title = gate.querySelector("h3");
            const message = gate.querySelector("p");
            if (title) title.textContent = "Profile not public";
            if (message) {
              message.textContent =
                "This profile is currently set to private. Ask the seafarer to enable their public profile on the SEA-V dashboard.";
            }
          }
          return;
        }

        if (gate) gate.hidden = true;
        if (content) content.hidden = false;

        // v595: before the sections render, so the map paints in its final place.
        window.SeavPublicProfileModern?.setup(profile?.publicLayout);

        const ownerId = getProfileOwnerUserId(profile);
        if (!ownerId) {
          throw new Error("Public profile owner id missing.");
        }

        // Computed once and threaded into every section renderer below —
        // only the profile owner previewing their own public page gets the
        // empty-state "Add X" CTA buttons (see js/public-profile-sections.js
        // buildEmptyState). A stranger viewing this profile just sees the
        // plain guidance text, no dead-end edit links.
        const isOwner = isOwnProfilePreview(ownerId, profile);

        const [
          vessels,
          tenders,
          refs,
          navigationAreas,
          onboardEntries,
          onboardSkills,
          hobbyEntries,
          specialistEntries,
          landEntries,
          achievements,
          seatimes,
          certs
        ] = await Promise.all([
          loadPublicData(ownerId, KEYS.VESSELS, profile),
          loadPublicData(ownerId, KEYS.TENDERS, profile),
          loadPublicData(ownerId, KEYS.REFS, profile),
          loadPublicData(ownerId, KEYS.NAVIGATION_AREAS, profile),
          loadPublicData(ownerId, KEYS.ONBOARD_EXPERIENCES, profile),
          loadPublicData(ownerId, KEYS.ONBOARD_SKILLS, profile),
          loadPublicData(ownerId, KEYS.HOBBIES_INTERESTS, profile),
          loadPublicData(ownerId, KEYS.SPECIALIST_QUALIFICATIONS, profile),
          loadPublicData(ownerId, KEYS.LAND_EXPERIENCES, profile),
          loadPublicData(ownerId, KEYS.ACHIEVEMENTS, profile),
          loadPublicData(ownerId, KEYS.SEATIMES, profile),
          loadPublicData(ownerId, KEYS.CERTS, profile)
        ]);

        const navigationDistanceMap = await buildPublicDistanceMap(navigationAreas);

        // 2026-08-09, per Jack: sea time records are private-only — no
        // Sea Time section or per-vessel breakdown on the public profile.
        // 2026-09-30, per Jack: the Career snapshot does show ONE total,
        // actual sea service ("sharp, like nm, years of actual seatime,
        // number of vessels"). anon could already read these rows (the
        // Milestones progress below is derived from them), so the total
        // exposes nothing new; the individual contracts stay unshown.
        const countries = new Set();
        (navigationAreas || []).forEach((area) => {
          [area.fromCountry, area.country].forEach((name) => {
            const key = String(name || "").trim().toLowerCase();
            if (key) countries.add(key);
          });
        });
        const metrics = {
          vessels: vessels.length,
          verifiedRefs: refs.filter(isReferenceVerified).length,
          onboardOps: onboardEntries.length,
          navigationNm: computeNavigationTotalNm(navigationAreas, navigationDistanceMap),
          actualSeaDays: (seatimes || []).reduce((sum, s) => sum + (Number(s.actualSeaServiceDays) || 0), 0),
          countries: countries.size
        };

        renderHeaderProfile(profile, vessels, metrics);
        // Vessels is now the vessel-first spine — Tenders, Onboard
        // Experience, and References no longer render as their own
        // sections; that content lives inside each vessel's own card (see
        // js/seav-cards.js buildVesselCardFull), so renderVessels needs the
        // raw onboardEntries/achievements arrays too.
        sections.renderVessels(vessels, tenders, refs, isOwner, onboardEntries, achievements, seatimes);
        await sections.renderNavigation(navigationAreas, vessels, navigationDistanceMap, isOwner);
        sections.renderOnboardSkills(onboardSkills, isOwner);
        sections.renderQualities({
          hobbiesInterests: hobbyEntries.filter((entry) => entry.status === "Published"),
          specialistQualifications: specialistEntries,
          landExperiences: landEntries
        });
        sections.renderHobbiesInterests(hobbyEntries, isOwner);
        sections.renderSpecialistQualifications(specialistEntries, isOwner);
        sections.renderLandExperience(landEntries, isOwner);
        sections.renderCertificates(certs, isOwner);
        sections.renderAchievements(achievements, vessels, isOwner, { seatimes, certs, navigationAreas });
        window.SeavPublicProfileModern?.render({
          profile,
          vessels,
          displayName: profile.name || "Seafarer",
          tagline: buildCareerTagline(vessels)
        });

        // v577 (Jack, 2026-10-06): visitors never see an empty section, so
        // a brand-new profile would be a name and nothing else. One friendly
        // line instead. The owner sees every empty section with its "Add"
        // button, so they never get this line.
        const emptyNote = document.getElementById("ppEmptyProfile");
        if (emptyNote) {
          const contentIds = [
            "ppVesselSection", "ppOnboardSkillsSection", "ppNavigationSection",
            "ppAchievementSection", "ppSpecialistSection", "ppCertSection",
            "ppHobbiesSection", "ppLandSection", "ppQualitiesSection"
          ];
          const anyShown = contentIds.some((id) => {
            const el = document.getElementById(id);
            return el && !el.hidden;
          });
          const firstName = String(profile.name || "").trim().split(/\s+/)[0] || "This crew member";
          const text = document.getElementById("ppEmptyProfileText");
          if (text) text.textContent = `${firstName} is just getting started on SEA-V. Their experience will appear here as they add it.`;
          emptyNote.hidden = isOwner || anyShown;
        }

        bindExpandToggles(document.getElementById("ppContent"));
        renderSectionNav();
        populateSectionIcons();
      } catch (err) {
        console.error("[SEA-V] Public profile render failed:", err);
        if (loading) loading.hidden = true;
        hideLoader();
        if (content) content.hidden = true;
        if (gate) {
          gate.hidden = false;
          const title = gate.querySelector("h3");
          const message = gate.querySelector("p");
          if (title) title.textContent = "Could not load profile";
          if (message) {
            message.textContent =
              err?.message ||
              "Something went wrong loading this public profile. Refresh the page or try again later.";
          }
        }
      }
    }

    // Failsafe. Every path through refreshPublicProfileView() hides the
    // overlay, but only if it reaches one — a fetch that hangs without
    // rejecting would leave a full-screen loader up indefinitely, which is
    // worse than no loader at all, and this is the one page a stranger or a
    // recruiter might land on first. After 15s the page shows whatever it
    // has; hidePageLoader() is idempotent, so the normal path calling it
    // first costs nothing. 2026-08-16.
    const loaderFailsafe = window.setTimeout(() => {
      document.getElementById("appPageLoader")?.classList.remove("is-visible");
      document.body.classList.remove("seav-is-loading");
      window.SeavFeedback?.hidePageLoader?.();
    }, 15000);

    if (window.SeavAuth?.whenReady) {
      await window.SeavAuth.whenReady();
    }
    wirePublicProfileNav();
    await refreshPublicProfileView();
    window.clearTimeout(loaderFailsafe);

    document.addEventListener("seav:data-updated", refreshPublicProfileView);
  }

  document.addEventListener("DOMContentLoaded", () => {
    initPublicProfilePage().catch((err) => {
      console.error("[SEA-V] Public profile init failed:", err);
      showPublicProfileBootstrapError(
        "Could not start the public profile page. Hard refresh and try again."
      );
    });
  });
})();
