// Prueba cruzada (a mano): la intranet de verdad + CorrigeYa de verdad dentro de «Pruebas y hojas de respuestas».
// Sirve los archivos de una copia local de CorrigeYa como https://corrigeya.cl y los abre en Chromium dentro de la
// intranet: conexión, cursos y lista, membrete, dos profes en el mismo computador, teclado de fórmulas y celular.
//   CORRIGEYA=/ruta/a/corrigeya node pruebas/con-corrigeya.mjs
// Sin CORRIGEYA no hace nada (no corre en «Actualizar los colegios»). Guarda capturas en capturas/6x-*.png.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const APP = process.env.CORRIGEYA ? path.resolve(process.env.CORRIGEYA) : "";
if (!APP || !fs.existsSync(path.join(APP, "app", "index.html"))) {
  console.log("Falta CORRIGEYA=<carpeta de CorrigeYa con app/index.html>: no se probó nada.");
  process.exit(0);
}
const { chromium } = createRequire(import.meta.url)("playwright");
const { api, entrar, env, w, rutDe, NOMBRES, APELLIDOS, prueba, resumen, ORIGEN } = await import("./arnes.mjs");
const SALIDA = new URL("../capturas/", import.meta.url).pathname;
fs.mkdirSync(SALIDA, { recursive: true });

// ---------- Colegio inventado ----------
const adm = await entrar("direccion@colegio-ejemplo.test", "Direccion.2026");
const logo = "data:image/png;base64," + fs.readFileSync(new URL("./logo-ejemplo.png", import.meta.url)).toString("base64");
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo del Valle", corto: "Colegio Ejemplo", color: "#2d6a4f", logo,
  cursos: [{ nombre: "7° básico A", asignaturas: ["Lenguaje y Comunicación", "Matemática"] }, { nombre: "8° básico A", asignaturas: [] }],
  encargado: "Inspectoría General", avisar: ["inspectoria@colegio-ejemplo.test"] } });
const filas = [];
for (let i = 0; i < 24; i++) { const [a1, a2] = APELLIDOS[i % 10].split(" "); filas.push({ rut: rutDe(24000000 + i), nombre: `${a1} ${a2} ${NOMBRES[i]}`, curso: i < 18 ? "7° básico A" : "8° básico A" }); }
await api("/colegio/estudiantes/importar", { sesion: adm, filas, guardar: true });
await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: [
  { correo: "jefa7@colegio-ejemplo.test", nombre: "Carmen Profesora Prueba", cursos: ["7° básico A", "8° básico A"], asignaturas: { "7° básico A": ["Lenguaje y Comunicación"], "8° básico A": ["Lenguaje y Comunicación"] } },
  { correo: "mate@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: ["7° básico A"], asignaturas: { "7° básico A": ["Matemática"] } },
] });
await api("/colegio/jefe", { sesion: adm, curso: "7° básico A", correo: "jefa7@colegio-ejemplo.test" });
const jefa = await entrar("jefa7@colegio-ejemplo.test");
await entrar("mate@colegio-ejemplo.test");
const [, c7] = await api("/curso/intranet/curso", { sesion: jefa, curso: "7° básico A" });
await api("/curso/intranet/apoyo", { sesion: jefa, curso: "7° básico A", id: c7.estudiantes[1].id, tipos: ["PIE"] });
const PIE_NOMBRE = c7.estudiantes[1].nombre;

