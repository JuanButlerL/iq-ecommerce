const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, imports = {}) {
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, Error, console, Number, Math, Set, require(name) {
    if (!(name in imports)) throw new Error(`Forbidden import: ${name}`);
    return imports[name];
  } });
  return exports;
}

const pricing = load('src/features/wholesale/pricing.ts');
const { wholesalePriceListSchema } = load('src/lib/validations/wholesale-price-list.ts', { zod: require('zod') });

const display = { id: 'p-display', priceArs: 15996 };
const bulto = { id: 'p-bulto', priceArs: 159960 };
const distribuidor = { id: 'l1', name: 'Distribuidor', minDisplays: 6, prices: { 'p-display': 11844 } };

test('sin lista: precio del producto y mínimo de Condiciones (como hasta ahora)', () => {
  assert.equal(pricing.resolveWholesaleUnitPrice(display, null), 15996);
  assert.equal(pricing.resolveWholesaleUnitPrice(display, undefined), 15996);
  assert.equal(pricing.resolveWholesaleMinDisplays(10, null), 10);
});

test('con lista: su precio por producto; lo que no está en la lista va al precio de siempre', () => {
  assert.equal(pricing.resolveWholesaleUnitPrice(display, distribuidor), 11844);
  assert.equal(pricing.resolveWholesaleUnitPrice(bulto, distribuidor), 159960);
});

test('mínimo de la lista: puede ser menor o mayor que el general; vacío usa el general', () => {
  assert.equal(pricing.resolveWholesaleMinDisplays(10, distribuidor), 6);
  assert.equal(pricing.resolveWholesaleMinDisplays(10, { ...distribuidor, minDisplays: 50 }), 50);
  assert.equal(pricing.resolveWholesaleMinDisplays(10, { ...distribuidor, minDisplays: null }), 10);
});

test('un precio 0 o inválido nunca regala el producto', () => {
  assert.equal(pricing.resolveWholesaleUnitPrice(display, { ...distribuidor, prices: { 'p-display': 0 } }), 15996);
  assert.equal(pricing.resolveWholesaleUnitPrice(display, { ...distribuidor, prices: { 'p-display': Number.NaN } }), 15996);
});

test('el total del pedido usa el precio de la lista y el % del CUIT va arriba', () => {
  const lines = [{ priceArs: pricing.resolveWholesaleUnitPrice(display, distribuidor), quantity: 6 }];
  const result = pricing.calculateWholesalePricing({ lines, extraDiscountPercentage: 5, paymentMethod: 'ECHEQ', enableBankTransferDiscount: false, bankTransferDiscountPercentage: 0, shippingArs: 0 });
  assert.equal(result.subtotalArs, 71064);
  assert.equal(result.extraDiscountArs, 3553);
  assert.equal(result.totalArs, 67511);
});

test('validación de la lista: nombre, mínimo opcional, precios enteros y sin repetidos', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.equal(wholesalePriceListSchema.safeParse({ name: ' Distribuidor ', minDisplays: null, prices: [{ wholesaleProductId: id, priceArs: 11844 }] }).data.name, 'Distribuidor');
  assert.equal(wholesalePriceListSchema.safeParse({ name: '', minDisplays: 6, prices: [] }).success, false);
  assert.equal(wholesalePriceListSchema.safeParse({ name: 'X', minDisplays: 0, prices: [] }).success, false);
  assert.equal(wholesalePriceListSchema.safeParse({ name: 'X', minDisplays: 6, prices: [{ wholesaleProductId: id, priceArs: 0 }] }).success, false);
  assert.equal(wholesalePriceListSchema.safeParse({ name: 'X', minDisplays: 6, prices: [{ wholesaleProductId: id, priceArs: 1 }, { wholesaleProductId: id, priceArs: 2 }] }).success, false);
});
