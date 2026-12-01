"use client";

import { useState, useTransition } from "react";
import { CreditCard, Loader2, PlugZap } from "lucide-react";
import { toast } from "sonner";
import { SectionCard } from "@/components/admin/section-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  setInstallmentsMpFallback,
  setNaveEnabled,
  testPaymentConnection,
  type ConnectionResult,
} from "../payment-actions";

export type ProviderStatus = {
  provider: "mercadopago" | "getnet" | "nave";
  name: string;
  configured: boolean;
  /** Nombres de las variables que faltan (nunca valores). */
  missing: string[];
  /** Getnet y Naranja X: "Sandbox (homologación)" / "Producción". */
  env: string | null;
  webhookUrl: string | null;
  /** Una aclaración debajo (por ejemplo, de dónde sale la URL del webhook). */
  note?: string;
};

export type PaymentsStatus = {
  providers: ProviderStatus[];
  installmentsMpFallback: boolean;
  naveSingleEnabled: boolean;
  naveInstallmentsEnabled: boolean;
  /** Cuotas prendidas en Configuración → Precios. */
  installmentsEnabled: boolean;
  /** Qué ve hoy el cliente en el checkout (con la configuración de este momento). */
  summary: { single: string; installments: string };
};

/**
 * "Pagos" — solo para el desarrollador. Estado de cada proveedor (credenciales
 * sí/no, nunca los valores), "Probar conexión" (no cobra nada), la regla de
 * qué proveedor cobra cada forma de pago y los interruptores: respaldo de
 * cuotas por Mercado Pago y Naranja X para 1 pago / para cuotas.
 */
export function PaymentsCard({ status }: { status: PaymentsStatus }) {
  const naveConfigured = status.providers.find((p) => p.provider === "nave")?.configured ?? false;
  return (
    <SectionCard
      icon={CreditCard}
      title="Pagos"
      description="Solo la ves vos (desarrollador). No muestra credenciales."
      contentClassName="flex flex-col gap-5 text-sm"
    >
      {/* La regla */}
      <div className="flex flex-col gap-2 rounded-lg bg-muted/60 p-3">
        <p className="font-medium">Quién cobra cada forma de pago</p>
        <ul className="flex flex-col gap-1 text-muted-foreground">
          <li>
            <span className="font-medium text-foreground">1 pago</span> (precio contado) → Mercado Pago, limitado a 1
            cuota.
          </li>
          <li>
            <span className="font-medium text-foreground">Cuotas</span> (precio de lista) → Getnet, con las cuotas
            elegidas.
          </li>
          <li>
            <span className="font-medium text-foreground">Respaldo</span> → si Getnet no está o no responde, las cuotas
            van por Mercado Pago (solo con su interruptor).
          </li>
          <li>
            <span className="font-medium text-foreground">Naranja X</span> → otra opción que elige el cliente («¿Con qué
            pagás?»), en los planes donde la prendas.
          </li>
        </ul>
        <dl className="mt-1 grid gap-1 border-t pt-2 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Hoy, 1 pago</dt>
            <dd className="font-medium">{status.summary.single}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Hoy, cuotas</dt>
            <dd className="font-medium">{status.summary.installments}</dd>
          </div>
        </dl>
      </div>

      {status.providers.map((p) => (
        <ProviderBlock key={p.provider} status={p} />
      ))}

      {/* Interruptores */}
      <div className="flex flex-col gap-4 border-t pt-4">
        <ToggleRow
          id="payments-mp-fallback"
          label="Usar Mercado Pago para cuotas si Getnet no está disponible"
          help="Prendelo solo si la cuenta de Mercado Pago de los dueños tiene cuotas sin interés: si no, Mercado Pago le cobra intereses al cliente. Apagado y sin Getnet (ni Naranja X), la opción de cuotas no aparece en la tienda."
          initial={status.installmentsMpFallback}
          save={(enabled) => setInstallmentsMpFallback(enabled)}
        />
        <ToggleRow
          id="payments-nave-single"
          label="Naranja X para 1 pago"
          help={`El cliente puede elegir Naranja X para pagar en 1 pago (precio contado). Ojo: a Nave no se le puede limitar las cuotas (A CONFIRMAR con Nave); si la cuenta ofrece cuotas, el cliente podría pagar en cuotas al precio de contado.${naveConfigured ? "" : " Sin credenciales de Naranja X no se ofrece aunque esté prendido."}`}
          initial={status.naveSingleEnabled}
          save={(enabled) => setNaveEnabled("single", enabled)}
        />
        <ToggleRow
          id="payments-nave-installments"
          label="Naranja X para cuotas"
          help={`El cliente puede elegir Naranja X para pagar en cuotas (precio de lista). Prendelo solo si la cuenta de Nave de los dueños tiene cuotas sin interés.${naveConfigured ? "" : " Sin credenciales de Naranja X no se ofrece aunque esté prendido."}`}
          initial={status.naveInstallmentsEnabled}
          save={(enabled) => setNaveEnabled("installments", enabled)}
        />
      </div>
    </SectionCard>
  );
}

/** Un interruptor que se guarda solo (y vuelve atrás si falla). */
function ToggleRow({
  id,
  label,
  help,
  initial,
  save,
}: {
  id: string;
  label: string;
  help: string;
  initial: boolean;
  save: (enabled: boolean) => Promise<ConnectionResult>;
}) {
  const [checked, setChecked] = useState(initial);
  const [saving, startSaving] = useTransition();

  function toggle(next: boolean) {
    const previous = checked;
    setChecked(next);
    startSaving(async () => {
      try {
        const result = await save(next);
        if (result.ok) toast.success(result.message);
        else {
          setChecked(previous);
          toast.error(result.error);
        }
      } catch {
        setChecked(previous);
        toast.error("No se pudo guardar. Revisá tu conexión e intentá de nuevo.");
      }
    });
  }

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-1">
        <Label htmlFor={id}>{label}</Label>
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {help}
        </p>
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={(value) => toggle(value === true)}
        disabled={saving}
        aria-describedby={`${id}-help`}
        className="mt-0.5"
      />
    </div>
  );
}

function ProviderBlock({ status: s }: { status: ProviderStatus }) {
  const [result, setResult] = useState<ConnectionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function probe() {
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await testPaymentConnection(s.provider));
      } catch {
        setResult({ ok: false, error: "No se pudo probar. Revisá tu conexión e intentá de nuevo." });
      }
    });
  }

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">{s.name}</p>
        {s.configured ? (
          <Badge className="bg-emerald-50 text-emerald-700">Configurado</Badge>
        ) : (
          <Badge className="bg-amber-50 text-amber-800">Sin configurar</Badge>
        )}
      </div>
      {!s.configured && s.missing.length > 0 && (
        <p className="text-xs text-muted-foreground">Faltan: {s.missing.join(", ")}.</p>
      )}
      <dl className="flex flex-col gap-1.5">
        {s.env !== null && <Row label="Ambiente">{s.env || "—"}</Row>}
        {s.webhookUrl && (
          <Row label="URL del webhook">
            <span className="font-mono text-xs break-all">{s.webhookUrl}</span>
          </Row>
        )}
      </dl>
      {s.note && <p className="text-xs text-muted-foreground">{s.note}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={probe} disabled={pending || !s.configured}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <PlugZap className="size-4" aria-hidden />}
          Probar conexión
        </Button>
        {result && (
          <p role="status" className={result.ok ? "text-emerald-700" : "text-destructive"}>
            {result.ok ? result.message : result.error}
          </p>
        )}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}
