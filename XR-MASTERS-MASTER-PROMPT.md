# XR Masters — Website Revamp · Master Prompt

> **Status:** draft 2, written 12 December 2026, from measurements taken against the
> live site and the repository on that date.
> **Audience:** the AI agent that will build the new site, and Ege, who reviews every
> stage.
> **Authority:** this document outranks any chat message that contradicts it. If a
> request collides with a rule in Part 3, stop and ask.

---

## Part 0 — How to use this document

1. **Read all of it before writing code.** It is long because the failures of the
   current site were all small things nobody wrote down.
2. Work **stage by stage** (Part 19). Inside a stage, work **block by block**: one
   coherent piece, then its check, then say out loud what the check returned.
3. **Measure before you design.** Every number in this document came from counting
   something real. Keep that habit: read the page, run the crawl, click the button.
4. When a decision is needed that is not written here, **stop and ask Ege**. Do not
   guess, and do not quietly take a default. The open questions are in Part 23.
5. **Report in three buckets, always:** done and verified · done but not verifiable
   from here (needs a credential, a domain, human eyes) · found but deliberately not
   fixed. The third bucket must never disappear.

### Vocabulary used throughout

| Term | Meaning |
|---|---|
| **item** | one piece of content: a blog post, a project, or a solution |
| **block** | one unit inside an item's body (heading, image, gallery…) |
| **listing** | a page that shows many items (`/news/`, `/projects/`, `/solutions/`) |
| **shell** | header + navigation + footer, shared by every page |
| **index** | the generated list of all items, the single input to every listing and section |
| **legacy** | anything inherited from the WordPress site |
| **panel** | the editor Ege and Ali use to publish |

---

## Part 1 — Mission and scope

### 1.1 What we are building

A new xr-masters.com: a fast, white, confident, static site generated from markdown and
block JSON, with a modern editor behind a GitHub login, deployed from a container, and
with content that survives every redeploy because the source lives in Git.

### 1.2 What we are deleting

The entire WordPress inheritance. Nothing from the old theme survives into the output:

- No Elementor (`elementor-*`, `e-n-menu`, `e-loop-item`, `data-elementor-type`).
- No Page Builder Framework theme (`wpbf-*`).
- No Essential Addons (`eael-*`), no swiper, no masonry, no `admin-ajax` calls.
- No WP Rocket (`data-rocket-*`, delayed JS, lazy-render attributes).
- No jQuery, no jQuery Migrate, no plugin CSS, no `wp-content/plugins/*` assets.
- No WordPress shortcodes, no `[elementor-tag ...]` strings, no popup markup.

A build-time check fails the build if any of those strings appear in the output
(Part 18.6). This is not a style preference; it is how we stop the old site from
leaking back in one page at a time.

### 1.3 What we are keeping

Only things that are proven and have nothing to do with WordPress:

| Kept | Why |
|---|---|
| GitHub Contents API persistence | content survives container restarts and redeploys; already battle-tested |
| GitHub OAuth + numeric-ID allowlist | works, fail-closed, no passwords to leak |
| Railway deploy by commit SHA, Dockerfile build | immune to the registry outages that broke other builders |
| Idempotent-build discipline and the test suite as contract | the only reason the current site is stable |
| `marked` as the single runtime dependency | approved, small, sufficient |

Everything in that list gets **refactored into the new structure** (Part 5), not copied
verbatim. The behaviour is kept; the shape is new.

### 1.4 Success, stated plainly

- A visitor on a mid-range phone on 4G sees content in under 2 seconds.
- Nothing a visitor needs breaks when JavaScript fails to run.
- Every address that worked before still works, with one redirect at most.
- Ege can write and publish a post in under five minutes without touching a file.
- A new section of the site can be added by an engineer in a day, because the system
  has one way of doing each thing.

### 1.5 Out of scope unless Ege says otherwise

Multi-language, user accounts for visitors, e-commerce, comments, a CMS for anyone
outside the allowlist, native apps, and any redesign of the MyGeoVerse product site.

---

## Part 2 — The site as it exists today

Everything here was measured on 11–12 December 2026 from the live crawl
(`tools/generated/live-urls.txt`, 302 URLs) and the repository.

### 2.1 Totals

| Thing | Live | In repo | Note |
|---|---|---|---|
| Blog posts | 206 | 211 directories | difference = panel-made and test posts |
| Projects | 52 | 55 directories | includes one `- Copy` duplicate and `test-project` |
| Solutions | 4 legacy | 11 directories | 8 panel-made + legacy MyGeoVerse family |
| Client logo pages | 26 | 26 | WordPress CPT, one per brand |
| Standalone pages | 13 | 10 html files | see 2.2 |
| Total HTML in repo | — | 318 files | ~44 MB before the popup removal |

### 2.2 Standalone pages, one by one

| Live URL | What it is | Decision needed | Default proposal |
|---|---|---|---|
| `/` | Homepage | no | rebuild, most dynamic page |
| `/about-us/` | Company story, team, values | no | rebuild as static page |
| `/privacy-policy/` | Legal | no | rebuild, review text with Ege |
| `/mygeoverse-download-page/` | Beta app download | no | rebuild as **App Download** |
| `/clients/` | Client list | **yes** | fold into Customer Success, or keep as `/clients/` |
| `/locations/` | Offices/locations | **yes** | keep only if the content is current |
| `/ar-live-product-page/` | Old product page | **yes** | likely becomes a Solution |
| `/our-solutions-2-2/` | Retired solutions index | no | replaced by `/solutions/`, 301 |
| `/xr-masters-creators-society/` | Program landing | **yes** | keep as a section or retire |
| `/xr-masters-creators-society/creators/` | Sub-page | **yes** | with the above |
| `/xr-masters-creators-society/developers/` | Sub-page | **yes** | with the above |
| `/news/` | Blog listing | no | rebuild |
| `/projects/` | Projects listing | no | rebuild |
| `/_news/` | Orphan/test page | **yes** | drop |

### 2.3 Things that do not exist yet and must be built

- **Contact Us** as a real page. Today it is an Elementor popup (library id 4561) that
  rode along hidden on 315 pages.
- **Join Our Newsletter** page. Today only a footer widget.
- **Become a Tester** page. Today only an option inside a contact dropdown.
- **`/solutions/`** listing page. Today the old index is retired and nothing replaced it.
- A **404 page** worth landing on.
- **Thank-you pages** for the three forms.

### 2.4 Known data problems to resolve during migration

1. **`- Copy` duplicate.** `from-cruise-ship-to-jewelry-store-our-ai-powered-ar-navigation-demo-in-st-thomas-usvi-copy`
   exists alongside the original. Both are public.
2. **Twelve slugs exist as both a blog post and a project**, i.e. two pages for one
   story: `a-holographic-tribute-to-beymens-legacy`,
   `basak-tractor-manufacturing-plant-360-vr-tour`, `castrol-product-visualization`,
   `enerjisa-business-intelligence-analytics-hololens-dashroom`,
   `giacomini-unival-exhibit-at-isk-sodex-2023`, `gyiad-blink-of-an-eye-vr-project`,
   `historical-interoperability-demo-at-google-campuses-during-w3c-immersive-web-meeting`,
   `kws-collaborates-with-xr-masters-for-innovative-vr-application`,
   `opet-respect-for-history-project-360-coverage`, `page-title`,
   `western-kentucky-university-joins-the-ranks-of-vrevolution`,
   `xr-masters-takes-the-mext-step`.
3. **Five MyGeoVerse pages**: `/solution/mygeoverse/` (panel-made, English),
   `/solution/mygeoverse-eng/` (**MyGeoVerse Advertising Platform**, English, currently
   orphaned — nothing links to it), `/solution/mygeoverse-brands/` (Turkish),
   `/solution/mygeoverse-events/` (Turkish), `/mygeoverse-download-page/`.
