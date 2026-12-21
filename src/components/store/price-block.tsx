import { cn } from "cn";
import { formatPrice } from "@/lib/format";
import { percentOffLabel } from "@/lib/global-discount";
import {
  DEFAULT_PRICING,
  getPrices,
  installmentsInterestFree,
  transferPrice,
  type Prices,
  type PricingSettings,
} from "@/lib/pricing";

/**
 * EL BLOQUE DE PRECIO de la tienda. Uno solo para todo, con los números de
 * getPrices() (src/lib/pricing.ts):
 *
 *   card     tarjeta de producto (catálogo, inicio, relacionados, búsqueda)
 *              $ 34.200 [-10% OFF] en 1 pago   ← sin lugar, "en 1 pago" baja de renglón
 *              ̶$̶ ̶3̶8̶.̶0̶0̶0̶
 *              o hasta 12 cuotas de $ 3.926,67 (precio de lista $ 47.120)
 *   product  página del producto: lo mismo, más grande
 *   cart     línea del carrito / resumen del checkout: contado × cantidad con
 *            el recuadro al lado y el tachado debajo. Sin segunda línea.
 *   total    debajo del total: "o hasta 6 cuotas de $ 9.920 (total $ 59.520)"
 *
 * "SIN INTERÉS" solo con recargo 0 % (installmentsInterestFree): ahí cuotas y
 * 1 pago cuestan lo mismo, no se dice "en 1 pago" y queda
 * "Hasta 12 cuotas sin interés de $ …". Con recargo, decir "sin interés"
 * confundía (6 × cuota daba más que el precio grande).
 *
 * El precio principal va SIEMPRE en el rojo de la marca (con o sin oferta).
 * Con oferta (del producto o descuento general):
 *   - al lado del precio, centrado: un recuadro rojo con texto blanco
 *     ("-10% OFF", "Hasta -20% OFF" o "-20% BLACK FRIDAY"). En la tarjeta,
 *     por debajo de 640 px, la versión corta ("-10%"). Si no entra al lado,
 *     baja entero al renglón siguiente (flex-wrap; nunca corta el número);
 *   - debajo, el precio sin oferta tachado, gris y más chico.
 * Contraste: el rojo #c92728 contra el blanco da 5,5:1 (AA pide 4,5:1).
 *
 * Debajo del precio (card y product), chico y gris:
 *   - recargo > 0 y cuotas → "o hasta {N} cuotas de $ {cuota} (precio de lista $ {lista})"
 *   - recargo > 0 sin cuotas → "Precio de lista $ {lista}"
 *   - recargo 0 y cuotas → "Hasta {N} cuotas sin interés de $ {cuota}"
 *   - recargo 0 y cuotas apagadas → nada
 * (la cuota es lista / N)
 * "Hasta": N es el máximo global de Configuración (el banco puede ofrecer menos).
 * Los montos nunca se cortan por la mitad (whitespace-nowrap).
 */
export type PriceBlockVariant = "card" | "product" | "cart" | "total";

