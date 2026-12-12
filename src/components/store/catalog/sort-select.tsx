"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpDown, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { CATALOG_SORTS, type CatalogSort } from "@/lib/catalog-params";

/**
 * Orden del catálogo. Es un <select> del navegador (en el celular abre la
 * ruedita nativa, que es la más cómoda). Al elegir, va al link de ese
 * orden: el servidor ya armó los 4 links (`hrefs`), así este componente no
 * necesita saber nada de los filtros.
 *
 *   variant "inline" (PC):      Ordenar por [Destacados ▾]
 *   variant "button" (celular): botón grande, par del de "Filtrar":
 *                               [⇅ Ordenar / Destacados   ▾]
 *     El <select> va invisible ENCIMA del botón: se ve nuestro diseño,
 *     pero al tocar abre igual la ruedita nativa del celular.
 */
export function SortSelect({
  value,
  hrefs,
  variant = "inline",
}: {
  value: CatalogSort;
  hrefs: Record<CatalogSort, string>;
  variant?: "inline" | "button";
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const id = variant === "button" ? "orden-celular" : "orden";
  const current = CATALOG_SORTS.find((s) => s.value === value)?.label ?? "";

  const select = (className: string) => (
    <select
      id={id}
      // No controlado: muestra lo elegido al instante, y la key lo
      // reinicia cuando cambia el orden de la URL (por ejemplo, con "atrás").
      key={value}
      defaultValue={value}
      onChange={(e) => {
        const next = e.target.value as CatalogSort;
        startTransition(() => router.push(hrefs[next], { scroll: false }));
      }}
      className={className}
    >
      {CATALOG_SORTS.map((s) => (
        <option key={s.value} value={s.value}>
          {s.label}
        </option>
      ))}
    </select>
  );

  if (variant === "button") {
    return (
      <div
        className={cn(
          "relative flex h-12 items-center gap-2.5 rounded-xl border border-input bg-background px-3.5 transition-colors has-[select:active]:bg-muted has-[select:focus-visible]:border-brand has-[select:focus-visible]:ring-3 has-[select:focus-visible]:ring-brand/15",
          pending && "opacity-60",
        )}
      >
        <ArrowUpDown aria-hidden className="size-4 shrink-0" />
        <span aria-hidden className="flex min-w-0 flex-1 flex-col text-left leading-tight">
          <span className="text-sm font-semibold">Ordenar</span>
          <span className="truncate text-xs text-muted-foreground">{current}</span>
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <label htmlFor={id} className="sr-only">
          Ordenar por
        </label>
        {/* text-base: con menos de 16 px el iPhone hace zoom al tocar (aunque no se vea) */}
        {select("absolute inset-0 size-full cursor-pointer appearance-none rounded-xl text-base opacity-0")}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm whitespace-nowrap text-muted-foreground">
        Ordenar por
      </label>
      <div className="relative">
        {select(
          cn(
            "h-9 cursor-pointer appearance-none rounded-full border border-input bg-background pr-8 pl-3.5 text-sm font-medium outline-none transition-colors hover:bg-muted/60 focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-brand/15",
            pending && "opacity-60",
          ),
        )}
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
      </div>
    </div>
  );
}
