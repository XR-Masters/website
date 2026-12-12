// The structured data the panel edits: clients, site and navigation (12.1).
// Same discipline as an item — validated, written to disk, pushed to GitHub, and
// the build re-run — because these files are content too.
import { readFileSync, existsSync } from 'node:fs';
import { repoPath } from '../../build/collect.js';
import { build } from '../../build/index.js';
import { writeLocal, pushFile, revisionOf } from '../persist.js';
import { safeHref } from '../../lib/sanitize.js';
import { isValidSlug } from '../../lib/urls.js';
import { ApiError } from './items.js';

/** The only files this route may touch. Nothing is built from a request string. */
const FILES = {
  clients: 'data/clients.json',
  site: 'data/site.json',
  navigation: 'data/navigation.json',
  forms: 'data/forms.json'
};

export const EDITABLE = Object.keys(FILES);

export function readData(name) {
  const rel = FILES[name];
  if (!rel) throw new ApiError(404, `there is no editable file called "${name}"`);
  const text = readFileSync(repoPath(rel), 'utf8');
  return { name, file: rel, rev: revisionOf(text), data: JSON.parse(text) };
}

/** Readable by the panel, never writable there: the build generates it (7.2). */
export function readRedirects() {
  const file = repoPath('data/redirects.json');
  if (!existsSync(file)) return { redirects: [] };
  return JSON.parse(readFileSync(file, 'utf8'));
}

function validate(name, data) {
  const errors = [];
  const link = (href, where) => {
    if (!safeHref(href)) errors.push(`${where}: "${href}" is not an address we allow`);
  };

  if (name === 'clients') {
    if (!Array.isArray(data.clients)) errors.push('clients: must be a list');
    else data.clients.forEach((c, i) => {
      if (!c.slug || !isValidSlug(c.slug)) errors.push(`clients[${i}].slug: not a slug`);
      if (!c.name) errors.push(`clients[${i}].name: a brand needs a name`);
      if (!c.logo) errors.push(`clients[${i}].logo: a brand needs a logo`);
      else if (!existsSync(repoPath(String(c.logo).replace(/^\//, '')))) {
        errors.push(`clients[${i}].logo: ${c.logo} is not in the repository`);
      }
      if (c.url) link(c.url, `clients[${i}].url`);
    });
  }

  if (name === 'site') {
    for (const field of ['name', 'claim', 'description']) {
      if (!data[field]) errors.push(`site.${field}: is required`);
    }
    if (!data.contact?.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.contact.email)) {
      errors.push('site.contact.email: not an email address');
    }
    for (const group of ['company', 'legal']) {
      (data.footer?.[group] || []).forEach((l, i) => {
        if (!l.label) errors.push(`site.footer.${group}[${i}].label: is required`);
        link(l.href, `site.footer.${group}[${i}].href`);
      });
    }
    (data.socials || []).forEach((l, i) => link(l.href, `site.socials[${i}].href`));
  }

  if (name === 'navigation') {
    if (!Array.isArray(data.primary) || !data.primary.length) errors.push('navigation.primary: must list at least one item');
    else data.primary.forEach((entry, i) => {
      if (!entry.label) errors.push(`navigation.primary[${i}].label: is required`);
      link(entry.href, `navigation.primary[${i}].href`);
      if (entry.panel && !['solutions', 'projects', 'news'].includes(entry.panel)) {
        errors.push(`navigation.primary[${i}].panel: unknown panel "${entry.panel}"`);
      }
    });
  }

  if (name === 'forms') {
    if (!Array.isArray(data.forms) || data.forms.length === 0) errors.push('forms: must list the forms');
  }
  return errors;
}

export async function saveData(name, { data, baseRev } = {}, { env = process.env, rebuild = true } = {}) {
  const rel = FILES[name];
  if (!rel) throw new ApiError(404, `there is no editable file called "${name}"`);
  if (!data || typeof data !== 'object') throw new ApiError(400, 'the body carries no data');

  const current = readFileSync(repoPath(rel), 'utf8');
  if (baseRev && baseRev !== revisionOf(current)) {
    throw new ApiError(409, `${rel} changed while you were editing it`, {
      rev: revisionOf(current),
      current: JSON.parse(current)
    });
  }

  const errors = validate(name, data);
  if (errors.length) throw new ApiError(422, `${rel} is not valid`, { errors });

  const text = `${JSON.stringify(data, null, 2)}\n`;
  writeLocal(rel, text);
  const sync = await pushFile(rel, text, `panel: edit ${rel}`, env);

  const result = { saved: true, file: rel, rev: revisionOf(text), synced: sync.synced, syncReason: sync.reason || null };
  if (rebuild) {
    const built = build();
    result.built = built.errors.length === 0;
    result.buildErrors = built.errors;
    // A data file can break every page at once, so a failed build is reported
    // loudly rather than left for someone to notice (R16).
    result.warnings = built.warnings.slice(0, 20);
  }
  return result;
}
