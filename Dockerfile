FROM node:22-alpine
WORKDIR /app
COPY server.mjs ./
COPY public ./public
COPY feed.empty.json ./feed.empty.json
ENV HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["node","server.mjs"]
