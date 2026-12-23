// Prueba en el navegador de los diez diseños de las noticias, sin servidor ni base: cada uno en los cuatro tamaños, con textos
// cortos, normales y al máximo de letras, con un nombre de colegio corto y uno larguísimo, sin logo y sin foto. Mira que nada
// se salga de la hoja, que ningún texto quede encima de otro ni toque la línea de abajo, que lo normal no se corte, que cuando
// algo no cabe se avise y que el texto siempre se lea sobre el color del colegio. Deja la lámina con los diez en capturas/.
// node pruebas/disenos-noticias.test.mjs
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
let bien = 0, mal = 0;
const prueba = (n, ok, d) => { if (ok) { bien++; console.log("  ✓ " + n); } else { mal++; console.log("  ✗ " + n + (d !== undefined ? "  → " + JSON.stringify(d).slice(0, 900) : "")); } };
const PUBLICO = new URL("../publico/", import.meta.url).pathname, FOTOS = new URL("./fotos/", import.meta.url).pathname, TIPOS = { ".js": "text/javascript", ".woff2": "font/woff2", ".jpg": "image/jpeg" };
const sitio = http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split("?")[0]);
  if (p === "/") { r.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return r.end("<!doctype html><title>Diseños</title><body>"); }
  fs.readFile(p.startsWith("/fotos/") ? path.join(FOTOS, path.basename(p)) : path.join(PUBLICO, path.normalize(p)), (e, b) => { r.writeHead(e ? 404 : 200, { "Content-Type": TIPOS[path.extname(p)] || "application/octet-stream" }); r.end(e ? "" : b); });
});
await new Promise((ok) => sitio.listen(0, "127.0.0.1", ok));
const navegador = await chromium.launch(), p = await navegador.newPage({ viewport: { width: 1520, height: 900 }, deviceScaleFactor: 2 }), errores = []; p.on("pageerror", (e) => errores.push(e.message));
await p.goto(`http://127.0.0.1:${sitio.address().port}/`); await p.addScriptTag({ url: "/base/noticias.js" });
prueba("las dos letras de los diseños cargan desde el propio paquete", await p.evaluate(() => window.NOTICIAS.cargarLetras(true)));

