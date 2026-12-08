// Nav'daki "Solutions" ogesine CSS-ONLY acilir menu (dropdown) ekler.
//
// JavaScript YOK: bu sayfalarda WP Rocket'in "delay JS" katmani ve EAEL'in
// handler'lari tiklama/dinleyici baglamayi sabote ediyor (Load More'da
// yasandi). Dropdown saf CSS :hover ile acilir -> hicbir eklenti bozamaz.
//
// Eski /our-solutions-2-2/ sayfasi EMEKLIYE ayrildi: nav'daki Solutions artik
// oraya GITMEZ (link kaldirildi, sadece menuyu acar); sayfa silinmedi, tam
// adresi yazan yine girebilir.

import { escapeHtml } from "./sanitize.js";

const SPOT = "<!--xrm-sol-->";          // menunun duracagi yer (kalici isaret)
const CSS_MARK = "<!--xrm-nav-->";
const CSS_END = "<!--/xrm-nav-->";
const MENU_RE = /<ul class="xrm-sol-menu">[\s\S]*?<\/ul>/g;

// Ana sayfadaki "OUR SOLUTIONS AT A GLANCE" bolumundeki 7 solution.
// Kendi sayfalari YOK: ikisi MyGeoVerse'e, kalani emekli genel bakis sayfasina
// gider. Panelden gercek solution sayfasi yayinlandikca liste oradan buyur.
export const LEGACY_SOLUTIONS = [
  { title: "AI Powered Avatars", url: "/our-solutions-2-2/" },
  { title: "MyGeoVerse", url: "https://www.mygeoverse.com/" },
  { title: "AR Way Finding", url: "/our-solutions-2-2/" },
  { title: "Custom XR Projects", url: "/our-solutions-2-2/" },
  { title: "Events", url: "/our-solutions-2-2/" },
  { title: "Testbed & Academy Partnerships",
    url: "https://www.mygeoverse.com/platform/mygeoverse-testbed-program/" },
  { title: "AR Live Presentations", url: "/our-solutions-2-2/" },
];

// Menude ayni anda kac oge gorunur; fazlasi KAYDIRILIR (menu buyumez).
export const VISIBLE_ITEMS = 8;

// Yalniz http(s) ve site-ici yol; javascript:/data: gibi semalar elenir (F4).
function safeUrl(url) {
  const s = String(url ?? "").trim();
  if (!s || s.startsWith("//")) return null;
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  if (m) return /^https?$/i.test(m[1]) ? s : null;
  return s.startsWith("/") ? s : null;
}

function menuHtml(items) {
  const li = items.map((s) => {
    const url = safeUrl(s.url);
    if (!url) return "";
    const ext = /^https?:/i.test(url) ? ' target="_blank" rel="noopener"' : "";
    return `<li><a href="${escapeHtml(url)}"${ext}>${escapeHtml(s.title)}</a></li>`;
  }).join("");
  return `<ul class="xrm-sol-menu">${li}</ul>`;
}

function css() {
  return `${CSS_MARK}<style>`
    + `.e-n-menu-item:has(.xrm-sol-menu){position:relative}`
    + `.xrm-sol-menu{display:none;position:absolute;top:100%;left:0;z-index:9999;`
    + `min-width:250px;max-height:${VISIBLE_ITEMS * 44}px;overflow-y:auto;`
    + `margin:0;padding:6px 0;list-style:none;background:#fff;`
    + `border:1px solid #e3e8ec;border-radius:6px;box-shadow:0 10px 28px rgba(0,0,0,.14)}`
    // Baslik VEYA menunun kendisi uzerindeyken acik kalir (fare menuye inebilir).
    + `.e-n-menu-item:hover .xrm-sol-menu,.xrm-sol-menu:hover{display:block}`
    + `.xrm-sol-menu li{margin:0;padding:0;list-style:none}`
    + `.xrm-sol-menu a{display:block;padding:10px 18px;font-size:15px;line-height:1.3;`
    + `color:#004165;text-decoration:none;white-space:nowrap}`
    + `.xrm-sol-menu a:hover{background:#f0f6fa;color:#0068A3}`
    // 8'den fazla oge olunca kaydirma cubugu: menu uzamaz.
    + `.xrm-sol-menu::-webkit-scrollbar{width:8px}`
    + `.xrm-sol-menu::-webkit-scrollbar-thumb{background:#c7d3db;border-radius:4px}`
    + `</style>${CSS_END}`;
}

function strip(html) {
  html = html.replace(MENU_RE, "");
  const a = html.indexOf(CSS_MARK);
  if (a === -1) return html;
  const b = html.indexOf(CSS_END, a);
  return b === -1 ? html : html.slice(0, a) + html.slice(b + CSS_END.length);
}

// Nav'daki Solutions bagini bulur: href'i kaldirir (artik emekli sayfaya
// gitmez) ve basligin hemen ardina menuyu koyar.
const SOL_HREF = /\s*href="(?:https:\/\/www\.xr-masters\.com)?\/our-solutions-2-2\/"/;

export function injectSolutionsDropdown(html, items = LEGACY_SOLUTIONS) {
  html = strip(html);
  if (!items.length) return html;

  // Menunun yeri ISARETLE tutulur. Ilk gecis href'i dusurup isareti birakir;
  // sonraki build'lerde href artik yok, isaret sayesinde menu yine ayni yere
  // konur (isaret olmasaydi ikinci build'de dropdown kaybolurdu).
  let at = html.indexOf(SPOT);
  if (at !== -1) {
    at += SPOT.length;
  } else {
    const m = SOL_HREF.exec(html);
    if (!m) return html;                     // bu sayfada Solutions nav'i yok
    // href'i dusur: tiklayinca emekli sayfaya gitmez, sadece menu acilir.
    html = html.slice(0, m.index) + html.slice(m.index + m[0].length);
    // Basligi saran </div>'den SONRA (</a> sonrasi ilk </div>) isareti koy.
    const close = html.indexOf("</div>", m.index);
    if (close === -1) return html;
    at = close + "</div>".length;
    html = html.slice(0, at) + SPOT + html.slice(at);
    at += SPOT.length;
  }
  html = html.slice(0, at) + menuHtml(items) + html.slice(at);
  return html.includes("</head>")
    ? html.replace("</head>", css() + "</head>")
    : css() + html;
}
