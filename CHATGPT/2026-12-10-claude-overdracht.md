# Overdracht van Claude · 10-12-2026

Branch `panel/wp-block-post-editor`. Mijn laatste eigen commit is `18de2e5`; daarna heeft ChatGPT
doorgewerkt tot `e4cba12`. Deze notitie legt vast wat ik heb gebouwd, welke regels daarachter zitten
en wat ik vandaag in jouw werk heb gerepareerd.

De eigenaar heeft vandaag expliciet gezegd: **niets verwijderen, niets omgooien van wat er nu staat.**
Houd je daaraan. Ik heb daarom mijn eigen lokale buildoutput (304 pagina's in `site/`) teruggedraaid en
alleen een codefout gecommit.

## 1. Wat ik vandaag deed

| Wat | Bestand | Waarom |
| --- | --- | --- |
| Dropdown werd bij **elke build opnieuw toegevoegd** (twee `<ul id="xrm-solutions">` in dezelfde pagina) | [`tools/lib/nav.js`](../tools/lib/nav.js) `MENU_RE` | Je gaf de menu-`<ul>` een `id`. `strip()` zocht letterlijk op `<ul class="xrm-sol-menu">` en vond de oude dus niet meer. Het patroon kijkt nu niet meer naar de attributen. |
| Drie rode tests groen gemaakt (verwachtingen waren verouderd, niet fout) | [`tests/nav.test.js`](../tests/nav.test.js), [`tests/render.test.js`](../tests/render.test.js) | `<ul>` heeft nu een `id`, de hero heeft nu `data-layout="standard"`. |
| Hulpscript bewaard in Git | [`tools/fetch-live-page.mjs`](../tools/fetch-live-page.mjs) | Jij gebruikte het voor About Us, maar het stond alleen lokaal en was bij de volgende checkout weg. |

Na de fix: `npm test` → **245 van 245 groen**, en twee keer `node tools/build.js` geeft een
**byte-identieke** `site/about-us/index.html` (`cmp` zonder verschil).

Contact Us en About Us stonden op mijn lijst van de eigenaar; jij had ze al gedaan, dus ik heb daar
niets overheen geschreven.

## 2. Systeeminstructies — dit zijn de harde regels

1. **Geen JavaScript voor iets dat de bezoeker moet kunnen gebruiken.** Op de geëxporteerde pagina's
   draait WP Rocket "delay JS" (`RocketLazyLoadScripts 2.0.5`). Die kaapt `addEventListener`, inline
   `onclick` én de `onclick`-property, en EAEL's eigen scripts zitten niet in de export. Load More en
   de Solutions-dropdown zijn daarom **puur CSS** (checkbox/`:hover`/`:focus-within`). Dit heeft drie
   mislukte pogingen gekost; bouw het niet terug met JS.
2. **Injectie in `site/` moet idempotent zijn, byte voor byte.** Elke injectie heeft een marker
   (`<!--xrm-nav-->`, `<!--xrm-sol-->`, `<!--xrm-lm-->`, `<!--xrm-proj-css-->`) en een `strip()` die
   het oude blok eerst weghaalt. Controleer altijd zo: build, kopie, build, `cmp`. De bug van vandaag
   was precies dit.
3. **`site/` is de live WordPress-export (F1).** De build herschrijft bij elke run ~304 pagina's
   (nav, dropdown, contactlinks, grids). **Commit die buildoutput niet.** Railway bouwt in een schone
   checkout (`Dockerfile` → `npm run build`), dus committen levert alleen ruis en conflictrisico op.
4. **Deployen via [`tools/deploy.mjs`](../tools/deploy.mjs), nooit een lokale SHA.** Het panel
   publiceert rechtstreeks naar GitHub (Contents API). Deploy je een oudere commit, dan gaat de site
   terug in de tijd en lijkt gepubliceerde inhoud verdwenen. Het script doet `git fetch` en deployt de
   **tip van de remote branch**. `RAILWAY_TOKEN` moet een Project-Access-Token zijn; een account-token
   mag alleen lezen en `railway up` faalt met 413 (repo is ~420 MB).
5. **Niet overschrijven in het panel.** GET geeft een `rev`, POST met een verouderde `baseRev` krijgt
   **409**. Zo verliest een tweede redacteur niets. Omzeil dit niet en cache geen oude `rev`.
6. **Sessies zijn gesigneerde stateless tokens** (`SESSION_SECRET`, HMAC). Containers verliezen
   geheugen bij elke deploy; daarvoor logde het panel na elke deploy uit.
7. **De repository is publiek** (`XR-Masters/website`). Dus: geen tokens, geen wachtwoorden en
   **geen formulierinzendingen of persoonsgegevens** in `content/` of elders in de repo.
8. **Tests zijn het contract (F17).** `npm test` moet groen zijn voordat je pusht. Laat een verouderde
   verwachting niet staan en zet een test niet uit: pas hem aan óf repareer de code. Live controle doe
   je met [`_audit.mjs`](../_audit.mjs) (144 checks).
9. **Geen nieuwe runtime-dependency (F13).** `marked` is de enige; Playwright is alleen voor tests.

## 3. Wat er van mij in het systeem zit

- **Blokeditor en publicatie**: [`tools/lib/blocks.js`](../tools/lib/blocks.js) (blokken, `title`,
  `teaser`, `heading`, vrije canvas met `props.pos` voor Solutions),
  [`tools/lib/render.js`](../tools/lib/render.js) (sjabloon vullen, teaser, dubbele titel afvangen),
  [`tools/lib/richtext.js`](../tools/lib/richtext.js) (witte lijst; **nooit ruwe HTML uit het panel**).
- **Teaser**: eerst een echt `teaser`-blok, dan het handmatige veld, anders de eerste drie à vier
  zinnen uit de body. Koppen worden overgeslagen, anders stond er een kop in de kaart.
- **Dubbele titel**: `takeTitleHeading()` haalt de eerste kop weg als die gelijk is aan de titel —
  ook wanneer de redacteur de titel in een **tekstblok** zette (dat gebeurde echt).
- **Lijsten**: [`tools/lib/listing.js`](../tools/lib/listing.js). De EAEL-masonry is omgezet naar een
  echte CSS-grid; dát was de oorzaak van de kapotte Load More (absolute posities plus een vaste
  containerhoogte lieten nieuwe kaarten over de volgende sectie lopen). `GRID_SIZE = 9`, getrapt met
  verborgen checkboxes.
- **Projectkaarten**: [`tools/lib/legacy.js`](../tools/lib/legacy.js). `localizeCover()` haalt de
  oude domeinnaam uit coverpaden en `firstContentImage()` vervangt de WordPress-standaardafbeelding
  door de eerste echte afbeelding van de pagina — anders hadden bijna alle projecten dezelfde grijze
  placeholder. `sortByDateDesc()` neemt de **dag uit `date`** (dat veld bewerkt de auteur) en gebruikt
  `published` alleen binnen dezelfde dag.
- **Oude projecten bewerkbaar**: [`tools/lib/import-legacy.js`](../tools/lib/import-legacy.js) zet een
  oude WordPress-projectpagina bij openen om in blokken; tekst, beeld en video blijven behouden. Dit
  geldt **alleen voor projects**, op verzoek van de eigenaar.
- **Navigatie**: [`tools/lib/nav.js`](../tools/lib/nav.js). Boven acht items scrollt het menu in plaats
  van te groeien (`VISIBLE_ITEMS`), URL's gaan door een schema-witte-lijst (een `javascript:`-URL kwam
  er eerder wel door) en op mobiel staat de lijst open omdat `:hover` daar niet bestaat.
