-- Toma a toma: grupos privados por invitación, con sus personas o mascotas, medicinas y tomas.
--
-- Reglas de seguridad (RLS): cada persona solo ve y cambia los datos de los grupos a los que pertenece.
-- Las operaciones delicadas (crear grupo, invitar, unirse, salir, cambiar administradores) solo se
-- pueden hacer con las funciones de abajo, que comprueban los permisos antes de tocar nada.
-- Se entra sin registro (usuarios anónimos de Supabase Auth); el correo es opcional, para recuperar.

-- ─── Tablas ──────────────────────────────────────────────────────────────────────────────────────

-- Tu nombre en la app (uno para todos tus grupos).
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30)
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now()
);

create table public.members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  admin boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index members_user_idx on public.members (user_id);

-- Quien toma la medicina: no es un usuario de la app.
create table public.patients (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  type text not null check (type in ('person', 'pet')),
  tint text not null check (tint in ('rose', 'butter', 'aqua', 'peach', 'lilac', 'mint')),
  created_at timestamptz not null default now(),
  unique (id, group_id)
);

create table public.medicines (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  patient_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  amount text not null check (char_length(btrim(amount)) between 1 and 30),
  kind text not null check (kind in ('fixed', 'asNeeded')),
  every_hours numeric not null check (every_hours > 0 and every_hours <= 168),
  max_per_day int check (max_per_day between 1 and 24),
  starts_at timestamptz not null,
  days int check (days between 1 and 3650),
  alternate_with uuid references public.medicines (id) on delete set null,
  next_at timestamptz,
  next_set_at timestamptz,
  next_set_by uuid references auth.users (id) on delete set null,
  stopped_at timestamptz,
  created_at timestamptz not null default now(),
  -- La persona tiene que ser del mismo grupo que la medicina.
  foreign key (patient_id, group_id) references public.patients (id, group_id) on delete cascade,
  unique (id, group_id)
);
create index medicines_group_idx on public.medicines (group_id);

create table public.doses (
  -- El id lo pone el móvil: así una toma dada sin conexión no se duplica al reenviarla.
  id uuid primary key,
  group_id uuid not null references public.groups (id) on delete cascade,
  medicine_id uuid not null,
  at timestamptz not null,
  given_by uuid references auth.users (id) on delete set null,
  -- El nombre de quien la dio en ese momento (si luego sale del grupo, sigue en el historial).
  by_name text not null check (char_length(by_name) between 1 and 30),
  early boolean not null default false,
  logged_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (medicine_id, group_id) references public.medicines (id, group_id) on delete cascade
);
create index doses_group_at_idx on public.doses (group_id, at desc);

-- Enlaces de invitación: valen 48 h, para varias personas, y un administrador los puede anular.
create table public.invites (
  token text primary key default translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_'),
  group_id uuid not null references public.groups (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '48 hours',
  revoked_at timestamptz
);
create index invites_group_idx on public.invites (group_id);

-- ─── Permisos ────────────────────────────────────────────────────────────────────────────────────

create function public.is_member(g uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.members where group_id = g and user_id = (select auth.uid())) $$;

create function public.is_admin(g uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.members where group_id = g and user_id = (select auth.uid()) and admin) $$;

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.members enable row level security;
alter table public.patients enable row level security;
alter table public.medicines enable row level security;
alter table public.doses enable row level security;
alter table public.invites enable row level security;

-- Perfiles: el tuyo y los de quien comparte grupo contigo.
create policy "ver perfiles de mis grupos" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or exists (
    select 1 from public.members a join public.members b on a.group_id = b.group_id
    where a.user_id = (select auth.uid()) and b.user_id = profiles.id));
create policy "crear mi perfil" on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy "cambiar mi perfil" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Grupos y miembros: se ven si eres miembro. Crear, unirse, salir y cambiar admins: solo con funciones.
create policy "ver mis grupos" on public.groups for select to authenticated using (public.is_member(id));
create policy "renombrar si soy admin" on public.groups for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));
create policy "ver miembros de mis grupos" on public.members for select to authenticated using (public.is_member(group_id));

-- Personas, medicinas y tomas: cualquier miembro del grupo.
create policy "miembros: personas" on public.patients for all to authenticated
  using (public.is_member(group_id)) with check (public.is_member(group_id));
create policy "miembros: medicinas" on public.medicines for all to authenticated
  using (public.is_member(group_id)) with check (public.is_member(group_id));
create policy "miembros: ver tomas" on public.doses for select to authenticated using (public.is_member(group_id));
-- Una toma siempre la da quien está conectado (no se puede apuntar en nombre de otro).
create policy "miembros: dar tomas" on public.doses for insert to authenticated
  with check (public.is_member(group_id) and given_by = (select auth.uid()));
-- Deshacer: cada uno solo borra las tomas que ha dado él.
create policy "deshacer mis tomas" on public.doses for delete to authenticated
  using (public.is_member(group_id) and given_by = (select auth.uid()));

-- Invitaciones: las ven y anulan los administradores.
create policy "admins: ver invitaciones" on public.invites for select to authenticated using (public.is_admin(group_id));
create policy "admins: anular invitaciones" on public.invites for update to authenticated
  using (public.is_admin(group_id)) with check (public.is_admin(group_id));

