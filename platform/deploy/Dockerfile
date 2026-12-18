# 平台镜像：Node 24 跑 server + 托管 console 静态页；构建在宿主完成（npm run platform:build）。
FROM node:24-alpine
WORKDIR /app
COPY dist-platform ./dist-platform
COPY platform/server/console/dist ./platform/server/console/dist
ENV PLATFORM_PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8787/healthz || exit 1
CMD ["node", "dist-platform/main.js"]
