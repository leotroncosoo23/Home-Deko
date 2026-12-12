"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/**
 * Celular y tablet: botón "Filtrar" que abre los filtros en un panel desde
 * abajo. El contenido (children) lo arma el servidor: es el mismo
 * <CatalogFilters> de la columna de PC.
 *
 * El panel se cierra solo al elegir una categoría o aplicar el precio
 * (así se ven los resultados enseguida).
 */
export function MobileFilters({ activeCount, children }: { activeCount: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {/* Par del botón "Ordenar" (SortSelect variant="button"): mismo alto y
          dos renglones, el de abajo dice lo que hay elegido. */}
      <SheetTrigger className="flex h-12 w-full items-center gap-2.5 rounded-xl border border-input bg-background px-3.5 text-left transition-colors hover:bg-muted active:bg-muted focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-brand/15 focus-visible:outline-none">
        <SlidersHorizontal aria-hidden className="size-4 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="text-sm font-semibold">Filtrar</span>
          <span className={activeCount > 0 ? "truncate text-xs font-medium text-brand" : "truncate text-xs text-muted-foreground"}>
            {activeCount === 0 ? "Categoría y precio" : activeCount === 1 ? "1 filtro activo" : `${activeCount} filtros activos`}
          </span>
        </span>
      </SheetTrigger>

      <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-3xl p-0">
        <div className="flex flex-col gap-1 px-5 pt-5 pb-4">
          <SheetTitle className="font-display text-xl font-semibold">Filtrar</SheetTitle>
          <SheetDescription className="sr-only">Elegí una categoría o un rango de precio.</SheetDescription>
        </div>
        <div
          className="px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          onClickCapture={(e) => {
            if ((e.target as HTMLElement).closest("a")) setOpen(false);
          }}
          onSubmitCapture={() => setOpen(false)}
        >
          {children}
        </div>
      </SheetContent>
    </Sheet>
  );
}
