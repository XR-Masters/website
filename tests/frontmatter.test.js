import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFrontmatter, validatePost, isDraft }
  from "../tools/lib/frontmatter.js";

test("parseFrontmatter: basic parsing", () => {
  const { data, body, hasFrontmatter } = parseFrontmatter(
    `---\ntitle: Merhaba\ndate: 2026-01-15\n---\nGovde burada.\n`);
  assert.equal(hasFrontmatter, true);
  assert.equal(data.title, "Merhaba");
  assert.equal(data.date, "2026-01-15");
  assert.equal(body.trim(), "Govde burada.");
});

test("parseFrontmatter: leading BOM does not block frontmatter", () => {
  // Windows editors and PowerShell Set-Content write a BOM. If it stays,
  // '---' is not at the start of the line and the error comes from the wrong place.
  const { data, hasFrontmatter } = parseFrontmatter(
    `﻿---\ntitle: Merhaba\ndate: 2026-01-15\n---\nGovde.\n`);
  assert.equal(hasFrontmatter, true);
  assert.equal(data.title, "Merhaba");
});

test("parseFrontmatter: colon in title value is preserved", () => {
  const { data } = parseFrontmatter(
    `---\ntitle: "XR Masters: yeni donem"\ndate: 2026-01-15\n---\nx`);
  assert.equal(data.title, "XR Masters: yeni donem");
});

test("parseFrontmatter: unquoted value with colon", () => {
  const { data } = parseFrontmatter(`---\ntitle: Saat: 10\ndate: 2026-01-15\n---\nx`);
  assert.equal(data.title, "Saat: 10");
});

test("parseFrontmatter: boolean and empty value", () => {
  const { data } = parseFrontmatter(
    `---\ntitle: a\ndate: 2026-01-15\ndraft: true\ncover:\n---\nx`);
  assert.equal(data.draft, true);
  assert.equal(data.cover, null);
});

test("parseFrontmatter: CRLF line endings", () => {
  const { data, body } = parseFrontmatter(
    `---\r\ntitle: a\r\ndate: 2026-01-15\r\n---\r\ngovde`);
  assert.equal(data.title, "a");
  assert.equal(body.trim(), "govde");
});

test("parseFrontmatter: returns body as-is when no frontmatter present", () => {
  const { data, body, hasFrontmatter } = parseFrontmatter("sadece govde");
  assert.deepEqual(data, {});
  assert.equal(body, "sadece govde");
  assert.equal(hasFrontmatter, false);
});

test("parseFrontmatter: comment lines are skipped", () => {
  const { data } = parseFrontmatter(
    `---\n# yorum\ntitle: a\ndate: 2026-01-15\n---\nx`);
  assert.equal(data.title, "a");
  assert.equal(data["# yorum"], undefined);
});

test("parseFrontmatter: line without colon throws", () => {
  assert.throws(
    () => parseFrontmatter(`---\ntitle a\n---\nx`),
    /Invalid frontmatter line/);
});

test("validatePost: required fields", () => {
  assert.throws(() => validatePost({ date: "2026-01-15" }), /'title' is required/);
  assert.throws(() => validatePost({ title: "a" }), /'date' is required/);
  assert.equal(validatePost({ title: "a", date: "2026-01-15" }), true);
});

test("validatePost: date format", () => {
  assert.throws(() => validatePost({ title: "a", date: "15-01-2026" }),
    /YYYY-MM-DD/);
  assert.throws(() => validatePost({ title: "a", date: "2026-13-45" }),
    /is not a valid date/);
  assert.equal(validatePost({ title: "a", date: "2026-01-15T10:30:00+03:00" }), true);
});

test("validatePost: cover and video cannot both be set", () => {
  assert.throws(
    () => validatePost({ title: "a", date: "2026-01-15", cover: "x.jpg", video: "https://y" }),
    /cannot be set at the same time/);
});

test("validatePost: description exceeding 300 characters is rejected", () => {
  assert.throws(
    () => validatePost({ title: "a", date: "2026-01-15", description: "x".repeat(301) }),
    /must not exceed 300 characters/);
});

test("isDraft: only literal true counts as a draft", () => {
  assert.equal(isDraft({ draft: true }), true);
  assert.equal(isDraft({ draft: "true" }), false);
  assert.equal(isDraft({}), false);
});
