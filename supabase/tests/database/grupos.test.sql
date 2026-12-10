-- Pruebas de las reglas de seguridad con usuarios simulados: Ana (crea el grupo), Beto (se une con el
-- enlace), Caro (no es del grupo; tiene el suyo) y Dani (entra y lo quitan).
-- `npm run test:db` (necesita Docker); en GitHub Actions, en cada cambio.
begin;
create extension if not exists pgtap with schema extensions;
select plan(71);

insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-00000000000a', null, true),
  ('00000000-0000-0000-0000-00000000000b', null, true),
  ('00000000-0000-0000-0000-00000000000c', null, true),
  ('00000000-0000-0000-0000-00000000000d', null, true);

create function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.as_postgres() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true)
$$;

-- ── Ana crea el grupo y una medicina ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ select public.create_group('Papás', 'Ana') $$, 'cualquiera con sesión puede crear un grupo');
create temp table ids as select id as g from public.groups;
grant select on ids to authenticated;
select is((select admin from public.members), true, 'quien crea el grupo es administradora');
select lives_ok($$ insert into public.patients (id, group_id, name, type, tint)
  values ('10000000-0000-0000-0000-000000000001', (select g from ids), 'Abuelo', 'person', 'butter') $$, 'añadir a quien toma la medicina');
select lives_ok($$ insert into public.medicines (id, group_id, patient_id, name, amount, kind, every_hours, starts_at, days)
  values ('20000000-0000-0000-0000-000000000001', (select g from ids), '10000000-0000-0000-0000-000000000001', 'Sintrom', '1/2', 'fixed', 24, now(), null) $$, 'añadir una medicina');
select lives_ok($$ insert into public.doses (id, group_id, medicine_id, at, given_by, by_name)
  values ('30000000-0000-0000-0000-000000000001', (select g from ids), '20000000-0000-0000-0000-000000000001', now(), auth.uid(), 'Ana') $$, 'dar una toma');
select throws_ok($$ insert into public.doses (id, group_id, medicine_id, at, given_by, by_name)
  values (gen_random_uuid(), (select g from ids), '20000000-0000-0000-0000-000000000001', now(), '00000000-0000-0000-0000-00000000000b', 'Beto') $$,
  '42501', null, 'no se puede apuntar una toma en nombre de otra persona');
create temp table tok as select public.create_invite((select g from ids)) as t;
grant select on tok to authenticated;
select ok(length((select t from tok)) >= 20, 'el enlace de invitación es largo y difícil de adivinar');

-- ── Caro no es del grupo: no ve nada ni puede tocar nada ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*) from public.groups), 0::bigint, 'quien no es del grupo no lo ve');
select is((select count(*) from public.medicines), 0::bigint, 'ni sus medicinas');
select is((select count(*) from public.doses), 0::bigint, 'ni sus tomas');
select is((select count(*) from public.members), 0::bigint, 'ni quién está');
select is((select count(*) from public.invites), 0::bigint, 'ni sus invitaciones');
select throws_ok($$ insert into public.patients (group_id, name, type, tint) values ((select g from ids), 'Intruso', 'person', 'rose') $$,
  '42501', null, 'no puede añadir personas a un grupo ajeno');
select throws_ok($$ select public.create_invite((select g from ids)) $$, '42501', null, 'no puede crear invitaciones');
with d as (delete from public.doses returning 1) select is((select count(*) from d), 0::bigint, 'no puede borrar tomas ajenas');
select throws_ok($$ select public.ensure_admin((select g from ids)) $$, '42501', null, 'las funciones internas no se pueden llamar');
select is(public.can_listen('grupo:' || (select g from ids)), false, 'no puede escuchar el canal en tiempo real del grupo');
select lives_ok($$ select public.leave_group((select g from ids)) $$, 'salir de un grupo que no es tuyo no hace nada…');
select pg_temp.as_postgres();
select is((select count(*) from public.members where group_id = (select g from ids)), 1::bigint, '…y el grupo sigue igual');
-- Caro tiene su propio grupo con una medicina.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select lives_ok($$ select public.create_group('Lo mío', 'Caro') $$, 'Caro crea su propio grupo');
select lives_ok($$ insert into public.patients (id, group_id, name, type, tint)
  values ('10000000-0000-0000-0000-00000000000c', (select id from public.groups), 'Gato', 'pet', 'rose') $$, 'con una mascota');
