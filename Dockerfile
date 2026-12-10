# Docker-build omzeilt Railpack/Nixpacks (die Node via GitHub releases halen).
# Base image komt van Docker Hub, packages van de npm-registry -> geen GitHub,
# dus een GitHub-release-storing blokkeert de build niet.
FROM node:20-alpine

WORKDIR /app

# Alleen prod-deps (marked); playwright is dev-only.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# De statische site + panel + tools staan al in de repo.
COPY . .

# Regenereer site/ uit content/*.md zodat op GitHub bewaarde posts (via de
# Contents-API persistentie) bij elke deploy weer in de site verschijnen.
# Deze eerste build laat de DEPLOY falen bij kapotte content (niet pas live).
RUN npm run build

# En nog eens bij het STARTEN. Reden: service-variabelen (PUBLIC_URL) bestaan
# alleen tijdens runtime. Bouwden we alleen in de image, dan kregen og:image en
# twitter:image het standaarddomein; dat plaatje staat daar nog niet, dus de
# preview bij delen (WhatsApp/LinkedIn) bleef leeg. De build is idempotent.
# Railway geeft PORT via env; dev-server leest process.env.PORT.
CMD ["sh", "-c", "npm run build && node tools/dev-server.js"]
