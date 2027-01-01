// The editor. No framework, no browser popups (R15), and the same sanitizer the
// server uses, served from src/lib so there is one allowlist, not two (R12).
import { richtext } from '/admin/lib/richtext.js';

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
};

const state = { config: null, user: null, route: null, editor: null };

/* ---------- plumbing ---------- */

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'content-type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = { raw: text }; }
  if (!res.ok) {
    const error = new Error(payload?.error || `request failed (${res.status})`);
    error.status = res.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

function toast(message, kind = '') {
  const node = el('p', { class: `toast ${kind}` }, message);
  $('#toasts').append(node);
  setTimeout(() => node.remove(), 6000);
}

function status(message) {
  $('#status').textContent = message;
}

/** In-page dialog, focus-trapped and Escape-closable (R15, 12.8). */
function dialog({ title, body, actions }) {
  return new Promise((resolve) => {
    const host = $('#dialog-host');
    const previous = document.activeElement;
    const close = (value) => {
      host.hidden = true;
      host.replaceChildren();
      document.removeEventListener('keydown', onKey, true);
      if (previous && previous.focus) previous.focus();
      resolve(value);
    };
    const box = el('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      el('h2', {}, title),
      body,
      el('div', { class: 'dialog-actions' }, ...actions.map((a) =>
        el('button', { type: 'button', class: `btn ${a.kind || 'quiet'}`, onclick: () => close(a.value) }, a.label)))
    );
    function onKey(event) {
      if (event.key === 'Escape') { event.preventDefault(); close(null); return; }
      if (event.key !== 'Tab') return;
      const focusable = box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    host.replaceChildren(box);
    host.hidden = false;
    document.addEventListener('keydown', onKey, true);
    box.querySelector('button')?.focus();
  });
}

const confirmDialog = (title, message, confirmLabel = 'Delete') =>
  dialog({
    title,
    body: el('p', {}, message),
    actions: [{ label: 'Cancel', value: false }, { label: confirmLabel, value: true, kind: 'danger' }]
  });

/* ---------- block model, mirrored from src/lib/blocks.js ---------- */

const BLOCK_MENU = [
  { type: 'text', label: 'Text', hint: 'A paragraph' },
  { type: 'heading', props: { level: 2 }, label: 'Heading 2', hint: '## ' },
  { type: 'heading', props: { level: 3 }, label: 'Heading 3', hint: '### ' },
  { type: 'heading', props: { level: 4 }, label: 'Heading 4', hint: '#### ' },
  { type: 'list', props: { style: 'bullet' }, label: 'Bullet list', hint: '- ' },
  { type: 'list', props: { style: 'number' }, label: 'Numbered list', hint: '1. ' },
  { type: 'image', label: 'Image', hint: 'Upload or paste a path' },
  { type: 'gallery', label: 'Gallery', hint: 'Several images' },
  { type: 'video', props: { provider: 'youtube' }, label: 'Video', hint: 'YouTube, Vimeo or an mp4' },
  { type: 'quote', label: 'Quote', hint: '> ' },
  { type: 'button', props: { variant: 'secondary' }, label: 'Button', hint: 'A link that looks like a button' },
  { type: 'callout', props: { tone: 'info' }, label: 'Callout', hint: 'A box that stands out' },
  { type: 'faq', label: 'FAQ', hint: 'Questions and answers' },
  { type: 'stat', label: 'Stat', hint: 'A number, written out' },
  { type: 'divider', label: 'Divider', hint: '---' },
  { type: 'spacer', props: { size: 'm' }, label: 'Spacer', hint: 'Breathing room' },
  { type: 'cta', label: 'CTA band', hint: 'Title, text and a button' },
  { type: 'columns', label: 'Columns', hint: 'Two columns side by side' }
];

let blockSeq = 0;
const newBlock = (type, props = {}) => ({ id: `b${Date.now().toString(36)}${(blockSeq += 1)}`, type, props: { ...props } });

function defaultProps(type, props) {
  const base = { ...props };
  if (type === 'text' || type === 'callout' || type === 'quote') base.html = base.html ?? '';
  if (type === 'heading') { base.level = base.level ?? 2; base.html = base.html ?? ''; }
  if (type === 'list') { base.style = base.style ?? 'bullet'; base.items = base.items ?? ['']; }
  if (type === 'image') { base.src = base.src ?? ''; base.alt = base.alt ?? ''; }
  if (type === 'gallery') base.items = base.items ?? [];
  if (type === 'video') { base.provider = base.provider ?? 'youtube'; base.id = base.id ?? ''; base.title = base.title ?? ''; }
  if (type === 'button') { base.label = base.label ?? ''; base.href = base.href ?? '/contact-us/'; base.variant = base.variant ?? 'secondary'; }
  if (type === 'faq') base.items = base.items ?? [{ q: '', a: '' }];
  if (type === 'stat') { base.value = base.value ?? ''; base.label = base.label ?? ''; }
  if (type === 'columns') { base.ratio = base.ratio ?? 'even'; base.columns = base.columns ?? [[newBlock('text', { html: '' })], [newBlock('image', { src: '', alt: '' })]]; }
  if (type === 'cta') { base.title = base.title ?? ''; base.text = base.text ?? ''; base.button = base.button ?? { label: 'Talk to us', href: '/contact-us/', variant: 'primary' }; }
  return base;
}

/* ---------- editor ---------- */

function editableHtml(node) {
  // Everything the author produced goes through the allowlist on the way out,
  // exactly as the server would do it (R6).
  return richtext(node.innerHTML).trim();
}

function editable(klass, html, placeholder, onInput) {
  const node = el('div', {
    class: klass,
    contenteditable: 'true',
    role: 'textbox',
    'aria-multiline': 'false',
    'data-placeholder': placeholder,
    html: html || ''
  });
  const sync = () => {
    node.dataset.empty = node.textContent.trim() === '' ? 'true' : 'false';
    onInput(editableHtml(node));
  };
  node.addEventListener('input', sync);
  node.addEventListener('blur', sync);
  // Paste keeps structure, drops styling (12.3).
  node.addEventListener('paste', (event) => {
    event.preventDefault();
    const html = event.clipboardData.getData('text/html');
    const text = event.clipboardData.getData('text/plain');
    const clean = html ? richtext(html) : text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    document.execCommand('insertHTML', false, clean);
    sync();
  });
  node.dataset.empty = (html || '').trim() === '' ? 'true' : 'false';
  watchSelection(node, sync);
  return node;
}

function renderBlockEditor(block, ctx) {
  const p = block.props;
  const set = (key, value) => { p[key] = value; ctx.touch(); };
  switch (block.type) {
    case 'heading': {
      const level = Number(p.level) || 2;
      return editable(`b-heading${level}`, p.html, `Heading ${level}`, (html) => set('html', html));
    }
    case 'text':
      return editable('b-text', p.html, 'Write, or press / for a block', (html) => set('html', html));
    case 'quote':
      return el('div', { class: 'b-quote' },
        editable('', p.html, 'The quote', (html) => set('html', html)),
        el('input', { type: 'text', value: p.attribution || '', placeholder: 'Who said it', oninput: (e) => set('attribution', e.target.value) }));
    case 'callout':
      return el('div', { class: 'b-media' },
        el('select', { onchange: (e) => set('tone', e.target.value) },
          ...['info', 'success', 'warning'].map((t) => el('option', { value: t, selected: p.tone === t }, t))),
        editable('b-text', p.html, 'The point you want noticed', (html) => set('html', html)));
    case 'list': {
      const list = el(p.style === 'number' ? 'ol' : 'ul', { class: 'b-list' });
      const draw = () => {
        list.replaceChildren(...(p.items || []).map((item, i) => el('li', {},
          editable('', item, 'List item', (html) => { p.items[i] = html; ctx.touch(); }))));
      };
      draw();
      list.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        p.items.splice(p.items.length, 0, '');
        ctx.touch();
        draw();
        list.lastElementChild?.firstElementChild?.focus();
      });
      return el('div', {}, list,
        el('button', { type: 'button', class: 'btn quiet', onclick: () => { p.items.push(''); ctx.touch(); draw(); } }, 'Add item'));
    }
    case 'image':
      return el('figure', { class: 'b-media' },
        p.src ? el('img', { src: p.src, alt: p.alt || '' }) : el('p', {}, 'No image yet'),
        el('div', { class: 'b-meta' },
          el('button', { type: 'button', class: 'btn quiet', onclick: () => pickImage((media) => {
            p.src = media.path; p.width = media.width; p.height = media.height; ctx.touch(); ctx.redraw();
          }) }, p.src ? 'Replace image' : 'Upload image'),
          el('input', { type: 'text', value: p.alt || '', placeholder: 'Alt text — what the image shows', oninput: (e) => set('alt', e.target.value) }),
          el('input', { type: 'text', value: p.caption || '', placeholder: 'Caption (optional)', oninput: (e) => set('caption', e.target.value) })));
    case 'gallery':
      return el('div', { class: 'b-media' },
        el('p', {}, `${(p.items || []).length} image(s)`),
        ...(p.items || []).map((item, i) => el('div', { class: 'b-meta' },
          el('img', { src: item.src, alt: item.alt || '' }),
          el('input', { type: 'text', value: item.alt || '', placeholder: 'Alt text', oninput: (e) => { item.alt = e.target.value; ctx.touch(); } }),
          el('button', { type: 'button', class: 'btn quiet', onclick: () => { p.items.splice(i, 1); ctx.touch(); ctx.redraw(); } }, 'Remove'))),
        el('button', { type: 'button', class: 'btn quiet', onclick: () => pickImage((media) => {
          p.items.push({ src: media.path, alt: '', width: media.width, height: media.height }); ctx.touch(); ctx.redraw();
        }) }, 'Add image'));
    case 'video':
      return el('div', { class: 'b-meta b-media' },
        el('select', { onchange: (e) => { set('provider', e.target.value); ctx.redraw(); } },
          ...['youtube', 'vimeo', 'file'].map((v) => el('option', { value: v, selected: p.provider === v }, v === 'file' ? 'mp4 file' : v))),
        p.provider === 'file'
          ? el('input', { type: 'text', value: p.src || '', placeholder: '/assets/…/clip.mp4 or an https link to an .mp4', oninput: (e) => set('src', e.target.value.trim()) })
          : el('input', { type: 'text', value: p.id || '', placeholder: 'Video id, or paste the link', oninput: (e) => {
          const value = e.target.value;
          const match = /(?:v=|youtu\.be\/|vimeo\.com\/(?:video\/)?)([A-Za-z0-9_-]{6,20})/.exec(value);
          set('id', match ? match[1] : value.trim());
        } }),
        el('input', { type: 'text', value: p.title || '', placeholder: 'Title — read out by screen readers', oninput: (e) => set('title', e.target.value) }));
    case 'button':
      return el('div', { class: 'b-meta b-media' },
        el('input', { type: 'text', value: p.label || '', placeholder: 'Button label', oninput: (e) => set('label', e.target.value) }),
        el('input', { type: 'text', value: p.href || '', placeholder: '/contact-us/', oninput: (e) => set('href', e.target.value) }),
        el('select', { onchange: (e) => set('variant', e.target.value) },
          ...['primary', 'secondary', 'ghost'].map((v) => el('option', { value: v, selected: p.variant === v }, v))));
    case 'faq':
      return el('div', { class: 'b-media' },
        ...(p.items || []).map((item, i) => el('div', { class: 'b-meta' },
          el('input', { type: 'text', value: item.q, placeholder: 'Question', oninput: (e) => { item.q = e.target.value; ctx.touch(); } }),
          editable('b-text', item.a, 'Answer', (html) => { item.a = html; ctx.touch(); }),
          el('button', { type: 'button', class: 'btn quiet', onclick: () => { p.items.splice(i, 1); ctx.touch(); ctx.redraw(); } }, 'Remove'))),
        el('button', { type: 'button', class: 'btn quiet', onclick: () => { p.items.push({ q: '', a: '' }); ctx.touch(); ctx.redraw(); } }, 'Add question'));
    case 'stat':
      return el('div', { class: 'b-meta b-media' },
        el('input', { type: 'text', value: p.value || '', placeholder: 'The number, written out', oninput: (e) => set('value', e.target.value) }),
        el('input', { type: 'text', value: p.label || '', placeholder: 'What it counts', oninput: (e) => set('label', e.target.value) }));
    case 'cta':
      return el('div', { class: 'b-meta b-media' },
        el('input', { type: 'text', value: p.title || '', placeholder: 'CTA title', oninput: (e) => set('title', e.target.value) }),
        el('input', { type: 'text', value: p.text || '', placeholder: 'One sentence', oninput: (e) => set('text', e.target.value) }),
        el('input', { type: 'text', value: p.button?.label || '', placeholder: 'Button label', oninput: (e) => { p.button = { ...p.button, label: e.target.value }; ctx.touch(); } }),
        el('input', { type: 'text', value: p.button?.href || '', placeholder: 'Button link', oninput: (e) => { p.button = { ...p.button, href: e.target.value }; ctx.touch(); } }));
    case 'columns': {
      // Two columns, side by side on a wide screen and stacked on a phone. Each holds
      // its own blocks; columns inside columns are not allowed (6.5).
      const INNER = BLOCK_MENU.filter((m) => !['columns', 'cta', 'faq'].includes(m.type));
      const column = (blocks, c) => el('div', { class: 'b-col' },
        el('p', { class: 'b-col-head' }, c === 0 ? 'Left column' : 'Right column'),
        ...blocks.map((inner, i) => el('div', { class: 'b-col-block' },
          renderBlockEditor(inner, ctx),
          el('button', { type: 'button', class: 'btn quiet', onclick: () => { blocks.splice(i, 1); ctx.touch(); ctx.redraw(); } }, 'Remove'))),
        el('select', {
          'aria-label': 'Add a block to this column',
          onchange: (e) => {
            const item = INNER[Number(e.target.value)];
            if (!item) return;
            blocks.push(newBlock(item.type, defaultProps(item.type, item.props || {})));
            ctx.touch(); ctx.redraw();
          }
        }, el('option', { value: '' }, '+ Add a block'), ...INNER.map((m, i) => el('option', { value: String(i) }, m.label))));
      return el('div', { class: 'b-columns' },
        el('label', {}, 'Widths ',
          el('select', { onchange: (e) => { set('ratio', e.target.value); ctx.redraw(); } },
            ...[['even', 'Half and half'], ['3-2', 'Left wider'], ['2-3', 'Right wider']].map(([v, l]) => el('option', { value: v, selected: (p.ratio || 'even') === v }, l)))),
        el('div', { class: 'b-col-row', 'data-ratio': p.ratio || 'even' }, ...(p.columns || [[], []]).slice(0, 2).map(column)));
    }
    case 'divider':
      return el('hr', { class: 'b-divider' });
    case 'spacer':
      return el('p', { class: 'b-divider' }, '· space ·');
    default:
      return el('p', {}, `Unknown block: ${block.type}`);
  }
}

