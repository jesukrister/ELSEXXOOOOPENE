// Arnés de pruebas: el servidor real (servidor/worker.js) con una base SQLite en memoria en vez de D1.
// Solo datos inventados. Necesita Node 22.5 o más nuevo (node:sqlite).
import { DatabaseSync } from "node:sqlite";
import w from "../servidor/worker.js";
export { w };

export const sq = new DatabaseSync(":memory:");
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  run: async () => (/RETURNING/i.test(sql) ? { results: sq.prepare(sql).all(...args), meta: {} } : { meta: { changes: sq.prepare(sql).run(...args).changes } }),
  first: async () => sq.prepare(sql).get(...args) || null,
  all: async () => ({ results: sq.prepare(sql).all(...args) }),
});
export const DB = {
  prepare: (s) => stmt(s),
  batch: (l) => { sq.exec("BEGIN"); let out; try { out = l.map((x) => x.run()); sq.exec("COMMIT"); } catch (e) { sq.exec("ROLLBACK"); throw e; } return Promise.all(out); },
};

// Los correos no salen: quedan en «correos» (el último código, en «codigo»)
export const correos = [];
export const estado = { codigo: null, correoFalla: false };
// Notificaciones que «salieron» (a qué celular)
export const empujes = [];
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
  // Servicio de notificaciones de prueba: «/vencido…» responde 410 (el celular ya no existe)
  if (u.startsWith("https://push.prueba/")) {
    empujes.push({ endpoint: u, auth: (o.headers || {}).Authorization || "" });
    return new Response("", { status: u.includes("/vencido") ? 410 : 201 });
  }
  if (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u)) return fetchReal(u, o);
  throw new Error("Las pruebas no salen a internet: " + u);
};

// Archivos de publico/ como los serviría Cloudflare (Workers Static Assets)
import fs from "node:fs";
import path from "node:path";
const PUBLICO = new URL("../publico/", import.meta.url).pathname;
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".txt": "text/plain" };
export const ASSETS = {
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(PUBLICO, p);
    if (!f.startsWith(PUBLICO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      if (fs.existsSync(f + "/index.html")) return Response.redirect(new URL(req.url).origin + p + "/", 307);
      return new Response("No encontrado", { status: 404 });
    }
    return new Response(fs.readFileSync(f), { headers: { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" } });
  },
};

export const ORIGEN = "https://intranet.colegio-ejemplo.test";
export const env = { DB, ASSETS, CORREO_URL: "https://correo.prueba/exec", CORREO_CLAVE: "clave-de-prueba", ADMIN_CORREO: "direccion@colegio-ejemplo.test", ADMIN_NOMBRE: "Dirección", COLEGIO_NOMBRE: "Colegio Ejemplo" };

export const ip = () => "10.9." + Math.floor(Math.random() * 250) + "." + Math.floor(Math.random() * 250);
export async function api(ruta, body, extra = {}) {
  const r = await w.fetch(new Request(ORIGEN + ruta, {
    method: body ? "POST" : "GET",
    headers: { origin: extra.origen || ORIGEN, "Content-Type": "application/json", "cf-connecting-ip": ip(), ...(extra.auth ? { Authorization: extra.auth } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch (e) { j = t; }
  return [r.status, j];
}

// Entrar como profesor: código por correo y contraseña nueva
export async function entrar(correo, clave = "Prueba.2026x") {
  const [s1, j1] = await api("/curso/codigo", { quien: "profe", id: correo });
  if (s1 !== 200) throw new Error("codigo " + s1 + " " + JSON.stringify(j1));
  const [s2, j2] = await api("/curso/verificar", { quien: "profe", id: correo, codigo: estado.codigo });
  if (s2 !== 200) throw new Error("verificar " + s2 + " " + JSON.stringify(j2));
  const [, j3] = await api("/curso/clave", { sesion: j2.sesion, clave });
  return j3.sesion || j2.sesion;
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
