// GitHub OAuth and the numeric-ID allowlist (R7). The default branch of every
// check here is deny: unknown id, missing session, bad signature, expired token.
import { readSession, readCookie, createSession, cookieHeader, clearCookieHeader, newState } from './sessions.js';

/** Numeric GitHub IDs, never usernames: a username can change hands (Part 16). */
export function allowedIds(env = process.env) {
  return String(env.ALLOWED_GITHUB_IDS || '')
    .split(/[,\s]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

export function isAllowed(id, env = process.env) {
  const list = allowedIds(env);
  if (!list.length) return false;      // nothing configured: nobody is allowed
  if (!Number.isInteger(Number(id))) return false;
  return list.includes(Number(id));
}

/** @returns {{id: number, login: string}|null} — null means not signed in. */
export function currentUser(req, { now = Date.now(), env = process.env } = {}) {
  const token = readCookie(req.headers?.cookie);
  if (!token) return null;
  const claims = readSession(token, now);
  if (!claims) return null;
  if (!isAllowed(claims.id, env)) return null; // revoked between sign-in and now
  return { id: claims.id, login: claims.login };
}

export function authorizeUrl({ state, env = process.env, redirectUri }) {
  const clientId = env.GITHUB_CLIENT_ID;
  if (!clientId) throw new Error('GITHUB_CLIENT_ID is not configured');
  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('scope', 'read:user');
  url.searchParams.set('state', state);
  if (redirectUri) url.searchParams.set('redirect_uri', redirectUri);
  return url.toString();
}

/**
 * Exchange the code for a user. Returns { user } or { error } — never throws into
 * the request handler.
 */
export async function exchangeCode(code, { env = process.env, fetchImpl = fetch } = {}) {
  if (!code) return { error: 'no code' };
  const res = await fetchImpl('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code
    })
  });
  if (!res.ok) return { error: `token exchange failed (${res.status})` };
  const token = (await res.json()).access_token;
  if (!token) return { error: 'github returned no access token' };

  const who = await fetchImpl('https://api.github.com/user', {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'xr-masters-panel' }
  });
  if (!who.ok) return { error: `could not read the GitHub user (${who.status})` };
  const user = await who.json();
  if (!isAllowed(user.id, env)) return { error: `GitHub id ${user.id} is not on the allowlist` };
  return { user: { id: user.id, login: user.login } };
}

export { createSession, cookieHeader, clearCookieHeader, newState };
