-- =====================================================================
-- Migración: Fechas especiales (2) — banners propios y logo por fecha
-- ---------------------------------------------------------------------
-- 1. banners.theme_key: null = banner de SIEMPRE; con una key
--    ("navidad", "black-friday"…) = banner de ESA fecha especial. Mientras
--    la fecha se ve en la tienda, el inicio muestra sus banners en lugar
--    de los de siempre (si tiene alguno activo). Los banners de una fecha
--    no tienen fechas propias: usan las de la fecha especial.
-- 2. Hasta 5 banners por lista (antes 3 en total): el orden (position
--    1..5) se cuenta por separado en cada lista (theme_key). Los triggers
--    y move_banner() pasan a trabajar dentro de la misma lista.
-- 3. seasonal_themes.logo_path: logo especial de la fecha (encabezado,
--    menú y pie de la tienda). Se guarda con save_seasonal_theme(), que
--    suma el parámetro p_logo_path.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1 y 2. Banners por lista, hasta 5
-- ---------------------------------------------------------------------
alter table public.banners
  add column theme_key text check (theme_key is null or theme_key ~ '^[a-z0-9-]{2,40}$');

alter table public.banners
  add constraint banners_theme_no_dates check (theme_key is null or (starts_at is null and ends_at is null));

comment on column public.banners.theme_key is
  'null = banner de siempre; una key de seasonal_themes = banner de esa fecha especial (sin fechas propias).';

alter table public.banners
  drop constraint banners_position_range,
  drop constraint banners_position_unique;

alter table public.banners
  add constraint banners_position_range check (position between 1 and 5),
  -- nulls not distinct: los de siempre (theme_key null) también son UNA lista.
  add constraint banners_position_unique unique nulls not distinct (theme_key, position) deferrable initially deferred;

comment on column public.banners.position is
  'Orden en el carrusel (1 a 5, sin repetir dentro de cada lista: theme_key). La asigna la base; se cambia con move_banner().';

-- La lista de un banner no cambia después de crearlo (el orden se cuenta por
-- lista: pasarlo de una a otra dejaría huecos o repetidos).
create or replace function public.banners_keep_theme()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.theme_key is distinct from old.theme_key then
    raise exception 'Un banner no se puede pasar a otra lista.' using errcode = 'HD422';
  end if;
  return new;
end;
$$;

revoke execute on function public.banners_keep_theme() from public, anon, authenticated, service_role;

create trigger banners_keep_theme
  before update of theme_key on public.banners
  for each row execute function public.banners_keep_theme();

create or replace function public.banners_assign_position()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('public.banners.position'));

  select count(*) into v_count
    from public.banners
   where theme_key is not distinct from new.theme_key;
  if v_count >= 5 then
    raise exception 'Ya hay 5 banners, que es el máximo. Eliminá uno para agregar otro.'
      using errcode = 'HD409';
  end if;

  -- Sin huecos dentro de cada lista: el siguiente es count + 1.
  new.position := v_count + 1;
  return new;
end;
$$;

create or replace function public.banners_compact_positions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('public.banners.position'));

  update public.banners b
     set position = s.rn
    from (
      select id, row_number() over (partition by theme_key order by position) as rn
        from public.banners
    ) s
   where b.id = s.id
     and b.position <> s.rn;
  return null;
end;
$$;

create or replace function public.move_banner(p_id uuid, p_direction integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pos   smallint;
  v_theme text;
  v_other uuid;
begin
  if not (select public.can_manage_appearance()) then
    raise exception 'No tenés permiso para cambiar los banners' using errcode = '42501';
  end if;
  if p_direction is null or p_direction not in (-1, 1) then
    raise exception 'Dirección inválida' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.banners.position'));

  select position, theme_key into v_pos, v_theme from public.banners where id = p_id;
  if not found then
    raise exception 'Este banner ya no existe. Recargá la página.' using errcode = 'HD404';
  end if;

  select id into v_other
    from public.banners
   where position = v_pos + p_direction
     and theme_key is not distinct from v_theme;
  if not found then
    return; -- ya está primero (o último) en su lista
  end if;

  update public.banners set position = v_pos + p_direction where id = p_id;
  update public.banners set position = v_pos where id = v_other;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Logo de la fecha especial
-- ---------------------------------------------------------------------
alter table public.seasonal_themes
  add column logo_path text check (logo_path is null or logo_path like 'temas/%');

comment on column public.seasonal_themes.logo_path is
  'Logo especial de la fecha (bucket product-images, carpeta temas/). null = el logo de siempre.';

drop function public.save_seasonal_theme(text, boolean, date, date, text);

create or replace function public.save_seasonal_theme(
  p_key text,
  p_enabled boolean,
  p_starts_on date,
  p_ends_on date,
  p_message text,
  p_logo_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message text := nullif(btrim(p_message), '');
  v_clash text;
begin
  if not public.can_manage_appearance() then
    raise exception 'Tu cuenta no tiene acceso a Apariencia de la tienda.' using errcode = '42501';
  end if;

  if p_enabled and (p_starts_on is null or p_ends_on is null) then
    raise exception 'Para prenderlo, completá "Desde" y "Hasta".' using errcode = 'HD422';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception '"Hasta" no puede ser antes que "Desde".' using errcode = 'HD422';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.seasonal_themes'));

  if p_enabled then
    select t.key into v_clash
    from public.seasonal_themes t
    where t.is_enabled
      and t.key <> p_key
      and t.starts_on <= p_ends_on
      and t.ends_on >= p_starts_on
    order by t.starts_on
    limit 1;

    if v_clash is not null then
      raise exception 'Las fechas se pisan con otra fecha especial prendida.'
        using errcode = 'HD409', detail = v_clash;
    end if;
  end if;

  insert into public.seasonal_themes as t (key, is_enabled, starts_on, ends_on, message, logo_path)
  values (p_key, p_enabled, p_starts_on, p_ends_on, v_message, p_logo_path)
  on conflict (key) do update
    set is_enabled = excluded.is_enabled,
        starts_on = excluded.starts_on,
        ends_on = excluded.ends_on,
        message = excluded.message,
        logo_path = excluded.logo_path;
end;
$$;

revoke execute on function public.save_seasonal_theme(text, boolean, date, date, text, text) from public, anon;
grant execute on function public.save_seasonal_theme(text, boolean, date, date, text, text) to authenticated;
