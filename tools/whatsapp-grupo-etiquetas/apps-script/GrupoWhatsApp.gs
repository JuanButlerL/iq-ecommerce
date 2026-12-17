/**
 * Lote de etiquetas para el grupo de WhatsApp
 * ---------------------------------------------------------------
 * A la hora de corte arma el mismo PDF que el botón "Etiquetas de hoy"
 * y deja el resultado guardado. El programa del servidor
 * (tools/whatsapp-grupo-etiquetas en el repo de la web) lo consulta con
 *   <URL de la Web App>?token=...&modo=grupo_estado
 * y manda el PDF al grupo.
 *
 * Instalar (una vez):
 *   1. Pegar este archivo en el proyecto EtiquetasPropias.
 *   2. En Impresion.gs, dentro de doGet, debajo de la línea de 'generar_hoy', agregar:
 *        if (p.modo === 'grupo_estado') return estadoGrupo_();
 *   3. Implementar > Administrar implementaciones > editar la Web App > Versión: nueva > Implementar.
 *   4. Ejecutar instalarTriggerGrupo() desde el editor y aceptar permisos.
 *
 * Para probar sin esperar a la hora de corte: ejecutar armarLoteGrupoAhora().
 */

const GRUPO = {
  // Hora de corte (hora Argentina). El lote se arma en los 5 minutos siguientes.
  HORA_CORTE: 13,
  MINUTO_CORTE: 0,
  // Días en que se arma: 1 = lunes ... 6 = sábado, 0 = domingo.
  DIAS: [1, 2, 3, 4, 5],
  // Si después de esta cantidad de minutos desde el corte todavía no se armó, ya no se arma ese día.
  VENTANA_MINUTOS: 60,
  PROP: 'grupo_lote',
};

/** Corre cada 5 minutos; solo hace algo pasada la hora de corte y una vez por día. */
function revisarLoteGrupo() {
  const tz = Session.getScriptTimeZone();
  const ahora = new Date();
  const dia = Number(Utilities.formatDate(ahora, tz, 'u')) % 7; // 'u': 1 = lunes ... 7 = domingo
  if (GRUPO.DIAS.indexOf(dia) === -1) return;

  const minutos = Number(Utilities.formatDate(ahora, tz, 'H')) * 60 + Number(Utilities.formatDate(ahora, tz, 'm'));
  const corte = GRUPO.HORA_CORTE * 60 + GRUPO.MINUTO_CORTE;
  if (minutos < corte || minutos > corte + GRUPO.VENTANA_MINUTOS) return;

  const hoyKey = Utilities.formatDate(ahora, tz, 'yyyy-MM-dd');
  const previo = leerEstadoGrupo_();
  if (previo && previo.fecha === hoyKey) return;

  armarLoteGrupo_(hoyKey);
}

/** Arma el lote ya mismo (para probar). Pisa el de hoy si había uno. */
function armarLoteGrupoAhora() {
  const hoyKey = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  armarLoteGrupo_(hoyKey);
}

function armarLoteGrupo_(hoyKey) {
  const guardar = (estado) => {
    estado.fecha = hoyKey;
    estado.armado = new Date().toISOString();
    PropertiesService.getScriptProperties().setProperty(GRUPO.PROP, JSON.stringify(estado));
    console.log(`Lote grupo ${hoyKey}: ${JSON.stringify(estado)}`);
  };
  // crearLoteEtiquetas es async (pdf-lib); la ejecución espera a que termine la promesa.
  return crearLoteEtiquetas('hoy', LOTES.TOKEN)
    .then((r) => guardar({
      ok: true,
      cantidad: r.cantidad || 0,
      sinEtiqueta: r.sinEtiqueta || [],
      fileId: r.downloadUrl ? (r.downloadUrl.match(/id=([\w-]+)/) || [])[1] : null,
      downloadUrl: r.downloadUrl || null,
    }))
    .catch((err) => guardar({ ok: false, error: String((err && err.message) || err) }));
}

function leerEstadoGrupo_() {
  const raw = PropertiesService.getScriptProperties().getProperty(GRUPO.PROP);
  return raw ? JSON.parse(raw) : null;
}

/** Respuesta JSON para el programa del servidor (?modo=grupo_estado). */
function estadoGrupo_() {
  return ContentService.createTextOutput(JSON.stringify(leerEstadoGrupo_() || {}))
    .setMimeType(ContentService.MimeType.JSON);
}

function instalarTriggerGrupo() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'revisarLoteGrupo')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('revisarLoteGrupo').timeBased().everyMinutes(5).create();
  console.log('Trigger cada 5 minutos instalado.');
}

function desinstalarTriggerGrupo() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'revisarLoteGrupo')
    .forEach(t => ScriptApp.deleteTrigger(t));
  console.log('Trigger quitado.');
}
