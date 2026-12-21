import { describe, expect, it } from "vitest";
import {
  activeProviders,
  availablePlans,
  canPay,
  mpMaxInstallments,
  parseProvider,
  providerFor,
  providersFor,
  type PaymentAvailability,
} from "./routing";

/** Mercado Pago y Getnet configurados; Naranja X configurado pero con los dos interruptores apagados. */
const ALL: PaymentAvailability = {
  mercadopago: true,
  getnet: true,
  nave: true,
  mpForInstallments: false,
  naveSingle: false,
  naveInstallments: false,
  installmentsEnabled: true,
};

describe("ruteo por forma de pago", () => {
  it("1 pago → Mercado Pago; cuotas → Getnet", () => {
    expect(providerFor("single", ALL)).toBe("mercadopago");
    expect(providerFor("installments", ALL)).toBe("getnet");
    expect(availablePlans(ALL)).toEqual(["single", "installments"]);
  });

  it("1 pago nunca va por Getnet, aunque Mercado Pago no esté", () => {
    const noMp = { ...ALL, mercadopago: false };
    expect(providerFor("single", noMp)).toBeNull();
    expect(availablePlans(noMp)).toEqual(["installments"]);
  });

  it("cuotas apagadas en Configuración: solo 1 pago", () => {
    const off = { ...ALL, installmentsEnabled: false };
    expect(providerFor("installments", off)).toBeNull();
    expect(availablePlans(off)).toEqual(["single"]);
  });
});

describe("transferencia", () => {
  const on = { ...ALL, transfer: true };
  const NOTHING = { ...ALL, mercadopago: false, getnet: false, nave: false };

  it("solo si el cliente la eligió, solo en 1 pago y solo si está prendida", () => {
    expect(providerFor("single", on)).toBe("mercadopago");
    expect(providerFor("single", on, "transferencia")).toBe("transferencia");
    expect(providerFor("installments", on, "transferencia")).toBeNull();
    expect(providerFor("single", ALL, "transferencia")).toBeNull();
  });

  it("no aparece entre los medios de «1 pago»", () => {
    expect(providersFor("single", on)).toEqual(["mercadopago"]);
  });

  it("alcanza con la transferencia para poder vender", () => {
    expect(canPay(NOTHING)).toBe(false);
    expect(canPay({ ...NOTHING, transfer: true })).toBe(true);
    expect(canPay(ALL)).toBe(true);
  });
});

describe("«Cobrar las cuotas con Mercado Pago»", () => {
  const noGetnet = { ...ALL, getnet: false };

  it("apagado y sin Getnet: las cuotas no aparecen", () => {
    expect(providerFor("installments", noGetnet)).toBeNull();
    expect(availablePlans(noGetnet)).toEqual(["single"]);
  });

  it("prendido: las cuotas van por Mercado Pago", () => {
    const on = { ...noGetnet, mpForInstallments: true };
    expect(providerFor("installments", on)).toBe("mercadopago");
    expect(availablePlans(on)).toEqual(["single", "installments"]);
  });

  it("prendido CON Getnet configurado (ej. variables de sandbox): igual van por Mercado Pago", () => {
    expect(providersFor("installments", { ...ALL, mpForInstallments: true })).toEqual(["mercadopago"]);
  });

  it("prendido sin Mercado Pago: quedan en Getnet si está; si no, no aparecen", () => {
    expect(providerFor("installments", { ...ALL, mpForInstallments: true, mercadopago: false })).toBe("getnet");
    const none = { ...noGetnet, mercadopago: false, mpForInstallments: true };
    expect(providerFor("installments", none)).toBeNull();
    expect(availablePlans(none)).toEqual([]);
  });

  it("prendido con Naranja X para cuotas: Mercado Pago (por defecto) o Naranja X", () => {
    expect(providersFor("installments", { ...ALL, mpForInstallments: true, naveInstallments: true })).toEqual([
      "mercadopago",
      "nave",
    ]);
  });
});