/* ---------- the selection toolbar (12.3) ---------- */

let toolbar = null;

function closeToolbar() {
  toolbar?.remove();
  toolbar = null;
}

/**
 * Floats over a selection inside a block: bold, italic, link, clear. Whatever it
 * produces still goes through the allowlist on the way out, so the toolbar can
 * only ever ask for something the renderer already allows (R6).
 */
function openToolbar(range, host, sync) {
  closeToolbar();
  const apply = (command, value) => {
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand(command, false, value);
    sync();
    closeToolbar();
  };

  const linkIt = async () => {
    const href = await promptDialog('Link to', 'A page on this site, like /contact-us/, or a full https:// address.');
    if (href === null) return;
    if (href === '') { apply('unlink'); return; }
    apply('createLink', href);
  };

  toolbar = el('div', { class: 'toolbar', role: 'toolbar', 'aria-label': 'Format selection' },
    el('button', { type: 'button', title: 'Bold', onclick: () => apply('bold') }, 'B'),
    el('button', { type: 'button', title: 'Italic', style: 'font-style:italic', onclick: () => apply('italic') }, 'I'),
    el('button', { type: 'button', title: 'Underline', style: 'text-decoration:underline', onclick: () => apply('underline') }, 'U'),
    el('button', { type: 'button', title: 'Link', onclick: linkIt }, 'Link'),
    el('button', { type: 'button', title: 'Clear formatting', onclick: () => apply('removeFormat') }, 'Clear')
  );
  const rect = range.getBoundingClientRect();
  toolbar.style.left = `${Math.round(rect.left + window.scrollX)}px`;
  toolbar.style.top = `${Math.round(rect.top + window.scrollY - 46)}px`;
  document.body.append(toolbar);
  void host;
}

