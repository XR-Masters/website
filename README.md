# xr-masters.com

A static site generated from markdown and block JSON. Content lives in `content/`,
pages are generated into `dist/`, and `dist/` is never committed.

The rules this codebase answers to are in `XR-MASTERS-MASTER-PROMPT.md`. What the last
session did, verified and left open is in `HANDOVER.md`. Read both before changing
anything.

## Running it

```
npm run build      # content/ + data/ -> dist/
npm run dev        # build, then serve dist/ on http://localhost:4000
npm test           # 101 tests: the contract (R9)
npm run check      # build + every site-wide check of Part 18.5
npm run build-twice # R3: the same inputs produce the same bytes
```

No dependencies to install: Node 20+ and nothing else.

## Where things are

```
content/     the source of truth for every item (news, projects, solutions, pages)
data/        site.json, navigation.json, clients.json, generated redirects.json
assets/      images, committed
public/      copied verbatim into dist (favicon, robots extras)
templates/   the shell, the components, the stylesheet, the one script
src/lib/     pure logic: types, urls, blocks, sanitizer, validation, index queries
src/build/   content -> dist
src/server/  serves dist with the redirect table
tools/       the checks
tests/       node:test
```

`src/lib/**` never touches the file system, the network or the environment; everything
else calls into it. That is what keeps the panel preview and the published page from
drifting apart.

## Adding a post by hand

Create `content/news/<yyyy-mm-dd>-<slug>.md` — the file name must match the `date` and
`slug` in its frontmatter, or the build says so. Then `npm run build`. From Stage 3 this
is what the panel does for you.

## Environment

| Name | Default | Purpose |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:4000` | canonical, `og:`, sitemap. Nothing else. |
| `PORT` | `4000` | dev server |

Everything else in Part 20.1 arrives with the panel in Stage 3.
