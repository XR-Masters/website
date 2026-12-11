# Claude session log -- 10-11 December 2026

Branch `panel/wp-block-post-editor`. Everything done in this session, with
reason and evidence. Commit chain: `e4cba12` (ChatGPT's last state) ->
`4828f46` -> `0fa8927` -> `bc57657` -> `77fc9ce` -> `185d889` -> `fdbe9ba` ->
`e1dbd2f` -> `HEAD`. All pushed and deployed to Railway; last deploy SUCCESS.

---

## 1. Nav dropdown was duplicating itself on every build (bug)

**Symptom:** Two `<ul id="xrm-solutions">` could appear on the same page (same id twice).

**Root cause:** An `id` had been added to the menu `<ul>` but `MENU_RE` in
`tools/lib/nav.js` was still searching for the literal string
`<ul class="xrm-sol-menu">`. Because `strip()` could no longer find the old
element, every build appended another menu. It was invisible in production
because Railway builds in a clean checkout; a local rebuild + commit would have
written a double menu to every page.

**Fix:** The pattern no longer looks at the `<ul>` attributes:
`/<ul\b[^>]*class="xrm-sol-menu"[^>]*>[\s\S]*?<\/ul>/g`.

**Evidence:** Two consecutive `node tools/build.js` runs -> `cmp` shows no
difference (byte-idempotent). The "idempotent" test in `tests/nav.test.js`
keeps this contract.

**Lesson:** Every injection into `site/` must have a marker and a `strip()` that
reverses it; if the marker format changes, the strip must change with it.

---

## 2. site/ folder structure -- URLs unchanged

**Request (board, "GITHUB da FOLDER yapisi"):** NEWS, SOLUTIONS, PROJECTS, FORMS
folders under `site/`; alongside single HTML files. User decision: **URLs must
not change.**

**New layout vs. address (unchanged):**

| File | Address |
|---|---|
| `site/news/<slug>/index.html` | `/<slug>/` |
| `site/news/index.html` | `/news/` |
| `site/projects/<slug>/index.html` | `/xperiences/<slug>/` |
| `site/projects/index.html` | `/projects/` |
| `site/solutions/<slug>/index.html` | `/solution/<slug>/` |
| `site/forms/contact-us.html` | `/contact-us/` |
| `site/about-us.html` (and other single pages) | `/about-us/` |

The root now holds **4 folders + single .html files + WordPress infrastructure**
(wp-content, wp-includes, assets, cdn-cgi) instead of 229 folders.

**New core module `tools/lib/paths.js`** -- the file's *location* and its
*address* are separated:
- `fileCandidates(url)` -> files to try in order for a request (section list ->
  plain page -> form page -> blog post). The first one that exists wins; disk
  access belongs to the caller.
- `fileRelToUrl(rel)` -> canonical address from a file (used by sitemap and
  audit).
- `canonicalRedirect(url)` -> **301** from a secondary address like
  `/news/<slug>/` to the canonical one (avoid duplicate content).

**Files touched:** `content-types.js` (each type gets `fileDir`; `sitePath` =
URL, untouched), `build.js` (writes pages to `fileDir`, scans legacy index
from there), `dev-server.js` (request resolution + `/site/`-prefixed panel
preview links + 301), `sitemap.js` (writes canonical address),
`extract-templates.js` (source folders).

**Migration:** `tools/restructure-site.mjs` -- 284 moves, all via `git mv`
(history preserved), **no files deleted**.

**Verification:**
- `tools/url-map.mjs` -- URL to content fingerprint before/after the move:
  **289 addresses, 0 lost, 0 new, 0 content differences**.
- `tools/crawl-check.mjs` -- real server check of every address: **289 pages +
  275 canonical redirects**, 0 errors; every page's `<title>` matches the
  expected file (no wrong file served).
- `tests/paths.test.js` -- 9 tests, binding the mapping to the contract.

**Leftover from restructure (found later):** `extract-templates.js` was still
looking in `site/`, `site/solution`, and `site/xperiences` and crashing. Folders
fixed; source selection also hardened: if no suitable page exists in the largest
CSS cluster it now searches all pages.

---

## 3. Forms -- API address from config

- `config/forms.json`: `endpoint` + `redirect`. **Repo is public**, so the real
  address is not written to the file; if `FORMS_ENDPOINT` is set in Railway it
  takes precedence.
- `tools/lib/forms.js`: `formsConfig()`, `safeEndpoint()` (only https or an
  in-site path -- F4 scheme allowlist), `injectFormAction()` (idempotent; adds
  action/method to `<form>` plus a hidden field identifying which form it came
  from).
- `build.js` wires up form pages; **if the address is empty the page is not
  touched**.
- No JS: plain HTML POST (Rocket "delay JS" would silently kill a JS form).
- `tests/forms.test.js` -- 6 tests.

**Open:** Newsletter and Become a Tester pages do not exist yet; only Contact Us
is present.

---

## 4. Panel: "Draft" -> "Drafts"

`panel/index.html` in two places (left-column button + list heading).

---

## 5. Solutions editor: free canvas (bucket) -- added, then removed

**First (by request):** n8n-style free canvas -- blocks stay where they are
dropped, position stored as `props.pos = {x,y,w,h}` relative to a 1200 px
design width, converted to percentages on publish. Zoom added on top (35-250%,
the point under the cursor stays fixed), left-drag to pan, double-click to
100%, percentage badge added.

**Then (owner's decision):** "remove this bucket feature, make it like a normal
blog post panel; keep the banners and 3 templates."

**Removed:** `isFree`, `ensurePos`, `addBlockAtPos`, `moveBlockToPos`,
`canvasNeededHeight`, `startFreeDrag`, zoom/pan block (`setZoom`, `canvasZoom`,
`zoomOf`), drag handle (grip), grid background, zoom badge, canvas-specific CSS;
on the publish side: `xb-canvas`/`xb-abs` absolute positioning, `HERO_H` offset,
and the `.xrm-sol-body:has(.xb-canvas)` width rule.

**Kept:** blue banner preview and three templates. Templates are now **block
order**, not position: standard = heading, teaser, text; showcase = heading,
teaser, image, text, gallery; demo = heading, teaser, youtube, quote, text.

`props.pos` in old records was **not deleted**, just ignored.

---

## 6. A page published from the panel had not been written to GitHub (data loss risk)

**Finding:** The live site had 8 solutions, the repo had 7. "Location-aware AI
Agents" existed only on the container's ephemeral disk. Because the deploy builds
from scratch, **the next deploy would have deleted that page.**

**Recovery:** `tools/recover-page.mjs` -- reconstructs the title, banner layout,
cover image, and block tree from the published HTML; the cover image was also
downloaded (`site/assets/blog/2026/12/location-aware-ai.webp`). The page is now
in the repo and editable from the panel. A paste artifact in the text (bold +
near-white text) was cleaned up.

**Root cause still open:** `GITHUB_TOKEN` / `GIT_REPO` / `GIT_BRANCH` on Railway
have not been verified. If not fixed, every new publish will be lost on the next
deploy. **This is the first priority for the next session.**

---

## 7. Published solution page layout

Two real bugs found from screenshots (DEBUG-PICS):
1. The upper ~210 px that the banner occupied in the editor was repeating as
   **empty white space** in the published page (the banner is already printed as
   a separate section). During the free-canvas era this was fixed with an
   `offsetY` offset; removing the canvas eliminated the problem entirely.
2. The canvas was designed at 1200 px and was being squeezed into an 812 px body
   -- text ended up in a narrow strip with a large gap to the right.

**Current state (banner request):** the title is aligned to the top of the banner
(`.xrm-sol-hero-text{align-self:flex-start}`), the teaser is printed immediately
below (`{{HERO_TEASER}}`). To prevent the same teaser appearing a second time in
the body, the first teaser block is removed from the body in Solutions (the data
is not deleted). The panel banner preview matches: title + teaser below; banner
height 210 -> 230.

---

## 8. Share preview was blank (reported by user)

Three separate causes:

1. **`og:image` was always generating `https://www.xr-masters.com/...`**; the
   files were not yet on that domain so the request returned **404** -> blank
   WhatsApp/LinkedIn preview. `SITE_URL` now comes from the `PUBLIC_URL` env var
   (falls back to the old default if not set).
2. **`twitter:image` was left over from the template source page**: every blog
   and project page was sharing WordPress's grey default image, every solution
   the same unrelated photo. Now it uses the post's own cover; if there is no
   cover the tag is omitted entirely.
3. **The build ran during image construction**, when Railway service variables are
   not yet available -> `PUBLIC_URL` could not be read. The `Dockerfile` now also
   runs the build once when the container starts (the build baked into the image
   is kept so a broken-content deploy fails early; the build is idempotent).

**Evidence (live):** `og:image` = `twitter:image` =
`https://website-production-7799.up.railway.app/assets/blog/2026/12/location-aware-ai.webp`
-> HTTP **200**.

When the domain actually switches to `xr-masters.com`, **`PUBLIC_URL` must be
updated in Railway**; otherwise canonical/og:url/og:image will stay on the
Railway address. Added to `DEPLOY.md`.

---

## 9. Verification tools (new) and test status

| Tool | What it does |
|---|---|
| `tools/url-map.mjs` | URL to content fingerprint; compares before/after with `--diff` (no address should disappear) |
| `tools/crawl-check.mjs` | Opens the real server and tries every address; title match + canonical 301 check |
| `tools/test-solution-canvas.js` | Panel flow with a real session: list -> open record -> layout, banner, 3 templates |
| `tools/recover-page.mjs` | Reconstructs the source markdown from a published page |
| `tools/restructure-site.mjs` | site/ migration (git mv, no deletions) |
| `tools/fetch-live-page.mjs` | Fetches a live WordPress page into the static copy (how About Us was refreshed) |

`npm test`: **245 -> 260** (new: paths 9, forms 6, share card 2; free-canvas
tests replaced with new behaviour).

---

## 10. Rules that do not change (for the next agent)

1. Nothing the visitor uses depends on JavaScript -- WP Rocket "delay JS" drops
   `addEventListener`, inline `onclick`, and the `onclick` property. Load More
   and the dropdown are pure CSS.
2. Injection into `site/` must be marker-based and **byte-idempotent**; verify
   with: build, copy, build, `cmp`.
3. `site/` is the live WordPress export (F1). The build rewrites ~304 pages on
   every run; **build output is not committed** -- Railway generates it in a clean
   checkout.
4. Deploy always via `tools/deploy.mjs` and from the **remote branch tip**;
   because the panel writes directly to GitHub, deploying an old SHA rolls the
   site back in time.
5. Optimistic lock in the panel: GET returns `rev`, a POST with an old `baseRev`
   returns **409**.
6. Sessions are signed stateless tokens (`SESSION_SECRET`).
7. **Repo is public**: no tokens, passwords, form submissions, or personal data
   in the repo.
8. Tests are the contract; no push without `npm test` green.
9. No new runtime dependency (only `marked`; Playwright is dev-only).
