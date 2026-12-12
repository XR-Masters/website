// What the dashboard needs to be honest about (12.1): is GitHub configured, does
// the site still build, and is anything on this disk that GitHub has never seen?
// That last one is L6: a page that exists only in the container is one redeploy
// away from gone.
import { collect } from '../../build/collect.js';
import { build } from '../../build/index.js';
import { config, unsyncedItems } from '../persist.js';

export async function status({ env = process.env, checkRemote = true } = {}) {
  const cfg = config(env);
  const { index, drafts, scheduled = [], errors, warnings } = collect();
  const built = build();

  const files = [...index, ...drafts, ...scheduled].map((i) => i.file);
  const unsynced = cfg.enabled && checkRemote ? await unsyncedItems(files, env) : [];

  return {
    github: {
      configured: cfg.enabled,
      repo: cfg.repo || null,
      branch: cfg.branch,
      // Never the token, not even its length (R8).
      note: cfg.enabled ? null : 'GITHUB_TOKEN and GIT_REPO are not set, so nothing is pushed'
    },
    content: {
      published: index.length,
      drafts: drafts.length,
      scheduled: scheduled.length,
      byType: Object.fromEntries(['news', 'projects', 'solutions', 'page']
        .map((t) => [t, index.filter((i) => i.type === t).length]))
    },
    build: { ok: built.errors.length === 0, errors: built.errors, warnings: warnings.length, files: built.files.length },
    unsynced,
    collectErrors: errors
  };
}
