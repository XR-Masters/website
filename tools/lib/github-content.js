// Persistence: after a publish/delete in the panel, writes/deletes the post's
// SOURCE markdown to GitHub (Contents API -- no git CLI needed, container-friendly).
//
// Why the source (content/*.md) is enough: the Dockerfile runs `npm run build`
// during the build, regenerating content/ -> site/. Only the markdown needs to
// persist; pages are regenerated on every deploy.
//
// Only runs when GITHUB_TOKEN is set; local dev is a no-op (commit manually).
// Token goes in the Authorization header; never in URLs or logs.

const API = "https://api.github.com";

function headers(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "xr-masters-panel",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

// Current blob SHA of the file (required for update/delete); null if not found.
async function currentSha({ token, repo, branch, path }) {
  const url = `${API}/repos/${repo}/contents/${encodeURI(path)}?ref=${encodeURIComponent(branch)}`;
  const r = await fetch(url, { headers: headers(token) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub GET ${path}: ${r.status}`);
  return (await r.json()).sha;
}

// Write content to the repo (new file or overwrite). content: string (utf8)
// OR Buffer (binary files, e.g. images).
export async function putFile({ token, repo, branch, path, content, message }) {
  if (!token) return { skipped: true };
  const sha = await currentSha({ token, repo, branch, path });
  const b64 = Buffer.isBuffer(content)
    ? content.toString("base64")
    : Buffer.from(content, "utf8").toString("base64");
  const body = { message, branch, content: b64, ...(sha ? { sha } : {}) };
  const r = await fetch(`${API}/repos/${repo}/contents/${encodeURI(path)}`, {
    method: "PUT", headers: headers(token), body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`GitHub PUT ${path}: ${r.status}`);
  return { ok: true, updated: !!sha };
}

// Delete the file from the repo (silently skip if it does not exist).
export async function removeFile({ token, repo, branch, path, message }) {
  if (!token) return { skipped: true };
  const sha = await currentSha({ token, repo, branch, path });
  if (!sha) return { ok: true, missing: true };
  const r = await fetch(`${API}/repos/${repo}/contents/${encodeURI(path)}`, {
    method: "DELETE", headers: headers(token),
    body: JSON.stringify({ message, branch, sha }),
  });
  if (!r.ok) throw new Error(`GitHub DELETE ${path}: ${r.status}`);
  return { ok: true };
}
