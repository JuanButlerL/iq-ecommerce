# Deploy: respuesta automática del número de avisos de WhatsApp

Rama `feat/whatsapp-autoreply-api` (sin deployar).

## Qué hace

Cuando alguien le escribe al número de avisos **+54 9 11 7651-2762** (Cloud API, phone number ID `1210396342161310`, WABA `2823715747991529`), el webhook `/api/whatsapp/webhook` le contesta una sola vez cada 24 h:

> ¡Hola! Este número solo envía avisos y no recibe consultas. Escribile a Nico acá: https://wa.me/5491173933235

- Responde solo a mensajes entrantes sueltos (`field = messages` con `value.messages`). No responde a estados, ecos (`smb_message_echoes`), reacciones ni mensajes de sistema. Tampoco a respuestas a nuestras plantillas: botones (`button`), listas, botones interactivos y Flows (`interactive`), pedidos (`order`) ni mensajes que citan uno nuestro (con `context`).
- No toca ningún envío. La encuesta (plantilla `encuestas_clientes_spanish`, que se contesta en un Google Form por botón URL), los envíos masivos y `pedido_despachado` siguen saliendo igual. El cambio solo actúa sobre los mensajes que llegan.
- Nunca responde por el número de Nico (`1067901893077644`), aunque se lo configure por error.
- Las respuestas quedan en `whatsapp_webhook_events` con `field = 'autoreply_sent'` y `payload.wa_id`. Esas filas sirven para el límite de 24 h. Si Meta falla, la fila queda `FAILED` con el error y el próximo mensaje de esa persona vuelve a intentar.
- Si falla el envío o la base, se loguea `[whatsapp] respuesta automatica ...` y el webhook igual responde 200.
- Código: `src/features/whatsapp/autoreply-service.ts`, llamado desde `webhook-service.ts`. Tests: `node --test tests/whatsapp-autoreply.test.cjs`.

## Variables de entorno (en el `.env` del Droplet)

| Variable | Valor |
|---|---|
| `WHATSAPP_AUTOREPLY_ACCESS_TOKEN` | Token permanente de usuario del sistema con `whatsapp_business_messaging` sobre la WABA `2823715747991529`. Puede ser el mismo `WA_TOKEN` del Apps Script de envíos. **Sin este token no responde nada.** |
| `WHATSAPP_AUTOREPLY_PHONE_NUMBER_ID` | Opcional. Por defecto `1210396342161310`. |

Si el `docker-compose.yml` del Droplet enumera las variables en `environment:` en lugar de usar `env_file`, hay que agregar las dos ahí también.

**Sin migración**: reutiliza la tabla `whatsapp_webhook_events`.

## Requisito en Meta (sin esto el webhook no recibe nada de ese número)

Al 16/12/2026, la WABA `2823715747991529` **no está suscrita** a la app `bot_ia_iqkids`. Solo lo está la WABA de Nico, `912789491386699`. Hasta que se suscriba, los mensajes al número de avisos no llegan a la web.

- Para suscribirla: `POST /2823715747991529/subscribed_apps`, o la herramienta "subscribe webhook" del MCP de WhatsApp.
- Al suscribirla, también llegan al webhook los estados (enviado, entregado, leído) de los envíos masivos del Apps Script. Se guardan en `whatsapp_webhook_events`: en una campaña grande son muchas filas, y el disco del Droplet es chico.

## Pasos

1. Backup y preflight como siempre (`docs/deploy-produccion-digitalocean.md`).
2. Agregar `WHATSAPP_AUTOREPLY_ACCESS_TOKEN` al `.env` del Droplet.
3. Checkout del commit, build y `up` (no hace falta `migrate deploy`).
4. Suscribir la WABA `2823715747991529` a `bot_ia_iqkids`.
5. Prueba: escribirle al +54 9 11 7651-2762 desde un celular. Tiene que llegar la respuesta una sola vez y aparecer una fila `autoreply_sent` en estado `PROCESSED`.

Para apagarla, vaciar `WHATSAPP_AUTOREPLY_ACCESS_TOKEN` y reiniciar `app`.
