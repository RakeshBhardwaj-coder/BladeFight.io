FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY server.ts ./
COPY server ./server
COPY shared ./shared
COPY src/data ./src/data
COPY src/utils ./src/utils
COPY firebase-applet-config.json* ./

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["npx", "tsx", "server.ts"]
