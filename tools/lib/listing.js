// /news/ sayfasindaki kart gridini icerik indeksinden yeniden uretir.
//
// Grid, WordPress export'undan gelen DONMUS HTML'di: panelden eklenen bir
// yazi kendi sayfasini aliyordu ama listede hic gorunmuyordu. Burasi o
// bosluğu kapatiyor.
//
// Kart markup'i mevcut kartlarla BIREBIR ayni (Essential Addons post-grid,
// style-two). Gorunum degismesin: 3 kolon (eael-col-3), yeniden eskiye.

import { escapeHtml } from "./sanitize.js";

// Gridde kac kart durur. 10, sayfadaki WordPress ayarindan geliyor
// (data-args: posts_per_page=10).
export const GRID_SIZE = 10;

const GRID_OPEN = /<div class="eael-post-grid eael-post-appender[^"]*"[^>]*>/;

// "October 11, 2026" - mevcut kartlardaki bicim.
const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

export function humanDate(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${value}`);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

// Kapak yolu -> sayfada kullanilacak src. Indekste eski WordPress icerikleri
// icin tam URL, panelden gelenler icin kok-mutlak yol duruyor.
function coverSrc(cover) {
  if (!cover) return null;
  const s = String(cover);
  if (/^https?:\/\//i.test(s)) return s;
  return "/" + s.replace(/^(?:\.\.\/)+/, "").replace(/^\/+/, "");
}

// Mevcut kartlarin iskeleti. Bosluk/girinti de kopyalandi ki uretilen HTML
// elle yazilmis kartlardan ayirt edilemesin.
export function renderCard(post) {
  const url = post.url || `/${post.slug}/`;
  const title = escapeHtml(post.title || post.slug);
  const date = humanDate(post.modified || post.date);
  const src = coverSrc(post.cover);
  const excerpt = escapeHtml(post.description || "");
  const id = post.id ?? 0;

  const media = src
    ? `<div class="eael-entry-media"><div class="eael-entry-overlay fade-in">`
      + `<i class="fas fa-long-arrow-alt-right" aria-hidden="true"></i>`
      + `<a href="${escapeHtml(url)}"></a></div><div class="eael-entry-thumbnail ">
                            <img loading="lazy" decoding="async"${post.coverWidth ? ` width="${post.coverWidth}"` : ""}`
      + `${post.coverHeight ? ` height="${post.coverHeight}"` : ""}`
      + ` src="${escapeHtml(src)}" class="attachment-medium size-medium" alt="">
                            </div>
                    </div>`
    : "";

  return `<article class="eael-grid-post  eael-post-grid-column eael-pg-post-${id} category-blog" data-id="${id}">
    <div class="eael-grid-post-holder">
        <div class="eael-grid-post-holder-inner">${media}<div class="eael-entry-wrapper">`
    + `<header class="eael-entry-header"><h2 class="eael-entry-title">`
    + `<a class="eael-grid-post-link" href="${escapeHtml(url)}" title="${title}">${title}</a>`
    + `</h2></header><div class="eael-entry-content">
                                <div class="eael-grid-post-excerpt"><p>${excerpt}</p>`
    + `<a href="${escapeHtml(url)}" class="eael-post-elements-readmore-btn">Read More</a></div>
                            </div><div class="eael-entry-header-after style-two">`
    + `<div class="eael-entry-meta"><span class="eael-meta-posted-on">`
    + `<i class="far fa-clock"></i><time datetime="${date}">${date}</time>`
    + `</span></div></div></div></div>
    </div>
</article>`;
}

const ARTICLE = /<article class="eael-grid-post[\s\S]*?<\/article>/g;

// Grid container'inin ACILIS div'inden sonraki index -> eslesen </div>'in index'i.
// Ic ice div'leri sayar. Boylece grid'in BITISINI buluruz; gridden sonra sayfada
// baska <article>'lar (footer'daki elementor-post widget'lari) olsa da onlara
// dokunmayiz. (lastIndexOf("</article>") tum dokumanda arayinca grid ile footer
// arasindaki her seyi yutup sayfayi bozuyordu.)
function matchingDivEnd(html, openEnd) {
  const re = /<\/?div\b[^>]*>/g;
  re.lastIndex = openEnd;
  let depth = 1, m;
  while ((m = re.exec(html))) {
    depth += m[0][1] === "/" ? -1 : 1;
    if (depth === 0) return m.index;
  }
  return -1;
}

// Panelden gelen yazilarin kartlarini gridin BASINA ekler.
//
// Mevcut kartlara DOKUNMUYORUZ. Export'tan gelen kartlarda <picture> ile
// WebP kaynaklari ve srcset var; onlari kendi sade markup'imizla yeniden
// uretmek 2000px'lik gorseli 300px'lik yuvaya koymak olurdu. Eski kartlar
// oldugu gibi kalir, sadece yeniler eklenir ve sondan kirpilir.
export function prependCards(html, posts, { limit = GRID_SIZE } = {}) {
  const open = GRID_OPEN.exec(html);
  if (!open) throw new Error("eael-post-grid container not found");
  const start = open.index + open[0].length;

  // SADECE grid container'inin icinde ara: gridden sonraki </article>'lar
  // (footer widget'lari) islemi kacirmasin.
  const gridEnd = matchingDivEnd(html, start);
  if (gridEnd === -1) throw new Error("grid container close not found");

  const END = "</article>";
  const lastEnd = html.lastIndexOf(END, gridEnd);
  if (lastEnd < start) throw new Error("no <article> found in grid");

  const inner = html.slice(start, lastEnd + END.length);
  const existing = inner.match(ARTICLE) ?? [];

  // Zaten eklenmis olanlari cikar: build tekrar tekrar calisabilir.
  const slugs = new Set(posts.map((p) => p.slug));
  const kept = existing.filter((a) => {
    const href = /class="eael-grid-post-link" href="\/([^"]*?)\/"/.exec(a);
    return !href || !slugs.has(href[1].split("/").pop());
  });

  const fresh = posts.map(renderCard);
  const cards = [...fresh, ...kept].slice(0, limit).join("");
  return html.slice(0, start) + cards + html.slice(lastEnd + END.length);
}

export function countCards(html) {
  return (html.match(/<article class="eael-grid-post/g) || []).length;
}

// Verilen slug'in kartini gridden cikarir (silinen gonderi icin). Diger kartlara
// (WordPress export dahil) DOKUNMAZ. prependCards ile ayni ayristirma mantigi.
export function removeCard(html, slug) {
  const open = GRID_OPEN.exec(html);
  if (!open) return html;
  const start = open.index + open[0].length;
  const gridEnd = matchingDivEnd(html, start);
  if (gridEnd === -1) return html;
  const END = "</article>";
  const lastEnd = html.lastIndexOf(END, gridEnd);
  if (lastEnd < start) return html;
  const inner = html.slice(start, lastEnd + END.length);
  const kept = (inner.match(ARTICLE) || []).filter((a) => {
    const href = /class="eael-grid-post-link" href="\/([^"]*?)\/"/.exec(a);
    return !href || href[1].split("/").pop() !== slug;
  });
  return html.slice(0, start) + kept.join("") + html.slice(lastEnd + END.length);
}

// --- /news/ gridini TUM postlarla yeniden uretir + client-side "Load More" ---
//
// Site statik: WordPress "Load More" butonu admin-ajax.php'ye istek atar, karsilik
// yok -> buton sonsuza kadar doner ("calismiyor"). Cozum: tum news kartlarini
// (tarih sirali) gride basariz; ilk `pageSize` gorunur, kalani .xrm-lm-hidden ile
// gizli. Kendi butonumuz (backend'siz) her tiklamada sonraki `pageSize` karti acar,
// hepsi acilinca gizlenir. EAEL'in AJAX butonu kaldirilir (artik ise yaramaz).
const LM_MARK = "<!--xrm-lm-->";

// Kendi client-side "Load More" butonumuzun markup'i (hem news hem projects).
//
// DIKKAT (gercek tarayici testiyle bulundu): sayfadaki WP Rocket "Delay
// JavaScript" scripti hem EventTarget.addEventListener'i sarmaliyor (click
// dinleyicilerini kuyruga aliyor) hem de INLINE onclick'i soküp
// onclick="return false" + data-rocket-onclick'e tasiyor. Statik export'ta
// Rocket'in yukleyicisi 404 verdigi icin ikisi de geri yuklenmiyordu -> buton
// olu kaliyordu. Cozum: butona HTML'de handler KOYMA; calisma zamaninda
// onclick PROPERTY'si atanir (Rocket oraya dokunmuyor).
const LM_BUTTON = `<div class="eael-load-more-button-wrap xrm-lm-wrap">`
  + `<button type="button" class="xrm-load-more">Load More</button></div>`;

// CSS + JS bir kez (isaretli -> idempotent). `itemSelector` hangi kartlarin
// kademeli acilacagini soyler: news'te .eael-grid-post, projects'te .xrm-proj.
const LM_END = "<!--/xrm-lm-->";

// Onceki build'in blogunu her zaman SILER, sonra guncelini koyar: boylece eski
// (bozuk addEventListener'li) blok tasiyan sayfalar kendiliginden duzelir ve
// tekrar build byte-ayni sonuc verir. Tum bosluk isaret bolgesinin ICINDE.
function stripLm(html) {
  const a = html.indexOf(LM_MARK);
  if (a === -1) return html;
  const b = html.indexOf(LM_END, a);
  if (b === -1) return html;
  return html.slice(0, a) + html.slice(b + LM_END.length);
}

function injectLoadMoreAssets(html, pageSize, itemSelector) {
  html = stripLm(html);
  // Onceki build'lerden kalan butonlari normalize et (Rocket'in soktugu
  // onclick="return false" / data-rocket-onclick kalintilarini da temizler).
  html = html.replace(/<button type="button" class="xrm-load-more"[^>]*>/g,
    '<button type="button" class="xrm-load-more">');
  const block = `${LM_MARK}<style>`
    + `.xrm-lm-hidden{display:none!important}`
    + `.xrm-lm-wrap{text-align:center;margin:28px 0}`
    + `.xrm-load-more{background:#004165;color:#fff;border:0;border-radius:6px;`
    + `padding:12px 30px;font-size:15px;font-weight:600;cursor:pointer}`
    + `.xrm-load-more:hover{opacity:.9}`
    + `</style><script>`
    + `function xrmLmLeft(){return document.querySelectorAll("${itemSelector}.xrm-lm-hidden");}`
    // Rocket bazen depoladigi click olayini AKTIVASYONDAN sonra yeniden
    // oynatiyor -> handler tek tiklamada iki kez kosup iki kat kart aciyordu.
    // Kisa debounce ile tek tiklama = tek sayfa.
    + `var xrmLmT=0;`
    + `function xrmLoadMore(btn){var now=Date.now();if(now-xrmLmT<400)return;xrmLmT=now;`
    + `var h=xrmLmLeft();for(var i=0;i<${pageSize}&&i<h.length;i++)h[i].classList.remove("xrm-lm-hidden");`
    + `if(xrmLmLeft().length===0&&btn)btn.style.display="none";}`
    // Rocket'in "delay JS" katmani addEventListener'i, inline onclick'i VE onclick
    // property'sini kuyruga aliyor; kuyrugu ancak kullanici etkilesiminde
    // bosaltiyor -> kullanicinin ILK tiklamasi yutuluyordu ("buton calismiyor").
    // Cozum: sayfa yuklenirken Rocket'in bekledigi etkilesim olaylarini kendimiz
    // tetikleyip kuyrugu HEMEN bosalttiriyoruz, sonra handler'i bagliyoruz.
    // DIKKAT: olay WINDOW uzerine dispatch EDILMEZ. Rocket'in handler'i
    // event.composedPath()[0].getRootNode() cagiriyor; window'da getRootNode
    // olmadigi icin handler cokuyor, kendi listener'ini tuketiyor ve kuyruk HIC
    // bosalmiyordu (canli news sayfasinda tam bu oluyordu). Gercek bir ELEMAN
    // (body) uzerinden bubbles:true ile gonderince hem getRootNode var hem olay
    // document/window dinleyicilerine kadar cikiyor.
    // BAGLAMA (Rocket'tan bagimsiz, deterministik):
    // Rocket ayni realm'deki EventTarget.prototype.addEventListener'i, inline
    // onclick'i VE onclick property'sini ele geciriyor; hangi yolu denesek
    // handler'i kuyruga aliyor ve statik export'ta kuyrugu bosaltmiyor.
    // Gizli bir iframe KENDI realm'ini getirir ve oradaki prototip Rocket
    // tarafindan yamalanmamistir -> o bozulmamis addEventListener'i ana
    // sayfanin butonuna cagiriyoruz (ayni origin oldugu icin izinli).
    // iframe kaldirilmaz: fonksiyon referansi onun realm'ine bagli.
    + `(function(){var b=document.querySelector(".xrm-load-more");if(!b)return;`
    + `var ok=false;try{var f=document.createElement("iframe");`
    + `f.setAttribute("aria-hidden","true");f.style.cssText="display:none;width:0;height:0;border:0";`
    + `(document.body||document.documentElement).appendChild(f);`
    + `var ael=f.contentWindow.EventTarget.prototype.addEventListener;`
    + `ael.call(b,"click",function(){xrmLoadMore(b);});ok=true;}catch(e){}`
    // Yedek: iframe yolu calismazsa property ataması (Rocket aktifse 1. tiklama yutulur).
    + `if(!ok)b.onclick=function(){xrmLoadMore(b);return false;};`
    + `if(xrmLmLeft().length===0)b.style.display="none";})();`
    + `</script>${LM_END}`;
  return html.includes("</body>") ? html.replace("</body>", block + "</body>") : html + block;
}

function injectLoadMore(html, pageSize) {
  // EAEL'in AJAX butonunu kendi client-side butonumuzla degistir (idempotent).
  if (!html.includes('class="xrm-load-more"')) {
    const wrapRe = /<div class="eael-load-more-button-wrap">[\s\S]*?<\/div>/;
    if (wrapRe.test(html)) html = html.replace(wrapRe, LM_BUTTON);
  }
  return injectLoadMoreAssets(html, pageSize, ".eael-grid-post");
}

// --- /projects/ gridi: TUM projeler tek tip kart, 2 YAN YANA ---
//
// Sayfa Elementor "loop grid" widget'i: 24 proje donmus loop-item olarak
// gomuluydu (desktop'ta elementor-grid-1 = TEK kolon) ve panelden eklenen proje
// listede HIC gorunmuyordu. Burada loop container'in ici indeksten yeniden
// uretilir: eski /xperiences/ projeleri de yeniler de AYNI kartla cikar.
//
// Kolon: widget sinifi elementor-grid-1 -> elementor-grid-2. Tema CSS'inde
// `.elementor-grid-2 .elementor-grid{grid-template-columns:repeat(2,1fr)}`
// zaten var -> ekstra CSS'e gerek yok (tablet 2, mobil 1 oldugu gibi kalir).
const LOOP_OPEN = /<div class="elementor-loop-container elementor-grid"[^>]*>/;
const PROJ_CSS_MARK = "<!--xrm-proj-css-->";

export function renderProjectCard(post) {
  const url = escapeHtml(post.url || `/xperiences/${post.slug}/`);
  const title = escapeHtml(post.title || post.slug);
  const excerpt = escapeHtml(post.teaser || post.description || "");
  const src = coverSrc(post.cover);
  const media = src
    ? `<a class="xrm-proj-media" href="${url}" tabindex="-1">`
      + `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async"></a>`
    : "";
  return `<div class="xrm-proj e-loop-item" role="listitem">${media}`
    + `<div class="xrm-proj-body">`
    + `<h3 class="xrm-proj-title"><a href="${url}">${title}</a></h3>`
    + (excerpt ? `<p class="xrm-proj-ex">${excerpt}</p>` : "")
    + `<a class="xrm-proj-more" href="${url}">View Project</a>`
    + `</div></div>`;
}

// Kart stilleri bir kez eklenir (isaretli -> idempotent). Yazi tipi/renkler
// sitenin kendi degerlerinden miras alinir; News kartlariyla ayni dil.
function ensureProjectCss(html) {
  if (html.includes(PROJ_CSS_MARK)) return html;
  const css = `${PROJ_CSS_MARK}<style>`
    // News kartlari gibi CERCEVESIZ: ne border ne arka plan kutusu.
    + `.xrm-proj{display:flex;flex-direction:column;background:transparent;border:0;}`
    + `.xrm-proj-media{display:block;}`
    + `.xrm-proj-media img{width:100%;height:230px;object-fit:cover;display:block;}`
    + `.xrm-proj-body{padding:14px 0 22px;}`
    + `.xrm-proj-title{margin:0 0 8px;font-size:21px;line-height:1.25;}`
    + `.xrm-proj-title a{color:#004165;text-decoration:none;}`
    + `.xrm-proj-title a:hover{color:#0068A3;}`
    + `.xrm-proj-ex{margin:0 0 14px;font-size:15px;line-height:1.6;color:#5a6b76;}`
    + `.xrm-proj-more{display:inline-block;color:#0068A3;font-weight:600;`
    + `font-size:14px;text-decoration:none;}`
    + `.xrm-proj-more:hover{text-decoration:underline;}`
    + `</style>`;
  return html.includes("</head>") ? html.replace("</head>", css + "</head>") : css + html;
}

// Sayfada ilk anda kac proje gorunur. Eski sayfa da 24'luk sayfalara boluyordu
// (Elementor loop grid, data-max-page=3); o hissi koruruz.
export const PROJECT_PAGE_SIZE = 24;

// Elementor'un AJAX "Load More" bolgesi: spinner + anchor + buton + mesaj.
// Statik sitede bu AJAX calismaz (eski sayfada kalan 28 proje erisilemiyordu),
// bu yuzden TUM bolge kendi client-side butonumuzla degistirilir.
const PROJ_LM_REGION =
  /<span class="e-load-more-spinner">[\s\S]*?<div class="e-load-more-message"><\/div>/;

export function rebuildProjectsGrid(html, projects, { pageSize = PROJECT_PAGE_SIZE } = {}) {
  const open = LOOP_OPEN.exec(html);
  if (!open) return html;                          // loop grid yoksa dokunma
  const start = open.index + open[0].length;
  const end = matchingDivEnd(html, start);
  if (end === -1) return html;
  // pageSize sonrasi gizli baslar; Load More kademeli acar.
  const cards = projects.map((p, i) => {
    const c = renderProjectCard(p);
    return i < pageSize ? c : c.replace('class="xrm-proj ', 'class="xrm-proj xrm-lm-hidden ');
  }).join("");
  html = html.slice(0, start) + "\n" + cards + "\n" + html.slice(end);
  // Elementor'un AJAX butonunu kendi butonumuzla degistir (idempotent).
  if (!html.includes('class="xrm-load-more"') && PROJ_LM_REGION.test(html)) {
    html = html.replace(PROJ_LM_REGION, LM_BUTTON);
  }
  html = injectLoadMoreAssets(html, pageSize, ".xrm-proj");
  // Desktop'ta 2 kolon: yalniz loop-grid widget'inin kolon sinifini degistir.
  html = html.replace(
    /(<div class="elementor-element elementor-element-\w+ )elementor-grid-1( [^"]*elementor-widget-loop-grid")/,
    "$1elementor-grid-2$2");
  return ensureProjectCss(html);
}

// Gizli kartlarda sinif "xrm-proj xrm-lm-hidden e-loop-item" olur -> prefix'e bak.
export function countProjectCards(html) {
  return (html.match(/<div class="xrm-proj[ "]/g) || []).length;
}

export function rebuildNewsGrid(html, news, { pageSize = GRID_SIZE } = {}) {
  const open = GRID_OPEN.exec(html);
  if (!open) return html;                        // grid yoksa dokunma
  const start = open.index + open[0].length;
  const gridEnd = matchingDivEnd(html, start);
  if (gridEnd === -1) return html;
  const cards = news.map((p, i) => {
    const c = renderCard(p);
    // pageSize sonrasini gizle (ilk sayfadan sonrakiler)
    return i < pageSize
      ? c
      : c.replace('class="eael-grid-post ', 'class="eael-grid-post xrm-lm-hidden ');
  });
  html = html.slice(0, start) + "\n" + cards.join("") + "\n" + html.slice(gridEnd);
  return injectLoadMore(html, pageSize);
}
