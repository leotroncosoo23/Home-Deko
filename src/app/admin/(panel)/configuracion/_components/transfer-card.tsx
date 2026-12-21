"use client";

import { useState, useTransition } from "react";
import { Banknote, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { SectionCard } from "@/components/admin/section-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatPrice } from "@/lib/format";
import { transferPrice } from "@/lib/pricing";
import { transferSettingsSchema, type TransferSettingsField, type TransferSettingsInput } from "@/lib/transfer";
import { saveTransferSettings } from "../payment-actions";

const UNITS = [
  { value: "min", label: "minutos" },
  { value: "h", label: "horas" },
];
const EXAMPLE = 50_000;

/**
 * "Transferencia" — solo para el desarrollador. Prender o apagar, % de
 * descuento, cuánto se reserva el stock y la cuenta donde entra la plata.
 */
export function TransferCard({ initial }: { initial: TransferSettingsInput }) {
  const inHours = initial.reserveMinutes % 60 === 0;
  const [enabled, setEnabled] = useState(initial.enabled);
  const [percent, setPercent] = useState(String(initial.discountPercent));
  const [amount, setAmount] = useState(String(inHours ? initial.reserveMinutes / 60 : initial.reserveMinutes));
  const [unit, setUnit] = useState(inHours ? "h" : "min");
  const [account, setAccount] = useState({
    holder: initial.holder,
    holderTaxId: initial.holderTaxId,
    bank: initial.bank,
    alias: initial.alias,
    cbu: initial.cbu,
  });
  const [errors, setErrors] = useState<Partial<Record<TransferSettingsField, string>>>({});
  const [pending, startTransition] = useTransition();

  const number = (text: string) => (text.trim() === "" ? NaN : Number(text.replace(",", ".")));
  const percentNumber = number(percent);
  const showExample = Number.isInteger(percentNumber) && percentNumber > 0 && percentNumber <= 50;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = {
      enabled,
      discountPercent: percentNumber,
      reserveMinutes: number(amount) * (unit === "h" ? 60 : 1),
      ...account,
    };
    const check = transferSettingsSchema.safeParse(input);
    if (!check.success) {
      const found: typeof errors = {};
      for (const i of check.error.issues) found[i.path[0] as TransferSettingsField] ??= i.message;
      setErrors(found);
      toast.error("Revisá los datos marcados.");
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await saveTransferSettings(input);
        if (result.ok) toast.success(result.message);
        else {
          setErrors(result.fieldErrors ?? {});
          toast.error(result.error);
        }
      } catch {
        toast.error("No se pudo guardar. Revisá tu conexión e intentá de nuevo.");
      }
    });
  }

  const text = (field: keyof typeof account, label: string, help: string, numeric = false) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`transfer-${field}`}>{label}</Label>
      <Input
        id={`transfer-${field}`}
        value={account[field]}
        onChange={(e) => {
          setAccount((a) => ({ ...a, [field]: e.target.value }));
          setErrors((er) => ({ ...er, [field]: undefined }));
        }}
        inputMode={numeric ? "numeric" : undefined}
        disabled={pending}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={Boolean(errors[field])}
        aria-describedby={`transfer-${field}-help`}
      />
      <Help id={`transfer-${field}-help`} error={errors[field]}>
        {help}
      </Help>
    </div>
  );

  return (
    <form onSubmit={submit} noValidate>
      <SectionCard
        icon={Banknote}
        title="Transferencia"
        description="Solo la ves vos (desarrollador). El cliente transfiere, sube el comprobante y los dueños lo confirman en Pedidos."
        action={
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            disabled={pending}
            aria-label="Aceptar transferencias en la tienda"
          />
        }
        contentClassName="grid gap-5 sm:grid-cols-2"
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="transfer-percent">Descuento (%)</Label>
          <Input
            id="transfer-percent"
            value={percent}
            onChange={(e) => {
              setPercent(e.target.value);
              setErrors((er) => ({ ...er, discountPercent: undefined }));
            }}
            inputMode="numeric"
            disabled={pending}
            aria-invalid={Boolean(errors.discountPercent)}
            aria-describedby="transfer-percent-help"
          />
          <Help id="transfer-percent-help" error={errors.discountPercent}>
            {showExample
              ? `Un producto de ${formatPrice(EXAMPLE)} queda en ${formatPrice(transferPrice(EXAMPLE, percentNumber))}. `
              : ""}
            Se suma al descuento general, no a los cupones ni al envío.
          </Help>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="transfer-reserve">Tiempo para transferir</Label>
          <div className="flex gap-2">
            <Input
              id="transfer-reserve"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setErrors((er) => ({ ...er, reserveMinutes: undefined }));
              }}
              inputMode="decimal"
              disabled={pending}
              aria-invalid={Boolean(errors.reserveMinutes)}
              aria-describedby="transfer-reserve-help"
            />
            <Select items={UNITS} value={unit} onValueChange={(v) => v && setUnit(v)}>
              <SelectTrigger aria-label="Minutos u horas" className="w-32 bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {UNITS.map((u) => (
                  <SelectItem key={u.value} value={u.value}>
                    {u.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Help id="transfer-reserve-help" error={errors.reserveMinutes}>
            El stock queda reservado ese tiempo. Si no llega el comprobante, vuelve solo. De 10 minutos a 72 horas.
          </Help>
        </div>

        {text("holder", "Titular de la cuenta", "Tal como figura en el banco: el cliente lo controla antes de transferir.")}
        {text("holderTaxId", "CUIT o CUIL del titular", "Opcional. 11 números.", true)}
        {text("alias", "Alias", "Con el alias o el CBU alcanza.")}
        {text("cbu", "CBU o CVU", "22 números. Controlamos que esté bien escrito.", true)}
        {text("bank", "Banco o billetera", "Opcional.")}

        <div className="flex items-end justify-end sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />} Guardar transferencia
          </Button>
        </div>
      </SectionCard>
    </form>
  );
}

function Help({ id, error, children }: { id: string; error?: string; children: React.ReactNode }) {
  return (
    <p id={id} className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
      {error ?? children}
    </p>
  );
}
