// Receiving a form POST (11.2). Server-side validation repeats every rule the
// markup states; errors come back on the same page, above the form, as links to
// the fields. No personal data is ever written into the repository (R8).
import { assets } from '../build/index.js';
import { collect } from '../build/collect.js';
import { renderForm, validateSubmission, thanksUrl } from '../build/render-form.js';

const attempts = new Map();

function rateLimited(key, { max = 8, windowMs = 10 * 60_000 } = {}) {
  const now = Date.now();
  const hits = (attempts.get(key) || []).filter((t) => now - t < windowMs);
  hits.push(now);
  attempts.set(key, hits);
  return hits.length > max;
}

export function parseFormBody(text) {
  const out = {};
  for (const [key, value] of new URLSearchParams(text)) out[key] = value;
  return out;
}

/** Where a submission goes. Never into the repository (R8). */
/** Where a submission goes. A key alone is enough: that is the Web3Forms address. */
export function formsEndpoint(env = process.env) {
  if (env.FORMS_ENDPOINT) return env.FORMS_ENDPOINT;
  return env.FORMS_ACCESS_KEY ? 'https://api.web3forms.com/submit' : '';
}

async function forward(form, values, env) {
  const endpoint = formsEndpoint(env);
  if (!endpoint) return { delivered: false, reason: 'no form service is configured' };
  // Web3Forms wants the key in the body, and reads subject, from_name and replyto
  // to build the email. Replying to the notification then answers the person who
  // wrote in, instead of answering ourselves.
  const key = env.FORMS_ACCESS_KEY
    ? {
      access_key: env.FORMS_ACCESS_KEY,
      subject: `${form.title} - ${values.name || 'someone'} via xr-masters.com`,
      from_name: 'XR Masters website',
      replyto: values.email || ''
    }
    : {};
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ form: form.name, ...key, ...values })
    });
    if (!res.ok) return { delivered: false, reason: `the form service answered ${res.status}` };
    return { delivered: true };
  } catch (err) {
    return { delivered: false, reason: err.message };
  }
}

/**
 * @returns {Promise<{status: number, headers: object, body: string}>}
 */
export async function handleFormPost(pathname, rawBody, { env = process.env, ip = 'unknown', baseUrl } = {}) {
  const ctx = collect();
  const form = (ctx.forms.forms || []).find((f) => `/${f.slug}/` === pathname);
  if (!form) return { status: 404, headers: {}, body: 'Unknown form' };

  if (rateLimited(`${ip}:${form.name}`)) {
    return { status: 429, headers: { 'retry-after': '600' }, body: 'Too many submissions. Try again later.' };
  }

  const body = parseFormBody(rawBody);
  const { errors, values, spam } = validateSubmission(form, body);

  // Spam is answered exactly like success, so a bot learns nothing.
  if (spam) {
    return { status: 303, headers: { location: thanksUrl(form) }, body: '' };
  }

  if (Object.keys(errors).length) {
    const page = renderForm(form, {
      ...ctx,
      baseUrl: baseUrl || env.PUBLIC_URL || 'http://localhost:4000',
      // This page is the answer to a POST this server just received, so this
      // server is the endpoint - whatever is configured. Anything else hands
      // somebody who just typed a message a page with no form on it.
      formsEndpoint: `/${form.slug}/`,
      shell: { ...assets(), newsletterAction: formsEndpoint(env) ? '/newsletter/' : '' }
    }, { values, errors });
    return {
      status: 422,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
      body: page.html
    };
  }

  const sent = await forward(form, values, env);
  if (!sent.delivered) {
    return {
      status: 502,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
      body: `We could not pass your message on (${sent.reason}). Nothing was lost — please email info@xr-masters.com.`
    };
  }
  return { status: 303, headers: { location: thanksUrl(form) }, body: '' };
}

function isFormPath(pathname, ctx) {
  return (ctx.forms?.forms || []).some((f) => `/${f.slug}/` === pathname);
}
