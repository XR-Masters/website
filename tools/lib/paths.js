// DOSYANIN NEREDE DURDUGU ile ADRESININ NE OLDUGU ayri seylerdir.
//
// Depo duzeni (istek: site/ altinda 4 klasor + yanlarinda duz HTML dosyalar):
//
//   site/news/<slug>/index.html       ->  /<slug>/            (blog)
//   site/news/index.html              ->  /news/              (liste)
//   site/projects/<slug>/index.html   ->  /xperiences/<slug>/ (proje)
//   site/projects/index.html          ->  /projects/          (liste)
//   site/solutions/<slug>/index.html  ->  /solution/<slug>/
//   site/forms/<ad>.html              ->  /<ad>/              (form sayfalari)
//   site/<ad>.html                    ->  /<ad>/              (tekil sayfalar)
//
// ADRESLER DEGISMEZ (F12): canli sitedeki her URL aynen calismaya devam eder,
// yalniz dosyalarin yeri derli toplu hale gelir. Sunucu istegi buradan cozer,
// build de sayfalari buraya yazar.

// URL'deki ilk parca -> diskteki klasor.
const URL_TO_DIR = { xperiences: "projects", solution: "solutions" };
// Diskteki klasor -> URL'deki ilk parca ("" = kokte, yani /<slug>/).
const DIR_TO_URL = { news: "", projects: "xperiences", solutions: "solution", forms: "" };

// Icerigin HANGI klasorde durdugu (content-types bunu kullanir).
export const FILE_DIRS = { news: "news", projects: "projects", solutions: "solutions" };

const clean = (p) => String(p || "").split("/").filter(Boolean);

// Bir URL yolu icin denenecek dosyalar, SIRAYLA. Ilk var olan kazanir.
// Disk erisimi yok: cagiran taraf existsSync ile secer (test etmesi kolay).
export function fileCandidates(urlPath) {
  const seg = clean(urlPath);
  if (!seg.length) return ["index.html"];
  if (seg.length === 1) {
    const [a] = seg;
    return [
      `${a}/index.html`,        // bolum listesi (/news/, /projects/)
      `${a}.html`,              // duz sayfa (/about-us/ -> about-us.html)
      `forms/${a}.html`,        // form sayfasi (/contact-us/)
      `news/${a}/index.html`,   // blog postu (/<slug>/)
    ];
  }
  const [a, ...rest] = seg;
  const dir = URL_TO_DIR[a];
  const tail = rest.join("/");
  const out = [];
  if (dir) out.push(`${dir}/${tail}/index.html`, `${dir}/${tail}.html`);
  out.push(`${a}/${tail}/index.html`, `${a}/${tail}`);
  return out;
}

// Dosya yolu (site/'a gore) -> KANONIK URL. sitemap ve dogrulama kullanir.
export function fileRelToUrl(rel) {
  const parts = clean(rel);
  const last = parts[parts.length - 1];
  if (last === "index.html") parts.pop();
  else if (last && last.endsWith(".html")) parts[parts.length - 1] = last.slice(0, -5);
  if (!parts.length) return "/";
  const first = parts[0];
  // Bolum listesi (site/news/index.html) oldugu gibi kalir; ICINDEKI sayfalar
  // kategorinin kendi URL onekine tasinir.
  if (first in DIR_TO_URL && parts.length > 1) {
    const prefix = DIR_TO_URL[first];
    const rest = parts.slice(1).join("/");
    return `/${[prefix, rest].filter(Boolean).join("/")}/`;
  }
  return `/${parts.join("/")}/`;
}

// Klasor adiyla ziyaret edilen icerik (/news/<slug>/) KANONIK adrese yonlenir;
// ayni sayfanin iki adresten acilmasi (duplicate content) boylece olmaz.
export function canonicalRedirect(urlPath) {
  const seg = clean(urlPath);
  if (seg.length < 2) return null;
  const prefix = DIR_TO_URL[seg[0]];
  if (prefix === undefined) return null;          // kategori klasoru degil
  const target = `/${[prefix, ...seg.slice(1)].filter(Boolean).join("/")}/`;
  return target === `/${seg.join("/")}/` ? null : target;
}
