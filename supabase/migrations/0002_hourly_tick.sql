-- Hourly tick: Supabase cron calls the app's tick endpoint.
-- Before running, replace APP_URL and CRON_SECRET below with your deployment URL and the same
-- CRON_SECRET you set in the app's environment.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('steward-hourly-tick') where exists (select 1 from cron.job where jobname = 'steward-hourly-tick');

select cron.schedule(
  'steward-hourly-tick',
  '2 * * * *',
  $$
  select net.http_post(
    url := 'https://APP_URL/api/cron/tick',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', 'CRON_SECRET'),
    body := '{}'::jsonb,
    timeout_milliseconds := 290000
  );
  $$
);
