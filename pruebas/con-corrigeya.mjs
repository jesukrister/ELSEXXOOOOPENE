// Prueba cruzada (a mano): la intranet de verdad + CorrigeYa de verdad dentro de «Pruebas y hojas de respuestas».
// Sirve los archivos de una copia local de CorrigeYa como https://corrigeya.cl y los abre en Chromium dentro de la
// intranet: conexión, cursos y lista, membrete, dos profes en el mismo computador, teclado de fórmulas y celular.
//   CORRIGEYA=/ruta/a/corrigeya node pruebas/con-corrigeya.mjs
// Sin CORRIGEYA no hace nada (no corre en «Actualizar los colegios»). Guarda capturas en capturas/6x-*.png (o en la carpeta CAPTURAS).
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
const { CARPETA: SALIDA } = await import("./legible.mjs");

// ---------- Colegio inventado ----------
const adm = await entrar("direccion@colegio-ejemplo.test", "Rio.Verde.2026");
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
async function abrirPruebas(p, vista = "pruebas") {
  await p.goto(ORIGEN + "/intranet/#v=" + vista);
  await p.waitForSelector("#inCy iframe");
  for (let i = 0; i < 100 && !(marco(p)); i++) await p.waitForTimeout(100);
  const f = marco(p);
  await f.waitForFunction(() => window.LectorPro && window.LectorPro.book && document.documentElement.dataset.intranet === "1", null, { timeout: 15000 });
  return f;
}
const esperarCursos = (f, n) => f.waitForFunction((k) => window.LectorPro.book.courses.filter((c) => c.intranet).length >= k, n, { timeout: 10000 }).catch(() => null);
const cursosCY = (f) => f.evaluate(() => window.LectorPro.book.courses.filter((c) => !c.archived).map((c) => ({ name: c.name, subject: c.subject, year: c.year, n: c.students.filter((s) => !s.retired).length, pie: c.students.filter((s) => s.pie || s.exigencia).map((s) => s.name), intranet: c.intranet, ruts: c.students.filter((s) => s.rut).length })));
const visible = (f, sel) => f.evaluate((x) => { const e = document.querySelector(x); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; }, sel);
const ventanasAbiertas = (f) => f.evaluate(() => [...document.querySelectorAll("dialog[open]")].map((d) => d.id));
const tituloCY = (f) => f.evaluate(() => (document.querySelector("#cyNatCab h1") || {}).textContent || "");
const menuActivo = (p) => p.evaluate(() => (document.querySelector("#inMenu .in-menu__item.is-activo .in-menu__t") || {}).textContent || "");

