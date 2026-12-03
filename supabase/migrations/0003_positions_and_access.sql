-- Optimistic concurrency for runs, database-side timestamps and server-only access.

-- Each run event takes the next position in its run. A second event at the same position is
-- refused, so two ticks that read the same state cannot both fill a tranche.
alter table public.events add column if not exists position integer;
create unique index if not exists events_run_id_position_key on public.events (run_id, position) where position is not null;

-- The database sets the time, so event order does not depend on any one server's clock.
-- clock_timestamp() rather than now(), which is fixed for the whole transaction.
alter table public.events alter column created_at set default clock_timestamp();

-- The app reads and writes from the server with the service role key. Nobody else needs the
-- table, and the anon key is not secret, so anon and authenticated lose all access.
drop policy if exists "events insert" on public.events;
drop policy if exists "events select" on public.events;
revoke all on public.events from anon, authenticated;

-- The service role skips row-level security but not table privileges, so the log stays
-- append-only for the server too.
grant select, insert on public.events to service_role;
revoke update, delete, truncate on public.events from service_role;
