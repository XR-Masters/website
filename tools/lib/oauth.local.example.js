// GitHub OAuth App credentials - COPY TO: oauth.local.js (that file is in .gitignore)
//
// How to create: GitHub > Settings > Developer settings > OAuth Apps > New
//   Application name        : XR Masters Panel (local)
//   Homepage URL            : http://127.0.0.1:4000/
//   Authorization callback  : http://127.0.0.1:4000/api/callback
//
// client_secret MUST NEVER enter the repo or be sent to the browser;
// the token exchange is performed server-side.
//
// Alternative: environment variables also work and take precedence over this file:
//   $env:GITHUB_CLIENT_ID="..."; $env:GITHUB_CLIENT_SECRET="..."

export const GITHUB_CLIENT_ID = "buraya_client_id";
export const GITHUB_CLIENT_SECRET = "buraya_client_secret";
