create table public.firm_saves (
 id uuid primary key,
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 state jsonb not null check (jsonb_typeof(state)='object' and state ? 'id' and state->>'id'=id::text),
 revision integer not null default 1 check(revision>0)
);
alter table public.firm_saves enable row level security;
revoke all on public.firm_saves from anon, authenticated;
grant select, insert, update(state,revision) on public.firm_saves to authenticated;
create policy own_saves on public.firm_saves for all to authenticated
using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
