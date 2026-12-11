// WHERE A FILE LIVES and WHAT ITS URL IS are separate things.
//
// Repository layout (requirement: 4 directories under site/ plus flat HTML files beside them):
//
//   site/news/<slug>/index.html       ->  /<slug>/            (blog)
//   site/news/index.html              ->  /news/              (listing)
//   site/projects/<slug>/index.html   ->  /xperiences/<slug>/ (project)
//   site/projects/index.html          ->  /projects/          (listing)
//   site/solutions/<slug>/index.html  ->  /solution/<slug>/
//   site/forms/<name>.html            ->  /<name>/            (form pages)
//   site/<name>.html                  ->  /<name>/            (standalone pages)
//
// URLS DO NOT CHANGE (F12): every live-site URL continues to work as-is;
// only the file locations become tidier. The server resolves requests from here,
// and the build writes pages here too.

// First URL segment -> directory on disk.
const URL_TO_DIR = { xperiences: "projects", solution: "solutions" };
// Directory on disk -> first URL segment ("" = at root, i.e. /<slug>/).
const DIR_TO_URL = { news: "", projects: "xperiences", solutions: "solution", forms: "" };

// Which directory the content lives in (used by content-types).
export const FILE_DIRS = { news: "news", projects: "projects", solutions: "solutions" };

const clean = (p) => String(p || "").split("/").filter(Boolean);

// Files to try for a given URL path, IN ORDER. First one found wins.
// No disk access: the caller picks with existsSync (easy to test).
export function fileCandidates(urlPath) {
  const seg = clean(urlPath);
  if (!seg.length) return ["index.html"];
  if (seg.length === 1) {
    const [a] = seg;
    return [
      `${a}/index.html`,        // section listing (/news/, /projects/)
      `${a}.html`,              // flat page (/about-us/ -> about-us.html)
      `forms/${a}.html`,        // form page (/contact-us/)
      `news/${a}/index.html`,   // blog post (/<slug>/)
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

// File path (relative to site/) -> CANONICAL URL. Used by sitemap and validation.
export function fileRelToUrl(rel) {
  const parts = clean(rel);
  const last = parts[parts.length - 1];
  if (last === "index.html") parts.pop();
  else if (last && last.endsWith(".html")) parts[parts.length - 1] = last.slice(0, -5);
  if (!parts.length) return "/";
  const first = parts[0];
  // Section listing (site/news/index.html) is kept as-is; pages INSIDE a section
  // are moved to the section's own URL prefix.
  if (first in DIR_TO_URL && parts.length > 1) {
    const prefix = DIR_TO_URL[first];
    const rest = parts.slice(1).join("/");
    return `/${[prefix, rest].filter(Boolean).join("/")}/`;
  }
  return `/${parts.join("/")}/`;
}

// Content visited via its directory path (/news/<slug>/) is redirected to the
// canonical URL; this prevents the same page from being reachable at two addresses
// (duplicate content).
export function canonicalRedirect(urlPath) {
  const seg = clean(urlPath);
  if (seg.length < 2) return null;
  const prefix = DIR_TO_URL[seg[0]];
  if (prefix === undefined) return null;          // not a category directory
  const target = `/${[prefix, ...seg.slice(1)].filter(Boolean).join("/")}/`;
  return target === `/${seg.join("/")}/` ? null : target;
}
