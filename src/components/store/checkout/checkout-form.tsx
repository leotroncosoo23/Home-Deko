"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { AlertCircle, Loader2, Lock, ShoppingBag, Store, TicketPercent, Truck, UserRound } from "lucide-react";
import { checkCoupon, startCheckout } from "@/app/(tienda)/finalizar-compra/actions";
import { quoteActiveCoupon } from "@/app/(tienda)/actions";
import { Checkbox } from "@/components/ui/checkbox";
import type { AccountDetails } from "@/lib/account-schema";
import type { CartData, CartLine } from "@/lib/cart";
import {
  checkoutSchemaFor,
  fieldErrorsFrom,
  APARTMENT_MAX,
  NOTES_MAX,
  PAYMENTS_UNAVAILABLE_MESSAGE,
  PROVINCIAS,
  type CheckoutFieldErrors,
  type CheckoutFieldName,
} from "@/lib/checkout-schema";
import { globalDiscountCouponNotice, type AppliedCoupon } from "@/lib/coupons";
import { formatPrice } from "@/lib/format";
import type { PaymentProvider } from "@/lib/payments/routing";
import {
  cartTotals,
  getPrices,
  installmentChoices,
  installmentsInterestFree,
  installmentValue,
  planTotal,
  transferDiscount,
  type InstallmentCount,
  type PaymentPlan,
  type PricingSettings,
} from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { lineDiscountTag, linePrices, PriceBlock } from "../price-block";
import { PaymentMethodPicker, PaymentPlanPicker, whoCharges } from "./payment-plan";
import { CouponField } from "./coupon-field";
import { WhatsAppIcon } from "../whatsapp-icon";
import { ErrorText, Field } from "../form-field";
import { getCartSnapshot } from "../cart/cart-store";
import { getActiveCoupon, setActiveCoupon } from "../cart/coupon-store";
import { FreeShippingBar } from "../cart/free-shipping-bar";
import { shippingCostFor } from "@/lib/shipping";
import {
  loadLastOrder,
  loadSavedCustomer,
  saveCustomer,
  saveLastOrder,
  type SavedCustomer,
} from "./checkout-storage";

/** Datos del local y contacto (de Configuración). */
export type StoreInfo = {
  storeAddress: string;
  storeHours: string;
  whatsappHref: string | null;
  /** Quién cobra cada forma de pago (lo decide el servidor: src/lib/payments/routing.ts). */
  payment: CheckoutPayment;
};

/** Lo que el formulario necesita saber de un proveedor (solo textos). */
export type PlanPayment = {
  provider: PaymentProvider;
  /** "Mercado Pago", "Getnet", "Naranja X". */
  name: string;
  /** Getnet: pide DNI y dirección de facturación. */
  requiresBilling: boolean;
  payButton: string;
  redirecting: string;
  secureNote: string;
  /** "Pagás en la página de Mercado Pago". */
  where: string;
  /** "¿Con qué pagás?": qué se puede usar ("Tarjeta de crédito o débito"). */
  methodNote: string;
};

/**
 * Quién puede cobrar cada forma de pago, en orden (el primero va por
 * defecto). Vacía = esa forma de pago no se ofrece. Las dos vacías → WhatsApp.
 * Con más de uno, el cliente elige en "¿Con qué pagás?".
 */
export type CheckoutPayment = {
  single: PlanPayment[];
  installments: PlanPayment[];
  /** Transferencia: su % de descuento y cuánto se reserva el stock ("1 hora"). null = no se ofrece. */
  transfer: (PlanPayment & { percent: number; reserve: string }) | null;
};

/** La cuenta del cliente logueado (para completar el formulario solo). */
export type CheckoutAccount = { email: string; details: AccountDetails };

/**
 * Valores iniciales: con cuenta, sus datos; lo que la cuenta no tenga, de lo
 * guardado en este navegador. Sin cuenta, solo lo del navegador.
 */
function initialValues(account: CheckoutAccount | null): SavedCustomer {
  const saved = loadSavedCustomer();
  if (!account) return saved;
  const d = account.details;
  const billing = {
    dni: saved.dni,
    billingStreet: saved.billingStreet,
    billingNumber: saved.billingNumber,
    billingPostalCode: saved.billingPostalCode,
  };
  const pick = (fromAccount: string, fromBrowser: string) => fromAccount || fromBrowser;
  const hasAddress = Boolean(d.address);
  return {
    name: pick(d.name, saved.name),
    email: account.email || saved.email,
    phone: pick(d.phone, saved.phone),
    // Con una dirección guardada, se propone el envío (se puede cambiar).
    delivery: saved.delivery || (hasAddress ? "shipping" : ""),
    ...billing,
    // La dirección va entera de un lado o del otro (no mezclar dos direcciones).
    ...(hasAddress
      ? {
          address: d.address,
          apartment: d.apartment,
          city: d.city,
          province: d.province,
          postalCode: d.postalCode,
          notes: d.notes,
        }
      : {
          address: saved.address,
          apartment: saved.apartment,
          city: saved.city,
          province: saved.province,
          postalCode: saved.postalCode,
          notes: saved.notes,
        }),
  };
}

