# Devnet harness

Runs the Android app's real transaction code (`apps/mobile/src/features/desk/sign-tranche.ts` and
`cleanup-tx.ts`) on **devnet only**, with a throwaway keypair standing in for Mobile Wallet Adapter.

```sh
cd scripts/devnet-harness && npm install
export DEVNET_KEYPAIR=~/secrets/devnet-test.json   # 64-byte JSON array, funded with devnet SOL. Never commit it.
npx tsx run.ts memo    # sign the labelled memo
npx tsx run.ts dust    # create two demo dust accounts
npx tsx run.ts close   # burn and close every dust account, reclaim rent
npx tsx run.ts e2e     # create a run on the proxy, check tranche 0, sign its memo, record it
```