// ---------- Servir CorrigeYa desde los archivos ----------
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".wasm": "application/wasm", ".mp3": "audio/mpeg", ".txt": "text/plain" };
const servidos = new Set(), faltan = new Set();
function archivoCY(u) {
  let p = decodeURIComponent(new URL(u).pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(APP, p);
  if (!f.startsWith(APP + "/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return null;
  return f;
}

const navegador = await chromium.launch();
const errores = [];
async function contexto(opciones = {}) {
  const ctx = await navegador.newContext({ serviceWorkers: "block", locale: "es-CL", timezoneId: "America/Santiago", ...opciones });
  await ctx.route("**/*", async (ruta) => {
    const req = ruta.request(), u = req.url();
    if (u.startsWith("https://corrigeya.cl/")) {
      const f = archivoCY(u);
      if (!f) { faltan.add(new URL(u).pathname); return ruta.fulfill({ status: 404, body: "no" }); }
      servidos.add(new URL(u).pathname);
      return ruta.fulfill({ status: 200, headers: { "content-type": TIPOS[path.extname(f)] || "application/octet-stream" }, body: fs.readFileSync(f) });
    }
    if (!u.startsWith(ORIGEN)) return ruta.abort();
    const r = await w.fetch(new Request(u, { method: req.method(), headers: { ...req.headers(), origin: req.method() === "POST" ? ORIGEN : undefined }, body: req.method() === "POST" ? req.postData() : undefined }), env);
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    if (r.status >= 300 && r.status < 400) return ruta.fulfill({ status: r.status, headers: h });
    return ruta.fulfill({ status: r.status, headers: h, body: Buffer.from(await r.arrayBuffer()) });
  });
  return ctx;
}
const vigilar = (pagina, nombre) => {
  pagina.on("pageerror", (e) => errores.push(`${nombre} [${e.message}]`));
  pagina.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|net::|Failed to load resource/.test(m.text())) errores.push(`${nombre}: ${m.text()}`); });
};
const foto = (p, n) => p.screenshot({ path: path.join(SALIDA, n + ".png") });
const marco = (p) => p.frames().find((f) => f.url().startsWith("https://corrigeya.cl/"));

async function entrarIntranet(p, correo) {
  await p.goto(ORIGEN + "/intranet/");
  await p.waitForSelector("#inCorreo");
  await p.fill("#inCorreo", correo);
  await p.fill("#inClave", "Prueba.2026x");
  await p.click("#inEntrar button[type=submit]");
  await p.waitForTimeout(1200);
  const despues = await p.$("text=Ahora no");
  if (despues) { await despues.click(); await p.waitForTimeout(300); }
}
async function abrirPruebas(p) {
  await p.goto(ORIGEN + "/intranet/#v=pruebas");
  await p.waitForSelector("#inCy iframe");
  for (let i = 0; i < 100 && !(marco(p)); i++) await p.waitForTimeout(100);
  const f = marco(p);
  await f.waitForFunction(() => window.LectorPro && window.LectorPro.book, null, { timeout: 15000 });
  return f;
}
let bienvenidas = 0;
async function conectarSiPregunta(f, esperar = true) {
  // Un profe nuevo ve primero la bienvenida de CorrigeYa: «Seguir sin cuenta»
  const saltar = f.locator("#proWelcome[open] [data-welcome=saltar]");
  try { await saltar.waitFor({ state: "visible", timeout: esperar ? 4000 : 1500 }); bienvenidas++; await saltar.click(); } catch (e) { /* sin bienvenida */ }
  const b = f.getByRole("button", { name: "Conectar", exact: true });
  try { await b.waitFor({ state: "visible", timeout: esperar ? 8000 : 2500 }); } catch (e) { return false; }
  await b.click();
  return true;
}
const cursosCY = (f) => f.evaluate(() => window.LectorPro.book.courses.filter((c) => !c.archived).map((c) => ({ name: c.name, subject: c.subject, year: c.year, n: c.students.filter((s) => !s.retired).length, pie: c.students.filter((s) => s.pie || s.exigencia).map((s) => s.name), intranet: c.intranet, ruts: c.students.filter((s) => s.rut).length })));

