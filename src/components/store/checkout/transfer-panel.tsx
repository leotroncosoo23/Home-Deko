"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock, FileCheck2, Loader2, Upload } from "lucide-react";
import { createReceiptUpload, releaseExpiredTransfers, sendTransferReceipt } from "@/app/(tienda)/pedido/[id]/actions";
import { formatPrice } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import {
  clockText,
  RECEIPT_FILE_ERROR,
  RECEIPT_MAX_BYTES,
  RECEIPT_SIZE_ERROR,
  RECEIPT_TYPES,
  RECEIPTS_BUCKET,
  receiptSchema,
  type ReceiptField,
} from "@/lib/transfer";
import { cn } from "@/lib/utils";

const GENERIC = "No pudimos subir el comprobante. Revisá tu conexión y probá de nuevo.";

type Account = { holder: string; taxId: string; bank: string; alias: string; cbu: string };
type Errors = Partial<Record<ReceiptField | "file", string>>;

/**
 * Pedido por transferencia sin confirmar: a dónde transferir, cuánto tiempo
 * queda y el comprobante (archivo, quién pagó, fecha y hora).
 *
 * El archivo va directo al depósito privado con un permiso de un solo uso
 * (createReceiptUpload) y después se mandan los datos (sendTransferReceipt).
 */
export function TransferPanel({
  orderId,
  token,
  total,
  account,
  late,
  expiresAt,
  nowLocal,
}: {
  orderId: string;
  token: string;
  total: number;
  account: Account;
  /** Ya venció la reserva: se ofrece solo mandar el comprobante. */
  late: boolean;
  expiresAt: string | null;
  /** "2026-12-21T18:30" en hora de Argentina: tope del campo de fecha. */
  nowLocal: string;
}) {
  return (
    <div className="flex flex-col gap-6">
      {!late && (
        <section className="flex flex-col gap-4 rounded-2xl border p-5" aria-labelledby="transfer-account">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="transfer-account" className="font-display text-xl font-semibold">
              1. Transferí a esta cuenta
            </h2>
            {expiresAt && <Countdown orderId={orderId} token={token} expiresAt={expiresAt} />}
          </div>
          <dl className="flex flex-col divide-y">
            <CopyRow label="Monto exacto" value={formatPrice(total)} copy={total.toFixed(2).replace(".", ",")} strong />
            {account.alias && <CopyRow label="Alias" value={account.alias} />}
            {account.cbu && <CopyRow label="CBU / CVU" value={account.cbu} />}
            <CopyRow label="Titular" value={account.holder} noCopy />
            {account.taxId && <CopyRow label="CUIT / CUIL" value={account.taxId} noCopy />}
            {account.bank && <CopyRow label="Banco" value={account.bank} noCopy />}
          </dl>
          <p className="text-sm text-muted-foreground">
            Antes de confirmar en tu banco, revisá que el titular sea <strong className="text-foreground">{account.holder}</strong>.
          </p>
        </section>
      )}
      <ReceiptForm orderId={orderId} token={token} nowLocal={nowLocal} late={late} />
    </div>
  );
}

