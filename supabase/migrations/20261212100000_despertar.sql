-- «Despertador» para el plan gratis de Supabase, que pausa el proyecto tras 7 días sin uso.
-- Una tarea diaria de GitHub (.github/workflows/despertar.yml) la llama sin sesión.
-- Solo responde «ok»: no lee ni escribe ningún dato.
create or replace function public.ping() returns text
language sql stable set search_path = ''
as $$ select 'ok'::text $$;

grant execute on function public.ping() to anon, authenticated;
