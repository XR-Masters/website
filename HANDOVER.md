# Handover — Stage 1, 12 December 2026

Written at the end of the session that built Stage 1 from an empty repository.
Read `XR-MASTERS-MASTER-PROMPT.md` first; this note only says what changed, what was
verified, and what is open.

## What this repository contained when the session started

One file: `XR-MASTERS-MASTER-PROMPT.md`. Nothing else — no `package.json`, no git
repository, none of the code Appendix D points at (`tools/lib/sanitize.js`,
`tools/lib/github-content.js`, `tools/lib/github-auth.js`, `tools/generated/live-urls.txt`,
`DEPLOY.md`, `CHATGPT/`). **Those files are not here.** Part 1.3 says the GitHub
persistence, the OAuth allowlist and the deploy path are kept and refactored; they cannot
be refactored from a copy that does not exist. Either point the next session at the old
repository, or Stage 3 writes persistence and auth from scratch.

## What was built

Stage 1 of Part 19: the system and the skeleton.

| Area | Where |
|---|---|
| Content type registry (L9) | `src/lib/types.js` |
| URLs, redirects, no-chain rule | `src/lib/urls.js` |
| Sanitizer and rich-text allowlist (R6, 6.6) | `src/lib/sanitize.js`, `src/lib/richtext.js` |
| Flat frontmatter parser, BOM refusal (6.1, L13) | `src/lib/frontmatter.js` |
| Block model and renderer, 18 types (6.5) | `src/lib/blocks.js` |
| Validation, shared by build and panel (6.4) | `src/lib/validate.js` |
| Generated lists (R13, L3) | `src/lib/index-query.js` |
| Shell: head, header, nav, footer — one file (L2) | `templates/shell.js` |
| Components: card, section, breadcrumb, load-more, CTA | `templates/components.js` |
| Tokens and the whole stylesheet (8.2) | `templates/site.css` |
| The only visitor-facing script, ~15 lines (8.5) | `templates/reveal.js` |
| Build pipeline (5.3) | `src/build/` |
| Dev server with the redirect table (5.4) | `src/server/server.js` |
| Checks (18.5, 18.6) | `tools/` |
| Tests (18.1, 18.2) | `tests/` |

Placeholder content: 4 news, 2 projects, 2 solutions, 4 static pages (about-us,
contact-us, newsletter, privacy-policy), 9 generated placeholder images. Every title
starts with "Placeholder" so nothing here can be mistaken for published copy.

Commands: `npm run build` · `npm run dev` · `npm test` · `npm run check` ·
`npm run build-twice`.

## Done and verified from here

- `npm test` — 101 tests, all green, twice in a row.
- `npm run check` — build, `bom-check`, `legacy-grep`, `link-check`, `a11y-check`,
  `weight-check`, `seo-check`, `build-twice`: all pass.
- Build twice over the same inputs: 35 files, 0 byte differences (R3).
- Editing one partial changes every page: asserted by a test that renders the header
  partial and requires it verbatim in every page (L2).
- A draft never reaches `dist/`; a validation failure names the file and the field and
  writes nothing; a misnamed file is an error.
- A featured or media post is still in Most Recent; an article never recommends itself.
- Weight: CSS 18.8 KB of a 60 KB budget, JS 0.8 KB of 30 KB, heaviest page well under
  150 KB.
- No inline event handler, no script on any page except the JSON-LD blocks and the one
  deferred reveal file.
- The dev server was driven by a real browser (L14), not only by tests. Screenshots in
  `tools/generated/`: `home-desktop.png` (1440), `article-desktop.png`,
  `keyboard-nav.png`, `home-viewport.png` (930, burger visible).
  - Keyboard: focusing the Solutions trigger opens its panel (320×340, `:focus-within`,
    no JavaScript) and the focus ring computes to `3px solid rgb(110,193,228)`.
  - Phone (390 px): the burger is a `<label>`, the checkbox toggles, the menu opens to
    15 reachable links, and `scrollY` is 0 before and after the click — no jump (L4).
  - Opening the page found two bugs that every passing check had missed; both are fixed
    and described below.

### What opening the page caught that the checks did not

1. **Sections stayed invisible when nothing scrolled.** The reveal enhancer hid every
   `.reveal` section as soon as it added the `js` class, and only an
   `IntersectionObserver` callback could bring them back. A full-page render — a
   screenshot tool, a print, a slow device where the observer is late — showed a page
   that was blank below the hero. `templates/reveal.js` now removes the `js` class after
   two seconds regardless, and the print stylesheet reveals everything. Without
   JavaScript nothing was ever hidden; this was the failure mode *with* it.
2. **The solutions grid was a fixed four columns**, so the two current solutions sat in
   quarter-width boxes with half the row empty. It is now
   `repeat(auto-fit, minmax(260px, 1fr))`, which is right for two solutions and for
   eight.

## Done but not verifiable from here

- **Lighthouse ≥ 95 on the three page types.** No browser in this environment. Run
  `npm run dev` and measure.
- **The keyboard-only run through the homepage and the navigation, recorded.** Tab order,
  the focus ring and the focus-opened panel were checked in a browser (above), but nobody
  has sat down and driven the whole site by keyboard, and nothing was recorded.
