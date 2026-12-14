"use client";

import { useState, useTransition } from "react";
import { Building2, Loader2, Receipt, Share2, Truck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { SectionCard } from "@/components/admin/section-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatCuit, formatMoneyInput, formatPrice, parseMoney } from "@/lib/format";
import { GLOBAL_DISCOUNT_LABEL_MAX, globalDiscountPrice, percentOffLabel } from "@/lib/global-discount";
import { INSTALLMENT_OPTIONS, listPrice } from "@/lib/pricing";
import { useUnsavedWarning } from "../../productos/_components/use-unsaved-warning";
import { saveStoreSettings } from "../actions";
import {
  LIST_SURCHARGE_MAX,
  SETTINGS_FIELDS,
  validateSettings,
  type SettingsField,
  type SettingsInput,
} from "../schema";
import type { AdminSettings } from "../types";

/** Datos guardados → texto de cada campo. */
function toInput(s: AdminSettings): SettingsInput {
  return {
    whatsapp: s.whatsapp,
    instagram: s.instagram,
    tiktok: s.tiktok,
    shippingCost: formatMoneyInput(s.shippingCost),
    freeShippingEnabled: String(s.freeShippingEnabled),
    freeShippingMin: formatMoneyInput(s.freeShippingMin),
    dispatchTime: s.dispatchTime,
    storeAddress: s.storeAddress,
    storeHours: s.storeHours,
    exchangeDays: String(s.exchangeDays),
    businessName: s.businessName,
    cuit: formatCuit(s.cuit),
    contactEmail: s.contactEmail,
    showPriceWithoutTaxes: String(s.showPriceWithoutTaxes),
    nationalTaxPercent: formatMoneyInput(s.nationalTaxPercent),
    listSurchargePercent: formatMoneyInput(s.listSurchargePercent),
    installmentsEnabled: String(s.installmentsEnabled),
    installmentsMax: String(s.installmentsMax),
    globalDiscountEnabled: String(s.globalDiscount.enabled),
    globalDiscountPercent: String(s.globalDiscount.percent),
    globalDiscountLabel: s.globalDiscount.label,
    globalDiscountStartsOn: s.globalDiscount.startsOn ?? "",
    globalDiscountEndsOn: s.globalDiscount.endsOn ?? "",
    couponsDuringGlobalDiscount: String(s.globalDiscount.couponsAllowed),
  };
}

/**
 * Formulario de Configuración: cuatro tarjetas y un solo "Guardar cambios".
 *
 * La página lo monta con una `key` armada con los datos guardados: después
 * de guardar, el servidor devuelve los datos limpios (ej.: "@usuario" →
 * "usuario") y el formulario arranca de nuevo con ellos, sin cambios pendientes.
 */
export function SettingsForm({ settings }: { settings: AdminSettings }) {
  // ids fijos ("config-whatsapp"…): el aviso de "Estado de la tienda" lleva
  // hasta cada campo que falta (ver settingsFieldId en schema.ts).
  const ids = "config";
  const [initial] = useState(() => toInput(settings));
  const [values, setValues] = useState<SettingsInput>(initial);
  const [errors, setErrors] = useState<Partial<Record<SettingsField, string>>>({});
  const [pending, startTransition] = useTransition();

  const dirty = SETTINGS_FIELDS.some((f) => values[f] !== initial[f]);
  const { allowLeave } = useUnsavedWarning(dirty);

  function set(field: SettingsField, value: string) {
    setValues((v) => ({ ...v, [field]: value }));
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    // Validación rápida en el navegador (el servidor valida de nuevo).
    const check = validateSettings(values, { isLaunched: settings.isLaunched || settings.launchAt !== null });
    if (!check.ok) {
      setErrors(check.fieldErrors);
      toast.error("Revisá los datos marcados.");
      return;
    }

    const formData = new FormData();
    SETTINGS_FIELDS.forEach((f) => formData.set(f, values[f]));

    startTransition(async () => {
      try {
        const result = await saveStoreSettings(formData);
        if (result.ok) {
          allowLeave();
          toast.success("Cambios guardados");
        } else {
          setErrors(result.fieldErrors ?? {});
          toast.error(result.error);
        }
      } catch {
        toast.error("No se pudo guardar. Revisá tu conexión e intentá de nuevo.");
      }
    });
  }

  /** Props comunes de cada campo: id, valor, error y ayuda accesibles. */
  function fieldProps(field: SettingsField) {
    return {
      id: `${ids}-${field}`,
      value: values[field],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(field, e.target.value),
      disabled: pending,
      "aria-invalid": Boolean(errors[field]),
      "aria-describedby": `${ids}-${field}-help`,
    };
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      {/* ---------- Redes y contacto ---------- */}
      <SectionCard
        icon={Share2}
        title="Redes y contacto"
        description="Aparecen en la página «Muy pronto», en el pie de la tienda y en el botón de WhatsApp."
        contentClassName="grid gap-5 sm:grid-cols-2"
      >
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor={`${ids}-whatsapp`}>WhatsApp</Label>
          <Input {...fieldProps("whatsapp")} inputMode="tel" placeholder="5492945123456" autoComplete="off" />
          <FieldHelp id={`${ids}-whatsapp-help`} error={errors.whatsapp}>
            Con código de país y sin el 0 ni el 15: 54 + 9 + código de área + número (ej.: 5492945123456).
          </FieldHelp>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-instagram`}>Instagram</Label>
          <Input {...fieldProps("instagram")} placeholder="homedeko.hogar" autoComplete="off" spellCheck={false} />
          <FieldHelp id={`${ids}-instagram-help`} error={errors.instagram}>El usuario, sin @ (también podés pegar el link del perfil).</FieldHelp>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-tiktok`}>TikTok</Label>
          <Input {...fieldProps("tiktok")} placeholder="homedeko" autoComplete="off" spellCheck={false} />
          <FieldHelp id={`${ids}-tiktok-help`} error={errors.tiktok}>El usuario, sin @. Si lo dejás vacío, no se muestra.</FieldHelp>
        </div>
      </SectionCard>

      {/* ---------- Envío y retiro ---------- */}
      <SectionCard
        icon={Truck}
        title="Envío, retiro y cambios"
        description="El costo del envío, los datos del local para quien retira y el plazo para cambios."
        contentClassName="grid gap-5"
      >
        <div className="flex flex-col gap-1.5 sm:max-w-60">
          <Label htmlFor={`${ids}-shippingCost`}>Costo del envío a domicilio</Label>
          <div
            className={cn(
              "flex h-8 items-center overflow-hidden rounded-lg border border-input text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20",
              errors.shippingCost && "border-destructive ring-3 ring-destructive/20",
            )}
          >
            <span className="flex h-full items-center border-r bg-muted px-2.5 text-muted-foreground">$</span>
            <input
              {...fieldProps("shippingCost")}
              inputMode="decimal"
              placeholder="20.000"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent px-2.5 tabular-nums outline-none disabled:opacity-50"
            />
          </div>
          <FieldHelp id={`${ids}-shippingCost-help`} error={errors.shippingCost}>Precio fijo, a cualquier lugar del país.</FieldHelp>
        </div>
        {/* Envío gratis desde un monto (src/lib/shipping.ts) */}
        <div className="flex flex-col gap-3 rounded-xl border border-dashed p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${ids}-freeShippingEnabled`}>Envío gratis desde un monto</Label>
              <FieldHelp id={`${ids}-freeShippingEnabled-help`} error={errors.freeShippingEnabled}>
                Si la compra llega al monto, el envío a domicilio no se cobra. Se cuenta sobre los productos a precio
                en 1 pago (con ofertas), antes del cupón. El carrito le muestra al cliente cuánto le falta.
              </FieldHelp>
            </div>
            <Switch
              id={`${ids}-freeShippingEnabled`}
              checked={values.freeShippingEnabled === "true"}
              onCheckedChange={(checked) => set("freeShippingEnabled", String(checked === true))}
              disabled={pending}
              aria-describedby={`${ids}-freeShippingEnabled-help`}
              className="mt-0.5"
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:max-w-60">
            <Label htmlFor={`${ids}-freeShippingMin`}>Envío gratis en compras desde</Label>
            <div
              className={cn(
                "flex h-8 items-center overflow-hidden rounded-lg border border-input text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20",
                errors.freeShippingMin && "border-destructive ring-3 ring-destructive/20",
              )}
            >
              <span className="flex h-full items-center border-r bg-muted px-2.5 text-muted-foreground">$</span>
              <input
                {...fieldProps("freeShippingMin")}
                disabled={pending || values.freeShippingEnabled !== "true"}
                inputMode="decimal"
                placeholder="80.000"
                autoComplete="off"
                className="h-full min-w-0 flex-1 bg-transparent px-2.5 tabular-nums outline-none disabled:opacity-50"
              />
            </div>
            <FieldHelp id={`${ids}-freeShippingMin-help`} error={errors.freeShippingMin}>
              {freeShippingExample(values)}
            </FieldHelp>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-dispatchTime`}>Plazo de despacho</Label>
          <Input {...fieldProps("dispatchTime")} maxLength={60} placeholder="24 a 48 h hábiles" className="sm:max-w-80" />
          <FieldHelp id={`${ids}-dispatchTime-help`} error={errors.dispatchTime}>
            Cuánto tardan en despachar un pedido pagado. Se lee como «Despachamos tu pedido en 24 a 48 h hábiles»
            en la tienda y en el mail de pago confirmado. Si lo dejás vacío, no se menciona.
          </FieldHelp>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-storeAddress`}>Dirección del local</Label>
          <Input {...fieldProps("storeAddress")} maxLength={200} placeholder="Av. San Martín 677, Trevelin, Chubut, Argentina" />
          <FieldHelp id={`${ids}-storeAddress-help`} error={errors.storeAddress}>Para el retiro en el local, el pie de página y las páginas legales.</FieldHelp>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-storeHours`}>Horarios del local</Label>
          <Textarea
            {...fieldProps("storeHours")}
            maxLength={300}
            rows={2}
            placeholder="Lunes a sábado de 9 a 13 y de 16 a 20"
          />
          <FieldHelp id={`${ids}-storeHours-help`} error={errors.storeHours}>Se muestran a quien elige retirar su compra en el local.</FieldHelp>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-exchangeDays`}>Cambios por gusto: plazo en días</Label>
          <div
            className={cn(
              "flex h-8 items-center overflow-hidden rounded-lg border border-input text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20 sm:max-w-60",
              errors.exchangeDays && "border-destructive ring-3 ring-destructive/20",
            )}
          >
            <input
              {...fieldProps("exchangeDays")}
              inputMode="numeric"
              placeholder="30"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent px-2.5 tabular-nums outline-none disabled:opacity-50"
            />
            <span className="flex h-full items-center border-l bg-muted px-2.5 text-muted-foreground">días</span>
          </div>
          {/* Explica lo que es obligatorio por ley */}
          <FieldHelp id={`${ids}-exchangeDays-help`} error={errors.exchangeDays}>
            Para cambiar un producto sin falla (no le gustó el color, la medida…). Poné 0 si no aceptan
            cambios por gusto. El arrepentimiento de 10 días y la garantía por productos fallados van
            siempre en los Términos: son obligatorios por ley.
          </FieldHelp>
        </div>
      </SectionCard>

      {/* ---------- Datos del comercio ---------- */}
      <SectionCard
        icon={Building2}
        title="Datos del comercio"
        description="Van en el pie de la tienda y en las páginas legales (son obligatorios para vender online)."
        contentClassName="grid gap-5 sm:grid-cols-2"
      >
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor={`${ids}-businessName`}>Nombre o razón social</Label>
          <Input {...fieldProps("businessName")} maxLength={120} placeholder="Como figura en ARCA" />
          <FieldHelp id={`${ids}-businessName-help`} error={errors.businessName}>El nombre del titular o de la empresa, como figura en ARCA (ex AFIP).</FieldHelp>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-cuit`}>CUIT</Label>
          <Input {...fieldProps("cuit")} inputMode="numeric" placeholder="20-12345678-6" autoComplete="off" className="tabular-nums" />
          <FieldHelp id={`${ids}-cuit-help`} error={errors.cuit}>11 números. Podés escribirlo con o sin guiones.</FieldHelp>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-contactEmail`}>Email de contacto</Label>
          <Input {...fieldProps("contactEmail")} type="email" inputMode="email" placeholder="hola@homedeko.com" autoComplete="off" />
          <FieldHelp id={`${ids}-contactEmail-help`} error={errors.contactEmail}>Donde les escriben los clientes (consultas, cambios, datos personales).</FieldHelp>
        </div>
      </SectionCard>

      {/* ---------- Precios ---------- */}
      <SectionCard
        icon={Receipt}
        title="Precios"
        description="Descuento general, precio de lista, cuotas e impuestos. El precio que cargás en cada producto es el precio en 1 pago (contado)."
        contentClassName="grid gap-5"
      >
        {/* Descuento general (Black Friday, aniversario…) */}
        <GlobalDiscountFields
          ids={ids}
          values={values}
          errors={errors}
          pending={pending}
          set={set}
          fieldProps={fieldProps}
        />

        {/* Recargo para el precio de lista */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-listSurchargePercent`}>% recargo para precio de lista (cuotas)</Label>
          <div
            className={cn(
              "flex h-8 items-center overflow-hidden rounded-lg border border-input text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20 sm:max-w-40",
              errors.listSurchargePercent && "border-destructive ring-3 ring-destructive/20",
            )}
          >
            <input
              {...fieldProps("listSurchargePercent")}
              inputMode="decimal"
              placeholder="0"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent px-2.5 tabular-nums outline-none disabled:opacity-50"
            />
            <span className="flex h-full items-center border-l bg-muted px-2.5 text-muted-foreground">%</span>
          </div>
          <FieldHelp id={`${ids}-listSurchargePercent-help`} error={errors.listSurchargePercent}>
            {listExample(values.listSurchargePercent)}
          </FieldHelp>
        </div>

        {/* Cuotas sin interés */}
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${ids}-installmentsEnabled`}>Cuotas sin interés</Label>
              <FieldHelp id={`${ids}-installmentsEnabled-help`} error={errors.installmentsEnabled}>
                Muestra «hasta N cuotas de $ …» calculado sobre el precio de lista. Con recargo, la tienda
                no dice «sin interés» (en cuotas se paga más que en 1 pago) y aclara «en 1 pago» junto al
                precio; con recargo 0 %, sí dice «sin interés». Apagado, no se muestra nada de cuotas.
              </FieldHelp>
            </div>
            <Switch
              id={`${ids}-installmentsEnabled`}
              checked={values.installmentsEnabled === "true"}
              onCheckedChange={(checked) => set("installmentsEnabled", String(checked === true))}
              disabled={pending}
              aria-describedby={`${ids}-installmentsEnabled-help`}
              className="mt-0.5"
            />
          </div>
          <div
            role="radiogroup"
            aria-label="Cantidad máxima de cuotas"
            aria-describedby={`${ids}-installmentsMax-help`}
            className="flex flex-wrap gap-2"
          >
            {INSTALLMENT_OPTIONS.map((n) => {
              const selected = values.installmentsMax === String(n);
              return (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={pending || values.installmentsEnabled !== "true"}
                  onClick={() => set("installmentsMax", String(n))}
                  className={cn(
                    "h-8 min-w-20 rounded-lg border px-3 text-sm tabular-nums transition-colors disabled:opacity-50",
                    selected ? "border-foreground bg-foreground font-semibold text-background" : "hover:bg-muted",
                  )}
                >
                  {n} cuotas
                </button>
              );
            })}
          </div>
          <FieldHelp id={`${ids}-installmentsMax-help`} error={errors.installmentsMax}>
            Cantidad máxima que aceptás sin interés.
          </FieldHelp>
        </div>

        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${ids}-showPriceWithoutTaxes`}>Mostrar precio sin impuestos nacionales</Label>
            <FieldHelp id={`${ids}-showPriceWithoutTaxes-help`} error={errors.showPriceWithoutTaxes}>
              Debajo del precio aparece «Precio sin impuestos nacionales: $ …». Consultá con tu contador si te
              corresponde mostrarlo.
            </FieldHelp>
          </div>
          <Switch
            id={`${ids}-showPriceWithoutTaxes`}
            checked={values.showPriceWithoutTaxes === "true"}
            onCheckedChange={(checked) => set("showPriceWithoutTaxes", String(checked === true))}
            disabled={pending}
            aria-describedby={`${ids}-showPriceWithoutTaxes-help`}
            className="mt-0.5"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-nationalTaxPercent`}>Impuestos nacionales incluidos en el precio</Label>
          <div
            className={cn(
              "flex h-8 items-center overflow-hidden rounded-lg border border-input text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20 sm:max-w-40",
              errors.nationalTaxPercent && "border-destructive ring-3 ring-destructive/20",
            )}
          >
            <input
              {...fieldProps("nationalTaxPercent")}
              disabled={pending || values.showPriceWithoutTaxes !== "true"}
              inputMode="decimal"
              placeholder="21"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent px-2.5 tabular-nums outline-none disabled:opacity-50"
            />
            <span className="flex h-full items-center border-l bg-muted px-2.5 text-muted-foreground">%</span>
          </div>
          <FieldHelp id={`${ids}-nationalTaxPercent-help`} error={errors.nationalTaxPercent}>
            Normalmente 21 (IVA). Se calcula sobre el precio en 1 pago: precio ÷ (1 + %/100), redondeado.
          </FieldHelp>
        </div>
      </SectionCard>

      {/* ---------- Guardar ---------- */}
      <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-end">
        {dirty && !pending && (
          <p className="text-center text-sm text-amber-700 sm:text-right">Tenés cambios sin guardar.</p>
        )}
        <Button type="submit" size="lg" disabled={pending || !dirty}>
          {pending && <Loader2 className="animate-spin" />}
          {pending ? "Guardando…" : "Guardar cambios"}
        </Button>
      </div>
    </form>
  );
}

