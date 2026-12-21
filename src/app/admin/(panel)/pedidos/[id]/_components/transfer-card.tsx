"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Ban, Banknote, CircleCheck, ExternalLink, FileText, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { SectionCard } from "@/components/admin/section-card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { TransferStatus } from "@/lib/transfer";
import { confirmTransfer, rejectTransfer } from "../../actions";
import type { ActionResult } from "../../types";

type Transfer = {
  status: TransferStatus;
  account: string;
  receipt: { isPdf: boolean } | null;
  /** Fechas ya escritas en hora de Argentina. */
  receiptAt: string | null;
  paidAt: string | null;
  payerName: string | null;
  operation: string | null;
  rejectReason: string | null;
  /** Otros pedidos con el mismo archivo o el mismo n.º de operación. */
  sameFile: number[];
  sameOperation: number[];
};
type Dialog = "confirm" | "again" | "cancel";

const HEAD: Record<"receipt" | "waiting" | "rejected" | "expired", { title: string; text: string }> = {
  receipt: {
    title: "Prioridad: confirmá la transferencia",
    text: "El cliente ya mandó el comprobante. Buscá la plata en la cuenta.",
  },
  waiting: { title: "Esperando la transferencia", text: "El cliente todavía no mandó el comprobante." },
  rejected: { title: "Esperando otro comprobante", text: "Le pediste al cliente que lo mande de nuevo." },
  expired: {
    title: "Venció el tiempo para transferir",
    text: "El stock reservado volvió. Si la plata entró igual, podés confirmarla.",
  },
};

const list = (n: number[]) => n.map((x) => `#${x}`).join(", ");

/**
 * Pedido por transferencia sin confirmar: qué buscar en la cuenta (monto, a
 * nombre de quién, fecha y hora), el comprobante y qué hacer con él.
 */