4. **Turkish content** inside an otherwise English site (the two pages above).
5. **Placeholder slugs** from WordPress: `7633-2`, `7673-2`, `page-title`,
   `test-project`, `test-page-titel-blogu`. These are test or broken records.
6. **Counter widgets rendering `0`**: the Advertising Platform page shows "0 times more
   effective", because Elementor counted with JavaScript that no longer runs. The real
   numbers must come from Ege or the section is cut.

### 2.5 What the old site got right — keep these behaviours

- Homepage sections that rotate automatically as content is published.
- Customer Success logos that accumulate and link to their project.
- Solutions reachable both from the navigation and from homepage boxes.
- Clean, readable article typography at a comfortable measure.

---

## Part 3 — Non-negotiable rules

Each rule states what it is, why it exists, and how it is enforced. "Enforced" means a
test or a build check fails — not that someone remembers.

**R1 — No JavaScript for anything a visitor needs.**
Navigation, dropdowns, load-more, galleries, tabs, accordions and forms work with HTML
and CSS alone. JavaScript may only enhance something that already works.
*Why:* on the old site a plugin layer queued and swallowed every click handler; the
cause is gone but the fragility is a choice we never have to make again.
*Enforced:* a test renders each page type with scripting conceptually disabled and
asserts every interactive control is still operable; the build fails on inline
`onclick`.

**R2 — Forms are plain HTML POST.**
No `fetch`, no JSON body, no client-only validation. Endpoint from environment.
*Enforced:* test asserts each form has `method="post"`, an `action`, a honeypot field,
and `required` attributes; and that no form has a submit handler.

**R3 — The build is byte-idempotent.**
Building twice over the same inputs produces identical bytes.
*Why:* this is what lets us trust a deploy and detect a regression by hashing.
*Enforced:* `build-twice` check compares every output file's hash; 0 differences.

**R4 — Build output is never committed.**
`dist/` is in `.gitignore`. Sources are committed; pages are generated.
*Enforced:* the build fails if `dist/` is tracked by git.

**R5 — No new runtime dependency without Ege's written approval.**
Current runtime dependency list: `marked`. Dev-only tools (Playwright) are fine.
*Enforced:* a test reads `package.json` and asserts the runtime dependency list.

**R6 — Everything from a user or from migration is escaped; rich text passes a strict
allowlist.**
There is no "trusted HTML" path anywhere, including migration.
*Enforced:* sanitizer tests with hostile input; a build check greps the output for
`<script` outside our own two known script blocks.

**R7 — Authorisation is a numeric GitHub ID allowlist and fails closed.**
Unknown ID, missing session, bad signature, expired token → denied.
*Enforced:* auth tests cover each path; the default branch of every auth check is deny.

**R8 — The repository is public: no secrets, ever.**
Tokens, endpoints, customer data and personal data live in environment variables.
*Enforced:* a check scans the diff for key-shaped strings before push.

**R9 — Tests are the contract.**
`npm test` must be green before every push. A failing test means the change is wrong
until proven otherwise.

**R10 — Accessibility is a requirement, not a phase.**
WCAG 2.1 AA: semantic elements, one `h1`, ordered headings, visible focus, alt text,
keyboard operation, contrast ≥ 4.5:1 for body text and ≥ 3:1 for large text and UI
borders, `prefers-reduced-motion` honoured.
*Enforced:* `a11y-check` runs over every generated page type.

**R11 — Never bulk-delete or bulk-overwrite content to make something pass.**
Anything that cannot be mapped is reported, with its URL, in the migration report.

**R12 — One source of truth per thing.**
A colour exists in one file. The header exists in one file. The list of solutions comes
from one place. If you are copying a value, you are creating the next bug.

**R13 — Every generated list excludes the page it is on and is derived at build time.**
No list is ever written into a page by hand.

**R14 — Internal references are root-relative; the public base URL is used only for
canonical, `og:`/`twitter:` tags and the sitemap, and comes from the environment.**

**R15 — The panel never uses `alert`, `confirm` or `prompt`.**
In-page dialogs only, focus-trapped and escapable.

**R16 — Publishing is not "ok" until the source is written to durable storage.**
If the GitHub write fails, the panel says so and the item stays marked unsynced.

---

## Part 4 — Lessons from the demo build

Twelve real failures from the current site. For each: the symptom, the root cause, and
the structural change that makes it impossible in the new system. Read these as design
constraints, not war stories.

**L1 — Injection without a marker grows forever.**
*Symptom:* two identical navigation menus with the same `id` on one page.
*Cause:* the build injected into someone else's HTML; the pattern that removed the
previous injection stopped matching after an attribute changed, so every build added
one more.
*Prevention:* the new site generates whole pages from templates. There is no
inject-into-existing-HTML code path at all. If one is ever needed, it must have a
marker, a strip function, and an idempotency test in the same commit.

**L2 — A shared fragment must live in one file.**
*Symptom:* 316 copies of the header, in 11 variants that differed only by a per-page
cache attribute.
*Prevention:* header, footer, head and navigation are single partials. A test asserts
that changing one partial changes every page.

**L3 — A list rendered once is wrong forever.**
*Symptom:* the "related" sidebar was identical on all 54 project pages, never rotated,
included a duplicate page, and recommended the page the reader was on.
*Prevention:* R13. Every list is a function of the index and the current page.

**L4 — A hidden control at the top of the document scrolls the page.**
*Symptom:* "Load More" threw the reader to the top on every click.
*Cause:* the CSS-only checkbox sat at the start of `<body>`; clicking its label focused
it and the browser scrolled it into view.
*Prevention:* such controls are `position:fixed`; and any new CSS-only control must
ship with a browser test that asserts scroll position does not jump.

**L5 — Looking a record up by slug alone destroys data.**
*Symptom:* editing one post deleted a different post's markdown, page and GitHub copy.
*Cause:* two categories can hold the same slug; the lookup ignored the category, and the
save path read the foreign hit as a "move".
*Prevention:* an item is identified by `(type, slug)` everywhere — API routes, lookups,
file paths, the index. A type-less lookup function does not exist.

**L6 — Content must be durable the moment it is saved.**
*Symptom:* a published page existed only on the container's disk and would have
vanished on the next deploy.
*Prevention:* R16, plus a panel badge showing sync state, plus a startup check that
reports any local item missing from the remote.

**L7 — Absolute URLs to the production domain break every other environment.**
*Symptom:* share images 404'd, fonts failed CORS, previews showed nothing.
*Prevention:* R14, plus a build check that fails on any internal `http://` or
`https://www.xr-masters.com` reference in the output.

**L8 — Share previews must be verified, not assumed.**
*Symptom:* every blog post shared the same stranger's photo, inherited from the page
the template was copied from.
*Prevention:* `og:image` is always derived from the item's own cover; a `seo-check`
fetches each page's `og:image` and asserts HTTP 200.

**L9 — One thing, one name.**
*Symptom:* "Projects" in the menu, "Xperiences" in the breadcrumb, `/xperiences/` in the
URL, "Other Xperiences" in a heading.
*Prevention:* the name of a content type is defined once, in the type registry, and used
by the menu, the breadcrumb, the heading, the URL and the panel.

**L10 — Dead weight ships forever.**
*Symptom:* a hidden 13.7 KB popup on 315 pages, about 4.3 MB of markup nobody could see.
*Prevention:* per-page weight budgets enforced by `weight-check` (Part 15).

**L11 — Browser popups in an admin UI are hostile and untestable.**
*Prevention:* R15.

**L12 — Two editors need optimistic locking.**
*Symptom:* a save could silently overwrite someone else's save.
*Prevention:* GET returns `rev`; POST with a stale `rev` returns 409 with the current
content, and the panel keeps the author's text and offers a comparison.

**L13 — The encoding of a text file is part of its contract.**
*Symptom:* a UTF-8 BOM written by a shell command ended up injected mid-document on
every page; mojibake in a doc file.
*Prevention:* all files are written UTF-8 without BOM; a check rejects a BOM in any
source file.