// ===== 1. Profe de Matemática en el computador =====
console.log("1. El profe de Matemática abre «Pruebas y hojas de respuestas»");
let ctx = await contexto({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 });
let p = await ctx.newPage(); vigilar(p, "mate");
await entrarIntranet(p, "mate@colegio-ejemplo.test");
let f = await abrirPruebas(p);
const perfilMate = new URL(f.url()).searchParams.get("perfil");
prueba("CorrigeYa de verdad carga dentro de la intranet (modo intranet)", (await f.evaluate(() => document.documentElement.dataset.intranet)) === "1" && (await f.evaluate(() => document.documentElement.dataset.perfil)) === perfilMate.slice(0, 6));
prueba("la primera vez pregunta si conecta la intranet", await conectarSiPregunta(f));
await p.waitForFunction(() => /CorrigeYa, con la lista/.test(document.getElementById("inCyEstado").textContent), null, { timeout: 8000 }).catch(() => null);
prueba("la intranet confirma que el curso llegó", /Tu curso está en CorrigeYa/.test(await p.textContent("#inCyEstado")), await p.textContent("#inCyEstado"));
let cs = await cursosCY(f);
prueba("en CorrigeYa queda «7° básico A · Matemática» con sus 18 estudiantes", cs.length === 1 && cs[0].name === "7° básico A" && cs[0].subject === "Matemática" && cs[0].n === 18 && cs[0].intranet && cs[0].intranet.o === ORIGEN, cs);
prueba("…con el estudiante PIE marcado y sin ningún RUT", cs[0].pie.length === 1 && cs[0].pie[0] === PIE_NOMBRE && cs[0].ruts === 0, cs[0].pie);
const almac = await f.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem.call(localStorage, k); } return o; });
const claves = Object.keys(almac);
prueba("todo lo de CorrigeYa queda con el prefijo del profe", claves.length > 0 && claves.every((k) => k.startsWith("perfil-" + perfilMate + ":")), claves.slice(0, 8));
prueba("en el almacenamiento de CorrigeYa no hay RUT", !/\b\d{7,8}-[\dkK]\b/.test(JSON.stringify(almac)));
const memb = await f.evaluate(() => JSON.parse(localStorage.getItem("lectorHojasPro.membrete") || "{}"));
prueba("el membrete queda con el colegio, el logo y el profe", memb.school === "Colegio Ejemplo del Valle" && /^data:image\/png;base64,/.test(memb.logo || "") && memb.teacher === "Jorge Matemática Prueba", { school: memb.school, teacher: memb.teacher, logo: (memb.logo || "").slice(0, 25) });
prueba("…y el formulario de la prueba abierta también", (await f.evaluate(() => { const s = window.LectorApp && window.LectorApp.state; const e = s && (s.exam || s.prueba || {}); return JSON.stringify(e); })).includes("Colegio Ejemplo del Valle") || (await f.evaluate(() => [...document.querySelectorAll("input")].some((i) => i.value === "Colegio Ejemplo del Valle"))));
prueba("no aparece el aviso de mudanza desde la dirección antigua", (await f.$("#webMudanza")) === null);
prueba("dentro del recuadro no se ofrece elegir carpeta (el navegador no lo permite)", await f.evaluate(() => typeof window.showDirectoryPicker !== "function" && (!document.getElementById("btnExportFolder") || document.getElementById("btnExportFolder").hidden)));
await f.evaluate(() => document.querySelector('[data-tab="cursos"]') && document.querySelector('[data-tab="cursos"]').click());
await p.waitForTimeout(600);
prueba("en «Cursos» se ve el aviso de la intranet", !!(await f.$("#intranetNota")), await f.evaluate(() => (document.getElementById("intranetNota") || {}).textContent));
await foto(p, "60-corrigeya-cursos");
// Enlaces a otras páginas: pestaña nueva
const enlace = await f.evaluate(() => { const a = document.querySelector('a[href="https://corrigeya.cl/privacidad"]'); if (!a) return null; const ev = new MouseEvent("click", { bubbles: true, cancelable: true }); let t; a.addEventListener("click", (e) => { t = a.target; e.preventDefault(); }, { once: true }); a.dispatchEvent(ev); return t; });
prueba("los enlaces a otras páginas se abren en otra pestaña (no reemplazan CorrigeYa)", enlace === "_blank", enlace);

