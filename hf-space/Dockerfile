# Hugging Face Docker Space. This file is uploaded on its own and clones the public repo.
# Official Node 20 image. The node user is uid 1000, which Spaces require.
# After PR #118, the API is also on main. Rebuild with --build-arg STEWARD_REF=main
# (or change the default below) so the Space does not depend on the feature branch.
FROM node:20-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ARG STEWARD_REF=cursor/render-deploy-4914

USER node
WORKDIR /home/node

# npm lockfiles in packages/desk and apps/api. Do not install the web or mobile apps.
# COINGECKO_API_KEY is not set here. Hugging Face injects it as a Space secret at runtime.
RUN git clone --depth 1 --branch "${STEWARD_REF}" https://github.com/sailenceresw/steward.git steward \
 && npm ci --include=dev --prefix steward/packages/desk \
 && npm ci --prefix steward/apps/api

WORKDIR /home/node/steward/apps/api
ENV PORT=7860 \
    POCKET_DATA=/tmp/steward-pocket.json \
    NODE_ENV=production
EXPOSE 7860
CMD ["npm", "start"]
