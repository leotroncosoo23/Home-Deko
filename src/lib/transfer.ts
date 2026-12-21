import { z } from "zod";
import { formatPrice } from "@/lib/format";
import { argentinaLocalToIso } from "@/lib/launch";

/**
 * PAGO POR TRANSFERENCIA — reglas y textos (sin nada del servidor: lo usan el
 * checkout, la página del pedido, el panel y los tests).
 *
 * El flujo está explicado en supabase/migrations/20261222000002_pago_transferencia.sql.
 */

export type TransferStatus = "waiting" | "receipt" | "rejected" | "expired" | "confirmed" | "cancelled";

/** Hasta cuándo se acepta un comprobante que llega tarde (lo mismo que submit_transfer_receipt). */
export const LATE_RECEIPT_DAYS = 7;

/** Límites (los mismos que la base). */
export const TRANSFER_MAX_PERCENT = 50;
export const RESERVE_MIN_MINUTES = 10;
export const RESERVE_MAX_MINUTES = 4320;

/**
 * Los renglones de descuento de un pedido (página del pedido, panel y mails).
 * Con transferencia y cupón son dos: el cupón y la transferencia (que se suman).
 * `total` es orders.discount_total; `transfer.amount` es lo de la transferencia.
 */
export function discountLines(o: {
  total: number;
  couponCode: string | null;
  transfer: { percent: number; amount: number } | null;
}): { label: string; amount: number }[] {
  if (!(o.total > 0)) return [];
  const transferAmount = o.transfer ? Math.min(o.transfer.amount, o.total) : 0;
  const rest = Math.round((o.total - transferAmount) * 100) / 100;
  const lines: { label: string; amount: number }[] = [];
  if (rest > 0) lines.push({ label: o.couponCode ? `Cupón ${o.couponCode}` : "Descuento", amount: rest });
  if (o.transfer && transferAmount > 0) {
    lines.push({ label: `Descuento por transferencia (${o.transfer.percent}%)`, amount: transferAmount });
  }
  return lines;
}

/** 45 → "45 minutos" · 60 → "1 hora" · 90 → "1 hora y 30 minutos" · 2880 → "48 horas". */
export function reserveText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h === 1 ? "1 hora" : `${h} horas`;
  const mins = m === 1 ? "1 minuto" : `${m} minutos`;
  if (h === 0) return mins;
  return m === 0 ? hours : `${hours} y ${mins}`;
}

/** Cuánto falta, para el reloj: "59:07" o "23:59:07". */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(total / 3600);
  const rest = `${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
  return h > 0 ? `${h}:${rest}` : rest;
}

// ---------------------------------------------------------------------------
// Datos de la cuenta (panel, solo desarrollador)
// ---------------------------------------------------------------------------

/**
 * ¿El CBU o CVU está bien escrito? 22 números con dos dígitos de control
 * (banco + sucursal, y cuenta). Un número mal tipeado no pasa: importa, porque
 * la plata iría a otro lado.
 */
export function isValidCbu(cbu: string): boolean {
  if (!/^\d{22}$/.test(cbu)) return false;
  const check = (digits: string, weights: number[]) =>
    (10 - ([...digits].reduce((sum, d, i) => sum + Number(d) * weights[i % weights.length], 0) % 10)) % 10;
  return (
    check(cbu.slice(0, 7), [7, 1, 3, 9]) === Number(cbu[7]) &&
    check(cbu.slice(8, 21), [3, 9, 7, 1]) === Number(cbu[21])
  );
}

const onlyDigits = (v: string) => v.replace(/[\s.-]/g, "");

export const transferSettingsSchema = z
  .object({
    enabled: z.boolean(),
    discountPercent: z
      .number("Escribí el porcentaje.")
      .int("Usá un número entero.")
      .min(0, "No puede ser negativo.")
      .max(TRANSFER_MAX_PERCENT, `Hasta ${TRANSFER_MAX_PERCENT} %.`),
    reserveMinutes: z
      .number("Escribí el tiempo.")
      .int("Usá un número entero.")
      .min(RESERVE_MIN_MINUTES, `Como mínimo, ${RESERVE_MIN_MINUTES} minutos.`)
      .max(RESERVE_MAX_MINUTES, "Como máximo, 72 horas."),
    holder: z.string().trim().min(2, "Escribí el nombre del titular.").max(120, "El nombre es demasiado largo."),
    holderTaxId: z
      .string()
      .transform(onlyDigits)
      .pipe(z.string().regex(/^(\d{11})?$/, "El CUIT o CUIL tiene 11 números.")),
    bank: z.string().trim().max(60, "El nombre es demasiado largo."),
    alias: z
      .string()
      .trim()
      .regex(/^([A-Za-z0-9.-]{6,20})?$/, "El alias tiene entre 6 y 20 letras, números, puntos o guiones."),
    cbu: z
      .string()
      .transform(onlyDigits)
      .refine((v) => v === "" || isValidCbu(v), "Revisá el CBU o CVU: hay un número mal (son 22)."),
  })
  .refine((v) => v.alias !== "" || v.cbu !== "", { path: ["alias"], message: "Cargá el alias, el CBU o los dos." });

export type TransferSettingsInput = z.input<typeof transferSettingsSchema>;
export type TransferSettingsField = keyof TransferSettingsInput;

// ---------------------------------------------------------------------------
// Comprobante (cliente)
// ---------------------------------------------------------------------------

export const RECEIPTS_BUCKET = "comprobantes";
export const RECEIPT_MAX_BYTES = 8 * 1024 * 1024;
/** Tipo de archivo → extensión (los mismos tipos que acepta el bucket). */
export const RECEIPT_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
export const RECEIPT_FILE_ERROR = "El comprobante tiene que ser una foto (JPG, PNG o WebP) o un PDF.";
export const RECEIPT_SIZE_ERROR = "El archivo es demasiado pesado: puede tener hasta 8 MB.";

/** El tipo REAL del archivo según sus primeros bytes (no lo que dice el navegador), o null. */
export function receiptTypeOf(b: Uint8Array): string | null {
  const at = (offset: number, text: string) => [...text].every((c, i) => b[offset + i] === c.charCodeAt(0));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && at(1, "PNG")) return "image/png";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(0, "%PDF-")) return "application/pdf";
  return null;
}

/** Datos del comprobante. La fecha y hora se escriben en hora de Argentina. */
export const receiptSchema = z.object({
  payerName: z
    .string()
    .trim()
    .min(2, "Escribí el nombre del titular de la cuenta desde la que transferiste.")
    .max(120, "El nombre es demasiado largo."),
  paidAt: z
    .string()
    .transform((v) => argentinaLocalToIso(v) ?? "")
    .refine((v) => v !== "", "Poné la fecha y la hora de la transferencia.")
    // 10 minutos de margen por los relojes desfasados.
    .refine((v) => v === "" || Date.parse(v) <= Date.now() + 10 * 60_000, "Esa fecha y hora todavía no pasó.")
    .refine((v) => v === "" || Date.parse(v) >= Date.now() - 30 * 86_400_000, "Revisá la fecha: es muy vieja."),
  operation: z.string().trim().max(60, "El número es demasiado largo."),
});
export type ReceiptField = keyof z.input<typeof receiptSchema>;

/** Mensaje de WhatsApp del cliente a la tienda. */
export function transferWhatsAppText(orderNumber: number, total: number): string {
  return `Hola Home Deko, te escribo por la transferencia de mi pedido #${orderNumber} (${formatPrice(total)}).`;
}
