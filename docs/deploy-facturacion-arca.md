# Facturación electrónica ARCA: puesta en marcha

Motor propio en la web (WSAA + WSFEv1) que emite una factura por venta en el punto de venta 5
("RECE para aplicativo y web services") de IKIFOODS SRL (CUIT 30-71893830-5).

## Cuándo factura
- Mercado Pago: al aprobarse el pago (webhook o retorno).
- Transferencia: al subir el comprobante, sin esperar la aprobación.
- Cuenta corriente (DEFERRED): al pasar a Preparando/Enviado/Entregado.
- Nunca: pedidos marcados "de prueba", total 0 o creados antes de prender la facturación.
- El cron `/api/cron/order-sync` barre lo que haya quedado sin factura y reintenta caídas de ARCA
  (1, 2, 4… min hasta 2 h, máximo 8 intentos). Un rechazo de ARCA queda "Con error" y se reintenta a mano.

## Qué factura sale
- Responsable Inscripto y Monotributo: Factura A (cód. 1) con CUIT; monotributo lleva la leyenda de la Ley 27.618.
- Exento: Factura B con condición 4. Minorista: Factura B (cód. 6), consumidor final, con DNI si lo cargó.
- Precios con IVA 21% incluido; el envío va como línea; descuentos como línea negativa.
- Nota de crédito (A cód. 3 / B cód. 8) por el total desde el admin del pedido.

## Prender y apagar: Admin > Facturación
Todo se maneja desde `/admin/facturacion` (sección Pedidos):
1. **Generar pedido**: crea la clave privada en el servidor (queda en `invoicing_settings`, nunca se muestra) y el
   `iqkidsweb.csr` para subir en ARCA, "Administración de Certificados Digitales" (alias iqkidsweb).
2. **Certificado de ARCA**: subir el `.crt` que devuelve ARCA. Se verifica que corresponda a la clave.
3. **Permiso**: en el Administrador de Relaciones, IKIFOODS SRL → Facturación Electrónica (wsfe) → computador fiscal iqkidsweb.
4. **Probar conexión**: login en WSAA y consulta del último número del PV 5. No emite nada.
5. **Prender facturación**: guarda el momento del encendido; se factura lo vendido desde ahí en la web, el script de
   Mercado Libre (le pregunta a la web en cada corrida) y los botones de la AppSheet. **Apagar** lo frena todo.

## Variables de entorno
| Variable | Valor |
| --- | --- |
| `ARCA_ENVIRONMENT` | `homologacion` (por defecto) o `produccion` |
| `ARCA_CUIT` | `30718938305` |
| `ARCA_POINT_OF_SALE` | `5` |
| `ARCA_CERTIFICATE` / `ARCA_PRIVATE_KEY` | Opcionales: si están, mandan sobre el certificado del admin. |
| `ARCA_INVOICING_ENABLED` | Opcional: `false` traba la facturación aunque esté prendida en el admin (emergencia). |

## Deploy
1. Backup de la base (`pg_dump`).
2. Deploy de la rama: la migración `202612222300_arca_invoices` es aditiva (tablas `invoices`,
   `arca_access_tickets`, `invoicing_settings`, columna `orders.is_test_order`). Queda apagada.
3. `.env.production`: `ARCA_ENVIRONMENT=produccion`. El servidor tiene que poder salir a `wsaa.afip.gov.ar`
   y `servicios1.afip.gov.ar`.
4. Seguir los pasos de Admin > Facturación. Mergear a main después del deploy.

## API para Mercado Libre y AppSheet
`GET /api/facturas/externa` (clave en `x-invoice-key`) devuelve `{enabled, since, environment}`.
`POST /api/facturas/externa` con la clave en `x-invoice-key` o en `key` del cuerpo. La clave es
`remitoToken("invoice-api")` (HMAC con el mismo secreto que los remitos): se genera en el servidor y se guarda en las
propiedades de cada Apps Script como `WEB_INVOICE_KEY`.
- `{"action":"issue","source":"MERCADO_LIBRE"|"APPSHEET","externalRef":"<id de movimiento>","receiver":{"name","taxId","taxCondition","address"},"paymentMethod":"MERCADO_PAGO"|"BANK_TRANSFER"|"ECHEQ"|"DEFERRED","lines":[{"description","quantity","unitPriceArs"}],"totalArs"}`
  (precios con IVA). Pedir dos veces la misma venta devuelve la misma factura.
- `{"action":"credit-note","source",...,"externalRef","reason"}` anula con nota de crédito por el total.
- `{"action":"status","source","externalRef"}` devuelve factura y nota de crédito.
- Las ventas en $0 se rechazan: ARCA no autoriza A ni B sin IVA por web service (siguen a mano en Factura en Línea).

## Rollback
Botón **Apagar** en Admin > Facturación (o `ARCA_INVOICING_ENABLED=false` y reiniciar): deja de facturar sin tocar nada más. Las facturas ya emitidas
tienen validez fiscal: se anulan solo con nota de crédito.

## Pendiente
- Tierra del Fuego: Factura E por WSFEX (hoy a mano).
- Ventas bonificadas en $0: ARCA no las acepta por web service.
