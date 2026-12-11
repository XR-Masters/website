# XR Masters — Website Revamp · Master Prompt

**Read this whole file before writing a single line of code.** It is the brief, the
contract and the test plan for rebuilding xr-masters.com from scratch. It is written
for an AI agent working with the repository owner (Ege). Everything in it was
measured against the real site, not assumed.

The work is cut into **four stages**. Each stage ends with a review by Ege and a set
of checks that must pass. Do not start a stage before the previous one is signed off.

---

## 0. What this is

The current site is a static copy of a WordPress export: ~300 pages of Elementor
markup, plugin CSS, WP Rocket leftovers and dead AJAX. A panel was built on top of it
that generates new posts into that same markup. It works, but every new feature has to
negotiate with WordPress's corpse.

**We are replacing the front end entirely.** No Elementor, no WP theme CSS, no
`wpbf-*`, no `elementor-*`, no jQuery, no plugin JavaScript, no WP Rocket. Every page
of the new site is HTML we wrote, from a template we control.

**We are keeping the parts that are proven and have nothing to do with WordPress:**
GitHub-based content persistence, GitHub OAuth login, the Railway deploy path, the
idempotent build discipline, and the test suite as a contract. Those took weeks of
real debugging; re-deriving them would be pure loss.

### Decisions already made by the owner — do not reopen

| Question | Decision |
|---|---|
| How far "from scratch"? | Front end 100% new. Backend spine (persistence, auth, deploy, build pipeline) is kept and refactored, not rewritten. |
| URLs | **Clean new URLs + permanent 301s** from every old address. |
| Content sources | Live site (`www.xr-masters.com`) for text, WordPress XML for media/logo references, repo `content/` + `site/` as the offline fallback. |
| Panel editor | **A hybrid: Notion-style writing flow with a real block model underneath.** |
| Language of the repo | English. Code, comments, logs, docs, commit messages. |

---

## 1. The site as it actually is today

Measured from the live crawl (`tools/generated/live-urls.txt`, 302 URLs) and the repo.
**Everything in this table must exist in the new site**, except where the row says
otherwise. Nothing may be silently dropped.

### 1.1 Standalone pages (13 on live)

| Live URL | What it is | New site |
|---|---|---|
| `/` | Homepage | Rebuilt, the most dynamic page |
| `/about-us/` | About Us | Rebuilt as a static page |
| `/privacy-policy/` | Privacy | Rebuilt as a static page |
| `/mygeoverse-download-page/` | App download (beta) | Rebuilt as the **App Download** page |
| `/clients/` | Client list | Decide with Ege: keep, or fold into Customer Success |
| `/locations/` | Locations | Decide with Ege: keep or drop |
| `/ar-live-product-page/` | Old product page | Decide with Ege: likely becomes a Solution |
| `/our-solutions-2-2/` | Retired solutions index | **Replaced** by the new `/solutions/` listing |
| `/xr-masters-creators-society/` + `/creators/` + `/developers/` | Creators Society (3 pages) | Decide with Ege: keep as a section or retire |
| `/news/` | Blog listing | Rebuilt |
| `/projects/` | Projects listing | Rebuilt |
| `/_news/` | Orphan/testing page | Drop (confirm with Ege) |

### 1.2 Content

| Type | Live | In repo | Notes |
|---|---|---|---|
| Blog posts | 206 | 211 dirs | 5 are panel-generated or test posts |
| Projects | 52 | 55 dirs | one is a `- Copy` duplicate, one is `test-project` |
| Solutions | 4 legacy (`mygeoverse`, `-brands`, `-eng`, `-events`) | 8 panel-made + 4 legacy | `mygeoverse-eng` is the **MyGeoVerse Advertising Platform** page — it is orphaned today, nothing links to it |
| Client logo pages | 26 (`/elementor_reflogo/<brand>/`) | 26 | These feed the **Customer Success** carousel. They are WordPress CPT pages; in the new site they become data, not pages |

