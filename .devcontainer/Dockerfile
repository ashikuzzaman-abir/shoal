# Shoal's devcontainer image: Node 22 with Python 3 and Git, run as the
# base image's non-root user, node. Claude Code comes from the dev
# container feature that devcontainer.json names.
FROM node:22-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates git python3 python3-venv \
  && rm -rf /var/lib/apt/lists/*

USER node