**L14 — "It compiles" is not "it works".**
Every one of the worst three bugs was found by opening the page and clicking, not by
reading code. Every stage therefore ends with a browser-driven check, not only unit
tests.

---

## Part 5 — Architecture

### 5.1 Directory layout

```
content/                   SOURCE OF TRUTH for items (committed)
  news/<yyyy-mm-dd>-<slug>.md
  projects/<yyyy-mm-dd>-<slug>.md
  solutions/<yyyy-mm-dd>-<slug>.md
  pages/<slug>.md          static pages that are editable (about-us, privacy…)
data/                      structured non-item data (committed)
  site.json                name, claim, socials, contact details, footer columns
  navigation.json          menu structure
  clients.json             Customer Success logos
  redirects.json           GENERATED from legacyUrl, committed for review
assets/                    migrated + uploaded media (committed)
  <yyyy>/<mm>/<file>.webp
  clients/<brand>.svg
public/                    copied verbatim into dist (fonts, icons, favicon, robots)
templates/                 our HTML: partials + page templates
src/
  build/                   content -> dist
    index.js               orchestrator
    collect.js             read content/, validate, build the index
    render-item.js         one item -> one page
    render-listing.js      listing pages
    render-home.js         the homepage sections
    render-static.js       static pages
    sitemap.js  redirects.js  feed.js
  server/                  the running process
    server.js              serves dist/ + the panel + the API
    api/                   posts, media, preview, auth
    auth.js  sessions.js   GitHub OAuth, signed stateless sessions
    persist.js             GitHub Contents API
  lib/                     PURE modules, no I/O, heavily tested
    blocks.js              block model + renderer
    sanitize.js  richtext.js
    markdown.js  frontmatter.js  slug.js
    types.js               the content type registry (names, paths, labels)
    urls.js                slug/type -> URL, and back
    index-query.js         newest(n), byTag, exclude(current), related(item)
  migrate/                 one-off but re-runnable (Part 17)
    crawl.js extract.js media.js report.js
panel/                     the editor (its own assets, no framework)
tests/                     node:test
tools/                     checks: url, link, weight, a11y, seo, legacy-grep
dist/                      GENERATED, gitignored, never committed
```

### 5.2 Module boundaries

- `src/lib/**` is **pure**: no file system, no network, no `process.env`. Everything in
  it is unit-tested directly. This is where the rules of the system live.
- `src/build/**` does I/O and calls `lib`. It never contains business rules that could
  live in `lib`.
- `src/server/**` never renders a page by itself; it calls the same build functions, so
  the panel preview and the published page cannot drift.
- `panel/**` talks to the server only through the documented API (Part 12.9).

### 5.3 Build pipeline

```
content/*.md + data/*.json
        │
        ├─ collect: parse frontmatter, validate, sort, assign ids   ──► INDEX
        │
        ├─ render items     (index + item)        ──► dist/<type>/<slug>/index.html
        ├─ render listings  (index)               ──► dist/news/, /projects/, /solutions/
        ├─ render home      (index + data)        ──► dist/index.html
        ├─ render static    (content/pages)       ──► dist/<slug>/index.html
        ├─ render forms     (data/site.json)      ──► dist/contact-us/ …
        ├─ sitemap + robots + feed                ──► dist/sitemap.xml, robots.txt, feed.xml
        ├─ redirects        (legacyUrl)           ──► data/redirects.json  + server rules
        └─ copy public/ + assets/                 ──► dist/
```

Properties: single pass, no page reads another page's output, order of rendering is
irrelevant to the result, and every output is a pure function of the inputs.

### 5.4 Server responsibilities

One Node process:
- serves `dist/` with correct caching headers and the redirect table,
- serves the panel at `/admin` behind GitHub OAuth,
- exposes the content API,
- writes to GitHub on publish,
- rebuilds `dist/` after a successful publish.

### 5.5 Environments

| Env | Base URL | Content writes |
|---|---|---|
| local | `http://localhost:4000` | disk only, no GitHub |
| preview (Railway) | the Railway domain | GitHub, on a preview branch |
| production | `https://www.xr-masters.com` | GitHub, default branch |

`PUBLIC_URL` drives canonical/`og:`/sitemap and nothing else. Changing the domain is a
one-variable change (L7).

---

## Part 6 — Content model

Ege reviews and signs this off before Stage 2 begins.

### 6.1 File format

```markdown
---
title: Ask for directions and follow AR arrows at the ancient city of Teos
slug: ar-wayfinding-teos
type: news
date: 2026-11-29
teaser: A visitor asks a question out loud and the path appears in front of them.
cover: /assets/2026/11/teos-arrows.webp
coverAlt: A visitor holding a phone that shows an AR arrow on an ancient street
tags: [ar-wayfinding, heritage]
sections: [featured]
---
{"blocks":[ … ]}
```

Frontmatter is **flat** (strings, numbers, booleans, and arrays of strings only). No
nested objects. The body is a JSON block document. Markdown bodies are accepted on
input during migration and converted to blocks.

### 6.2 Common fields

