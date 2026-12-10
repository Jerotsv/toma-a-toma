-- Pruebas de las reglas de seguridad con usuarios simulados: Ana (crea el grupo), Beto (se une con el
-- enlace) y Caro (no es del grupo). `npm run test:db` (necesita Docker); en GitHub Actions, en cada cambio.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-00000000000a', null, true),
  ('00000000-0000-0000-0000-00000000000b', null, true),
  ('00000000-0000-0000-0000-00000000000c', null, true);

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

-- ── Beto se une con el enlace ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select group_name from public.invite_info((select t from tok))), 'Papás', 'el enlace dice a qué grupo invita');
select lives_ok($$ select public.join_group((select t from tok), 'Beto') $$, 'unirse con el enlace');
select is((select count(*) from public.medicines), 1::bigint, 'ya ve las medicinas del grupo');
select is((select name from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), 'Ana', 've el nombre de los demás miembros');
with d as (delete from public.doses returning 1) select is((select count(*) from d), 0::bigint, 'no puede deshacer una toma que dio otra persona');
select throws_ok($$ update public.medicines set next_at = now() + interval '1 hour', next_set_at = now() $$,
  '42501', null, 'sin ser admin no puede cambiar la hora de la próxima');
select lives_ok($$ update public.medicines set stopped_at = now() $$, 'cualquier miembro puede parar una medicina');
select throws_ok($$ select public.create_invite((select g from ids)) $$, '42501', null, 'sin ser admin no puede invitar');
select throws_ok($$ select public.delete_group((select g from ids)) $$, '42501', null, 'sin ser admin no puede borrar el grupo');

-- ── Ana anula los enlaces: ya no sirven ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ update public.medicines set next_at = now() + interval '1 hour', next_set_at = now() $$, 'un admin sí puede cambiar la hora');
select is((select next_set_by from public.medicines), '00000000-0000-0000-0000-00000000000a'::uuid, 'y queda apuntado quién la cambió');
select lives_ok($$ select public.revoke_invites((select g from ids)) $$, 'anular los enlaces');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$ select public.join_group((select t from tok), 'Caro') $$, 'P0002', null, 'un enlace anulado no deja entrar');

-- ── Si sale la única admin, Beto pasa a serlo; si sale el último, el grupo se borra ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ select public.leave_group((select g from ids)) $$, 'salir del grupo');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select is((select admin from public.members where user_id = auth.uid()), true, 'el miembro más antiguo pasa a ser admin');
select lives_ok($$ select public.leave_group((select g from ids)) $$, 'sale el último');
select pg_temp.as_postgres();
select is((select count(*) from public.groups), 0::bigint, 'un grupo vacío se borra con todos sus datos');

select * from finish();
rollback;
