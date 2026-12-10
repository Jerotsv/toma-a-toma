-- Programa los avisos en el proyecto publicado. Se pega UNA vez en el SQL Editor de Supabase,
-- después de la migración 20261212110000_avisos.sql. Se puede repetir sin problema.
-- Cada minuto, la base de datos llama a la función «avisos» con una clave que solo conocen las dos.

create extension if not exists pg_net with schema extensions;

-- La clave se crea aquí dentro, al azar, y se guarda en el Vault (cifrada). Nadie la ve ni hace falta copiarla.
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'avisos_clave')
where not exists (select 1 from vault.secrets where name = 'avisos_clave');

select cron.schedule('avisos', '* * * * *', $$
  select net.http_post(
    url := 'https://hfyzlzgcgoelfszvvuyw.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-avisos', (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_clave')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  )
$$);

-- Las respuestas de cada llamada se guardan en net._http_response; con un día basta.
select cron.schedule('olvidar-respuestas-avisos', '50 3 * * *', $$delete from net._http_response where created < now() - interval '1 day'$$);
