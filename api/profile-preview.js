// v650 (2026-12-04): per-profile link previews.
//
// When a crew member posts sea-v.com/u/<username> in an Instagram DM or
// Story, WhatsApp, iMessage, Slack or LinkedIn, the app fetches the page
// with its own crawler and reads the og: tags. public-profile.html is static
// and the same for everyone, so every link showed the generic SEA-V card.
//
// vercel.json sends ONLY those preview crawlers here (rewrite with a
// user-agent condition); people and search engines keep getting the static
// page, so if this function ever fails, nothing but the preview card is
// affected. It reads exactly what the public profile already shows anyone:
// get_public_profile (returns nothing unless the profile is switched on) and
// the profile photo, which anon may already sign for public profiles.

const SUPABASE_URL = "https://bnjtrwmwyulvmsautssd.supabase.co";
// The same publishable key every page ships in js/supabase.js.
const SUPABASE_KEY = "sb_publishable_eYgDr9RV-6YmD9QTjF7G_A_QfR5XPCx";
const SITE = "https://www.sea-v.com";
const FALLBACK_IMAGE = `${SITE}/img/og-share-card.jpg?v=313`;
// Long enough for the apps to fetch and cache the picture, short enough that
// a profile switched to private stops serving it soon after.
const PHOTO_URL_SECONDS = 7 * 24 * 60 * 60;

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clip(text, max) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

async function supabase(path, body) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4000)
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
  return res.json();
}

async function loadProfile(username) {
  const rows = await supabase("/rest/v1/rpc/get_public_profile", { p_lookup: username });
  return Array.isArray(rows) && rows[0] && rows[0].public_enabled ? rows[0] : null;
}

async function signPhoto(photo) {
  if (!photo || typeof photo !== "object" || !photo.path) return "";
  const bucket = photo.bucket || "profile-photos";
  if (bucket !== "profile-photos") return "";
  const objectPath = String(photo.path).split("/").map(encodeURIComponent).join("/");
  try {
    const data = await supabase(`/storage/v1/object/sign/${bucket}/${objectPath}`, { expiresIn: PHOTO_URL_SECONDS });
    return data?.signedURL ? `${SUPABASE_URL}/storage/v1${data.signedURL}` : "";
  } catch {
    return "";
  }
}

function page({ title, description, image, url, square }) {
  const size = square
    ? ""
    : `<meta property="og:image:width" content="1200" />\n  <meta property="og:image:height" content="630" />`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta property="og:type" content="profile" />
  <meta property="og:site_name" content="SEA-V" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(image)}" />
  ${size}
  <meta property="og:url" content="${esc(url)}" />
  <meta name="twitter:card" content="${square ? "summary" : "summary_large_image"}" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(image)}" />
  <link rel="canonical" href="${esc(url)}" />
</head>
<body><p><a href="${esc(url)}">${esc(title)}</a></p></body>
</html>`;
}

export default async function handler(req, res) {
  const raw = String(req.query?.u || "").trim();
  const username = /^[A-Za-z0-9._-]{1,60}$/.test(raw) ? raw : "";
  const url = username ? `${SITE}/u/${encodeURIComponent(username)}` : SITE;
  const generic = {
    title: "SEA-V: yacht crew profile",
    description: "A yacht crew career profile on SEA-V: vessels, sea time, certificates and more. Free for crew.",
    image: FALLBACK_IMAGE,
    url,
    square: false
  };

  let view = generic;
  if (username) {
    try {
      const profile = await loadProfile(username);
      if (profile) {
        const name = clip(profile.name, 60) || "Yacht crew";
        const rank = clip(profile.rank, 60);
        const facts = [profile.availability, profile.location, profile.nationality]
          .map((v) => clip(v, 40))
          .filter(Boolean)
          .join(" · ");
        const photo = await signPhoto(profile.photo);
        view = {
          title: rank ? `${name} · ${rank} | SEA-V` : `${name} | SEA-V`,
          description: clip(
            `${facts ? `${facts}. ` : ""}Yacht crew profile on SEA-V: vessels, sea time, certificates and more.`,
            200
          ),
          image: photo || FALLBACK_IMAGE,
          url,
          square: Boolean(photo)
        };
      }
    } catch {
      view = generic;
    }
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  // Crawlers re-fetch rarely; a short edge cache keeps a burst of shares cheap.
  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
  res.setHeader("X-Robots-Tag", "noindex");
  res.status(200).send(page(view));
}
