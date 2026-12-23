// La intranet, la administración y la app completas en tu computador, sin Cloudflare: para probar cambios o mostrarlas
// a un colegio.
// Los correos no salen: el código para entrar aparece aquí, en la consola. El Google Drive también es de mentira: los
// archivos del banco de materiales y las fotos de las noticias quedan en .local/ (en la demo ya viene conectado).
//
//   node scripts/local.mjs                 colegio vacío (entra con admin@colegio.test)
//   node scripts/local.mjs --demo          «Colegio Demostración» con cursos, profesores, notas, agenda, avisos y noticias inventados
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
import { argumentos, RAIZ, versionCodigo } from "./comun.mjs";
import { crearDrive, pdfDePrueba } from "../pruebas/drive-falso.mjs";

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
const DB = { prepare: (s) => stmt(s), batch: (l) => { if (!l.length) throw new Error("D1_ERROR: No SQL statements detected."); sq.exec("BEGIN"); let out; try { out = l.map((x) => x.run()); sq.exec("COMMIT"); } catch (e) { sq.exec("ROLLBACK"); throw e; } return Promise.all(out); } };

// Correo de mentira: el código se muestra en la consola
const CORREO = "http://correo.local/exec";
let ultimoCodigo = null, callado = false, demoFamilia = null;
// Google Drive de mentira: cualquier dirección de script que termine en /exec sirve para conectarlo desde /admin/
const drive = crearDrive({ carpeta: path.join(CARPETA, a.demo ? "drive-demo" : "drive"), cuenta: "materiales@demo.test", clave: null });
const fetchReal = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  if (/^https:\/\/script\.google\.com\//.test(String(u))) { drive.url = String(u); return drive.fetch(drive.url, o); }
  if (drive.atiende(String(u))) return drive.fetch(String(u), o);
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
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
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
  const { modulos } = await (await w.fetch(new Request(ORIGEN + "/config"), env)).json();
  await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Demostración", corto: "Demostración", color: "#22577a", cursos: CURSOS.map((n) => ({ nombre: n, asignaturas: [] })), encargado: "Inspectoría General", avisar: ["inspectoria@demo.test"], modulos: { ...modulos, materiales: true, appMateriales: true, noticias: true, appNoticias: true, webNoticias: true } } });
  const filas = [];
  let k = 0;
  for (const curso of CURSOS) for (let i = 0; i < 28; i++, k++) filas.push({ rut: `${23000000 + k}-${dv(23000000 + k)}`, nombre: `${APE[(k * 7) % 20]} ${APE[(k * 3 + 5) % 20]}, ${NOM[(k * 11) % 30]}`, curso, ...(i % 7 === 5 ? {} : { imagen: i % 7 !== 3 }) });
  await api("/colegio/estudiantes/importar", { sesion: adm, filas, guardar: true });
  const PROFES = [["lenguaje@demo.test", "Paula Lenguaje Demo", "Lenguaje y Comunicación"], ["matematica@demo.test", "Jorge Matemática Demo", "Matemática"], ["historia@demo.test", "Marcela Historia Demo", "Historia, Geografía y Ciencias Sociales"], ["ciencias@demo.test", "Andrés Ciencias Demo", "Ciencias Naturales"], ["ingles@demo.test", "Claudia Inglés Demo", "Inglés"]];
  await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: PROFES.map(([correo, nombre, asig]) => ({ correo, nombre, cursos: CURSOS, asignaturas: Object.fromEntries(CURSOS.map((c) => [c, [asig]])) })) });
  for (const [i, c] of CURSOS.entries()) await api("/colegio/jefe", { sesion: adm, curso: c, correo: PROFES[i % PROFES.length][0] });
  const sesiones = {};
  for (const [correo, , asig] of PROFES) {
    const s = sesiones[correo] = await entrar(correo, "Demo.2026!");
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
    const s = sesiones[correo];
    for (const curso of CURSOS) await api("/curso/fecha", { sesion: s, fecha: { curso, fecha: enDias(2 + i * 3), hora: "08:00", titulo: `Prueba de ${asig.split(",")[0]}`, tipo: "prueba", asignatura: asig } });
  }
  await api("/direccion/aviso", { sesion: adm, aviso: { titulo: "Reunión de apoderados", texto: "El jueves a las 19:00 en la sala de cada curso. Les esperamos.", nivel: "importante", cursos: [], notificar: false } });
  // Banco de materiales: el Drive de mentira conectado y algunos materiales (uno solo para profesores)
  await api("/colegio/materiales/drive/clave", { sesion: adm });
  await api("/colegio/materiales/drive/conectar", { sesion: adm, url: "https://script.google.com/macros/s/AKfycbDemostracion/exec" });
  const MATERIALES = [
    ["matematica@demo.test", "Fracciones: guía de ejercicios", "ejercicios", "Matemática", ["7° básico A"], "20 ejercicios con respuestas al final. Unidad 1.", ["1. Calcula 1/2 + 1/4.", "2. Simplifica 12/18.", "3. ¿Cuánto es 3/5 de 40?"]],
    ["matematica@demo.test", "Pauta de la prueba de fracciones", "otro", "Matemática", ["7° básico A"], "Respuestas y puntaje de cada pregunta.", ["1. 3/4", "2. 2/3", "3. 24"], true],
    ["matematica@demo.test", "Video: ¿para qué sirven los porcentajes?", "video", "Matemática", ["7° básico A", "8° básico A"], "Míralo antes de la clase del lunes.", "https://www.youtube.com/results?search_query=porcentajes+matematica"],
    ["lenguaje@demo.test", "Guía de comprensión lectora: el cuento", "guia", "Lenguaje y Comunicación", ["7° básico A"], "Preguntas de inferencia y vocabulario.", ["Lee el cuento y responde.", "1. ¿Quién narra la historia?", "2. ¿Qué siente el protagonista al final?"]],
    ["lenguaje@demo.test", "Figuras literarias con ejemplos", "resumen", "Lenguaje y Comunicación", ["7° básico A", "8° básico A", "1° medio A"], "", ["Metáfora: tus ojos son dos luceros.", "Comparación: corre como el viento."]],
    ["historia@demo.test", "Lectura: la vida en la antigua Roma", "lectura", "Historia, Geografía y Ciencias Sociales", ["7° básico A"], "Dos páginas para leer en casa.", ["Roma nació a orillas del río Tíber.", "Sus habitantes se reunían en el foro."]],
    ["ciencias@demo.test", "Laboratorio: mezclas y sustancias puras", "guia", "Ciencias Naturales", ["7° básico A"], "Traer un vaso transparente y sal.", ["Materiales: agua, sal, arena y aceite.", "1. Mezcla el agua con la sal y observa."]],
  ];
  for (const [correo, titulo, tipo, asignatura, cursos, descripcion, que, soloProfes] of MATERIALES) {
    const s = sesiones[correo], pdf = typeof que === "string" ? null : pdfDePrueba(titulo, que);
    const j = await api("/curso/materiales/guardar", { sesion: s, titulo, tipo, asignatura, cursos, descripcion, soloProfes: !!soloProfes, ...(pdf ? { archivo: { nombre: "material.pdf", bytes: pdf.length } } : { enlace: que }) });
    if (!j.ok) throw new Error(`La demo no pudo guardar «${titulo}»: ${j.error}`);
    if (pdf) await w.fetch(new Request(ORIGEN + "/curso/materiales/subir", { method: "POST", headers: { origin: ORIGEN, Authorization: "Sesion " + s, "X-Boleto": j.boleto, "Content-Length": String(pdf.length), "cf-connecting-ip": "127.0.0.1" }, body: pdf }), env);
  }
  await noticiasDemo(adm, sesiones);
  const cods = await api("/colegio/app/codigos", { sesion: adm, curso: "7° básico A" });
  if (cods.estudiantes && cods.estudiantes[0]) {
    demoFamilia = { rut: cods.estudiantes[0].rut, codigo: cods.estudiantes[0].apo.codigo, version: versionCodigo() };
    fs.writeFileSync(path.join(CARPETA, "demo-familia.json"), JSON.stringify(demoFamilia));
  }
  console.log("  Listo.");
}

