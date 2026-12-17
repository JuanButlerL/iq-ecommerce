# PDF de etiquetas al grupo de WhatsApp

A la hora de corte (13 hs, lunes a viernes) manda el PDF de "Etiquetas de hoy" al grupo de despacho,
desde un número de WhatsApp Business común (no API) vinculado como dispositivo.

- **Apps Script EtiquetasPropias** (`apps-script/GrupoWhatsApp.gs`): a las 13 hs arma el mismo PDF que el botón
  "Etiquetas de hoy" y deja el resultado en `?modo=grupo_estado`. La hora y los días se cambian en `GRUPO`.
- **Este programa** (Droplet, Docker aparte de la web): consulta cada 2 minutos desde las 12:55, baja el PDF
  y lo manda al grupo una vez por día. Si a las 14:30 no hay PDF, avisa al grupo para que lo bajen a mano.

No es la API oficial de Meta: si WhatsApp bloquea el número, cae solo ese número. El celular del chip tiene que
abrir WhatsApp al menos cada 14 días para no perder la vinculación.

## 1. Apps Script (una vez)

1. Abrir el proyecto EtiquetasPropias, crear el archivo `GrupoWhatsApp` y pegar `apps-script/GrupoWhatsApp.gs`.
2. En `Impresion.gs`, dentro de `doGet`, debajo de `if (p.modo === 'generar_hoy') ...`, agregar:
   `if (p.modo === 'grupo_estado') return estadoGrupo_();`
3. Implementar > Administrar implementaciones > editar la Web App > Versión: **Nueva versión** > Implementar
   (la URL no cambia).
4. Ejecutar `armarLoteGrupoAhora` (prueba, acepta permisos) y después `instalarTriggerGrupo`.

Ojo: igual que el botón "Etiquetas de hoy", el lote marca esas etiquetas como impresas, así que
"Etiquetas nuevas" después de las 13 hs trae solo las que entraron después del corte.

## 2. Droplet

```bash
cd /opt/iqkids/web && git pull
cd tools/whatsapp-grupo-etiquetas
cp .env.example .env && nano .env            # LOTES_URL y TELEFONO
docker compose build
docker compose run --rm whatsapp-etiquetas node index.mjs vincular
#   -> muestra un código de 8 letras: en el celular, WhatsApp Business > Dispositivos vinculados >
#      Vincular un dispositivo > Vincular con número de teléfono. Al final lista los grupos.
nano .env                                    # GRUPO_ID = id del grupo (termina en @g.us)
docker compose run --rm whatsapp-etiquetas node index.mjs probar   # manda el último PDF marcado [PRUEBA]
docker compose up -d
docker compose logs -f --tail 50
```

Apagar: `docker compose down`. Desvincular: desde el celular, Dispositivos vinculados > "Etiquetas IQ" > Cerrar sesión,
y borrar `datos/auth`.
