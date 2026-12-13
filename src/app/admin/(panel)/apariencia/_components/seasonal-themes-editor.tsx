"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ExternalLink, Loader2, Pencil, Plus, Sparkles, TicketPercent, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { ImageField, type ImageValue } from "@/components/admin/image-field";
import { SectionCard } from "@/components/admin/section-card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { BANNERS_MAX } from "@/lib/banners";
import { COUPON_STATUS_LABEL, couponValueLabel } from "@/lib/coupons";
import { formatArgentinaDay } from "@/lib/dates";
import {
  overlappingTheme,
  SEASONAL_THEMES,
  suggestedRange,
  THEME_MESSAGE_MAX,
  themeInfo,
  themeStatus,
  type SeasonalThemeKey,
  type SeasonalThemeSetting,
  type SeasonalThemeStatus,
} from "@/lib/seasonal-themes";
import { publicImageUrl } from "@/lib/storage";
import { Field } from "../../productos/_components/field";
import { saveSeasonalTheme } from "../actions";
import type { AdminBanner, ThemeCouponOption } from "../types";
import { BannerList } from "./banner-list";

/**
 * "Fechas especiales": un tema diseñado por fecha (Navidad, Black Friday,
 * Día de la Madre…). Para cada uno: prendido, desde, hasta y un mensaje
 * opcional para la franja, un logo especial (opcional) y sus banners (hasta
 * 5, en lugar de los de siempre) y el cupón del cartel del inicio (opcional:
 * los dueños lo crean en Cupones; acá se elige). Se prende y se apaga solo
 * según las fechas.
 * "Ver cómo queda" abre el inicio con /?tema=… (no cambia nada en la tienda).
 */

/** couponId: "" = sin cartel. */
type Draft = { enabled: boolean; startsOn: string; endsOn: string; message: string; couponId: string };

/** Valor del selector para "Sin cartel" (Base UI no acepta ""). */
const NO_COUPON = "none";

const NO_LOGO_CHANGE: ImageValue = { file: null, removed: false };
/** Logos: el lado más largo al comprimir. 1600 px alcanza para pantallas retina (en la PC se ve de 64 px de alto). */
const LOGO_MAX_SIZE = 1600;

const STATUS_LABELS: Record<SeasonalThemeStatus, string> = {
  live: "Se ve ahora",
  scheduled: "Programada",
  ended: "Terminada",
  off: "Apagada",
};