// ===== 1. Profe de Matemática en el computador =====
console.log("1. El profe de Matemática abre «Pruebas» desde el menú");
let ctx = await contexto({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 });
let p = await ctx.newPage(); vigilar(p, "mate");
await entrarIntranet(p, "mate@colegio-ejemplo.test");
const menu = await p.textContent("#inMenu");
prueba("el menú «Pruebas» trae sus partes como cualquier otra de la intranet", ["Mis pruebas", "Crear prueba", "Corregir con la cámara", "Resultados por curso", "Ayuda de pruebas"].every((t) => menu.includes(t)));
await p.click("#inMenu a[href='#v=pruebas']");
await p.waitForSelector("#inCy iframe");
for (let i = 0; i < 100 && !marco(p); i++) await p.waitForTimeout(100);
let f = marco(p);
await f.waitForFunction(() => window.LectorPro && window.LectorPro.book && document.documentElement.dataset.intranet === "1", null, { timeout: 15000 });
const u = new URL(f.url());
const perfilMate = u.searchParams.get("perfil");
prueba("se abre en modo nativo, con el color del colegio y la letra de la intranet", u.searchParams.get("nativa") === "1" && u.searchParams.get("color") === "#2d6a4f" && u.searchParams.get("letra") === "0" && u.hash === "#inicio", u.search + u.hash);
prueba("CorrigeYa de verdad carga en modo nativo (con el perfil del profe)", (await f.evaluate(() => document.documentElement.dataset.nativa + document.documentElement.dataset.intranet)) === "11" && (await f.evaluate(() => document.documentElement.dataset.perfil)) === perfilMate.slice(0, 6));
await esperarCursos(f, 1);
await p.waitForTimeout(500);
prueba("no se abre ninguna ventana de CorrigeYa (ni «Conectar» ni bienvenida)", (await ventanasAbiertas(f)).length === 0, await ventanasAbiertas(f));
let cs = await cursosCY(f);
prueba("los cursos llegan solos: «7° básico A · Matemática» con sus 18 estudiantes", cs.length === 1 && cs[0].name === "7° básico A" && cs[0].subject === "Matemática" && cs[0].n === 18 && cs[0].intranet && cs[0].intranet.o === ORIGEN, cs);
prueba("…con el estudiante PIE marcado y sin ningún RUT", cs[0].pie.length === 1 && cs[0].pie[0] === PIE_NOMBRE && cs[0].ruts === 0, cs[0].pie);
prueba("la intranet no muestra cajas ni avisos propios cuando todo va bien", (await p.getAttribute("#inCyEstado", "class")) === "in-oculto" && /Tu curso está en Pruebas/.test(await p.textContent("#inCyEstado")), await p.textContent("#inCyEstado"));
// Se ve como la intranet
const piel = await f.evaluate(() => { const cs = getComputedStyle(document.documentElement), b = getComputedStyle(document.body); return { primary: cs.getPropertyValue("--primary").trim(), fondo: b.backgroundColor, fuente: b.fontFamily }; });
prueba("con los colores del colegio, el fondo y la letra (Inter) de la intranet", piel.primary === "#2d6a4f" && piel.fondo === "rgb(244, 245, 247)" && /Inter/.test(piel.fuente), piel);
prueba("sin la marca, las pestañas ni el tutorial de CorrigeYa en el computador", !(await visible(f, ".app-header .brand")) && !(await visible(f, ".tabs")) && !(await visible(f, "#btnTutorial")));
prueba("sin «Simple/Avanzado», agenda, «Mi colegio» ni el diseño Panel (eso ya está en la intranet)", !(await visible(f, "#proModeSwitch")) && !(await visible(f, "#agHome")) && (await f.evaluate(() => !document.documentElement.dataset.diseno && document.documentElement.dataset.modo !== "simple")));
prueba("título como los de la intranet: «Mis pruebas»", (await tituloCY(f)) === "Mis pruebas" && (await visible(f, "#cyNatCab .cy-nat-ico")), await tituloCY(f));
prueba("el menú de la intranet marca «Mis pruebas»", (await menuActivo(p)) === "Mis pruebas", await menuActivo(p));
const ventanaCY = await f.evaluate(() => (window.__marca = Math.random()));
await foto(p, "60-pruebas-inicio");
// El menú lleva a cada parte sin recargar
await p.click("#inMenu a[href='#v=pruebas-corregir']");
await f.waitForFunction(() => document.documentElement.dataset.tab === "corregir", null, { timeout: 5000 }).catch(() => null);
prueba("«Corregir con la cámara» del menú abre esa parte, sin recargar", (await tituloCY(f)) === "Corregir con la cámara" && (await f.evaluate(() => window.__marca)) === ventanaCY && (await menuActivo(p)) === "Corregir con la cámara", await tituloCY(f));
await foto(p, "61-pruebas-corregir");
await p.click("#inMenu a[href='#v=pruebas-cursos']");
await f.waitForFunction(() => document.documentElement.dataset.tab === "cursos", null, { timeout: 5000 }).catch(() => null);
await p.waitForTimeout(500);
prueba("«Resultados por curso» abre los cursos con el aviso de la intranet", (await tituloCY(f)) === "Resultados por curso" && !!(await f.$("#intranetNota")) && !(await visible(f, "#coleCard")));
await foto(p, "62-pruebas-resultados");
// Adentro se cambia de parte: el menú y la dirección lo siguen
await f.evaluate(() => window.LectorApp.showTab("hoja"));
await p.waitForFunction(() => location.hash === "#v=pruebas-crear", null, { timeout: 5000 }).catch(() => null);
prueba("si adentro se pasa a «Imprimir hoja», el menú marca «Crear prueba»", (await p.evaluate(() => location.hash)) === "#v=pruebas-crear" && (await menuActivo(p)) === "Crear prueba" && (await tituloCY(f)) === "Crear prueba");
await p.click("#inMenu a[href='#v=pruebas-crear']");
await p.waitForTimeout(400);
prueba("…y tocar «Crear prueba» ahí no lo devuelve al paso 1", (await f.evaluate(() => document.documentElement.dataset.tab)) === "hoja");
// «Actualizar las listas» adentro le pide los cursos a la intranet
await p.click("#inMenu a[href='#v=pruebas-cursos']");
await f.waitForFunction(() => document.documentElement.dataset.tab === "cursos", null, { timeout: 5000 }).catch(() => null);
await f.evaluate(() => { window.__datos = 0; addEventListener("message", (e) => { if (e.data && e.data.tipo === "intranet:datos") window.__datos++; }); });
await f.click("[data-intranet-pedir]");
await f.waitForFunction(() => window.__datos > 0, null, { timeout: 5000 }).catch(() => null);
prueba("«Actualizar las listas» trae de nuevo los cursos de la intranet", (await f.evaluate(() => window.__datos)) === 1);
// Letra grande en la intranet → también en las pruebas
await p.click("[data-letra-a='2']");
await f.waitForFunction(() => document.documentElement.dataset.letra === "1", null, { timeout: 3000 }).catch(() => null);
prueba("la letra grande de la intranet también agranda las pruebas", (await f.evaluate(() => document.documentElement.dataset.letra)) === "1" && (await f.evaluate(() => getComputedStyle(document.body).fontSize)) === "19px");
await p.click("[data-letra-a='1']");
await f.waitForFunction(() => !document.documentElement.dataset.letra, null, { timeout: 3000 }).catch(() => null);
prueba("…y vuelve a la normal", !(await f.evaluate(() => document.documentElement.dataset.letra)));
const almac = await f.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem.call(localStorage, k); } return o; });
const claves = Object.keys(almac);
prueba("todo lo de CorrigeYa queda con el prefijo del profe", claves.length > 0 && claves.every((k) => k.startsWith("perfil-" + perfilMate + ":")), claves.slice(0, 8));
prueba("en el almacenamiento de CorrigeYa no hay RUT", !/\b\d{7,8}-[\dkK]\b/.test(JSON.stringify(almac)));
const memb = await f.evaluate(() => JSON.parse(localStorage.getItem("lectorHojasPro.membrete") || "{}"));
prueba("el membrete queda con el colegio, el logo y el profe", memb.school === "Colegio Ejemplo del Valle" && /^data:image\/png;base64,/.test(memb.logo || "") && memb.teacher === "Jorge Matemática Prueba", { school: memb.school, teacher: memb.teacher, logo: (memb.logo || "").slice(0, 25) });
prueba("no aparece el aviso de mudanza desde la dirección antigua", (await f.$("#webMudanza")) === null);
prueba("dentro del recuadro no se ofrece elegir carpeta (el navegador no lo permite)", await f.evaluate(() => typeof window.showDirectoryPicker !== "function" && (!document.getElementById("btnExportFolder") || document.getElementById("btnExportFolder").hidden)));
const enlace = await f.evaluate(() => { const a = document.querySelector('a[href="https://corrigeya.cl/privacidad"]'); if (!a) return null; const ev = new MouseEvent("click", { bubbles: true, cancelable: true }); let t; a.addEventListener("click", (e) => { t = a.target; e.preventDefault(); }, { once: true }); a.dispatchEvent(ev); return t; });
prueba("los enlaces a otras páginas se abren en otra pestaña", enlace === "_blank", enlace);
const caja = await p.evaluate(() => { const r = document.getElementById("inCy").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, alto: innerHeight, scroll: document.documentElement.scrollHeight }; });
prueba("las pruebas ocupan lo que queda de la pantalla, sin mover la página", caja.bottom <= caja.alto + 1 && caja.bottom >= caja.alto - 2 && caja.scroll <= caja.alto + 1, caja);
// Editor de fórmulas con su teclado en pantalla
await p.click("#inMenu a[href='#v=pruebas-crear']");
await f.evaluate(() => window.LectorApp.showTab("evaluacion"));
await p.waitForTimeout(400);
await f.evaluate(() => document.getElementById("docMathInsert").click());
await f.waitForSelector("#mathFieldHost math-field", { timeout: 15000 });
await f.click("#mathKeyboardToggle");
await p.waitForTimeout(900);
const kb = await f.evaluate(() => { const k = window.mathVirtualKeyboard; const host = document.getElementById("mathKeyboardHost"); return { visible: !!(k && k.visible), altoHost: host ? host.getBoundingClientRect().height : 0 }; });
prueba("el teclado de fórmulas aparece dentro de las pruebas", kb.visible && kb.altoHost > 100, kb);
const siete = f.locator('#mathKeyboardHost >> text="7" >> visible=true').first();
let escrito = null;
if (await siete.count()) { await siete.click(); await p.waitForTimeout(300); escrito = await f.evaluate(() => document.querySelector("#mathFieldHost math-field").value); }
prueba("tocar «7» en el teclado lo escribe en la fórmula", escrito === "7", escrito);
await foto(p, "63-pruebas-formulas");
await f.evaluate(() => { const d = document.getElementById("mathDialog"); if (d.open) d.close(); if (window.mathVirtualKeyboard) window.mathVirtualKeyboard.hide(); });

