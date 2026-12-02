// Loads the repo-root .env when present. Imported first by every script.
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
