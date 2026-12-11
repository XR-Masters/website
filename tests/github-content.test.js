import { test } from "node:test";
import assert from "node:assert/strict";
import { putFile, removeFile } from "../tools/lib/github-content.js";

// Without a token (local dev) no GitHub call is made: no-op.
test("putFile: no-op without token (local)", async () => {
  const r = await putFile({ token: "", repo: "x/y", branch: "main", path: "content/a.md", content: "x", message: "m" });
  assert.deepEqual(r, { skipped: true });
});

test("removeFile: no-op without token (local)", async () => {
  const r = await removeFile({ token: "", repo: "x/y", branch: "main", path: "content/a.md", message: "m" });
  assert.deepEqual(r, { skipped: true });
});
