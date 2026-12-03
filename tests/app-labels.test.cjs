// Etiquetas Andreani pedidas desde la app (AppSheet): una por pedido, sin duplicar, con errores claros.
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
  }).outputText, { exports, Error, Date, Map, Set, Math, Number, String, JSON, Buffer, Promise, console, process, require(name) {
    if (!(name in imports)) throw new Error(`Forbidden import: ${name}`);
    return imports[name];
  } });
  return exports;
}

const types = load('src/lib/integrations/logistics/types.ts', { '@prisma/client': {} });
const pkg = load('src/features/logistics/package.ts');
const appError = load('src/lib/errors/app-error.ts');

function harness({ createImpl } = {}) {
  const rows = [];
  const calls = [];
  const stored = new Map();
  const prisma = {
    appShipment: {
      findUnique: async ({ where }) => rows.find((r) => r.movementId === where.movementId) || null,
      create: async ({ data }) => {
        if (rows.some((r) => r.movementId === data.movementId)) throw new Error('Unique constraint');
        const row = { id: `row-${rows.length + 1}`, createdAt: new Date(), ...data };
        rows.push(row);
        return row;
      },
      updateMany: async ({ where, data }) => {
        const row = rows.find((r) => r.id === where.id);
        if (!row) return { count: 0 };
        const now = Date.now();
        const ok = where.OR.some((c) => c.status === row.status && (!c.lockedUntil || (row.lockedUntil && row.lockedUntil.getTime() < now)));
        if (!ok) return { count: 0 };
        Object.assign(row, { ...data, attempts: (row.attempts || 0) + 1 });
        return { count: 1 };
      },
      update: async ({ where, data }) => Object.assign(rows.find((r) => r.id === where.id), data),
    },
  };
  const adapter = {
    isConfigured: () => true,
    createShipment: async (request) => {
      calls.push(request);
      if (createImpl) return createImpl(request);
      return { trackingNumber: '360009999', carrierShipmentId: 'API1', label: { contentType: 'application/pdf', data: Buffer.from('%PDF-etiqueta') }, raw: {} };
    },
    fetchLabel: async () => null,
  };
  const mod = load('src/features/logistics/app-labels.ts', {
    zod: require('zod'),
    '@/features/logistics/package': pkg,
    '@/features/logistics/settings': {
      getShippingSettings: async () => ({}),
      getDefaultWarehouse: async () => ({ contactName: 'IQ Kids', email: 'ops@example.invalid', phone: '1155550000', taxId: '30712345678', street: 'Perón', number: '1966', floor: null, locality: 'CABA', province: 'CABA', postalCode: '1040' }),
    },
    '@/lib/db/prisma': { prisma },
    '@/lib/errors/app-error': appError,
    '@/lib/integrations/logistics': { getCarrierAdapter: () => adapter },
    '@/lib/integrations/logistics/types': types,
    '@/lib/storage/shipping-labels': {
      uploadShippingLabel: async (data, ref) => {
        const storagePath = `uploads/labels/${ref}/x.pdf`;
        stored.set(storagePath, data);
        return { storagePath };
      },
    },
    'node:fs/promises': {
      readFile: async (file) => {
        const key = [...stored.keys()].find((k) => file.replace(/\\/g, '/').endsWith(k));
        if (!key) throw new Error('no existe');
        return stored.get(key);
      },
    },
    'node:path': { ...path, default: path },
  });
  return { mod, rows, calls };
}

const input = {
  movementId: 'APP-abc123',
  recipient: { fullName: 'Dietética Alma', phone: '11 2345 6789', email: '', taxId: '20123456789' },
  address: { street: '25 de Mayo 70', number: '', floor: '', locality: 'Adolfo Gonzales Chaves', province: 'Buenos Aires', postalCode: '7513' },
  displays: 10,
  declaredValueArs: 150000,
  notes: 'Tocar timbre',
};

test('genera la etiqueta: altura separada de la calle, cajas por displays y etiqueta en base64', async () => {
  const h = harness();
  const data = h.mod.appLabelRequestSchema.parse(input);
  const r = await h.mod.createAppLabel(data);
  assert.equal(r.trackingNumber, '360009999');
  assert.equal(Buffer.from(r.labelBase64, 'base64').toString(), '%PDF-etiqueta');
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].destination.street, '25 de Mayo');
  assert.equal(h.calls[0].destination.number, '70');
  assert.equal(h.calls[0].reference, 'APP-abc123');
  assert.equal(h.calls[0].pkg.boxes.length, 1);
  assert.equal(h.rows[0].status, 'CREATED');
});

test('el mismo pedido no genera dos envíos: devuelve la etiqueta guardada', async () => {
  const h = harness();
  const data = h.mod.appLabelRequestSchema.parse(input);
  await h.mod.createAppLabel(data);
  const again = await h.mod.createAppLabel(data);
  assert.equal(h.calls.length, 1);
  assert.equal(again.alreadyExisted, true);
  assert.equal(again.trackingNumber, '360009999');
  assert.equal(Buffer.from(again.labelBase64, 'base64').toString(), '%PDF-etiqueta');
});

test('datos incompletos no llegan a Andreani', () => {
  const h = harness();
  const bad = h.mod.appLabelRequestSchema.safeParse({ ...input, address: { ...input.address, postalCode: '751' }, displays: 0 });
  assert.equal(bad.success, false);
  assert.match(bad.error.issues.map((i) => i.message).join(' '), /código postal/);
});

test('respuesta ambigua de Andreani: queda para revisar y no se reintenta sola', async () => {
  const h = harness({ createImpl: () => { throw new types.CarrierError('timeout', 'AMBIGUOUS'); } });
  const data = h.mod.appLabelRequestSchema.parse(input);
  await assert.rejects(h.mod.createAppLabel(data), /portal de Andreani/);
  assert.equal(h.rows[0].status, 'NEEDS_REVIEW');
  await assert.rejects(h.mod.createAppLabel(data), /portal de Andreani/);
  assert.equal(h.calls.length, 1);
});

test('error de datos de Andreani: se puede corregir y volver a intentar', async () => {
  let fail = true;
  const h = harness({
    createImpl: () => {
      if (fail) throw new types.CarrierError('CP inexistente', 'INVALID_DATA');
      return { trackingNumber: '360001111', carrierShipmentId: 'API2', label: null, raw: {} };
    },
  });
  const data = h.mod.appLabelRequestSchema.parse(input);
  await assert.rejects(h.mod.createAppLabel(data), /rechazó los datos/);
  assert.equal(h.rows[0].status, 'ERROR');
  fail = false;
  const r = await h.mod.createAppLabel(data);
  assert.equal(r.trackingNumber, '360001111');
  assert.equal(h.calls.length, 2);
});
