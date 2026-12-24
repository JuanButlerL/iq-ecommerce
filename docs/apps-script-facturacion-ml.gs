// ====== FACTURACIÓN ELECTRÓNICA (ARCA) DE VENTAS ML ======
//
// Pedido de Nico (22/12/2026): una factura por venta, automática, con el DNI o CUIT del comprador.
// La factura la emite la web (iqkids.com.ar, punto de venta 5); este bloque se la pide por cada venta
// (un movimiento del ERP = una venta, con todos los pedidos del pack), guarda el PDF en movements_docs
// como "Factura" y lo sube a la venta en Mercado Libre. Si la venta se cancela después, pide la nota de crédito.
//
// Se prende y se apaga desde la web (Admin > Facturación): en cada corrida le pregunta a la web si está prendida y
// desde cuándo factura. Sólo necesita la propiedad del script WEB_INVOICE_KEY (clave de la API de facturas).
// Opcional: WEB_BASE_URL (por defecto https://iqkids.com.ar).

const FACT_ML_COL_NUMERO = 'Factura';
const FACT_ML_COL_URL = 'Factura URL';
const FACT_ML_COL_ESTADO = 'Factura Estado';
const FACT_ML_MAX_POR_CORRIDA = 15;

function configFacturacionML_() {
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('WEB_INVOICE_KEY');
  if (!key) return null;
  const baseUrl = (props.getProperty('WEB_BASE_URL') || 'https://iqkids.com.ar').replace(/\/$/, '');
  let estado = null;
  try {
    const resp = UrlFetchApp.fetch(baseUrl + '/api/facturas/externa', {
      method: 'get',
      headers: { 'x-invoice-key': key },
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) return null;
    estado = JSON.parse(resp.getContentText());
  } catch (e) {
    return null;
  }
  if (!estado || !estado.enabled || !estado.since) return null;
  const fecha = new Date(estado.since);
  if (isNaN(fecha.getTime())) return null;
  return { key: key, desde: fecha, baseUrl: baseUrl };
}

function llamarApiFacturasML_(config, cuerpo) {
  cuerpo.key = config.key;
  const resp = UrlFetchApp.fetch(config.baseUrl + '/api/facturas/externa', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(cuerpo),
    muteHttpExceptions: true
  });
  let data = null;
  try { data = JSON.parse(resp.getContentText()); } catch (e) { /* respuesta no JSON */ }
  if (!data) throw new Error('API de facturas HTTP ' + resp.getResponseCode() + ': ' + resp.getContentText().substring(0, 200));
  return data;
}

// Datos fiscales del comprador. ML los devuelve en dos formatos según la versión: se aceptan los dos.
function datosFiscalesCompradorML_(orderId) {
  const vacio = { name: '', taxId: '', taxCondition: null, address: '' };
  let data;
  try {
    data = mlApiGetConHeaders_('/orders/' + orderId + '/billing_info', { 'x-version': '2' });
  } catch (err) {
    try { data = mlApiGet('/orders/' + orderId + '/billing_info'); } catch (err2) { Logger.log('Sin datos fiscales para ' + orderId + ': ' + err2); return vacio; }
  }
  const info = (data && data.buyer && data.buyer.billing_info) || (data && data.billing_info) || {};
  const extra = {};
  (info.additional_info || []).forEach(function (a) { extra[a.type] = a.value; });

  const ident = info.identification || {};
  const tipoDoc = String(ident.type || info.doc_type || '').toUpperCase();
  const numero = String(ident.number || info.doc_number || '').replace(/\D/g, '');
  const contribuyente = String(
    (info.taxes && info.taxes.taxpayer_type && (info.taxes.taxpayer_type.description || info.taxes.taxpayer_type.id)) ||
    extra.TAXPAYER_TYPE_ID || ''
  ).toLowerCase();

  let condicion = null;
  if (tipoDoc === 'CUIT' || numero.length === 11) {
    if (contribuyente.indexOf('inscripto') !== -1) condicion = 'RESPONSABLE_INSCRIPTO';
    else if (contribuyente.indexOf('monotrib') !== -1) condicion = 'MONOTRIBUTO';
    else if (contribuyente.indexOf('exento') !== -1) condicion = 'EXENTO';
  }

  const razonSocial = info.business_name || extra.BUSINESS_NAME || '';
  const nombre = [info.name || extra.FIRST_NAME || '', info.last_name || extra.LAST_NAME || ''].join(' ').trim();
  const dir = info.address || {};
  const direccion = [
    [dir.street_name || extra.STREET_NAME || '', dir.street_number || extra.STREET_NUMBER || ''].join(' ').trim(),
    dir.city_name || extra.CITY_NAME || '',
    (dir.state && dir.state.name) || extra.STATE_NAME || ''
  ].filter(String).join(', ');

  return {
    name: (condicion && razonSocial) || nombre || razonSocial,
    taxId: numero,
    taxCondition: condicion,
    address: direccion
  };
}

