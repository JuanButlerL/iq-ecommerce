// Copia de referencia del archivo RemitoWeb.gs del proyecto Apps Script "Remitos" (planilla "remito" de la AppSheet).
/***************************************
 * REMITO DESDE LA APPSHEET -> WEB (dic-2026)
 *
 * El boton "Generar Remito R" / bot "New Bot" llaman a este doPost (mismas URLs de siempre).
 * El numero ya no sale de config_remitos: lo da la web, con la MISMA serie que los remitos
 * de los pedidos web (Admin > Mayorista > Condiciones > Remitos). El PDF tambien lo arma la web,
 * con el mismo diseno. Aca se:
 *   1) junta destinatario, transporte (remitos_transport) y renglones del movimiento,
 *   2) pide el remito a la web (un movimiento = un numero, para siempre: reintentos no gastan numeros),
 *   3) guarda el PDF en la carpeta de la app (movements_docs_Files_) y agrega la fila
 *      DocType "Remito" en movements_docs con el archivo y "Remito No 0001-..." en Notes,
 *   4) deja remitos_map al dia (VC_Remito_pdf / "Ver Remito R" siguen andando).
 * La clave para hablar con la web va en Propiedades del script: WEB_REMITO_KEY.
 * El doPost viejo (con CAI) quedo renombrado como doPostLegacyCAI_ en Codigo.gs, sin uso.
 ***************************************/

const WEB_REMITO = {
  API_URL: 'https://iqkids.com.ar/api/remitos/app',
  APP_FOLDER_ID: '1jq5ykLEwrhUecuhFOaqiGFQ9h6TaOkG9',
  APP_FILES_SUBFOLDER: 'movements_docs_Files_',
  DOCS_SHEET: 'movements_docs',
  UPLOADED_BY: 'Remitos',
};

// Codigos de la app -> nombre impreso (igual que los remitos de la web).
const WEB_REMITO_DISPLAYS = {
  PT0001: 'Display de barritas IQ Kids Maní',
  PT0002: 'Display de barritas IQ Kids Cacao',
  PT0003: 'Display de barritas IQ Kids Banana',
  PT0007: 'Display de barritas IQ Kids Mix',
};
const WEB_REMITO_SUELTAS = ['PT0004', 'PT0005', 'PT0006']; // barritas sueltas (el Mix desglosado: 4 de cada sabor por display)

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let payload = {};
  try { payload = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { lock.releaseLock(); return _json({ ok: false, error: 'INVALID_JSON' }); }
  const movementId = String(payload.movementId || '').trim();
  const actor = String(payload.actor || 'unknown').trim();
  if (!movementId) { lock.releaseLock(); return _json({ ok: false, error: 'MISSING_MOVEMENT_ID' }); }

  const rSS = SpreadsheetApp.openById(IDS.REMITOS_SS);
  try {
    const appSS = SpreadsheetApp.openById(IDS.APP_SS);
    const mv = _findByKeyFlexible(appSS.getSheetByName(APP_SHEETS.MOVEMENTS), movementId, ['ID', 'MovementID']);
    if (!mv) return _json({ ok: false, error: 'MOVEMENT_NOT_FOUND' });
    const tipo = String(_get(mv, ['Tipo', 'type']) || '').toUpperCase();
    if (tipo !== 'OUT') return _json({ ok: false, error: 'INVALID_TIPO' });

    const mapRow = _findMapRow(rSS, movementId);
    // Ya tiene remito (de la web o uno viejo con CAI): no se emite otro.
    if (mapRow && String(mapRow.Estado).toUpperCase() === 'EMITIDO' && mapRow.PDF_Url) {
      return _json({ ok: true, status: 'ALREADY_EMITTED', remitoNumero: mapRow.RemitoNumero, pdfUrl: mapRow.PDF_Url });
    }

    const lines = _getLinesFlexible(appSS.getSheetByName(APP_SHEETS.LINES), movementId);
    if (!lines.length) return _json({ ok: false, error: 'NO_LINES' });
    const materialsMap = _buildMaterialsMap_(appSS);
    const accountId = String(_get(mv, ['AccountID', 'IDCuenta', 'Account']) || '').trim();
    const acc = accountId ? _findByKeyFlexible(appSS.getSheetByName(APP_SHEETS.ACCOUNTS), accountId, ['AccountID', 'ID', 'IDCuenta']) : null;
    const tr = _getTransport(rSS, movementId);
    const trId = tr ? String(_get(tr, ['TransportistaID']) || '').trim() : '';
    const tp = trId ? _findByKeyFlexible(rSS.getSheetByName('transportistas'), trId, ['TransportistaID', 'ID']) : null;

    const key = PropertiesService.getScriptProperties().getProperty('WEB_REMITO_KEY');
    if (!key) return _json({ ok: false, error: 'MISSING_WEB_REMITO_KEY' });

    const body = _buildWebRemitoPayload_(movementId, mv, acc, tr, tp, lines, materialsMap);
    body.key = key;
    const res = UrlFetchApp.fetch(WEB_REMITO.API_URL, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
    });
    let web = {};
    try { web = JSON.parse(res.getContentText()); } catch (err) { web = { ok: false, error: 'WEB_BAD_RESPONSE ' + res.getResponseCode() }; }
    if (!web.ok) {
      _upsertByKey(rSS.getSheetByName(R_SHEETS.MAP), 'MovementID', movementId, { MovementID: movementId, Estado: 'ERROR', Actor: actor + ' web', LastError: String(web.error || 'WEB_ERROR') });
      return _json({ ok: false, error: 'WEB_ERROR', detail: web.error || '' });
    }

    const remitoNumero = String(web.remitoNumero);
    const notes = 'Remito N\u00ba ' + remitoNumero;
    const emision = new Date();

    // Fila en movements_docs (una sola por numero).
    const docsSheet = appSS.getSheetByName(WEB_REMITO.DOCS_SHEET);
    if (!_webRemitoDocExists_(docsSheet, movementId, notes)) {
      const pdfRes = UrlFetchApp.fetch(web.pdfUrl, { muteHttpExceptions: true, followRedirects: true });
      if (pdfRes.getResponseCode() !== 200) return _json({ ok: false, error: 'PDF_DOWNLOAD_' + pdfRes.getResponseCode() });
      const docId = 'REM-' + Utilities.getUuid().replace(/-/g, '');
      const folder = _webRemitoSubfolder_(DriveApp.getFolderById(WEB_REMITO.APP_FOLDER_ID), WEB_REMITO.APP_FILES_SUBFOLDER);
      const fileName = docId + '.File.' + Math.floor(Math.random() * 1000000) + '.pdf';
      folder.createFile(pdfRes.getBlob().setName(fileName));
      _webRemitoAppendRow_(docsSheet, {
        DocID: docId, IdMovimiento: movementId, DocType: 'Remito', Account: '', Format: 'Archivo', Image: '',
        File: WEB_REMITO.APP_FILES_SUBFOLDER + '/' + fileName, Amount: '', Notes: notes,
        UploadedBy: WEB_REMITO.UPLOADED_BY, UploadedAt: Utilities.formatDate(emision, TZ, 'dd/MM/yyyy HH:mm:ss'),
      });
    }

    _upsertByKey(rSS.getSheetByName(R_SHEETS.MAP), 'MovementID', movementId, {
      MovementID: movementId, PuntoVenta: remitoNumero.split('-')[0], RemitoNumero: remitoNumero, Estado: 'EMITIDO',
      CAI: '', CAI_Vto: '', EmitidoFechaHora: _fmtDateTime(emision), PDF_FileId: '', PDF_Url: web.pdfUrl, Hash: '',
      IdempotencyKey: String(web.id || ''), Actor: actor + ' web', LastError: '',
    });

    return _json({ ok: true, status: 'EMITTED', remitoNumero: remitoNumero, pdfUrl: web.pdfUrl });
  } catch (err) {
    return _json({ ok: false, error: 'EXCEPTION', detail: String((err && err.message) || err) });
  } finally {
    lock.releaseLock();
  }
}