select lives_ok($$ insert into public.medicines (id, group_id, patient_id, name, amount, kind, every_hours, starts_at, days)
  values ('20000000-0000-0000-0000-00000000000c', (select id from public.groups), '10000000-0000-0000-0000-00000000000c', 'Gotas', '2', 'asNeeded', 6, now(), 5) $$, 'y una medicina');

-- ── Beto se une con el enlace ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select group_name from public.invite_info((select t from tok))), 'Papás', 'el enlace dice a qué grupo invita');
select lives_ok($$ select public.join_group((select t from tok), 'Beto') $$, 'unirse con el enlace');
select is((select count(*) from public.medicines), 1::bigint, 'ya ve las medicinas del grupo');
select is((select name from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), 'Ana', 've el nombre de los demás miembros');
select is((select count(*) from public.profiles where id = '00000000-0000-0000-0000-00000000000c'), 0::bigint, 'pero no el de quien no comparte grupo');
with d as (delete from public.doses returning 1) select is((select count(*) from d), 0::bigint, 'no puede deshacer una toma que dio otra persona');
select lives_ok($$ update public.medicines set next_at = now() + interval '1 hour', next_set_at = now() $$,
  'cualquier miembro puede cambiar la hora de la próxima');
select lives_ok($$ update public.medicines set stopped_at = now() $$, 'cualquier miembro puede parar una medicina');
select is(public.can_listen('grupo:' || (select g from ids)), true, 'puede escuchar el canal en tiempo real de su grupo');
select is(public.can_listen('otro:' || (select g from ids)), false, 'pero ningún otro canal');
select throws_ok($$ delete from public.medicines $$, '42501', null, 'nadie borra medicinas (ni, con ellas, el historial de otros)');
select throws_ok($$ delete from public.patients $$, '42501', null, 'ni personas');
select throws_ok($$ update public.medicines set group_id = gen_random_uuid() $$, '42501', null, 'una medicina no se puede mover de grupo');
select throws_ok($$ update public.patients set group_id = gen_random_uuid() $$, '42501', null, 'ni una persona');
select throws_ok($$ update public.doses set at = now() $$, '42501', null, 'las tomas no se cambian: se deshacen');
select throws_ok($$ update public.medicines set alternate_with = '20000000-0000-0000-0000-00000000000c' $$, '23503', null,
  'una medicina solo se alterna con otra del mismo grupo');
select lives_ok($$ insert into public.doses (id, group_id, medicine_id, at, given_by, by_name)
  values ('30000000-0000-0000-0000-00000000000b', (select g from ids), '20000000-0000-0000-0000-000000000001', now(), auth.uid(), 'Ana') $$, 'Beto da una toma…');
select is((select by_name from public.doses where id = '30000000-0000-0000-0000-00000000000b'), 'Beto', '…y sale con su nombre aunque la app diga otro');
select throws_ok($$ select public.set_admin((select g from ids), auth.uid(), true) $$, '42501', null, 'sin ser admin no puede hacerse admin');
select throws_ok($$ select public.remove_member((select g from ids), '00000000-0000-0000-0000-00000000000a') $$, '42501', null, 'ni quitar a nadie');
select throws_ok($$ select public.create_invite((select g from ids)) $$, '42501', null, 'sin ser admin no puede invitar');
select throws_ok($$ select public.delete_group((select g from ids)) $$, '42501', null, 'sin ser admin no puede borrar el grupo');

