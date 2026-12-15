# goatcounter-dashboard: docker build -t goatcounter-dashboard .
FROM node:24-alpine
WORKDIR /app
COPY package.json server.js LICENSE ./
COPY lib ./lib
COPY public ./public
ENV NODE_ENV=production DASHBOARD_HOST=0.0.0.0 DASHBOARD_PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
CMD ["node", "server.js"]
