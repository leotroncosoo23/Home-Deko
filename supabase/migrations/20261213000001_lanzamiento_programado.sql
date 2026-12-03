-- =====================================================================
-- Lanzamiento programado (rama lanzamiento-programado)
-- ---------------------------------------------------------------------
-- 1. store_settings.launch_at (timestamptz, opcional): a esa hora la tienda
--    se abre SOLA. La tienda está abierta si is_launched (abierta a mano) o
--    si launch_at ya pasó. Lo decide el proxy en cada visita
--    (src/lib/launch.ts), así que no hace falta ningún proceso programado.
-- 2. Lanzar, programar o cerrar la tienda: SOLO el desarrollador, con
--    set_store_launch() (definer + is_developer()). Se quita el permiso de
--    update de is_launched a authenticated: los dueños ya no lo cambian.
--
-- SIN CORTE: launch_at nace vacío e is_launched no cambia: la tienda sigue
-- exactamente como está.
-- =====================================================================

alter table public.store_settings
  add column launch_at timestamptz;

-- Lectura pública: el proxy (visitantes, sin sesión) y "Muy pronto" (cuenta regresiva).
grant select (launch_at) on public.store_settings to anon, authenticated;

-- is_launched ya no se edita con un update común (solo por la función de abajo).
revoke update (is_launched) on public.store_settings from authenticated;

-- p_launched: abierta a mano ahora (true) o no (false).
-- p_launch_at: cuándo se abre sola (null = sin programar).
--   Abrir ahora:      (true,  null)
--   Programar:        (false, <fecha>)
--   Volver a cerrar:  (false, null)
create or replace function public.set_store_launch(p_launched boolean, p_launch_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select public.is_developer()) then
    raise exception 'No tenés permiso para lanzar o cerrar la tienda'
      using errcode = '42501';
  end if;
  if p_launched is null then
    raise exception 'Valor inválido' using errcode = '22023';
  end if;
  update public.store_settings
     set is_launched = p_launched,
         launch_at = p_launch_at
   where id is not null;
end;
$$;

revoke all on function public.set_store_launch(boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.set_store_launch(boolean, timestamptz) to authenticated;