// Editor de fórmulas con su teclado en pantalla
await f.evaluate(() => document.querySelector('[data-tab="evaluacion"]').click());
await p.waitForTimeout(400);
await f.evaluate(() => document.getElementById("docMathInsert").click());
await f.waitForSelector("#mathFieldHost math-field", { timeout: 15000 });
await f.click("#mathKeyboardToggle");
await p.waitForTimeout(900);
const kb = await f.evaluate(() => { const k = window.mathVirtualKeyboard; const host = document.getElementById("mathKeyboardHost"); return { visible: !!(k && k.visible), proxy: k && k.constructor && k.constructor.name, altoHost: host ? host.getBoundingClientRect().height : 0, enHost: !!(host && host.querySelector(".ML__keyboard, .ML__virtual-keyboard, [class*=keyboard]")) }; });
prueba("el teclado de fórmulas aparece dentro de CorrigeYa", kb.visible && kb.altoHost > 100, kb);
await foto(p, "61-corrigeya-formulas");
const caja = await p.evaluate(() => { const r = document.getElementById("inCy").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, alto: innerHeight }; });
prueba("el recuadro de CorrigeYa cabe justo en la pantalla (sin cortar sus ventanas)", caja.bottom <= caja.alto && caja.bottom >= caja.alto - 40, caja);
// Tocar una tecla del teclado en pantalla escribe en la fórmula
const siete = f.locator('#mathKeyboardHost >> text="7" >> visible=true').first();
let escrito = null;
if (await siete.count()) { await siete.click(); await p.waitForTimeout(300); escrito = await f.evaluate(() => document.querySelector("#mathFieldHost math-field").value); }
prueba("tocar «7» en el teclado lo escribe en la fórmula", escrito === "7", escrito);
await f.evaluate(() => { const d = document.getElementById("mathDialog"); if (d.open) d.close(); if (window.mathVirtualKeyboard) window.mathVirtualKeyboard.hide(); });

// El profe deja algo suyo: una prueba con título
await f.evaluate(() => { const L = window.LectorPro; const c = L.book.courses[0]; c.students[0].name = c.students[0].name; });
await f.evaluate(() => localStorage.setItem("lectorHojasPro.marcaMate", "solo-del-profe-de-mate"));
await p.goto(ORIGEN + "/intranet/#v=perfil");
await p.waitForTimeout(300);
await p.click("[data-a=salir]");
await p.waitForTimeout(600);
prueba("al cerrar sesión se quita CorrigeYa", (await p.$("#inCy iframe")) === null);

// ===== 2. Otra profe en el MISMO navegador =====
console.log("2. La profesora jefa entra en el mismo computador");
await entrarIntranet(p, "jefa7@colegio-ejemplo.test");
f = await abrirPruebas(p);
const perfilJefa = new URL(f.url()).searchParams.get("perfil");
prueba("tiene otro perfil", perfilJefa && perfilJefa !== perfilMate);
prueba("a ella también le pregunta (su CorrigeYa es otro)", await conectarSiPregunta(f));
await p.waitForFunction(() => /CorrigeYa, con la lista/.test(document.getElementById("inCyEstado").textContent), null, { timeout: 8000 }).catch(() => null);
cs = await cursosCY(f);
prueba("ve sus 2 cursos de Lenguaje y no el de Matemática", JSON.stringify(cs.map((c) => [c.name, c.subject, c.n])) === JSON.stringify([["7° básico A", "Lenguaje y Comunicación", 18], ["8° básico A", "Lenguaje y Comunicación", 6]]), cs.map((c) => [c.name, c.subject, c.n]));
prueba("no ve nada de lo que dejó el profe de Matemática", (await f.evaluate(() => localStorage.getItem("lectorHojasPro.marcaMate"))) === null);
const membJ = await f.evaluate(() => JSON.parse(localStorage.getItem("lectorHojasPro.membrete") || "{}"));
prueba("su membrete lleva su nombre", membJ.teacher === "Carmen Profesora Prueba", membJ.teacher);
await p.goto(ORIGEN + "/intranet/#v=perfil");
await p.waitForTimeout(300);
await p.click("[data-a=salir]");
await p.waitForTimeout(600);