/** An in-page replacement for prompt(), which R15 forbids. */
function promptDialog(title, help) {
  const input = el('input', { type: 'text', 'aria-label': title });
  return dialog({
    title,
    body: el('div', {}, el('p', {}, help), input),
    actions: [{ label: 'Cancel', value: null }, { label: 'Apply', value: 'ok', kind: 'primary' }]
  }).then((choice) => (choice === 'ok' ? input.value.trim() : null));
}

/** Wire a contenteditable up to the toolbar. */
function watchSelection(node, sync) {
  const check = () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !node.contains(selection.anchorNode)) {
      closeToolbar();
      return;
    }
    openToolbar(selection.getRangeAt(0), node, sync);
  };
  node.addEventListener('mouseup', () => setTimeout(check, 0));
  node.addEventListener('keyup', (event) => { if (event.shiftKey || event.key === 'Escape') setTimeout(check, 0); });
  node.addEventListener('blur', () => setTimeout(() => { if (!toolbar?.contains(document.activeElement)) closeToolbar(); }, 150));
}

/* ---------- the block picker ---------- */

// No floating drop-down: the choices open in the page itself, as a grid of
// buttons right where the block will go, and one click adds it. Escape or
// "Cancel" closes it. "/" in an empty block opens the same grid.
function openSlashMenu(anchor, onPick) {
  document.querySelector('.slash')?.remove();
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey, true); };
  const box = el('div', { class: 'slash', role: 'group', 'aria-label': 'Add a block' },
    ...BLOCK_MENU.map((item) => el('button', {
      type: 'button', title: item.hint,
      onclick: () => { close(); onPick(item); }
    }, el('span', {}, item.label), el('small', {}, item.hint))),
    el('button', { type: 'button', class: 'slash-cancel', onclick: () => close() }, el('span', {}, 'Cancel')));
  function onKey(event) { if (event.key === 'Escape') { event.preventDefault(); close(); anchor.focus?.(); } }
  const spot = anchor.closest('.block') || anchor.closest('p') || anchor;
  spot.after(box);
  box.querySelector('button').focus();
  document.addEventListener('keydown', onKey, true);
}

