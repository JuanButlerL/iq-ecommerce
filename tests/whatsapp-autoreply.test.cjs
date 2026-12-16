// Respuesta automatica del numero de avisos: una vez cada 24 h por remitente, nunca por el numero
// de Nico, y un error de Meta o de la base no rompe el webhook.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const AVISOS = '1210396342161310';
const NICO = '1067901893077644';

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

function harness({ env = {}, sendImpl, failCreate = false } = {}) {
  const rows = [];
  const sent = [];
  const prisma = {
    whatsappWebhookEvent: {
      createMany: async ({ data, skipDuplicates }) => {
        if (failCreate) throw new Error('db down');
        let count = 0;
        for (const row of data) {
          if (rows.some((r) => r.dedupeKey === row.dedupeKey)) {
            if (!skipDuplicates) throw new Error('Unique constraint');
            continue;
          }
          rows.push({ processingStatus: 'RECEIVED', createdAt: new Date(), ...row });
          count += 1;
        }
        return { count };
      },
      findFirst: async ({ where }) => rows.find((r) =>
        r.field === where.field
        && r.phoneNumberId === where.phoneNumberId
        && where.processingStatus.in.includes(r.processingStatus)
        && r.createdAt >= where.createdAt.gte
        && r.payload && r.payload[where.payload.path[0]] === where.payload.equals) || null,
      update: async ({ where, data }) => Object.assign(rows.find((r) => r.dedupeKey === where.dedupeKey), data),
    },
  };
  const graph = {
    graphRequest: async (urlPath, options) => {
      sent.push({ urlPath, options });
      if (sendImpl) return sendImpl(urlPath, options);
      return { messages: [{ id: 'wamid.out' }] };
    },
  };
  const fullEnv = {
    WHATSAPP_AUTOREPLY_PHONE_NUMBER_ID: AVISOS,
    WHATSAPP_AUTOREPLY_ACCESS_TOKEN: 'test-token',
    WHATSAPP_APP_SECRET: 'secret',
    ...env,
  };
  const autoreply = load('src/features/whatsapp/autoreply-service.ts', {
    '@/lib/db/prisma': { prisma },
    '@/lib/env': { env: fullEnv },
    '@/lib/integrations/whatsapp/graph': graph,
  });
  const webhook = load('src/features/whatsapp/webhook-service.ts', {
    'node:crypto': { default: crypto },
    '@prisma/client': {},
    '@/lib/db/prisma': { prisma },
    '@/lib/env': { env: fullEnv },
    '@/lib/errors/app-error': load('src/lib/errors/app-error.ts'),
    '@/features/whatsapp/autoreply-service': autoreply,
  });
  return { rows, sent, autoreply, webhook };
}

function messageChange(phoneNumberId, messages) {
  return { field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: phoneNumberId }, messages } };
}

function request(body) {
  const raw = JSON.stringify(body);
  const signature = crypto.createHmac('sha256', 'secret').update(raw, 'utf8').digest('hex');
  return new Request('https://example.test/api/whatsapp/webhook', {
    method: 'POST',
    body: raw,
    headers: { 'x-hub-signature-256': `sha256=${signature}` },
  });
}

test('contesta una vez al remitente con el texto que deriva a Nico', async () => {
  const h = harness();
  const result = await h.autoreply.sendAutoreplies([messageChange(AVISOS, [{ id: 'wamid.1', from: '5491100000000', type: 'text' }])], 'waba');
  assert.deepEqual({ ...result }, { sent: 1, skipped: 0, failed: 0 });
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].urlPath, `${AVISOS}/messages`);
  assert.equal(h.sent[0].options.token, 'test-token');
  assert.equal(h.sent[0].options.body.to, '5491100000000');
  assert.equal(h.sent[0].options.body.text.body, h.autoreply.AUTOREPLY_TEXT);
  assert.match(h.autoreply.AUTOREPLY_TEXT, /wa\.me\/5491173933235/);
  assert.equal(h.rows[0].processingStatus, 'PROCESSED');
});

