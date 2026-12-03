"use client";

import { useId, useState, useTransition } from "react";
import { CalendarClock, CheckCircle2, Hammer, Loader2, Rocket, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { SectionCard } from "@/components/admin/section-card";
import { LaunchCountdown } from "@/components/launch-countdown";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatLaunchDate, isoToArgentinaLocal } from "@/lib/launch";
import { scheduleStoreLaunch, setStoreLaunchedNow } from "../actions";
import { settingsFieldId, type LaunchRequirement } from "../schema";

/**
 * "Lanzamiento" — SOLO el desarrollador.
 *
 *   - Programar la apertura: fecha y hora (Argentina). A esa hora la tienda
 *     se abre sola (el proxy lo revisa en cada visita: src/lib/launch.ts).
 *     Cuenta regresiva acá y en la página "Muy pronto".
 *   - "Mostrar la tienda ahora": abre (o vuelve a cerrar) en el momento,
 *     siempre con confirmación.
 *   - Chequeo previo: datos obligatorios que faltan (bloquean) y pagos (avisa).
 */
export function LaunchCard({
  isLaunched,
  launchAt,
  missing,
  payments,
}: {
  /** Abierta ahora (a mano o por la fecha). */
  isLaunched: boolean;
  /** Apertura programada (ISO), o null. */
  launchAt: string | null;
  /** Datos obligatorios que faltan GUARDAR (ver LAUNCH_REQUIRED). */
  missing: LaunchRequirement[];
  /** Qué ve hoy el cliente al pagar ("1 pago: Mercado Pago · cuotas: Mercado Pago"), y si hay con qué cobrar. */
  payments: { ready: boolean; summary: string; testCredentials: boolean };
}) {
  const id = useId();
  const scheduled = !isLaunched && launchAt !== null;
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [when, setWhen] = useState(launchAt && !isLaunched ? isoToArgentinaLocal(launchAt) : "");
  const [pending, startTransition] = useTransition();
  const next = !isLaunched;
  const blocked = !isLaunched && missing.length > 0;

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string) {
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          toast.success(success);
          setConfirmOpen(false);
        } else toast.error(result.error);
      } catch {
        toast.error("No se pudo guardar. Revisá tu conexión e intentá de nuevo.");
      }
    });
  }

  return (
    <SectionCard
      icon={Rocket}
      title="Lanzamiento"
      description="Solo la ves vos (desarrollador). Mientras la tienda no esté abierta, los visitantes ven «Muy pronto»."
      action={
        isLaunched ? (
          <Badge className="bg-emerald-50 text-emerald-700">Abierta</Badge>
        ) : scheduled ? (
          <Badge className="bg-amber-50 text-amber-800">Programada</Badge>
        ) : (
          <Badge variant="secondary" className="text-muted-foreground">
            En construcción
          </Badge>
        )
      }
      contentClassName="flex flex-col gap-5 text-sm"
    >
      {/* Estado y cuenta regresiva */}
      {scheduled && launchAt && (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-muted/60 p-4 text-center">
          <p className="font-medium">
            Se abre sola el <span className="font-semibold">{formatLaunchDate(launchAt)}</span> (hora de Argentina)
          </p>
          <LaunchCountdown launchAt={launchAt} />
        </div>
      )}
      {isLaunched && (
        <p className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-emerald-800">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          La tienda está abierta: todos pueden ver los productos y comprar.
        </p>
      )}

      {/* Chequeo previo */}
      {!isLaunched && (
        <div className="flex flex-col gap-2">
          <p className="font-medium">Antes de abrir</p>
          <CheckRow ok={missing.length === 0}>
            {missing.length === 0 ? (
              "Datos del comercio completos."
            ) : (
              <>
                Falta completar (en esta página, más abajo):{" "}
                {missing.map((m, i) => (
                  <span key={m.field}>
                    {i > 0 && ", "}
                    <a
                      href={`#${settingsFieldId(m.field)}`}
                      onClick={(e) => {
                        const input = document.getElementById(settingsFieldId(m.field));
                        if (!input) return;
                        e.preventDefault();
                        input.scrollIntoView({ behavior: "smooth", block: "center" });
                        input.focus({ preventScroll: true });
                      }}
                      className="font-medium underline underline-offset-4"
                    >
                      {m.label}
                    </a>
                  </span>
                ))}
                .
              </>
            )}
          </CheckRow>
          <CheckRow ok={payments.ready && !payments.testCredentials}>
            {!payments.ready
              ? "No hay ningún medio de pago configurado: los clientes verían «escribinos por WhatsApp» al pagar."
              : payments.testCredentials
                ? `Mercado Pago tiene credenciales de PRUEBA: los pagos no serían reales. (${payments.summary})`
                : `Pagos: ${payments.summary}.`}
          </CheckRow>
        </div>
      )}

      {/* Programar */}
      {!isLaunched && (
        <div className="flex flex-col gap-2 border-t pt-4">
          <Label htmlFor={`${id}-when`} className="flex items-center gap-2">
            <CalendarClock className="size-4" aria-hidden />
            Programar la apertura (hora de Argentina)
          </Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={`${id}-when`}
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              className="w-auto"
              disabled={pending}
            />
            <Button
              type="button"
              size="sm"
              disabled={pending || blocked || !when}
              onClick={() => run(() => scheduleStoreLaunch(when), "Listo: la tienda se abre sola a esa hora.")}
            >
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {scheduled ? "Cambiar fecha" : "Programar"}
            </Button>
            {scheduled && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => {
                  setWhen("");
                  run(() => scheduleStoreLaunch(null), "Se quitó la fecha programada.");
                }}
              >
                Quitar fecha
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            A esa hora la tienda se abre sola, sin que nadie tenga que hacer nada. La página «Muy pronto» muestra la
            fecha y una cuenta regresiva.
          </p>
        </div>
      )}

      {/* Mostrar ahora / volver a cerrar */}
      <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
        <div className="flex flex-col gap-0.5">
          <Label htmlFor={id}>Mostrar la tienda ahora</Label>
          <p className="text-xs text-muted-foreground">
            {isLaunched
              ? "Apagalo solo si algo sale mal: los visitantes vuelven a ver «Muy pronto»."
              : "Abre la tienda en este momento, sin esperar la fecha programada."}
          </p>
        </div>
        <Switch
          id={id}
          checked={isLaunched}
          onCheckedChange={() => setConfirmOpen(true)}
          disabled={pending || blocked}
        />
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={(open) => !pending && setConfirmOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia className={next ? "bg-emerald-50" : undefined}>
              {next ? <Rocket className="text-emerald-700" /> : <Hammer className="text-muted-foreground" />}
            </AlertDialogMedia>
            <AlertDialogTitle>{next ? "¿Abrir la tienda ahora?" : "¿Volver al modo construcción?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {next
                ? "Desde ahora, cualquier persona que entre al sitio va a ver la tienda y va a poder comprar. Si había una fecha programada, se borra."
                : "Los visitantes van a ver de nuevo la página «Muy pronto» y no van a poder comprar. Si había una fecha programada, se borra."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                run(
                  () => setStoreLaunchedNow(next),
                  next ? "¡La tienda está abierta!" : "La tienda volvió al modo construcción.",
                )
              }
              disabled={pending}
            >
              {pending && <Loader2 className="animate-spin" />}
              {next ? "Sí, abrir ahora" : "Sí, volver a construcción"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SectionCard>
  );
}

function CheckRow({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <p className={ok ? "flex gap-2 text-emerald-800" : "flex gap-2 text-amber-900"}>
      {ok ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
      ) : (
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
      )}
      <span>{children}</span>
    </p>
  );
}
