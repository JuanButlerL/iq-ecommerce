// Manda el PDF de "Etiquetas de hoy" al grupo de WhatsApp de despacho.
//
// El PDF lo arma el Apps Script EtiquetasPropias a la hora de corte (GrupoWhatsApp.gs)
// y deja el resultado en ?modo=grupo_estado. Este programa, conectado como
// dispositivo vinculado de un número de WhatsApp Business común (no API), lo consulta
// cada 2 minutos y lo manda al grupo una sola vez por día.
//
//   node index.mjs vincular   -> vincula el número (código de 8 letras o QR) y lista los grupos
//   node index.mjs grupos     -> lista los grupos donde está el número (para sacar GRUPO_ID)
//   node index.mjs probar     -> manda al grupo el último PDF armado, marcado como PRUEBA
//   node index.mjs            -> queda corriendo y manda el PDF del día

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

import makeWASocket, { Browsers, DisconnectReason, fetchLatestWaWebVersion, useMultiFileAuthState } from "baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";

const TZ = "America/Argentina/Buenos_Aires";
const AUTH_DIR = process.env.AUTH_DIR || "./datos/auth";
const ESTADO_FILE = process.env.ESTADO_FILE || "./datos/enviado.json";
const LOTES_URL = (process.env.LOTES_URL || "").trim(); // URL /exec de la Web App con &token=...
const GRUPO_ID = (process.env.GRUPO_ID || "").trim(); // termina en @g.us
const TELEFONO = (process.env.TELEFONO || "").replace(/\D/g, ""); // solo para vincular con código
const DIAS = (process.env.DIAS || "1,2,3,4,5").split(",").map(Number); // 0 = domingo
const VENTANA_DESDE = process.env.VENTANA_DESDE || "12:55"; // desde cuándo consultar
const AVISO_SIN_LOTE = process.env.AVISO_SIN_LOTE || "14:30"; // si a esta hora no hay PDF, avisa al grupo
const VENTANA_HASTA = process.env.VENTANA_HASTA || "16:00";
const AVISAR_SIN_ETIQUETAS = (process.env.AVISAR_SIN_ETIQUETAS || "true") !== "false";
// Pedidos sin etiqueta: no van al grupo (confunden a logística). Si hay un número acá, se le avisan por privado.
// Puede ser un grupo (id que termina en @g.us) o un número de teléfono.
const ALERTAS_RAW = (process.env.ALERTAS_A || "").trim();
const ALERTAS_A = ALERTAS_RAW.endsWith("@g.us")
  ? ALERTAS_RAW
  : ALERTAS_RAW.replace(/\D/g, "") ? `${ALERTAS_RAW.replace(/\D/g, "")}@s.whatsapp.net` : "";
const INTERVALO_MS = 2 * 60 * 1000;

const logger = pino({ level: process.env.LOG_LEVEL || "warn" });
const log = (...args) => console.log(new Date().toLocaleString("es-AR", { timeZone: TZ }), "-", ...args);

mkdirSync(AUTH_DIR, { recursive: true });
mkdirSync(path.dirname(ESTADO_FILE), { recursive: true });

// ---------------------------------------------------------------- fecha y hora en Argentina

function ahoraAR() {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
    }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(partes.weekday);
  return {
    fecha: `${partes.year}-${partes.month}-${partes.day}`,
    fechaCorta: `${partes.day}/${partes.month}`,
    minutos: Number(partes.hour) * 60 + Number(partes.minute),
    dia,
  };
}

const aMinutos = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

// ---------------------------------------------------------------- estado local (qué día ya se mandó)

function leerEnviado() {
  try {
    return JSON.parse(readFileSync(ESTADO_FILE, "utf8"));
  } catch {
    return {};
  }
}

function guardarEnviado(datos) {
  writeFileSync(ESTADO_FILE, JSON.stringify({ ...leerEnviado(), ...datos }, null, 2));
}

// ---------------------------------------------------------------- Apps Script y Drive

