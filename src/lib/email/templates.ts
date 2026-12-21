import "server-only";
import type { Tracking } from "@/lib/carriers";
import { firstNameOf, formatPrice } from "@/lib/format";
import { discountLines } from "@/lib/transfer";

/**
 * Plantillas de los mails de pedidos y del Botón de arrepentimiento.
 *
 * HTML "a la antigua" (tablas y estilos en línea): es lo único que se ve
 * igual en Gmail, Outlook y el celular. Cada mail trae además su versión de
 * texto plano (la usan algunos programas y ayuda a no caer en spam).
 *
 * Diseño (rama mails-lindos): encabezado rojo con el logo blanco, título en
 * serif, pasos del pedido, fotos de los productos, total destacado y un pie
 * con la frase de la marca, la dirección y las redes.
 *
 * Para ver cómo quedan sin mandar nada:
 *   npx tsx --conditions=react-server scripts/preview-emails.ts <carpeta>
 *
 * Para cambiar un texto, editalo acá.
 */

export type EmailOrder = {
  id: string;
  number: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  pickup: boolean;
  /** "Calle 123, Ciudad, Provincia (CP 9200)" — null si es retiro. */
  shipTo: string | null;
  /** Piso / depto e indicaciones para la entrega (opcionales). */
  shipApartment: string | null;
  shipNotes: string | null;
  pickupAddress: string | null;
  pickupHours: string | null;
  items: {
    name: string;
    variant: string | null;
    quantity: number;
    lineTotal: number;
    /** Foto del producto por URL absoluta (null si no tiene). */
    imageUrl: string | null;
  }[];
  subtotal: number;
  shippingCost: number;
  discount: number;
  /** Código del cupón (si se usó uno). */
  couponCode: string | null;
  total: number;
  /** Pago por transferencia (null con los demás medios). */
  transfer?: EmailTransfer | null;
  /** Forma de pago: "1 pago", "Transferencia" o "6 cuotas de $ 11.986,67". */
  paymentPlan: string;
  stockIssue: boolean;
  reviewReason: string | null;
  tracking: Tracking | null;
  /** Plazo de despacho de Configuración ("24 a 48 h hábiles"), o null si no está cargado. */
  dispatchTime: string | null;
};

export type EmailLinks = {
  /** Logo BLANCO por URL absoluta, va sobre el rojo (null en local sin NEXT_PUBLIC_SITE_URL). */
  logoUrl: string | null;
  siteUrl: string | null;
  /** Página del pedido para el cliente (link secreto). */
  orderUrl: string | null;
  /** Detalle del pedido en el panel (para los dueños). */
  panelUrl: string | null;
  /** Chat de WhatsApp de la tienda (null si no está cargado). */
  whatsappUrl: string | null;
  /** Perfil de Instagram (null si no está cargado). */
  instagramUrl?: string | null;
  /** Dirección del local, para el pie (null si no está cargada). */
  storeAddress?: string | null;
};

export type RenderedEmail = { subject: string; html: string; text: string };

// ---------------------------------------------------------------------------
// Colores y letras (los de la marca: src/app/globals.css)
// ---------------------------------------------------------------------------

const RED = "#C92728";
const RED_SOFT = "#FCEAEA";
const INK = "#2B2B2B";
const MUTED = "#6B645E";
const LINE = "#EEE7E1";
const CREAM = "#F6F1EC";
const PAPER = "#FBF8F5";
const FONT = "font-family:Helvetica,Arial,sans-serif;";
/** Títulos: serif elegante como la tienda (Georgia está en todos lados). */
const SERIF = "font-family:Georgia,'Times New Roman',Times,serif;";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// El nombre ya llega con mayúscula inicial (order-emails.ts): esto se queda con el primero.
const firstName = (name: string) => firstNameOf(name);

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

function p(html: string, center = false): string {
  return `<p style="margin:0 0 14px;${FONT}font-size:15px;line-height:24px;color:${INK};${center ? "text-align:center;" : ""}">${html}</p>`;
}

function button(href: string, label: string, color = RED): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:6px auto 22px;"><tr><td align="center" style="background:${color};border-radius:999px;">
<a href="${esc(href)}" style="display:inline-block;padding:14px 32px;${FONT}font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;">${esc(label)}</a>
</td></tr></table>`;
}

/** Recuadro suave con un título chico en mayúsculas. */
function box(title: string, inner: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:${PAPER};border-radius:14px;">
<tr><td style="padding:16px 18px;">
<p style="margin:0 0 8px;${FONT}font-size:11px;font-weight:bold;letter-spacing:.12em;text-transform:uppercase;color:${RED};">${esc(title)}</p>
${inner}
</td></tr></table>`;
}

