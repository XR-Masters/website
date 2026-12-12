// Signed, stateless sessions (Part 16). No server-side store, short TTL, and every
// failure path denies.
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

const COOKIE = 'xrm_session';
export const TTL_SECONDS = 8 * 60 * 60;

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) {
    throw new Error('SESSION_SECRET is missing or shorter than 32 characters');
  }
  return value;
}

function sign(payload) {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

/** @param {{id: number, login: string}} user */
export function createSession(user, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({
    id: Number(user.id),
    login: String(user.login),
    exp: Math.floor(now / 1000) + TTL_SECONDS
  })).toString('base64url');
  return `${body}.${sign(body)}`;
}

/** @returns {{id: number, login: string, exp: number}|null} — null means denied. */
export function readSession(token, now = Date.now()) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  let expected;
  try {
    expected = sign(body);
  } catch {
    return null; // no secret configured: fail closed
  }
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let claims;
  try {
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!claims || typeof claims.id !== 'number' || typeof claims.exp !== 'number') return null;
  if (claims.exp * 1000 <= now) return null;
  return claims;
}

export function cookieHeader(token, { secure = true } = {}) {
  const parts = [
    `${COOKIE}=${token}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${TTL_SECONDS}`
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearCookieHeader({ secure = true } = {}) {
  const parts = [`${COOKIE}=`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function readCookie(header, name = COOKIE) {
  if (!header) return null;
  for (const part of String(header).split(';')) {
    const at = part.indexOf('=');
    if (at === -1) continue;
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function newState() {
  return randomBytes(16).toString('base64url');
}

export const SESSION_COOKIE = COOKIE;