**Known duplicates to resolve during migration (ask Ege, do not guess):**
- `from-cruise-ship-to-jewelry-store-...-usvi` and the same slug ending `-copy`.
- 12 slugs that exist as **both** a blog post and a project. One slug, two pages.
- `mygeoverse` exists as a legacy WP solution page *and* as a panel solution.

### 1.3 What does **not** exist today and must be built

- A real **Contact Us** page (today it is an Elementor popup, id 4561).
- **Join Our Newsletter** page (today only a footer widget).
- **Become a Tester** page (today only an option in a dropdown).
- A `/solutions/` listing page.

---

## 2. Non-negotiable rules

These outrank any instruction that conflicts with them. If a request collides with one
of them, **stop and ask Ege**.

1. **No JavaScript for anything a visitor needs.** Navigation, dropdowns, "load more",
   galleries, forms, tabs: all work with HTML and CSS alone. JS may only enhance
   something that already works without it. (On the old site WP Rocket's "delay JS"
   silently killed every JS-driven control; the lesson stands even without Rocket.)
2. **Forms are plain HTML POSTs.** No fetch, no JSON, no client validation as the only
   validation. The endpoint comes from configuration/env, never hard-coded in the repo.
3. **The build is byte-idempotent.** Building twice over the same inputs produces
   identical bytes. This is tested, not hoped for.
4. **Build output is never committed.** Sources are committed; pages are generated.
5. **No new runtime dependency** without Ege's approval. The current runtime dependency
   list is: `marked`. Dev dependencies (Playwright) are fine.
6. **All HTML coming from a user or from migration is escaped.** Rich text goes through
   a strict allowlist sanitizer. There is no "trust this HTML" path.
7. **Authorisation is by numeric GitHub ID allowlist, fail-closed.** No email/password.
8. **Secrets never enter the repo.** It is public. Tokens, endpoints and personal data
   live in environment variables only.
9. **Tests are the contract.** `npm test` green before every push. A change that breaks
   a test means the change is wrong until proven otherwise.
10. **Accessibility is not optional:** real `<button>`/`<a>` semantics, visible focus
    states, alt text, keyboard-operable menus, colour contrast ≥ 4.5:1 for body text.
11. **Never bulk-delete or bulk-overwrite existing content** to make a build pass. If
    migration cannot map something, it is reported, not dropped.

---

## 3. Lessons from the demo build — do not repeat these

Every item below cost real debugging time on the current site. The new architecture
must make them structurally impossible, not just avoided.

1. **Injection without a marker grows forever.** Every rewrite of an existing page
   needs a region that can be stripped and re-inserted. A pattern that stops matching
   silently duplicates content on every build (this produced two identical nav menus).
   *In the new site:* pages are generated whole from templates. There is no
   "inject into someone else's HTML" path at all.
2. **A shared fragment must be one file.** The same header existed in 316 copies, with
   11 variations caused by nothing but a per-page cache attribute. *New site:* header,
   footer, head, nav are single partials, included at build time.
3. **A "related posts" list rendered once is wrong forever.** The sidebar was frozen at
   export time: identical on 54 pages, recommending the page you were reading.
   *New site:* every list is derived from the content index at build time, and the
   current page is always excluded.
4. **A hidden control at the top of the document scrolls the page.** The CSS-only
   "load more" checkbox lived at the start of `<body>`; clicking its label scrolled the
   reader to the top. Position fixed, not absolute.
5. **Looking a record up by slug alone is a data-loss bug.** Two categories may hold the
   same slug. Resolving without the category made the panel delete a different post —
   markdown, page and GitHub copy. Every lookup carries its type.
6. **Content must be written to durable storage the moment it is saved.** A page lived
   only on the container's disk and would have vanished on the next deploy. Publishing
   writes the source to GitHub synchronously, and the publish is not "ok" until that
   write succeeds.
7. **Absolute URLs to the production domain break every other environment.** Covers,
   fonts and share images pointed at `https://www.xr-masters.com/...`, so previews
   404'd and fonts failed CORS everywhere else. *New site:* all internal references are
   root-relative; only canonical/`og:` tags use the public base URL, from env.
