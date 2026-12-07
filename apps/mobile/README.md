# Steward for Seeker

Native Android app inside the Steward project. Scaffolded with:

```bash
npx solana-mobile@latest create steward-pocket --template gh:solana-mobile/templates/mobile/expo-kit-wallet
```

Wallet connection and Mobile Wallet Adapter come from that template. The exit desk is under `src/features/desk`. Setup, the CoinGecko proxy, and the demo script are in the repository README.

This folder is meant to become `apps/mobile` in the Steward monorepo. Until that import is wired, exit math comes from `packages/desk` in this draft.
