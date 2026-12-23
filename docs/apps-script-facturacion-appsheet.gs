/***************************************
 * FACTURA ARCA DESDE LA APPSHEET -> WEB (dic-2026)
 *
 * Botones "Facturar" y "Nota de crédito" de las ventas cargadas a mano en la AppSheet (Eneldo, Green & Co, etc.).
 * Los bots llaman al mismo doPost de los remitos con {accion: 'factura' | 'nota-credito', movementId, actor}.
 * La factura la emite la web (punto de venta 5): acá se juntan cliente y renglones del movimiento, se pide la
 * factura (un movimiento = una factura: pedirla de nuevo devuelve la misma), se guarda el PDF en la carpeta de la
 * app y se agrega la fila DocType "Factura" en movements_docs con el número en Notes.
 * Clave de la API en Propiedades del script: WEB_INVOICE_KEY. Sin ella no hace nada.
 ***************************************/

const WEB_FACTURA = {
  API_URL: 'https://iqkids.com.ar/api/facturas/externa',
  UPLOADED_BY: 'Facturación',
};

const FACTURA_SABORES = { PT0004: 'Maní', PT0005: 'Cacao', PT0006: 'Banana' };

// Condición frente al IVA como la carga la app (accounts.Condicion_IVA) -> la de la web.
function _condicionIvaApp_(texto) {
  const t = String(texto || '').toLowerCase();
  if (!t) return null;
  if (t.indexOf('inscripto') !== -1) return 'RESPONSABLE_INSCRIPTO';
  if (t.indexOf('monotrib') !== -1) return 'MONOTRIBUTO';
  if (t.indexOf('exento') !== -1) return 'EXENTO';
  if (t.indexOf('consumidor') !== -1) return 'CONSUMIDOR_FINAL';
  return null;
}

function facturaDesdeApp_(payload) {
  const movementId = String(payload.movementId || '').trim();
  const actor = String(payload.actor || 'appsheet').trim();
  const key = PropertiesService.getScriptProperties().getProperty('WEB_INVOICE_KEY');
  if (!key) return _json({ ok: false, error: 'MISSING_WEB_INVOICE_KEY' });

  const appSS = SpreadsheetApp.openById(IDS.APP_SS);
  const mv = _findByKeyFlexible(appSS.getSheetByName(APP_SHEETS.MOVEMENTS), movementId, ['ID', 'MovementID']);
  if (!mv) return _json({ ok: false, error: 'MOVEMENT_NOT_FOUND' });
  if (String(_get(mv, ['Tipo']) || '').toUpperCase() !== 'OUT') return _json({ ok: false, error: 'INVALID_TIPO' });

  let body;
  if (payload.accion === 'nota-credito') {
    body = {
      action: 'credit-note', source: 'APPSHEET', externalRef: movementId,
      reason: String(payload.motivo || 'Anulación desde la app').slice(0, 300), createdBy: actor,
    };
  } else {
    const accountId = String(_get(mv, ['IDCuenta', 'AccountID', 'Account']) || '').trim();
    const acc = accountId ? _findByKeyFlexible(appSS.getSheetByName(APP_SHEETS.ACCOUNTS), accountId, ['ID', 'AccountID', 'IDCuenta']) : null;
    const pick = (obj, keys) => (obj ? String(_get(obj, keys) || '').trim() : '');
    const cuit = (pick(acc, ['CUIT']) || pick(mv, ['dni_cuit'])).replace(/\D/g, '');
    const dni = pick(acc, ['DNI']).replace(/\D/g, '');
    const condicion = _condicionIvaApp_(pick(acc, ['Condicion_IVA']));
    // Con CUIT hace falta saber si es inscripto o monotributo (A) o consumidor final (B): no se adivina.
    if (cuit.length === 11 && !condicion) {
      return _json({ ok: false, error: 'Completá la condición frente al IVA del cliente en la app antes de facturar.' });
    }
    const lines = _getLinesFlexible(appSS.getSheetByName(APP_SHEETS.LINES), movementId);
    if (!lines.length) return _json({ ok: false, error: 'NO_LINES' });
    const materialsMap = _buildMaterialsMap_(appSS);
    const plazo = Number(pick(acc, ['PlazoPago']) || 0);
    const calle = [pick(mv, ['entrega_calle']), pick(mv, ['entrega_altura'])].filter(String).join(' ');
    body = {
      action: 'issue', source: 'APPSHEET', externalRef: movementId,
      receiver: {
        name: pick(acc, ['RazonSocial', 'NombreFantasia']) || pick(mv, ['NombreCliente']) || 'Consumidor final',
        taxId: cuit.length === 11 ? cuit : dni,
        taxCondition: cuit.length === 11 ? condicion : null,
        address: pick(acc, ['DomicionFiscal']) || [calle, pick(mv, ['entrega_localidad']), pick(mv, ['entrega_provincia'])].filter(String).join(', '),
      },
      paymentMethod: plazo > 0 ? 'DEFERRED' : null,
      lines: _facturaLineas_(lines, materialsMap),
      createdBy: actor,
    };
  }

  body.key = key;
  const res = UrlFetchApp.fetch(WEB_FACTURA.API_URL, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
  });
  let web = {};
  try { web = JSON.parse(res.getContentText()); } catch (err) { web = { ok: false, error: 'WEB_BAD_RESPONSE ' + res.getResponseCode() }; }
  if (!web.ok) return _json({ ok: false, error: String(web.error || 'WEB_ERROR') });
  if (web.status !== 'AUTHORIZED') return _json({ ok: false, error: 'ARCA: ' + String(web.error || web.status) });

  const esNota = web.kind === 'CREDIT_NOTE';
  const notes = (esNota ? 'Nota de crédito ' : 'Factura ') + web.letter + ' ' + web.numero + ' (CAE ' + web.cae + ')';
  const docsSheet = appSS.getSheetByName(WEB_REMITO.DOCS_SHEET);
  if (!_facturaDocExiste_(docsSheet, movementId, notes)) {
    const pdfRes = UrlFetchApp.fetch(web.pdfUrl, { muteHttpExceptions: true, followRedirects: true });
    if (pdfRes.getResponseCode() !== 200) return _json({ ok: false, error: 'PDF_DOWNLOAD_' + pdfRes.getResponseCode() });
    const docId = 'FAC-' + Utilities.getUuid().replace(/-/g, '');
    const folder = _webRemitoSubfolder_(DriveApp.getFolderById(WEB_REMITO.APP_FOLDER_ID), WEB_REMITO.APP_FILES_SUBFOLDER);
    const fileName = docId + '.File.' + Math.floor(Math.random() * 1000000) + '.pdf';
    folder.createFile(pdfRes.getBlob().setName(fileName));
    _webRemitoAppendRow_(docsSheet, {
      DocID: docId, IdMovimiento: movementId, DocType: 'Factura', Account: '', Format: 'Archivo', Image: '',
      File: WEB_REMITO.APP_FILES_SUBFOLDER + '/' + fileName, Amount: esNota ? -web.totalArs : web.totalArs, Notes: notes,
      UploadedBy: WEB_FACTURA.UPLOADED_BY, UploadedAt: Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm:ss'),
    });
  }
  return _json({ ok: true, status: esNota ? 'CREDIT_NOTE' : 'INVOICED', numero: web.numero, pdfUrl: web.pdfUrl });
}