8. **Share previews must be verified, not assumed.** `og:image` and `twitter:image`
   inherited from whatever page the template was copied from, so every post shared the
   same stranger's photo. Each page's own cover, and a check that the URL returns 200.
9. **One thing, one name.** The menu said "Projects", the breadcrumb said "Xperiences",
   the URL said `/xperiences/`. Pick a word and use it in the menu, the heading, the
   breadcrumb, the URL and the admin.
10. **Dead weight ships forever.** A hidden 13.7 KB popup rode along on 315 pages
    (~4.3 MB) because nobody deleted the markup. Page weight is a build-time budget,
    enforced by a check.
11. **The panel's own UI must not use browser popups.** `alert`/`confirm`/`prompt` are
    banned; the panel has in-page dialogs.
12. **Optimistic locking matters with two editors.** A GET returns a revision; a POST
    with a stale revision gets 409 and the editor keeps the user's text.

---

## 4. Architecture

```
content/                 source of truth, one markdown+frontmatter file per item
  news/<yyyy-mm-dd>-<slug>.md
  projects/...
  solutions/...
data/                    structured, non-post data
  clients.json           Customer Success logos (from the 26 reflogo pages)
  navigation.json        menu structure
  site.json              company info, socials, footer columns
public/                  static assets served as-is (fonts, icons, favicons)
assets/                  migrated media, organised by year/month
templates/               our own HTML templates + partials (header, footer, head, nav)
src/                     build + server code
  build/                 content -> dist generator
  server/                panel API, auth, persistence (kept from today, refactored)
  lib/                   shared pure modules (markdown, blocks, sanitize, slug, paths)
panel/                   the editor (new UI)
dist/                    GENERATED site, never committed
tests/                   node:test, the contract
```

- **Templating:** plain functions returning strings, or a tiny template helper. No
  framework. Partials are files, included once, used everywhere.
- **Markdown:** `marked` (already approved) for body text, behind our sanitizer.
- **Server:** one Node process serves `dist/` and the panel API, exactly as today.
- **Deploy:** Railway, Dockerfile, deploy by commit SHA from the remote tip.
- **Persistence:** on publish, the markdown source and any uploaded media are written
  to GitHub through the Contents API, so a redeploy rebuilds everything.

---

## 5. Content model (Ege reviews and signs this off before Stage 2)

### 5.1 Common frontmatter — all content types

| Field | Type | Required | Notes |
|---|---|---|---|
| `title` | string | yes | |
| `slug` | string | yes | lowercase, `a-z0-9-`, immutable once published |
| `date` | `YYYY-MM-DD` | yes | display/publication date |
| `updated` | `YYYY-MM-DD` | no | set automatically on edit |
| `teaser` | string | yes | one sentence, used on cards and as meta description fallback |
| `description` | string | no | SEO description when it differs from the teaser |
| `cover` | path | yes for listed items | root-relative, e.g. `/assets/2026/12/x.webp` |
| `coverAlt` | string | yes when `cover` is set | accessibility |
| `draft` | boolean | no | drafts never reach `dist/` |
| `author` | string | no | defaults to the company |
| `legacyUrl` | string | no | the old address, used to emit the 301 |

### 5.2 Per type

- **news**: `tags[]` (free), `sections[]` from a fixed set: `featured`, `media`,
  `customer-success`, `most-recent`.
- **projects**: `client` (string), `clientLogo` (path), `year`, `services[]`,
  `relatedSolutions[]` (solution slugs).
- **solutions**: `summary`, `icon`, `heroImage`, `order` (menu order),
  `ctaLabel`, `ctaHref`, `features[]` of `{title, text, icon}`.

### 5.3 Body

Body is a **block array** (JSON) rendered by one shared renderer used by both the
public site and the panel preview. Minimum block set:

`heading` · `text` (rich) · `image` · `gallery` · `video` (YouTube/Vimeo, privacy mode)
· `quote` · `list` · `button` · `callout` · `divider` · `spacer` · `columns` (one level
of nesting) · `embed` (allowlisted hosts only) · `stat` · `logoRow` · `faq`

