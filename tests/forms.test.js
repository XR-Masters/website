import { test } from "node:test";
import assert from "node:assert/strict";
import { injectFormAction, safeEndpoint, formsConfig } from "../tools/lib/forms.js";

const FORM = '<form class="elementor-form" method="post" name="New Form">'
  + '<input name="form_fields[email]"></form>';

test("form connects to the API endpoint, field names are preserved", () => {
  const out = injectFormAction(FORM, { endpoint: "https://api.example.com/x", name: "contact-us" });
  assert.match(out, /<form action="https:\/\/api\.example\.com\/x" method="post"/);
  assert.match(out, /class="elementor-form"/, "existing attributes must remain");
  assert.match(out, /name="form_fields\[email\]"/, "fields must not be touched");
  assert.match(out, /<input type="hidden" name="form" value="contact-us">/);
});

test("running twice produces no difference (idempotent)", () => {
  const once = injectFormAction(FORM, { endpoint: "https://api.example.com/x", name: "contact-us" });
  const twice = injectFormAction(once, { endpoint: "https://api.example.com/x", name: "contact-us" });
  assert.equal(twice, once);
});

test("page is NOT TOUCHED when endpoint is missing", () => {
  assert.equal(injectFormAction(FORM, { endpoint: "", name: "contact-us" }), FORM);
});

test("only https or site-relative paths are accepted (F4)", () => {
  assert.equal(safeEndpoint("https://api.example.com/x"), "https://api.example.com/x");
  assert.equal(safeEndpoint("/api/forms"), "/api/forms");
  assert.equal(safeEndpoint("javascript:alert(1)"), "");
  assert.equal(safeEndpoint("http://api.example.com/x"), "", "plain http is not accepted");
  assert.equal(safeEndpoint('https://x.com/" onload="evil'), "");
});

test("FORMS_ENDPOINT env var overrides the value in the file", () => {
  const cfg = formsConfig({ FORMS_ENDPOINT: "https://env.example.com/hook" });
  assert.equal(cfg.endpoint, "https://env.example.com/hook");
});

test("redirect field is injected into the form as a hidden input", () => {
  const out = injectFormAction(FORM,
    { endpoint: "/api/forms", name: "newsletter", redirect: "/contact-us/?sent=1" });
  assert.match(out, /name="_redirect" value="\/contact-us\/\?sent=1"/);
});