| Field | Type | Required | Rule |
|---|---|---|---|
| `title` | string | yes | 1–120 chars |
| `slug` | string | yes | `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 96 chars, unique **within its type**, immutable after publish |
| `type` | enum | yes | `news` · `projects` · `solutions` · `page` |
| `date` | date | yes | `YYYY-MM-DD`, not in the future unless `scheduled` |
| `updated` | date | no | set by the panel on every save |
| `published` | datetime | no | set once, on first publish; used for stable ordering |
| `teaser` | string | yes for listed types | 40–200 chars, plain text, no markup |
| `description` | string | no | SEO description; falls back to `teaser` |
| `cover` | path | yes for listed types | root-relative, must exist, ≤ 300 KB, ≥ 1200 px wide |
| `coverAlt` | string | required when `cover` is set | not the title repeated |
| `draft` | boolean | no | drafts never reach `dist/` |
| `noindex` | boolean | no | emits `robots: noindex` |
| `legacyUrl` | string | no | old address; generates the 301 |
| `author` | string | no | defaults to the company |

### 6.3 Type-specific fields

**news**
| Field | Type | Rule |
|---|---|---|
| `tags` | string[] | free vocabulary, lowercase slugs |
| `sections` | enum[] | any of `featured`, `media`, `most-recent`, `customer-success` |
| `source` | string | for media coverage: the outlet name |
| `sourceUrl` | url | external article |

**projects**
| Field | Type | Rule |
|---|---|---|
| `client` | string | brand name as it should be displayed |
| `clientLogo` | path | `/assets/clients/<brand>.svg` |
| `year` | number | 2014–current |
| `services` | string[] | from a controlled list agreed with Ege |
| `relatedSolutions` | slug[] | must resolve to existing solutions |
| `results` | string[] | short outcome lines, optional |

**solutions**
| Field | Type | Rule |
|---|---|---|
| `summary` | string | one sentence for the homepage box and the nav panel |
| `icon` | path | small SVG for the box |
| `heroImage` | path | wide image for the solution hero |
| `order` | number | menu and homepage order; unique |
| `ctaLabel` / `ctaHref` | string | defaults to "Talk to us" → `/contact-us/` |
| `features` | object[] | `{title, text, icon}`; the one allowed nested structure, kept in the body instead if Ege prefers flat frontmatter |

**page** (static editable pages)
| Field | Type | Rule |
|---|---|---|
| `layout` | enum | `default` · `wide` · `legal` |
| `navLabel` | string | if it appears in a menu |

### 6.4 Validation

Validation runs in `collect` and in the panel, from the same module, and fails the
build with a message naming the file and the field:

- required fields present and of the right type,
- slug shape, uniqueness within type, immutability after `published`,
- `cover` exists on disk, `coverAlt` present and not identical to `title`,
- `relatedSolutions` resolve,
- `sections` values inside the enum,
- body parses as blocks and every block type is known,
- no raw HTML in `teaser`/`description`.

### 6.5 Block reference

Every block: `{ "id": "b7", "type": "image", "props": { … } }`. Unknown types are
skipped with a build warning and never rendered raw (R6).

| Type | Props | Notes |
|---|---|---|
| `heading` | `level` (2–4), `html` | `h1` is the page title only |
| `text` | `html` | rich text through the allowlist |
| `list` | `style` (`bullet`/`number`), `items[]` (rich) | |
| `image` | `src`, `alt`, `caption`, `width`, `align` | `alt` required |
| `gallery` | `items[]` of `{src, alt, caption}`, `columns` | CSS scroll-snap, no JS |
| `video` | `provider` (`youtube`/`vimeo`), `id`, `title`, `poster` | privacy-mode embed, lazy, click-to-load poster without JS via `<a>` fallback |
| `quote` | `html`, `attribution` | orange left rule |
| `button` | `label`, `href`, `variant` (`primary`/`secondary`/`ghost`) | one primary per page section |
| `callout` | `tone` (`info`/`success`/`warning`), `html` | |
| `columns` | `columns[]` of block arrays, `ratio` | one nesting level only |
| `divider` / `spacer` | `size` | |
| `embed` | `html` | allowlisted hosts only, else rejected |
| `stat` | `value`, `label`, `suffix` | **static text**, never a JS counter (2.4.6) |
| `logoRow` | `clients[]` (slugs from `clients.json`) | |
| `faq` | `items[]` of `{q, a}` | `<details>`/`<summary>`, no JS, FAQ JSON-LD |
| `cta` | `title`, `text`, `button` | full-width band |
| `relatedManual` | `items[]` of `(type, slug)` | optional override of the automatic list |

### 6.6 Rich-text allowlist

Tags: `b strong i em u s a code br span`.
Attributes: `href` (http/https/mailto/root-relative only), `title`, `class` from a fixed
set, `style` limited to `color` and `font-size` from token values.
Everything else is stripped, including all event handlers. Links to external hosts get
`target="_blank" rel="noopener"` added by the renderer, never by the author.

---

## Part 7 — URLs, redirects and the page inventory

### 7.1 New URL scheme

| Thing | URL |
|---|---|
| Home | `/` |
| Blog post | `/news/<slug>/` |
| Blog listing | `/news/` |
| Project | `/projects/<slug>/` |
| Projects listing | `/projects/` |
| Solution | `/solutions/<slug>/` |
| Solutions listing | `/solutions/` |
| Static page | `/<slug>/` |
| Forms | `/contact-us/`, `/newsletter/`, `/become-a-tester/` |
| Thank-you | `/contact-us/thanks/` etc. |
| Feeds | `/feed.xml` |
| Sitemap | `/sitemap.xml` |

Rules: lowercase, hyphenated, always a trailing slash, no file extensions, no dates in
paths, no category segments.

### 7.2 Redirect rules

- Every migrated item carries `legacyUrl`; `redirects.json` is generated from it.
- **301 only. One hop. Never a chain.** A redirect whose target is itself a redirect is
  a build error.
- Old patterns that redirect wholesale:
  `/<slug>/` (blog) → `/news/<slug>/` ·
  `/xperiences/<slug>/` → `/projects/<slug>/` ·
  `/solution/<slug>/` → `/solutions/<slug>/` ·
  `/our-solutions-2-2/` → `/solutions/` ·
  `/elementor_reflogo/<brand>/` → the brand's project, else `/clients/`.
- A page that is deliberately removed redirects to its closest parent, never to `/`
  unless there is no parent.
- `url-check` asserts every one of the ~302 live URLs answers 200, or 301 to a 200.

### 7.3 Complete inventory that must exist after launch

**Core:** `/`, `/news/`, `/projects/`, `/solutions/`, `/about-us/`, `/contact-us/`,
`/newsletter/`, `/become-a-tester/`, `/app/` (App Download), `/privacy-policy/`,
`/404.html`, `/sitemap.xml`, `/robots.txt`, `/feed.xml`.

**Pending Ege's decision (Part 23):** `/clients/`, `/locations/`,
`/creators-society/` (+ creators, developers), an advertising page derived from
`mygeoverse-eng`, `/terms/`, `/cookies/`, `/kvkk/`.

**Items:** 206 blog posts, 52 projects, the final solution set.

**Client brands (26)** for `clients.json` and logo assets: atc · atu · beymen ·
brand-week-istanbul · bta · castrol · edu-usa · enerjisa · ey · ibm · is-bankasi · koc ·
logo · mess · microsoft · mr · opet · pg · sanko · sb · shelton · tbf · techritory ·
turkcell · us-embassy · wku.

**Current solution slugs (panel-made):** ai-powered-avatars · ar-live-presentations ·
ar-way-finding · custom-xr-projects · events · location-aware-ai-agents · mygeoverse ·
testbed-and-academy-partnerships.

---

## Part 8 — Design system

### 8.1 Principles

1. **White carries the page.** Colour is used for structure and for action, not for
   decoration.
2. **One action per screenful.** The orange belongs to it. If two things are orange,
   neither is the action.
3. **Rhythm over ornament.** Consistent spacing does more than any effect.
4. **Motion is feedback.** It confirms, it does not perform.
5. **Images are content.** Every image gets dimensions, a format, and alt text.

### 8.2 Tokens — the only place values are defined

| Token | Value | Use |
|---|---|---|
| `--c-navy` | `#004165` | headings, nav text, footer background |
| `--c-blue` | `#0068A3` | links, secondary buttons, hover titles |
| `--c-sky` | `#6EC1E4` | focus ring, highlight, hover accents |
| `--c-orange` | `#FE4F06` | the single primary action, section eyebrows |
| `--c-paper` | `#FFFFFF` | page background |
| `--c-mist` | `#F5F7F9` | alternating sections, card wells |
| `--c-ink` | `#54595F` | body text |
| `--c-line` | `#E3E8EC` | borders, dividers |

Type scale (rem, 16 px base): 0.875 · 1 · 1.125 · 1.375 · 1.75 · 2.25 · 3 · 4.
Spacing scale (px): 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96.
Radius 8 px. Content column 1200 px. Reading column 760 px. Nav height 72 px.
Breakpoints: 600 / 700 / 900 / 1024 / 1200.

Contrast, pre-checked: navy on white 9.6:1, ink on white 7.1:1, white on navy 9.6:1,
white on orange 3.6:1 → orange is only used for ≥ 18.66 px bold text or as a background
for large buttons, never for body copy.

### 8.3 Typography

- Display/headings: **Montserrat** 600/700. Body: **Roboto** 300/400/500.
- Self-hosted WOFF2, subset Latin + Latin-Extended (Turkish characters), `font-display:
  swap`, preloaded for the two faces used above the fold.
- Line length 60–75 characters in article bodies. Line height 1.15 headings, 1.65 body.
- Never below 16 px for body text; never a font weight below 300.

### 8.4 Component library

Each component below is defined by its **anatomy**, its **variants**, its **states**,
and its **markup contract**. The markup contract is what the tests assert.

1. **Button** — `<a>` when it navigates, `<button>` when it acts. Variants: primary
   (orange), secondary (navy outline), ghost (mist). States: hover (2 px lift +
   shadow), active (returns to baseline), focus-visible (sky ring), disabled (no
   pointer events, 50% opacity). Minimum target 44×44 px.
2. **Card** — media (16:9, `object-fit:cover`), meta line, title link, teaser, optional
   tag. Hover: card lifts 4 px, image scales 1.03 inside `overflow:hidden`, title turns
   blue. The whole card is not a link; the title is, so that text stays selectable.
3. **Section** — optional eyebrow (orange, uppercase, letter-spaced), `h2`, optional
   lede, content, optional "see all" link. Alternating `--c-paper` / `--c-mist`.
4. **Hero** — headline, one sentence, primary + secondary action, visual. Never a
   carousel.
