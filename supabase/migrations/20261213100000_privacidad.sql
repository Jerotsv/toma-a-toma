-- Privacidad (RGPD): las medicinas de una persona son datos de salud.
-- 1. Cuándo aceptó cada miembro que se guarden (al crear un grupo o unirse marca una casilla).
-- 2. «Borrar mis datos»: cualquiera puede borrar todo lo suyo desde la app.
-- 3. Lo que lleva 12 meses sin usarse se borra solo.

-- 1. Consentimiento. Los miembros de antes de esta migración se quedan sin fecha (no la marcaron).
alter table public.members add column consented_at timestamptz;
alter table public.members alter column consented_at set default now();

-- 2. Borrar mis datos: sale de todos sus grupos (si era el último admin, pasa a serlo otro; si el grupo
-- se queda vacío, se borra), su nombre en el historial pasa a «Antiguo miembro» y se borra su usuario,
-- y con él su nombre, sus móviles con avisos y sus preferencias.
create function public.delete_my_data() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  g uuid;
begin
  if me is null then raise exception 'Sin sesión' using errcode = '42501'; end if;
  for g in select group_id from public.members where user_id = me loop
    perform public.lock_group(g);
    delete from public.members where group_id = g and user_id = me;
    perform public.ensure_admin(g);
  end loop;
  update public.doses set by_name = 'Antiguo miembro', given_by = null where given_by = me;
  delete from auth.users where id = me;
end $$;

revoke execute on function public.delete_my_data() from public, anon;
grant execute on function public.delete_my_data() to authenticated;

-- 3. Borrado automático, cada noche:
-- - grupos creados hace más de 12 meses sin tomas ni medicinas nuevas en 12 meses;
-- - usuarios sin registro que no están en ningún grupo y no han entrado en 12 meses.
create function public.olvidar_lo_parado() returns void
language sql security definer set search_path = ''
as $$
  delete from public.groups g
  where g.created_at < now() - interval '12 months'
    and not exists (select 1 from public.doses d where d.group_id = g.id and d.created_at > now() - interval '12 months')
    and not exists (select 1 from public.medicines m where m.group_id = g.id and m.created_at > now() - interval '12 months');
  delete from auth.users u
  where u.is_anonymous
    and not exists (select 1 from public.members m where m.user_id = u.id)
    and coalesce(u.last_sign_in_at, u.created_at) < now() - interval '12 months';
$$;

revoke execute on function public.olvidar_lo_parado() from public, anon, authenticated;

select cron.schedule('olvidar-lo-parado', '15 4 * * *', 'select public.olvidar_lo_parado()');
