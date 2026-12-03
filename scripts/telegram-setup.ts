// Registers the Telegram webhook for a deployment and prints the bot's username.
// Usage: pnpm telegram:setup https://your-deployment.example
// Needs TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET in the environment (or .env). Prints no secrets.
import "./_env";
import { TelegramClient } from "@steward/adapters";

const base = process.argv[2]?.replace(/\/$/, "");
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
if (!base || !/^https:\/\//.test(base)) throw new Error("Pass the https URL of the deployment");
if (!token || !secret) throw new Error("Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET first");

const tg = new TelegramClient(token);
const me = await tg.getMe();
await tg.setWebhook(`${base}/api/telegram/webhook`, secret);
console.log(`Webhook set for @${me.username}. Set TELEGRAM_BOT_USERNAME=${me.username} on the deployment.`);
