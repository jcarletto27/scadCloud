FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openscad fonts-dejavu-core xvfb xauth libgl1-mesa-dri libglx-mesa0 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY studio/package*.json ./
RUN npm ci --omit=dev && mkdir /data && chown node:node /data
COPY studio/server.mjs studio/features.mjs ./
COPY studio/tests/preview-check.mjs ./tests/
COPY studio/public ./public
ENV DATA_DIR=/data QT_QPA_PLATFORM=xcb LIBGL_ALWAYS_SOFTWARE=1
RUN xvfb-run -a openscad --export-format binstl -o public/example.stl public/example.scad
USER node
RUN xvfb-run -a node tests/preview-check.mjs
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:8080/health',{headers:{'user-agent':'studio-healthcheck'}}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["xvfb-run","-a","node","server.mjs"]
