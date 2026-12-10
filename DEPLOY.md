# Deploy — Railway + Cloudflare

Bu sistemi sıfırdan ayağa kaldırmak için gereken her şey. Sıra önemli:
**GitHub App → Railway → Cloudflare**.

---

## 0) Sistem nasıl çalışıyor (kısa)

Tek bir Node sürecı (`tools/dev-server.js`) iki şeyi birden servis eder:

| Yol | Ne |
|---|---|
| `/` | Statik site (`site/` klasörü, WordPress export + üretilen sayfalar) |
| `/admin/` | İçerik paneli (blok editörü) |
| `/api/*` | Panelin API'si (oturum, yayınla, medya yükle) |

**İçerik akışı:** panelden yayınla → `content/*.md` yazılır → `npm run build`
sayfaları `site/` altına üretir → aynı markdown **GitHub Contents API** ile
repoya yazılır (kalıcılık). Her deploy'da Docker `npm run build` çalıştırır,
yani site GitHub'daki içerikten yeniden üretilir.

> **Neden kalıcılık GitHub'da?** Railway konteynerinin diski geçicidir; deploy
> olunca sıfırlanır. İçerik ve yüklenen görseller repoda durduğu için kaybolmaz.

---

## 1) Gereksinimler

- **GitHub hesabı** + repo (şu an `XR-Masters/website`)
- **Railway hesabı** (Hobby yeterli)
- **Cloudflare hesabı** + alan adı (`xr-masters.com`)
- Node 18+ (yalnız yerel geliştirme için)

---

## 2) GitHub App (panel girişi)

Panel şifre kullanmaz; giriş **GitHub OAuth** iledir.

1. GitHub → Settings → Developer settings → **GitHub Apps** → *New GitHub App*
2. Alanlar:
   - **Homepage URL:** `https://<alan-adin>`
   - **Callback URL:** `https://<alan-adin>/api/callback`
   - **Webhook:** kapalı
   - **Permissions:** Account → *Email addresses: Read-only* (yeterli)
3. App'i **Public** yap (yoksa sahibi dışındakiler giriş yapamaz)
4. **Client ID**'yi ve üreteceğin **Client Secret**'ı kaydet

### Kimler girebilir
Yetki, kullanıcı adına değil **sayısal GitHub ID'sine** göre verilir
(`tools/lib/github-auth.js` → `ALLOWED`). Yeni kişi eklemek için ID'sini oraya
ekle (`https://api.github.com/users/<kullanici>` → `id`).

### İçerik yazma token'ı
Panelin içeriği repoya yazabilmesi için bir **classic Personal Access Token**
gerekir: scope **`repo`**, repoda push yetkisi olan bir hesaptan.

---

## 3) Railway

### 3.1 Servisi oluştur
1. Railway → **New Project → Deploy from GitHub repo** → bu repo
2. Settings → **Build**: Builder = **DOCKERFILE** (repo kökündeki `Dockerfile`)
   > Nixpacks/Railpack **kullanma**: Node'u GitHub releases'ten çekiyorlar,
   > GitHub kesintisinde build patlıyor. Docker imajı Docker Hub'dan gelir.
3. Settings → **Networking** → Generate Domain (test adresi)

### 3.2 Environment variables

| Değişken | Zorunlu | Örnek / not |
|---|---|---|
| `PUBLIC_URL` | ✅ | `https://xr-masters.com` — **sonunda `/` olmasın**. HTTPS ise cookie'ler `Secure` olur. Sitenin **gerçekten yayında olduğu** adres olmalı: üretilen sayfaların `canonical`, `og:url`, `og:image` ve `twitter:image` adresleri buradan kurulur. Yanlışsa paylaşılan bağlantıda görsel 404 döner, WhatsApp/LinkedIn önizlemesi boş çıkar (yaşandı). Alan adı Railway'den kendi alan adına geçince bu değişkeni güncelle; site açılışta yeniden build edildiği için tek redeploy yeter. |
| `GITHUB_CLIENT_ID` | ✅ | GitHub App'in Client ID'si (`Iv23li…`) |
| `GITHUB_CLIENT_SECRET` | ✅ | GitHub App'in secret'ı |
| `GITHUB_TOKEN` | ✅ | `repo` scope'lu PAT — içeriğin repoya yazılması için |
| `SESSION_SECRET` | ⚠️ önerilir | Uzun rastgele dize. **Verilmezse** `GITHUB_CLIENT_SECRET` kullanılır. Değiştirirsen herkes bir kez yeniden giriş yapar. |
| `GIT_REPO` | ➖ | Varsayılan `XR-Masters/website` |
| `GIT_BRANCH` | ➖ | İçeriğin yazılacağı dal (şu an `panel/wp-block-post-editor`) |
| `PORT` | ➖ | Railway otomatik verir |

> `SESSION_SECRET` **önemli**: oturumlar imzalı token'da taşınır. Sabit bir
> secret verirsen her deploy'dan sonra kullanıcılar çıkmaz.

### 3.3 Deploy etme (otomatik deploy KAPALI)

