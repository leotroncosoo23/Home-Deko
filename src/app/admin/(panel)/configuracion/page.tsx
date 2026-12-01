import type { Metadata } from "next";
import { Suspense } from "react";
import { HelpSheet } from "@/components/admin/help-sheet";
import { PageHeader } from "@/components/admin/page-header";
import { getNavItem } from "@/components/admin/nav-items";
import { Skeleton } from "@/components/ui/skeleton";
import { isDeveloper } from "@/lib/auth";
import {
  getnetConfigured,
  joinOr,
  mercadoPagoConfigured,
  missingGetnetVars,
  missingMercadoPagoVars,
  missingNaveVars,
  naveConfigured,
  paymentAvailability,
  paymentCopy,
} from "@/lib/payments/config";
import { providersFor, type PaymentPlan } from "@/lib/payments/routing";
import { siteUrl } from "@/lib/site-url";
import { getSettingsForAdmin } from "./data";
import { missingForLaunch } from "./schema";
import type { AdminSettings } from "./types";
import { LaunchCard } from "./_components/launch-card";
import { PaymentsCard, type PaymentsStatus } from "./_components/payments-card";
import { SettingsForm } from "./_components/settings-form";

const section = getNavItem("/admin/configuracion");

export const metadata: Metadata = { title: "Configuración" };

/**
 * /admin/configuracion
 *
 * El encabezado es estático; la configuración se lee de la base (con
 * requireAdmin, dentro de getSettingsForAdmin), así que va en <Suspense>.
 */
export default function SettingsPage() {
  return (
    <>
      <PageHeader
        title={section.title}
        description={section.description}
        actions={<HelpSheet guia="configuracion" />}
      />
      <Suspense fallback={<SettingsSkeleton />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const settings = await getSettingsForAdmin();
  // key: después de guardar, el formulario arranca de nuevo con lo guardado
  // (sin los interruptores que se guardan por su cuenta).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { isLaunched, installmentsMpFallback, naveSingleEnabled, naveInstallmentsEnabled, ...formSettings } = settings;
  const developer = await isDeveloper();
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <LaunchCard isLaunched={isLaunched} missing={missingForLaunch(settings)} />
      <SettingsForm key={JSON.stringify(formSettings)} settings={settings} />
      {developer && <PaymentsCard status={paymentsStatus(settings)} />}
    </div>
  );
}

/** Para la tarjeta del desarrollador: solo sí/no y nombres de variables, nunca valores. */
function paymentsStatus(settings: AdminSettings): PaymentsStatus {
  const base = siteUrl();
  const envLabel = (env: string | undefined) =>
    env === "sandbox" ? "Sandbox (homologación)" : env === "production" ? "Producción" : "";
  const availability = paymentAvailability(settings);
  // "Mercado Pago" o, si el cliente puede elegir, "Mercado Pago o Naranja X".
  const who = (plan: PaymentPlan) => {
    const providers = providersFor(plan, availability);
    if (providers.length > 0) return joinOr(providers.map((p) => paymentCopy(p).name));
    return plan === "installments" && !settings.installmentsEnabled ? "Apagadas en Precios" : "No se ofrece";
  };
  return {
    providers: [
      {
        provider: "mercadopago",
        name: "Mercado Pago",
        configured: mercadoPagoConfigured(),
        missing: missingMercadoPagoVars(),
        env: null,
        webhookUrl: base ? `${base}/api/mercadopago/webhook` : null,
      },
      {
        provider: "getnet",
        name: "Getnet",
        configured: getnetConfigured(),
        missing: missingGetnetVars(),
        env: envLabel(process.env.GETNET_ENV?.trim()),
        webhookUrl: base ? `${base}/api/getnet/webhook` : null,
      },
      {
        provider: "nave",
        name: "Naranja X (Nave)",
        configured: naveConfigured(),
        missing: missingNaveVars(),
        env: envLabel(process.env.NAVE_ENV?.trim()),
        webhookUrl: base ? `${base}/api/nave/webhook` : null,
        note: "No hace falta cargar el webhook en Nave: la tienda manda la URL en cada pago, con una clave propia de cada pedido.",
      },
    ],
    installmentsMpFallback: settings.installmentsMpFallback,
    naveSingleEnabled: settings.naveSingleEnabled,
    naveInstallmentsEnabled: settings.naveInstallmentsEnabled,
    installmentsEnabled: settings.installmentsEnabled,
    summary: { single: who("single"), installments: who("installments") },
  };
}

function SettingsSkeleton() {
  return (
    <div className="flex max-w-3xl flex-col gap-6" aria-busy aria-label="Cargando la configuración">
      {[2, 3, 3, 3].map((rows, i) => (
        <div key={i} className="flex flex-col gap-4 surface-card p-5">
          <div className="flex items-center gap-3">
            <Skeleton className="size-9 rounded-full" />
            <div className="flex flex-col gap-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-64" />
            </div>
          </div>
          {Array.from({ length: rows }, (_, j) => (
            <Skeleton key={j} className="h-8 w-full" />
          ))}
        </div>
      ))}
    </div>
  );
}
