import { describe, expect, it } from "vitest";
import {
  activeTheme,
  argentinaToday,
  formatCountdown,
  themeEndsAt,
  easterSunday,
  newYearCountdown,
  nthWeekday,
  overlappingTheme,
  SEASONAL_THEMES,
  secondsUntilThemeChange,
  suggestedRange,
  themeStatus,
  type SeasonalThemeSetting,
} from "./seasonal-themes";

const navidad: SeasonalThemeSetting = {
  key: "navidad",
  enabled: true,
  startsOn: "2026-12-01",
  endsOn: "2026-12-25",
  message: null,
};
const anoNuevo: SeasonalThemeSetting = {
  key: "ano-nuevo",
  enabled: true,
  startsOn: "2026-12-26",
  endsOn: "2027-01-01",
  message: "¡Brindamos con vos!",
};

describe("fechas de cada año", () => {
  it("tercer domingo (Día de la Madre, del Padre y del Niño)", () => {
    expect(nthWeekday(2026, 10, 0, 3)).toBe("2026-10-18");
    expect(nthWeekday(2026, 6, 0, 3)).toBe("2026-06-21");
    expect(nthWeekday(2026, 8, 0, 3)).toBe("2026-08-16");
  });

  it("Pascuas", () => {
    expect(easterSunday(2025)).toBe("2025-04-20");
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
  });

  it("Hot Sale y CyberMonday como los hizo la CACE", () => {
    expect(suggestedRange("hot-sale", "2025-01-10")).toEqual({ startsOn: "2025-05-12", endsOn: "2025-05-14" });
    expect(suggestedRange("cyber", "2025-01-10")).toEqual({ startsOn: "2025-11-03", endsOn: "2025-11-05" });
  });

  it("Black Friday: del viernes después del 4.º jueves de noviembre al lunes", () => {
    expect(suggestedRange("black-friday", "2026-01-10")).toEqual({ startsOn: "2026-11-27", endsOn: "2026-11-30" });
  });

  it("si ya pasó este año, sugiere el que viene", () => {
    expect(suggestedRange("black-friday", "2026-12-10")).toEqual({ startsOn: "2027-11-26", endsOn: "2027-11-29" });
    expect(suggestedRange("navidad", "2026-12-10")).toEqual({ startsOn: "2026-12-01", endsOn: "2026-12-25" });
  });

  it("Año Nuevo cruza el año", () => {
    expect(suggestedRange("ano-nuevo", "2026-12-10")).toEqual({ startsOn: "2026-12-26", endsOn: "2027-01-01" });
    expect(suggestedRange("ano-nuevo", "2027-01-01")).toEqual({ startsOn: "2026-12-26", endsOn: "2027-01-01" });
  });

  it("Aniversario no tiene sugerencia", () => {
    expect(suggestedRange("aniversario", "2026-12-10")).toBeNull();
  });

  it("las fechas sugeridas no se pisan entre sí", () => {
    const ranges = SEASONAL_THEMES.flatMap((t) => (t.suggest ? [{ key: t.key, ...t.suggest(2027) }] : []));
    for (const a of ranges) {
      for (const b of ranges) {
        if (a.key === b.key) continue;
        expect(a.startsOn <= b.endsOn && b.startsOn <= a.endsOn, `${a.key} y ${b.key}`).toBe(false);
      }
    }
  });
});

describe("estado y tema vigente", () => {
  it("estado según el día", () => {
    expect(themeStatus(navidad, "2026-11-30")).toBe("scheduled");
    expect(themeStatus(navidad, "2026-12-01")).toBe("live");
    expect(themeStatus(navidad, "2026-12-25")).toBe("live");
    expect(themeStatus(navidad, "2026-12-26")).toBe("ended");
    expect(themeStatus({ ...navidad, enabled: false }, "2026-12-10")).toBe("off");
  });

  it("tema que se ve hoy", () => {
    expect(activeTheme([navidad, anoNuevo], "2026-12-10")).toEqual({ key: "navidad", message: null, endsOn: "2026-12-25" });
    expect(activeTheme([navidad, anoNuevo], "2026-12-31")).toEqual({
      key: "ano-nuevo",
      message: "¡Brindamos con vos!",
      endsOn: "2027-01-01",
    });
    expect(activeTheme([navidad, anoNuevo], "2027-01-02")).toBeNull();
  });

  it("si dos se pisan, gana el que empezó más tarde", () => {
    const bf = { ...navidad, key: "black-friday" as const, startsOn: "2026-12-05", endsOn: "2026-12-08" };
    expect(activeTheme([navidad, bf], "2026-12-06")?.key).toBe("black-friday");
  });

  it("detecta temas prendidos que se pisan", () => {
    const range = { startsOn: "2026-12-20", endsOn: "2026-12-27" };
    expect(overlappingTheme("black-friday", range, [navidad, anoNuevo])?.key).toBe("navidad");
    expect(overlappingTheme("navidad", range, [navidad, anoNuevo])?.key).toBe("ano-nuevo");
    expect(overlappingTheme("navidad", range, [navidad, { ...anoNuevo, enabled: false }])).toBeNull();
  });
});

describe("caché y cuenta regresiva", () => {
  it("día de Argentina", () => {
    // 01:00 UTC del 11/12 = 22:00 del 10/12 en Argentina.
    expect(argentinaToday(new Date("2026-12-11T01:00:00Z"))).toBe("2026-12-10");
  });

  it("vence a la medianoche en que un tema empieza o termina", () => {
    // 23:00 del 25/12 en Argentina → falta 1 h para que termine Navidad (y empiece Año Nuevo).
    expect(secondsUntilThemeChange([navidad, anoNuevo], new Date("2026-12-26T02:00:00Z"))).toBe(3600);
    expect(secondsUntilThemeChange([{ ...navidad, enabled: false }], new Date("2026-12-10T12:00:00Z"))).toBeNull();
    expect(secondsUntilThemeChange([navidad], new Date("2027-01-10T12:00:00Z"))).toBeNull();
  });

  it("cuenta regresiva al año nuevo", () => {
    expect(newYearCountdown("2026-12-26")).toEqual({ year: 2027, days: 6 });
    expect(newYearCountdown("2026-12-31")).toEqual({ year: 2027, days: 1 });
    expect(newYearCountdown("2027-01-01")).toEqual({ year: 2027, days: 0 });
  });
});

describe("cuenta regresiva de la promo", () => {
  it("termina a las 23:59:59 de Argentina del último día", () => {
    // 30/11 23:59:59 en Argentina = 01/12 02:59:59 UTC.
    expect(new Date(themeEndsAt("2026-11-30")).toISOString()).toBe("2026-12-01T02:59:59.000Z");
  });

  it("formato", () => {
    const end = themeEndsAt("2026-11-30");
    expect(formatCountdown(end, end - (86400 + 4 * 3600 + 12 * 60 + 33) * 1000)).toBe("1 d 04:12:33");
    expect(formatCountdown(end, end - 59 * 1000)).toBe("00:00:59");
    expect(formatCountdown(end, end + 1000)).toBeNull();
  });
});
