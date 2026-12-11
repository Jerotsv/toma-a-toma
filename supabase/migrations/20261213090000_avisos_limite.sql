-- Avisos: como mucho 10 móviles por persona.
-- Cada minuto, la función de avisos lee todos los móviles apuntados y manda un aviso a cada uno. Sin límite,
-- una sola sesión podía apuntar miles de direcciones y hacer que la función no llegara a tiempo para nadie.
-- Al apuntar uno nuevo (o volver a apuntar uno que ya estaba), se olvidan los más antiguos de esa persona.
-- La fecha de cada móvil pasa a ser la última vez que se apuntó (la app lo hace al abrirse), así se
-- olvidan primero los que ya no se usan.

create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text, p_lang text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'Sin sesión' using errcode = '42501'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, lang)
  values (p_endpoint, (select auth.uid()), p_p256dh, p_auth, p_lang)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, created_at = now();
  -- El que se acaba de apuntar se queda siempre; de los demás, los 9 más recientes.
  delete from public.push_subscriptions
  where user_id = (select auth.uid()) and endpoint in (
    select endpoint from public.push_subscriptions where user_id = (select auth.uid()) and endpoint <> p_endpoint
    order by created_at desc, endpoint offset 9
  );
end $$;

-- En producción, cambiar una función no cambia sus permisos, pero se repiten por si acaso: solo con sesión.
revoke execute on function public.save_push(text, text, text, text) from public, anon;
grant execute on function public.save_push(text, text, text, text) to authenticated;
