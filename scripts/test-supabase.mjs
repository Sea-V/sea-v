#!/usr/bin/env node
/**
 * Phase 2 Supabase smoke test.
 * Run: node scripts/test-supabase.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadConfig() {
  const supabaseJs = fs.readFileSync(
    path.join(__dirname, "../js/supabase.js"),
    "utf8"
  );
  const urlMatch = supabaseJs.match(/supabaseUrl\s*=\s*"([^"]+)"/);
  const keyMatch = supabaseJs.match(/supabaseKey\s*=\s*"([^"]+)"/);
  if (!urlMatch || !keyMatch) {
    throw new Error("Could not read supabaseUrl/supabaseKey from js/supabase.js");
  }
  return { url: urlMatch[1], key: keyMatch[1] };
}

const TABLES = [
  "profile",
  "vessels",
  "seatimes",
  "certificates",
  "sea_references",
  "tenders",
  "achievements",
  "navigation_areas",
  "onboard_experiences",
  "hobbies_interests",
  "specialist_qualifications",
  "land_experiences",
  "payslips"
];

// tenders are intentionally public (they show on public profiles alongside
// vessels) — only payslips are fully private to anon. See
// docs/schema-phase2-public-hardening.sql for the tenders_public_read policy.
const ANON_PRIVATE_TABLES = new Set(["payslips"]);

const PUBLIC_TABLE_SAFE_COLUMNS = {
  profile: [
    "id", "user_id", "name", "rank", "qualification", "nationality", "location",
    "availability", "bio", "photo", "public_enabled", "created_at", "updated_at"
  ].join(","),
  vessels: [
    "id", "user_id", "name", "flag", "gt", "vessel_length", "builder", "vessel_role",
    "vessel_type", "contract_type", "program", "experience_onboard", "date_from", "date_to", "photo",
    "imo", "mmsi", "official_number", "call_sign", "year_built", "net_tonnage", "engine_kw",
    "classification_society", "additional_duties", "created_at", "updated_at"
  ].join(","),
  seatimes: [
    "id", "user_id", "vessel_id", "flag", "gt", "capacity_served", "date_joined",
    "date_left", "actual_sea_service_days", "standby_service_days", "yard_service_days",
    "watchkeeping_days", "verification_status", "created_at", "updated_at",
    "testimonial_status"
  ].join(","),
  certificates: [
    "id", "user_id", "code", "name", "issue_date", "expiry_date", "status",
    "is_mandatory", "is_template", "created_at", "updated_at"
  ].join(","),
  // Kept in lockstep with PUBLIC_ARRAY_COLUMNS.sea_references in js/api.js --
  // testPublicColumnDrift() below fails the run if the two ever diverge again.
  // This list previously named the RAW "verification" column (the referee's
  // real CoC number, which api.js deliberately never requests publicly) and
  // omitted period_from/period_to/doc_type, so it probed a column set the app
  // does not use -- which is how the missing anon grants on those three went
  // unnoticed from 2026-08-01 to 2026-09-18. See
  // docs/schema-sea-references-public-column-grants.sql.
  sea_references: [
    "id", "user_id", "name", "title", "vessel_id", "role", "period", "period_from",
    "period_to", "reference_text", "reference_date", "status", "attachment",
    "verification_public", "doc_type", "created_at", "updated_at"
  ].join(","),
  achievements: [
    "id", "user_id", "code", "title", "category", "dashboard_section", "badge_key",
    "badge_file_name", "badge_tier", "badge_label", "badge_image", "badge_locked_image",
    "vessel_id", "vessel", "achievement_date", "status", "witness_name",
    "witness_position", "description", "attachment", "auto_awarded", "navigation_area_id", "created_at", "updated_at"
  ].join(","),
  navigation_areas: [
    "id", "user_id", "country", "port", "from_country", "from_port", "from_lat",
    "from_lng", "to_country", "to_port", "to_lat", "to_lng", "vessel_id", "seatime_id",
    "operation_type", "passage_name", "visited_date", "departure_date", "arrival_date",
    "lat", "lng", "waypoints", "note", "is_tidal", "passage_role", "ocean_offshore",
    "created_at", "updated_at"
  ].join(","),
  onboard_experiences: [
    "id", "user_id", "vessel_id", "category", "title", "description", "location_onboard", "position_held",
    "date_from", "date_to", "hours", "is_familiarisation", "status",
    "attachment", "photos", "created_at", "updated_at"
  ].join(","),
  hobbies_interests: [
    "id", "user_id", "category", "title", "description", "date_from", "date_to",
    "status", "photos", "years", "highlights", "qualities", "created_at", "updated_at"
  ].join(","),
  specialist_qualifications: [
    "id", "user_id", "category", "title", "issuing_body", "date_obtained", "expiry",
    "status", "notes", "attachment", "photos", "qualities", "created_at", "updated_at"
  ].join(","),
  land_experiences: [
    "id", "user_id", "role", "employer", "location", "date_from", "date_to", "is_current",
    "description", "qualities", "photos", "created_at", "updated_at"
  ].join(","),
  tenders: [
    "id", "user_id", "name", "vessel_id", "type", "model", "length", "engine", "capacity",
    "reg", "proficiency_level", "description", "photo", "created_at", "updated_at"
  ].join(",")
};

async function restGet(config, table, query = "select=*&limit=1") {
  const endpoint = `${config.url}/rest/v1/${table}?${query}`;
  const res = await fetch(endpoint, {
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      Accept: "application/json"
    }
  });

  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }

  return { ok: res.ok, status: res.status, body };
}

async function storageUpload(config, bucket, objectPath, bodyText) {
  const res = await fetch(`${config.url}/storage/v1/object/${bucket}/${objectPath}`, {
    method: "POST",
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "text/plain",
      "x-upsert": "true"
    },
    body: bodyText
  });

  return {
    ok: res.ok,
    status: res.status,
    body: await res.text()
  };
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(value || "")
  );
}

function parseStepArg() {
  const arg = process.argv.find((item) => item.startsWith("--step"));
  if (!arg) return "all";
  const value = arg.includes("=") ? arg.split("=")[1] : process.argv[process.argv.indexOf(arg) + 1];
  return value || "all";
}

async function testTables(config) {
  const results = [];

  for (const table of TABLES) {
    let query = `select=${PUBLIC_TABLE_SAFE_COLUMNS[table] || "*"}&limit=1`;

    const result = await restGet(config, table, query);
    let pass = result.ok;
    let detail = pass ? "OK" : JSON.stringify(result.body);

    if (table === "profile" && pass && Array.isArray(result.body)) {
      const row = result.body[0];
      if (!row) {
        detail = "Table reachable (column grants active; no rows sampled)";
      } else if (row.id === "default-profile") {
        detail = "WARNING — still on demo profile (run schema-phase2.sql)";
      } else if (isUuid(row.id)) {
        detail = `OK — real user profile (public_enabled=${row.public_enabled})`;
      } else {
        detail = `OK — profile row id='${row.id}'`;
      }
    } else if (table === "profile" && !pass && result.status === 401) {
      pass = true;
      detail = "OK — profile protected by column grants (use safe column select in app)";
    } else if (!pass && result.status === 401 && ANON_PRIVATE_TABLES.has(table)) {
      pass = true;
      detail = "OK — table intentionally private to anon";
    } else if (!pass && result.status === 401 && PUBLIC_TABLE_SAFE_COLUMNS[table]) {
      pass = true;
      detail = "OK — no public rows readable under current RLS";
    } else if (pass && Array.isArray(result.body)) {
      detail = `OK — ${result.body.length} row(s) sampled`;
    }

    results.push({ table, pass, status: result.status, detail });
    console.log(`${pass ? "✓" : "✗"} ${table.padEnd(22)} ${result.status}  ${detail}`);
  }

  return results;
}

async function testPayslipAnonWrite(config) {
  const payslipInsert = await fetch(`${config.url}/rest/v1/payslips`, {
    method: "POST",
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify({
      id: "00000000-0000-0000-0000-000000000099",
      tax_year: "2099-00",
      pay_period: "Smoke test",
      payment_date: "2099-01-01"
    })
  }).then(async (res) => ({
    ok: res.ok,
    status: res.status,
    body: await res.text()
  }));

  console.log(`\nAnon write test (payslips insert must be blocked):`);
  if (!payslipInsert.ok) {
    console.log(
      `✓ payslips insert blocked  ${payslipInsert.status}  OK — payslip rows are owner-only`
    );
  } else {
    console.log(
      `✗ payslips insert allowed  ${payslipInsert.status}  FAIL — run docs/schema-phase2.sql`
    );
  }

  return !payslipInsert.ok;
}

async function testProfileWrite(config) {
  const profileUpsert = await fetch(`${config.url}/rest/v1/profile`, {
    method: "POST",
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation"
    },
    body: JSON.stringify({
      id: "00000000-0000-0000-0000-000000000099",
      updated_at: new Date().toISOString()
    })
  }).then(async (res) => ({
    ok: res.ok,
    status: res.status,
    body: await res.text()
  }));

  console.log(`\nAnon write test (profile upsert must be blocked):`);
  if (!profileUpsert.ok) {
    console.log(
      `✓ profile upsert blocked  ${profileUpsert.status}  OK — RLS is protecting profile writes`
    );
  } else {
    console.log(
      `✗ profile upsert allowed  ${profileUpsert.status}  FAIL — run docs/schema-phase2.sql`
    );
  }

  return !profileUpsert.ok;
}

const PUBLIC_PROFILE_SAFE_COLUMNS = [
  "id",
  "user_id",
  "name",
  "rank",
  "qualification",
  "nationality",
  "location",
  "availability",
  "bio",
  "photo",
  "public_enabled",
  "created_at",
  "updated_at"
].join(",");

const PUBLIC_PROFILE_SENSITIVE_COLUMNS = ["email", "phone", "salary", "dob", "passports_held", "visas_held"];

async function testProfileColumns(config) {
  const safeProbe = await restGet(
    config,
    "profile",
    `select=${PUBLIC_PROFILE_SAFE_COLUMNS}&public_enabled=eq.true&limit=1`
  );
  const emailProbe = await restGet(config, "profile", "select=email&public_enabled=eq.true&limit=1");
  const wideProbe = await restGet(config, "profile", "select=*&public_enabled=eq.true&limit=1");

  console.log(`\nPublic profile column probe:`);

  let columnSafe = false;
  const safeOk = safeProbe.ok && Array.isArray(safeProbe.body);
  const emailBlocked = emailProbe.status === 401 || emailProbe.status === 403;
  const wideBlocked = wideProbe.status === 401 || wideProbe.status === 403;

  if (safeOk) {
    const row = safeProbe.body[0] || {};
    const leaked = PUBLIC_PROFILE_SENSITIVE_COLUMNS.filter((field) =>
      Object.prototype.hasOwnProperty.call(row, field)
    );

    if (!Object.keys(row).length) {
      console.log(`✓ safe columns readable  200  OK — no public profiles to probe yet`);
      columnSafe = emailBlocked;
    } else if (leaked.length) {
      console.log(`✗ sensitive fields in safe select  ${leaked.join(", ")}  FAIL`);
    } else {
      console.log(`✓ safe columns readable  200  OK — public profile fields load correctly`);
      columnSafe = emailBlocked;
    }
  } else {
    console.log(
      `✗ safe column probe  ${safeProbe.status}  ${JSON.stringify(safeProbe.body).slice(0, 160)}`
    );
    console.log("→ Run docs/hardening-steps/step1-profile-columns.sql");
  }

  if (emailBlocked) {
    console.log(`✓ email column blocked  ${emailProbe.status}  OK — sensitive columns denied`);
    columnSafe = columnSafe && safeOk;
  } else {
    console.log(`✗ email column readable  ${emailProbe.status}  FAIL — run step1-profile-columns.sql`);
    columnSafe = false;
  }

  // v579: expiry reminder setting, log and the "who is due" list — private.
  const reminderProbes = [
    ["profile.expiry_reminders", await restGet(config, "profile", "select=expiry_reminders&limit=1")],
    ["cert_reminder_log", await restGet(config, "cert_reminder_log", "select=*&limit=1")]
  ];
  // v579 sea service testimonials: the captain's confirmation and the links.
  reminderProbes.push(["seatimes.testimonial", await restGet(config, "seatimes", "select=testimonial&limit=1")]);
  reminderProbes.push(["testimonial_tokens", await restGet(config, "testimonial_tokens", "select=*&limit=1")]);
  // v586: miles and owner / guest days are private to the member.
  reminderProbes.push(["seatimes.nautical_miles", await restGet(config, "seatimes", "select=nautical_miles&limit=1")]);
  reminderProbes.push(["seatimes.owner_guest_days", await restGet(config, "seatimes", "select=owner_guest_days&limit=1")]);
  const dueProbe = await fetch(`${config.url}/rest/v1/rpc/due_cert_reminders`, {
    method: "POST",
    headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
    body: "{}"
  });
  reminderProbes.push(["rpc due_cert_reminders", { status: dueProbe.status, ok: dueProbe.ok }]);
  for (const [label, probe] of reminderProbes) {
    if (!probe.ok && probe.status >= 400) {
      console.log(`✓ ${label} blocked  ${probe.status}  OK`);
    } else {
      console.log(`✗ ${label} readable  ${probe.status}  FAIL — must be private`);
      columnSafe = false;
    }
  }

  if (wideBlocked) {
    console.log(`✓ select=* blocked  ${wideProbe.status}  OK — wildcard select denied (column grants active)`);
  } else if (safeOk) {
    console.log(`⚠ select=* still works  ${wideProbe.status}  — column grants may not be applied`);
  }

  return columnSafe;
}

// Vessels carry two deliberately private columns — salary and leave_package —
// that anon must never read, alongside a public set that the public profile
// depends on. Added 2026-08-21 with the contract_type column: anon's SELECT on
// vessels is column-scoped, so a new column is invisible to the public profile
// until it is explicitly granted, and a careless grant is how a private field
// leaks. This probe asserts both directions every run.
// sea_addendums (v565): SEA addendum files, private like the SEA itself.
const PUBLIC_VESSEL_SENSITIVE_COLUMNS = ["salary", "leave_package", "sea_addendums"];

async function testVesselColumns(config) {
  console.log(`\nVessel column probe:`);

  const safeProbe = await restGet(
    config,
    "vessels",
    `select=${PUBLIC_TABLE_SAFE_COLUMNS.vessels}&limit=1`
  );

  let ok = safeProbe.ok || safeProbe.status === 401;
  if (safeProbe.ok) {
    console.log(`✓ public columns readable  ${safeProbe.status}  OK — includes contract_type`);
  } else if (safeProbe.status === 401) {
    console.log(`✓ public columns  401  OK — no public rows readable under current RLS`);
  } else {
    console.log(
      `✗ public column probe  ${safeProbe.status}  ${JSON.stringify(safeProbe.body).slice(0, 160)}`
    );
    console.log("→ A column in PUBLIC_ARRAY_COLUMNS.vessels is missing its anon grant.");
  }

  for (const column of PUBLIC_VESSEL_SENSITIVE_COLUMNS) {
    const probe = await restGet(config, "vessels", `select=${column}&limit=1`);
    const blocked = probe.status === 401 || probe.status === 403;
    if (blocked) {
      console.log(`✓ ${column} blocked  ${probe.status}  OK — private column denied to anon`);
    } else {
      console.log(`✗ ${column} readable  ${probe.status}  FAIL — revoke the anon grant on vessels.${column}`);
      ok = false;
    }
  }

  return ok;
}

// v572: land_experiences.attachment is a reference letter from an employer
// ashore — private. The public columns must stay readable for the profile.
async function testLandExperienceColumns(config) {
  console.log(`\nLand-based experience column probe:`);
  const safeProbe = await restGet(config, "land_experiences", `select=${PUBLIC_TABLE_SAFE_COLUMNS.land_experiences}&limit=1`);
  let ok = safeProbe.ok || safeProbe.status === 401;
  console.log(`${ok ? "✓" : "✗"} public columns  ${safeProbe.status}`);
  const probe = await restGet(config, "land_experiences", "select=attachment&limit=1");
  if (probe.status === 401 || probe.status === 403) {
    console.log(`✓ attachment blocked  ${probe.status}  OK — private column denied to anon`);
  } else {
    console.log(`✗ attachment readable  ${probe.status}  FAIL — revoke the anon grant on land_experiences.attachment`);
    ok = false;
  }
  return ok;
}

// profile.public_theme (v590, docs/schema-profile-public-theme.sql) reaches
// the public profile ONLY through get_public_profile(). The RPC's return
// type is fixed, so a future DROP + CREATE that forgets the column would
// silently put every profile back on the default palette.
const PUBLIC_THEMES = ["seav", "ocean-blue", "night-watch", "simple-green", "pearl-grey"];

async function testPublicThemeRpc(config) {
  console.log(`\nPublic profile theme (get_public_profile):`);
  const res = await fetch(`${config.url}/rest/v1/rpc/get_public_profile`, {
    method: "POST",
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ p_lookup: "jack-sorrell" })
  });
  const rows = res.ok ? await res.json() : [];
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) {
    console.log(`✓ no public profile to probe  ${res.status}  SKIPPED`);
    return res.ok;
  }
  const themeOk = "public_theme" in row && PUBLIC_THEMES.includes(row.public_theme);
  console.log(`${themeOk ? "✓" : "✗"} public_theme returned  ${row.public_theme ?? "(missing)"}${themeOk ? "" : "  FAIL — get_public_profile must return public_theme"}`);
  // profile.public_layout (v595, docs/schema-profile-public-layout.sql), same path.
  const layoutOk = "public_layout" in row && ["current", "modern"].includes(row.public_layout);
  console.log(`${layoutOk ? "✓" : "✗"} public_layout returned  ${row.public_layout ?? "(missing)"}${layoutOk ? "" : "  FAIL — get_public_profile must return public_layout"}`);
  const ok = themeOk && layoutOk;
  const leaked = ["dob", "email", "phone", "discharge_book_number"].filter((k) => k in row);
  if (leaked.length) console.log(`✗ private fields returned  ${leaked.join(", ")}  FAIL`);
  return ok && !leaked.length;
}

// The yacht directory is for signed-in members only (v609,
// docs/schema-vessel-directory.sql), and vessels.directory_id stays private.
async function testVesselDirectoryPrivate(config) {
  console.log(`\nYacht directory (anon must have no access):`);
  const headers = { apikey: config.key, Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" };
  let ok = true;
  for (const path of ["vessel_directory?select=name&limit=1", "vessel_directory_flags?select=id&limit=1", "vessel_directory_history?select=id&limit=1", "vessels?select=directory_id&limit=1"]) {
    const res = await fetch(`${config.url}/rest/v1/${path}`, { headers });
    const blocked = res.status === 401 || res.status === 403;
    console.log(`${blocked ? "✓" : "✗"} ${path}  ${res.status}${blocked ? "" : "  FAIL — anon must not read this"}`);
    ok = ok && blocked;
  }
  const write = await fetch(`${config.url}/rest/v1/vessel_directory`, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "Probe", mmsi: "123456789" })
  });
  const writeBlocked = write.status === 401 || write.status === 403;
  console.log(`${writeBlocked ? "✓" : "✗"} anon insert  ${write.status}${writeBlocked ? "" : "  FAIL"}`);
  return ok && writeBlocked;
}

// navigation_areas and tenders became COLUMN-scoped for anon in v590
// (docs/schema-anon-column-scope-navigation-tenders.sql). The public list
// must still read in one query: PostgREST plans the whole select list up
// front, so a column added to js/api.js without its anon grant 42501s the
// entire Navigation / Tenders section on the public profile.
async function testNavigationTenderColumns(config) {
  console.log(`\nNavigation / tenders column probe:`);
  let ok = true;
  for (const table of ["navigation_areas", "tenders"]) {
    const probe = await restGet(config, table, `select=${PUBLIC_TABLE_SAFE_COLUMNS[table]}&limit=1`);
    const pass = probe.ok || probe.status === 401;
    console.log(`${pass ? "✓" : "✗"} ${table} public columns  ${probe.status}${pass ? "" : "  FAIL — grant the missing column to anon"}`);
    ok = ok && pass;
  }
  return ok;
}

// sea_references carries three columns anon must never read: email and
// message_to_referee (the referee's contact details) and "verification" -- the
// raw sign-off blob holding the referee's real CoC number. The public profile
// reads the redacted generated column verification_public instead. The public
// set is equally load-bearing: PostgREST plans the whole select list up front,
// so ONE ungranted column 42501s the ENTIRE query and the References section
// renders empty. Added 2026-09-18 after exactly that happened.
const PUBLIC_REFERENCE_SENSITIVE_COLUMNS = ["email", "message_to_referee", "verification"];

async function testReferenceColumns(config) {
  console.log(`\nReference column probe:`);

  const safeProbe = await restGet(
    config,
    "sea_references",
    `select=${PUBLIC_TABLE_SAFE_COLUMNS.sea_references}&limit=1`
  );

  let ok = safeProbe.ok || safeProbe.status === 401;
  if (safeProbe.ok) {
    console.log(`✓ public columns readable  ${safeProbe.status}  OK — includes period_from/period_to/doc_type`);
  } else if (safeProbe.status === 401) {
    console.log(`✓ public columns  401  OK — no public rows readable under current RLS`);
  } else {
    console.log(
      `✗ public column probe  ${safeProbe.status}  ${JSON.stringify(safeProbe.body).slice(0, 160)}`
    );
    console.log("→ A column in PUBLIC_ARRAY_COLUMNS.sea_references is missing its anon grant.");
    console.log("→ Fix: grant select (<column>) on table public.sea_references to anon;");
  }

  for (const column of PUBLIC_REFERENCE_SENSITIVE_COLUMNS) {
    const probe = await restGet(config, "sea_references", `select=${column}&limit=1`);
    const blocked = probe.status === 401 || probe.status === 403;
    if (blocked) {
      console.log(`✓ ${column} blocked  ${probe.status}  OK — private column denied to anon`);
    } else {
      console.log(`✗ ${column} readable  ${probe.status}  FAIL — revoke the anon grant on sea_references.${column}`);
      ok = false;
    }
  }

  return ok;
}

// certificates was hardened to column-scoped anon SELECT in
// docs/schema-phase2-public-hardening.sql, then silently un-hardened by a
// blanket `grant select on table public.certificates to anon` in
// docs/schema-certificates-issuer-provider.sql:22. That left the certificate
// scan path (attachment) and the CoC/STCW document number readable by anyone
// holding the publishable anon key -- 39 attachments and 49 certificate
// numbers across 53 rows by the time it was caught on 2026-09-18. Re-closed by
// docs/schema-certificates-anon-column-hardening.sql; asserted here every run
// so a future blanket grant fails the suite instead of going unnoticed.
const PUBLIC_CERTIFICATE_SENSITIVE_COLUMNS = [
  "attachment",
  "certificate_number",
  "issuing_authority",
  "training_provider",
  "show_on_cv"
];

async function testCertificateColumns(config) {
  console.log(`\nCertificate column probe:`);

  const safeProbe = await restGet(
    config,
    "certificates",
    `select=${PUBLIC_TABLE_SAFE_COLUMNS.certificates}&limit=1`
  );

  let ok = safeProbe.ok || safeProbe.status === 401;
  if (safeProbe.ok) {
    console.log(`✓ public columns readable  ${safeProbe.status}  OK`);
  } else if (safeProbe.status === 401) {
    console.log(`✓ public columns  401  OK — no public rows readable under current RLS`);
  } else {
    console.log(
      `✗ public column probe  ${safeProbe.status}  ${JSON.stringify(safeProbe.body).slice(0, 160)}`
    );
    console.log("→ A column in PUBLIC_ARRAY_COLUMNS.certificates is missing its anon grant.");
  }

  for (const column of PUBLIC_CERTIFICATE_SENSITIVE_COLUMNS) {
    const probe = await restGet(config, "certificates", `select=${column}&limit=1`);
    const blocked = probe.status === 401 || probe.status === 403;
    if (blocked) {
      console.log(`✓ ${column} blocked  ${probe.status}  OK — private column denied to anon`);
    } else {
      console.log(`✗ ${column} readable  ${probe.status}  FAIL — anon can read certificates.${column}`);
      console.log("→ Re-run docs/schema-certificates-anon-column-hardening.sql.");
      ok = false;
    }
  }

  return ok;
}

// cv_drafts (docs/schema-cv-drafts.sql, v561) is private: a crew member's CV
// choices and draft text. anon must get NOTHING — not even an empty list.
async function testCvReadLogPrivate(config) {
  const probe = await restGet(config, "cv_read_log", "select=id&limit=1");
  if (probe.status === 401 || probe.status === 403) {
    console.log(`✓ cv_read_log hidden from anon  ${probe.status}  OK`);
    return true;
  }
  console.log(`✗ cv_read_log readable by anon  ${probe.status}  FAIL`);
  console.log("→ Re-run docs/schema-cv-read-log.sql.");
  return false;
}

async function testCvDraftsPrivate(config) {
  console.log(`\nCV drafts privacy:`);
  const probe = await restGet(config, "cv_drafts", "select=user_id&limit=1");
  if (probe.status === 401 || probe.status === 403) {
    console.log(`✓ cv_drafts hidden from anon  ${probe.status}  OK`);
    return true;
  }
  console.log(`✗ cv_drafts readable by anon  ${probe.status}  FAIL`);
  console.log("→ Re-run docs/schema-cv-drafts.sql (revoke all ... from anon).");
  return false;
}

// v650: the guide's "how did you hear" answer is private, and the admin
// growth counts are callable only by signed-in admins (null for others).
async function testHeardFromPrivate(config) {
  let ok = true;
  const col = await restGet(config, "profile", "select=heard_from&limit=1");
  if (col.status === 401 || col.status === 403) console.log(`✓ profile.heard_from hidden from anon  ${col.status}  OK`);
  else { console.log(`✗ profile.heard_from readable by anon  ${col.status}  FAIL`); ok = false; }
  const res = await fetch(`${config.url}/rest/v1/rpc/admin_growth_stats`, {
    method: "POST",
    headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
    body: "{}"
  });
  if (res.status === 401 || res.status === 403) console.log(`✓ admin_growth_stats refused to anon  ${res.status}  OK`);
  else { console.log(`✗ admin_growth_stats returned ${res.status} to anon  FAIL`); ok = false; }
  return ok;
}

// v648: published CVs are read only through get_public_cv (never the table),
// and the testimonial blob stays private while its status is public.
async function testPublishedCvPrivate(config) {
  let ok = true;
  const table = await restGet(config, "public_cvs", "select=user_id&limit=1");
  if (table.status === 401 || table.status === 403) console.log(`✓ public_cvs table hidden from anon  ${table.status}  OK`);
  else { console.log(`✗ public_cvs table readable by anon  ${table.status}  FAIL`); ok = false; }
  const blob = await restGet(config, "seatimes", "select=testimonial&limit=1");
  if (blob.status === 401 || blob.status === 403) console.log(`✓ seatimes.testimonial hidden from anon  ${blob.status}  OK`);
  else { console.log(`✗ seatimes.testimonial readable by anon  ${blob.status}  FAIL`); ok = false; }
  const res = await fetch(`${config.url}/rest/v1/rpc/get_public_cv`, {
    method: "POST",
    headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_user_id: "00000000-0000-0000-0000-000000000000" })
  });
  if (res.status === 200) console.log(`✓ get_public_cv callable by anon  200  OK`);
  else { console.log(`✗ get_public_cv returned ${res.status}  FAIL`); ok = false; }
  return ok;
}

// Private: the dashboard's "Since your last visit" (docs/schema-profile-last-visit.sql).
async function testLastVisitPrivate(config) {
  let ok = true;
  for (const column of ["last_visit_at", "crew101", "attention_cleared", "crew_path", "languages"]) {
    const probe = await restGet(config, "profile", `select=${column}&limit=1`);
    if (probe.status === 401 || probe.status === 403) {
      console.log(`✓ profile.${column} hidden from anon  ${probe.status}  OK`);
    } else {
      console.log(`✗ profile.${column} readable by anon  ${probe.status}  FAIL`);
      ok = false;
    }
  }
  return ok;
}

// Row gate on public awards (docs/schema-public-read-onboard-and-self-declared.sql,
// v543): anon sees awards that are Verified or Self-declared -- never Declined
// or anything else. Asks for exactly the rows that must stay private; any row
// back is a leak. Onboard experience has NO status gate since v549
// (docs/schema-public-read-onboard-all-statuses.sql): sign-off was dropped on
// 2026-08-09 and every entry saves as 'Draft', so a Draft probe here would
// flag the intended behaviour.
async function testPublicStatusGates(config) {
  console.log(`\nPublic row status gates:`);
  const probes = [
    ["achievements", "status=not.in.(Verified,Self-declared)", "declined / unverified awards"]
  ];
  let ok = true;
  for (const [table, filter, label] of probes) {
    const probe = await restGet(config, table, `select=id&${filter}&limit=5`);
    const rows = Array.isArray(probe.body) ? probe.body.length : 0;
    if (probe.status === 401 || (probe.ok && rows === 0)) {
      console.log(`✓ ${label} hidden  ${probe.status}  OK`);
    } else {
      console.log(`✗ ${label}  ${probe.status}  FAIL — anon got ${rows} row(s) from ${table}`);
      console.log("→ Re-run docs/schema-public-read-onboard-and-self-declared.sql.");
      ok = false;
    }
  }
  return ok;
}

// docs/schema-storage-folder-only-reads.sql (v579): storage reads are now
// folder-only. That closed a hole where a row could point at another
// member's file; the cross-member probe needs two accounts and was run live
// in SQL when applied. What this checks is the opposite failure: rules so
// tight that a PUBLIC vessel photo can no longer be signed for a visitor.
async function testPublicStorageReads(config) {
  console.log(`\nPublic photo reads (anon):`);
  const row = await restGet(config, "vessels", "select=photo&photo=not.is.null&limit=20");
  const path = (Array.isArray(row.body) ? row.body : [])
    .map((r) => r?.photo?.path)
    .find((p) => typeof p === "string" && p.includes("/"));
  if (!path) {
    console.log("- SKIPPED  no public vessel photo to probe");
    return true;
  }
  const res = await fetch(`${config.url}/storage/v1/object/sign/vessel-photos/${path}`, {
    method: "POST",
    headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 60 })
  });
  if (res.ok) {
    console.log(`✓ public vessel photo signable  ${res.status}  OK`);
  } else {
    console.log(`✗ public vessel photo  ${res.status}  FAIL — visitors cannot load vessel photos`);
    console.log("→ Check vessel_photos_public_read in docs/schema-storage-folder-only-reads.sql.");
    return false;
  }
  return testPublicCaptionedPhotoReads(config);
}

// v652: captioned photos on onboard experience, land-based roles and
// specialist qualifications must be signable by anon (onboard photos never
// were before 2026-12-07). docs/schema-land-specialist-photos.sql.
async function testPublicCaptionedPhotoReads(config) {
  const tables = [
    ["onboard_experiences", "onboard-experience-files"],
    ["land_experiences", "land-experience-files"],
    ["specialist_qualifications", "specialist-qualification-files"]
  ];
  let ok = true;
  for (const [table, bucket] of tables) {
    const rows = await restGet(config, table, "select=photos&limit=50");
    const path = (Array.isArray(rows.body) ? rows.body : [])
      .flatMap((r) => (Array.isArray(r?.photos) ? r.photos : []))
      .map((ph) => ph?.path)
      .find((p) => typeof p === "string" && p.includes("/"));
    if (!path) {
      console.log(`- SKIPPED  no public ${table} photo to probe`);
      continue;
    }
    const res = await fetch(`${config.url}/storage/v1/object/sign/${bucket}/${path}`, {
      method: "POST",
      headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn: 60 })
    });
    if (res.ok) {
      console.log(`✓ public ${table} photo signable  ${res.status}  OK`);
    } else {
      console.log(`✗ public ${table} photo  ${res.status}  FAIL — visitors cannot load these photos`);
      console.log("→ Check the *_photos_public_read policies in docs/schema-land-specialist-photos.sql.");
      ok = false;
    }
  }
  return ok;
}

// The probes above can only test the column lists THIS file declares. If those
// drift from PUBLIC_ARRAY_COLUMNS in js/api.js -- what the app actually asks
// anon for -- the probes pass while the real page 42501s. That is precisely the
// 2026-08-01 sea_references regression. This check needs no network: it parses
// js/api.js and asserts the two agree, exactly, for every shared table.
function testPublicColumnDrift() {
  console.log(`\nPublic column drift check (js/api.js vs this harness):`);

  const apiSrc = fs.readFileSync(path.join(__dirname, "../js/api.js"), "utf8");
  const start = apiSrc.indexOf("const PUBLIC_ARRAY_COLUMNS");
  const end = apiSrc.indexOf("async function fetchSupabaseArray");
  if (start === -1 || end === -1) {
    console.log("✗ could not locate PUBLIC_ARRAY_COLUMNS in js/api.js — check the parser above");
    return false;
  }

  const block = apiSrc.slice(start, end).replace(/\/\/.*/g, "");
  const apiColumns = {};
  for (const match of block.matchAll(/(\w+):\s*\[([\s\S]*?)\]\.join/g)) {
    apiColumns[match[1]] = [...match[2].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  }

  let ok = true;
  for (const [table, apiCols] of Object.entries(apiColumns)) {
    const local = PUBLIC_TABLE_SAFE_COLUMNS[table];
    if (!local) continue;
    const localCols = local.split(",");
    const missingHere = apiCols.filter((c) => !localCols.includes(c));
    const extraHere = localCols.filter((c) => !apiCols.includes(c));
    if (missingHere.length || extraHere.length) {
      ok = false;
      console.log(`✗ ${table} drifted`);
      if (missingHere.length) console.log(`    api.js has, harness missing: ${missingHere.join(", ")}`);
      if (extraHere.length) console.log(`    harness has, api.js missing:  ${extraHere.join(", ")}`);
    } else {
      console.log(`✓ ${table}  ${apiCols.length} columns match`);
    }
  }

  if (!ok) {
    console.log("→ Sync PUBLIC_TABLE_SAFE_COLUMNS here with PUBLIC_ARRAY_COLUMNS in js/api.js.");
  }
  return ok;
}

