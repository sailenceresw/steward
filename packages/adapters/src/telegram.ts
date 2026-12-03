import { fetchJson, redactUrl } from "./http";

/** Minimal Telegram Bot API client: send a message, register the webhook, read the bot's name. */
export class TelegramClient {
  constructor(private readonly token: string) {}

  private url(method: string) {
    return `https://api.telegram.org/bot${this.token}/${method}`;
  }

  private async call<T>(method: string, body: Record<string, unknown>): Promise<T> {
    let r: { ok: boolean; result?: T; description?: string };
    try {
      r = await fetchJson(this.url(method), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), retries: 1, timeoutMs: 10_000 });
    } catch (err) {
      // The token is part of the URL; never let it reach a log or an error message.
      throw new Error(`Telegram ${method} failed: ${redactUrl(String((err as Error).message))}`);
    }
    if (!r.ok) throw new Error(`Telegram ${method}: ${r.description ?? "failed"}`);
    return r.result as T;
  }

  /** Sends HTML-formatted text. Links are not previewed, so alerts stay short in the chat. */
  send(chatId: number | string, html: string) {
    return this.call("sendMessage", { chat_id: chatId, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
  }

  setWebhook(url: string, secret: string) {
    return this.call<boolean>("setWebhook", { url, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
  }

  getMe() {
    return this.call<{ id: number; username: string }>("getMe", {});
  }
}
