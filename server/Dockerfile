FROM node:22-bookworm-slim

ENV TZ=Asia/Shanghai \
    NODE_ENV=production \
    CHROMIUM_PATH=/usr/bin/chromium \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# Install system Chromium + lightweight Chinese font (so WebVPN QR page renders Chinese cleanly)
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    fonts-wqy-microhei \
    ca-certificates \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY src ./src

RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 8788

HEALTHCHECK --interval=60s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8788) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/index.js"]