function line(html: string, muted = false): string {
  return `<p style="margin:0 0 4px;${FONT}font-size:14px;line-height:21px;color:${muted ? MUTED : INK};">${html}</p>`;
}

/** Título de sección (serif) con una línea fina arriba. */
function section(title: string): string {
  return `<p style="margin:8px 0 12px;padding-top:18px;border-top:1px solid ${LINE};${SERIF}font-size:18px;color:${INK};">${esc(title)}</p>`;
}

/**
 * Apertura del mail: el número de pedido en una pastilla, el título grande en
 * serif y una frase debajo. Todo centrado.
 */
function hero(opts: { pill?: string; title: string; text?: string }): string {
  const pill = opts.pill
    ? `<p style="margin:0 0 14px;text-align:center;"><span style="display:inline-block;padding:6px 14px;background:${RED_SOFT};border-radius:999px;${FONT}font-size:12px;font-weight:bold;letter-spacing:.08em;text-transform:uppercase;color:${RED};">${esc(opts.pill)}</span></p>`
    : "";
  return `${pill}<h1 style="margin:0 0 12px;text-align:center;${SERIF}font-size:30px;line-height:36px;font-weight:normal;color:${INK};">${esc(opts.title)}</h1>
${opts.text ? `<p style="margin:0 auto 22px;max-width:420px;text-align:center;${FONT}font-size:15px;line-height:24px;color:${MUTED};">${opts.text}</p>` : ""}`;
}

/**
 * Los pasos del pedido, con el actual marcado:
 *   envío:  Pago confirmado → Preparando → En camino → Entregado
 *   retiro: Pago confirmado → Preparando → Listo para retirar → Retirado
 * `current` = índice del paso actual (0 a 3).
 */