// Noticias inventadas: siete publicadas, dos por revisar y una devuelta. Las fotos son ilustraciones hechas para esto; las dos
// publicadas con foto traen la imagen ya armada (armada-….jpg), como la deja el navegador de quien publica
async function noticiasDemo(adm, sesiones) {
  const jpg = (n) => fs.readFileSync(new URL(`../pruebas/fotos/${n}.jpg`, import.meta.url)), ses = (correo) => sesiones[correo] || adm;
  const pedir = async (sesion, ruta, d) => { const j = await api("/curso/noticias" + ruta, { sesion, ...d }); if (j.error) throw new Error(`La demo no pudo con una noticia (${ruta}): ${j.error}`); return j; };
  const subir = async (sesion, boleto, b) => { const r = await w.fetch(new Request(ORIGEN + "/curso/noticias/subir", { method: "POST", headers: { origin: ORIGEN, Authorization: "Sesion " + sesion, "X-Boleto": boleto, "Content-Length": String(b.length), "cf-connecting-ip": "127.0.0.1" }, body: b }), env); if (!r.ok) throw new Error("La demo no pudo subir una foto: " + (await r.text())); };
  const muestra = new Date(Date.now() + 12 * 864e5); while ([0, 6].includes(muestra.getUTCDay())) muestra.setUTCDate(muestra.getUTCDate() + 1);
  const octavo = (await pedir(ses("matematica@demo.test"), "/curso", { curso: "8° básico A" })).estudiantes.find((e) => e.si);
  const LISTA = [
    ["lenguaje@demo.test", "foto", { etiqueta: "Semana del libro", titulo: "La biblioteca estrenó rincón de lectura", bajada: "Cada curso eligió un cuento y lo leyó en voz alta para otro curso." }, "El rincón queda abierto en los dos recreos, con más de cien libros para llevar a la casa.\n\nGracias a las familias que donaron libros.", { fotos: ["biblioteca"], armada: "libro" }],
    ["direccion@demo.test", "aviso", { nivel: "cambio", titulo: "El viernes la salida es a las 13:00", bajada: "Habrá reunión de profesores. El almuerzo se entrega igual.", vence: "Vale solo para este viernes" }, ""],
    ["historia@demo.test", "ficha", { etiqueta: "Salida pedagógica", titulo: "7° básico va al museo", filas: "Salida: 08:30, desde la entrada principal\nRegreso: 13:00\nLlevar: colación, agua y jockey\nPermiso: firmado, hasta el miércoles" }, "", { cursos: ["7° básico A"] }],
    ["ciencias@demo.test", "galeria", { titulo: "Una feria con ciencia, huerto y deporte", bajada: "Lo que mostraron los cursos en la feria del colegio." }, "El 7° básico A mostró un filtro de agua hecho con arena y carbón. El 5° básico A presentó su huerto y el 1° medio A jugó la final de vóleibol.", { fotos: ["feria", "huerto", "cancha"], armada: "feria" }],
    ["direccion@demo.test", "fecha", { titulo: "Muestra de proyectos", dia: muestra.toISOString().slice(0, 10), hora: "10:00", lugar: "Patio techado" }, "Cada curso presenta lo que hizo este semestre. Las familias pueden venir."],
    ["lenguaje@demo.test", "dato", { etiqueta: "Biblioteca", numero: "312", titulo: "libros prestados este semestre", bajada: "En el semestre anterior fueron 180." }, ""],
    ["ingles@demo.test", "titular", { etiqueta: "Talleres", titulo: "El taller de inglés suma un segundo grupo", bajada: "Parte el lunes, de 15:30 a 16:30, en la sala 12. Quedan cupos para 5° y 6° básico." }, ""],
    ["lenguaje@demo.test", "cita", { frase: "Cuando leen en voz alta, hasta los más callados quieren seguir.", autor: "Paula Lenguaje Demo", cargo: "Profesora de Lenguaje" }, "", { fotos: ["profesora"], queda: "propuesta" }],
    ["matematica@demo.test", "felicita", { etiqueta: "Felicitaciones", nombre: octavo.corto, titulo: "Primer lugar en el torneo interescolar de ajedrez", curso: "8° básico A" }, "", { fotos: ["estudiante"], personas: { "8° básico A": [octavo.id] }, queda: "propuesta" }],
    ["lenguaje@demo.test", "titular", { etiqueta: "Concurso", titulo: "Se abre el concurso de cuentos breves", bajada: "Máximo una página, con tema libre. Se entrega en la biblioteca." }, "", { queda: "devuelta" }],
  ];
  for (const [i, [correo, diseno, datos, texto, o = {}]] of LISTA.entries()) {
    const s = ses(correo), fotos = (o.fotos || []).map(jpg);
    const n = await pedir(s, "/guardar", { diseno, datos, texto, cursos: o.cursos || [], personas: o.personas || {}, sinEst: !!fotos.length && !o.personas, fotos: fotos.map((b) => ({ bytes: b.length, ancho: 1500, alto: 1500 })) });
    for (const x of n.boletos) await subir(s, x.boleto, fotos[x.orden]);
    const { t } = await pedir(s, "/enviar", { id: n.id, t: n.t });
    if (o.queda === "devuelta") await pedir(adm, "/devolver", { id: n.id, t, comentario: "Falta decir hasta qué día se puede entregar." });
    if (o.queda) continue;
    if (o.armada) {
      const l = { web: jpg(`armada-${o.armada}-web`), post: jpg(`armada-${o.armada}-post`) };
      const { boletos } = await pedir(adm, "/imagenes", { id: n.id, t, imagenes: { web: { bytes: l.web.length, ancho: 1200, alto: 630 }, post: { bytes: l.post.length, ancho: 1080, alto: 1350 } } });
      for (const x of boletos) await subir(adm, x.boleto, l[x.uso]);
    }
    await pedir(adm, "/publicar", { id: n.id, t, app: true, web: !o.cursos });
    sq.prepare("UPDATE noticias SET publicada = ? WHERE id = ?").run(Date.now() - i * 55 * 3600e3, n.id); // una cada dos días, más o menos
  }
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
  App familias:    ${ORIGEN}/app/${demoFamilia ? `   (apoderado de prueba: RUT ${demoFamilia.rut}, código ${demoFamilia.codigo})` : ""}${a.demo ? `
  Noticias:        ${ORIGEN}/noticias/   (página pública)` : ""}
  ${a.demo ? `Entra como direccion@demo.test (o lenguaje@, matematica@, historia@, ciencias@, ingles@demo.test)
  con la contraseña Demo.2026!` : `Primera vez: entra con admin@colegio.test y toca «Primera vez u olvidé mi contraseña».
  El código aparece aquí.`}
  Para cerrar: Ctrl+C (o cierra esta ventana)
${a.demo && !nueva && (!demoFamilia || demoFamilia.version !== versionCodigo()) ? `
  Esta demo la creaste con una versión anterior y no trae lo más nuevo. Si quieres verlo, cierra esta ventana, borra la
  carpeta .local (son solo datos inventados) y ábrela de nuevo.
` : ""}`);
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