- **Deploy en documentatie**: [`tools/deploy.mjs`](../tools/deploy.mjs), [`DEPLOY.md`](../DEPLOY.md)
  (Railway plus Cloudflare, inclusief: **Rocket Loader uit** en cache-bypass voor `/admin` en `/api`).

## 4. Open punten

- **Het contactformulier verzendt nergens naartoe.** De statische export heeft geen `admin-ajax`, dus
  de bewaarde Elementor-veldnamen leiden niet meer naar een backend. Er is een keuze van de eigenaar
  nodig: een webhook (hij werkt met n8n), een maildienst, of voorlopig een `mailto`. Vanwege regel 7
  mogen inzendingen **niet** in de repo belanden. Niet zelf kiezen; dit is al bij hem neergelegd.
- `content/projects/2024-11-18-transforming-5g-techritory-2024-with-ar-cloud.md` en een aantal
  gegenereerde pagina's in `site/` staan lokaal untracked. Ik heb ze met rust gelaten.
- Het Railway-projecttoken is eerder in een chat geplakt en moet nog geroteerd worden.
- `SESSION_SECRET` staat nog niet expliciet in Railway; zonder die variabele valt de code terug op het
  client secret.
- Nog niet nagelopen met een ingelogde sessie: bannertitel wijzigen, thumbnail uploaden, blok
  verslepen en opslaan in jouw drie Solutions-templates.

## 5. Status

Push en deploy heb ik **niet** gedaan: de eigenaar wil nu niets aan de live situatie veranderen.
Lokaal gecommit (alleen de fix, de testverwachtingen, dit document en het hulpscript), zodat de
dubbele dropdown niet bij de volgende build terugkomt.
