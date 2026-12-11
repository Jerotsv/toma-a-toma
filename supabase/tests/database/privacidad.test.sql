-- Privacidad: consentimiento, «Borrar mis datos» y borrado de lo que lleva 12 meses parado.
-- Ana (admin) y Beto están en «Casa». Caro está sola en «Piso».
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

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

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table ids as select public.create_group('Casa', 'Ana') as g;
grant select on ids to authenticated;
create temp table tok as select public.create_invite((select g from ids)) as t;
grant select on tok to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.join_group((select t from tok), 'Beto');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
create temp table piso as select public.create_group('Piso', 'Caro') as g;
grant select on piso to authenticated;

-- Una persona, una medicina y una toma dada por Ana.
select pg_temp.as_postgres();
insert into public.patients (id, group_id, name, type, tint) values ('00000000-0000-0000-0000-0000000000f1', (select g from ids), 'Lucía', 'person', 'rose');
insert into public.medicines (id, group_id, patient_id, name, amount, kind, every_hours, starts_at)
  values ('00000000-0000-0000-0000-0000000000e1', (select g from ids), '00000000-0000-0000-0000-0000000000f1', 'Amoxicilina', '5 ml', 'fixed', 8, now());
insert into public.doses (id, group_id, medicine_id, at, given_by, by_name)
  values ('00000000-0000-0000-0000-0000000000d1', (select g from ids), '00000000-0000-0000-0000-0000000000e1', now(), '00000000-0000-0000-0000-00000000000a', 'x');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.save_push('https://push.example/ana', 'clave-p256dh', 'clave-auth', 'es');

-- ── Consentimiento ──
select pg_temp.as_postgres();
select isnt((select consented_at from public.members where user_id = '00000000-0000-0000-0000-00000000000a'), null, 'al crear un grupo queda la fecha en que se aceptó');
select isnt((select consented_at from public.members where user_id = '00000000-0000-0000-0000-00000000000b'), null, 'y al unirse también');

-- ── Borrar mis datos ──
select is(has_function_privilege('anon', 'public.delete_my_data()', 'execute'), false, 'sin sesión no se puede llamar');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ select public.delete_my_data() $$, 'Ana borra sus datos');
select pg_temp.as_postgres();
select is((select count(*)::int from auth.users where id = '00000000-0000-0000-0000-00000000000a'), 0, 'su usuario ya no existe');
select is((select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), 0, 'ni su nombre');
select is((select count(*)::int from public.push_subscriptions where user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'ni sus móviles con avisos');
select is((select by_name from public.doses where id = '00000000-0000-0000-0000-0000000000d1'), 'Antiguo miembro', 'en el historial su nombre pasa a «Antiguo miembro»');
select is((select admin from public.members where user_id = '00000000-0000-0000-0000-00000000000b'), true, 'Beto pasa a ser admin: el grupo sigue');
select is((select count(*)::int from public.medicines where group_id = (select g from ids)), 1, 'y las medicinas del grupo siguen ahí');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.delete_my_data();
select pg_temp.as_postgres();
select is((select count(*)::int from public.groups where id = (select g from piso)), 0, 'si era la única del grupo, el grupo se borra');

-- ── Lo que lleva 12 meses parado ──
insert into auth.users (id, email, is_anonymous, created_at) values
  ('00000000-0000-0000-0000-0000000000aa', null, true, now() - interval '13 months'),
  ('00000000-0000-0000-0000-0000000000bb', null, true, now() - interval '1 month');
insert into public.groups (id, name, created_at) values ('00000000-0000-0000-0000-0000000000c9', 'Viejo', now() - interval '13 months');
update public.groups set created_at = now() - interval '13 months' where id = (select g from ids);
select public.olvidar_lo_parado();
select is((select count(*)::int from public.groups where id = '00000000-0000-0000-0000-0000000000c9'), 0, 'un grupo sin uso en 12 meses se borra');
select is((select count(*)::int from public.groups where id = (select g from ids)), 1, 'uno antiguo pero con tomas recientes, no');
select is((select array_agg(id order by id) from auth.users where id in ('00000000-0000-0000-0000-0000000000aa', '00000000-0000-0000-0000-0000000000bb')),
  array['00000000-0000-0000-0000-0000000000bb'::uuid], 'una sesión sin grupos que no ha entrado en 12 meses se borra; una reciente, no');

select * from finish();
rollback;