Every block has: `id`, `type`, `props`. Unknown block types are skipped with a warning,
never rendered raw.

### 5.4 `data/clients.json`

```json
{ "name": "Beymen", "logo": "/assets/clients/beymen.svg",
  "url": "/projects/a-holographic-tribute-to-beymens-legacy/", "featured": true }
```

---

## 6. URL map and redirects

New addresses are consistent; every old address keeps working through a permanent
redirect. The redirect table is **generated** from `legacyUrl` in the frontmatter, so
it cannot drift.

| Content | Old | New |
|---|---|---|
| Blog post | `/<slug>/` | `/news/<slug>/` |
| Blog listing | `/news/` | `/news/` (unchanged) |
| Project | `/xperiences/<slug>/` | `/projects/<slug>/` |
| Projects listing | `/projects/` | `/projects/` (unchanged) |
| Solution | `/solution/<slug>/` | `/solutions/<slug>/` |
| Solutions listing | `/our-solutions-2-2/` | `/solutions/` |
| Client logo page | `/elementor_reflogo/<brand>/` | removed; 301 to the related project or `/clients/` |
| Static pages | as listed in §1.1 | same path, or as agreed with Ege |

Rules: 301 only, one hop, never a redirect chain. A redirect test asserts that **every
URL in `tools/generated/live-urls.txt` returns 200 or a single 301 to a 200.**

---

## 7. Design direction

White-based, confident, fast. More of the brand colour than today, used with intent
rather than decoration.

### 7.1 Palette (taken from the current brand CSS)

| Token | Hex | Use |
|---|---|---|
| `--navy` | `#004165` | headings, nav, footer background |
| `--blue` | `#0068A3` | links, primary buttons |
| `--sky` | `#6EC1E4` | highlights, hover states, focus ring |
| `--orange` | `#FE4F06` | one action per screen: primary CTA, section eyebrow |
| `--paper` | `#FFFFFF` | page background |
| `--mist` | `#F5F7F9` | alternating section background, cards |
| `--ink` | `#54595F` | body text |
| `--line` | `#E3E8EC` | borders, dividers |

Rules: white dominates; navy carries structure; orange appears **once** per viewport as
the action; sky is for motion and focus, never for text on white.

### 7.2 Type

One display face for headings (Montserrat is already in use) and one text face
(Roboto). Self-hosted, `font-display: swap`, subset to Latin + Turkish. A deliberate
scale (for example 14 / 16 / 18 / 22 / 28 / 36 / 48 / 64) and nothing between the steps.

### 7.3 Motion

Motion is feedback, not decoration. Everything respects
`@media (prefers-reduced-motion: reduce)`.

- Buttons: a 150 ms lift and colour shift on hover, a visible press state, a focus ring
  in `--sky`. Primary CTA gets a subtle gradient sweep on hover.
- Cards: image scales 1.03 behind `overflow:hidden`, title shifts to `--blue`, shadow
  grows. 200 ms, `ease-out`.
- Nav: the mouse-over menu opens with a 120 ms fade+slide, **pure CSS** (`:hover`,
  `:focus-within`), and is fully keyboard operable.
- Sections: a one-time fade-up on first view via `IntersectionObserver` — progressive
  enhancement only; without JS everything is visible from the start.
- Page weight budget: ≤ 150 KB HTML, ≤ 60 KB CSS, ≤ 30 KB JS per page, images lazy
  below the fold with explicit `width`/`height`.

### 7.4 Navigation

Menu items: **Solutions · Projects · News · About Us · Contact · MyGeoVerse ·
XR Masters.TV · Consultancy**. Solutions, Projects and News each open a mouse-over
panel: Solutions lists every solution; Projects and News show the three newest items
with a cover thumbnail plus a "See all" link. CSS-only, keyboard accessible, and on
touch screens the panel is an expanded list inside the mobile menu.

---

## 8. Page specifications

### 8.1 Homepage — the dynamic one

