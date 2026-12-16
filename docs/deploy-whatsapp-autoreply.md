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

## Estado al 16/12/2026 21:47

- `WHATSAPP_AUTOREPLY_ACCESS_TOKEN` ya está en `/opt/iqkids/web/.env.production`: el mismo token del Apps Script de la encuesta, una sola línea, sin CR. Backup en `.env.production.bak-20261216-2147`. `docker-compose.yml` la carga con `env_file`. El contenedor actual no la usa hasta el deploy.
- Producción está en `14dcb47` (= `origin/main`). La rama sale de ahí, así que el merge a main es fast-forward.

## Runbook 6 AM (en el Droplet, `ssh iqkids-prod`)

```bash
cd /opt/iqkids/web
git fetch origin
git log --oneline -1                                  # esperado: 14dcb47
git diff --stat HEAD..origin/feat/whatsapp-autoreply-api
git checkout --detach origin/feat/whatsapp-autoreply-api
docker compose build app
docker compose up -d app
docker compose ps
docker compose logs --tail=100 app
curl -fsSI https://iqkids.com.ar | head -1
```

Sin migración y sin backup de base obligatorio (no cambia el schema).

### Suscribir la cuenta del número de avisos a bot_ia_iqkids

```bash
cd /opt/iqkids/web
T=$(grep '^WHATSAPP_AUTOREPLY_ACCESS_TOKEN=' .env.production | cut -d= -f2- | tr -d '"')
curl -s -X POST -H "Authorization: Bearer $T" https://graph.facebook.com/v25.0/2823715747991529/subscribed_apps; echo
curl -s -H "Authorization: Bearer $T" https://graph.facebook.com/v25.0/2823715747991529/subscribed_apps; echo   # debe listar bot_ia_iqkids
unset T
```

Si el POST da error de permisos (el token no tiene `whatsapp_business_management`), suscribir con la herramienta "subscribe webhook" del MCP de WhatsApp o desde la configuración de la app en Meta.

### Prueba

1. Desde un celular, escribirle "hola" al +54 9 11 7651-2762. Tiene que llegar la respuesta con el link a Nico. Un segundo mensaje no tiene que responderse.
2. En la base:

```bash
docker compose exec -T postgres psql -U postgres -d postgres -c "SELECT created_at, processing_status, payload->>'wa_id' AS wa_id, error_message FROM whatsapp_webhook_events WHERE field='autoreply_sent' ORDER BY created_at DESC LIMIT 5;"
docker compose logs --since=10m app | grep -i whatsapp
```

### Rollback

- Apagar solo la respuesta: borrar la línea `WHATSAPP_AUTOREPLY_ACCESS_TOKEN` de `.env.production` (o restaurar `.env.production.bak-20261216-2147`) y correr `docker compose up -d app`.
- Volver el código: `git checkout --detach 14dcb47 && docker compose build app && docker compose up -d app`.
- Desuscribir la cuenta: `curl -s -X DELETE -H "Authorization: Bearer $T" https://graph.facebook.com/v25.0/2823715747991529/subscribed_apps`.

### Después del deploy

Mergear a main (fast-forward) y pushear: `git switch main && git pull && git merge --ff-only feat/whatsapp-autoreply-api && git push origin main`.