async function leerLote() {
  if (!LOTES_URL) throw new Error("Falta LOTES_URL.");
  const url = new URL(LOTES_URL);
  url.searchParams.set("modo", "grupo_estado");
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(60_000) });
  const texto = await res.text();
  if (!res.ok) throw new Error(`Apps Script respondió ${res.status}`);
  try {
    return JSON.parse(texto);
  } catch {
    throw new Error("Apps Script no devolvió JSON (¿falta agregar grupo_estado en doGet o publicar la versión nueva?).");
  }
}

async function bajarPdf(fileId) {
  const res = await fetch(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`, {
    redirect: "follow",
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`Drive respondió ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.subarray(0, 4).toString() !== "%PDF") throw new Error("Lo que bajó de Drive no es un PDF (¿el archivo no está compartido con link?).");
  return buffer;
}

// ---------------------------------------------------------------- WhatsApp

let sock = null;
let conectado = false;

async function conectar({ vincular = false } = {}) {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestWaWebVersion().catch(() => ({ version: undefined }));

  return new Promise((resolve, reject) => {
    let codigoPedido = false;
    sock = makeWASocket({
      auth: state,
      logger,
      version,
      browser: Browsers.ubuntu("Etiquetas IQ"),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", async (u) => {
      if (u.qr && !state.creds.registered) {
        if (!vincular) {
          log("El número no está vinculado. Corré primero: node index.mjs vincular");
          process.exit(1);
        }
        if (TELEFONO && !codigoPedido) {
          codigoPedido = true;
          const codigo = await sock.requestPairingCode(TELEFONO);
          log(`Código para vincular: ${codigo}`);
          log("En el celular: WhatsApp Business > Dispositivos vinculados > Vincular un dispositivo > Vincular con número de teléfono, y escribí ese código.");
        } else if (!TELEFONO) {
          log("Escaneá este QR desde WhatsApp Business > Dispositivos vinculados > Vincular un dispositivo:");
          qrcode.generate(u.qr, { small: true });
        }
      }
      if (u.connection === "open") {
        conectado = true;
        log("Conectado a WhatsApp.");
        resolve(sock);
      }
      if (u.connection === "close") {
        conectado = false;
        const codigo = u.lastDisconnect?.error?.output?.statusCode;
        if (codigo === DisconnectReason.loggedOut) {
          log("WhatsApp cerró la sesión (desvincularon el dispositivo o bloquearon el número). Hay que volver a vincular.");
          reject(new Error("loggedOut"));
          if (!vincular) process.exit(2);
          return;
        }
        log(`Se cortó la conexión (${codigo ?? "sin código"}). Reconectando en 10 s…`);
        setTimeout(() => conectar({ vincular }).then(resolve, reject), 10_000);
      }
    });
  });
}

async function listarGrupos() {
  const grupos = await sock.groupFetchAllParticipating();
  const lista = Object.values(grupos).map((g) => ({ id: g.id, nombre: g.subject, integrantes: g.participants?.length ?? 0 }));
  if (!lista.length) log("El número no está en ningún grupo todavía.");
  lista.forEach((g) => console.log(`  ${g.id}   ${g.nombre}  (${g.integrantes} integrantes)`));
}

async function mandarTexto(texto) {
  await sock.sendMessage(GRUPO_ID, { text: texto });
}

async function avisarSinEtiqueta(lote, fecha, marca) {
  if (!ALERTAS_A || !lote.sinEtiqueta?.length) return;
  const lista = lote.sinEtiqueta.map((s) => `• ${s}`).join("\n");
  await sock
    .sendMessage(ALERTAS_A, {
      text: `${marca}⚠️ Pedidos de hoy ${fecha} que no entraron en el PDF de etiquetas del grupo (${lote.sinEtiqueta.length}):\n${lista}\n\nRevisá la etiqueta en el pedido (app o Admin > Etiquetas de la web).`,
    })
    .catch((err) => log("No se pudo mandar el aviso de pedidos sin etiqueta:", err.message));
}

