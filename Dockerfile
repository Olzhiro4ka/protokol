FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates tini xvfb xauth fonts-liberation \
    libasound2 libatk-bridge2.0-0 libatk1.0-0 libcups2 libdrm2 libgbm1 \
    libgtk-3-0 libnss3 libx11-xcb1 libxcomposite1 libxdamage1 libxfixes3 \
    libxkbcommon0 libxrandr2 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
RUN chown node:node /workspace
USER node
COPY --chown=node:node package*.json ./
RUN npm ci --ignore-scripts && node node_modules/electron/install.js
COPY --chown=node:node . .

ENV CI=true
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["xvfb-run", "--auto-servernum", "npm", "run", "check"]
