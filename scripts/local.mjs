// La intranet, la administración y la app completas en tu computador, sin Cloudflare: para probar cambios o mostrarlas
// a un colegio.
// Los correos no salen: el código para entrar aparece aquí, en la consola.
//
//   node scripts/local.mjs                 colegio vacío (entra con admin@colegio.test)
//   node scripts/local.mjs --demo          «Colegio Demostración» con cursos, profesores, notas, agenda y avisos inventados
//   node scripts/local.mjs --puerto 8790   otro puerto
//   node scripts/local.mjs --borrar        empieza de cero (borra .local/)
//   node scripts/local.mjs --abrir         abre el navegador cuando está lista
// En Windows basta con hacer doble clic en probar-en-mi-computador.bat (no necesita npm install).
// Los datos quedan en .local/ (no se sube a GitHub).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { argumentos, RAIZ } from "./comun.mjs";

const a = argumentos();
const PUERTO = +a.puerto || 8787, ORIGEN = `http://localhost:${PUERTO}`;
const CARPETA = path.join(RAIZ, ".local");
if (a.borrar) fs.rmSync(CARPETA, { recursive: true, force: true });
fs.mkdirSync(CARPETA, { recursive: true });
const archivoBase = path.join(CARPETA, a.demo ? "demo.sqlite" : "colegio.sqlite");
const nueva = !fs.existsSync(archivoBase);
const sq = new DatabaseSync(archivoBase);

// D1 sobre SQLite
const stmt = (sql, args = []) => ({
  bind: (...x) => stmt(sql, x),
  run: async () => (/RETURNING/i.test(sql) ? { results: sq.prepare(sql).all(...args), meta: {} } : { meta: { changes: sq.prepare(sql).run(...args).changes } }),
  first: async () => sq.prepare(sql).get(...args) || null,
  all: async () => ({ results: sq.prepare(sql).all(...args) }),
});
const DB = { prepare: (s) => stmt(s), batch: (l) => { sq.exec("BEGIN"); let out; try { out = l.map((x) => x.run()); sq.exec("COMMIT"); } catch (e) { sq.exec("ROLLBACK"); throw e; } return Promise.all(out); } };

// Correo de mentira: el código se muestra en la consola
const CORREO = "http://correo.local/exec";
let ultimoCodigo = null, callado = false, demoFamilia = null;
const fetchReal = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  if (String(u) === CORREO) {
    const b = JSON.parse(o.body);
    if (callado) { ultimoCodigo = b.codigo || ultimoCodigo; return new Response("ok"); }
    if (b.codigo) { ultimoCodigo = b.codigo; console.log(`\n  ✉  Código para ${b.para}: ${b.codigo}\n`); }
    else console.log(`\n  ✉  Correo a ${b.para}: «${b.asunto}»\n`);
    return new Response("ok");
  }
  return fetchReal(u, o);
};