In order:
1. **Hero** — headline, one sentence, primary CTA (orange), secondary CTA, a visual.
2. **Solutions boxes** — one box per solution, each linking to `/solutions/<slug>/`.
   Generated from `content/solutions/`, ordered by the `order` field.
3. **Featured** — the newest **2** posts tagged `featured`, large cards.
4. **Most Recent** — the newest **9** posts of any kind, 3×3 grid. Tagged posts also
   appear here; tagging never removes a post from this grid.
5. **Media Coverage** — the newest **2** posts tagged `media`.
6. **Customer Success** — the client logo strip from `data/clients.json`; logos
   persist, each links to its project, and removal happens only through the panel.
7. **Newsletter** — a short form block linking to the full page.
8. **Footer** — sitemap columns, socials, legal.

Every section is rebuilt from the content index at build time. Each section is a no-op
when it has no content — a section never renders empty or broken.

### 8.2 Listings — `/news/`, `/projects/`, `/solutions/`

Card grid, newest first, with a CSS-only "load more" in batches of 9 (checkbox
`position:fixed`, see §3.4). Filter chips by tag are CSS-only or absent; no JS filter.

### 8.3 Detail pages

Blog post and project: cover, title, date, teaser, body blocks, share links,
**"More from <type>"** = newest 3, current page excluded, real covers.
Solution: hero with the title and summary, feature grid, body blocks, related projects,
CTA to Contact.

### 8.4 Forms (3)

`/contact-us/`, `/newsletter/`, `/become-a-tester/`. Each is a real page with the site
shell, a short intro, and a plain HTML POST form:

- Contact: name, email, organisation, reason (select), message.
- Newsletter: name, email.
- Become a Tester: name, email, device, platform (iOS/Android), message.

Each form posts to the configured endpoint with a hidden field naming the form, honeypot
field for spam, server-side validation, and a real thank-you page. No JavaScript.

---

## 9. The panel

A new editor. Notion-feel writing, real blocks underneath.

- **Writing flow:** type into a document; `/` opens the block menu; Enter creates the
  next paragraph; Markdown shortcuts (`##`, `-`, `>`, `1.`) convert as you type.
- **Block handles:** hovering a block shows a drag handle and a `⋮⋮` menu
  (duplicate, delete, move, turn into…). Blocks can be reordered by dragging.
- **Right panel:** document settings — type, slug, date, teaser, cover + alt, tags,
  sections, SEO preview (how the Google result and the share card will look).
- **Live preview** in the real template, desktop/tablet/phone widths.
- **Autosave** to local storage; explicit Publish; optimistic locking with a 409 path
  that never loses the editor's text.
- **Media:** drag-and-drop upload, automatic WebP conversion, required alt text,
  written to GitHub on publish.
- **Lists:** Blog / Projects / Solutions / Drafts, with search, and status (published,
  draft, scheduled).
- **No browser popups** anywhere. In-page dialogs only.
- Panel UI language: English.

---

## 10. Migration

Three sources, in this order of trust:

1. **Repo `content/`** — items already authored in the panel. Clean, keep as is.
2. **Live site** `https://www.xr-masters.com` — the authority for text and covers of
   everything else. Crawl it ourselves; do **not** take the page list from the
   WordPress sitemap.
3. **WordPress XML export** — used for media and client-logo references, titles and
   dates where the live page is ambiguous. *Ege must say where this file is.*

The migration is a **script**, not hand work, so it can be re-run:

`src/migrate/` →
`crawl.mjs` (fetch + cache every live page) ·
`extract.mjs` (title, date, teaser, cover, body → block array) ·
`media.mjs` (download images, convert to WebP, rewrite paths) ·
`report.mjs` (what mapped, what did not, what needs a human).

Rules: never invent content; anything that cannot be mapped goes in the report with its
URL; Elementor wrappers are discarded and only real content survives; every migrated
item gets `legacyUrl` so the redirect table is generated, not typed.

**Exit condition:** a report listing every one of the ~302 live URLs with its new
address and its status: `migrated`, `redirected`, `dropped (reason)`, or `needs Ege`.

