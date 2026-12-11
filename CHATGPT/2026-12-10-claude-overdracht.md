# Handover from Claude -- 2026-12-10

Branch `panel/wp-block-post-editor`. My last own commit is `18de2e5`; after
that, ChatGPT continued to `e4cba12`. This note records what I built, the rules
behind it, and what I repaired in your work today.

The owner explicitly said today: **delete nothing, restructure nothing that is
currently in place.** Stick to that. I therefore rolled back my own local build
output (304 pages in `site/`) and committed only a code fix.

## 1. What I did today

| What | File | Why |
| --- | --- | --- |
| Dropdown was **re-added on every build** (two `<ul id="xrm-solutions">` on the same page) | [`tools/lib/nav.js`](../tools/lib/nav.js) `MENU_RE` | An `id` was added to the menu `<ul>`. `strip()` was searching literally for `<ul class="xrm-sol-menu">` and could no longer find the old one. The pattern no longer looks at the attributes. |
| Three failing tests made green (expectations were outdated, not wrong) | [`tests/nav.test.js`](../tests/nav.test.js), [`tests/render.test.js`](../tests/render.test.js) | `<ul>` now has an `id`, the hero now has `data-layout="standard"`. |
| Helper script kept in Git | [`tools/fetch-live-page.mjs`](../tools/fetch-live-page.mjs) | You used it for About Us, but it was only local and would have been gone at the next checkout. |

After the fix: `npm test` -> **245 of 245 green**, and running `node tools/build.js`
twice produces a **byte-identical** `site/about-us/index.html` (`cmp` shows no diff).

Contact Us and About Us were on my list from the owner; you had already done
them, so I did not overwrite anything there.

## 2. System instructions -- these are the hard rules

1. **No JavaScript for anything a visitor must be able to use.** On the exported
   pages, WP Rocket "delay JS" (`RocketLazyLoadScripts 2.0.5`) hijacks
   `addEventListener`, inline `onclick`, and the `onclick` property, and EAEL's
   own scripts are not in the export. Load More and the Solutions dropdown are
   therefore **pure CSS** (checkbox/`:hover`/`:focus-within`). This cost three
   failed attempts; do not rebuild it with JS.
2. **Injection into `site/` must be idempotent, byte for byte.** Every injection
   has a marker (`<!--xrm-nav-->`, `<!--xrm-sol-->`, `<!--xrm-lm-->`,
   `<!--xrm-proj-css-->`) and a `strip()` that removes the old block first.
   Always verify like this: build, copy, build, `cmp`. Today's bug was exactly
   this.
3. **`site/` is the live WordPress export (F1).** The build rewrites ~304 pages
   on every run (nav, dropdown, contact links, grids). **Do not commit that build
   output.** Railway builds in a clean checkout (`Dockerfile` -> `npm run build`),
   so committing it only adds noise and merge risk.
4. **Deploy via [`tools/deploy.mjs`](../tools/deploy.mjs), never from a local SHA.**
   The panel publishes directly to GitHub (Contents API). If you deploy an older
   commit, the site goes back in time and published content appears to vanish. The
   script does `git fetch` and deploys the **tip of the remote branch**.
   `RAILWAY_TOKEN` must be a Project-Access-Token; an account token can only read
   and `railway up` fails with 413 (the repo is ~420 MB).
5. **Do not overwrite in the panel.** GET returns a `rev`, a POST with an outdated
   `baseRev` gets **409**. This prevents a second editor from losing work. Do not
   bypass this or cache old `rev` values.
6. **Sessions are signed stateless tokens** (`SESSION_SECRET`, HMAC). Containers
   lose memory on every deploy; that was why the panel logged out after every deploy.
7. **The repository is public** (`XR-Masters/website`). Therefore: no tokens, no
   passwords, and **no form submissions or personal data** in `content/` or
   anywhere else in the repo.
8. **Tests are the contract (F17).** `npm test` must be green before you push.
   Do not leave an outdated expectation in place and do not disable a test: either
   update it or fix the code. Use [`_audit.mjs`](../_audit.mjs) for live checks
   (144 checks).
9. **No new runtime dependency (F13).** `marked` is the only one; Playwright is
   test-only.

## 3. What is mine in the system

- **Block editor and publish**: [`tools/lib/blocks.js`](../tools/lib/blocks.js)
  (blocks, `title`, `teaser`, `heading`, free canvas with `props.pos` for
  Solutions), [`tools/lib/render.js`](../tools/lib/render.js) (filling the
  template, teaser, catching duplicate titles),
  [`tools/lib/richtext.js`](../tools/lib/richtext.js) (allowlist; **never raw
  HTML from the panel**).
- **Teaser**: first a real `teaser` block, then the manual field, otherwise the
  first three or four sentences from the body. Headings are skipped so a heading
  does not end up on a card.
- **Duplicate title**: `takeTitleHeading()` removes the first heading if it
  matches the title -- also when the editor put the title in a **text block**
  (this actually happened).
- **Listings**: [`tools/lib/listing.js`](../tools/lib/listing.js). The EAEL
  masonry was replaced by a real CSS grid; that was the cause of the broken Load
  More (absolute positions plus a fixed container height caused new cards to
  overflow into the next section). `GRID_SIZE = 9`, stepped with hidden checkboxes.
- **Project cards**: [`tools/lib/legacy.js`](../tools/lib/legacy.js).
  `localizeCover()` strips the old domain from cover paths and
  `firstContentImage()` replaces the WordPress default image with the first real
  image on the page -- otherwise nearly all projects shared the same grey
  placeholder. `sortByDateDesc()` uses the **day from `date`** (the field the
  author edits) and uses `published` only within the same day.
- **Old projects editable**: [`tools/lib/import-legacy.js`](../tools/lib/import-legacy.js)
  converts an old WordPress project page into blocks when it is opened; text,
  images, and video are preserved. This applies to **projects only**, at the
  owner's request.
- **Navigation**: [`tools/lib/nav.js`](../tools/lib/nav.js). Above eight items
  the menu scrolls instead of growing (`VISIBLE_ITEMS`), URLs go through a scheme
  allowlist (a `javascript:` URL previously got through), and on mobile the list
  is open because `:hover` does not exist there.
- **Deploy and documentation**: [`tools/deploy.mjs`](../tools/deploy.mjs),
  [`DEPLOY.md`](../DEPLOY.md) (Railway plus Cloudflare, including: **Rocket
  Loader off** and cache bypass for `/admin` and `/api`).

## 4. Open items

- **The contact form does not send anywhere.** The static export has no
  `admin-ajax`, so the saved Elementor field names no longer lead to a backend.
  A decision from the owner is needed: a webhook (he uses n8n), a mail service,
  or a `mailto` for now. Because of rule 7, submissions **must not** end up in
  the repo. Do not decide this yourself; it has already been raised with him.
- `content/projects/2024-11-18-transforming-5g-techritory-2024-with-ar-cloud.md`
  and a number of generated pages in `site/` are locally untracked. I left them
  alone.
- The Railway project token was pasted into a chat earlier and still needs to be
  rotated.
- `SESSION_SECRET` is not yet set explicitly in Railway; without that variable
  the code falls back to the client secret.
- Not yet verified with a logged-in session: changing a banner title, uploading a
  thumbnail, dragging a block, and saving in your three Solutions templates.

## 5. Status

I did **not** push or deploy: the owner wants nothing changed in the live
environment right now. Committed locally (the fix only, the test expectations,
this document, and the helper script) so the duplicate dropdown does not come
back on the next build.
