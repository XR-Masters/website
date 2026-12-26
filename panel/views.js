// The screens: dashboard, lists and the document editor (12.1–12.7).
import {
  api, el, dialog, confirmDialog, toast, status, $, state,
  BLOCK_MENU, newBlock, defaultProps, renderBlockEditor, openSlashMenu
} from '/admin/panel.js';

const TYPE_LABEL = { news: 'Blog', projects: 'Projects', solutions: 'Solutions', page: 'Pages' };
// Mirrors DEFAULT_COVER in src/lib/blocks.js. The API reports cover: null
// honestly when there is none; standing a picture in its place is this screen's
// business, not the API's.
const DEFAULT_COVER = '/brand/default-cover.webp';
const work = () => $('#work');
const draftKey = (type, slug) => `xrm:draft:${type}:${slug}`;

function setCurrent(route) {
  for (const link of document.querySelectorAll('.side a')) {
    link.toggleAttribute('aria-current', link.dataset.route === route);
    if (link.dataset.route === route) link.setAttribute('aria-current', 'page');
  }
}

/* ---------- lists ---------- */

async function showList(type) {
  setCurrent(type);
  work().replaceChildren(el('p', { class: 'loading' }, 'Loading…'));
  const search = el('input', { type: 'search', placeholder: `Search ${TYPE_LABEL[type].toLowerCase()}`, 'aria-label': 'Search' });
  const tbody = el('tbody');

  const draw = (items) => {
    if (!items.length) {
      tbody.replaceChildren(el('tr', {}, el('td', { colspan: '5' },
        el('p', {}, 'Nothing here yet.'),
        el('a', { class: 'btn', href: `#/${type}/new` }, `Write the first one`))));
      return;
    }
    tbody.replaceChildren(...items.map((item) => el('tr', {},
      el('td', {}, el('img', {
        src: item.thumb || DEFAULT_COVER, alt: '', width: 116, height: 65,
        loading: 'lazy', decoding: 'async'
      })),
      el('td', {},
        el('a', { href: `#/${type}/edit/${item.slug}` }, item.title),
        el('p', { class: 'help' }, item.teaser?.slice(0, 90) || '')),
      el('td', {}, type === 'solutions' && item.order !== null ? `#${item.order}` : item.date),
      el('td', {}, el('span', { class: `chip ${item.state || (item.draft ? 'draft' : 'published')}` },
        { draft: 'Draft', scheduled: 'Scheduled', published: 'Published' }[item.state] || 'Published')),
      el('td', {}, el('div', { class: 'row-actions' },
        type === 'solutions' ? el('button', {
          type: 'button', class: 'btn quiet', title: 'Move up', 'aria-label': `Move ${item.title} up`,
          onclick: () => reorderSolution(item, -1)
        }, '↑') : '',
        type === 'solutions' ? el('button', {
          type: 'button', class: 'btn quiet', title: 'Move down', 'aria-label': `Move ${item.title} down`,
          onclick: () => reorderSolution(item, 1)
        }, '↓') : '',
        el('a', { class: 'btn quiet', href: `#/${type}/edit/${item.slug}` }, 'Edit'),
        item.state === 'published' ? el('a', { class: 'btn quiet', href: item.url, target: '_blank', rel: 'noopener' }, 'View') : '',
        el('button', { type: 'button', class: 'btn quiet', onclick: () => duplicateItem(type, item) }, 'Duplicate'),
        el('button', {
          type: 'button', class: 'btn quiet', onclick: () => removeItem(type, item)
        }, 'Delete')))
    )));
  };

  const load = async () => {
    const { items } = await api(`/items?type=${encodeURIComponent(type)}&q=${encodeURIComponent(search.value)}`);
    draw(items);
    status(`${items.length} ${TYPE_LABEL[type].toLowerCase()}`);
  };

  search.addEventListener('input', () => { clearTimeout(search._t); search._t = setTimeout(load, 180); });

  work().replaceChildren(
    el('div', { class: 'panel-head' },
      el('h1', {}, TYPE_LABEL[type]),
      el('div', { class: 'grow' }, search),
      el('a', { class: 'btn primary', href: `#/${type}/new` }, 'New')),
    el('table', {},
      el('thead', {}, el('tr', {},
        el('th', {}, 'Cover'), el('th', {}, 'Title'), el('th', {}, 'Date'), el('th', {}, 'Status'), el('th', {}, 'Actions'))),
      tbody)
  );
  await load();
}

/** Swap a solution with its neighbour by writing the two order fields (12.1). */
async function reorderSolution(item, direction) {
  const { items } = await api('/items?type=solutions');
  const ordered = [...items].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  const at = ordered.findIndex((i) => i.slug === item.slug);
  const to = at + direction;
  if (at === -1 || to < 0 || to >= ordered.length) return;
  try {
    for (const [index, entry] of [[to, ordered[at]], [at, ordered[to]]]) {
      const loaded = await api(`/items/solutions/${entry.slug}`);
      await api('/items', {
        method: 'POST',
        body: {
          type: 'solutions',
          slug: entry.slug,
          data: { ...loaded.item, order: index + 1 },
          body: loaded.body,
          originalType: 'solutions',
          originalSlug: entry.slug,
          baseRev: loaded.rev
        }
      });
    }
    toast('Order changed');
    showList('solutions');
  } catch (err) {
    toast(err.message, 'bad');
  }
}

