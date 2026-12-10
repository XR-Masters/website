# Overdracht van ChatGPT · Solutions, Contact Us en About Us

## Waar het werk staat

| Commit | Werk |
| --- | --- |
| `166c1d8` | Eerder werk van Claude. Bestaande WordPress-projecten worden in de editor geladen als blokken. |
| `18de2e5` | Eerder werk van Claude. Solutions-sjabloon met blauwe banner, titel en afbeelding. |
| `b12afa1` | ChatGPT. Bannerbewerking, zeven bewerkbare Solutions, Contact Us-pagina en bijgewerkte About Us. |
| `6c046a2` | ChatGPT. Eerste build vanuit een schone checkout gerepareerd en op Railway gepubliceerd. |
| `753aa1e` | ChatGPT. Templatekeuze toegevoegd aan de rechterbalk van de Solutions-editor. Eerste overdrachtsmappen toegevoegd. |
| `e06c37c` | ChatGPT. Standard, Showcase en Demo kregen een eigen banner. Afzonderlijke bannerfoto’s, een tweede druppelfoto en **Change banner only** toegevoegd. |
| `c0009df` | ChatGPT. Horizontale overlap tussen de Showcase-foto’s weggehaald in zowel de editor als de gepubliceerde CSS. |

Branch `panel/wp-block-post-editor`. De laatst gecontroleerde Railway-deploy is `c0009df`. [GitHub-commit](https://github.com/XR-Masters/website/commit/c0009dfbe0) · [Railway-site](https://website-production-7799.up.railway.app/)

## Herkomst en codepad

| Onderdeel | Bron en verwerking | Bestanden |
| --- | --- | --- |
| Zeven Solutions | De kaarttitels komen uit **OUR SOLUTIONS AT A GLANCE** in de homepage-export. De gebruiker vroeg de zeven kaarten in die volgorde, met lege inhoud. De eerder bekeken WordPress-sitemap bevatte vier oude Solution-URL's. Die sitemap is geen invoer voor de dropdown. | [Homepage-export](../site/index.html) · [Markdown-records](../content/solutions) · [Build en bronselectie](../tools/build.js#L52) |
| Dropdown | De build leest de kaarttitels uit de schone homepage, voegt gepubliceerde oplossingen uit het panel toe en ontdubbelt op URL. De menuknop verwijst naar het menu op dezelfde pagina. De HTML-injectie draait pas nadat de homepage opnieuw is opgebouwd. | [Build](../tools/build.js#L167) · [Navigatie](../tools/lib/nav.js#L139) |
| Banner in het panel | `heroPreview()` koppelt de titel aan het bestaande titelveld. De knoppen in het canvas openen de uploader voor de bannerfoto’s. De Thumbnail-instelling blijft een apart documentveld. Het canvas bewaart blokposities in `props.pos`. De publicatierenderer gebruikt die bij Solutions. | [Editor](../panel/builder.js#L332) · [Upload](../panel/builder.js#L1241) · [Stijlen](../panel/style.css) · [Renderer](../tools/lib/render.js#L167) · [Blokken](../tools/lib/blocks.js) |
| Contact Us | Het formulier en de contactinhoud komen uit de bestaande live Contact Us-popup op `/#contact-us`. Elementor-widget `015b6c4` van popup `4561` staat in de nieuwe HTML-pagina. De veldnamen voor de backend zijn behouden. De input-ID's zijn aangepast om botsingen met het footerformulier te voorkomen. | [Bestaande contactlink](https://xr-masters.com/#contact-us) · [Contact Us HTML](../site/contact-us/index.html) · [Oude links omzetten](../tools/lib/nav.js#L102) |
| About Us | De actuele WordPress-pagina is opgehaald en als HTML opgenomen. De lokaal aanwezige `tools/fetch-live-page.mjs` is gebruikt om de export te verversen. Dat hulpscript was lokaal en maakt geen deel uit van de deploy. | [Actuele WordPress-bron](https://www.xr-masters.com/about-us/) · [About Us HTML](../site/about-us/index.html) |
| Railway-build | `Dockerfile` draait `npm run build`. `tools/generated/home-base.html` is genegeerd door Git en wordt tijdens de eerste build vanuit `site/index.html` aangemaakt. De eerste deploy faalde doordat de menugenerator het bestand te vroeg las. Commit `6c046a2` gebruikt de homepagebron pas na die initialisatie. | [Dockerfile](../Dockerfile) · [Buildvolgorde](../tools/build.js#L165) · [Deployscript](../tools/deploy.mjs) |

De zeven initiële records in menuvolgorde: AI Powered Avatars, MyGeoVerse, AR WAY FINDING, Custom XR Projects, Events, Testbed & Academy Partnerships, AR Live Presentations. De Markdown-bestanden hebben een titel en een lege bloklijst (`[]`). Nieuwe oplossingen uit het panel volgen dezelfde publicatieroute.

## Solutions Templates in de editor

Onder **Post → Thumbnail** staat **Solutions Templates**. **Standard** gebruikt de blauwe banner en de oorspronkelijke tekstindeling. **Showcase** gebruikt een donkergroene banner met maximaal twee foto's in druppelvorm, met horizontale ruimte tussen de foto's, gevolgd door beeld, tekst en een galerij. **Demo** toont een brede foto achter de titel, gevolgd door een video, citaat en toelichting. De [MyGeoVerse-pagina](https://website-production-7799.up.railway.app/solution/mygeoverse-eng/) diende als voorbeeld voor de fotovorm. De redacteur kan foto's uploaden of een foto-URL invoeren.

**Apply template** vraagt bevestiging voordat het bestaande canvas wordt vervangen. **Change banner only** behoudt de bestaande blokken. Undo herstelt de lay-out en de vorige blokken. De bannervelden `solutionLayout`, `heroImage` en `heroImageSecondary` worden in de Markdown-frontmatter bewaard. De thumbnail blijft beschikbaar voor kaarten en sociale metadata en kan als terugval dienen voor de banner. Zie [bannerinstellingen](../tools/lib/solution-hero.js), [opslag en preview](../tools/dev-server.js) en [publicatierenderer](../tools/lib/render.js).

```mermaid
flowchart LR
    A[Homepage-export] --> B[Kaarttitels in tools/build.js]
    C[Solutions Templates in panel] --> D[Bewerkbare canvasblokken]
    D --> E[Solution Markdown met blokken en posities]
    E --> F[Solution-pagina via renderPost]
    E --> G[Solutions-dropdown via nav.js]
    B --> G
    F --> H[Railway]
    G --> H
```

## Verificatie en open punten

- De eerste buildfout is gereproduceerd in een tijdelijke kopie gemaakt met `git archive`. De gewijzigde build slaagde daar, genereerde zeven Solution-pagina's en gaf de homepage zeven dropdown-items.
- Op Railway bevatte de homepage na deploy zeven menu-items. De oude menulink naar `/our-solutions-2-2/` stond er niet meer in. Alle zeven URLs en `/contact-us/` antwoordden met HTTP 200. De live `/admin/builder.js` bevatte de nieuwe titel- en thumbnailbediening.
- De renderer is lokaal gecontroleerd voor alle drie de bannerlayouts, de afzonderlijke thumbnail en de terugval naar de thumbnail voor bestaande Solutions. De live editor serveerde alle drie de opties en de extra fotovelden. Na de spacing-deploy zijn zowel de stylesheet van het panel als de ingebedde CSS van een publieke Solution gecontroleerd. De Showcase-foto’s hebben op de publieke site een afstand die op mobiel kleiner wordt.
- Nog te verifiëren met een ingelogde sessie: bannertitel wijzigen, thumbnail uploaden, een blok verslepen, opslaan en de uiteindelijke Solution-pagina openen. De Contact Us-formulierverzending hangt af van de live Elementor-backend en is nog niet uitgevoerd. De oude app-link op het oorspronkelijke WordPress-domein is niet op dat domein gewijzigd.
- Bouw bij voorkeur in een schone kopie als je alleen de deploy wilt controleren. De build schrijft HTML, index en sitemap terug en kan in een werkmap ook bestaande niet-gecommitte bestanden meenemen. Deployment vanaf de actuele remote branch voorkomt dat recent gepubliceerde panelinhoud wordt teruggedraaid.