function _buildWebRemitoPayload_(movementId, mv, acc, tr, tp, lines, materialsMap) {
  const pick = (obj, keys) => (obj ? String(_get(obj, keys) || '').trim() : '');
  const name = pick(acc, ['RazonSocial', 'NombreFantasia']) || pick(mv, ['NombreCliente']) || '(sin cliente)';
  const cuit = pick(acc, ['CUIT']) || pick(mv, ['dni_cuit']);
  const dni = pick(acc, ['DNI']);
  const ids = [cuit ? 'CUIT ' + cuit : '', dni && dni !== cuit ? 'DNI ' + dni : ''].filter(String).join(' | ');

  const calle = [pick(mv, ['entrega_calle']) || pick(acc, ['entrega_calle']), pick(mv, ['entrega_altura']) || pick(acc, ['entrega_altura']), pick(mv, ['entrega_piso_departamento']) || pick(acc, ['entrega_piso'])].filter(String).join(' ');
  const localidad = pick(mv, ['entrega_localidad']) || pick(acc, ['entrega_localidad', 'Localidad', 'Ciudad']);
  const cp = pick(mv, ['entrega_codigo_postal']) || pick(acc, ['entrega_CP', 'entrega_codigo_postal']);
  const provincia = pick(mv, ['entrega_provincia']) || pick(acc, ['entrega_provincia', 'Provincia']);
  let address = [calle, localidad ? localidad + (cp ? ' (CP ' + cp + ')' : '') : '', provincia].filter(String).join(', ');
  if (!address) address = pick(mv, ['direccionEntregaPedido']) || pick(acc, ['DireccionEntregaTexto']);

  const modalidad = pick(tr, ['Modalidad']);
  const transportista = pick(tr, ['TransportistaRazon']) || pick(tp, ['RazonSocial']);
  const transportistaCuit = pick(tr, ['TransportistaCUIT']) || pick(tp, ['CUIT']);
  const observaciones = pick(tr, ['Observaciones']) || pick(mv, ['entrega_observaciones']);
  const isExpreso = /expreso/i.test(modalidad) || /expreso/i.test(pick(tp, ['Tipo']));
  let delivery;
  if (isExpreso) {
    // Igual que la web: el paquete va al deposito del expreso y el cliente lo retira ahi.
    const expresoAddress = [
      pick(tp, ['Direccion']), pick(tp, ['Localidad']), pick(tp, ['Provincia']),
      pick(tp, ['CP']) ? 'CP ' + pick(tp, ['CP']) : '', pick(tp, ['Telefono']) ? 'Tel. ' + pick(tp, ['Telefono']) : '',
    ].filter(String).join(', ');
    delivery = {
      title: 'Entrega en expreso. El destinatario retira por depósito.',
      lines: ['Expreso: ' + (transportista || '-') + (transportistaCuit ? ' (CUIT ' + transportistaCuit + ')' : ''), expresoAddress, observaciones].filter(String).slice(0, 4),
    };
  } else {
    const chofer = [pick(tr, ['ChoferNombre']), pick(tr, ['ChoferDNI']) ? 'DNI ' + pick(tr, ['ChoferDNI']) : ''].filter(String).join(' ');
    const vehiculo = [pick(tr, ['Vehiculo']), pick(tr, ['Patente'])].filter(String).join(' ');
    delivery = {
      title: modalidad ? 'Entrega: ' + modalidad + '.' : 'Entrega a cargo de IKIFOODS SRL.',
      lines: [
        transportista ? 'Transporte: ' + transportista + (transportistaCuit ? ' (CUIT ' + transportistaCuit + ')' : '') : '',
        chofer ? 'Chofer: ' + chofer : '',
        vehiculo ? 'Vehículo: ' + vehiculo : '',
        observaciones,
      ].filter(String).slice(0, 4),
    };
  }

  return {
    movementId: movementId,
    reference: 'Movimiento ' + movementId,
    recipient: {
      name: name,
      ids: ids,
      address: address,
      email: pick(mv, ['cuentas_email']) || pick(acc, ['Contacto_Email']),
      phone: pick(mv, ['Telefono']) || pick(acc, ['Contacto_Telefono']),
    },
    delivery: delivery,
    rows: _buildWebRemitoRows_(lines, materialsMap),
  };
}

