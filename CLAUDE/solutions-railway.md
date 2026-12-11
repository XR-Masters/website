# Handover from ChatGPT -- Solutions, Contact Us and About Us

## Where the work lives

| Commit | Work |
| --- | --- |
| `166c1d8` | Earlier Claude work. Existing WordPress projects are loaded into the editor as blocks. |
| `18de2e5` | Earlier Claude work. Solutions template with blue banner, title and image. |
| `b12afa1` | ChatGPT. Banner editing, seven editable Solutions, Contact Us page, and updated About Us. |
| `6c046a2` | ChatGPT. First build from a clean checkout fixed and published to Railway. |
| `753aa1e` | ChatGPT. Template selection added to the right sidebar of the Solutions editor. First handover folders added. |
| `e06c37c` | ChatGPT. Standard, Showcase and Demo each got their own banner. Separate banner photos, a second drop photo, and **Change banner only** added. |
| `c0009df` | ChatGPT. Horizontal overlap between the Showcase photos removed in both the editor and the published CSS. |

Branch `panel/wp-block-post-editor`. The last verified Railway deploy is `c0009df`. [GitHub commit](https://github.com/XR-Masters/website/commit/c0009dfbe0) . [Railway site](https://website-production-7799.up.railway.app/)

## Origin and code path

| Component | Source and processing | Files |
| --- | --- | --- |
| Seven Solutions | The card titles come from **OUR SOLUTIONS AT A GLANCE** in the homepage export. The user requested the seven cards in that order, with empty content. The previously reviewed WordPress sitemap contained four old Solution URLs. That sitemap is not an input to the dropdown. | [Homepage export](../site/index.html) . [Markdown records](../content/solutions) . [Build and source selection](../tools/build.js#L52) |
| Dropdown | The build reads the card titles from the clean homepage, adds published solutions from the panel, and deduplicates by URL. The menu button links to the menu on the same page. HTML injection only runs after the homepage has been rebuilt. | [Build](../tools/build.js#L167) . [Navigation](../tools/lib/nav.js#L139) |
| Panel banner | `heroPreview()` ties the title to the existing title field. The buttons on the canvas open the uploader for the banner photos. The Thumbnail setting remains a separate document field. The canvas stores block positions in `props.pos`. The publish renderer uses these for Solutions. | [Editor](../panel/builder.js#L332) . [Upload](../panel/builder.js#L1241) . [Styles](../panel/style.css) . [Renderer](../tools/lib/render.js#L167) . [Blocks](../tools/lib/blocks.js) |
| Contact Us | The form and contact content come from the existing live Contact Us popup at `/#contact-us`. Elementor widget `015b6c4` from popup `4561` is included in the new HTML page. The backend field names have been preserved. The input IDs were changed to avoid collisions with the footer form. | [Existing contact link](https://xr-masters.com/#contact-us) . [Contact Us HTML](../site/contact-us/index.html) . [Old link rewriting](../tools/lib/nav.js#L102) |
| About Us | The current WordPress page was fetched and included as HTML. The local `tools/fetch-live-page.mjs` was used to refresh the export. That helper script was local and is not part of the deploy. | [Live WordPress source](https://www.xr-masters.com/about-us/) . [About Us HTML](../site/about-us/index.html) |
| Railway build | `Dockerfile` runs `npm run build`. `tools/generated/home-base.html` is Git-ignored and is created during the first build from `site/index.html`. The first deploy failed because the menu generator read the file too early. Commit `6c046a2` only reads the homepage source after that initialisation. | [Dockerfile](../Dockerfile) . [Build order](../tools/build.js#L165) . [Deploy script](../tools/deploy.mjs) |

The seven initial records in menu order: AI Powered Avatars, MyGeoVerse, AR WAY FINDING, Custom XR Projects, Events, Testbed & Academy Partnerships, AR Live Presentations. The Markdown files have a title and an empty block list (`[]`). New solutions from the panel follow the same publish route.

## Solutions templates in the editor

Under **Post -> Thumbnail** is **Solutions Templates**. **Standard** uses the blue banner and the original text layout. **Showcase** uses a dark-green banner with up to two drop-shape photos with horizontal spacing between them, followed by an image, text, and a gallery. **Demo** shows a wide photo behind the title, followed by a video, quote, and explanation. The [MyGeoVerse page](https://website-production-7799.up.railway.app/solution/mygeoverse-eng/) served as the reference for the photo layout. The editor can upload photos or enter a photo URL.

**Apply template** asks for confirmation before replacing the existing canvas. **Change banner only** keeps the existing blocks. Undo restores the previous layout and blocks. The banner fields `solutionLayout`, `heroImage` and `heroImageSecondary` are saved in the Markdown frontmatter. The thumbnail remains available for cards and social metadata and can serve as a banner fallback. See [banner settings](../tools/lib/solution-hero.js), [storage and preview](../tools/dev-server.js), and [publish renderer](../tools/lib/render.js).

```mermaid
flowchart LR
    A[Homepage export] --> B[Card titles in tools/build.js]
    C[Solutions templates in panel] --> D[Editable canvas blocks]
    D --> E[Solution Markdown with blocks and positions]
    E --> F[Solution page via renderPost]
    E --> G[Solutions dropdown via nav.js]
    B --> G
    F --> H[Railway]
    G --> H
```

## Verification and open items

- The first build error was reproduced in a temporary copy made with `git archive`. The fixed build succeeded there, generated seven Solution pages, and gave the homepage seven dropdown items.
- On Railway after deploy, the homepage contained seven menu items. The old menu link to `/our-solutions-2-2/` was no longer present. All seven URLs and `/contact-us/` responded with HTTP 200. The live `/admin/builder.js` contained the new title and thumbnail controls.
- The renderer was checked locally for all three banner layouts, the separate thumbnail, and the thumbnail fallback for existing Solutions. The live editor served all three options and the extra photo fields. After the spacing deploy, both the panel stylesheet and the embedded CSS of a public Solution were checked. The Showcase photos have spacing on the public site that reduces on mobile.
- Still to verify with a logged-in session: changing a banner title, uploading a thumbnail, dragging a block, saving, and opening the resulting Solution page. The Contact Us form submission depends on the live Elementor backend and has not been run. The old app link on the original WordPress domain has not been updated on that domain.
- Prefer building in a clean copy if you only want to check the deploy. The build writes HTML, the index, and the sitemap back and can in a working directory also pick up existing uncommitted files. Deploying from the current remote branch tip prevents recently published panel content from being rolled back.
