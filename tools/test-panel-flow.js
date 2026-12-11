// End-to-end test of the panel back-end: login -> create in two categories -> delete.
const BASE = "http://127.0.0.1:4000";
const EMAIL = "e.baykal1923@gmail.com";
const PASS = "Nisanege2011";

let token = null;
const H = (extra = {}) =>
  token ? { ...extra, Authorization: `Bearer ${token}` } : extra;

const call = async (p, opt = {}) => {
  const r = await fetch(BASE + p, { ...opt, headers: H(opt.headers) });
  const d = await r.json().catch(() => ({}));
  return { status: r.status, d };
};
const postJson = (p, body) => call(p, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

let fail = 0;
const ok = (c, m) => { if (!c) fail++; console.log(`  ${c ? "PASS  " : "FAIL  "} ${m}`); };

console.log("1) config (accessible without session)");
let r = await call("/api/config");
ok(r.status === 200 && r.d.categories.length === 2,
  `${r.d.categories?.map((c) => c.key).join(", ")}`);

console.log("2) request without session is rejected");
r = await call("/api/posts");
ok(r.status === 401, `401 dondu: ${r.d.error}`);

console.log("3) wrong password is rejected");
r = await postJson("/api/login", { email: EMAIL, password: "yanlis" });
ok(r.status === 401, r.d.error);

console.log("4) unknown email is rejected (same message)");
const r2 = await postJson("/api/login", { email: "kimse@yok.com", password: PASS });
ok(r2.status === 401 && r2.d.error === r.d.error, "same message, no information leakage");

console.log("5) login with correct credentials");
r = await postJson("/api/login", { email: EMAIL, password: PASS });
ok(r.status === 200 && r.d.token, `user=${r.d.user?.name} ttl=${r.d.expiresIn}s`);
token = r.d.token;

console.log("6) list with session");
r = await call("/api/posts");
const before = r.d.posts.length;
const cats = {};
for (const p of r.d.posts) cats[p.category] = (cats[p.category] ?? 0) + 1;
ok(r.status === 200, `${before} items: ` + Object.entries(cats).map(([k, v]) => `${k}=${v}`).join(" "));

for (const [cat, slug] of [["news", "akis-testi-haber"], ["projects", "akis-testi-proje"]]) {
  console.log(`\n--- ${cat} ---`);

  console.log("7) preview (does not write to disk)");
  r = await postJson("/api/preview", {
    category: cat, slug, title: `Flow Test ${cat}`, date: "2026-10-29",
    description: "Preview", body: "## Subtitle\n\nBody **text**.",
  });
  ok(r.status === 200 && r.d.href, `href=${r.d.href}`);
  const pv = await fetch(BASE + r.d.href);
  const pvHtml = await pv.text();
  ok(pv.ok && pvHtml.includes(`Flow Test ${cat}`), `preview ${pvHtml.length} chars`);

  console.log("8) publish");
  r = await postJson("/api/posts", {
    category: cat, slug, title: `Flow Test ${cat}`, date: "2026-10-29",
    description: "Flow test content",
    body: "## Subtitle\n\nBody **text** and [link](https://xr-masters.com).",
    draft: false,
  });
  ok(r.status === 200 && r.d.ok, `file=${r.d.file} url=${r.d.url}`);

  console.log("9) page is served");
  const pg = await fetch(`${BASE}${r.d.url}`);
  const html = await pg.text();
  ok(pg.ok, `HTTP ${pg.status}, ${html.length.toLocaleString()} chars`);
  ok(!/\{\{[A-Z_]+\}\}/.test(html), "no placeholder remaining");
  ok(html.includes(`Flow Test ${cat}`), "title present on page");

  console.log("10) listed under correct category");
  r = await call("/api/posts");
  const found = r.d.posts.find((p) => p.slug === slug);
  ok(found && found.category === cat, `category=${found?.category}`);

  console.log("11) read back for editing");
  r = await call(`/api/posts/${slug}`);
  ok(r.status === 200 && r.d.category === cat, `category=${r.d.category}`);
}

console.log("\n12) unsafe slug is rejected");
r = await postJson("/api/posts", {
  category: "news", slug: "../../kotu", title: "x", date: "2026-10-29", body: "y",
});
ok(r.status >= 400, r.d.error);

console.log("13) unknown category is rejected");
r = await postJson("/api/posts", {
  category: "olmayan", slug: "test-x", title: "x", date: "2026-10-29", body: "y",
});
ok(r.status >= 400, r.d.error);

console.log("14) legacy WordPress content cannot be edited");
r = await call("/api/posts/castrol-product-visualization");
ok(r.status === 404, "correctly rejected");

console.log("\n15) cleanup: delete both");
for (const slug of ["akis-testi-haber", "akis-testi-proje"]) {
  r = await call(`/api/posts/${slug}`, { method: "DELETE" });
  ok(r.status === 200 && r.d.ok, `${slug} deleted`);
}

console.log("16) token invalid after logout");
await postJson("/api/logout", {});
r = await call("/api/posts");
ok(r.status === 401, "token revoked");

console.log(`\n${fail === 0 ? "ALL TESTS PASSED" : `${fail} TEST(S) FAILED`}`);
process.exit(fail === 0 ? 0 : 1);
