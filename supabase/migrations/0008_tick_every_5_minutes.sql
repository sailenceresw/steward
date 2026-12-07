-- Tick open runs every 5 minutes instead of hourly, so a sale moved by schedule obfuscation runs
-- close to its moved time. Held-back sales, armed triggers, wallet watch and weekly briefs are still
-- checked about once an hour by the app. Before running, replace APP_URL and CRON_SECRET as in 0002.
select cron.unschedule('steward-hourly-tick') where exists (select 1 from cron.job where jobname = 'steward-hourly-tick');
select cron.unschedule('steward-tick') where exists (select 1 from cron.job where jobname = 'steward-tick');

select cron.schedule(
  'steward-tick',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://APP_URL/api/cron/tick',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', 'CRON_SECRET'),
    body := '{}'::jsonb,
    timeout_milliseconds := 290000
  );
  $$
);