- **The load-more has never been clicked.** With four posts there are not yet nine items,
  so no batch control is rendered anywhere. Its CSS and markup are tested; its behaviour
  is not. Stage 2 brings 206 posts and the first real test of it.
- **The Playwright browser tests of 18.3.** Not written: Playwright is a dev dependency
  that needs a download this environment cannot do. The behaviours they must cover are
  listed in 18.3 and are the first thing Stage 2 should add.
- **Montserrat and Roboto as self-hosted WOFF2.** The licensed font files are not in the
  repository. The stylesheet names both families and falls back to the system stack, so
  nothing 404s and nothing is preloaded that does not exist. Drop the WOFF2 files in
  `public/fonts/`, add the `@font-face` rules and the two preloads.

## Found but deliberately not fixed

1. **`title` ≤ 60 characters (13.1) will not hold for the migrated posts.** With
   " · XR Masters" costing 13 characters, an item title has 47 left. Several real titles
   on the live site are three times that. `seo-check` enforces 60 today and will fail on
   most of the 206 posts. Needs a decision: a separate `seoTitle` field, automatic
   truncation, or a looser budget.
2. **`services` for projects has no controlled list yet** (6.3, Part 23 question 10), so
   the validator accepts any string. The check is written and switched off by an empty
   list in `src/lib/validate.js`.
3. **Cover images are PNG, not WebP, and their pixel width is not checked.** 6.2 asks for
   ≥ 1200 px wide WebP. Byte size is enforced (300 KB); decoding a WebP header to read
   its width needs the media pipeline, which is Stage 2 work. The placeholders are
   1600×900 PNGs generated by `tools/make-placeholders.js`.
4. **The three external navigation items of 10.1** (MyGeoVerse, XR Masters.TV,
   Consultancy) are not in `data/navigation.json`: their URLs are unknown and inventing
   one would be worse than omitting it.
5. **`solutions.features`** (6.3) is not implemented as frontmatter. Frontmatter is flat
   (6.1) and `features` is the one nested exception; the feature grid is expressible with
   a `columns` block today. Needs a decision: keep it in the body, or allow the one
   nested field.
6. **`url-check` has nothing to check yet.** `tools/generated/live-urls.txt` is not in
   this repository, so the tool skips with a message instead of passing quietly.
7. **No git repository.** `git init` has not been run; nothing is committed. Say the word
   and it will be, with `dist/` ignored (R4 is already asserted by a test against
   `.gitignore`).

## Open questions that now block work

All twelve of Part 23 still stand. The three that block Stage 2 on day one:

1. Where is the WordPress XML export, and where is the old repository with the crawl,
   the persistence and the auth modules?
2. Which standalone pages survive, and under what names (2.2)?
3. For the twelve slugs that exist as both a post and a project, and the `- Copy`
   duplicate: which one wins in each case?

The content model (Part 6) and the URL scheme (Part 7) also need Ege's sign-off before
Stage 2 starts, per 19.1.

## Decisions taken without asking

Listed because Part 21 asks for them.

- Zero runtime dependencies instead of one. `marked` is approved but Stage 1 never needs
  it: bodies are block JSON, and markdown only arrives with the migration. The test
  allows `marked` when Stage 2 wants it.
- Placeholder pages for `/contact-us/`, `/newsletter/` and `/privacy-policy/` rather
  than navigation items that lead nowhere. Each one says what it is and which stage
  replaces it.
- The quote block's attribution is `<cite>`, not `<footer>`, so a page has exactly one
  `footer` landmark.
- On a listing page the card titles are `h2`, not `h3`: there is no section heading
  between them and the `h1`, and heading levels must not skip.
- Card titles are links while the card is not, so body text stays selectable (8.4.2).
- The load-more checkbox is `position: fixed` and its batches nest, so one pair of CSS
  rules serves any number of batches and no id appears in the stylesheet (L4).
- The copyright line carries no year: a clock in the output would break byte
  idempotency once a year (R3).

---

# Stage 2 — Content and migration, 12 December 2026

## What it does

`node src/migrate/crawl.js` → `inventory.js` → `run.js`. Everything it fetches is
cached under `tools/cache/`, so a re-run is offline and idempotent.

The page list is our own crawl (258 addresses) plus the live site's REST API, which is
open and gave the authoritative inventory: 208 posts, 16 pages, 4 solutions. Projects
(52) and brand pages (26) are not exposed over REST and were read from their archives.
Total 306 source records, 322 rows in the report.

## Result

| | |
|---|---|
| Rows in the report | 322 — 264 migrated, 42 redirected, 13 needs Ege, 3 dropped |
| Items written | 276 (205 news, 52 projects, 4 solutions, 15 pages), 12 held as drafts |
| Blocks extracted | ~2 400, from 18 block types |
| Media | 276 files, 140 MB, deduplicated by content hash |
| Redirects | 310, all 301, one hop, no chains |
| Pages built | 269 |

`npm test` 101/101 green. `npm run check` all green: bom, legacy-grep, link-check
(11 423 internal references), a11y-check, weight-check, seo-check, build-twice,
and `url-check` over all 257 live addresses.

## Decisions taken without asking

- **A cover with no alt text in WordPress is carried as decorative (`coverAlt: ""`).**
  Almost no cover on the live site has alt text; holding 200 posts as drafts would have
  been a worse answer than shipping them with the image marked decorative, which is what
  an empty alt means. All of them are listed in the report.
