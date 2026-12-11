import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED, isAllowed, personFor, randomToken, authorizeUrl,
  createSession, readSession, destroySession,
} from "../tools/lib/github-auth.js";

test("ALLOWED: two people, three accounts", () => {
  assert.equal(ALLOWED.length, 3);
  assert.equal(new Set(ALLOWED.map((u) => u.person)).size, 2);
  // ids must be unique and numeric
  assert.equal(new Set(ALLOWED.map((u) => u.id)).size, 3);
  for (const u of ALLOWED) assert.equal(typeof u.id, "number");
});

test("isAllowed: every account in the list is accepted", () => {
  for (const u of ALLOWED) {
    assert.equal(isAllowed({ id: u.id, login: u.login }), true, u.login);
  }
});

test("isAllowed: id not in the list is rejected", () => {
  assert.equal(isAllowed({ id: 1, login: "biri" }), false);
  assert.equal(isAllowed({ id: 999999999, login: "baskasi" }), false);
});

// Most important test: access is tied to the numeric ID, not the username.
// GitHub usernames can be changed and the freed name can be claimed by someone
// else; a check that only looks at the name would be bypassable that way.
test("isAllowed: correct username + wrong id is rejected", () => {
  assert.equal(isAllowed({ id: 42, login: "Ek1923" }), false);
  assert.equal(isAllowed({ id: 42, login: "ahantal" }), false);
});

test("isAllowed: correct id + unrelated username is accepted", () => {
  // The person may have renamed their account; same id means still authorised.
  assert.equal(isAllowed({ id: ALLOWED[0].id, login: "yeni-ad" }), true);
});

test("isAllowed: string id cannot bypass with type coercion", () => {
  assert.equal(isAllowed({ id: String(ALLOWED[0].id), login: "Ek1923" }), false);
});

test("isAllowed: empty/malformed input is rejected", () => {
  for (const bad of [null, undefined, {}, { login: "Ek1923" }, { id: null },
    { id: NaN }, "Ek1923", 285970571]) {
    assert.equal(isAllowed(bad), false, JSON.stringify(bad));
  }
});

test("isAllowed: similarly named ahantal and aihantal are separate accounts", () => {
  const a = ALLOWED.find((u) => u.login === "ahantal");
  const ai = ALLOWED.find((u) => u.login === "aihantal");
  assert.ok(a && ai, "both must be in the list");
  assert.notEqual(a.id, ai.id);
});

test("personFor: id -> person name", () => {
  assert.equal(personFor(ALLOWED[0].id), ALLOWED[0].person);
  assert.equal(personFor(123), null);
});

test("randomToken: expected length and uniqueness", () => {
  assert.equal(randomToken(16).length, 32);        // hex: 2 chars/byte
  assert.match(randomToken(32), /^[0-9a-f]{64}$/);
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(randomToken(16));
  assert.equal(seen.size, 200, "tokens must not repeat");
});

test("authorizeUrl: required parameters and empty scope", () => {
  const u = new URL(authorizeUrl({
    clientId: "abc", redirectUri: "http://127.0.0.1:4000/api/callback",
    state: "s1",
  }));
  assert.equal(u.origin + u.pathname, "https://github.com/login/oauth/authorize");
  assert.equal(u.searchParams.get("client_id"), "abc");
  assert.equal(u.searchParams.get("state"), "s1");
  assert.equal(u.searchParams.get("redirect_uri"),
    "http://127.0.0.1:4000/api/callback");
  // we do not request repo access
  assert.equal(u.searchParams.get("scope"), "");
});

test("authorizeUrl: throws when clientId is missing", () => {
  assert.throws(() => authorizeUrl({ redirectUri: "x", state: "y" }),
    /clientId is required/);
});

test("session: create, read, destroy", () => {
  const u = { id: ALLOWED[0].id, login: ALLOWED[0].login, name: "Test" };
  const { token, expiresIn } = createSession(u);
  // Signed token: <base64url body>.<base64url signature>
  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(expiresIn, 8 * 60 * 60);
  const s = readSession(token);
  assert.equal(s.login, ALLOWED[0].login);
  assert.equal(destroySession(token), true);
  assert.equal(readSession(token), null);
});

test("session: unknown or empty token returns null", () => {
  assert.equal(readSession("yok"), null);
  assert.equal(readSession(""), null);
  assert.equal(readSession(null), null);
  assert.equal(readSession(undefined), null);
});

test("session: id not in the allowlist cannot be read", () => {
  // If someone is removed from the list, their open session must also become invalid.
  const { token } = createSession({ id: 4242, login: "disaridan", name: "X" });
  assert.equal(readSession(token), null);
});

// Sessions are now SIGNED tokens: the server used to restart on every deploy
// and in-memory sessions were wiped, forcing everyone to log in again ("F5 -> re-login").
test("session: survives a server restart", async () => {
  process.env.SESSION_SECRET = "test-gizli-anahtar";
  const a = await import("../tools/lib/github-auth.js?restart=a");
  const b = await import("../tools/lib/github-auth.js?restart=b");   // "new process"
  const { token } = a.createSession({ id: ALLOWED[0].id, login: ALLOWED[0].login });
  const s = b.readSession(token);
  assert.ok(s, "restarted server must accept the same session");
  assert.equal(s.login, ALLOWED[0].login);
});

test("session: tampered token is rejected", () => {
  const { token } = createSession({ id: ALLOWED[0].id, login: ALLOWED[0].login });
  const mac = token.split(".")[1];
  const sahteGovde = Buffer.from(JSON.stringify({
    id: 999999, login: "saldirgan", expires: Date.now() + 1e6,
  })).toString("base64url");
  assert.equal(readSession(`${sahteGovde}.${mac}`), null, "token with mismatched signature must not pass");
  assert.equal(readSession(token.slice(0, -2) + "xx"), null, "corrupted signature must not pass");
});