export function PriceBlock({
  prices,
  pricing = DEFAULT_PRICING,
  variant,
  qty = 1,
  from = false,
  tag,
  tagShort,
  className,
}: {
  prices: Prices;
  /** Recargo y cuotas (para la segunda línea; "cart" no la usa). */
  pricing?: PricingSettings;
  variant: PriceBlockVariant;
  /** Solo "cart": se muestra el precio por la cantidad. */
  qty?: number;
  /** "Desde" delante (variantes con distinto precio). */
  from?: boolean;
  /** El texto del recuadro del descuento ("-10% OFF", "-20% BLACK FRIDAY"). Solo se ve con oferta. */
  tag?: string | null;
  /** Solo "card": el texto corto del recuadro por debajo de 640 px ("-10%"). */
  tagShort?: string | null;
  className?: string;
}) {
  if (variant === "total") {
    return (
      <>
        <TransferLine amount={prices.contado} pricing={pricing} className={cn("text-xs leading-snug", className)} />
        <SecondLine prices={prices} pricing={pricing} total className={cn("text-xs leading-snug", className)} />
      </>
    );
  }

  const tagText = prices.oferta && tag ? tag : null;

  if (variant === "cart") {
    return (
      <div className={cn("flex min-w-0 flex-col items-end gap-0.5 tabular-nums", className)}>
        {/* Si el recuadro no entra al lado, baja entero (alineado a la derecha). */}
        <p className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
          <span className="font-semibold whitespace-nowrap text-brand">{formatPrice(prices.contado * qty)}</span>
          {tagText && <DiscountTag text={tagText} size="cart" />}
        </p>
        {prices.oferta && <Before amount={prices.contadoSinOferta * qty} className="text-xs" />}
      </div>
    );
  }

  const product = variant === "product";
  return (
    // Tarjeta: 2 px entre los renglones (gap-0.5), compacta.
    <div className={cn("flex min-w-0 flex-col", product ? "gap-1.5" : "gap-0.5", className)}>
      <p
        className={cn(
          "flex min-w-0 flex-wrap items-center tabular-nums",
          product ? "gap-x-3 gap-y-1.5" : "gap-x-2 gap-y-1",
        )}
      >
        {/* "Desde" y el precio no se separan nunca */}
        <span className="inline-flex items-baseline gap-x-1.5 whitespace-nowrap">
          {from && <span className={cn("text-muted-foreground", product ? "text-sm" : "text-xs")}>Desde</span>}
          <span
            className={cn(
              "font-bold tracking-tight text-brand",
              product ? "text-[30px] leading-none md:text-[34px]" : "text-[17px] leading-tight md:text-xl",
            )}
          >
            {formatPrice(prices.contado)}
          </span>
        </span>
        {tagText && <DiscountTag text={tagText} short={product ? null : tagShort} size={product ? "product" : "card"} />}
        {/* Con recargo, el precio grande es el de 1 pago (en cuotas sale más): se
            aclara. Va DESPUÉS del recuadro: si en la tarjeta angosta no entra todo
            en un renglón, baja "en 1 pago" (gris y chico) y el recuadro rojo queda
            pegado al precio. */}
        {!installmentsInterestFree(pricing) && (
          <span className={cn("font-medium whitespace-nowrap text-muted-foreground", product ? "text-sm" : "text-xs")}>
            en 1 pago
          </span>
        )}
      </p>
      {prices.oferta && (
        <Before amount={prices.contadoSinOferta} className={product ? "text-base md:text-lg" : "text-[13px] md:text-sm"} />
      )}
      {/* En la tarjeta no: ya es compacta. Se ve en el producto, el carrito y el checkout. */}
      {product && <TransferLine amount={prices.contado} pricing={pricing} className="text-sm leading-snug" />}
      <SecondLine
        prices={prices}
        pricing={pricing}
        className={product ? "text-sm leading-snug" : "text-xs leading-tight"}
      />
    </div>
  );
}

/**
 * El recuadro del descuento: fondo rojo de la marca, texto blanco en negrita,
 * esquinas de 4 px. Con short, la versión corta por debajo de 640 px.
 * Nunca se parte en dos renglones (si el texto es muy largo, termina en "…").
 */
function DiscountTag({
  text,
  short,
  size,
}: {
  text: string;
  short?: string | null;
  size: "card" | "product" | "cart";
}) {
  return (
    <span
      className={cn(
        "inline-block max-w-full truncate rounded-[4px] bg-brand leading-none font-bold tracking-tight whitespace-nowrap text-white",
        size === "product" && "px-2 py-1.5 text-sm",
        size === "card" && "px-1.5 py-1 text-[11px] md:text-xs",
        size === "cart" && "px-1.5 py-1 text-[11px]",
      )}
    >
      {short ? (
        <>
          <span className="sm:hidden">{short}</span>
          <span className="hidden sm:inline">{text}</span>
        </>
      ) : (
        text
      )}
    </span>
  );
}

/** El precio sin oferta, tachado, gris y más chico (debajo del precio). */
function Before({ amount, className }: { amount: number; className?: string }) {
  return (
    <p className={cn("whitespace-nowrap text-muted-foreground tabular-nums line-through", className)}>
      <span className="sr-only">Antes: </span>
      {formatPrice(amount)}
    </p>
  );
}

