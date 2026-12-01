-- =====================================================================
-- Medio de pago "nave" (Naranja X) en el enum payment_method.
--
-- Va SOLO en esta migración: Postgres no deja USAR un valor nuevo de un
-- enum en la misma transacción que lo agregó ("unsafe use of new value").
-- Así queda confirmado antes de 20261212000002_pagos_naranja_x.sql, cuya
-- create_order lo guarda en los pedidos de Naranja X.
-- (Mismo criterio que 20261205000001_medio_pago_getnet.sql.)
-- =====================================================================
alter type public.payment_method add value if not exists 'nave';