/** Duplicate: a copy, as a draft, with its own slug (12.2). */
async function duplicateItem(type, item) {
  const loaded = await api(`/items/${type}/${item.slug}`);
  const base = `${item.slug}-copy`.slice(0, 90);
  try {
    const result = await api('/items', {
      method: 'POST',
      body: {
        type,
        slug: base,
        data: { ...loaded.item, slug: base, title: `${loaded.item.title} (copy)`, draft: true, legacyUrl: undefined },
        body: loaded.body
      }
    });
    toast('Duplicated as a draft');
    location.hash = `#/${type}/edit/${result.url.split('/').filter(Boolean).pop()}`;
  } catch (err) {
    toast(err.message, 'bad');
  }
}

async function removeItem(type, item) {
  const yes = await confirmDialog(
    `Delete “${item.title}”?`,
    'The page and its source file are removed, here and on GitHub. Anyone who follows the old address will be redirected to the listing.'
  );
  if (!yes) return;
  try {
    const result = await api(`/items/${type}/${item.slug}`, { method: 'DELETE' });
    toast(result.synced ? 'Deleted and synced' : `Deleted here, but not on GitHub: ${result.syncReason}`, result.synced ? 'good' : 'bad');
    showList(type);
  } catch (err) {
    toast(err.message, 'bad');
  }
}

/* ---------- media (12.6) ---------- */

const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

async function showMedia() {
  setCurrent('media');
  work().replaceChildren(el('p', { class: 'loading' }, 'Loading…'));
  const search = el('input', { type: 'search', placeholder: 'Search by file name', 'aria-label': 'Search media' });
  const onlyUnused = el('input', { type: 'checkbox', id: 'only-unused' });
  const tbody = el('tbody');

  const draw = (items) => {
    if (!items.length) {
      tbody.replaceChildren(el('tr', {}, el('td', { colspan: '4' }, 'Nothing matches.')));
      return;
    }
    tbody.replaceChildren(...items.map((item) => el('tr', {},
      el('td', {}, el('img', { src: item.path, alt: '', loading: 'lazy' })),
      el('td', {},
        el('a', { href: item.path, target: '_blank', rel: 'noopener' }, item.path.split('/').pop()),
        el('p', { class: 'help' }, `${item.path} · ${kb(item.bytes)}${item.width ? ` · ${item.width}×${item.height}` : ''}`)),
      el('td', {},
        item.uses
          ? el('details', {},
            el('summary', {}, `Used on ${item.uses} item${item.uses === 1 ? '' : 's'}`),
            el('ul', {}, ...item.usedOn.map((w) => el('li', {}, w))))
          : el('span', { class: 'chip draft' }, 'Not used')),
      el('td', {}, el('button', {
        type: 'button',
        class: 'btn quiet',
        onclick: () => removeMedia(item)
      }, 'Delete'))
    )));
  };

  const load = async () => {
    const { items } = await api(`/media?q=${encodeURIComponent(search.value)}&unused=${onlyUnused.checked}`);
    draw(items);
    const unused = items.filter((i) => !i.uses).length;
    status(`${items.length} files, ${unused} not used by anything`);
  };

  search.addEventListener('input', () => { clearTimeout(search._t); search._t = setTimeout(load, 180); });
  onlyUnused.addEventListener('change', load);

  work().replaceChildren(
    el('div', { class: 'panel-head' },
      el('h1', {}, 'Media'),
      el('div', { class: 'grow' }, search),
      el('label', { class: 'consent', for: 'only-unused' }, onlyUnused, el('span', {}, 'Only files nothing uses'))),
    el('table', {},
      el('thead', {}, el('tr', {},
        el('th', {}, 'Preview'), el('th', {}, 'File'), el('th', {}, 'Used on'), el('th', {}, 'Actions'))),
      tbody)
  );
  await load();
}

async function removeMedia(item) {
  if (item.uses) {
    await dialog({
      title: 'This file is still in use',
      body: el('div', {},
        el('p', {}, `${item.path} is used by ${item.uses} item(s). Remove it from those first.`),
        el('ul', {}, ...item.usedOn.map((w) => el('li', {}, w)))),
      actions: [{ label: 'Close', value: null }]
    });
    return;
  }
  const yes = await confirmDialog(
    `Delete ${item.path.split('/').pop()}?`,
    'Nothing uses this file. It is removed here and on GitHub, together with its 400 and 800 px variants.'
  );
  if (!yes) return;
  try {
    const result = await api(`/media${item.path}`, { method: 'DELETE' });
    toast(result.synced
      ? `Deleted ${result.deleted.length} file(s)`
      : `Deleted here, but not on GitHub: ${result.syncReason}`, result.synced ? 'good' : 'bad');
    showMedia();
  } catch (err) {
    toast(err.message, 'bad');
  }
}

/* ---------- clients and settings (12.1) ---------- */