export function TransferCard({
  orderId,
  number,
  total,
  transfer: t,
  expiresAt,
  stockReserved,
}: {
  orderId: string;
  number: number;
  total: string;
  transfer: Transfer;
  expiresAt: string | null;
  stockReserved: boolean;
}) {
  const [open, setOpen] = useState(false);
  // Aparte de `open`: mientras el diálogo se cierra, sigue mostrando su texto.
  const [dialog, setDialog] = useState<Dialog>("confirm");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const head = HEAD[t.status as keyof typeof HEAD] ?? HEAD.waiting;
  const received = t.status === "receipt";
  const receiptUrl = `/admin/pedidos/${orderId}/comprobante`;

  function show(next: Dialog) {
    setDialog(next);
    setOpen(true);
  }

  function run(action: () => Promise<ActionResult>) {
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          toast.success(result.message);
          setOpen(false);
          setReason("");
        } else toast.error(result.error);
      } catch {
        toast.error("No se pudo completar. Revisá tu conexión e intentá de nuevo.");
      }
    });
  }

  const rows: [string, string | null][] = [
    ["Monto a encontrar", total],
    ["A nombre de", t.payerName],
    ["Fecha y hora de la transferencia", t.paidAt],
    ["N.º de operación", t.operation],
    ["Comprobante recibido", t.receiptAt],
    ["Cuenta", t.account],
    ["Tiene tiempo hasta", received || t.status === "expired" ? null : expiresAt],
  ];

  return (
    <SectionCard icon={Banknote} title={head.title} description={head.text} contentClassName="flex flex-col gap-4 text-sm">
      {(t.sameFile.length > 0 || t.sameOperation.length > 0) && (
        <p role="alert" className="flex gap-2 rounded-lg border border-brand/30 bg-brand-soft p-3 text-brand">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <strong className="font-semibold">Ojo:</strong>{" "}
            {t.sameFile.length > 0
              ? `este mismo comprobante ya se mandó en otro pedido (${list(t.sameFile)}).`
              : `este número de operación ya se usó en otro pedido (${list(t.sameOperation)}).`}{" "}
            Asegurate de que haya entrado una transferencia por cada pedido.
          </span>
        </p>
      )}
      {received && !stockReserved && (
        <p role="alert" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>El comprobante llegó tarde y ya no alcanzaba el stock. Si sigue sin alcanzar al confirmar, el pedido queda «Pagado sin stock».</span>
        </p>
      )}

      <div className="flex flex-col gap-4 sm:flex-row">
        <dl className="flex min-w-0 flex-1 flex-col gap-2.5">
          {rows
            .filter(([, value]) => value)
            .map(([label, value], i) => (
              <div key={label} className="flex flex-col">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className={i === 0 ? "text-xl font-semibold tabular-nums" : "font-medium break-words"}>{value}</dd>
              </div>
            ))}
          {t.status === "rejected" && t.rejectReason && (
            <div className="flex flex-col">
              <dt className="text-xs text-muted-foreground">Lo que le escribiste</dt>
              <dd>{t.rejectReason}</dd>
            </div>
          )}
        </dl>
        {t.receipt && (
          <a
            href={receiptUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full shrink-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-lg border bg-muted/40 p-2 text-center font-medium hover:bg-muted sm:w-48"
          >
            {t.receipt.isPdf ? (
              <FileText className="my-6 size-10 text-muted-foreground" aria-hidden />
            ) : (
              // Imagen privada con un link temporal: no pasa por el optimizador de imágenes.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={receiptUrl} alt="Comprobante de la transferencia" className="max-h-56 w-full rounded object-contain" />
            )}
            <span className="inline-flex items-center gap-1">
              Ver el comprobante <ExternalLink className="size-3.5" aria-hidden />
            </span>
          </a>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button onClick={() => show("confirm")}>
          <CircleCheck /> Confirmar que entró la plata
        </Button>
        {received && (
          <Button variant="outline" className="bg-background" onClick={() => show("again")}>
            <RotateCcw /> Pedir otro comprobante
          </Button>
        )}
        <Button
          variant="outline"
          className="bg-background text-destructive hover:text-destructive"
          onClick={() => show("cancel")}
        >
          <Ban /> Cancelar pedido
        </Button>
      </div>

      <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {dialog === "confirm"
                ? `¿Entraron ${total} en la cuenta?`
                : dialog === "again"
                  ? "¿Pedirle otro comprobante?"
                  : `¿Cancelar el pedido #${number}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {dialog === "confirm"
                ? `Confirmá solo si la ves en la cuenta${t.payerName ? `, a nombre de ${t.payerName}` : ""}. El comprobante solo no alcanza: se puede falsificar.`
                : dialog === "again"
                  ? "Le mandamos un mail con lo que escribas y vuelve a correr el tiempo para mandarlo."
                  : `${stockReserved ? "Los productos vuelven al stock. " : ""}Si la plata entró, hay que devolverla a mano. Esto no se puede deshacer.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {dialog !== "confirm" && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`transfer-reason-${orderId}`}>
                {dialog === "again" ? "¿Qué pasó? (lo lee el cliente)" : "Motivo (opcional, lo lee el cliente)"}
              </Label>
              <Textarea
                id={`transfer-reason-${orderId}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                rows={3}
                placeholder="Ej.: No encontramos la transferencia. ¿Nos mandás el comprobante completo?"
              />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Volver</AlertDialogCancel>
            {dialog === "confirm" ? (
              <AlertDialogAction disabled={pending} onClick={() => run(() => confirmTransfer(orderId))}>
                {pending ? <Loader2 className="animate-spin" /> : <CircleCheck />} Sí, confirmar
              </AlertDialogAction>
            ) : (
              <AlertDialogAction
                variant="outline"
                className={dialog === "cancel" ? "text-destructive" : undefined}
                disabled={pending || (dialog === "again" && reason.trim() === "")}
                onClick={() => run(() => rejectTransfer(orderId, reason, dialog === "cancel"))}
              >
                {pending && <Loader2 className="animate-spin" />}
                {dialog === "again" ? "Pedir otro comprobante" : "Sí, cancelar el pedido"}
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SectionCard>
  );
}
