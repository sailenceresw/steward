-- The weekly exit brief records each brief it sends, so a chat gets one a week and no more.
alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in (
  'wallet_scanned', 'report_built', 'mandate_confirmed', 'plan_created', 'tick', 'proposal',
  'guard_blocked', 'tranche_sent', 'fill_recorded', 'run_control', 'run_finished',
  'alert_subscribed', 'alert_unsubscribed', 'watch_alert', 'weekly_brief'
));