/* ---------- media ---------- */

/* A photo straight off a phone is megabytes; the site's budget is 300 KB a cover.
   The browser makes it a WebP at most 1600 px wide (the server has no image library, R5).
   A GIF is left alone: it may move. A cover becomes a JPEG instead, because link
   previews (LinkedIn, WhatsApp, Outlook) show no WebP. */
async function shrink(file, type = 'image/webp') {
  const BUDGET = 300 * 1024;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / img.width);
  if (scale === 1 && file.size <= BUDGET && (type === 'image/webp' || file.type !== 'image/webp')) return file;
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  let blob;
  for (const quality of [0.82, 0.7, 0.55]) {
    blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    if (blob.size <= BUDGET) break;
  }
  return new File([blob], file.name.replace(/\.\w+$/, '') + (type === 'image/jpeg' ? '.jpg' : '.webp'), { type });
}

function pickImage(onPicked, { cover = false } = {}) {
  const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    status(`Uploading ${file.name}…`);
    try {
      const small = await shrink(file, cover ? 'image/jpeg' : 'image/webp');
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('could not read that file'));
        reader.readAsDataURL(small);
      });
      const media = await api('/media', { method: 'POST', body: { name: small.name, data } });
      status(media.synced ? 'Uploaded and synced' : 'Uploaded to this container only');
      if (!media.synced) toast(`Uploaded, but not on GitHub: ${media.syncReason}`, 'bad');
      onPicked(media);
    } catch (err) {
      toast(err.message, 'bad');
      status('');
    }
  });
  input.click();
}

export { api, el, dialog, confirmDialog, toast, status, BLOCK_MENU, newBlock, defaultProps, renderBlockEditor, openSlashMenu, pickImage, $, state };

/* Light or dark, remembered on this device. */
function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  localStorage.setItem('panel-theme', dark ? 'dark' : 'light');
  const b = document.getElementById('theme-toggle');
  if (b) { b.textContent = dark ? 'Light mode' : 'Dark mode'; b.setAttribute('aria-pressed', String(dark)); }
}
setTheme(localStorage.getItem('panel-theme') === 'dark');
document.getElementById('theme-toggle')?.addEventListener('click', () => setTheme(document.documentElement.dataset.theme !== 'dark'));

import { mountRoutes } from '/admin/views.js';
mountRoutes();
