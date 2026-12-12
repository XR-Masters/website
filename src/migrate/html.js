// A small HTML reader, because the migration needs a tree and we add no runtime
// dependency to get one (R5). Good enough for WordPress output, and nothing it
// produces reaches a page without passing the allowlist first (R6).

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style']);
// Tags WordPress leaves unclosed; seeing the same tag again closes the previous one.
const SELF_CLOSING_PEERS = new Set(['p', 'li', 'option', 'td', 'th', 'tr']);

const TOKEN = /<(\/)?([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR = /([a-zA-Z_:@][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function attrs(raw) {
  const out = {};
  if (!raw) return out;
  ATTR.lastIndex = 0;
  let m;
  while ((m = ATTR.exec(raw))) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}

/** @returns {{tag: string, attrs: object, children: array, text?: string}[]} */
export function parseHtml(html) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const src = String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '');
  let last = 0;
  TOKEN.lastIndex = 0;
  let m;
  const addText = (text) => {
    if (text.trim() === '') return;
    stack[stack.length - 1].children.push({ tag: '#text', text, attrs: {}, children: [] });
  };
  while ((m = TOKEN.exec(src))) {
    addText(src.slice(last, m.index));
    last = m.index + m[0].length;
    const tag = m[2].toLowerCase();
    const closing = Boolean(m[1]);

    if (RAW.has(tag) && !closing) {
      const end = src.toLowerCase().indexOf(`</${tag}`, last);
      last = end === -1 ? src.length : src.indexOf('>', end) + 1;
      TOKEN.lastIndex = last;
      continue;
    }
    if (closing) {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const node = { tag, attrs: attrs(m[3]), children: [] };
    if (SELF_CLOSING_PEERS.has(tag) && stack[stack.length - 1].tag === tag) stack.pop();
    stack[stack.length - 1].children.push(node);
    if (!VOID.has(tag) && !m[3].trim().endsWith('/')) stack.push(node);
  }
  addText(src.slice(last));
  return root.children;
}

export function classesOf(node) {
  return String(node.attrs?.class || '').split(/\s+/).filter(Boolean);
}

export function hasClass(node, name) {
  return classesOf(node).includes(name);
}

/** The first descendant for which test() is true, depth first. */
export function find(nodes, test) {
  for (const node of nodes) {
    if (test(node)) return node;
    const inner = find(node.children || [], test);
    if (inner) return inner;
  }
  return null;
}

export function findAll(nodes, test, out = []) {
  for (const node of nodes) {
    if (test(node)) out.push(node);
    findAll(node.children || [], test, out);
  }
  return out;
}

/** Serialise a subtree back to HTML, for anything that goes through richtext. */
export function toHtml(node) {
  if (node.tag === '#text') return node.text;
  const inner = (node.children || []).map(toHtml).join('');
  if (node.tag === '#root') return inner;
  const a = Object.entries(node.attrs || {})
    .map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`).join('');
  return VOID.has(node.tag) ? `<${node.tag}${a} />` : `<${node.tag}${a}>${inner}</${node.tag}>`;
}

export function innerHtml(node) {
  return (node.children || []).map(toHtml).join('');
}

export function textOf(node) {
  if (node.tag === '#text') return node.text;
  return (node.children || []).map(textOf).join('');
}
