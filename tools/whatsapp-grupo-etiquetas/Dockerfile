FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY index.mjs ./
ENV TZ=America/Argentina/Buenos_Aires
CMD ["node", "index.mjs"]
