---
title: Steward API
sdk: docker
app_port: 7860
pinned: false
---

Phone proxy for Steward. The image clones the public Steward repo at build time and starts `apps/api` on port 7860.

Add a Space **secret** named `COINGECKO_API_KEY` (Settings → Variables and secrets). Do not put the key in this file or in the Dockerfile. Without it, `GET /health` still returns `{ "ok": true }` and live CoinGecko routes answer 503.

The Dockerfile's `STEWARD_REF` build arg defaults to `cursor/render-deploy-4914`. Pull request #118 is already on `main`. To follow main, change that default to `main` and rebuild the Space.

A demo CoinGecko key also needs two Space variables: `COINGECKO_API_BASE=https://api.coingecko.com/api/v3` and `COINGECKO_KEY_HEADER=x-cg-demo-api-key`. The free disk is ephemeral. The JSON store is `/tmp/steward-pocket.json` and is wiped when the Space restarts.
