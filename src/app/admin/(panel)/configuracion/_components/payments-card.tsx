"use client";

import { useState, useTransition } from "react";
import { CreditCard, Loader2, PlugZap } from "lucide-react";
import { toast } from "sonner";
import { SectionCard } from "@/components/admin/section-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { setInstallmentsMpFallback, testPaymentConnection, type ConnectionResult } from "../payment-actions";

export type ProviderStatus = {
  provider: "mercadopago" | "getnet";
  name: string;
  configured: boolean;
  /** Nombres de las variables que faltan (nunca valores). */
  missing: string[];
  /** Solo Getnet: "Sandbox (homologación)" / "Producción". */
  env: string | null;
  webhookUrl: string | null;
};

export type PaymentsStatus = {
  providers: ProviderStatus[];
  installmentsMpFallback: boolean;
  /** Cuotas prendidas en Configuración → Precios. */
  installmentsEnabled: boolean;
  /** Qué ve hoy el cliente en el checkout (con la configuración de este momento). */
  summary: { single: string; installments: string };
};

/**
 * "Pagos" — solo para el desarrollador. Estado de cada proveedor (credenciales
 * sí/no, nunca los valores), "Probar conexión" (no cobra nada), la regla de
 * qué proveedor cobra cada forma de pago y el interruptor del respaldo de
 * cuotas por Mercado Pago.
 */
export function PaymentsCard({ status }: { status: PaymentsStatus }) {
  const [fallback, setFallback] = useState(status.installmentsMpFallback);
  const [saving, startSaving] = useTransition();

  function toggleFallback(checked: boolean) {
    const previous = fallback;
    setFallback(checked);
    startSaving(async () => {
      try {
        const result = await setInstallmentsMpFallback(checked);
        if (result.ok) toast.success(result.message);
        else {
          setFallback(previous);
          toast.error(result.error);
        }
      } catch {
        setFallback(previous);
        toast.error("No se pudo guardar. Revisá tu conexión e intentá de nuevo.");
      }
    });
  }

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
            van por Mercado Pago (solo con el interruptor de abajo).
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

      {/* Respaldo de cuotas */}
      <div className="flex items-start justify-between gap-4 border-t pt-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="payments-mp-fallback">Usar Mercado Pago para cuotas si Getnet no está disponible</Label>
          <p id="payments-mp-fallback-help" className="text-xs text-muted-foreground">
            Prendelo solo si la cuenta de Mercado Pago de los dueños tiene cuotas sin interés: si no, Mercado Pago le
            cobra intereses al cliente. Apagado y sin Getnet, la opción de cuotas no aparece en la tienda.
          </p>
        </div>
        <Switch
          id="payments-mp-fallback"
          checked={fallback}
          onCheckedChange={(checked) => toggleFallback(checked === true)}
          disabled={saving}
          aria-describedby="payments-mp-fallback-help"
          className="mt-0.5"
        />
      </div>
    </SectionCard>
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