function steps(pickup: boolean, current: number): string {
  const labels = pickup
    ? ["Pago confirmado", "Preparando", "Listo para retirar", "Retirado"]
    : ["Pago confirmado", "Preparando", "En camino", "Entregado"];
  const cells = labels
    .map((label, i) => {
      const done = i <= current;
      const dot = done
        ? `<span style="display:inline-block;width:26px;height:26px;line-height:26px;border-radius:999px;background:${RED};${FONT}font-size:13px;font-weight:bold;color:#ffffff;">${i < current ? "&#10003;" : i + 1}</span>`
        : `<span style="display:inline-block;width:24px;height:24px;line-height:24px;border-radius:999px;border:1px solid #D9D0C8;${FONT}font-size:12px;color:#A39A92;">${i + 1}</span>`;
      return `<td width="25%" align="center" valign="top" style="padding:0 2px;">
${dot}
<p style="margin:6px 0 0;${FONT}font-size:11px;line-height:14px;color:${done ? INK : "#A39A92"};${i === current ? "font-weight:bold;" : ""}">${esc(label)}</p>
</td>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;"><tr>${cells}</tr></table>`;
}

/** "Cupón BIENVENIDA" y/o "Descuento por transferencia (10%)", con su monto. */
function discounts(o: EmailOrder) {
  return discountLines({ total: o.discount, couponCode: o.couponCode, transfer: o.transfer ?? null });
}

/** Productos con su foto y, debajo, los totales en un recuadro (total destacado en rojo). */
function itemsTable(o: EmailOrder): string {
  const rows = o.items
    .map((i) => {
      const photo = i.imageUrl
        ? `<img src="${esc(i.imageUrl)}" width="64" height="64" alt="" style="display:block;width:64px;height:64px;border-radius:10px;object-fit:cover;border:0;background:${CREAM};">`
        : `<div style="width:64px;height:64px;border-radius:10px;background:${RED_SOFT};text-align:center;line-height:64px;${FONT}font-size:22px;color:${RED};">&#9829;</div>`;
      return `<tr>
<td width="64" valign="top" style="padding:10px 14px 10px 0;border-bottom:1px solid ${LINE};">${photo}</td>
<td valign="middle" style="padding:10px 8px 10px 0;border-bottom:1px solid ${LINE};${FONT}font-size:14px;line-height:20px;color:${INK};">
${esc(i.name)}${i.variant ? `<br><span style="color:${MUTED};">${esc(i.variant)}</span>` : ""}<br><span style="color:${MUTED};">Cantidad: ${i.quantity}</span>
</td>
<td valign="middle" align="right" style="padding:10px 0;border-bottom:1px solid ${LINE};${FONT}font-size:14px;font-weight:bold;color:${INK};white-space:nowrap;">${esc(formatPrice(i.lineTotal))}</td>
</tr>`;
    })
    .join("");

  const row = (label: string, value: string, accent = false) => `<tr>
<td style="padding:4px 0;${FONT}font-size:14px;color:${MUTED};">${esc(label)}</td>
<td align="right" style="padding:4px 0;${FONT}font-size:14px;color:${accent ? RED : INK};white-space:nowrap;${accent ? "font-weight:bold;" : ""}">${esc(value)}</td>
</tr>`;
  const shippingFree = o.pickup || o.shippingCost === 0;

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;">${rows}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;background:${PAPER};border-radius:14px;"><tr><td style="padding:14px 18px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${row("Subtotal", formatPrice(o.subtotal))}
${discounts(o)
  .map((d) => row(d.label, `− ${formatPrice(d.amount)}`, true))
  .join("")}
${row(o.pickup ? "Retiro en el local" : "Envío a domicilio", shippingFree ? "Gratis" : formatPrice(o.shippingCost), shippingFree)}
<tr><td colspan="2" style="padding:8px 0 0;border-top:1px solid ${LINE};font-size:0;line-height:0;">&nbsp;</td></tr>
<tr>
<td style="${SERIF}font-size:18px;color:${INK};">Total</td>
<td align="right" style="${FONT}font-size:22px;font-weight:bold;color:${RED};white-space:nowrap;">${esc(formatPrice(o.total))}</td>
</tr>
<tr><td colspan="2" align="right" style="padding:2px 0 0;${FONT}font-size:13px;color:${MUTED};">${esc(o.paymentPlan)}</td></tr>
</table>
</td></tr></table>`;
}

function deliveryBox(o: EmailOrder): string {
  if (o.pickup) {
    return box(
      "Retiro en el local",
      (o.pickupAddress ? line(`<strong>${esc(o.pickupAddress)}</strong>`) : "") +
        (o.pickupHours ? line(esc(o.pickupHours), true) : ""),
    );
  }
  return box(
    "Envío a domicilio",
    line(`<strong>${esc(o.shipTo ?? "")}</strong>`) +
      (o.shipApartment ? line(`Piso / Depto: ${esc(o.shipApartment)}`) : "") +
      (o.shipNotes ? line(`Indicaciones: ${esc(o.shipNotes)}`, true) : "") +
      line(`A nombre de ${esc(o.customerName)}`, true),
  );
}

/** El código de seguimiento grande, para copiarlo fácil. */
function trackingBox(t: Tracking): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:2px dashed #E8B9B9;border-radius:14px;"><tr><td align="center" style="padding:18px;">
<p style="margin:0 0 6px;${FONT}font-size:11px;font-weight:bold;letter-spacing:.12em;text-transform:uppercase;color:${RED};">Código de seguimiento · ${esc(t.carrierLabel)}</p>
<p style="margin:0;${FONT}font-size:24px;font-weight:bold;letter-spacing:.08em;color:${INK};">${esc(t.code)}</p>
${t.url && !t.urlHasCode ? `<p style="margin:8px 0 0;${FONT}font-size:13px;color:${MUTED};">En la página de seguimiento, pegá este código.</p>` : ""}
</td></tr></table>`;
}

/** Recuadro de contacto del final ("¿Dudas?…"). */
function contactBox(links: EmailLinks): string {
  const text = links.whatsappUrl
    ? `¿Tenés alguna duda? Respondé este mail o <a href="${esc(links.whatsappUrl)}" style="color:${RED};font-weight:bold;">escribinos por WhatsApp</a>: te contestamos enseguida.`
    : "¿Tenés alguna duda? Respondé este mail y te contestamos enseguida.";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 6px;background:${RED_SOFT};border-radius:14px;"><tr><td align="center" style="padding:16px 18px;${FONT}font-size:14px;line-height:22px;color:${INK};">${text}</td></tr></table>`;
}

/** Marco común: encabezado rojo con el logo, contenido y pie. */
function layout(links: EmailLinks, preheader: string, body: string): string {
  const logo = links.logoUrl
    ? `<img src="${esc(links.logoUrl)}" width="190" alt="Home Deko" style="display:block;margin:0 auto;border:0;width:190px;max-width:190px;height:auto;">`
    : `<span style="${SERIF}font-size:30px;color:#ffffff;">Home <span style="color:#ffffff;">&#9829;</span> Deko</span>`;
  const linkStyle = `color:${MUTED};text-decoration:underline;`;
  const footerLinks = [
    links.siteUrl ? `<a href="${esc(links.siteUrl)}" style="${linkStyle}">Tienda online</a>` : "",
    links.instagramUrl ? `<a href="${esc(links.instagramUrl)}" style="${linkStyle}">Instagram</a>` : "",
    links.whatsappUrl ? `<a href="${esc(links.whatsappUrl)}" style="${linkStyle}">WhatsApp</a>` : "",
  ]
    .filter(Boolean)
    .join(" &nbsp;·&nbsp; ");
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>Home Deko</title></head>
<body style="margin:0;padding:0;background:${CREAM};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}${"&#8199;&#65279;&#847; ".repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};"><tr><td align="center" style="padding:28px 12px 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:20px;">
<tr><td align="center" style="background:${RED};padding:30px 24px 26px;border-radius:20px 20px 0 0;">
${logo}
<p style="margin:12px 0 0;${FONT}font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:#F6D3D3;">Artículos del hogar</p>
</td></tr>
<tr><td style="padding:34px 30px 26px;">${body}</td></tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;"><tr><td align="center" style="padding:22px 20px 0;">
<p style="margin:0 0 8px;${SERIF}font-size:16px;font-style:italic;color:${INK};">Tu casa, tu refugio, con diseño y calidez.</p>
${links.storeAddress ? `<p style="margin:0 0 8px;${FONT}font-size:12px;line-height:18px;color:${MUTED};">Home Deko · ${esc(links.storeAddress)}</p>` : `<p style="margin:0 0 8px;${FONT}font-size:12px;color:${MUTED};">Home Deko · Trevelin, Chubut</p>`}
${footerLinks ? `<p style="margin:0;${FONT}font-size:12px;line-height:18px;color:${MUTED};">${footerLinks}</p>` : ""}
</td></tr></table>
</td></tr></table>
</body></html>`;
}

function textItems(o: EmailOrder): string {
  return [
    ...o.items.map((i) => `- ${i.name}${i.variant ? ` (${i.variant})` : ""} × ${i.quantity}: ${formatPrice(i.lineTotal)}`),
    ...discounts(o).map((d) => `${d.label}: − ${formatPrice(d.amount)}`),
    `Total: ${formatPrice(o.total)}`,
    `Forma de pago: ${o.paymentPlan}`,
  ].join("\n");
}

function textDelivery(o: EmailOrder): string {
  return o.pickup
    ? `Retiro en el local: ${[o.pickupAddress, o.pickupHours].filter(Boolean).join(" — ")}`
    : [
        `Envío a: ${o.shipTo ?? ""}`,
        o.shipApartment ? `Piso / Depto: ${o.shipApartment}` : "",
        o.shipNotes ? `Indicaciones: ${o.shipNotes}` : "",
      ]
        .filter(Boolean)
        .join("\n");
}

// ---------------------------------------------------------------------------
// Al CLIENTE
// ---------------------------------------------------------------------------

export function paymentConfirmedEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const subject = `¡Gracias por tu compra! Pedido #${o.number}`;
  const intro = o.stockIssue
    ? "Recibimos tu pago. Hubo un inconveniente con la disponibilidad de un producto: vamos a comunicarnos con vos muy pronto para resolverlo, ya sea con otro producto o devolviéndote el dinero."
    : o.pickup
      ? "Recibimos tu pago. Vamos a preparar tu pedido y te avisamos cuando esté listo para retirar."
      : o.dispatchTime
        ? `Recibimos tu pago. Despachamos tu pedido en ${o.dispatchTime} y te avisamos por mail con el código de seguimiento.`
        : "Recibimos tu pago. Vamos a preparar tu pedido y te avisamos cuando lo despachemos, con el código de seguimiento.";

  const html = layout(
    links,
    intro,
    hero({ pill: `Pedido #${o.number}`, title: `¡Gracias, ${firstName(o.customerName)}!`, text: esc(intro) }) +
      (o.stockIssue ? "" : steps(o.pickup, 0)) +
      (links.orderUrl ? button(links.orderUrl, "Ver mi pedido") : "") +
      section("Tu compra") +
      itemsTable(o) +
      deliveryBox(o) +
      contactBox(links),
  );
  const text = [
    `¡Gracias, ${firstName(o.customerName)}!`,
    `Tu pedido #${o.number} está confirmado.`,
    intro,
    links.orderUrl ? `Ver mi pedido: ${links.orderUrl}` : "",
    textItems(o),
    textDelivery(o),
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}

export function shippedEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const t = o.tracking;
  const subject = `Tu pedido #${o.number} ya está en camino`;
  const html = layout(
    links,
    t ? `Lo enviamos por ${t.carrierLabel}. Código: ${t.code}` : "Tu pedido ya está en camino.",
    hero({
      pill: `Pedido #${o.number}`,
      title: "¡Ya está en camino!",
      text: `Hola ${esc(firstName(o.customerName))}, despachamos tu pedido. Muy pronto lo vas a tener en tu casa.`,
    }) +
      steps(false, 2) +
      (t ? trackingBox(t) : "") +
      (t?.url ? button(t.url, "Seguir mi envío") : links.orderUrl ? button(links.orderUrl, "Ver mi pedido") : "") +
      deliveryBox(o) +
      (links.orderUrl && t?.url
        ? p(`También podés ver el estado en <a href="${esc(links.orderUrl)}" style="color:${RED};">tu pedido</a>.`, true)
        : "") +
      contactBox(links),
  );
  const text = [
    `Hola ${firstName(o.customerName)}, despachamos tu pedido #${o.number}.`,
    t ? `Empresa: ${t.carrierLabel}\nCódigo de seguimiento: ${t.code}${t.url ? `\nSeguilo acá: ${t.url}` : ""}` : "",
    textDelivery(o),
    links.orderUrl ? `Tu pedido: ${links.orderUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}

export function readyForPickupEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const subject = `Tu pedido #${o.number} está listo para retirar`;
  const html = layout(
    links,
    "Ya podés pasar a buscarlo por el local.",
    hero({
      pill: `Pedido #${o.number}`,
      title: "¡Tu pedido está listo!",
      text: `Hola ${esc(firstName(o.customerName))}, ya podés pasar a retirarlo por el local. Te esperamos.`,
    }) +
      steps(true, 2) +
      deliveryBox(o) +
      p("Al retirarlo, decinos tu nombre o el número de pedido.", true) +
      (links.orderUrl ? button(links.orderUrl, "Ver mi pedido") : "") +
      contactBox(links),
  );
  const text = [
    `Hola ${firstName(o.customerName)}, ya podés pasar a retirar tu pedido #${o.number}.`,
    textDelivery(o),
    "Al retirarlo, decinos tu nombre o el número de pedido.",
    links.orderUrl ? `Tu pedido: ${links.orderUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}

// ---------------------------------------------------------------------------
// A los DUEÑOS
// ---------------------------------------------------------------------------

export function newOrderOwnersEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const subject = `${o.stockIssue ? "⚠ Pagado sin stock — " : ""}Pedido nuevo #${o.number} · ${formatPrice(o.total)}`;
  const warning = o.stockIssue
    ? box(
        "Atención",
        line(
          `<strong style="color:${RED};">Pagado sin stock:</strong> cuando llegó el pago ya no alcanzaba el stock. Entrá al pedido para resolverlo.`,
        ),
      )
    : "";
  const html = layout(
    links,
    `${o.customerName} · ${o.pickup ? "Retiro en el local" : "Envío a domicilio"} · ${formatPrice(o.total)}`,
    hero({
      pill: `Pedido #${o.number}`,
      title: "¡Entró un pedido nuevo!",
      text: `${esc(o.customerName)} compró por <strong style="color:${INK};">${esc(formatPrice(o.total))}</strong> · ${o.pickup ? "retira en el local" : "envío a domicilio"}.`,
    }) +
      warning +
      (links.panelUrl ? button(links.panelUrl, "Ver en el panel", INK) : "") +
      box(
        "Cliente",
        line(`<strong>${esc(o.customerName)}</strong>`) + line(esc(o.customerEmail), true) + line(esc(o.customerPhone), true),
      ) +
      section("Productos") +
      itemsTable(o) +
      deliveryBox(o),
  );
  const text = [
    `Pedido nuevo #${o.number}`,
    o.stockIssue ? "ATENCIÓN: pagado sin stock. Entrá al pedido para resolverlo." : "",
    `Cliente: ${o.customerName} — ${o.customerEmail} — ${o.customerPhone}`,
    textItems(o),
    textDelivery(o),
    links.panelUrl ? `Ver en el panel: ${links.panelUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}

// ---------------------------------------------------------------------------
// PAGO POR TRANSFERENCIA
// ---------------------------------------------------------------------------

export type EmailTransfer = {
  holder: string;
  taxId: string;
  bank: string;
  alias: string;
  cbu: string;
  percent: number;
  /** Lo que descontó la transferencia (el resto del descuento es del cupón). */
  amount: number;
  /** "1 hora": cuánto se guardan los productos. */
  reserve: string;
  /** Lo que mandó el cliente con el comprobante (null antes de mandarlo). */
  payerName: string | null;
  /** "21/12/2026, 18:30" */
  paidAt: string | null;
  receiptAt: string | null;
  operation: string | null;
  rejectReason: string | null;
};

const pair = (label: string, value: string) => line(`<span style="color:${MUTED};">${esc(label)}:</span> <strong>${esc(value)}</strong>`);

function accountRows(t: EmailTransfer): [string, string][] {
  return (
    [
      ["Alias", t.alias],
      ["CBU / CVU", t.cbu],
      ["Titular", t.holder],
      ["CUIT / CUIL", t.taxId],
      ["Banco", t.bank],
    ] as [string, string][]
  ).filter(([, v]) => v !== "");
}

function receiptRows(o: EmailOrder, t: EmailTransfer): [string, string][] {
  return (
    [
      ["Monto a encontrar", formatPrice(o.total)],
      ["A nombre de", t.payerName ?? ""],
      ["Fecha y hora de la transferencia", t.paidAt ?? ""],
      ["N.º de operación", t.operation ?? ""],
      ["Comprobante recibido", t.receiptAt ?? ""],
    ] as [string, string][]
  ).filter(([, v]) => v !== "");
}

const textRows = (rows: [string, string][]) => rows.map(([k, v]) => `${k}: ${v}`).join("\n");

/** Al cliente, apenas hace el pedido: a dónde transferir y dónde subir el comprobante. */
export function transferPendingEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const t = o.transfer!;
  const subject = `Datos para transferir · Pedido #${o.number}`;
  const intro = `Transferí ${formatPrice(o.total)} y subí el comprobante en la página de tu pedido. Te guardamos los productos por ${t.reserve}.`;
  const html = layout(
    links,
    intro,
    hero({ pill: `Pedido #${o.number}`, title: "Te falta un paso", text: esc(intro) }) +
      box("Datos de la cuenta", pair("Monto exacto", formatPrice(o.total)) + accountRows(t).map(([k, v]) => pair(k, v)).join("")) +
      (links.orderUrl ? button(links.orderUrl, "Subir el comprobante") : "") +
      p("Sin el comprobante no podemos confirmar tu compra.", true) +
      section("Tu pedido") +
      itemsTable(o) +
      deliveryBox(o) +
      contactBox(links),
  );
  const text = [
    intro,
    `Monto exacto: ${formatPrice(o.total)}\n${textRows(accountRows(t))}`,
    links.orderUrl ? `Subir el comprobante: ${links.orderUrl}` : "",
    textItems(o),
    textDelivery(o),
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}

/** Al cliente: llegó el comprobante, falta que lo verifiquemos. */
export function transferReceivedEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const t = o.transfer!;
  const subject = `Recibimos tu comprobante · Pedido #${o.number}`;
  const intro = "Vamos a verificar que la transferencia haya entrado en la cuenta y te avisamos por mail apenas esté confirmada.";
  const html = layout(
    links,
    intro,
    hero({ pill: `Pedido #${o.number}`, title: "Recibimos tu comprobante", text: esc(intro) }) +
      box("Lo que nos mandaste", receiptRows(o, t).slice(1).map(([k, v]) => pair(k, v)).join("")) +
      (links.orderUrl ? button(links.orderUrl, "Ver mi pedido") : "") +
      section("Tu pedido") +
      itemsTable(o) +
      contactBox(links),
  );
  const text = [
    `Recibimos tu comprobante del pedido #${o.number}.`,
    intro,
    textRows(receiptRows(o, t).slice(1)),
    links.orderUrl ? `Ver mi pedido: ${links.orderUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}

/** Al cliente: no encontramos la transferencia, hace falta otro comprobante. */
export function transferRejectedEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const t = o.transfer!;
  const subject = `Necesitamos otro comprobante · Pedido #${o.number}`;
  const intro = `No pudimos confirmar tu transferencia. Revisá el motivo y volvé a subir el comprobante. Te guardamos los productos por ${t.reserve} más.`;
  const html = layout(
    links,
    intro,
    hero({ pill: `Pedido #${o.number}`, title: "Necesitamos otro comprobante", text: esc(intro) }) +
      (t.rejectReason ? box("Qué pasó", line(esc(t.rejectReason))) : "") +
      (links.orderUrl ? button(links.orderUrl, "Subir otro comprobante") : "") +
      contactBox(links),
  );
  const text = [
    intro,
    t.rejectReason ? `Qué pasó: ${t.rejectReason}` : "",
    links.orderUrl ? `Subir otro comprobante: ${links.orderUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}

/** Al cliente: el pedido por transferencia se canceló antes de confirmarse. */
export function transferCancelledEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const t = o.transfer!;
  const subject = `Tu pedido #${o.number} fue cancelado`;
  const intro = "No pudimos confirmar la transferencia, así que cancelamos el pedido. Si la plata salió de tu cuenta, escribinos y lo resolvemos.";
  const html = layout(
    links,
    intro,
    hero({ pill: `Pedido #${o.number}`, title: "Cancelamos tu pedido", text: esc(intro) }) +
      (t.rejectReason ? box("Motivo", line(esc(t.rejectReason))) : "") +
      contactBox(links),
  );
  const text = [intro, t.rejectReason ? `Motivo: ${t.rejectReason}` : ""].filter(Boolean).join("\n\n");
  return { subject, html, text };
}

/** A los DUEÑOS, con prioridad: hay plata para buscar en la cuenta. */
export function transferOwnersEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const t = o.transfer!;
  const subject = `PRIORIDAD: confirmá la transferencia del pedido #${o.number} · ${formatPrice(o.total)}`;
  const intro = `Buscá en tu cuenta ${formatPrice(o.total)} a nombre de ${t.payerName ?? o.customerName}. Si entró, confirmalo en el panel.`;
  const html = layout(
    links,
    intro,
    hero({ pill: "Prioridad", title: `Confirmá la transferencia del pedido #${o.number}`, text: esc(intro) }) +
      box("Qué buscar en la cuenta", receiptRows(o, t).map(([k, v]) => pair(k, v)).join("")) +
      (links.panelUrl ? button(links.panelUrl, "Ver el comprobante y confirmar") : "") +
      p(
        "Confirmá solo cuando veas la plata en la cuenta: el comprobante solo no alcanza, se puede falsificar.",
        true,
      ) +
      box(
        "Cliente",
        line(`<strong>${esc(o.customerName)}</strong>`) + line(esc(o.customerEmail), true) + line(esc(o.customerPhone), true),
      ) +
      section("Productos") +
      itemsTable(o) +
      deliveryBox(o),
  );
  const text = [
    `PRIORIDAD: confirmá la transferencia del pedido #${o.number}`,
    intro,
    textRows(receiptRows(o, t)),
    "Confirmá solo cuando veas la plata en la cuenta: el comprobante solo no alcanza, se puede falsificar.",
    links.panelUrl ? `Ver el comprobante y confirmar: ${links.panelUrl}` : "",
    `Cliente: ${o.customerName} — ${o.customerEmail} — ${o.customerPhone}`,
    textItems(o),
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}

// ---------------------------------------------------------------------------
// BOTÓN DE ARREPENTIMIENTO (Disposición 954/2025: el cliente recibe el código
// de su solicitud por el mismo medio; acá, en pantalla y por mail).
// ---------------------------------------------------------------------------

export type EmailWithdrawal = {
  id: string;
  /** ARR-XXXXXX */
  code: string;
  fullName: string;
  email: string;
  orderNumber: number | null;
  /** El número y el email coinciden con un pedido real. */
  orderMatched: boolean;
  reason: string | null;
  /** "24/11/2026, 18:30" (hora de Argentina). */
  receivedAt: string;
};

export function withdrawalReceivedEmail(w: EmailWithdrawal, links: EmailLinks): RenderedEmail {
  const subject = `Recibimos tu solicitud de arrepentimiento · ${w.code}`;
  const code = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:2px dashed #E8B9B9;border-radius:14px;"><tr><td align="center" style="padding:18px;">
<p style="margin:0 0 6px;${FONT}font-size:11px;font-weight:bold;letter-spacing:.12em;text-transform:uppercase;color:${RED};">Tu código de solicitud</p>
<p style="margin:0 0 6px;${FONT}font-size:24px;font-weight:bold;letter-spacing:.08em;color:${INK};">${esc(w.code)}</p>
<p style="margin:0;${FONT}font-size:13px;color:${MUTED};">Recibida: ${esc(w.receivedAt)}${w.orderNumber ? ` · Pedido #${w.orderNumber}` : ""}</p>
</td></tr></table>`;
  const html = layout(
    links,
    `Tu código de solicitud es ${w.code}.`,
    hero({
      title: "Recibimos tu solicitud",
      text: `Hola ${esc(firstName(w.fullName))}, registramos tu solicitud para arrepentirte de una compra. Guardá este código: identifica tu pedido de arrepentimiento.`,
    }) +
      code +
      p(
        "En breve te escribimos para coordinar la devolución del producto. No tenés que pagar nada: los gastos de devolución corren por nuestra cuenta y te reintegramos el total pagado por el mismo medio de pago.",
      ) +
      p("El producto tiene que volver en el mismo estado en que lo recibiste.") +
      contactBox(links),
  );
  const text = [
    `Hola ${firstName(w.fullName)}, registramos tu solicitud para arrepentirte de una compra.`,
    `Código de solicitud: ${w.code}\nRecibida: ${w.receivedAt}${w.orderNumber ? `\nPedido: #${w.orderNumber}` : ""}`,
    "En breve te escribimos para coordinar la devolución del producto. Los gastos de devolución corren por nuestra cuenta y te reintegramos el total pagado por el mismo medio de pago.",
    "El producto tiene que volver en el mismo estado en que lo recibiste.",
  ].join("\n\n");
  return { subject, html, text };
}

export function withdrawalOwnersEmail(w: EmailWithdrawal, links: EmailLinks): RenderedEmail {
  const subject = `Arrepentimiento ${w.code}${w.orderNumber ? ` · pedido #${w.orderNumber}` : ""}`;
  const order = w.orderNumber
    ? line(
        `Pedido: #${w.orderNumber}${w.orderMatched ? "" : ` <span style="color:${MUTED};">(no coincide con el email: revisalo)</span>`}`,
      )
    : line("Pedido: no lo indicó", true);
  const html = layout(
    links,
    `${w.fullName} pidió arrepentirse de una compra.`,
    hero({
      pill: w.code,
      title: "Nueva solicitud de arrepentimiento",
      text: "Un cliente usó el Botón de arrepentimiento. Ya recibió su código por mail; ahora hay que contactarlo para coordinar la devolución.",
    }) +
      box(
        "Solicitud",
        line(`<strong>${esc(w.fullName)}</strong>`) +
          line(esc(w.email), true) +
          order +
          (w.reason ? line(`Motivo: ${esc(w.reason)}`, true) : "") +
          line(`Recibida: ${esc(w.receivedAt)}`, true),
      ) +
      (links.panelUrl ? button(links.panelUrl, "Ver en el panel", INK) : ""),
  );
  const text = [
    `Nueva solicitud de arrepentimiento ${w.code}`,
    `${w.fullName} — ${w.email}`,
    w.orderNumber ? `Pedido: #${w.orderNumber}${w.orderMatched ? "" : " (no coincide con el email)"}` : "Pedido: no lo indicó",
    w.reason ? `Motivo: ${w.reason}` : "",
    `Recibida: ${w.receivedAt}`,
    links.panelUrl ? `Ver en el panel: ${links.panelUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}

export function reviewOwnersEmail(o: EmailOrder, links: EmailLinks): RenderedEmail {
  const subject = `Pedido #${o.number} para revisar`;
  const reason = o.reviewReason ?? "Hay algo en el pago que conviene revisar.";
  const html = layout(
    links,
    reason,
    hero({ pill: `Pedido #${o.number}`, title: "Hay un pedido para revisar", text: esc(reason) }) +
      box("Cliente", line(`<strong>${esc(o.customerName)}</strong>`) + line(esc(o.customerEmail), true)) +
      (links.panelUrl ? button(links.panelUrl, "Ver en el panel", INK) : ""),
  );
  const text = [`Pedido #${o.number} para revisar`, reason, links.panelUrl ? `Ver en el panel: ${links.panelUrl}` : ""]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html, text };
}
