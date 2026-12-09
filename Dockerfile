FROM node:22-alpine AS backend

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY backend ./backend

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787

USER node
EXPOSE 8787
CMD ["node", "backend/server.mjs"]