5. **Nav panel** — see Part 10.
6. **Logo strip** — grayscale at 65% opacity, full colour on hover, fixed height, links
   to the project.
7. **Form field** — label above (never placeholder-as-label), input, help text, error
   text tied with `aria-describedby`, invalid state with a 2 px red border and an icon.
8. **Pagination / load-more** — CSS-only batches of 9; the control is `position:fixed`
   (L4) and announces remaining count in its label.
9. **Breadcrumb** — `Home / <Type> / <Title>`, with the type name from the registry (L9),
   emitted together with BreadcrumbList JSON-LD.
10. **Prose** — the article body style: headings with generous top margin, blockquote
    with the orange rule, figures with captions, tables that scroll on small screens.
11. **Callout**, **FAQ** (`<details>`), **Stat band**, **CTA band**.
12. **Footer** — four columns: company + claim, Solutions, Company, Legal + socials.

### 8.5 Motion specification

| Thing | Change | Duration | Easing |
|---|---|---|---|
| Button hover | `translateY(-2px)` + shadow | 150 ms | `cubic-bezier(.2,.7,.3,1)` |
| Card hover | lift 4 px, image `scale(1.03)` | 200 / 320 ms | same |
| Nav panel | fade + `translateY(-6px)` → 0 | 150 ms | same |
| Nav underline | width 0 → 100% from the left | 200 ms | same |
| Section reveal | fade + 16 px up, once, on first view | 320 ms | same |
| Focus ring | appears instantly | 0 | — |

All of it inside `@media (prefers-reduced-motion: reduce)` guards that disable
transitions and reveal everything immediately. The section reveal is the **only** piece
of JavaScript in the visitor-facing site, it is ~15 lines of `IntersectionObserver`, and
without it every section is visible by default.

### 8.6 Imagery

- Formats: WebP with a JPEG fallback only where needed; SVG for logos and icons.
- Covers: 1600×900 source, served responsively at 400/800/1200 via `srcset`.
- Always `width`, `height`, `loading="lazy"` below the fold, `decoding="async"`.
- No text baked into images. No stock photos of generic "VR people".

---

## Part 9 — Page specifications

For each page: purpose, sections in order, data source, empty state, and responsive
behaviour.

### 9.1 Homepage — `/`

| # | Section | Data | Empty state |
|---|---|---|---|
| 1 | Hero: headline, sentence, primary CTA (Contact), secondary (Solutions), visual | `data/site.json` | n/a |
| 2 | Solutions boxes, one per solution, ordered by `order`, each linking to its page | `content/solutions/` | section hidden |
| 3 | Featured: newest **2** posts tagged `featured`, large cards | index | falls back to newest 2 overall |
| 4 | Most Recent: newest **9** items (news), 3×3 | index | section hidden below 3 items |
| 5 | Media Coverage: newest **2** tagged `media`, with the outlet name | index | section hidden |
| 6 | Customer Success: logo strip, each logo links to its project | `data/clients.json` | section hidden |
| 7 | Newsletter band: short pitch + link to `/newsletter/` | `data/site.json` | n/a |

Rules: tagging a post `featured` or `media` never removes it from Most Recent (the old
site got this wrong and posts disappeared). Responsive: 3 → 2 → 1 column at 1024/700.

### 9.2 Listings — `/news/`, `/projects/`, `/solutions/`

Header: `h1`, one-sentence lede. Grid of cards, newest first, batches of 9 with the
CSS-only load-more. Projects listing shows the client name on each card. Solutions
listing shows the icon, title, summary and a "Read more". Each listing emits
`ItemList` JSON-LD.

### 9.3 Blog post — `/news/<slug>/`

Breadcrumb · `h1` · meta (date, reading time, tags) · cover with caption · body blocks
in the 760 px reading column · share row (LinkedIn, X, WhatsApp, copy link — all plain
links) · author/company line · **More from the blog**: newest 3, current excluded ·
CTA band.

### 9.4 Project — `/projects/<slug>/`

Breadcrumb · client logo + name · `h1` · year + services chips · cover · body ·
optional results list · related solutions (from `relatedSolutions`) · **More projects**:
newest 3, current excluded · CTA band.

### 9.5 Solution — `/solutions/<slug>/`

Hero with `heroImage`, `h1`, `summary`, primary CTA · feature grid from `features` ·
body blocks · related projects (projects whose `relatedSolutions` contains this slug) ·
FAQ if present · CTA band.

### 9.6 About Us — `/about-us/`

Story, timeline, team, values, partners, and a closing CTA. Editable as a `page` item so
Ege can change it without a deploy.

### 9.7 App Download — `/app/`

What MyGeoVerse is, what the beta includes, store badges or TestFlight link, device
requirements, a short FAQ, and a link to Become a Tester.

### 9.8 Privacy / legal — `/privacy-policy/` and friends

`layout: legal`: narrow column, generated table of contents from `h2`s, last-updated
date, no decorative imagery.

### 9.9 404

Short apology, a search-free list of useful links (Solutions, News, Projects, Contact),
and the 5 newest items. Returns HTTP 404, not 200.

---

## Part 10 — Navigation specification

### 10.1 Structure

```
Solutions ▾     → panel listing every solution (icon + title + summary), "See all"
Projects  ▾     → panel with the 3 newest projects (thumb + title), "See all projects"
News      ▾     → panel with the 3 newest posts (thumb + title), "See all news"
About Us        → /about-us/
Contact         → /contact-us/              (a plain link; never a dropdown — L9/§2.3)
MyGeoVerse      → external, new tab
XR Masters.TV   → external, new tab
Consultancy     → external, new tab
```

Driven by `data/navigation.json` plus the index for the dynamic panels.

### 10.2 Behaviour

- Desktop: the panel opens on `:hover` **and** on `:focus-within`, so Tab reaches it.
  No JavaScript. 150 ms fade+slide. The trigger keeps an orange underline that grows
  from the left.
- Keyboard: Tab moves through top items, then into the open panel; Escape is not needed
  because nothing traps focus; the active page's item has `aria-current="page"`.
- Mobile (< 1024 px): a checkbox toggles the menu; panels become indented lists that
  are always open; the burger is a `<label>` with a real accessible name.
- Sticky header, 72 px, white, 1 px bottom border, no shadow until scrolled.
- External links get an icon and `rel="noopener"`.

### 10.3 Things that must not happen

No dropdown that swallows a click meant for navigation (this is exactly the Contact Us
bug). No menu item whose label differs from its destination's `h1` family (L9). No
JavaScript-only menu.

---

## Part 11 — Forms

Three forms, three pages, three thank-you pages. All plain HTML POST (R2).

### 11.1 Fields

**Contact Us** — name\*, email\*, organisation, reason\* (select: General ·
Request a demo · Partnership · Press · Become a tester), message\*, consent checkbox\*.
**Join Our Newsletter** — name\*, email\*, consent checkbox\*.
**Become a Tester** — name\*, email\*, device\*, platform\* (iOS/Android), city,
how they heard about us, message, consent checkbox\*.

### 11.2 Rules

- `method="post"`, `action` from `FORMS_ENDPOINT`; if the endpoint is empty the form
  renders **disabled with an explanation**, never a silently broken form.
- Hidden `form` field naming the source form; hidden `redirect` field pointing at the
  thank-you page.
- Honeypot field, visually hidden and `tabindex="-1"`, plus a minimum fill time check on
  the server side.
- Native validation: `required`, `type="email"`, `minlength`, `pattern`. Server-side
  validation repeats all of it.
- Errors come back on the same page, above the form, as a list of links to the invalid
  fields, with `aria-describedby` wiring.
- Consent text names what we do with the data and links to the privacy policy (GDPR and
  KVKK).
- No personal data is ever written into the repository (R8).

### 11.3 Thank-you pages

Real pages with the shell, a confirmation, what happens next and how long it takes, plus
two useful links. They are `noindex`.