- **An over-budget cover is a warning, not a build error.** 70 covers are over 300 KB.
  Re-encoding needs an image tool, and R5 says no new dependency without your approval.
- **`client` on a project is a warning.** The live pages do not carry the brand as data.
- **A draft, a "needs Ege" record and a retired page all redirect to their listing**, so
  no old address 404s while the decision is open.
- **Linked files over 8 MB stay on the old host** — six videos, 45–90 MB each. They are
  listed in the report and need a video service before the DNS cutover.
- **`#elementor-action` popup links became `/contact-us/`** — that popup *was* contact.
- **Heading levels are pulled back into a sequence that never skips**, order untouched.
- **`<title>` longer than 60 characters drops " · XR Masters" first, then truncates at a
  word boundary.** The `h1` always shows the whole title. This answers the open question
  from Stage 1.

## Found but deliberately not fixed

1. **70 covers over the 300 KB budget**, and the whole library is still JPEG/PNG rather
   than WebP. This is the one Part 15 promise the site does not keep yet.
2. **Ten slugs exist as both a post and a project** (2.4.2) and the `- Copy` duplicate is
   still there. Both pages are live; the script never picks a winner. Your answers go in
   `REWAMP/decisions.json` (`drop`, `typeOverride`) and the migration re-runs.
3. **Four counter widgets** still have no numbers — they are not in the HTML, JavaScript
   rendered them. Listed in the report.
4. **Tags are empty everywhere.** Free vocabulary is yours to assign; the migration never
   guesses one.
5. **Turkish pages are migrated as they are**, not marked `lang="tr"`.
6. **12 drafts**: four MyGeoVerse solutions with no cover, plus items with no teaser.
7. **No Playwright suite yet** — Stage 1's note still stands.

---

# Stage 3 in progress — the panel's backbone, 12 December 2026

Built so far (the server side; the editor UI is next):

| Piece | File | Rule it answers |
|---|---|---|
| Signed stateless sessions, 8 h TTL | `src/server/sessions.js` | Part 16 |
| GitHub OAuth + numeric-ID allowlist, fail closed | `src/server/auth.js` | R7 |
| GitHub Contents API, revisions, unsynced report | `src/server/persist.js` | R16, L6 |
| The content API of 12.9 | `src/server/api/items.js` | L5, L12 |
| `/admin`, `/auth/*`, `/api/*` routing with CSP | `src/server/panel-routes.js` | Part 16 |

Every API route that identifies an item takes both the type and the slug; there is no
function in the file that looks one up by slug alone (L5). A save with a stale `baseRev`
returns 409 with the current content (L12). A publish reports `synced: false` with a
reason rather than claiming success (R16).

12 new tests cover the denials: tampered token, wrong secret, expired session, no secret
configured, empty allowlist, id removed from the allowlist after sign-in, a GitHub user
who is not on the list, and a path built from a hostile slug. 113 tests green.

Still to build: the editor itself (12.3–12.7), the media API, the preview route, and the
Playwright journey of 18.4.

Environment it needs: `SESSION_SECRET` (32+ chars), `GITHUB_CLIENT_ID`,
`GITHUB_CLIENT_SECRET`, `ALLOWED_GITHUB_IDS`, `GITHUB_TOKEN`, `GIT_REPO`, `GIT_BRANCH`.
With none of them set, `/admin` shows the sign-in page and every API route answers 401 —
which is the correct behaviour, not a bug.

## Also done this round

- **`data/clients.json` built from the live site**: 25 of 26 brands with their logos, so
  the Customer Success strip on the homepage is real. Microsoft is not in the homepage
  loop on the live site and has no logo; it is listed in `_missing`. Which project each
  logo links to is still Ege's to say, so no link is guessed (9.1).
- **Listings are paginated**: `/news/`, `/news/page/2/` … six pages, 36 items each, with
  the CSS-only load-more inside each page. One page with 200 cards was 196 KB against a
  150 KB budget; this keeps both the budget and the load-more, with no JavaScript.
- **The logo is bigger**: 52 px mark, 1.375 rem wordmark, 88 px header. The real brand
  SVG replaces `.logo-mark` and inherits the size.
- **MyGeoVerse is in the navigation** (`https://www.mygeoverse.com/`, new tab) and the
  app download page is now `/app/`, in the top menu and the footer, 301 from
  `/mygeoverse-download-page/`.

## Stage 3 — the editor is in

Built this round, with tests first where tests could see it:

- **Media API** (`src/server/api/media.js`): uploads judged by magic bytes rather than by
  what the client calls the file, 10 MB cap, EXIF stripped from JPEGs, the file name
  generated here. SVG is refused outright — it can carry script (R6).
- **Preview API** (`src/server/api/preview.js`): rendered by the same `renderItem` the
  build uses, with the draft in the index, so lists behave exactly as they will once it
  is published. Never an approximation (12.5).
- **The panel** (`panel/`): dashboard, lists with search, and the document editor —
  block document, `/` menu, markdown shortcuts (`## `, `- `, `1. `, `> `), per-block
  menu, right rail (slug, date, teaser with a counter, cover + alt, tags, sections,
  status), preview at phone/tablet/desktop widths, autosave to local storage, and the
  409 comparison that keeps the author's text (L12). No `alert`, `confirm` or `prompt`
  anywhere; every dialog is in-page, focus-trapped and Escape-closable (R15).
