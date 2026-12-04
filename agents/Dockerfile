# Template for the triage service of Chapter 21 (docs/specs/triage-service.md).
# Run from the repository root:
#   docker compose -f agents/compose.yaml up --build
# The checkpoint reads this file; it never builds it. It starts the
# TypeScript twin. To run the Python twin instead, change the command (the
# compose file shows how). The compose file also mounts the tracker's
# database, which work --once needs; the image itself holds no data and no
# .git (see Dockerfile.dockerignore).
FROM node:22-bookworm-slim

# The pinned SQLite package is compiled during npm ci, and this slim image
# has no compiler: make and g++ are here for that step.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates g++ git make python3 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN mkdir -p data/triage && chown -R node:node /app/data

# Inside a container the published port, not the bind address, keeps the
# service private, so the service may bind every interface here only.
ENV SHOAL_SERVICE_IN_CONTAINER=1
EXPOSE 8090
USER node

HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8090/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "--import", "tsx", "agents/ts/src/service/main.ts", "serve", "--host", "0.0.0.0", "--port", "8090"]
