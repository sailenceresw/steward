-- Shared request limits, so every server instance counts against the same numbers.

create table if not exists public.rate_hits (
  key text not null,
  at timestamptz not null default clock_timestamp()
);
create index if not exists rate_hits_key_at on public.rate_hits (key, at);

-- Counts one request against a key. Takes a transaction lock on the key, drops hits older than
-- the window, and records the hit only when the key is under its limit, all in one transaction,
-- so two instances cannot both let the last request through. A refused request is not recorded.
create or replace function public.steward_rate_hit(p_key text, p_max integer, p_window_ms integer)
returns table (allowed boolean, retry_after_ms integer, hits integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_since timestamptz := v_now - make_interval(secs => p_window_ms / 1000.0);
  v_count integer;
  v_oldest timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_key, 0));
  delete from public.rate_hits where key = p_key and at <= v_since;
  select count(*), min(at) into v_count, v_oldest from public.rate_hits where key = p_key;
  if v_count >= p_max then
    return query select false,
      greatest(0, ceil(extract(epoch from (v_oldest + make_interval(secs => p_window_ms / 1000.0) - v_now)) * 1000))::integer,
      v_count;
    return;
  end if;
  insert into public.rate_hits (key, at) values (p_key, v_now);
  -- Keys from callers who never come back are cleared now and then. No window is over a day.
  if random() < 0.01 then
    delete from public.rate_hits where at < v_now - interval '1 day';
  end if;
  return query select true, 0, v_count + 1;
end;
$$;

-- Only the server, with the service role key, may count or read hits.
alter table public.rate_hits enable row level security;
revoke all on public.rate_hits from anon, authenticated;
revoke all on function public.steward_rate_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.steward_rate_hit(text, integer, integer) to service_role;
