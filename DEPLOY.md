# Deploy -- Railway + Cloudflare

Everything needed to bring this system up from scratch. Order matters:
**GitHub App -> Railway -> Cloudflare**.

---

## 0) How the system works (short)

A single Node process (`tools/dev-server.js`) serves two things at once:

| Path | What |
|---|---|
| `/` | Static site (`site/` folder, WordPress export + generated pages) |
| `/admin/` | Content panel (block editor) |
| `/api/*` | Panel API (session, publish, media upload) |

**Content flow:** publish from the panel -> `content/*.md` is written ->
`npm run build` generates pages under `site/` -> the same markdown is written
to the repo via the **GitHub Contents API** (persistence). On every deploy,
Docker runs `npm run build`, so the site is regenerated from the content in
GitHub.

> **Why is persistence in GitHub?** The Railway container's disk is ephemeral;
> it resets on deploy. Because content and uploaded images live in the repo,
> they are never lost.

---

## 1) Requirements

- **GitHub account** + repo (currently `XR-Masters/website`)
- **Railway account** (Hobby tier is sufficient)
- **Cloudflare account** + domain (`xr-masters.com`)
- Node 18+ (local development only)

---

## 2) GitHub App (panel login)

The panel uses no passwords; login is via **GitHub OAuth**.

1. GitHub -> Settings -> Developer settings -> **GitHub Apps** -> *New GitHub App*
2. Fields:
   - **Homepage URL:** `https://<your-domain>`
   - **Callback URL:** `https://<your-domain>/api/callback`
   - **Webhook:** disabled
   - **Permissions:** Account -> *Email addresses: Read-only* (sufficient)
3. Make the App **Public** (otherwise only the owner can log in)
4. Save the **Client ID** and the **Client Secret** you generate

### Who can log in
Access is granted by **numeric GitHub ID**, not username
(`tools/lib/github-auth.js` -> `ALLOWED`). To add someone, put their ID there
(`https://api.github.com/users/<username>` -> `id`).

### Content-write token
For the panel to write content to the repo a **classic Personal Access Token**
is required: scope **`repo`**, from an account that has push access to the repo.

---

## 3) Railway

### 3.1 Create the service
1. Railway -> **New Project -> Deploy from GitHub repo** -> this repo
2. Settings -> **Build**: Builder = **DOCKERFILE** (the `Dockerfile` at the repo root)
   > Do NOT use Nixpacks/Railpack: they pull Node from GitHub releases, so the
   > build breaks during a GitHub outage. The Docker image comes from Docker Hub.
3. Settings -> **Networking** -> Generate Domain (test address)

### 3.2 Environment variables

| Variable | Required | Example / notes |
|---|---|---|
| `PUBLIC_URL` | Yes | `https://xr-masters.com` -- **no trailing `/`**. If HTTPS, cookies become `Secure`. Must be the address where the site is **actually live**: the `canonical`, `og:url`, `og:image`, and `twitter:image` URLs of generated pages are built from this. If wrong, the image in a shared link returns 404 and the WhatsApp/LinkedIn preview is blank (this happened). When the domain switches from Railway to a custom domain, update this variable; a single redeploy is enough because the site rebuilds on startup. |
| `GITHUB_CLIENT_ID` | Yes | The GitHub App's Client ID (`Iv23li...`) |
| `GITHUB_CLIENT_SECRET` | Yes | The GitHub App's secret |
| `GITHUB_TOKEN` | Yes | PAT with `repo` scope -- required to write content to the repo |
| `SESSION_SECRET` | Recommended | Long random string. **If not set**, `GITHUB_CLIENT_SECRET` is used as fallback. Changing it forces everyone to log in once. |
| `GIT_REPO` | Optional | Default `XR-Masters/website` |
| `GIT_BRANCH` | Optional | Branch content is written to (currently `panel/wp-block-post-editor`) |
| `PORT` | Optional | Railway sets this automatically |

> `SESSION_SECRET` **matters**: sessions are carried in a signed token. Setting
> a fixed secret means users stay logged in across deploys.

### 3.3 Deploying (automatic deploy is OFF)

The service is linked to the `main` branch but the running code may live on a
different branch; a **specific commit SHA** is therefore deployed via the
GraphQL API:

