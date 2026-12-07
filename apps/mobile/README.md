# Steward for Seeker

Native Android app in the Steward monorepo. Scaffolded with:

```bash
npx solana-mobile@latest create steward-pocket --template gh:solana-mobile/templates/mobile/expo-kit-wallet
```

Wallet connection and Mobile Wallet Adapter come from that template. The exit desk is under `src/features/desk`. Exit math is `@steward-pocket/desk` (`packages/desk`).

Setup, how CoinGecko API is used, how Solana Mobile is used, and the demo script:

- [docs/SEEKER.md](../../docs/SEEKER.md)
- [docs/DEMO.md](../../docs/DEMO.md)

From this folder, after `npm ci`:

```bash
npm run android
bash scripts/release-apk.sh
```

`npx expo prebuild -p android` links `expo-task-manager` and `expo-background-fetch` into the native project. The release script keeps Expo's debug-keystore signing for the arm64 APK. Do not commit `android/` or a CoinGecko key.