function _buildWebRemitoRows_(lines, materialsMap) {
  const totals = {};
  const order = [];
  const add = (code, product, units) => {
    if (!totals[code]) { totals[code] = { code: code, product: product, units: 0 }; order.push(code); }
    totals[code].units += units;
  };
  const sueltas = { PT0004: 0, PT0005: 0, PT0006: 0 };

  lines.forEach((line) => {
    const code = String(_get(line, ['IDMaterial', 'MaterialID']) || '').trim();
    const qty = Number(_get(line, ['Cantidad', 'Qty']) || 0);
    if (!code || !qty) return;
    if (WEB_REMITO_SUELTAS.indexOf(code) !== -1) { sueltas[code] += qty; return; }
    const name = WEB_REMITO_DISPLAYS[code] || (materialsMap && materialsMap.nameById && materialsMap.nameById[code]) || code;
    add(code, name, qty);
  });

  // Mix desglosado: cada 4 barritas de cada sabor = 1 display Mix; lo que sobre va como barritas sueltas.
  const mix = Math.floor(Math.min(sueltas.PT0004, sueltas.PT0005, sueltas.PT0006) / 4);
  if (mix > 0) {
    add('PT0007', WEB_REMITO_DISPLAYS.PT0007, mix);
    WEB_REMITO_SUELTAS.forEach((code) => { sueltas[code] -= mix * 4; });
  }
  WEB_REMITO_SUELTAS.forEach((code) => {
    if (sueltas[code] > 0) {
      const name = (materialsMap && materialsMap.nameById && materialsMap.nameById[code]) || code;
      add(code, name + ' (barritas sueltas)', sueltas[code]);
    }
  });

  const sortKey = ['PT0001', 'PT0002', 'PT0003', 'PT0007'];
  return order
    .sort((a, b) => (sortKey.indexOf(a) === -1 ? 99 : sortKey.indexOf(a)) - (sortKey.indexOf(b) === -1 ? 99 : sortKey.indexOf(b)))
    .slice(0, 18)
    .map((code) => totals[code]);
}

function _webRemitoDocExists_(sheet, movementId, notes) {
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return false;
  const headers = values[0].map((h) => String(h).trim());
  const iMov = headers.indexOf('IdMovimiento');
  const iType = headers.indexOf('DocType');
  const iNotes = headers.indexOf('Notes');
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][iMov]).trim() === movementId && String(values[i][iType]).trim() === 'Remito' && String(values[i][iNotes]).trim() === notes) return true;
  }
  return false;
}

function _webRemitoAppendRow_(sheet, obj) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map((h) => String(h).trim());
  sheet.appendRow(headers.map((h) => (Object.prototype.hasOwnProperty.call(obj, h) ? obj[h] : '')));
}

function _webRemitoSubfolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
