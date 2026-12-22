FROM node:22-alpine AS backend

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY backend ./backend
RUN mkdir -p /app/uploads/masters /app/uploads/site && chown -R node:node /app/uploads

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787

USER node
EXPOSE 8787
CMD ["node", "backend/server.mjs"]

FROM node:22-alpine AS frontend-builder

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html admin.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM nginx:1.27-alpine AS nginx

COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend-builder /app/dist /usr/share/nginx/html
EXPOSE 80
