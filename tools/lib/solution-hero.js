export function solutionLayout(value) {
  return value === "showcase" || value === "demo" ? value : "standard";
}

export function solutionImage(value) {
  const src = typeof value === "string" ? value.trim() : "";
  if (!src || /[\s"'<>\\]/.test(src)) return "";
  if (/^https?:\/\/[^/]+/i.test(src)) return src;
  return /^\/?(?:assets|wp-content)\//.test(src) ? "/" + src.replace(/^\//, "") : "";
}

export const solutionHeroCss = `
.xrm-sol-hero[data-layout="showcase"]{background:radial-gradient(ellipse at 80% 25%,#146b65,#072c36 62%,#061c28);padding-block:52px}
.xrm-sol-hero[data-layout="showcase"] .xrm-sol-hero-in{display:grid;grid-template-columns:1fr 1fr;gap:32px;align-items:center}
.xrm-sol-hero[data-layout="showcase"] .xrm-sol-title{min-width:0}
.xrm-sol-hero[data-layout="showcase"] .xrm-sol-hero-img{display:flex;align-items:center;justify-content:center;gap:clamp(24px,4vw,48px);min-width:0}
.xrm-sol-hero[data-layout="showcase"] .xrm-sol-hero-img img{min-width:0;width:min(74%,380px);height:auto;aspect-ratio:4/5;object-fit:cover;border-radius:56% 44% 56% 44% / 70% 45% 55% 30%;box-shadow:none}
.xrm-sol-hero[data-layout="showcase"] .xrm-sol-hero-img img+img{width:min(34%,166px);transform:translateY(14%);border:4px solid #86e1ca;border-radius:63% 37% 40% 60% / 73% 53% 47% 27%}
.xrm-sol-hero[data-layout="showcase"] + .xrm-sol-body{max-width:1180px}
.xrm-sol-hero[data-layout="demo"]{position:relative;isolation:isolate;overflow:hidden;min-height:390px;min-height:clamp(300px,42vw,560px);display:grid;place-items:center;background:#242135}
.xrm-sol-hero[data-layout="demo"] .xrm-sol-hero-in{display:block;text-align:center;width:min(100%,930px)}
.xrm-sol-hero[data-layout="demo"] .xrm-sol-title{min-width:0;font-size:clamp(34px,6vw,76px);text-wrap:balance}
.xrm-sol-hero[data-layout="demo"] .xrm-sol-hero-img{position:absolute;inset:0;z-index:-2}
.xrm-sol-hero[data-layout="demo"] .xrm-sol-hero-img img{width:100%;height:100%;object-fit:cover;border-radius:0;box-shadow:none}
.xrm-sol-hero[data-layout="demo"]::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(145deg,#100f20a0,#1d0c31df)}
.xrm-sol-hero[data-layout="demo"] + .xrm-sol-body{max-width:1080px}
@media(max-width:760px){
  .xrm-sol-hero[data-layout="showcase"] .xrm-sol-hero-in{grid-template-columns:1fr;text-align:center}
  .xrm-sol-hero[data-layout="showcase"] .xrm-sol-hero-img{gap:clamp(16px,4vw,24px)}
  .xrm-sol-hero[data-layout="showcase"] .xrm-sol-hero-img img{width:min(65%,270px)}
}
`;
