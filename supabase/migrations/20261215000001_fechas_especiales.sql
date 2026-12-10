-- =====================================================================
-- Migración: Fechas especiales (temas de temporada del inicio)
-- ---------------------------------------------------------------------
-- Navidad, Año Nuevo, Black Friday, Día de la Madre… Cada tema está
-- DISEÑADO en la app (src/lib/seasonal-themes.ts y
-- src/components/store/seasonal/). Acá se guarda, por tema:
--   - si está prendido,
--   - desde y hasta qué día se ve (días de Argentina, de 00:00 a 23:59),
--   - un mensaje opcional para la franja de arriba del inicio.
-- Una fila por tema (key). Sin fila = apagado.
--
-- Quién lo usa: la sección "Apariencia de la tienda", o sea
-- can_manage_appearance() (hoy solo el desarrollador).
--
-- Regla: dos temas PRENDIDOS no pueden tener fechas que se pisen (si no,
-- no se sabría cuál mostrar). La controla save_seasonal_theme().
-- =====================================================================

create table public.seasonal_themes (
  key text primary key check (key ~ '^[a-z0-9-]{2,40}$'),
  is_enabled boolean not null default false,
  starts_on date,
  ends_on date,
  message text check (message is null or char_length(message) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint seasonal_themes_dates check (ends_on is null or starts_on is null or ends_on >= starts_on),
  constraint seasonal_themes_enabled_dates check (not is_enabled or (starts_on is not null and ends_on is not null))
);

comment on table public.seasonal_themes is
  'Fechas especiales: tema de temporada del inicio (lo diseña la app). Se edita solo con save_seasonal_theme().';

create trigger seasonal_themes_set_updated_at
  before update on public.seasonal_themes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Permisos: todos leen (la tienda necesita saber qué tema mostrar; no hay
-- nada privado); nadie escribe directo.
-- ---------------------------------------------------------------------
alter table public.seasonal_themes enable row level security;

grant select on public.seasonal_themes to anon, authenticated, service_role;

create policy "Tienda y panel: leer las fechas especiales"
  on public.seasonal_themes for select
  to anon, authenticated, service_role
  using (true);

-- ---------------------------------------------------------------------
-- save_seasonal_theme(): crea o actualiza un tema.
-- Errores (con el texto para mostrar):
--   HD422 → prendido sin fechas, o "hasta" antes que "desde"
--   HD409 → se pisa con otro tema prendido (su key va en DETAIL)
-- ---------------------------------------------------------------------
create or replace function public.save_seasonal_theme(
  p_key text,
  p_enabled boolean,
  p_starts_on date,
  p_ends_on date,
  p_message text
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

  -- De a uno por vez: dos guardados al mismo tiempo no pueden dejar dos
  -- temas superpuestos.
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

  insert into public.seasonal_themes as t (key, is_enabled, starts_on, ends_on, message)
  values (p_key, p_enabled, p_starts_on, p_ends_on, v_message)
  on conflict (key) do update
    set is_enabled = excluded.is_enabled,
        starts_on = excluded.starts_on,
        ends_on = excluded.ends_on,
        message = excluded.message;
end;
$$;

revoke execute on function public.save_seasonal_theme(text, boolean, date, date, text) from public, anon;
grant execute on function public.save_seasonal_theme(text, boolean, date, date, text) to authenticated;