const R = await p.evaluate(async () => {
  const N = window.NOTICIAS, C = CanvasRenderingContext2D.prototype, pinta = C.fillText; let l = [];
  // Cada texto que se pinta queda anotado, con la caja que ocupa en la hoja
  C.fillText = function (t, X, Y) {
    const m = this.measureText(t), al = this.textAlign, w = m.width, x0 = al === "center" ? X - w / 2 : al === "right" ? X - w : X, M = this.getTransform();
    l.push({ t, f: this.font, e: this.letterSpacing, px: parseFloat(/([\d.]+)px/.exec(this.font)[1]), X: x0, Y, a: x0 * M.a + M.e, b: (x0 + w) * M.a + M.e, c: (Y - m.actualBoundingBoxAscent) * M.d + M.f, d: (Y + m.actualBoundingBoxDescent) * M.d + M.f }); return pinta.apply(this, arguments);
  };
  const lienzo = () => document.createElement("canvas"), foto = lienzo(); foto.width = 1200; foto.height = 900; foto.getContext("2d").fillRect(0, 0, 1200, 900);
  const largo = (n) => "Jóvenes de séptimo básico presentaron su proyecto de reciclaje y ganaron el primer lugar en la feria regional organizada por la municipalidad, que premió además el trabajo de las familias y del equipo de aseo durante todo este año".slice(0, n).trim();
  const base = { dia: "2027-09-15", foto, fotos: [foto, foto, foto, foto], nivel: "cambio" }, TEXTOS = {
    corto: { ...base, etiqueta: "Arte", titulo: "¡Gol!", bajada: "Hoy.", numero: "7", frase: "Aprendí a leer.", autor: "Jo Ay", cargo: "2° A", hora: "9:00", lugar: "Patio", nombre: "Jorge", curso: "1° B", vence: "Hoy", cabecera: "Hoy", filas: "Día: lunes", otras: "Una" },
    normal: { ...base, nivel: "info", etiqueta: "Matrícula 2027", titulo: "El equipo ganó la copa y llegó feliz", bajada: "Se hace en la app, con los datos del año pasado ya puestos.", numero: "94 %", frase: "Cuando entienden para qué sirve, son ellos los que piden otro ejercicio.", autor: "Magdalena Poblete", cargo: "Docente de Matemática", hora: "19:00", lugar: "Gimnasio del colegio", nombre: "Magdalena Poblete", curso: "8° básico B", vence: "Vale solo para el martes 18 de mayo", cabecera: "El Valle al día", filas: "Cuándo: viernes 23 de abril\nSalida: 08:30, desde la entrada\nRegreso: 13:00\nLlevar: colación y agua", otras: "La biblioteca abre en los recreos\nVuelve el taller de ajedrez" },
    justo: { ...base, titulo: largo(60), numero: "100 %", frase: largo(90), autor: "Ana Rojas", nombre: "Ana Rojas", filas: "Cuándo: viernes\nLlevar: agua" },
    sinfoto: { ...base, foto: null, fotos: [], titulo: "Hoy abre la biblioteca", numero: "12", frase: "Leer en voz alta nos cambió el recreo.", autor: "Ana Rojas", nombre: "Ana Rojas", filas: "Cuándo: viernes" },
    maximo: { ...base, nivel: "urgente", etiqueta: largo(34), titulo: largo(110), bajada: largo(220), numero: "1.234.567", frase: largo(200), autor: "Estudiantes de la brigada ecológica", cargo: "Séptimo y octavo básico, jornada de tarde", hora: "19:00 a 21:30", lugar: "Gimnasio techado del edificio de enseñanza media", nombre: "Equipo de olimpiadas de matemática y ciencias", curso: "Séptimo y octavo básico", vence: "Vale desde el martes 18 hasta el viernes 28", cabecera: "El diario del colegio 2027", filas: Array.from({ length: 7 }, (_, i) => `Dato ${i + 1}: ${largo(48)}`).join("\n"), otras: [largo(85), largo(80), largo(85)].join("\n") },
  };
  const r = { n: 0, fuera: [], encima: [], cortos: [], maximos: [], calla: [], tocan: [], pares: 0 };
  for (const nombre of ["Colegio Ejemplo", "Escuela Básica Particular Subvencionada Nuestra Señora del Valle Hermoso"]) {
    const col = await N.colegio({ nombre, color: "#1f4e8c", logo: "" });
    for (const [j, d] of Object.entries(TEXTOS)) for (const id of N.ORDEN) for (const f in N.FORMATOS) {
      l = []; const c = lienzo(), no = N.dibujar(c, id, f, d, col), v = l.filter((q) => q.c > -50 && q.t.trim()), donde = `${nombre.slice(0, 7)} · ${j} · ${id} · ${f}`, punto = v.some((q) => q.t.includes("…")); r.n++;
      v.forEach((q) => { if (q.a < -1 || q.b > c.width + 1 || q.c < -1 || q.d > c.height + 1) r.fuera.push(`${donde}: «${q.t.slice(0, 40)}»`); });
      for (let i = 0; i < v.length; i++) for (let k = i + 1; k < v.length; k++) { const A = v[i], B = v[k], par = A.f === B.f && Math.abs(A.Y - B.Y) > 1, ox = Math.min(A.b, B.b) - Math.max(A.a, B.a), oy = Math.min(A.d, B.d) - Math.max(A.c, B.c); if (ox > 2 && oy > (par ? A.px * .12 : 1)) r.encima.push(`${donde}: «${A.t.slice(0, 28)}» y «${B.t.slice(0, 28)}»`); }
      if (no || punto) (j === "maximo" ? r.maximos : r.cortos).push(donde); if (punto && !no) r.calla.push(donde);
    }
  }
  // Lo que se corta o no entra tiene que avisarse siempre
  const col = await N.colegio({ nombre: "Colegio Ejemplo", color: "#1f4e8c" }), avisa = (id, d) => N.dibujar(lienzo(), id, "post", { ...TEXTOS.normal, ...d }, col, .1);
  r.avisos = [avisa("ficha", { filas: "a: 1\nb: 2\nc: 3\nd: 4\ne: 5\nf: 6\ng: 7" }), avisa("ficha", { filas: "a: 1\nb: 2\nc: 3\nd: 4\ne: 5\nf: 6\ng: 7\nh: 8" }), avisa("diario", { otras: "a\nb\nc" }), avisa("diario", { otras: "a\nb\nc\nd" }), avisa("titular", { titulo: largo(230) + " " + largo(230) + " " + largo(230) + " " + largo(230) }), avisa("titular", {})];
  // Dos líneas seguidas de un título apretado: se pinta cada una en su lienzo y se mira que no compartan ni un punto
  const A = lienzo(), B = lienzo(); A.width = B.width = 1200; A.height = B.height = 420; const xa = A.getContext("2d", { willReadFrequently: true }), xb = B.getContext("2d", { willReadFrequently: true });
  const toca = (p1, p2) => {
    for (const [x, q] of [[xa, p1], [xb, p2]]) { x.clearRect(0, 0, 1200, 420); x.font = q.f; x.letterSpacing = q.e; pinta.call(x, q.t, q.X - Math.min(p1.X, p2.X) + 20, q.Y - p1.Y + 120); }
    const a = xa.getImageData(0, 100, 1200, 300).data, b = xb.getImageData(0, 100, 1200, 300).data, fila = 1200 * 4; let n = 0;
    for (let i = 3; i < a.length - fila; i += 4) if (a[i] > 128 && (b[i] > 128 || b[i + fila] > 128)) n++; return n;
  };
  for (const titulo of ["El huerto del colegio dio sus primeras lechugas", "Hoy llegaron por fin los libros del plan lector para biblioteca", "El equipo ganó la copa de vóleibol y llegó feliz", "Proyecto de huerto: aprender y plantar", "Jóvenes que juegan ajedrez y ayudan", "Papás y apoderados: jornada de lectura", "Grupo folclórico viajó a bailar", "Apoyo psicopedagógico para todo el ciclo", "Mejoró el patio: hay plaza, juegos y bebederos", "Llegó el equipo que ganó la olimpiada"])
    for (const id of ["titular", "fecha", "ficha", "galeria", "felicita", "aviso", "diario"]) for (const f of ["post", "web"]) {
      l = []; N.dibujar(lienzo(), id, f, { ...TEXTOS.normal, titulo, nombre: titulo.split(" ").slice(0, 4).join(" ") }, col);
      for (let i = 1; i < l.length; i++) if (l[i].f === l[i - 1].f && l[i].px > 30 && l[i].Y > l[i - 1].Y && l[i].Y - l[i - 1].Y < l[i].px * 1.4) { r.pares++; const n = toca(l[i - 1], l[i]); if (n) r.tocan.push(`${id} · ${f}: «${l[i - 1].t}» y «${l[i].t}» (${n})`); }
    }
  // El color del colegio: el texto encima, el texto de ese color sobre blanco y el número grande sobre el fondo claro
  r.colores = ["#ffd400", "#ffffff", "#000000", "#7f7f7f", "#00a3a3", "#e4572e", "#2d6a4f", "#1f4e8c", "#ff66b2", "#a3e635", "#757575", "#0ea5e9"].filter((c) => { const P = N.paleta(c); return N.contraste(P.sobre, c) < 4.5 || N.contraste(P.tx, "#ffffff") < 4.5 || N.contraste(P.num, P.cl) < 2.7; });
  C.fillText = pinta; return r;
});
prueba(`${R.n} dibujos: ningún texto se sale de la hoja`, R.n === 400 && !R.fuera.length, R.fuera);
prueba("ningún texto queda encima de otro", !R.encima.length, R.encima);
prueba("con textos cortos y normales no se corta nada, tampoco con un nombre de colegio larguísimo", !R.cortos.length, R.cortos);
prueba("con todos los campos al máximo solo se corta la galería, que tiene un cuadro chico", R.maximos.every((x) => /galeria/.test(x)), R.maximos);
prueba("si algo no cabe, siempre avisa", !R.calla.length && JSON.stringify(R.avisos) === JSON.stringify([false, true, false, true, true, false]), [R.calla, R.avisos]);
prueba(`${R.pares} pares de líneas de títulos: las letras de una no tocan las de la otra`, R.pares > 150 && !R.tocan.length, [R.pares, R.tocan]);
prueba("el texto se lee sobre cualquier color de colegio", !R.colores.length, R.colores);

