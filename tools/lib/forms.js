// Form sayfalarindaki <form> etiketini yapilandirilan API'ye baglar.
//
// Adres oncelikle FORMS_ENDPOINT environment variable'indan okunur; yoksa
// config/forms.json'daki "endpoint". Depo acik oldugu icin gercek adresin
// env'de durmasi tercih edilir (bkz. config/forms.json aciklamasi).
//
// JS YOK: duz HTML form POST'u. Bu sayfalarda WP Rocket "delay JS" katmani
// var; JS ile gonderim yapan bir form sessizce olurdu.

import fs from "node:fs";
import path from "node:path";

const CONFIG = path.join("config", "forms.json");
const MARK = "<!--xrm-form-->";

export function formsConfig(env = process.env, file = CONFIG) {
  let cfg = {};
  if (fs.existsSync(file)) {
    try { cfg = JSON.parse(fs.readFileSync(file, "utf8")); } catch { cfg = {}; }
  }
  const endpoint = String(env.FORMS_ENDPOINT || cfg.endpoint || "").trim();
  return { endpoint, redirect: String(cfg.redirect || "").trim() };
}

// Yalniz http(s) adresi veya site-ici yol kabul edilir (F4: sema beyaz listesi).
export function safeEndpoint(url) {
  const s = String(url ?? "").trim();
  if (!s) return "";
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  return /^\/[^\s"'<>]*$/.test(s) ? s : "";
}

// Sayfadaki her <form ...>'a action/method ve hangi form oldugunu ekler.
// Idempotent: isaret (MARK) varsa once eski ekleme temizlenir.
export function injectFormAction(html, { endpoint, name, redirect = "" }) {
  const action = safeEndpoint(endpoint);
  if (!action) return html;                     // yapilandirilmamis: dokunma
  let out = html.replace(new RegExp(`${MARK}[\\s\\S]*?${MARK}`, "g"), "");
  out = out.replace(/<form\b([^>]*)>/gi, (tag, attrs) => {
    const kept = attrs
      .replace(/\s*action="[^"]*"/gi, "")
      .replace(/\s*method="[^"]*"/gi, "");
    const hidden = `${MARK}<input type="hidden" name="form" value="${name}">`
      + (redirect ? `<input type="hidden" name="_redirect" value="${redirect}">` : "")
      + MARK;
    return `<form action="${action}" method="post"${kept}>${hidden}`;
  });
  return out;
}