async function showClients() {
  setCurrent('clients');
  work().replaceChildren(el('p', { class: 'loading' }, 'Loading…'));
  const loaded = await api('/data/clients');
  const doc = loaded.data;
  const { items } = await api('/items?type=projects');
  const tbody = el('tbody');

  const draw = () => {
    tbody.replaceChildren(...doc.clients.map((client, i) => el('tr', {},
      el('td', {}, client.logo ? el('img', { src: client.logo, alt: '' }) : ''),
      el('td', {}, el('input', {
        type: 'text', value: client.name, 'aria-label': `Name of ${client.slug}`,
        oninput: (e) => { client.name = e.target.value; }
      }), el('p', { class: 'help' }, client.slug)),
      el('td', {}, (() => {
        // 9.1 wants each logo to link to its project; this is where that is said.
        const select = el('select', {
          'aria-label': `Project for ${client.name}`,
          onchange: (e) => { client.url = e.target.value || null; }
        }, el('option', { value: '' }, 'No project yet'));
        for (const project of items) {
          select.append(el('option', { value: project.url, selected: client.url === project.url }, project.title));
        }
        return select;
      })()),
      el('td', {}, el('button', {
        type: 'button', class: 'btn quiet',
        onclick: () => { doc.clients.splice(i, 1); draw(); }
      }, 'Remove'))
    )));
  };
  draw();

  const save = async () => {
    try {
      const result = await api('/data/clients', { method: 'POST', body: { data: doc, baseRev: loaded.rev } });
      loaded.rev = result.rev;
      toast(result.synced ? 'Saved and synced' : `Saved here only: ${result.syncReason}`, result.synced ? 'good' : 'bad');
    } catch (err) {
      const list = err.payload?.errors || [err.message];
      work().prepend(el('div', { class: 'inline-error', role: 'alert' },
        el('strong', {}, 'Not saved'), el('ul', {}, ...list.map((e) => el('li', {}, e)))));
    }
  };

  work().replaceChildren(
    el('div', { class: 'panel-head' },
      el('h1', {}, 'Clients'),
      el('div', { class: 'grow' }),
      el('button', { type: 'button', class: 'btn primary', onclick: save }, 'Save')),
    el('p', {}, `${doc.clients.length} brands on the homepage. A brand with no logo file is skipped by the build.`),
    el('table', {}, el('thead', {}, el('tr', {},
      el('th', {}, 'Logo'), el('th', {}, 'Brand'), el('th', {}, 'Links to'), el('th', {}, ''))), tbody),
    doc._missing?.length
      ? el('p', { class: 'help' }, `Without a logo anywhere on the old site: ${doc._missing.join(', ')}`)
      : null
  );
  status(`${doc.clients.length} brands`);
}

async function showSettings() {
  setCurrent('settings');
  work().replaceChildren(el('p', { class: 'loading' }, 'Loading…'));
  const [site, nav, redirects] = await Promise.all([
    api('/data/site'), api('/data/navigation'), api('/redirects')
  ]);

  const editor = (loaded, label) => {
    const area = el('textarea', { rows: '18', spellcheck: 'false', 'aria-label': `${label} as JSON` },
      JSON.stringify(loaded.data, null, 2));
    const errors = el('div');
    const save = async () => {
      errors.replaceChildren();
      let parsed;
      try {
        parsed = JSON.parse(area.value);
      } catch (err) {
        errors.replaceChildren(el('div', { class: 'inline-error', role: 'alert' }, `That is not valid JSON: ${err.message}`));
        return;
      }
      try {
        const result = await api(`/data/${loaded.name}`, { method: 'POST', body: { data: parsed, baseRev: loaded.rev } });
        loaded.rev = result.rev;
        toast(result.synced ? `${label} saved and synced` : `${label} saved here only`, result.synced ? 'good' : 'bad');
        if (result.built === false) toast(`Saved, but the site did not rebuild: ${result.buildErrors[0]}`, 'bad');
      } catch (err) {
        const list = err.payload?.errors || [err.message];
        errors.replaceChildren(el('div', { class: 'inline-error', role: 'alert' },
          el('strong', {}, 'Not saved'), el('ul', {}, ...list.map((e) => el('li', {}, e)))));
      }
    };
    return el('section', {},
      el('h2', {}, label),
      errors,
      area,
      el('p', {}, el('button', { type: 'button', class: 'btn', onclick: save }, `Save ${label.toLowerCase()}`)));
  };

  work().replaceChildren(
    el('div', { class: 'panel-head' }, el('h1', {}, 'Settings')),
    editor(site, 'Site'),
    editor(nav, 'Navigation'),
    el('section', {},
      el('h2', {}, 'Redirects'),
      el('p', { class: 'help' }, `${redirects.redirects.length} redirects, generated by the build from every item's legacyUrl. Read-only here (7.2).`),
      el('table', {}, el('tbody', {}, ...redirects.redirects.slice(0, 40).map((r) => el('tr', {},
        el('td', {}, r.from), el('td', {}, '→'), el('td', {}, r.to), el('td', {}, String(r.status))))))
    )
  );
  status('Settings');
}

/* ---------- dashboard ---------- */

