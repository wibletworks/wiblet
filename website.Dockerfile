# A website that takes its builds from the admin. docs/deploying.md says what it needs.
FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4800 WIBLET_DATA=/data
RUN mkdir /data && chown node:node /data
COPY packages/wiblet/package.json /wiblet/
COPY packages/wiblet/src/host.ts packages/wiblet/src/http.ts packages/wiblet/src/secrets.ts /wiblet/src/
USER node
VOLUME /data
EXPOSE 4800
HEALTHCHECK --interval=30s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT).then(() => process.exit(0), () => process.exit(1))"]
CMD ["node", "/wiblet/src/host.ts"]