- **One allowlist, not two**: the panel imports `src/lib/richtext.js` and
  `src/lib/sanitize.js` straight from the server, so pasted text is cleaned by the very
  same code the build uses. A test asserts the served file is byte-identical.
- **One token file**: `templates/tokens.css` now holds every colour and size; the build
  prepends it to the stylesheet and the panel imports it. The R12 test caught the panel
  duplicating all eight brand colours — that is what it is for.

Tests: 134 green. The new ones cover every API denial without a session, a session whose
id left the allowlist, path-traversal attempts through `/admin/`, a PHP file wearing a
`.png` name, a stale-revision 409 carrying the current content, a rename that moves the
file, and the panel modules parsing at all — a syntax error in a browser module fails
silently and would ship as a blank screen.

Still open before Stage 3 can be signed off: the Playwright journey of 18.4 (create →
publish → live → delete) in a real browser, the media library screen, and Ege publishing
a post himself. That last one needs a GitHub OAuth app and the numeric GitHub IDs of
whoever gets access.

---

# Stage 4 — the forms, 12 December 2026

The three forms of Part 11 are real pages now, with real thank-you pages. On the old
site Contact Us was a popup that rode hidden on 315 pages and swallowed the click meant
for it; none of that survives.

| Address | What it is |
|---|---|
| `/contact-us/` + `/contact-us/thanks/` | name, email, organisation, reason, message, consent |
| `/newsletter/` + `/newsletter/thanks/` | name, email, consent |
| `/become-a-tester/` + `/become-a-tester/thanks/` | name, email, device, platform, city, how they heard, message, consent |

- **Every field is defined once**, in `data/forms.json`. The page, the server-side
  validation and the thank-you text all read that file (R12).
- **Plain HTML POST** to its own address: no `fetch`, no JSON body, no client-only
  validation, no submit handler. A test asserts the markup contract and that no form
  page carries a script (R1, R2).
- **The server repeats every rule the markup states** (`src/server/forms.js`). Errors
  come back on the same page with 422, as a summary of links to the invalid fields, with
  `aria-invalid` and `aria-describedby` wired and everything the visitor typed still in
  place.
- **Two quiet spam checks**: a honeypot field and a minimum fill time. Spam is answered
  exactly like success, so a bot learns nothing. Submissions are rate limited per address.
- **No personal data ever reaches the repository** (R8): a valid submission is forwarded
  to `FORMS_ENDPOINT` and nothing is written to disk.
- **With no endpoint configured the form is replaced by an explanation and an email
  address** — never a form that silently goes nowhere (11.2).

15 new tests, 151 green in total.

## What Stage 4 still needs

1. **`FORMS_ENDPOINT`**: which service receives submissions (Part 23, question 6).
   Until it is set, the three pages explain themselves instead of pretending.
2. The thank-you wording in `data/forms.json` is mine, not yours — change it there.
3. Share previews verified on WhatsApp and LinkedIn, Lighthouse on four page types,
   the Railway deploy and the DNS cutover with Ali. None of those can be done from here.

---

# Stage 4 continued — fonts, images, deploy

## The two open items from Stage 1 and 2 are closed

**Montserrat and Roboto are self-hosted.** `npm run fonts` fetches them
(`tools/fetch-fonts.js`): Montserrat 600/700 and Roboto 400/500, latin and
latin-ext — latin-ext is what carries ğ ı ş ç ö ü. Both licences allow hosting:
Montserrat is OFL, Roboto is Apache 2.0. The site asks Google for nothing. The two
faces above the fold are preloaded.

Eight files sit in `public/fonts` (174 KB), but a page downloads the four latin
files — **79.7 KB against the 120 KB budget**. `weight-check` now measures exactly
that, rather than what happens to be on disk.

**The library is WebP.** `npm run images` (`tools/convert-images.js`) converts every
referenced image at quality 82, max 1600 px, rewrites the references in `content/`
and `data/clients.json`, and deletes the originals. A cover that still misses the
300 KB budget gets lower quality and then a smaller width, never below the 1200 px a
cover is supposed to be.

| | before | after |
|---|---|---|
| assets/ | 140 MB | **30 MB** |
| covers over 300 KB | 69 | **0** |

`weight-check` now fails if any page's `og:image` is over 300 KB, so this cannot
quietly come back.

**sharp is a dev dependency**, used by that tool and nothing else. R5 forbids a new
*runtime* dependency; the site still ships with zero, the Dockerfile deletes
`devDependencies` before installing, and a test asserts that no file the server
loads imports sharp.

## Deploying is written down

`Dockerfile`, `.dockerignore` and `DEPLOY.md`: the image is node plus this
repository, the build runs during the image build *and* on start (20.2), and the
runbook spells out the SHA-at-the-tip rule, the rollback, and the DNS cutover with
the step everybody forgets — updating `PUBLIC_URL` the moment DNS switches.

Seven tests keep the runbook honest, including one that reads every `env.X` in the
server and build code and fails if `DEPLOY.md` does not document it. It caught
`LEGACY_ORIGIN` on the first run.

**158 tests green. Every check green.**

## What is left

