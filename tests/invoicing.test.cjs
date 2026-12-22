const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Loads a real module with its imports stubbed: no network, env or database.
function load(file, imports = {}) {
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, Error, JSON, Intl, Buffer, Number, Math, String, Date, console, require(name) {
    if (!(name in imports)) throw new Error(`Forbidden import: ${name}`);
    return imports[name];
  } });
  return exports;
}

const rules = load('src/features/invoicing/rules.ts');
const xml = load('src/features/invoicing/arca/xml.ts');

test('responsable inscripto and monotributo get factura A with their IVA condition', () => {
  const ri = rules.resolveReceiver('RESPONSABLE_INSCRIPTO', '30-71543538-8');
  assert.equal(ri.letter, 'A');
  assert.equal(ri.cbteType, 1);
  assert.equal(ri.docType, 80);
  assert.equal(ri.ivaConditionId, 1);
  const mono = rules.resolveReceiver('MONOTRIBUTO', '20310612562');
  assert.equal(mono.letter, 'A');
  assert.equal(mono.ivaConditionId, 6);
});

test('factura A without a valid CUIT is refused', () => {
  assert.throws(() => rules.resolveReceiver('RESPONSABLE_INSCRIPTO', '12345678'));
});

test('retail buyer is consumidor final with DNI, or unidentified without one', () => {
  const withDni = rules.resolveReceiver(null, '30.123.456');
  assert.equal(withDni.letter, 'B');
  assert.equal(withDni.cbteType, 6);
  assert.equal(withDni.docType, 96);
  assert.equal(withDni.docNumber, '30123456');
  assert.equal(withDni.ivaConditionId, 5);
  const none = rules.resolveReceiver(undefined, '');
  assert.equal(none.docType, 99);
  assert.equal(none.docNumber, '0');
  assert.equal(rules.resolveReceiver('EXENTO', '30718938305').ivaConditionId, 4);
});

test('IVA included split always adds up to the total', () => {
  for (const total of [26000, 1, 99999, 123457, 35990]) {
    const { net, iva } = rules.splitIvaIncluded(total);
    assert.equal(Math.round((net + iva) * 100), total * 100);
    assert.ok(Math.abs(net * 0.21 - iva) < 0.02);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(rules.splitIvaIncluded(26000))), { total: 26000, net: 21487.6, iva: 4512.4 });
});

test('order lines add shipping and close the gap with a discount line', () => {
  const lines = rules.buildOrderLines({
    totalArs: 30000,
    shippingArs: 5000,
    items: [{ productNameSnapshot: 'Display Maní', quantity: 2, unitPriceArs: 14000, lineTotalArs: 28000, freeUnits: 0 }],
  });
  assert.equal(lines.length, 3);
  assert.equal(lines[1].description, 'Envío');
  assert.equal(lines[2].totalArs, -3000);
  assert.equal(lines.reduce((sum, line) => sum + line.totalArs, 0), 30000);
});

test('credit note type matches the invoice letter', () => {
  assert.equal(rules.creditNoteTypeFor(1), 3);
  assert.equal(rules.creditNoteTypeFor(6), 8);
  assert.throws(() => rules.creditNoteTypeFor(11));
});

test('ARCA date is Argentina local date', () => {
  // 01:30 UTC on Dec 23 is still Dec 22 in Buenos Aires.
  assert.equal(rules.arcaDate(new Date('2026-12-23T01:30:00Z')), '20261222');
});

test('QR payload follows the ARCA spec', () => {
  const url = rules.buildQrUrl({ cbteDate: '20261222', cuit: '30718938305', pointOfSale: 5, cbteType: 6, number: 1, total: 26000, docType: 99, docNumber: '0', cae: '86511245006831' });
  assert.ok(url.startsWith('https://www.afip.gob.ar/fe/qr/?p='));
  const payload = JSON.parse(Buffer.from(url.split('?p=')[1], 'base64').toString());
  assert.equal(payload.fecha, '2026-12-22');
  assert.equal(payload.cuit, 30718938305);
  assert.equal(payload.tipoCodAut, 'E');
  assert.equal(payload.codAut, 86511245006831);
});

test('ARCA XML helpers read results, errors and observations', () => {
  const ok = '<soap:Body><FECAESolicitarResponse><FECAESolicitarResult><FECAEDetResponse><Resultado>A</Resultado><CAE>86511245006831</CAE><CAEFchVto>20270101</CAEFchVto></FECAEDetResponse></FECAESolicitarResult></FECAESolicitarResponse></soap:Body>';
  assert.equal(xml.tagValue(ok, 'CAE'), '86511245006831');
  const rejected = '<Errors><Err><Code>10246</Code><Msg>Falta CondicionIVAReceptorId &amp; otros</Msg></Err></Errors>';
  assert.deepEqual(JSON.parse(JSON.stringify(xml.codeMessages(rejected, 'Errors', 'Err'))), [{ code: 10246, message: 'Falta CondicionIVAReceptorId & otros' }]);
});

const words = load('src/features/invoicing/amount-words.ts');

test('amount in words reads like a check', () => {
  assert.equal(words.amountInWords(30000), 'Son pesos treinta mil con 00/100');
  assert.equal(words.amountInWords(21487.6), 'Son pesos veintiún mil cuatrocientos ochenta y siete con 60/100');
  assert.equal(words.amountInWords(1100), 'Son pesos mil cien con 00/100');
  assert.equal(words.amountInWords(1001000), 'Son pesos un millón mil con 00/100');
  assert.equal(words.amountInWords(2516.15), 'Son pesos dos mil quinientos dieciséis con 15/100');
});
