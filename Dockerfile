FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY vendor ./vendor
COPY server ./server
COPY public ./public

ENV NODE_ENV=production
ENV PORT=3000
ENV MAINTENANCE_MODE=1

EXPOSE 3000

CMD ["node", "server/index.js"]