- Playwright journeys (18.3, 18.4) — the install is not possible from here.
- The media library screen in the panel (12.6); uploading from inside a post works.
- Lighthouse, share previews on WhatsApp and LinkedIn, and the cutover itself.
- Your answers: `FORMS_ENDPOINT`, the GitHub OAuth app, the numeric panel ids, the
  ten duplicate slugs, and the six videos still on the old host.

---

# The browser tests exist now (18.3, 18.4)

Playwright installed, Chromium downloaded, and the journeys the master prompt asks
for are running: **179 tests green**, 21 of them in a real browser.

`tests/browser.test.js` — the visitor: no page throws a script error with or without
JavaScript; the navigation panel opens on hover *and* on focus; Contact navigates on
the first click; the whole site works with JavaScript disabled; paging to older items
starts at the top; an article never recommends itself; a form with a missing field
comes back with a summary that focuses the field; the phone burger opens without
scrolling; reduced motion really stops transitions; the skip link is first and works;
the focus ring is 3 px; the fonts load and `h1` really is Montserrat.

`tests/panel-journey.test.js` — the editor, signed in: the panel loads and throws
nothing, the blog list shows what is published, a post is written block by block
through the `/` menu, the preview is the real page in an iframe, **publishing without
a cover is refused with the field named**, a cover is uploaded through the real file
chooser and the post goes live and appears in the listing, a dialog is focus-trapped
and Escape cancels instead of deleting, deleting removes the file and the page
answers 404, and `?` opens the shortcut list.

## Two bugs only the browser could find — which is the whole point of L14

1. **The load-more scrolled the page, exactly as L4 describes.** Clicking its label
   moved focus to the hidden checkbox and Chrome scrolled 600 → 1240 px. I proved it
   was the label activation (setting the checkbox from script does not move the page),
   and that neither `position: fixed`, `overflow-anchor` nor keeping the label in
   layout prevents it. **It cannot be fixed in CSS**, so the in-page load-more is
   gone. Listings were already paginated — `/news/`, `/news/page/2/` … six pages of
   36 — and the pager is plain links that work with JavaScript off. This is a
   deliberate deviation from 8.4.8 in favour of L4 and R1, and the browser test
   now guards it.
2. **An invisible overlay covered the entire panel.** `.dialog-host { display: grid }`
   beats the `hidden` attribute, so the empty dialog host sat over everything and
   swallowed every click. Every reading test passed; every clicking test failed.
   One line fixed it: `.dialog-host[hidden] { display: none; }`.

Neither was visible to 158 passing unit and HTTP tests.

## Running them

`npm test` runs everything, browser tests included (~90 s). Playwright is a dev
dependency; `npx playwright install chromium` is needed once on a new machine. CI
should run the same command.

---

# Design pass and the Part 15 lab targets, 12 December 2026

## What Ege asked for, and what it changed

**"Too much white."** The page opened on an empty white field and the Solutions band
was missing entirely. Three causes, all fixed:
- the hero had no image, so half the first screen was blank;
- **all four solutions were drafts** — the migration had held them back for having no
  cover, while each one carried images in its own body. Those are covers now, and the
  band, the navigation panel, the footer and `/solutions/` are populated;
- no two bands may now be white in a row: hero (mist) → Solutions → Featured (mist) →
  Most recent → Brands → Newsletter (mist) → navy footer. Section padding came down,
  and the solution boxes and logo strip became one bordered panel instead of islands
  floating in paper.

Articles and pages open on a full-bleed mist band carrying breadcrumb, title, date and
lede, so a 760 px reading column never sits alone in white.

**"Make the photo a big bar, like the old site."** The hero is a full-width banner
again: the studio's own photograph, the headline over it on a scrim, and the navy claim
strip underneath that the old site had. The scrim is not decoration — it is what keeps
white text legible over a photograph.

**"Softer corners, and living lines at the edges."** `--radius` is 12 px and applies to
card media, covers, body images, the solutions panel, the logo strip and form fields.
Two ribbons — one orange, one sky — weave down the window edges and drift slowly. They
are CSS on `body::before/::after`: no markup, nothing tabbable, stopped under
`prefers-reduced-motion`, and gone below 1200 px.

## Lighthouse, measured rather than assumed

`npm run lighthouse` (mobile, 4× CPU throttling). Report in `REWAMP/lighthouse.md`.

| Page | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| home | 99 | 100 | 100 | 100 |
| listing | 98 | 100 | 100 | 100 |
| article | 100 | 100 | 100 | 100 |
| project | 100 | 100 | 100 | 100 |
| form | 100 | 100 | 100 | 100 |

Three real faults it found, all mine, all fixed:

1. **Contrast.** The orange eyebrow label on white is 3.3:1 — and 8.2 says plainly that
   orange is never body copy. It is blue now. The primary button keeps its orange and
   its text became 19 px/700, which is the large-text exemption 8.2 names.
   Accessibility went 96 → 100 everywhere.
2. **Covers served at full size.** A 219 KB cover was painting an 800 px card. The
   listing sat at 83. `npm run images:responsive` now writes 400 and 800 px variants and
   the renderer offers them through `srcset`; the first card on a page loads eagerly
   with `fetchpriority="high"`. The listing is 98, with items per page down from 36 to 12.
   `link-check` now validates every candidate in a `srcset`, and it immediately caught
   the renderer promising variants that do not exist for covers narrower than 800 px —
   which is why `data/image-variants.json` records what was really written.
