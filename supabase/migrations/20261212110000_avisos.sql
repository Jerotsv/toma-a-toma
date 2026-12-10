-- Avisos en el móvil cuando toca una toma.
-- Cada minuto, pg_cron llama a la función del servidor «avisos» (supabase/functions/avisos), que mira
-- qué toca y manda los avisos. Este archivo guarda lo que necesita: qué móviles quieren avisos, qué ha
-- elegido cada persona y qué avisos ya se mandaron. La programación del minuto a minuto está aparte
-- (supabase/produccion/programar-avisos.sql), porque solo tiene sentido en el proyecto publicado.

-- Los móviles con los avisos activados. Solo se tocan con las funciones de abajo.
create table public.push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%' and length(endpoint) < 1000),
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  lang text not null default 'es' check (lang in ('es', 'en')),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;

-- Lo que cada persona ha elegido: horas de silencio y su zona horaria (para todos sus grupos)…
create table public.notify_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  quiet_from time,
  quiet_to time,
  tz text not null default 'Europe/Madrid' check (length(tz) < 60),
  check ((quiet_from is null) = (quiet_to is null))
);
alter table public.notify_settings enable row level security;
create policy "cada uno: sus ajustes de avisos" on public.notify_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on public.notify_settings to authenticated;

-- …y en cada grupo: avisos cuando toca (sí, si no dice nada) y cuando otro da una toma (no).
create table public.notify_prefs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  due boolean not null default true,
  given boolean not null default false,
  primary key (user_id, group_id)
);
create index notify_prefs_group_idx on public.notify_prefs (group_id);
alter table public.notify_prefs enable row level security;
create policy "cada uno: sus avisos en sus grupos" on public.notify_prefs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.is_member(group_id));
grant select, insert, update on public.notify_prefs to authenticated;

-- Los avisos ya mandados, para no mandar nunca el mismo dos veces. Solo los usa el servidor.
create table public.notices_sent (
  ref text primary key,
  sent_at timestamptz not null default now()
);
alter table public.notices_sent enable row level security;

-- Activar los avisos en este móvil (o actualizar su idioma). Si el móvil era de otra sesión, pasa a la tuya.
create function public.save_push(p_endpoint text, p_p256dh text, p_auth text, p_lang text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'Sin sesión' using errcode = '42501'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, lang)
  values (p_endpoint, (select auth.uid()), p_p256dh, p_auth, p_lang)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
end $$;

-- Desactivarlos en este móvil.
create function public.delete_push(p_endpoint text) returns void
language sql security definer set search_path = ''
as $$ delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid()) $$;

-- La función del servidor comprueba con esto que quien la llama es el reloj de pg_cron.
-- La clave vive en el Vault de Supabase (la crea programar-avisos.sql) y nadie la ve.
create function public.avisos_clave_ok(p_clave text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(length(p_clave) >= 32 and p_clave = (select decrypted_secret from vault.decrypted_secrets where name = 'avisos_clave' limit 1), false)
$$;

-- Sin sesión, nada; con sesión, solo lo justo (los móviles y los avisos mandados, ni leerlos).
revoke all on public.push_subscriptions, public.notices_sent, public.notify_settings, public.notify_prefs from anon;
revoke all on public.push_subscriptions, public.notices_sent from authenticated;
revoke delete, truncate, references, trigger on public.notify_settings, public.notify_prefs from authenticated;

grant execute on function public.save_push(text, text, text, text), public.delete_push(text) to authenticated;
revoke execute on function public.avisos_clave_ok(text) from anon, authenticated, public;
grant execute on function public.avisos_clave_ok(text) to service_role;

-- Los avisos mandados se olvidan a los 3 días (solo hacen falta para no repetir en el momento).
select cron.schedule('olvidar-avisos-mandados', '45 3 * * *', $$delete from public.notices_sent where sent_at < now() - interval '3 days'$$);
