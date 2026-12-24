"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";

type Props = {
  environmentLabel: string;
  isProduction: boolean;
  pointOfSale: number;
  cuit: string;
  enabled: boolean;
  switchedOn: boolean;
  forcedOff: boolean;
  since: string | null;
  certificateSource: "env" | "admin" | null;
  certificate: { alias: string | null; validTo: string } | null;
  csrPem: string | null;
  hasPendingRequest: boolean;
  lastTest: { at: string; ok: boolean; message: string } | null;
};

function Step({ number, title, done, children }: { number: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-3 rounded-[1.5rem] bg-background p-5">
      <div className="flex items-center gap-3">
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${done ? "bg-emerald-500 text-white" : "bg-brand-ink/10 text-brand-ink"}`}
        >
          {done ? "✓" : number}
        </span>
        <p className="font-bold text-brand-ink">{title}</p>
      </div>
      <div className="space-y-3 pl-11 text-sm text-brand-ink/70">{children}</div>
    </div>
  );
}

// Encendido de la facturación electrónica en cuatro pasos: certificado, prueba y el interruptor.
export function InvoicingControl(props: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [certificate, setCertificate] = useState("");
  const [cuit, setCuit] = useState("");

  const run = (body: Record<string, unknown>, done?: (data: Record<string, unknown>) => string) =>
    startTransition(async () => {
      setMessage(null);
      const response = await fetch("/api/admin/invoicing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) setMessage(payload.error ?? "No se pudo completar la acción.");
      else if (done) setMessage(done(payload.data ?? {}));
      router.refresh();
    });

  const downloadCsr = () => {
    if (!props.csrPem) return;
    const url = URL.createObjectURL(new Blob([props.csrPem], { type: "application/pkcs10" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "iqkidsweb.csr";
    link.click();
    URL.revokeObjectURL(url);
  };

  const readCertificateFile = async (file: File | undefined) => {
    if (file) setCertificate(await file.text());
  };

  const hasCertificate = props.certificateSource !== null;
  const testOk = Boolean(props.lastTest?.ok);

  return (
    <div className="space-y-6">
      <div
        className={`flex flex-col gap-4 rounded-[2rem] p-6 md:flex-row md:items-center md:justify-between ${props.enabled ? "bg-emerald-50" : "bg-white"}`}
      >
        <div className="space-y-1">
          <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-brand-ink/50">Facturación automática</p>
          <p className="font-display text-3xl text-brand-ink">{props.enabled ? "Prendida" : "Apagada"}</p>
          <p className="text-sm text-brand-ink/70">
            {props.enabled && props.since
              ? `Factura todo lo vendido desde el ${props.since}: web, Mercado Libre y los botones de la AppSheet.`
              : "Mientras esté apagada no se emite ninguna factura: Nico sigue facturando a mano."}
          </p>
          <p className="text-xs text-brand-ink/50">
            {props.environmentLabel} · CUIT {props.cuit} · Punto de venta {props.pointOfSale}
          </p>
          {props.forcedOff ? <p className="text-xs font-bold text-red-600">El servidor la tiene trabada (ARCA_INVOICING_ENABLED=false).</p> : null}
        </div>
        {props.switchedOn ? (
          <Button
            variant="secondary"
            disabled={isPending}
            onClick={() => {
              if (window.confirm("¿Apagar la facturación automática? Lo que se venda mientras esté apagada hay que facturarlo a mano.")) {
                run({ action: "switch", on: false }, () => "Facturación apagada.");
              }
            }}
          >
            Apagar
          </Button>
        ) : (
          <Button
            disabled={isPending || !hasCertificate || !testOk}
            className="h-14 px-8 text-lg"
            onClick={() => {
              const text = props.isProduction
                ? "¿Prender la facturación automática en ARCA producción? Desde ahora cada venta pagada sale con factura real. Avisale a Nico que deje de facturar a mano."
                : "¿Prender la facturación en homologación (prueba, sin validez fiscal)?";
              if (window.confirm(text)) run({ action: "switch", on: true }, () => "¡Facturación prendida!");
            }}
          >
            Prender facturación
          </Button>
        )}
      </div>

      {message ? <p className="rounded-2xl bg-white p-4 text-sm font-bold text-brand-ink">{message}</p> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Step number={1} title="Pedido de certificado" done={hasCertificate || props.hasPendingRequest}>
          {props.certificateSource === "env" ? (
            <p>El certificado está cargado en las variables del servidor.</p>
          ) : (
            <>
              <p>
                Crea la clave del computador fiscal acá en el servidor (no sale nunca de acá) y el archivo .csr para subir en ARCA, en
                &quot;Administración de Certificados Digitales&quot;, con el alias iqkidsweb.
              </p>
              <div className="flex flex-wrap gap-2">
                {props.csrPem ? (
                  <Button variant="secondary" onClick={downloadCsr}>
                    Descargar iqkidsweb.csr
                  </Button>
                ) : null}
                <Button
                  variant={props.csrPem ? "ghost" : "primary"}
                  disabled={isPending}
                  onClick={() => {
                    if (!hasCertificate || window.confirm("Esto reemplaza el certificado actual y apaga la facturación. ¿Seguir?")) {
                      run({ action: "create-request" }, () => "Pedido generado. Descargalo y subilo en ARCA.");
                    }
                  }}
                >
                  {props.csrPem ? "Generar otro" : "Generar pedido"}
                </Button>
              </div>
            </>
          )}
        </Step>

        <Step number={2} title="Certificado de ARCA" done={hasCertificate}>
          {props.certificate ? (
            <p>
              Certificado {props.certificate.alias ?? ""} cargado, vence el {props.certificate.validTo}.
            </p>
          ) : null}
          {props.certificateSource !== "env" && props.hasPendingRequest ? (
            <>
              <p>Subí el .crt que te da ARCA (o pegá su contenido).</p>
              <input type="file" accept=".crt,.pem,.cer" onChange={(event) => readCertificateFile(event.target.files?.[0])} className="text-sm" />
              <textarea
                value={certificate}
                onChange={(event) => setCertificate(event.target.value)}
                placeholder="-----BEGIN CERTIFICATE-----"
                rows={4}
                className="w-full rounded-xl border border-brand-ink/15 bg-white px-3 py-2 font-mono text-xs"
              />
              <Button
                disabled={isPending || certificate.trim().length < 100}
                onClick={() => run({ action: "save-certificate", certificate }, () => "Certificado guardado. Ahora probá la conexión.")}
              >
                Guardar certificado
              </Button>
            </>
          ) : null}
          {!props.certificate && !props.hasPendingRequest ? <p>Primero generá el pedido.</p> : null}
        </Step>

        <Step number={3} title="Permiso en ARCA" done={testOk}>
          <p>
            En ARCA, &quot;Administrador de Relaciones&quot;: IKIFOODS SRL → Nueva relación → Facturación Electrónica (wsfe) → computador
            fiscal iqkidsweb. Sin este permiso la prueba da &quot;no autorizado&quot;.
          </p>
        </Step>

        <Step number={4} title="Probar conexión" done={testOk}>
          <p>Se loguea en ARCA y consulta el último número del punto de venta. No emite nada.</p>
          <Button variant="secondary" disabled={isPending || !hasCertificate} onClick={() => run({ action: "test" }, (data) => String(data.message ?? ""))}>
            {isPending ? "Probando..." : "Probar conexión con ARCA"}
          </Button>
          {props.lastTest ? (
            <p className={props.lastTest.ok ? "text-emerald-700" : "text-red-600"}>
              {props.lastTest.at}: {props.lastTest.message}
            </p>
          ) : null}
        </Step>
      </div>

      <div className="space-y-3 rounded-[1.5rem] bg-background p-5 text-sm text-brand-ink/70">
        <p className="font-bold text-brand-ink">Consultar un CUIT en ARCA</p>
        <p>Muestra qué factura le sale a un cliente (A o B) según el padrón de ARCA, con su razón social y domicilio fiscal.</p>
        <div className="flex flex-wrap gap-2">
          <input
            value={cuit}
            onChange={(event) => setCuit(event.target.value)}
            placeholder="30-71543538-8"
            className="h-10 w-48 rounded-full border border-brand-ink/15 bg-white px-4 text-sm"
          />
          <Button
            variant="secondary"
            disabled={isPending || !hasCertificate || cuit.replace(/\D/g, "").length !== 11}
            onClick={() =>
              run({ action: "padron", cuit }, (data) =>
                data.found
                  ? `Factura ${String(data.letter)} · ${String(data.name)} · ${String(data.condition).replace(/_/g, " ").toLowerCase()} · ${String(data.address ?? "")}`
                  : "Ese CUIT no existe en ARCA.",
              )
            }
          >
            Consultar
          </Button>
        </div>
      </div>
    </div>
  );
}
