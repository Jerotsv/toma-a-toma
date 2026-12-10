-- Pruebas de los avisos: cada uno activa y elige sus avisos, nadie ve los de otros, y solo el reloj del
-- servidor (con la clave del Vault) puede pedir que se manden.
-- Ana y Beto están en «Casa»; Caro no.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-00000000000a', null, true),
  ('00000000-0000-0000-0000-00000000000b', null, true),
  ('00000000-0000-0000-0000-00000000000c', null, true);

create function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.as_role(r text) returns void language sql as $$
  select set_config('role', r, true), set_config('request.jwt.claims', '', true)
$$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table ids as select public.create_group('Casa', 'Ana') as g;
grant select on ids to authenticated, service_role;
create temp table tok as select public.create_invite((select g from ids)) as t;
grant select on tok to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.join_group((select t from tok), 'Beto');

-- ── Activar los avisos en un móvil ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ select public.save_push('https://push.example/ana', 'clave-p256dh', 'clave-auth', 'es') $$, 'Ana activa los avisos en su móvil');
select lives_ok($$ select public.save_push('https://push.example/ana', 'clave-p256dh', 'clave-auth', 'en') $$, 'y puede cambiar su idioma');
select throws_ok($$ select public.save_push('http://push.example/x', 'a', 'b', 'es') $$, '23514', null, 'solo direcciones seguras (https)');
select throws_ok($$ select public.save_push('https://push.example/x', 'a', 'b', 'fr') $$, '23514', null, 'y solo en español o inglés');
select throws_ok($$ select * from public.push_subscriptions $$, '42501', null, 'nadie lee la lista de móviles, ni los suyos');

-- Beto se queda el móvil de Ana (otra sesión en el mismo navegador): pasa a ser suyo.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.save_push('https://push.example/ana', 'clave-p256dh', 'clave-auth', 'es');
select public.delete_push('https://push.example/otro');
select pg_temp.as_role('postgres');
select is((select user_id from public.push_subscriptions where endpoint = 'https://push.example/ana'), '00000000-0000-0000-0000-00000000000b'::uuid,
  'un móvil que cambia de sesión pasa a la sesión nueva');

-- Caro no puede quitarle los avisos a Beto.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.delete_push('https://push.example/ana');
select pg_temp.as_role('postgres');
select is((select count(*) from public.push_subscriptions), 1::bigint, 'nadie quita los avisos del móvil de otro');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.delete_push('https://push.example/ana');
select pg_temp.as_role('postgres');
select is((select count(*) from public.push_subscriptions), 0::bigint, 'cada uno puede quitar los suyos');

-- ── Elegir avisos por grupo y horas de silencio ──
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ insert into public.notify_prefs (group_id, due, given) values ((select g from ids), true, true) $$, 'Ana pide enterarse de las tomas que dan otros en «Casa»');
select lives_ok($$ insert into public.notify_settings (quiet_from, quiet_to, tz) values ('23:00', '07:00', 'Europe/Madrid') $$, 'y pone horas de silencio');
select throws_ok($$ update public.notify_settings set quiet_to = null $$, '23514', null, 'las horas de silencio van siempre con principio y fin');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$ insert into public.notify_prefs (group_id, due, given) values ((select g from ids), true, true) $$, '42501', null, 'quien no es del grupo no puede pedir sus avisos');
select is((select count(*) from public.notify_prefs), 0::bigint, 'ni ver lo que han elegido los demás');
select is((select count(*) from public.notify_settings), 0::bigint, 'ni sus horas de silencio');
select throws_ok($$ insert into public.notify_prefs (user_id, group_id) values ('00000000-0000-0000-0000-00000000000b', gen_random_uuid()) $$, '42501', null, 'ni elegir por otra persona');

-- ── Solo el reloj del servidor puede pedir los avisos ──
select pg_temp.as_role('postgres');
select vault.create_secret(repeat('x', 40), 'avisos_clave');
select pg_temp.as_role('service_role');
select is(public.avisos_clave_ok(repeat('x', 40)), true, 'con la clave del Vault, sí');
select is(public.avisos_clave_ok(repeat('y', 40)), false, 'con otra, no');
select is(public.avisos_clave_ok(null), false, 'ni sin clave');
select is(has_function_privilege('authenticated', 'public.avisos_clave_ok(text)', 'execute'), false, 'los usuarios no pueden ni probar claves');
select is(has_table_privilege('anon', 'public.notify_prefs', 'select'), false, 'y sin sesión no se ve nada de los avisos');
select is(has_function_privilege('anon', 'public.save_push(text, text, text, text)', 'execute') or has_function_privilege('anon', 'public.delete_push(text)', 'execute'), false, 'ni se pueden activar o quitar avisos');

select * from finish();
rollback;
