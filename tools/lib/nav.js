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

// Menu artik ICERIK INDEKSINDEN beslenir: panelden bir solution yayinlandiginda
// kendiliginden listeye girer (ayri bir yer guncellemeye gerek yok).
// solutionItems, posts-index.json'daki solutions kayitlarini menu ogesine cevirir.
export function solutionItems(entries) {
  return (Array.isArray(entries) ? entries : [])
    .filter((e) => e && e.category === "solutions")
    .map((e) => ({ title: e.title || e.slug, url: e.url || `/solution/${e.slug}/` }));
}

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
    // MOBIL: dokunmatikte :hover yok -> hamburger menude liste ACIK durur
    // (girintili alt liste). Yoksa telefonda solution'lara hic ulasilamiyordu.
    + `@media(max-width:1024px){`
    // Mobil panelde <li> YATAY flex: liste basligin yanina/altina kayiyordu.
    // Blok yapinca baslik ve liste alt alta diziliyor.
    + `.e-n-menu-heading>.e-n-menu-item:has(.xrm-sol-menu){display:block!important;width:100%}`
    // Elementor'un mobil paneli SEFFAF: sayfa icerigi listenin arasindan
    // goruluyordu -> listeye kendi opak zeminini veriyoruz.
    + `.xrm-sol-menu{display:block;position:relative;top:auto;left:auto;z-index:2;max-height:none;`
    + `overflow:visible;min-width:0;margin:2px 10px 10px;padding:6px 0 6px 12px;`
    + `background:#fff;border:0;border-left:3px solid #6EC1E4;border-radius:0;`
    + `box-shadow:0 2px 10px rgba(0,0,0,.08)}`
    + `.xrm-sol-menu a{padding:9px 12px;font-size:14px;white-space:normal;color:#004165}`
    + `}`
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

export function injectSolutionsDropdown(html, items) {
  html = strip(html);
  if (!Array.isArray(items) || !items.length) return html;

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
