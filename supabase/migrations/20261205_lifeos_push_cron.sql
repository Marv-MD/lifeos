-- Zeitsteuerung für LifeOS-Push: pg_cron ruft die Edge Function alle 10 Minuten über pg_net auf.
-- Bereits angewendet am 05.12.2026 (pg_net danach in Schema "extensions" verschoben).
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- Zufälliges Secret nur im Vault; die Funktion vergleicht den Header damit.
select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'lifeos_cron_secret', 'LifeOS Push Cron')
where not exists (select 1 from vault.secrets where name = 'lifeos_cron_secret');

create or replace function lifeos.call_push(action text default 'tick')
returns bigint
language sql security definer set search_path = ''
as $$
  select net.http_post(
    url := 'https://bfgywbsfkjsxdmghtzsw.supabase.co/functions/v1/lifeos-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'lifeos_cron_secret')),
    body := jsonb_build_object('action', action),
    timeout_milliseconds := 20000);
$$;
revoke all on function lifeos.call_push(text) from public, anon, authenticated;

select cron.schedule('lifeos-push-tick', '*/10 * * * *', $$select lifeos.call_push('tick')$$);
