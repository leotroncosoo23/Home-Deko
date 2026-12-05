import { z } from "zod";
import { parseInteger, parseMoney } from "@/lib/format";
import { GLOBAL_DISCOUNT_LABEL_MAX, GLOBAL_DISCOUNT_MAX, GLOBAL_DISCOUNT_MIN } from "@/lib/global-discount";
import { INSTALLMENT_OPTIONS, type InstallmentCount } from "@/lib/pricing";

/**
 * Validación del formulario de Configuración. Se usa en el navegador (para
 * avisar al instante) y otra vez en el servidor (actions.ts), que no confía
 * en lo que manda el navegador.
 *
 * Además de validar, LIMPIA lo que escriben las personas:
 *   - WhatsApp "+54 9 2945 12-3456"            → "5492945123456"
 *   - Instagram "@homedeko.hogar" o el link     → "homedeko.hogar"
 *   - CUIT "20-12345678-6"                      → "20123456786"
 *   - Envío "20.000"                            → 20000
 *   - Envío gratis desde "80.000"               → 80000
 *   - Impuestos "10,5"                          → 10.5
 *   - Descuento en 1 pago "15 %"                → 15
 */

export const SETTINGS_FIELDS = [
  "whatsapp",
  "instagram",
  "tiktok",
  "shippingCost",
  "freeShippingEnabled",
  "freeShippingMin",
  "dispatchTime",
  "storeAddress",
  "storeHours",
  "exchangeDays",
  "businessName",
  "cuit",
  "contactEmail",
  "showPriceWithoutTaxes",
  "nationalTaxPercent",
  "listSurchargePercent",
  "installmentsEnabled",
  "installmentsMax",
  "globalDiscountEnabled",
  "globalDiscountPercent",
  "globalDiscountLabel",
  "globalDiscountStartsOn",
  "globalDiscountEndsOn",
  "couponsDuringGlobalDiscount",
] as const;

export type SettingsField = (typeof SETTINGS_FIELDS)[number];

/** Lo que se escribe en el formulario (todo texto). */
export type SettingsInput = Record<SettingsField, string>;

export const SHIPPING_MAX = 10_000_000;
/** Igual que el check de la base (free_shipping_min). */
export const FREE_SHIPPING_MAX = 100_000_000;
export const EXCHANGE_DAYS_MAX = 365;
/** El % de impuestos nacionales tiene que ser menor a 100 (igual que en la base). */
export const TAX_PERCENT_MAX = 99.99;
/** Recargo para el precio de lista: hasta 999 % (la base acepta menos de 1000). */
export const LIST_SURCHARGE_MAX = 999;

/** Saca el link, la "@" y espacios: queda solo el nombre de usuario. */
function cleanHandle(value: string) {
  return value
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(www\.)?(instagram|tiktok)\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
}

/** Dígito verificador del CUIT/CUIL (algoritmo de ARCA, módulo 11). */
export function isValidCuit(digits: string) {
  if (!/^\d{11}$/.test(digits)) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(digits[i]), 0);
  const rest = 11 - (sum % 11);
  const check = rest === 11 ? 0 : rest === 10 ? 9 : rest;
  return check === Number(digits[10]);
}

const optionalText = (max: number) =>
  z.string().trim().max(max, `Máximo ${max} caracteres.`);

/** Día opcional del selector de fecha ("AAAA-MM-DD"); vacío = sin fecha (null). */
const optionalDay = z
  .string()
  .trim()
  .refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))), {
    message: "Elegí una fecha válida.",
  })
  .transform((v) => v || null);

