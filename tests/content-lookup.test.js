// Editing one post must never touch a post in another category.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findContent, mdFileFor } from "../tools/lib/content-types.js";

// A throwaway repo root with content/news, content/projects, content/solutions.
function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "xrm-lookup-"));
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}

// The same slug in two categories: legal, because /<slug>/ and /xperiences/<slug>/
// are two different addresses. The WordPress export has a dozen such pairs.
const BOTH = {
  "content/news/2026-01-01-shared-slug.md": "news post",
  "content/projects/2026-02-02-shared-slug.md": "project post",
};

test("the expected category wins over the scan order", () => {
  const root = repo(BOTH);
  assert.equal(findContent("shared-slug", "projects", root).type.key, "projects");
  assert.equal(findContent("shared-slug", "news", root).type.key, "news");
});

test("saving a project does not resolve to the news post with the same slug", () => {
  const root = repo(BOTH);
  const hit = findContent("shared-slug", "projects", root);
  assert.match(hit.file, /content[\\/]projects[\\/]/,
    "resolving to the news file is what deleted the other post");
});

test("without a category it still finds the post (older panel tab)", () => {
  const root = repo({ "content/projects/2026-02-02-only-here.md": "x" });
  assert.equal(findContent("only-here", undefined, root).type.key, "projects");
});

test("a category change still finds the old record through the fallback scan", () => {
  // Post currently lives in news; the editor now saves it as a project and sends
  // originalCategory=news -- but even an unknown/stale category must find it.
  const root = repo({ "content/news/2026-01-01-moving-post.md": "x" });
  assert.equal(findContent("moving-post", "projects", root).type.key, "news");
});

test("unknown slug resolves to nothing", () => {
  const root = repo(BOTH);
  assert.equal(findContent("no-such-post", "news", root), null);
});

test("an unknown category falls back instead of throwing", () => {
  const root = repo(BOTH);
  assert.equal(findContent("shared-slug", "not-a-category", root).type.key, "news");
});

test("mdFileFor only looks inside the category it was given", () => {
  const root = repo(BOTH);
  assert.match(mdFileFor("news", "shared-slug", root), /2026-01-01-shared-slug\.md$/);
  assert.equal(mdFileFor("solutions", "shared-slug", root), null);
});

test("mdFileFor ignores files without the date prefix", () => {
  const root = repo({ "content/news/loose-file.md": "x" });
  assert.equal(mdFileFor("news", "loose-file", root), null);
});
