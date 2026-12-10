-- Cualquier miembro del grupo puede cambiar la hora de la próxima toma (antes, solo los administradores).
-- Quién puede tocar una medicina ya lo deciden las reglas de la tabla (solo los miembros de su grupo);
-- aquí solo se apunta quién hizo el cambio, para que quede a la vista, y se impide mover una medicina de grupo.
create or replace function public.check_next_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.next_at is null then new.next_set_at := null; end if;
    new.next_set_by := case when new.next_at is null then null else (select auth.uid()) end;
    return new;
  end if;
  if (new.next_at, new.next_set_at, new.next_set_by) is distinct from (old.next_at, old.next_set_at, old.next_set_by) then
    new.next_set_by := case when new.next_at is null then null else (select auth.uid()) end;
  end if;
  if new.group_id <> old.group_id or new.patient_id <> old.patient_id then
    raise exception 'Una medicina no se puede mover de grupo' using errcode = '42501';
  end if;
  return new;
end $$;