// ===== 3. Vuelve el profe de Matemática =====
console.log("3. Vuelve el profe de Matemática");
await entrarIntranet(p, "mate@colegio-ejemplo.test");
f = await abrirPruebas(p);
prueba("ya no le pregunta (la intranet quedó conectada)", !(await conectarSiPregunta(f, false)));
await p.waitForFunction(() => /CorrigeYa, con la lista/.test(document.getElementById("inCyEstado").textContent), null, { timeout: 8000 }).catch(() => null);
cs = await cursosCY(f);
prueba("encuentra lo suyo tal cual (y un solo curso, sin duplicar)", (await f.evaluate(() => localStorage.getItem("lectorHojasPro.marcaMate"))) === "solo-del-profe-de-mate" && cs.length === 1, cs.length);
await ctx.close();

// ===== 4. Celular =====
console.log("4. En el celular");
ctx = await contexto({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p = await ctx.newPage(); vigilar(p, "celular");
await entrarIntranet(p, "mate@colegio-ejemplo.test");
f = await abrirPruebas(p);
await conectarSiPregunta(f);
await p.waitForTimeout(1200);
await foto(p, "62-celular-corrigeya");
const anchoF = await f.evaluate(() => document.documentElement.scrollWidth);
const anchoP = await p.evaluate(() => document.documentElement.scrollWidth);
prueba("en el celular nada se sale de la pantalla", anchoP <= 392 && anchoF <= (await f.evaluate(() => innerWidth)) + 1, { anchoP, anchoF });
const arriba = await p.evaluate(() => document.getElementById("inCy").getBoundingClientRect().top);
prueba("en el celular la página baja sola hasta CorrigeYa, que ocupa la pantalla", arriba >= 50 && arriba < 110 && (await p.evaluate(() => document.getElementById("inCy").getBoundingClientRect().bottom)) <= 844, arriba);
// Teclado en celular: al tocar la fórmula aparece solo
await f.evaluate(() => document.querySelector('[data-tab="evaluacion"]').click());
await p.waitForTimeout(400);
await f.evaluate(() => document.getElementById("docMathInsert").click());
await f.waitForSelector("#mathFieldHost math-field", { timeout: 15000 });
await f.tap("#mathFieldHost math-field");
await p.waitForTimeout(1200);
const kbc = await f.evaluate(() => !!(window.mathVirtualKeyboard && window.mathVirtualKeyboard.visible));
prueba("en el celular, al tocar la fórmula aparece el teclado matemático", kbc);
const tecla7 = f.locator('#mathKeyboardHost >> text="7" >> visible=true').first();
const caja7 = (await tecla7.count()) ? await tecla7.boundingBox() : null;
prueba("…completo: sus teclas se ven en la pantalla", !!caja7 && caja7.y + caja7.height <= 844, caja7);
if (caja7) { await tecla7.tap(); await p.waitForTimeout(300); }
prueba("…y tocar «7» lo escribe", (await f.evaluate(() => document.querySelector("#mathFieldHost math-field").value)) === "7");
await foto(p, "63-celular-corrigeya-formula");
await ctx.close();

await navegador.close();
console.log("Archivos de CorrigeYa que no existían:", [...faltan].join(", ") || "ninguno");
prueba("sin errores de JavaScript (intranet y CorrigeYa)", errores.length === 0, errores.slice(0, 10));
resumen();