3. **The rails cost 1.3 seconds of blocking time.** Animating `background-position`
   repaints a full-height fixed element every frame. They move with `transform` now,
   on the compositor: 1312 ms → 16 ms, home 74 → 99.

179 tests green, every check green.

## The glitched Solutions panel — cause, then fix

Ege sent a screenshot of the Solutions navigation panel with every title broken one
letter per line. Measured in the browser before touching anything:

```
hasIcon: false        children: [np-title, np-summary]
gridCols: "32px 226px"
titleWidth: 32        <- the title was in the icon column
panelHeight: 743      in a 900 px window
```

**Cause.** `.np-solution > a` reserved a fixed 32 px first column for the icon.
`.np-summary` was explicitly placed in column 2; the title was not, so auto-flow put
it in column 1 — 32 px wide. Every migrated solution has no icon, so every solution
title wrapped inside a 32 px box. The panel was also printing four long Turkish
summaries in full, which is why it nearly filled the window.

**Fix**, three lines: the icon column is `auto` so it collapses when there is no
icon, the title and summary are both placed in column 2 explicitly, and the summary
is clamped to two lines. The panel also takes `max-height` and scrolls rather than
running off the screen. Title width 32 → 258 px, one line; panel 743 → 480 px.

A browser test now asserts a panel title is wider than 120 px, wraps over at most two
lines, and that the panel ends above the fold. 180 tests green.

## Logos

**The brand mark is in.** The only XR Masters logo the old site holds is
`XR-Masters-Logo-Guide-v1-1.png`, 90 × 88 px — there is no SVG anywhere on it, and
no wordmark version. It is migrated to `public/brand/xr-masters-mark.webp` (220 px,
16 KB) and now stands in the header and the footer in place of the "XR" box.

The mark already carries the word *Masters*, so the link does not repeat it in text;
it is labelled instead (`aria-label="XR Masters — home"`), and the image is
decorative. On the navy footer the mark sits on a white plate, because its blue
would otherwise disappear into the background.

**This is the ceiling until Ege sends the vector** (Part 23, question 8): at 52 px it
is crisp, but it will soften on a retina screen and it cannot be used large. An SVG
would fix both and weigh less.

**Client logos**: 25 of the 26 brands are placed on the homepage, read from the live
homepage loop. Microsoft is not in that loop and has no file anywhere on the old
site — it is listed in `_missing` in `data/clients.json`. None of the logos links to
a project yet: which brand belongs to which project is Ege's to say, and 9.1 asks for
that link, so the migration refuses to guess it.

---

# CI and the media library

## CI (18.7)

`.github/workflows/ci.yml`: on every push and pull request, GitHub Actions installs
the tools, installs Chromium, then runs `npm run build`, `npm test` (the Playwright
journeys included), `npm run check` and `npm run lighthouse`, and keeps the two
reports as artefacts. Nothing in it is special to one machine; it is the same four
commands anyone runs here.

Scripts now registered: `build`, `dev`, `test`, `check`, `build-twice`, `migrate`,
`images`, `images:responsive`, `fonts`, `lighthouse`.

## The media library (12.6)

`/admin/#/media` lists every asset — 306 files — with a thumbnail, its path, size and
pixel dimensions, and **what uses it**, read from `content/` and `data/`. The 400 and
800 px variants are folded into their parent rather than listed separately.

- Search by file name, and a filter for files nothing uses (8 of them today).
- **Deleting a file something still points at is refused**, with the list of items
  that use it — the panel explains instead of deleting (12.6).
- Deleting an unused file removes its variants too, and says plainly when GitHub is
  not configured rather than claiming a sync.
- A path that is not an asset path is refused before anything touches the disk.

Eight new tests, one of them driving the screen in a real browser. 188 green, every
check green.

---

# The panel is complete, 12 December 2026

Everything Part 12 asks for now exists, except the three things that need Ege.

| 12.x | What it is | Where |
|---|---|---|
| 12.1 | Dashboard, Blog, Projects, Solutions, Pages, **Media**, **Clients**, **Settings** | `panel/index.html` |
| 12.1 | Solutions **reorder** from the list, writing the `order` field | `panel/views.js` |
| 12.2 | Status chips: Published · Draft · **Scheduled**, **Duplicate** action | `src/server/api/items.js` |
| 12.3 | `/` menu, markdown shortcuts, block menu, **selection toolbar** (bold, italic, underline, link, clear) | `panel/panel.js` |
| 12.4 | Right rail, **SEO preview** showing the Google result and the share card | `panel/views.js` |
| 12.5 | Preview rendered by the build itself | `src/server/api/preview.js` |
| 12.6 | Media library with "used on" and a refusal to delete what is in use | `src/server/api/media.js` |
| 12.7 | Autosave, publish, **unsynced reporting**, 409 comparison | `panel/views.js`, `src/server/persist.js` |
| 12.9 | The whole API, every item route carrying `(type, slug)` | `src/server/api/` |

## What was added this round

- **Clients editor**: every brand, its logo, and a dropdown that points it at a
  project — which is the link 9.1 asks for and the migration refused to guess.