// Guarda el PDF en la carpeta de documentos del ERP y agrega la fila "Factura" a movements_docs.
function guardarFacturaEnERP_(idMovement, factura, blob) {
  const docId = generarIdEstableERP_(idMovement + ':factura:' + factura.id);
  const nombre = docId + '.File.000000.pdf';
  const carpeta = DriveApp.getFolderById(ERP_CARPETA_DOCS_ID);
  if (!carpeta.getFilesByName(nombre).hasNext()) {
    blob.setName(nombre);
    carpeta.createFile(blob);
  }
  const hojaDocs = SpreadsheetApp.openById(ERP_SPREADSHEET_ID).getSheetByName(ERP_HOJA_MOVEMENTS_DOCS);
  const ids = hojaDocs.getRange(2, 1, Math.max(1, hojaDocs.getLastRow() - 1), 1).getValues().map(function (r) { return String(r[0]); });
  if (ids.indexOf(docId) !== -1) return;
  const tipo = factura.kind === 'CREDIT_NOTE' ? 'Nota de crédito ' : 'Factura ';
  hojaDocs.appendRow([
    docId, idMovement, 'Factura', '', 'Archivo', '', 'movements_docs_Files_/' + nombre,
    factura.kind === 'CREDIT_NOTE' ? -factura.totalArs : factura.totalArs,
    tipo + factura.letter + ' ' + factura.numero + ' (automática, CAE ' + factura.cae + ')',
    'Mercado Libre', new Date()
  ]);
}

// Sube la factura a la venta en Mercado Libre (un PDF por venta). Si falla no frena nada: queda anotado.
function subirFacturaAML_(numeroVenta, blob) {
  const id = String(numeroVenta || '').replace(/\D/g, '');
  if (!id) return 'sin número de venta';
  function subir(token) {
    return UrlFetchApp.fetch(ML_API_BASE + '/packs/' + id + '/fiscal_documents', {
      method: 'post',
      headers: { Authorization: 'Bearer ' + token },
      payload: { fiscal_document: blob.setContentType('application/pdf') },
      muteHttpExceptions: true
    });
  }
  let resp = subir(getValidAccessToken());
  if (resp.getResponseCode() === 401) resp = subir(refreshAccessToken());
  const code = resp.getResponseCode();
  if (code >= 200 && code < 300) return '';
  return 'ML HTTP ' + code + ': ' + resp.getContentText().substring(0, 150);
}

function descargarPdfFacturaML_(url) {
  const resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) throw new Error('No se pudo bajar el PDF de la factura: HTTP ' + resp.getResponseCode());
  return resp.getBlob();
}

// Pedido de factura de una venta (filas pagas del mismo movimiento): comprador, renglones y total.
function armarPedidoFacturaML_(datos, idx, filas, idMovement, accion) {
  const primera = datos[filas[0]];
  const filasPagas = filas.filter(function (f) { return String(datos[f][idx['Estado']]) === 'paid'; });
  const comprador = datosFiscalesCompradorML_(idPedidoML_(datos[filasPagas[0]][idx['ID Pedido']]));
  if (!comprador.name) comprador.name = String(primera[idx['Cliente']] || '');
  if (!comprador.address) {
    comprador.address = [
      [primera[idx['Calle']], primera[idx['Altura']]].filter(String).join(' '),
      primera[idx['Localidad']], primera[idx['Provincia']]
    ].filter(String).join(', ');
  }
  const lineas = filasPagas.map(function (f) {
    return {
      description: String(datos[f][idx['Producto(s)']] || 'Barritas IQ Kids'),
      quantity: Number(datos[f][idx['Cantidad']]) || 1,
      unitPriceArs: Number(datos[f][idx['Precio Unitario']]) || 0
    };
  });
  const total = filasPagas.reduce(function (s, f) { return s + (Number(datos[f][idx['Total']]) || 0); }, 0);
  return {
    action: accion, source: 'MERCADO_LIBRE', externalRef: idMovement, receiver: comprador,
    paymentMethod: 'MERCADO_PAGO', lines: lineas, totalArs: total, createdBy: 'ml-script'
  };
}

