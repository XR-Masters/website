// Part 11 and R2: plain HTML POST, no client-only validation, and a server that
// repeats every rule the markup states.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { build, DIST } from '../src/build/index.js';
import { repoPath } from '../src/build/collect.js';
import { formMarkup, validateSubmission, HONEYPOT, TIMESTAMP, thanksUrl, formUrl } from '../src/build/render-form.js';
import { handleFormPost, parseFormBody } from '../src/server/forms.js';

const FORMS = JSON.parse(readFileSync(repoPath('data/forms.json'), 'utf8'));
const forms = FORMS.forms;
const endpointEnv = { FORMS_ENDPOINT: '', PUBLIC_URL: 'http://localhost:4000' };

build({ baseUrl: 'https://www.xr-masters.com', today: '2026-12-12' });
const read = (rel) => readFileSync(path.join(DIST, rel), 'utf8');

test('all three forms of Part 11 exist, each with a thank-you page', () => {
  assert.deepEqual(forms.map((f) => f.slug), ['contact-us', 'newsletter', 'become-a-tester']);
  for (const form of forms) {
    assert.doesNotThrow(() => read(`${form.slug}/index.html`), `${form.slug} was not built`);
    assert.doesNotThrow(() => read(`${form.slug}/thanks/index.html`), `${form.slug}/thanks was not built`);
  }
});