const PUBLICO = path.join(RAIZ, "publico");
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };
const ASSETS = {
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(PUBLICO, p);
    if (!f.startsWith(PUBLICO)) return new Response("No", { status: 403 });
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) return Response.redirect(new URL(req.url).origin + new URL(req.url).pathname + "/", 307);
    if (!fs.existsSync(f)) return new Response("No encontrado", { status: 404 });
    return new Response(fs.readFileSync(f), { headers: { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" } });
  },
};

const { default: w } = await import("../servidor/worker.js");
const env = { DB, ASSETS, CORREO_URL: CORREO, CORREO_CLAVE: "local", ADMIN_CORREO: a.demo ? "direccion@demo.test" : "admin@colegio.test", ADMIN_NOMBRE: "Dirección", COLEGIO_NOMBRE: a.demo ? "Colegio Demostración" : "Mi colegio" };

const api = async (ruta, body) => {
  const r = await w.fetch(new Request(ORIGEN + ruta, { method: "POST", headers: { origin: ORIGEN, "Content-Type": "application/json", "cf-connecting-ip": "127.0.0.1" }, body: JSON.stringify(body) }), env);
  return r.json();
};
const entrar = async (correo, clave) => {
  await api("/curso/codigo", { quien: "profe", id: correo });
  const j = await api("/curso/verificar", { quien: "profe", id: correo, codigo: ultimoCodigo });
  return (await api("/curso/clave", { sesion: j.sesion, clave })).sesion;
};

// Datos inventados para mostrar la intranet
async function llenarDemo() {
  const dv = (n) => { let s = 0, m = 2; for (const c of String(n).split("").reverse()) { s += +c * m; m = m === 7 ? 2 : m + 1; } const r = 11 - (s % 11); return r === 11 ? "0" : r === 10 ? "K" : String(r); };
  const NOM = ["Ana", "Bruno", "Carla", "Diego", "Elena", "Felipe", "Gabriela", "Hugo", "Isidora", "Joaquín", "Karen", "Lucas", "Martina", "Nicolás", "Olivia", "Pablo", "Renata", "Sebastián", "Tamara", "Vicente", "Valentina", "Tomás", "Sofía", "Matías", "Javiera", "Benjamín", "Florencia", "Agustín", "Antonia", "Maximiliano"];
  const APE = ["Rojas", "Soto", "Pérez", "Contreras", "Morales", "Castro", "Torres", "Araya", "Núñez", "Vargas", "Díaz", "Muñoz", "Vega", "Silva", "Fuentes", "Reyes", "Pizarro", "Flores", "Tapia", "Herrera"];
  const CURSOS = ["5° básico A", "6° básico A", "7° básico A", "8° básico A", "1° medio A", "2° medio A"];
  console.log("  Preparando el Colegio Demostración…");
  const adm = await entrar("direccion@demo.test", "Demo.2026!");
  await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Demostración", corto: "Demostración", color: "#22577a", cursos: CURSOS.map((n) => ({ nombre: n, asignaturas: [] })), encargado: "Inspectoría General", avisar: ["inspectoria@demo.test"] } });
  const filas = [];
  let k = 0;
  for (const curso of CURSOS) for (let i = 0; i < 28; i++, k++) filas.push({ rut: `${23000000 + k}-${dv(23000000 + k)}`, nombre: `${APE[(k * 7) % 20]} ${APE[(k * 3 + 5) % 20]}, ${NOM[(k * 11) % 30]}`, curso });
  await api("/colegio/estudiantes/importar", { sesion: adm, filas, guardar: true });
  const PROFES = [["lenguaje@demo.test", "Paula Lenguaje Demo", "Lenguaje y Comunicación"], ["matematica@demo.test", "Jorge Matemática Demo", "Matemática"], ["historia@demo.test", "Marcela Historia Demo", "Historia, Geografía y Ciencias Sociales"], ["ciencias@demo.test", "Andrés Ciencias Demo", "Ciencias Naturales"], ["ingles@demo.test", "Claudia Inglés Demo", "Inglés"]];
  await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: PROFES.map(([correo, nombre, asig]) => ({ correo, nombre, cursos: CURSOS, asignaturas: Object.fromEntries(CURSOS.map((c) => [c, [asig]])) })) });
  for (const [i, c] of CURSOS.entries()) await api("/colegio/jefe", { sesion: adm, curso: c, correo: PROFES[i % PROFES.length][0] });
  for (const [correo, , asig] of PROFES) {
    const s = await entrar(correo, "Demo.2026!");
    for (const curso of CURSOS) {
      const cur = await api("/curso/intranet/curso", { sesion: s, curso });
      const ids = cur.estudiantes.map((e) => e.id);
      const EVS = [["Unidad 1", "2026-04-10", "producto"], ["Disertación", "2026-05-20", "proceso"], ["Unidad 2", "2026-06-12", "producto"], ["Unidad 3", "2026-09-15", "producto"], ["Trabajo de investigación", "2026-10-20", "proceso"], ["Unidad 4", "2026-11-18", "producto"]];
      for (const [n, [t, fecha, grupo]] of EVS.entries())
        await api("/curso/evaluaciones/guardar", { sesion: s, curso, asignatura: asig, tipo: t.startsWith("Unidad") ? "Prueba" : t.startsWith("Trabajo") ? "Trabajo" : "Disertación", titulo: t, fecha, grupo,
          notas: Object.fromEntries(ids.map((id, i) => [id, (3.6 + ((i * 7 + n * 5 + correo.length) % 34) / 10).toFixed(1)])) });
    }
  }
  // App: fechas próximas, un aviso del colegio y los códigos de 7° básico A
  const enDias = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  for (const [i, [correo, , asig]] of PROFES.entries()) {
    const s = await entrar(correo, "Demo.2026!");
    for (const curso of CURSOS) await api("/curso/fecha", { sesion: s, fecha: { curso, fecha: enDias(2 + i * 3), hora: "08:00", titulo: `Prueba de ${asig.split(",")[0]}`, tipo: "prueba", asignatura: asig } });
  }
  await api("/direccion/aviso", { sesion: adm, aviso: { titulo: "Reunión de apoderados", texto: "El jueves a las 19:00 en la sala de cada curso. Les esperamos.", nivel: "importante", cursos: [], notificar: false } });
  const cods = await api("/colegio/app/codigos", { sesion: adm, curso: "7° básico A" });
  if (cods.estudiantes && cods.estudiantes[0]) {
    demoFamilia = { rut: cods.estudiantes[0].rut, codigo: cods.estudiantes[0].apo.codigo };
    fs.writeFileSync(path.join(CARPETA, "demo-familia.json"), JSON.stringify(demoFamilia));
  }
  console.log("  Listo.");
}

