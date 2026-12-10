-- Las funciones de activar y quitar avisos solo se pueden llamar con sesión.
-- En el proyecto publicado, las funciones nuevas nacen abiertas a todos (PUBLIC): hay que cerrarlas una a una.
-- Sin sesión tampoco hacían nada (save_push dice «Sin sesión» y delete_push no borra nada), pero así ni lo intentan.
revoke execute on function public.save_push(text, text, text, text), public.delete_push(text) from public, anon;
grant execute on function public.save_push(text, text, text, text), public.delete_push(text) to authenticated;