test('a thank-you page is a real page and is noindex (11.3)', () => {
  for (const form of forms) {
    const html = read(`${form.slug}/thanks/index.html`);
    assert.match(html, /name="robots" content="noindex/);
    assert.match(html, /<header class="site-header">/, 'it wears the shell like any other page');
    assert.match(html, /<h1>/);
    assert.ok(!read('sitemap.xml').includes(`${form.slug}/thanks/`), 'thank-you pages stay out of the sitemap');
  }
});

test('the markup contract: method, action, honeypot, required, and no submit handler', () => {
  for (const form of forms) {
    const html = formMarkup(form, { endpoint: 'https://forms.example/submit', consent: FORMS.consent, now: 1000 });
    assert.match(html, /<form[^>]*method="post"/, `${form.name} must POST`);
    assert.match(html, /action="https:\/\/forms\.example\/submit"/);
    assert.match(html, new RegExp(`name="${HONEYPOT}"`), 'the honeypot must be there');
    assert.match(html, /tabindex="-1"/, 'the honeypot must be out of the tab order');
    assert.match(html, new RegExp(`name="${TIMESTAMP}"`));
    assert.match(html, new RegExp(`name="redirect" value="${thanksUrl(form)}"`));
    assert.doesNotMatch(html, /onsubmit|onclick|fetch\(/, 'a form must not carry script (R1/R2)');
    for (const field of form.fields.filter((f) => f.required)) {
      assert.match(html, new RegExp(`id="f-${field.name}"[^>]*required|required[^>]*id="f-${field.name}"`),
        `${form.name}.${field.name} must be required in the markup too`);
    }
  }
});

test('every control has a label tied to it, and help text is wired with aria-describedby', () => {
  for (const form of forms) {
    const html = formMarkup(form, { endpoint: 'https://forms.example/submit', consent: FORMS.consent });
    for (const field of form.fields) {
      assert.match(html, new RegExp(`<label for="f-${field.name}"`), `${field.name} has no label`);
      if (field.help) assert.match(html, new RegExp(`aria-describedby="f-${field.name}-help"`));
    }
    assert.match(html, /<label class="consent" for="f-consent">/);
  }
});

test('with no endpoint the form is replaced by an explanation, never left silently broken', () => {
  const html = formMarkup(forms[0], { endpoint: '', consent: FORMS.consent });
  assert.doesNotMatch(html, /<form/);
  assert.match(html, /not connected yet/);
  assert.match(html, /mailto:info@xr-masters\.com/);
});

test('errors come back as a summary that links to the fields', () => {
  const html = formMarkup(forms[0], {
    endpoint: '/contact-us/',
    consent: FORMS.consent,
    values: { name: 'Ege' },
    errors: { email: 'That email address does not look right.', consent: 'We need your agreement.' }
  });
  assert.match(html, /<div class="form-error" role="alert"/);
  assert.match(html, /<a href="#f-email">/);
  assert.match(html, /<a href="#f-consent">/);
  assert.match(html, /aria-invalid="true"/);
  assert.match(html, /value="Ege"/, 'what the visitor typed must survive the round trip');
});

test('the server refuses what the browser would have refused', () => {
  const contact = forms[0];
  const { errors } = validateSubmission(contact, { name: '', email: 'not-an-email', reason: 'Nonsense', message: 'hi' });
  assert.match(errors.name, /needed/);
  assert.match(errors.email, /does not look right/);
  assert.match(errors.reason, /Choose one/);
  assert.match(errors.message, /at least 10/);
  assert.match(errors.consent, /agreement/);
});

test('a complete, honest submission passes', () => {
  const contact = forms[0];
  const { errors, values, spam } = validateSubmission(contact, {
    name: 'Ege', email: 'ege@example.com', reason: 'Request a demo',
    message: 'We would like to see the AR wayfinding demo.', consent: 'yes'
  }, { now: 100000, minFillMs: 3000 });
  assert.deepEqual(errors, {});
  assert.equal(spam, null);
  assert.equal(values.email, 'ege@example.com');
  assert.equal(values.consent, true);
});

test('the honeypot and a too-fast fill are caught', () => {
  const contact = forms[0];
  const good = { name: 'Ege', email: 'e@example.com', reason: 'General', message: 'Ten characters at least.', consent: 'yes' };
  assert.equal(validateSubmission(contact, { ...good, [HONEYPOT]: 'http://spam' }).spam, 'honeypot');
  assert.equal(validateSubmission(contact, { ...good, [TIMESTAMP]: 99000 }, { now: 100000 }).spam, 'filled too fast');
  assert.equal(validateSubmission(contact, { ...good, [TIMESTAMP]: 90000 }, { now: 100000 }).spam, null);
});

test('a bad submission comes back as the same page with 422, not a dead end', async () => {
  const result = await handleFormPost('/contact-us/', 'name=&email=nope&consent=', { env: endpointEnv, ip: 'test-1' });
  assert.equal(result.status, 422);
  assert.match(result.body, /<h1>Contact us<\/h1>/);
  assert.match(result.body, /form-error/);
  assert.match(result.headers['content-type'], /text\/html/);
});

test('spam is answered exactly like success, so a bot learns nothing', async () => {
  const body = new URLSearchParams({
    name: 'Bot', email: 'bot@example.com', reason: 'General',
    message: 'Buy cheap things now please.', consent: 'yes', [HONEYPOT]: 'http://spam.example'
  }).toString();
  const result = await handleFormPost('/contact-us/', body, { env: endpointEnv, ip: 'test-2' });
  assert.equal(result.status, 303);
  assert.equal(result.headers.location, '/contact-us/thanks/');
});

test('a valid submission with no endpoint configured says so instead of pretending', async () => {
  const body = new URLSearchParams({
    name: 'Ege', email: 'ege@example.com', reason: 'General',
    message: 'A message that is comfortably long enough.', consent: 'yes'
  }).toString();
  const result = await handleFormPost('/contact-us/', body, { env: endpointEnv, ip: 'test-3' });
  assert.equal(result.status, 502);
  assert.match(result.body, /Nothing was lost/);
});

test('an unknown form address is a 404, and the body parser is not fooled', async () => {
  const result = await handleFormPost('/not-a-form/', 'a=1', { env: endpointEnv, ip: 'test-4' });
  assert.equal(result.status, 404);
  assert.deepEqual(parseFormBody('a=1&b=two+words&c=%C3%A9'), { a: '1', b: 'two words', c: 'é' });
});

test('repeated submissions from one address are rate limited', async () => {
  let last = null;
  for (let i = 0; i < 12; i += 1) {
    last = await handleFormPost('/newsletter/', 'name=&email=', { env: endpointEnv, ip: 'flooder' });
  }
  assert.equal(last.status, 429);
});

test('no form page carries a script, and the contact page is a page, not a popup', () => {
  for (const form of forms) {
    const html = read(`${form.slug}/index.html`);
    for (const tag of html.match(/<script\b[^>]*>/g) || []) {
      assert.ok(tag.includes('application/ld+json') || tag.includes('reveal.'), `${form.slug} has an unexpected script`);
    }
    assert.match(html, new RegExp(`<h1>${form.title}</h1>`));
  }
  assert.equal(formUrl(forms[0]), '/contact-us/');
});

test('the form pages are in the sitemap, their thank-you pages are not (13.3)', () => {
  const sitemap = read('sitemap.xml');
  for (const form of forms) {
    assert.ok(sitemap.includes(`/${form.slug}/<`), `/${form.slug}/ is missing from the sitemap`);
    assert.ok(!sitemap.includes(`/${form.slug}/thanks/`), `${form.slug}/thanks is in the sitemap`);
  }
  assert.ok(!sitemap.includes('404'), '404 is in the sitemap');
});
