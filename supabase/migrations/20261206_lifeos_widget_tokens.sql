-- Widget-Schlüssel für die iOS-App (und andere Widgets): eigener, widerrufbarer Schlüssel je Gerät.
-- Gespeichert wird nur der SHA-256-Hash; der Klartext geht einmal an die App und landet in deren App Group.
-- Die Edge Function lifeos-push (Aktionen "widget" und "widget-toggle") prüft den Hash.
create table lifeos.widget_tokens (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  token_hash text not null unique,
  label      text not null default 'Widget' check (char_length(label) <= 60),
  created_at timestamptz not null default now(),
  last_used  timestamptz
);
create index widget_tokens_user on lifeos.widget_tokens (user_id);
alter table lifeos.widget_tokens enable row level security;
create policy widget_tokens_own on lifeos.widget_tokens for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, delete on lifeos.widget_tokens to authenticated;
grant all on lifeos.widget_tokens to service_role;

-- Neuen Schlüssel erzeugen; ältere mit demselben Namen werden ersetzt, höchstens 5 je Person.
create or replace function public.lifeos_widget_token(label text default 'iPhone')
returns text
language plpgsql security invoker set search_path = ''
as $$
declare tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  delete from lifeos.widget_tokens w where w.user_id = auth.uid() and w.label = lifeos_widget_token.label;
  insert into lifeos.widget_tokens (user_id, token_hash, label)
  values (auth.uid(), encode(extensions.digest(tok, 'sha256'), 'hex'), coalesce(nullif(trim(lifeos_widget_token.label), ''), 'Widget'));
  delete from lifeos.widget_tokens w where w.user_id = auth.uid() and w.id not in
    (select id from lifeos.widget_tokens where user_id = auth.uid() order by created_at desc limit 5);
  return tok;
end;
$$;

-- Schlüssel widerrufen: mit Namen nur diesen, ohne Namen alle eigenen.
create or replace function public.lifeos_widget_revoke(label text default null)
returns void
language sql security invoker set search_path = ''
as $$
  delete from lifeos.widget_tokens w
  where w.user_id = auth.uid() and (lifeos_widget_revoke.label is null or w.label = lifeos_widget_revoke.label);
$$;

revoke all on function public.lifeos_widget_token(text) from public, anon;
revoke all on function public.lifeos_widget_revoke(text) from public, anon;
grant execute on function public.lifeos_widget_token(text) to authenticated;
grant execute on function public.lifeos_widget_revoke(text) to authenticated;