/** "En la tienda: «Envío gratis desde $ 80.000»." (o por qué no se va a ver). */
function freeShippingExample(values: SettingsInput): string {
  const min = parseMoney(values.freeShippingMin);
  if (min === null || Number.isNaN(min) || min < 1) return "Ej.: 80.000.";
  const cost = parseMoney(values.shippingCost);
  if (cost === 0) return "Con el envío en $ 0, el envío ya es gratis siempre.";
  return `En la tienda: «Envío gratis desde ${formatPrice(min)}».`;
}

/** Ayuda del recargo con un ejemplo en vivo ("Ej.: en 1 pago $ 38.000 → precio de lista $ 47.120"). */
function listExample(text: string): string {
  const pct = parseMoney(text.replace("%", ""));
  if (pct === null || Number.isNaN(pct) || pct <= 0 || pct > LIST_SURCHARGE_MAX) {
    return "Con 0, el precio de lista es igual al precio en 1 pago y no se muestra. Las ofertas se aplican sobre el precio en 1 pago.";
  }
  return `Ej.: en 1 pago $ 38.000 → precio de lista (cuotas) ${formatPrice(listPrice(38000, pct))}. Las ofertas se aplican sobre el precio en 1 pago; el de lista no cambia.`;
}

/**
 * "Descuento general": interruptor, %, etiqueta, fechas y cupones. Con una
 * vista previa en una frase ("Hoy: $ 38.000 → $ 30.400 en 1 pago…").
 */
