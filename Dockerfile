# The site ships with no runtime dependency, so the image is node plus this
# repository (R5). sharp and the rest are dev-only and never installed here.
FROM node:22-slim

WORKDIR /app

# package.json first, so the layer is cached when only content changes. There is
# nothing to install for production; this keeps npm from inventing something.
COPY package.json ./
RUN npm pkg delete devDependencies && npm install --omit=dev --no-audit --no-fund

COPY . .

# Built during the image build so a broken build fails the deploy, not the site.
RUN node src/build/index.js

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

# Built again on start, because the output depends on PUBLIC_URL and that is only
# known at run time (20.2).
CMD ["sh", "-c", "node src/build/index.js && node src/server/server.js"]