function facturarVentasML() {
  const config = configFacturacionML_();
  if (!config) return;
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  const colNumero = asegurarColumnaEnHoja(hoja, FACT_ML_COL_NUMERO);
  const colUrl = asegurarColumnaEnHoja(hoja, FACT_ML_COL_URL);
  const colEstado = asegurarColumnaEnHoja(hoja, FACT_ML_COL_ESTADO);
  const datos = hoja.getDataRange().getValues();
  const idx = {};
  datos[0].forEach(function (h, i) { idx[String(h)] = i; });

  // Ventas = filas agrupadas por movimiento del ERP.
  const ventas = {};
  for (let f = 1; f < datos.length; f++) {
    const fila = datos[f];
    const idMovement = String(fila[idx['ID Movement ERP']] || '');
    if (!idMovement) continue;
    const fecha = fila[idx['Fecha']];
    if (!(fecha instanceof Date) || fecha < config.desde) continue;
    if (!ventas[idMovement]) ventas[idMovement] = [];
    ventas[idMovement].push(f);
  }

  let procesadas = 0;
  Object.keys(ventas).forEach(function (idMovement) {
    if (procesadas >= FACT_ML_MAX_POR_CORRIDA || !hayTiempoParaContinuarML_(40000)) return;
    const filas = ventas[idMovement];
    const primera = datos[filas[0]];
    const numero = String(primera[colNumero] || '');
    const estado = String(primera[colEstado] || '');
    const todasCanceladas = filas.every(function (f) { return String(datos[f][idx['Estado']]) === 'cancelled'; });
    const algunaPaga = filas.some(function (f) { return String(datos[f][idx['Estado']]) === 'paid'; });

    try {
      // Venta cancelada con factura emitida: nota de crédito.
      if (numero && todasCanceladas && estado.indexOf('NC') === -1) {
        procesadas++;
        const nc = llamarApiFacturasML_(config, {
          action: 'credit-note', source: 'MERCADO_LIBRE', externalRef: idMovement,
          reason: 'Venta cancelada en Mercado Libre', createdBy: 'ml-script'
        });
        if (nc.ok && nc.status === 'AUTHORIZED') {
          guardarFacturaEnERP_(idMovement, nc, descargarPdfFacturaML_(nc.pdfUrl));
          filas.forEach(function (f) { hoja.getRange(f + 1, colEstado + 1).setValue('Anulada con NC ' + nc.letter + ' ' + nc.numero); });
        } else {
          filas.forEach(function (f) { hoja.getRange(f + 1, colEstado + 1).setValue('Error NC: ' + (nc.error || nc.status)); });
        }
        return;
      }
      if (numero || !algunaPaga) return;
      if (estado.indexOf('Error') === 0 && estado.indexOf('reintentar') === -1) return; // errores de datos: se revisan a mano
      if (estado.indexOf('Tierra del Fuego') === 0) return;
      // Tierra del Fuego es Área Aduanera Especial: lleva factura E de exportación, no A ni B (por ahora a mano).
      if (/tierra del fuego/i.test(String(primera[idx['Provincia']] || ''))) {
        filas.forEach(function (f) { hoja.getRange(f + 1, colEstado + 1).setValue('Tierra del Fuego: va con factura E (a mano por ahora)'); });
        return;
      }

      procesadas++;
      const factura = llamarApiFacturasML_(config, armarPedidoFacturaML_(datos, idx, filas, idMovement, 'issue'));
      if (!factura.ok || factura.status !== 'AUTHORIZED') {
        const motivo = factura.error || factura.status;
        // Caídas de ARCA: la web reintenta sola y acá se vuelve a preguntar en la próxima corrida.
        const reintentar = factura.retry || (factura.ok && factura.status !== 'ERROR') ? ' (reintentar)' : '';
        filas.forEach(function (f) { hoja.getRange(f + 1, colEstado + 1).setValue('Error: ' + motivo + reintentar); });
        return;
      }

      const blob = descargarPdfFacturaML_(factura.pdfUrl);
      guardarFacturaEnERP_(idMovement, factura, blob.copyBlob());
      const errorSubida = subirFacturaAML_(primera[idx[COL_NUMERO_VENTA_ML]], blob.copyBlob().setName('factura-' + factura.numero + '.pdf'));
      filas.forEach(function (f) {
        hoja.getRange(f + 1, colNumero + 1).setValue(factura.letter + ' ' + factura.numero);
        hoja.getRange(f + 1, colUrl + 1).setValue(factura.pdfUrl);
        hoja.getRange(f + 1, colEstado + 1).setValue(errorSubida ? 'Emitida; no se subió a ML: ' + errorSubida : 'Emitida y subida a ML');
      });
      SpreadsheetApp.flush();
    } catch (err) {
      console.error('Facturación ML ' + idMovement + ': ' + err);
      filas.forEach(function (f) { hoja.getRange(f + 1, colEstado + 1).setValue('Error: ' + String(err).substring(0, 150) + ' (reintentar)'); });
    }
  });
}