// 🧹 Limpiar y 💾 Respaldo, con una corrección vieja y sus fotos
await p.click("#inMenu a[href='#v=pruebas-cursos']");
await f.waitForFunction(() => document.documentElement.dataset.tab === "cursos", null, { timeout: 5000 }).catch(() => null);
await f.evaluate(async () => {
  const A = window.LectorApp, cv = document.createElement("canvas"); cv.width = 1200; cv.height = 1550;
  const sheet = await A.canvasToBlob(cv, "image/jpeg", 0.88), rs = [1, 2].map((i) => ({ id: "vieja-" + i, answers: [{ marked: [0], uncertain: false }] }));
  for (const r of rs) await A.imageStore.put(r.id, { sheet, photo: sheet, scale: 1, overlay: null });
  const ahora = Date.now; Date.now = () => ahora() - 100 * 864e5; const q = A.archiveResults(rs, "prueba"); Date.now = ahora; await q;
});
const estadoCY = () => f.evaluate(async () => ({ corr: (await window.LectorApp.listArchive()).length, fotos: (await window.LectorApp.imageStore.keys()).length, cursos: window.LectorPro.book.courses.length }));
await f.click("#proCleanOpen");
await f.waitForFunction(() => !document.getElementById("pcl-correcciones").disabled, null, { timeout: 5000 }).catch(() => null);
await f.check("#pcl-fotos"); await f.check("#pcl-correcciones");
await foto(p, "67-pruebas-limpiar");
const baja = p.waitForEvent("download", { timeout: 15000 }).catch(() => null);
await f.click("#proCleanGo");
const zipCY = await baja, rutaZip = zipCY && await zipCY.path();
prueba("«Limpiar» descarga primero un respaldo", !!rutaZip && /\.zip$/.test(zipCY.suggestedFilename()), zipCY && zipCY.suggestedFilename());
await f.click("#proConfirmOk");
await f.waitForFunction(() => !document.getElementById("proCleanDialog").open, null, { timeout: 8000 }).catch(() => null);
let eCY = await estadoCY();
prueba("«Limpiar» borra la corrección vieja y sus fotos, y deja el curso de la intranet", eCY.corr === 0 && eCY.fotos === 0 && eCY.cursos === 1, eCY);
await f.setInputFiles("#proBackupInput", { name: "respaldo.zip", mimeType: "application/zip", buffer: fs.readFileSync(rutaZip) });
await f.waitForSelector("#proConfirmDialog[open]");
await f.uncheck("#rsExam").catch(() => null);
await f.click("#proConfirmOk");
// Se pregunta varias veces: waitForFunction no vuelve a intentar si la función es «async»
for (let i = 0; i < 40; i++) { eCY = await estadoCY(); if (eCY.corr === 1 && eCY.fotos === 2) break; await p.waitForTimeout(200); }
prueba("«Restaurar un respaldo» trae de vuelta la corrección con sus fotos, sin repetir el curso", eCY.corr === 1 && eCY.fotos === 2 && eCY.cursos === 1, eCY);