// La lámina con los diez diseños, con datos inventados y las ilustraciones de pruebas/fotos
const cortes = await p.evaluate(async () => {
  const N = window.NOTICIAS, col = await N.colegio({ nombre: "Colegio Ejemplo del Valle", color: "#2d6a4f", logo: "" }), im = {}, z = document.createElement("div"), cortes = [], EJEMPLOS = {
    foto: { etiqueta: "Ciencias", titulo: "Un filtro de agua hecho en clases ganó la feria comunal", bajada: "Lo construyó el 7° básico A con arena, carbón y botellas recicladas.", foto: "feria" },
    titular: { etiqueta: "Matrícula 2027", titulo: "La matrícula abre el lunes 4 de enero", bajada: "Se hace en la app, con los datos del año pasado ya puestos. Quienes necesiten ayuda pueden venir a secretaría de 9:00 a 13:00." },
    dato: { etiqueta: "Asistencia de noviembre", numero: "94 %", titulo: "El mes con más asistencia del año", bajada: "Gracias a las familias por llegar todos los días." },
    cita: { frase: "Cuando entienden para qué sirve, son ellos los que piden otro ejercicio.", autor: "Elena Ríos", cargo: "Profesora de Matemática", foto: "profesora" },
    fecha: { titulo: "Primera reunión de apoderados", dia: "2027-03-11", hora: "19:00", lugar: "Gimnasio del colegio" },
    ficha: { etiqueta: "Salida pedagógica", titulo: "5° básico va al museo", filas: "Cuándo: viernes 23 de abril\nSalida: 08:30, desde la entrada principal\nRegreso: 13:00\nLlevar: colación, agua y jockey\nPermiso: autorizar en la app hasta el miércoles 21" },
    galeria: { titulo: "Una semana llena de vida", bajada: "Huerto, biblioteca, vóleibol y patio: lo que hicieron los cursos en octubre.", fotos: ["huerto", "biblioteca", "cancha", "patio"] },
    felicita: { etiqueta: "Felicitaciones", nombre: "Tomás Herrera", titulo: "Primer lugar en la olimpiada regional de matemática", curso: "8° básico B", foto: "estudiante" },
    aviso: { nivel: "cambio", titulo: "Mañana la salida es a las 12:30", bajada: "Habrá corte de agua en el sector. El almuerzo se entrega igual.", vence: "Vale solo para el martes 18 de mayo" },
    diario: { cabecera: "El Valle al día", titulo: "El huerto del colegio dio sus primeras lechugas", bajada: "Tres cursos lo riegan por turnos y la primera cosecha se repartió entre las familias.", otras: "La biblioteca abre también en los recreos\nVóleibol femenino pasó a la final comunal\nRobótica suma veinte cupos para marzo", foto: "huerto", hoy: "2026-12-23" },
  };
  for (const n of ["feria", "profesora", "huerto", "biblioteca", "cancha", "patio", "estudiante"]) im[n] = await N.cargarImagen(`/fotos/${n}.jpg`);
  document.head.append(Object.assign(document.createElement("style"), { textContent: "body{margin:0;background:#fff;color:#14171c;font:600 19px Archivo}#z{display:grid;grid-template-columns:repeat(5,1fr);gap:34px 26px;padding:40px}figure{margin:0}canvas{display:block;width:100%;border-radius:6px;box-shadow:0 0 0 1px rgba(16,24,40,.12)}figcaption{padding-top:12px}small{display:block;margin-top:3px;color:#5b6472;font-weight:400;font-size:16px}" })); z.id = "z"; document.body.append(z);
  for (const id of N.ORDEN) {
    const d = EJEMPLOS[id], f = document.createElement("figure"), c = document.createElement("canvas"), t = document.createElement("figcaption"); t.append(N.DISENOS[id].nombre, Object.assign(document.createElement("small"), { textContent: N.DISENOS[id].para })); f.append(c, t); z.append(f);
    if (N.dibujar(c, id, "post", { ...d, foto: im[d.foto], fotos: (d.fotos || []).map((n) => im[n]) }, col, .55)) cortes.push(id);
  }
  return cortes;
});
prueba("los ejemplos de la lámina caben enteros", !cortes.length, cortes); await p.screenshot({ path: new URL("../capturas/95-noticias-los-diez-disenos.png", import.meta.url).pathname, fullPage: true });
prueba("sin errores de JavaScript", !errores.length, errores);
await navegador.close(); sitio.close();
console.log(`\n${bien} pruebas bien · ${mal} con falla`); process.exit(mal ? 1 : 0);
