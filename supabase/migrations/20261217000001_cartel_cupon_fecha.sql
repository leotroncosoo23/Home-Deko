-- =====================================================================
-- Cartel de cupón en las fechas especiales (rama cartel-cupon-fecha)
--
-- En una fecha especial (Navidad, Black Friday…) el inicio de la tienda
-- muestra un cartel con un cupón: "Activar cupón". Lo activa el cliente y el
-- descuento se ve en el carrito y viene aplicado en el checkout.
--
--   * Los DUEÑOS crean el cupón en Cupones, como siempre.
--   * El DESARROLLADOR (Apariencia → la fecha → Editar) elige qué cupón va en
--     el cartel: set_seasonal_theme_coupon(), con can_manage_appearance()
--     primero (la misma regla que el resto de Apariencia).
--
-- No cambia save_seasonal_theme(): la versión publicada de la app sigue
-- andando igual mientras se despliega la nueva.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. El cupón del cartel de cada fecha (null = sin cartel)
-- ---------------------------------------------------------------------
alter table public.seasonal_themes
  add column coupon_id uuid references public.coupons (id) on delete set null;

comment on column public.seasonal_themes.coupon_id is
  'Cupón que ofrece el cartel del inicio mientras la fecha se ve (null = sin cartel). Se cambia con set_seasonal_theme_coupon().';

-- La tabla ya es de lectura pública (select a anon/authenticated): el id del
-- cupón no dice nada por sí solo; el código y las condiciones solo los lee
-- el servidor (coupons sigue siendo solo para admins).

create index seasonal_themes_coupon_id_idx on public.seasonal_themes (coupon_id);

-- ---------------------------------------------------------------------
-- 2. set_seasonal_theme_coupon(): elige (o quita) el cupón del cartel.
--    Si la fecha todavía no tiene fila, la crea apagada.
--    Errores: 42501 sin permiso · HD422 fecha inválida · HD404 sin cupón.
-- ---------------------------------------------------------------------
create or replace function public.set_seasonal_theme_coupon(p_key text, p_coupon_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_manage_appearance() then
    raise exception 'Tu cuenta no tiene acceso a Apariencia de la tienda.' using errcode = '42501';
  end if;

  if p_key is null or p_key !~ '^[a-z0-9-]{2,40}$' then
    raise exception 'Fecha especial inválida.' using errcode = 'HD422';
  end if;

  if p_coupon_id is not null and not exists (select 1 from public.coupons c where c.id = p_coupon_id) then
    raise exception 'Ese cupón ya no existe. Recargá la página.' using errcode = 'HD404';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.seasonal_themes'));

  insert into public.seasonal_themes as t (key, coupon_id)
  values (p_key, p_coupon_id)
  on conflict (key) do update set coupon_id = excluded.coupon_id;
end;
$$;

revoke execute on function public.set_seasonal_theme_coupon(text, uuid) from public, anon;
grant execute on function public.set_seasonal_theme_coupon(text, uuid) to authenticated;
