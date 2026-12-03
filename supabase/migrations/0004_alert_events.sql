-- Telegram alerts write three new event types into the same append-only log:
-- a chat subscribing to a run or a wallet, a chat unsubscribing, and a wallet-watch alert that was sent.
alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in (
  'wallet_scanned', 'report_built', 'mandate_confirmed', 'plan_created', 'tick', 'proposal',
  'guard_blocked', 'tranche_sent', 'fill_recorded', 'run_control', 'run_finished',
  'alert_subscribed', 'alert_unsubscribed', 'watch_alert'
));
