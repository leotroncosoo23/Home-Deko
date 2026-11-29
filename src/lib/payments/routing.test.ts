import { describe, expect, it } from "vitest";
import {
  availablePlans,
  installmentsFallback,
  mpMaxInstallments,
  providerFor,
  type PaymentAvailability,
} from "./routing";

const ALL: PaymentAvailability = {
  mercadopago: true,
  getnet: true,
  mpFallbackForInstallments: false,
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

describe("respaldo de cuotas por Mercado Pago", () => {
  const noGetnet = { ...ALL, getnet: false };

  it("sin Getnet y con el respaldo apagado: las cuotas no aparecen", () => {
    expect(providerFor("installments", noGetnet)).toBeNull();
    expect(availablePlans(noGetnet)).toEqual(["single"]);
  });

  it("sin Getnet y con el respaldo prendido: las cuotas van por Mercado Pago", () => {
    const on = { ...noGetnet, mpFallbackForInstallments: true };
    expect(providerFor("installments", on)).toBe("mercadopago");
    expect(availablePlans(on)).toEqual(["single", "installments"]);
  });

  it("Getnet configurado pero no responde: respaldo solo con el interruptor y MP configurado", () => {
    expect(installmentsFallback(ALL)).toBeNull();
    expect(installmentsFallback({ ...ALL, mpFallbackForInstallments: true })).toBe("mercadopago");
    expect(installmentsFallback({ ...ALL, mpFallbackForInstallments: true, mercadopago: false })).toBeNull();
  });

  it("el respaldo no sirve sin Mercado Pago", () => {
    const none = { ...noGetnet, mercadopago: false, mpFallbackForInstallments: true };
    expect(providerFor("installments", none)).toBeNull();
    expect(availablePlans(none)).toEqual([]);
  });
});

describe("sin ningún proveedor", () => {
  it("no hay formas de pago (el checkout muestra WhatsApp)", () => {
    expect(availablePlans({ ...ALL, mercadopago: false, getnet: false })).toEqual([]);
  });
});

describe("máximo de cuotas en Mercado Pago", () => {
  it("1 pago → 1 cuota (nadie paga en cuotas al precio de contado)", () => {
    expect(mpMaxInstallments("single", null)).toBe(1);
    expect(mpMaxInstallments("single", 6)).toBe(1);
  });

  it("cuotas (respaldo) → las que eligió el cliente", () => {
    expect(mpMaxInstallments("installments", 6)).toBe(6);
    expect(mpMaxInstallments("installments", 12)).toBe(12);
  });
});
