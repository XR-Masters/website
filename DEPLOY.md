# Deploying

Part 20 of the master prompt, written down so nobody has to remember it.

## What runs

One Node process from the `Dockerfile`: it builds `dist/` and serves it, together
with the redirect table, the three forms and the panel. No runtime dependency, so
the image is node plus this repository.

The build runs **twice**: once during the image build, so a broken build fails the
deploy instead of the site, and once on container start, because the output depends
on `PUBLIC_URL` and that is only known at run time.

## Environment

| Name | Needed for | Note |
|---|---|---|
| `PUBLIC_URL` | canonical, `og:`, sitemap | **change this at the DNS cutover** |
| `OAUTH_CALLBACK_PATH` | no | The path GitHub sends the visitor back to, when the App is registered against `/api/callback` instead of the default `/auth/callback`. Only those two values are accepted. |
| `FORMS_ACCESS_KEY` | no | Web3Forms access key. Set it and the three forms start working: the server posts to https://api.web3forms.com/submit and the notification arrives at the address the key was issued to. Get one by entering info@xr-masters.com at web3forms.com - no account. `FORMS_ENDPOINT` overrides the address if another service is used instead. |
| `PORT` | the server | Railway sets it |
| `FORMS_ENDPOINT` | the three forms | without it the forms explain themselves instead of pretending |
| `SESSION_SECRET` | the panel | 32+ characters, random, rotate if it ever leaks |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | the panel sign-in | one OAuth app per environment |
| `ALLOWED_GITHUB_IDS` | who may edit | **numeric** ids, comma separated — see below |
| `GITHUB_TOKEN` | publishing | contents write on this repository only |
| `GIT_REPO` / `GIT_BRANCH` | publishing | must match the branch this container deploys from |

### Who may sign in

Carried over from the old panel's `tools/lib/github-auth.js`: **three accounts, two
people** — Ali has two.

```
ALLOWED_GITHUB_IDS=285970571,77295299,352964846
```

| Id | Login | Person |
|---|---|---|
| 285970571 | `Ek1923` | Ege Baykal |
| 77295299 | `ahantal` | Ali C. Hantal |
| 352964846 | `aihantal` | Ali C. Hantal (second account) |

`ahantal` and `aihantal` look alike and are different accounts; both belong in the
list. Ids rather than usernames, because a username can change hands (R7).

The OAuth app itself already exists: its client id and secret are in the old
repository at `tools/lib/oauth.local.js`, which is gitignored there. Copy the two
values into `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` here — never into a file
in this repository, which is public (R8). The callback this server expects is
`<PUBLIC_URL>/auth/callback`, so the OAuth app needs that address added.

`LEGACY_ORIGIN` is read by the migration only (`src/migrate/`), never by the
server; it points at the old WordPress site and defaults to it.

Nothing else is read from the environment. With none of the panel variables set,
`/admin` shows a sign-in page and the API answers 401 — correct, not broken.

## Where it runs

| | What it serves | Why |
|---|---|---|
| **Railway** | everything: the site, `/admin`, the forms, the API | the panel and the forms need the Node process |
| **GitHub Pages** | the static site only | a free mirror; `/admin` does not exist there and the forms show their "not connected" message |
| **Cloudflare** | DNS and the proxy in front of Railway | the domain |

Pages builds `dist/` in the workflow, because build output is never committed (R4).

## The GitHub App for the panel login

The panel signs in through a **GitHub App** (the client id starts with `Iv23li`),
not an OAuth App. It already exists. What it needs:

- **Callback URL:** `<PUBLIC_URL>/auth/callback` — the old panel used
  `/api/callback`, so this address has to be added.
- Its **client id** goes in `GITHUB_CLIENT_ID`; it is not a secret.
- Its **client secret** goes in `GITHUB_CLIENT_SECRET`, **only** as a Railway
  variable. Never in a file here: this repository is public (R8). If a secret is
  ever pasted into a chat, an email or a ticket, generate a new one and revoke the
  old one — it is burned.

## Deploying

1. Push to the branch Railway watches.
2. Deploy **the commit SHA at the tip of the remote branch**, never a local HEAD.
3. Watch until the deploy says SUCCESS or FAILED; a deploy that is still building
   is not a deploy.
4. Run the checks against the deployed URL:
   `PUBLIC_URL=https://<the-domain> npm run check`.

## Rolling back

Deploy the previous SHA. Content is never lost by a rollback because the source is
in Git, not in the container. If the panel reports **Unsynced** items, resolve them
*before* deploying anything.

## The DNS cutover, with Ali

1. Freeze content: nobody publishes during the window.
2. Final migration run, final build, `npm test` and `npm run check` green.
3. `url-check` against the staging domain.
4. Lower the DNS TTL a day ahead.
5. Switch DNS.
6. **Update `PUBLIC_URL` immediately**, then verify ten canonical tags and one share
   card. This is the step that is easiest to forget and most visible when missed.
7. Verify ten old addresses redirect: pick them from `data/redirects.json`.
8. Submit the new sitemap; keep the old one reachable for a few weeks so crawlers
   find the redirects.
9. Watch 404s for a week.

## Operating notes

- `data/redirects.json` is generated by the build and committed for review. The
  server reads the copy in `dist/`.
- Images are converted to WebP by `npm run images` (dev-only, uses sharp). The
  server never touches an encoder.
- The content lives in `content/` and `data/`. Losing the container loses nothing.
