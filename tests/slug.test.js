import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify, isSafeSlug, assertSafeSlug } from "../tools/lib/slug.js";

test("slugify: Turkish characters convert correctly", () => {
  const TR = "çğıöşü";        // c g i o s u
  const TR_UP = "ÇĞİÖŞÜ";     // C G I O S U
  assert.equal(slugify(TR), "cgiosu");
  assert.equal(slugify(TR_UP), "cgiosu");
});

test("slugify: dotless i and capital I map to the same result", () => {
  assert.equal(slugify("Iı"), "ii");
  assert.equal(slugify("İstanbul"), "istanbul");
});

test("slugify: real title examples", () => {
  assert.equal(slugify("XR Masters Yeni Ofis Açılışı"),
    "xr-masters-yeni-ofis-acilisi");
  assert.equal(slugify("360 VR Video of BTA / Gıda 360"),
    "360-vr-video-of-bta-gida-360");
});

test("slugify: & sign becomes 've'", () => {
  assert.equal(slugify("M&R Companies"), "m-ve-r-companies");
});

test("slugify: punctuation and extra hyphens are cleaned up", () => {
  assert.equal(slugify("  Merhaba,   Dunya!!! "), "merhaba-dunya");
  assert.equal(slugify("a---b"), "a-b");
  assert.equal(slugify("!!!"), "");
});

test("slugify: accented latin letters are simplified", () => {
  assert.equal(slugify("café résumé"), "cafe-resume");
});

test("slugify: truncated at 96 characters, trailing hyphen removed", () => {
  const s = slugify("kelime ".repeat(40));
  assert.ok(s.length <= 96, s.length);
  assert.ok(!s.endsWith("-"), s);
});

test("slugify: non-string input returns empty string", () => {
  assert.equal(slugify(null), "");
  assert.equal(slugify(42), "");
});

test("isSafeSlug: path traversal is rejected", () => {
  for (const bad of [
    "../../etc/passwd", "a/b", "a\\b", "..", ".", "/abs", "a_b",
    "Buyuk", "bos luk", "", "a--b".replace("--", "__"),
    "a.b", "a:b", "a%2e%2e", "-bas", "son-",
  ]) {
    assert.equal(isSafeSlug(bad), false, `should have been rejected: ${JSON.stringify(bad)}`);
  }
});

test("isSafeSlug: valid slug is accepted", () => {
  for (const ok of ["a", "abc", "xr-masters-yeni-ofis", "360-vr-video-2026"]) {
    assert.equal(isSafeSlug(ok), true, ok);
  }
});

test("assertSafeSlug: throws on invalid input", () => {
  assert.throws(() => assertSafeSlug("../x"), /Invalid slug/);
  assert.equal(assertSafeSlug("iyi-slug"), "iyi-slug");
});