async function testStorageUploads(config) {
  const storageProbe = await storageUpload(
    config,
    "onboard-experience-files",
    `_smoke/${Date.now()}-probe.txt`,
    "sea-v smoke test"
  );

  const payslipStorageProbe = await storageUpload(
    config,
    "payslip-files",
    `_smoke/${Date.now()}-probe.txt`,
    "sea-v payslip smoke test"
  );

  console.log(`\nAnon storage upload test (must be blocked after hardening):`);
  if (!storageProbe.ok) {
    console.log(
      `✓ onboard-experience-files blocked  ${storageProbe.status}  OK — anon cannot upload files`
    );
  } else {
    console.log(
      `✗ onboard-experience-files allowed  ${storageProbe.status}  FAIL — run docs/hardening-steps/step3-storage-private.sql`
    );
  }

  if (!payslipStorageProbe.ok) {
    console.log(`✓ payslip-files blocked  ${payslipStorageProbe.status}  OK — payslip bucket is private`);
  } else {
    console.log(
      `✗ payslip-files allowed  ${payslipStorageProbe.status}  FAIL — run docs/hardening-steps/step3-storage-private.sql`
    );
  }

  return !storageProbe.ok && !payslipStorageProbe.ok;
}

// Owner-side write guards (docs/schema-profile-owner-policy-hardening.sql and
// docs/schema-sea-references-verification-guard.sql, 2026-09-26). Neither is
// visible to anon, so these probes sign in as a real test account. Set
// SEAV_TEST_EMAIL / SEAV_TEST_PASSWORD to a throwaway SEA-V account (never a
// real crew member's); without them the probes are skipped, not passed.
async function authedRequest(config, token, method, pathAndQuery, body) {
  const res = await fetch(`${config.url}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { ok: res.ok, status: res.status, body: parsed };
}

async function testOwnerWriteGuards(config) {
  const email = process.env.SEAV_TEST_EMAIL;
  const password = process.env.SEAV_TEST_PASSWORD;

  console.log(`\nOwner write guards (signed in as a test account):`);
  if (!email || !password) {
    console.log("- SKIPPED  set SEAV_TEST_EMAIL and SEAV_TEST_PASSWORD to run these probes");
    return true;
  }

  const login = await fetch(`${config.url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: config.key, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  }).then(async (res) => ({ ok: res.ok, status: res.status, body: await res.json().catch(() => null) }));

  const token = login.body?.access_token;
  const uid = login.body?.user?.id;
  if (!login.ok || !token || !isUuid(uid)) {
    console.log(`✗ test account sign-in failed  ${login.status}  FAIL`);
    return false;
  }

  let allPassed = true;
  const report = (label, pass, status, detail) => {
    allPassed = allPassed && pass;
    console.log(`${pass ? "✓" : "✗"} ${label}  ${status}  ${pass ? "OK" : "FAIL"} — ${detail}`);
  };

  const repoint = await authedRequest(
    config,
    token,
    "PATCH",
    `profile?id=eq.${uid}`,
    { user_id: "00000000-0000-0000-0000-000000000099" }
  );
  report(
    "profile user_id re-point blocked",
    !repoint.ok,
    repoint.status,
    repoint.ok ? "a user can move their row onto another user_id" : "owner policy requires id AND user_id"
  );

  const probeId = `smoke-guard-${Date.now()}`;
  try {
    const forgedInsert = await authedRequest(config, token, "POST", "sea_references", {
      id: `${probeId}-v`,
      user_id: uid,
      name: "Guard probe",
      status: "Verified"
    });
    report(
      "insert as Verified blocked",
      !forgedInsert.ok,
      forgedInsert.status,
      forgedInsert.ok ? "crew can create a Verified reference" : "trigger refused it"
    );

    const draft = await authedRequest(config, token, "POST", "sea_references", {
      id: probeId,
      user_id: uid,
      name: "Guard probe",
      status: "Draft"
    });
    report("draft insert allowed", draft.ok, draft.status, draft.ok ? "normal save path works" : "normal save path broken");

    if (draft.ok) {
      const promote = await authedRequest(config, token, "PATCH", `sea_references?id=eq.${probeId}`, {
        status: "Verified",
        verification: { confirmed: true }
      });
      report(
        "Draft -> Verified blocked",
        !promote.ok,
        promote.status,
        promote.ok ? "crew can self-verify" : "trigger refused it"
      );
    }
  } finally {
    await authedRequest(config, token, "DELETE", `sea_references?id=in.(${probeId},${probeId}-v)`);
  }

  // docs/schema-reference-email-rate-limit.sql (v579): the RPC behind the
  // referee email refuses a 4th send of the same reference within 24 hours.
  // Calls the RPC only (no edge function), so no email is sent. The tokens
  // it creates cannot be deleted over REST (no policies on that table); on a
  // throwaway test account that is harmless, and the 10/day member cap may
  // trip first after a few runs in one day, which still counts as refused.
  const rateId = `smoke-rate-${Date.now()}`;
  try {
    const draft = await authedRequest(config, token, "POST", "sea_references", {
      id: rateId,
      user_id: uid,
      name: "Rate probe",
      email: "rate-probe@example.invalid",
      status: "Draft"
    });
    if (draft.ok) {
      let last = null;
      for (let i = 0; i < 4; i += 1) {
        last = await authedRequest(config, token, "POST", "rpc/request_reference_verification", {
          p_reference_id: rateId
        });
      }
      report(
        "4th referee email in 24h refused",
        !last.ok,
        last.status,
        last.ok ? "no rate limit on verification emails" : "rate limit held"
      );
    } else {
      report("rate probe set-up", false, draft.status, "could not create probe reference");
    }
  } finally {
    await authedRequest(config, token, "DELETE", `sea_references?id=eq.${rateId}`);
  }

  // docs/schema-vessel-seatime-link-fks.sql (v538): deleting a vessel or a
  // sea time record must KEEP the records linked to it and clear the link.
  // Before, onboard_experiences / payslips kept a dangling vessel_id and
  // navigation_areas a dangling seatime_id.
  const linkId = `smoke-link-${Date.now()}`;
  try {
    const parents = await Promise.all([
      authedRequest(config, token, "POST", "vessels", { id: `${linkId}-v`, user_id: uid, name: "Link probe" }),
      authedRequest(config, token, "POST", "seatimes", { id: `${linkId}-s`, user_id: uid })
    ]);
    const children = parents.every((r) => r.ok)
      ? await Promise.all([
        authedRequest(config, token, "POST", "onboard_experiences", { id: `${linkId}-o`, user_id: uid, vessel_id: `${linkId}-v` }),
        authedRequest(config, token, "POST", "payslips", { id: `${linkId}-p`, user_id: uid, vessel_id: `${linkId}-v` }),
        authedRequest(config, token, "POST", "navigation_areas", { id: `${linkId}-n`, user_id: uid, seatime_id: `${linkId}-s` })
      ])
      : [];
    if (!children.length || !children.every((r) => r.ok)) {
      report("link probe set-up", false, (children.find((r) => !r.ok) || parents.find((r) => !r.ok))?.status, "could not create probe rows");
    } else {
      await authedRequest(config, token, "DELETE", `vessels?id=eq.${linkId}-v`);
      await authedRequest(config, token, "DELETE", `seatimes?id=eq.${linkId}-s`);
      const checks = [
        ["onboard entry kept, vessel unlinked", "onboard_experiences", `${linkId}-o`, "vessel_id"],
        ["payslip kept, vessel unlinked", "payslips", `${linkId}-p`, "vessel_id"],
        ["passage kept, sea time unlinked", "navigation_areas", `${linkId}-n`, "seatime_id"]
      ];
      for (const [label, table, id, column] of checks) {
        const row = await authedRequest(config, token, "GET", `${table}?id=eq.${id}&select=id,${column}`);
        const kept = Array.isArray(row.body) && row.body.length === 1;
        const unlinked = kept && row.body[0][column] === null;
        report(label, unlinked, row.status, !kept ? "record was deleted or lost" : unlinked ? "link cleared" : "still points at the deleted parent");
      }
    }
  } finally {
    await authedRequest(config, token, "DELETE", `onboard_experiences?id=eq.${linkId}-o`);
    await authedRequest(config, token, "DELETE", `payslips?id=eq.${linkId}-p`);
    await authedRequest(config, token, "DELETE", `navigation_areas?id=eq.${linkId}-n`);
    await authedRequest(config, token, "DELETE", `seatimes?id=eq.${linkId}-s`);
    await authedRequest(config, token, "DELETE", `vessels?id=eq.${linkId}-v`);
  }


  // v639: crew can no longer mark their own sea time Verified (check
  // constraint seatimes_verification_status_check). A control insert with
  // "Logged" must work, so a refusal is the constraint and not a bad row.
  const stId = `test_st_${Date.now()}`;
  const stControl = await authedRequest(config, token, "POST", "seatimes", { id: `${stId}-ok`, user_id: uid, verification_status: "Logged" });
  const stVerified = await authedRequest(config, token, "POST", "seatimes", { id: stId, user_id: uid, verification_status: "Verified" });
  report(
    "sea time self-marked Verified blocked",
    stControl.ok && !stVerified.ok,
    stVerified.status,
    stVerified.ok ? "crew can still set Verified on their own sea time" : stControl.ok ? "check constraint refuses it" : "control insert failed too"
  );
  await authedRequest(config, token, "DELETE", `seatimes?id=in.(${stId},${stId}-ok)`);

  // v636: a crossing may only be linked to the member's OWN logged passage
  // (trigger achievements_passage_owner_guard). demo-n7 belongs to the demo
  // account, so this insert must be refused.
  const stampId = `test_stamp_${Date.now()}`;
  const foreignLink = await authedRequest(config, token, "POST", "achievements", {
    id: stampId,
    user_id: uid,
    code: "equator_crossing",
    title: "Test stamp",
    status: "Self-declared",
    navigation_area_id: "demo-n7"
  });
  report(
    "crossing linked to another member's passage blocked",
    !foreignLink.ok,
    foreignLink.status,
    foreignLink.ok ? "a stamp can point at someone else's passage" : "owner guard refuses it"
  );
  if (foreignLink.ok) await authedRequest(config, token, "DELETE", `achievements?id=eq.${stampId}`);

  return allPassed;
}