export const settingsSchema = z.object({
  whatsapp: z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v === "" || /^\d{10,15}$/.test(v), {
      message: "Escribí el número completo con el código de país (ej.: 5492945123456).",
    }),
  instagram: z
    .string()
    .transform(cleanHandle)
    .refine((v) => /^[A-Za-z0-9._]{0,30}$/.test(v), {
      message: "Solo el usuario: letras, números, puntos y guiones bajos (ej.: homedeko.hogar).",
    }),
  tiktok: z
    .string()
    .transform(cleanHandle)
    .refine((v) => /^[A-Za-z0-9._]{0,24}$/.test(v), {
      message: "Solo el usuario: letras, números, puntos y guiones bajos.",
    }),
  shippingCost: z
    .string()
    .transform((v) => parseMoney(v))
    .refine((v) => v !== null, { message: "Escribí el costo del envío (puede ser 0)." })
    .refine((v) => v === null || (!Number.isNaN(v) && v >= 0 && v <= SHIPPING_MAX), {
      message: "Escribí un monto válido (ej.: 20.000).",
    })
    .transform((v) => v as number),
  // Envío gratis desde un monto (src/lib/shipping.ts). El monto se guarda
  // siempre (la base exige 1 o más): apagado, queda para la próxima vez.
  freeShippingEnabled: z.string().transform((v) => v === "true"),
  freeShippingMin: z
    .string()
    .transform((v) => parseMoney(v))
    .refine((v) => v !== null && !Number.isNaN(v) && v >= 1 && v <= FREE_SHIPPING_MAX, {
      message: "Escribí desde qué monto el envío es gratis (ej.: 80.000).",
    })
    .transform((v) => v as number),
  // Texto libre que se lee en la tienda y en los mails: "Despachamos tu pedido en {plazo}".
  dispatchTime: optionalText(60),
  storeAddress: optionalText(200),
  storeHours: optionalText(300),
  exchangeDays: z
    .string()
    .transform((v) => parseInteger(v))
    .refine((v) => v !== null && !Number.isNaN(v) && v <= EXCHANGE_DAYS_MAX, {
      message: `Escribí una cantidad de días entre 0 y ${EXCHANGE_DAYS_MAX} (0 = no se aceptan cambios por gusto).`,
    })
    .transform((v) => v as number),
  businessName: optionalText(120),
  cuit: z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v === "" || isValidCuit(v), {
      message: "Revisá el CUIT: son 11 números (ej.: 20-12345678-6).",
    }),
  contactEmail: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => v === "" || z.email().safeParse(v).success, {
      message: "Escribí un email válido (ej.: hola@homedeko.com).",
    })
    .refine((v) => v.length <= 254, { message: "El email es demasiado largo." }),
  // Interruptor: llega como texto "true" / "false" (el formulario manda todo como texto).
  showPriceWithoutTaxes: z.string().transform((v) => v === "true"),
  nationalTaxPercent: z
    .string()
    .transform((v) => parseMoney(v.replace("%", "")))
    .refine((v) => v !== null && !Number.isNaN(v) && v >= 0 && v <= TAX_PERCENT_MAX, {
      message: "Escribí un porcentaje entre 0 y 99 (ej.: 21).",
    })
    .transform((v) => v as number),
  // Precio de lista (cuotas) = contado + este %. 0 = sin recargo (lista igual a contado).
  listSurchargePercent: z
    .string()
    .transform((v) => parseMoney(v.replace("%", "")))
    .refine((v) => v !== null && !Number.isNaN(v) && v >= 0 && v <= LIST_SURCHARGE_MAX, {
      message: `Escribí un porcentaje entre 0 y ${LIST_SURCHARGE_MAX} (ej.: 24). 0 = sin recargo.`,
    })
    .transform((v) => v as number),
  installmentsEnabled: z.string().transform((v) => v === "true"),
  installmentsMax: z
    .string()
    .transform((v) => Number(v))
    .refine((v) => INSTALLMENT_OPTIONS.includes(v as InstallmentCount), {
      message: "Elegí 3, 6, 9 o 12 cuotas.",
    })
    .transform((v) => v as InstallmentCount),
  // ---- Descuento general (src/lib/global-discount.ts) ----
  globalDiscountEnabled: z.string().transform((v) => v === "true"),
  globalDiscountPercent: z
    .string()
    .transform((v) => parseInteger(v.replace("%", "")))
    .refine((v) => v !== null && !Number.isNaN(v) && v >= GLOBAL_DISCOUNT_MIN && v <= GLOBAL_DISCOUNT_MAX, {
      message: `Escribí un porcentaje entero entre ${GLOBAL_DISCOUNT_MIN} y ${GLOBAL_DISCOUNT_MAX} (ej.: 20).`,
    })
    .transform((v) => v as number),
  // Se guarda tal cual la escriben, sin espacios de más ("BLACK FRIDAY", "Aniversario").
  globalDiscountLabel: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, " "))
    .refine((v) => v.length <= GLOBAL_DISCOUNT_LABEL_MAX, {
      message: `Máximo ${GLOBAL_DISCOUNT_LABEL_MAX} caracteres (ej.: BLACK FRIDAY).`,
    }),
  globalDiscountStartsOn: optionalDay,
  globalDiscountEndsOn: optionalDay,
  couponsDuringGlobalDiscount: z.string().transform((v) => v === "true"),
});

