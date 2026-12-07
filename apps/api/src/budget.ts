import { utcDay, type Store } from "./store";

export type BudgetView = { day: string; used: number; limit: number; perk: boolean; remaining: number | null };

export function perkActive(store: Store, wallet: string, now = Date.now()): boolean {
  if (!wallet) return false;
  return store.read().perks.some((p) => p.wallet === wallet && p.until > now);
}

export function budgetView(store: Store, wallet: string, limit: number, now = Date.now()): BudgetView {
  const db = store.read();
  const day = utcDay(now);
  const used = db.budgetDay === day ? db.budgetUsed : 0;
  const perk = perkActive(store, wallet, now);
  return { day, used, limit, perk, remaining: perk ? null : Math.max(0, limit - used) };
}

/** Counts one CoinGecko call against the shared pool. Genesis holders are not counted. */
export function chargeCall(store: Store, wallet: string, limit: number, now = Date.now()): BudgetView {
  const day = utcDay(now);
  if (perkActive(store, wallet, now)) {
    const view = budgetView(store, wallet, limit, now);
    return view;
  }
  let blocked = false;
  store.update((db) => {
    if (db.budgetDay !== day) {
      db.budgetDay = day;
      db.budgetUsed = 0;
    }
    if (db.budgetUsed >= limit) {
      blocked = true;
      return;
    }
    db.budgetUsed += 1;
  });
  if (blocked) {
    const err = new Error(`Shared daily CoinGecko budget of ${limit} calls is used up. A Seeker Genesis Token holder skips this pool.`);
    err.name = "BudgetError";
    throw err;
  }
  return budgetView(store, wallet, limit, now);
}
