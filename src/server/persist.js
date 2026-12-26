// Content is durable the moment it is saved (R16, L6). Disk is the working copy;
// GitHub is the truth that survives a redeploy.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { repoPath } from '../build/collect.js';

const API = 'https://api.github.com';

export function config(env = process.env) {
  return {
    token: env.GITHUB_TOKEN || '',
    repo: env.GIT_REPO || '',
    branch: env.GIT_BRANCH || 'main',
    enabled: Boolean(env.GITHUB_TOKEN && env.GIT_REPO)
  };
}

/** The revision an editor holds (L12). Content hash, not a timestamp. */
export function revisionOf(text) {
  return createHash('sha256').update(text ?? '').digest('hex').slice(0, 16);
}

/** A content path is only ever built from a validated type and slug (Part 16). */
export function contentPath(type, slug, date) {
  if (!/^[a-z]+$/.test(type) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    throw new Error('refusing to build a path from an unvalidated type or slug');
  }
  const dir = type === 'page' ? 'pages' : type;
  const name = type === 'page' ? `${slug}.md` : `${date}-${slug}.md`;
  return `content/${dir}/${name}`;
}

export function readLocal(rel) {
  const file = repoPath(rel);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

export function writeLocal(rel, text) {
  const file = repoPath(rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text.replace(/\r\n?/g, '\n'), 'utf8');
}

/** Binary files are written byte for byte; the LF rule is a text-file rule (L13). */
export function writeLocalBinary(rel, buffer) {
  const file = repoPath(rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, buffer);
}

export function removeLocal(rel) {
  const file = repoPath(rel);
  if (existsSync(file)) rmSync(file);
}

async function gh(url, options = {}, env = process.env) {
  const { token } = config(env);
  const res = await fetch(`${API}${url}`, {
    ...options,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'xr-masters-panel',
      ...(options.headers || {})
    }
  });
  return res;
}

/** The file's GitHub sha, or null when it is not there yet. */
export async function remoteSha(rel, env = process.env) {
  const { repo, branch } = config(env);
  const res = await gh(`/repos/${repo}/contents/${encodeURI(rel)}?ref=${encodeURIComponent(branch)}`, {}, env);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub read failed for ${rel} (${res.status})`);
  return (await res.json()).sha;
}

/**
 * Write a file to GitHub. Returns { synced: true } or { synced: false, reason } —
 * publishing is not "ok" until this says so (R16).
 */
/**
 * @param {string|Buffer} contents text, or the bytes of a binary file
 */
/** Runs calls one after another, per queue: two writes at once race (GitHub answers 409). */
export function serial(fn, queue = { tail: Promise.resolve() }) {
  return (...args) => {
    const run = queue.tail.then(() => fn(...args));
    queue.tail = run.catch(() => {});
    return run;
  };
}

export const pushFile = serial(async (rel, contents, message, env = process.env) => {
  const cfg = config(env);
  if (!cfg.enabled) return { synced: false, reason: 'GitHub is not configured in this environment' };
  try {
    const sha = await remoteSha(rel, env);
    const res = await gh(`/repos/${cfg.repo}/contents/${encodeURI(rel)}`, {
      method: 'PUT',
      body: JSON.stringify({
        message,
        content: Buffer.isBuffer(contents) ? contents.toString('base64') : Buffer.from(contents, 'utf8').toString('base64'),
        branch: cfg.branch,
        ...(sha ? { sha } : {})
      })
    }, env);
    if (!res.ok) return { synced: false, reason: `GitHub write failed (${res.status})` };
    return { synced: true, sha: (await res.json()).content?.sha };
  } catch (err) {
    return { synced: false, reason: err.message };
  }
});

export const deleteFile = serial(async (rel, message, env = process.env) => {
  const cfg = config(env);
  if (!cfg.enabled) return { synced: false, reason: 'GitHub is not configured in this environment' };
  try {
    const sha = await remoteSha(rel, env);
    if (!sha) return { synced: true, reason: 'nothing to delete on GitHub' };
    const res = await gh(`/repos/${cfg.repo}/contents/${encodeURI(rel)}`, {
      method: 'DELETE',
      body: JSON.stringify({ message, sha, branch: cfg.branch })
    }, env);
    if (!res.ok) return { synced: false, reason: `GitHub delete failed (${res.status})` };
    return { synced: true };
  } catch (err) {
    return { synced: false, reason: err.message };
  }
});

/** Items on disk that GitHub has never seen (L6). Reported at startup. */
export async function unsyncedItems(paths, env = process.env) {
  if (!config(env).enabled) return [];
  const out = [];
  for (const rel of paths) {
    try {
      if (!(await remoteSha(rel, env))) out.push(rel);
    } catch {
      out.push(rel);
    }
  }
  return out;
}