const servidor = http.createServer(async (req, res) => {
  try {
    const cuerpo = await new Promise((ok) => { const b = []; req.on("data", (d) => b.push(d)); req.on("end", () => ok(Buffer.concat(b))); });
    const h = { ...req.headers, "cf-connecting-ip": "127.0.0.1" };
    const r = await w.fetch(new Request(ORIGEN + req.url, { method: req.method, headers: h, body: ["GET", "HEAD"].includes(req.method) ? undefined : cuerpo }), env);
    const cab = {}; r.headers.forEach((v, k2) => { cab[k2] = v; });
    res.writeHead(r.status, cab);
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end(String(e && e.stack || e)); }
});
servidor.listen(PUERTO, async () => {
  if (a.demo && nueva) { callado = true; await llenarDemo(); callado = false; }
  else if (a.demo) { try { demoFamilia = JSON.parse(fs.readFileSync(path.join(CARPETA, "demo-familia.json"), "utf8")); } catch (e) { /* demo antigua: sin código guardado */ } }
  console.log(`
  Intranet:        ${ORIGEN}/intranet/
  Administración:  ${ORIGEN}/admin/
  App familias:    ${ORIGEN}/app/${demoFamilia ? `   (apoderado de prueba: RUT ${demoFamilia.rut}, código ${demoFamilia.codigo})` : ""}
  ${a.demo ? `Entra como direccion@demo.test (o lenguaje@, matematica@, historia@, ciencias@, ingles@demo.test)
  con la contraseña Demo.2026!` : `Primera vez: entra con admin@colegio.test y toca «Primera vez u olvidé mi contraseña».
  El código aparece aquí.`}
  Para cerrar: Ctrl+C (o cierra esta ventana)
`);
  if (a.abrir) {
    const url = ORIGEN + "/";
    const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
    try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => null).unref(); } catch (e) { /* sin navegador: se abre a mano */ }
  }
});
servidor.on("error", (e) => {
  console.error(e && e.code === "EADDRINUSE" ? `\n  ✗ El puerto ${PUERTO} está ocupado (¿ya la tienes abierta en otra ventana?). Ciérrala o usa --puerto 8790.\n` : String(e));
  process.exit(1);
});