/** Reloj de la reserva. Al llegar a cero libera el stock y refresca la página. */
function Countdown({ orderId, token, expiresAt }: { orderId: string; token: string; expiresAt: string }) {
  const router = useRouter();
  const [left, setLeft] = useState<number | null>(null);
  const done = useRef(false);

  useEffect(() => {
    const tick = () => {
      const ms = Date.parse(expiresAt) - Date.now();
      setLeft(ms);
      if (ms <= 0 && !done.current) {
        done.current = true;
        void releaseExpiredTransfers(orderId, token)
          .catch(() => null)
          .then(() => router.refresh());
      }
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [expiresAt, orderId, token, router]);

  return (
    <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-800">
      <Clock aria-hidden className="size-4" />
      Te quedan <span className="tabular-nums">{left === null ? "--:--" : clockText(left)}</span>
    </p>
  );
}

function CopyRow({
  label,
  value,
  copy,
  strong,
  noCopy,
}: {
  label: string;
  value: string;
  /** Lo que se copia, si no es lo mismo que se ve. */
  copy?: string;
  strong?: boolean;
  noCopy?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-col">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className={cn("font-semibold break-all", strong && "text-2xl text-brand tabular-nums")}>{value}</dd>
      </div>
      {!noCopy && (
        <button
          type="button"
          aria-label={`Copiar ${label}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(copy ?? value);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            } catch {
              // Sin permiso para copiar: el dato se ve y se puede seleccionar.
            }
          }}
          className="inline-flex h-9 shrink-0 items-center rounded-full border px-4 text-sm font-semibold transition-colors hover:bg-muted"
        >
          {copied ? "¡Copiado!" : "Copiar"}
        </button>
      )}
    </div>
  );
}

function ReceiptForm({ orderId, token, nowLocal, late }: { orderId: string; token: string; nowLocal: string; late: boolean }) {
  const id = useId();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [payerName, setPayerName] = useState("");
  const [paidAt, setPaidAt] = useState("");
  const [operation, setOperation] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const clear = (field: keyof Errors) => setErrors((e) => ({ ...e, [field]: undefined }));

  function pickFile(next: File | null) {
    setFile(next);
    clear("file");
    if (next && !Object.hasOwn(RECEIPT_TYPES, next.type)) setErrors((e) => ({ ...e, file: RECEIPT_FILE_ERROR }));
    else if (next && next.size > RECEIPT_MAX_BYTES) setErrors((e) => ({ ...e, file: RECEIPT_SIZE_ERROR }));
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const data = { payerName, paidAt, operation };
    const found: Errors = {};
    if (!file) found.file = "Elegí la foto o el PDF del comprobante.";
    else if (!Object.hasOwn(RECEIPT_TYPES, file.type)) found.file = RECEIPT_FILE_ERROR;
    else if (file.size > RECEIPT_MAX_BYTES) found.file = RECEIPT_SIZE_ERROR;
    const parsed = receiptSchema.safeParse(data);
    if (!parsed.success) for (const i of parsed.error.issues) found[i.path[0] as ReceiptField] ??= i.message;
    setErrors(found);
    if (!file || Object.keys(found).length > 0) {
      setFormError("Revisá los datos marcados.");
      const first = (["file", "payerName", "paidAt", "operation"] as const).find((f) => found[f]);
      if (first) document.getElementById(`${id}-${first}`)?.focus();
      return;
    }
    setFormError(null);

    startTransition(async () => {
      try {
        const permit = await createReceiptUpload(orderId, token, { type: file.type, size: file.size });
        if (!permit.ok) return setFormError(permit.error);
        const { error } = await createClient()
          .storage.from(RECEIPTS_BUCKET)
          .uploadToSignedUrl(permit.path, permit.uploadToken, file, { contentType: file.type });
        if (error) return setFormError(GENERIC);
        const result = await sendTransferReceipt(orderId, token, { ...data, path: permit.path });
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          return setFormError(result.error);
        }
        router.refresh();
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch {
        setFormError(GENERIC);
      }
    });
  }

  const input =
    "h-11 w-full rounded-xl border bg-background px-3.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 aria-invalid:border-brand";

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-2xl border p-5" aria-labelledby={`${id}-title`}>
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="font-display text-xl font-semibold">
          {late ? "¿Ya transferiste?" : "2. Subí el comprobante"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {late ? "Mandanos el comprobante: con" : "Es obligatorio: con"} estos datos encontramos tu pago en la cuenta.
        </p>
      </div>

      <Row id={`${id}-file`} label="Comprobante (foto o PDF)" error={errors.file}>
        <label
          htmlFor={`${id}-file`}
          className={cn(
            "flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed p-4 text-sm transition-colors hover:bg-muted/50 has-focus-visible:ring-3 has-focus-visible:ring-ring/20",
            errors.file && "border-brand",
          )}
        >
          {file ? <FileCheck2 aria-hidden className="size-5 shrink-0 text-emerald-600" /> : <Upload aria-hidden className="size-5 shrink-0 text-brand" />}
          <span className="min-w-0 truncate font-medium">{file ? file.name : "Elegir el archivo"}</span>
          <input
            id={`${id}-file`}
            type="file"
            accept={Object.keys(RECEIPT_TYPES).join(",")}
            onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            aria-invalid={Boolean(errors.file)}
            aria-describedby={errors.file ? `${id}-file-error` : undefined}
            className="sr-only"
          />
        </label>
      </Row>
      <Row id={`${id}-payerName`} label="¿A nombre de quién está la cuenta desde la que transferiste?" error={errors.payerName}>
        <input
          id={`${id}-payerName`}
          value={payerName}
          onChange={(e) => {
            setPayerName(e.target.value);
            clear("payerName");
          }}
          maxLength={120}
          autoComplete="name"
          placeholder="Nombre y apellido del titular"
          aria-invalid={Boolean(errors.payerName)}
          aria-describedby={errors.payerName ? `${id}-payerName-error` : undefined}
          className={input}
        />
      </Row>
      <div className="grid gap-4 sm:grid-cols-2">
        <Row id={`${id}-paidAt`} label="Fecha y hora de la transferencia" error={errors.paidAt}>
          <input
            id={`${id}-paidAt`}
            type="datetime-local"
            value={paidAt}
            max={nowLocal}
            onChange={(e) => {
              setPaidAt(e.target.value);
              clear("paidAt");
            }}
            aria-invalid={Boolean(errors.paidAt)}
            aria-describedby={errors.paidAt ? `${id}-paidAt-error` : undefined}
            className={input}
          />
        </Row>
        <Row id={`${id}-operation`} label="N.º de operación (opcional)" error={errors.operation}>
          <input
            id={`${id}-operation`}
            value={operation}
            onChange={(e) => {
              setOperation(e.target.value);
              clear("operation");
            }}
            maxLength={60}
            autoComplete="off"
            aria-invalid={Boolean(errors.operation)}
            aria-describedby={errors.operation ? `${id}-operation-error` : undefined}
            className={input}
          />
        </Row>
      </div>

      {formError && (
        <p role="alert" className="rounded-xl bg-brand-soft px-4 py-3 text-sm font-medium text-brand">
          {formError}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand px-6 font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:ring-3 focus-visible:ring-brand/30 focus-visible:outline-none disabled:opacity-60"
      >
        {pending && <Loader2 aria-hidden className="size-5 animate-spin" />}
        {pending ? "Enviando…" : "Enviar comprobante"}
      </button>
    </form>
  );
}

function Row({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm text-brand">
          {error}
        </p>
      )}
    </div>
  );
}
