// The three forms and their thank-you pages (Part 11). Plain HTML POST, no fetch,
// no client-only validation, and nothing here needs JavaScript to work (R1, R2).
import { escapeHtml } from '../lib/sanitize.js';
import { plaintext } from '../lib/richtext.js';
import { page as renderPage } from '../../templates/shell.js';
import { link } from '../lib/blocks.js';
import { breadcrumb, breadcrumbLd } from '../../templates/components.js';

const SEP = String.fromCharCode(10);
export const HONEYPOT = 'company_website';
export const TIMESTAMP = 'opened_at';

export function formUrl(form) {
  return `/${form.slug}/`;
}

export function thanksUrl(form) {
  return `/${form.slug}/thanks/`;
}

function control(field, values = {}, errors = {}) {
  const id = `f-${field.name}`;
  const value = values[field.name] ?? '';
  const invalid = Boolean(errors[field.name]);
  const described = [field.help ? `${id}-help` : null, invalid ? `${id}-error` : null].filter(Boolean);
  const common = `id="${id}" name="${escapeHtml(field.name)}"` +
    (field.required ? ' required' : '') +
    (field.minlength ? ` minlength="${Number(field.minlength)}"` : '') +
    (invalid ? ' aria-invalid="true"' : '') +
    (described.length ? ` aria-describedby="${described.join(' ')}"` : '');

  let input;
  if (field.type === 'textarea') {
    input = `<textarea ${common} rows="6">${escapeHtml(value)}</textarea>`;
  } else if (field.type === 'select') {
    const options = ['<option value="">Choose one</option>', ...field.options.map((o) =>
      `<option value="${escapeHtml(o)}"${value === o ? ' selected' : ''}>${plaintext(o)}</option>`)].join('');
    input = `<select ${common}>${options}</select>`;
  } else {
    input = `<input ${common} type="${escapeHtml(field.type === 'email' ? 'email' : 'text')}" value="${escapeHtml(value)}" ` +
      `autocomplete="${field.name === 'email' ? 'email' : field.name === 'name' ? 'name' : 'off'}" />`;
  }

  return `<div class="field${invalid ? ' field-invalid' : ''}">
  <label for="${id}">${plaintext(field.label)}${field.required ? ' <span aria-hidden="true">*</span><span class="sr-only"> (required)</span>' : ''}</label>
  ${input}
  ${field.help ? `<p class="help" id="${id}-help">${plaintext(field.help)}</p>` : ''}
  ${invalid ? `<p class="field-error" id="${id}-error" role="alert">${plaintext(errors[field.name])}</p>` : ''}
</div>`;
}

/**
 * @param {object} form from data/forms.json
 * @param {{values?: object, errors?: object, endpoint?: string, consent: object, now?: number}} opts
 */
export function formMarkup(form, { values = {}, errors = {}, endpoint = '', consent, now = 0 }) {
  if (!endpoint) {
    // Never a silently broken form (11.2).
    return `<div class="callout callout-warning">
  <p><strong>This form is not connected yet.</strong> Until it is, write to
  <a href="mailto:info@xr-masters.com">info@xr-masters.com</a> and we will answer.</p>
</div>`;
  }
  const summary = Object.keys(errors).length ? `<div class="form-error" role="alert" tabindex="-1" id="form-errors">
  <p><strong>${Object.keys(errors).length} thing(s) need fixing before this can be sent:</strong></p>
  <ul>${Object.entries(errors).map(([name, message]) =>
    `<li><a href="#f-${escapeHtml(name)}">${plaintext(message)}</a></li>`).join('')}</ul>
</div>` : '';

  return `${summary}
<form class="form" method="post" action="${escapeHtml(endpoint)}" novalidate>
  <input type="hidden" name="form" value="${escapeHtml(form.name)}" />
  <input type="hidden" name="redirect" value="${escapeHtml(thanksUrl(form))}" />
  <input type="hidden" name="${TIMESTAMP}" value="${Number(now)}" />
  <div class="honeypot" aria-hidden="true">
    <label for="f-${HONEYPOT}">Leave this field empty</label>
    <input id="f-${HONEYPOT}" name="${HONEYPOT}" type="text" tabindex="-1" autocomplete="off" />
  </div>
  <div class="field-row">
    ${form.fields.slice(0, 2).map((f) => control(f, values, errors)).join(SEP)}
  </div>
  ${form.fields.slice(2).map((f) => control(f, values, errors)).join(SEP)}
  <div class="field${errors.consent ? ' field-invalid' : ''}">
    <label class="consent" for="f-consent">
      <input id="f-consent" name="consent" type="checkbox" value="yes" required${values.consent ? ' checked' : ''}${errors.consent ? ' aria-invalid="true" aria-describedby="f-consent-error"' : ''} />
      <span>${plaintext(consent.label)}</span>
    </label>
    <p class="help">${plaintext(consent.help)} <a href="/privacy-policy/">Privacy policy</a>.</p>
    ${errors.consent ? `<p class="field-error" id="f-consent-error" role="alert">${plaintext(errors.consent)}</p>` : ''}
  </div>
  <button class="btn btn-primary" type="submit">${plaintext(form.submit)}</button>
</form>`;
}

/** Beside the form: what happens after you press the button, and the ways to
 *  reach a person that do not depend on this form working at all. */
