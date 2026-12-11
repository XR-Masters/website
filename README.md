# website

XR Masters corporate site + a custom-built content panel that publishes to it.
`site/` is a STATIC copy of a WordPress export (live, ~300+ pages); the panel
generates markdown/block content on top of it. No framework; the only runtime
dependency is `marked`.

## Structure

```
site/      static site (the folder that gets served; live WordPress export)
content/   content from the panel: content/news, content/projects, content/pages
panel/     content panel (index.html + app.js + builder.js + style.css, no framework)
tools/     build, audit, dev-server, template extraction
tools/lib/ shared modules (render, blocks, homepage, sanitize, github-auth, ...)
tests/     node:test (199+ tests)
```

## Content types and URL structure

The URL structure is IDENTICAL to the live site and must stay that way (`tools/lib/content-types.js`):

| type | panel category | URL |
|---|---|---|
| news/blog | `news` | `/<slug>/` |
| project | `projects` | `/xperiences/<slug>/` |

Every post is **always** a blog post. It can additionally have zero or more
**placement tags** (`sections`) — these do NOT change the URL or template;
they only control where the post appears on the homepage: `featured`, `media`,
`customer-success`. Stored in frontmatter as a comma-separated single string
(`sections: "featured, media"`).

> Other paths inside `site/` such as `/solution/...` and `/elementor_reflogo/...`
> are frozen WordPress pages; they are not produced by the panel and must not be
> edited manually.

## Homepage sections (stack model)

The homepage is regenerated on every build from a **CLEAN pristine base**
(`tools/generated/home-base.html`, stored once) plus the current posts — never
from its own previous output. This makes the sections a deterministic "stack":
new posts appear at the top, older ones are remembered, deleting a post
automatically restores the previous one, and deleting all posts restores the
original WordPress posts. Ordering uses the permanent `published` ISO timestamp
(also correct for multiple posts on the same day).

| section | location | shows |
|---|---|---|
| Featured | 2 large posts below "Updates & Recent" (`wpcap-grid-desktop-2`) | newest 2 `featured` + originals |
| Recent (9-grid) | below that (`wpcap-grid-desktop-3`) | newest 9 news |
| Media Coverage | bottom of page ("XR Masters Media Coverage") | newest 2 `media` |
| Customer Success | logo carousel | `customer-success` + logo (HONOUR system: added, persists, removable from panel) |

Logic lives in `tools/lib/homepage.js` + `tools/build.js`. Everything is idempotent.

## Page Builder (block editor)

The panel includes a visual block editor (`panel/builder.js`); content is
stored as a JSON array of blocks (`editor: blocks`) and converted to SAFE HTML
by `tools/lib/blocks.js` (the same renderer is used for both the canvas and
published output). No raw HTML; styles go through an allowlist, video IDs
through a strict regex (YouTube -> youtube-nocookie).

## Commands

```
npm test                      run tests (node:test)
npm run build                 content/*.md -> site/ + homepage + sitemap + robots
npm run audit                 checks ALL references on ALL pages
npm run extract-templates     re-extracts templates from existing pages
npm run test-panel            Playwright panel checks (dev dependency)
node tools/dev-server.js      panel + site -> http://127.0.0.1:4000 (panel at /admin)
```

After any change to `site/`, `npm run audit` **must report "NO ISSUES"**.

## Publishing (GitHub Pages)

There is a GitHub Pages workflow: every push to `main` that changes anything under
`site/` makes `.github/workflows/pages.yml` publish the `site/` folder only.
Settings > Pages > Source must be **"GitHub Actions"**; with "Deploy from a branch"
the repository root (the README) gets published instead.

Asset paths are root-absolute, so the site only works correctly at the root of a
domain. Under `xr-masters.github.io/website/` images and links are broken; a custom
domain is needed to test it. Until then Railway is the test environment -- see
`DEPLOY.md`.

## Panel login (GitHub OAuth)

Login is via GitHub only; no email/password, no bypass, completely closed if
unconfigured (fail-closed). Authorised accounts are stored in `tools/lib/github-auth.js`
in the `ALLOWED` list, keyed by **numeric GitHub user ID** (usernames are not
trusted because they can be changed). Every write endpoint requires a valid session.
`client_secret` stays on the server; sessions are stored in an httpOnly +
SameSite=Strict + (on HTTPS) Secure cookie.

Local setup:

1. GitHub > Settings > Developer settings > OAuth Apps > **New OAuth App**
   - Homepage URL: `http://127.0.0.1:4000/`
   - Authorization callback URL: `http://127.0.0.1:4000/api/callback`
2. `tools/lib/oauth.local.example.js` -> `oauth.local.js` (copy and fill in; in `.gitignore`).
   Alternative: `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` environment variables.
3. `node tools/dev-server.js`

## Deployment (Railway)

The panel + site run as a Docker image on Railway (`Dockerfile`: `npm ci
--omit=dev` + `npm run build`). Content published from the panel is written to
the repo via the GitHub Contents API (`tools/lib/github-content.js`), as are
uploaded media files; this ensures they survive across deploys (`GITHUB_TOKEN`
env var required). `site/index.html` stays CLEAN in the repo — every deploy
regenerates it from the pristine base.

The service tracks the default branch `main` but the panel code lives on
`panel/wp-block-post-editor`; automatic deploy is OFF. A specific commit SHA is
deployed via the GraphQL API (`serviceInstanceDeployV2`). Env vars: `PUBLIC_URL`,
`GIT_BRANCH`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_TOKEN`.

## Security rules

`site/` is the LIVE site: bulk operations, reformatting, and deletion are
prohibited. Generated pages are marked with `class="xrm-schema"`; deletion is
only allowed when that marker is present. Markdown strips all raw HTML completely
(`tools/lib/sanitize.js`). For detailed rules see `PANEL-TUNING-PROMPT.md`
(F1-F20) and `PANEL-PROMPT-NL.md` (F21-F27) at the repo root.