-- ── Ana anula los enlaces: ya no sirven ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ update public.medicines set next_at = now() + interval '2 hours', next_set_at = now() $$, 'un admin también puede cambiar la hora');
select is((select next_set_by from public.medicines), '00000000-0000-0000-0000-00000000000a'::uuid, 'y queda apuntado quién la cambió');
select throws_ok($$ update public.invites set expires_at = now() + interval '1 year' $$, '42501', null, 'ni un admin puede alargar o reactivar un enlace a mano');
select lives_ok($$ select public.revoke_invites((select g from ids)) $$, 'anular los enlaces');
select is((select group_name from public.invite_info((select t from tok))), null, 'un enlace anulado ya no dice a qué grupo invitaba');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$ select public.join_group((select t from tok), 'Caro') $$, 'P0002', null, 'un enlace anulado no deja entrar');

-- ── Dani entra con un enlace nuevo, Ana le quita y no puede volver con el mismo enlace ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table tok2 as select public.create_invite((select g from ids)) as t;
grant select on tok2 to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select lives_ok($$ select public.join_group((select t from tok2), 'Dani') $$, 'Dani entra con el enlace nuevo');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ select public.remove_member((select g from ids), '00000000-0000-0000-0000-00000000000d') $$, 'Ana quita a Dani');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select is((select count(*) from public.medicines), 0::bigint, 'Dani ya no ve nada del grupo');
select throws_ok($$ select public.join_group((select t from tok2), 'Dani') $$, '42501', null, 'y no puede volver a entrar con el mismo enlace');
-- Los enlaces se crean «después» de quitarle (en una transacción, now() no avanza: se adelanta la expulsión).
select pg_temp.as_postgres();
update public.removed_members set removed_at = now() - interval '1 minute';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table tok3 as select public.create_invite((select g from ids)) as t;
grant select on tok3 to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select lives_ok($$ select public.join_group((select t from tok3), 'Dani') $$, 'con un enlace nuevo de un admin, sí puede volver');
select is((select count(*) from public.medicines), 1::bigint, 'y vuelve a ver el grupo');
select lives_ok($$ select public.leave_group((select g from ids)) $$, 'Dani sale por su cuenta');
select pg_temp.as_postgres();
update public.invites set expires_at = now() - interval '1 minute' where token = (select t from tok2);
select is((select valid from public.invite_info((select t from tok2))), false, 'un enlace de hace más de 48 h ya no vale');

-- ── La única admin se quita el permiso: vuelve a serlo quien lleva más tiempo (ella) ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ select public.set_admin((select g from ids), auth.uid(), false) $$, 'la única admin se quita el permiso');
select is((select count(*) from public.members where group_id = (select g from ids) and admin), 1::bigint, 'el grupo nunca se queda sin admin');

-- ── Si sale la única admin, Beto pasa a serlo; si sale el último, el grupo se borra ──
select lives_ok($$ select public.leave_group((select g from ids)) $$, 'salir del grupo');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select admin from public.members where user_id = auth.uid()), true, 'el miembro más antiguo pasa a ser admin');
select lives_ok($$ select public.leave_group((select g from ids)) $$, 'sale el último');
select pg_temp.as_postgres();
select is((select count(*) from public.groups where id = (select g from ids)), 0::bigint, 'un grupo vacío se borra…');
select is((select count(*) from public.patients p where p.group_id = (select g from ids))
  + (select count(*) from public.medicines m where m.group_id = (select g from ids))
  + (select count(*) from public.doses d where d.group_id = (select g from ids))
  + (select count(*) from public.invites i where i.group_id = (select g from ids)), 0::bigint, '…con todos sus datos');
select is((select count(*) from cron.job where jobname = 'borrar-historial-antiguo'), 1::bigint, 'el historial de más de 12 meses se borra cada noche');

-- ── Sin sesión no se ve ni se puede llamar nada ──
select is(has_table_privilege('anon', 'public.groups', 'select'), false, 'sin sesión no se ven los grupos');
select is(has_table_privilege('anon', 'public.doses', 'select'), false, 'ni las tomas');
select is(has_function_privilege('anon', 'public.invite_info(text)', 'execute'), false, 'ni se pueden comprobar enlaces');
select is(has_function_privilege('anon', 'public.create_group(text, text)', 'execute'), false, 'ni crear grupos');
select is(has_function_privilege('anon', 'public.ping()', 'execute') and public.ping() = 'ok', true, 'el despertador diario responde sin sesión (no lee datos)');

select * from finish();
rollback;