- **Settings**: `site.json` and `navigation.json` edited as JSON with validation on
  the way in, plus the generated redirect table shown read-only, because the build
  owns it (7.2).
- **The data API** (`src/server/api/data.js`) touches four named files and nothing
  else; a brand with a logo that is not in the repository, or a link the allowlist
  refuses, is refused with the field named. Stale revisions return 409 like items do.
- **Scheduled publishing**: an item dated ahead with `draft: false` stays out of
  `dist/` until the day arrives, then publishes itself with no second action. Tested
  by building the same content twice with two different dates.
- **Duplicate**: a copy as a draft, with its own slug, opened for editing.
- **Selection toolbar**: bold, italic, underline, link, clear. The link asks for its
  address in an in-page dialog — `prompt()` is forbidden (R15) — and everything it
  produces still passes through the shared allowlist.
- **SEO preview**: the title cut at 60 characters, the description at 160, and the
  share card with the real cover, updating as you type.
- **The dashboard tells the truth**: whether the site still builds, how many items
  are published, drafted and scheduled, and — when GitHub is configured — exactly
  which files it has never seen (L6). The server prints the same list at startup.
  A test asserts no token can reach the panel.

**204 tests green** (21 of them in a real browser), every check green, Lighthouse
98–100 across the four page types.

---

# The client's own words, the full navigation, and the unstyled panel

## The panel had no CSS — a real bug, now fixed

The gate answered **every** request under `/admin/` with the sign-in page, including
`/admin/panel.css`. The sign-in page asked for its own stylesheet and was handed
itself, so the panel appeared unstyled to anyone not yet signed in. Two stylesheets —
`panel.css` and `tokens.css` — are now served without a session, because they carry
no data; the editor's JavaScript stays shut. A test asserts the content type of both
and that `panel.js`, `views.js` and the shared sanitizer are still refused to a
stranger. None of the 204 tests had caught it: they all checked the signed-in path.

## The navigation is complete (10.1)

Both missing addresses were on the old site all along:

- **XR Masters.TV** → `https://www.youtube.com/c/XRMasters`
- **Consultancy** → `https://xrmconsultancy.com/`

Nine items now: Solutions, Projects, News, About us, Get the app, Contact,
MyGeoVerse, XR Masters.TV, Consultancy — the last three external, in a new tab.

## The marketing copy is theirs again

Ege's point stands: the big texts were written by marketing people and I had replaced
several with my own. Everything below is now copied from the live site, and it all
lives in `data/site.json` so a heading is written once (R12):

| Where | Their words |
|---|---|
| Hero | *Building Location-aware AI Agents !* |
| Strip under the hero | *We are the Creators of MyGeoVerse !* |
| Solutions | *Our Solutions at a Glance* |
| News section | *Updates & Recent Accomplishments*, link *Visit The Blog* |
| Clients | *Customer Success Stories* — *Click on the logos for more* |
| Media | *XR Masters Media Coverage*, link *Click for More Media Stories* |
| Newsletter | *Join Our Newsletter* |
| CTA | *Contact Us* |
| Footer | *© VR Masters, LLC (DBA: XR Masters)* |

My invented hero sentence is gone; the live hero carries only the headline over the
photograph, and so does this one. The three tests that asserted my headings now read
them from `data/site.json` instead, so rewriting copy can never break a test.

**205 tests green, every check green.**

---

# The icon, the sign-in page, and who may edit

## The browser-bar icon is the logo now

`public/favicon.svg` was a square I drew by hand. It is gone. The real mark is
rendered at three sizes from `public/brand/xr-masters-mark.webp`, each on white,
because the logo is transparent and would disappear into a dark browser bar:

| File | Used for |
|---|---|
| `favicon-32.png` | the browser tab |
| `favicon-180.png` | the icon iOS uses when a page is saved to a home screen |
| `favicon-512.png` | large contexts |

A test asserts that every icon a page declares really exists in `dist/`, and that
the hand-drawn one has not come back.

## The sign-in page carries the brand

`/admin/` shows the mark above the title, on a white card. The mark is served to
someone signed out — the same exception the two stylesheets have — while the
editor's JavaScript stays shut. The panel's own header shows the mark too, in place
of the "XR" box.

## Who may sign in — from the old panel

`Website_XR-Masters/tools/lib/github-auth.js` carried the allowlist, and it is
**three accounts for two people**: Ali has two.

| Id | Login | Person |
|---|---|---|
| 285970571 | `Ek1923` | Ege Baykal |
| 77295299 | `ahantal` | Ali C. Hantal |
| 352964846 | `aihantal` | Ali C. Hantal (second account) |

```
ALLOWED_GITHUB_IDS=285970571,77295299,352964846
```

`ahantal` and `aihantal` look alike and are separate accounts; both belong there.
Written into `DEPLOY.md`. Ids, never usernames — a username can change hands (R7).

**The OAuth app already exists.** Its client id and secret are in the old repository
at `tools/lib/oauth.local.js` (gitignored there). They go into `GITHUB_CLIENT_ID` and
`GITHUB_CLIENT_SECRET` as environment variables — **never into a file here**, because
this repository is public (R8). The callback to add to the OAuth app is
`<PUBLIC_URL>/auth/callback`; the old panel used `/api/callback`, so that address
needs adding.

**208 tests green, every check green.**

---

