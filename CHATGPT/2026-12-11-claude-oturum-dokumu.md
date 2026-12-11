# Claude oturum dökümü · 10–11 Aralık 2026

Branch `panel/wp-block-post-editor`. Bu oturumda yapılan her şey, sebebi ve kanıtıyla.
Commit zinciri: `e4cba12` (ChatGPT'nin son hali) → `4828f46` → `0fa8927` → `bc57657` →
`77fc9ce` → `185d889` → `fdbe9ba` → `e1dbd2f` → `HEAD`. Hepsi push edildi ve Railway'e
deploy edildi; son deploy SUCCESS.

---

## 1. Nav dropdown her build'de kendini çoğaltıyordu (bug)

**Belirti:** Sayfada iki tane `<ul id="xrm-solutions">` oluşabiliyordu (aynı id iki kez).

**Kök sebep:** Menü `<ul>`'una `id` eklenmişti ama `tools/lib/nav.js` içindeki `MENU_RE`
hâlâ `<ul class="xrm-sol-menu">` dizesini birebir arıyordu. `strip()` eskisini bulamayınca
her build bir menü daha ekliyordu. Railway temiz checkout'ta build ettiği için canlıda
görünmüyordu; yerel bir rebuild + commit her sayfaya çift menü yazacaktı.

**Düzeltme:** Kalıp artık `<ul>`'un niteliklerine bakmıyor:
`/<ul\b[^>]*class="xrm-sol-menu"[^>]*>[\s\S]*?<\/ul>/g`.

**Kanıt:** İki ardışık `node tools/build.js` → `cmp` farksız (byte-idempotent).
`tests/nav.test.js` içindeki "idempotent" testi bu sözleşmeyi koruyor.

**Ders:** `site/` içine yapılan her enjeksiyonun bir işareti (marker) ve onu geri alan bir
`strip()`'i olmalı; işaretin biçimi değişirse strip de değişmeli.

---

## 2. site/ klasör yapısı — adresler değişmeden

**İstek (board, "GITHUB da FOLDER yapisi"):** `site/` altında NEWS, SOLUTIONS, PROJECTS,
FORMS klasörleri; yanlarında tekil HTML dosyaları. Kullanıcı kararı: **URL'ler değişmesin.**

**Yeni yerleşim ↔ adres (değişmedi):**

| Dosya | Adres |
|---|---|
| `site/news/<slug>/index.html` | `/<slug>/` |
| `site/news/index.html` | `/news/` |
| `site/projects/<slug>/index.html` | `/xperiences/<slug>/` |
| `site/projects/index.html` | `/projects/` |
| `site/solutions/<slug>/index.html` | `/solution/<slug>/` |
| `site/forms/contact-us.html` | `/contact-us/` |
| `site/about-us.html` (ve diğer tekil sayfalar) | `/about-us/` |

Kök artık 229 klasör yerine **4 klasör + tekil .html + WordPress altyapısı** (wp-content,
wp-includes, assets, cdn-cgi).

**Yeni çekirdek modül `tools/lib/paths.js`** — dosyanın *yeri* ile *adresi* ayrıldı:
- `fileCandidates(url)` → istek için sırayla denenecek dosyalar (bölüm listesi → düz sayfa
  → form sayfası → blog postu). İlk var olan kazanır; disk erişimi çağırana ait.
- `fileRelToUrl(rel)` → dosyadan kanonik adres (sitemap ve doğrulama bunu kullanır).
- `canonicalRedirect(url)` → `/news/<slug>/` gibi ikinci adresten kanoniğe **301**
  (duplicate content olmasın).

**Dokunulan yerler:** `content-types.js` (her tipe `fileDir`; `sitePath` = URL, dokunulmadı),
`build.js` (sayfaları `fileDir`'e yazar, legacy index'i oradan tarar), `dev-server.js`
(istek çözümü + `/site/` önekli panel önizleme bağlantıları + 301), `sitemap.js`
(kanonik adres yazar), `extract-templates.js` (kaynak klasörleri).

**Taşıma:** `tools/restructure-site.mjs` — 284 taşıma, hepsi `git mv` (geçmiş korunur),
**hiçbir dosya silinmedi**.

**Doğrulama:**
- `tools/url-map.mjs` — taşımadan önce/sonra URL→içerik parmak izi: **289 adres, kaybolan 0,
  yeni 0, içerik farkı 0**.
- `tools/crawl-check.mjs` — gerçek sunucuyla **289 sayfa + 275 kanonik yönlendirme**, hata 0;
  her sayfanın `<title>`'ı beklenen dosyayla eşleşiyor (yanlış dosyaya düşme yok).
- `tests/paths.test.js` — 9 test, eşlemeyi sözleşmeye bağlıyor.

**Restructure'ın kaçan artığı (sonradan bulundu):** `extract-templates.js` hâlâ
`site/`, `site/solution`, `site/xperiences` klasörlerine bakıyordu ve çöküyordu. Klasörler
düzeltildi; ayrıca kaynak seçimi sağlamlaştırıldı: en kalabalık CSS kümesinde uygun sayfa
yoksa artık tüm sayfalara bakıyor.

---

## 3. Formlar — API adresi config'ten

- `config/forms.json`: `endpoint` + `redirect`. **Depo public**, gerçek adres dosyaya
  yazılmaz; Railway'de `FORMS_ENDPOINT` varsa o kazanır.
- `tools/lib/forms.js`: `formsConfig()`, `safeEndpoint()` (yalnız https veya site-içi yol —
  F4 şema beyaz listesi), `injectFormAction()` (idempotent; `<form>`'a action/method +
  hangi formdan geldiğini söyleyen gizli alan).
- `build.js` form sayfalarını bağlar; **adres boşsa sayfaya hiç dokunulmaz**.
- JS yok: düz HTML POST (Rocket "delay JS" bir JS formunu sessizce öldürürdü).
- `tests/forms.test.js` — 6 test.

**Açık:** Newsletter ve Become a Tester sayfaları henüz yok; sadece Contact Us var.

---

## 4. Panel: "Draft" → "Drafts"

`panel/index.html` iki yerde (sol kolon düğmesi + liste başlığı).

---

## 5. Solutions editörü: serbest tuval (bucket) — önce eklendi, sonra kaldırıldı

**Önce (istek üzerine):** n8n tarzı serbest tuval — bloklar sürüklenip bırakıldıkları yerde
durur, konum `props.pos = {x,y,w,h}` olarak 1200px tasarım genişliğine göre saklanır,
yayında yüzdeye çevrilir. Üstüne tekerlekle zoom (%35–%250, imlecin altındaki nokta sabit),
sol tuşla kaydırma, çift tıkla %100, yüzde rozeti eklendi.

**Sonra (kullanıcı kararı):** "bu bucket fonksiyonunu kaldır, normal blog post paneli gibi
olsun; bannerlar ve 3 template kalsın."

**Kaldırılanlar:** `isFree`, `ensurePos`, `addBlockAtPos`, `moveBlockToPos`,
`canvasNeededHeight`, `startFreeDrag`, zoom/pan bloğu (`setZoom`, `canvasZoom`, `zoomOf`),
tutamaç (grip), rooster arka plan, zoom rozeti, tuvale özel CSS; yayın tarafında
`xb-canvas`/`xb-abs` mutlak yerleşimi, `HERO_H` kaydırması ve
`.xrm-sol-body:has(.xb-canvas)` genişlik kuralı.

**Kalanlar:** mavi banner önizlemesi ve üç şablon. Şablonlar artık konum değil **blok
sırası**: standard = heading, teaser, text · showcase = heading, teaser, image, text,
gallery · demo = heading, teaser, youtube, quote, text.

Eski kayıtlardaki `props.pos` **silinmedi**, sadece yok sayılıyor.

---

## 6. Panelden yayınlanan bir sayfa GitHub'a yazılmamıştı (veri kaybı riski)

**Bulgu:** Canlıda 8 solution vardı, depoda 7. "Location-aware AI Agents" yalnızca
konteynerin geçici diskindeydi. Deploy konteyneri sıfırdan kurduğu için **bir sonraki deploy
o sayfayı silecekti.**

**Kurtarma:** `tools/recover-page.mjs` — yayınlanmış HTML'den başlık, banner düzeni, kapak
görseli ve blok ağacını geri üretir; kapak görseli de indirildi
(`site/assets/blog/2026/12/location-aware-ai.webp`). Sayfa artık depoda ve panelden
düzenlenebilir. Metindeki yapıştırma artığı (koyu vurgu + beyaza yakın yazı) temizlendi.

**Kök sebep hâlâ açık:** Railway'de `GITHUB_TOKEN` / `GIT_REPO` / `GIT_BRANCH` doğrulanmadı.
Düzelmezse her yeni yayın bir sonraki deploy'da kaybolur. **Sıradaki işin birincisi bu.**

---

## 7. Yayınlanan solution sayfasının düzeni

Ekran görüntülerinden (DEBUG-PICS) çıkan iki gerçek hata:
1. Editörde banner'ın kapladığı üst ~210px, yayında **boş beyaz alan** olarak tekrarlanıyordu
   (banner zaten ayrı bölüm olarak basılıyor). Serbest tuval döneminde `offsetY` ile
   düzeltildi; tuval kaldırılınca sorun tamamen ortadan kalktı.
2. Tuval 1200px'e göre tasarlanıp 812px gövdeye sıkışıyordu → yazı dar bir şeride iniyor,
   sağında koca boşluk kalıyordu.

**Son durum (banner isteği):** başlık banner'ın üst hizasına yaslandı
(`.xrm-sol-hero-text{align-self:flex-start}`), hemen altında özet basılıyor
(`{{HERO_TEASER}}`). Aynı özet gövdede ikinci kez çıkmasın diye solutions'ta ilk teaser
bloğu gövdeden çıkarılıyor (veri silinmiyor). Panel banner önizlemesi de aynı: başlık +
altında özet; banner yüksekliği 210 → 230.

---

## 8. Paylaşım önizlemesi boş çıkıyordu (kullanıcı bildirdi)

Üç ayrı sebep vardı:

1. **`og:image` her zaman `https://www.xr-masters.com/...`** üretiyordu; dosyalar henüz o
   alan adında olmadığı için istek **404** dönüyordu → WhatsApp/LinkedIn önizlemesi boş.
   `SITE_URL` artık `PUBLIC_URL` env'inden geliyor (yoksa eski varsayılan).
2. **`twitter:image` şablonun çıkarıldığı kaynak sayfadan kalmaydı**: her blog ve proje
   sayfası WordPress'in gri varsayılan görselini, her solution da aynı yabancı fotoğrafı
   paylaşıyordu. Artık postun kendi kapağı; kapak yoksa etiket hiç basılmıyor.
3. **Build imaj kurulurken çalışıyordu**, o aşamada Railway servis değişkenleri yok →
   `PUBLIC_URL` okunamıyordu. `Dockerfile` artık konteyner açılırken de bir kez build
   alıyor (imajdaki build duruyor ki bozuk içerikte deploy erken düşsün; build idempotent).

**Kanıt (canlı):** `og:image` = `twitter:image` =
`https://website-production-7799.up.railway.app/assets/blog/2026/12/location-aware-ai.webp`
→ HTTP **200**.

⚠️ Alan adı gerçekten `xr-masters.com`'a geçtiğinde Railway'de **`PUBLIC_URL` güncellenmeli**;
yoksa canonical/og:url/og:image Railway adresinde kalır. `DEPLOY.md`'ye yazıldı.

---

## 9. Doğrulama araçları (yeni) ve test durumu

| Araç | Ne yapar |
|---|---|
| `tools/url-map.mjs` | URL → içerik parmak izi; `--diff` ile önce/sonra karşılaştırır (hiçbir adres kaybolmasın) |
| `tools/crawl-check.mjs` | Gerçek sunucuyu açıp her adresi dener; başlık eşleşmesi + kanonik 301 kontrolü |
| `tools/test-solution-canvas.js` | Gerçek oturumla panel akışı: liste → kayıt aç → düzen, banner, 3 şablon |
| `tools/recover-page.mjs` | Yayınlanmış sayfadan kaynak markdown'ı geri üretir |
| `tools/restructure-site.mjs` | site/ taşıması (git mv, silme yok) |
| `tools/fetch-live-page.mjs` | Canlı WordPress sayfasını statik kopyaya çeker (About Us böyle tazelendi) |

`npm test`: **245 → 260** (yeni: paths 9, forms 6, paylaşım kartı 2; serbest tuval testleri
yeni davranışla değiştirildi).

---

## 10. Değişmeyen kurallar (bir sonraki ajan için)

1. Ziyaretçinin kullandığı hiçbir şey JavaScript'e bağlanmaz — WP Rocket "delay JS"
   `addEventListener`'ı, inline `onclick`'i ve `onclick` property'sini kaçırıyor. Load More
   ve dropdown saf CSS.
2. `site/` içine enjeksiyon marker'lı ve **byte-idempotent** olmalı; build, kopya, build,
   `cmp` ile doğrula.
3. `site/` canlı WordPress export'u (F1). Build ~304 sayfayı yeniden yazar; **buildoutput
   commit edilmez** — Railway temiz checkout'ta kendisi üretir.
4. Deploy daima `tools/deploy.mjs` ile ve **remote branch'in ucundan**; panel doğrudan
   GitHub'a yazdığı için eski bir SHA deploy etmek siteyi geriye alır.
5. Panelde iyimser kilit: GET `rev` verir, eski `baseRev` ile POST **409** alır.
6. Oturumlar imzalı stateless token (`SESSION_SECRET`).
7. **Depo public**: token, parola, form gönderimi veya kişisel veri repoya girmez.
8. Testler sözleşmedir; `npm test` yeşil olmadan push yok.
9. Yeni runtime bağımlılığı yok (yalnız `marked`; Playwright dev).
