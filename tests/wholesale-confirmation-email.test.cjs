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
  }).outputText, { exports, Error, console, Buffer, Date, Intl, Number, Math, URL, Promise, require(name) {
    if (!(name in imports)) throw new Error(`Forbidden import: ${name}`);
    return imports[name];
  } });
  return exports;
}

const pricing = load('src/features/wholesale/pricing.ts');
const emails = load('src/features/wholesale/order-email.ts', { '@/features/wholesale/pricing': pricing });

const payload = {
  orderNumber: '26121052',
  createdAt: '2026-12-10T14:54:00.000Z',
  contactName: 'Florencia',
  email: 'cliente@example.com',
  phone: '1100000000',
  cuit: '20-11111111-2',
  businessName: 'Tienda',
  taxConditionLabel: 'Monotributo',
  invoiceType: 'C',
  address: 'Calle 1, CABA',
  reference: null,
  notes: null,
  paymentMethod: 'BANK_TRANSFER',
  items: [{ name: 'Display', quantity: 10, unitPriceArs: 16000, lineTotalArs: 160000 }],
  subtotalArs: 160000,
  extraDiscountArs: 0,
  extraDiscountPercentage: 0,
  transferDiscountArs: 0,
  shippingArs: 0,
  totalArs: 160000,
  isNewCustomer: true,
  deliveryAddressChanged: false,
};

const shippingEmail = load('src/features/logistics/shipping-email.ts');

function setup({ shipment, alreadySent = false, notify = ['interno@example.com', 'otro@example.com'], shippingBcc = 'Interno@example.com' }) {
  const sent = [];
  let claims = alreadySent ? 1 : 0;
  const prisma = {
    order: {
      async updateMany() {
        claims += 1;
        return { count: claims === 1 ? 1 : 0 };
      },
      async findUnique() {
        return { publicOrderNumber: 'abc', wholesaleEmailPayload: payload, shipment };
      },
    },
  };
  const mod = load('src/features/wholesale/confirmation-email.ts', {
    '@prisma/client': { Prisma: { DbNull: 'DbNull' } },
    '@/features/email/provider': { async sendEmail(message) { sent.push(message); } },
    '@/features/logistics/settings': { async getShippingSettings() { return { shippingEmailBcc: shippingBcc }; } },
    '@/features/logistics/shipping-email': shippingEmail,
    '@/features/wholesale/order-email': emails,
    '@/features/wholesale/settings': { async getWholesaleSettings() { return { orderNotificationEmails: notify }; } },
    '@/lib/db/prisma': { prisma },
    '@/lib/env': { env: { canSendEmail: true, EMAIL_FROM_DEFAULT: 'no-reply@example.com', NEXT_PUBLIC_SITE_URL: 'https://iqkids.com.ar/' } },
  });
  return { send: mod.sendWholesaleOrderConfirmationEmails, sent };
}

test('with web shipping: nothing extra for whoever already gets the hidden copy of the customer email', async () => {
  const { send, sent } = setup({ shipment: { id: 's1' }, notify: ['interno@example.com'] });
  assert.equal(await send('o1'), true);
  assert.equal(sent.length, 0);
});

test('with web shipping: the internal notice only goes to addresses outside the logistics copy', async () => {
  const { send, sent } = setup({ shipment: { id: 's1' } });
  await send('o1');
  assert.deepEqual(sent.map((m) => m.to), ['otro@example.com']);
  assert.match(sent[0].subject, /^Pedido mayorista 26121052: Tienda/);
});

test('without web shipping: one customer email with the team in hidden copy, no separate notice', async () => {
  const { send, sent } = setup({ shipment: null });
  await send('o1');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'cliente@example.com');
  assert.equal(sent[0].subject, 'Recibimos tu pedido mayorista 26121052');
  assert.equal(sent[0].bccEmail, 'interno@example.com, otro@example.com');
});

test('the emails go out only once even if payment and receipt arrive together', async () => {
  const { send, sent } = setup({ shipment: null });
  await send('o1');
  assert.equal(await send('o1'), false);
  assert.equal(sent.length, 1);
});
