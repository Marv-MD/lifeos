-- LifeOS im Supabase-Projekt „daheim“ (bfgywbsfkjsxdmghtzsw). Bereits angewendet am 05.12.2026.
-- Eigenes Schema; berührt keine bestehenden daheim/zentrale-Objekte.
create schema if not exists lifeos;
revoke all on schema lifeos from public, anon;
grant usage on schema lifeos to authenticated, service_role;

create table lifeos.chunks (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key        text not null check (char_length(key) between 1 and 40),
  value      jsonb not null,
  client_ts  timestamptz not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, key)
);
create index chunks_user_updated on lifeos.chunks (user_id, updated_at);

create table lifeos.push_subscriptions (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_ok    timestamptz
);
create index push_subscriptions_user on lifeos.push_subscriptions (user_id);

create table lifeos.push_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind    text not null,
  day     date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, day)
);

alter table lifeos.chunks enable row level security;
alter table lifeos.push_subscriptions enable row level security;
alter table lifeos.push_log enable row level security;

create policy chunks_own on lifeos.chunks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy subs_own on lifeos.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- push_log: nur Edge Function (Datenbankverbindung), bewusst keine Policy

grant select, insert, update, delete on lifeos.chunks to authenticated;
grant select, insert, update, delete on lifeos.push_subscriptions to authenticated;
grant all on all tables in schema lifeos to service_role;

create or replace function public.lifeos_pull(since timestamptz default null)
returns table (key text, value jsonb, client_ts timestamptz, updated_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select c.key, c.value, c.client_ts, c.updated_at
  from lifeos.chunks c
  where c.user_id = auth.uid() and (since is null or c.updated_at > since)
  order by c.updated_at;
$$;

create or replace function public.lifeos_push(items jsonb)
returns timestamptz
language plpgsql security invoker set search_path = ''
as $$
declare it jsonb;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 500 then raise exception 'invalid items'; end if;
  for it in select * from jsonb_array_elements(items) loop
    insert into lifeos.chunks as c (user_id, key, value, client_ts, updated_at)
    values (auth.uid(), it->>'key', it->'value', (it->>'client_ts')::timestamptz, clock_timestamp())
    on conflict (user_id, key) do update
      set value = excluded.value, client_ts = excluded.client_ts, updated_at = clock_timestamp()
      where c.client_ts <= excluded.client_ts;
  end loop;
  return clock_timestamp();
end;
$$;

create or replace function public.lifeos_subscribe(sub jsonb, ua text default null)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into lifeos.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), sub->>'endpoint', sub->'keys'->>'p256dh', sub->'keys'->>'auth', ua)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent
    where lifeos.push_subscriptions.user_id = auth.uid();
end;
$$;

create or replace function public.lifeos_unsubscribe(endpoint text)
returns void
language sql security invoker set search_path = ''
as $$
  delete from lifeos.push_subscriptions s where s.endpoint = lifeos_unsubscribe.endpoint and s.user_id = auth.uid();
$$;

revoke all on function public.lifeos_pull(timestamptz) from public, anon;
revoke all on function public.lifeos_push(jsonb) from public, anon;
revoke all on function public.lifeos_subscribe(jsonb, text) from public, anon;
revoke all on function public.lifeos_unsubscribe(text) from public, anon;
grant execute on function public.lifeos_pull(timestamptz) to authenticated;
grant execute on function public.lifeos_push(jsonb) to authenticated;
grant execute on function public.lifeos_subscribe(jsonb, text) to authenticated;
grant execute on function public.lifeos_unsubscribe(text) to authenticated;
