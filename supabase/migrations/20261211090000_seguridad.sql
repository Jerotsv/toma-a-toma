-- Toma a toma: segunda revisión de seguridad.
--
-- 1. Quien es expulsado de un grupo no puede volver a entrar con un enlace de antes (sí con uno nuevo).
-- 2. El grupo nunca se queda sin administrador, aunque dos personas salgan a la vez (se bloquea el grupo).
-- 3. Tiempo real privado: cada grupo tiene su propio canal y solo lo escuchan sus miembros
--    (antes, los borrados llegaban a todos los conectados con el identificador de la fila).
-- 4. Las invitaciones solo se crean y anulan con sus funciones (nadie las puede reactivar ni alargar).
-- 5. Nadie borra personas ni medicinas (ni, con ellas, el historial de otros): se paran.
-- 6. Una medicina solo se alterna con otra del mismo grupo.
-- 7. Solo se pueden cambiar las columnas que la app cambia (ni el grupo, ni el id, ni las fechas de alta).
-- 8. El nombre que sale en cada toma es siempre el del perfil de quien la da.
-- 9. Detalles: salir de un grupo que no es tuyo no hace nada, un enlace caducado no dice el nombre del
--    grupo, y las funciones nuevas no se pueden llamar sin permiso expreso.
-- 10. Índices para que borrar y comprobar permisos siga siendo rápido con años de historial.

-- ─── 1. Expulsados ───────────────────────────────────────────────────────────────────────────────