describe("Naranja X (el cliente elige)", () => {
  it("con los interruptores apagados no aparece en ningún plan (todo queda como antes)", () => {
    expect(providersFor("single", ALL)).toEqual(["mercadopago"]);
    expect(providersFor("installments", ALL)).toEqual(["getnet"]);
  });

  it("prendida para 1 pago: Mercado Pago (por defecto) o Naranja X", () => {
    const a = { ...ALL, naveSingle: true };
    expect(providersFor("single", a)).toEqual(["mercadopago", "nave"]);
    expect(providerFor("single", a)).toBe("mercadopago");
    expect(providerFor("single", a, "nave")).toBe("nave");
    // Solo en el plan donde está prendida
    expect(providersFor("installments", a)).toEqual(["getnet"]);
    expect(providerFor("installments", a, "nave")).toBeNull();
  });

  it("prendida para cuotas: Getnet (por defecto) o Naranja X", () => {
    const a = { ...ALL, naveInstallments: true };
    expect(providersFor("installments", a)).toEqual(["getnet", "nave"]);
    expect(providerFor("installments", a, "nave")).toBe("nave");
    expect(providersFor("single", a)).toEqual(["mercadopago"]);
  });

  it("sin credenciales no se ofrece, aunque el interruptor esté prendido", () => {
    const a = { ...ALL, nave: false, naveSingle: true, naveInstallments: true };
    expect(providersFor("single", a)).toEqual(["mercadopago"]);
    expect(providersFor("installments", a)).toEqual(["getnet"]);
    expect(providerFor("single", a, "nave")).toBeNull();
  });

  it("si es el único medio de un plan, se usa directo", () => {
    const onlyNave = { ...ALL, mercadopago: false, getnet: false, naveSingle: true, naveInstallments: true };
    expect(providerFor("single", onlyNave)).toBe("nave");
    expect(providerFor("installments", onlyNave)).toBe("nave");
    expect(availablePlans(onlyNave)).toEqual(["single", "installments"]);
  });

  it("Naranja X para cuotas respeta las cuotas apagadas en Precios", () => {
    const a = { ...ALL, naveInstallments: true, installmentsEnabled: false };
    expect(providersFor("installments", a)).toEqual([]);
  });

  it("sin Getnet ni Mercado Pago para cuotas, con Naranja X para cuotas: las cuotas aparecen solo con Naranja X", () => {
    const a = { ...ALL, getnet: false, naveInstallments: true };
    expect(providersFor("installments", a)).toEqual(["nave"]);
    expect(availablePlans(a)).toEqual(["single", "installments"]);
  });

  it("el medio elegido que no existe para el plan → null (el checkout pide elegir de nuevo)", () => {
    expect(providerFor("single", ALL, "getnet")).toBeNull();
    expect(providerFor("installments", ALL, "mercadopago")).toBeNull();
    expect(providerFor("single", ALL, "mercadopago")).toBe("mercadopago");
  });
});

describe("proveedores que usa la tienda (textos legales)", () => {
  it("solo los que se ofrecen hoy, en orden fijo", () => {
    expect(activeProviders(ALL)).toEqual(["mercadopago", "getnet"]);
    expect(activeProviders({ ...ALL, naveSingle: true })).toEqual(["mercadopago", "getnet", "nave"]);
    expect(activeProviders({ ...ALL, installmentsEnabled: false })).toEqual(["mercadopago"]);
  });
});

describe("sin ningún proveedor", () => {
  it("no hay formas de pago (el checkout muestra WhatsApp)", () => {
    expect(availablePlans({ ...ALL, mercadopago: false, getnet: false })).toEqual([]);
  });
});

describe("proveedor guardado en el pedido", () => {
  it("los conocidos tal cual; lo desconocido o vacío = Mercado Pago (pedidos viejos)", () => {
    expect(parseProvider("nave")).toBe("nave");
    expect(parseProvider("getnet")).toBe("getnet");
    expect(parseProvider("mercadopago")).toBe("mercadopago");
    expect(parseProvider(null)).toBe("mercadopago");
    expect(parseProvider("otro")).toBe("mercadopago");
  });
});

describe("máximo de cuotas en Mercado Pago", () => {
  it("1 pago → 1 cuota (nadie paga en cuotas al precio de contado)", () => {
    expect(mpMaxInstallments("single", null)).toBe(1);
    expect(mpMaxInstallments("single", 6)).toBe(1);
  });

  it("cuotas → las que eligió el cliente", () => {
    expect(mpMaxInstallments("installments", 6)).toBe(6);
    expect(mpMaxInstallments("installments", 12)).toBe(12);
  });
});
