import { test } from "node:test";
import assert from "node:assert/strict";
import { injectFormAction, safeEndpoint, formsConfig } from "../tools/lib/forms.js";

const FORM = '<form class="elementor-form" method="post" name="New Form">'
  + '<input name="form_fields[email]"></form>';

test("form API adresine baglanir, alan adlari korunur", () => {
  const out = injectFormAction(FORM, { endpoint: "https://api.example.com/x", name: "contact-us" });
  assert.match(out, /<form action="https:\/\/api\.example\.com\/x" method="post"/);
  assert.match(out, /class="elementor-form"/, "mevcut nitelikler kalmali");
  assert.match(out, /name="form_fields\[email\]"/, "alanlara dokunulmaz");
  assert.match(out, /<input type="hidden" name="form" value="contact-us">/);
});

test("ikinci calisma fark uretmez (idempotent)", () => {
  const once = injectFormAction(FORM, { endpoint: "https://api.example.com/x", name: "contact-us" });
  const twice = injectFormAction(once, { endpoint: "https://api.example.com/x", name: "contact-us" });
  assert.equal(twice, once);
});

test("adres yoksa sayfaya DOKUNULMAZ", () => {
  assert.equal(injectFormAction(FORM, { endpoint: "", name: "contact-us" }), FORM);
});

test("sadece https veya site-ici yol kabul edilir (F4)", () => {
  assert.equal(safeEndpoint("https://api.example.com/x"), "https://api.example.com/x");
  assert.equal(safeEndpoint("/api/forms"), "/api/forms");
  assert.equal(safeEndpoint("javascript:alert(1)"), "");
  assert.equal(safeEndpoint("http://api.example.com/x"), "", "duz http kabul edilmez");
  assert.equal(safeEndpoint('https://x.com/" onload="evil'), "");
});

test("FORMS_ENDPOINT, dosyadaki degerin onune gecer", () => {
  const cfg = formsConfig({ FORMS_ENDPOINT: "https://env.example.com/hook" });
  assert.equal(cfg.endpoint, "https://env.example.com/hook");
});

test("yonlendirme alani forma gizli input olarak girer", () => {
  const out = injectFormAction(FORM,
    { endpoint: "/api/forms", name: "newsletter", redirect: "/contact-us/?sent=1" });
  assert.match(out, /name="_redirect" value="\/contact-us\/\?sent=1"/);
});