test('no repite al mismo remitente dentro de las 24 h, ni si Meta reintenta el mismo mensaje', async () => {
  const h = harness();
  const first = [messageChange(AVISOS, [{ id: 'wamid.1', from: '549111', type: 'text' }])];
  await h.autoreply.sendAutoreplies(first);
  await h.autoreply.sendAutoreplies(first);
  await h.autoreply.sendAutoreplies([messageChange(AVISOS, [{ id: 'wamid.2', from: '549111', type: 'image' }])]);
  assert.equal(h.sent.length, 1);
});

test('vuelve a contestar pasadas las 24 h', async () => {
  const h = harness();
  await h.autoreply.sendAutoreplies([messageChange(AVISOS, [{ id: 'wamid.1', from: '549111', type: 'text' }])]);
  h.rows[0].createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000);
  await h.autoreply.sendAutoreplies([messageChange(AVISOS, [{ id: 'wamid.2', from: '549111', type: 'text' }])]);
  assert.equal(h.sent.length, 2);
});

test('varios mensajes del mismo remitente en un cuerpo: una sola respuesta; otro remitente recibe la suya', async () => {
  const h = harness();
  const result = await h.autoreply.sendAutoreplies([messageChange(AVISOS, [
    { id: 'wamid.1', from: '549111', type: 'text' },
    { id: 'wamid.2', from: '549111', type: 'text' },
    { id: 'wamid.3', from: '549222', type: 'audio' },
  ])]);
  assert.equal(result.sent, 2);
  assert.deepEqual(h.sent.map((s) => s.options.body.to), ['549111', '549222']);
});

test('ignora reacciones, mensajes de sistema, estados, ecos y otros numeros', async () => {
  const h = harness();
  await h.autoreply.sendAutoreplies([
    messageChange(AVISOS, [{ id: 'wamid.r', from: '549111', type: 'reaction' }, { id: 'wamid.s', from: '549111', type: 'system' }]),
    { field: 'messages', value: { metadata: { phone_number_id: AVISOS }, statuses: [{ id: 'wamid.x', status: 'read' }] } },
    { field: 'smb_message_echoes', value: { metadata: { phone_number_id: AVISOS }, messages: [{ id: 'wamid.e', from: '549111', type: 'text' }] } },
    messageChange(NICO, [{ id: 'wamid.n', from: '549111', type: 'text' }]),
    messageChange('999', [{ id: 'wamid.o', from: '549111', type: 'text' }]),
  ]);
  assert.equal(h.sent.length, 0);
});

test('no contesta respuestas a la encuesta ni a plantillas: botones, listas, Flows o mensajes citados', async () => {
  const h = harness();
  const result = await h.autoreply.sendAutoreplies([messageChange(AVISOS, [
    { id: 'wamid.b', from: '549111', type: 'button', button: { text: 'Tengo una consulta', payload: 'x' }, context: { from: AVISOS, id: 'wamid.tpl' } },
    { id: 'wamid.i', from: '549222', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: '1', title: 'Si' } } },
    { id: 'wamid.l', from: '549333', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: '1', title: 'A' } } },
    { id: 'wamid.f', from: '549444', type: 'interactive', interactive: { type: 'nfm_reply', nfm_reply: { response_json: '{}' } } },
    { id: 'wamid.c', from: '549555', type: 'text', text: { body: 'gracias!' }, context: { from: AVISOS, id: 'wamid.encuesta' } },
    { id: 'wamid.o', from: '549666', type: 'order', order: {} },
  ])]);
  assert.equal(h.sent.length, 0);
  assert.equal(result.skipped, 6);
  assert.equal(h.rows.length, 0);
});

test('contesta mensajes sueltos de cualquier tipo (texto, imagen, audio, sticker)', async () => {
  const h = harness();
  const result = await h.autoreply.sendAutoreplies([messageChange(AVISOS, [
    { id: 'wamid.1', from: '549111', type: 'text', text: { body: 'hola' } },
    { id: 'wamid.2', from: '549222', type: 'image', image: {} },
    { id: 'wamid.3', from: '549333', type: 'audio', audio: {} },
    { id: 'wamid.4', from: '549444', type: 'sticker', sticker: {} },
  ])]);
  assert.equal(result.sent, 4);
});

