import { describe, expect, it } from "vitest";
import {
  clockText,
  discountLines,
  isValidCbu,
  receiptSchema,
  receiptTypeOf,
  reserveText,
  transferSettingsSchema,
} from "./transfer";

const bytes = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0)));

/** CBU inventado con los dígitos de control bien calculados. */
const CBU = "0000000000000000000000";

describe("renglones de descuento", () => {
  const transfer = { percent: 10, amount: 3420 };
  it("cupón y transferencia: dos renglones", () => {
    expect(discountLines({ total: 7220, couponCode: "HOLA", transfer })).toEqual([
      { label: "Cupón HOLA", amount: 3800 },
      { label: "Descuento por transferencia (10%)", amount: 3420 },
    ]);
  });
  it("solo transferencia, solo cupón o nada", () => {
    expect(discountLines({ total: 3800, couponCode: null, transfer: { percent: 10, amount: 3800 } })).toEqual([
      { label: "Descuento por transferencia (10%)", amount: 3800 },
    ]);
    expect(discountLines({ total: 3800, couponCode: "HOLA", transfer: null })).toEqual([
      { label: "Cupón HOLA", amount: 3800 },
    ]);
    expect(discountLines({ total: 0, couponCode: null, transfer })).toEqual([]);
  });
  it("sin errores de centavos", () => {
    expect(discountLines({ total: 100.3, couponCode: "X", transfer: { percent: 10, amount: 90.27 } })[0].amount).toBe(10.03);
  });
});

describe("textos de tiempo", () => {
  it("escribe la reserva", () => {
    expect(reserveText(45)).toBe("45 minutos");
    expect(reserveText(60)).toBe("1 hora");
    expect(reserveText(90)).toBe("1 hora y 30 minutos");
    expect(reserveText(2880)).toBe("48 horas");
  });
  it("escribe el reloj y nunca baja de cero", () => {
    expect(clockText(59 * 60_000 + 7_000)).toBe("59:07");
    expect(clockText(24 * 3_600_000 - 53_000)).toBe("23:59:07");
    expect(clockText(-5_000)).toBe("00:00");
  });
});

describe("CBU / CVU", () => {
  it("controla el largo y los dígitos de control", () => {
    expect(isValidCbu(CBU)).toBe(true);
    expect(isValidCbu("0000000000000000000001")).toBe(false);
    expect(isValidCbu("1000000000000000000000")).toBe(false);
    expect(isValidCbu("123")).toBe(false);
  });
});

describe("configuración", () => {
  const ok = {
    enabled: true,
    discountPercent: 10,
    reserveMinutes: 60,
    holder: "Titular de Prueba",
    holderTaxId: "20-11111111-2",
    bank: "",
    alias: "alias.de.prueba",
    cbu: "",
  };
  it("acepta el alias solo y limpia el CUIT", () => {
    const parsed = transferSettingsSchema.safeParse(ok);
    expect(parsed.success && parsed.data.holderTaxId).toBe("20111111112");
  });
  it("exige alias o CBU, y límites en % y tiempo", () => {
    expect(transferSettingsSchema.safeParse({ ...ok, alias: "" }).success).toBe(false);
    expect(transferSettingsSchema.safeParse({ ...ok, alias: "", cbu: CBU }).success).toBe(true);
    expect(transferSettingsSchema.safeParse({ ...ok, discountPercent: 51 }).success).toBe(false);
    expect(transferSettingsSchema.safeParse({ ...ok, discountPercent: NaN }).success).toBe(false);
    expect(transferSettingsSchema.safeParse({ ...ok, reserveMinutes: 5 }).success).toBe(false);
  });
});

describe("comprobante", () => {
  it("reconoce el archivo por su contenido, no por el nombre", () => {
    expect(receiptTypeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(receiptTypeOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(receiptTypeOf(bytes("RIFF0000WEBP"))).toBe("image/webp");
    expect(receiptTypeOf(bytes("%PDF-1.7"))).toBe("application/pdf");
    expect(receiptTypeOf(bytes("<html><script>"))).toBeNull();
    expect(receiptTypeOf(new Uint8Array())).toBeNull();
  });

  const local = (offsetMs: number) => new Date(Date.now() + offsetMs - 3 * 3_600_000).toISOString().slice(0, 16);
  const data = { payerName: "Titular de Prueba", paidAt: local(-60_000), operation: "" };

  it("pide titular, fecha y hora", () => {
    expect(receiptSchema.safeParse(data).success).toBe(true);
    expect(receiptSchema.safeParse({ ...data, payerName: " " }).success).toBe(false);
    expect(receiptSchema.safeParse({ ...data, paidAt: "" }).success).toBe(false);
    expect(receiptSchema.safeParse({ ...data, paidAt: "2026-12-21" }).success).toBe(false);
  });
  it("la hora es de Argentina y no puede ser futura ni muy vieja", () => {
    const parsed = receiptSchema.safeParse(data);
    expect(parsed.success && Math.abs(Date.parse(parsed.data.paidAt) - (Date.now() - 60_000))).toBeLessThan(61_000);
    expect(receiptSchema.safeParse({ ...data, paidAt: local(3_600_000) }).success).toBe(false);
    expect(receiptSchema.safeParse({ ...data, paidAt: local(-40 * 86_400_000) }).success).toBe(false);
  });
});
