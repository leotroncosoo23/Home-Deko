"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";
import { formatPrice } from "@/lib/format";
import type { PaymentProvider } from "@/lib/payments/routing";
import { installmentValue, type InstallmentCount, type PaymentPlan } from "@/lib/pricing";
import { ErrorText } from "../form-field";

/**
 * Debajo de cada forma de pago: quién la cobra. Con un solo medio, "Pagás en
 * la página de Mercado Pago"; con varios, "Pagás con Mercado Pago o Naranja X"
 * (el cliente elige abajo, en "¿Con qué pagás?").
 */
export function whoCharges(methods: { name: string; where: string }[]): string {
  if (methods.length <= 1) return methods[0]?.where ?? "";
  const names = methods.map((m) => m.name);
  return `Pagás con ${names.slice(0, -1).join(", ")} o ${names.at(-1)}`;
}

/**
 * "Forma de pago" del resumen del checkout:
 *
 *   (●) 1 pago                  $ 54.000   ← precio contado (por defecto)
 *   ( ) En cuotas (precio de lista)  $ 71.920   ← "Cuotas sin interés" solo con recargo 0 %
 *         ( ) 3 cuotas de $ 23.973,33
 *         (●) 6 cuotas de $ 11.986,67
 *
 * Solo se muestra con las cuotas disponibles (prendidas en Configuración y con
 * quien las cobre: Getnet, Mercado Pago o Naranja X). Sin
 * quien cobre "1 pago", queda solo la opción de cuotas. Debajo de cada
 * opción, quién cobra (whoCharges()). Con un cupón aplicado,
 * las cuotas quedan deshabilitadas: los cupones son solo para 1 pago. Los
 * montos son INFORMATIVOS: el total que vale lo calcula create_order con la
 * misma regla.
 */
