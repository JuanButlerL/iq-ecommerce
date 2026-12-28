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
  }).outputText, { exports, Error, JSON, Date, Math, Set, Map, Array, console, require(name) {
    if (!(name in imports)) throw new Error(`Forbidden import: ${name}`);
    return imports[name];
  } });
  return exports;
}

const bundles = load('src/features/wholesale/bundles.ts');
const combo = load('src/features/catalog/lib/combo.ts', { '@/features/wholesale/bundles': bundles });
const discount = load('src/features/catalog/lib/product-discount.ts');

const options = [
  { id: 'm', name: 'Display Barritas Maní x 12 unidades', shortName: 'Maní' },
  { id: 'c', name: 'Display Barritas Cacao x 12 unidades', shortName: 'Cacao' },
  { id: 'b', name: 'Display Barritas Banana x 12 unidades', shortName: 'Banana' },
];
const ids = options.map((o) => o.id);
const product = { comboDisplays: 3, comboOptionProductIds: ids, comboAllowRepeat: false, comboGiftLabel: 'Lanchera de regalo' };

test('a product with displays and flavors is a combo', () => {
  assert.equal(combo.isComboProduct(product), true);
  assert.equal(combo.isComboProduct({ comboDisplays: null, comboOptionProductIds: ids }), false);
  assert.equal(combo.isComboProduct({ comboDisplays: 3, comboOptionProductIds: [] }), false);
});

test('three flavors without repeating: the selection is fixed, one of each', () => {
  assert.equal(combo.comboSelectionIsFixed(product, options), true);
  const selection = combo.defaultComboSelection(product, options);
  assert.deepEqual([...selection], ['m', 'c', 'b']);
  assert.equal(combo.comboSelectionError(product, selection, ids), null);
  assert.equal(combo.describeComboSelection(selection, options), '1 Maní · 1 Cacao · 1 Banana');
});

test('repeated flavors are rejected unless the combo allows them', () => {
  assert.match(combo.comboSelectionError(product, ['m', 'm', 'c'], ids), /sabor distinto/);
  const repeat = { ...product, comboAllowRepeat: true };
  assert.equal(combo.comboSelectionError(repeat, ['m', 'm', 'c'], ids), null);
  const components = combo.comboComponents(['m', 'm', 'c'], options);
  assert.deepEqual(components.map((c) => [c.productId, c.quantity]), [['m', 2], ['c', 1]]);
});

test('wrong size or an unavailable flavor is rejected', () => {
  assert.match(combo.comboSelectionError(product, ['m', 'c'], ids), /3 displays/);
  assert.match(combo.comboSelectionError(product, ['m', 'c', 'b'], ['m', 'c']), /ya no está disponible/);
});

test('without enough flavors to fill the combo there is no proposal', () => {
  assert.equal(combo.defaultComboSelection(product, options.slice(0, 2)).length, 0);
  assert.equal(combo.defaultComboSelection({ ...product, comboAllowRepeat: true }, options.slice(0, 2)).length, 3);
});

test('sale window', () => {
  const now = new Date('2026-12-30T12:00:00-03:00');
  assert.equal(combo.isWithinSaleWindow({}, now), true);
  assert.equal(combo.isWithinSaleWindow({ saleStartsAt: new Date('2026-12-31T00:00:00-03:00') }, now), false);
  assert.equal(combo.isWithinSaleWindow({ saleEndsAt: new Date('2026-12-30T11:00:00-03:00') }, now), false);
  assert.equal(combo.isWithinSaleWindow({ saleStartsAt: new Date('2026-12-29T00:00:00-03:00'), saleEndsAt: new Date('2027-01-10T00:00:00-03:00') }, now), true);
});

test('a combo only counts for coupons when the admin allows it', () => {
  const line = { activeDiscountPercentage: null, activeBuyQuantity: null, priceArs: 100, quantity: 1 };
  assert.equal(discount.getCouponEligibleLines([{ ...line, comboDisplays: 3, comboAllowCoupons: false }]).length, 0);
  assert.equal(discount.getCouponEligibleLines([{ ...line, comboDisplays: 3, comboAllowCoupons: true }]).length, 1);
  assert.equal(discount.getCouponEligibleLines([line]).length, 1);
});

test('the combo travels to the sheet as its displays', () => {
  const rows = bundles.explodeOrderItem({
    id: 'i1', quantity: 1, unitPriceArs: 60000, lineTotalArs: 60000,
    productNameSnapshot: 'Combo 3 displays + lanchera (1 Maní · 1 Cacao · 1 Banana)',
    components: combo.comboComponents(['m', 'c', 'b'], options),
  });
  assert.deepEqual(rows.map((r) => [r.productId, r.quantity, r.lineTotal]), [['m', 1, 20000], ['c', 1, 20000], ['b', 1, 20000]]);
  assert.equal(rows[0].name, 'Display Barritas Maní x 12 unidades · Combo 3 displays + lanchera');
});