async function showDashboard() {
  setCurrent('dashboard');
  work().replaceChildren(el('p', { class: 'loading' }, 'Loading…'));
  const [cfg, list] = await Promise.all([api('/config'), api('/items')]);
  state.config = cfg;
  const items = list.items;
  const recent = [...items].sort((a, b) => ((a.updated || a.date) < (b.updated || b.date) ? 1 : -1)).slice(0, 8);
  const drafts = items.filter((i) => i.draft);

  const health = el('div', { class: 'health' }, el('p', { class: 'help' }, 'Checking the site…'));

  work().replaceChildren(
    el('div', { class: 'panel-head' }, el('h1', {}, 'Dashboard')),
    health,
    el('h2', {}, 'Last edited'),
    el('table', {}, el('tbody', {}, ...recent.map((item) => el('tr', {},
      el('td', {}, el('a', { href: `#/${item.type}/edit/${item.slug}` }, item.title)),
      el('td', {}, TYPE_LABEL[item.type]),
      el('td', {}, item.updated || item.date),
      el('td', {}, el('span', { class: `chip ${item.draft ? 'draft' : 'published'}` }, item.draft ? 'Draft' : 'Published'))))))
  );
  status(`Signed in as ${state.user?.login || 'unknown'}`);

  // The slow half: the build and, when GitHub is configured, what it has not seen.
  try {
    const s = await api('/status');
    health.replaceChildren(
      el('p', {},
        `${s.content.published} published, ${s.content.drafts} drafts — `,
        `${s.content.byType.news} posts, ${s.content.byType.projects} projects, `,
        `${s.content.byType.solutions} solutions, ${s.content.byType.page} pages.`),
      el('p', {},
        s.build.ok
          ? el('span', { class: 'chip published' }, `Site builds — ${s.build.files} files`)
          : el('span', { class: 'chip unsynced' }, `The site does not build: ${s.build.errors[0]}`)),
      el('p', {},
        s.github.configured
          ? (s.unsynced.length
            ? el('span', { class: 'chip unsynced' }, `${s.unsynced.length} item(s) are not on GitHub`)
            : el('span', { class: 'chip published' }, `Everything is on GitHub (${s.github.repo})`))
          : el('span', { class: 'chip draft' }, s.github.note)),
      s.unsynced.length ? el('ul', {}, ...s.unsynced.slice(0, 10).map((f) => el('li', {}, f))) : null
    );
  } catch (err) {
    health.replaceChildren(el('p', { class: 'inline-error' }, `Could not read the site status: ${err.message}`));
  }
}

/* ---------- the editor ---------- */

/* Templates per type; a new item opens with the first. A picture or video left
   empty is dropped on save, so a template never blocks publishing. Solutions have
   the old panel's three; projects and news its "New Blog Post" (text, video, text). */
const CTA = ['cta', { title: "Let's Discover Your Business' Potential Together", button: { label: 'Contact Us', href: '/contact-us/', variant: 'primary' } }];
const POST = [['text'], ['video'], ['text']];
const TEMPLATES = {
  solutions: {
    Standard: [['heading'], ['text'], ['text'], CTA],
    Showcase: [['heading'], ['text'], ['image'], ['text'], ['gallery'], CTA],
    Demo: [['heading'], ['text'], ['video'], ['quote'], ['text'], CTA]
  },
  projects: {
    Standard: POST,
    'Case study': [['text'], ['heading', { level: 2, html: 'The challenge' }], ['text'],
      ['heading', { level: 2, html: 'What we built' }], ['text'], ['gallery'], ['video'],
      ['heading', { level: 2, html: 'The result' }], ['text']]
  },
  news: { Standard: POST, Long: [['text'], ['image'], ['text'], ['video'], ['text']] }
};
const toBlocks = (list) => list.map(([t, props]) => newBlock(t, defaultProps(t, structuredClone(props || {}))));
const starterBlocks = (type) => toBlocks(Object.values(TEMPLATES[type] || {})[0] || []);
const filled = (b) => !((b.type === 'gallery' && !b.props?.items?.length) || (b.type === 'video' && !b.props?.id && !b.props?.src) || (b.type === 'image' && !b.props?.src));
/* What a writer reads instead of the validator's "[cover]: is required". */
const NEEDS = {
  teaser: 'Teaser: write 40–200 characters in the Teaser box, or start the page with a longer paragraph',
  cover: 'Cover: upload a cover, or put a picture on the page'
};
const plain = (msg) => { const f = /\[(\w+)\]: is required/.exec(msg)?.[1]; return NEEDS[f] || msg; };
const textOf = (html) => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.replace(/\s+/g, ' ').trim();

