// Wires up the <form> element on form pages to the configured API endpoint.
//
// The endpoint is read first from the FORMS_ENDPOINT environment variable; if
// absent, from "endpoint" in config/forms.json. Because the repo is public,
// keeping the real address in env is preferred (see config/forms.json comments).
//
// NO JS: plain HTML form POST. These pages have WP Rocket's "delay JS" layer;
// a JS-based form submission would silently fail.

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

// Only http(s) URLs or site-relative paths are accepted (F4: scheme allowlist).
export function safeEndpoint(url) {
  const s = String(url ?? "").trim();
  if (!s) return "";
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  return /^\/[^\s"'<>]*$/.test(s) ? s : "";
}

// Adds action/method and form identity to every <form ...> on the page.
// Idempotent: if the marker (MARK) is already present, the previous injection is removed first.
export function injectFormAction(html, { endpoint, name, redirect = "" }) {
  const action = safeEndpoint(endpoint);
  if (!action) return html;                     // not configured: leave untouched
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
