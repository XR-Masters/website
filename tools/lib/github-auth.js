// Panel girisi: GitHub OAuth. E-posta/sifre YOK.
//
// Yetki numeric GitHub user ID'sine gore verilir, kullanici adina gore DEGIL:
// GitHub'da kullanici adi degistirilebilir ve birakilan ad baskasi tarafindan
// alinabilir. ID ise kalicidir.
//
// Bu dosya calisma ortamindan bagimsizdir: sadece fetch ve Web Crypto
// kullanir, ikisi de Node 18+ ve Cloudflare Workers'da var. Boylece ayni
// allowlist hem lokal dev-server'da hem ileride bir Pages Function'da
// kullanilabilir.

import { createHmac, timingSafeEqual } from "node:crypto";

// --- kimler girebilir ---
//
// IKI KISI, UC HESAP: Ali'nin iki GitHub hesabi var. Hesap eklemek/cikarmak
// icin SADECE burayi degistir.
//
// Dikkat: 'ahantal' (77295299) ve 'aihantal' (352964846) BENZER ISIMLI AMA
// AYRI hesaplardir. Ikisi de bilerek listede.
export const ALLOWED = [
  { id: 285970571, login: "Ek1923", person: "Ege Baykal" },
  { id: 77295299, login: "ahantal", person: "Ali C. Hantal" },
  { id: 352964846, login: "aihantal", person: "Ali C. Hantal" },
];

const ALLOWED_IDS = new Set(ALLOWED.map((u) => u.id));

// GitHub'dan donen kullanici kabul edilir mi?
export function isAllowed(user) {
  if (!user || typeof user.id !== "number") return false;
  return ALLOWED_IDS.has(user.id);
}

export function personFor(id) {
  return ALLOWED.find((u) => u.id === id)?.person ?? null;
}

// --- rastgele deger (state / oturum anahtari) ---
// Web Crypto kullan: Workers'da globalThis.crypto hazir; Node'da ise global
// crypto ancak 19+'da var, o yuzden node:crypto'nun webcrypto'suna dus.
import { webcrypto } from "node:crypto";
const webCrypto = globalThis.crypto ?? webcrypto;

export function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes);
  webCrypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// --- OAuth adim 1: kullaniciyi GitHub'a yonlendir ---
//
// scope bilerek BOS: sadece kimin girdigini bilmek istiyoruz. Bos scope ile
// bile /user herkese acik profili dondurur ve bize gereken tek sey id.
// Repo yazma yetkisi istemiyoruz - panel su an lokalde dosyaya yaziyor.
export function authorizeUrl({ clientId, redirectUri, state }) {
  if (!clientId) throw new Error("clientId gerekli");
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    scope: "",
    allow_signup: "false",
  });
  return `https://github.com/login/oauth/authorize?${q}`;
}

// --- OAuth adim 2: code -> access token ---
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
  if (!res.ok) throw new Error(`GitHub token istegi basarisiz (${res.status})`);
  const data = await res.json();
  // GitHub hatayi 200 ile de dondurebiliyor
  if (data.error) throw new Error(`GitHub: ${data.error_description || data.error}`);
  if (!data.access_token) throw new Error("GitHub access_token dondurmedi");
  return data.access_token;
}

// --- OAuth adim 3: token -> kullanici ---
export async function fetchGitHubUser(accessToken) {
  const res = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "xr-masters-panel",
    },
  });
  if (!res.ok) throw new Error(`GitHub /user basarisiz (${res.status})`);
  const u = await res.json();
  return { id: u.id, login: u.login, name: u.name, avatar: u.avatar_url };
}

// --- oturumlar ---
//
// IMZALI (stateless) token: oturum bilgisi token'in ICINDE durur ve HMAC ile
// imzalanir. Sebebi: sunucu her deploy'da yeniden basliyor; oturumlar bellekte
// (veya container icindeki bir dosyada) tutulunca HER deploy'dan sonra herkes
// cikiyordu ("F5 -> tekrar giris"). Imzali token sunucu durumuna bagli degil,
// yeniden baslatmayi atlatir.
//
// Iptal (logout / allowlist'ten cikarma) icin kucuk bir REVOKE listesi var;
// ayrica her okumada ALLOWED_IDS kontrolu yapilir, yani erisim her an kesilebilir.
const REVOKED = new Set();
const TTL_MS = 8 * 60 * 60 * 1000;          // 8 saat

// Imza anahtari: ortamdan gelir. Yoksa (lokal gelistirme) surece ozel rastgele
// anahtar -> lokalde yeniden baslatinca cikis olur, uretimde olmaz.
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
  // Sabit zamanli karsilastirma: imza sizdirmasin.
  if (mac.length !== want.length
    || !timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  let s;
  try { s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); }
  catch { return null; }
  if (!s || typeof s !== "object") return null;
  if (!(s.expires > Date.now())) return null;
  // Allowlist'ten cikarilan biri, token'i gecerliyken de erisimi kaybetsin.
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
  // Durum yok (imzali token); yalniz iptal edilenler tasinir.
  return [...REVOKED];
}
export function loadSessions(list) {
  for (const t of (Array.isArray(list) ? list : [])) {
    if (typeof t === "string") REVOKED.add(t);
  }
}