async function showEditor(type, slug) {
  setCurrent(type);
  const isNew = !slug;
  let loaded = { item: { type, slug: '', date: new Date().toISOString().slice(0, 10), draft: true }, body: '{"blocks":[]}', rev: null };
  if (!isNew) {
    try {
      loaded = await api(`/items/${type}/${slug}`);
    } catch (err) {
      work().replaceChildren(el('p', { class: 'inline-error' }, err.message));
      return;
    }
  }

  const doc = {
    type,
    slug: loaded.item.slug || '',
    data: { ...loaded.item },
    // A new item opens with its type's ready-made blocks, as the old editor did.
    // A page is one piece of HTML, edited as code.
    blocks: type === 'page' ? [{ id: 'html', type: 'html', props: { html: isNew ? '' : loaded.html || '' } }]
      : isNew ? starterBlocks(type) : JSON.parse(loaded.body || '{"blocks":[]}').blocks || [],
    rev: loaded.rev,
    originalSlug: isNew ? null : loaded.item.slug,
    dirty: false
  };
  delete doc.data.type;

  // Autosave survives a refresh and a crashed tab (12.7).
  const key = draftKey(type, doc.slug || 'new');
  const stash = localStorage.getItem(key);
  if (stash) {
    const keep = await dialog({
      title: 'There is an unsaved draft of this item',
      body: el('p', {}, 'The last session left changes that were never published. Keep them, or start from the published version?'),
      actions: [{ label: 'Discard them', value: false }, { label: 'Keep my changes', value: true, kind: 'primary' }]
    });
    if (keep) {
      const saved = JSON.parse(stash);
      doc.data = saved.data;
      doc.blocks = saved.blocks;
      doc.dirty = true;
    } else {
      localStorage.removeItem(key);
    }
  }

  const touch = () => {
    doc.dirty = true;
    if (typeof drawSeo === 'function') drawSeo();
    status('Unsaved changes');
    clearTimeout(touch._t);
    touch._t = setTimeout(() => {
      // Only while there is something unsaved. Without this guard a timer that
      // was already in flight when Save finished wrote the stash back, and the
      // next visit asked whether to keep a draft that had just been published.
      if (!doc.dirty) return;
      localStorage.setItem(draftKey(type, doc.slug || 'new'), JSON.stringify({ data: doc.data, blocks: doc.blocks }));
    }, 800);
  };

  const blocksHost = el('div', { class: 'blocks' });
  const ctx = { touch, redraw: () => drawBlocks() };
  // A page is saved as its HTML, so the file on GitHub is that HTML.
  /** The page as the site renders it, from what is in the editor now; null if it fails. */
  async function renderPreview() {
    const res = await fetch('/api/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type, slug: doc.slug || 'preview', data: doc.data, body: bodyText() })
    });
    return res.ok ? res.text() : null;
  }
  const bodyText = () => (type === 'page' ? doc.blocks[0].props.html : JSON.stringify({ blocks: doc.blocks.filter(filled) }));

  function drawBlocks() {
    if (type === 'page') {
      // The code, and under it the page as the site shows it, following what is typed.
      const code = doc.blocks[0].props;
      const frame = el('iframe', { class: 'preview-frame', title: 'This page as the site shows it' });
      const refresh = async () => { const html = await renderPreview(); if (html !== null) frame.srcdoc = html; };
      const edited = (area) => { code.html = area.value; touch(); clearTimeout(refresh._t); refresh._t = setTimeout(refresh, 600); };
      blocksHost.replaceChildren(el('textarea', { class: 'code-editor', spellcheck: 'false', 'aria-label': 'HTML of this page',
        oninput: (e) => edited(e.target),
        onkeydown: (e) => { if (e.key !== 'Tab') return; e.preventDefault(); e.target.setRangeText('  ', e.target.selectionStart, e.target.selectionEnd, 'end'); edited(e.target); } }, code.html),
        el('h2', {}, 'On the site'), frame);
      refresh();
      return;
    }
    blocksHost.replaceChildren(...doc.blocks.map((block, index) => {
      const row = el('div', { class: 'block', 'data-type': block.type, draggable: 'false' },
        el('div', { class: 'block-handle' },
          el('button', { type: 'button', title: 'Move up', 'aria-label': `Move ${block.type} up`, onclick: () => move(index, -1) }, '↑'),
          el('button', { type: 'button', title: 'Move down', 'aria-label': `Move ${block.type} down`, onclick: () => move(index, 1) }, '↓'),
          el('button', { type: 'button', title: 'Block menu', 'aria-label': `${block.type} menu`, onclick: (e) => blockMenu(e.currentTarget, index) }, '⋮')),
        renderBlockEditor(block, ctx));
      return row;
    }));
    if (!doc.blocks.length) {
      blocksHost.append(el('p', {}, el('button', { type: 'button', class: 'btn quiet', onclick: (e) => insertAt(doc.blocks.length, e.currentTarget) }, 'Add the first block')));
    } else {
      blocksHost.append(el('p', {}, el('button', { type: 'button', class: 'btn quiet', onclick: (e) => insertAt(doc.blocks.length, e.currentTarget) }, 'Add a block')));
    }
  }

  function templatePicker() {
    const pick = el('select', { 'aria-label': 'Template' },
      ...Object.keys(TEMPLATES[type]).map((name) => el('option', { value: name }, name)));
    return el('div', { class: 'field template-picker' }, el('label', {}, 'Template'), pick,
      el('button', { type: 'button', class: 'btn quiet', onclick: async () => {
        if (doc.blocks.some(filled) && !(await confirmDialog(`Use the ${pick.value} template?`, 'The blocks on this page are replaced.', 'Replace'))) return;
        doc.blocks = toBlocks(TEMPLATES[type][pick.value]);
        touch(); drawBlocks();
      } }, 'Apply template'));
  }

  function move(index, by) {
    const next = index + by;
    if (next < 0 || next >= doc.blocks.length) return;
    const [block] = doc.blocks.splice(index, 1);
    doc.blocks.splice(next, 0, block);
    touch();
    drawBlocks();
  }

  function insertAt(index, anchor) {
    openSlashMenu(anchor, (choice) => {
      const block = newBlock(choice.type, defaultProps(choice.type, choice.props || {}));
      doc.blocks.splice(index, 0, block);
      touch();
      drawBlocks();
    });
  }

  async function blockMenu(anchor, index) {
    const action = await dialog({
      title: `Block ${index + 1}: ${doc.blocks[index].type}`,
      body: el('p', {}, 'What should happen to this block?'),
      actions: [
        { label: 'Cancel', value: null },
        { label: 'Duplicate', value: 'duplicate' },
        { label: 'Insert below', value: 'insert' },
        { label: 'Delete', value: 'delete', kind: 'danger' }
      ]
    });
    if (action === 'duplicate') doc.blocks.splice(index + 1, 0, JSON.parse(JSON.stringify({ ...doc.blocks[index], id: newBlock('x').id })));
    if (action === 'delete') doc.blocks.splice(index, 1);
    if (action === 'insert') { insertAt(index + 1, anchor); return; }
    if (action) { touch(); drawBlocks(); }
    void anchor;
  }

  // Markdown shortcuts while typing (12.3).
  blocksHost.addEventListener('keydown', (event) => {
    const editable = event.target.closest('[contenteditable]');
    if (!editable) return;
    if (event.key === '/' && editable.textContent.trim() === '') {
      event.preventDefault();
      const index = [...blocksHost.querySelectorAll('.block')].indexOf(editable.closest('.block'));
      insertAt(index + 1, editable);
      return;
    }
    if (event.key === ' ') {
      const text = editable.textContent;
      const shortcut = { '##': ['heading', { level: 2 }], '###': ['heading', { level: 3 }], '####': ['heading', { level: 4 }], '-': ['list', { style: 'bullet' }], '1.': ['list', { style: 'number' }], '>': ['quote', {}] }[text.trim()];
      if (!shortcut) return;
      event.preventDefault();
      const row = editable.closest('.block');
      const index = [...blocksHost.querySelectorAll('.block')].indexOf(row);
      doc.blocks[index] = newBlock(shortcut[0], defaultProps(shortcut[0], shortcut[1]));
      touch();
      drawBlocks();
      blocksHost.querySelectorAll('.block')[index]?.querySelector('[contenteditable]')?.focus();
    }
    if (event.key === 'Enter' && !event.shiftKey && event.target.classList.contains('b-text')) {
      event.preventDefault();
      const row = event.target.closest('.block');
      const index = [...blocksHost.querySelectorAll('.block')].indexOf(row);
      doc.blocks.splice(index + 1, 0, newBlock('text', { html: '' }));
      touch();
      drawBlocks();
      blocksHost.querySelectorAll('.block')[index + 1]?.querySelector('[contenteditable]')?.focus();
    }
  });

  /* right rail */
  const field = (label, input, help) => el('div', { class: 'field' }, el('label', {}, label), input, help ? el('p', { class: 'help' }, help) : null);
  const slugInput = el('input', { type: 'text', value: doc.slug, oninput: (e) => { doc.slug = e.target.value.trim(); touch(); } });
  const teaser = el('textarea', { oninput: (e) => { doc.data.teaser = e.target.value; touch(); teaserCount.textContent = `${e.target.value.length} characters, 40–200`; } }, doc.data.teaser || '');
  const teaserCount = el('p', { class: 'help' }, `${(doc.data.teaser || '').length} characters, 40–200`);
  const coverPreview = el('p', { class: 'help', id: 'cover-path' }, doc.data.cover || 'No cover yet');

  // What Google and a share card will really show (12.4). The same two rules the
  // build applies: 60 characters for the title, 160 for the description.
  const seoTitle = el('p', { class: 'seo-title' });
  const seoUrl = el('p', { class: 'seo-url' });
  const seoDesc = el('p', { class: 'seo-desc' });
  const seoCard = el('div', { class: 'seo-card' });
  const cut = (text, max) => {
    const clean = String(text || '').trim();
    if (clean.length <= max) return clean;
    const at = clean.slice(0, max - 1).lastIndexOf(' ');
    return `${clean.slice(0, at > max * 0.6 ? at : max - 1)}…`;
  };
  const drawSeo = () => {
    const site = 'XR Masters';
    const full = `${doc.data.title || 'Untitled'} · ${site}`;
    seoTitle.textContent = full.length <= 60 ? full : cut(doc.data.title || 'Untitled', 60);
    seoUrl.textContent = `xr-masters.com${type === 'page' ? '' : `/${type}`}/${doc.slug || '…'}/`;
    seoDesc.textContent = cut(doc.data.description || doc.data.teaser, 160) || 'No teaser yet, so Google will pick its own words.';
    seoCard.replaceChildren(
      doc.data.cover ? el('img', { src: doc.data.cover, alt: '' }) : el('p', { class: 'help' }, 'No cover, so a shared link shows no picture'),
      el('p', { class: 'seo-card-title' }, doc.data.title || 'Untitled'),
      el('p', { class: 'help' }, 'xr-masters.com')
    );
  };

  const rail = el('aside', { class: 'rail' },
    el('h2', {}, 'Document'),
    TEMPLATES[type] ? templatePicker() : null,
    field('Slug', slugInput, doc.originalSlug ? 'Changing this after publishing creates a redirect from the old address.' : 'Lowercase words joined by hyphens.'),
    field('Date', el('input', { type: 'date', value: doc.data.date || '', oninput: (e) => { doc.data.date = e.target.value; touch(); } })),
    field('Teaser', teaser), teaserCount,
    el('div', { class: 'field' },
      el('label', {}, 'Cover'),
      coverPreview,
      el('button', { type: 'button', class: 'btn quiet', onclick: () => import('/admin/panel.js').then(({ pickImage }) => pickImage((media) => {
        doc.data.cover = media.path;
        coverPreview.textContent = media.path;
        touch();
      })) }, 'Upload cover'),
      el('input', { type: 'text', value: doc.data.coverAlt || '', placeholder: 'Cover alt text', oninput: (e) => { doc.data.coverAlt = e.target.value; touch(); } }),
      el('p', { class: 'help' }, 'Leave the alt text empty only when the cover is decoration.')),
    field('Tags', el('input', { type: 'text', value: (doc.data.tags || []).join(', '), placeholder: 'ar-wayfinding, heritage', oninput: (e) => { doc.data.tags = e.target.value.split(',').map((t) => t.trim()).filter(Boolean); touch(); } })),
    type === 'news' ? field('Section', el('select', { onchange: (e) => { doc.data.sections = e.target.value ? [e.target.value] : []; touch(); } },
      ...[['', 'Post only (News)'], ['featured', 'Featured'], ['most-recent', 'Most recent 9'], ['media', 'Media'], ['customer-success', 'Customer success']]
        .map(([v, label]) => el('option', { value: v, selected: (doc.data.sections?.[0] || '') === v }, label))),
      'Every news post is in News and in Most recent 9 anyway.') : null,
    type === 'projects' ? field('Client', el('input', { type: 'text', value: doc.data.client || '', oninput: (e) => { doc.data.client = e.target.value; touch(); } })) : null,
    type === 'solutions' ? field('Summary', el('input', { type: 'text', value: doc.data.summary || '', oninput: (e) => { doc.data.summary = e.target.value; touch(); } })) : null,
    el('div', { class: 'field' },
      el('label', { for: 'draft-toggle' }, 'Status'),
      el('select', { id: 'draft-toggle', onchange: (e) => { doc.data.draft = e.target.value === 'draft'; touch(); } },
        el('option', { value: 'draft', selected: !!doc.data.draft }, 'Draft'),
        el('option', { value: 'published', selected: !doc.data.draft }, 'Published'))),
    el('section', { class: 'seo' },
      el('h2', {}, 'How it will look'),
      el('div', { class: 'seo-google' }, seoUrl, seoTitle, seoDesc),
      seoCard),
    el('div', { class: 'dialog-actions' },
      el('button', { type: 'button', class: 'btn quiet', onclick: showPreview }, 'Preview'),
      el('button', { type: 'button', class: !doc.data.draft ? 'btn primary' : 'btn', onclick: save }, !doc.data.draft ? 'Save' : 'Save draft'),
      !doc.data.draft ? null : el('button', { type: 'button', class: 'btn primary', onclick: publish }, 'Publish'))
  );

  // Publishing is saving with the draft flag off; when the page is not ready yet
  // it stays a draft and the list says what is missing.
  async function publish() {
    doc.data.draft = false;
    if (await save()) return showEditor(type, doc.slug);
    doc.data.draft = true;
    $('#draft-toggle').value = 'draft';
  }

  const errorHost = el('div');
  const title = el('input', {
    class: 'doc-title', type: 'text', value: doc.data.title || '', placeholder: 'Title',
    oninput: (e) => {
      doc.data.title = e.target.value;
      if (!doc.originalSlug && !slugInput.dataset.touched) {
        doc.slug = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 96);
        slugInput.value = doc.slug;
      }
      touch();
    }
  });
  slugInput.addEventListener('input', () => { slugInput.dataset.touched = 'true'; });

  async function showPreview() {
    const html = await renderPreview();
    if (html === null) { toast('The preview could not be rendered', 'bad'); return; }
    const frame = el('iframe', { class: 'preview-frame', title: 'Preview', srcdoc: html });
    const widths = el('div', { class: 'preview-widths' },
      ...[['Phone', '390px'], ['Tablet', '820px'], ['Desktop', '100%']].map(([label, width]) =>
        el('button', { type: 'button', class: 'btn quiet', onclick: () => { frame.style.width = width; } }, label)));
    await dialog({ title: 'Preview', body: el('div', {}, widths, frame), actions: [{ label: 'Close', value: null }] });
  }

  async function save() {
    errorHost.replaceChildren();
    // An empty page wipes everything that was on it: ask first.
    if (type === 'page' && !bodyText().trim() && !(await confirmDialog('Save an empty page?', 'Everything on this page will be gone.', 'Save empty'))) return false;
    // Stop the autosave that may be a few hundred milliseconds from firing.
    clearTimeout(touch._t);
    status('Saving…');
    try {
      // A teaser or cover left empty is taken from the page itself, so a post
      // with text and a picture can be published without filling them twice.
      if (!doc.data.teaser?.trim()) {
        const words = textOf(doc.blocks.find((b) => b.type === 'text' && textOf(b.props.html).length >= 40)?.props.html);
        if (words) doc.data.teaser = teaser.value = words.length <= 200 ? words : `${words.slice(0, 197).replace(/\s+\S*$/, '')}…`;
      }
      if (!doc.data.cover) {
        const pic = doc.blocks.find((b) => b.type === 'image' && b.props.src)?.props
          || doc.blocks.find((b) => b.type === 'gallery' && b.props.items?.[0]?.src)?.props.items[0];
        if (pic?.src.startsWith('/')) {
          doc.data.cover = coverPreview.textContent = pic.src;
          doc.data.coverAlt ??= pic.alt;
        }
      }
      // An alt field left untouched is empty, not missing: the help text says so.
      if (doc.data.cover) doc.data.coverAlt ??= '';
      const result = await api('/items', {
        method: 'POST',
        body: {
          type,
          slug: doc.slug,
          data: { ...doc.data, title: doc.data.title || '' },
          body: bodyText(),
          originalType: doc.originalSlug ? type : undefined,
          originalSlug: doc.originalSlug || undefined,
          baseRev: doc.rev || undefined
        }
      });
      doc.rev = result.rev;
      doc.originalSlug = doc.slug;
      doc.dirty = false;
      clearTimeout(touch._t);
      localStorage.removeItem(draftKey(type, doc.slug));
      localStorage.removeItem(draftKey(type, 'new'));
      status(result.synced ? 'Saved and synced to GitHub' : 'Saved here only');
      toast(result.synced ? 'Saved and synced' : `Saved, but not on GitHub: ${result.syncReason}`, result.synced ? 'good' : 'bad');
      const missing = (result.warnings || []).map((w) => /\[(\w+)\]: is required/.exec(w)?.[1]).filter(Boolean);
      if (missing.length) toast(`Saved as a draft. To publish, it still needs: ${missing.join(', ')}`, 'bad');
      for (const warning of (result.warnings || []).filter((w) => !/\]: is required/.test(w))) toast(warning);
      if (result.built === false) toast(`Saved, but the site did not rebuild: ${result.buildErrors[0]}`, 'bad');
      location.hash = `#/${type}/edit/${doc.slug}`;
      return true;
    } catch (err) {
      if (err.status === 409) { resolveConflict(err.payload); return false; }
      status('Not saved');
      const list = (err.payload?.errors || [err.message]).map(plain);
      errorHost.replaceChildren(el('div', { class: 'inline-error', role: 'alert' },
        el('strong', {}, 'This could not be saved'),
        el('ul', {}, ...list.map((e) => el('li', {}, e)))));
      errorHost.scrollIntoView({ block: 'nearest' });
      return false;
    }
  }

  /** 409: keep the author's text, show them both, let them decide (L12). */
  async function resolveConflict(payload) {
    const mine = JSON.stringify({ data: doc.data, blocks: doc.blocks }, null, 1);
    const theirs = JSON.stringify(payload.current?.data || {}, null, 1);
    const choice = await dialog({
      title: 'Someone else saved this while you were editing',
      body: el('div', {},
        el('p', {}, 'Your text is safe and still in the editor. Compare, then choose.'),
        el('div', { class: 'compare' },
          el('div', {}, el('h3', {}, 'Yours'), el('pre', {}, mine)),
          el('div', {}, el('h3', {}, 'On the server'), el('pre', {}, theirs)))),
      actions: [
        { label: 'Keep editing', value: null },
        { label: 'Overwrite with mine', value: 'mine', kind: 'danger' }
      ]
    });
    if (choice === 'mine') {
      doc.rev = payload.rev;
      await save();
    } else {
      status('Not saved — your text is still here');
    }
  }

  work().replaceChildren(
    el('div', { class: 'panel-head' },
      el('a', { class: 'btn quiet', href: `#/${type}` }, '← ' + TYPE_LABEL[type]),
      el('div', { class: 'grow' }),
      el('span', { class: `chip ${!doc.data.draft ? 'published' : 'draft'}` }, !doc.data.draft ? 'Published' : 'Draft')),
    errorHost,
    el('div', { class: 'editor' },
      el('div', { class: 'doc' }, title, blocksHost),
      rail)
  );
  drawBlocks();
  drawSeo();
  title.focus();
  status(isNew ? 'New item' : `Editing ${doc.slug}`);

  window.onbeforeunload = () => (doc.dirty ? 'You have unsaved changes.' : undefined);
}

