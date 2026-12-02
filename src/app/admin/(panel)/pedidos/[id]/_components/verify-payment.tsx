"use client";

import { useState, useTransition } from "react";
import { Loader2, SearchCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { verifyProviderPayment } from "../../actions";
import { CopyButton } from "./copy-button";

/**
 * "Verificar pago en Mercado Pago / Naranja X": a diferencia de Getnet, los
 * dos tienen consulta de estado, así que el botón le pregunta al proveedor y
 * aplica lo que responda (lo mismo que haría el webhook si el aviso no
 * llegó). Nunca aprueba sin que el proveedor confirme el pago por el total.
 */
export function VerifyProviderPaymentButton({ orderId, providerName }: { orderId: string; providerName: string }) {
  const [pending, startTransition] = useTransition();
  function verify() {
    startTransition(async () => {
      try {
        const result = await verifyProviderPayment(orderId);
        if (result.ok) toast.success(result.message);
        else toast.error(result.error);
      } catch {
        toast.error("No se pudo verificar. Revisá tu conexión e intentá de nuevo.");
      }
    });
  }
  return (
    <Button type="button" variant="outline" size="sm" className="w-fit" onClick={verify} disabled={pending}>
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <SearchCheck className="size-4" aria-hidden />}
      Verificar pago en {providerName}
    </Button>
  );
}

/**
 * "Verificar pago" (Getnet). La doc oficial de Getnet Web Checkout no
 * publica una consulta de estado (A CONFIRMAR con Getnet): por eso el botón
 * muestra el código del pago para buscarlo a mano en el portal. Si Getnet
 * confirma un endpoint de consulta, se suma en src/lib/payments/getnet.ts y
 * este botón pasa a consultarlo.
 */
export function VerifyPaymentButton({ intentId, paymentId }: { intentId: string; paymentId: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setOpen(true)}>
        <SearchCheck className="size-4" aria-hidden />
        Verificar pago
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Verificar el pago en Getnet</DialogTitle>
            <DialogDescription>
              Entrá al portal de Getnet y buscá la operación con este código. Ahí ves si el pago se aprobó, se rechazó o
              quedó sin terminar.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3">
              <span className="text-xs font-medium text-muted-foreground">Código del pago (payment intent)</span>
              <span className="flex items-center justify-between gap-2">
                <span className="font-mono break-all">{intentId}</span>
                <CopyButton text={intentId} label="Copiar el código del pago" />
              </span>
            </div>
            {paymentId && (
              <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3">
                <span className="text-xs font-medium text-muted-foreground">N.º de operación</span>
                <span className="flex items-center justify-between gap-2">
                  <span className="font-mono break-all">{paymentId}</span>
                  <CopyButton text={paymentId} label="Copiar el número de operación" />
                </span>
              </div>
            )}
            <p className="text-muted-foreground">
              Si en Getnet el pago figura aprobado por el total del pedido y acá sigue esperando, puede que el aviso de
              Getnet no haya llegado: no lo despaches hasta resolverlo con quien administra la tienda online.
            </p>
          </div>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cerrar</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