await f.evaluate(() => localStorage.setItem("lectorHojasPro.marcaMate", "solo-del-profe-de-mate"));
await p.goto(ORIGEN + "/intranet/#v=perfil");
await p.waitForTimeout(300);
prueba("en otra parte de la intranet las pruebas se esconden (sin recargarse)", await p.isHidden("#inCy") && (await f.evaluate(() => window.__marca)) === ventanaCY);
await p.click("[data-a=salir]");
await p.waitForTimeout(600);
prueba("al cerrar sesión se quitan las pruebas del profe", (await p.$("#inCy iframe")) === null);

// ===== 2. Otra profe en el MISMO navegador =====
console.log("2. La profesora jefa entra en el mismo computador");
await entrarIntranet(p, "jefa7@colegio-ejemplo.test");
f = await abrirPruebas(p);
const perfilJefa = new URL(f.url()).searchParams.get("perfil");
prueba("tiene otro perfil", perfilJefa && perfilJefa !== perfilMate);
await esperarCursos(f, 2);
cs = await cursosCY(f);
prueba("ve sus 2 cursos de Lenguaje y no el de Matemática", JSON.stringify(cs.map((c) => [c.name, c.subject, c.n])) === JSON.stringify([["7° básico A", "Lenguaje y Comunicación", 18], ["8° básico A", "Lenguaje y Comunicación", 6]]), cs.map((c) => [c.name, c.subject, c.n]));
prueba("no ve nada de lo que dejó el profe de Matemática", (await f.evaluate(() => localStorage.getItem("lectorHojasPro.marcaMate"))) === null);
const membJ = await f.evaluate(() => JSON.parse(localStorage.getItem("lectorHojasPro.membrete") || "{}"));
prueba("su membrete lleva su nombre", membJ.teacher === "Carmen Profesora Prueba", membJ.teacher);
await p.goto(ORIGEN + "/intranet/#v=perfil");
await p.waitForTimeout(300);
await p.click("[data-a=salir]");
await p.waitForTimeout(600);

