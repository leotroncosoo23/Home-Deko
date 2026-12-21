-- =====================================================================
-- Pago por transferencia (1 de 2): eventos nuevos de la línea de tiempo.
--
-- Va SOLO en esta migración: Postgres no deja USAR un valor nuevo de un
-- enum en la misma transacción que lo agregó. (Mismo criterio que
-- 20261212000001_medio_pago_nave.sql.) El medio de pago 'transferencia' ya
-- existe en payment_method desde el principio.
-- =====================================================================
alter type public.order_event_kind add value if not exists 'transfer_receipt';   -- el cliente mandó el comprobante
alter type public.order_event_kind add value if not exists 'transfer_rejected';  -- los dueños no encontraron el pago
alter type public.order_event_kind add value if not exists 'transfer_expired';   -- venció la reserva sin comprobante
