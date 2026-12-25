# Contexto Operativo Para Codex

## Objetivo de este documento

Este archivo existe para arrancar conversaciones nuevas con contexto acumulado del proyecto sin depender del historial del chat.

Uso sugerido al iniciar una conversacion nueva con Codex:

`Lee completo docs/codex-contexto-operativo.md antes de proponer o tocar nada. A partir de ahora, cada ajuste nuevo que hagamos agregalo al historial de ese documento.`

## Regla de mantenimiento

Cada vez que se haga un cambio relevante en la web, este documento debe actualizarse con:

- fecha del ajuste
- que se cambio
- por que se cambio
- archivos tocados
- si requirio o no deploy en DigitalOcean
- si implico o no riesgo de DB
- comandos seguros usados para publicarlo

No reemplaza a la documentacion tecnica detallada. La complementa.

## Documentos de referencia obligatorios

- `README.md`
- `docs/documentacion-web.md`
- `docs/deploy-produccion-digitalocean.md`
- `prisma/schema.prisma`

## Resumen ejecutivo del sistema

Proyecto: `IQ Kids Store`

Es un ecommerce propio montado con:

- Next.js 15 App Router
- React 19
- TypeScript
- Tailwind CSS
- Prisma
- PostgreSQL
- Supabase Auth
- Supabase Storage
- Mercado Pago

Superficies principales:

- storefront publico
- checkout
- panel admin
- backend operativo via API routes + Prisma + servicios

Principio operativo mas importante:

- el pedido siempre se guarda primero en base de datos
- la sincronizacion externa ocurre despues
- si una integracion externa falla, el pedido no se pierde

## Lo que ya tiene la web

### Front publico

- Home custom rediseÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±ada
- Catalogo de productos
- Detalle de producto
- Carrito persistido en `localStorage` con Zustand
- Checkout con transferencia y Mercado Pago
- Pantalla de transferencia con carga de comprobante
- Confirmacion de compra
- Contacto

### Admin

- Login admin con Supabase Auth
- opcion de auth local y bypass dev para entorno local
- Dashboard
- Gestion de productos
- Configuracion de tienda
- Gestion de cupones
- Gestion de envios
- Pedidos
- Sync externo
- Emails y auditoria de automatizaciones
- Usuarios admin

### Integraciones y operacion

- Supabase Auth
- Supabase Storage
- Mercado Pago Checkout Pro
- webhook idempotente de Mercado Pago
- Google Analytics
- Google Tag Manager
- Meta Pixel
- Meta Conversions API
- Microsoft Clarity
- Sync externo por `apps_script`, `mock` y estructura para `google_sheets`
- Recuperacion de carrito
- Automatizaciones de email

## Reglas de negocio que no se deben romper

- el checkout crea el pedido en DB antes de cualquier sync externo
- el webhook de Mercado Pago es la fuente final de verdad del pago
- transferencia y Mercado Pago conviven
- el panel admin depende de `store_settings`
- no hay que romper el upload de comprobantes
- no hay que romper el detalle de pedido admin
- no hay que romper la sincronizacion externa
- no hay que romper tracking de compra en Meta/GA

## Puntos sensibles del sistema

Si se toca algo en estas areas, revisar con mas cuidado:

- `src/features/orders/services/order-service.ts`
- `src/features/orders/services/mercado-pago-service.ts`
- `src/features/orders/services/sync-service.ts`
- `src/app/api/orders/route.ts`
- `src/app/api/payments/mercadopago/webhook/route.ts`
- `src/features/checkout/components/checkout-page.tsx`
- `src/features/admin/components/settings-form.tsx`
- `src/app/layout.tsx`
- `prisma/schema.prisma`

## Limitaciones conocidas al 18 de agosto de 2026

- `requireTaxId` existe en settings, pero hoy el backend sigue exigiendo DNI/documento siempre
- el provider `google_sheets` esta preparado pero no terminado de punta a punta
- la UI de envios no aprovecha completamente el soporte multi-regla del modelo
- hay textos heredados con problemas de encoding en algunos archivos

## Infra y despliegue actual

### Produccion

- entorno productivo montado en un DigitalOcean Droplet
- stack servido con Docker Compose
- servicios observados en produccion:
  - `app`
  - `caddy`
  - `postgres`

### Ruta de trabajo en el droplet

`/opt/iqkids/web`

### Importante sobre el checkout Git en produccion

En el droplet existen archivos locales de infraestructura no versionados en Git, por ejemplo:

- `.dockerignore`
- `.env.production`
- `Caddyfile`
- `Dockerfile`
- `docker-compose.yml`

Eso significa:

- no hay que borrarlos
- no hay que asumir que el repo productivo esta totalmente limpio
- antes de hacer `git pull` hay que inspeccionar que trae el remoto

## Politica de deploy seguro en DigitalOcean

### Caso A: cambio solo de frontend o metadata, sin schema ni DB

Ejemplos:

- meta tags
- copy
- estilos
- componentes visuales
- cambios en layout sin impacto en schema

Secuencia segura:

```bash
cd /opt/iqkids/web
git fetch origin
git log --oneline --decorate --max-count=8 HEAD origin/<rama>
git diff --stat HEAD..origin/<rama>
git pull origin <rama>
docker compose build app
docker compose up -d app
docker compose ps
docker compose logs --tail=150 app
```

Verificacion:

```bash
curl -I https://iqkids.com.ar
curl -fsS https://iqkids.com.ar/
```

### Caso B: cambio con migraciones o riesgo sobre DB

En este caso seguir el runbook completo de `docs/deploy-produccion-digitalocean.md`.

Reglas obligatorias:

- backup antes de migrar
- ejecutar `prisma migrate deploy` solo cuando realmente hay migraciones nuevas
- nunca correr `prisma db seed` ni `npm run db:seed` en produccion
- build de la nueva revision antes de migrar
- comparar conteos pre y post deploy

## Comandos que no hay que correr en produccion a ciegas

- `npm run db:seed`
- `prisma db seed`
- borrados manuales de tablas o columnas
- `git reset --hard` sin entender el estado real del repo
- `git clean -fd` porque puede borrar archivos locales de infraestructura
- `docker compose down -v` porque puede tener impacto destructivo en volumenes

## Flujo recomendado antes de cualquier deploy

```bash
cd /opt/iqkids/web
git status --short
docker compose ps
git branch --show-current
git rev-parse HEAD
```

Si `git status --short` muestra archivos locales no versionados:

- no borrarlos
- primero verificar si son parte de la infraestructura local del droplet

Si se va a hacer `git pull`:

- primero revisar `git diff --stat HEAD..origin/<rama>`
- confirmar que el remoto no traiga cambios inesperados

## Historial de ajustes relevantes

### 2026-12-25 - Deploy en producción: la factura del pedido web llega a la planilla y a la AppSheet (`3936d7a`, ya en main)

- Deployado el 25/12 ~20:55 ART (Caso A, sin migraciones). Rollback: imagen `web-app:rollback-5336f88`, commit en `/opt/iqkids/backups/pre-factura-web-appsheet-20261225.commit`.
- La sincronización del pedido manda `factura_numero`, `factura_url`, `nota_credito_numero` y `nota_credito_url` (factura/NC autorizadas del pedido). Al autorizarse una factura o NC de un pedido web, el pedido se vuelve a sincronizar solo.
- Apps Script de la planilla de pedidos (`ecommerce_propio_db`): `ORDER_COLUMNS` con las 4 columnas (implementación de la web app en versión 15; rollback = 14) y `copiarFacturasWebApp_()` en EnvioInmediato.gs: copia el PDF a `movements_docs` (DocType "Factura", número en Notes, sin duplicar), igual que las de ML y el botón Facturar de la app. `CARGA_facturasWebEmitidas()` cargó las 4 facturas web emitidas antes del cambio.
- Probado: reenvío del pedido 26121166 desde el admin vuelve a completar las columnas en la planilla; en `movements_docs` quedan las 5 facturas (4 web + 1 ML), sin duplicados.
- Ojo: las marcas viejas "Facturado masivamente" (DocType Factura sin archivo) son de la B diaria manual; con la facturación automática ya no hacen falta.

### 2026-12-24 - Deploy en producción: ajustes visuales de la Home minorista (`5336f88`, ya en main)

