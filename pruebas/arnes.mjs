// Arnés de pruebas: el servidor real (servidor/worker.js) con una base SQLite en memoria en vez de D1.
// Solo datos inventados. Necesita Node 22.5 o más nuevo (node:sqlite).
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import w from "../servidor/worker.js";
import { crearD1, contando } from "./d1-falso.mjs";
export { w };

// Una base por colegio (las pruebas de separación entre colegios usan dos)
export function crearBase() {
  const sq = new DatabaseSync(":memory:");
  const DB = crearD1(sq);
  return { sq, DB };
}
export const { sq, DB } = crearBase();

// Los correos no salen: quedan en «correos» (el último código, en «codigo»)
export const correos = [];
export const estado = { codigo: null, correoFalla: false, push: 0 };
// Notificaciones que «salieron» (a qué celular)
export const empujes = [];
// Google de mentira de cada colegio (pruebas/drive-falso.mjs): el que entregó ese permiso o esa subida es el que responde
export const drives = [];
const driveDe = (u, o) => {
  const permiso = (new Headers(o.headers || {}).get("Authorization") || "").replace("Bearer ", ""), subida = new URL(u).searchParams.get("upload_id");
  return drives.find((g) => u === g.url || g.permisos.has(permiso) || g.sesiones.has(subida)) || drives.find((g) => g.atiende(u));
};
const fetchReal = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u === "https://correo.prueba/exec") {
    const b = JSON.parse(o.body);
    if (estado.correoFalla) return new Response("no");
    correos.push(b);
    if (b.codigo) estado.codigo = b.codigo;
    return new Response("ok");
  }
  // Servicio de notificaciones de prueba: «/vencido…» responde 410 (el celular ya no existe). Con estado.push falla todo:
  // un número es la respuesta (503) y «red», que no se pudo conectar
  if (u.startsWith("https://push.prueba/")) {
    if (estado.push === "red") throw new TypeError("fetch failed");
    if (estado.push) return new Response("", { status: estado.push });
    empujes.push({ endpoint: u, auth: (o.headers || {}).Authorization || "" });
    return new Response("", { status: u.includes("/vencido") ? 410 : 201 });
  }
  if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u)) return fetchReal(u, o);
  if (drives.length && /^https:\/\/(script\.google|www\.googleapis)\.com\//.test(u)) return driveDe(u, o).fetch(u, o);
  throw new Error("Las pruebas no salen a internet: " + u);
};

