-- =====================================================================
-- Pago por transferencia (2 de 2) — rama pago-transferencia
-- ---------------------------------------------------------------------
-- Cómo funciona:
--   1. El cliente elige "Transferencia" (con su % de descuento). create_order
--      RESERVA el stock (lo descuenta) por el tiempo de Configuración.
--   2. Transfiere y sube el comprobante, con el nombre de quien pagó y la
--      fecha y hora (submit_transfer_receipt). Desde ahí la reserva no vence.
--   3. Los dueños miran su cuenta y confirman (confirm_transfer) o avisan que
--      no lo encuentran (reject_transfer: otro comprobante, o cancelar).
--   Sin comprobante a tiempo → release_expired_transfers() devuelve el stock.
--      No hay cron: la llaman create_order, cada visita a la tienda y la
--      página del pedido. Un comprobante que llega tarde se acepta igual y
--      se intenta reservar de nuevo.
--
-- Qué se crea:
--   * store_settings.transfer_enabled / _discount_percent / _reserve_minutes
--     (lectura pública: la tienda los muestra; los cambia solo el desarrollador).
--   * transfer_account: alias, CBU y titular. NO es pública: solo el
--     desarrollador y el servidor. El cliente ve la copia de su pedido.
--   * order_transfers: una fila por pedido con transferencia.
--   * Bucket PRIVADO "comprobantes" (solo admins lo leen).
--   * create_order(): copia exacta de 20261214000001_envio_gratis.sql + transferencia.
--
-- SIN CORTE con la versión publicada: nace apagado y, apagado, create_order
-- cobra exactamente lo mismo que antes.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Configuración
-- ---------------------------------------------------------------------
alter table public.store_settings
  add column transfer_enabled boolean not null default false,
  add column transfer_discount_percent integer not null default 10
    check (transfer_discount_percent between 0 and 50),
  -- De 10 minutos a 3 días
  add column transfer_reserve_minutes integer not null default 60
    check (transfer_reserve_minutes between 10 and 4320);

grant select (transfer_enabled, transfer_discount_percent, transfer_reserve_minutes)
  on public.store_settings to anon, authenticated;
-- SIN grant de update: solo save_transfer_settings().

create table public.transfer_account (
  -- Una sola fila
  id            boolean primary key default true check (id),
  holder        text not null check (char_length(holder) between 2 and 120),
  -- CUIT o CUIL del titular (11 números), opcional
  holder_tax_id text not null default '' check (holder_tax_id ~ '^([0-9]{11})?$'),
  bank          text not null default '' check (char_length(bank) <= 60),
  alias         text not null default '' check (alias ~ '^([A-Za-z0-9.-]{6,20})?$'),
  -- CBU o CVU (22 números)
  cbu           text not null default '' check (cbu ~ '^([0-9]{22})?$'),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references auth.users (id) on delete set null,
  constraint transfer_account_reachable check (alias <> '' or cbu <> '')
);

alter table public.transfer_account enable row level security;
revoke all on public.transfer_account from anon, authenticated;
grant select on public.transfer_account to authenticated;
grant all on public.transfer_account to service_role;
create policy "Desarrollador: ver la cuenta para transferencias"
  on public.transfer_account for select to authenticated
  using ((select public.is_developer()));

