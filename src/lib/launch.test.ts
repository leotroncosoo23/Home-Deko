import { describe, expect, it } from "vitest";
import {
  argentinaLocalToIso,
  countdownParts,
  formatLaunchDate,
  isoToArgentinaLocal,
  isStoreOpen,
  launchCalendarUrl,
  launchPhase,
  secondsUntilLaunch,
} from "./launch";

// Domingo 6 de diciembre de 2026, 10:00 en Argentina = 13:00 UTC
const LAUNCH = "2026-12-06T13:00:00.000Z";
const before = Date.parse("2026-12-06T12:59:00.000Z");
const after = Date.parse("2026-12-06T13:00:01.000Z");

describe("isStoreOpen", () => {
  it("abierta a mano: siempre", () => {
    expect(isStoreOpen(true, null, before)).toBe(true);
    expect(isStoreOpen(true, LAUNCH, before)).toBe(true);
  });

  it("programada: cerrada antes de la hora, abierta desde esa hora", () => {
    expect(isStoreOpen(false, LAUNCH, before)).toBe(false);
    expect(isStoreOpen(false, LAUNCH, Date.parse(LAUNCH))).toBe(true);
    expect(isStoreOpen(false, LAUNCH, after)).toBe(true);
  });

  it("sin fecha ni apertura a mano: cerrada; una fecha rota no abre", () => {
    expect(isStoreOpen(false, null, after)).toBe(false);
    expect(isStoreOpen(false, "no-es-fecha", after)).toBe(false);
  });
});

describe("secondsUntilLaunch (caché que vence a la hora justa)", () => {
  it("segundos que faltan; null si ya pasó o no hay fecha", () => {
    expect(secondsUntilLaunch(LAUNCH, before)).toBe(60);
    expect(secondsUntilLaunch(LAUNCH, after)).toBeNull();
    expect(secondsUntilLaunch(null, before)).toBeNull();
  });
});

describe("hora de Argentina", () => {
  it("lo que se escribe en el panel (hora de Argentina) → UTC, y de vuelta", () => {
    expect(argentinaLocalToIso("2026-12-06T10:00")).toBe(LAUNCH);
    expect(isoToArgentinaLocal(LAUNCH)).toBe("2026-12-06T10:00");
    expect(argentinaLocalToIso("6/12 10hs")).toBeNull();
  });

  it("texto para mostrar, con el día de la semana", () => {
    expect(formatLaunchDate(LAUNCH)).toMatch(/domingo/);
    expect(formatLaunchDate(LAUNCH)).toMatch(/6 de diciembre/);
    expect(formatLaunchDate(LAUNCH)).toMatch(/a las 10:00$/);
    expect(formatLaunchDate("2026-12-04T13:00:00.000Z")).toMatch(/viernes/);
  });
});

describe("etapa de la cuenta regresiva", () => {
  it("se pone más intensa a medida que se acerca", () => {
    expect(launchPhase(3 * 86_400_000)).toBe("days");
    expect(launchPhase(86_400_000)).toBe("days");
    expect(launchPhase(86_399_000)).toBe("hours");
    expect(launchPhase(59 * 60_000)).toBe("lastHour");
    expect(launchPhase(59_000)).toBe("lastMinute");
    expect(launchPhase(0)).toBe("open");
    expect(launchPhase(-5000)).toBe("open");
  });
});

describe("agendar en Google Calendar", () => {
  it("evento de 1 hora en UTC, con el link de la tienda", () => {
    const url = new URL(launchCalendarUrl(LAUNCH, "https://www.homedekotrevelin.com")!);
    expect(url.hostname).toBe("calendar.google.com");
    expect(url.searchParams.get("dates")).toBe("20261206T130000Z/20261206T140000Z");
    expect(url.searchParams.get("text")).toMatch(/Home Deko/);
    expect(url.searchParams.get("location")).toBe("https://www.homedekotrevelin.com");
  });

  it("sin URL del sitio, igual sirve; una fecha rota no arma link", () => {
    const url = new URL(launchCalendarUrl(LAUNCH, null)!);
    expect(url.searchParams.get("location")).toBeNull();
    expect(launchCalendarUrl("no-es-fecha", null)).toBeNull();
  });
});

describe("cuenta regresiva", () => {
  it("días, horas, minutos y segundos", () => {
    expect(countdownParts((2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000)).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5 });
    expect(countdownParts(-1000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });
});
