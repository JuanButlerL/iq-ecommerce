# Facturación electrónica ARCA: puesta en marcha

Motor propio en la web (WSAA + WSFEv1) que emite una factura por venta en el punto de venta 5
("RECE para aplicativo y web services") de IKIFOODS SRL (CUIT 30-71893830-5).

## Cuándo factura
- Mercado Pago: al aprobarse el pago (webhook o retorno).
- Transferencia: al subir el comprobante, sin esperar la aprobación.
- Cuenta corriente (DEFERRED): al pasar a Preparando/Enviado/Entregado.
- Nunca: pedidos marcados "de prueba", total 0 o creados antes de `ARCA_INVOICING_SINCE`.
- El cron `/api/cron/order-sync` barre lo que haya quedado sin factura y reintenta caídas de ARCA
  (1, 2, 4… min hasta 2 h, máximo 8 intentos). Un rechazo de ARCA queda "Con error" y se reintenta a mano.

## Qué factura sale
- Responsable Inscripto y Monotributo: Factura A (cód. 1) con CUIT; monotributo lleva la leyenda de la Ley 27.618.
- Exento: Factura B con condición 4. Minorista: Factura B (cód. 6), consumidor final, con DNI si lo cargó.
- Precios con IVA 21% incluido; el envío va como línea; descuentos como línea negativa.
- Nota de crédito (A cód. 3 / B cód. 8) por el total desde el admin del pedido.

## Variables de entorno
| Variable | Valor |
| --- | --- |
| `ARCA_INVOICING_ENABLED` | `true` para prender. Apagada no factura nada. |
| `ARCA_ENVIRONMENT` | `homologacion` (prueba) o `produccion` |
| `ARCA_CUIT` | `30718938305` |
| `ARCA_POINT_OF_SALE` | `5` |
| `ARCA_CERTIFICATE` | PEM del certificado (se aceptan `\n`) |
| `ARCA_PRIVATE_KEY` | PEM de la clave privada (queda solo en el servidor) |
| `ARCA_INVOICING_SINCE` | Fecha ISO desde la que se factura, ej. `2026-12-26T06:00:00-03:00`. Sin ella no factura. |

## Pasos (deploy a las 6 AM)
1. Backup de la base (`pg_dump`).
2. Deploy de la rama: la migración `202612222300_arca_invoices` es aditiva (tablas `invoices`,
   `arca_access_tickets`, columna `orders.is_test_order`).
3. Primero en homologación con el certificado de prueba: probar desde el admin un pedido marcado de prueba
   desmarcándolo, ver PDF y NC.
4. Producción: generar clave y CSR en el droplet, crear el certificado en "Administración de Certificados
   Digitales" y asociarlo a "Facturación electrónica" (wsfe) en el Administrador de Relaciones para IKIFOODS.
   Agregar al firewall/proxy `wsaa.afip.gov.ar` y `servicios1.afip.gov.ar` si hiciera falta.
5. Cargar las variables con `ARCA_ENVIRONMENT=produccion` y `ARCA_INVOICING_SINCE` = momento del encendido.
6. Mergear a main después del deploy.

## API para Mercado Libre y AppSheet
`POST /api/facturas/externa` con la clave en `x-invoice-key` o en `key` del cuerpo. La clave es
`remitoToken("invoice-api")` (HMAC con el mismo secreto que los remitos): se genera en el servidor y se guarda en las
propiedades de cada Apps Script como `WEB_INVOICE_KEY`.
- `{"action":"issue","source":"MERCADO_LIBRE"|"APPSHEET","externalRef":"<id de movimiento>","receiver":{"name","taxId","taxCondition","address"},"paymentMethod":"MERCADO_PAGO"|"BANK_TRANSFER"|"ECHEQ"|"DEFERRED","lines":[{"description","quantity","unitPriceArs"}],"totalArs"}`
  (precios con IVA). Pedir dos veces la misma venta devuelve la misma factura.
- `{"action":"credit-note","source",...,"externalRef","reason"}` anula con nota de crédito por el total.
- `{"action":"status","source","externalRef"}` devuelve factura y nota de crédito.
- Las ventas en $0 se rechazan: ARCA no autoriza A ni B sin IVA por web service (siguen a mano en Factura en Línea).

## Rollback
`ARCA_INVOICING_ENABLED=false` y reiniciar: deja de facturar sin tocar nada más. Las facturas ya emitidas
tienen validez fiscal: se anulan solo con nota de crédito.

## Pendiente
- Ingresos Brutos e inicio de actividades en el encabezado del PDF (de la constancia de inscripción).
- Etapa 2: Mercado Libre (script pide la factura y la sube a la venta) y AppSheet (botón Facturar / NC).