// ===== 3. Vuelve el profe de Matemática, directo a «Corregir» =====
console.log("3. Vuelve el profe de Matemática");
await entrarIntranet(p, "mate@colegio-ejemplo.test");
f = await abrirPruebas(p, "pruebas-corregir");
await esperarCursos(f, 1);
cs = await cursosCY(f);
prueba("abre directo en «Corregir» y encuentra lo suyo tal cual (un solo curso)", (await f.evaluate(() => document.documentElement.dataset.tab)) === "corregir" && (await f.evaluate(() => localStorage.getItem("lectorHojasPro.marcaMate"))) === "solo-del-profe-de-mate" && cs.length === 1, cs.length);
await ctx.close();

// ===== 4. Celular =====
console.log("4. En el celular");
ctx = await contexto({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p = await ctx.newPage(); vigilar(p, "celular");
await entrarIntranet(p, "mate@colegio-ejemplo.test");
f = await abrirPruebas(p);
await esperarCursos(f, 1);
await p.waitForTimeout(800);
await foto(p, "64-celular-pruebas");
const anchoF = await f.evaluate(() => document.documentElement.scrollWidth);
const anchoP = await p.evaluate(() => document.documentElement.scrollWidth);
prueba("en el celular nada se sale de la pantalla", anchoP <= 392 && anchoF <= (await f.evaluate(() => innerWidth)) + 1, { anchoP, anchoF });
const cel = await p.evaluate(() => { const r = document.getElementById("inCy").getBoundingClientRect(), b = document.querySelector(".barra").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, barra: b.bottom, ancho: r.width, scroll: document.documentElement.scrollHeight }; });
prueba("en el celular las pruebas llenan la pantalla bajo la barra, de borde a borde", Math.abs(cel.top - cel.barra) <= 2 && cel.bottom >= 842 && cel.bottom <= 845 && cel.ancho >= 389 && cel.scroll <= 845, cel);
const pestanas = await f.evaluate(() => [...document.querySelectorAll(".tabs button")].filter((b) => b.offsetWidth > 0).map((b) => (b.querySelector(".tab-t") || b).textContent.trim()).join("|"));
prueba("en el celular quedan las pestañas de abajo (Inicio, Prueba, Corregir, Cursos, Ayuda)", (await visible(f, ".tabs")) && pestanas === "Inicio|Prueba|Corregir|Cursos|Ayuda", pestanas);
await f.evaluate(() => document.querySelector('.tabs [data-tab="corregir"]').click());
await p.waitForFunction(() => location.hash === "#v=pruebas-corregir", null, { timeout: 5000 }).catch(() => null);
prueba("…y tocar «Corregir» abajo marca esa parte en el menú de la intranet", (await p.evaluate(() => location.hash)) === "#v=pruebas-corregir");
await foto(p, "65-celular-corregir");
await f.evaluate(() => window.LectorApp.showTab("evaluacion"));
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
await foto(p, "66-celular-formula");
await ctx.close();

await navegador.close();
console.log("Archivos de CorrigeYa que no existían:", [...faltan].join(", ") || "ninguno");
prueba("sin errores de JavaScript (intranet y CorrigeYa)", errores.length === 0, errores.slice(0, 10));
resumen();