---

## 11. Delivery in four stages

Nothing is "done" because it compiles. Each stage ends with the listed checks, run and
shown, plus a code review by Ege.

### Stage 1 — Skeleton and system
Build pipeline, templates, partials, design tokens, header/footer/nav, homepage shell
with fake content, one blog post template, the dev server, and the test harness.
**Checks:** `npm test` green · build twice → 0 byte differences · header edited in one
file changes every page · Lighthouse ≥ 95 on the homepage shell · zero WordPress
classes in the output · keyboard-only navigation works.
**Review:** Ege signs off the look, the tokens and the content model (§5).

### Stage 2 — Migration
Crawler, extractor, media pipeline, the full redirect table, all content in
`content/`.
**Checks:** migration report covers all ~302 live URLs with a status · every old URL
answers 200 or one 301 to a 200 · no page references `xr-masters.com` internally · all
covers exist and are < 300 KB · spot-check of 10 posts against the live page by Ege.

### Stage 3 — The panel
New editor, publish flow, media upload, GitHub persistence, auth, locking.
**Checks:** create → edit → publish → appears on the site → delete, end to end in a
real browser · a stale-revision save returns 409 and loses nothing · no `alert`/
`confirm`/`prompt` in the code · a published post survives a redeploy · `npm test`
green.

### Stage 4 — Launch
Forms wired, sitemap, robots, structured data, share cards, 404 page, analytics,
performance pass, Railway deploy, DNS cutover plan with Ali.
**Checks:** all three forms deliver a real submission · share preview verified on
WhatsApp and LinkedIn · `og:image` returns 200 · sitemap contains every public page and
nothing else · Lighthouse ≥ 95 across four page types · full-site link check with 0
broken links · a documented rollback.

---

## 12. Standing verification toolkit

Keep these as scripts; they are how "done" is proven at every stage:

| Script | Proves |
|---|---|
| `npm test` | behaviour contracts |
| build twice + hash compare | idempotency |
| `url-check` | every old and new URL: status, one-hop redirects |
| `link-check` | no broken internal links or missing assets |
| `weight-check` | page budgets from §7.3 |
| `a11y-check` | headings order, alt text, contrast, focus |
| `seo-check` | title, description, canonical, og/twitter image returning 200 |

---

## 13. Open questions — answer before Stage 2

1. **Where is the WordPress XML export?** Path or upload. Without it, media and logos
   come from the live crawl only.
2. Which of these stay, and under which name: `/clients/`, `/locations/`,
   `/ar-live-product-page/`, `/xr-masters-creators-society/` (+ creators, developers),
   `/_news/`?
3. **MyGeoVerse pages:** today there are five (`mygeoverse`, `-brands` (TR), `-eng`
   = the Advertising Platform, `-events` (TR), plus the download page). Which survive,
   in which language, and where do they live in the new menu?
4. **Turkish pages:** two solution pages are Turkish. Is the new site English-only, or
   do we need a language switch?
5. **Duplicates:** the `- Copy` project, and the 12 slugs that exist as both a post and
   a project. Which one wins in each case?
6. **Forms endpoint:** which service receives submissions, and where do the three
   thank-you pages point?
7. **Legal/other pages** that are not on the live site but may be required: terms,
   cookie policy, KVKK/GDPR, an advertising/`ads` page. Which do we need?
8. **Logo and brand assets:** is there an SVG logo and a brand guide, or do we trace
   from the PNG?
9. **Analytics:** which tool, and is a cookie banner required?

---

## 14. How to work

- One stage at a time. Within a stage, one block of work at a time, each followed by
  its check. Say what you checked and what the result was.
- Measure before designing. Read the real page, count the real thing, click the real
  button. The three worst bugs in the current site were all found by looking, not by
  reading code.
- When something cannot be done without a decision, stop and ask. Do not guess and do
  not quietly pick a default on anything in §13.
- Report honestly: done and verified / done but unverifiable here / found and not
  fixed. Never let the third category disappear.
