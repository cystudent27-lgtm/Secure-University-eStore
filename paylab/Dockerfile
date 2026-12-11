
FROM node:22-bookworm-slim

WORKDIR /service

COPY server.js ./

ENV NODE_ENV=production
ENV PORT=4100

EXPOSE 4100

CMD ["node", "server.js"]