// Renglones con precio con IVA (como se cargan en la app). Los displays van por display; el Mix desglosado
// (4 barritas de cada sabor) vuelve a ser "Display Mix"; lo demás, barritas sueltas.
function _facturaLineas_(lines, materialsMap) {
  const out = [];
  const sueltas = {};
  lines.forEach((line) => {
    const code = String(_get(line, ['IDMaterial', 'MaterialID']) || '').trim();
    const unidades = Number(_get(line, ['Unidades']) || 0) || Number(_get(line, ['Cantidad']) || 0) * 12;
    const precio = Number(_get(line, ['PrecioUnitario']) || 0);
    if (!code || !unidades) return;
    if (WEB_REMITO_SUELTAS.indexOf(code) !== -1) {
      if (!sueltas[code]) sueltas[code] = { unidades: 0, importe: 0 };
      sueltas[code].unidades += unidades;
      sueltas[code].importe += unidades * precio;
      return;
    }
    const nombre = WEB_REMITO_DISPLAYS[code] || (materialsMap && materialsMap.nameById && materialsMap.nameById[code]) || code;
    if (unidades % 12 === 0) out.push({ description: nombre, quantity: unidades / 12, unitPriceArs: precio * 12 });
    else out.push({ description: nombre + ' (barritas)', quantity: unidades, unitPriceArs: precio });
  });
  const codigos = Object.keys(sueltas);
  const iguales = codigos.length === 3 && codigos.every((c) => sueltas[c].unidades === sueltas[codigos[0]].unidades);
  if (iguales && sueltas[codigos[0]].unidades % 4 === 0) {
    const displays = sueltas[codigos[0]].unidades / 4;
    const importe = codigos.reduce((s, c) => s + sueltas[c].importe, 0);
    out.push({ description: WEB_REMITO_DISPLAYS.PT0007, quantity: displays, unitPriceArs: Math.round((importe / displays) * 100) / 100 });
  } else {
    codigos.forEach((c) => {
      out.push({ description: 'Barrita IQ Kids ' + (FACTURA_SABORES[c] || c), quantity: sueltas[c].unidades, unitPriceArs: sueltas[c].importe / sueltas[c].unidades });
    });
  }
  return out;
}

function _facturaDocExiste_(sheet, movementId, notes) {
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map((h) => String(h).trim());
  const iMov = headers.indexOf('IdMovimiento');
  const iType = headers.indexOf('DocType');
  const iNotes = headers.indexOf('Notes');
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][iMov]).trim() === movementId && String(values[i][iType]).trim() === 'Factura' && String(values[i][iNotes]).trim() === notes) return true;
  }
  return false;
}
