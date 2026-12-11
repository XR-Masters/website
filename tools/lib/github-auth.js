// Panel login: GitHub OAuth. NO email/password.
//
// Access is granted by numeric GitHub user ID, NOT by username:
// GitHub usernames can be changed and a released name can be claimed by someone
// else. The ID is permanent.
//
// This file is runtime-agnostic: it only uses fetch and Web Crypto,
// both available in Node 18+ and Cloudflare Workers. The same allowlist can
// therefore be used in the local dev-server and in a future Pages Function.

import { createHmac, timingSafeEqual } from "node:crypto";

// --- who can log in ---
//
// TWO PEOPLE, THREE ACCOUNTS: Ali has two GitHub accounts. To add or remove an
// account, change ONLY this section.
//
// Note: 'ahantal' (77295299) and 'aihantal' (352964846) are SIMILAR-LOOKING BUT
// SEPARATE accounts. Both are intentionally in the list.
export const ALLOWED = [
  { id: 285970571, login: "Ek1923", person: "Ege Baykal" },
  { id: 77295299, login: "ahantal", person: "Ali C. Hantal" },
  { id: 352964846, login: "aihantal", person: "Ali C. Hantal" },
];

const ALLOWED_IDS = new Set(ALLOWED.map((u) => u.id));

// Is the user returned by GitHub allowed in?
export function isAllowed(user) {
  if (!user || typeof user.id !== "number") return false;
  return ALLOWED_IDS.has(user.id);
}

export function personFor(id) {
  return ALLOWED.find((u) => u.id === id)?.person ?? null;
}

// --- random value (state / session key) ---
// Use Web Crypto: Workers have globalThis.crypto ready; in Node the global
// crypto is only available from 19+, so fall back to node:crypto's webcrypto.
import { webcrypto } from "node:crypto";
const webCrypto = globalThis.crypto ?? webcrypto;

export function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes);
  webCrypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// --- OAuth step 1: redirect the user to GitHub ---
//
// scope is intentionally EMPTY: we only want to know who is logging in. Even
// with an empty scope, /user returns the public profile and id is all we need.
// We do not request repo write access -- the panel currently writes to files locally.
export function authorizeUrl({ clientId, redirectUri, state }) {
  if (!clientId) throw new Error("clientId is required");
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    scope: "",
    allow_signup: "false",
  });
  return `https://github.com/login/oauth/authorize?${q}`;
}

// --- OAuth step 2: code -> access token ---
export async function exchangeCode({ clientId, clientSecret, code, redirectUri }) {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  });
  if (!res.ok) throw new Error(`GitHub token request failed (${res.status})`);
  const data = await res.json();
  // GitHub can return an error with status 200
  if (data.error) throw new Error(`GitHub: ${data.error_description || data.error}`);
  if (!data.access_token) throw new Error("GitHub did not return an access_token");
  return data.access_token;
}

// --- OAuth step 3: token -> user ---
export async function fetchGitHubUser(accessToken) {
  const res = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "xr-masters-panel",
    },
  });
  if (!res.ok) throw new Error(`GitHub /user failed (${res.status})`);
  const u = await res.json();
  return { id: u.id, login: u.login, name: u.name, avatar: u.avatar_url };
}

// --- sessions ---
//
// SIGNED (stateless) token: session data lives INSIDE the token and is signed
// with HMAC. Reason: the server restarts on every deploy; keeping sessions in
// memory (or in a file inside the container) logged everyone out after EVERY
// deploy ("F5 -> log in again"). A signed token is independent of server state
// and survives restarts.
//
// A small REVOKE list handles logout / removal from the allowlist;
// ALLOWED_IDS is also checked on every read, so access can be cut at any moment.
const REVOKED = new Set();
const TTL_MS = 8 * 60 * 60 * 1000;          // 8 hours

// Signing key: comes from the environment. If absent (local development), a
// per-process random key is used -> restart logs you out locally, not in production.
const SECRET = process.env.SESSION_SECRET
  || process.env.GITHUB_CLIENT_SECRET
  || randomToken(32);

const b64u = (buf) => Buffer.from(buf).toString("base64url");

function sign(data) {
  return createHmac("sha256", SECRET).update(data).digest("base64url");
}

export function createSession(user) {
  const payload = {
    id: user.id,
    login: user.login,
    name: user.name || personFor(user.id) || user.login,
    avatar: user.avatar ?? null,
    expires: Date.now() + TTL_MS,
  };
  const body = b64u(JSON.stringify(payload));
  return { token: `${body}.${sign(body)}`, expiresIn: TTL_MS / 1000 };
}

export function readSession(token) {
  const raw = String(token || "");
  if (!raw || REVOKED.has(raw)) return null;
  const dot = raw.lastIndexOf(".");
  if (dot < 1) return null;
  const body = raw.slice(0, dot), mac = raw.slice(dot + 1);
  const want = sign(body);
  // Constant-time comparison: prevent signature timing leaks.
  if (mac.length !== want.length
    || !timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  let s;
  try { s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); }
  catch { return null; }
  if (!s || typeof s !== "object") return null;
  if (!(s.expires > Date.now())) return null;
  // Someone removed from the allowlist loses access even with a still-valid token.
  if (!ALLOWED_IDS.has(s.id)) return null;
  return s;
}

export function destroySession(token) {
  const raw = String(token || "");
  if (!raw || !readSession(raw)) return false;
  REVOKED.add(raw);
  return true;
}

export function dumpSessions() {
  // No state (signed token); only the revoked list is carried over.
  return [...REVOKED];
}
export function loadSessions(list) {
  for (const t of (Array.isArray(list) ? list : [])) {
    if (typeof t === "string") REVOKED.add(t);
  }
}