/** "$ 48.600 con transferencia (10% OFF)". Solo si la transferencia está prendida y tiene descuento. */
function TransferLine({ amount, pricing, className }: { amount: number; pricing: PricingSettings; className?: string }) {
  if (!pricing.transferPercent) return null;
  return (
    <p className={cn("tabular-nums", className)}>
      <span className="font-semibold whitespace-nowrap">{formatPrice(transferPrice(amount, pricing.transferPercent))}</span>{" "}
      <span className="whitespace-nowrap text-muted-foreground">con transferencia ({pricing.transferPercent}% OFF)</span>
    </p>
  );
}

/** Lo que va debajo del precio o de un total (ver el comentario de arriba). */
function SecondLine({
  prices,
  pricing,
  total = false,
  className,
}: {
  prices: Prices;
  pricing: PricingSettings;
  /** Debajo de un total: "o $ … en N cuotas …" y nunca "Precio de lista". */
  total?: boolean;
  className?: string;
}) {
  // El interlineado lo pone quien llama (tarjeta: leading-tight, compacto).
  const base = cn("text-muted-foreground tabular-nums", className);
  const amount = (n: number) => (
    <span className="font-semibold whitespace-nowrap text-foreground/70">{formatPrice(n)}</span>
  );

  const interestFree = installmentsInterestFree(pricing);

  if (prices.cuotas && prices.valorCuota !== null && !interestFree) {
    // Con recargo: las cuotas y lo que suman, juntas en un solo renglón, para
    // que la cuenta cierre a la vista y nunca diga "sin interés" (en cuotas se
    // paga más que en 1 pago). Bloques que no se parten: en la tarjeta angosta
    // corta entre ellos, nunca dentro de un número.
    return (
      <p className={base}>
        <span className="whitespace-nowrap">o hasta {prices.cuotas} cuotas</span>{" "}
        <span className="whitespace-nowrap">de {formatPrice(prices.valorCuota)}</span>{" "}
        <span className="whitespace-nowrap">
          ({total ? "total" : "precio de lista"} {amount(prices.lista)})
        </span>
      </p>
    );
  }

  const installments =
    prices.cuotas && prices.valorCuota !== null ? (
      // Sin recargo (cuotas = 1 pago): "sin interés" es verdad. Dos bloques que
      // no se parten: corta entre "Hasta 12 cuotas" y "sin interés de $ …".
      <>
        <span className="whitespace-nowrap">
          {total ? "o hasta" : "Hasta"} {prices.cuotas} cuotas
        </span>{" "}
        <span className="whitespace-nowrap">sin interés de {formatPrice(prices.valorCuota)}</span>
      </>
    ) : null;

  if (total) return installments && <p className={base}>{installments}</p>;

  // Recargo sin cuotas prendidas: solo el precio de lista.
  const list = !interestFree ? <>Precio de lista {amount(prices.lista)}</> : null;
  if (!list && !installments) return null;
  return (
    <div className={base}>
      {list && <p>{list}</p>}
      {installments && <p>{installments}</p>}
    </div>
  );
}

/** Una línea del carrito (unitPrice = contado, unitPriceBefore = sin oferta) para <PriceBlock variant="cart">. */
export function linePrices(line: { unitPrice: number; unitPriceBefore: number | null }): Prices {
  return getPrices({ price: line.unitPriceBefore ?? line.unitPrice, finalPrice: line.unitPrice }, DEFAULT_PRICING);
}

/** El descuento de una línea del carrito: "-10% OFF", "-20% BLACK FRIDAY" o null. */
export function lineDiscountTag(line: {
  unitPrice: number;
  unitPriceBefore: number | null;
  discountLabel: string | null;
}): string | null {
  const p = linePrices(line);
  return p.oferta && p.ofertaPercent ? percentOffLabel(p.ofertaPercent, line.discountLabel) : null;
}

/** Un total (carrito, checkout) en la forma que espera <PriceBlock variant="total">. */
export function totalPrices(t: { contado: number; lista: number; cuotas: number | null; valorCuota: number | null }): Prices {
  return {
    lista: t.lista,
    contadoSinOferta: t.contado,
    contado: t.contado,
    oferta: false,
    ofertaPercent: null,
    cuotas: t.cuotas,
    valorCuota: t.valorCuota,
  };
}