export type SettingsValues = z.output<typeof settingsSchema>;

// ---------------------------------------------------------------------------
// Datos obligatorios para lanzar la tienda
// ---------------------------------------------------------------------------

/**
 * Sin estos datos la tienda NO se puede lanzar (y, ya lanzada, no se pueden
 * borrar): los datos del comercio son obligatorios por ley para vender
 * online y el WhatsApp es el contacto del botón flotante.
 * `section` es el nombre de la tarjeta donde se cargan (tal cual en pantalla).
 */
export type LaunchRequirement = { field: SettingsField; label: string; section: string };

export const LAUNCH_REQUIRED: LaunchRequirement[] = [
  { field: "businessName", label: "Nombre o razón social", section: "Datos del comercio" },
  { field: "cuit", label: "CUIT", section: "Datos del comercio" },
  { field: "contactEmail", label: "Email de contacto", section: "Datos del comercio" },
  { field: "whatsapp", label: "WhatsApp", section: "Redes y contacto" },
];

/** Lo que falta para poder lanzar (vacío = se puede). */
export function missingForLaunch(values: Partial<Record<SettingsField, string | number | boolean>>) {
  return LAUNCH_REQUIRED.filter(({ field }) => String(values[field] ?? "").trim() === "");
}

/** id fijo de cada campo del formulario (el aviso de lanzamiento lleva hasta ahí). */
export function settingsFieldId(field: SettingsField) {
  return `config-${field}`;
}

/**
 * Valida y devuelve los datos limpios, o un error por campo.
 * `isLaunched`: con la tienda lanzada, los datos de LAUNCH_REQUIRED no se pueden dejar vacíos.
 */
export function validateSettings(
  input: SettingsInput,
  { isLaunched = false }: { isLaunched?: boolean } = {},
): { ok: true; data: SettingsValues } | { ok: false; fieldErrors: Partial<Record<SettingsField, string>> } {
  const result = settingsSchema.safeParse(input);
  const fieldErrors: Partial<Record<SettingsField, string>> = {};

  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = issue.path[0] as SettingsField;
      fieldErrors[field] ??= issue.message;
    }
  }
  if (isLaunched) {
    for (const { field, label } of missingForLaunch(input)) {
      fieldErrors[field] ??= `${label}: es obligatorio mientras la tienda está lanzada.`;
    }
  }

  // Descuento general: "hasta" no puede ser antes de "desde" (igual que el check de la base).
  if (result.success) {
    const { globalDiscountStartsOn: from, globalDiscountEndsOn: to } = result.data;
    if (from && to && to < from) {
      fieldErrors.globalDiscountEndsOn ??= "La fecha de fin tiene que ser igual o posterior a la de inicio.";
    }
  }

  if (result.success && Object.keys(fieldErrors).length === 0) return { ok: true, data: result.data };
  return { ok: false, fieldErrors };
}