-- Solo un administrador puede cambiar la hora de la próxima toma.
create function public.check_next_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.next_at is not null and not public.is_admin(new.group_id) then new.next_at := null; new.next_set_at := null; end if;
    new.next_set_by := case when new.next_at is null then null else (select auth.uid()) end;
    return new;
  end if;
  if (new.next_at, new.next_set_at, new.next_set_by) is distinct from (old.next_at, old.next_set_at, old.next_set_by) then
    if not public.is_admin(new.group_id) then
      raise exception 'Solo los administradores pueden cambiar la hora de la próxima toma' using errcode = '42501';
    end if;
    new.next_set_by := (select auth.uid());
  end if;
  if new.group_id <> old.group_id or new.patient_id <> old.patient_id then
    raise exception 'Una medicina no se puede mover de grupo' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger medicines_next_change before insert or update on public.medicines
  for each row execute function public.check_next_change();

-- ─── Funciones ───────────────────────────────────────────────────────────────────────────────────

create function public.set_my_name(p_name text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'Sin sesión' using errcode = '42501'; end if;
  insert into public.profiles (id, name) values ((select auth.uid()), btrim(p_name))
  on conflict (id) do update set name = excluded.name;
end $$;

create function public.create_group(p_name text, p_my_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare g uuid;
begin
  perform public.set_my_name(p_my_name);
  insert into public.groups (name) values (btrim(p_name)) returning id into g;
  insert into public.members (group_id, user_id, admin) values (g, (select auth.uid()), true);
  return g;
end $$;

create function public.create_invite(p_group uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare tok text;
begin
  if not public.is_admin(p_group) then raise exception 'Solo los administradores pueden invitar' using errcode = '42501'; end if;
  insert into public.invites (group_id, created_by) values (p_group, (select auth.uid())) returning token into tok;
  return tok;
end $$;

create function public.revoke_invites(p_group uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin(p_group) then raise exception 'Solo los administradores' using errcode = '42501'; end if;
  update public.invites set revoked_at = now() where group_id = p_group and revoked_at is null;
end $$;

-- Antes de unirse: a qué grupo invita el enlace (solo el nombre) y si sigue valiendo.
create function public.invite_info(p_token text) returns table (group_name text, valid boolean, already_member boolean)
language sql stable security definer set search_path = ''
as $$
  select g.name, i.revoked_at is null and i.expires_at > now(), public.is_member(g.id)
  from public.invites i join public.groups g on g.id = i.group_id
  where i.token = p_token
$$;

create function public.join_group(p_token text, p_my_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare g uuid;
begin
  select group_id into g from public.invites
  where token = p_token and revoked_at is null and expires_at > now();
  if g is null then raise exception 'El enlace ha caducado o lo han anulado' using errcode = 'P0002'; end if;
  perform public.set_my_name(p_my_name);
  insert into public.members (group_id, user_id) values (g, (select auth.uid())) on conflict do nothing;
  return g;
end $$;

-- Si un grupo se queda sin administradores, pasa a serlo quien lleva más tiempo. Si se queda vacío, se borra.
create function public.ensure_admin(p_group uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.members where group_id = p_group) then
    delete from public.groups where id = p_group;
  elsif not exists (select 1 from public.members where group_id = p_group and admin) then
    update public.members set admin = true
    where (group_id, user_id) = (select group_id, user_id from public.members where group_id = p_group order by joined_at, user_id limit 1);
  end if;
end $$;

create function public.leave_group(p_group uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.members where group_id = p_group and user_id = (select auth.uid());
  perform public.ensure_admin(p_group);
end $$;

create function public.remove_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin(p_group) then raise exception 'Solo los administradores' using errcode = '42501'; end if;
  if p_user = (select auth.uid()) then raise exception 'Para salir tú, usa «Salir del grupo»' using errcode = '22023'; end if;
  delete from public.members where group_id = p_group and user_id = p_user;
end $$;

create function public.set_admin(p_group uuid, p_user uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin(p_group) then raise exception 'Solo los administradores' using errcode = '42501'; end if;
  update public.members set admin = p_admin where group_id = p_group and user_id = p_user;
  perform public.ensure_admin(p_group);
end $$;

create function public.delete_group(p_group uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin(p_group) then raise exception 'Solo los administradores pueden borrar el grupo' using errcode = '42501'; end if;
  delete from public.groups where id = p_group;
end $$;

-- Sin sesión no se ve ni se ejecuta nada. Con sesión, solo estas funciones (las internas, no).
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, authenticated, public;
grant execute on function
  public.is_member(uuid), public.is_admin(uuid), public.set_my_name(text), public.create_group(text, text),
  public.create_invite(uuid), public.revoke_invites(uuid), public.invite_info(text), public.join_group(text, text),
  public.leave_group(uuid), public.remove_member(uuid, uuid), public.set_admin(uuid, uuid, boolean), public.delete_group(uuid)
  to authenticated;

-- ─── Tiempo real e historial ─────────────────────────────────────────────────────────────────────

-- Los cambios llegan al momento a los demás móviles del grupo (respetando las reglas de arriba).
alter publication supabase_realtime add table public.groups, public.members, public.patients, public.medicines, public.doses;

-- El historial se guarda 12 meses: cada noche se borra lo anterior (son datos de salud).
create extension if not exists pg_cron;
select cron.schedule('borrar-historial-antiguo', '30 3 * * *', $$delete from public.doses where at < now() - interval '365 days'$$);
