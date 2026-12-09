// Railway'e GUVENLI deploy: her zaman UZAK DALIN SON COMMIT'i gonderilir.
//
// Neden: panelden yayinlanan icerik dogrudan GitHub'a yazilir (Contents API).
// Elimizdeki eski bir SHA deploy edilirse yeni konteyner O commit'ten kurulur
// ve bu arada yayinlanan postlar sitede GORUNMEZ (veri kaybolmaz, repoda
// durur -- ama site geriye gider). Bu script once `git fetch` yapip uzak
// dalin ucunu alir, boylece baskasinin paneldeki islemi ezilmez.
//
//   node tools/deploy.mjs                 # uzak dalin ucunu deploy et
//   node tools/deploy.mjs <sha>           # belirli bir commit (dikkat)
//
// Gerekli env: RAILWAY_TOKEN (proje token'i). Opsiyonel: RAILWAY_ENV_ID,
// RAILWAY_SERVICE_ID, GIT_BRANCH.

import { execSync } from "node:child_process";

const API = "https://backboard.railway.com/graphql/v2";
const TOKEN = process.env.RAILWAY_TOKEN;
const ENV_ID = process.env.RAILWAY_ENV_ID || "fa1cc9e5-b18d-4fc6-b8a5-8103c5de8125";
const SERVICE_ID = process.env.RAILWAY_SERVICE_ID || "e13dcad7-3d9b-4340-8434-ebdb4d16f5a3";
const BRANCH = process.env.GIT_BRANCH
  || execSync("git rev-parse --abbrev-ref HEAD", { encoding: "utf8" }).trim();

if (!TOKEN) {
  console.error("RAILWAY_TOKEN gerekli (Railway > proje > Settings > Tokens).");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gql(query, variables) {
  for (let i = 0; i < 5; i++) {                 // agda gecici hata -> tekrar dene
    try {
      const r = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Project-Access-Token": TOKEN },
        body: JSON.stringify({ query, variables }),
      });
      return await r.json();
    } catch { await sleep(4000); }
  }
  return null;
}

function targetSha() {
  const given = process.argv[2];
  if (given) return given;
  // UZAK dalin ucu: panelden yayinlanan commit'ler de buraya dusuyor.
  execSync(`git fetch origin ${BRANCH}`, { stdio: "ignore" });
  return execSync(`git rev-parse origin/${BRANCH}`, { encoding: "utf8" }).trim();
}

const sha = targetSha();
const local = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
const subject = execSync(`git log -1 --format=%s ${sha}`, { encoding: "utf8" }).trim();

console.log(`dal     : ${BRANCH}`);
console.log(`deploy  : ${sha.slice(0, 10)}  ${subject}`);
if (sha !== local) {
  console.log(`not     : yerel HEAD (${local.slice(0, 10)}) farkli -- uzaktaki uc deploy ediliyor`);
}

const dep = await gql(
  `mutation($e:String!,$s:String!,$c:String!){ serviceInstanceDeployV2(environmentId:$e, serviceId:$s, commitSha:$c) }`,
  { e: ENV_ID, s: SERVICE_ID, c: sha });
if (!dep || dep.errors) {
  console.error("DEPLOY HATASI:", JSON.stringify(dep && dep.errors));
  process.exit(1);
}
const id = dep.data.serviceInstanceDeployV2;
console.log(`id      : ${id}`);

const DONE = new Set(["SUCCESS", "FAILED", "CRASHED", "REMOVED", "SKIPPED"]);
for (let i = 0; i < 40; i++) {
  const j = await gql(`query($id:String!){ deployment(id:$id){ status } }`, { id });
  const st = j?.data?.deployment?.status;
  console.log(`${new Date().toISOString().slice(11, 19)} ${st}`);
  if (DONE.has(st)) { process.exit(st === "SUCCESS" ? 0 : 1); }
  await sleep(15000);
}