// Archivos de publico/ como los serviría Cloudflare (Workers Static Assets)
import fs from "node:fs";
import path from "node:path";
const PUBLICO = new URL("../publico/", import.meta.url).pathname;
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain" };
// Las cabeceras de publico/_headers, como las pone Cloudflare
const REGLAS = fs.readFileSync(PUBLICO + "_headers", "utf8").split(/\n(?=\/)/).map((b) => { const [ruta, ...l] = b.trim().split("\n"); return [new RegExp("^" + ruta.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"), l.map((x) => /^\s*([^:]+):\s*(.+)$/.exec(x).slice(1))]; });
const cabecerasDe = (p) => Object.fromEntries(REGLAS.filter(([r]) => r.test(p)).flatMap(([, l]) => l));
export const ASSETS = {
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(PUBLICO, p);
    if (!f.startsWith(PUBLICO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      if (fs.existsSync(f + "/index.html")) return Response.redirect(new URL(req.url).origin + p + "/", 307);
      return new Response("No encontrado", { status: 404, headers: cabecerasDe(p) });
    }
    return new Response(fs.readFileSync(f), { headers: { ...cabecerasDe(p), "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" } });
  },
};

export const ORIGEN = "https://intranet.colegio-ejemplo.test";
export const env = { DB, ASSETS, CORREO_URL: "https://correo.prueba/exec", CORREO_CLAVE: "clave-de-prueba", ADMIN_CORREO: "direccion@colegio-ejemplo.test", ADMIN_NOMBRE: "Dirección", COLEGIO_NOMBRE: "Colegio Ejemplo",
  LLAVE_SECRETA: "llave-secreta-de-prueba", PUSH_PRUEBAS: "push.prueba" };

export const ip = () => "10.9." + Math.floor(Math.random() * 250) + "." + Math.floor(Math.random() * 250);
// La llamada que más consultas hizo a la base (Cloudflare permite 1.000 por llamada)
export const uso = { consultas: 0, ruta: "" };
// extra: otro origen, una sesión en la cabecera, siempre la misma conexión (ip) o (con «en») el servidor y las variables de otro colegio
export async function api(ruta, body, extra = {}) {
  const en = extra.en || { w, env };
  const [r, n] = await contando(() => en.w.fetch(new Request(ORIGEN + ruta, {
    method: body ? "POST" : "GET",
    headers: { origin: extra.origen || ORIGEN, "Content-Type": "application/json", "cf-connecting-ip": extra.ip || ip(), ...(extra.auth ? { Authorization: extra.auth } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), en.env));
  if (n > uso.consultas) Object.assign(uso, { consultas: n, ruta });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch (e) { j = t; }
  return [r.status, j];
}
// Un archivo sube solo en el cuerpo, con la sesión y el boleto en las cabeceras. Devuelve [estado, respuesta]
// extra.ruta: otra subida que no sea la de los materiales (las fotos de las noticias)
export async function subir(sesion, boleto, bytes, extra = {}) {
  const en = extra.en || { w, env };
  const r = await en.w.fetch(new Request(ORIGEN + (extra.ruta || "/curso/materiales/subir"), { method: "POST", headers: { origin: ORIGEN, Authorization: "Sesion " + sesion, "X-Boleto": boleto, "Content-Type": "application/octet-stream", ...(extra.largo === undefined ? {} : { "Content-Length": String(extra.largo) }) }, body: bytes }), en.env);
  return [r.status, await r.json()];
}
// El colegio en un servidor de verdad (http://localhost), para probar con el navegador lo que no se puede imitar: subir archivos
export async function servir(en = { w, env }) {
  const s = http.createServer(async (req, res) => {
    try {
      const cuerpo = await new Promise((ok) => { const b = []; req.on("data", (d) => b.push(d)); req.on("end", () => ok(Buffer.concat(b))); });
      const r = await en.w.fetch(new Request(origen + req.url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : cuerpo }), en.env);
      res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { res.writeHead(500); res.end(String((e && e.stack) || e)); }
  });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  const origen = "http://localhost:" + s.address().port;
  return { origen, cerrar: () => { s.closeAllConnections(); s.close(); } };
}
// Abre el enlace de un archivo, como lo haría el navegador. Devuelve la respuesta y sus bytes
export async function bajar(url, extra = {}) {
  const en = extra.en || { w, env };
  const r = await en.w.fetch(new Request(ORIGEN + url, { method: extra.metodo || "GET", headers: extra.headers || {} }), en.env);
  return { estado: r.status, h: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
}

// Entrar como profesor: código por correo y contraseña nueva
export async function entrar(correo, clave = "Prueba.2026x", extra = {}) {
  const [s1, j1] = await api("/curso/codigo", { quien: "profe", id: correo }, extra);
  if (s1 !== 200) throw new Error("codigo " + s1 + " " + JSON.stringify(j1));
  const [s2, j2] = await api("/curso/verificar", { quien: "profe", id: correo, codigo: estado.codigo }, extra);
  if (s2 !== 200) throw new Error("verificar " + s2 + " " + JSON.stringify(j2));
  const [, j3] = await api("/curso/clave", { sesion: j2.sesion, clave }, extra);
  return j3.sesion || j2.sesion;
}

// Lo mismo en el navegador, después de tocar «Entrar»: si la cuenta lo pide en un equipo nuevo, escribe el código que llegó al
// correo. Devuelve si lo pidió
export async function pasarCodigo(p) {
  await p.waitForSelector("#inCod, #inMenu .in-menu__grupo", { state: "attached" });
  const pide = !!(await p.$("#inCod"));
  if (pide) { await p.fill("#inCod", estado.codigo); await p.click("#inCodigo button[type=submit]"); await p.waitForSelector("#inMenu .in-menu__grupo", { state: "attached" }); }
  sq.exec("DELETE FROM envios_codigo");
  return pide;
}

// RUT inventados con dígito verificador correcto
const dv = (n) => { let s = 0, m = 2; for (const c of String(n).split("").reverse()) { s += +c * m; m = m === 7 ? 2 : m + 1; } const r = 11 - (s % 11); return r === 11 ? "0" : r === 10 ? "K" : String(r); };
export const rutDe = (n) => `${n}-${dv(n)}`;
export const NOMBRES = ["Ana", "Bruno", "Carla", "Diego", "Elena", "Felipe", "Gabriela", "Hugo", "Isidora", "Joaquín", "Karen", "Lucas", "Martina", "Nicolás", "Olivia", "Pablo", "Renata", "Sebastián", "Tamara", "Vicente", "Valentina", "Tomás", "Sofía", "Matías"];
export const APELLIDOS = ["Rojas Díaz", "Soto Muñoz", "Pérez Vega", "Contreras Silva", "Morales Fuentes", "Castro Reyes", "Torres Pizarro", "Araya Flores", "Núñez Tapia", "Vargas Herrera"];

// Resultado de las pruebas
let ok = 0, mal = 0;
export function prueba(nombre, cond, detalle) {
  if (cond) { ok++; console.log("  ✓ " + nombre); }
  else { mal++; console.log("  ✗ " + nombre + (detalle !== undefined ? "  → " + (typeof detalle === "string" ? detalle : JSON.stringify(detalle)).slice(0, 300) : "")); }
}
export function resumen() {
  console.log(`\n${ok} bien, ${mal} mal`);
  if (mal) process.exitCode = 1;
}