create table public.removed_members (
  -- Si te quitan otra vez, se actualiza la fecha.
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  removed_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.removed_members enable row level security;
-- Sin políticas: solo lo leen y escriben las funciones de abajo.

-- ─── 2. Siempre hay un administrador ─────────────────────────────────────────────────────────────

-- Bloquea el grupo mientras se cambian sus miembros: las operaciones de un mismo grupo van de una en una.
create function public.lock_group(p_group uuid) returns boolean
language sql security definer set search_path = ''
as $$ select exists (select 1 from public.groups where id = p_group for update) $$;

create or replace function public.leave_group(p_group uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.lock_group(p_group) then return; end if;
  delete from public.members where group_id = p_group and user_id = (select auth.uid());
  if not found then return; end if;
  perform public.ensure_admin(p_group);
end $$;

create or replace function public.remove_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.lock_group(p_group);
  if not public.is_admin(p_group) then raise exception 'Solo los administradores' using errcode = '42501'; end if;
  if p_user = (select auth.uid()) then raise exception 'Para salir tú, usa «Salir del grupo»' using errcode = '22023'; end if;
  delete from public.members where group_id = p_group and user_id = p_user;
  if found then
    insert into public.removed_members (group_id, user_id) values (p_group, p_user)
    on conflict (group_id, user_id) do update set removed_at = now();
  end if;
  perform public.ensure_admin(p_group);
end $$;

create or replace function public.set_admin(p_group uuid, p_user uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.lock_group(p_group);
  if not public.is_admin(p_group) then raise exception 'Solo los administradores' using errcode = '42501'; end if;
  update public.members set admin = p_admin where group_id = p_group and user_id = p_user;
  perform public.ensure_admin(p_group);
end $$;

create or replace function public.join_group(p_token text, p_my_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare g uuid; made timestamptz;
begin
  -- «for share»: si alguien anula el enlace a la vez, una de las dos cosas espera a la otra.
  select group_id, created_at into g, made from public.invites
  where token = p_token and revoked_at is null and expires_at > now()
  for share;
  if g is null then raise exception 'El enlace ha caducado o lo han anulado' using errcode = 'P0002'; end if;
  -- Te quitaron después de crearse este enlace: con él no se vuelve (con uno nuevo, sí).
  if exists (select 1 from public.removed_members where group_id = g and user_id = (select auth.uid()) and removed_at >= made) then
    raise exception 'Te han quitado de este grupo: pide a un administrador que te vuelva a añadir' using errcode = '42501';
  end if;
  perform public.lock_group(g);
  perform public.set_my_name(p_my_name);
  insert into public.members (group_id, user_id) values (g, (select auth.uid())) on conflict do nothing;
  return g;
end $$;

-- Si se borra una cuenta (desde el panel de Supabase), sus grupos siguen teniendo administrador.
create function public.members_after_delete() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Si se está borrando el grupo entero, no hay nada que arreglar.
  if exists (select 1 from public.groups where id = old.group_id) then
    perform public.ensure_admin(old.group_id);
  end if;
  return null;
end $$;
create trigger members_after_delete after delete on public.members
  for each row execute function public.members_after_delete();

-- ─── 3. Tiempo real privado por grupo ────────────────────────────────────────────────────────────

-- Se deja de publicar cada fila (los borrados llegaban a todos los conectados).
alter publication supabase_realtime drop table public.groups, public.members, public.patients, public.medicines, public.doses;

-- En su lugar, cada cambio avisa en el canal privado del grupo («grupo:<id>»), sin datos: la app vuelve a cargar.
create function public.notify_group() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare g uuid;
begin
  if tg_table_name = 'groups' then g := coalesce(new.id, old.id);
  else g := coalesce(new.group_id, old.group_id);
  end if;
  perform realtime.send('{}'::jsonb, 'cambio', 'grupo:' || g::text, true);
  return null;
end $$;
create trigger groups_notify after insert or update or delete on public.groups for each row execute function public.notify_group();
create trigger members_notify after insert or update or delete on public.members for each row execute function public.notify_group();
create trigger patients_notify after insert or update or delete on public.patients for each row execute function public.notify_group();
create trigger medicines_notify after insert or update or delete on public.medicines for each row execute function public.notify_group();
create trigger doses_notify after insert or update or delete on public.doses for each row execute function public.notify_group();

-- Solo los miembros pueden escuchar el canal de su grupo (y nadie puede emitir en él desde la app).
create function public.can_listen(p_topic text) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_topic !~ '^grupo:[0-9a-f-]{36}$' then return false; end if;
  return public.is_member(substr(p_topic, 7)::uuid);
end $$;
create policy "escuchar el canal de mis grupos" on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and public.can_listen((select realtime.topic())));

-- ─── 4. Invitaciones: solo con sus funciones ─────────────────────────────────────────────────────

drop policy "admins: anular invitaciones" on public.invites;
revoke insert, update, delete on public.invites from authenticated;

-- Un enlace caducado o anulado no dice a qué grupo invitaba.
create or replace function public.invite_info(p_token text) returns table (group_name text, valid boolean, already_member boolean)
language sql stable security definer set search_path = ''
as $$
  select case when i.revoked_at is null and i.expires_at > now() then g.name end,
         i.revoked_at is null and i.expires_at > now(),
         public.is_member(g.id)
  from public.invites i join public.groups g on g.id = i.group_id
  where i.token = p_token
$$;

-- ─── 5. Personas y medicinas: se añaden, se cambian y se paran, pero no se borran ────────────────

drop policy "miembros: personas" on public.patients;
drop policy "miembros: medicinas" on public.medicines;
create policy "miembros: ver personas" on public.patients for select to authenticated using (public.is_member(group_id));
create policy "miembros: añadir personas" on public.patients for insert to authenticated with check (public.is_member(group_id));
create policy "miembros: cambiar personas" on public.patients for update to authenticated
  using (public.is_member(group_id)) with check (public.is_member(group_id));
create policy "miembros: ver medicinas" on public.medicines for select to authenticated using (public.is_member(group_id));
create policy "miembros: añadir medicinas" on public.medicines for insert to authenticated with check (public.is_member(group_id));
create policy "miembros: cambiar medicinas" on public.medicines for update to authenticated
  using (public.is_member(group_id)) with check (public.is_member(group_id));
revoke delete on public.patients, public.medicines from authenticated;

-- ─── 6. Alternar solo con una medicina del mismo grupo ───────────────────────────────────────────

alter table public.medicines drop constraint medicines_alternate_with_fkey;
alter table public.medicines add constraint medicines_alternate_same_group
  foreign key (alternate_with, group_id) references public.medicines (id, group_id) on delete set null (alternate_with);

-- ─── 7. Solo las columnas que cambia la app ──────────────────────────────────────────────────────

revoke update on public.patients, public.medicines, public.groups, public.profiles from authenticated;
grant update (name, type, tint) on public.patients to authenticated;
grant update (name, amount, every_hours, max_per_day, days, alternate_with, next_at, next_set_at, stopped_at) on public.medicines to authenticated;
grant update (name) on public.groups to authenticated;
grant update (name) on public.profiles to authenticated;
-- Las tomas no se cambian: se deshacen (se borran) y se vuelven a dar.
revoke update on public.doses from authenticated;

-- ─── 8. El nombre de cada toma sale del perfil ───────────────────────────────────────────────────

create function public.dose_by_name() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.by_name := coalesce((select name from public.profiles where id = new.given_by), new.by_name);
  return new;
end $$;
create trigger doses_by_name before insert on public.doses for each row execute function public.dose_by_name();

-- ─── 9. Permisos de las funciones ────────────────────────────────────────────────────────────────

-- Las funciones que se creen a partir de ahora no se pueden llamar si no se da permiso expreso.
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;
revoke execute on all functions in schema public from anon, authenticated, public;
grant execute on function
  public.is_member(uuid), public.is_admin(uuid), public.can_listen(text), public.set_my_name(text), public.create_group(text, text),
  public.create_invite(uuid), public.revoke_invites(uuid), public.invite_info(text), public.join_group(text, text),
  public.leave_group(uuid), public.remove_member(uuid, uuid), public.set_admin(uuid, uuid, boolean), public.delete_group(uuid)
  to authenticated;

-- ─── 10. Índices ─────────────────────────────────────────────────────────────────────────────────

create index doses_medicine_idx on public.doses (medicine_id, group_id);
create index doses_at_idx on public.doses (at);
create index doses_given_by_idx on public.doses (given_by);
create index medicines_patient_idx on public.medicines (patient_id, group_id);
create index medicines_alternate_idx on public.medicines (alternate_with);
create index medicines_next_set_by_idx on public.medicines (next_set_by);
create index patients_group_idx on public.patients (group_id);
create index invites_created_by_idx on public.invites (created_by);