function GlobalDiscountFields({
  ids,
  values,
  errors,
  pending,
  set,
  fieldProps,
}: {
  ids: string;
  values: SettingsInput;
  errors: Partial<Record<SettingsField, string>>;
  pending: boolean;
  set: (field: SettingsField, value: string) => void;
  fieldProps: (field: SettingsField) => Record<string, unknown>;
}) {
  const on = values.globalDiscountEnabled === "true";
  const off = pending || !on;
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-dashed p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${ids}-globalDiscountEnabled`}>Descuento general</Label>
          <FieldHelp id={`${ids}-globalDiscountEnabled-help`} error={errors.globalDiscountEnabled}>
            Un % para todos los productos (Black Friday, aniversario…), solo sobre el precio en 1 pago. El precio de
            lista y las cuotas no cambian. Si un producto ya tiene una oferta mayor, se usa la mayor: nunca se suman.
          </FieldHelp>
        </div>
        <Switch
          id={`${ids}-globalDiscountEnabled`}
          checked={on}
          onCheckedChange={(checked) => set("globalDiscountEnabled", String(checked === true))}
          disabled={pending}
          aria-describedby={`${ids}-globalDiscountEnabled-help`}
          className="mt-0.5"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-globalDiscountPercent`}>Descuento</Label>
          <div
            className={cn(
              "flex h-8 items-center overflow-hidden rounded-lg border border-input text-sm focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20",
              errors.globalDiscountPercent && "border-destructive ring-3 ring-destructive/20",
            )}
          >
            <input
              {...fieldProps("globalDiscountPercent")}
              disabled={off}
              inputMode="numeric"
              placeholder="20"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent px-2.5 tabular-nums outline-none disabled:opacity-50"
            />
            <span className="flex h-full items-center border-l bg-muted px-2.5 text-muted-foreground">%</span>
          </div>
          <FieldHelp id={`${ids}-globalDiscountPercent-help`} error={errors.globalDiscountPercent}>
            De 1 a 90.
          </FieldHelp>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-globalDiscountLabel`}>Etiqueta (opcional)</Label>
          <Input
            {...fieldProps("globalDiscountLabel")}
            disabled={off}
            maxLength={GLOBAL_DISCOUNT_LABEL_MAX}
            placeholder="BLACK FRIDAY"
          />
          <FieldHelp id={`${ids}-globalDiscountLabel-help`} error={errors.globalDiscountLabel}>
            {globalLabelExample(values)}
          </FieldHelp>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-globalDiscountStartsOn`}>Desde (opcional)</Label>
          <Input {...fieldProps("globalDiscountStartsOn")} disabled={off} type="date" className="tabular-nums" />
          <FieldHelp id={`${ids}-globalDiscountStartsOn-help`} error={errors.globalDiscountStartsOn}>
            Empieza a las 00:00 de ese día. Vacío: desde que lo guardás.
          </FieldHelp>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-globalDiscountEndsOn`}>Hasta (opcional)</Label>
          <Input {...fieldProps("globalDiscountEndsOn")} disabled={off} type="date" className="tabular-nums" />
          <FieldHelp id={`${ids}-globalDiscountEndsOn-help`} error={errors.globalDiscountEndsOn}>
            Termina a las 23:59 de ese día y todo vuelve solo a la normalidad. Vacío: hasta que lo apagues.
          </FieldHelp>
        </div>
      </div>

      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${ids}-couponsDuringGlobalDiscount`}>Permitir cupones durante el descuento general</Label>
          <FieldHelp id={`${ids}-couponsDuringGlobalDiscount-help`} error={errors.couponsDuringGlobalDiscount}>
            Apagado (recomendado): mientras dura el descuento, los cupones no se pueden usar y el carrito lo avisa.
            Prendido: el cupón se aplica sobre el precio que ya tiene el descuento.
          </FieldHelp>
        </div>
        <Switch
          id={`${ids}-couponsDuringGlobalDiscount`}
          checked={values.couponsDuringGlobalDiscount === "true"}
          onCheckedChange={(checked) => set("couponsDuringGlobalDiscount", String(checked === true))}
          disabled={off}
          aria-describedby={`${ids}-couponsDuringGlobalDiscount-help`}
          className="mt-0.5"
        />
      </div>
    </div>
  );
}

/** "En la tienda: -20% BLACK FRIDAY. Ej.: $ 38.000 → $ 30.400 en 1 pago." */
function globalLabelExample(values: SettingsInput): string {
  const pct = Number(values.globalDiscountPercent);
  if (!Number.isInteger(pct) || pct < 1 || pct > 90) return "Se muestra junto al % en la tienda.";
  const label = values.globalDiscountLabel.trim();
  return `En la tienda: «${percentOffLabel(pct, label || null)}». Ej.: ${formatPrice(38000)} → ${formatPrice(globalDiscountPrice(38000, pct))} en 1 pago.`;
}

/** Texto de ayuda debajo de cada campo; si hay un error, muestra el error en su lugar. */
function FieldHelp({ id, error, children }: { id: string; error?: string; children: React.ReactNode }) {
  return (
    <p id={id} className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
      {error ?? children}
    </p>
  );
}