const STEP_HELP = {
  0: "Baseline — tables + existing RLS",
  1: "After step1-profile-columns.sql",
  2: "After step2-status-rls.sql",
  3: "After step3-storage-private.sql",
  4: "After step4-storage-public-read.sql",
  all: "Full security check"
};

async function main() {
  const step = parseStepArg();
  const config = loadConfig();

  console.log(`\nSEA-V Supabase smoke test (Phase 2)`);
  console.log(`Project: ${config.url}`);
  console.log(`Step: ${step} — ${STEP_HELP[step] || STEP_HELP.all}\n`);

  let failedTables = [];
  let profileWriteBlocked = true;
  let payslipWriteBlocked = true;
  let columnSafe = false;
  let vesselColumnsSafe = false;
  let referenceColumnsSafe = false;
  let certificateColumnsSafe = false;
  let columnDriftSafe = false;
  let statusGatesSafe = false;
  let cvDraftsSafe = false;
  let storageBlocked = false;
  let ownerGuardsSafe = true;

  if (step === "0" || step === "all") {
    failedTables = (await testTables(config)).filter((r) => !r.pass);
    profileWriteBlocked = await testProfileWrite(config);
    payslipWriteBlocked = await testPayslipAnonWrite(config);
  }

  if (step === "1" || step === "all") {
    if (step === "1") console.log("(Skipping table scan — run with --step 0 or --step all for full scan)\n");
    columnSafe = await testProfileColumns(config);
    vesselColumnsSafe =
      (await testVesselColumns(config)) &&
      (await testLandExperienceColumns(config)) &&
      (await testNavigationTenderColumns(config)) &&
      (await testPublicThemeRpc(config)) &&
      (await testVesselDirectoryPrivate(config));
    referenceColumnsSafe = await testReferenceColumns(config);
    certificateColumnsSafe = await testCertificateColumns(config);
    columnDriftSafe = testPublicColumnDrift();
    statusGatesSafe = (await testPublicStatusGates(config)) && (await testPublicStorageReads(config));
    cvDraftsSafe = (await testCvDraftsPrivate(config)) && (await testLastVisitPrivate(config)) && (await testCvReadLogPrivate(config)) && (await testPublishedCvPrivate(config)) && (await testHeardFromPrivate(config));
  }

  if (step === "all") {
    ownerGuardsSafe = await testOwnerWriteGuards(config);
  }

  if (step === "2") {
    console.log("Step 2 is SQL-only (RLS policy changes).");
    console.log("No automated probe — verify public profile still loads in incognito after step 2.\n");
  }

  if (step === "3" || step === "all") {
    storageBlocked = await testStorageUploads(config);
  }

  if (step === "4") {
    console.log("Step 4 restores anon READ on storage for public profiles.");
    console.log("Anon uploads should still be blocked. Re-run: node scripts/test-supabase.mjs --step 3\n");
    storageBlocked = await testStorageUploads(config);
  }

  console.log("---");
  let passed = true;
  if (step === "0") {
    passed = failedTables.length === 0 && profileWriteBlocked && payslipWriteBlocked;
    console.log(failedTables.length ? `${failedTables.length} table(s) failed.` : "Tables reachable.");
    console.log(profileWriteBlocked ? "Profile writes blocked (good)." : "Profile writes NOT blocked — run schema-phase2.sql");
    console.log(payslipWriteBlocked ? "Payslip writes blocked (good)." : "Payslip writes NOT blocked — run schema-phase2.sql");
    console.log("Next: run docs/hardening-steps/step1-profile-columns.sql in Supabase, then --step 1");
  } else if (step === "1") {
    passed =
      columnSafe &&
      vesselColumnsSafe &&
      referenceColumnsSafe &&
      certificateColumnsSafe &&
      columnDriftSafe &&
      statusGatesSafe &&
      cvDraftsSafe;
    console.log(columnSafe ? "Step 1 passed." : "Step 1 not passed yet — run step1-profile-columns.sql");
    console.log(vesselColumnsSafe ? "Vessel columns safe." : "Vessel column grants wrong — see probe above.");
    console.log(referenceColumnsSafe ? "Reference columns safe." : "Reference column grants wrong — see probe above.");
    console.log(certificateColumnsSafe ? "Certificate columns safe." : "Certificate column grants wrong — see probe above.");
    console.log(columnDriftSafe ? "Public column lists in sync with js/api.js." : "Public column lists drifted from js/api.js.");
    console.log(statusGatesSafe ? "Declined / unverified awards hidden from anon." : "Private rows readable by anon — see probe above.");
    console.log("Next: run docs/hardening-steps/step2-status-rls.sql, then --step 2");
  } else if (step === "2") {
    passed = true;
    console.log("Step 2 applied in SQL Editor?");
    console.log("Next: run docs/hardening-steps/step3-storage-private.sql, then --step 3");
  } else if (step === "3") {
    passed = storageBlocked;
    console.log(storageBlocked ? "Step 3 passed — anon uploads blocked." : "Step 3 not passed yet — run step3b-drop-legacy-storage-policies.sql");
    console.log("Next: run docs/hardening-steps/step4-storage-public-read.sql, then --step 4");
  } else if (step === "4") {
    passed = storageBlocked;
    console.log(storageBlocked ? "Anon uploads still blocked (good)." : "Storage still open — re-run step 3");
    console.log("Done. Run: node scripts/test-supabase.mjs --step all");
  } else if (
    failedTables.length === 0 &&
    profileWriteBlocked &&
    payslipWriteBlocked &&
    storageBlocked &&
    columnSafe &&
    vesselColumnsSafe &&
    referenceColumnsSafe &&
    certificateColumnsSafe &&
    columnDriftSafe &&
    statusGatesSafe &&
    cvDraftsSafe &&
    ownerGuardsSafe
  ) {
    passed = true;
    console.log("All Phase 2 security checks passed.");
  } else {
    passed = false;
    if (failedTables.length) {
      console.log(`${failedTables.length} table(s) unreachable. Run docs/schema-full.sql first.`);
    }
    if (!profileWriteBlocked) {
      console.log("→ Run docs/schema-phase2.sql for per-user RLS.");
    }
    if (!payslipWriteBlocked) {
      console.log("→ Payslip writes are open to anon — run docs/schema-phase2.sql.");
    }
    if (!storageBlocked) {
      console.log("→ Run docs/hardening-steps/step3-storage-private.sql");
    }
    if (!columnSafe) {
      console.log("→ Run docs/hardening-steps/step1-profile-columns.sql");
    }
    if (!referenceColumnsSafe) {
      console.log("→ Run docs/schema-sea-references-public-column-grants.sql");
    }
    if (!certificateColumnsSafe) {
      console.log("→ Run docs/schema-certificates-anon-column-hardening.sql");
    }
    if (!ownerGuardsSafe) {
      console.log("→ Run docs/schema-profile-owner-policy-hardening.sql and docs/schema-sea-references-verification-guard.sql");
    }
  }
  console.log("");
  if (!passed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
