# Stage 1: Install production dependencies
FROM node:24-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

# Stage 2: Minimal non-root runtime image
FROM node:24-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY package*.json ./
COPY src ./src
COPY scripts ./scripts

RUN mkdir -p /app/uploads && chown -R node:node /app
USER node

VOLUME ["/app/uploads"]
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