async function mandarLote(lote, { prueba = false } = {}) {
  const fecha = lote.fecha ? `${lote.fecha.slice(8, 10)}/${lote.fecha.slice(5, 7)}` : ahoraAR().fechaCorta;
  const marca = prueba ? "[PRUEBA] " : "";
  await avisarSinEtiqueta(lote, fecha, marca);

  if (!lote.ok) {
    await mandarTexto(`${marca}⚠️ No se pudo armar el PDF de etiquetas del ${fecha}. Descárguenlo a mano desde la app.`);
    return "error";
  }
  if (!lote.cantidad || !lote.fileId) {
    if (AVISAR_SIN_ETIQUETAS || prueba) await mandarTexto(`${marca}Hoy ${fecha} no hay etiquetas para despachar.`);
    return "sin-etiquetas";
  }
  const pdf = await bajarPdf(lote.fileId);
  await sock.sendMessage(GRUPO_ID, {
    document: pdf,
    mimetype: "application/pdf",
    fileName: `Etiquetas ${fecha.replace("/", "-")}.pdf`,
    caption: `${marca}Etiquetas de hoy ${fecha}: ${lote.cantidad} pedido${lote.cantidad === 1 ? "" : "s"}.`,
  });
  return "pdf";
}

// ---------------------------------------------------------------- ciclo diario

let revisando = false;

async function revisar() {
  if (revisando || !conectado) return;
  revisando = true;
  try {
    const ahora = ahoraAR();
    if (!DIAS.includes(ahora.dia)) return;
    if (ahora.minutos < aMinutos(VENTANA_DESDE) || ahora.minutos > aMinutos(VENTANA_HASTA)) return;
    const enviado = leerEnviado();
    if (enviado.fecha === ahora.fecha) return;

    const lote = await leerLote();
    if (lote.fecha === ahora.fecha) {
      const resultado = await mandarLote(lote);
      guardarEnviado({ fecha: ahora.fecha, resultado, a: new Date().toISOString() });
      log(`Mandado al grupo: ${resultado} (${lote.cantidad ?? 0} etiquetas).`);
      return;
    }
    if (ahora.minutos >= aMinutos(AVISO_SIN_LOTE) && enviado.avisoSinLote !== ahora.fecha) {
      await mandarTexto(`⚠️ Todavía no se armó el PDF de etiquetas de hoy ${ahora.fechaCorta}. Descárguenlo a mano desde la app.`);
      guardarEnviado({ avisoSinLote: ahora.fecha });
      log("Avisé al grupo que no llegó el PDF.");
    }
  } catch (err) {
    log("Error:", err.message);
  } finally {
    revisando = false;
  }
}

// ---------------------------------------------------------------- main

const comando = process.argv[2] || "correr";

function exigirVinculado() {
  if (!existsSync(path.join(AUTH_DIR, "creds.json"))) throw new Error("El número no está vinculado. Corré: node index.mjs vincular");
}

if (comando === "vincular") {
  await conectar({ vincular: true });
  log("Vinculado. Grupos del número:");
  await listarGrupos();
  log("Copiá el id del grupo de etiquetas en GRUPO_ID y arrancá el servicio.");
  setTimeout(() => process.exit(0), 3000);
} else if (comando === "grupos") {
  exigirVinculado();
  await conectar();
  await listarGrupos();
  setTimeout(() => process.exit(0), 3000);
} else if (comando === "probar") {
  if (!GRUPO_ID) throw new Error("Falta GRUPO_ID.");
  exigirVinculado();
  await conectar();
  const lote = await leerLote();
  log("Último lote:", JSON.stringify(lote));
  log("Resultado:", await mandarLote(lote, { prueba: true }));
  setTimeout(() => process.exit(0), 5000);
} else {
  if (!GRUPO_ID || !GRUPO_ID.endsWith("@g.us")) throw new Error("Falta GRUPO_ID (termina en @g.us). Sacalo con: node index.mjs grupos");
  exigirVinculado();
  await conectar();
  log(`Esperando el lote de etiquetas (días ${DIAS.join(",")}, desde ${VENTANA_DESDE}).`);
  await revisar();
  setInterval(revisar, INTERVALO_MS);
}
