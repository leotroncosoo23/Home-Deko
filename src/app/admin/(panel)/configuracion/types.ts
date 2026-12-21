/**
 * Tipos compartidos entre el servidor (data.ts, actions.ts) y los
 * componentes del navegador. No importa nada del servidor.
 */
import type { GlobalDiscountSettings } from "@/lib/global-discount";
import type { InstallmentCount } from "@/lib/pricing";
import type { SettingsField } from "./schema";

/** La configuración tal como la muestra el panel. */
export type AdminSettings = {
  /** Abierta ahora (a mano o por la fecha programada). */
  isLaunched: boolean;
  /** Se abrió a mano. */
  launchedManually: boolean;
  /** Apertura programada (ISO), o null. Tarjeta "Lanzamiento", solo desarrollador. */
  launchAt: string | null;
  whatsapp: string;
  instagram: string;
  tiktok: string;
  shippingCost: number;
  /** Envío gratis desde un monto (Envío). */
  freeShippingEnabled: boolean;
  freeShippingMin: number;
  storeAddress: string;
  storeHours: string;
  exchangeDays: number;
  businessName: string;
  cuit: string;
  contactEmail: string;
  dispatchTime: string;
  showPriceWithoutTaxes: boolean;
  nationalTaxPercent: number;
  listSurchargePercent: number;
  installmentsEnabled: boolean;
  installmentsMax: InstallmentCount;
  /** "Cobrar las cuotas con Mercado Pago" (tarjeta "Pagos", solo desarrollador). */
  installmentsMpFallback: boolean;
  /** Naranja X para 1 pago / para cuotas (tarjeta "Pagos", solo desarrollador). */
  naveSingleEnabled: boolean;
  naveInstallmentsEnabled: boolean;
  /** Tarjeta "Transferencia", solo desarrollador. */
  transferEnabled: boolean;
  transferDiscountPercent: number;
  transferReserveMinutes: number;
  /** Descuento general (Precios). */
  globalDiscount: GlobalDiscountSettings;
};

/** Lo que devuelve cada Server Action: o salió bien, o un mensaje claro. */
export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Partial<Record<SettingsField, string>> };