---

## Part 12 — The panel

A new editor: the writing feel of Notion, a real block document underneath, and nothing
that can lose work.

### 12.1 Information architecture

```
/admin
 ├─ Dashboard        last edited, drafts, unsynced items, build status
 ├─ Blog             list, search, filter by tag/section/status
 ├─ Projects         list
 ├─ Solutions        list, with drag-to-reorder (the `order` field)
 ├─ Pages            about-us, privacy, app… (static editable pages)
 ├─ Media            uploaded assets, searchable, with "used on" references
 ├─ Clients          clients.json editor: brand, logo, linked project
 └─ Settings         site.json, navigation.json, redirects (read-only view)
```

### 12.2 Lists

Table with cover thumbnail, title, type, date, status chip (Published · Draft ·
Scheduled · **Unsynced**), and row actions (Edit, Duplicate, View, Delete). Search
filters title and teaser. Sort by date or title. Bulk selection only for tagging, never
for deleting. Empty states explain the first step instead of showing an empty table.

### 12.3 The editor — writing

- One document column, the same width as the published article, with the real site
  typography. What you type is what the page looks like.
- **Enter** makes a new paragraph; **Shift+Enter** a line break.
- **`/`** opens the block menu: a filtered list with icons and keyboard navigation
  (Heading 2/3/4, Text, Bullet list, Numbered list, Image, Gallery, Video, Quote,
  Button, Callout, Columns, Divider, Spacer, Stat, Logo row, FAQ, Embed, CTA).
- **Markdown shortcuts while typing:** `## ` → heading 2, `### ` → heading 3, `- ` →
  bullet, `1. ` → numbered, `> ` → quote, `---` → divider, `` ` `` → code.
- **Selection toolbar** floats over a selection: bold, italic, underline, strike, link,
  colour (token values only), clear formatting.
- **Paste** is cleaned through the same allowlist as everything else: pasting from Word
  or a web page keeps structure, drops styling (the old site shipped grey-on-white text
  pasted from a document).
- **Drag handle** on hover at the left of each block: drag to reorder, `⋮⋮` menu for
  Duplicate, Delete, Turn into…, Move up/down.
- **Undo/redo** with a bounded history, surviving block moves.

### 12.4 The editor — document settings (right rail)

Type · Slug (with a warning if it is changed after publishing, and the redirect that
will be created) · Date · Teaser with a character counter · Cover with alt text
(publish is blocked without alt) · Tags · Sections · SEO preview showing the Google
result and the social card as they will actually look · Related items override ·
Draft/Publish/Schedule.

### 12.5 Preview

A real preview rendered by the **same** build function as the published page, in an
iframe, at desktop / tablet / phone widths. Never an approximation.

### 12.6 Media

Drag and drop or paste. On upload: convert to WebP, generate 400/800/1200 widths, strip
EXIF, require alt text before the image can be inserted, store under
`/assets/<yyyy>/<mm>/`, and write to GitHub on publish. The media library shows where
each asset is used and refuses to delete one that is still referenced.

### 12.7 Saving, publishing, and not losing work

- Autosave to local storage every few seconds, keyed per item, surviving a refresh and a
  crashed tab.
- **Publish** writes markdown → disk → GitHub → rebuild. The response reports each step.
  If the GitHub write fails, the item is marked **Unsynced** with a Retry action (R16).
- **Optimistic locking:** the editor holds the `rev` it opened; a stale `rev` returns 409
  with the current server content, and the panel shows a side-by-side comparison and
  keeps the author's text (L12).
- **Delete** asks for confirmation in an in-page dialog, explains that the page and its
  GitHub source will be removed, and creates a redirect if the item was published.

### 12.8 Interface rules

- English, no browser popups (R15), every dialog focus-trapped and Escape-closable.
- Full keyboard operation; a visible shortcut list behind `?`.
- Errors are specific: what failed, what the system did, what the user can do.
- Toasts for success, inline messages for failure, and never both for the same event.
- Dark mode is not required.

### 12.9 API contract

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/items?type=&q=&status=` | list |
| `GET` | `/api/items/:type/:slug` | one item + `rev` |
| `POST` | `/api/items` | create/update; body carries `type`, `slug`, `originalType`, `originalSlug`, `baseRev` |
| `DELETE` | `/api/items/:type/:slug` | remove + redirect |
| `POST` | `/api/preview` | render without writing |
| `POST` | `/api/media` | upload |
| `GET` | `/api/media` | library |
| `GET` | `/api/config` | types, tags, sections, limits |
| `POST` | `/api/login` `/api/logout` | GitHub OAuth |

**Every route that identifies an item takes both the type and the slug** (L5). There is
no endpoint that accepts a bare slug.

---

## Part 13 — SEO and structured data

### 13.1 Per-page tags

`<title>` ≤ 60 chars: `<Item title> · XR Masters`. `meta description` from
`description` or `teaser`, ≤ 160 chars. One canonical, absolute, from `PUBLIC_URL`.
`og:type`, `og:title`, `og:description`, `og:url`, `og:image` (the item's own cover,
1200×630 minimum), `og:site_name`, `twitter:card=summary_large_image`, and the same
image. `robots` only when `noindex` is set.

### 13.2 JSON-LD

| Page | Type |
|---|---|
| all | `Organization` + `WebSite` (once, in the shell) |
| blog post | `BlogPosting` with `headline`, `datePublished`, `dateModified`, `image`, `author`, `publisher` |
| project | `CreativeWork` |
| solution | `Service` |
| listing | `ItemList` |
| any page | `BreadcrumbList` |
| FAQ block | `FAQPage` |

JSON-LD is generated from the same index data as the page; it can never disagree with
the visible content.

### 13.3 Sitemap, robots, feed

`sitemap.xml` contains every public page, with `lastmod` from `updated`/`date`, and
excludes drafts, thank-you pages and 404. `robots.txt` allows everything except
`/admin`, and points at the sitemap. `/feed.xml` is an RSS 2.0 feed of the newest 20
blog posts with full teasers.

### 13.4 Migration SEO safety

Redirect every old URL (Part 7.2); keep the published dates; keep the titles unless Ege
changes them; submit the new sitemap after launch; and keep the old sitemap reachable
for a few weeks so crawlers find the redirects.

---

## Part 14 — Accessibility

Target: **WCAG 2.1 AA**, verified per page type, not assumed.

- One `h1` per page; heading levels never skip; landmarks `header`, `nav`, `main`,
  `footer` present exactly once each.
- Skip link as the first focusable element on every page.
- Every image has `alt`; decorative images use `alt=""` and `role="presentation"`.
- Focus is always visible, 3 px sky ring with 2 px offset, never `outline:none`.
- Colour is never the only carrier of meaning.
- Contrast: body ≥ 4.5:1, large text and UI borders ≥ 3:1 (values pre-checked in 8.2).
- Targets ≥ 44×44 px with ≥ 8 px between them.
- Forms: label elements tied to inputs, errors announced with `role="alert"`, and the
  error summary links to the fields.
- `prefers-reduced-motion` disables all transitions and reveals.
- The navigation, the load-more and the FAQ are all fully keyboard operable without JS.
- Language declared (`lang="en"`), and Turkish content marked with `lang="tr"` if any
  survives.

---

## Part 15 — Performance

### 15.1 Budgets, enforced by `weight-check`

| Resource | Budget per page |
|---|---|
| HTML | ≤ 150 KB |
| CSS | ≤ 60 KB total, one file |
| JS | ≤ 30 KB total (the reveal enhancer is ~1 KB; the budget is headroom, not a target) |
| Fonts | ≤ 120 KB, 2 families, 4 files |
| Images above the fold | ≤ 300 KB combined |
| Requests on first view | ≤ 25 |

Lab targets: LCP ≤ 2.0 s, CLS ≤ 0.05, INP ≤ 200 ms, Lighthouse ≥ 95 on Performance,
Accessibility, Best Practices and SEO, for four page types (home, listing, article,
form).