test('nunca contesta por el numero de Nico, aunque se lo configure por error', async () => {
  const h = harness({ env: { WHATSAPP_AUTOREPLY_PHONE_NUMBER_ID: NICO } });
  await h.autoreply.sendAutoreplies([messageChange(NICO, [{ id: 'wamid.1', from: '549111', type: 'text' }])]);
  assert.equal(h.sent.length, 0);
});

test('sin token no hace nada', async () => {
  const h = harness({ env: { WHATSAPP_AUTOREPLY_ACCESS_TOKEN: '' } });
  await h.autoreply.sendAutoreplies([messageChange(AVISOS, [{ id: 'wamid.1', from: '549111', type: 'text' }])]);
  assert.equal(h.sent.length, 0);
  assert.equal(h.rows.length, 0);
});

test('si Meta falla queda marcado FAILED y el proximo mensaje reintenta', async () => {
  let fail = true;
  const h = harness({ sendImpl: async () => { if (fail) throw new Error('Meta: boom'); return {}; } });
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await h.autoreply.sendAutoreplies([messageChange(AVISOS, [{ id: 'wamid.1', from: '549111', type: 'text' }])]);
    assert.equal(result.failed, 1);
  } finally {
    console.error = originalError;
  }
  assert.equal(h.rows[0].processingStatus, 'FAILED');
  assert.match(h.rows[0].errorMessage, /boom/);
  fail = false;
  await h.autoreply.sendAutoreplies([messageChange(AVISOS, [{ id: 'wamid.2', from: '549111', type: 'text' }])]);
  assert.equal(h.sent.length, 2);
  assert.equal(h.rows[1].processingStatus, 'PROCESSED');
});

test('el webhook guarda el evento y responde ok aunque el envio falle', async () => {
  const h = harness({ sendImpl: async () => { throw new Error('Meta: caido'); } });
  const originalError = console.error;
  console.error = () => {};
  let result;
  try {
    result = await h.webhook.handleWhatsappWebhook(request({
      object: 'whatsapp_business_account',
      entry: [{ id: 'waba', changes: [messageChange(AVISOS, [{ id: 'wamid.1', from: '549111', type: 'text' }])] }],
    }));
  } finally {
    console.error = originalError;
  }
  assert.equal(result.ok, true);
  assert.equal(result.stored, 1);
  assert.ok(h.rows.some((r) => r.field === 'messages' && r.phoneNumberId === AVISOS));
  assert.ok(h.rows.some((r) => r.field === 'autoreply_sent' && r.processingStatus === 'FAILED'));
});

test('el webhook sigue ok si la base falla al registrar la respuesta', async () => {
  let createCalls = 0;
  const autoreplyDb = harness({ failCreate: true });
  // Mismo webhook, pero la marca de la respuesta va a una base que falla.
  const webhook = load('src/features/whatsapp/webhook-service.ts', {
    'node:crypto': { default: crypto },
    '@prisma/client': {},
    '@/lib/db/prisma': { prisma: { whatsappWebhookEvent: { createMany: async ({ data }) => { createCalls += 1; return { count: data.length }; } } } },
    '@/lib/env': { env: { WHATSAPP_APP_SECRET: 'secret' } },
    '@/lib/errors/app-error': load('src/lib/errors/app-error.ts'),
    '@/features/whatsapp/autoreply-service': autoreplyDb.autoreply,
  });
  const originalError = console.error;
  console.error = () => {};
  let result;
  try {
    result = await webhook.handleWhatsappWebhook(request({
      object: 'whatsapp_business_account',
      entry: [{ id: 'waba', changes: [messageChange(AVISOS, [{ id: 'wamid.1', from: '549111', type: 'text' }])] }],
    }));
  } finally {
    console.error = originalError;
  }
  assert.equal(result.ok, true);
  assert.equal(result.stored, 1);
  assert.equal(createCalls, 1);
  assert.equal(autoreplyDb.sent.length, 0);
});
