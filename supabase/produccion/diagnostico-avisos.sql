-- Diagnóstico de los avisos. Solo lee: no cambia nada y no enseña datos personales.
select 'móviles con avisos' as que,
       count(*)::text || ' (' || coalesce(string_agg(distinct split_part(endpoint, '/', 3), ', '), '-') || ')' as valor
  from public.push_subscriptions
union all
select 'avisos mandados (30 min)',
       count(*)::text || ' ' || coalesce(string_agg(split_part(ref, ':', 1) || ' ' || to_char(sent_at at time zone 'Europe/Madrid', 'HH24:MI'), ', '), '')
  from public.notices_sent where sent_at > now() - interval '30 minutes'
union all
select 'medicinas fijas: próxima cambiada a mano (hora de España)',
       coalesce(string_agg(m.name || ' ' || coalesce(to_char(m.next_at at time zone 'Europe/Madrid', 'HH24:MI') || '', 'según la última toma'), ', '), '-')
  from public.medicines m where m.stopped_at is null and m.kind = 'fixed'
union all
(select 'respuesta ' || to_char(created at time zone 'Europe/Madrid', 'HH24:MI:SS'), status_code::text || ' ' || left(coalesce(content, error_msg, ''), 200)
   from net._http_response order by created desc limit 5);
