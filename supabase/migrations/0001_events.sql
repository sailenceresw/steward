-- Append-only event log. Paper and live runs both write here; reports are rebuilt from events.
create table if not exists public.events (
  id uuid primary key,
  run_id uuid not null,
  type text not null check (type in (
    'wallet_scanned', 'report_built', 'mandate_confirmed', 'plan_created', 'tick', 'proposal',
    'guard_blocked', 'tranche_sent', 'fill_recorded', 'run_control', 'run_finished'
  )),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists events_run_id_created_at_idx on public.events (run_id, created_at);
create index if not exists events_type_created_at_idx on public.events (type, created_at desc);

alter table public.events enable row level security;

-- Insert and select only. No update or delete policy exists, so nothing can be edited after the fact.
drop policy if exists "events insert" on public.events;
create policy "events insert" on public.events for insert to anon, authenticated with check (true);

drop policy if exists "events select" on public.events;
create policy "events select" on public.events for select to anon, authenticated using (true);

revoke update, delete, truncate on public.events from anon, authenticated;