# The logo without a plate, the grey default, and the article layout

## The logo stands on its own

The official site serves the mark transparent, with nothing behind it, and uses the
same file as its browser icon. So do we now: the white plate is gone from the footer,
from the panel header and from the sign-in page, and the three icons are rendered
from the mark with a transparent background.

## The grey default has a job

`XRM-Default-Blog-Featured-Image` from the old media library is now
`public/brand/default-cover.webp`. It stands in for an item that has no cover of its
own — a card is never a hole, and a link shared without a picture never shows an
empty preview (L8). It is marked decorative, because it says nothing about the item.

## The article was cramped; now it is not

Measured first: the body was **16 px in a 760 px column inside a 1440 px window**.

- The reading column is 820 px and the body 18 px at 1.75 line height.
- The cover runs **edge to edge**: `.article` is a three-column grid where the text
  sits in the middle track and the cover spans the full one. No extra markup, no
  horizontal scrollbar (asserted).
- Figures, galleries and videos inside the body bleed past the text column.

**The panel writes in the same template.** `panel.css` reads the same tokens, so the
editor's column, type size, line height and heading scale now match the published
article exactly — which is what 12.3 means by "what you type is what the page looks
like". The preview was already the real renderer.

## Featured no longer hides

It was another row of cards under a quiet heading. Each featured item is now a
full-width editorial block — image beside the text, big title — and they alternate
sides. The grid below it is unchanged, so the difference is the point.

## And the panel got faster

Drawing the dashboard asked for the content three times, and each ask parsed 273
files: about two seconds. `collect()` now caches against a signature of file count
and newest modification time, so a repeat call costs nothing and any change still
invalidates it immediately. **575 ms → 27 ms** for three calls.

**208 tests green, every check green, Lighthouse 98–100.**

---

# Deployed, 12 December 2026

## The repository

`XR-Masters/website` — and it was **not empty**. It held the previous site: 2 599
files, 449 MB, with its own `panel/`, `content/` and deploy setup. That is the
repository Appendix D points at and that I had reported missing.

I did not force-push over it. The rebuild went in as a merge that keeps our tree and
the old history as a parent, so commit `ce81bf8` and everything in it is still
reachable with `git show ce81bf8` or `git checkout ce81bf8 -- <path>`. Nothing was
deleted from the record.

What is committed: 920 files, 35 MB packed. `tools/cache/` (74 MB of crawl and media
cache, regenerable, and a copy of the old WordPress HTML) is ignored, as is `dist/`
(R4). `.gitattributes` forces LF everywhere, because `bom-check` refuses CRLF and
Windows would otherwise rewrite every file on checkout (L13).

## Railway — live

Project **XRM-WEB**, service **website**, already existed with `GITHUB_CLIENT_ID`,
`GITHUB_CLIENT_SECRET`, `GITHUB_TOKEN` and `PUBLIC_URL` set. Three variables our
server needs were missing and are now set:

| Variable | Value |
|---|---|
| `SESSION_SECRET` | generated, 64 characters, never printed |
| `ALLOWED_GITHUB_IDS` | `285970571,77295299,352964846` |
| `GIT_REPO` | `XR-Masters/website` |

`FORMS_ENDPOINT` is still unset on purpose: the three form pages show their
"not connected yet" message instead of a form that goes nowhere (11.2).

**https://website-production-7799.up.railway.app** is serving the rebuild. Verified
against the running deployment:

- the homepage carries our stylesheet and the claim band, and **zero** occurrences of
  `elementor` — the tripwire holds in production, not just in `dist/`;
- `/`, `/news/`, `/solutions/`, `/contact-us/`, `/admin/`, `/sitemap.xml` all answer 200;
- `/xperiences/castrol-product-visualization/` → 301 → `/projects/castrol-product-visualization/`;
  `/our-solutions-2-2/` → `/solutions/`; `/elementor_reflogo/beymen/` → `/projects/`;
  `/mygeoverse-download-page/` → `/app/`;
- `/admin/` shows the branded sign-in page; `/api/items` answers **401** without a session.

## GitHub Pages — published, but on the wrong path

The workflow builds `dist/` and deploys it; the run is green and
**https://xr-masters.github.io/website/** answers 200. But a *project* Pages site
lives under `/website/`, while every internal link here is root-relative (R14), so
`/news/` resolves to `xr-masters.github.io/news/` → 404.

Two ways to make Pages real, and both are yours to pick:

1. **Give Pages a custom domain** (Settings → Pages → Custom domain), for example
   `preview.xr-masters.com`. Root paths then work and nothing in the build changes.
2. **Rename the repository to `XR-Masters.github.io`**, which serves at the domain
   root.

Until then Pages is a mirror whose inner links do not resolve. Railway is the real
site, and Cloudflare should point at Railway.

## CI found a real bug

The first CI run failed where this machine never did: every step after saving a post
timed out. The cause was not slowness. An autosave timer that fired a few hundred
milliseconds **after** Save finished wrote the local draft back, so reopening the item
asked whether to restore a draft that had just been published — and that dialog
blocked everything behind it. The timer is now cleared when a save starts and again
when it succeeds, and it refuses to write while the document is not dirty. A test
reopens an item straight after saving and asserts no dialog appears.

**213 tests green here and on CI**, every check green, Lighthouse 98–100.
