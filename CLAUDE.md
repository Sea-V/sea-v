# SEA-V — project memory

Read this first. It exists so a new chat can start work without re-reading the repo.

## What it is
SEA-V (sea-v.com) — maritime career platform for yacht crew. Crew log sea time,
certificates, vessels, navigation, payslips; generate a CV; publish a public
profile; collect verified references from past employers.

## Stack
- Front end: **plain HTML + vanilla ES modules. No framework, no build step.**
  One `.html` per page at repo root, one or more `js/*.js` modules per page.
- Backend: **Supabase** project `sea-v` (ref `bnjtrwmwyulvmsautssd`, eu-west-2).
  17 tables, RLS enabled on all. Auth + Storage + one edge function.
- Edge function: `supabase/functions/reference-verification/index.ts` (Deno).
  Sends referee emails via **Resend**.
- Hosting: Netlify (`netlify.toml`) / Vercel (`vercel.json`).
- Tooling: eslint only. `npm test` = `scripts/test-site.mjs` + `scripts/test-supabase.mjs`.
  CI: `.github/workflows/ci.yml`.

## Layout
- `js/api-core.js`, `api.js`, `api-mappers.js` — all Supabase reads/writes. Data
  access goes here, not in page modules.
- `js/seav-*.js` — shared UI/util (cards, badges, config, upload, share, notifications).
- `js/cv-engine*.js` — CV model / render / docx export.
- `js/navigation-*.js` — passage-planning feature, split across ~8 modules.
- `css/` — `core/`, `components/`, `pages/`, `responsive/`. Add to the right layer.
- `docs/*.sql` — every schema change, one file per migration, applied by hand.
- `scripts/` — generators (badges, SEO head, script tags) + test harnesses.

## Conventions
- Commits: `vNNN: short description`. Increment every commit.
- **Release checklist — run in this order, every commit. Do NOT hand-edit
  `?v=` query strings:**
  1. Bump `ASSET_VERSION` in `js/seav-config.js` AND the duplicated
     `const ASSET_VERSION` in `scripts/patch-html-scripts.mjs`. They must
     match — the script rewrites every query string from its own constant,
     so a stale value silently reverts the bump.
  2. `node scripts/patch-html-scripts.mjs`
  3. `npm run lint`
  4. `node scripts/test-site.mjs` (needs a local server:
     `python3 -m http.server 8765`)