// Prueba de solo lectura: muestra en el registro los datos fiscales que devuelve ML para las últimas ventas.
function TEST_datosFiscalesML() {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  const datos = hoja.getDataRange().getValues();
  const col = datos[0].indexOf('ID Pedido');
  for (let f = datos.length - 1; f >= Math.max(1, datos.length - 8); f--) {
    const id = idPedidoML_(datos[f][col]);
    let crudo = '';
    try { crudo = JSON.stringify(mlApiGetConHeaders_('/orders/' + id + '/billing_info', { 'x-version': '2' })).substring(0, 700); } catch (e) { crudo = String(e); }
    Logger.log(id + ' => ' + JSON.stringify(datosFiscalesCompradorML_(id)) + '\n   crudo: ' + crudo);
  }
}

// Simulación (no emite nada): arma la factura de las últimas ventas pagas y muestra en el registro qué saldría.
function TEST_simularFacturasML() {
  const key = PropertiesService.getScriptProperties().getProperty('WEB_INVOICE_KEY');
  if (!key) throw new Error('Falta WEB_INVOICE_KEY');
  const config = { key: key, baseUrl: (PropertiesService.getScriptProperties().getProperty('WEB_BASE_URL') || 'https://iqkids.com.ar').replace(/\/$/, '') };
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  const datos = hoja.getDataRange().getValues();
  const idx = {};
  datos[0].forEach(function (h, i) { idx[String(h)] = i; });
  const ventas = {};
  const orden = [];
  for (let f = datos.length - 1; f >= 1 && orden.length < 15; f--) {
    const idMovement = String(datos[f][idx['ID Movement ERP']] || '');
    if (!idMovement || String(datos[f][idx['Estado']]) !== 'paid') continue;
    if (!ventas[idMovement]) { ventas[idMovement] = []; orden.push(idMovement); }
    ventas[idMovement].push(f);
  }
  orden.forEach(function (idMovement) {
    const cuerpo = armarPedidoFacturaML_(datos, idx, ventas[idMovement], idMovement, 'preview');
    const p = llamarApiFacturasML_(config, cuerpo);
    const venta = datos[ventas[idMovement][0]][idx[COL_NUMERO_VENTA_ML]];
    if (!p.ok) { Logger.log(idMovement + ' venta ' + venta + ' => NO: ' + p.error); return; }
    Logger.log(idMovement + ' venta ' + venta + ' => Factura ' + p.letter + ' a ' + p.receiverName + ' [' + p.docType + ' ' + p.docNumber + ', ' + p.ivaCondition + ', ' + p.conditionSource + '] total $' + p.total + ' | ' + p.lines.map(function (l) { return l.quantity + ' x ' + l.description + ' $' + l.unitPriceArs; }).join(' ; '));
  });
}