```bash
curl -s https://backboard.railway.com/graphql/v2 \
  -H "Project-Access-Token: <RAILWAY_PROJECT_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"query":"mutation{ serviceInstanceDeployV2(environmentId:\"<ENV_ID>\", serviceId:\"<SERVICE_ID>\", commitSha:\"<SHA>\") }"}'
```

- Token: Railway -> project -> Settings -> **Tokens** -> *Project Token*
  (an account token is not enough; `serviceInstanceDeployV2` requires a project token)
- `environmentId` / `serviceId`: in the Railway URL or in `railway status` output
- Do NOT use `railway up`: the repo is ~420 MB and upload returns 413

Checking deployment status:
```bash
# same endpoint: query($id:String!){ deployment(id:$id){ status } }
```

---

## 4) Cloudflare

### 4.1 DNS
| Type | Name | Content | Proxy |
|---|---|---|---|
| CNAME | `@` (or `www`) | `<service>.up.railway.app` | Proxied |

Also add the same domain as a **Custom Domain** on the Railway side; Railway
generates the certificate itself.

### 4.2 SSL/TLS
- Mode: **Full (strict)** -- Railway presents a valid certificate
- Always Use HTTPS: **on**
- Automatic HTTPS Rewrites: on

### 4.3 Cache (important)
The panel and API **must never be cached**, otherwise another user's session or
panel state could be served. The server already sends `Cache-Control: no-store`
for these paths; add rules in Cloudflare as well:

| Rule | Match | Setting |
|---|---|---|
| Bypass cache | `URI Path starts with /admin` | Cache Level: **Bypass** |
| Bypass cache | `URI Path starts with /api` | Cache Level: **Bypass** |
| Cache static | `URI Path starts with /wp-content` or `/assets` | Edge TTL: 1 month |

> The site's HTML also returns `no-store` (so changes published from the panel
> are visible immediately). You can optionally give HTML a short TTL (e.g. 60 s).

### 4.4 Do not touch
- **Rocket Loader: OFF** -- it defers JS on pages and breaks clicks (the same
  issue was already present from WP Rocket on the site; Load More and the
  dropdown are therefore written in **pure CSS** using checkbox/`:hover`/`:focus-within`).
- **Auto Minify (HTML): keep off** for safety: the generated marker comments
  (`<!--xrm-...-->`) are used for build idempotency.

---

## 5) Post-deploy checks

```bash
curl -s https://<domain>/api/config          # authReady:true + categories
curl -o /dev/null -w "%{http_code}\n" https://<domain>/admin/   # 200
node _audit.mjs                               # site scan with 144 checks
```

In the panel: log in -> **New Blog Post** -> publish -> the page should be live
and `content/news/*.md` should be written to GitHub.

---

## 6) Local development

```bash
npm install
cp tools/lib/oauth.local.example.js tools/lib/oauth.local.js   # Client ID/Secret
npm start            # http://127.0.0.1:4000  (site: /, panel: /admin/)
npm run build        # regenerate site/
npm test             # 231 tests
```

`tools/lib/oauth.local.js` and `sessions.local.json` are in **.gitignore**.

---

## 7) Secret rotation

In order: enter the new value in Railway -> deploy -> revoke the old one.

| Secret | Where |
|---|---|
| GitHub App Client Secret | GitHub App -> *Generate a new client secret* |
| `GITHUB_TOKEN` | GitHub -> Settings -> Developer settings -> PAT (classic) |
| Railway Project Token | Railway -> project -> Settings -> Tokens |
| `SESSION_SECRET` | Generate yourself: `openssl rand -base64 48` |

---

## 8) Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Panel keeps showing login screen | `SESSION_SECRET` missing or changes on every deploy -> set a fixed value |
| 404 from GitHub after login | GitHub App is not **Public** |
| Published post disappears after deploy | `GITHUB_TOKEN` missing or unauthorised -> content cannot be written to the repo |
| Cookie not received / session not opening | `PUBLIC_URL` is wrong (http/https mismatch or trailing `/`) |
| Build breaks during GitHub outage | Builder is not set to DOCKERFILE (Nixpacks is selected) |
| Buttons/menus not clickable | Cloudflare **Rocket Loader** is on |
| `railway up` returns 413 | Expected: repo is too large, deploy via SHA instead |