- **Anything that touches Supabase or storage MUST be applied to the live
  project and smoke-tested in the same session — never left as a .sql file
  for later (Jack's standing rule, 2026-08-21).** The order is:
  1. Write a new `docs/schema-*.sql`. Never edit an old migration file.
  2. Apply it (Supabase MCP `apply_migration`, or by hand).
  3. Smoke-test it: existing rows unchanged, a write/read/revert round trip,
     and — for anything the public profile reads — that anon can see the new
     column and still cannot see the private ones.
  4. Run `get_advisors` (security) and confirm no NEW findings.
  5. Extend `scripts/test-supabase.mjs` so the change is covered on every
     future run, then note in the .sql header that it was applied and tested.
- **anon's SELECT on every table is COLUMN-SCOPED.** A new column is invisible
  to the public profile until `grant select (col) on <table> to anon` runs, and
  it must also be added to `PUBLIC_ARRAY_COLUMNS` in `js/api.js`. Deliberately
  ungranted today: `vessels.salary`, `vessels.leave_package`,
  `certificates.attachment`, `certificates.certificate_number`,
  `certificates.issuing_authority`, `certificates.training_provider`,
  `certificates.show_on_cv`, `sea_references.email`,
  `sea_references.message_to_referee`, `sea_references.verification` (raw —
  the public profile reads the redacted `verification_public` instead), and
  the sensitive `profile` fields.
- **The reverse trap bites just as hard: PostgREST plans the whole select list
  up front, so ONE ungranted column fails the ENTIRE query with 42501** — it
  does not silently drop that column. And `fetchSupabaseArray` only dispatches
  `seav:fetch-error` when `options.public` is false, so on the public profile
  the section just renders empty. `sea_references` lost its entire References
  section this way from 2026-08-01 to 2026-09-18. `testPublicColumnDrift()` in
  `scripts/test-supabase.mjs` now fails the suite if `PUBLIC_TABLE_SAFE_COLUMNS`
  there ever drifts from `PUBLIC_ARRAY_COLUMNS` in `js/api.js` again.
- **`node` IS available — it is just not on PATH.** Corrected 2026-09-21.
  There is no Homebrew, no nvm, no `npm`, and no shell init file on this Mac;
  `node` in a plain terminal fails with "command not found" for Jack too.
  Cursor ships its own:
      /Applications/Cursor.app/Contents/Resources/app/resources/helpers/node
  (v24.18.1, arm64). That is what Cursor's agent uses to run
  `patch-html-scripts.mjs` on every commit. Use the full path here for
  `patch-html-scripts.mjs`, `test-site.mjs` and `test-supabase.mjs`.
  **`npm` does not exist at all**, so `npm run lint` can never work — run
  eslint directly: `<node> node_modules/eslint/bin/eslint.js js/*.js`.
  All three ran clean on 2026-09-21 (lint exit 0; test-site all static +
  HTTP checks passed; test-supabase `--step all` exit 0, including the
  reference/certificate column probes and the 10-table drift check, which
  had never actually executed until then). **The network, however, is NOT the blocker:
  corrected 2026-09-18 — the sandbox DOES have egress to `*.supabase.co`.**
  Plain `curl` against `/rest/v1/...` with the anon key from `js/supabase.js`
  works, and it is the highest-fidelity check available: it exercises the real
  PostgREST path including column-scoped grants, which a Supabase MCP
  `execute_sql` (run as a superuser) does NOT. Use curl-as-anon to verify
  anything public-facing; use the MCP for schema, policies and advisors.
- **Line endings are mixed across the repo — 77 tracked files are CRLF**
  (`js/vessels.js`, `js/supabase.js`, `js/auth.js`, `js/tenders.js`,
  `js/navigation-*.js`, `js/seav-config.js`, most of `docs/*.sql`,
  `scripts/*.mjs`, several `css/` files, and more). A naive read/write
  reformats the whole file into a thousand-line diff, and a `\n` search
  pattern silently fails to match. Check first:
  `git ls-files -z | xargs -0 file | grep CRLF`
  Or edit line-ending-agnostically: read bytes, note whether `\r\n` is
  present, normalise to `\n` to match, restore on write. `sed -i` is safe —
  it is line-oriented and leaves the `\r` alone.
- Keep page modules thin; shared logic goes in `seav-*` or `api*`.

## Design standards — READ BEFORE ANY CSS OR UI EDIT

These are not suggestions. They predate this file by months and they are the
thing most easily broken by an agent that starts editing without looking.

**Source of truth, in order:**
1. `.cursor/rules/field-label-typography.mdc` — marked `alwaysApply: true`.
   Entity names white, field labels blue `#5bbcff`, values white. Accents
   (silver/green/purple) belong on borders and icons, never on label text.
2. `.cursor/rules/meta-grid-card-layout.mdc` — meta-grid card structure.
3. `css/core/typography.css` — the scale. Stated philosophy: *system font,
   normal case, one body size; page titles only larger.*
4. `css/core/variables.css` — the tokens.

**Tokens — use these, never a raw value:**

| Token | Value | Use |
|---|---|---|
| `--font-body` | 14px | body copy |
| `--font-page-title` | 18px | page title |
| `--font-section-title` | 14px | section heading |
| `--font-label` | 11px | field / footnote labels |
| `--font-value` | 14px | field values |
| `--font-kpi` | 22px | KPI numbers |
| `--font-weight-body` / `--font-weight-title` | 600 / 800 | weights |
| `--seav-entity-name-color` | #ffffff | vessel/tender/yacht names |
| `--seav-field-label-color` | #5bbcff | field labels |
| `--seav-field-value-color` | #ffffff | field values |
| `--seav-meta-desc-color` | rgba(255,255,255,0.78) | descriptions |
| `--seav-note-color` | rgba(255,255,255,0.60) | supporting notes / footnotes |
| `--seav-meta-muted-color` | rgba(255,255,255,0.45) | muted meta |

**Checklist before editing any stylesheet:**
- Read the two `.cursor/rules/*.mdc` files first. Every time.
- Reach for a token. If no token fits, add one to `variables.css` — do not
  hardcode a new magic number.
- Check specificity before writing a new rule. `css/core/layout.css` has
  `.dash-card p`, `.dash-card h3` etc. at (0,1,1); a bare page class (0,1,0)
  loses to them silently and the declarations just vanish.
- Matching a neighbouring rule is NOT the same as following the standard.
  Parts of the codebase predate the tokens (e.g. `.seatime-section-head p`
  hardcodes 13px). Follow the standard, not the neighbour.
- Existing CSS comments record *why* a value was chosen and often name the
  date the user asked for it. Read them before overriding — they are the
  history of decisions already litigated.

**Layout gutters:** a page shell uses one side gutter throughout. Seatime is
28px (`.seatime-shell-head`, `.seatime-section`, `.seatime-shell-card
.dash-kpis-row`). `.dash-card` defaults to 18px from `layout.css`, so any
`.dash-card` inside a page shell needs its padding overridden or it sits
10px out of line.

## Current state (2026-09-26)
- HEAD = **v651** (v652 written here, uncommitted until Jack commits). Jack pushes every commit himself from
  Cursor — this sandbox cannot push (403), and committing from it leaves stale
  `.git/*.lock` files it has no permission to delete. **Write files here;
  commit in Cursor.**
- Referee verification email is **live and working** (confirmed 2026-08-10).
  Sends via Resend from `verify@sea-v.com`. The manual share-link fallback was
  deliberately removed — the automated email is the only send path. The earlier
  "email failed" report was root-caused to secrets saved in Supabase **Vault**
  rather than **Edge Functions → Secrets**; no code fix was needed.

### Shipped today (v481–v494)
- **Sea-time maths corrected against MSN 1858.** The 36-month OOW figure was
  double-counting watchkeeping and ignoring the 90-day yard cap — it unlocked
  at 1269 days against a 1095 target when the true figure was 1063. Added the
  §4.1 five-year recency rule. Cert-gated service is now pro-rated for
  contracts straddling the certificate issue date, and Master watchkeeping is
  gated to service performed while holding OOW (the Sea Time tracker was
  changed to match, not the badge).
- **Certificate prerequisites, Phase 1 (display only).** `MILESTONE_PREREQUISITES`
  in `seav-data.js` covers all eight deck milestones. Rendered as a collapsed
  block with a segmented meter, opening to a list grouped by state. **No badge
  locks or unlocks because of it** — `isTriggerMet` never consults it.
- **Geographic milestones.** Four derived from logged passages
  (equator, date line, Arctic, Antarctic — trigger type `geo_crossing`),
  eleven manual. Manual ones store as `status: "Self-declared"`.
- Certificates page density pass; Milestones page unified on
  `--page-achievements`; Deck Progression collapsible with an Engineering
  "Coming Soon" section.

### Shipped 2026-09-18 (v523)
- Public References restored: granted anon `period_from`, `period_to`, `doc_type`
  on `sea_references`. Five verified references across seven public profiles
  had been invisible since 2026-08-01.
- Certificates re-hardened to the 11 public columns; attachment / certificate
  number / issuer / provider / show_on_cv revoked from anon.
- `scripts/test-supabase.mjs` now probes those grants and fails on drift from
  `PUBLIC_ARRAY_COLUMNS` in `js/api.js`. Still needs one real
  `node scripts/test-supabase.mjs --step all` run from Cursor.
- Topbar Instagram link replaced with a profile chip (photo or initials + rank).
- Edge function diagnostic logging removed (never live; matches deployed v5).

### Shipped 2026-09-18 (v524)
- Dashboard quick-action icons removed, labels centred. `--qa-accent` still
  colours each border/hover, so the per-page identity survives.

### Shipped 2026-09-20 (v525)
- Certificate expiry year now anchors like every other date field, with a
  **"This certificate does not expire"** tickbox that disables and blanks the
  triplet. No schema change — empty `expiry_date` already means no expiry.
- 53 orphaned `achievements` rows deleted
  (`docs/data-cleanup-orphaned-achievements.sql`). Restore file stays off-repo
  at `~/Desktop/sea-v-orphaned-achievements-restore-2026-09-20.sql`.
- Dead `renderDashboardProfile()` removed from `js/dashboard.js`.
- `.dash-bento` offset 300px → 283px to reclaim the space the v524 icon
  removal left idle at the foot of the dashboard.

### Shipped 2026-09-20 (v526) — select normalisation
Jack reported the dropdowns looking inconsistent between his Mac and a Lenovo.
An audit found they were never consistent on the Mac either: SEVEN independent
select styling blocks, three with no skin at all — `.navigation-filter-label
select` set only width + color-scheme, `.admin-report-status-select` only
margin-left, `.profile-chip-picker select` only flex/min-width — so those
rendered as raw OS controls.

New `css/components/select.css`, imported **LAST** in `styles.css` (after
`responsive/mobile.css`; `patch-html-scripts.mjs` versions `@import`s too, so
the new one gets bumped automatically).
- `appearance: none` plus a token chevron replaces the OS chrome. Those chrome
  properties carry `!important` because six existing rules set the
  `background`/`padding` SHORTHANDS on selects — a shorthand resets
  background-image and padding-right, and they out-specify a bare `select`, so
  load order alone cannot win. Same reason and same approach
  `css/core/typography.css` already uses against scattered page font sizes.
- New tokens in `variables.css`: `--seav-select-bg/-border/-radius`,
  `--seav-select-arrow{,-on-light}`, `-arrow-gap/-inset/-size`. A `url()`
  cannot resolve `var()`, so the two chevrons are separate baked data URIs.
- **The CV generator select stays light on purpose** — it mirrors the white CV
  preview beside it, and only swaps to the dark chevron. Do not "fix" it.
- The base skin sets **no `width`** deliberately: the unskinned selects were
  auto-width and `.admin-report-status-select` relies on `margin-left: auto`.
- **Limits, stated plainly.** The OPEN dropdown list is still drawn by the OS.
  `color-scheme: dark` and the `select option` rule are the only levers on it
  (Windows honours them, macOS largely ignores option colours). A genuinely
  identical popup needs a custom JS listbox replacing all 56 `<select>`
  elements — deliberately not done. **None of this was verified on Windows** —
  there is no Windows machine here. The fix is to stop depending on OS
  defaults, which is verifiable; the Lenovo result is not, from here.
- Verified on Mac: all 8 selects on an audit page collapse to ONE chrome
  signature (appearance:none | arrow right 14px centre | 12x8 | padding-right
  38px | radius 12px | 14px), widths still contextual.

### Shipped 2026-09-21 (v527) — profile fields could not be cleared
Jack reported "the green tick stays when I remove stuff" from the profile.
**The tick was correct.** `js/profile.js`'s `keep()` — the 2026-08-07 Mia
Bailey data-loss backstop — restored the saved value for ANY blank field, so
nothing was ever cleared: the save ran, `updated_at` moved, and every blanked
field came straight back. Confirmed against the live row (`ac09b28e`, updated
seconds after the test, passports/visas/bio/phone/location all still
populated). The original comment admitted the cost outright: "there's
currently no way to explicitly blank out one of these fields via this form."

Fixed per Jack's choice of a **per-field snapshot check** (2026-09-21):
- `fillForm()` now records `lastFilled`, the values it actually PUT ON SCREEN.
- `keep(field)` saves `""` only when the field **showed** a value and the form
  has been edited since (`formDirty`). If the field never rendered its saved
  value, that is the blank-form state the incident was about and the saved
  value still wins. `lastFilled` starts `null`, so nothing can be cleared
  before a fill has happened.
- `keep()` now takes the field name and reads `formData`/`existingProfile`
  itself, so the two values and the snapshot cannot drift apart. 13 call sites.

Truth table, verified by extracting the real `keep()` from the file and
running it (all 6 pass): shown+dirty -> cleared; never-shown -> kept;
not-dirty -> kept; no-fill-yet -> kept; typed value -> saved; empty stays
empty.

**Also fixed, same change:** `populateQualificationOptions()` rebuilt the
qualification `<select>` and restored the previous value with a bare
`select.value = current`, which fails SILENTLY when the rebuilt list no longer
contains that value (a legacy free-text qualification, or a saved cert since
deleted) — leaving the select blank. Cosmetic before; not any more, because
keep() now reads a blank-that-previously-showed-a-value as a deliberate clear,
and a mid-edit background refresh lands exactly there (formDirty is true, so
refreshProfileView deliberately does not re-fill). It now calls
`ensureSelectHasValue` first, the same guard `fillForm()` already used.

**2026-09-21 follow-up — the "editing does nothing" report was the same bug.**
Confirmed from edge_logs: the save POST returns 200 with all 24 columns, a
refetch GET fires ~400ms later, there is exactly ONE profile row with
`id == user_id`, and `auth.js` only syncs `email`. Nothing was broken beyond
keep(). Jack was testing **sea-v.com**, i.e. v526 — the fix was sitting
uncommitted in the working tree the whole time. Note for future debugging:
`profile.updated_at` is NOT evidence a save landed, because `ensureProfileRow`
in `js/auth.js` PATCHes it on every INITIAL_SESSION (i.e. every page load).

**Still worth knowing (not fixed):** `SeavAPI.save()` writes the profile to
Supabase but never updates `SeavState` or the localStorage cache, and
`state.loadAll()` serves that cache for `CACHE_TTL_MS` (5 min) without
revalidating. So a profile edit can still take up to 5 minutes to show on the
dashboard. That is a SEPARATE staleness bug from the one above — it was not
what Jack hit (his data genuinely never changed), and it is unfixed. The
pattern to copy is `SeavState.updateCerts()`, which writes the cache and
dispatches `seav:data-updated`; there is no `updateProfile()` equivalent.

### Shipped 2026-09-21 (v528) — chips never marked the form dirty
v527 shipped the keep() fix but **removing passport/visa chips still silently
reverted**. Cause: `formDirty` was set only by `form.addEventListener("input")`,
and a chip is added/removed by a BUTTON CLICK, which fires no input event. So
for `passportsHeld`/`visasHeld`, keep() saw a blank it could not attribute to
the person, read it as the blank-form failure mode, and restored the old value.

`addPassportChip`, `removePassportChip`, `addVisaChip` and `removeVisaChip` now
set `formDirty = true`. `setPassportChips`/`setVisaChips` deliberately do NOT —
they are the programmatic fill called by `fillForm()`, and marking them dirty
would disarm the blank-form protection on every load. Verified against the real
`keep()`: blank + existing "British" + shown + dirty=false -> "British" (the
v527 bug); same with dirty=true -> cleared.

**General lesson for this form:** any control that changes state WITHOUT
typing — chips today, any future toggle, drag-reorder or picker — must set
`formDirty` itself, or keep() will quietly undo it. The `input` listener only
covers real inputs, selects and textareas.

### Shipped 2026-09-22 (v529) — instant refresh + the CV tickbox
Jack: "I want the page to reflect instantly what is saved or removed", and
"show on CV generator isn't updating after I untick the cert, it goes back to
blue and shows on the CV". Two separate causes, both fixed.

**1. `.modal-check` defeated the `hidden` attribute.**
`css/components/modals.css` had `.modal-check { display: flex !important }`
with no `[hidden]` guard, and an author `!important` beats the UA's
`[hidden] { display: none }`. So `toggleShowOnCvVisibility()`'s
`wrap.hidden = isMandatory` did **nothing** — the "Display on CV Generator"
box stayed visible and tickable for mandatory certs. Added
`.modal-check[hidden] { display: none !important }`. Any future hidden
`.modal-check` needs that guard; `ct_no_expiry_wrap` is the other one.

**2. The tickbox now governs EVERY cert, mandatory included.**
The untick was saving correctly all along — `show_on_cv` was `false` in the DB
for EFA, PST and FPFF. Two other rules undid it: `cv-engine-model.js` returned
`!!cert.isMandatory || cert.showOnCv !== false` (so mandatory certs were on the
CV regardless), and `toggleShowOnCvVisibility` force-set `checked = true` on
every modal open (hence "goes back to blue"). A control that accepts input,
persists it, then ignores and reverts it is broken however it is framed, so the
mandatory override is gone. `toggleShowOnCvVisibility` is now a named no-op
(kept so the call sites still read as deliberate). The "Not on CV" card flag
dropped its `!cert.isMandatory` condition so it covers those rows too.
Measured on Jack's 22 certs: 22 on the CV before, 19 after — exactly the three
he had unticked. **To restore the old behaviour, put `!!cert.isMandatory ||`
back in `cv-engine-model.js`.**

**3. Profile saves now propagate instantly.**
New `SeavState.updateProfile()` in `js/state.js`, mirroring `updateCerts()`:
merges onto the existing profile (the form does not carry `username` or the
`trb_*` fields, so a wholesale replace would blank them in the cache), writes
the cached snapshot, and dispatches `seav:data-updated`. `saveProfileNow()` in
`js/profile.js` calls it after `SeavAPI.save()`. This closes the 5-minute
staleness noted under v527 — `loadAll()` served the pre-edit cache for
`CACHE_TTL_MS` without revalidating, which made a successful save look failed
and cost two debugging rounds.

**4. Pacific passages.** Navigation unwraps longitudes across the antimeridian
so a Tonga → New Zealand track no longer draws the long way around the world,
and the routing graph now has South Pacific hubs so those island ports can
join a sea lane.

Checklist run: patch-html-scripts updated 26 files, lint exit 0, test-site all
static + HTTP checks passed.

### Shipped 2026-09-26 (v530)
Passages are now a direct great-circle on every leg. The sea-lane graph is no
longer consulted — waypoints already worked that way, and a guessed route
looked more authoritative than it was. A line that crosses land is what
waypoints are for.

### Shipped 2026-09-26 (v531) — full-audit fixes, first batch
A six-area audit (security, DB, front-end data, domain maths, CSS, hygiene)
ran first; the findings not fixed below are thread 9. **Both migrations are
applied live and smoke-tested** as the real `authenticated` role (JWT claims
set, every probe rolled back): attacks refused, normal edit / draft / void /
upsert paths and the full request -> referee-confirm -> Verified flow still
work. Security advisors: same 23 findings before and after, none new.
- **`profile_owner_all` was `user_id OR id`, with no UNIQUE on user_id** — a
  user could move their own row onto another user's `user_id`, set
  `public_enabled`, and make that person's data anon-readable. Now requires
  BOTH, plus `profile_user_id_unique`. Column grants deliberately NOT revoked:
  `SeavAPI.save()` upserts id/user_id on every save.
  `docs/schema-profile-owner-policy-hardening.sql`.
- **Crew could set their own reference `Verified`** with a plain PATCH. New
  trigger `sea_references_verification_guard`: `authenticated`/`anon` may not
  move a row INTO Sent/Verified/Declined, nor change verification/text/date
  while it is in one. The definer RPCs run as `postgres` and are unaffected.
  `docs/schema-sea-references-verification-guard.sql`. **The 3 live
  `Verified` rows (demo-r2/3/4) were set by hand and never verified** — the
  "five verified references" under v523 is wrong. Left untouched.
- `test-supabase.mjs` gained `testOwnerWriteGuards`, which needs
  `SEAV_TEST_EMAIL` / `SEAV_TEST_PASSWORD` for a throwaway account and prints
  SKIPPED without them. **It has never actually run** — no test account here.
- Stored XSS: public-profile map tooltips (Leaflet writes strings as
  innerHTML) now escape port names; the reference signature fallback no
  longer uses an inline `onerror` (escaped text is decoded back into the JS
  string before it runs — never interpolate into an inline handler).
- `.vercelignore` + Netlify 404 rules: `/CLAUDE.md`, `docs/`, `scripts/`,
  `supabase/`, `.cursor/` were all publicly served (200) on sea-v.com.
  **Verify after deploy:** `curl -sI https://www.sea-v.com/CLAUDE.md` -> 404.
- `withSaving({ rethrow: true })` now means "caller reports the error" (no
  toast). Profile form, username, public toggle and navigation pass it —
  they showed success after a failed save.
- "36 Months Onboard" progress bar used the pre-v481 formula; now
  `computeOow36MonthsOnboard`, same as the unlock check.
- New `parseGrossTonnage`: live "2,205 GT" / "1,906 GT" parsed as 2 and 1.
  Length keeps `parseLengthMeters` (a decimal comma is plausible there).
- **CV generator: collapsible settings + fit-to-width preview** (per Jack).
  `#btnToggleCvEditor` folds `.cvgen-editor` to a 30px rail (>1100px only;
  state in localStorage `seav_cvgen_editor_collapsed`). The A4 preview is
  sized with CSS `zoom` via `--cv-preview-zoom` (ResizeObserver, clamped
  0.6-1.6, off at <=900px where the page is already fluid). Print resets
  zoom to 1; the .docx export never reads the DOM. Note it also SHRINKS the
  preview when the panel is open on a laptop (0.76 at 1440px) — before, the
  page sat at 100% and scrolled sideways. Verified on a stubbed copy of the
  page (the real one needs a login); not yet seen with real CV data.

### Shipped 2026-09-26 (v533) — CV template dropdown
Jack: the five stacked template rows should be a dropdown "to look smoother",
with the colour in a circle beside each name. A native `<option>` cannot draw
the circle, so `renderTemplatePicker()` builds a small WAI-ARIA listbox
(trigger button + `role=listbox`, `aria-activedescendant`, arrows / Home /
End / Enter / Escape / Tab). The hidden `#cvTemplateSelect` is still the
single source of truth — the listbox only sets its value and dispatches
`change`. Styled as the editor's light field; its values are now tokens
(`--seav-cv-field-*`, `--seav-cv-menu-*` in variables.css) and the editor's
inputs use them too. `.cvgen-template-menu[hidden]` is guarded explicitly
(the v529 `.modal-check` trap). Verified on a harness loading the real CV
engine: keyboard and mouse selection both switch the preview scheme.

### Shipped 2026-09-26 (v534–v535) — public profile map crossed the date line the long way
v529's antimeridian fix (`unwrapLngs`) lived only in `navigation-map.js`, which
the public profile does not load, so Jack's Nuku'alofa -> Whangarei passage
still drew right round the world there. `unwrapLngs` moved to
`navigation-helpers.js` (loaded by both pages); `navigation-map.js` aliases it
and `paintPublicNavigationChart` now unwraps and draws the same -360/0/+360
copies, with bounds from the centre copy only. Checked on the live public
profile (anon data, local server): the passage is a short line north of NZ.
Any future map that draws passages must use `H.unwrapLngs` too.

### Shipped 2026-09-26 (v535) — passage share card crossed the date line too
The third copy of the bug: `js/seav-share.js` projects onto a flat
2000x1000 SVG, so Nuku'alofa -> Whangarei cropped to the whole world with a
line across it. The track now goes through `unwrapLngs`, is shifted by
+/-360 so its centre sits in [-180, 180], and the from/to markers and
waypoints snap to the copy nearest the track. Because the crop can now run
past x=0 or x=2000, `featurePathInView` draws each land feature on whichever
of three world copies (-2000/0/+2000) intersects the crop, baked into the
one combined land path (still one `<path>` for html2canvas). Land rings that
straddle 180 (Fiji, Chukotka) are unwrapped as well — they used to draw a
stroke across the whole map — except rings that wind round a pole
(Antarctica). The horizontal viewBox clamp now applies only to tracks inside
one world. Verified in a node harness with the real module and the 50m
atlas: Tonga -> Whangarei viewBox 369 wide (was 2000) with Tonga and NZ both
drawn; Suva -> Tonga and Nome -> Provideniya correct; a Mediterranean card
renders pixel-identical to v534. Only navigation.html uses the passage card
(it needs `SeavNavigationMap.loadWorldGeoJson`) and it loads the helpers.


### Shipped 2026-09-27 (v536) — captioned photo evidence on onboard experience
Jack: one photo per entry "takes the entire row up", and employers need a
label and a line on what they are looking at. Decided with him: **up to 4
photos, a label is required on each (caption optional, 80 chars), and the
public profile stays COLLAPSED** ("I don't want the public profile to be
intimidating" — photos are one click away behind Details, flagged by an
"N photos" note in the row). Land-based experience is to reuse the same
component when it is built.
- New column `onboard_experiences.photos` (jsonb array, check <= 4), anon
  granted, in `PUBLIC_ARRAY_COLUMNS` and the test drift list. Applied live and
  smoke-tested (`docs/schema-onboard-experiences-photos.sql`).
- **No data backfill.** `mapOnboardExperienceFromSupabase` presents an old
  image `attachment` as photo 1 (labelled with the entry title) and it moves
  into `photos` on the next save, same storage path. `attachment` is now the
  PDF slot only.
- **`sanitizeFileForStorage` was a whitelist** — it silently dropped any key
  it did not know, so a label would never have saved. It now keeps
  `label`/`caption` only when present; every other file field stores exactly
  what it did before.
- Shared `js/seav-photo-strip.js` (strip + `<dialog>` viewer with arrows and
  Esc) and `css/components/photo-strip.css`, tokens `--seav-photo-*` and
  `--font-caption` in variables.css. Labels/captions are `<strong>`/`<small>`
  because typography.css forces 14px on p/span/label/button. Loaded on
  onboard-experience.html, public-profile.html, and as a `deps` of the
  dashboard's lazy onboard modal.
- Verified on a harness running the real page scripts and stylesheet with
  stubbed data (login needed for the real page): 4-photo strip in one row of
  148px tiles, single photo stays a thumbnail, viewer, label-required block,
  add/remove/edit-caption save, legacy migration, public row, 375px (2 cols,
  no sideways scroll). Not yet seen with real signed Supabase URLs.
- **Known gap:** removing a photo does not delete its file from storage
  (hobbies has the same gap); deleting the whole entry does.


### Shipped 2026-09-27 (v537) — drag-and-drop on every upload field
Jack: "all the document attachments are choose file, can we add the drag
option". `SeavUpload.wireDragDrop` existed but was only wired on the
profile/vessel/tender photo THUMBNAILS, and could not have been reused:
its accept check was mime-only (every ".pdf" drop silently rejected) and it
took one file (multi-photo pickers lost the rest).
- New delegated handler in `js/seav-upload.js` (`enhanceDropZones`): every
  `.profile-photo-field` or `[data-seav-dropzone]` holding a file input gets
  `.seav-dropzone` (dashed outline) and an "or drag a file here" `<small>`
  hint; a drop is handed to the input and a real `change` fires, so each
  page's existing handling runs unchanged. Extensions AND mime patterns
  matched; `multiple` inputs get every accepted file; a rejected type gets a
  toast. Fields with a `.profile-photo-thumb` are skipped (already wired).
- `data-seav-dropzone` added on achievements (native input), hobbies photos,
  onboard photos and the navigation KML/RTZ import. A MutationObserver on
  `<body>` covers the dashboard's lazily injected quick-action modals.
- A file dropped OUTSIDE a zone is now swallowed instead of the browser
  navigating to it and losing an open form.
- Styles in `css/components/forms.css`, tokens `--seav-dropzone-*`; the
  active colour is the one `.profile-photo-thumb.is-drag-over` already used.
- Verified on a harness with the real module + stylesheet and synthetic
  DragEvents: PDF accepted, .docx refused with toast, 2 of 3 files into a
  multi-photo input, stray drop contained, thumb field untouched, injected
  modal enhanced. A real OS drag from Finder has not been tried.

### Shipped 2026-09-28 (v538) — five data bugs from the 2026-09-26 audit
All five are struck from thread 9.
1. **Passage could not be unlinked from sea time.** `mapNavigationAreaToSupabase`
   only sent `seatime_id` when set, so clearing it sent nothing and the row
   kept the old link. Now always sent, `null` when unlinked; the two
   old-database fallbacks in `saveNavigationAreaItem` test for the key, and
   only warn when a real link was dropped.
2. **Deletes said "success" when they failed — and could lose files.**
   `deleteItemById` swallowed errors (toast, then normal return), so payslips
   and specialist quals showed "Deleted" right after "Delete failed". New
   `{ throwOnError: true }` lets them skip it. `deleteSupabaseItem` now asks
   for the deleted rows back (`.select("id")`): an RLS-refused delete is not a
   PostgREST error, it just matches nothing, and used to count as success. A
   row we could see but failed to remove now throws; one already gone does
   not (the achievements engine deletes in parallel). **Storage files are now
   removed AFTER the row** — they used to go first, so a failed delete left a
   record pointing at deleted files. Verified live: other-user delete removes
   0 rows with no error, owner removes 1 (rolled back).
3. **Vessel / sea time delete left dangling links.** Five links already had
   `ON DELETE SET NULL`; `onboard_experiences.vessel_id`, `payslips.vessel_id`
   and `navigation_areas.seatime_id` had no FK at all. Added the same rule
   (`docs/schema-vessel-seatime-link-fks.sql`, applied and smoke-tested; one
   already-dangling payslip link cleared, restore line in the file). Records
   are KEPT and unlinked, never deleted. `unlinkCachedChildren` in `js/api.js`
   mirrors it in `SeavState` so pages don't show the dead link until reload.
4. **Deleted records reappeared.** `hydrateStoredFilesInBackground` snapshotted
   a list, signed its file URLs for seconds, then wrote the SNAPSHOT back over
   the live list — undoing any delete/add/edit made meanwhile, and persisting
   it to the cache. Now merges: a record still present and unchanged (same
   object) gets its signed copy, everything else is left alone. Same fix for
   the profile photo. Reproduced and verified by running the real state.js in
   node: before `[A,B,C]` (B deleted, D added, C edited — all undone), after
   `[A,C,D]` with C's edit kept and A signed.
5. **Dates a day early west of the UK.** `new Date("2025-03-01")` is UTC
   midnight = 28 Feb in PDT (Jack was on PDT, UTC-7, when fixed). New
   `SeavData.parseDateOnly` reads YYYY-MM-DD as the local calendar day. Used
   for display (`formatDatePretty`, CV dates, public expiry, referee page),
   **cert expiry** (expired a day early), **payslip tax year/month** (6 April
   fell into the previous tax year) and the calendar-month "time onboard"
   durations (could drop a month). Verified under TZ=America/Los_Angeles
   (all four wrong before, right after) and TZ=Europe/London (identical).
   **Sea-time day counts deliberately untouched** — `daysBetweenDates` et al.
   subtract and round, so they are already timezone-independent, and how
   days count is still on the needs-Jack's-call list.


### Shipped 2026-09-28 (v539) — green-crew redesign, step 1: lighter + contrast
Jack wants the site minimal and friendly for green crew, with the depth
hidden until needed, and felt the colour was "getting a bit dark". Agreed
plan, one testable step at a time: **(1) lighter palette + contrast**,
(1b) remove a layer of box-in-box borders, (2) a menu that grows with the
user (5 core items, the rest appear once they hold data, plus "Show all
tools"), (3) dashboard as a to-do: CV-ready meter, one "next step" card,
hide zero KPI tiles, (4) first-run setup (role -> basics -> first boat) and
shorter forms behind "More details". Jack said "do what you think will look
better" on the open choices: ocean background keeps its motion (he asked for
visible drift before) with a lighter overlay; page accent colours stay as
the ONE thin shell border per page (they were already low-alpha); the CV
generator's white A4 preview is untouched.
- Tokens lifted (variables.css, old values in its comment): shell
  `#0e1c2e` -> `#182c45`, panel `#132238` -> `#1f3552`, translucent 0.85 ->
  `rgba(24,44,69,0.9)`, `--surface-bg*` and `--navy-900/800` likewise. Every
  page shell already read the token, so this reached all of them.
- App ocean overlay (`body.app-page::after`, layout.css) re-tinted to the
  new navy and eased off.
- `--seav-meta-muted-color` 0.45 (4.4:1, failed AA) -> 0.64 (5.8:1 on the
  lightest card); `--seav-note-color` 0.60 -> 0.66. **98 hardcoded
  `color: rgba(255,255,255,0.42-0.58)` in 21 files now use the token.**
  Skipped on purpose: `::placeholder`/disabled selectors (must stay fainter
  than real values) and the 13 below 0.42 (decorative/disabled — not
  reviewed individually yet).
- Seen on the public profile (local server, live anon data) and the onboard
  harness. Remaining noise is NESTING — at 800px the public profile shows
  four stacked border lines each side (shell > section > vessel card > inner
  card). That is step 1b.


### Shipped 2026-09-28 (v540) — mobile dashboard fixes from Jack's screenshots
Jack sent three iPhone screenshots of the live v539 dashboard. Fixed:
- **Grid 40px in from the quick actions, tiles squeezed.** `.dashboard-shell-section`
  kept its desktop 28px padding on phones, on top of `.dash-bento`'s own
  14px. Now 0 at <=900px; bento sides 14px at every phone width, matching
  the quick actions (measured: both 37px -> 353px at 390px wide).
- **Numbers clipped** ("1,313", "26", "22"). `.dash-tile-num` is nowrap in an
  overflow:hidden tile and could flex-shrink. Now `flex-shrink: 0`, label
  `min-width: 0` so it wraps instead, and the tile icon is hidden at
  <=480px (95px is not enough for icon + "Certificates" + "22").
- **Current-vessel text unreadable over a bright photo.** On <=900px the
  tile stacks: photo on top (150px, 130px at <=420px), text on a solid
  `--page-shell-panel` panel below, scrim hidden. No scrim strong enough to
  work on an overcast sky left much photo visible. Desktop unchanged.
- **Version badge floating over cards.** `position: static` below 760px
  (it is appended last to body, so it lands under the footer). Its lines are
  now `<small>` — as `<span>` typography.css forced them to 14px, which is
  why the "10px" badge looked large everywhere, desktop included.
Verified on a harness with the real dashboard.html markup + stylesheet at
390x844 (no clipping, no sideways scroll) and 1440x900 (desktop unchanged).
Still on the step-3 list from those screenshots: the header block (icon +
title + 3-line description) takes ~40% of the first phone screen, and the
four quick-action buttons differ in height and border colour.



### Shipped 2026-09-29 (v541) — sign-in form shoved left on narrow screens (v540 regression)
Jack's screenshot: on a narrow window the login form sat against the left
edge with "v540 © 2026 SEA-V" beside it. v540 made `.seav-version-badge`
`position: static` below 760px for EVERY page, but `index.html`/`signup.html`
(and the other landing/info pages) lay `<body>` out as a flex ROW, so the
in-flow badge became a second column (85px) and pushed `.container` to x=0.
The static rule is now scoped to `:is(body.app-page, body.public-profile-page)`
(block-layout bodies, where the badge lands under the footer); every other
page keeps the fixed corner badge it always had. Verified locally at 573px
and 375px: sign-in form 38px/38px, sign-up 8px/8px, badge fixed; public
profile badge still static, no sideways scroll. **Lesson: a rule that moves an
element into the flow must be checked on every body layout, not just the
page it was written for.**


### Shipped 2026-09-29 (v542) — new public-profile top, behind `?look=new`
Jack's approved canvas "Step 3", built for real. **Preview only:**
`/u/<username>?look=new` (js/public-profile.js adds `body.pp-look-new` before
anything renders). Without the flag the page is unchanged — measured: all
section boxes identical to the pixel at 1280px, topbar still shown.
- `.pp-wave` (after `.ocean`/`.overlay`): real `img/ocean.jpg`, no filter,
  mask-faded, tokens `--pp-wave-*`. `body.pp-look-new { position: relative }`
  is REQUIRED — body is this page's scroll container, and without it the
  absolute wave anchored to the viewport and stayed put while scrolling.
- `.pp-hero` inside `.public-profile-main` (shares the card's left edge):
  logo | Share profile (`.btn-ghost2`) + Download CV (`.btn-blue` — Jack
  asked for the page's own blue with white text, which is exactly that
  class); then "PUBLIC PROFILE" / `rank · current vessel`
  (`SeavData.getCurrentVessel`) / availability, location, nationality chips,
  all via textContent. Old topbar + `#ppContent > .dashboard-shell-head`
  hidden under the flag. Phone (<=560px): Share becomes a 44px icon button.
- Text uses `<strong>`/`<small>` (typography.css forces 14px on span/button).
  `.pp-hero-actions[hidden]` / `.pp-hero-copy[hidden]` guarded (display:flex
  would beat the UA `[hidden]`).
- **Share profile** works: `navigator.share`, else clipboard + toast; the
  shared URL drops the `look` param.
- **Download CV is a placeholder toast** ("CV downloads are coming"). A CV
  built from PUBLIC data would be wrong: anon cannot read
  `certificates.show_on_cv` (unticked certs would reappear) and contact
  details are private. The real feature = crew publish a CV (not built).
- To make it the default once Jack signs off: add `pp-look-new` to
  `<body class>` in public-profile.html (or drop the flag check), then delete
  the old topbar markup and the flag.
Verified locally with live anon data at 1280 and 390 (Download CV toast,
share icon on phone, no sideways scroll, wave scrolls with the page).

### Shipped 2026-09-29 (v543) — card depth ladder, preview only
Jack: the cards "get darker when opening … deepest blue outer, and lighter
as we go into detail". Under `body.pp-look-new` only: shell
`--pp-depth-0` (the old vessel-card deep navy) -> section cards `-1`
(`--page-shell-bg`) -> first-level boxes (vessel row, KPI tiles, info
boxes, cert rows) `-2` (`--page-shell-panel`) -> opened vessel + linked
groups `-3` (`--navy-800`) -> overview / experience / tender / trophy cards
`-4` (#2b4568, the one new value; #5bbcff labels 4.8:1 on it). Borders
untouched; the vessel photo well stays dark. `.kpi-box` needs `!important`
(pills.css paints it with one). Rendered locally for Jack at 1280px.
**Same change, LIVE already (DB):** onboard experience and self-declared
awards never reached anonymous visitors — the anon policies required
`Signed Off` / `Verified`, while the page code was written to show every
entry (2026-08-09) and Self-declared awards. Jack signed in sees his own
rows via the owner policy, which hid the gap from him. His call: onboard =
everything except Draft; awards = Verified + Self-declared, the latter
tagged "Self-declared" on the tile (`buildAwardTile(..., { markSelfDeclared })`,
public profile only). `docs/schema-public-read-onboard-and-self-declared.sql`,
applied + smoke-tested; `testPublicStatusGates` added to test-supabase.
Reach: jack-sorrell +2 onboard +6 awards, simon-lindstrom +8 awards.
**v544 — ladder steps widened.** Jack pushed v543 and saw "nothing has
changed at all": the existing adjacent shades are ~7 RGB units apart, which
reads as identical. Now d0 rgba(6,15,27,.95) / d1 #0e1d31 / d2 #182c45 /
d3 #22395a / d4 #2b4568 — the inner end is capped by #5bbcff label contrast,
so the range comes from darkening the outside. Lesson: compare before/after
screenshots side by side before calling a colour change done.
**v545 — the new public profile is the DEFAULT** (Jack: "this look
perfect", 2026-09-29). `pp-look-new` is now on `<body>` in
public-profile.html; the `?look=new` JS flag is deleted (old links still
work; Share strips the param). The old topbar markup is deleted — its About
/ Privacy links moved to a quiet `.public-profile-footer-links` row, since
it was the page's only privacy link. `getSectionNavOffset` already coped
with a missing topbar. Checked on the plain URL at 1280 and 390 (no
sideways scroll, share icon 44px). **Gotcha that cost a round trip:** Jack
compared the live site against the static design-canvas board ("M/Y
Senses", dark-text Download CV) and concluded nothing had deployed — ask
which URL is on screen before chasing a cache.
**v546 — no back shell.** Jack: "remove the darkest shell at the back and
leave the other ones floating". `#ppShell` is transparent with no border or
shadow under `pp-look-new`; `--pp-depth-0` retired. The section cards
already had their own 12px gaps, 30px radius, border and shadow, so they
float on the ocean unchanged. Only the footer text sits directly on the
ocean — checked, it reads. 390px: cards 29px from each edge (in line with the hero), no sideways
scroll.
**v547 — five levels, one colour each.** Jack: with the shell gone the
dark "shifted to the next shell in"; brighten the floating cards, and
"all the next boxes in need to be the same color, and so on". Ladder is
now `--pp-depth-1..5` = `--page-shell-panel` (#1f3552, the private pages'
card colour — Jack 2026-09-30: big cards "still too dark", use a private
shade slightly darker than the first box within) / #22395a / #253d5d /
#284163 / #2b4568 (ends at the AA cap for #5bbcff labels, 4.68:1, so the
inner steps are small and the borders do more of the separating). Every translucent white
wash inside the cards is replaced (info boxes, bio, onboard rows,
GT/Length tiles, spec tiles, tender info cells); `.vessel-specs-toggle` is
transparent so its tiles sit at level 5 with their neighbours. All ladder
rules carry `!important` (pills.css + the #ppCareerOverview id selector
beat them otherwise). Measured with every <details> open: exactly one
background per level. Photo wells, pills and buttons are not on the ladder.
Also in v548: the crew name on the profile card (`#pp_name`) was 14px —
typography.css pins every card h3 to `--font-body` with !important. Now
`--pp-profile-name-size` clamp(20px, 2.2vw, 24px), weight 800, one step
under the hero headline (Jack: "too small ... fit the space").
(Jack committed the ladder as v547 and the name as v548.)
**v549 — Career snapshot, "sharp ... simple"** (Jack, 2026-09-30). Four
fixed tiles, each hidden at zero: Miles navigated / **Actual sea time**
(sum of `actualSeaServiceDays`, "2.2 yrs", days under a year) / Yachts /
Countries (distinct from/to countries across passages). Onboard tasks and
Verified refs dropped. **Sea time on the public profile reverses part of
the 2026-08-09 private-only call, at Jack's request** — only the one
total; anon could already read the rows (Milestones progress uses them),
so nothing new is exposed and no grant changed. Strip is
`repeat(auto-fit, minmax(--pp-kpi-min 140px, 1fr))` with nowrap numbers:
4 across at laptop width, 2x2 on a phone. Jack's live values: 54,948 NM,
2.2 yrs (802 actual days, 638 verified), 7 yachts, 19 countries.
**v550** — then "boxes have too much space ... jazz it up": each tile is a head row
(section icon badge from `SeavIcons` — navigation / seatime / vessels, plus
a local globe for countries — and the blue label) over the figure, whose
unit is split off small ("54,948" + `<small>NM</small>`). The section's
`--page-*` colour goes on the icon and a 3px left edge only (labels stay
blue per field-label-typography.mdc). Padding 12px 14px; tokens
`--pp-snap-icon-box/-icon-size/-edge`. Icon-beside-figure was tried first
and does not fit four across the 713px card. 1280: 4 x 201px; 390: 2x2.
**v551 — frosted glass** (Jack, 2026-09-30: the page "looks bland ... it's
missing some white"; three palettes rendered on the live page as an
injected style layer — crisp white / frosted glass / two-tone — and he
picked glass; I had recommended two-tone). Same five `--pp-depth-*` levels,
new values: L1 section cards `rgba(255,255,255,.10)` + `backdrop-filter:
blur(14px) saturate(1.2)`, white glass edge `.28`, soft shadow + inset
highlight (`--pp-glass-*`); L2 `rgba(8,20,36,.55)` and L3 `.45` smoked
glass (keeps label/value contrast); L4/L5 white washes `.07`/`.06`. Every
inner box shares one `--pp-glass-line` (.16) border. **The per-section
page-accent borders on the cards are gone** — replaced by the glass edge,
as in the preview he chose. `@supports not (backdrop-filter)` falls back
to solid `--pp-depth-1-solid`. The Career snapshot edge rule needed
`#ppShell` added: the glass-line `:is()` list carries a two-class selector
and outranked it.
**v552 — the same glass on every private page** (Jack: "lets review the
private pages and do the same"). One place: typography.css UNIFIED SHELL
SURFACES. `body.app-page [class$="-shell-card"]` = `--seav-glass-card` +
blur + shadow (border untouched — each page keeps its v539 accent border);
the `:where(...)` card list = `--seav-glass-panel` (was solid
`--page-shell-panel`). New generic `--seav-glass-*` tokens; the public
`--pp-*` glass tokens now alias them. Not touched: sidebar, topbar, modals,
the dashboard current-vessel tile (needs its solid panel over photos), and
any page rule that paints an inner box with !important (e.g.
seatime.css `.seatime-shell-card .kpi-box`). **Unverified until Jack signs
in to the browser pane** — private pages redirect to login.
**v553 — the public profile's LEVELS on every private page.** v552 went
live and Jack: "you've changed it all to frosted glass ... the boxes etc
get darker, use the public profile as an example". Measured signed in (Jack
signed in to the browser pane; 13 pages, every <details> open): v552's
`:where()` list lost to page CSS, so each page mixed solid navy (every KPI
box, dashboard tiles, `.seatime-table-wrap`), smoked glass and pale white
washes at the SAME level. New block in typography.css after UNIFIED SHELL
SURFACES: level 2 (boxes directly in the shell) `--seav-glass-panel`,
level 3 (what opens inside) `--seav-glass-panel-deep`, level 4
`--seav-glass-wash`, level 5 `--seav-glass-wash-soft`, all `!important`,
class lists taken from the measurement. Re-measured with the rules
overlaid on the live pages: exactly one background per level on all 13.
Left alone on purpose: tinted highlights (nav highlight stat, next
milestone, boundary notes, map hint, waypoint drop zone), buttons, pills,
photo wells, modals, the CV's white A4, page accent borders. A page whose
content only renders with data Jack has none of (e.g. payslip rows inside
a closed year group) was not measured — check new pages/boxes against
this list when they appear.
**v554 — glass sidebar** (Jack: "review the sidebar also as it needs to
match"). `.dash-sidebar` was solid `--page-shell-bg-translucent` with pale
white-wash links — inverted against the glass shells. Now (typography.css,
glass block): sidebar = `--seav-glass-card` + blur + `--seav-glass-edge` +
shadow (solid fallback); links `--seav-glass-panel`, hover
`--seav-glass-panel-deep`, current page `--seav-glass-active` (new token,
white .14) keeping its currentColor accent border, disabled roadmap items
panel-deep. Fills/edges only — layout, mobile row layout, hover nudge
untouched. Verified overlaid on the live dashboard (signed in). Gotcha:
`.dash-link` has a 0.18s background transition, so a getComputedStyle read
in the same tick as the style change returns the OLD colour. Topbar not
touched yet.
**v555 — title band** (Jack: the title area above each page's divider
should "section the same as the first deeper color frosting"). Every
private shell's first child is a `*-shell-head` (measured on all 13;
admin has no shell). One rule: `body.app-page [class$="-shell-card"] >
[class$="-shell-head"]` = `--seav-glass-panel`. Shells are overflow:hidden
with a 30px radius, so the band follows the rounded top with no radius of
its own; the divider line under it is unchanged.
**v556 — context topbar + Search** (Jack picked it from rendered options
on the live dashboard, 2026-09-30). App topbar only (`.public-topbar` keeps
the old bar): soft dark fade `--seav-topbar-fade` + blur, no border, the
logo gradient as one glowing 2px hairline (`::after`,
`--seav-topbar-line*`); links left as plain text; logo centred; right =
Search button + bell + PHOTO ONLY (the rank label and its span/JS are
removed; the name stays in the link's aria-label). **Search**: button
`#topbarSearchBtn` and Ctrl/⌘+K open a glass panel (`wireTopbarSearch` in
core.js, built lazily, `.seav-search[hidden]` guarded). **v1 searches
PAGES only**, read from the rendered sidebar (so "Coming soon" spans are
skipped and the list always matches the menu); the empty state says record
search is coming. Keyboard: arrows / Enter / Esc, Tab kept in the dialog,
focus returns to the button. **Next step, agreed: design record search
(vessels, certs, passages...) with Jack.** Note: layout.css hides the whole
app topbar below 1000px, so phones have no Search entry point yet.
Verified on a local harness (real styles.css + core.js, no auth).
**v557** — the topbar Search button was smoked glass and Jack found it
"too dark"; now white frosted glass (`--seav-glass-card` + blur +
`--seav-glass-edge`), hover `--seav-glass-active` + new
`--seav-glass-edge-strong`. The panel's search box is now white glass too.
**Also v557 — record search** (Jack: "build the search function").
New `js/seav-search.js` (patch-html-scripts inserts it after core.js on
every `data-topbar="app"` page — the rule matches `core.js?v=NNN`, a bare
`src="js/core.js"` check silently never matched). `SeavSearch.find(q)`
searches the crew member's OWN records already in `window.SeavState`
(vessels, sea time, certs, passages, tenders, refs, onboard, milestones,
specialist quals, hobbies, payslips) — no new queries; every page loads
the other pages' keys in the background (state.js queueDeferredPageLoads),
and the panel re-renders on `seav:data-updated`. Every query word must
match; ranked title-prefix > word-prefix > title > elsewhere; grouped,
5 per group. Labels use the pages' own helpers (getOnboardCategoryLabel,
getPayslipMonthLabel...). Empty query = Recent (last 5 opened, localStorage
`seav_search_recent`, re-resolved so deleted records drop) + a hint line —
NOT the page list (Jack agreed: it only repeated the sidebar). Pages still
match when typed, capped at 3, as a keyboard shortcut.
**Arrival:** a result opens `<page>?focus=<id>`; seav-search.js finds the
record by the id its edit button already carries (`data-edit-*-id`, plus
data-vessel/cert/ref/ps-id), opens enclosing `<details>`, clicks a nearest
`button[aria-expanded="false"]` for JS collapses (payslip tax years,
onboard groups) and re-finds after the re-render, scrolls, rings it
(`.seav-search-hit`, 2.6s) and strips ?focus. Verified: logic in node with
the real seav-data.js; focus on the LIVE signed-in pages for certificates,
vessels (closed group), navigation, payslips (collapsed year), tenders,
sea time, onboard, milestones; panel on a local harness. References had no
live rows to test.
**v559 — sidebar home band** (Jack: remove "My SEA-V", line the sidebar up
with the page headers, Dashboard + Profile "inside the darker section to
match the pages title section"). `.dash-title` removed from
renderAppSidebar (the aside carries aria-label "My SEA-V"); the first group
is `.dash-nav-group--home`. Desktop only (>=1001px; below that the sidebar
is a horizontal strip, unchanged): smoked-glass band bled to the rounded
top (`--seav-sidebar-radius`, now also used by .dash-sidebar), one divider,
the next group's divider dropped. Page title bands vary 113-180px
(measured), so `syncSidebarHomeBand()` in core.js sets the band's
min-height to the current page's *-shell-head height (ResizeObserver);
the band's natural height is exactly 113px (2 x 44px links, 3px margins,
6px padding) so the shortest head still matches. Verified overlaid on the
live signed-in pages at 1200px: band and title band share top AND divider
on dashboard (102-215), certificates (102-259) and profile (102-282).
**v560 — CV generator tidy-up** (Jack: "tidy it up, then we can work on
it as i have some good ideas"). (1) Editor inputs/textareas move from the
deliberately LIGHT surface to dark glass: `--seav-cv-field-*` now alias
`--seav-glass-*`; the TEMPLATE PICKER alone keeps the light look via new
`--seav-cv-picker-*` (old values). select.css's `.cvgen-editor select`
on-light chevron rule is removed and its "do not fix" note rewritten — the
light-editor decision of v526/v533 is superseded, with Jack's OK. (2) The
two loose status lines become `.cvgen-status` pills ("Loaded from SEA-V ·
profile, 7 vessels, 19 certs" / "Draft saved · 19:36"). (3) The Career
overview text "looked bigger" — measured: it is 14px like every field
(the 315px test string fills its 322px box exactly); a dense paragraph just
reads heavier. No change. The Hide settings toggle (v531) still works live.
Jack has CV generator ideas queued — ask before redesigning further.
**v561 — the CV generator is the ONE place that decides what goes on the
CV** (Jack's idea, 2026-10-02; his choices: save to the ACCOUNT, remove the
Certificates-page tickbox, new items SHOWN by default).
- **DB, LIVE:** new private table `cv_drafts` (user_id pk -> auth.users on
  delete cascade, `draft` jsonb object <= 200 KB, owner-only RLS, nothing
  granted to anon). `docs/schema-cv-drafts.sql`; smoke-tested as the real
  authenticated role (rolled back) + curl-as-anon 401/42501; advisors
  23/23; `testCvDraftsPrivate` in test-supabase.
- `SeavAPI.fetchCvDraft()/saveCvDraft()` (api.js). NB `runSupabaseWithRetry`
  RETURNS the retry's `{error}` instead of throwing — callers must check.
- cv-generator.js: local save (350ms) + account save (1.2s debounce);
  status pill "Saved to your account · hh:mm" / "Saved on this device only".
  **The account copy wins on load** (no timestamp compare — every load
  re-saves the device copy, so a stale device would always look newer),
  unless the crew member edited before it arrived. No account row yet =
  this device's draft is uploaded (that is the migration). Background
  `seav:data-updated` syncs do NOT count as an edit.
- Model: `draft.choices[group][id]` for certs / specialist / achievements /
  refs / hobbies; `isChosen()` default true (refs: verified only, and an
  unverified ref can never show). First run seeds `choices.certs` from the
  old `show_on_cv=false` (Jack's EFA/PST/FPFF), and certificates.js now
  KEEPS the stored show_on_cv on edit so that seed is never lost. New
  sections switches: showDob, showNationality, showAvailability, showPorts,
  showHobbies. Milestones = every ticked one (was "first 4"); duplicates
  by title show once. **Hobbies & Interests is new on the CV** (preview +
  Word). "Refresh from SEA-V" rebuilds TEXT only and keeps sections/choices.
- UI: 8 collapsible `.cvgen-group`s (Personal info, Yacht experience,
  Certificates, Specialist quals, Milestones & awards, References, Hobbies
  & interests, SEA-V extras) with "x of y" counts, a section switch,
  Select all / none, a tick per item.
- Certificates page: tickbox, "Not on CV" flag and `.cert-cv-flag` removed.
- Verified: engine in node with the real seav-data + CV model/render (seed,
  per-item, refs, hobbies, switches, reset, new-item default); panel on a
  harness of the real page (counts, ticks, select none, section off,
  account save batching, account copy beats device copy). **Not yet seen
  with Jack's live data** until this lands on the live site.
**v562 — one Navigation line** (Jack: the CV "shows navigation three
times"; "it should be the countries from the navigation page"). The
Milestones box used to append "Navigation: <port>, <country>" for the
first four passages. Now `getNavigationCountries` collects both ends of
every passage (`fromCountry` + `country`), once each (lower-cased key,
first spelling kept), A–Z, with a passage count; a new choices group
`countries` + section switch `showNavigation` (replaces v561's
`showPorts`) and a new **Navigation** settings group. The CV gets ONE
"Navigation" sidebar box: the chosen countries comma-joined (preview +
Word). Milestones lists milestones only. Countries default to shown.
Verified in node with the real model/render (merging "Italy"/"italy ",
same-country passage counted once, untick, switch off, one box, no
"Navigation:" lines).
**v563 — public profile certificates grouped** (Jack: "too much to read").
The catalogue's 19 categories split ~20 certs into ~10 tiny groups, so
`renderCertificates` (public-profile-sections.js) folds them into FIVE:
Certificates of Competency / STCW safety & medical / Navigation & radio /
Security / Yachting & other (`PP_CERT_GROUP_BY_CATEGORY` maps each catalogue
label via `SeavData.findCertificateCatalogItem`; custom certs placed by name
keywords). Native <details> per group: title, count, a status pill from the
SAME getCertExpiryInfo the rows use ("All valid" / "N expiring soon" / "N
expired"); the first non-empty group (normally CoC) opens. Group = depth 2,
rows inside depth 3. The old flat list + "Show more" are gone for certs.
Checked locally with live anon data at 1280 and 390 (Jack: 21 public certs
-> 3 / 6 / 4 / 3 / 5, no sideways scroll).
**v564** — Jack: "efficient deckhand is a module for oow 3000". EDH is a
step towards OOW, not a CoC, so the CoC group is licences only (catalogue
"Certificates of Competency — Deck/Engineering") and a new group **Ratings
& CoC modules** follows it: catalogue "Ratings", "Professional examination
modules (MCA yacht)" and "Engineering qualifications" (AEC, MEOL), plus
custom certs matching module/EDH/rating/AEC/exam wording. Six groups now;
Jack's: CoC 2, Ratings & modules 2, STCW 6, Nav 3, Security 3, Other 5.
Also v564 (Jack: "helm o is an oow module"): `PP_CERT_GROUP_BY_CODE` moves
HELM-O and HELM-M (catalogue: Navigation & communications) to the modules
group — single-cert overrides beat the category map. Custom-name fallback
tests module wording BEFORE nav wording ("Navigation and Radar module").
Open question for Jack: ECDIS and GMDSS GOC are also OOW (Yacht)
requirements but stay in Navigation & radio unless he says otherwise.
**Also v549 — onboard experience visible again (DB, LIVE).** The v543
anon rule "every status except Draft" hid every entry written since
2026-08-09: sign-off was dropped then, the form has no status control, and
`mapOnboardExperienceToSupabase` saves `status || "Draft"` — so Draft is
simply the default, not a choice. Jack's 6 Senses entries were all hidden.
New `docs/schema-public-read-onboard-all-statuses.sql` drops the status
condition (owner must still be public_enabled); applied, smoke-tested,
advisors 23/23. **Lesson: before recommending a rule on a status value,
check the form can actually set it.**

### Shipped 2026-10-03 (v565) — sidebar replaced by topbar menus
Jack: sidebar "drop down from the topbar", one column, "just the three
bars"; Public profile / CV generator / Profile settings / Log out on the
photo at top right. Picked from rendered options.
- `renderAppSidebar` + `syncSidebarHomeBand` deleted; `#sidebarMount` is
  set `hidden`, `.dash` is one column (topbar.css). The v554 sidebar glass
  and v558 home band CSS are removed from typography.css.
- Left: round three-bar button `#topbarMenuBtn` (bars <-> X) opens
  `#topbarMenuPanel` = `renderAppNav()` (same groups/links/ids as the old
  sidebar, page-colour icons in tinted badges) + a footer with Contact /
  About / Report / Privacy / Terms. Right: the photo is now a BUTTON
  (`#topbarProfileLink`) opening `#topbarAccountPanel` (`renderAccountMenu`):
  name + "rank · current yacht" header, `#sidebarPublicProfileLink`,
  CV generator, Profile settings, `#btnLogout` — ids kept so
  wireSidebarPublicProfile / wireLogout work unchanged.
- **Every section open** (folding was tried; Jack preferred the full
  column). Then (Jack): section names back to GREY (`--seav-meta-muted-color`
  — the old sidebar's 0.38 white failed contrast), rows 36px ("looks
  squashed"), and the menu is `width: max-content` so it ends just past
  "Specialist Qualifications" (243px). "(Coming Soon)" is its own small
  line so it never sets the width; the footer is `width: 0; min-width:
  100%` so it wraps instead of stretching the menu (it pushed phones
  sideways). Footer drops Contact / About / Report above 1000px (they are
  in the topbar). ~710px tall; scrolls inside on shorter windows.
- `wireTopbarMenus()`: one open at a time, outside click / Esc / link
  click close, Esc returns focus, keyboard open focuses the first link.
- **The app topbar now shows on phones** (layout.css hid it <=1000px):
  quick links hidden, Search icon-only. This is also the phone's Search.
- Gotchas fixed on the way: `.app-topbar .nav-left a` now `> a` (it
  stripped the menu's page colours); layout.css `.nav-right a[href]:not(...)`
  pill rule gained `:not(.topbar-account-item)` (its :not() list outranks
  any plain class); layout.css's <=980px `.dash-nav` sideways strip is
  overridden inside the menu.
- Dashboard gained a 5th quick action, "Build your CV" (the CV generator
  is no longer in the main menu); on phones the odd one spans the row.
- Verified on a local harness (real core.js + styles, stubbed SeavState) at
  1100x820 and 390x844: both menus, Esc, outside click, focus, header,
  public-profile href, no sideways scroll. Not yet seen signed in on the
  live pages. Dead sidebar rules remain in layout.css (`.dash-sidebar*`).

### v568 — watchkeeping no longer double-counted
Simon Lindström's admin report (2026-08-29, still "new"): "Total logged
days" added watchkeeping ON TOP of sea days, though watchkeeping days are
sea days spent on watch. `getSeatimeTotals().total`, `totalQualifyingDays`
(seav-data.js) and the per-vessel totals in public-profile-utils.js now sum
sea + standby + yard only; watchkeeping stays its own KPI. MSN 1858 OOW /
Master maths never used these totals (corrected 2026-08-16) and is
unchanged. Jack's total 1,313 -> 1,197; daniel-whitfield (demo) was out by
1,860. Data oddity left for Jack: Senses 2025-12-12 -> 2026-02-13 has 29
watchkeeping days against 18 sea days. Admin reports are in `bug_reports`
(join profile.user_id for the sender).

### v571 — privacy policy, terms, referee notice (compliance pass)
Jack asked whether SEA-V is exposed to a viral "you'll be sued" list.
Findings: no cookies at all (no `document.cookie`; Supabase auth, the
records cache [sessionStorage], signed URLs, CV draft and small UI prefs
are browser storage, all functional); no trackers/ads/AI; only email is
the transactional referee verification; Sentry error monitoring on 25
pages (EU/de, `userInfo: false`, no HTTP bodies) was NOT in the policy;
site is on Vercel (+ Speed Insights, cookieless). The privacy policy
(29 July) was also WRONG about the public profile: it said tenders and
draft records are never public (both are — v549 onboard all statuses) and
omitted certificates / self-declared achievements.
- privacy.html rewritten in place (same layout): accurate public / never-
  public lists, new "References and referees" section, named providers
  (Supabase London, Vercel, Resend, Sentry EU, CDNs, CARTO/OSM), 72-hour
  ICO breach line, self-service deletion, ICO complaint link, a precise
  "no cookies" storage list, data location. 13 sections.
- terms.html: "Reporting content" notice-and-takedown paragraph; sea-time /
  milestone figures are guidance only, the MCA decides.
- verify-reference.html: footnote telling referees what is saved and what
  may be public (email + CoC never), linking privacy.html#referees. The
  email itself was NOT changed (no edge-function redeploy).
- **Jack to do (not code):** ICO data protection fee; where hero.jpg /
  ocean.jpg / og-share-card.jpg came from; check Sentry's Loader Script
  settings that Session Replay is OFF (the loader's config lives in the
  Sentry dashboard, not the repo).
- **TRADE MARK RISK (found 2026-10-04, Jack's UK IPO search).**
  UK00003451199 word mark "SEAV", owner SEAVIO LIMITED (London), filed
  2019-12-12, registered 2020-03-06, renews 2029. Classes 9/35/36/38/41/42/45,
  incl. "Computer software for tracking and recording professional skills
  and experience", career networking, recruitment, online content hosting,
  social networking — near-identical to SEA-V. Possible angle: 5-year
  non-use (passed 2025-03-06) if SEAVIO is not trading under it. Advised
  Jack: check Companies House + any live SEAV product, then a trade mark
  attorney / British Library IP clinic BEFORE further brand spend; do not
  contact SEAVIO first; EUIPO search too. Not legal advice. Other hits:
  UK00901421452 "seav" logo (SEAV S.R.L., Italy, class 9 hardware — low);
  UK00911501145 dead.
  Checked 2026-10-04: SEAVIO LIMITED (Companies House 12099916) is ACTIVE,
  SIC 62012 software development, files micro accounts (latest to
  2025-07-31, not dormant). seav.io is a parked GoDaddy domain; seav.com is
  the Italian electronics firm. No live SEAV career product found. Jack's
  "SEA-V = sea verification" reading helps aurally/conceptually, not
  visually; services overlap closely. Still: get professional advice.
  Jack, 2026-10-04: SEAV's only trace he found is a 2021 Facebook page
  saying it TRACKS SEA TIME USING AIS — same niche, so confusion risk is
  higher and "sea verification" weaker. But if use stopped in 2021, a
  5-year non-use revocation may be available around now, or the mark may
  be buyable (approach via attorney, not directly). Advised: screenshot
  the Facebook page with dates as evidence, then attorney / IP clinic.
  **Bigger, same day: "Sea-V Pages" (seavpages.com) is LIVE** — same
  spelling incl. hyphen, "the online CV creation tool for superyacht
  crew", CV-as-a-webpage per member + a recruiter service, footer
  "© Sea-V Pages 2026", domain registered 2022-09-01 (sea-v.com shows
  2025-09-09). Operator not named; registrant redacted; link to SEAVIO
  unknown. That is a passing-off risk (earlier goodwill, same customers,
  same product) independent of the registered mark. Jack believes owning
  sea-v.com gives him grounds — told him plainly it does not (a domain
  confers no trade mark/goodwill rights). Advised: priority attorney /
  IP clinic with both findings, keep dated evidence, do not contact
  either party, start a shortlist of alternative names in parallel
  (sea-v.com can redirect). Not legal advice.
  Jack, 2026-10-04: SEA-V is NOT a business and will ALWAYS be free (no
  revenue, ads or paid features planned). Told him: shrinks money claims
  and motive, raises a "course of trade" question for the attorney, but
  free public services usually still count, passing off needs no money,
  and the stop-using-the-name remedy is unchanged. Attorney brief:
  https://claude.ai/artifact/BVKC7XWiXuMEHTJA2YrdSa (private, Jack's).
  **Any new tracker, analytics or marketing email changes the cookie /
  consent answer — update privacy.html section 10 first.**

### Also v571 — sea-time maths checked against MSN 1858 Amendment 1
A code audit (subagent) + live-data check, then the rules read from the MCA
PDF itself (§3.1–3.6, §4.2 definitions, §4.3, §9). Key definitions:
**onboard yacht service = "the time spent signed on a yacht, irrespective
of the vessel activity"** (so signed-on DATES, not the day buckets — Jack
confirmed; a buckets-based 36-month version was tried and reverted);
seagoing = 4h+ working duty in 24h; standby max 14 consecutive days and
total standby never above actual sea; yard max 90 (inside the 115, NOT on
the 36 months); watchkeeping = actual sea service in full charge of a
watch, 4h cumulative = 1 day; month = calendar month or 30 days; §9 = 6
months of the qualifying seagoing service within 5 years of applying.
Changes (seav-data.js unless noted):
- `signedOnDays()` — inclusive (join AND leave day). Used for 36 months
  and every Master onboard figure (apportionment keeps daysBetweenDates).
- `servedAsDeckOfficer()` — Master <500/<3000GT count only deck officer
  roles (capacityServed, else vessel role); trainee/cadet/engineer/bosun/
  interior excluded. Jack's "Trainee 2nd Officer" entries do not count.
- Master <3000GT now also requires **24 months as deck officer on 15m+**
  (§3.6(a)) — was never checked. New progress row + label.
- Master Unlimited actual sea days pro-rated to after the cert date.
- `getEntryVesselGt` falls back to the entry's own GT.
- OOW Sea Time Complete: 4 progress rows incl. "Seagoing days in the last
  5 years"; badge text names §9. Master badge texts corrected (the <3000GT
  one had 12m/500GT and 24m/24m+ swapped).
- "qualifying days" -> "logged days" (seatime groups, dashboard tile,
  vessels). Sea Time form blocks watchkeeping > sea and sea+standby+yard >
  signed-on days.
Verified in node: rule cases pass; old vs new on jack / daniel / simon —
no badge flips (36mo +~1 day/contract; daniel M500 -51 bosun days; Jack
M3000 deck-officer 17.6/24 months).
- **Position dropdowns** (Jack: avoid misspellings). `SEAFARER_POSITIONS`
  (5 groups, 42 roles, each with `deckOfficer` / `master` flags) drives the
  Sea Time "Capacity served" and vessel "Role on vessel" selects via
  `getPositionOptionsHtml` — old free text kept as "(saved earlier)",
  "captain" normalises to "Captain". `servedAsDeckOfficer` / new
  `servedAsMasterRole` read the flags first, regex as fallback.
  `MASTER_CAPACITY_MATCH` now also matches "captain" — Captain entries
  never counted for Master Unlimited before. Picking a vessel on Sea Time
  pre-fills the position from the vessel's role.
- **Yachtmaster (RYA, checked on rya.org.uk 2026-10-04).** DB, LIVE:
  `navigation_areas.passage_role` ('Skipper'|'Watch leader'|'Crew'|null)
  + `ocean_offshore` bool (`docs/schema-navigation-passage-role-ocean.sql`,
  applied + smoke-tested, anon reads them via the table grant, advisors
  23/23, drift list updated). Navigation form: "My role on this passage" +
  "200+ NM more than 50 NM from land" tick; list shows both.
  Jack's calls: **strict RYA "yachts up to 500GT"** for miles AND sea days
  (incl. the existing Sea Miles badge), and **passages with no vessel
  linked count**. Earned badges stay (PERMANENT_ONCE_EARNED_TRIGGERS), so
  daniel / mia keep Sea Miles though their <=500GT miles are 0.
  New: `computeYachtmasterOffshoreChecklist` (10 rows: 50 sea days/10y on
  <=500GT, 25 on <24m, 2,500 NM, 1,250 tidal, 5 passages >60NM, 2
  overnight [arrival date > departure], 2 as skipper, 5 skipper days on
  <24m, SRC/GMDSS, first aid) and `computeYachtmasterOceanPassage` (YMO /
  IYT YMO / OOW held + one passage: 600NM, ocean tick, 4+ nights, skipper
  or watch leader, 10y). Badges `yachtmaster_offshore_ready` (gold) and
  `yachtmaster_ocean_passage` (platinum), art from generate-badges.mjs
  (the generator rewrites EVERY svg with new random gradient ids — revert
  the untouched ones with `git checkout -- img/badges`). "RYA Yachtmaster
  Ocean" sits before Chief Mate in DECK_CERT_GROUP_ORDER. Not tracked:
  tidal sea DAYS, celestial sights, passage times.
  Verified: node rule tests (positions 15/15, Yachtmaster 14/14); Sea Time
  harness — select, vessel pre-fill, legacy value, both form blocks. The
  Navigation form fields were not seen rendered (page needs the map).

### v575–v576 — West Palm Beach port; empty dates open on this year
v575: West Palm Beach added to the USA ports (26.713, -80.047, Lake Worth
Lagoon by the downtown marina). v576 (Jack: editing a passage with no
date "starts back at year and goes from 1950"): new `Seav.fillDateTriplet`
(core.js) = the saved date, or the current-year anchor when there is none.
17 edit forms switched from `setDateTriplet(x, value || "")` (which BLANKS
the year, so the list opens at 1950). Deliberately NOT switched:
certificate expiry (blank = "does not expire", its tickbox relies on
setDateTriplet blanking) and profile date of birth. A year-only triplet
still reads back as "" — no date is invented by the anchor.
Also v576 (Jack: "the land based page doesnt match the other pages"):
its shell was `class="sq-shell-card le-shell"`, and typography.css finds
every page shell with `[class$="-shell-card"]` — an ENDS-WITH match — so
the extra class after it silently dropped the glass card, shadow and title
band. Now `le-shell sq-shell-card`; computed styles measured identical to
Specialist Qualifications (shell, title band, KPI, cards, strip).
**Rule: a page's *-shell-card class must be the LAST class on the element.**

### v577 — public profile: visitors only see sections with content
Jack (2026-10-06): should categories hide when no vessel is added? Agreed:
- **Visitors**: every empty section is `hidden` (vessels, navigation,
  milestones, specialist, certificates, interests; land already was), so
  the section links list only what shows.
- **Owner**: empty sections still render with their "Add ..." button and
  an "Only you can see this" tag (`buildEmptyState`).
- **Bug fixed**: with NO vessels, renderVessels returned before building
  the "Other" card, so unlinked tenders / onboard / refs / achievements
  never showed. They now render as an open "Yacht experience — Not linked
  to a vessel yet" card (`buildUnattachedCard(..., options)`).
- A profile with nothing at all shows visitors one line in `#ppEmptyProfile`:
  "<first name> is just getting started on SEA-V...".
Verified on the local page with live anon data by calling the real render
functions with empty / tender-only data as visitor and owner.

### v578 — modal revamp
Jack approved the mockup. Report an issue stays — it feeds the admin page.
All in the shared layer:
- `css/components/modals.css` REVAMP block: glass card (`--seav-menu-bg`),
  26px radius; header band pinned (sticky) with the accent as a 3px inset
  line; blue normal-case field labels (also on the profile + navigation
  forms, which reuse `.modal-form`); "More details" rows restyled; phones
  <=600px get a bottom sheet. Accent per card = `--modal-accent`, default
  on bare `.modal-card` so the `--gold`/`--coral`/... variants override it
  (a default on the higher-specificity :not() rule made every card blue).
  New `modal-card--land` (land page had no accent). `.email-confirmed-card`
  (index.html) is excluded and unchanged.
- `enhanceModalCard` (core.js, run in initModals + a body MutationObserver
  for the dashboard's lifted modals): section icon in the head
  (`MODAL_ICONS` by modal id), role=dialog/aria-modal/aria-labelledby, and
  a pinned `.modal-foot` = Cancel + the form's own submit / actions row
  MOVED into it (ids and submit handling untouched; Cancel clicks the
  card's X). **Sticky gotcha:** offsets are measured inside the card's
  padding, so the bar needs `bottom: -20px` (-16px on phones) to sit flush.
- Contact / About / Report heads got a subtitle; About is three points +
  Privacy/Terms; Contact links to Report an issue.
Verified on the vessels harness: head and Save bar stay put while the form
scrolls, Cancel closes, submit still belongs to the form, phone sheet at
375px with no sideways scroll, an injected gold modal gets icon + gold
accent + bar. Not yet seen signed in on the live pages.

### v579 — GDPR pass, first batch (2026-10-08)
Jack asked for a UK/EU GDPR check of the site, then "lets start working
through it". The 17-item list (in the chat of 2026-10-08) in short: done
below = 1 storage hole, 6 referee notice, 11 age check, 12 email rate
limit, plus the complaints paragraph (2) and search-engine line (10).
Later the same day: 3 (name), 5 (medical), 7 (export), 9 (retention) done
too — see below. Jack: EU users YES (EU GDPR applies).
**Still open:** postal address for privacy.html (Jack has only a home
address — get a PO box / virtual office BEFORE the ICO fee registration,
which publishes it) (3); ICO fee (4); processor DPAs — Supabase must be
requested, Sentry accepted + Session Replay off (8); record of processing +
breach plan docs (13/14 — DRAFTED, see below); **EU representative under
art. 27** (15 — paid service, Jack to appoint, then name it in
privacy.html); DPIA (16 — drafted, needs Jack's sign-off); leaked-password check (17); inactive-account
deletion automation (needs a warning email; nothing can fall due before
May 2029); API still returns ENG1 dates to anon (page hides them — a DB
view would be the full fix).
- **Storage hole closed, LIVE** (`docs/schema-storage-folder-only-reads.sql`).
  12 `*_owner_select` policies were "own folder OR any path my row points
  at" — plant another member's path in your row and read their payslip.
  5 `*_public_read` policies trusted any PUBLIC profile's row pointing at a
  path. Now folder-only; public reads also require the file to sit in the
  referencing owner's folder (profile_photos already did). Checked first:
  all 159 stored paths sit in their owner's folder, none planted. Smoke
  test as the real roles: plant saved but file unreadable, own files
  visible, anon 16/16 vessel + 20/20 tender photos, 0 private files;
  advisors 23/23; `testPublicStorageReads` added (signs a real public
  vessel photo as anon). Thread 9's path-planting item is struck.
- **Referee email rate limit, LIVE** (`docs/schema-reference-email-rate-limit.sql`):
  `request_reference_verification` refuses past 10/member, 3/reference,
  5/recipient address per rolling 24h. Real use so far: 1 request ever.
  Tested in rolled-back SQL (RPC only — no email from SQL); probe added to
  testOwnerWriteGuards. Thread 9's rate-limit item is struck.
- **Referee notice:** the verification email (HTML + text) now says the
  crew member gave SEA-V the referee's name and email, used only for this
  request, linking privacy.html#referees. Edge function **deployed as v6**
  (was v5); deployed code checked against the repo; OPTIONS 200, unsigned
  POST 401. A real send has NOT been tried — Jack can send one to himself.
- **Age:** sign-up tick now "I am 16 or over, I agree to the Terms of Use,
  and I have read the Privacy Policy" (you don't "agree" to a privacy
  notice); terms.html eligibility says 16+.
- **privacy.html:** complaints paragraph (`#complaints`, DUAA s.164A in
  force 19 June 2026: acknowledge within 30 days), "we reply within one
  month", public profiles may appear in search engines. Dated 8 Oct 2026.
- **Controller named (3):** privacy.html "Who we are" = Jack Sorrell as
  data controller; terms.html section 01 names him as the other party;
  terms' deletion line now points at self-service Delete my account.
- **Medical certificates (5)**, Jack: "eng1 can show but no details".
  `SeavData.isMedicalFitnessCert` (ENG1, STCW ML5, "medical certificate"
  wording — NOT Medical First Aid / Medical Care; 10/10 cases). Public
  profile: `buildCertRow(cert, { hideDates })` = name + "Medical
  certificate · details kept private" + neutral "Held"; excluded from the
  group status pill and the expiry sort. Seen on Jack's live public data.
  **The REST API still returns those dates to anon** (column grants are
  per column, not per row). Upload: `#ct_medical_consent_wrap` tick shown
  only while a NEW file is chosen for a medical cert; save refused without
  it; the stored attachment gets `healthConsentAt` (api-core
  sanitizeFileForStorage whitelists it). Harness-tested: hidden before a
  file, blocked without tick, saved with stamp after; PST / Medical First
  Aid never show it.
- **Download my data (7):** `SeavAuth.exportMyData(onProgress)` in auth.js
  (`USER_EXPORT_TABLES`, 16 tables, own rows via RLS + every file in the
  member's folder of every bucket, JSZip lazy-loaded) -> ZIP with
  sea-v-data.json, files/<bucket>/..., README.txt (counts + anything that
  failed). Button `#btnExportData` on Profile settings above Delete.
  Files go in as ArrayBuffer (JSZip cannot read Blobs outside a browser).
  New `bug_reports_owner_select` so members can read (only) their own
  reports (`docs/schema-bug-reports-owner-read.sql`, applied + tested).
  Verified: node test of the real function, fake client (8/8); all 16
  tables `select *` as the real authenticated role, no column errors.
  NOT tried with a real signed-in session — Jack should click it once.
- **Retention (9)**, Jack: "do what you suggest". pg_cron job
  `seav-retention-cleanup` 03:15 UTC daily -> `run_retention_cleanup()`
  (EXECUTE revoked from anon/authenticated; REST 42501): referee links 90
  days after expiry, declined references 1 year after (only rows with no
  file), bug reports after 2 years. Inactive accounts: in the policy, not
  automated (see open list). `docs/schema-retention-cleanup.sql`; smoke
  test removed each old row, kept each recent one. Nothing was due.
- privacy.html also: retention list, Download my data, medical paragraph +
  explicit-consent basis, EU users may complain to their own authority.
- **Compliance documents** (`docs/compliance/`, never deployed —
  .vercelignore drops docs/ and *.md): `record-of-processing.md` (art. 30),
  `breach-and-requests-procedure.md` (72-hour plan + breach log, rights
  requests, DUAA complaints, lost-2FA-device procedure; the 2026-10-08
  storage hole is logged there as a vulnerability, not a breach — no
  cross-folder path existed), `dpia.md` (screening + 9 risks; awaiting
  Jack's signature). Keep the record current when data, providers or
  retention change.
- **Two-step login (TOTP 2FA), Jack's ask.** DB, LIVE
  (`docs/schema-mfa-enforcement.sql`): `private.mfa_satisfied()` (definer,
  in non-API schema `private` -> no advisor finding) = aal2, or no
  VERIFIED factor; RESTRICTIVE `mfa_required` policy (to authenticated,
  using + with check) on all 17 member tables and storage.objects;
  `delete_own_account` and `request_reference_verification` check it too.
  Smoke test (stand-in factor, rolled back): no 2FA 22 certs; 2FA+aal1 0
  certs / 0 files / delete + insert refused; 2FA+aal2 22 certs / 26 files.
  Advisors 23/23. Front end: auth.js `needsSecondFactor`,
  `verifyLoginCode`, `startTotpSetup` / `confirmTotpSetup` /
  `cancelTotpSetup` / `turnOffTotp`; `enforceRouteAccess` sends an aal1
  session that owes a code back to index.html (`mfaPending` keeps it
  there); index.html `#mfaForm` code step ("Use a different account",
  "Lost your phone?" mailto); Profile settings `#mfaZone` (QR on white,
  manual key, confirm/cancel, turn off; its code input stops input events
  so it never marks the profile form dirty). Harness-tested both screens
  with stubbed SeavAuth (wrong/right code, spaces stripped, every state).
  **Not tried against real Supabase MFA** — Jack must check TOTP is
  enabled (Supabase -> Authentication -> Multi-Factor) and do one real
  enrol + sign-in. No backup codes: lost device = admin removes the factor
  after an identity check (procedure in the breach doc).

### v580 — Schengen Days, cert expiry reminders, sea service testimonials
Jack picked the top three "next level" ideas, 2026-10-08:
  - **Schengen Days** (`schengen.html` / `js/schengen.js` /
    `css/pages/schengen.css`, menu under Career, lime `--page-schengen`).
    Rules in seav-data.js `computeSchengenDays` / `checkSchengenTrip`
    (27/27 node cases): from passages — in a country from arrival to the
    next departure, sea days count only Schengen->Schengen, entry and exit
    days both count; the member's own stays override day by day
    (`profile.schengen_stays`, private, saved by
    `SeavAPI.saveSchengenStays`, never written by the profile form);
    overstay warning only inside the current 180 days; blocks with 30+
    days "assumed in port" are flagged (Jack's 2023 Greece->Italy winter
    showed as a 409-day block). EU/EEA/CH passports exempt (a Schengen
    VISA is not). Monaco / San Marino / Vatican counted. Harness-tested
    with Jack's real passages.
  - **Certificate expiry reminders** — `docs/schema-cert-expiry-reminders.sql`,
    edge function `cert-reminders` (verify_jwt false; Vault token
    `seav_cron_token` checked by service-role-only `verify_cron_token`),
    digest at 90 and 30 days, logged in `cert_reminder_log`, demo
    addresses excluded, opt-out `profile.expiry_reminders` (Profile
    settings `#reminders`). **pg_cron job `seav-cert-reminders` was
    INACTIVE until 2026-12-04, when Jack switched it ON** (daily 06:00 UTC; dry run that day: 0 due). To switch off: active := false in
    `select cron.alter_job((select jobid from cron.job where jobname='seav-cert-reminders'), active := true);`
    Dry run (`{"dryRun":true}` via pg_net) works; no real email sent yet.
  - **Sea service testimonials** — `docs/schema-sea-service-testimonials.sql`,
    edge function `sea-testimonial` (request / preview / complete, all
    via service-role-only RPCs; member JWT + two-step login checked in the
    function), `verify-testimonial.html` for the captain, `js/seav-testimonial.js`
    on the Sea Time page (Get captain's signature / Send again / Print
    testimonial; status pill). `seatimes.testimonial` + `testimonial_status`
    are private and guarded by trigger (members cannot write them; editing
    a confirmed entry -> "Changed"). MIN 543: the PYA/Nautilus still
    verify for an NoE — every page and the printout say so. Tested live
    end to end on the demo account (then reverted); no real captain email
    sent yet.
  - Also fixed on the way: `land-experience.html` was missing from
    auth.js PROTECTED_PAGES (sign-in from it landed on the dashboard).
- Gotcha: test-site's HTTP checks all 404'd against an old
  `http.server` whose folder had gone — start a fresh server from the repo.

### v581 — Bridge theme on every signed-in page
Jack (2026-10-09): the dashboard "looks too AI"; three looks rendered on a
harness of the real dashboard with his public data (A Bridge — navy,
brass, square; B Logbook — light paper; C Console — graphite). He picked
**Bridge**. New `css/core/theme-bridge.css`, imported LAST in styles.css,
scoped to `body.app-page` (public profile, landing and sign-in pages
unchanged). Mostly a token swap: the v552/v553 glass levels read
`--seav-glass-*`, so those become flat navy surfaces
(#0f2236 / #12283e / #152e47 / #18334f, rule #1f3a56); `--seav-topbar-*`
become a solid bar + one 2px brass (#b8954a) rule; menu / modal / select /
pill / photo radius tokens shrink to 3-6px. Rules on top: (ocean first hidden, later restored — see below)
(`body.app-page::before/::after` hidden), no backdrop blur anywhere, page
shells lose card, border and accent border (title band = one rule), box
lists squared to 4px with no shadow, buttons and status pills squared, page
quote footers and the dashboard green tick hidden; dashboard tiles show the
page colour as a 3px left edge, monochrome icons, small-caps labels, brass
progress bars. Field labels keep #5bbcff. **To revert: delete the one
@import line in styles.css.** Seen on harnesses: dashboard (Jack's data),
Sea Time page and its form.

### v582 — square every corner; Schengen Days removed
Jack, same day as v581: **every rounded corner**
— `scripts/generate-bridge-corners.mjs` reads the app-page stylesheets and
writes all 296 rounded selectors into the GENERATED block of
theme-bridge.css (circles, avatars, toggles, badge-unlock and loaders left
round). **Re-run it after changing any page stylesheet.** Measured 0
rounded elements on dashboard, navigation, certificates, hobbies, land
and in every modal there. Menu icons lost their tinted badge for good
(topbar.css, not the theme); modal head + About point icons likewise (in
the theme). Modal info-box labels are blue in every modal (modals.css;
the old per-accent variants broke the label rule). Search (button + panel) was
still see-through — it used `--seav-glass-card`, which Bridge makes
transparent — so the theme gives it solid surfaces (`--seav-menu-bg` panel,
`--bridge-surface` button/field), a brass outline on the selected result,
and bare result icons. **Anything else styled with `--seav-glass-card`
will look see-through under Bridge — give it a solid surface.**
**Schengen Days REMOVED** (Jack: "its too much") — page, js, css, menu,
search, engine in seav-data.js, privacy line, page lists. Data:
0 of 15 profiles had stays. **`profile.schengen_stays` still exists** (empty,
private): v581 still selected it, so the column was left in place. After
v582 is live, drop it with a new migration and remove the schengen probe
from test-supabase.mjs.

### v583 — Bridge on public info pages; ocean photo back
Jack: "check the public pages also". The theme's
scope widened from `body.app-page` to
`:is(body.app-page, body.landing-page, body.legal-page, body.index-page)` —
About, Privacy, Terms, Contact, sign-in / sign-up, reset, confirm, referee
and captain pages. Ocean/overlay hidden; main panels (`.info-panel`,
`.legal-article`, the auth cards, `.verify-reference-panel`) solid
`--bridge-surface`; inner boxes + form fields `--bridge-surface-2`;
`.legal-callout` = brass left edge; `.legal-topbar-inner` = bar + brass
rule. The corner generator covers those sheets too (320 selectors).
Measured on all 10 pages: no translucent box, no blur, no rounded corner.
**The public profile is deliberately NOT in scope** (its frosted look was
Jack's 2026-09-30 pick) — ask before changing it. Noticed, not changed:
privacy.html's top callout tells visitors to "have it reviewed by a
qualified lawyer" — a drafting note left visible. **Ocean photo restored behind every themed
page** (Jack: "put the ocean photo back, leave the new style ... just
behind") — the rules hiding `body::before/::after` (app pages) and
`.ocean/.overlay` (public pages) are removed; panels stay solid, so the
photo shows only around and between them.

### v584 — topbar matches the menu; title rows are a solid band
Topbar lifted to the dropdown menu's navy (Jack:
"too dark, make it like the sidebar color"): `--bridge-bar` #07111d ->
#0d1e31, and `--seav-menu-bg` now reads `var(--bridge-bar)` so the two
stay identical (also the public pages' `.legal-topbar-inner`). Page title rows
(`*-shell-head`) are a solid `--bridge-bar` band with a hairline border and
4px corners (Jack: "i dont like that its floating") — was transparent with
only a bottom rule. Then slimmed ("a little smaller so thinner"): padding
`--bridge-head-pad-y/-x` 14px / 20px (was 28px), gaps 10/16px, icon
`--bridge-head-icon` 44px (was 72px). Sea Time measured 107px tall at
1280 (stacked: 277 -> 201px at ~700px). Then the square around the title icon went
too ("less is more"): no border/background, `--bridge-head-icon` 28px box,
26px svg in the page colour.

### v585 — held certificates complete milestones; testimonial redesign
- **Milestones** (Jack: "if you upload a cert that is in milestone it should
  automatically complete that section"). `SeavData.certCompletingGroup`
  + `CERT_GROUP_COMPLETED_BY` (seav-data.js): holding a CoC completes its
  Deck Progression group and the prerequisite groups — OOW also completes
  YM Offshore; Chief Mate <3000 also OOW + YM Ocean; higher Master tickets
  cover the smaller-vessel Master groups. Expired certs count; matched by
  catalogue CODE only (custom names do not). Used in
  achievements-engine `isTriggerMet` (awards it), `computeMilestoneProgress`
  (100%, "Certificate held — …") and `getInProgressCertGroups` (drops it
  from "in progress"). The engine never revokes a cert-group milestone on a
  page where certs are not loaded. Node 12/12; on Jack's data the dashboard
  went from YMO 100% / YM Ocean 100% / Master500 94% to Master500 94% /
  Master3000 47%.
- **Testimonial printout redesigned** (Jack: "the logo, better layout ...
  professional but new age"), `printTestimonial` in js/seav-testimonial.js:
  full-bleed A4, navy header with the real logo (`location.origin/img/logo.png`
  — the print window is about:blank, relative paths do not resolve), brass
  rule, "Confirmed by Master" chip + reference `SV-<last 6 of id>-<yyyymmdd>`;
  hero (capacity, vessel, dates, flag, GT, days signed on inclusive); four
  big figures (brass top edge + "Master's figure · logged N" when the
  captain corrected one); Seafarer | Vessel definition lists; declaration
  with script signature, signature line, master details, comment, and an
  SVG brass seal; footer with the MIN 543 note. print-color-adjust exact.
  Rendered on a harness with the demo confirmation.

### v586 — held CoCs complete Milestones rows; miles + owner/guest days; slim testimonial bar
- Jack: "the chief mate and the oow didnt automatically complete even though
  i have the cert uploaded". The BADGES were already awarded (v585); the
  Milestones page rows still read "Sea time met · N certificates
  outstanding" because `certRowReadiness` checks the prerequisite courses.
  `heldCertFor()` in achievements.js (wraps `SeavData.certCompletingGroup`):
  a held CoC (or higher) makes the row ready, hides the prerequisites list,
  shows "Certificate held · <name>" and the unlocked badge art.
- **DB, LIVE:** `seatimes.nautical_miles` (0..200000) and
  `seatimes.owner_guest_days` (0..5000), both nullable (blank = not
  recorded), private (anon column grants not extended).
  `docs/schema-seatimes-miles-owner-guest.sql`; testimonial preview /
  complete carry `miles` + `owner_guest`, the guard marks a Confirmed entry
  Changed when either is edited. Sea Time form: two new fields (owner/guest
  days can't exceed days signed on); table shows them under the total.
  Captain's page (verify-testimonial) can correct both. NOT MCA figures —
  the printout shows them in a separate row saying so, and only when set.
- Testimonial printout header: one slim navy bar (no brass rule, no chip),
  logo 7.5mm like the CV generator's brand mark.
- PYA / Nautilus testimonial templates are members-only (not readable
  from here); the public guidance asks for sea / standby / yard (+ watch)
  broken out, which the printout already does.

### v588 — Sea Time rows: one Actions menu
Jack's screenshot: each row had four or five buttons and two stacked pills
("messy ... maybe a dropdown"). Now: one status pill with the captain's
answer as a quiet dot line under it (`.seav-tst-line` is-ok / is-wait /
is-bad, `--seav-tst-*` tokens); the SST column is "SST file" with a plain
"View" link or "None"; ONE "Actions" button per row. New shared
`js/seav-row-menu.js` + `css/components/row-menu.css` (tokens
`--seav-row-menu-*`; Bridge squares the radius): a `[data-row-menu]`
button + a sibling `<template class="seav-row-menu-items">`; the items are
copied into one `position: fixed` panel on <body> (a panel inside the row
is clipped by `.seatime-table-wrap`'s overflow) and keep their data-*
attributes, so the page's own document-level handlers run unchanged.
Arrows / Home / End / Esc (focus returns) / Tab; closes on outside click,
scroll and resize. Items: Edit entry, Add passage plan, the testimonial
action (`SeavTestimonial.actionHtml` now returns a menu item), Delete
entry. The row carries `data-seatime-id` (added to seav-search
FOCUS_ATTRS) because the edit button now lives in a <template>.
Reusable on any other table. Verified on the Sea Time harness at 1440 and
375: menu items per status, edit opens the right entry, print opens the
testimonial, keyboard + Esc, menu inside the viewport on a phone.

### v589 — dashboard loses its colours; brass becomes one blue accent (2026-11-03)
Jack: the dashboard colours "dont look professional anymore and wont be
taken seriously"; keep them on the menu icons for now; "the topbar yellow
line can go"; simplify, rebuild the look if need be. All in
theme-bridge.css: `--bridge-brass` is gone, replaced by `--bridge-accent`
(= `--accent-blue`) + `--bridge-accent-soft` (= `--pill-blue-bg`), used
only for STATE (hover, selected, progress, callout edge). Topbar line
token transparent / 0px (also clears the same line atop the Search panel
and the public pages' `.legal-topbar-inner` inset). Dashboard tiles and the
current-vessel tile: one neutral border, no `--a` page-colour left edge
(the inline `--a` styles in dashboard.html are KEPT: dashboard.css still
reads them, and they come back if the Bridge @import is ever removed). Dashboard
title icon + profile-completion icon: `--bridge-caption`, no badge. Menu
icons keep their page colours (topbar.css untouched). Seen on a static
harness of the real dashboard markup + styles at 1280px. Still coloured
elsewhere: every OTHER page's title icon is in its page colour.

**Repo health, found 2026-11-03:** this folder is on iCloud Desktop sync.
iCloud had removed `.git/index` (left a stale `index 2`), so git showed
every file as deleted; rebuilt with `git read-tree HEAD`. The folder was
also a stale v559 with partial v567/v586 files synced in; fast-forwarded
to origin/main. **Local history has missing objects** (`git log` fails at
022f84d). GitHub has the full history. Fix: fresh clone outside iCloud
(e.g. ~/Developer/sea-v). node_modules reads are very slow here for the
same reason (eslint took minutes).

### v590 — audit fixes: overlaps, payslip currencies, anon column scope (2026-11-03)
Jack: "Code fixes, in order". Thread 9 re-checked first: end-date
counting (inclusive since v571), Master Unlimited pre-cert days (v572),
muted contrast (0.64 since v539) were ALREADY fixed; yard uncapped on the
36 months is CORRECT (MSN 1858: signed-on time irrespective of activity;
the 90-day cap is the OOW 115-day figure's). `profile.schengen_stays` was
already dropped.
- **Overlapping contracts.** New `SeavData.uniqueSignedOnDays(entries)`
  merges signed-on spans so each calendar day counts once; used by the 36
  months and every Master onboard figure (500 / 3000 x3 / Unlimited).
  Spans come from `signedOnDays`, so non-overlapping totals are identical
  (node 9/9 in London + LA; live anon data for 4 public profiles:
  unchanged, none overlap). Sea Time save now refuses an entry sharing
  2+ days with another (one changeover day allowed; open entries run to
  today) — the day buckets cannot be de-duplicated, so stop it at source.
- **Standby.** Deliberately NOT a flat 14-per-contract cap (would cut
  legitimate multi-period standby). Kept the per-entry cap at actual sea
  days; the form now states the MSN 1858 rule (14 in a row, never more
  than the voyage before). The captain's testimonial confirms the figure.
- **Payslip net total per currency** (`renderKpis`, payslips-core.js):
  was one sum labelled with the first entry's currency. Never converted;
  `OTHER` shows as "N other". Lines joined with <br>.
- **DB, LIVE:** `docs/schema-anon-column-scope-navigation-tenders.sql` —
  anon's TABLE-level SELECT on navigation_areas / tenders replaced by
  column grants of exactly the current public lists (every existing
  column was already public, so no visible change; new columns now start
  private like every other table). Smoke test: 0 table-level grants,
  28 / 15 columns, authenticated untouched, anon rows 58 / 23 before and
  after, anon insert 401, advisors 23 -> 23. `testNavigationTenderColumns`
  added to test-supabase step 1 (passes).
- Drafting notes removed from privacy.html ("have it reviewed by a
  qualified lawyer") and terms.html ("Have a lawyer review ...").
- **DATA, LIVE:** the 3 hand-set demo "Verified" references (demo-r2/3/4,
  daniel-whitfield, no verification blob) set to Draft at Jack's call
  (`docs/data-cleanup-demo-references-draft.sql`, restore line inside).
  Anon now reads 0 of them, so daniel-whitfield's public profile has no
  References section (v577 hides empty ones). **SEA-V now has NO verified
  references at all** — the first real one will come from the referee flow.
- **CSP + pinned CDN scripts.** supabase-js `@2` (floating) pinned to
  2.118.0's `dist/umd/supabase.js` (the file `@2` served on 2026-11-03,
  published 2026-10-15), topojson-client 3.1.0, world-atlas 2.0.2. Every
  CDN `<script>` (22 supabase, 15 html2canvas, 3 each topojson / jszip /
  qrcode) and the two JS loaders (jszip in auth.js, heic2any in
  seav-upload.js) carry sha384 `integrity` + `crossorigin`. The rules in
  patch-html-scripts.mjs insert the pinned tags. CSP (vercel.json +
  netlify.toml): script-src lists exact library PATHS, not whole CDNs;
  style-src only leaflet's; connect-src only world-atlas on jsdelivr;
  `object-src 'none'` added. **Kept:** `'unsafe-eval'` — heic2any's
  emscripten build calls `new Function` (no other library needs it);
  `'unsafe-inline'` — inline <script> blocks and handlers remain. Tested
  on a local server sending the real header + a sessionStorage
  violation recorder: public profile (data, map, tiles, atlas), 8 more
  pages, 0 violations; jszip + heic2any load and run; a wrong hash and an
  unlisted jsdelivr file are both refused. **To upgrade a library:**
  version + sha384 in the HTML (or patch script) + the CSP path, together.
- **Keyboard focus.** New `css/components/focus.css` (imported after
  theme-bridge.css; tokens `--seav-focus-ring-*`): one 2px `--accent-blue`
  `:focus-visible` outline on every control, `!important` because 14 page
  rules set `outline: none` (sign-in / sign-up fields among them). Only
  outline is set, so existing focus borders/glows stay; mouse clicks on
  buttons draw nothing. Not ringed: aria-activedescendant listboxes and
  the modal card itself.
- **Modal focus** (`wireModalFocus` in core.js). role / aria-modal /
  aria-labelledby were already applied (v577). New: a MutationObserver on
  `.modal[hidden]` (pages open modals directly, not only via openModal)
  moves focus to the card on open (card, not first field — no phone
  keyboard pop), Tab / Shift+Tab cycle inside the open modal, close
  returns focus to the opener. The "×" gets `aria-label="Close"`.
  Verified on a harness of the real vessels.html + core.js: Enter opens,
  focus inside, Tab -> Close, Shift+Tab wraps to Save, Tab wraps back,
  field ring visible, Esc closes and focus returns to "Add Vessel"; ring
  on the real sign-in page under the new CSP. Not tried with a screen
  reader. Any future custom popup outside `.modal` needs its own trap
  (search and badge-unlock already have theirs).
Thread 9 is now down to the 11px label size (fold into the redesign).

**Also v590 — Quiet navy + a Dark / Light switch** (Jack, 2026-11-03:
"simplify this website"; shown A Quiet navy vs B Light side by side, he
asked for both, switchable).
- **Quiet navy = Dark, the default** (end of theme-bridge.css, app pages
  only): ocean photo gone (`body.app-page::before/::after` hidden — this
  REVERSES the v583 "ocean back" call), page title icons in
  `--bridge-caption`, title row unboxed (heading over one rule), tile /
  quick-action labels normal case. Public info pages keep their ocean.
- **The ink conversion.** 627 hardcoded whites in 41 stylesheets plus 26
  white tokens in variables.css now read `rgb(var(--seav-ink-rgb) / a)`
  (`--seav-ink-rgb: 255 255 255`), and 44 blue TEXT colours read
  `--seav-accent-text` (= `--accent-blue`). **Proved pixel-identical in
  Dark:** a no-cache server compared the converted CSS against a reversed
  copy — 0 computed-colour differences over 3,878 elements on 6 page
  harnesses with every modal open. **New CSS: write colours as ink /
  tokens, never a literal white,** or Light misses them.
- **Light** = `css/core/theme-light.css` (after theme-bridge, before
  focus.css), gated on `html[data-theme="light"]:has(> body.app-page)` —
  the public profile measured 0 differences over 1,682 elements with the
  attribute set. Flips ink to navy (15 34 54), Bridge surfaces to white /
  #f3f5f8, labels + accent + focus ring to `--light-accent` #1f6fb2
  (#5bbcff is 2.2:1 on white). White fields (the dark rgba(0,0,0,.22)
  fill read as disabled), white select popups, autofill fixed. **Keeps
  white ink locally** on the vessel tile WITH a photo (desktop scrim),
  `.btn-danger`, the navigation map + hint, leaflet. A sweep of 6 pages
  (all modals open) for dark fills and low-contrast text is clean apart
  from those intended dark areas.
- **Switch:** `SeavTheme` in seav-config.js (sync in <head>, so no flash;
  localStorage `seav_theme`, per device, default dark) +
  "Appearance: Dark | Light" in the account menu (core.js
  `wireThemeSwitch`, aria-pressed, live, menu stays open). Verified on the
  harness: switch, persist across pages, back.
- Not checked in Light: pages without a harness here (achievements,
  references, tenders, onboard, payslips, hobbies, land, specialist, CV
  generator, admin) and anything that renders only with real data —
  check signed in. Phone dashboard: tile labels crowd under wide figures
  at 375px in BOTH themes (seen with "1,197 days"); not caused by this.

### v591 — faint ocean behind signed-in pages
Jack: "I would like the ocean wave back ... even if its faint, it will
create a nice contrast". Quiet navy no longer hides `body.app-page::before`;
`--seav-ocean-opacity` is 0.32 in Dark and 0.16 in Light. The tint layer
(`::after`) stays off. Also in this commit: `docs/schema-profile-public-theme.sql`
(applied live 2026-11-03; column + `get_public_profile` return it). The
picker and theme CSS are not built yet.

### Shipped 2026-11-05 (v604, same commit) — vessel tile readable in Light
Its meta line (`--muted`) and chip (`--pill-*`) resolved on <html> as navy, so the tile's local ink
reset missed them. Set locally in theme-light.css.

### Shipped 2026-11-06 (v623) — review fixes, first batch
A two-reviewer deep review of the dashboard (2026-11-06). Fixed here:
- **Profile wipe risk.** The link name saved the WHOLE row, and its readiness check passed on the stand-in profile a failed load leaves (`DEFAULT_PROFILE`, id "default-profile"; `SeavState.ready` is still true). Now `SeavAPI.saveUsername`, one column, 23505 -> USERNAME_TAKEN. Checks compare against DEFAULT_PROFILE.id. Saves here throw if no row matched. **`ready && profile.id` does not prove the profile loaded.**
- Layout: `.dash-cards` one column up to 1100px (was 820), two record tables stack at <=560, Clear and notice dates never break mid-word, Crew 101 Covers wraps, cards line up with the title row on phones, the version badge flows on signed-in pages at every width. A press in the Clear cell no longer opens the row.
**Logic list, same version:** Needs attention caps certificates at 3 so other kinds always show, with "N more / Show all"; a cleared count follows the real number down (`lowerClearedCounts`), and Clear refuses to save after a failed read. Since last visit uses calendar days and treats a certificate as valid through its expiry day; the visit and guide-skip keys are per account; a tab open past 12 hours starts a new visit; the yacht chip ignores crew-sourced changes and is keyed by yacht. A future end date counts as current and time onboard is capped at today. Crew 101 accepts BST as its four modules and STCW ML5. Yacht search cannot stick open; the vessel form copies the type. QR retry has a limit. Notice and guide keys no longer reload other tabs. Attention and Crew 101 saves report no matching row. Row press respects text selection and Ctrl/Cmd.
**Topbar, same version (Jack's picture):** Storm Slate like the card title bands, Dark and Light; edge to edge, 68px, same layout. It had never actually stayed pinned: `.topbar`'s sticky had no room in `#topbarMount`, and `body` is `height: 100%` (reset.css). Now `#topbarMount` is sticky and app-page body is `height: auto`; `scroll-padding-top` keeps jumps clear of it. Only the bar's own controls get white ink, as the menus inside are white in Light. Public info pages keep their own bar.
**Public profile panel, same version (Jack's picture):** two columns when open, colours + layout | link name + link, one column at <=760px. Colour swatches are little rectangles.
**Checklist removed, same version.** Jack: remove it and "really think about it" later. "Your first yacht" and its code are gone from the dashboard and guide; last in git at v622. `profile.crew101` stays, empty on all 15 rows (checked), and test-supabase still probes it; privacy policy and record no longer list it. To rebuild it, start from what it should be for, not the old code.
**Jack said "do what you think is best" on the rest:** the title tick is deleted. Left as they are: the vessel photo crop, and Senses' builder (Lürssen, Wikidata). COLREGs stays a link under Regulations.

### Shipped 2026-12-07 (v652) — captioned photos on land-based roles and specialist qualifications
Jack: "Yes, build it" (green crew should be able to show a bar job or a dive course with pictures, as interests already can).
- **DB, LIVE** (`docs/schema-land-specialist-photos.sql`): `land_experiences.photos` and `specialist_qualifications.photos` (jsonb array, check <= 4, same shape as onboard), anon granted, in `PUBLIC_ARRAY_COLUMNS` + the test drift lists. Storage policies `land_experience_photos_public_read` / `specialist_qualification_photos_public_read`: anon reads a file only if it is in the photos of a public owner's row AND in that owner's folder. `attachment` files (reference letters, qualification files) still private. Smoke test: old columns hash-identical, owner upload + update round trip as the admin (real client), anon signs both new photos, anon refused an existing private specialist file of a public member, 5th photo refused by the check, advisors 23/23. `testPublicCaptionedPhotoReads` added to test-supabase (`--step all` passes).
- **Bug fixed, same migration: onboard experience photos had NEVER loaded for visitors** (since v536). `onboard_experience_files_public_read` only matched the `attachment` path on 'Signed Off' rows. New `onboard_experience_photos_public_read` (any status, owner public, as the rows since v549). jack-sorrell's Helicopter Operations photos now load as anon.
- `SeavPhotoStrip.createEditor(mount, { bucket, max })` in js/seav-photo-strip.js: the onboard modal's editor made reusable (label required, caption optional, uploads only on save, `removedFiles()` deleted via `SeavAPI.removeStoredFiles` AFTER the row saves, so removing a photo now deletes its file on these two pages). Styles `.seav-photo-editor*` in css/components/photo-strip.css. **Onboard still has its own copy** (`.oe-photo-*`); moving it onto createEditor is a safe later tidy.
- Forms: `#lePhotoEditor` / `#sqPhotoEditor` (data-seav-dropzone) under the qualities picker; page rows show the strip and "N photos"; both pages now sign photos via `hydrateArrayFiles`. Specialist "Supporting file" relabelled "Certificate or supporting file (optional, private)".
- Mappers send `photos` ONLY when the caller carries them, so the guide, document reading and CV upload (which create these records without photos) can never blank them.
- Public profile: strip under each land role and specialist qualification (shown inline, like interests, not behind Details); both keys added to `PHOTO_RENDERING_KEYS` in public-profile.js.
- privacy.html section 05: land-based roles (missing from the public list since v572) and photos on roles / quals / interests; never-public list names reference letters and qualification files. Record of processing row 2.
- Sam Green now has a photo on Bartender (coffee station) and Barista Skills Foundation. Screenshots: `Claude outputs/green-crew-walkthrough/14-`, `15-`, `16-` (16-03 is a harness).
Checked: lint, test-site, test-supabase, editor on a harness with the real module + stylesheet (limit, labels, remove, save payload, escaping), public profile locally with live anon data. **Not tried: the two real forms signed in** (live site is v651 until pushed) — add/edit/remove a photo on each page once deployed.

### Shipped 2026-12-07 (v651) — fixes from a green-crew run on the admin account
Jack: wipe the admin account and test it as a green crew member, saving screenshots of every stage for adverts and manuals. All records and 5 files deleted (login, admin access, username kept); then guide (Not yet path, job ashore) -> dashboard -> specialist qual -> interest -> STCW BST + ENG1 -> profile + photo -> public profile on -> CV generator -> publish -> employer view, every save checked in the DB. Screenshots: `Claude outputs/green-crew-walkthrough/01-...13-` (800px wide, browser pane; files named BEFORE-FIX show the bugs below). **The admin account is now "Sam Green", username `sam-green`, public, with a published CV (fictional +44 7700 phone).** `sam-green` added to `EXAMPLE_PROFILE_USERNAMES` (Example note + noindex).
- **Public profile hid every full STCW BST** (live since at least v563): `isSuppressedAdditionalCert` hid any name matching "basic safety training"/BST, meant for legacy free-text rows; the catalogue's own `STCW BST` matched too. jack-sorrell, daniel-whitfield and sam-green all lost it. Now skipped when code is `STCW BST`.
- **A CV with no vessels printed "Include at least one vessel in the CV editor." under a Yachting Experience heading** (preview, PDF, Word, and the published cv.html). The section is now left out when there are no vessels (cv-engine-render.js, cv-export-docx.js).
- **`+ Add` / `?add=1` did nothing when the records came from the cache**: `openThisPageAddForm` clicked the page's Add button inside core.js's DOMContentLoaded, before initModals and the page script had wired it. Now `setTimeout(run, 0)`. Reproduced live on Hobbies.
- Dashboard "Let's get you hired" Add links now open the form (`?add=1`).
- **Privacy policy matched to published CVs** (Jack: "Update the privacy policy"; behaviour unchanged): privacy.html section 05 said DOB, phone and email were "never shown publicly", but a published CV (v648) shows phone/email when Contact details is on and month/year of birth (Date of birth on by default). Now "Never shown on your public profile" plus an "If you publish a CV" bullet; also the switch is on the dashboard, not Profile. Dated 7 Dec 2026. The publish confirm now states the DOB line too (`dobLine`, cv-generator.js). Record of processing row 2 updated.
**Seen, not fixed (for Jack):** profile page greets a brand-new member with "Profile saved — click Edit profile"; Your CV card wants "A reference" (5 of 6) while the first-vessel card reads 7 of 7; Profile "Rank" is free text (the guide uses the position list); "Highest ticket you hold" lists certificates not held; empty Certificates shows Download all / Share all; "Add from a document" panel stays open after the first record; raw browser "Choose file" button there; cert pill "Expires Soon" (title case, and the computed status is stored in the row); modal titles "Add / edit ..."; guide's job "Where" saves to employer, location blank.
Checked: lint, test-site (static + 27 HTTP), BST rule and CV render in node. The +Add fix and BST fix are not seen live until deployed.

### Shipped 2026-12-04 (v650) — Instagram groundwork
- **DB, LIVE** (`docs/schema-heard-from-and-admin-growth.sql`, smoke-tested as the real role, advisors 23/23, `testHeardFromPrivate`): `profile.heard_from` (instagram / friend / training_school / crew_group / agency / search / other, or null), private, authenticated column grants added; `admin_growth_stats()` = public invoker wrapper over definer `private.admin_growth_stats()`, null for non-admins, counts only (members, sign-ups last 7 days + 12 weeks, public profiles, CVs published, heard_from + crew_path breakdowns).
- Guide step 1: optional "How did you hear about SEA-V?" select; saved by `SeavAPI.saveHeardFrom` (one column) after the profile save, failure only warns.
- Admin page: "Growth" section above the reports (title now "Admin").
- **Per-profile link previews:** `api/profile-preview.js` (Vercel Node function) returns og/twitter tags with the crew member's name, rank, availability/location/nationality and a 7-day signed profile photo (fallback og-share-card). vercel.json sends ONLY preview crawlers there via a `has` user-agent rewrite (`^(WhatsApp/.*|.*(facebookexternalhit|Facebot|meta-externalagent|Twitterbot|Slackbot|LinkedInBot|TelegramBot|Discordbot|Pinterestbot|SkypeUriPreview|redditbot).*)$`); people, search engines and Instagram's in-app browser (UA contains "Instagram", deliberately not matched) still get the static page. Tested locally in node (real profile, unknown, hostile, empty; signed photo 200 image/jpeg). **Not verified on Vercel:** that api/ deploys as a function on this project (the Vercel connector here sees no projects) and that `has` regex matches. Check after deploy: `curl -A 'facebookexternalhit/1.1' https://www.sea-v.com/u/jack-sorrell | grep og:title`. Netlify config not changed.
- privacy.html ("Welcome guide answers", totals-only purpose, dated 4 Dec 2026) and record of processing 4c.
- Footer Instagram link to @seav_crew (instagram.com/seav_crew) on index, signup, about, contact, privacy, terms and the public profile.

### Instagram strategy 2026-12-04 (doc only, nothing built)
Jack: advertise on Instagram. Private doc "SEA-V Instagram Strategy": https://claude.ai/artifact/YPwtLpwEfdznBWWzrN8kyR. Key calls in it: name advice (Sea-V Pages / SEAVIO) BEFORE paid ads or print; NO Meta Pixel (no-cookie promise); green crew first, ads from early March for the Med hiring peak; carousel pptx has stale claims (tiers, 13 badges, "maritime career platform"). Site work it proposes, not started: "How did you hear about SEA-V?" guide question, sign-up / public / CV counts on admin, footer Instagram link to the new account, per-profile share previews, iPhone in-app-browser sign-up test.

### Shipped 2026-12-04 (v649) — consent link restyled
Jack: the "How this works" link under the document / CV upload consent tick was a bare `<a>` (browser visited purple). Now `a.du-consent-link` (doc-drop.css, tokens `--du-consent-link-*`): "How we handle your file", accent colour, soft underline, small arrow icon, opens privacy.html#document-reading in a NEW tab so the chosen file and ticks survive. Same markup in js/cv-upload.js and js/seav-doc-drop.js (the only two). Other links on those pages already had classes. Checked on a harness in Dark.

### Shipped 2026-12-04 (v648) — the rest of the audit (Jack: "lets get it all done then we can look at advertising")
Legal / GDPR items are Jack's own. Everything below is code.
- **DB, LIVE** (`docs/schema-published-cv-and-profile-extras.sql`, applied + smoke-tested, advisors 23/23, test-supabase covers it): table `public_cvs` (owner-only, mfa_required, NO anon grant; anon reads only via `get_public_cv(p_user_id)`, an invoker wrapper over definer `public_read.published_cv`, which returns nothing unless public_enabled — the `public_read` schema keeps the advisor count at 23); `profile.crew_path` ('yacht'|'green', the guide's answer) and `profile.languages` (<=300), both private; `seatimes.testimonial_status` granted to anon (status only, the blob stays private) and in PUBLIC_ARRAY_COLUMNS.
- **Publish a CV:** CV generator "Publish to my public profile" / "Update published CV" / "Remove". The published doc copies fields by name (never the preview model, which carries salary and signed URLs) and drops referee emails; confirm text says whether phone/email go public. `SeavCvEngine.buildPublishedDoc`, `stableStringify` (jsonb reorders keys). New public page **cv.html** + js/public-cv.js + css/pages/public-cv.css: renders the doc with the CV engine, profile photo from get_public_profile, QR, Download PDF (print, file name First-Last-CV), Contact (mailto/tel) only when the CV kept contact details. Public profile **Download CV** now shows when a CV is published and opens `/cv.html?u=<username>`.
- **CV generator additions:** Sea service table (per vessel + position from Sea Time, totals = getSeatimeTotals, unlinked entries under "Vessel not linked"; group "Sea service", switch `showSeaService`, choices `seaService`), certificate expiry beside each cert (`showCertExpiry`; medical = no date; Date to confirm = nothing), Languages (`showLanguages`, from Profile `#pf_languages`), Save as PDF waits for images and names the file.
- **Public profile:** "View as employer" / "Back to my view" (`?view=public` makes the owner load public data only; Share strips `view`); vessel line lists every position held there ("Deckhand → Bosun", from Sea Time); "✓ Confirmed by Master" badge when a Sea Time entry on that vessel has testimonial_status Confirmed; duplicate certs merged (code/name + expiry); og/twitter text no longer says "maritime career platform".
- **Sea Time form:** quick form (vessel, position, dates, still onboard, day buckets) with the rest in More details (opens on Edit only when something is there); "+ Add a new vessel…" in the vessel select creates the vessel first (same payload as vessels.js, directory link attempted), never twice; live day total (red when over); every validation marks its field (aria-invalid, line under it, focus); table becomes cards at <=760px. **Tenders:** four fields visible, rest in More details; empty state has Add tender. Both: titles Add/Edit, Add after Edit starts clean (it used to keep the edited entry and overwrite it on save).
- **Dashboard:** experienced crew with no vessel (`crew_path` yacht) get "No vessel added yet", not the green-crew card; new full-width **Your CV** card (6 readiness checks, publish status, View published CV); at <=1100px Needs attention + ticket come first, then Your CV, then the vessel photo. Your records names match the menu.
- **Menu:** groups Your CV (CV generator, Upload my CV — both now in the menu and Search) / Career / Qualifications / Experience / Records / Guides; sentence-case names everywhere ("Sea time", "Land-based experience", "Hobbies & interests"…, page titles and h2s too); account menu "Profile" (privacy/terms say "the Profile page"); off-menu pages highlight nothing (was Dashboard). Info pages' "Log in" becomes "Dashboard" when a stored session exists (`markSignedInTopnav`, reads sb-<ref>-auth-token).
- **Speed / a11y:** html2canvas lazy-loaded by seav-share.js (removed from 18 pages and from the patch script's insertion); `ensureProfileRow` writes only when the email changed and is skipped per tab after one check (sessionStorage `seav_profile_row_ok:<id>:<email>`); Sentry.captureException in loadAll; auth-pending pages reveal after `--seav-auth-reveal-delay` 6s even if auth never finishes; skip link + `#seavMain` + page title announced as level 1 (`aria-level`, the h2 stays for its 16 stylesheets); global prefers-reduced-motion rule; 44px main buttons on touch (`--seav-tap-min`). Navigation buttons: Save passage / Suggest waypoints / Pick a waypoint on the chart / Add waypoint.
Checked: lint, test-site, test-supabase `--step all` (new probes pass), cv.html and the public profile locally with live anon data; subagent harnesses for the CV generator (40/40 engine cases) and Sea Time / Tenders (1440 + 375). **Not tried signed in or against real public_cvs writes:** publish / update / remove, a published CV rendering on cv.html with a real photo, View as employer, the Sea Time quick form saving + new-vessel path, the dashboard's lifted Sea Time modal.
**Not done (deferred, say so if asked):** one bundled CSS file; deferring supabase-js / lazy Leaflet on the public profile; qrcode + jszip still static on their 3 pages each; ocean image as WebP (no encoder on this Mac: `sips` cannot write WebP); hero.jpg not deleted (may be in Supabase email templates); refresh only the changed key after a save; service worker / manifest; per-profile share previews (needs a Vercel function); CSS @layer. **Jack to decide:** milestone progress on the public profile (switch would need an RPC change); where Certificates sit in the Current layout; "Shape SEA-V" design.

### Shipped 2026-12-04 (v647) — the audit's "Now" list
From the full site audit (artifact "SEA-V Site Audit", 2026-12-04). Jack: "Start the Now list".
- **Front page:** index.html now says what SEA-V is beside the login form (`.home-layout`, `.home-pitch`, tokens `--home-*`; body class `home-page` because signup.html also carries `.index-page`). Real `<h1>`, `<main>`, Open Graph tags. Phones: pitch then login; the four points hide at <=520px.
- **Confirm email keeps the session** (confirm-account.js): after the explicit "Confirm my account" click the visitor goes straight to dashboard.html (guide opens). Reverses the old sign-out-after-confirm; the explicit click is still what stops email scanners confirming.
- **Resend confirmation** on the login page (`#btnLoginResend`) when login fails with "email not confirmed".
- **Sea Time "I'm still onboard"** (`#st_current`): no end date saved (`date_left` is a text column, "" already meant Present); checks treat an open entry as ending today. No schema change. Testimonial requests still need an end date.
- **+ Add** (core.js `TOPBAR_ADD_ITEMS`): 11 record types, each `<page>?add=1`; on the page you're on it just opens that page's header Add button (`a.btn-blue[data-open]`, `#hiOpenModal`, or scrolls to `#navForm`). The dashboard still opens its 4 lifted forms in place (`data-add-key`).
- **Vessel delete** lists how many linked records lose their vessel.
- Fixes: "CV and public profile → Open" link (`#ppShare`), raw errors through `formatActionError` (auth.js, guide), **Download CV hidden** on the public profile until crew can publish a CV (`.pp-hero-cv[hidden]` guarded).
- **Speed / a11y:** vercel.json caches `?v=` js/css/styles.css for a year (`immutable`, rules AFTER the hourly ones — later rules win); touch screens get 16px fields (`--font-input-touch`, focus.css) so iOS doesn't zoom; login + signup inputs have aria-labels and `autocomplete="current-password"`; new **404.html** (absolute paths, noindex, in PUBLIC_PAGES of patch-html-scripts).
- **Example profiles** (Jack: "Label as examples"): public-profile.js `EXAMPLE_PROFILE_USERNAMES` = daniel-whitfield (demo email domain) and alex-tester (admin test account, public) get an "Example profile" note under the hero chips and a noindex meta. Add a username there if another demo profile goes public. Checked locally with live anon data: shows on daniel-whitfield, absent on jack-sorrell.
- Not done from the Now list: one bundled CSS file and deferring scripts (need careful testing).
Checked: lint, test-site, front page at 1280 and 375 (no sideways scroll, 16px fields), signup unchanged. **Not tried signed in:** + Add on each page, Still onboard save, the confirm flow with a real email.

### Shipped 2026-11-13 (v646) — Log out is an outlined button
Jack asked for a big red "stop sign" Log out, then chose the outlined version after my note that red means "destroys something" (Delete my account) and logging out loses nothing. Account menu (core.js `renderAccountMenu`, option `exit`): `.topbar-account-item.is-exit` = full-width, centred, 1px ink border at `--seav-logout-border-alpha` (.32, hover .6), 4px corners, bare exit icon, white text in Dark / navy in Light. The old red `is-danger` styles stay in topbar.css for any future use. Checked on the dashboard harness in Dark, Light and at 390px (inside the screen, no sideways scroll).

### Shipped 2026-11-13 (v645) — fixes from a full edit-and-save run on the admin account
Jack: "edit everything, change everything, save everything" on the admin account (not his). Run signed in on the live site (v644), each save checked in the database: profile (incl. clearing a field and removing a passport chip), vessels, sea time (incl. the engineer tick and the missing-kW prompt), certificates, passages, tenders, onboard experience, references (no email sent), payslips, specialist quals, jobs ashore (incl. skills), interests (incl. a highlight), a crossing stamp added and linked to a passage. Everything saved except:
- **Certificates, "Date to confirm":** the edit form opened with "does not expire" ticked and the expiry boxes disabled (`fillForm` `setNoExpiryChecked(!cert.expiry)`), and `readForm` treated any blank expiry as no-expiry, so editing such a certificate turned it into "No Expiry" (undoing v626). Now the box stays unticked and the boxes open for a to-confirm certificate, and a blank there stays "Date to confirm". **The admin's ENG1 and RYA PB2 now read No Expiry from the run; fix them after deploy (ENG1 expiry 2027-03-01).**
- **Passages, changing a port on a saved passage did nothing:** the name box kept the old port and the name wins on save (`syncLocationFromPort` only filled an empty box). It now follows the list unless the box holds a custom name.
- Passage toast "Passage logged/updated" -> "Passage saved"; Sea Time page `<title>` "Sea Time".
Live Engineering section on the admin: MEOL 79%, EOOW 52% from 19 months on the 1800 kW vessel; the no-kW vessel correctly not counted. Log out button: see v646.

### Shipped 2026-11-13 (v642-v644) — even title spacing; "Outlined" slate bars
Jack: the grey top bar and card title bands are "too bland"; and the page title is not evenly spaced between the top bar and its rule.
- **Spacing** (theme-bridge.css, after "Title row"): the title row has no top padding and `--bridge-title-gap` (22px, = `.dash-content` margin-top) below, and its last h1/h2/p has no bottom margin. Measured: dashboard was 42px bar->title / 23px title->rule, now 30 / 29 (the Live switch centres the title 1px off); Milestones 23 / 23. Applies to every signed-in page's `*-shell-head`.
- **"Outlined"** (Jack picked C of four rendered on the dashboard: A green edge, B ocean gradient, C outlined, D deep sea blue): the Storm Slate stays; `.dash-panel` gets a 1px `outline` (`--dash-panel-outline` rgba(143,208,255,.42), offset -1px so nothing resizes; Light uses rgba(31,111,178,.35)); `.dash-panel-head` gets a white top highlight and a light-blue bottom edge (`--dash-panel-head-highlight` / `--dash-panel-head-edge`); the topbar's bottom rule is `--seav-topbar-outline` (.55) with `--seav-topbar-highlight`. Every `.dash-panel` (dashboard, Crew 101, public profile card) and the app topbar.
Seen on the dashboard harness (Dark; Light checked by computed style). Not seen signed in.

### Shipped 2026-11-12 (v641) — engineering milestones (MSN 1904)
**MSN 1859 (Y4-Y1) was withdrawn on 10 Jan 2023**; engineers now follow **MSN 1904** (Small Vessel tickets), read with MIN 642 (which says it expired 1 Dec 2025, still linked on gov.uk: status to confirm). Research text saved in the session scratchpad (`msn1859/msn1904.txt`, `min642.txt`). Jack's calls: track the **Limited to Yachts** rule (§5.9.2) and the **full Small Vessel** rule side by side (met when either is; rows show the nearer); cover **MEOL SV -> SV EOOW -> SV CE <500GT/3,000kW -> SV CE <3,000GT/9,000kW** (Y4-Y1 conversions later); ask for engine power on the forms and one full-charge tick.
- **DB, LIVE** (`docs/schema-seatimes-engine-watch-full-charge.sql`): `seatimes.engine_watch_full_charge` boolean not null default false, private (anon 42501). Smoke test as the real role, rolled back: other columns' hash unchanged, all 26 rows false, owner set/revert works, no other member's rows visible. Advisors 23/23. Not in the public select lists.
- **Rules** (seav-data.js `computeEngineeringTier(tier, context)`, one function read by the bar, the unlock check and the rows): onboard = signed on in an engineering position (`engineRoleKind`: Engineering group or Deck / Engineer as "dual"); seagoing = onboard minus yard (§5.9); watchkeeping = the entry's watchkeeping days; Chief Engineer service only after the EOOW SV issue date, "as an engineer officer" (`servedAsEngineerOfficer`, not junior/ETO) for the yacht rule, and only entries ticked full charge for the full SV rule (§5.4); kW from `vessels.engine_kw` (200 / 350 / 750 thresholds), a vessel with none recorded does not count and the first row says how many months that is; 6 seagoing months in 5 years (§5.2); age 19 MEOL, 18 EOOW. **EOOW Experienced route adds entry + programme time** (36 onboard 200kW+; seagoing 11 restricted / 14 full on 200kW+, of which 5 / 8 on 350kW+; 6 watchkeeping on 350kW+), because SEA-V cannot see the SV registration date: **our reading, not the MCA's**. CE3000 restricted needs 4 of the 8 seagoing months on 750kW+ (MIN 642 Annex B); 6 and 4 months if CE <500GT is held (fn 21).
- Four definitions in seav-badges.js (category "Engineering Progression", trigger `engineering_tier`, no art), prerequisites (`MILESTONE_PREREQUISITES.eng_*`, §6 ancillary table, HELM-O / HELM-M, exams), new catalogue codes (WORKSHOP SKILLS, SV TRB, SV MDE, SV AUX 1/2, SV OPS, SV CE STAT, SV AME, GES 1/2, HIGH VOLTAGE), `CERT_GROUP_COMPLETED_BY` incl. Y1-Y4 per the gov.uk conversion table. Added to PERMANENT_ONCE_EARNED_TRIGGERS.
- **Milestones page:** Engineering is a real section (`#achEngineeringProgressionList`), opening by itself for anyone with engine-room sea time; Deck and Engineering now render into separate lists (`renderProgressionList`; they shared one before).
- **Forms:** Sea Time shows, for an engineering position only, "I was in full charge of the engine-room watch, or on UMS duties" and a prompt when the chosen vessel has no kW (`syncEngineBlock`). Vessel form: "Engine power, kW (needed for engineer sea time)". Only 7 of 25 real vessels have kW today.
Verified in node with the real module on made-up careers (junior on 600kW, 2nd engineer 3 years, under-age, tiny vessel, no kW, CE without EOOW, CE restricted and full-charge, roles, held certificate) and on a Milestones harness; deck milestones unchanged (Jack's 94% / 47%). Sea Time form tick not seen rendered. test-supabase `--step all` passes.
**For the MCA:** MIN 642 status; STCW regulation labels (III/1 vs III/2 vs III/3) inconsistent in the notice; whether yacht-table time replaces or adds to §4.5.1; the 750 kW share for CE <3000 (6 per §4.10 vs 4 per MIN 642); yard allowance scope; "while serving as" after the oral.

### Shipped 2026-11-12 (v640) — tender levels say what they mean
Jack: "Tender levels first". The order was already rising (Familiarisation < Competent < Advanced < top), but the top level was labelled "Proficient", which reads lower than "Advanced". It now shows its stored value, **Coxswain**, and each level has one line in the form: Familiarisation "shown how it works, not driven it alone yet"; Competent "drive it on your own in good conditions"; Advanced "drive it in any conditions, with guests aboard"; Coxswain "in charge of it: launch, drive, recover and teach others" (`TENDER_PROFICIENCY_LEVELS[].meaning`). Label "Your level"; KPI "As coxswain". Stored values unchanged, so no data change. The wording is my draft, for Jack to adjust.

### Shipped 2026-11-12 (v639) — no self-set "Verified" sea time; "vessel" everywhere
- **DB, LIVE** (`docs/schema-seatimes-no-self-verified.sql`, Jack: "No, remove it"): the 13 self-set `seatimes.verification_status = 'Verified'` rows (5 demo + 8 real, ids and restore line in the file) are now 'Logged'; check constraint `seatimes_verification_status_check` allows only 'Logged' / 'Pending Verification'. Smoke test as the real authenticated role, rolled back: hash of the other columns unchanged, setting Verified refused (23514), Pending and back to Logged work. Advisors 23/23. `testOwnerWriteGuards` gained a probe (still SKIPPED without the test account). Form: "Sent to the PYA or Nautilus?" Not yet / Yes, sent for checking; pill "Sent to PYA / Nautilus"; an old cached Verified shows as Logged. The captain's confirmation stays the testimonial (`testimonial_status`).
- **"Vessel", not "yacht", in crew text** (Jack: "i like vessel ... change all yachts to vessel"; reverses v638's choice). Word swap on the lines crew read across 27 files: "Add vessel", "Vessel details", "Find your vessel", "No vessel yet / Landed your first vessel?", "Have you worked on a vessel before?", "vessel directory", "Miles on vessels up to 500GT"… **Kept as they are:** code names (guide.yacht, data-path="yacht", cvu-yacht classes, `is-first-yacht`), certificate and course names (Yachtmaster, OOW Yachts <3000GT, Master (Yacht), Onboard Yacht Service, Yacht Rating, IYT Master of Yachts), training company names, "yacht crew" / "yachting", Yacht Crew Help (an organisation), MIN 543's "large-yacht sea service", URLs, and the CV document itself (cv-engine / Word export headings).
Lint clean, test-site passes. Not seen in a browser.

### Shipped 2026-11-12 (v638) — plain-English pass
Jack: "super self-explanatory". Two read-only audits (page HTML; strings built in js/), then the rewrites. Wording only: no field, id or behaviour changed.
- **Developer messages no longer reach crew.** `SeavFeedback.formatActionError` now passes through only messages we wrote; anything that reads like a database / network / code error (`TECHNICAL_ERROR`, `OFFLINE_ERROR` in feedback.js) becomes "That didn't save. Check your connection and try again." or "SEA-V couldn't be reached…", raw error kept in the console. Removed every "Run docs/…sql in Supabase", "F12", "Supabase grants" line shown to crew (api.js profile load, passage link, core.js banners, state.js, auth.js sign-up, seav-upload `errorHint` (now ignored), hobbies, navigation, reference-verification). The navigation `seav:schema-warning` toast is console-only now. Kept: the dev-only "Supabase setup needed" banner and the local-dev hint.
- **One pattern for messages:** success "{Thing} saved" / "{Thing} deleted" with no body unless it adds something ("Profile anchored … shipshape" -> "Profile saved"); errors "{Thing} not saved" + what to do; validation "Add the …" / "Check the dates" (no "Missing details", "Invalid …", "Please"); delete confirm "Delete "X"? This can't be undone." Empty states end in what to add and lost their Draft / Empty / Unverified pills.
- **Yacht, not vessel/fleet, in crew text** (REVERSED in v639: Jack prefers "vessel"); Add buttons and labels in sentence case ("Add yacht", "Add tender", "Add reference", "First name", "Save profile"). Page names that match the menu: "Vessels" (was Vessel History), "Sea time" (was Sea service record), "Tenders" (was Tender Fleet), "Specialist Qualifications". Achievements: "Crossing stamps", "Stamp", "Save crossing" (was "Unlock on my profile").
- **Jargon explained once where it is met:** OOW, SST, NoE, GT, IMO, MMSI, SEA (contract) and addendums, REG Yacht Code, classification society, D-SRB, NM, tidal waters, RTZ / KML, AEC, familiarisation, standby / yard / watchkeeping placeholders on the Sea Time form. "Capacity served" / "Role on vessel" -> "Your position". Profile: "Highest ticket you hold", discharge book "Leave blank if you don't have one yet". Intros cut to one or two sentences on every signed-in page. Public visibility always "on your public profile, when it is on".
- References footnote fixed: it still told crew to use "Share link", removed in 2026-08; now "Send verification email".
Checked: lint, test-site, every replaced string confirmed present first. Not seen page by page in a browser.
**Left for Jack:** (1) DONE in v639: the Sea Time form's "Verification status" select (Logged / Pending / Verified) lets crew mark their own sea time Verified — rename it, or drop the self-set Verified; (2) DONE in v639: no, the other way, "vessel" everywhere; (3) DONE in v640: tender levels.

### Shipped 2026-11-12 (v637) — green crew path: guide question + first-yacht dashboard
Jack approved `design-concepts/green-crew/` ("Yes, build it"; do not commit the folder). No schema change.
- **Guide** (js/seav-guide.js): step 1 adds "Have you worked on a yacht before?" (`guide.path` yacht | green, required). **Yes** = the old steps. **Not yet** = `greenStep2Html` "Start with what you already have": a job ashore (role, where, dates, still work here, up to 4 skills via `SeavQualities.mountPicker`) -> `land_experiences`; a skill or qualification (title, kind, issuer) -> `specialist_qualifications`, Self-declared; a yachting certificate (the old form); nothing yet. `greenStep3Html` = the same seven steps as the dashboard card, ticked from saved records. CV preview shows Experience ashore / Skills & courses on the green path. dashboard.html now loads seav-qualities.js.
- **Rules** (seav-data.js): `computeFirstYachtReadiness` (7 rows: STCW Basic Safety = BST or all 4 modules, ENG1/ML5, a job ashore, a specialist qual, interests, photo+nationality+phone, public profile on; first undone row is `next`), `computeFirstTickets` (BST with module count, ENG1, PSA, plus one by role via `positionGroupOf`: Deck -> Powerboat Level 2 (RYA/IYT), Engineering -> AEC, Interior/Galley -> Food Hygiene; Other -> none; shown "Optional" until held), `positionGroupOf`.
- **Dashboard** (dashboard-snippets.js): with **no vessels**, `#dashVesselCard` renders "Your first yacht" (ocean-photo header "No yacht yet · Let's get you hired", meter "N of 7 ready", the seven rows with Add / Profile / Open links, a dashed "Landed your first yacht? Add yacht" nudge) and `#dashTicketCard` "Your first tickets". Your records puts Land-based / Specialist / Interests / Certificates first. Both switch back by themselves once a yacht exists. Private: nothing on the public profile. Tokens `--dash-first-*` (variables.css; Light darkens the amber in theme-light.css); styles at the end of dashboard.css and guide.css.
Tested on a dashboard harness with stubbed state and saves: both guide paths, validation, 4-skill cap, values kept across redraws, saved payloads, card contents, role-based ticket (Deckhand, Chief Stew, Head Chef, Junior Engineer), Dark, Light, 390px. Not seen signed in.

### Shipped 2026-11-12 (v636) — link a crossing to a logged passage
Jack: "Yes, link a passage".
- **DB, LIVE** (`docs/schema-achievements-passage-link.sql`): `achievements.navigation_area_id` -> navigation_areas(id) ON DELETE SET NULL, indexed; trigger `achievements_passage_owner_guard` (function in `private`, security invoker) refuses a link to a passage the row's owner does not own (42501); anon granted the column. Smoke test as the real authenticated role, rolled back: own link saved, another member's passage and a missing id refused, deleting the passage unlinks and keeps the stamp. Hash of the 48 rows unchanged; curl-as-anon reads the column, witness_email still 42501; advisors 23/23. In `PUBLIC_ARRAY_COLUMNS` and the test drift list (24 columns); `testOwnerWriteGuards` gained a foreign-link probe (needs the test account, so still SKIPPED here); `--step all` passes.
- **Correction of v635:** the `✓ Verified` tag trusted `status = Verified` on manual records. Nothing in SEA-V verifies a crossing (no trigger guards that status either), and Jack's three manual Verified Atlantic rows have no witness, so they now read Self-declared. Proof = engine-unlocked OR linked passage.
- Form: "Logged passage (optional)" `#ach_passage`, that yacht's passages plus unassigned ones, newest first (`populatePassageOptions`, `passageLabel`); refreshed on yacht change. Stamp cards: the linked passage's name under the stamp, or a **Link a passage** button (`data-link-achievement-id`) that opens the edit form on the passage field; same in the multi-instance list. KPI "On a logged passage". Toasts "Stamp added" / "Stamp linked".
- Not checked against geography: a crew member can link Cape Horn to any passage of theirs (thread 6 still blocks automatic checks).
Tested on the Milestones harness with Jack's public data and a stubbed save: Cape Horn -> Puerto Natales - Puerto Williams, tag and count flip after the data refresh. Not tried signed in.

### Shipped 2026-11-12 (v635) — achievements as passport stamps; tickets as a tracker
Jack: achievements should **sell crew to employers and reward them**; ticket milestones become a **plain tracker**; **tiers dropped**; look **B · Passport stamps** from `design-concepts/achievements/` (do not commit that folder).
- **Stamps:** `scripts/generate-stamps.mjs` writes the 15 passage SVGs + `default.svg` + `locked.svg` (dashed outline) in one ink, #5bbcff, with a small fixed tilt per code. `BADGE_ASSET_VERSION` 31. **`generate-badges.mjs` rewrites every SVG: run generate-stamps after it.** The 13 ticket SVGs are left in place but no longer shown anywhere.
- **How it's known, on every stamp** (`SeavBadges.stampProof` / `stampProofTag`): `✓ Logged passage` (an engine-unlocked instance, or linked to a passage since v636), else `Self-declared` (v635's `✓ Verified` tag was wrong and removed in v636) (stamp greyed via `--seav-stamp-self-filter`). Next to earn = faint (`--seav-stamp-locked-opacity`). Light theme and the light public palettes darken the ink by filter.
- **Gone:** colour families, flag stripes, country chips, tier hover glows, the unlock pop-up's tier pill, the orange status line and ×N count. `getAwardTreatment` is a stub returning null; `AWARD_FAMILIES` / `AWARD_FLAGS` deleted.
- **Milestones page:** KPIs "Stamps collected x/15" + "Checked, not self-declared". Ticket rows (`buildMinimalCertDropdown`) have no art: title, one line, a bar (`--seav-ticket-bar-width`) and % in a fixed slot (`--seav-ticket-pct-width`) so every bar ends at the same x; the line is "Left to do: ..." from the new shared `SeavAchievementEngine.describeLeftToDo` (the dashboard's ticketLeft uses it too). Next up shows art only for a stamp. Wording: "Add a crossing", no "badges" / Strava. Ring + done dot are `--seav-progress-fill` green.
- **Public profile:** per-yacht stamps get the same tags; in-progress tickets (`.is-tracker`) lose the medal column.
- **Unlock pop-up:** stamps "New stamp" + "✓ Found on a logged passage" + share; tickets "Milestone reached", no art, no share.
Seen on a harness of the real Milestones page with Jack's public data (Dark + Light) and the local public profile with live anon data. Not seen signed in; the unlock pop-up not triggered.

### Shipped 2026-11-12 (v634) — Jack's calls on the MSN 1858 / RYA readings
All four from v633's "left for Jack" list, his answers 2026-11-12 (seav-data.js unless noted):
- **Master <200GT recency follows §3.1:** any length of yacht, actual sea days only. `computeOowRecentSeagoingService(..., now, { minLengthM: 0, seaOnly: true })`; every other tier keeps the OOW rule (15m+, stand-by and capped yard). Jack 422 -> 313 days, still met.
- **Yachtmaster Offshore passages follow the RYA:** the 60 NM / overnight / skipper counts take yachts up to 500GT OR over 24m up to 3000GT (`isYachtmasterPassageVessel`). Miles and sea days stay at 500GT. Jack's passages over 60 NM 6 -> 25.
- **Yachtmaster Ocean needs 5+ nights** by date (`YM_OCEAN_MIN_DAYS` 5), as 4 nights can be 72 hours. Badge and row text say so.
- **Minimum ages checked:** OOW 19 (§3.3(a), in `isOowSeaTimeComplete`, so Chief Mate inherits it), Master <200GT 18 (§3.1(a), `computeMaster200SeaService(..., dob)`). `meetsMinAge` passes with no date of birth, so the public profile is unchanged. Under age: an "Aged N or over" row, bar capped at 99, label says from what age. Earned badges stay earned.
- Kept (Jack): holding OOW completes Yachtmaster Offshore.
Verified in node on the three live profiles plus a made-up 17-year-old, and birthday-boundary cases. Not seen in a browser.

**Work list, agreed 2026-11-12, in order:**
1. ~~Numbers + MSN check~~ (v633-v634).
2. ~~Achievements redesign~~ (v635) + Link a passage (v636).
3. ~~Green crew path~~ (v637).
4. ~~Plain-English pass~~ (v638); three wording calls left for Jack, see v638.
5. ~~Engineering milestones~~ (v641, MSN 1904). Was: kW + GT per yacht with history, engine-department service, engineering capacities, AEC / MEOL / Y-modules. Read MSN 1904 first.
6. Bigger MSN items Jack added: §5.4 service as Master signed by the owner or yacht manager (sea-testimonial function, captain page, printout); load line length field for the 15m / 24m rules, falling back to length; OOW Unlimited route (Merchant Navy tickets, large).

### Shipped 2026-11-12 (v633) — figures match across pages; MSN 1858 rule fixes
Jack: check the numbers match and the milestones do what MSN 1858 asks. Two read-only audits first (figures traced through every page and run on live anon data for jack / daniel / simon; every deck milestone against Amendment 2 and the §6.2 table, read on the page). Also: no "award" wording left anywhere crew see it (the engine's default line is now "Unlocked automatically by SEA-V.").
- **v611 regression fixed:** that edit deleted the `master_yachts_unlimited` milestone and moved its trigger onto `chief_mate_yachts_unlimited`, so CM Unlimited asked Master Y3000 holders for 6 months as Master, and Master Unlimited existed nowhere. Both restored (seav-badges.js). Daniel's earned count is 10 everywhere again.
- **Master Unlimited §4.4(a):** prerequisite row is now CM Unlimited, or Master Y3000 PLUS the 9 CM modules and the Nav & Stability assessment (`CM_UNLIMITED_MODULES`, `allOfAlt`). "Marine Vessels – Structures and Maintenance" label corrected.
- **Master <200GT ancillaries:** PSCRB removed, HELM (Operational) added (§6.2 table, II/3 column).
- **`CERT_GROUP_COMPLETED_BY`:** Yachtmaster Ocean is completed only by YM Ocean / IYT YM Ocean / IYT MoY Unlimited / Chief Mate <3000GT (§3.4 is the only tier needing it); Offshore also accepts IYT MoY Limited / Unlimited.
- **Progress can't read 100% / "Met" early:** `computeMilestoneProgress` floors percentages and months (35.97/36 rounded to 100% beside a locked badge); engine rows cap at 99 until current reaches target. The 36-months row is in months, as the unlock counts.
- `computeMilestoneProgress` gained `geo_crossing` (card said 0% while its own row said crossed).
- A held certificate replaces the sea-time rows under its milestone with one "Certificate held" row (`heldCertRows`, achievements.js).
- `getEarnedAchievementCodes` counts only codes still in the catalog (dashboard vs Milestones page).
- Navigation page Yachtmaster box uses `computeYachtmasterOffshoreMiles` (yachts up to 500GT); it summed every passage (Daniel read 2,500/2,500 met there, 0 on Milestones).
- Certificates KPI: "Date to confirm" no longer counts as valid; its own fifth box appears when there is one (`cert-kpi-row--five`).
- Countries counted ignoring case and spaces on the Navigation page and the public Navigation section, as the snapshot and CV already did. Dashboard "Your records" reads "N logged days".
Verified in node with the real modules on all three live profiles. Not seen in a browser.
**Left for Jack (interpretation, not changed):** recency for Master <200GT reuses the OOW function (15m+ only, standby and yard counted; §3.1 has no length rule and says seagoing); RYA counts qualifying PASSAGES on yachts over 24m up to 3000GT, while the code drops passages over 500GT; Yachtmaster Ocean 4 nights can be under 96 hours on date-only data; holding OOW still completes YM Offshore (v585 call, though §3.3(b) has a Coastal route); ages 18/19 never checked. Still not done from v611: §5.4 owner/manager signature, OOW Unlimited route, load line length. Engineering (MSN 1904) needs vessel kW + GT history, engine-department service per entry, engineering capacities, AEC / MEOL / Y-module certificates; MSN 1904 not read yet.

### Shipped 2026-11-12 (v632) — fixes from a fresh-account run-through
Jack: wipe the admin account and test everything one step at a time. Its records and 22 files were deleted (account, admin access and read log kept), then every step was run signed in on the live site with made-up test documents: guide, profile, a yacht by hand, sea time (overlap refused), all four document sections, Upload my CV, public profile as anon (private columns still refused), CV generator. Fixed:
- **Your next ticket was empty for anyone part-way to OOW.** The group's summary milestone (`oow_eligible`) scored 0 until the three parts were done, and the card takes the group's lowest score. It now scores by its slowest part, capped at 99 (seav-data.js). The test account went from nothing to OOW 64%.
- The guide's last step dropped the yacht or certificate just saved from its CV preview (`guide.saved`).
- A sea time entry from a testimonial now copies the yacht's GT, flag and IMO, as the form does.
- Specialist qualifications from a document get a category (`specialistCategory`: diving and watersports, medical, wellness, fitness, hospitality, else Other).
- "This certificate doesn't expire" now disables the expiry boxes on the check screen; the worked-out-expiry quote lost a doubled full stop.
Not bugs: the profile form is locked after a save ("Edit profile" unlocks it).
**Seen, not fixed:** Jack's Safari asked Supabase for months-old signed file links (400s in the logs, 2026-11-11), so the device cache can serve expired signed URLs. Interests from a CV keep the CV's own case ("cycling"). The test account now holds test records (Alex Tester), public profile off.

### Shipped 2026-11-07 (v631) — reading documents is open to every signed-in member
Jack: it shows on admin, "make it go live for now and we can test as we go". `SeavAPI.canReadCv` is now "signed in". `cv-read` and `doc-read` no longer need a secret to open: **setting `CV_READ_CLOSED` = "true" in Edge Functions -> Secrets shuts them to everyone but admins, with no deploy.** Upload my CV is in + Add ("From my CV"), not in the guide.
- Limits: CV 3 a day, documents 20 (was 30), and 100 reads a day across everyone (`ALL_DAILY_LIMIT`, returns `busy`), roughly $5-9 a day at measured cost. CV and document limits now count separately (`doc_type`); they shared one count before.
- **Consent:** a tick naming Claude and Anthropic and health details, required before any file is read, on all four sections and the CV page. Stays ticked until the page reloads. Not recorded anywhere.
- Privacy policy (section 3 `#document-reading`, providers, retention, where data is held; dated 7 Nov), terms, record of processing 4b, DPIA risk 10. Anthropic's terms checked 2026-11-07: no training on customer content, API data deleted within 30 days with exceptions, DPA part of the Commercial Terms. **Jack to confirm his API account is on those terms, and set a spend limit in the Anthropic console.**
- **Still not done, "test as we go":** no reminder after "Use the 1st for now"; Log your sea time doesn't pre-fill; saved records show on the public profile straight away if it's on; certificate list lacks Helideck Landing Officer, Able Seaman, PWC Instructor; prompt caching; not in the guide. **Reads go through Jack's own API credit.**

### Shipped 2026-11-07 (v630) — sailor quotes back
Jack: "my sailor quotes are gone". Every signed-in page's `.page-quote-footer` had been hidden by the Bridge theme since v581, which called them decorative; he never asked for that. Rule removed, so the page quotes show again. They sit directly on the wave, so they're on theme-light.css's white-text list. Then "right at the bottom": `.dash` rows were splitting spare height, leaving the quote mid-page on short pages; `grid-template-rows: 1fr` (topbar.css) gives it all to the page, `.dash-content` grows the same way on the phone's flex layout, and `.dash` min-height is now `100vh - --seav-page-chrome-height` so a short page fills the window. On long pages the quote just follows the content.

### Shipped 2026-11-07 (v629) — Add from a document, in each section, one file at a time
Jack: no hub, "in each section", then "limit one at a time ... make people think before uploading", then "do what you think is best and build it". Mockup `design-concepts/section-drop/` (his certificate details: **do not commit**). Replaces `doc-upload.html` and `js/doc-upload.js`, deleted.
- `js/seav-doc-drop.js` + `css/components/doc-drop.css`. `SeavDocDrop.mount({ section, actions, label, isEmpty })`, an inline script on Certificates, Payslips, Sea Time ("Add from a testimonial") and Specialist Qualifications. A panel opens under the page's title row; the records stay below. Admins only at v629 (opened in v631). Opens by itself on an empty page.
- One file, or nothing: several dropped are refused before any read. Wrong type: "This looks like a payslip", with Go to Payslips, and "It is a certificate, read it again", which sends `hint` and costs one more read. A CV goes to Upload my CV. Passports stop there.
- Check: file beside site date fields that can be corrected, so a misread can be fixed there. Expiry is asked for there, leaving it blank saves "Date to confirm". **Save waits until every question is answered** (differs from v626). A sea time entry overlapping another by 2+ days can't be saved; same rule as the form. Sea time and payslip dates are checked again as they change; a half-picked date is not redrawn, as that would reset its year, so Save checks again itself. Done offers Add another.
- `docxText` moved to seav-upload.js. Upload my CV stays, as a CV fills several sections.
Tested on copies built from the real page markup with a stubbed reader: all four sections, wrong file, passport, read again, several files, saved payloads, Dark, Light, phone. **Not tried with a real file through these pages, or in Safari.** The page's own record list isn't running on those copies, so a list updating after Save is unseen.

### Shipped 2026-11-07 (v628) — dashboard: sea green bars, less blue, vessel hover
Jack, from options rendered on the real dashboard: "Sea green, Quieter". `--seav-progress-fill` #2fb89a (#1d8f77 in Light) on the dashboard's ticket bars and the Milestones page's bars, signed-in pages only (the public profile keeps its palette). The dashboard section overrides `--seav-accent-text`, `--bridge-accent` and `--bridge-accent-soft` with neutral ink, so links, actions, icons and hover go neutral there. **Field labels stay blue: that rule is unchanged, and level 3 of the options (grey labels) was not chosen.** Crew 101 and other pages keep their blue. Vessel card hover: the ring was a shadow outside the card, clipped on the left by the shell (`overflow: hidden`); now `::after`, inside and above the photo, keeping blue (`--dash-vessel-ring`). Bars are set in theme-bridge.css's progress rule, as it carries !important. Dashboard checked on the page copy in Dark and Light; Milestones bars not seen rendered, as that copy has none.

### Shipped 2026-11-07 (v627) — first real run of Upload a document, and a duplicate fix
Jack ran 20 of his real files through the live page on the admin account (2026-11-07): 15 read as certificates, 4 as `other`, his passport as `passport_or_id`. 14 records and 14 files saved to real storage. **$0.87 at listed prices, 4.4 cents and about 8 seconds per file; about 7,000 of the 9,000 input tokens per read are our instructions and certificate list, so prompt caching should cut that a lot (not done).** 13 of the 14 saved as "Date to confirm". **Fixed:** the same certificate scanned twice saved twice (ECDIS, EFA, General Ship Knowledge), because the duplicate check used the number when there was one, and scans read it differently. Now same name and date is enough. The same name on another date stays ticked with a note. The duplicates already on the admin account are left for Jack.
**Also v627, Jack in Safari: "the buttons didn't seem to do anything, and certificate couldn't be selected".** Both real. (1) Choosing Certificate on a file read as `other` snapped straight back, because there was no data for it, so a wrongly typed certificate could never be saved. Now it reads the file again with that type as a hint (`doc-read` v2, `hint`), one more read. Also: contracts and reference letters can be chosen. (2) Keep mine, It's mine and I've checked them DID work (real click on the test copy), but only drew a thin outline. An answered question now turns into "✓ Keeping your date, ..." with Change, and the header counts the questions left. (3) A certificate with no expiry counted as a question that could never be answered, as "Date to confirm" was already selected, so choosing it fired nothing and the file stayed on "Needs you". The default is a valid answer now, and not a question. Open full size was `window.open` with noopener; now a plain link, as Safari handles those better. Not seen in Safari: none here.
**Open:** why 4 real files read as `other`. The log deliberately doesn't hold file names, so only Jack can say. Advanced Polar, CoC, FPFF and PSCRB aren't among what saved.

### Shipped 2026-11-06 (v626) — Upload a document, Jack's account only
Jack: one upload for any document, which "could detect what it is and where it applies". Approved from a mockup (`design-concepts/doc-upload/`, holds details from his certificates: **do not commit it**). Plan and test results: `docs/product/cv-upload-plan-2026-11-05.md`.
- `doc-upload.html`, `js/doc-upload.js`, `css/pages/doc-upload.css` (builds on cv-upload.css), tokens `--du-*`. By URL only, admins only, like Upload my CV. One to 20 files, PDF, Word or photos.
- Edge function `doc-read` (deployed v1, same secrets and checks as cv-read). One read per file, one format covering every type. Plain strings, "" for unknown, as the format allows only so many optional fields. Name and date of birth are compared in the function against the profile and only yes / no comes back. A passport or ID returns its type and nothing else, but it HAS reached the AI, so the page says "won't keep or use", not "won't read". 30 reads a day, 100 for admins.
- DB, LIVE: `docs/schema-cv-read-log-documents.sql`: images allowed, `doc_type` per read, so cost can be read per type.
- Saves from the page: certificates (new, or a date / file update on an existing record), sea service testimonials (Logged, never confirmed; must be ticked as checked, or it isn't saved), payslips. A CV is handed to Upload my CV through sessionStorage, once, so it isn't read twice. Dive cards and the like ask where they go: Certificates, Specialist qualifications or Interests. Contracts and reference letters are recognised but only told where to add them.
- Certificates: older than the record starts unticked; within 31 days of it asks Keep mine / Use this, as that is more likely a misread; the same number twice in one upload steps back. A medical stores its file only with the consent tick.
- **"Date to confirm", for every certificate read with no date:** `status` = "Date to confirm" with blank expiry (`SeavData.isCertDateToConfirm`). Reads that way on Certificates and the public profile, doesn't count as valid in the group pill, and gets one Needs attention row. It stays until a date is entered or "does not expire" ticked. Upload my CV uses it too.
Tested: a made-up certificate through the live function as the admin (read correctly, worked-out expiry shown, birth date stripped, 20 s). Full page on a stubbed copy: 13 file types and outcomes, hostile text, saved payloads, CV handoff. **Not tried: a real file through the real page, real file storage, photos or PDFs through doc-read, or Light and phone on the real data.** Privacy policy not updated: required before crew get this.

### Shipped 2026-11-06 (v625) — Upload my CV, first version, Jack's account only
Jack: "good to start with ... we can always fine tune later", after a two-CV test and the mockup (`design-concepts/cv-upload/`, holds a real captain's details: **do not commit it**). Plan, test results and what must happen before crew get it: `docs/product/cv-upload-plan-2026-11-05.md`.
- `cv-upload.html`, `js/cv-upload.js`, `css/pages/cv-upload.css`, tokens `--cvu-*`. Reached by URL only; not in the menu. Non-admins see "Coming soon".
- Edge function `cv-read` (deployed, v1, verify_jwt false, checks sign-in and two-step login itself, admins only until secret `CV_READ_OPEN` = true). PDF goes as a document, because a two-column PDF's text is scrambled; Word goes as text pulled in the browser. Stores nothing and logs no CV content. Its JSON format has no place for date of birth, referees or health notes. **Needs secret `ANTHROPIC_API_KEY` in Edge Functions -> Secrets, not Vault; set 2026-11-06. One made-up Word CV read live through the real function on the admin account: correct, 12 s. No real CV or real save yet.** Default model `claude-opus-5-5`, override with `CV_READ_MODEL`; 3 reads a day, 30 for admins.
- DB, LIVE: `cv_read_log` (`docs/schema-cv-read-log.sql`): who, when, model, tokens, so the real cost can be read from it. Owner read only, written by the service role. Smoke test: own row 1, other's row 0, member insert refused, anon 401, advisors 23/23. `testCvReadLogPrivate`; added to Download my data.
- Rules: a promotion with no gap is one vessel record, a return after working elsewhere is another; a job with no dates can't be ticked, as no end date means current yacht; roles and codes checked against SEA-V's lists; existing yachts and certificates start unticked; `SeavAPI.saveProfileBlanks` writes only blank columns after a fresh read; a yacht links to the directory only on a Yes or a search. Saving waits until days are chosen or "Use the 1st for now" is pressed.
Tested on a stubbed copy of the page: reads, hostile text in every field (nothing ran), made-up codes and roles refused, saved payloads, errors, closed state, real Word text from Jack's CV. **Not tried: a real CV, a PDF, or a real save signed in. The admin account is `admi…@sea-v.com`; Jack's main account is not an admin and gets "Coming soon".**

### Shipped 2026-11-06 (v624) — accessibility and clean-up, the end of the review
**Accessibility:** card titles are real `<h3>`s, sized as before. Progress bars have names (dashboard, Milestones, public profile). Needs attention's blank column header is named Clear for screen readers; the hidden second "Page / Total" header on phones stays readable by them (`.dash-sr-only`). Focus ring is light on slate bands and over the vessel photo. Off switch in Light was 1.2:1, now 3.7:1. On touch or <=760px small dashboard controls get a 44px invisible press area (`--dash-tap-size`), the chevron is really 44px. Guide pips stronger; errors use new `--seav-danger-text`, dark red in Light. Measured on the page copy, no screen reader or real phone tried.
**Clean-up, nothing visible should change:**
- 24 dead rules gone from dashboard.css and 5 selector lists trimmed: classes in no source, plus rules needing a combination no page has (`.dash-content` with `.dash-card-accent-*`, which only the public page has, and it has no `.dash-content`).
- New `css/pages/public-profile-base.css`: every selector only the public profile uses, 702 lines. **It imports straight after dashboard.css and keeps the original order.** Moving them to public-profile.css changed the page, as sheets between override them.
- Dashboard no longer loads seav-cards, topojson, navigation-ports or navigation-helpers, and the patch-script rules that re-inserted them are gone. seav-share reads the helpers with `?.` and only needs them for the passage card, on navigation.html.
- `SeavAPI.updateItem` / `deleteItem` removed; no callers (`updateItemById` / `deleteItemById` stay).
- **Tones are built at runtime (`is-${row.tone}`), so `.is-todo` / `.is-warn` look dead to a text search and are not.** Check for this before deleting.
Compared computed styles for every element before and after, including ::before / ::after: dashboard, certificates, profile, tenders 0 differences. Public profile (Current, Modern, live anon data): all sizes equal; the only differences left were the drifting ocean and arrows mid-turn, which a follow-up probe of those elements confirmed. Only pages with a harness were compared, with harness data.

### Shipped 2026-11-06 (v621) — Storm Slate card title bands
Jack picked swatch "5 · Storm Slate #3A4D63". `--dash-panel-head-bg`, 16px titles (`--dash-panel-title-size` = `--type-section`; Jack found 18px too big), on every `.dash-panel-head`: dashboard, public profile card and Crew 101. The band is dark in Dark AND Light, so it sets its own white ink and `--dash-panel-head-accent` #8fd0ff (5.2:1; #5bbcff is 4.2:1 on it). The vessel card is excluded at Jack's ask: it keeps its fade, 16px title and own band. Corners stay 4px, the site standard, not the swatch's rounder ones.

### Shipped 2026-11-06 (v620) — all public profile settings moved to the dashboard
Jack: "the public profile removed from the profile page and the entire thing moved to the dashboard page". Reverses the 2026-08-08 move the other way. Profile has none of it now. A chevron beside the switch opens `#ppShare`: username, colours, layout, link, QR, share. Closed by default, so it does not push the page down on phones; turning the switch on opens it. The Private status and the Your records row link to `#ppShare`.
`js/dashboard-public.js` holds the code moved from js/profile.js. The username still saves the whole profile row, behind `isPublicShareProfileReady`, as before; the colours, layout and switch save one column.
Tested on the page copy with stubbed saves. Not seen signed in.

### Shipped 2026-11-06 (v619) — public profile switch moved to the dashboard
Jack: move it opposite the Dashboard title, "a more live feel". `#dashLive` in the title row: a Live / Private status with a pulsing dot (off under reduced motion) that opens the public profile, and the switch. Off until the real profile has loaded.
`SeavAPI.savePublicEnabled` updates one column and `SeavState.updateProfile`. The old toggle saved the WHOLE profile row. Profile keeps the status, username, link, QR, colours and layout, and points to the dashboard for the switch. No schema change.
Tested on the page copy with stubbed saves. Not seen signed in.
**Also v619 — Needs attention rows can be cleared.** Jack: "so that if things are not applicable they do not just sit there". Clear per row, "N cleared / Show again" at the foot. DB, LIVE: `profile.attention_cleared` jsonb (`docs/schema-profile-attention-cleared.sql`), private, smoke-tested, advisors 23/23, probed by test-supabase. `isCleared`: a count returns if it grows (a 16th unsigned entry after clearing 15); a certificate returns when its state or date changes (expiring cleared, then expired, comes back). No guided confirmation.

### Shipped 2026-11-06 (v618) — Crew 101, a guide for new crew
Jack: a basic 101 for yachties on the dashboard (knots, seamanship, etiquette, what to bring). Mockup `design-concepts/crew-101/`. "lets build it all and we can fine tune later, i dont want the colregs as its not professional". **Wording is a first draft for him to fine-tune.** Do not re-add a plain-English COLREGs summary. The official MSN 1781 link stays under Regulations: ask if he wants that gone too.
- `crew-101.html`, `js/crew-101.js`, `css/pages/crew-101.css`, content and checklist rules in `js/seav-crew-101.js`. Menu group "Guides". Cards reuse `.dash-panel` / `.dash-table`.
- Dashboard `#dashCrew101Card` replaces the Regulations card; regulations moved to the guide (`regulationRows`, still follows the current flag). Under 365 logged days with the checklist unfinished and not hidden: progress and next 3 steps. Otherwise the topic list. Some steps tick themselves from records (`auto`) and cannot be unticked. A private guide: never show any of this on the public profile (v572's "new to yachting" rejection).
- DB, LIVE: `profile.crew101` jsonb (`docs/schema-profile-crew101.sql`), private, applied and smoke-tested, advisors checked, test-supabase probes it. Privacy policy and record updated.
Tested on page copies with stubbed saves: ticks, hide, row press, Dark, Light. Not signed in. ENG1 link is the UK doctors list only.

### Shipped 2026-11-06 (v617) — fixes v616 clicks; Since your last visit
**Bug in v616, live until this ships:** every click on the dashboard, including empty space, went to the Cayman registry. The rows stretched each link with an absolutely positioned `::after` inside a `position: relative` `tr`. Chrome honoured that, Jack's browser did not, so the ::after covered the page and the last one painted won. **Never position against a `<tr>`.** Rows are now pressed by `initRowPress` in js/dashboard.js. Jack's browser was not available here, so confirm on the live site.
**Since your last visit** (Jack picked one line, B, from `design-concepts/dashboard-last-visit/`): js/dashboard-last-visit.js, `#dashSinceStrip`. One button per change: new MCA notices, testimonials answered (`testimonial.answered_at`), references answered (`verification.completedAt`), milestones SEA-V awarded, certificates newly expired or inside 90 days, the current yacht's directory details. Hidden when nothing is new and on a first visit.
- DB, LIVE: `profile.last_visit_at` (`docs/schema-profile-last-visit.sql`), private, applied and smoke-tested, advisors 23/23, `testLastVisitPrivate`. On the account so devices agree; my default, Jack did not choose between this and per device. Written once a visit. The old value is held in sessionStorage so the line survives moving between pages; a tab open 12 hours counts as a new visit. Got it hides it for the session. A new tab counts as a new visit.
- Privacy policy and record of processing updated. Public profile views are not tracked and must not be without changing the privacy promise.
Tested on the page copy with stubbed data. Not seen signed in.

### Shipped 2026-11-06 (v616) — dashboard card icons, whole rows clickable
Jack: titles need to stand out, "maybe an icon", and "the entire row to light up when hovering if pressing the row is an option". He sees this page as the key to keeping crew engaged and wants to keep working on it.
- `.dash-panel-title` moves to the SECTION level of type-hierarchy.css (16/700 in full ink), a deliberate exception to grey card titles, with one blue icon per card (`CARD_ICONS`, `.dash-panel-icon`).
- Any `.dash-table` row with a link directly in a cell is one button (v616 used a stretched ::after; see v617). Hover, focus and press show `--bridge-accent-soft` plus a `--dash-row-edge` blue edge. Crew support is deliberately excluded: its rows hold several links.
- Your next ticket rows are links to Milestones. The whole vessel card opens Vessels via `.dash-vessel-cover`; the Open link stays for the keyboard. Your records is now two tables, so each page is its own row.
Tested on the page copy in Chrome only, which hid the v617 bug below.

### Shipped 2026-11-06 (v615) — Yachtmaster Ocean no longer half-scored for a certificate
Jack's admin account (one YMO cert, no passages) read 50% on RYA Yachtmaster Ocean beside a green tick on Offshore: two separate milestones. Ocean scored 1 of 2 for holding the prerequisite. Now 0% or 100% (`computeMilestoneProgress`), and the certificate is a condition. At 0% it leaves Your next ticket, as that list needs percent > 0. The Milestones page keeps its six rows.
Your next ticket gains one line, "Left to do", the unmet requirement furthest from done (`ticketLeft`).
Tested on the page copy with that account's certificate details and Jack's public data; rule tests still pass. Not seen signed in.

### Shipped 2026-11-06 (v614) — guide uses the site's date fields and the yacht directory
Jack tried "New here?": the calendar did not work and the directory was missing. Review of js/seav-guide.js found more:
- Dates are the site's year / month / day selects (`mountDateFields`), kept across redraws. A half-finished or impossible date now errors; it used to save as nothing or as written.
- **Bug:** a yacht added here always saved with no end date, so it became the crew member's CURRENT vessel. Now "I still work on this yacht" (ticked by default) or When you left. Start date required.
- **Bug:** "Your role" was free text, which the v571 position list exists to avoid and which the Master rules read. Now the same select.
- **Bug:** certificates had no issue date, which "while holding" rules need, so the Master tiers could never open from one. Date issued added. All catalogue certificates are offered, most common first.
- Directory: `SeavVesselFinder.attachYachtSearch` is now shared by the vessel form and the guide. Picking a yacht copies its facts and `directory_id` once, as the form does; changing the name unlinks it. dashboard.html loads the finder statically.
- Reopening the guide starts clean. Step 3 says where things are.
Tested on a page copy with a stubbed directory and stubbed saves: every error, redraws, saved payload. **Not tried with a real account or a real save.**

### Shipped 2026-11-06 (v613) — dashboard refocused: needs attention, one totals card
Jack reviewed Y.CO's home page for ideas ("layout, clarity, purpose"), not its vessel data sheet: "the pages totals etc in one card and less info". Keeps the v612 ruled look; replaces its Certificates, Sea time, Ready and Navigation cards.
- Layout: Current vessel | Needs attention + Your next ticket (`.dash-stack`); Your records | Crew support; Latest from the MCA | Regulations and guidance.
- **Needs attention** (`renderAttentionCard`): only what crew can act on, at most 6 rows, one line per kind of gap: expired then expiring certs (each its own row), testimonials declined or edited since signing, declined references, missing profile fields, finished entries with no testimonial, no verified reference. Awaiting someone else is not listed. The profile completion strip is gone (the row replaces it; the title tick stays).
- **Your records:** every page's total plus CV and public profile. Next ticket is name, % and bar; the requirements stay on Milestones. `navigation-passage.js` removed from the dashboard again (no miles here).
- **MCA notices:** five, "New" per device until opened or Mark all as read (localStorage `seav_mca_notices_seen`). Regulations gain a Source column and COSWP 2026. Crew support gains SeafarerHelp.
**Not built:** "last updated" dates on records, left out to keep it lighter. Tested on the page copy with live public data plus empty and expired accounts. Not seen signed in.

### Shipped 2026-11-05 (v612) — dashboard cards as ruled tables; vessel details over the whole photo
Jack: the cards need to look more professional, the photo uncut with the writing over it as before, "lines and tables that separate number from titles", "too much loose information floating". Reverses the big-number look of v610.
- Every card: a ruled header band, then `figures()` (`.dash-figures`, a strip of label-over-number cells with rules) and `table()` (`.dash-table`, real tables with labelled columns), in js/dashboard-snippets.js. tables.css gives every table a 720px minimum, so `.dash-table` resets it.
- Vessel: `.is-photo` card takes the image's own shape via `--dash-vessel-ratio` (set from naturalWidth / naturalHeight), so the photo is whole unless the card beside it is taller. Details over the foot on `--dash-vessel-scrim`, white in Light too (theme-light.css resets the tokens locally). At <=560px the details sit under the photo.
- Your next ticket now tables `getSubRequirements()`: Requirement / Done / Needed under each ticket with its bar, replacing the long engine sentence. Six MCA notices, up from three.
Tested on the page copy with live public data, Dark, Light, phone. Not seen signed in.

### Shipped 2026-11-05 (v611) — sea-time rules against MSN 1858 Amendment 2
Compared with the PDF sentence by sentence (published 18 May 2026; §4 is new, so old §4.x are now §5.x), then all nine differences fixed at Jack's word ("sort it out"), `js/seav-data.js`:
- `serviceMonths()` is §5.3: whole calendar months from each span, odd days at 30. `DAYS_PER_MONTH` is 30, only for figures held as day counts. A full 1 Jan - 31 Dec used to read 11.99.
- `deckServiceFactor()` is §5.1: non-deck roles 0, Deck / Engineer 0.5, blank 1. Used by the OOW figures, the 36 months, recency and Master <200GT. **Deck / Stew counts in full: the notice halves only engine and deck, a reading not confirmed with the MCA.** Deck / Engineer stays 0 for Master, as it is not a deck officer role.
- 36 months: "since the age of 16", `entriesSinceAge16()` with `context.dob`. The public profile has no date of birth, so nothing is clipped there. It now reads in months (`met` = months >= 36), not 1095 days.
- §5.1 / §12.1 recency applies to every tier. 180 days now (was 183), yard capped at 90. Earned badges stay earned (PERMANENT_ONCE_EARNED_TRIGGERS). A progress bar is capped until it is met, with its own row.
- **Master <200GT counts actual sea days only** (§3.1(b) + §5.2). It used to add stand-by and uncapped yard. §3.3(c) is the one place that spells out a wider mix. **Our reading, not confirmed with the MCA.**
- Master <500GT / <3000GT watchkeeping only from deck officer entries. Master Unlimited gains the Chief Mate Yachts Unlimited route (`MASTER_UNLIMITED_ROUTES`). OOW entry row accepts Coastal + Coastal Skipper or IYT Coastal (`allOfAlt`). Badge text and section numbers corrected.
Node: 37 rule cases pass. Old vs new on 4 public profiles: no badge flips. Jack: Master <200GT 39.3 -> 26.7 months (still met), <500GT 18.4 -> 18.3 months, watchkeeping 113. Daniel (demo) watchkeeping 1590 -> 1560. Their dates of birth are private, so age 16 was not run on them.
**Not done:** §4.4(a) Master Unlimited prerequisite list has no Chief Mate Unlimited modules; §5.4 service as Master must be signed by the owner or yacht manager (the testimonial flow asks a captain); the OOW Unlimited route; load line length (the code reads the vessel's length field). Thread 5: §3.6 confirms 3-year validity for Master <500GT module passes (Celestial Navigation 1 year); footnote 7 anchors the EDH 18 months to CoC issue; "while holding" from issue or exam pass is still unstated.

### Shipped 2026-11-05 (v610, same commit) — dashboard as two columns of paired cards
Jack rejected a links-first mockup ("no direction"), asked for research first, then approved eight cards, two per row.
Most important top left: Current vessel + Your next ticket; Certificates + Sea time; Ready for your next job + Your other
records; Navigation + Crew support; Latest from the MCA + Regulations and guidance (added in the same commit). Mockup: `design-concepts/dashboard-cards/`. Replaces the v516 bento (its CSS, JS and theme rules are gone).
- `js/dashboard-snippets.js` rewritten (`render*Card`, all text escaped, fingerprinted so the photo does not flash).
  `css/pages/dashboard.css` DASHBOARD CARDS, tokens `--dash-panel-*`, `--dash-cards-*`. `.dash-panel` is in the box lists in
  typography.css and theme-bridge.css, which give it its fill and hairline. Title classes in type-hierarchy.css.
- dashboard.html loads `navigation-passage.js` again for total NM (removed 2026-08-22). The engine now exports
  `getEarnedAchievementCodes`; the Milestones count is distinct codes.
- Your next ticket shows the engine's own weakest-progress label, so the wording is long and technical. Review it signed in.
- Crew support is static HTML, numbers checked on 2026-11-05. Re-check them now and then. Links only, no Instagram embed.
Tested on a copy of the real page with Jack's live public data plus empty and expired-cert accounts: Dark, Light, phone.
**Not seen signed in.** Payslips, testimonials and public-profile status are private, so only stubs exercised those rows.
Jack's own current Senses record has MMSI 12345678 (v609 flag), and the card shows it until he corrects it.
**Latest from the MCA is live:** the browser asks GOV.UK's public search API at most daily per device (localStorage `seav_mca_notices`,
no cookies or referrer), keeps numbered MGN / MSN / MIN titles with M in the code (fishing-only "(F)" dropped), allows only gov.uk paths, escapes all
of it, and on failure uses the last good copy or a line linking to GOV.UK. CSP `connect-src` allows exactly `https://www.gov.uk/api/search.json`
(vercel.json + netlify.toml). Privacy policy (dated 5 Nov 2026) and record of processing name GOV.UK. Tested live under that policy, plus failure and
hostile replies. Regulations are constants in js/dashboard-snippets.js, links checked 2026-11-05; `FLAG_REGISTRIES` adds the current yacht's registry
for 5 checked flags, others add no row. Malta, Gibraltar and BVI were left out because their sites did not answer the check.
MSN 1858 now links Amendment 2; the sea-time maths was checked against Amendment 1, so it still needs comparing.

### Shipped 2026-11-05 (v609) — shared yacht directory
Jack: a vessel should save to a shared database, keyed by number. `vessel_directory` = facts, one row per hull;
`vessels` stays each crew member's record and gains `directory_id`. Identity: IMO (check digit), then MMSI, then
official number + flag; **name alone never links or creates**. `docs/schema-vessel-directory.sql`, applied and
smoke-tested as the real role: 26 vessels, hash of every old column unchanged, 7 entries from valid IMOs, 9 records
linked, demo account's fake IMOs excluded by the check digit, one flag (Senses MMSI 12345678). Anon 401, advisors 23/23.
- Signed-in members read and add; only admin edits. `created_by` not readable; 20 additions a day (trigger in `private`).
- Form: "Find your yacht" (`js/seav-vessel-finder.js`) copies facts into EMPTY fields once. Later directory edits never
  touch a crew record, so a testimonial keeps the yacht as it was. `SeavAPI.resolveVesselDirectory` on save links or adds,
  and writes differences to `vessel_directory_flags`; failure never blocks the vessel save.
- Admin page: "Yacht directory to review", use their value or keep the directory. Privacy policy and record updated.
- Not linked: records with no number, including 3 name-only Senses. They link when the crew member adds a number or picks it.

### Idea, needs a serious plan first 2026-11-05 — shared passages per yacht (NOTHING BUILT)
Jack: passages logged against each yacht, so a crew member on the same passage can be added by a shipmate, or find it by searching
e.g. Senses. `vessels.directory_id` (v609) is what makes this possible. Yacht history from today only is fine; how history items get
used is not decided. Do not start building without a plan: yacht movements and who was aboard are sensitive, and tagging needs consent.

### Shipped 2026-11-05 (v610) — a history for every yacht
Jack: update from online data, and "a history for each vessel with more and more information". `vessel_directory_history`
(`docs/schema-vessel-directory-history.sql`, applied + smoke-tested): triggers log every addition and change with old value, new
value and source (crew / admin / wikidata); members read, nobody writes directly, no user ids. **Linked crew records fill BLANK
directory fields** (sanity-checked, demo ignored, cannot block a save); they never overwrite. Direction is one way: directory changes
never reach crew records. Wikidata updates applied to Senses, Grace, Kahalani, Stella Maris, Northern Star (list in the .sql). Crew
records still say 59 m on Senses, so their next save raises a review flag. "Yacht history" on the Vessels card, owner only, not on
the public profile. Advisors 23/23. A next step would be yacht pages and more sources.

### Directory seeded 2026-11-05 (DB only, no site change)
Jack asked for a list of superyachts. `docs/data-vessel-directory-seed-wikidata.sql`: Wikidata (CC0), yacht types with a valid
IMO, 24 m and over. New column `vessel_directory.source` ('wikidata', null = from crew). See the header for filters and undo.
Existing entries untouched, so Senses keeps 59 m where Wikidata says 57, Grace 2083 GT where it says 2306. Community data,
details can be stale; the form already asks crew to check. Not used: commercial lists and vessel-tracking sites.

### Ocean strength settled 2026-11-05 — faint everywhere
Jack tried raw (v604), 0.7 (v605, v607), then: "more faint ... it doesnt look very good". Signed-in and
public info pages are now 0.32, the same as the public profile's dark palettes, with v593's fade back.
No tint or filter. Change the strength only when asked; the raw look was tried and rejected.

### Shipped 2026-11-05 (v607) — still wave inside; public pages line up
Jack: the wave should not move in the signed-in area, needs better quality, and all public pages
should line up. `animation: none` on `body.app-page::before`. **img/ocean.jpg is only 1024px**: remade
at 2048 (Lanczos + unsharp, 342 KB, was 113) so it is crisper, but no real detail was added; a truly
sharp wave needs a larger original (none found on this Mac). Public info pages: same untinted 0.7
photo, overlay off, drift kept; titles on the --type-* scale (legal h1 38 -> 20, h2 20 -> 16); login
blue #449cff -> --accent-blue; referee + captain logo 27 -> 120px. **Sign-in and sign-up float on the wave with no card: Jack's deliberate exception** (a card was tried and rejected). Public profile NOT changed.

### Shipped 2026-11-05 (v606)
Profile share panel: "Share a read-only career view with employers" removed (Jack: it made the title row too large).

### Shipped 2026-11-05 (v604 raw, v605 dimmed) — ocean photo at 0.7, no tint or filter
Jack: "remove whatever glass or filter over the ocean", then "Keep it raw", then "dim it a bit". `--seav-ocean-opacity` 0.7 in both themes; change the strength only when asked.
Signed-in pages only: no fade, no tint, no filter. Values to restore are in a comment in
theme-bridge.css. This brings back v593's banding risk (the photo's near-black lower third).

### Shipped 2026-11-05 (v604, same commit) — pop-ups readable in every colour scheme
Jack: the Download CV "coming soon" box was unreadable on his public profile (Pearl Grey). Toasts
had a fixed navy fill while their text is the ink, which flips dark in the light palettes AND in app
Light (1.2:1), so every save message in Light was unreadable too. New `--seav-popup-bg` (+ `-ok`,
`-info`) on toast, page loader, badge tooltip, badge-unlock card and the map note. Photo viewer: white
text always, as its backdrop is dark. **Rule: a pop-up never gets a fixed dark fill with ink text.**

### Shipped 2026-11-05 (v604) — + Add moved next to Search
Jack's ask. Now first in `.nav-right`, wrapped in `.topbar-add`; its links carry `.topbar-add-item`
because layout.css's `.nav-right a[href]` pill rule catches any link there. At <=560px it is a
34px "+" (aria-label Add) and its menu anchors to the bar, or the logo shrinks to nothing at 360px.

### Parked 2026-11-05 — upload a CV and create records from it
Jack: "leave this to a later date". Plan in `docs/product/cv-upload-plan-2026-11-05.md`. Nothing built.

### Shipped 2026-11-05 (v603) — quick action row gone; white + Add
Jack: + Add replaces the dashboard's five buttons (vessel, sea time, certificate, onboard, Build
your CV). Row, its JS and CSS removed; `.dash-bento` offset 283px -> 227px. "Build your CV" now only
lives in the photo menu. + Add text is white in both themes at Jack's ask (2.1:1 on #5bbcff in
Dark, same as `.btn-blue`).

### Shipped 2026-11-05 (v602) — old dashboard back, plus a skippable guide
v601 replaced the dashboard with a next-step home, a menu that grew and a + Add button
(mockup: `design-concepts/green-crew-home/`). Jack, after seeing it: "not sure this is what
i had in mind ... i like the old dashboard"; he wants a guide for green crew that "you can
skip" and "just takes you to the dashboard". **v602 restores dashboard.html, js/dashboard.js,
js/dashboard-snippets.js, js/core.js, topbar.css and the patch script from v600** and removes the
home page. The growing menu went with it: ask before bringing it back. Do not rebuild the
dashboard as a to-do list without asking.
- **+ Add stayed** (Jack asked for it back): on every signed-in page, yacht, time on a yacht,
  certificate and onboard experience go to `dashboard.html?add=<key>` and open the real form
  (`openAdd`, js/dashboard.js); passage and reference go to their pages.
- `js/seav-guide.js`, `css/pages/guide.css`, tokens `--guide-*`, `#guideShell` beside
  `#dashboardShell`. Three steps (name + role; one yacht or certificate or nothing; what to do
  next) with a CV filling in beside them. Skip on steps 1-2; every exit reaches the dashboard.
- Opens by itself when there is no rank, vessel, sea time or held cert, and a fresh profile read
  agrees (a failed load also looks empty). Skip is remembered per device (localStorage
  `seav_guide_skipped`), so it can offer itself once more on another device. Menu foot:
  "New here? Start the guide" -> `dashboard.html?guide=1`, any time.
- The profile save merges onto a fresh row read (it writes every column; 2026-08-07 data loss).
Tested on the real dashboard page with stubbed data: empty account opens, skip, no reopen, finish,
established account not interrupted, link reopens, 390px. Vessel and cert inserts as the real
authenticated role, rolled back (v601). **No real sign-up tried yet.**

### Shipped 2026-11-05 (v600) — miles from linked passages, as an option
Jack: linked passages gave no miles on the testimonial; "an option as it might cause
confusion". Sea Time form, editing an entry with linked passages: "3 linked passages ·
1,430 NM [Use this figure]" (`renderLinkedPassageMiles`, js/seatime.js). The button only
fills `st_miles`; nothing is automatic, a later link never changes a saved figure, a new
entry shows nothing (no id to link to). Passages with no route are named as not counted.
`SeavNavigationPassage.getEntriesDistance` gives navigation.html's same figure.
seatime.html now loads ports / helpers / passage (68 KB) and `navigationAreas`. No
schema change. Tested on a stubbed copy of the real form; not tried signed in.

### Shipped 2026-11-05 (v599) — the title hierarchy on the public profile
Jack: "Yes, apply it". Second block of type-hierarchy.css, both layouts. Sections are
boxes there, so their headings are grey card titles (ink at `--type-card-grey` 0.66, so
it follows the palette); groups and field labels are the palette accent; hero 20/800
(was up to 28); vessel overview name 16/800 (was 21/950). Crew name keeps its larger
size (v548, Jack's ask). Measured on live anon data, Current and Modern, all 5 palettes:
one size per level, lowest contrast 5.4:1. jack-sorrell's saved choice was already
Modern + Pearl Grey, so the picker works.

### Shipped 2026-11-05 (v598) — one title hierarchy on signed-in pages
Jack: dashboard card titles "very small and grey", titles differ page to page;
"white for the big titles, grey for the card titles and maybe blue for the inner
card titles". New `css/core/type-hierarchy.css` (after the themes, before focus.css)
and `--type-*` tokens: **page 20/800 white, section on the wave 16/700 white, card
14/700 grey (`--bridge-caption`), record name 14/800 white, inner title and field
label 14/700 blue, KPI caption 12/700 blue (was 10px).** New titles: add the class to
a list there; do not set a title's size or colour in a page stylesheet. Record names
stay white under the field-label rule even though they sit inside cards.
**Not changed:** public info pages, modals, and the existing `--font-*` tokens (other pages read them). Measured on 14 harness pages in Dark and Light: one value per level.
Harness has little record data, so most record rows were NOT rendered: check signed in.

### Shipped 2026-11-05 (v597) — Profile photo row one third / two thirds
Jack: the photo box took half the row. `.profile-banner` is now 1fr / 2fr; the four
fields stay 2 x 2. From 1001-1100px wide the photo's text drops under the photo
(`--profile-photo-text-min` 140px), which leaves empty room under the fields there.
<=900px still stacks as before. Measured on the harness at 390-1440: 33% from
1001px up, no sideways scroll. Not seen signed in.

### Shipped 2026-11-05 (v596) — same wave in Dark and Light; only boxes change
Jack: the wave the same in both themes with no filter, titles on it white in
both, only the boxes change. Works because the page behind the boxes is now navy
in Light too (Light no longer sets `--bridge-bg`). Ocean is opacity 0.32 in both,
`filter: none`, and the navy tint gradient over the photo is gone (theme-bridge.css),
so the wave is visibly stronger in Dark as well. **Reverses the v593 softened Light
wave.** Text directly on the wave keeps white via the list in theme-light.css: a
NEW heading or note placed on the wave must be added there. Worst case on the
brightest photo pixel in the title zone: white 8.8:1, section notes about 4.4:1, blue
links 3.7-4.2:1. 14 harness pages in Light, 379 text items: nothing under 3:1 caused by this
(the white-on-blue button, the faint copyright and the dimmed Coming Soon were
already like that). Not seen signed in.

### Shipped 2026-11-05 (v595) — optional "Modern" public profile layout
Jack: "the current one to stay exactly like it is, but have the option to choose
something more modern ... default is the current layout". A movable, modular page
was raised and deferred by him as a bigger project. He picked **Bento + Timeline**
from the four previews.
- New column `profile.public_layout` (`current` default | `modern`), read only
  through `get_public_profile()` like `public_theme`, no direct anon grant.
  `docs/schema-profile-public-layout.sql`, applied and smoke-tested: all 15 rows
  on `current`, every old column unchanged (hash match), owner write works as the
  real `authenticated` role, another user's row 0 rows, bad value refused, RPC ACL
  restored, security advisors 23/23. `testPublicThemeRpc` now covers it.
- Picker under the colours in Profile settings (`initPublicLayout`,
  `SeavAPI.savePublicLayout`). `?layout=modern` / `?layout=current` previews on any
  profile without saving; Share strips it.
- `js/public-profile-modern.js` MOVES the existing sections, it does not render
  copies, so records cannot differ between layouts. It moves them BEFORE they
  render, because Leaflet measures its container when it paints. New tile data
  (`#ppmMe`, `#ppmYacht`, role strip) uses textContent only.
- `css/pages/public-profile-modern.css`: every rule gated on
  `html[data-pp-layout="modern"]`, colours from `--ppt-*`. Timeline is
  single-sided, NOT alternating as in the preview: an open vessel needs the width.
- Verified: Current has no attribute, no moved nodes, and 0 elements change with
  the new sheet off (1,682 compared; the only diff is the ocean's own drift). Modern
  on live anon data at 1280 and 500 wide (two profiles, 390 no sideways scroll),
  all five palettes 6:1 or better on tile text. **Not seen signed in:** the picker
  has not been clicked; the write path was tested in SQL only.

### v594 — every modal matches; roomier Search box (2026-11-03)
Jack: "make sure the modals all match", then "the search tab where you
write is too small, the row is too narrow and the writing barely fits".
- **Modal audit** (harnesses of the 11 pages with modals + the 3 shared
  ones, every modal opened, computed styles compared, both themes; 17
  distinct modals). Already identical: card, header band, title, labels,
  fields, Save bar, Save / Cancel, close button. Fixed (theme-bridge.css,
  Quiet navy block): header icon was in 10 page colours -> caption grey;
  the header's 3px page-colour top stripe (`inset 0 3px 0
  var(--modal-accent)` in modals.css) removed; three note styles
  (.modal-intro 0.62, note / footnote 0.64 at 500, date hint 600) -> the
  muted token at the body weight. modals.css: the contact modal's
  `.modal-info-box--link` is an <a> and showed browser link blue
  (rgb(0,0,238)) -> `color: inherit`. Re-measured: one value per
  property in both themes. Deliberate differences left: the wide (660px)
  long-form modals, the compact date-triplet selects. The
  `modal-card--<colour>` classes are now inert under the theme (their
  `--modal-accent` only fed the icon and stripe).
- **Search**: the input was 19px tall in a 53px row at 14px. Now
  `--seav-search-input-height` 32px, `--seav-search-input-size` 16px
  (also stops iOS zooming on focus), `--seav-search-field-pad` 14px 20px.
  Gotcha: typography.css pins input font-size with !important at 0,2,1
  (its `:not(.legal-topbar *, ...)` adds a class), so the override is
  `.seav-search .seav-search-field .seav-search-input` + !important.
  Checked at 1280 and 375px.
- **Notification panel** (Jack: "dark when opened in the light page"):
  `.notif-bell-panel` (layout.css) was `var(--navy-900)`, which no theme
  flips. Now `--seav-menu-bg` + `--seav-menu-shadow` like the menu,
  account and Search panels: white in Light, the menu navy in Dark (was a
  lighter #1d3350). The only other `--navy-*` background is the reset.css
  body, which both themes override. Checked open with sample warning /
  expired items in both themes.

### v593 — background no longer bands dark / light while scrolling (2026-11-03)
Jack: "when I scroll down it changes between the dark and white but only
in the background ... it is currently broken up", and the Light wave
"slightly darker". Cause: ocean.jpg is a bright breaking wave over a
near-black bottom third; `cover` on the fixed layer laid that black band
across the lower screen, so the gaps between scrolling panels flicked
between foam and black (worst in Light). Fix (theme-bridge.css, app
pages): photo anchored `center top`, lower part faded out with a
`mask-image` gradient (solid to 40%, gone by 92%), filter via
`--seav-ocean-filter`. Light: opacity 0.16 -> 0.24, filter
`saturate(0.9) contrast(0.8)` so foam is not white patches. Public
profile `.ocean` gets the same anchor + fade; light palettes 0.14 -> 0.22
with the same softening. Checked on a lengthened dashboard harness at
top / middle / bottom in both themes, 375px phone in Light, and the real
public profile scrolled 1800px in Pearl Grey and Sea-V Original.

### v592 — public profile in the new style, with five crew palettes (2026-11-03)
Jack: the public profile "is the old style ... match the current new style,
and have options for colors ... like a personalised cv". Approved from a
live preview of all five ("Yes, build all five").
- **Look** (`css/pages/public-profile-themes.css`, imported after
  theme-light.css, gated on `html:has(> body.public-profile-page)`): the
  frosted ladder (`--pp-depth-*`, `--pp-glass-*`) and the glass tokens
  become solid palette surfaces, no blur, no card shadows, faint ocean +
  pp-wave, accent on icons / snapshot edges / Download CV.
  `generate-bridge-corners.mjs` now covers public-profile.css too (scope
  gained `body.public-profile-page`; 320 selectors) — the themes file
  defines `--bridge-radius: 4px` there. **This reverses the v551 frosted
  glass and the "public profile deliberately NOT in scope" note in v583.**
- **Palettes** = the CV generator's names: seav (default) / ocean-blue /
  night-watch (dark), simple-green / pearl-grey (light — ink flips via
  `--ppt-ink`, secondary-text alphas raised). `<html data-pp-theme>` is set
  by `applyPublicTheme()` in public-profile.js; unknown -> seav.
- **DB, LIVE** (`docs/schema-profile-public-theme.sql`, applied in v591):
  `profile.public_theme` text not null default 'seav' + check of the five
  ids; `get_public_profile` DROP + CREATE with the extra column, PUBLIC
  execute revoked and the exact old ACL restored (anon / authenticated /
  service_role). No direct anon column grant — the RPC is the only public
  path. Smoke test: old RPC fields byte-identical, private fields absent,
  anon table read 401, write -> anon sees it -> 'hot-pink' rejected by the
  check -> reverted, 15/15 rows default, advisors 23 -> 23.
  `testPublicThemeRpc` added to test-supabase step 1 (passes).
- **Picker**: Profile settings -> Public profile panel (expanded) ->
  "Colours on your public profile", five radio swatches (keyboard
  arrows, focus ring). Saved on its own by `SeavAPI.savePublicTheme`
  (single-column update + `SeavState.updateProfile`), outside
  #profileForm so keep() is never involved. `mapProfileToSupabase` only
  sends public_theme when supplied, so partial saves never reset it.
  `public_theme` added to OWNER_PROFILE_COLUMNS. Verified: the real
  `initPublicTheme` against stubs (sync, save, failed save reverts +
  error toast); the picker on a profile.html harness in both themes.
- **Contrast**: a 4.5:1 sweep of the real public profile (live anon data,
  all details open) in every palette is clean. Found + fixed on the way:
  `reset.css` body text was `var(--white)` (the one literal white token)
  -> ink; pastel status text (valid-pill mint, gold labels, amber /
  orange / coral icons) gets darker equivalents in EVERY light look —
  app Light and the light palettes share one rule in theme-light.css
  (`--light-status-*`); app Light secondary text raised to match.
- Dark app pages re-diffed against the pre-conversion copy: only the new
  switch + the ocean differ.
- Phone: Pearl Grey at 375px, no sideways scroll (other palettes share
  the layout). Not done: the share card (seav-share.js) does not follow
  the palette; the Download CV button is still the v542 placeholder toast.

### v586–v587 — dead code removed (Jack: "review all dead code")
Two read-only audits (JS/HTML, CSS), then removal. Already in v586 (Jack
committed mid-way): `js/navigation-routing.js` deleted (no caller since v530)
and its tags on navigation / public profile; dashboard's duplicate topojson /
ports / helpers / passage / routing tags — cause was patch-html-scripts.mjs
re-inserting the block because it tested for navigation-passage.js, now keyed
on navigation-helpers.js; core.js `renderPublicTopbar` (no page uses
data-topbar="public"), the sidebar-achievements / dashboard-in-progress
renderers and their listeners (their mounts exist on no page).
**Bug fixed on the way:** topbar Search never listed PAGES since v565 — it
read `#sidebarMount a.dash-link`, which is empty; now `#topbarMenuPanel`.
**DB, LIVE:** `profile.schengen_stays` dropped
(`docs/schema-drop-profile-schengen-stays.sql`; 0/15 rows held data; owner
read + anon public profile checked, advisors 23/23), schengen probe removed
from test-supabase.
v587: 20 unused JS helpers (`getEmpty*Entry` x12, `computeMasterSeaService`,
`getVesselHistory`/`getCurrentVesselIndex`, `renderMandatoryCertDetailHtml`,
`listBadges`, `buildHobbyRow`, `getCountryByName`, `buildVesselHighlights`);
the always-hidden old `.dashboard-shell-head` on public-profile.html and the
JS that filled it; 268 CSS selectors (225 whole rules, ~1,800 lines across
24 sheets) whose class names appear in no .html / js / edge function — a
selector is only cut when it REQUIRES such a class (`:not()` args never
count; dead args inside `:is()/:where()` are pruned, the rest kept; names
built at runtime like `pp-snap--${}` are protected by a prefix check);
33 unused tokens in variables.css; corners regenerated (320 -> 296).
Kept on purpose: `#sidebarMount` divs (they gate wireLogout /
wireSidebarPublicProfile), `wireDragDrop`, navigation-passage.js,
img/hero.jpg and img/logo-email.png (may be used by Supabase email
templates — check the dashboard before deleting). Public profile checked
locally with live data after the cut.

### v574 — 48 skills & qualities, grouped
Jack: "add more skills that would be relevant to yachting". CREW_QUALITIES
grew 16 -> 48 in five CREW_QUALITY_GROUPS (Working style, Physical &
outdoors, Deck & practical, Guest & hospitality, Tech & admin); the picker
shows the group headings. All 16 original keys kept (values are stored —
never rename/remove one; labels may change). Still max 4 per item (raising
it needs a migration: the DB checks are <= 4). Every crew-facing label is
now "Skills & qualities" (forms, page strip, public profile, CV generator
group, CV / Word heading "Skills & Qualities").

### v575 — West Palm Beach on the navigation port list
USA port added so a passage to/from there can pick the name instead of a
custom pin.

### v572 — the "personal side": interests, qualities, land-based experience
Jack (2026-10-05): not "new crew" framing — "something that allows them to
show a personal side ... hobbies like pictures, achievements within the
hobbies but self declared (ultra marathon completed, hiked Kilimanjaro)"
and "skills and qualities that would cross over with yachting ... working
in a team, hard labour or long hours, heavy lifting". A first mock ("What I
bring", "New to yachting" pill, dashboard card) was REJECTED as singling
people out; v2 (this) approved "i love it, build it".
- **DB, LIVE** (`docs/schema-personal-side-land-experience.sql`, applied +
  smoke-tested, advisors 23/23, test-supabase covers it):
  hobbies_interests + `years` (0-80), `highlights` jsonb [{title,year}]
  <=8, `qualities` jsonb <=4; specialist_qualifications + `qualities`; new
  table `land_experiences` (role, employer, location, date_from/to,
  is_current, description, qualities, attachment) — owner RLS, anon reads
  public_enabled owners, `attachment` (reference letter) NOT granted; new
  private bucket `land-experience-files` with FOLDER-ONLY policies (does
  not copy the older buckets' path-planting branch, thread 9).
- `CREW_QUALITIES` (16 fixed values, seav-data.js) + `normalizeQualities`,
  `normalizeHighlights`, `collectCrewQualities`, `normalizeCategoryValue`
  (fixes categories saved as both "sport_fitness" and "Sport & fitness" —
  applied in the mappers on read).
- New `js/seav-qualities.js` (picker max 4, tags, summary strip,
  renderStateSummary) + `css/components/qualities.css`; tokens
  `--seav-quality-*`, `--seav-highlight-*`, `--pp-interest-*`. Tags are
  <small> (typography.css forces span to 14px).
- Hobbies page: "Years doing it" replaced the start/end date fields (old
  dates kept on save), highlights editor (+ Add a highlight, max 8,
  "Self-declared"), qualities; cards show them; KPI "Highlights"; intro copy
  no longer mentions "just starting out".
- Specialist page: qualities in the form and on cards; Qualities strip.
- **Land-Based Experience page built** (land-experience.html / .js / .css):
  reuses the `.sq-*` structure so the typography.css glass levels apply;
  `.le-shell` swaps the accent to the coral confirmed 2026-08-02
  (`--page-land-experience` #ff7a5c — already existed). Menu item is live
  (was "Coming soon"); search covers land roles; state/api/mappers/
  USER_STORAGE_BUCKETS/test lists all wired (key LAND_EXPERIENCES).
- Public profile: "Qualities" card (counts across published interests,
  quals and land roles; hidden when empty); "Interests & Achievements"
  (renamed) as photo-led cards — up to 3 photos opening the shared viewer,
  years, highlights, qualities; specialist rows show quality tags; new
  "Land-Based Experience" section (hidden for visitors when empty).
- **On the CV too — v573** (Jack: "yeah why not, use the current layout to be able
  to tick to show or not"): new CV generator groups **Land-based
  experience** (switch `showLand` + tick per role) and **Qualities**
  (switch `showQualities` + tick per quality, from `collectCrewQualities`
  over the CV source), plus a "Show highlights under each interest" switch
  (`showHobbyHighlights`) in Hobbies. CHOICE_GROUPS gained "qualities" and
  "land". `doc.hobbies` items are now {title, highlights[]} (render + docx
  still accept plain strings). Preview: sidebar "Qualities" block after
  Other Qualifications, highlights as italic lines under each interest,
  main-column "Land-Based Experience" after Yachting Experience (same job
  layout). Word export mirrors all three. Verified in node (model, render,
  docx via a fake JSZip: 13/13) and on a harness of the real generator.
  Dashboard snippets unchanged.
Verified on harnesses of the real pages (stubbed data): hobbies render +
form (highlight add/remove keeps typing, 5th quality refused, saved
payload), land page (render, current role first, "still work here",
save), public sections at 350px (no overflow after fixing highlight wrap
+ tag size) and 1280px (240px photo column).

### v570 — CV generator guides crew to fill empty sections
Jack: most crew will use the (free) CV generator and need sending to
where the information is added. Every empty settings group now shows a
short line + a button to the page that fills it (Add a vessel /
certificates / specialist qualifications / a reference / hobbies &
interests, Log a passage, See your milestones), same tab — the draft is
saved to the account. Select all / none hide on an empty list. Personal
info lists the profile fields the CV prints that are blank (name, rank,
photo, phone, email, location, date of birth, nationality, availability)
with "Complete your profile". An empty group's count pill turns blue
(`.cvgen-group.is-empty`) so the gap shows with the group closed.
`GROUP_EMPTY` / `VESSEL_ADD` / `PERSONAL_FIELDS` in cv-generator.js.
Verified on a harness of the real page: all 8 prompts + links on an empty
account, and they clear (counts return) once data exists.

### v569 — "Awards" -> "Achievements" (Jack, 2026-10-03)
Every place crew see the word: the per-vessel group on the public profile,
the public Vessels and Milestones notes, the Milestones page heading
("Seafarer Achievements"), the empty-state text in core.js, and the CV
generator group ("Milestones & achievements"). Internal names stay
(`buildAwardTile`, `getAwardTreatment`, `--award-*`, the
`vessel-linked-section-group--awards` class, `achSeafarerAwardsGrid`).

### v568 — SEA addendums (Simon's other admin suggestion)
"Allow multiple files ... so addendums to SEA can be added." The main SEA
stays ONE file (`vessels.sea_attachment`); addendums are a new private list
`vessels.sea_addendums` (jsonb array, check <= 10, no anon grant, not in
PUBLIC_ARRAY_COLUMNS; `docs/schema-vessels-sea-addendums.sql`, applied +
smoke-tested, advisors 23/23, probed by test-supabase). Each file keeps a
`label` (default = file name). In `ENTITY_FILE_FIELDS.vessels` as an
`isArray` field, so signing and whole-vessel delete cleanup come free.
- Form (vessels.html, under the SEA field): a row per addendum = name input
  + file name + Remove; "Add addendum" (multiple, drag-and-drop, PDF / Word
  / images). New files upload on Save (`buildSeaAddendums`); removed saved
  files are deleted from storage AFTER the row saves, via new
  `SeavAPI.removeStoredFiles`. `sea_addendums` had to be added to the
  hand-written vesselData whitelist in the submit handler (same trap as
  contract_type).
- Card: "Addendums" links under View document, by name.
- seav-upload's drop hint now says "files" (not "photos") for a multiple
  input that takes non-images.
- Verified on a harness of the real vessels page (stubbed storage): card
  links, add 2 / remove 1 / rename / save -> 2 uploads, 1 storage delete
  after save, SEA untouched, stored shape has label and no signed url;
  390px no sideways scroll. Not yet tried with real uploads.

### In progress 2026-09-28 — public profile redesign (design stage, NO code yet)
Jack found the public profile "boring and bland". Design canvas (private, Jack's
account): https://claude.ai/artifact/Mw2fZsYB1ZtLCvtb1x3mJq — it opens on
**v3** (`Profile3.dc.html` + `ProfilePhone3.dc.html`, 2026-09-29), built on v2
("getting there … starting to look good"). Continue from v3. v3 changes, all
Jack's asks: the ocean photo is ALWAYS the real `ocean.jpg`, **no colour
filter on any theme**; the **coloured section icons are back** (sidebar icons
from `js/core.js` in their `--page-*` colours, each section card bordered in
its page colour at 0.3); the layout stays close to the current page all the
way down; and Vessels became a **Career timeline** — a role-progression strip
(first year each `vessel_role` was held: Deckhand 2010 -> Lead Deckhand 2014
-> Bosun 2015 -> Chief Officer 2022) above a vertical timeline (start year +
node on the left, vessel card with its role pill on the right), linked
groups (Tenders / Onboard experience / References / Milestones) with their
own icons and colours under each yacht. The pages are generated from live
anon data by `build_profile3.py` + `profile3_template.html` in the session
scratchpad (not in the repo).
**2026-09-29, Jack: "render me the exact replica of the current public profile
with no color options, we can then build from there".** The canvas now opens
on `Current.dc.html` (+ `CurrentPhone.dc.html`): the live page's rendered DOM
(anon data for jack-sorrell, scripts/on* handlers stripped) with ALL 50 site
stylesheets + leaflet.css bundled into one uploaded CSS asset, `body.X`
selectors rewritten to `div.X` (same specificity; the wrapper div carries
`public-page public-profile-page`), and every signed image / map tile /
badge re-hosted as a canvas asset. Measured against the live page at 1280px:
all ten section boxes identical to the pixel, 30/30 images load. Static —
the page's JS (collapsibles beyond native `<details>`, "show more", the live
map) does not run on the canvas. **This replica is the new starting point;
v1-v3 are reference only.**
**Step 3 APPROVED by Jack 2026-09-29 ("i love it") — build this top for real.**
Canvas boards `Wave3.dc.html` / `WavePhone3.dc.html` (steps built as copies:
Current -> Wave -> Wave2 -> Wave3, each kept for comparison). Spec:
- **No topbar** (About / Privacy / "Create yours" removed from the top).
- **Wave band** at the very top: the real `img/ocean.jpg`, NO colour filter,
  `object-position: center 72%` (darker water behind the logo),
  `clamp(230px, 22vw, 290px)` tall, bottom edge faded with a CSS
  `mask-image` gradient (transparency, not a colour overlay) into the page's
  existing fixed ocean background. It is an absolutely positioned layer
  behind `<main>`; no shading panels anywhere.
- The logo row + heading live INSIDE `.public-profile-main`, before `#ppShell`,
  so they share the card's width/left edge at every breakpoint (a separate
  banner container drifted on phones).
- Row 1: logo (plain, left) | right: "Share profile" (outline pill) + "Download
  CV" (solid #5bbcff pill, dark text). **Phone: Share becomes a 44px round
  icon button with aria-label** so all three fit one line.
- Row 2, just above the card: "PUBLIC PROFILE" (12px, 800, #5bbcff,
  letter-spaced) / **"<rank> · <current vessel>"** h1 (clamp 22-28px, 800) /
  chips: availability, location, nationality (blue-tinted outline pills).
  Replaces the old `.dashboard-shell-head` ("Jack Sorrell — public profile" +
  subtitle), which repeated the name shown in the card.
- The rest of the page is unchanged from live.
**Open decision before building "Download CV":** generate live from the
profile, or only offer a CV the crew member has published — recommended the
latter so a half-finished CV never reaches an employer. "Share profile"
reuses `SeavShare.shareProfile`.
Decisions so far (all Jack's):
- **Keep the current page's structure.** Everything hangs off a vessel: each
  vessel card (real photo, role, dates, duration) opens to its overview
  (specs grid + "Experience onboard" text) and then its linked groups in the
  site's section colours — Tenders green, Onboard experience coral, References
  purple, Milestones amber — hidden when empty, as today. v1 (new layout,
  alternating colour bands, big display type) was rejected as "messy".
- **Crew photo must show** (ringed avatar on the profile card, which overlaps
  a themed wave banner). **Site font only** (system stack, 600/800) — no web
  fonts. **Real logo** `img/logo.png` on every theme, never tinted.
- **No "depth" metaphor** (no metres, abyss, glow dots) — it makes no sense
  in non-blue themes.
- **Themes, CV-generator style, crew choose their own.** Nine curated
  palettes (no free colour picker): Deck = the five CV schemes (Sea-V
  Original, Ocean Blue, Simple Green, Pearl Grey, Night Watch — same names
  and swatches as `CV_TEMPLATES`), Interior = Champagne, Rosé, Linen, Orchid.
  A theme changes ONLY the accent colour and the deep background hue (the
  wave-photo tint was dropped in v3 — Jack wants the real photo always);
  every theme is a dark, professional variant. Layout never changes per theme. Palette values
  are in `Profile2.dc.html`'s `themes()`.
Agreed build plan once the design is signed off: (1) new look on
`public-profile.html`, default theme only, behind a preview link
(`?look=new`) to compare with real data before switching; (2) the other
themes + a `public_theme` profile column (migration, anon grant,
PUBLIC_ARRAY_COLUMNS, smoke test) + picker on the Profile page (mock:
`Picker.dc.html`); (3) optional "use my current yacht's photo for the
waves", and the share card matching the theme.
Parked ideas: admin-only Claude integration via an edge function gated on
`is_admin()` (Jack: "shelf this for now"); green-crew steps 1b-4 (flatten
box-in-box nesting, menu that grows with the user, dashboard as a to-do,
first-run setup) and the dashboard header / quick-action inconsistencies.

## Open threads
1. ~~Rotate the Resend API key~~ — **DECLINED by Jack, 2026-09-20. Do not
   raise it again.** The key ("SEA-V Supabase SMTP") stays as it is, despite
   having been visible in full in a chat screenshot around 2026-08-16. Risk
   accepted: whoever holds it can send mail as the verified `sea-v.com` domain,
   which matters chiefly because SEA-V trains crew to expect exactly such a
   mail from `verify@sea-v.com`. If it is ever revisited, the key is shared by
   BOTH Supabase Auth SMTP settings and Edge Functions → Secrets, and updating
   only one silently breaks the other.
2. ~~`certificates.attachment` is readable by `anon`~~ — **CLOSED 2026-09-18.**
   `docs/schema-certificates-anon-column-hardening.sql`, applied as
   `revoke_anon_certificates_private_columns`. Exposure at time of fix: 53 cert
   rows on public profiles, 39 with an `attachment` path and 49 with a
   `certificate_number`. Re-scoped anon to the 11 columns `js/api.js` actually
   requests; no UI change (the public profile never linked the file).
3. ~~Remove the obsolete diagnostic logging from the edge function~~ —
   **CLOSED 2026-09-18.** All four `console.log` calls removed from
   `supabase/functions/reference-verification/index.ts`, which now matches the
   deployed v5 byte for byte. No redeploy needed — the logging was never live.
4. ~~`chief_mate_3000gt_eligible` is labelled "Eligible"~~ — **DECIDED
   2026-09-20: leave as is.** Note the original diagnosis was wrong: the
   trigger does NOT check sea time only. `computeChiefMate3000Eligibility`
   returns `oowMet && yachtmasterOceanHeld`, and the Yachtmaster Ocean check
   has been there since v390 (2026-08-04), twelve days before the thread was
   written. The real mismatch is scale: the trigger checks 2 things while
   `MILESTONE_PREREQUISITES` renders 14 rows beneath it, and `oowMet` accepts
   OOW **sea time alone** while the prerequisite rows resolve from saved
   CERTIFICATES — so the badge can read "Eligible" above an unmet
   "OOW Yachts <3000GT" row. Jack accepts this; the badge description already
   states ancillary courses and ENG1 are outstanding. Do not "fix" it without
   asking again.
5. **Questions for the MCA, blocking further prerequisite work:** the EDH
   18-month rule anchors to CoC issue per one source and the oral exam per
   another; whether "while holding" runs from certificate issue or exam pass
   date; whether the Master module pass certificates carry the OOW modules'
   3-year validity.
6. **Tier 2 geographic milestones need definitions before they can be derived.**
   A spike over the 50 real passages proved proximity over-detects — five
   passages sat in a box around the Panama Canal, only three transited it. A
   both-ends test fixes canals; Cape Horn needs Jack's definition of
   "rounding". Until then they stay manual.
7. ~~Stale claims in `SEA-V-Known-Gaps-Tracker`~~ — **CLOSED 2026-09-20.**
   Full verification pass written into the file. Two body rows were wrong and
   are now corrected in place: the engine-kW claim (corrected in its appendix
   on 2026-08-18 but left standing in the roadmap table — an appendix
   correction does not fix a body row), and the whole **Reference
   verification** section, which said the edge function was not deployed and
   recommended shipping with a manual share-link flow that no longer exists.
   Confirmed still open: `certificate_catalog` broad grants (RLS denies them;
   TRUNCATE escapes RLS but `anon` is NOLOGIN and PostgREST exposes no
   TRUNCATE, so unreachable), the zero-policy token table, `pg_net`, and the
   ten SECURITY DEFINER RPCs. The 53 orphaned `achievements` rows were deleted
   in v525. Drift: unused indexes are **8**, not 7, and the per-table split
   in the old row is backwards.
8. `auth_leaked_password_protection` — **cannot be settled from code.** Absent
   from the security advisor on 2026-09-20, which suggests enabled, but it is a
   GoTrue setting: not queryable by SQL or the Supabase MCP. Needs one look at
   Authentication → Policies in the dashboard. Grouped with thread 1 as the
   dashboard-only work.

9. **Rest of the 2026-09-26 audit — re-checked 2026-11-03 (v590).**
   Fixed: storage path-planting + email rate limit (v579), dead routing
   script (v586), Master Unlimited pre-cert days (v572), end-date counting
   (v571), muted contrast (v539), payslip currencies, overlapping
   contracts, navigation_areas / tenders anon column scope (all v590).
   Not a bug: yard uncapped on the 36 months (MSN 1858). Standby: kept
   per entry + form note (see v590). CSP narrowed + scripts pinned
   with SRI (v590; unsafe-eval kept for heic2any, unsafe-inline until the
   inline scripts move to files). Focus rings + modal focus
   handling (v590). **Still open:** typography.css forces 14px
   so `--font-label` 11px can never apply (fold into the redesign).

10. **Public profile colours "don't match the private section"** (Jack,
   2026-09-27, parked by him). Not yet pinned down. Measured the live
   public profile: it reuses the private classes, and public-profile.css
   copies each page accent on purpose (e.g. Tenders group border =
   tenders.css shell green). Known differences: public shell border is blue
   while each private shell uses its page accent; public per-vessel groups
   have COLOURED borders while private vessel groups are neutral with a
   coloured dot (Jack's own 2026-08-05 call). The private pages need a
   login to measure. Next step: Jack signs in to the browser pane, or names
   the specific cards/dropdowns.

Two reviewed documents live in `Sea-V Structure/02 Product Documentation/`:
`SEA-V-OUTSTANDING-2026-08-16.md` (every item tagged done / stale / open /
new / needs-you) and `SEA-V-Milestone-Prerequisites-Spec-2026-08-16.md`
(per-tier prerequisites with source confidence markers).

## Working agreement — keep token cost down
The previous chat cost a fortune. Cause: one enormous thread, plus browser
automation dumping whole pages and screenshots into context. Rules:
- **Start a new chat per task.** This file is the handoff; update it at the end
  of a session instead of carrying history forward.
- Read only the files a task needs. Never bulk-read `js/` — it's ~60 modules.
- Use `grep`/`rg` to locate code before opening a file.
- Avoid browser automation unless a bug is genuinely only reproducible in the UI.
  Prefer reading the code, or curling the endpoint.
- Paste error text rather than screenshots where possible; images cost far more.
- Skip the full-repo tour at the start of a session — this file replaces it.
