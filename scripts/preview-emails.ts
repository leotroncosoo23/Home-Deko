/**
 * Vista previa de los mails (solo para desarrollo): arma cada plantilla con
 * datos de ejemplo y la guarda como .html en la carpeta que se le pase.
 *
 *   npx tsx --conditions=react-server scripts/preview-emails.ts <carpeta>
 *
 * Abrí los .html en el navegador para ver cómo le llegan a la gente.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  newOrderOwnersEmail,
  paymentConfirmedEmail,
  readyForPickupEmail,
  reviewOwnersEmail,
  shippedEmail,
  transferCancelledEmail,
  transferOwnersEmail,
  transferPendingEmail,
  transferReceivedEmail,
  transferRejectedEmail,
  withdrawalOwnersEmail,
  withdrawalReceivedEmail,
  type EmailLinks,
  type EmailOrder,
} from "../src/lib/email/templates";

const out = process.argv[2] ?? "email-previews";
mkdirSync(out, { recursive: true });

const SITE = "https://www.homedekotrevelin.com";
const IMG = "https://smcikeycjvjwacuaajyv.supabase.co/storage/v1/object/public/product-images/";
const links: EmailLinks = {
  logoUrl: `${SITE}/brand/logo-horizontal-sin-frase-blanco.png`,
  siteUrl: SITE,
  instagramUrl: "https://www.instagram.com/homedeko.hogar/",
  storeAddress: "Av. San Martín 677, Trevelin, Chubut",
  orderUrl: `${SITE}/pedido/ejemplo`,
  panelUrl: `${SITE}/admin/pedidos/ejemplo`,
  whatsappUrl: "https://wa.me/5492945000000",
};

const order: EmailOrder = {
  id: "ejemplo",
  number: 1001,
  customerName: "Sofía Gómez",
  customerEmail: "sofia@example.com",
  customerPhone: "2945 123456",
  pickup: false,
  shipTo: "Mitre 123, Trevelin, Chubut (CP 9203)",
  shipApartment: "2° B",
  shipNotes: "Timbre que no anda, llamar al celular",
  pickupAddress: "Av. San Martín 677, Trevelin",
  pickupHours: "Todos los días de 9.30 a 13.30 y de 16 a 21.30",
  items: [
    {
      name: "Pava silvadora Trillium",
      variant: null,
      quantity: 1,
      lineTotal: 38000,
      imageUrl: `${IMG}277ce19c-0f4c-41c2-a173-592e3a2a0760/48ade627-0efb-48d8-b2fe-e5f38460f0c3.webp`,
    },
    { name: "Juego de cubiertos Tramontina", variant: "Negro", quantity: 2, lineTotal: 76000, imageUrl: `${IMG}ae02a4b3-4e36-4b63-9f31-8677d456e701/eed79ac0-bc6a-4739-99c4-e819698965ff.webp` },
  ],
  subtotal: 114000,
  shippingCost: 0,
  discount: 0,
  couponCode: null,
  total: 114000,
  paymentPlan: "1 pago",
  stockIssue: false,
  reviewReason: null,
  tracking: null,
  dispatchTime: "24 a 48 h hábiles",
};

const pickup: EmailOrder = { ...order, pickup: true, shipTo: null, shipApartment: null, shipNotes: null };
const shipped: EmailOrder = {
  ...order,
  tracking: {
    carrierLabel: "Andreani",
    code: "360002345678",
    url: "https://www.andreani.com/envio/360002345678",
    urlHasCode: true,
  } as EmailOrder["tracking"],
};
const transfer: EmailOrder = {
  ...order,
  discount: 11400,
  total: 102600,
  paymentPlan: "Transferencia",
  transfer: {
    holder: "Titular de Ejemplo",
    taxId: "20111111112",
    bank: "Banco de ejemplo",
    alias: "alias.de.ejemplo",
    cbu: "0000000000000000000000",
    percent: 10,
    amount: 11400,
    reserve: "1 hora",
    payerName: "Juan Gómez",
    paidAt: "21/12/2026, 18:30",
    receiptAt: "21/12/2026, 18:36",
    operation: "123456789",
    rejectReason: "No encontramos la transferencia en la cuenta.",
  },
};
const withdrawal = {
  id: "w",
  code: "ARR-7K2Q9M",
  fullName: "Sofía Gómez",
  email: "sofia@example.com",
  orderNumber: 1001,
  orderMatched: true,
  reason: "No era el color que esperaba",
  receivedAt: "06/12/2026, 21:15",
};

const emails = {
  "1-pago-confirmado": paymentConfirmedEmail(order, links),
  "2-en-camino": shippedEmail(shipped, links),
  "3-listo-para-retirar": readyForPickupEmail(pickup, links),
  "4-duenos-pedido-nuevo": newOrderOwnersEmail(order, links),
  "5-duenos-para-revisar": reviewOwnersEmail({ ...order, reviewReason: "El monto no coincide." }, links),
  "6-arrepentimiento-cliente": withdrawalReceivedEmail(withdrawal, links),
  "7-arrepentimiento-duenos": withdrawalOwnersEmail(withdrawal, links),
  "8-transferencia-datos": transferPendingEmail(transfer, links),
  "9-transferencia-recibida": transferReceivedEmail(transfer, links),
  "10-transferencia-duenos": transferOwnersEmail(transfer, links),
  "11-transferencia-otro-comprobante": transferRejectedEmail(transfer, links),
  "12-transferencia-cancelada": transferCancelledEmail(transfer, links),
};

for (const [name, e] of Object.entries(emails)) {
  writeFileSync(join(out, `${name}.html`), e.html);
  console.log(`${name}: ${e.subject}`);
}