/* ---------- routing ---------- */

async function route() {
  const hash = location.hash.replace(/^#\/?/, '') || 'dashboard';
  const [first, second, third] = hash.split('/');
  window.onbeforeunload = null;
  try {
    if (first === 'dashboard') return await showDashboard();
    if (first === 'media') return await showMedia();
    if (first === 'clients') return await showClients();
    if (first === 'settings') return await showSettings();
    if (['news', 'projects', 'solutions', 'page'].includes(first)) {
      if (second === 'new') return await showEditor(first, null);
      if (second === 'edit' && third) return await showEditor(first, third);
      return await showList(first);
    }
    location.hash = '#/dashboard';
  } catch (err) {
    work().replaceChildren(el('div', { class: 'inline-error' }, err.message));
  }
}

export function mountRoutes() {
  window.addEventListener('hashchange', route);
  $('#shortcuts-open').addEventListener('click', showShortcuts);
  document.addEventListener('keydown', (event) => {
    if (event.key === '?' && !event.target.closest('input, textarea, [contenteditable]')) {
      event.preventDefault();
      showShortcuts();
    }
  });
  api('/me').then(({ user }) => {
    state.user = user;
    status(`Signed in as ${user.login}`);
  }).catch(() => { location.href = '/admin'; });
  route();
}

function showShortcuts() {
  return dialog({
    title: 'Keyboard',
    body: el('ul', {},
      el('li', {}, '/ — open the block menu in an empty block'),
      el('li', {}, '## , ### , - , 1. , > followed by a space — turn the block into that'),
      el('li', {}, 'Enter — a new paragraph, Shift+Enter — a line break'),
      el('li', {}, 'Escape — close a dialog or the block menu'),
      el('li', {}, '? — this list')),
    actions: [{ label: 'Close', value: null }]
  });
}

