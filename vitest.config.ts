import { createRequire } from "node:module";
import path from "node:path";
import { defineConfig } from "vitest/config";

// @solana/web3.js has no exports map, so Node picks its CommonJS build, which require()s an
// ES-module uuid that Node 20 cannot load. Tests use the package's own ES module build instead.
const web3 = path.join(path.dirname(createRequire(import.meta.url).resolve("@solana/web3.js", { paths: ["apps/web"] })), "index.esm.js");

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/web/test/**/*.test.ts"],
    environment: "node",
    alias: { "@solana/web3.js": web3 },
  },
});