### 15.2 Techniques

One stylesheet, no render-blocking JS, fonts preloaded and `swap`, images responsive and
lazy below the fold with explicit dimensions (CLS), no web fonts for icons (inline SVG),
long-cache hashed asset filenames, HTML not cached aggressively, `content-visibility:
auto` on long article bodies, and no third-party script without a decision from Ege
(each one is a performance and privacy cost).

---

## Part 16 — Security

- **Threat model:** a public static site plus an admin panel that can write to a public
  GitHub repository. The valuable targets are the GitHub token and the ability to
  publish.
- **Authentication:** GitHub OAuth; session is a signed, stateless token with a short
  TTL; cookies `HttpOnly`, `Secure`, `SameSite=Lax`.
- **Authorisation:** numeric GitHub ID allowlist, checked on every request, fail-closed
  (R7). Not the username — usernames can change hands.
- **Input:** every field validated server-side; body blocks validated against the schema;
  rich text through the allowlist (6.6); uploads restricted by MIME type, magic bytes and
  size, re-encoded, EXIF stripped, filenames generated not taken from the client.
- **Path safety:** slugs matched against the strict pattern before touching the file
  system; no user string is ever concatenated into a path unchecked.
- **CSP** on the panel and the site: `default-src 'self'`; `frame-src` limited to
  youtube-nocookie and player.vimeo; no `unsafe-eval`; inline styles only if necessary
  and then documented.
- **Rate limiting** on login and on form endpoints.
- **Secrets** only in environment variables; rotate anything that has ever been pasted
  into a chat (R8).
- **Dependencies:** one runtime dependency; `npm audit` clean before each stage ends.

---

## Part 17 — Migration

### 17.1 Sources, in order of trust

1. **`content/` in the repo** — items already authored in the panel. Clean; carry over
   as is after re-validating against the new schema.
2. **The live site** `https://www.xr-masters.com` — the authority for text and covers of
   everything else. We crawl it ourselves. **The page list does not come from the
   WordPress sitemap**; it comes from our own crawl plus `tools/generated/live-urls.txt`.
3. **The WordPress XML export** — used for media and client-logo references, and for
   titles and dates when the live page is ambiguous. *Ege must say where this file is.*

### 17.2 Pipeline

```
crawl.js     fetch every URL, cache the raw HTML on disk (re-runnable offline)
extract.js   HTML -> {frontmatter, blocks} using the mapping in 17.3
media.js     download referenced images, convert to WebP, write /assets/<yyyy>/<mm>/,
             rewrite paths, record alt text found in the source
report.js    one row per source URL: status, new URL, warnings
```

Each step is idempotent and can be re-run for a single URL while debugging.

### 17.3 Elementor → block mapping

| Old markup | New block | Notes |
|---|---|---|
| `elementor-widget-heading` | `heading` | level from the tag |
| `elementor-widget-text-editor` | `text` | inner HTML through the allowlist |
| `elementor-widget-image` | `image` | alt from the source, caption from `figcaption` |
| `elementor-widget-image-gallery`, `image-carousel` | `gallery` | |
| `elementor-widget-video`, YouTube/Vimeo iframes | `video` | provider + id extracted |
| `elementor-widget-blockquote`, `<blockquote>` | `quote` | |
| `elementor-widget-button` | `button` | variant decided by the old colour, default secondary |
| `elementor-widget-counter` | `stat` | **value must be supplied by Ege** (2.4.6) |
| `elementor-widget-icon-list` | `list` | |
| `elementor-widget-toggle`, `accordion` | `faq` | |
| `elementor-widget-divider`, `spacer` | `divider` / `spacer` | |
| columns/sections | `columns` | only one nesting level; deeper nesting is flattened and reported |
| popups, sliders, forms, nav, headers, footers, anything else | **dropped** | logged in the report |

Hard rules: never invent text; never OCR an image into text; keep the original order;
drop every wrapper; if a widget cannot be mapped, the item is flagged `needs Ege` with
the URL and the widget name.

### 17.4 Media rules

Download once, deduplicate by content hash, convert to WebP (quality 82), keep an
original if the source is a logo (SVG preferred), name files
`<yyyy>/<mm>/<slug>-<n>.webp`, carry alt text where WordPress had it, and list every
image without alt text in the report for Ege to fill in.

### 17.5 Decisions the migration cannot make

The duplicates and the MyGeoVerse family (2.4) are decided by Ege, written into a
mapping file, and applied by the script. The script never picks a winner.

### 17.6 Exit condition

A report — `REWAMP/migration-report.md` — with one row per live URL:

| Old URL | Status | New URL | Warnings |
|---|---|---|---|
| … | `migrated` / `redirected` / `dropped (reason)` / `needs Ege` | … | missing alt, counter value, unmapped widget… |

Plus totals that must reconcile: `migrated + redirected + dropped = 302`.

---

## Part 18 — Testing strategy

Tests are the contract (R9). They are small, fast, and named after the behaviour they
protect, not the function they call.

### 18.1 Unit (node:test, `src/lib/**`)

Blocks: every block type renders, unknown types are skipped, nesting depth is enforced.
Sanitizer: script, event handlers, `javascript:` URLs, data URLs, style injection,
malformed HTML. Frontmatter: required fields, slug shape, uniqueness per type, BOM
handling. URLs: slug↔URL both ways, redirect generation, no chains. Index queries:
newest(n), exclude current, section filters, tie-breaking by date then title.

### 18.2 Build

Idempotency (build twice, hash every file, 0 differences). Validation failures produce a
message naming file and field. A draft never appears in `dist/`. A section with no
content renders nothing rather than an empty shell. Changing one partial changes every
page (L2).

### 18.3 Browser (Playwright, the thing L14 is about)

Navigation: hover opens the panel, Tab reaches it, Escape is not required, Contact
navigates on the first click. Load-more: the page does not jump; batches of 9 open.
Forms: submitting with a missing required field shows the error summary and focuses the
first field. Article: the related list never contains the current page. Mobile: the
burger opens the menu and every item is reachable. Reduced motion: no transitions.

### 18.4 Panel (Playwright, authenticated)

Create → edit → publish → page is live → appears in listings and in the homepage
section → delete → page is gone and a redirect exists. A stale `rev` returns 409 and the
author's text is preserved. Publishing without alt text is blocked. Uploading a
non-image is rejected.

### 18.5 Site-wide checks (`tools/`)

`url-check` (every old and new URL: 200 or one 301 to 200) · `link-check` (no broken
internal links, no missing assets) · `weight-check` (Part 15 budgets) · `a11y-check`
(Part 14 rules) · `seo-check` (title, description, canonical, `og:image` returns 200) ·
`legacy-grep` (see below).

### 18.6 `legacy-grep` — the WordPress tripwire

The build fails if any of these appear in `dist/`:
`elementor`, `wpbf-`, `eael-`, `wp-content/plugins`, `data-rocket`, `jquery`,
`admin-ajax`, `data-elementor-type`, `[elementor-tag`, `wp-block-`.

### 18.7 CI

Every push runs: lint-free build, unit tests, build-twice idempotency, legacy-grep,
link-check, a11y-check, weight-check. Browser tests run before each stage sign-off.

---

## Part 19 — The four stages

A stage is finished when its checks pass **and** Ege has reviewed the code. Do not start
the next stage before that.

### Stage 1 — System and skeleton

**Build:** repository structure (5.1), tokens and the stylesheet, the shell (head,
header, navigation, footer), the page template functions, the build pipeline, the dev
server, the content types registry, the test harness, and three pages with placeholder
content: homepage, one listing, one article.

**Exit checks:**
`npm test` green · build twice → 0 byte differences · editing one partial changes every
page · `legacy-grep` clean · `a11y-check` clean · keyboard-only run through the homepage
and the navigation, recorded · Lighthouse ≥ 95 on the three pages · weight budgets met ·
the dev server serves the site and the redirect table.

