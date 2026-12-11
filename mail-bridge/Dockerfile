FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY *.mjs ./
ENV DATA_DIR=/data
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