const FIELD_ORDER: CheckoutFieldName[] = [
  "name",
  "email",
  "phone",
  "dni",
  "delivery",
  "address",
  "apartment",
  "city",
  "province",
  "postalCode",
  "notes",
  "billingStreet",
  "billingNumber",
  "billingPostalCode",
  "installments",
  "paymentProvider",
  "acceptTerms",
];

const GENERIC_ERROR = "No pudimos iniciar el pago. Probá de nuevo en unos minutos o escribinos por WhatsApp.";

/**
 * Formulario de compra: tus datos, entrega y resumen con el botón de pago.
 *
 * Se monta recién en el navegador (CheckoutView lo muestra cuando ya leyó el
 * carrito), así que puede leer localStorage al iniciar sin problemas.
 *
 * Los totales que se ven acá son INFORMATIVOS: el que vale lo calcula la
 * base al crear el pedido (create_order) con los precios de ese momento.
 */
export function CheckoutForm({
  lines,
  shippingCost,
  freeShippingFrom,
  pricing,
  globalDiscount,
  store,
  account,
  onCartChanged,
}: {
  lines: CartLine[];
  shippingCost: number;
  /** Envío gratis desde este monto, o null (getCartLines). */
  freeShippingFrom: number | null;
  /** Recargo de lista y cuotas (getCartLines). */
  pricing: PricingSettings;
  /** Descuento general vigente (getCartLines), para el aviso de cupones. */
  globalDiscount: CartData["globalDiscount"];
  store: StoreInfo;
  /** null = compra como invitado. */
  account: CheckoutAccount | null;
  onCartChanged: () => void;
}) {
  const [values, setValues] = useState<SavedCustomer>(() => initialValues(account));
  const [lastOrder, setLastOrder] = useState(() => loadLastOrder());
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [saveToAccount, setSaveToAccount] = useState(true);
  const [errors, setErrors] = useState<CheckoutFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  // Forma de pago: 1 pago (por defecto) o cuotas, con la cantidad más alta
  // permitida. Cada una tiene sus proveedores; la que no tiene quién la cobre
  // no se ofrece (sin Mercado Pago ni Naranja X no hay "1 pago").
  const payment = store.payment;
  const choices = payment.installments.length > 0 ? installmentChoices(pricing) : [];
  const singleAvailable = payment.single.length > 0;
  const [plan, setPlan] = useState<PaymentPlan>(singleAvailable ? "single" : "installments");
  const [installments, setInstallments] = useState<InstallmentCount>(choices.at(-1) ?? 6);
  // Transferencia: una opción más de "Forma de pago", con su descuento. No va con cupones.
  const transfer = payment.transfer;
  const [byTransfer, setByTransfer] = useState(!singleAvailable && choices.length === 0);
  // "¿Con qué pagás?": null = el primero del plan (el de siempre).
  const [chosenProvider, setChosenProvider] = useState<PaymentProvider | null>(null);
  // El servidor puede avisar que los pagos no están disponibles aunque la
  // página se haya cargado antes con el pago activo.
  const [unavailable, setUnavailable] = useState(!singleAvailable && choices.length === 0 && !transfer);
  const [pending, startTransition] = useTransition();
  const busy = pending || redirecting;

  // Volver con "atrás" desde la página de pago: el navegador restaura esta
  // página tal cual estaba (botón girando en "Te llevamos a…"). Se reinicia
  // el botón y aparece "Ver el estado de mi último pedido".
  useEffect(() => {
    function onPageShow(e: PageTransitionEvent) {
      if (!e.persisted) return;
      setRedirecting(false);
      setLastOrder(loadLastOrder());
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
  // Cupón: el descuento lo calcula SIEMPRE el servidor (checkCoupon). Acá
  // solo se guarda lo que respondió, para mostrarlo en el resumen.
  // Los cupones son solo para 1 pago, y no van durante el descuento general
  // (salvo que Configuración lo permita).
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const couponsBlockedByDiscount = globalDiscount !== null && !globalDiscount.couponsAllowed;

  // El descuento del cupón vale para los productos con los que se calculó.
  // Si el carrito cambia con el checkout abierto (sumar desde el carrito, otra
  // pestaña), se vuelve a calcular; mientras tanto no se muestra el número viejo.
  const linesKey = lines
    .map((l) => `${l.variantId}:${l.qty}`)
    .sort()
    .join(",");
  const linesKeyRef = useRef(linesKey);
  useEffect(() => {
    linesKeyRef.current = linesKey;
  });
  const [couponLinesKey, setCouponLinesKey] = useState<string | null>(null);

  async function runCouponCheck(code: string, delivery: SavedCustomer["delivery"]) {
    setCouponBusy(true);
    const checkedKey = linesKeyRef.current;
    const result = await checkCoupon({
      code,
      items: getCartSnapshot(),
      delivery: delivery || undefined,
      email: values.email,
    }).catch(() => null);
    setCouponBusy(false);
    if (!result) {
      setCouponError("No pudimos revisar el cupón. Probá de nuevo en unos minutos.");
      return;
    }
    if (result.ok) {
      setCoupon({ code: result.code, kind: result.kind, discount: result.discount });
      setCouponLinesKey(checkedKey);
      setCouponError(null);
      // Los cupones son solo para 1 pago (o transferencia, que también es 1 pago).
      setPlan("single");
    } else {
      setCoupon(null);
      setCouponError(result.error);
    }
  }

  // Cupón ACTIVADO desde el cartel de la fecha especial (hd_cupon): viene
  // aplicado. Primero se pregunta si el cartel todavía lo ofrece (si no, se
  // desactiva sin mostrar error); después, el mismo checkCoupon de siempre,
  // que muestra el motivo si no vale (por ejemplo, el mínimo de compra).
  const autoCouponTried = useRef(false);
  useEffect(() => {
    if (autoCouponTried.current) return;
    autoCouponTried.current = true;
    const code = getActiveCoupon();
    if (!code || couponsBlockedByDiscount) return;
    void (async () => {
      const offered = await quoteActiveCoupon({ code, items: getCartSnapshot() }).catch(() => null);
      if (offered?.status === "gone") {
        setActiveCoupon(null);
        return;
      }
      await runCouponCheck(code, values.delivery);
    })();
    // Solo al entrar al checkout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cambió el carrito: se recalcula el cupón aplicado. Si no había (por
  // ejemplo, el del cartel no llegaba al mínimo), se prueba de nuevo el activado.
  const previousLinesKey = useRef(linesKey);
  useEffect(() => {
    if (previousLinesKey.current === linesKey) return;
    previousLinesKey.current = linesKey;
    if (!lines.length || couponsBlockedByDiscount) return;
    const code = coupon?.code ?? getActiveCoupon();
    if (!code) return;
    // Un ratito después: + + + seguidos = una sola consulta.
    const t = window.setTimeout(() => void runCouponCheck(code, values.delivery), 300);
    return () => window.clearTimeout(t);
    // Solo cuando cambian los productos o las cantidades.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linesKey]);

  /** Al cambiar la entrega, el cupón se vuelve a revisar (el envío gratis depende de eso). */
  function selectDelivery(delivery: "shipping" | "pickup") {
    set("delivery", delivery);
    if (coupon && delivery !== values.delivery) void runCouponCheck(coupon.code, delivery);
  }

  function set<K extends keyof SavedCustomer>(key: K, value: SavedCustomer[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    // Al corregir un campo, su error se va.
    if (errors[key as CheckoutFieldName]) setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function showErrors(fieldErrors: CheckoutFieldErrors, message: string) {
    setErrors(fieldErrors);
    setFormError(message);
    const first = FIELD_ORDER.find((f) => fieldErrors[f]);
    if (first) document.getElementById(`co-${first}`)?.focus();
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;

    const payload = {
      ...values,
      acceptTerms,
      saveToAccount: Boolean(account) && saveToAccount,
      couponCode: coupon?.code ?? "",
      // Solo la elección: el total lo calcula la base (create_order).
      paymentPlan: onInstallments ? ("installments" as const) : ("single" as const),
      installments: onInstallments ? installments : undefined,
      // Solo si el cliente tuvo para elegir: si no, decide el servidor (como siempre).
      paymentProvider: onTransfer ? ("transferencia" as const) : planProviders.length > 1 ? current?.provider : undefined,
      items: getCartSnapshot(),
    };
    // Primero en el navegador, para avisar rápido. El servidor valida otra vez.
    const parsed = checkoutSchemaFor(current?.requiresBilling ?? false).safeParse(payload);
    if (!parsed.success) {
      showErrors(fieldErrorsFrom(parsed.error), "Revisá los datos marcados.");
      return;
    }
    setErrors({});
    setFormError(null);
    // Con cuenta, los datos viven en la cuenta: no se dejan en este navegador
    // (por ejemplo, si es una compu compartida).
    if (!account) saveCustomer(values);

    startTransition(async () => {
      const result = await startCheckout(payload).catch(() => null);
      if (!result) {
        setFormError(GENERIC_ERROR);
        return;
      }
      if (result.ok) {
        // Por si vuelve de la página de pago con "atrás": queda el link al pedido.
        saveLastOrder(result.orderUrl);
        setRedirecting(true);
        window.location.assign(result.redirectUrl);
        return;
      }
      if (result.paymentsUnavailable) {
        setUnavailable(true);
        setFormError(null);
        return;
      }
      if (result.planChanged) {
        // La forma de pago elegida ya no se puede usar: vuelve a 1 pago y avisa.
        if (singleAvailable) setPlan("single");
        showErrors({ installments: result.error }, result.error);
        return;
      }
      if (result.providerChanged) {
        // El medio elegido ya no está para ese plan: vuelve al de siempre y avisa.
        setChosenProvider(null);
        setByTransfer(false);
        showErrors({ paymentProvider: result.error }, result.error);
        return;
      }
      if (result.couponError) {
        // El cupón dejó de valer: se quita, y el motivo queda junto al campo.
        setCoupon(null);
        setCouponError(result.couponError);
        showErrors(result.fieldErrors ?? {}, "No pudimos usar tu cupón: lo quitamos. Revisá el total y volvé a intentar.");
        return;
      }
      showErrors(result.fieldErrors ?? {}, result.error);
      if (result.cartChanged) {
        onCartChanged();
        // Con otro carrito, el descuento puede cambiar: que lo vuelva a aplicar.
        if (coupon) {
          setCoupon(null);
          setCouponError("Como cambió tu carrito, volvé a aplicar el cupón.");
        }
      }
    });
  }

  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
  // Cuotas (precio de lista + envío, sin cupón): misma cuenta que create_order (src/lib/pricing.ts).
  const listTotals = cartTotals(
    lines.map((l) => ({ price: l.unitPriceBefore ?? l.unitPrice, finalPrice: l.unitPrice, qty: l.qty })),
    pricing,
  );
  // Envío: gratis desde un monto (productos a precio de 1 pago, antes del
  // cupón, en centavos exactos: listTotals.contado), igual que la base.
  const shippingSettings = { cost: shippingCost, freeFrom: freeShippingFrom };
  const shippingIfSent = shippingCostFor("shipping", listTotals.contado, shippingSettings);
  const shipping = values.delivery === "shipping" ? shippingIfSent : 0;
  // Cupón de envío gratis: el descuento es el envío (solo con envío a domicilio).
  const freeShipping = coupon?.kind === "free_shipping" && values.delivery === "shipping";
  // Calculado con otro carrito: no se usa hasta que llegue el nuevo cálculo.
  const couponStale = coupon !== null && couponLinesKey !== linesKey;
  const discount =
    coupon && !couponStale ? (coupon.kind === "free_shipping" ? (freeShipping ? shipping : 0) : coupon.discount) : 0;
  const singleTotal = Math.max(subtotal - discount + shipping, 0);
  const installmentsTotal = planTotal(listTotals, "installments") + shipping;
  // Transferencia: se suma a todo (oferta, descuento general y cupón). Primero
  // el cupón y después el % sobre lo que queda; el envío no se descuenta.
  // Misma cuenta que create_order.
  const onTransfer = transfer !== null && byTransfer;
  const couponProductsOff = coupon && coupon.kind !== "free_shipping" ? discount : 0;
  const transferOff = transfer
    ? transferDiscount(Math.max(listTotals.contado - couponProductsOff, 0), transfer.percent)
    : 0;
  const transferTotal = Math.max(listTotals.contado - discount - transferOff + shipping, 0);
  const onInstallments = !onTransfer && choices.length > 0 && (plan === "installments" || !singleAvailable) && !(coupon && singleAvailable);
  const total = onTransfer ? transferTotal : onInstallments ? installmentsTotal : singleTotal;
  // Quién cobra lo elegido (textos del botón, DNI y facturación si es Getnet):
  // el medio elegido si está para este plan; si no, el primero.
  const planProviders = onInstallments ? payment.installments : payment.single;
  const current = onTransfer ? transfer : planProviders.find((p) => p.provider === chosenProvider) ?? planProviders[0] ?? null;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      {lastOrder && (
        <p className="text-sm text-muted-foreground">
          ¿Ya pagaste?{" "}
          <Link href={lastOrder} className="font-semibold text-foreground underline underline-offset-4">
            Ver el estado de mi último pedido
          </Link>
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10">
        <div className="flex flex-col gap-5">
          {/* ---- Tus datos ---- */}
          <Section title="Tus datos" description="Te mandamos la confirmación de la compra por email.">
            {account ? (
              <p className="flex items-start gap-2.5 rounded-xl bg-muted/60 p-3 text-sm">
                <UserRound aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                <span>
                  Comprás con tu cuenta <span className="font-medium break-all">{account.email}</span>. Completamos tus
                  datos guardados: revisalos antes de pagar.
                </span>
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                ¿Tenés cuenta?{" "}
                <Link
                  href="/mi-cuenta?volver=/finalizar-compra"
                  className="font-semibold text-foreground underline underline-offset-4"
                >
                  Ingresá y completamos tus datos
                </Link>
              </p>
            )}
            <Field id="co-name" label="Nombre y apellido" error={errors.name}>
              <input
                value={values.name}
                onChange={(e) => set("name", e.target.value)}
                autoComplete="name"
                maxLength={120}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="co-email" label="Email" error={errors.email}>
                <input
                  type="email"
                  inputMode="email"
                  value={values.email}
                  onChange={(e) => set("email", e.target.value)}
                  autoComplete="email"
                  maxLength={254}
                />
              </Field>
              <Field id="co-phone" label="Teléfono" hint="Con característica, por si necesitamos avisarte algo." error={errors.phone}>
                <input
                  type="tel"
                  inputMode="tel"
                  value={values.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  autoComplete="tel"
                  maxLength={25}
                  placeholder="2945 123456"
                />
              </Field>
            </div>
            {current?.requiresBilling && (
              <Field
                id="co-dni"
                label="DNI"
                hint="Lo pide el procesador de pagos para validar la tarjeta."
                className="sm:max-w-[calc(50%-0.5rem)]"
                error={errors.dni}
              >
                <input
                  inputMode="numeric"
                  value={values.dni}
                  onChange={(e) => set("dni", e.target.value)}
                  autoComplete="off"
                  maxLength={12}
                  placeholder="Sin puntos"
                />
              </Field>
            )}
          </Section>

          {/* ---- Entrega ---- */}
          <Section title="Entrega" description="Elegí cómo querés recibir tu compra.">
            <fieldset
              id="co-delivery"
              tabIndex={-1}
              aria-describedby={errors.delivery ? "co-delivery-error" : undefined}
              className="flex flex-col gap-3 outline-none"
            >
              <legend className="sr-only">Forma de entrega</legend>
              <DeliveryOption
                checked={values.delivery === "shipping"}
                onSelect={() => selectDelivery("shipping")}
                icon={<Truck aria-hidden className="size-5" />}
                title="Envío a domicilio"
                price={shippingIfSent === 0 ? "Gratis" : formatPrice(shippingIfSent)}
                detail="A cualquier lugar del país. Te avisamos cuando lo despachemos, con el código de seguimiento."
              />
              <FreeShippingBar itemsSubtotal={listTotals.contado} shippingCost={shippingCost} freeFrom={freeShippingFrom} />
              <DeliveryOption
                checked={values.delivery === "pickup"}
                onSelect={() => selectDelivery("pickup")}
                icon={<Store aria-hidden className="size-5" />}
                title="Retiro en el local"
                price="Gratis"
                detail={
                  <>
                    {store.storeAddress}
                    {store.storeHours && <span className="mt-0.5 block">{store.storeHours}</span>}
                    <span className="mt-0.5 block">Te avisamos cuando esté listo para retirar.</span>
                  </>
                }
              />
              {errors.delivery && <ErrorText id="co-delivery-error">{errors.delivery}</ErrorText>}
            </fieldset>

            {values.delivery === "shipping" && (
              <div className="flex flex-col gap-4 border-t pt-4">
                <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                  <Field id="co-address" label="Calle y número" error={errors.address}>
                    <input
                      value={values.address}
                      onChange={(e) => set("address", e.target.value)}
                      autoComplete="address-line1"
                      maxLength={200}
                    />
                  </Field>
                  <Field id="co-apartment" label="Piso / Depto (opcional)" error={errors.apartment}>
                    <input
                      value={values.apartment}
                      onChange={(e) => set("apartment", e.target.value)}
                      autoComplete="address-line2"
                      maxLength={APARTMENT_MAX}
                      placeholder="Ej.: 2° B"
                    />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="co-city" label="Ciudad o localidad" error={errors.city}>
                    <input
                      value={values.city}
                      onChange={(e) => set("city", e.target.value)}
                      autoComplete="address-level2"
                      maxLength={100}
                    />
                  </Field>
                  <Field id="co-province" label="Provincia" error={errors.province}>
                    <select value={values.province} onChange={(e) => set("province", e.target.value)} autoComplete="address-level1">
                      <option value="">Elegí una provincia</option>
                      {PROVINCIAS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field id="co-postalCode" label="Código postal" className="sm:max-w-[calc(50%-0.5rem)]" error={errors.postalCode}>
                  <input
                    value={values.postalCode}
                    onChange={(e) => set("postalCode", e.target.value)}
                    autoComplete="postal-code"
                    maxLength={8}
                  />
                </Field>
                <Field
                  id="co-notes"
                  label="Indicaciones para la entrega (opcional)"
                  hint={`Ej.: entre calles, timbre, color de la casa. Hasta ${NOTES_MAX} caracteres.`}
                  error={errors.notes}
                >
                  <input
                    value={values.notes}
                    onChange={(e) => set("notes", e.target.value)}
                    autoComplete="off"
                    maxLength={NOTES_MAX}
                  />
                </Field>
              </div>
            )}
          </Section>

          {/* ---- Facturación (Getnet la pide) ---- */}
          {current?.requiresBilling && values.delivery === "shipping" && (
            <p className="px-1 text-sm text-muted-foreground">
              Para el pago usamos tu dirección de envío como dirección de facturación.
            </p>
          )}
          {current?.requiresBilling && values.delivery === "pickup" && (
            <Section title="Dirección de facturación" description="La de tu tarjeta o tu domicilio. La pide el procesador de pagos.">
              <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <Field id="co-billingStreet" label="Calle" error={errors.billingStreet}>
                  <input
                    value={values.billingStreet}
                    onChange={(e) => set("billingStreet", e.target.value)}
                    autoComplete="billing address-line1"
                    maxLength={200}
                  />
                </Field>
                <Field id="co-billingNumber" label="Número" hint="Si no tiene, poné S/N." error={errors.billingNumber}>
                  <input
                    value={values.billingNumber}
                    onChange={(e) => set("billingNumber", e.target.value)}
                    autoComplete="off"
                    maxLength={20}
                  />
                </Field>
              </div>
              <Field
                id="co-billingPostalCode"
                label="Código postal"
                className="sm:max-w-[calc(50%-0.5rem)]"
                error={errors.billingPostalCode}
              >
                <input
                  value={values.billingPostalCode}
                  onChange={(e) => set("billingPostalCode", e.target.value)}
                  autoComplete="billing postal-code"
                  maxLength={8}
                />
              </Field>
            </Section>
          )}

          {account && (
            <label htmlFor="co-saveToAccount" className="flex cursor-pointer items-start gap-3 px-1 text-sm leading-snug">
              <Checkbox
                id="co-saveToAccount"
                checked={saveToAccount}
                onCheckedChange={(checked) => setSaveToAccount(checked === true)}
                className="mt-0.5 size-5 data-checked:border-brand data-checked:bg-brand"
              />
              <span>
                Guardar estos datos en mi cuenta
                <span className="block text-muted-foreground">Así la próxima compra es más rápida.</span>
              </span>
            </label>
          )}
        </div>

        {/* ---- Resumen y pago ---- */}
        <aside className="flex flex-col gap-4 rounded-2xl border bg-background p-5 lg:sticky lg:top-24">
          <h2 className="font-display text-xl font-semibold">Tu pedido</h2>
          <ul className="flex flex-col divide-y">
            {lines.map((line) => (
              <SummaryLine key={line.variantId} line={line} pricing={onInstallments ? pricing : null} />
            ))}
          </ul>

          {/* Forma de pago: solo si hay para elegir (cuotas disponibles o transferencia) */}
          {(choices.length > 0 || transfer) && (
            <PaymentPlanPicker
              choices={choices}
              singleNote={singleAvailable ? whoCharges(payment.single) : null}
              installmentsNote={whoCharges(payment.installments)}
              plan={onInstallments ? "installments" : "single"}
              installments={installments}
              transfer={
                transfer
                  ? {
                      selected: onTransfer,
                      total: transferTotal,
                      percent: transfer.percent,
                      note: `${transfer.where}. Te guardamos los productos por ${transfer.reserve}.`,
                      onSelect: () => {
                        setByTransfer(true);
                        setErrors((e) => ({ ...e, installments: undefined, paymentProvider: undefined }));
                      },
                    }
                  : null
              }
              onChange={(p, n) => {
                setByTransfer(false);
                setPlan(p);
                setInstallments(n);
                if (errors.installments) setErrors((e) => ({ ...e, installments: undefined }));
              }}
              singleTotal={singleTotal}
              installmentsTotal={installmentsTotal}
              couponCode={coupon?.code ?? null}
              interestFree={installmentsInterestFree(pricing)}
              error={errors.installments ?? (planProviders.length <= 1 || onTransfer ? errors.paymentProvider : undefined)}
            />
          )}

          {/* "¿Con qué pagás?": solo si este plan tiene más de un medio (Naranja X prendida) */}
          {!onTransfer && planProviders.length > 1 && current && (
            <PaymentMethodPicker
              methods={planProviders}
              selected={current.provider}
              onChange={(provider) => {
                setChosenProvider(provider);
                if (errors.paymentProvider) setErrors((e) => ({ ...e, paymentProvider: undefined }));
              }}
              error={errors.paymentProvider}
            />
          )}

          <dl className="flex flex-col gap-2 border-t pt-4 text-[15px]">
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="tabular-nums">{formatPrice(onInstallments ? listTotals.lista : subtotal)}</dd>
            </div>
            {/* Descuento del cupón (productos). El de envío gratis se ve en la fila del envío. */}
            {coupon && coupon.kind !== "free_shipping" && couponStale && (
              <div className="flex justify-between gap-4 text-muted-foreground">
                <dt className="flex items-center gap-1.5">
                  <TicketPercent aria-hidden className="size-4" />
                  Cupón {coupon.code}
                </dt>
                <dd className="flex items-center gap-1.5">
                  <Loader2 aria-hidden className="size-3.5 animate-spin" /> Recalculando…
                </dd>
              </div>
            )}
            {coupon && coupon.kind !== "free_shipping" && discount > 0 && (
              <div className="flex justify-between gap-4 font-semibold text-emerald-700">
                <dt className="flex items-center gap-1.5">
                  <TicketPercent aria-hidden className="size-4" />
                  Cupón {coupon.code}
                </dt>
                <dd className="tabular-nums">− {formatPrice(discount)}</dd>
              </div>
            )}
            {/* Transferencia: después del cupón, porque se calcula sobre lo que queda. */}
            {onTransfer && transferOff > 0 && (
              <div className="flex justify-between gap-4 font-semibold text-emerald-700">
                <dt>Descuento por transferencia ({transfer.percent}%)</dt>
                <dd className="whitespace-nowrap tabular-nums">− {formatPrice(transferOff)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">
                Envío{freeShipping && <span className="block text-xs">Cupón {coupon?.code}</span>}
              </dt>
              <dd className="tabular-nums">
                {freeShipping ? (
                  <span className="flex flex-col items-end">
                    <span className="font-medium text-brand">Gratis</span>
                    <span className="text-xs text-muted-foreground line-through">
                      <span className="sr-only">Antes: </span>
                      {formatPrice(shippingCost)}
                    </span>
                  </span>
                ) : values.delivery === "shipping" ? (
                  shipping === 0 ? (
                    // Envío gratis por el monto de la compra.
                    <span className="flex flex-col items-end">
                      <span className="font-medium text-brand">Gratis</span>
                      <span className="text-xs text-muted-foreground line-through">
                        <span className="sr-only">Antes: </span>
                        {formatPrice(shippingCost)}
                      </span>
                    </span>
                  ) : (
                    formatPrice(shipping)
                  )
                ) : values.delivery === "pickup" ? (
                  "Gratis"
                ) : (
                  <span className="text-muted-foreground">Elegí la entrega</span>
                )}
              </dd>
            </div>
            {coupon?.kind === "free_shipping" && values.delivery !== "shipping" && (
              <p className="text-xs text-muted-foreground">
                Tu cupón {coupon.code} es de envío gratis: se aplica al elegir envío a domicilio.
              </p>
            )}
            <div className="flex items-baseline justify-between gap-4 border-t pt-3">
              <dt className="text-base font-semibold">
                {onTransfer ? "Total por transferencia" : onInstallments ? `Total en ${installments} cuotas` : "Total en 1 pago"}
              </dt>
              <dd className="text-xl font-semibold tabular-nums">{formatPrice(total)}</dd>
            </div>
            {onInstallments && (
              <p className="-mt-1 text-right text-xs text-muted-foreground tabular-nums">
                {installments} cuotas{installmentsInterestFree(pricing) ? " sin interés" : ""} de{" "}
                <span className="whitespace-nowrap">{formatPrice(installmentValue(total, installments))}</span>
              </p>
            )}
          </dl>

          {/* Cupones: solo para 1 pago. Durante el descuento general, un aviso en su lugar. */}
          {couponsBlockedByDiscount && globalDiscount ? (
            <p className="rounded-xl bg-brand-soft/60 p-3 text-sm text-brand-hover">
              {globalDiscountCouponNotice(globalDiscount)}
            </p>
          ) : (
            singleAvailable && (
              <CouponField
                // Mientras se recalcula, sin el "Ahorrás" viejo
                applied={coupon && couponStale ? { ...coupon, discount: 0 } : coupon}
                error={couponError}
                busy={couponBusy || busy}
                onApply={(code) => void runCouponCheck(code, values.delivery)}
                onRemove={() => {
                  // Quitar el cupón del cartel también lo desactiva en el carrito.
                  if (coupon && coupon.code === getActiveCoupon()) setActiveCoupon(null);
                  setCoupon(null);
                  setCouponError(null);
                }}
              />
            )
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="co-acceptTerms" className="flex cursor-pointer items-start gap-3 text-sm leading-snug">
              <Checkbox
                id="co-acceptTerms"
                checked={acceptTerms}
                onCheckedChange={(checked) => {
                  setAcceptTerms(checked === true);
                  if (errors.acceptTerms) setErrors((er) => ({ ...er, acceptTerms: undefined }));
                }}
                aria-invalid={errors.acceptTerms ? true : undefined}
                aria-describedby={errors.acceptTerms ? "co-acceptTerms-error" : undefined}
                className="mt-0.5 size-5 data-checked:border-brand data-checked:bg-brand"
              />
              <span>
                Leí y acepto los{" "}
                <Link href="/terminos" target="_blank" className="font-medium underline underline-offset-4">
                  Términos y condiciones
                  <span className="sr-only"> (se abre en otra pestaña)</span>
                </Link>
                .
              </span>
            </label>
            {errors.acceptTerms && <ErrorText id="co-acceptTerms-error">{errors.acceptTerms}</ErrorText>}
          </div>

          {formError && (
            <p role="alert" className="flex gap-2 rounded-xl bg-brand-soft p-3 text-sm text-brand-hover">
              <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
              {formError}
            </p>
          )}

          {unavailable ? (
            <div role="status" className="flex flex-col gap-3 rounded-xl bg-muted/60 p-4 text-sm">
              <p className="flex gap-2">
                <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                {PAYMENTS_UNAVAILABLE_MESSAGE}
              </p>
              {store.whatsappHref && (
                <a
                  href={store.whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 font-semibold text-white"
                >
                  <WhatsAppIcon className="size-4" />
                  Escribinos por WhatsApp
                  <span className="sr-only"> (se abre en otra pestaña)</span>
                </a>
              )}
            </div>
          ) : (
            <>
              <button
                type="submit"
                disabled={busy || lines.length === 0}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand px-6 text-[15px] font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:ring-3 focus-visible:ring-brand/30 focus-visible:outline-none disabled:opacity-70"
              >
                {busy && <Loader2 aria-hidden className="size-4 animate-spin" />}
                {redirecting ? current?.redirecting : pending ? (onTransfer ? "Preparando tu pedido…" : "Preparando tu pago…") : current?.payButton}
              </button>
              <p className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
                <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {current?.secureNote}
              </p>
            </>
          )}

          {store.whatsappHref && !unavailable && (
            <a
              href={store.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 self-start text-sm font-medium underline-offset-4 hover:underline"
            >
              <WhatsAppIcon className="size-4 text-[#25D366]" />
              ¿Dudas? Escribinos por WhatsApp
              <span className="sr-only"> (se abre en otra pestaña)</span>
            </a>
          )}
        </aside>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border p-5">
      <div>
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

function DeliveryOption({
  checked,
  onSelect,
  icon,
  title,
  price,
  detail,
}: {
  checked: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  title: string;
  price: string;
  detail: React.ReactNode;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer gap-3.5 rounded-xl border p-4 transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/20",
        checked ? "border-brand bg-brand-soft/50" : "hover:bg-muted/50",
      )}
    >
      <input id={id} type="radio" name="delivery" checked={checked} onChange={onSelect} className="sr-only" />
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2",
          checked ? "border-brand" : "border-input",
        )}
      >
        {checked && <span className="size-2.5 rounded-full bg-brand" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-semibold">
            <span className="text-brand">{icon}</span>
            {title}
          </span>
          <span className="font-semibold tabular-nums">{price}</span>
        </span>
        <span className="text-sm leading-relaxed text-muted-foreground">{detail}</span>
      </span>
    </label>
  );
}

/**
 * Una línea del resumen. En 1 pago: contado (y el tachado si hay oferta).
 * En cuotas (`pricing` no nulo): precio de lista, que no lleva oferta.
 */
function SummaryLine({ line, pricing }: { line: CartLine; pricing: PricingSettings | null }) {
  const base = linePrices(line);
  const prices = pricing
    ? (() => {
        const lista = getPrices({ price: base.contadoSinOferta, finalPrice: base.contadoSinOferta }, pricing).lista;
        return { ...base, contado: lista, contadoSinOferta: lista, oferta: false };
      })()
    : base;
  return (
    <li className="flex gap-3 py-3 first:pt-0">
      <span className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-muted">
        {line.imageUrl ? (
          <Image src={line.imageUrl} alt="" fill sizes="64px" className="object-cover" />
        ) : (
          <span className="flex h-full items-center justify-center">
            <ShoppingBag aria-hidden className="size-5 text-muted-foreground/40" />
          </span>
        )}
        <span className="absolute top-1 right-1 flex min-w-5 items-center justify-center rounded-full bg-foreground px-1 text-[11px] font-semibold text-background tabular-nums">
          {line.qty}
          <span className="sr-only"> unidades</span>
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-sm">
        <span className="line-clamp-2 font-medium">{line.name}</span>
        {line.variantLabel && <span className="text-muted-foreground">{line.variantLabel}</span>}
      </span>
      {/* En 1 pago, el descuento de la línea ("-20% BLACK FRIDAY", en un recuadro junto al precio); en cuotas, la lista no lleva descuento.
          max-w-[50%]: si el recuadro no entra al lado del precio, baja (y el nombre no queda aplastado). */}
      <PriceBlock
        variant="cart"
        prices={prices}
        qty={line.qty}
        tag={pricing ? null : lineDiscountTag(line)}
        className="max-w-[50%] text-sm"
      />
    </li>
  );
}
