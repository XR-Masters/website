// Flat frontmatter only: strings, numbers, booleans, arrays of strings (6.1).
// Nested objects are a parse error, not a silent reinterpretation.

export const BOM = String.fromCharCode(0xfeff);

export function hasBom(text) {
  return typeof text === 'string' && text.startsWith(BOM);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseScalar(raw) {
  const v = raw.trim();
  if (v === '') return '';
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === 'null' || v === '~') return null;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if ((v.startsWith('"') && v.endsWith('"') && v.length > 1) ||
      (v.startsWith("'") && v.endsWith("'") && v.length > 1)) {
    return v.slice(1, -1);
  }
  return v;
}

function parseInline(raw, where) {
  const v = raw.trim();
  if (v.startsWith('[')) {
    if (!v.endsWith(']')) throw new Error(`${where}: unterminated list`);
    const inner = v.slice(1, -1).trim();
    if (inner === '') return [];
    return splitList(inner).map((part) => {
      const item = parseScalar(part);
      if (typeof item === 'object' && item !== null) throw new Error(`${where}: nested value`);
      return item;
    });
  }
  if (v.startsWith('{')) throw new Error(`${where}: nested objects are not allowed in frontmatter`);
  return parseScalar(v);
}

/** Split "a, b, 'c, d'" respecting quotes. */
function splitList(inner) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === ',') { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

/**
 * Parse a content file into { data, body }.
 * @param {string} text raw file contents, UTF-8 without BOM (L13)
 * @param {string} where file name, used in error messages
 */
export function parseFrontmatter(text, where = 'frontmatter') {
  if (hasBom(text)) throw new Error(`${where}: file starts with a UTF-8 BOM (L13)`);
  if (text.includes('\r')) throw new Error(`${where}: CRLF line endings; files are LF`);
  const lines = text.split('\n');
  if (lines[0].trim() !== '---') throw new Error(`${where}: missing opening --- of the frontmatter`);
  let end = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') { end = i; break; }
  }
  if (end === -1) throw new Error(`${where}: missing closing --- of the frontmatter`);

  const data = {};
  let pendingKey = null;
  for (let i = 1; i < end; i += 1) {
    const line = lines[i];
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const dash = /^(\s+)-\s+(.*)$/.exec(line);
    if (dash) {
      // Block list under the previous key: allowed, but only of scalars.
      if (!pendingKey) throw new Error(`${where}:${i + 1}: list item without a key`);
      const item = parseScalar(dash[2]);
      if (typeof item === 'object' && item !== null) throw new Error(`${where}:${i + 1}: nested value`);
      data[pendingKey].push(item);
      continue;
    }
    if (/^\s/.test(line)) throw new Error(`${where}:${i + 1}: indented key; frontmatter is flat (6.1)`);
    const m = /^([A-Za-z][A-Za-z0-9_]*)\s*:(.*)$/.exec(line);
    if (!m) throw new Error(`${where}:${i + 1}: not a "key: value" line`);
    const key = m[1];
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      throw new Error(`${where}:${i + 1}: duplicate key "${key}"`);
    }
    const rest = m[2];
    if (rest.trim() === '') {
      data[key] = [];
      pendingKey = key;
      continue;
    }
    data[key] = parseInline(rest, `${where}:${i + 1}`);
    pendingKey = null;
  }
  return { data, body: lines.slice(end + 1).join('\n').trim() };
}

/** Serialise flat data back to frontmatter. Round-trips with parseFrontmatter. */
export function stringifyFrontmatter(data, body) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      lines.push(`${key}: [${value.map((v) => quoteIfNeeded(v)).join(', ')}]`);
    } else {
      lines.push(`${key}: ${quoteIfNeeded(value)}`);
    }
  }
  lines.push('---', '');
  return `${lines.join('\n')}${body}\n`;
}

function quoteIfNeeded(value) {
  if (typeof value !== 'string') return String(value);
  // An empty string must be quoted, or reading it back gives an empty list.
  const needs = value === '' || /[:#\[\]{},'"]/.test(value) || value.trim() !== value ||
    ['true', 'false', 'null', '~'].includes(value) || /^-?\d+(\.\d+)?$/.test(value);
  return needs ? `"${value.replace(/"/g, '')}"` : value;
}

export function isDateString(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