- Deployado el 24/12 ~16:30 ART (Caso A, solo frontend, sin migraciones) desde `feature/home-ajustes-mobile` (PR #59, fast-forward de main `8cd97aa` → `5336f88`). Commit anterior en `/opt/iqkids/backups/pre-home-ajustes-20261224.commit`; imagen de respaldo `web-app:rollback-8cd97aa`.
- Cambia: set único de íconos en "Ingredientes que reconocés" (`src/components/ui/claim-icon.tsx`), checks del banner con ícono propio y en mobile como tarjetas en una fila, botón "Empezá con la caja mix" de 52 px en mobile (texto secundario debajo; desktop igual), testimonios en mobile que avanzan solos cada 4 s y se frenan al tocarlos.
- Disco: el primer build falló por "no space left on device" (5,9 GB libres; el sitio siguió en `8cd97aa`). Con OK de Juan se borraron `rollback-b36ec0e` y `rollback-5ac7e38`, imágenes colgantes y toda la caché de build (`docker builder prune -a`): quedaron 14 GB y el build entró. Un build necesita entre 6 y 8 GB libres; conviene agrandar el disco del Droplet.
- Chequeos: `/`, `/mayoristas` y `/admin/login` dan 200; logs sin errores; revisado a 375 px y 1280 px. Falta probar en un celular real el deslizamiento con el dedo de los testimonios.
- Rollback: `git checkout --detach 8cd97aa`, retag de `web-app:rollback-8cd97aa` a `latest` (o build) y `up -d app`.

### 2026-12-24 - Deploy en producción: facturación ARCA (apagada hasta prenderla en Admin > Facturación) (`45db100`, ya en main)

- Deployado el 24/12 ~09:10 ART desde `feature/facturacion-arca` (`45db100`, arriba de `cf4fd01`). Migración aditiva `202612222300_arca_invoices` (invoices, arca_access_tickets, invoicing_settings, orders.is_test_order). Dump previo: `/opt/iqkids/backups/db-pre-facturacion-20261224-1201.dump`; imagen de respaldo `web-app:rollback-cf4fd01`; commit anterior en `pre-facturacion-20261224-1201.commit`.
- `.env.production`: se agregaron `ARCA_ENVIRONMENT=produccion`, `ARCA_CUIT=30718938305`, `ARCA_POINT_OF_SALE=5` (copia previa `.env.production.bak-20261224-pre-arca`). Falta el certificado de producción (clave en el servidor + certificado de ARCA).
- Build: `npm run build` se quedaba sin memoria (heap de Node ~1 GB en el Droplet de 2 GB). Al `Dockerfile` del servidor (no versionado) se le agregó `ENV NODE_OPTIONS=--max-old-space-size=1800` antes de `RUN npm run build` (copia `Dockerfile.bak-20261224`). Si vuelve a fallar por memoria: agregar un swap temporal de 2 GB y sacarlo antes de exportar la imagen (el disco queda justo).
- Clave de `/api/facturas/externa` para los Apps Script: HMAC de `ADMIN_SESSION_SECRET`, guardada en la compu de Juan en `C:\dev\WebIQKids\backups\web-invoice-key.txt`.
- Desde el host, `curl` a `servicios1.afip.gov.ar` falla con "dh key too small"; desde el contenedor (Node) responde 200, que es lo que usa la web.

### 2026-12-19 - Deploy en producción: escalera de pasos de /mayoristas-v2 como la pensó Nico, sin franja negra (`1065a33`, ya en main)

- Deployado el 19/12 a las ~10:50 ART desde `feat/mayoristas-v2-pasos` (`357bb53` + `1065a33`, arriba de `e21e274`). Solo cambian `src/app/mayoristas-v2/page.tsx` y `step-ladder.tsx`. Sin migraciones. Commit anterior (`ef6a2bc`) en `/opt/iqkids/backups/pre-mayoristas-v2-pasos-20261219-1344.commit`.
- Un paso por pedido; tarjetas como el HTML de Nico; se sacó la franja negra "en revisión" y se muestra la misma franja de anuncios que /mayoristas si está cargada en el admin.
- Chequeos: `/`, `/mayoristas`, `/mayoristas-v2` y `/admin` dan 200; acceso con contraseña incorrecta da 401; logs sin errores.
- Rollback: `git checkout --detach ef6a2bc`, build y `up -d app`.

### 2026-12-18 - Deploy en producción: web mayorista versión 2 en /mayoristas-v2 (`ef6a2bc`, ya en main)

- Deployado el 18/12 a las ~15:25 ART desde `feat/mayoristas-v2` (fast-forward de main `86adbd9` → `ef6a2bc`). Commit anterior guardado en `/opt/iqkids/backups/pre-mayoristas-v2-20261218-1812.commit`.
- Migración aditiva `202612171900_wholesale_v2_steps` (columnas nuevas en `wholesale_products` con valores por defecto). Backup previo de la tabla: `/opt/iqkids/backups/wholesale_products-pre-v2-20261218-1821.sql.gz`.
- `WHOLESALE_V2_PASSWORD` agregada a `.env.production` (sin CR; backup `/opt/iqkids/backups/env.production.pre-mayoristas-v2-20261218-1821`). Sin esa variable /mayoristas-v2 da 404.
- Chequeos: `/`, `/mayoristas`, `/mayoristas-v2` y `/admin` dan 200; webhook de WhatsApp 403 (normal); `/api/mayoristas-v2/acceso` da 401 con contraseña incorrecta y 200 con la correcta. Logs sin errores.
- Rollback: `git checkout --detach 86adbd9`, build y `up -d app`. La migración no hace falta revertirla.

### 2026-12-17 - Deploy conjunto en producción: respuesta automática de WhatsApp + tarifario Andreani en Admin > Envíos (`40c42ca`, ya en main)

- Deployado el 17/12 a las ~06:25 ART desde `deploy/2026-12-17` (= `feat/whatsapp-autoreply-api` + `feat/tarifario-andreani-admin`, sobre `14dcb47`). Sin migraciones. Un solo build y reinicio.
- Chequeos: `/`, `/carrito` y `/mayoristas` dan 200. El checkout cotiza Andreani (CP 5000: domicilio $12.621, sucursal $9.461). `/api/admin/andreani-tariff` responde 401 sin sesión y no hay errores en los logs.
- La WABA de avisos `2823715747991529` quedó suscrita a `bot_ia_iqkids`: `subscribed_apps` estaba vacío y ahora la lista. El webhook ya guarda eventos de esa cuenta. `WHATSAPP_AUTOREPLY_ACCESS_TOKEN` se cargó en `.env.production` el 16/12 (backup `.env.production.bak-20261216-2147`).
- Rollback: `git checkout --detach 14dcb47`, build y up. Para apagar solo la respuesta, sacar la variable y `up -d app`.

### 2026-12-16 - WhatsApp: respuesta automática del número de avisos (rama `feat/whatsapp-autoreply-api`, sin deployar)

- El +54 9 11 7651-2762 (Cloud API, `1210396342161310`) no lo atiende nadie. A quien le escribe, el webhook le contesta una vez cada 24 h con el link a Nico (wa.me/5491173933235).
- `src/features/whatsapp/autoreply-service.ts`, llamado desde `webhook-service.ts`. Las respuestas quedan en `whatsapp_webhook_events` (`field = 'autoreply_sent'`). Nunca responde por el número de Nico, y si falla el envío el webhook igual responde 200.
- Variables nuevas: `WHATSAPP_AUTOREPLY_ACCESS_TOKEN` (sin ella no responde) y `WHATSAPP_AUTOREPLY_PHONE_NUMBER_ID` (por defecto `1210396342161310`). Sin migración.
- Falta suscribir la WABA `2823715747991529` a la app `bot_ia_iqkids`: hoy no lo está, y sin eso el webhook no recibe esos mensajes. Detalle en `docs/deploy-whatsapp-autoreply.md`.

### 2026-12-14 - Mails mayoristas: el equipo recibe el mismo mail que el cliente (rama `fix/mails-mayoristas-nico-copia-cliente`, reemplaza el criterio de `88418e6`)

- Regla de Juan: como en minorista, cliente y equipo (Nico) reciben UN mail por pedido, y el del equipo es el mismo que el del cliente.
- Con envío por la web: "Tu pedido está confirmado" al cliente con copia oculta de Admin > Logística (igual que minorista). El aviso interno "Pedido mayorista N" ya no va a quien está en esa copia.
- Sin envío por la web: "Recibimos tu pedido mayorista" al cliente con copia oculta a la lista de aviso de Admin > Mayoristas; no sale aviso interno aparte.

### 2026-12-14 - Mails mayoristas: Nico recibe un solo mail por pedido (rama `fix/mails-mayoristas-copia-nico`)

- Nico estaba en la lista de aviso de Admin > Mayoristas y en la copia oculta de Admin > Logística: por cada pedido mayorista con envío le llegaban el aviso interno y la copia del "Tu pedido está confirmado". El cliente recibía uno solo.
- `shippingCopyRecipients` (`src/features/logistics/shipping-email.ts`): en pedidos mayoristas, la copia oculta del mail de envío no incluye a quien ya recibe el aviso interno. Minorista no cambia. Sin migraciones.

### 2026-12-10 - Mails mayoristas: un solo mail al cliente y aviso interno con el pago (rama `fix/mails-mayoristas-unificados`, sin deployar)

- Pedido 26121052: el cliente mayorista recibía "Recibimos tu pedido mayorista" y además "Tu pedido está confirmado" de logística. La unificación de noviembre (af58b05) solo cubría la automatización "Pedido recibido" de la tienda.
- `src/features/wholesale/confirmation-email.ts` (`sendWholesaleOrderConfirmationEmails`): una sola vez, con pago confirmado o comprobante subido (pago diferido: al crear el pedido; también si lo marcan a mano como pago, comprobante o en preparación). Manda el aviso interno a Admin > Mayoristas y, solo si el pedido no tiene envío por la web, "Recibimos tu pedido mayorista". Con envío, la confirmación es el mail de logística.
- El aviso interno ya no sale al crear el pedido (regla de Juan: mails de pedido recién con pago o comprobante). Sin migraciones: reusa `customer_confirmation_sent_at` como marca de "mails enviados".
- Pedidos creados antes del deploy que todavía no pagaron: cuando paguen, el aviso interno sale de nuevo (ya había salido al crearse).

### 2026-12-10 - Hotfix SEO: canonical en `<head>` y www → dominio sin www (rama `hotfix/seo-canonica-www`, deployada el 2026-12-10, commit `c35ad8d` sobre `80cc479`)

- Aviso de Google Search Console por canonicals: las fichas de producto streameaban la metadata dentro de `<body>` (Next 15) y el sitio respondía igual en `www` y sin `www`.
- `next.config.ts`: `htmlLimitedBots: /.*/` (metadata siempre en `<head>`) y redirects 308 de `www.iqkids.com.ar` a `https://iqkids.com.ar`, salvo `/api` (el webhook de WhatsApp de Meta está registrado en `www` y no sigue redirecciones).
- Se armó sobre lo deployado, no sobre `main` (trabajo de mayoristas en revisión). Hay que mergear esta rama a `main` para que el próximo deploy no lo pierda. Sin migraciones.

### 2026-11-23 - Logística: Andreani, Correo Argentino y reparto propio (rama `feature/logistica-andreani-correo`, sin deployar)

- El checkout (tienda y mayoristas) ofrece reparto propio según la zona del CP, o Andreani / Correo Argentino a domicilio o sucursal con precio de la API (con caché y respaldo). Mayoristas: logística fija desde el maestro de clientes.
- Fecha de despacho con hora de corte, días hábiles, feriados nacionales y feriados cargados en el admin.
- La etiqueta se genera al confirmarse la venta: MP pagado o comprobante aprobado en el nuevo Admin > Comprobantes. Reintentos sin cambiar de transportista; casos ambiguos quedan para revisar. Seguimiento y despacho en mail y confirmación. Columnas nuevas en la planilla.
- Referidos no cambia: el crédito sigue acreditándose con MP pagado o comprobante subido. La aprobación de comprobantes es solo para la etiqueta.
- Migración solo aditiva `202611241200_add_logistics`; integración apagada por defecto. Detalle, pruebas y deploy en `docs/deploy-logistica.md`.

### 2026-11-25 - Referidos: link en el menú y acceso sin compras (rama `feature/referidos-menu-y-sin-compra`, deployada el 2026-11-25, commit `58a042c`)

- Admin > Referidos: "Mostrar en el menú de la tienda" con texto editable; el link a `/referidos` solo aparece con el programa activo. Migración aditiva `202611251900_add_referral_header_link`.
- Si el DNI no tiene compras, el portal pide un email y manda el link ahí; el email se guarda al abrir el link y desde ahí el DNI queda atado a ese email. Con compras, siempre el email de la última compra. Detalle en `docs/deploy-referidos.md`.

### 2026-11-25 - Referidos: lenguaje neutro y carga masiva de códigos (rama `feature/referidos-carga-masiva`, deployada el 2026-11-25, commit `e05cb28`)

- Textos del portal, reglas, emails, checkout y admin en neutro: "familias", "quien invites", "invitados", "referidor/a". Las reglas guardadas en `referral_settings.terms_text` (que eran el texto por defecto viejo) se vaciaron para que tome el nuevo texto por defecto.
- Admin > Referidos > Carga masiva: un renglón "DNI CÓDIGO" por persona crea los dos códigos para cada DNI con compra confirmada y devuelve los renglones con error y el motivo. Funciona con el programa apagado. Ruta `POST /api/admin/referrals/bulk`.
- En referidos, PROOF_UPLOADED sigue contando como venta confirmada (decisión de Juan del 2026-11-25). La aprobación de comprobantes aplica solo a logística.
- Sin migraciones.

### 2026-11-23 - Plan de referidos "Club de Familias iQ" (rama `feature/referidos`, mergeada a `main` y deployada el 2026-11-23, commit `c3600d2`)

- Portal `/referidos`: la embajadora entra con su DNI y recibe un link de un solo uso al email de su última compra confirmada. Ahí arma su código para amigas (15%) y obtiene un código personal de crédito ($5.000 por amiga nueva, vence a los 90 días y el resto queda de saldo).
- Los dos códigos son filas de `coupons` con `referral_kind`, así que checkout, pedido y sync al Sheets no cambian de forma (`cupon` y `descuento`). Controles: amiga nueva por DNI, email, teléfono y dirección; sin autorreferidos; el crédito solo se usa con el DNI de la titular; descuento con lock contra doble gasto; límite de intentos en Postgres.
- El crédito se acredita al confirmarse la compra de la amiga (MP pagado o comprobante subido). Se configura en Admin > Referidos, donde también se aprueban, anulan o bloquean créditos y embajadoras y se exporta el CSV para la AppSheet. El cron de emails avanza los créditos y avisa por email.
- Migración solo aditiva `202611231200_add_referral_program`. El programa queda apagado hasta prenderlo desde el admin. Detalle y deploy en `docs/deploy-referidos.md`.

### 2026-11-12 - Ajustes de UX en /mayoristas: checkout, producto destacado y carrusel (rama `feature/mayoristas-ajustes-ux`, mergeada a `main`)

- Checkout mayorista igual que el minorista: el botón "Confirmar pedido" siempre se puede tocar; si falta algo, marca en rojo cada campo (CUIT, condición de IVA, datos de entrega, medio de pago, mínimo de displays), muestra el primer faltante debajo del botón y baja hasta ese campo. Los errores se limpian a medida que se completan.
- Resumen del checkout mayorista: descuentos en verde, envío con descuento tachado y el nuevo valor en verde, "Gratis" en verde, total en rosa y el aviso verde de cuánto falta para el descuento o el envío gratis.
- Grilla de productos mayoristas: cada tarjeta toma los colores del producto de la tienda vinculado (`visual*Hex` o el tema), como la home minorista. La tarjeta del producto que la home minorista muestra primero (si no está, la Caja Mix) va destacada con borde rosa y "Más elegido".
- Portada de /mayoristas: foto de fondo opcional (computadora y celular) y carrusel de slides (foto, texto, botón con link, velo claro) que pasan después de la portada, con los mismos controles que el carrusel minorista. Se edita en Admin > Mayorista > Landing > General. Los campos nuevos viven en el JSON de `wholesale_page` con valores por defecto, así que el contenido ya guardado sigue siendo válido.
- Sin migraciones. Archivos: `src/features/wholesale/components/wholesale-checkout.tsx`, `wholesale-product-grid.tsx`, `wholesale-hero-carousel.tsx`, `src/features/wholesale/product-theme.ts`, `src/app/mayoristas/page.tsx`, `src/lib/validations/wholesale-page.ts`, `src/features/admin/components/wholesale-admin-panel.tsx`.

### 2026-11-11 - product_id de pedidos mayoristas en el sync (rama `fix/mayoristas-product-id-sync`, pendiente de deploy)

- Los ítems mayoristas guardan como `productId` el producto minorista vinculado al producto mayorista al momento del pedido. Si el producto mayorista no estaba vinculado, el ítem llegaba a `pedidos_items` sin `product_id` y el script de operaciones no lo pasaba a la app.
- El sync ahora usa como respaldo el vínculo actual del producto mayorista: vincularlo en Admin > Mayoristas > Productos y reintentar el sync del pedido corrige pedidos ya creados (el script reemplaza los ítems del pedido).
- El vínculo pasa a ser obligatorio para vender: no se puede activar un producto mayorista sin "Producto de la tienda", `/mayoristas` solo muestra productos activos y vinculados, y el checkout rechaza productos sin vínculo (por ejemplo, si se borró el producto de la tienda, que deja el vínculo en null). El admin marca en rojo los productos sin vincular.
- Al deployar, un producto mayorista activo que siga sin vincular deja de verse en `/mayoristas` hasta vincularlo: vincularlos antes del pase.
- Sin migraciones. Archivos: `src/features/orders/services/sync-service.ts`, `src/features/admin/components/wholesale-products-admin-panel.tsx`.

### 2026-11-11 - Datos de canal y facturación en el sync a Google Sheets (rama `feature/sync-datos-fiscales-mayoristas`, pendiente de deploy)

- El payload que recibe el Apps Script suma al final de `order`: `canal` (MINORISTA/MAYORISTA), `razon_social`, `condicion_iva`, `tipo_factura` (A solo para Responsable Inscripto, B para el resto), `descuento_mayorista` (descuento extra del CUIT, que no está incluido en `descuento`) y `domicilio_fiscal` (dirección registrada del cliente mayorista; la de entrega puede ser otra).
- En pedidos minoristas esos campos van vacíos, salvo `canal`. `fuente` y `dni_cuit` no cambian (en mayoristas `dni_cuit` es el CUIT de la empresa).
- El Apps Script escribe por posición. Copia de referencia actualizada en `docs/apps-script-pedidos.gs`. Orden de pase: deploy de la web, después pegar el script nuevo y publicar una nueva versión del Web App (misma URL), y escribir a mano los 6 títulos en la fila 1 de `pedidos` (`ensurePedidosHeader` solo actúa con la hoja vacía).
- Sin migraciones. Archivos: `src/features/orders/services/sync-service.ts`, `src/lib/integrations/sheets/types.ts`.

### 2026-10-30 - Degradé opcional por slide del carrusel de la home (rama `feature/carrusel-degrade-opcional`, pendiente de deploy)

- Cada slide de Admin > Home carrusel tiene el checkbox "Degradé sobre la imagen", activado por defecto, así que los slides existentes se ven igual.
- Desactivado, el slide conserva textos y botón pero no lleva el lavado claro sobre la foto (desktop y mobile) ni el panel blanco con blur detrás del texto en celular. Los slides de solo imagen ya no llevaban degradé y no cambian.
- La vista previa del admin respeta el checkbox antes de guardar.
- Migración estrictamente aditiva: `202610301800_add_home_slide_image_overlay` agrega `home_slides.image_overlay BOOLEAN NOT NULL DEFAULT true`. Requiere `prisma migrate deploy` según `docs/deploy-produccion-digitalocean.md`.
- Archivos: `prisma/schema.prisma`, `src/features/home-slides/components/home-hero-carousel.tsx`, `src/features/home-slides/mutations.ts`, `src/lib/validations/home-slide.ts`, `src/features/admin/components/home-slides-admin-panel.tsx`.

### 2026-09-30 - Dashboard: grafico mensual con historial completo y rediseno

- La vista "Mes" usaba los pedidos de los ultimos 90 dias, por eso los meses anteriores salian vacios. Ahora usa una consulta de solo lectura (fecha, total y unidades) sobre todo el historial con el mismo filtro de estado: desde el primer pedido hasta el mes actual, minimo 6 meses, maximo 60 barras. Dia y Semana no cambian.
- Rediseno del grafico: barras finas con eje y lineas guia, panel de detalle del periodo senalado (pedidos, facturacion, unidades), separador de anio, desplazamiento solo con historiales largos y navegacion por teclado. Mismos datos.
- Fechas del admin de newsletter en formato 24 h explicito para evitar un error de hidratacion (Node y el navegador formateaban distinto).
- Archivos: `src/features/orders/queries.ts`, `src/features/admin/components/dashboard-sales-chart.tsx`, `src/features/newsletter/components/newsletter-admin-labels.ts`. Sin migraciones.

### 2026-09-28 - Modulo Newsletter (rama `feature/newsletter`, pendiente de deploy)

- Nueva seccion publica `/newsletter` (archivo) y `/newsletter/[slug]` (detalle con compartir, suscripcion, metadata, JSON-LD `BlogPosting` y redireccion 301 si cambia la URL).
- Admin `/admin/newsletter`: editor por bloques (titulo, parrafo con formato minimo, imagen, imagen + texto, galeria, frase, boton, producto con precio del catalogo, tip, separador), vista previa web/mail en escritorio y celular, checklist, prueba obligatoria, programacion con confirmacion `ENVIAR`, pausa, envio a nuevos suscriptos, conciliacion y auditoria. Nueva seccion de permisos `newsletter`.
- Envio: cron separado `POST /api/cron/newsletters`. Tres llaves (`NEWSLETTER_SENDING_ENABLED`, `EMAIL_SENDING_ENABLED` + proveedor, aprobacion en admin). Una fila por newsletter + email con indice unico, reserva condicional antes de contactar al proveedor, sin reintentos automaticos, revision obligatoria si el envio se atrasa o la audiencia crece, limite diario compartido con automatizaciones, y fuera de produccion solo reciben las casillas de prueba.
- Tracking propio (`/api/newsletter/open|click|unsubscribe`); la baja usa la baja global existente. Encabezados `List-Unsubscribe` (se agrego `headers` opcional a `provider.ts`, sin cambio para los mails existentes). No se tocaron automatizaciones, `render.ts`, pop-up, checkout, pedidos ni tracking.
- Migraciones aditivas: `202609281200_add_newsletter_consent_source`, `202609281210_add_newsletters`. Sin seed.
- Pruebas: `node --test tests/newsletter.test.cjs` (19) y `tests/post-purchase.test.cjs` sin cambios. `npm run release:check` en verde.
- Deploy: requiere backup + `prisma migrate deploy`, publicar con `NEWSLETTER_SENDING_ENABLED=false`, agregar el cron nuevo. Ver `docs/deploy-produccion-digitalocean.md` seccion 7 y `docs/email-automations.md` seccion Newsletter.
- 2026-09-29: bloques editoriales (datos, lista de pasos, testimonio, fuentes; cita con cargo/color; boton con nota/color; caja sin titulo), campos categoria / frase de encabezado / notas internas (migracion `202609281230_add_newsletter_editorial_fields`) e importador "Importar HTML" (`src/features/newsletter/import-html.ts`) probado con las 9 newsletters de la secuencia de la agencia: todas pasan la validacion.
- 2026-09-30 (endurecimiento pre-produccion): pausa automatica tras 3 errores seguidos del proveedor; "Enviar ahora" usa la hora del servidor; confirmacion con fecha completa en hora de Buenos Aires; validacion estricta de fecha; baja por GET con boton de confirmacion (evita bajas por escaneres de links) y one-click por POST; reintento masivo de errores con confirmacion; importador con varios archivos, vista previa, deteccion de duplicados y links a los borradores; guia de uso en `/admin/newsletter/guia`. Runbook de pase a produccion en `docs/deploy-produccion-digitalocean.md` seccion 7.
- Pendiente conocido: el `loading.tsx` global hace que los 404 respondan 200; una newsletter oculta muestra la pagina 404 con `noindex`. Se corrige en la rama de GEO.

### 2026-09-22 - Hotfix de Post compra, pendiente de deploy

- Se reprodujo el bloqueo al seleccionar 100 pedidos antes de descartar enviados.
- Post compra ahora excluye logs antes del límite y requiere un corte fijo UTC
  `EMAIL_POST_PURCHASE_SEND_FROM`; sin corte válido permanece bloqueado.
- Reserva la clave única automatización/pedido antes de enviar. Errores o reservas
  persistentes no se reintentan automáticamente: requieren conciliación con Resend.
- Cambios: `src/features/email/automation-service.ts`, `post-purchase-policy.ts`,
  `src/lib/env.ts`, panel admin de emails, `.env.example`, tests y documentación.
- El diagnóstico READ ONLY en producción confirmó 100/100 candidatos bloqueantes
  ya procesados y 9 eventos posteriores sin log; finalizó con `ROLLBACK`.
- Sin migraciones ni modificación de históricos. No se ejecutaron envíos.
  Requiere deploy de app con corte NUEVO para excluir esos 9 pendientes.
- Runbook: `docs/hotfix-post-compra.md`; consultas: `docs/diagnostico-post-compra.sql`.
- Pruebas aisladas: `node --test tests/post-purchase.test.cjs`.
- Mantener separados los tres cambios locales previos de tracking Meta.

### 2026-09-18 - Hotfix de conciliacion Mercado Pago con multiples intentos

Pedido:

- investigar pedidos que pasaron de pendiente a cancelado, luego pagado y finalmente cancelado
- evitar que un intento rechazado anterior sobrescriba un pago aprobado posterior del mismo pedido

Hallazgo:

- Mercado Pago genero dos pagos distintos para una misma preferencia/pedido: un intento rechazado y otro aprobado
- el webhook del intento aprobado dejo correctamente el pedido en `PAID`
- un retorno tardio del navegador con el ID rechazado volvio a procesarse y la aplicacion permitio `PAID -> CANCELLED`
- la proteccion existente solo impedia `PAID -> PENDING`; no cubria rechazados/cancelados ni una carrera concurrente entre eventos

Implementacion:

- un intento pendiente, rechazado, cancelado o vencido ya no puede degradar un pedido cuyo pago quedo aprobado
- la actualizacion usa una condicion atomica en PostgreSQL para cubrir tambien webhooks y retornos concurrentes
- el intento individual igualmente se conserva en `mercado_pago_payments` para auditoria
- reembolsos y contracargos del mismo pago aprobado siguen pudiendo actualizar el estado de pago
- si una actualizacion queda descartada por la proteccion, no genera historial operativo ni sincronizacion engañosa

Archivos tocados:

- `src/features/orders/services/mercado-pago-service.ts`
- `docs/codex-contexto-operativo.md`

Impacto:

- hotfix de aplicacion sin cambios de schema ni migraciones
- no modifica automaticamente pedidos historicos; los casos afectados deben contrastarse con Mercado Pago y corregirse a `PAID` desde admin cuando corresponda
- requiere build y recreacion del servicio `app` en DigitalOcean; no requiere tocar PostgreSQL

### 2026-09-03 - Direccion separada en calle y altura para logistica

Pedido:

- separar la direccion de checkout en calle y altura para una integracion logistica
- permitir calles sin altura solo mediante una confirmacion explicita
- preservar pedidos e integraciones existentes

Implementacion:

- `orders.address_line` conserva la calle; no se renombro ni se modificaron registros existentes
- se agregaron las columnas nullable `address_number` y `address_without_number`; los pedidos historicos quedan intactos y sin datos inventados
- checkout valida calle y altura por separado; altura es obligatoria salvo que se marque "La calle no tiene altura"
- al marcar una calle sin altura, el campo se oculta, la calle ocupa la fila completa y el control usa el lenguaje visual del checkout
- el formulario se ordeno en bloques de datos personales y entrega, con una grilla responsiva y sin ocultar campos obligatorios
- en desktop, la grilla se ajusto a tres columnas para eliminar celdas vacias y compactar la altura del checkout; mobile conserva una columna
- los errores de validacion se agrupan en un resumen compacto por bloque, mientras el campo afectado se marca en rojo sin alterar la altura de la grilla
- cada campo reserva una linea para un mensaje breve y accionable en español argentino; el resumen solo indica revisar los campos rojos
- el mapa usa la calle y altura separadas, o `s/n` cuando corresponde
- sync mantiene `direccion` combinado por compatibilidad y suma `calle`, `altura` y `sin_altura` para consumidores nuevos
- export y detalle admin muestran los campos separados

Archivos tocados:

- `prisma/schema.prisma`
- `prisma/migrations/202609030900_add_order_address_number/migration.sql`
- `src/lib/validations/checkout.ts`
- `src/features/checkout/components/checkout-page.tsx`
- `src/features/orders/services/order-service.ts`
- `src/features/orders/services/sync-service.ts`
- `src/lib/integrations/sheets/types.ts`
- `src/app/api/admin/export/orders/route.ts`
- `src/app/admin/pedidos/[id]/page.tsx`

Impacto:

- requiere deploy en DigitalOcean con migracion aditiva
- riesgo de DB controlado: no hay borrados, renombres ni backfill de pedidos existentes
- antes del deploy: backup PostgreSQL, build de la nueva imagen y `prisma migrate deploy` segun `docs/deploy-produccion-digitalocean.md`

### 2026-08-20 - Validacion avanzada de direccion y vista previa del destino en checkout

Pedido:

- endurecer la validacion de direccion del checkout sin cambiar los campos existentes
- mostrar mensajes claros por campo
- sumar una forma visual de revisar el destino antes de continuar

Implementacion:

- se reforzaron validaciones de nombre, apellido, email, telefono, provincia, localidad, codigo postal, direccion y observaciones en `src/lib/validations/checkout.ts`
- el codigo postal ahora exige formato numerico
- la direccion ahora exige calle + numero y muestra mensajes concretos de correccion
- el checkout paso a validar en `onBlur` y revalidar en `onChange`
- se agrego una UX nueva para cada campo con label limpio y error visible solo cuando corresponde
- se agrego una tarjeta de vista previa del destino con:
  - resumen de direccion interpretada
  - mapa embebido para revisar rapidamente si el pin cae donde corresponde
  - sin botones propios extra para no cargar la interfaz
  - instruccion corta para corregir calle, numero, localidad o codigo postal si el pin no coincide

Decision UX posterior del 20 de agosto de 2026:

- se removieron los botones propios de copiar direccion, abrir Google Maps y mostrar u ocultar mapa
- el mapa quedo siempre visible y navegable dentro del embed
- el unico boton visible restante pertenece al propio embed de Google y no es controlable desde el codigo del sitio
- la accion sugerida al usuario cuando el pin cae mal es modificar la direccion o dejar una aclaracion breve en observaciones
- la direccion interpretada paso a mostrarse en formato mas compacto para no contaminar visualmente el checkout
- se normalizaron tildes y textos del checkout para mantener un espaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±ol correcto y consistente en Argentina

Archivos tocados:

- `src/lib/validations/checkout.ts`
- `src/features/checkout/components/checkout-page.tsx`

Impacto:

- cambio de frontend + validacion
- sin cambios de schema
- sin impacto en Prisma
- sin impacto en PostgreSQL
- sin migraciones

Validacion local:

- `npx tsc --noEmit`: OK

Comandos recomendados para revisar localmente:

```bash
npm run dev
```

Abrir:

- `http://localhost:3000/checkout`

Chequeos sugeridos:

- probar nombre y apellido con caracteres invalidos
- probar telefono corto o con pocos digitos
- probar codigo postal con letras
- probar direccion sin numero
- completar direccion valida y revisar la tarjeta con mapa
- cambiar calle, localidad o codigo postal y confirmar que el preview se actualiza
- verificar que el mapa no tenga botones propios del sitio y funcione solo como referencia visual

### 2026-08-20 - Mensajes dinamicos en la pestana del navegador

Pedido:

- mostrar mensajes cortos en la pestaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±a del navegador cuando el usuario deja la web en segundo plano
- variar el mensaje segun donde quedo el usuario, por ejemplo home, productos, carrito y checkout
- dejar los textos faciles de editar desde codigo

Implementacion:

- se agrego un componente global cliente que escucha `document.visibilityState` y rota mensajes en la pestaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±a mientras la web queda en background
- los mensajes se resuelven segun la ruta actual y tambien contemplan el estado del carrito para empujar mejor el regreso
- la configuracion editable de los copies quedo centralizada en un unico archivo para poder ajustar textos sin tocar la logica
- se excluyo el panel admin para no meter este comportamiento en la operacion interna

Archivos tocados:

- `src/components/layout/app-chrome.tsx`
- `src/components/layout/tab-title-nudge.tsx`
- `src/lib/marketing/tab-title-messages.ts`

Impacto:

- cambio solo de frontend y UX
- sin cambios de schema
- sin impacto en Prisma
- sin impacto en PostgreSQL
- sin migraciones

Validacion local:

- `npx tsc --noEmit`: OK

Comandos recomendados para revisar localmente:

```bash
npm run dev
```

Abrir:

- `http://localhost:3000/`
- `http://localhost:3000/carrito`
- `http://localhost:3000/checkout`

Chequeos sugeridos:

- entrar a home y cambiar de pestaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±a para confirmar rotacion de mensajes
- repetir prueba en productos, carrito y checkout
- probar carrito vacio y carrito con productos para validar copy dinamico
- volver a la pestaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±a y confirmar que el titulo original se restaura

Decision UX posterior del 20 de agosto de 2026:

- se elimino la ruta publica `\/politicas` porque no formaba parte de la navegacion real ni del flujo comercial
- se limpiaron referencias documentales y tecnicas a esa seccion para no dejar superficie muerta publicada
- para mobile se agrego un chip sutil de reenganche que aparece al volver a la pestaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±a despues de varios segundos fuera
- ese chip muestra un mensaje corto segun la etapa del usuario y un CTA `Seguir` que lo devuelve suavemente al contenido principal
- ese comportamiento mobile se limito solo a `carrito`, `checkout` y `checkout/transfer` para no meter recordatorios decorativos en paginas de baja intencion

Archivos adicionales tocados en esta iteracion:

- `src/lib/validations/short-link.ts`
- `docs/documentacion-web.md`

Nota posterior de cierre del 20 de agosto de 2026:

- luego de probarlo en produccion, se retiro el nudge mobile de reenganche porque no resulto confiable al volver desde Safari
- el comportamiento definitivo quedo solo para desktop mediante cambio dinamico del titulo de la pestaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±a
- en checkout tambien se ajusto el copy principal del formulario a: `CargÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¡ tus datos, elegÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â­ el medio de pago y generamos tu pedido.`
- para Safari/iPhone se corrigio el icono del sitio para que use el logo real de IQ Kids en lugar del viejo `iQ` simplificado
- se declararon iconos explicitos en `metadata` para favicon y Apple touch icon, usando assets de `public/brand`
- hotfix posterior de desktop: se reforzo la restauracion del titulo con `visibilitychange`, `focus` y `pageshow`, mas una reaplicacion corta del `document.title` para evitar pestaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±as que quedaban mostrando `VolvÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â©`

Nota posterior de cierre del 20 de agosto de 2026 - Ajustes finales pre prod:

- en checkout se bloqueo la interaccion sobre el mapa embebido para evitar mover el pin
- en el ticker superior se agrando sutilmente la tipografia para mejorar legibilidad
- en carrito se reforzo el error de email con foco al campo y alerta visual mas clara junto al CTA

### 2026-08-18 - Meta tag de verificacion de dominio de Facebook

Pedido:

- agregar `<meta name="facebook-domain-verification" content="uxoukek4qpm1l9lb4w8fjzgr1rm43c" />`
- sin cambiar nada mas

Implementacion:

- se agrego la meta tag global en el `<head>` de `src/app/layout.tsx`

Archivo tocado:

- `src/app/layout.tsx`

Impacto:

- cambio solo de frontend y metadata
- sin impacto en Prisma
- sin impacto en PostgreSQL
- sin impacto en pedidos, pagos ni admin

Validacion local:

- `npx tsc --noEmit`: OK

Hallazgo importante en produccion:

- el droplet tenia archivos locales no versionados de infraestructura
- antes de hacer deploy se verifico que el remoto tuviera exactamente un commit nuevo y que el unico diff fuera la meta tag

Comandos seguros usados para inspeccion en el droplet:

```bash
cd /opt/iqkids/web
git status --short
docker compose ps
git branch --show-current
git rev-parse HEAD
git fetch origin
git log --oneline --decorate --max-count=8 HEAD origin/feature/resideÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±o-front
git diff --stat HEAD..origin/feature/resideÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±o-front
git diff HEAD..origin/feature/resideÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±o-front -- src/app/layout.tsx
```

Comandos seguros recomendados para publicar este tipo de cambio:

```bash
cd /opt/iqkids/web
git pull origin feature/resideÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±o-front
docker compose build app
docker compose up -d app
docker compose ps
docker compose logs --tail=150 app
curl -fsS https://iqkids.com.ar/ | grep "facebook-domain-verification"
```

Motivo de seguridad:

- no se ejecuto ninguna migracion
- no se toco la base
- no se corrio seed
- solo se recompilo y recreo el servicio web

## Instruccion futura para Codex

Cuando se arranque una conversacion nueva y se vaya a trabajar sobre este proyecto:

1. leer este archivo completo
2. leer `docs/documentacion-web.md` si el cambio toca negocio o arquitectura
3. leer `docs/deploy-produccion-digitalocean.md` si el cambio puede llegar a prod
4. antes de proponer deploys, distinguir si el cambio toca solo frontend o tambien DB/migraciones
5. despues de cada ajuste relevante, agregar una nueva entrada al historial de este documento


- se revirtio el favicon desktop para usar `public/brand/iq-kids-favicon.svg`, que rendia mejor en tamaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±o de pestaÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â±a
- se neutralizo temporalmente el favicon para evitar inconsistencias visuales y de cache entre navegadores

### 2026-08-28 - Popup de bienvenida en home con captura temprana de email y cupÃƒÆ’Ã‚Â³n editable desde admin

Pedido:

- adelantar la captura del email al primer ingreso al home
- mostrar un popup de bienvenida solo la primera vez y volver a habilitarlo a los 30 dias
- reutilizar el HTML base `docs/IQ_Kids_Popup_2.html` respetando desktop, mobile, colores y success state
- mostrar el cupÃƒÆ’Ã‚Â³n al enviar el email y disparar tambien un email con ese beneficio
- permitir que marketing gestione el cupÃƒÆ’Ã‚Â³n desde `/admin/cupones`
- no abrir una migracion nueva si podia resolverse reutilizando la estructura operativa actual

Implementacion:

- se agrego un popup global montado desde `AppChrome` pero visible solo en `/`
- el popup espera 800 ms antes de abrir, se cierra por overlay o `Escape` y se vuelve a mostrar recien despues de 30 dias usando `localStorage`
- el cupÃƒÆ’Ã‚Â³n del popup ahora se marca desde `/admin/cupones` con una opcion explicita `Usar este cupÃƒÆ’Ã‚Â³n en el popup de bienvenida`
- internamente esa marca reutiliza `description` del cupÃƒÆ’Ã‚Â³n con un marcador tecnico controlado para evitar una migracion nueva
- el backend garantiza que solo exista un cupÃƒÆ’Ã‚Â³n activo marcado para el popup a la vez
- se agrego `GET/POST /api/welcome-popup` para resolver configuracion del popup y capturar el email apenas entra el usuario
- esa captura temprana crea o reaprovecha registros en `cart_recovery_leads` usando el estado operativo `WELCOME_CAPTURED`, sin tocar schema
- cuando mas tarde ese mismo email deja carrito, la API de recuperacion reutiliza el lead temprano y lo lleva al ciclo existente `CAPTURED -> CHECKOUT_STARTED -> CONVERTED`
- despues de capturar el email se muestra el estado exito con el codigo visible en pantalla y ademas se intenta enviar el email del beneficio usando el proveedor actual de emails
- si el proveedor de email no esta configurado o falla, el popup igual entrega el codigo en pantalla para no romper la conversion local
- el email capturado se guarda tambien en `localStorage` y se precarga despues en carrito para no volver a pedirselo al usuario
- se completaron los mapeos operativos del trigger `WELCOME_LEAD` dentro del modulo admin de emails y en el motor de automatizaciones para dejar consistente la etapa nueva previa al carrito

Archivos tocados:

- `src/components/layout/app-chrome.tsx`
- `src/app/api/welcome-popup/route.ts`
- `src/app/api/cart-recovery/route.ts`
- `src/features/marketing/components/welcome-popup.tsx`
- `src/features/marketing/welcome-popup.ts`
- `src/lib/marketing/welcome-popup-copy.ts`
- `src/features/cart/components/cart-page.tsx`
- `src/features/coupons/lib/welcome-popup-coupon.ts`
- `src/features/coupons/mutations.ts`
- `src/lib/validations/coupon.ts`
- `src/features/admin/components/coupons-admin-panel.tsx`
- `src/features/admin/components/email-automations-panel.tsx`
- `src/features/admin/components/email-audit-panel.tsx`
- `src/features/email/automation-service.ts`

Impacto:

- requiere deploy de app para llegar a produccion
- no agrega migraciones nuevas
- no cambia `prisma/schema.prisma`
- no implica riesgo estructural de DB, pero si cambia el uso operativo de `cart_recovery_leads` al incorporar la etapa `WELCOME_CAPTURED`
- no toca pedidos, pagos, webhook de Mercado Pago ni upload de comprobantes

Validacion local:

- `npx tsc --noEmit`: OK

Como probar localmente:

1. entrar a `/admin/cupones`
2. crear o editar un cupÃƒÆ’Ã‚Â³n activo y marcar `Usar este cupÃƒÆ’Ã‚Â³n en el popup de bienvenida`
3. abrir `http://localhost:3000/` en modo incognito o limpiando `localStorage`
4. confirmar que el popup aparece luego de ~800 ms y que respeta desktop o mobile segun viewport
5. cerrar el popup y verificar que no reaparece dentro de los siguientes 30 dias en ese navegador
6. volver a limpiar `localStorage`, cargar un email valido y confirmar el estado exito con codigo visible
7. confirmar que el email queda precargado luego en `/carrito`
8. agregar productos al carrito y avanzar para verificar que el lead temprano pase a recuperacion de carrito sin romper el flujo actual

### 2026-08-28 - Ajuste visual del popup de bienvenida segun maqueta base

Pedido:

- ocultar el codigo de cupon hasta que la persona deje su email
- corregir proporcion del popup en desktop para que no quede tan angosto y alto
- sumar el saludo visual en el titulo `Bienvenida a IQ Kids ÃƒÂ°Ã…Â¸Ã¢â‚¬ËœÃ¢â‚¬Â¹`
- rehacer la composicion mobile para que respete mejor la maqueta de `docs/IQ_Kids_Popup_2.html`, con menos altura visual y copy mas liviano

Implementacion:

- se retiro la caja visible del cupon en el estado inicial del popup y el beneficio queda sugerido solo desde el circulo lateral o superior
- en desktop se rebalanceo el ancho general del modal y la proporcion entre columna rosa y bloque de formulario
- el titulo principal ahora incluye el gesto de saludo
- en mobile se simplifico la cabecera rosa con wave, se redujo la altura ocupada y se separo el copy para que quede mas cercano a la maqueta original
- se mantuvo sin cambios la logica de captura, persistencia local a 30 dias y envio de email posterior al submit

Archivos tocados:

- `src/features/marketing/components/welcome-popup.tsx`
- `src/lib/marketing/welcome-popup-copy.ts`

Impacto:

- cambio solo de frontend y copy
- sin cambios de schema
- sin impacto adicional de DB
- requiere redeploy de app si se quiere llevar a produccion

### 2026-08-28 - Correccion fina de copy y composicion del popup mobile

Pedido:

- usar `10% OFF` en el badge del popup en lugar de `10% beneficio`
- corregir el copy mobile para que siga la maqueta base y no muestre la composicion desktop
- dejar el estado exito con los textos exactos de la referencia visual entregada
- mejorar el CTA de cierre `Ahora no, gracias` para que no quede como texto crudo plano

Implementacion:

- el badge visual del popup paso a mostrar `OFF` tanto en desktop como en mobile
- en mobile se recupero el claim corto del bloque rosa y el cuerpo reducido de una sola idea principal antes del input
- el estado exito ahora usa el texto `Te mandamos el cÃƒÆ’Ã‚Â³digo a tu email. Usalo en tu primera caja IQ Kids:` y la leyenda `VÃƒÆ’Ã‚Â¡lido para tu primera caja Ãƒâ€šÃ‚Â· Sin mÃƒÆ’Ã‚Â­nimo de compra`
- el cierre inferior se centro y se estilizo como accion liviana en lugar de texto suelto

Archivos tocados:

- `src/features/marketing/components/welcome-popup.tsx`
- `src/lib/marketing/welcome-popup-copy.ts`

### 2026-08-28 - Hardening pre produccion del flujo WELCOME_LEAD

Pedido:

- revisar el flujo completo antes de publicar para evitar sorpresas en produccion
- asegurar que el alta temprana desde popup quede conectada con carrito, compra y automatizaciones posteriores
- resolver los riesgos detectados en la salida a prod

Hallazgos y correcciones aplicadas:

- se detecto que `WELCOME_LEAD` estaba en codigo pero faltaba la migracion del enum real de PostgreSQL; se agrego `prisma/migrations/202608281930_add_welcome_lead_trigger/migration.sql`
- se endurecio el envio inmediato del popup para que deje auditoria en `email_send_logs` con trigger `WELCOME_LEAD`, sin bloquear los recordatorios automaticos posteriores del mismo lead
- se agrego una automatizacion tecnica interna del sistema para registrar ese envio inmediato, oculta del listado normal de automatizaciones admin
- el click del email inmediato ahora tambien queda trackeable mediante `click_token`, por lo que una compra posterior puede atribuirse igual que en las demas automatizaciones
- la vista operativa de `/admin/emails` ahora contempla tambien leads `WELCOME_CAPTURED`, diferenciando bienvenida temprana de carrito abandonado y usando la demora correcta segun el trigger

Archivos tocados:

- `prisma/migrations/202608281930_add_welcome_lead_trigger/migration.sql`
- `src/features/marketing/welcome-popup.ts`
- `src/features/email/automation-service.ts`
- `src/features/email/system-automations.ts`
- `src/features/admin/components/email-automations-panel.tsx`

Impacto:

- si requiere migracion en DB para prod
- requiere deploy de app
- no altera tablas nuevas ni columnas nuevas
- agrega trazabilidad operativa y reduce riesgo de comportamiento silencioso en emails

Validacion local:

- `npx prisma validate`: OK
- `npx prisma db execute --schema prisma/schema.prisma --file prisma/migrations/202608281930_add_welcome_lead_trigger/migration.sql`: OK local
- `npx prisma generate`: OK
- `npx tsc --noEmit`: OK

### 2026-08-28 - CTA de copiado rapido y limpieza del mail de bienvenida

Pedido:

- sumar un boton rapido para copiar el cupon desde el estado exito del popup
- eliminar del email de bienvenida la frase que mencionaba guardar el email para retomar el carrito mas adelante

Implementacion:

- se agrego un CTA secundario `Copiar codigo` en el success state del popup con feedback inmediato `Codigo copiado`
- se mantuvo el CTA principal `Ver productos` sin cambiar el flujo de conversion
- se limpio el cuerpo del email de bienvenida para que quede enfocado solo en reservar el beneficio de primera compra, sin mezclar el mensaje con recuperacion de carrito
- se verifico que la frase removida ya no quede referenciada en el codigo del proyecto

Archivos tocados:

- `src/features/marketing/components/welcome-popup.tsx`
- `src/lib/marketing/welcome-popup-copy.ts`
- `docs/codex-contexto-operativo.md`

Impacto:

- cambio de frontend y copy de email
- sin cambios de schema
- sin impacto adicional de DB
- requiere redeploy de app para produccion

Validacion local:

- `npx tsc --noEmit`: OK

### 2026-08-28 - Export operativo de mails CRM desde admin emails

Pedido:

- permitir que marketing descargue todos los mails registrados con su estado operativo para trabajar acciones por fuera del sistema
- no romper ni mezclar esa necesidad con el flujo automatico ya existente de emails

Implementacion:

- se agrego un export directo desde `/admin/emails` con CTA `Descargar mails CRM`
- el archivo descargable sale desde `/api/admin/export/email-leads` protegido con permisos de la seccion `emails`
- el export toma `cart_recovery_leads` como fuente operativa y entrega por fila: email, estado operativo, fechas clave, pedido asociado si existe, subtotal, y ultimo contexto de email enviado
- se incluyeron columnas de trigger, estado, automatizacion, asunto, fecha, clicks y venta atribuida del ultimo email para que marketing pueda segmentar afuera con mejor contexto
- intencionalmente no se exportan tokens de recuperacion ni datos innecesariamente sensibles
- no se toco la logica de captura, de conversion, ni de procesamiento automatico de emails

Archivos tocados:

- `src/app/api/admin/export/email-leads/route.ts`
- `src/features/admin/components/email-automations-panel.tsx`
- `docs/codex-contexto-operativo.md`

Impacto:

- cambio de backend admin + UI admin
- sin cambios de schema
- sin impacto de DB estructural
- requiere redeploy de app para produccion

Validacion local:

- `npx tsc --noEmit`: OK

### 2026-08-28 - RediseÃƒÆ’Ã‚Â±o visual del popup de bienvenida segÃƒÆ’Ã‚Âºn IQ_Kids_Popup_4.html

Pedido:

- reemplazar el diseÃƒÆ’Ã‚Â±o visual del popup por la nueva maqueta `docs/IQ_Kids_Popup_4.html`
- mantener sin cambios la lÃƒÆ’Ã‚Â³gica existente de apertura, captura, localStorage, API, success state y email

Implementacion:

- se rehizo la composiciÃƒÆ’Ã‚Â³n visual completa del popup para replicar la nueva maqueta en desktop, mobile y estado de ÃƒÆ’Ã‚Â©xito
- el popup volviÃƒÆ’Ã‚Â³ a una versiÃƒÆ’Ã‚Â³n mÃƒÆ’Ã‚Â¡s compacta, centrada y sin columna lateral decorativa
- se alinearon tipografÃƒÆ’Ã‚Â­as, espaciados, divider, CTA principal, CTA de cierre y success state con la referencia nueva
- no se tocÃƒÆ’Ã‚Â³ la lÃƒÆ’Ã‚Â³gica de trigger, submit, persistencia a 30 dÃƒÆ’Ã‚Â­as, ni el reemplazo interno del contenido al entrar en ÃƒÆ’Ã‚Â©xito

Archivos tocados:

- `src/features/marketing/components/welcome-popup.tsx`
- `src/lib/marketing/welcome-popup-copy.ts`
- `docs/codex-contexto-operativo.md`

Impacto:

- cambio solo de frontend y copy visual
- sin cambios de schema
- sin impacto adicional de DB
- requiere redeploy de app para producciÃƒÆ’Ã‚Â³n

ValidaciÃƒÆ’Ã‚Â³n local:

- `npx tsc --noEmit`: OK

### 2026-08-28 - AgrupaciÃƒÆ’Ã‚Â³n operativa del listado de cupones para cargas masivas

Pedido:

- resolver que el listado de cupones en admin no quede eterno e inmanejable despuÃƒÆ’Ã‚Â©s de cargas masivas
- mejorar revisiÃƒÆ’Ã‚Â³n y ediciÃƒÆ’Ã‚Â³n sin cambiar la lÃƒÆ’Ã‚Â³gica de cupones ni de carga masiva

ImplementaciÃƒÆ’Ã‚Â³n:

- el listado de `/admin/cupones` ahora agrupa cupones por descripciÃƒÆ’Ã‚Â³n interna + beneficio + tipo de uso + estado, que es la forma operativa mÃƒÆ’Ã‚Â¡s ÃƒÆ’Ã‚Âºtil para campaÃƒÆ’Ã‚Â±as masivas
- cada grupo muestra cantidad de cupones, usos confirmados, preview de cÃƒÆ’Ã‚Â³digos y estado del grupo
- se agregÃƒÆ’Ã‚Â³ bÃƒÆ’Ã‚Âºsqueda por cÃƒÆ’Ã‚Â³digo, descripciÃƒÆ’Ã‚Â³n o beneficio para encontrar campaÃƒÆ’Ã‚Â±as o cupones puntuales rÃƒÆ’Ã‚Â¡pido
- la ediciÃƒÆ’Ã‚Â³n y eliminaciÃƒÆ’Ã‚Â³n individual siguen disponibles dentro de cada grupo expandido
- no se tocÃƒÆ’Ã‚Â³ la lÃƒÆ’Ã‚Â³gica de creaciÃƒÆ’Ã‚Â³n, validaciÃƒÆ’Ã‚Â³n, usos, popup de bienvenida ni carga masiva de cupones

Archivos tocados:

- `src/features/admin/components/coupons-admin-panel.tsx`
- `docs/codex-contexto-operativo.md`

Impacto:

- cambio solo de UX admin
- sin cambios de schema
- sin impacto adicional de DB
- requiere redeploy de app para producciÃƒÆ’Ã‚Â³n

ValidaciÃƒÆ’Ã‚Â³n local:

- `npx tsc --noEmit`: OK

### 2026-08-29 - Popup de bienvenida visible una vez por sesion hasta capturar email

Pedido:

- cambiar la persistencia visual del popup para que se muestre una vez por sesion mientras la persona no deje su email
- si navega dentro de la misma sesion, no volver a abrirlo
- si vuelve en una sesion nueva sin haber dejado email, volver a mostrarlo
- si ya dejo su email, no volver a mostrarlo en sesiones futuras

Implementacion:

- se elimino la logica anterior de reshow a 30 dias para la apertura visual del popup
- el estado de visualizacion ahora se guarda en `sessionStorage` con una clave exclusiva de sesion
- el email capturado se sigue guardando en `localStorage`, y pasa a ser la condicion persistente que desactiva el popup en visitas futuras
- el popup solo consulta configuracion remota si no hay email guardado y si todavia no fue mostrado en la sesion actual
- se mantuvo intacta la logica de API, captura de lead, cupon editable desde admin, envio de email y success state

Archivos tocados:

- `src/features/marketing/components/welcome-popup.tsx`
- `src/lib/marketing/welcome-popup-copy.ts`
- `docs/codex-contexto-operativo.md`

Impacto:

- cambio de frontend y persistencia cliente
- sin cambios de schema
- sin impacto estructural de DB
- requiere redeploy de app para produccion

Validacion local:

- `npx tsc --noEmit`: OK

### 2026-08-30 - Trazabilidad completa de marketing, recompra y panel admin de atribucion

Pedido:

- registrar como llega cada usuario desde su primera sesion hasta la compra
- guardar categoria macro de origen, plataforma, campana y datos UTM o click ids cuando existan
- conectar popup, captura temprana de email, carrito, checkout y compra confirmada dentro de una misma historia comercial
- medir clientes con recompra y facturacion asociada
- crear una seccion nueva en admin con lectura clara para marketing y exportacion a Excel con filtros base

Implementacion:

- se agrego un modelo nuevo de atribucion compuesto por `marketing_sessions` y `marketing_events`
- `marketing_sessions` guarda primera entrada, referrer, UTM, click ids (`gclid`, `fbclid`, `ttclid`, `msclkid`), clasificacion de categoria/plataforma/canal y vinculacion opcional con email
- `marketing_events` registra hitos operativos del funnel: `SESSION_STARTED`, `POPUP_CAPTURED`, `CART_CAPTURED`, `ORDER_CREATED` y `ORDER_CONFIRMED`
- `orders` y `cart_recovery_leads` ahora referencian `marketingSessionId` y `marketingVisitorId` para no perder continuidad entre home, carrito y compra
- se agrego un tracker cliente global que registra una sesion por browser-session y publica el contexto a `POST /api/marketing/session`
- el popup de bienvenida, la captura de carrito y el checkout ahora mandan tambien el contexto de atribucion al backend
- al crear pedido o confirmar pago, el backend persiste y completa la trazabilidad para poder medir conversion y recompra sin depender solo de herramientas externas
- se agrego `/admin/marketing` con filtros por fecha, categoria, plataforma, busqueda libre y modo solo recompra
- la nueva vista muestra resumen ejecutivo, rendimiento por origen, top de campanas, base accionable de contactos y ultimos pedidos filtrados
- se agrego `/api/admin/export/marketing-attribution` para descargar la base filtrada en formato Excel compatible
- la nueva seccion `marketing` quedo incorporada a permisos y navegacion del panel admin

Archivos tocados:

- `prisma/schema.prisma`
- `prisma/migrations/202608301015_add_marketing_attribution/migration.sql`
- `src/lib/marketing/attribution.ts`
- `src/lib/marketing/client.ts`
- `src/features/marketing/attribution-service.ts`
- `src/features/marketing/admin-analytics.ts`
- `src/app/api/marketing/session/route.ts`
- `src/components/analytics/marketing-session-tracker.tsx`
- `src/components/layout/app-chrome.tsx`
- `src/features/marketing/components/welcome-popup.tsx`
- `src/features/marketing/welcome-popup.ts`
- `src/app/api/cart-recovery/route.ts`
- `src/features/cart/components/cart-page.tsx`
- `src/lib/validations/checkout.ts`
- `src/features/checkout/components/checkout-page.tsx`
- `src/features/orders/services/order-service.ts`
- `src/features/orders/services/mercado-pago-service.ts`
- `src/lib/auth/admin-permissions.ts`
- `src/app/admin/layout.tsx`
- `src/app/admin/marketing/page.tsx`
- `src/app/api/admin/export/marketing-attribution/route.ts`

Impacto:

- requiere deploy de app y migracion en DB
- la migracion es aditiva: crea tablas, enums, indices y foreign keys nuevas, y agrega columnas nuevas en `orders` y `cart_recovery_leads`
- no elimina tablas, no elimina columnas y no reescribe registros existentes
- igual debe tratarse como cambio con riesgo de DB y seguir backup previo obligatorio antes de `prisma migrate deploy`
- no cambia la logica base de confirmacion de pagos de Mercado Pago ni de transferencia, pero si amplia la informacion persistida alrededor del funnel

Validacion local:

- `npx prisma validate`: OK
- `npx prisma generate`: OK
- `npx tsc --noEmit`: OK
- `npm run build`: OK

Comandos seguros recomendados para publicarlo:

```bash
cd /opt/iqkids/web
git status --short
docker compose ps
git branch --show-current
git fetch origin
git log --oneline --decorate --max-count=8 HEAD origin/<rama>
git diff --stat HEAD..origin/<rama>
cp .env.production .env.production.backup-2026-08-30
PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > /root/iqkids-backup-2026-08-30-marketing.dump
git pull origin <rama>
docker compose build app
docker compose run --rm app npx prisma migrate deploy
docker compose up -d app
docker compose ps
docker compose logs --tail=150 app
curl -fsS https://iqkids.com.ar/admin/marketing >/dev/null
```

## 2026-08-31 - Iteracion extra de atribucion multi-touch y export operativa

Objetivo:

- ir mas alla del pedido base de marketing sobre UTM persistente y dejar trazabilidad comercial mas rica para lectura en admin y export de pedidos
- conservar el historial previo a la captura de email para no perder la primera visita anonima cuando el lead se identifica despues
- dar a marketing una lectura util de primer touch, ultimo touch, asistencias y secuencia de impactos sin cambiar la logica comercial ni de checkout

Implementacion:

- se tomo como referencia el enfoque de persistencia first seen / last seen del archivo `UTM PERSIST SNIPPET.docx`, pero se adapto al modelo actual con sesiones y eventos propios
- `ensureMarketingSession` ahora retrovincula al email todas las sesiones anonimas previas del mismo `marketingVisitorId`, preservando la historia completa desde la primera entrada
- el armado de analitica en `admin-analytics` ahora calcula por contacto y por pedido:
  - primer touch y ultimo touch
  - primer touch pago y ultimo touch pago
  - campanas, plataformas y origenes asistidos
  - cantidad de touchpoints y resumen del journey
- el export de pedidos suma columnas de trazabilidad comercial para cruce externo:
  - ultimo origen y ultima UTM
  - primer touch y ultimo touch
  - primer y ultimo touch pago
  - campanas/plataformas/origenes asistidos
  - touchpoints, primer ingreso, ultimo ingreso y journey completo
- la vista `/admin/marketing` ahora expone mejor esta lectura para el equipo de marketing sin depender solo del Excel
- `ordersInclude` y `getOrderDetail` quedaron alineados para soportar estos datos sin romper el admin de pedidos

Archivos ajustados en esta iteracion:

- `src/features/marketing/attribution-service.ts`
- `src/features/marketing/admin-analytics.ts`
- `src/app/api/admin/export/orders/route.ts`
- `src/features/orders/queries.ts`
- `src/app/admin/marketing/page.tsx`

Validacion local:

- `npx tsc --noEmit`: OK
- `npm run build`: OK

Notas operativas:

- el modelo sigue siendo aditivo y no elimina informacion existente
- el valor extra de esta iteracion es que una compra ya no queda atribuida solo a la ultima visita identificada, sino que puede reconstruirse la cadena de impactos anterior si el usuario navego anonimo antes de dejar su email

## 2026-08-31 - Documento operativo para equipo de marketing sobre atribucion

Pedido:

- dejar una documentacion breve, clara y compartible con el equipo sobre como funciona la capa de marketing y trazabilidad

Implementacion:

- se agrego `docs/marketing-atribucion.md`
- el documento explica que se guarda, como se clasifica el origen, como se conectan sesiones anonimas con email, como se interpretan first touch, last touch, assisted campaigns, journey y recompra
- tambien aclara que puede leer el equipo desde `/admin/marketing` y desde los exports

Impacto:

- cambio solo documental
- sin cambios de schema
- sin impacto de DB
- sin deploy obligatorio
## 2026-08-31 - Bandera explicita de captura en home para export de marketing

Pedido:

- que el Excel de marketing distinga claramente quienes pasaron por el estado de email captado en home, mas alla de si despues compraron o no

Implementacion:

- el export de `/api/admin/export/marketing-attribution` ahora suma la columna `Captado en home` con valor `SI/NO`
- tambien suma una columna `Estado de captura` para lectura rapida con estados como `HOME > COMPRA`, `HOME > SIN COMPRA`, `CARRITO > COMPRA`, `CARRITO > SIN COMPRA`, `COMPRA SIN CAPTURA` o `SIN CAPTURA`
- no cambia la logica de atribucion ni de persistencia, solo mejora la lectura operativa para marketing en Excel

Impacto:

- cambio de backend admin y export
- sin cambios de schema
- sin impacto de DB
- requiere redeploy de app si se quiere llevar a produccion
## 2026-08-31 - Excel CRM con bandera persistente de captura en home y mas detalle UTM

Pedido:

- que el Excel de CRM permita ver todos los mails que pasaron por popup home aunque despues compren o cambien de estado
- revisar por que algunos casos reales aparecian sin `Campana final`

Implementacion:

- el export de `/api/admin/export/email-leads` ahora incluye `Captado en home`, `Estado de captura`, `Fecha captura home` y `Fecha captura carrito`
- esa bandera no depende del estado actual del lead: se calcula usando eventos de marketing `POPUP_CAPTURED` y `CART_CAPTURED`, por lo que sigue visible aunque el lead despues pase a checkout o compra
- para el export de atribucion se agregaron `Contenido inicial/final` y `Termino inicial/final`
- esto permite explicar los casos donde `Campana final` queda vacia porque la visita llego con `utm_content` o `utm_term`, pero sin `utm_campaign`

Impacto:

- cambio de backend admin y export
- sin cambios de schema
- sin impacto de DB estructural
- requiere redeploy de app si se quiere llevar a produccion
## 2026-09-05 - Export de marketing orientado a atribución de ventas

Pedido:

- que el equipo de marketing pueda entender en Excel a qué canal y campaña se atribuye cada venta, sin perder el recorrido anterior
- revisar la clasificación de tráfico de Instagram y la legibilidad del historial

Implementación:

- `/admin/marketing` ahora ofrece dos exportaciones: `Ventas atribuidas` (una fila por compra confirmada) y `Contactos y embudo` (una fila por contacto)
- el export de ventas muestra la atribución al crear cada pedido, primer y último touch previos, primer y último touch pago, campañas/plataformas asistidas, puntos de contacto, recorrido resumido, capturas y recompra
- la atribución de cada venta ignora sesiones posteriores al pedido y no permite que un regreso directo reemplace un touch significativo previo
- el export de contactos suma el recorrido resumido y elimina de los eventos la sesión inicial duplicada y los query params técnicos
- `fbclid` ya no clasifica por sí solo una visita como pauta: Meta requiere UTM de medio/fuente pago explícito. La migración corrige los registros históricos de Meta sin señal paga explícita a tráfico orgánico
- ambos Excel neutralizan valores que comiencen con caracteres de fórmula para evitar que una UTM controlada por terceros ejecute fórmulas en planillas

Impacto:

- migración de datos de marketing únicamente; no modifica pedidos, clientes, catálogo ni pagos
- requiere `prisma migrate deploy` y redeploy de la app para producción
## 2026-09-05 - Consola de marketing accionable y navegación admin liviana

Pedido:

- mejorar la lectura de marketing para que una agencia pueda detectar rápidamente canales y campañas a escalar o revisar
- evitar tablas densas y roturas en móvil
- impedir la precarga de módulos admin pesados

Implementación:

- `/admin/marketing` ahora abre por defecto en últimos 30 días y prioriza embudo, facturación atribuida, compras, conversión y recompra
- se reemplazaron tablas horizontales por comparativa visual de canales, campañas que convierten, campañas con tráfico sin compra y tarjetas compactas de ventas recientes
- cada campaña muestra sesiones, capturas, compras, conversión e ingreso; el detalle completo queda disponible al expandir el ranking y en los exports
- se documentó la diferencia entre atribución propia y métricas que requieren gasto real, como CPA y ROAS
- se desactivó el prefetch de Dashboard, Pedidos, Marketing y Emails desde la navegación admin
- se agregaron estados de carga por ruta para Dashboard, Pedidos, Marketing y Emails

Impacto:

- sin cambios de schema ni de operación comercial
- mejora lectura desktop/móvil y reduce consultas anticipadas de rutas pesadas
## 2026-09-05 - Consentimiento explícito para newsletter

Pedido:

- permitir que una persona se suscriba opcionalmente a novedades y lanzamientos desde checkout
- preparar una lista confiable para futuros newsletters sin asumir consentimiento de leads históricos

Implementación:

- se agregó una casilla opcional y discreta en checkout y popup de bienvenida
- el consentimiento se guarda en `newsletter_subscribers` con email único, estado, origen, fecha y versión del texto
- el pedido conserva un snapshot opcional de la decisión (`newsletter_opt_in` y fecha) sin modificar pedidos anteriores
- marcar la casilla crea o reactiva la suscripción dentro de la transacción del checkout; dejarla sin marcar no suscribe ni da de baja a nadie
- `/admin/emails` muestra la cantidad de suscriptos y permite descargar únicamente los contactos con consentimiento activo
- la lista queda aislada de las automatizaciones existentes: `Procesar activos` no envía newsletters

Impacto:

- migración aditiva: crea `newsletter_subscribers` y agrega dos columnas opcionales a `orders`
- sin envío masivo ni cambio sobre leads/pedidos históricos
- antes de activar newsletters se debe implementar el flujo de baja en el email

### 2026-09-05 - Aperturas de email y envio bonificado seguro en recuperacion de carrito

Pedido:

- medir aperturas de emails enviados
- bonificar el envio solo para recuperaciones de carrito de una unica linea de producto y de clientes sin compras confirmadas previas

Implementacion:

- `email_send_logs` registra token individual, contador y primera/ultima apertura; un pixel transparente actualiza esas metricas sin exponer informacion del envio
- el admin de Emails separa aperturas detectadas, clicks y ventas atribuidas; los datos antiguos quedan sin aperturas inventadas
- el envio bonificado se crea solo despues de un email de carrito abandonado entregado con CTA `{{recoveryUrl}}`
- el beneficio tiene token aleatorio propio, vencimiento de 72 horas y queda ligado al email y al snapshot exacto de productos/cantidades del carrito
- checkout vuelve a validar el beneficio en servidor; al crear pedido se consume una unica vez en la misma transaccion
- cambiar el carrito, usar otro email, tener una compra confirmada previa, vencer el token o reusarlo impide el envio bonificado sin afectar las reglas de envio normales
- el uso queda auditado en `cart_recovery_leads.free_shipping_order_id` y en el historial del pedido

Archivos principales:

- `prisma/migrations/202609051600_add_email_open_tracking/migration.sql`
- `prisma/migrations/202609051700_add_cart_recovery_free_shipping_benefit/migration.sql`
- `src/app/api/email/open/[token]/route.ts`
- `src/features/email/automation-service.ts`
- `src/features/cart-recovery/free-shipping-service.ts`
- `src/features/orders/services/order-service.ts`

Impacto:

- requiere deploy con dos migraciones estrictamente aditivas
- no borra ni renombra tablas o columnas, no modifica pedidos historicos y no altera reglas globales de envio
- antes de produccion: backup PostgreSQL, `prisma migrate deploy`, build y prueba manual de un carrito elegible y uno no elegible

### 2026-09-05 - Ajuste de copy de checkout

- se retiro el mensaje sobre compra por debajo del minimo y envio configurado
- las instalaciones nuevas ya no lo cargan desde el seed; las bases existentes lo omiten visualmente y recuperan el copy anterior del checkout
- sin cambios de schema, datos ni reglas de envio

### 2026-09-05 - Suscripcion de newsletter preseleccionada en checkout

- la casilla de novedades, beneficios y lanzamientos inicia marcada y la persona puede desmarcarla antes de crear el pedido
- sin cambios de schema ni migraciones; el snapshot del pedido y la suscripcion resultante conservan el valor final enviado por el checkout

### 2026-09-05 - Conciliacion de conversiones Google y ventas confirmadas

Hallazgo:

- el KPI total de compras confirmadas de la web no es equivalente a conversiones atribuidas por Google Ads; el primero contiene todas las fuentes y el segundo solo conversiones con atribucion de Google
- habia una diferencia adicional: el evento web `purchase` solo se enviaba para `PAID`, aunque la operacion considera `PROOF_UPLOADED` una compra confirmada
- los pagos Mercado Pago confirmados por webhook podian no llegar a GA4 si la persona no regresaba a la pagina de confirmacion

Implementacion:

- `purchase` de navegador ahora incluye `PAID` y `PROOF_UPLOADED`, siempre con `transaction_id` igual al numero publico del pedido
- se captura el `client_id` de GA4 en la sesion de marketing y se agrego soporte opcional de Measurement Protocol para confirmar compras desde servidor despues de un comprobante o webhook
- el envio servidor requiere `GA_MEASUREMENT_PROTOCOL_API_SECRET`; sin esa variable no se envia ningun evento extra ni se modifica el flujo comercial
- browser y servidor usan el mismo `transaction_id` para deduplicacion de GA4
- se documento como comparar el subtotal Google contra la fuente de verdad de IQ Kids

Impacto:

- migracion aditiva: agrega `marketing_sessions.ga_client_id`
- no cambia pedidos, montos, pagos, estados ni reglas de envio
- requiere agregar el secreto privado de Measurement Protocol en el droplet para cubrir confirmaciones sin retorno del navegador

### 2026-09-05 - Revisión general previa a producción

Revisión:

- se revisaron checkout, consentimiento de newsletter, aperturas de email, recuperación de carrito, atribución y envío de conversiones a GA4
- cuatro migraciones nuevas son sólo aditivas: no eliminan, renombran ni reescriben información histórica
- la migración de corrección Meta reclasifica únicamente sesiones históricas mal atribuidas como pauta por `fbclid`; no modifica pedidos, montos, pagos ni estados
- el beneficio de envío bonificado se vuelve a validar y se consume dentro de la transacción que crea el pedido; no puede afectar las reglas generales de envío
- los eventos `purchase` de navegador y servidor usan el mismo `transaction_id` para evitar doble conteo en GA4
- el total confirmado del panel se rotuló como total de todos los canales; la atribución por canal y campaña se consulta por separado

Validación:

- `npx prisma validate` correcto
- `git diff --check` sin errores de espacios; los avisos LF/CRLF son de configuración local de Git y no cambian el contenido
- falta regenerar Prisma Client y ejecutar TypeScript cuando se detenga el proceso local que mantiene bloqueado `query_engine-windows.dll.node`

### 2026-09-05 - Claridad de estados en Emails

- un email capturado en el popup se registra como `WELCOME_CAPTURED`; no es el mismo ciclo que el carrito abandonado
- si no existe una automatización demorada de bienvenida, el panel ahora muestra `Capturado en popup` y `No aplica: popup inmediato` en lugar de `Sin automatización`
- el bloque del admin pasó a llamarse `Capturas y recuperaciones` para separar visualmente la captura inmediata del popup y la demora de los carritos
- al procesar una automatización de carrito antes de la demora configurada, el panel informa los casos todavía en espera y la próxima hora de salida; no los presenta como ausencia de pendientes
- al dejar email en carrito se crea o renueva un ciclo `CAPTURED`; la automatización de carrito calcula su demora desde esa captura
- la demora de un carrito `CAPTURED` queda anclada a `createdAt`, no a `updatedAt`: abrir nuevamente el carrito, cambiar provincia o actualizar productos conserva el horario programado y no vuelve a patear el envío
- para los ciclos existentes, los logs anteriores siguen reconociéndose aunque hayan usado el ancla histórica basada en `updatedAt`; no se reenvían emails ya enviados

### 2026-09-05 - Oferta configurable de envío bonificado

- el envío bonificado deja de otorgarse automáticamente por usar el CTA de recuperación; cada automatización de carrito lo habilita o deshabilita de forma explícita
- cuando está habilitado, el admin define el mensaje que se ve destacado en el email y el CTA debe ser `{{recoveryUrl}}`
- sólo los carritos elegibles reciben envío bonificado y, para evitar doble incentivo, ese email no incluye el cupón configurado; los no elegibles conservan el email normal con cupón
- si el proveedor de email falla antes de aceptar el envío, se revoca el beneficio recién creado; los beneficios usados jamás se modifican
- la migración de transición invalida sólo beneficios pendientes emitidos silenciosamente por la versión previa, preservando los canjeados para auditoría

### 2026-09-07 - Correcciones de checkout y carrito móvil

- quitar un cupón invalida cualquier validación asíncrona todavía en curso, evitando que una respuesta tardía lo vuelva a aplicar
- en móvil, los controles de cantidad y borrar pasan a una fila propia debajo del detalle del producto para que el texto de beneficios no se superponga ni se corte
- un ciclo histórico y un envío previo no bloquean una nueva captura de carrito realizada después de la ventana activa de 24 horas

### 2026-09-08 - Calles numéricas y guía de Marketing

- el checkout acepta calles exclusivamente numéricas o con numeración como `Calle 11`, `11` o `Avenida 9 de Julio`; se conserva la altura como dato separado y no se transforma automáticamente ningún valor ingresado
- si una calle termina en una numeración larga y la altura está vacía, se muestra una sugerencia no bloqueante para que la persona revise el campo Altura; `Calle 11` no dispara esa sugerencia
- se agregó `/admin/marketing/guia`, protegido por el mismo permiso de Marketing y enlazado desde el panel
- la guía se incluye en el bundle de la aplicación para que esté disponible en producción; `docs/marketing-atribucion.md` y el contenido de la guía deben actualizarse dentro de cada cambio funcional de Marketing
- no hay migraciones ni cambios de datos: los pedidos históricos y el contrato de `direccion`/calle y altura se mantienen intactos

### 2026-09-09 - Robustecimiento de eventos Meta

- `ViewContent` suma `contents` y `num_items`; `InitiateCheckout` suma `content_ids`, `content_name`, `content_type` y el detalle de cada producto, además de valor, moneda y cantidad
- una transferencia deja de emitir `Purchase` en navegador al crear el pedido: se emite recién con comprobante cargado (`PROOF_UPLOADED`) o pago Mercado Pago confirmado; CAPI conserva el evento servidor de la confirmación real
- se debe auditar el contenedor `GTM-NGKTHTNF`: el sitio carga Pixel Meta directo y GTM, por lo que no puede haber una segunda etiqueta Meta con el mismo Pixel dentro de GTM
- sin migraciones ni cambios de datos; se requiere verificar cada evento en Meta Test Events después del deploy

### 2026-09-11 - Corte seguro al activar automatizaciones de email

- cada automatizacion registra `activatedAt`; al encenderla solo puede procesar eventos creados desde ese instante
- pausar y volver a activar reinicia el corte; editar una automatizacion ya activa lo conserva
- la migracion fija el corte en el momento del deploy para todas las automatizaciones activas, evitando que cualquier backlog historico pendiente vuelva a enviarse
- no se eliminan pedidos, leads ni logs; el cambio solo excluye eventos anteriores al corte de futuras ejecuciones

### 2026-09-11 - Baja global de emails

- cada email real enviado por automatización o por el popup incluye un enlace individual para dejar de recibir emails
- la baja se guarda por dirección y el proceso la verifica antes de enviar: bloquea carrito abandonado, bienvenida, pedido recibido y post compra
- `/admin/emails` permite cargar una dirección en `Baja manual`; no borra pedidos, leads ni historial comercial
- los casos bloqueados quedan como `SKIPPED` con motivo visible en Auditoría, para poder comprobar que no se llamó al proveedor de correo
- migración estrictamente aditiva: agrega solamente `email_send_logs.unsubscribe_token`; las bajas nuevas usan la tabla existente `newsletter_subscribers`

### 2026-09-15 - Estado de handoff

Release de bajas de email:

- `f2ce55f` (`Add global email unsubscribe controls`) está en `feature/resideño-front` y `origin/feature/resideño-front`
- incluye la migración `202609111000_add_email_unsubscribe_tokens`, que solo agrega `email_send_logs.unsubscribe_token` e índice único; no borra ni reescribe datos existentes
- los emails reales de automatizaciones y popup tienen un enlace individual de baja; los emails de prueba no lo incluyen porque no generan un log ni token real y no deben poder desuscribir por accidente
- `/admin/emails` permite `Baja manual` y `Ver bajas`; este último carga bajo demanda las últimas 100 direcciones con fecha, por lo que no agrega carga al abrir el panel
- una baja bloquea todos los emails automatizados antes de llamar al proveedor y queda auditada como `SKIPPED`; no bloquea envíos de prueba del administrador

Activación segura de automatizaciones:

- crear activa o activar una automatización fija `activatedAt` en ese instante; solo procesa eventos posteriores a ese corte
- una compra realizada antes del corte no recibirá un `POST_PURCHASE` aunque falte menos que la demora configurada; esto evita reenvíos históricos
- pausar y reactivar crea un corte nuevo; editar una automatización que continúa activa preserva su corte

Trabajo local pendiente, no incluido en `f2ce55f` ni listo para deploy junto a bajas de email:

- `src/app/productos/[slug]/page.tsx`: completa parámetros de `ViewContent` de Meta
- `src/features/checkout/components/checkout-page.tsx`: completa parámetros de `InitiateCheckout` de Meta usando subtotal de productos y no el total con envío
- `src/app/checkout/confirmacion/[orderNumber]/page.tsx`: evita `Purchase` de navegador al crear una transferencia; espera comprobante o pago confirmado
- no hay migraciones en este conjunto Meta; requiere build, prueba en Meta Test Events y commit separado antes de publicar

### 2026-09-15 - Preguntas frecuentes administrables

Pedido:

- sumar una página pública `/preguntas-frecuentes` alineada con el diseño de IQ Kids y optimizada para mobile y desktop
- permitir crear, editar, pausar, ordenar y eliminar preguntas desde `/admin/preguntas-frecuentes`
- permitir activar o desactivar toda la sección y mostrar su enlace antes de Contacto solamente cuando esté publicada

Implementación:

- se agregó la tabla `frequently_asked_questions` con pregunta, respuesta, estado, orden y timestamps
- `store_settings.faq_section_enabled` controla la publicación global e inicia en `false`, por lo que el deploy no cambia la navegación pública hasta que el equipo lo decida
- el admin exige al menos una pregunta activa para publicar; si se pausa o elimina la última pregunta activa, la sección se oculta automáticamente
- la página pública usa un acordeón controlado accesible por teclado, con animación breve y una sola respuesta abierta por vez
- el enlace aparece antes de Contacto tanto en desktop como en el menú mobile; con la sección apagada la ruta devuelve 404
- se agregó el permiso admin independiente `faq`
- el encabezado público se compactó para dar protagonismo inmediato a las preguntas
- el cierre visual eliminó anillos, grandes degradados y la línea divisoria del encabezado; toda la página usa una superficie blanca continua con acentos mínimos de marca y el buscador queda visible antes
- se retiraron también las líneas decorativas rosa y amarilla del antetítulo porque podían interpretarse como un indicador; quedó únicamente el texto superior en rosa
- para listas extensas se muestran ocho preguntas inicialmente, con búsqueda sobre pregunta y respuesta, contador, carga progresiva y un solo acordeón abierto por vez
- desde el mismo admin se editan el antetítulo, los dos tramos negro/rosa del título, la descripción y los textos de la tarjeta de ayuda

Archivos principales:

- `prisma/schema.prisma`
- `prisma/migrations/202609151200_add_frequently_asked_questions/migration.sql`
- `src/app/preguntas-frecuentes/page.tsx`
- `src/app/admin/preguntas-frecuentes/page.tsx`
- `src/features/admin/components/faq-admin-panel.tsx`
- `src/features/faq/*`
- `src/app/api/admin/faq/*`
- `src/components/layout/site-header.tsx`

Impacto:

- requiere deploy con una migración estrictamente aditiva: tabla nueva, booleano apagado por defecto y seis campos de texto opcionales
- no toca tablas ni lógica de pedidos, pagos, Mercado Pago, comprobantes, emails, tracking o sincronización
- requiere backup, build de la imagen nueva, `prisma migrate deploy` antes de reemplazar el servicio y smoke test según `docs/deploy-produccion-digitalocean.md`

Corrección local del 16 de septiembre de 2026:

- los seis textos configurables se separaron en `202609161000_add_faq_page_content` para no modificar la migración base después de que ya hubiera sido aplicada localmente
- la migración de textos usa `ADD COLUMN IF NOT EXISTS`; en producción limpia agrega las columnas y en entornos locales adelantados evita colisiones
- activar la sección y guardar textos ahora informan explícitamente si falta el singleton `store_settings.default`, en lugar de devolver un error genérico de Prisma
- el panel usa estados de carga independientes para publicación, textos, formulario de preguntas y eliminación; una operación ya no cambia simultáneamente la etiqueta de otros botones