export function SeasonalThemesEditor({
  settings,
  banners,
  coupons,
  today,
}: {
  settings: SeasonalThemeSetting[] | null;
  /** Los banners de las fechas especiales (todas), en su orden. */
  banners: AdminBanner[];
  /** Los cupones creados en Cupones, para el cartel de cada fecha. */
  coupons: ThemeCouponOption[];
  today: string;
}) {
  const [openKey, setOpenKey] = useState<SeasonalThemeKey | null>(null);
  if (!settings) {
    return (
      <SectionCard icon={Sparkles} title="Fechas especiales" description="No pudimos cargar las fechas especiales.">
        <p className="text-sm text-muted-foreground">Recargá la página en unos minutos. La tienda se sigue viendo normal.</p>
      </SectionCard>
    );
  }
  const byKey = new Map(settings.map((s) => [s.key, s]));
  const live = settings.find((s) => themeStatus(s, today) === "live");

  return (
    <SectionCard
      icon={Sparkles}
      title="Fechas especiales"
      description={
        live
          ? `Hoy el inicio se ve con «${themeInfo(live.key).name}».`
          : "Hoy el inicio se ve como siempre, sin ninguna fecha especial."
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Cada fecha decora la tienda con su propio diseño: una franja con un mensaje, animaciones y las tarjetas de
          los productos en el inicio y en el catálogo, un detalle en el carrito y en el botón de WhatsApp, y el festejo
          al comprar. Además puede tener sus propios banners y su logo. Se prende y se apaga sola según las fechas. Se
          ve una sola a la vez.
        </p>
        <ul className="divide-y rounded-lg border">
          {SEASONAL_THEMES.map((info) => {
            const s = byKey.get(info.key)!;
            return (
              <ThemeRow
                key={info.key}
                setting={s}
                banners={banners.filter((b) => b.themeKey === info.key)}
                coupons={coupons}
                all={settings}
                today={today}
                open={openKey === info.key}
                onToggle={() => setOpenKey(openKey === info.key ? null : info.key)}
                onSaved={() => setOpenKey(null)}
              />
            );
          })}
        </ul>
      </div>
    </SectionCard>
  );
}

function ThemeRow({
  setting,
  banners,
  coupons,
  all,
  today,
  open,
  onToggle,
  onSaved,
}: {
  setting: SeasonalThemeSetting;
  banners: AdminBanner[];
  coupons: ThemeCouponOption[];
  all: SeasonalThemeSetting[];
  today: string;
  open: boolean;
  onToggle: () => void;
  onSaved: () => void;
}) {
  const info = themeInfo(setting.key);
  const status = themeStatus(setting, today);
  const panelId = `tema-${setting.key}`;
  const coupon = coupons.find((c) => c.id === setting.couponId) ?? null;

  return (
    <li className={cn(status === "live" && "bg-emerald-50/50")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:px-4">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-xl">
          {info.emoji}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{info.name}</span>
            <StatusBadge status={status} />
          </div>
          <span className="text-sm text-muted-foreground tabular-nums">
            {[
              rangeText(setting),
              bannersText(banners.length),
              setting.logoPath ? "Logo propio" : null,
              coupon ? `Cupón ${coupon.code}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <a
            href={`/?tema=${setting.key}`}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ExternalLink /> Ver cómo queda
          </a>
          <Button variant="outline" size="sm" onClick={onToggle} aria-expanded={open} aria-controls={panelId}>
            <Pencil /> {open ? "Cerrar" : "Editar"}
          </Button>
        </div>
      </div>
      {open && (
        <div id={panelId} className="flex flex-col gap-6 border-t bg-muted/40 px-3 py-4 sm:px-4">
          <ThemeForm
            id={panelId}
            setting={setting}
            coupons={coupons}
            all={all}
            today={today}
            onSaved={onSaved}
            onCancel={onToggle}
          />
          <ThemeBanners themeKey={setting.key} banners={banners} />
        </div>
      )}
    </li>
  );
}

function ThemeForm({
  id,
  setting,
  coupons,
  all,
  today,
  onSaved,
  onCancel,
}: {
  id: string;
  setting: SeasonalThemeSetting;
  coupons: ThemeCouponOption[];
  all: SeasonalThemeSetting[];
  today: string;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const info = themeInfo(setting.key);
  const suggestion = suggestedRange(setting.key, today);
  const [draft, setDraft] = useState<Draft>({
    enabled: setting.enabled,
    startsOn: setting.startsOn ?? "",
    endsOn: setting.endsOn ?? "",
    message: setting.message ?? "",
    couponId: setting.couponId ?? "",
  });
  const [logo, setLogo] = useState<ImageValue>(NO_LOGO_CHANGE);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function change(patch: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...patch }));
    setError(null);
  }

  function handleSave() {
    if (draft.enabled && (!draft.startsOn || !draft.endsOn)) {
      setError('Para prenderla, completá "Desde" y "Hasta".');
      return;
    }
    if (draft.startsOn && draft.endsOn && draft.endsOn < draft.startsOn) {
      setError('"Hasta" no puede ser antes que "Desde".');
      return;
    }
    if (draft.enabled) {
      const clash = overlappingTheme(setting.key, { startsOn: draft.startsOn, endsOn: draft.endsOn }, all);
      if (clash) {
        const name = themeInfo(clash.key).name;
        setError(`Las fechas se pisan con «${name}» (${rangeText(clash)}). Cambiá las fechas o apagá «${name}».`);
        return;
      }
    }
    startTransition(async () => {
      try {
        const formData = new FormData();
        formData.set("key", setting.key);
        formData.set("enabled", String(draft.enabled));
        formData.set("startsOn", draft.startsOn);
        formData.set("endsOn", draft.endsOn);
        formData.set("message", draft.message);
        formData.set("couponId", draft.couponId);
        if (logo.file) formData.set("logo", logo.file);
        if (logo.removed) formData.set("removeLogo", "true");
        const result = await saveSeasonalTheme(formData);
        if (result.ok) {
          toast.success(`«${info.name}» guardada.`);
          onSaved();
        } else {
          setError(result.error);
        }
      } catch {
        setError("No se pudo guardar. Revisá la conexión e intentá de nuevo.");
      }
    });
  }

  const messageHelp =
    setting.key === "ano-nuevo"
      ? "Vacío = la cuenta regresiva «Se acerca el año nuevo · faltan N días»."
      : `Vacío = «${info.defaultMessage}».`;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">Qué se ve: </span>
        {info.looks}
      </p>

      <label className="flex w-fit items-center gap-2 text-sm font-medium">
        <Switch checked={draft.enabled} onCheckedChange={(v) => change({ enabled: v })} disabled={pending} />
        {draft.enabled ? "Prendida" : "Apagada"}
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-desde`} label="Desde">
          <Input
            id={`${id}-desde`}
            type="date"
            value={draft.startsOn}
            onChange={(e) => change({ startsOn: e.target.value })}
            disabled={pending}
          />
        </Field>
        <Field id={`${id}-hasta`} label="Hasta" help="Se ve hasta las 23:59 de ese día.">
          <Input
            id={`${id}-hasta`}
            type="date"
            value={draft.endsOn}
            onChange={(e) => change({ endsOn: e.target.value })}
            disabled={pending}
          />
        </Field>
      </div>

      {suggestion && (suggestion.startsOn !== draft.startsOn || suggestion.endsOn !== draft.endsOn) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => change(suggestion)}
          disabled={pending}
        >
          <Wand2 /> Usar las fechas sugeridas: {formatArgentinaDay(suggestion.startsOn)} al{" "}
          {formatArgentinaDay(suggestion.endsOn)}
        </Button>
      )}

      <Field id={`${id}-mensaje`} label="Mensaje de la franja" optional help={messageHelp}>
        <Input
          id={`${id}-mensaje`}
          value={draft.message}
          maxLength={THEME_MESSAGE_MAX}
          placeholder={info.defaultMessage}
          onChange={(e) => change({ message: e.target.value })}
          disabled={pending}
        />
      </Field>

      <ThemeCouponField id={`${id}-cupon`} draft={draft} coupons={coupons} onChange={change} disabled={pending} />

      <Field
        id={`${id}-logo`}
        label="Logo de la fecha"
        optional
        help="Reemplaza al logo de siempre en el encabezado, el menú y el pie mientras la fecha se ve. Vacío = el de siempre."
      >
        <ImageField
          currentUrl={setting.logoPath ? publicImageUrl(setting.logoPath) : null}
          value={logo}
          onChange={(v) => {
            setLogo(v);
            setError(null);
          }}
          disabled={pending}
          maxSize={LOGO_MAX_SIZE}
          hint="PNG o WebP con fondo transparente, apaisado. En la tienda se ve un poco más alto que el de siempre, para que los adornos no achiquen las letras."
          previewClassName="h-14 w-40 bg-white"
          previewFit="contain"
        />
      </Field>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button onClick={handleSave} disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />} Guardar
        </Button>
        <Button variant="outline" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

/**
 * "Cupón del cartel": mientras la fecha se ve, el inicio muestra un cartel con
 * este cupón y "Activar cupón" (src/components/store/seasonal/theme-coupon-offer.tsx).
 * Los cupones los crean los dueños en Cupones; acá solo se elige.
 */
function ThemeCouponField({
  id,
  draft,
  coupons,
  onChange,
  disabled,
}: {
  id: string;
  draft: Draft;
  coupons: ThemeCouponOption[];
  onChange: (patch: Partial<Draft>) => void;
  disabled: boolean;
}) {
  const items = [
    { value: NO_COUPON, label: "Sin cartel" },
    ...coupons.map((c) => ({
      value: c.id,
      label: `${c.code} · ${couponValueLabel(c.kind, c.value)} · ${COUPON_STATUS_LABEL[c.status]}`,
    })),
  ];
  const selected = coupons.find((c) => c.id === draft.couponId) ?? null;

  return (
    <Field
      id={id}
      label="Cupón del cartel"
      optional
      help="Mientras la fecha se ve, el inicio muestra un cartel con este cupón y el botón «Activar cupón». El cliente ve el descuento en el carrito y lo tiene aplicado al pagar."
    >
      <Select
        items={items}
        value={draft.couponId || NO_COUPON}
        onValueChange={(value) => onChange({ couponId: !value || value === NO_COUPON ? "" : String(value) })}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {selected && selected.status !== "active" && (
        <p className="text-sm text-amber-700">
          Hoy este cupón está «{COUPON_STATUS_LABEL[selected.status]}»: el cartel no sale hasta que el cupón esté activo.
        </p>
      )}
      {coupons.length === 0 && (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <TicketPercent className="size-4" aria-hidden />
          Todavía no hay cupones.{" "}
          <Link href="/admin/cupones" className="font-medium underline underline-offset-4">
            Crear uno en Cupones
          </Link>
        </p>
      )}
    </Field>
  );
}

/** Banners de la fecha: la misma lista que los de siempre (orden, activo, editar, eliminar). */
function ThemeBanners({ themeKey, banners }: { themeKey: SeasonalThemeKey; banners: AdminBanner[] }) {
  const full = banners.length >= BANNERS_MAX;
  return (
    <section className="flex flex-col gap-3" aria-label="Banners de esta fecha">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-sm font-medium">Banners de esta fecha</h3>
          <p className="text-sm text-muted-foreground">
            {banners.length === 0
              ? "Sin banners propios: mientras la fecha se ve, quedan los de siempre."
              : `Mientras la fecha se ve, el inicio muestra estos en lugar de los de siempre. Hasta ${BANNERS_MAX}; con 2 o más, pasan solos.`}
          </p>
        </div>
        {full ? (
          <span className="text-sm text-muted-foreground">Ya tiene {BANNERS_MAX}, el máximo.</span>
        ) : (
          <Link
            href={`/admin/apariencia/banner/nuevo?fecha=${themeKey}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Plus /> Nuevo banner para esta fecha
          </Link>
        )}
      </div>
      {banners.length > 0 && <BannerList banners={banners} inTheme />}
    </section>
  );
}

/** "Sin banners" no se muestra (es lo normal); "1 banner" / "3 banners". */
function bannersText(count: number): string | null {
  if (count === 0) return null;
  return count === 1 ? "1 banner" : `${count} banners`;
}

function StatusBadge({ status }: { status: SeasonalThemeStatus }) {
  if (status === "live") return <Badge className="bg-emerald-50 text-emerald-700">{STATUS_LABELS.live}</Badge>;
  if (status === "scheduled") return <Badge className="bg-amber-50 text-amber-700">{STATUS_LABELS.scheduled}</Badge>;
  return (
    <Badge variant="secondary" className="text-muted-foreground">
      {STATUS_LABELS[status]}
    </Badge>
  );
}

/** "1 dic. 2026 al 25 dic. 2026" o "Sin fechas". */
function rangeText(s: SeasonalThemeSetting): string {
  if (!s.startsOn || !s.endsOn) return "Sin fechas";
  return `${formatArgentinaDay(s.startsOn)} al ${formatArgentinaDay(s.endsOn)}`;
}