function aside(form, ctx) {
  const email = ctx.site?.contact?.email || 'info@xr-masters.com';
  const steps = form.next || [
    'Your message goes to the team, not into a queue.',
    'We answer from a real address, usually within two working days.',
    'If it needs a call, we suggest two times rather than asking you to pick.'
  ];
  const socials = (ctx.site?.socials || []).map((l) => `<li>${link(l.href, l.label)}</li>`).join('');
  return `<aside class="form-aside">
    <div class="form-aside-card">
      <h2>What happens next</h2>
      <ol class="form-steps">${steps.map((t) => `<li>${plaintext(t)}</li>`).join('')}</ol>
    </div>
    <div class="form-aside-card">
      <h2>Or reach us directly</h2>
      <p class="form-aside-mail"><a href="mailto:${escapeHtml(email)}">${plaintext(email)}</a></p>
      ${socials ? `<ul class="form-aside-links">${socials}</ul>` : ''}
    </div>
  </aside>`;
}

export function renderForm(form, ctx, { values = {}, errors = {} } = {}) {
  const url = formUrl(form);
  const trail = [{ label: 'Home', href: '/' }, { label: form.title, href: url }];
  const main = `<article class="article">
  <div class="wrap article-breadcrumb">${breadcrumb(trail)}</div>
  <div class="wrap article-head">
    <h1>${plaintext(form.title)}</h1>
    <p class="lede">${plaintext(form.lede)}</p>
  </div>
  <div class="wrap form-layout">
    <div class="form-main">
      ${formMarkup(form, {
        values, errors, consent: ctx.forms.consent, now: ctx.formOpenedAt || 0,
        endpoint: ctx.formsEndpoint || (ctx.formsConnected ? url : '')
      })}
    </div>
    ${aside(form, ctx)}
  </div>
</article>`;
  return {
    html: renderPage({
      ...ctx.shell,
      site: ctx.site,
      nav: ctx.nav,
      index: ctx.index,
      baseUrl: ctx.baseUrl,
      url,
      title: form.title,
      description: form.lede,
      bodyClass: `page-form form-${form.name}`,
      main,
      jsonLd: [breadcrumbLd(trail, ctx.baseUrl)]
    }),
    warnings: []
  };
}

/** A real page with the shell, and noindex (11.3). */
export function renderThanks(form, ctx) {
  const url = thanksUrl(form);
  const trail = [{ label: 'Home', href: '/' }, { label: form.title, href: formUrl(form) }, { label: 'Thank you', href: url }];
  const main = `<article class="article">
  <div class="wrap article-breadcrumb">${breadcrumb(trail)}</div>
  <div class="wrap article-head">
    <h1>${plaintext(form.thanks.title)}</h1>
    <p class="lede">${plaintext(form.thanks.text)}</p>
    <p>${plaintext(form.thanks.next)}</p>
    <p class="hero-actions">
      <a class="btn btn-secondary" href="/news/">Read the news</a>
      <a class="btn btn-ghost" href="/">Back to the homepage</a>
    </p>
  </div>
</article>`;
  return {
    html: renderPage({
      ...ctx.shell,
      site: ctx.site,
      nav: ctx.nav,
      index: ctx.index,
      baseUrl: ctx.baseUrl,
      url,
      title: form.thanks.title,
      description: form.thanks.text,
      noindex: true,
      bodyClass: `page-thanks thanks-${form.name}`,
      main,
      jsonLd: [breadcrumbLd(trail, ctx.baseUrl)]
    }),
    warnings: []
  };
}

/**
 * Server-side validation. Repeats every rule the markup states, because the markup
 * is a convenience and this is the gate (11.2).
 * @returns {{errors: object, values: object, spam: string|null}}
 */
export function validateSubmission(form, body, { consentRequired = true, now = Date.now(), minFillMs = 3000 } = {}) {
  const errors = {};
  const values = {};
  // "What is this about? is needed." reads badly; the question mark goes.
  const name = (field) => field.label.replace(/[?:]+\s*$/, '');
  for (const field of form.fields) {
    const raw = typeof body[field.name] === 'string' ? body[field.name].trim() : '';
    values[field.name] = raw;
    if (field.required && raw === '') {
      errors[field.name] = `${name(field)} is needed.`;
      continue;
    }
    if (raw === '') continue;
    if (field.minlength && raw.length < field.minlength) {
      errors[field.name] = `${name(field)} needs at least ${field.minlength} characters.`;
    }
    if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw)) {
      errors[field.name] = 'That email address does not look right.';
    }
    if (field.type === 'select' && !field.options.includes(raw)) {
      errors[field.name] = `Choose one of the options for ${name(field).toLowerCase()}.`;
    }
    if (raw.length > 5000) errors[field.name] = `${name(field)} is too long.`;
  }
  values.consent = body.consent === 'yes';
  if (consentRequired && !values.consent) {
    errors.consent = 'We need your agreement before we can answer you.';
  }

  // Two quiet spam checks that cost a visitor nothing.
  let spam = null;
  if (typeof body[HONEYPOT] === 'string' && body[HONEYPOT].trim() !== '') spam = 'honeypot';
  const opened = Number(body[TIMESTAMP] || 0);
  if (!spam && opened > 0 && now - opened < minFillMs) spam = 'filled too fast';

  return { errors, values, spam };
}
