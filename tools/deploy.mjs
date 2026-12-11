// SAFE deploy to Railway: always sends the latest commit on the remote branch.
//
// Why: content published from the panel is written directly to GitHub (Contents API).
// If an old SHA is deployed the new container is built from that commit, and posts
// published in the meantime will NOT appear on the site (data is not lost, it stays
// in the repo -- but the site rolls back). This script runs `git fetch` first and
// reads the tip of the remote branch, so no one else's panel work gets overwritten.
//
//   node tools/deploy.mjs                 # deploy tip of remote branch
//   node tools/deploy.mjs <sha>           # deploy a specific commit (use with care)
//
// Required env: RAILWAY_TOKEN (project token). Optional: RAILWAY_ENV_ID,
// RAILWAY_SERVICE_ID, GIT_BRANCH.

import { execSync } from "node:child_process";

const API = "https://backboard.railway.com/graphql/v2";
const TOKEN = process.env.RAILWAY_TOKEN;
const ENV_ID = process.env.RAILWAY_ENV_ID || "fa1cc9e5-b18d-4fc6-b8a5-8103c5de8125";
const SERVICE_ID = process.env.RAILWAY_SERVICE_ID || "e13dcad7-3d9b-4340-8434-ebdb4d16f5a3";
const BRANCH = process.env.GIT_BRANCH
  || execSync("git rev-parse --abbrev-ref HEAD", { encoding: "utf8" }).trim();

if (!TOKEN) {
  console.error("RAILWAY_TOKEN required (Railway > project > Settings > Tokens).");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gql(query, variables) {
  for (let i = 0; i < 5; i++) {                 // transient network error -> retry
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
  // Tip of the REMOTE branch: panel-published commits also land here.
  execSync(`git fetch origin ${BRANCH}`, { stdio: "ignore" });
  return execSync(`git rev-parse origin/${BRANCH}`, { encoding: "utf8" }).trim();
}

const sha = targetSha();
const local = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
const subject = execSync(`git log -1 --format=%s ${sha}`, { encoding: "utf8" }).trim();

console.log(`branch  : ${BRANCH}`);
console.log(`deploy  : ${sha.slice(0, 10)}  ${subject}`);
if (sha !== local) {
  console.log(`note    : local HEAD (${local.slice(0, 10)}) differs -- deploying remote tip`);
}

const dep = await gql(
  `mutation($e:String!,$s:String!,$c:String!){ serviceInstanceDeployV2(environmentId:$e, serviceId:$s, commitSha:$c) }`,
  { e: ENV_ID, s: SERVICE_ID, c: sha });
if (!dep || dep.errors) {
  console.error("DEPLOY ERROR:", JSON.stringify(dep && dep.errors));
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