Servis `main` dalına bağlı ama çalışan kod başka dalda olabilir; bu yüzden
**belirli bir commit SHA'sı** GraphQL API ile deploy edilir:

```bash
curl -s https://backboard.railway.com/graphql/v2 \
  -H "Project-Access-Token: <RAILWAY_PROJECT_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"query":"mutation{ serviceInstanceDeployV2(environmentId:\"<ENV_ID>\", serviceId:\"<SERVICE_ID>\", commitSha:\"<SHA>\") }"}'
```

- Token: Railway → proje → Settings → **Tokens** → *Project Token*
  (hesap token'ı yetmez; `serviceInstanceDeployV2` için proje token'ı şart)
- `environmentId` / `serviceId`: Railway URL'inde veya `railway status` çıktısında
- `railway up` **kullanma**: repo ~420 MB, upload 413 veriyor

Durum sorgulama:
```bash
# aynı endpoint'e: query($id:String!){ deployment(id:$id){ status } }
```

---

## 4) Cloudflare

### 4.1 DNS
| Tip | Ad | İçerik | Proxy |
|---|---|---|---|
| CNAME | `@` (veya `www`) | `<servis>.up.railway.app` | 🟠 Proxied |

Railway tarafında da **Custom Domain** olarak aynı alan adını ekle; Railway
sertifikayı kendi üretir.

### 4.2 SSL/TLS
- Mode: **Full (strict)** — Railway geçerli sertifika sunar
- Always Use HTTPS: **açık**
- Automatic HTTPS Rewrites: açık

### 4.3 Cache (önemli)
Panel ve API **asla cache'lenmemeli**, yoksa başkasının oturumu/panel durumu
servis edilebilir. Sunucu bu yolları zaten `Cache-Control: no-store` ile
gönderiyor; Cloudflare'de de kural koy:

| Kural | Eşleşme | Ayar |
|---|---|---|
| Bypass cache | `URI Path starts with /admin` | Cache Level: **Bypass** |
| Bypass cache | `URI Path starts with /api` | Cache Level: **Bypass** |
| Cache static | `URI Path starts with /wp-content` veya `/assets` | Edge TTL: 1 ay |

> Sitenin HTML'i de `no-store` döner (panelden yayınlanan değişiklik anında
> görünsün diye). İstersen HTML'e kısa TTL (örn. 60 sn) verebilirsin.

### 4.4 Dokunma
- **Rocket Loader: KAPALI** — sayfalardaki JS'i erteleyip tıklamaları bozuyor
  (sitede zaten WP Rocket kaynaklı aynı sorun yaşandı; Load More ve dropdown
  bu yüzden **saf CSS** ile yazıldı).
- **Auto Minify (HTML): kapalı** tutmak güvenli: üretilen işaretli bloklar
  (`<!--xrm-…-->`) build'in idempotentliği için kullanılıyor.

---

## 5) İlk deploy sonrası kontrol

```bash
curl -s https://<alan-adi>/api/config          # authReady:true + kategoriler
curl -o /dev/null -w "%{http_code}\n" https://<alan-adi>/admin/   # 200
node _audit.mjs                                 # 144 kontrollük site taraması
```

Panelde: giriş → **New Blog Post** → yayınla → sayfa canlıda ve
`content/news/*.md` GitHub'a yazılmış olmalı.

---

## 6) Yerel geliştirme

```bash
npm install
cp tools/lib/oauth.local.example.js tools/lib/oauth.local.js   # Client ID/Secret
npm start            # http://127.0.0.1:4000  (site: /, panel: /admin/)
npm run build        # site/ yeniden üret
npm test             # 231 test
```

`tools/lib/oauth.local.js` ve `sessions.local.json` **.gitignore**'da.

---

## 7) Secret rotasyonu

Sırayla: Railway'de yeni değeri gir → deploy → eskisini iptal et.

| Secret | Nerede |
|---|---|
| GitHub App Client Secret | GitHub App → *Generate a new client secret* |
| `GITHUB_TOKEN` | GitHub → Settings → Developer settings → PAT (classic) |
| Railway Project Token | Railway → proje → Settings → Tokens |
| `SESSION_SECRET` | Kendin üret: `openssl rand -base64 48` |

---

## 8) Sorun giderme

| Belirti | Sebep / çözüm |
|---|---|
| Panelde sürekli "giriş" ekranı | `SESSION_SECRET` yok veya her deploy değişiyor → sabit bir değer ver |
| Giriş sonrası 404 (GitHub) | GitHub App **Public** değil |
| Yayınlanan post deploy sonrası kayboluyor | `GITHUB_TOKEN` yok/yetkisiz → içerik repoya yazılamıyor |
| Cookie gelmiyor / oturum açılmıyor | `PUBLIC_URL` yanlış (http/https uyuşmazlığı veya sonunda `/`) |
| Build GitHub kesintisinde patlıyor | Builder DOCKERFILE değil (Nixpacks seçili) |
| Butonlar/menüler tıklanmıyor | Cloudflare **Rocket Loader** açık |
| `railway up` 413 | Normal: repo çok büyük, SHA ile deploy et |