create or replace function public.save_transfer_settings(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A qué cuenta va la plata: SOLO el desarrollador.
  if not (select public.is_developer()) then
    raise exception 'No tenés permiso para cambiar los datos de la transferencia' using errcode = '42501';
  end if;

  insert into public.transfer_account as a (id, holder, holder_tax_id, bank, alias, cbu, updated_at, updated_by)
  values (true, trim(p ->> 'holder'), coalesce(p ->> 'holder_tax_id', ''), trim(coalesce(p ->> 'bank', '')),
          trim(coalesce(p ->> 'alias', '')), coalesce(p ->> 'cbu', ''), now(), auth.uid())
  on conflict (id) do update
     set holder = excluded.holder, holder_tax_id = excluded.holder_tax_id, bank = excluded.bank,
         alias = excluded.alias, cbu = excluded.cbu,
         updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  update public.store_settings
     set transfer_enabled = (p ->> 'enabled')::boolean,
         transfer_discount_percent = (p ->> 'discount_percent')::integer,
         transfer_reserve_minutes = (p ->> 'reserve_minutes')::integer
   where id is not null;
end;
$$;

revoke all on function public.save_transfer_settings(jsonb) from public, anon, authenticated;
grant execute on function public.save_transfer_settings(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Pedidos con transferencia
-- ---------------------------------------------------------------------
alter table public.orders drop constraint orders_payment_provider_ok;
alter table public.orders
  add constraint orders_payment_provider_ok
    check (payment_provider in ('mercadopago', 'getnet', 'nave', 'transferencia'));

create table public.order_transfers (
  order_id         uuid primary key references public.orders (id) on delete cascade,
  -- waiting   → esperando que transfiera (el stock está reservado)
  -- receipt   → mandó el comprobante: lo confirman los dueños
  -- rejected  → no se encontró el pago: tiene tiempo para mandar otro
  -- expired   → venció sin comprobante (el stock volvió)
  -- confirmed → los dueños vieron la plata
  -- cancelled → los dueños cancelaron el pedido
  status           text not null default 'waiting'
    check (status in ('waiting', 'receipt', 'rejected', 'expired', 'confirmed', 'cancelled')),
  discount_percent integer not null,
  -- Lo que descontó la transferencia (sin el cupón: el resto de discount_total)
  discount_amount  numeric(12, 2) not null default 0 check (discount_amount >= 0),
  reserve_minutes  integer not null,
  -- Copia de la cuenta a la que se le pidió transferir
  holder           text not null,
  holder_tax_id    text not null default '',
  bank             text not null default '',
  alias            text not null default '',
  cbu              text not null default '',
  -- Comprobante
  receipt_path     text,
  receipt_hash     text,            -- huella del archivo: avisa si es el mismo de otro pedido
  receipt_at       timestamptz,     -- cuándo lo subió (lo pone la base)
  payer_name       text check (char_length(payer_name) between 2 and 120),
  paid_at          timestamptz,     -- fecha y hora de la transferencia, según el cliente
  operation_number text check (char_length(operation_number) <= 60),
  reject_reason    text check (char_length(reject_reason) <= 300),
  -- Clave anónima del visitante (hash de la IP), para el límite de reservas
  visitor_key      text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint order_transfers_receipt_complete
    check (status <> 'receipt' or (receipt_path is not null and receipt_at is not null
                                   and payer_name is not null and paid_at is not null))
);

create index order_transfers_status_idx on public.order_transfers (status);
create index order_transfers_receipt_hash_idx on public.order_transfers (receipt_hash) where receipt_hash is not null;

create trigger order_transfers_set_updated_at
  before update on public.order_transfers
  for each row execute function public.set_updated_at();

alter table public.order_transfers enable row level security;
revoke all on public.order_transfers from anon, authenticated;
-- Los admins leen todo menos visitor_key. Nadie escribe directo.
grant select (
  order_id, status, discount_percent, discount_amount, reserve_minutes, holder, holder_tax_id, bank, alias, cbu,
  receipt_path, receipt_hash, receipt_at, payer_name, paid_at, operation_number, reject_reason,
  created_at, updated_at
) on public.order_transfers to authenticated;
grant all on public.order_transfers to service_role;
create policy "Admins: ver las transferencias"
  on public.order_transfers for select to authenticated
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------
-- 3. Comprobantes: bucket PRIVADO (tienen datos bancarios de los clientes).
--    El cliente sube con un permiso de un solo uso que le da el servidor.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes', 'comprobantes', false, 8388608,  -- 8 MB
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "Admins: ver comprobantes de transferencias"
  on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and (select public.is_admin()));

-- ---------------------------------------------------------------------
-- 4. Devolver al stock lo reservado por un pedido SIN pagar (interna).
--    Quien la llama ya tiene bloqueada la fila del pedido.
-- ---------------------------------------------------------------------
create or replace function public.release_transfer_stock(p_order_id uuid, p_note text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_units integer := 0;
  r       record;
begin
  if not exists (select 1 from public.orders o
                  where o.id = p_order_id and o.stock_applied_at is not null
                    and o.payment_provider = 'transferencia' and o.payment_status <> 'approved') then
    return 0;
  end if;
  for r in
    select oi.variant_id, sum(oi.quantity)::integer as qty
      from public.order_items oi
      join public.product_variants pv on pv.id = oi.variant_id  -- las variantes borradas se saltean
     where oi.order_id = p_order_id
     group by oi.variant_id
     order by oi.variant_id
  loop
    -- El movimiento se anota directo: adjust_stock() exige admin o service_role,
    -- y esta función ya la protegen sus permisos (nadie la llama desde afuera).
    update public.product_variants set stock = stock + r.qty where id = r.variant_id;
    insert into public.stock_movements (variant_id, quantity, reason, stock_after, note, order_id, created_by)
    select r.variant_id, r.qty, 'cancelacion', pv.stock, p_note, p_order_id, auth.uid()
      from public.product_variants pv where pv.id = r.variant_id;
    v_units := v_units + r.qty;
  end loop;
  update public.orders set stock_applied_at = null where id = p_order_id;
  return v_units;
end;
$$;

revoke all on function public.release_transfer_stock(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Reservas vencidas. Devuelve cuántas liberó (la app renueva la caché).
-- ---------------------------------------------------------------------
create or replace function public.release_expired_transfers()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
  r       record;
begin
  for r in
    select o.id, o.order_number
      from public.order_transfers t
      join public.orders o on o.id = t.order_id
     where t.status in ('waiting', 'rejected')
       and o.payment_status <> 'approved'
       and o.payment_expires_at < now()
     order by o.id
     limit 50
       for update of o, t skip locked   -- si otro ya la está liberando, se saltea
  loop
    perform public.release_transfer_stock(r.id, 'Pedido #' || r.order_number || ': venció el tiempo para transferir');
    update public.order_transfers set status = 'expired' where order_id = r.id;
    update public.orders set payment_status = 'cancelled', provider_status = 'expired' where id = r.id;
    insert into public.order_events (order_id, kind, note)
    values (r.id, 'transfer_expired', 'No llegó el comprobante a tiempo. El stock reservado volvió.');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.release_expired_transfers() from public, anon, authenticated;
grant execute on function public.release_expired_transfers() to service_role;

-- ---------------------------------------------------------------------
-- 6. El cliente manda el comprobante (la app ya controló el link secreto).
--    Devuelve si el stock quedó reservado.
-- ---------------------------------------------------------------------
create or replace function public.submit_transfer_receipt(
  p_order_id uuid, p_path text, p_hash text, p_payer_name text, p_paid_at timestamptz, p_operation text default null
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  o         public.orders%rowtype;
  t         public.order_transfers%rowtype;
  v_reserved boolean;
begin
  select * into o from public.orders where id = p_order_id for update;
  select * into t from public.order_transfers where order_id = p_order_id for update;
  if o.id is null or t.order_id is null then
    raise exception 'no_existe';
  end if;
  if t.status = 'receipt' then
    raise exception 'ya_enviado';
  end if;
  if t.status not in ('waiting', 'rejected', 'expired') or o.payment_status = 'approved'
     or o.fulfillment_status <> 'awaiting_payment' or o.created_at < now() - interval '7 days' then
    raise exception 'cerrado';
  end if;

  -- Llegó tarde y el stock ya había vuelto: se intenta reservar otra vez.
  -- Si no alcanza, el comprobante se guarda igual (el cliente ya pagó).
  v_reserved := o.stock_applied_at is not null;
  if not v_reserved then
    v_reserved := public.apply_order_stock(p_order_id);
  end if;

  update public.order_transfers
     set status = 'receipt', receipt_path = p_path, receipt_hash = p_hash, receipt_at = now(),
         payer_name = trim(p_payer_name), paid_at = p_paid_at,
         operation_number = nullif(trim(p_operation), ''), reject_reason = null
   where order_id = p_order_id;
  update public.orders
     set payment_status = 'pending', provider_status = 'pending', payment_expires_at = null,
         payment_notified_at = now(),
         stock_applied_at = case when v_reserved then coalesce(stock_applied_at, now()) end
   where id = p_order_id;
  perform public.log_order_event(p_order_id, 'transfer_receipt', null, null,
    concat_ws(' ', 'A nombre de ' || trim(p_payer_name) || '.',
      case when not v_reserved then 'Llegó después de vencer la reserva y ya no alcanza el stock.' end));
  return v_reserved;
end;
$$;

revoke all on function public.submit_transfer_receipt(uuid, text, text, text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.submit_transfer_receipt(uuid, text, text, text, timestamptz, text) to service_role;

-- ---------------------------------------------------------------------
-- 7. Los dueños confirman que la plata ENTRÓ. También sin comprobante
--    (por ejemplo, si el cliente lo mandó por WhatsApp).
-- ---------------------------------------------------------------------
create or replace function public.confirm_transfer(p_order_id uuid)
returns table (stock_issue boolean, stock_changed boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  o         public.orders%rowtype;
  t         public.order_transfers%rowtype;
  v_changed boolean := false;
  v_issue   boolean := false;
  v_coupon_note text;
begin
  if not (select public.is_admin()) then
    raise exception 'No tenés permiso para cambiar pedidos' using errcode = '42501';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  select * into t from public.order_transfers where order_id = p_order_id for update;
  if o.id is null or t.order_id is null then
    raise exception 'El pedido no existe o no es por transferencia.' using errcode = 'HD404';
  end if;
  if o.payment_status = 'approved' then
    raise exception 'Esta transferencia ya estaba confirmada.' using errcode = 'HD409';
  end if;
  if o.fulfillment_status <> 'awaiting_payment' then
    raise exception 'Este pedido no está esperando el pago.' using errcode = 'HD409';
  end if;

  if o.stock_applied_at is null then
    v_changed := public.apply_order_stock(p_order_id);
    v_issue := not v_changed;
  end if;

  update public.order_transfers set status = 'confirmed', reject_reason = null where order_id = p_order_id;
  update public.orders
     set payment_status = 'approved', fulfillment_status = 'paid', paid_at = coalesce(paid_at, now()),
         payment_id = t.operation_number, provider_status = 'approved', payment_expires_at = null,
         stock_applied_at = case when v_changed then now() else stock_applied_at end,
         stock_issue = v_issue
   where id = p_order_id;
  -- Cupón: su uso se cuenta al confirmarse el pago, como con los otros medios.
  -- El uso guarda solo lo que descontó el cupón (sin la parte de la transferencia).
  if o.coupon_id is not null and public.redeem_order_coupon(p_order_id) is not null then
    update public.coupon_redemptions
       set discount_amount = greatest(o.discount_total - t.discount_amount, 0)
     where order_id = p_order_id
    returning 'Cupón ' || o.coupon_code || ': −' || public.format_ars(discount_amount)
              || case when over_limit then ' (usado por encima del límite: se respetó porque el cliente ya había pagado)' else '' end
      into v_coupon_note;
  end if;

  perform public.log_order_event(p_order_id, 'payment_approved', o.fulfillment_status, 'paid',
    concat_ws(' ', 'Transferencia confirmada' || case when t.receipt_path is null then ' sin comprobante' else '' end || '.',
      v_coupon_note || '.',
      case when v_issue then 'Pagado sin stock: no alcanzaba el stock y no se descontó nada.' end));
  return query select v_issue, v_changed;
end;
$$;

revoke all on function public.confirm_transfer(uuid) from public, anon, authenticated;
grant execute on function public.confirm_transfer(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 8. Los dueños no encuentran el pago.
--    p_cancel = false → se le pide otro comprobante (corre el tiempo de nuevo)
--    p_cancel = true  → se cancela el pedido y vuelve el stock
--    Devuelve las unidades que volvieron al stock.
-- ---------------------------------------------------------------------
create or replace function public.reject_transfer(p_order_id uuid, p_reason text, p_cancel boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  o        public.orders%rowtype;
  t        public.order_transfers%rowtype;
  v_reason text := left(nullif(trim(p_reason), ''), 300);
  v_units  integer := 0;
begin
  if not (select public.is_admin()) then
    raise exception 'No tenés permiso para cambiar pedidos' using errcode = '42501';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  select * into t from public.order_transfers where order_id = p_order_id for update;
  if o.id is null or t.order_id is null then
    raise exception 'El pedido no existe o no es por transferencia.' using errcode = 'HD404';
  end if;
  if o.payment_status = 'approved' or o.fulfillment_status <> 'awaiting_payment' then
    raise exception 'Este pedido ya no está esperando la transferencia.' using errcode = 'HD409';
  end if;

  if p_cancel then
    v_units := public.release_transfer_stock(p_order_id, 'Pedido #' || o.order_number || ' cancelado');
    update public.order_transfers set status = 'cancelled', reject_reason = v_reason where order_id = p_order_id;
    update public.orders
       set payment_status = 'cancelled', provider_status = 'cancelled', fulfillment_status = 'cancelled',
           cancelled_at = now(), cancel_reason = v_reason, payment_expires_at = null,
           stock_returned_at = case when v_units > 0 then now() end
     where id = p_order_id;
    perform public.log_order_event(p_order_id, 'cancelled', o.fulfillment_status, 'cancelled', v_reason);
    return v_units;
  end if;

  if t.status <> 'receipt' then
    raise exception 'Este pedido no tiene un comprobante para rechazar.' using errcode = 'HD409';
  end if;
  if v_reason is null then
    raise exception 'Contale al cliente qué pasó con el comprobante.' using errcode = 'HD422';
  end if;
  update public.order_transfers set status = 'rejected', reject_reason = v_reason where order_id = p_order_id;
  update public.orders
     set provider_status = null, payment_expires_at = now() + make_interval(mins => t.reserve_minutes)
   where id = p_order_id;
  perform public.log_order_event(p_order_id, 'transfer_rejected', null, null, v_reason);
  return 0;
end;
$$;

revoke all on function public.reject_transfer(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.reject_transfer(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 9. create_order(): + transferencia
-- ---------------------------------------------------------------------
create or replace function public.create_order(p jsonb)
returns table (order_id uuid, order_number bigint, total numeric)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_delivery     public.delivery_method := (p ->> 'delivery_method')::public.delivery_method;
  v_shipping     numeric(12, 2);
  v_address      text;
  v_hours        text;
  v_subtotal     numeric(12, 2);
  v_cash_sub     numeric(12, 2);  -- productos a precio de 1 pago (para el envío gratis)
  v_order_id     uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid());
  v_number       bigint;
  v_total        numeric(12, 2);
  v_bad          text;
  v_quote        jsonb;
  v_discount     numeric(12, 2) := 0;
  v_coupon_id    uuid;
  v_coupon_code  text;
  v_provider     text := coalesce(nullif(p ->> 'payment_provider', ''), 'mercadopago');
  v_dni          text := nullif(trim(coalesce(p ->> 'customer_dni', '')), '');
  v_bill_street  text := nullif(trim(coalesce(p ->> 'billing_street', '')), '');
  v_bill_number  text := nullif(trim(coalesce(p ->> 'billing_number', '')), '');
  v_bill_postal  text := upper(nullif(trim(coalesce(p ->> 'billing_postal_code', '')), ''));
  -- Forma de pago: 'single' (1 pago, precio contado) o 'installments' (cuotas, precio de lista)
  v_plan         text := coalesce(nullif(p ->> 'payment_plan', ''), 'single');
  v_installments integer;
  v_inst_on      boolean;
  v_inst_max     smallint;
  v_surcharge    numeric(5, 2);
  -- Transferencia
  v_transfer     boolean := false;
  v_tr_on        boolean;
  v_tr_percent   integer;
  v_tr_minutes   integer;
  v_tr_account   public.transfer_account%rowtype;
  v_tr_amount    numeric(12, 2) := 0;
  v_visitor      text := nullif(p ->> 'visitor_key', '');
begin
  if v_plan not in ('single', 'installments') then
    raise exception 'plan_invalido';
  end if;
  if v_plan = 'installments' then
    -- La configuración manda: cuotas prendidas y N permitido (3/6/9/12, hasta el máximo).
    select s.installments_enabled, s.installments_max, s.list_surcharge_percent
      into v_inst_on, v_inst_max, v_surcharge
      from public.store_settings s
     limit 1;
    if not coalesce(v_inst_on, false) then
      raise exception 'cuotas_no_disponibles';
    end if;
    if coalesce(p ->> 'installments', '') !~ '^[0-9]{1,2}$' then
      raise exception 'cuotas_invalidas';
    end if;
    v_installments := (p ->> 'installments')::integer;
    if v_installments not in (3, 6, 9, 12) or v_installments > v_inst_max then
      raise exception 'cuotas_invalidas';
    end if;
    -- Los cupones son solo para 1 pago.
    if nullif(trim(coalesce(p ->> 'coupon_code', '')), '') is not null then
      raise exception 'cupon_solo_1_pago';
    end if;
  end if;

  if v_provider not in ('mercadopago', 'getnet', 'nave', 'transferencia') then
    raise exception 'proveedor_invalido';
  end if;
  if v_provider = 'getnet'
     and (v_dni is null or v_bill_street is null or v_bill_number is null or v_bill_postal is null) then
    raise exception 'datos_pago';
  end if;

  -- Reservas vencidas: su stock vuelve ANTES de controlar si alcanza.
  perform public.release_expired_transfers();

  v_transfer := v_provider = 'transferencia';
  if v_transfer then
    select s.transfer_enabled, s.transfer_discount_percent, s.transfer_reserve_minutes
      into v_tr_on, v_tr_percent, v_tr_minutes
      from public.store_settings s
     limit 1;
    select * into v_tr_account from public.transfer_account limit 1;
    if not coalesce(v_tr_on, false) or v_tr_account.holder is null
       or (v_tr_account.alias = '' and v_tr_account.cbu = '') then
      raise exception 'transferencia_no_disponible';
    end if;
    if v_plan <> 'single' then
      raise exception 'plan_invalido';
    end if;
    -- Cada pedido reserva stock sin haber pagado: hasta 3 reservas abiertas
    -- por visitante (o por email), para que nadie bloquee la tienda. El
    -- candado evita que varios pedidos simultáneos pasen el control juntos.
    perform pg_advisory_xact_lock(hashtext('transfer_reservations'));
    if (select count(*)
          from public.order_transfers t
          join public.orders o on o.id = t.order_id
         where t.status in ('waiting', 'rejected')
           and ((v_visitor is not null and t.visitor_key = v_visitor)
                or o.customer_email = lower(trim(p ->> 'customer_email')))) >= 3 then
      raise exception 'demasiadas_reservas';
    end if;
  end if;

  drop table if exists pg_temp._wanted;
  drop table if exists pg_temp._lines;

  create temporary table _wanted on commit drop as
  select (i ->> 'variant_id')::uuid as variant_id,
         sum((i ->> 'qty')::integer)::integer as qty
    from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) as i
   group by 1;

  if not exists (select 1 from pg_temp._wanted) then
    raise exception 'carrito_vacio';
  end if;
  if (select count(*) from pg_temp._wanted) > 50
     or exists (select 1 from pg_temp._wanted where qty < 1 or qty > 99) then
    raise exception 'carrito_invalido';
  end if;

  create temporary table _lines on commit drop as
  select w.variant_id,
         w.qty,
         sv.product_id,
         pr.name as product_name,
         -- 1 pago: precio cargado con la oferta. Cuotas: precio de lista =
         -- precio cargado SIN oferta × (1 + recargo), a centavos (= listPrice() en src/lib/pricing.ts).
         case when v_plan = 'installments'
              then round(sv.price * (1 + v_surcharge / 100), 2)
              else sv.final_price end as unit_price,
         case when v_plan = 'single' and sv.final_price < sv.price then sv.price end as unit_price_before,
         sv.final_price as cash_price,
         sv.stock,
         sp.primary_image_path as image_path,
         (select string_agg(pov.value, ' / ' order by po.position, pov.position)
            from public.variant_option_values vov
            join public.product_option_values pov on pov.id = vov.option_value_id
            join public.product_options po on po.id = pov.option_id
           where vov.variant_id = w.variant_id) as variant_label
    from pg_temp._wanted w
    left join public.store_variants sv on sv.variant_id = w.variant_id
    left join public.products pr on pr.id = sv.product_id and pr.status = 'active'
    left join public.store_products sp on sp.id = sv.product_id;

  select string_agg(variant_id::text, ',') into v_bad
    from pg_temp._lines where product_name is null or unit_price is null;
  if v_bad is not null then
    raise exception 'no_disponible' using detail = v_bad;
  end if;

  select string_agg(variant_id::text, ',') into v_bad
    from pg_temp._lines where stock < qty;
  if v_bad is not null then
    raise exception 'sin_stock' using detail = v_bad;
  end if;

  select s.store_address, s.store_hours
    into v_address, v_hours
    from public.store_settings s
   limit 1;

  select sum(round(unit_price * qty, 2)), sum(round(cash_price * qty, 2))
    into v_subtotal, v_cash_sub
    from pg_temp._lines;

  -- Envío: costo de Configuración, o 0 si es retiro o llega al monto del envío
  -- gratis (sobre el subtotal de contado, antes del cupón: igual que coupon_quote).
  v_shipping := public.shipping_cost_for(v_delivery::text, v_cash_sub);

  -- Cupón (paso 7): misma cuenta que la vista previa del checkout
  if nullif(trim(coalesce(p ->> 'coupon_code', '')), '') is not null then
    v_quote := public.coupon_quote(p);
    if not coalesce((v_quote ->> 'ok')::boolean, false) then
      raise exception 'cupon' using detail = v_quote::text;
    end if;
    v_discount    := (v_quote ->> 'discount')::numeric;
    v_coupon_id   := (v_quote ->> 'coupon_id')::uuid;
    v_coupon_code := v_quote ->> 'code';
  end if;

  -- Transferencia: % sobre los productos ya con sus ofertas, el descuento
  -- general y el cupón (se suma a todo, decisión de Leo 21/12/2026): primero
  -- el cupón, después el % sobre lo que queda. El envío no se descuenta (un
  -- cupón de envío gratis no cambia la base). Misma cuenta que
  -- transferDiscount() en src/lib/pricing.ts.
  if v_transfer then
    v_tr_amount := round(
      (v_subtotal - case when v_quote ->> 'kind' = 'free_shipping' then 0 else v_discount end)
      * v_tr_percent / 100, 2);
    v_discount := v_discount + v_tr_amount;
  end if;

  v_total := v_subtotal - v_discount + v_shipping;

  insert into public.orders (
    id, access_token_hash, delivery_method, created_by, customer_id,
    customer_name, customer_email, customer_phone,
    ship_address, ship_apartment, ship_city, ship_province, ship_postal_code, ship_notes,
    pickup_address, pickup_hours,
    subtotal, shipping_cost, discount_total, coupon_id, coupon_code, total,
    payment_provider, payment_method,
    customer_dni, billing_street, billing_number, billing_postal_code,
    payment_plan, installments
  ) values (
    v_order_id,
    p ->> 'access_token_hash',
    v_delivery,
    nullif(p ->> 'created_by', '')::uuid,
    -- Dueño del pedido (Mis pedidos): el servidor lo llena con el id de la
    -- SESIÓN, nunca con algo que mande el formulario. Sin sesión → vacío.
    nullif(p ->> 'customer_id', '')::uuid,
    trim(p ->> 'customer_name'),
    lower(trim(p ->> 'customer_email')),
    p ->> 'customer_phone',
    case when v_delivery = 'shipping' then trim(p ->> 'ship_address') end,
    case when v_delivery = 'shipping' then nullif(trim(p ->> 'ship_apartment'), '') end,
    case when v_delivery = 'shipping' then trim(p ->> 'ship_city') end,
    case when v_delivery = 'shipping' then p ->> 'ship_province' end,
    case when v_delivery = 'shipping' then upper(trim(p ->> 'ship_postal_code')) end,
    case when v_delivery = 'shipping' then nullif(trim(p ->> 'ship_notes'), '') end,
    case when v_delivery = 'pickup' then v_address end,
    case when v_delivery = 'pickup' then v_hours end,
    v_subtotal, v_shipping, v_discount, v_coupon_id, v_coupon_code, v_total,
    v_provider,
    v_provider::public.payment_method,
    v_dni, v_bill_street, v_bill_number, v_bill_postal,
    v_plan, v_installments
  )
  returning orders.order_number into v_number;

  insert into public.order_items (
    order_id, variant_id, product_id, product_name, variant_label, image_path,
    unit_price, unit_price_before, quantity, line_total
  )
  select v_order_id, l.variant_id, l.product_id, l.product_name, l.variant_label, l.image_path,
         l.unit_price, l.unit_price_before, l.qty, round(l.unit_price * l.qty, 2)
    from pg_temp._lines l
   order by l.product_name, l.variant_label;

  if v_transfer then
    -- El stock se reserva YA (se descuenta); si vence sin comprobante, vuelve solo.
    if not public.apply_order_stock(v_order_id) then
      raise exception 'sin_stock';
    end if;
    update public.orders
       set stock_applied_at = now(),
           payment_expires_at = now() + make_interval(mins => v_tr_minutes)
     where id = v_order_id;
    -- Los datos de la cuenta se copian: si después cambian, este pedido
    -- sigue diciendo a dónde se le pidió transferir.
    insert into public.order_transfers (
      order_id, discount_percent, discount_amount, reserve_minutes, holder, holder_tax_id, bank, alias, cbu, visitor_key
    ) values (
      v_order_id, v_tr_percent, v_tr_amount, v_tr_minutes, v_tr_account.holder, v_tr_account.holder_tax_id,
      v_tr_account.bank, v_tr_account.alias, v_tr_account.cbu, v_visitor
    );
  end if;

  perform public.log_order_event(v_order_id, 'created', null, 'awaiting_payment',
    case when v_transfer
           then 'Paga por transferencia. Descuento del ' || v_tr_percent || ' %: −' || public.format_ars(v_tr_amount)
                || case when v_coupon_code is not null
                        then '. Cupón ' || v_coupon_code || ': −' || public.format_ars(v_discount - v_tr_amount) else '' end
                || '. Stock reservado.'
         when v_coupon_code is not null
           then 'Cupón ' || v_coupon_code || ': −' || public.format_ars(v_discount) end);

  return query select v_order_id, v_number, v_total;
end;
$$;

revoke all on function public.create_order(jsonb) from public, anon, authenticated;
grant execute on function public.create_order(jsonb) to service_role;