export function PaymentPlanPicker({
  choices,
  plan,
  installments,
  onChange,
  singleTotal,
  installmentsTotal,
  couponCode,
  interestFree,
  singleNote,
  installmentsNote,
  transfer,
  error,
}: {
  /** 3/6/9/12 hasta el máximo de Configuración (installmentChoices). */
  choices: InstallmentCount[];
  /** Debajo de "1 pago" (quién cobra), o null si "1 pago" no está disponible (nadie lo cobra). */
  singleNote: string | null;
  /** Debajo de "Cuotas sin interés" (quién cobra). */
  installmentsNote: string;
  plan: PaymentPlan;
  installments: InstallmentCount;
  onChange: (plan: PaymentPlan, installments: InstallmentCount) => void;
  /** Total en 1 pago (con cupón y envío). */
  singleTotal: number;
  /** Total en cuotas: lista de los productos + envío. */
  installmentsTotal: number;
  /** Transferencia, con su descuento (null = no se ofrece). Se suma al cupón. */
  transfer: { selected: boolean; total: number; percent: number; note: string; onSelect: () => void } | null;
  /** Cupón aplicado: las cuotas no se pueden elegir. */
  couponCode: string | null;
  /** Cuotas al mismo precio que 1 pago (recargo 0 %): recién ahí se dice "sin interés". */
  interestFree: boolean;
  error?: string;
}) {
  const ids = useId();
  const singleAvailable = singleNote !== null;
  const blocked = couponCode !== null && singleAvailable;
  const byTransfer = transfer?.selected ?? false;
  const onInstallments = !byTransfer && (plan === "installments" || !singleAvailable) && !blocked;

  return (
    // La línea de arriba va en un div: en un <fieldset> con borde, el <legend> queda cortado por la línea.
    <div className="border-t pt-4">
      <fieldset
        id="co-installments"
        tabIndex={-1}
        aria-describedby={error ? `${ids}-error` : undefined}
        className="flex flex-col gap-2.5 outline-none"
      >
        <legend className="mb-2.5 font-semibold">Forma de pago</legend>

        {singleAvailable && (
          <PlanOption
            name={`${ids}-plan`}
            checked={!onInstallments && !byTransfer}
            onSelect={() => onChange("single", installments)}
            title="1 pago"
            amount={singleTotal}
            note={singleNote}
          />
        )}

        {transfer && (
          <PlanOption
            name={`${ids}-plan`}
            checked={byTransfer}
            onSelect={transfer.onSelect}
            title="Transferencia"
            badge={transfer.percent > 0 ? `${transfer.percent}% OFF` : undefined}
            amount={transfer.total}
            note={transfer.note}
          />
        )}

        {choices.length > 0 && (
        <PlanOption
          name={`${ids}-plan`}
          checked={onInstallments}
          disabled={blocked}
          onSelect={() => onChange("installments", installments)}
          title={interestFree ? "Cuotas sin interés" : "En cuotas (precio de lista)"}
          amount={installmentsTotal}
          note={
            blocked
              ? `El cupón ${couponCode} es solo para pagar en 1 pago. Quitalo para pagar en cuotas.`
              : installmentsNote
          }
        >
          {onInstallments && (
            <div role="radiogroup" aria-label="Cantidad de cuotas" className="mt-1 flex flex-col gap-1.5">
              {choices.map((n) => {
                const selected = installments === n;
                return (
                  <label
                    key={n}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/20",
                      selected ? "border-brand bg-background" : "bg-background/60 hover:bg-background",
                    )}
                  >
                    <input
                      type="radio"
                      name={`${ids}-n`}
                      checked={selected}
                      onChange={() => onChange("installments", n)}
                      className="sr-only"
                    />
                    <Dot checked={selected} small />
                    <span className="tabular-nums">
                      <span className="font-semibold">{n} cuotas</span> de{" "}
                      <span className="whitespace-nowrap">{formatPrice(installmentValue(installmentsTotal, n))}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </PlanOption>
        )}

        {error && <ErrorText id={`${ids}-error`}>{error}</ErrorText>}
      </fieldset>
    </div>
  );
}

/**
 * "¿Con qué pagás?" — solo cuando la forma de pago elegida tiene más de un
 * medio (por ejemplo, Mercado Pago o Naranja X en 1 pago):
 *
 *   (●) Mercado Pago
 *       Tarjeta de crédito, débito o dinero en tu cuenta
 *   ( ) Naranja X
 *       Tarjeta de crédito o débito, en la página de Naranja X
 *
 * El primero es el de siempre (va marcado por defecto). El servidor vuelve a
 * controlar que el elegido siga disponible para ese plan.
 */
export function PaymentMethodPicker({
  methods,
  selected,
  onChange,
  error,
}: {
  methods: { provider: PaymentProvider; name: string; methodNote: string }[];
  selected: PaymentProvider;
  onChange: (provider: PaymentProvider) => void;
  error?: string;
}) {
  const ids = useId();
  return (
    <div className="border-t pt-4">
      <fieldset
        id="co-paymentProvider"
        tabIndex={-1}
        aria-describedby={error ? `${ids}-error` : undefined}
        className="flex flex-col gap-2.5 outline-none"
      >
        <legend className="mb-2.5 font-semibold">¿Con qué pagás?</legend>
        {methods.map((m) => (
          <MethodOption
            key={m.provider}
            name={`${ids}-method`}
            checked={selected === m.provider}
            onSelect={() => onChange(m.provider)}
            title={m.name}
            note={m.methodNote}
          />
        ))}
        {error && <ErrorText id={`${ids}-error`}>{error}</ErrorText>}
      </fieldset>
    </div>
  );
}

function MethodOption({
  name,
  checked,
  onSelect,
  title,
  note,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  title: string;
  note: string;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/20",
        checked ? "border-brand bg-brand-soft/50" : "hover:bg-muted/50",
      )}
    >
      <input id={id} type="radio" name={name} checked={checked} onChange={onSelect} className="sr-only" />
      <span className="mt-0.5">
        <Dot checked={checked} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold">{title}</span>
        <span className="text-xs leading-snug text-muted-foreground">{note}</span>
      </span>
    </label>
  );
}

function PlanOption({
  name,
  checked,
  disabled = false,
  onSelect,
  title,
  badge,
  amount,
  note,
  children,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
  title: string;
  /** Pastilla al lado del título ("10% OFF"). */
  badge?: string;
  amount: number;
  note?: string | null;
  children?: React.ReactNode;
}) {
  const id = useId();
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl border p-3.5 transition-colors",
        checked ? "border-brand bg-brand-soft/50" : !disabled && "hover:bg-muted/50",
        disabled && "opacity-60",
      )}
    >
      <label
        htmlFor={id}
        className={cn(
          "flex items-center gap-3 rounded-md has-focus-visible:ring-3 has-focus-visible:ring-ring/20",
          disabled ? "cursor-not-allowed" : "cursor-pointer",
        )}
      >
        <input
          id={id}
          type="radio"
          name={name}
          checked={checked}
          disabled={disabled}
          onChange={onSelect}
          className="sr-only"
        />
        <Dot checked={checked} />
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
          <span className="font-semibold">
            {title}
            {badge && (
              <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-emerald-800">
                {badge}
              </span>
            )}
          </span>
          <span className="font-semibold whitespace-nowrap tabular-nums">{formatPrice(amount)}</span>
        </span>
      </label>
      {note && <p className="text-xs leading-snug text-muted-foreground">{note}</p>}
      {children}
    </div>
  );
}

function Dot({ checked, small = false }: { checked: boolean; small?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full border-2",
        small ? "size-4" : "size-5",
        checked ? "border-brand" : "border-input",
      )}
    >
      {checked && <span className={cn("rounded-full bg-brand", small ? "size-2" : "size-2.5")} />}
    </span>
  );
}