**Ege reviews:** the design (type, colour, spacing, motion), the content model (Part 6),
the directory structure, and the URL scheme.

### Stage 2 — Content and migration

**Build:** crawler, extractor, media pipeline, the mapping decisions from 17.5, all
content under `content/`, `data/clients.json` from the 26 brands, the generated redirect
table, listings and all item pages, the homepage sections with real data.

**Exit checks:**
migration report covers all ~302 URLs and the totals reconcile · `url-check` passes for
every old URL · `link-check` clean · every cover exists, is WebP, and is under budget ·
no internal absolute URLs · 10 posts and 5 projects spot-checked against the live page
by Ege · `npm test` green.

### Stage 3 — The panel

**Build:** authentication, the API (12.9), lists, the editor (12.3–12.4), preview,
media library, publishing with GitHub persistence, optimistic locking, clients and
settings editors.

**Exit checks:**
the full create→publish→delete journey in a real browser · 409 path keeps the author's
text · no `alert`/`confirm`/`prompt` in the code · a published item survives a redeploy ·
upload rejects a disguised non-image · publish is blocked without alt text ·
`npm test` green · Ege publishes a real post himself, unaided.

### Stage 4 — Launch

**Build:** the three forms and their thank-you pages, 404, sitemap, robots, feed,
JSON-LD, share cards, analytics decision, performance pass, the Railway deploy, and the
DNS cutover plan with Ali.

**Exit checks:**
each form delivers a real submission to the endpoint · share preview verified on
WhatsApp and LinkedIn · `og:image` 200 for ten random items · sitemap contains every
public page and nothing else · Lighthouse ≥ 95 across four page types · `url-check`
against the production domain · a written rollback that has been tested once.

---

## Part 20 — Deployment and operations

### 20.1 Environment variables

| Name | Purpose |
|---|---|
| `PUBLIC_URL` | canonical, `og:`, sitemap base. **Must change on the DNS cutover** |
| `GITHUB_TOKEN` | Contents API writes |
| `GIT_REPO` / `GIT_BRANCH` | where the panel writes; must match the deployed branch |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | OAuth app |
| `SESSION_SECRET` | session signing |
| `ALLOWED_GITHUB_IDS` | numeric allowlist |
| `FORMS_ENDPOINT` | form target |
| `PORT` | server port |

### 20.2 Deploy

Dockerfile; build runs during the image build **and** on container start (so
environment-dependent output is correct); deploy a specific commit SHA taken from the
tip of the remote branch, never a local HEAD; the deploy script polls until SUCCESS or
FAILED.

### 20.3 Runbook

Rollback = deploy the previous SHA. Content is never lost by a rollback because the
source is in Git. If the panel reports **Unsynced** items, resolve them before
deploying. After a DNS change, update `PUBLIC_URL` first, then verify ten canonical
tags and one share card.

### 20.4 Cutover plan (with Ali)

Freeze content → final migration run → `url-check` against a staging domain → lower DNS
TTL a day ahead → switch DNS → update `PUBLIC_URL` → verify ten old URLs redirect →
submit the sitemap → watch 404s for a week.

---

## Part 21 — Definition of done, and Ege's review checklist

An item of work is done when: it behaves as specified · it has a test that fails if it
breaks · the build is still idempotent · the checks in Part 18.5 still pass · and the
report says what was verified and what was not.

**Ege's checklist at each stage:**
Does it look like us? · Is anything named twice? · Can I do it from the panel without
asking anyone? · What happens with JavaScript off? · What happens on a phone? · What
happens when the field is empty, the list is empty, the image is missing? · Which test
would catch this breaking? · What did you decide without asking me?

---

## Part 22 — Working agreement

- Measure first, then design, then build, then check, then report.
- One block of work at a time; say the result of each check in plain words.
- Never fix a bug you found in passing without saying so; report it, let Ege decide.
- Never pick a default on anything in Part 23.
- Never claim a check passed that you did not run. If something cannot be verified from
  here, say exactly that.
- Keep the repository English (code, comments, logs, docs, commit messages).
- Write a handover note at the end of each session: what changed, what was verified,
  what is open.

---

## Part 23 — Open questions for Ege

Answer these before Stage 2; the first one blocks part of migration.

1. **Where is the WordPress XML export?** A path or an upload. Without it, media and
   logos come from the live crawl only, and some alt text and dates will be missing.
2. **Which standalone pages survive, and under what name:** `/clients/`, `/locations/`,
   `/ar-live-product-page/`, `/xr-masters-creators-society/` and its two sub-pages,
   `/_news/`?
3. **MyGeoVerse:** five pages exist (English solution, Advertising Platform, two Turkish
   pages, download page). Which survive, in which language, and where do they sit in the
   navigation? Should the Advertising Platform become a Solution, a page under
   MyGeoVerse, or be retired?
4. **Language:** English only, or do we need Turkish with a language switch? If Turkish
   stays, which pages?
5. **Duplicates:** for the `- Copy` project and the twelve slugs that exist as both post
   and project — which one wins in each case? (A table with twelve rows is the fastest
   way to answer.)
6. **Forms:** which service receives submissions, and what should each thank-you page
   say?
7. **Legal pages:** do we need terms, a cookie policy, KVKK/GDPR text, or an advertising
   page? Who writes them?
8. **Brand assets:** is there an SVG logo and a brand guide? Montserrat/Roboto confirmed
   as the two faces?
9. **Analytics:** which tool, and does it require a cookie banner?
10. **Services vocabulary** for projects (the controlled list in 6.3) — your words.
11. **Counter values** for the Advertising Platform statistics that currently render `0`.
12. **Who else gets panel access**, by GitHub ID?

---

## Appendix A — The 26 client brands

atc · atu · beymen · brand-week-istanbul · bta · castrol · edu-usa · enerjisa · ey ·
ibm · is-bankasi · koc · logo · mess · microsoft · mr · opet · pg · sanko · sb ·
shelton · tbf · techritory · turkcell · us-embassy · wku

## Appendix B — Current solution slugs

ai-powered-avatars · ar-live-presentations · ar-way-finding · custom-xr-projects ·
events · location-aware-ai-agents · mygeoverse · testbed-and-academy-partnerships
(plus legacy: mygeoverse-brands, mygeoverse-eng, mygeoverse-events)

## Appendix C — Legacy URL patterns

| Pattern | Count | Becomes |
|---|---|---|
| `/<slug>/` (blog) | 206 | `/news/<slug>/` |
| `/xperiences/<slug>/` | 52 | `/projects/<slug>/` |
| `/solution/<slug>/` | 4 | `/solutions/<slug>/` |
| `/elementor_reflogo/<brand>/` | 26 | project page or `/clients/` |
| standalone | 13 | see 2.2 |
| home | 1 | `/` |

## Appendix D — Files in this repository worth reading before starting

`CHATGPT/2026-12-11-shared-shell-contact-us-english.md` (the most recent session log,
including the four bug fixes) · `DEPLOY.md` (Railway and the deploy path) ·
`tools/generated/live-urls.txt` (the crawl) · `tools/lib/sanitize.js` and
`richtext.js` (the allowlist that already works) · `tools/lib/github-content.js`
(persistence) · `tools/lib/github-auth.js` (auth).

## Appendix E — Decision log

Keep a running table here as decisions are made, so that no decision has to be
re-argued: date · decision · who decided · why · what it replaced.

| Date | Decision | By | Why |
|---|---|---|---|
| 2026-12-12 | Front end rebuilt from scratch; backend spine kept | Ege | the spine is proven, WordPress is not |
| 2026-12-12 | Clean new URLs with 301s from every old address | Ege | consistency now, SEO preserved |
| 2026-12-12 | Panel editor = Notion writing flow over a real block model | Ege | speed of writing with control of layout |
| 2026-12-12 | Repository language is English | Ege | public repo, two humans and two AIs read it |
