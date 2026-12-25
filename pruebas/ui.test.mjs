// Prueba en el navegador (Chromium + Playwright) con un colegio inventado: la intranet y la administración,
// en computador y en celular. Guarda capturas en capturas/.   node pruebas/ui.test.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import { api, entrar, env, w, estado, rutDe, NOMBRES, APELLIDOS, prueba, resumen, ORIGEN, pasarCodigo } from "./arnes.mjs";
import { COLOR, ESCRITO, CARPETA as CAPTURAS, revisor, recienEstrenado } from "./legible.mjs";

const legible = revisor();

// ---------- Un colegio inventado ----------
const adm = await entrar("direccion@colegio-ejemplo.test", "Rio.Verde.2026");
const logo = "data:image/png;base64," + fs.readFileSync(new URL("./logo-ejemplo.png", import.meta.url)).toString("base64");
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo del Valle", corto: "Colegio Ejemplo", color: COLOR, logo,
  cursos: [{ nombre: "7° básico A", asignaturas: ["Lenguaje y Comunicación", "Matemática", "Historia", "Ciencias Naturales", "Inglés", "Educación Física"] }, { nombre: "8° básico A", asignaturas: [] }, { nombre: "1° medio A", asignaturas: [] }],
  encargado: "Inspectoría General", avisar: ["inspectoria@colegio-ejemplo.test"] } });
const filas = [];
for (let i = 0; i < 24; i++) { const [a1, a2] = APELLIDOS[i % 10].split(" "); filas.push({ rut: rutDe(24000000 + i), nombre: `${a1} ${a2} ${NOMBRES[i]}`, curso: i < 18 ? "7° básico A" : "8° básico A" }); }
await api("/colegio/estudiantes/importar", { sesion: adm, filas, guardar: true });
await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: [
  { correo: "jefa7@colegio-ejemplo.test", nombre: "Carmen Profesora Prueba", cursos: ["7° básico A", "8° básico A"], asignaturas: { "7° básico A": ["Lenguaje y Comunicación"], "8° básico A": ["Lenguaje y Comunicación"] } },
  { correo: "mate@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: ["7° básico A"], asignaturas: { "7° básico A": ["Matemática"] } },
] });
await api("/colegio/jefe", { sesion: adm, curso: "7° básico A", correo: "jefa7@colegio-ejemplo.test" });
const mate = await entrar("mate@colegio-ejemplo.test");
const [, cur] = await api("/curso/intranet/curso", { sesion: mate, curso: "7° básico A" });
const ids = cur.estudiantes.map((e) => e.id);
const nota = (i, k) => (4 + ((i * 7 + k * 3) % 30) / 10).toFixed(1);
for (const [k, t] of ["Fracciones", "Decimales", "Porcentajes"].entries())
  await api("/curso/evaluaciones/guardar", { sesion: mate, curso: "7° básico A", asignatura: "Matemática", tipo: "Prueba", titulo: t, fecha: `2026-0${4 + k}-1${k}`, grupo: k < 2 ? "producto" : "proceso", notas: Object.fromEntries(ids.map((id, i) => [id, nota(i, k)])) });

// ---------- Navegador ----------
const navegador = await chromium.launch();
const errores = [];
async function contexto(opciones = {}) {
  const ctx = await navegador.newContext({ serviceWorkers: "block", locale: "es-CL", timezoneId: "America/Santiago", ...opciones });
  await recienEstrenado(ctx);
  await ctx.route("**/*", async (ruta) => {
    const req = ruta.request(), u = req.url();
    if (!u.startsWith(ORIGEN)) return ruta.abort();
    const r = await w.fetch(new Request(u, { method: req.method(), headers: { ...req.headers(), origin: req.method() === "POST" ? ORIGEN : undefined }, body: req.method() === "POST" ? req.postData() : undefined }), env);
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    if (r.status >= 300 && r.status < 400) return ruta.fulfill({ status: r.status, headers: h });
    return ruta.fulfill({ status: r.status, headers: h, body: Buffer.from(await r.arrayBuffer()) });
  });
  return ctx;
}
const vigilar = (pagina, nombre) => {
  pagina.on("pageerror", (e) => errores.push(`${nombre}: ${e.message}`));
  pagina.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|net::|fonts\.g/.test(m.text())) errores.push(`${nombre}: ${m.text()}`); });
};
const foto = async (p, n) => { await legible.mirar(p, n); await p.screenshot({ path: CAPTURAS + n + ".png", fullPage: false }); };

console.log("Profesora: primera vez desde la invitación");
let ctx = await contexto({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
let p = await ctx.newPage(); vigilar(p, "intranet");
await p.goto(ORIGEN + "/intranet/#primeravez=" + encodeURIComponent("jefa7@colegio-ejemplo.test"));
await p.waitForSelector("#inCorreo");
prueba("el enlace de la invitación deja el correo escrito", (await p.inputValue("#inCorreo")) === "jefa7@colegio-ejemplo.test");
prueba("la intranet muestra el nombre del colegio", (await p.textContent("body")).includes("Colegio Ejemplo"));
const primario = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primario").trim());
prueba("usa el color del colegio", primario.toLowerCase() === COLOR, primario);
await foto(p, "01-entrar");
await p.click("[data-a=primera]");
await p.waitForSelector("#inCod");
await p.fill("#inCod", estado.codigo);
await p.click("#inCodigo button[type=submit]");
await p.waitForSelector("input[type=password]");
const claves = await p.$$("input[type=password]");
for (const c of claves) await c.fill("Carmen.Prueba.2026");
await p.click("form button[type=submit]");
await p.waitForFunction(() => !document.querySelector("#inCod") && !document.querySelector("input[type=password]"), null, { timeout: 8000 }).catch(() => null);
await p.waitForTimeout(600);
// Si ofrece crear un PIN, se deja para después
const despues = await p.$("text=Ahora no");
if (despues) { await despues.click(); await p.waitForTimeout(300); }
await foto(p, "02-inicio-profesora");
const cuerpo = await p.textContent("body");
prueba("la profesora entra y ve sus cursos", cuerpo.includes("7° básico A") && cuerpo.includes("8° básico A"), cuerpo.slice(0, 400));
prueba("sin «Administración del colegio» en su menú", !cuerpo.includes("Administración del colegio"));
prueba("no aparece nada del colegio original", !/San Mart|colegiosm|Iquique|Webclass|UTP/.test(cuerpo), (cuerpo.match(/.{0,40}(San Mart|colegiosm|Iquique|Webclass|UTP).{0,40}/) || [""])[0]);

console.log("Profesora: su curso");
await p.goto(ORIGEN + "/intranet/#c=" + encodeURIComponent("7° básico A") + "&p=notas");
await p.waitForTimeout(900);
await foto(p, "03-curso-notas");
const c2 = await p.textContent("body");
prueba("el curso abre con sus notas o estudiantes", /Fracciones|Lenguaje|Estudiantes|Notas/.test(c2), c2.slice(0, 300));
prueba("la jefa ve las notas de Matemática (solo lectura)", c2.includes("Fracciones") || c2.includes("Matemática"));
await p.goto(ORIGEN + "/intranet/#v=anotaciones&k=" + encodeURIComponent("7° básico A"));
await p.waitForTimeout(900);
await foto(p, "04-anotaciones");
const c3 = await p.textContent("body");
prueba("anotaciones avisa al cargo que eligió el colegio", c3.includes("Inspectoría General") && c3.includes("18 estudiantes"), c3.slice(0, 300));
await p.click(".in-anot-est >> nth=0").catch(() => p.click("text=Araya Flores Hugo"));
await p.waitForTimeout(500);
await foto(p, "05-anotaciones-faltas");
const c3b = await p.textContent("body");
prueba("al tocar un estudiante salen las faltas como botones", /Interrumpe la clase|Atraso/.test(c3b), c3b.slice(0, 200));
await ctx.close();

console.log("Administración");
ctx = await contexto({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
p = await ctx.newPage(); vigilar(p, "admin");
await p.goto(ORIGEN + "/intranet/");
await p.waitForSelector("#inCorreo");
await p.fill("#inCorreo", "direccion@colegio-ejemplo.test");
await p.fill("#inClave", "Rio.Verde.2026");
await p.click("#inEntrar button[type=submit]");
await pasarCodigo(p); await p.waitForTimeout(400);
const despues2 = await p.$("text=Ahora no");
if (despues2) { await despues2.click(); await p.waitForTimeout(300); }
const c4 = await p.textContent("body");
prueba("la cuenta de administración ve «Administración del colegio» en el menú", c4.includes("Administración del colegio"), c4.slice(0, 300));
for (const [i, tab] of ["inicio", "colegio", "cursos", "estudiantes", "profesores", "reglamento", "respaldo"].entries()) {
  await p.goto(ORIGEN + "/admin/#" + tab);
  await p.waitForSelector(".ad-tab[aria-current=page]", { timeout: 6000 }).catch(() => null);
  await p.waitForTimeout(400);
  if (tab === "estudiantes") { const sel = await p.$("select"); if (sel) { await sel.selectOption({ index: 1 }).catch(() => null); await p.waitForTimeout(600); } }
  await foto(p, `1${i}-admin-${tab}`);
  const t = await p.textContent("#admin");
  prueba(`administración: pestaña ${tab} se dibuja`, t && t.length > 40 && !/Algo falló|Cargando…$/.test(t), t && t.slice(0, 160));
}
const pasos = await p.goto(ORIGEN + "/admin/#inicio").then(() => p.waitForTimeout(500)).then(() => p.textContent("#admin"));
prueba("inicio: cuenta cursos, estudiantes y profesores", /24\s*estudiantes/.test(pasos) && /3\s*profesores/.test(pasos), pasos.slice(0, 200));
// Cambiar el color desde el panel y verlo en la intranet
await p.goto(ORIGEN + "/admin/#colegio");
await p.waitForSelector("#adColegioForm");
await p.fill("#adColegioForm input[name=nombre]", "Colegio Ejemplo del Valle Verde");
await p.click("#adColegioForm button[type=submit]");
await p.waitForTimeout(800);
const [, cfg] = await api("/config");
prueba("guardar en el panel cambia la intranet", cfg.nombre === "Colegio Ejemplo del Valle Verde", cfg.nombre);
// «Notas de todos los cursos»
await p.goto(ORIGEN + "/intranet/?panel");
await p.waitForTimeout(1200);
await foto(p, "20-notas-todos-los-cursos");
const c5 = await p.textContent("body");
prueba("«Notas de todos los cursos» abre con la sesión de administración", c5.includes("7° básico A") && !/venció|Entra primero/.test(c5), c5.slice(0, 300));
await ctx.close();

console.log("Cargar listas desde archivos");
ctx = await contexto({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
p = await ctx.newPage(); vigilar(p, "importar");
p.on("dialog", (d) => d.accept());
await p.goto(ORIGEN + "/intranet/");
await p.waitForSelector("#inCorreo");
await p.fill("#inCorreo", "direccion@colegio-ejemplo.test");
await p.fill("#inClave", "Rio.Verde.2026");
await p.click("#inEntrar button[type=submit]");
await pasarCodigo(p); await p.waitForTimeout(400);
await p.goto(ORIGEN + "/admin/#estudiantes");
await p.waitForSelector("#adEstArchivo", { state: "attached" });
await p.setInputFiles("#adEstArchivo", new URL("./estudiantes-ejemplo.csv", import.meta.url).pathname);
await p.waitForSelector("[data-a=est-guardar]", { timeout: 8000 }).catch(() => null);
await foto(p, "17-admin-importar-estudiantes");
const revision = await p.innerText("#admin");
prueba("la revisión de la lista dice cuántos están bien y qué fila no", /4 estudiantes listos/.test(revision) && /1 fila tiene problemas y no se carga:\s*Fila 6: RUT no válido \(11\.111\.111-2\)/.test(revision), revision.slice(0, 900));
const vista = await p.textContent("#admin");
prueba("CSV con apellidos y nombres separados: 4 bien y 1 RUT malo", /\b4\b/.test(vista) && /RUT/.test(vista), vista.slice(0, 400));
await p.click("[data-a=est-guardar]");
await p.waitForTimeout(900);
let [, l1] = await api("/colegio/estudiantes", { sesion: adm, curso: "1° medio A" });
prueba("se guardan como «Apellidos, Nombres» con tildes y ñ", l1.estudiantes.length === 4 && l1.estudiantes.some((e) => e.nombre === "Ñancupil Araya, María José"), l1.estudiantes.map((e) => e.nombre));
const jefa2 = (await api("/curso/entrar", { correo: "jefa7@colegio-ejemplo.test", clave: "Carmen.Prueba.2026" }))[1].sesion;
await api("/colegio/profesores/guardar", { sesion: adm, profesor: { correo: "jefa7@colegio-ejemplo.test", nombre: "Carmen Profesora Prueba", cursos: ["7° básico A", "8° básico A", "1° medio A"], asignaturas: {} } });
let [, cm] = await api("/curso/intranet/curso", { sesion: jefa2, curso: "1° medio A" });
prueba("la lista queda por apellido y el nombre corto es «Nombre Apellido»", cm.estudiantes && cm.estudiantes[0].nombre.startsWith("Lagos") && cm.estudiantes.some((e) => e.corto === "María Ñancupil"), cm.estudiantes && cm.estudiantes.map((e) => [e.nombre, e.corto]));
await p.goto(ORIGEN + "/admin/#profesores");
await p.waitForSelector("#adProfArchivo", { state: "attached" });
await p.setInputFiles("#adProfArchivo", new URL("./profesores-ejemplo.xlsx", import.meta.url).pathname);
await p.waitForSelector("[data-a=prof-guardar-imp]", { timeout: 8000 }).catch(() => null);
await foto(p, "18-admin-importar-profesores");
const vp = await p.textContent("#admin");
prueba("Excel de profesores con títulos en la fila 3: 2 bien y 1 correo malo", /correo-malo|Correo no válido/.test(vp), vp.slice(0, 400));
await p.click("[data-a=prof-guardar-imp]");
await p.waitForTimeout(900);
let [, dd] = await api("/colegio/datos", { sesion: adm });
const cien = dd.profesores.find((x) => x.correo === "ciencias@colegio-ejemplo.test"), utp = dd.profesores.find((x) => x.correo === "utp@colegio-ejemplo.test");
prueba("una fila por curso se junta en un profesor con dos cursos", cien && cien.cursos.length === 2 && cien.asignaturas["8° básico A"][0] === "Ciencias Naturales", cien);
prueba("la columna Administración da permiso de administración", utp && utp.admin === true, utp);
await ctx.close();

console.log("Celular");
ctx = await contexto({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p = await ctx.newPage(); vigilar(p, "celular");
await p.goto(ORIGEN + "/intranet/");
await p.waitForSelector("#inCorreo");
await p.fill("#inCorreo", "mate@colegio-ejemplo.test");
await p.fill("#inClave", "Prueba.2026x");
await p.click("#inEntrar button[type=submit]");
await p.waitForTimeout(1200);
const despues3 = await p.$("text=Ahora no");
if (despues3) { await despues3.click(); await p.waitForTimeout(300); }
await foto(p, "30-celular-inicio");
const ancho = await p.evaluate(() => document.documentElement.scrollWidth);
prueba("en el celular no hay barra horizontal", ancho <= 392, ancho);
await p.goto(ORIGEN + "/intranet/#c=" + encodeURIComponent("7° básico A") + "&p=notas");
await p.waitForTimeout(900);
await foto(p, "31-celular-notas");
await ctx.close();
ctx = await contexto({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p = await ctx.newPage(); vigilar(p, "celular-admin");
await p.goto(ORIGEN + "/intranet/");
await p.waitForSelector("#inCorreo");
await p.fill("#inCorreo", "direccion@colegio-ejemplo.test");
await p.fill("#inClave", "Rio.Verde.2026");
await p.click("#inEntrar button[type=submit]");
await pasarCodigo(p); await p.waitForTimeout(400);
await p.goto(ORIGEN + "/admin/#profesores");
await p.waitForTimeout(800);
await foto(p, "32-celular-admin-profesores");
const ancho2 = await p.evaluate(() => document.documentElement.scrollWidth);
prueba("la administración en el celular no tiene barra horizontal", ancho2 <= 392, ancho2);
await ctx.close();

console.log("App para familias: la administración imprime los códigos");
ctx = await contexto({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
p = await ctx.newPage(); vigilar(p, "admin-app");
await p.goto(ORIGEN + "/intranet/");
await p.waitForSelector("#inCorreo");
await p.fill("#inCorreo", "direccion@colegio-ejemplo.test");
await p.fill("#inClave", "Rio.Verde.2026");
await p.click("#inEntrar button[type=submit]");
await pasarCodigo(p); await p.waitForTimeout(400);
await p.goto(ORIGEN + "/admin/#app");
await p.waitForSelector("[data-a=app-curso]", { timeout: 6000 }).catch(() => null);
await foto(p, "19-admin-app");
let ta = await p.textContent("#admin");
prueba("pestaña App: dirección de la app y cursos", ta.includes("/app/") && ta.includes("7° básico A") && /apoderados entraron/.test(ta), ta.slice(0, 300));
await p.click('[data-a=app-curso][data-c="7° básico A"]');
await p.waitForSelector("#adAppCodigos");
const codigosVistos = await p.$$eval("#adAppCodigos code.ad-codigo", (l) => l.map((x) => x.textContent));
prueba("abrir el curso crea un código por estudiante y rol", codigosVistos.length === 36 && codigosVistos.every((c) => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c)), codigosVistos.length);
await foto(p, "19b-admin-app-codigos");
await p.evaluate(() => { window.print = () => {}; });
await p.click("[data-a=app-imprimir]");
const hojas = await p.$$eval("#adImprimir .ad-hoja", (l) => l.length);
prueba("«Imprimir las hojas» arma una hoja por código", hojas === 36, hojas);
await p.emulateMedia({ media: "print" });
await p.setViewportSize({ width: 794, height: 1123 });
await foto(p, "19c-hojas-para-familias");
const hojaTxt = await p.textContent("#adImprimir .ad-hoja");
prueba("la hoja trae el nombre del colegio, la dirección y el código, sin el RUT", hojaTxt.includes("Colegio Ejemplo") && hojaTxt.includes("/app/") && /[A-Z2-9]{4}-[A-Z2-9]{4}/.test(hojaTxt) && !/\d{1,2}\.\d{3}\.\d{3}-|\d{7,8}-[\dK]/.test(hojaTxt), hojaTxt.slice(0, 300));
await p.emulateMedia({ media: "screen" });
await ctx.close();

// Datos para ver la app llena: una fecha próxima y un aviso del colegio
const enDias = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
await api("/curso/fecha", { sesion: mate, fecha: { curso: "7° básico A", fecha: enDias(3), hora: "08:00", titulo: "Prueba de geometría", tipo: "prueba", asignatura: "Matemática" } });
await api("/direccion/aviso", { sesion: adm, aviso: { titulo: "Reunión de apoderados", texto: "El jueves a las 19:00 en la sala de cada curso.", nivel: "importante", cursos: [], notificar: false } });
const [, cods] = await api("/colegio/app/codigos", { sesion: adm, curso: "7° básico A" });
const fam = cods.estudiantes[0];

console.log("App para familias: el apoderado en el celular");
ctx = await contexto({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p = await ctx.newPage(); vigilar(p, "app-familia");
await p.goto(ORIGEN + "/app/");
await p.waitForSelector("#apFormFamilia");
prueba("la app muestra el nombre del colegio", (await p.textContent("body")).includes("Colegio Ejemplo"));
await foto(p, "40-app-entrar");
await p.fill("#apFormFamilia input[name=rut]", fam.rut);
await p.fill("#apFormFamilia input[name=codigo]", fam.apo.codigo.toLowerCase().replace("-", ""));
await p.click("#apFormFamilia button[type=submit]");
await p.waitForSelector("#apTabs:not([hidden])", { timeout: 8000 }).catch(() => null);
await p.waitForTimeout(500);
await foto(p, "41-app-inicio");
let tf = await p.textContent("body");
prueba("en un celular nuevo ofrece activar los avisos", tf.includes("Activa los avisos en este celular"), tf.slice(0, 300));
const pila = (fam.corto || fam.nombre).split(" ")[0];
prueba("el apoderado entra con el RUT y el código (aunque lo escriba en minúsculas y sin guion)", tf.includes(pila) && !tf.includes("Código de acceso"), tf.slice(0, 300));
await p.goto(ORIGEN + "/app/#notas"); await p.waitForTimeout(700);
await foto(p, "42-app-notas");
tf = await p.textContent("body");
prueba("ve las notas de Matemática que anotó el profesor", tf.includes("Matemática") && tf.includes("Fracciones"), tf.slice(0, 300));
await p.goto(ORIGEN + "/app/#agenda"); await p.waitForTimeout(600);
await foto(p, "43-app-agenda");
prueba("ve la prueba de la agenda del curso", (await p.textContent("body")).includes("Prueba de geometría"));
await p.goto(ORIGEN + "/app/#avisos"); await p.waitForTimeout(600);
await foto(p, "44-app-avisos");
prueba("ve el aviso del colegio", (await p.textContent("body")).includes("Reunión de apoderados"));
const anchoApp = await p.evaluate(() => document.documentElement.scrollWidth);
prueba("la app no tiene barra horizontal en el celular", anchoApp <= 392, anchoApp);
await ctx.close();

console.log("App: directivos");
ctx = await contexto({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p = await ctx.newPage(); vigilar(p, "app-equipo");
await p.goto(ORIGEN + "/app/");
await p.waitForSelector("[data-a=entrar-equipo]");
await p.click("[data-a=entrar-equipo]");
await p.waitForSelector("#apFormEquipo");
await p.fill("#apFormEquipo input[name=correo]", "direccion@colegio-ejemplo.test");
await p.fill("#apFormEquipo input[name=clave]", "Rio.Verde.2026");
await p.click("#apFormEquipo button[type=submit]");
await p.waitForSelector("#apFormCodigo");
prueba("la app pide el código del correo en un celular nuevo", /primera vez que entras/.test(await p.textContent("#apFormCodigo")));
await foto(p, "44b-app-codigo");
await p.fill("#apFormCodigo input[name=codigo]", estado.codigo);
await p.click("#apFormCodigo button[type=submit]");
await p.waitForTimeout(1200);
await foto(p, "45-app-directivos");
let te = await p.textContent("body");
prueba("el directivo ve el resumen de los cursos", te.includes("7° básico A") && /promedio|Promedio/.test(te), te.slice(0, 300));
const btnCurso = await p.$("[data-a=eq-curso]");
if (btnCurso) { await btnCurso.click(); await p.waitForTimeout(800); }
await foto(p, "46-app-directivos-curso");
te = await p.textContent("body");
prueba("al abrir un curso ve a sus estudiantes", te.includes(pila), te.slice(0, 300));
await ctx.close();

console.log("Pruebas y hojas de respuestas (CorrigeYa dentro de la intranet, en modo nativo)");
// Un CorrigeYa de mentira en https://corrigeya.cl/app/: avisa que está listo, guarda lo que le llega y responde como el de
// verdad. (CorrigeYa de verdad dentro de la intranet se prueba con pruebas/con-corrigeya.mjs.)
const CY_FALSO = `<!doctype html><meta charset="utf-8"><title>CorrigeYa</title><body>CorrigeYa<script>
  const q = new URLSearchParams(location.search), o = q.get("intranet");
  window.recibidos = [];
  window.mandar = (m) => parent.postMessage({ v: 1, ...m }, o);
  addEventListener("message", (e) => { if (e.origin !== o || e.source !== parent) return; window.recibidos.push(e.data);
    if (e.data.tipo === "intranet:datos") mandar({ tipo: "corrigeya:recibido", cursos: e.data.cursos.length }); });
  mandar({ tipo: "corrigeya:listo" });
</script>`;
const datosRecibidos = (fr) => fr.evaluate(() => window.recibidos.filter((m) => m.tipo === "intranet:datos"));
ctx = await contexto({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
await ctx.route("https://corrigeya.cl/**", (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: CY_FALSO }));
p = await ctx.newPage(); vigilar(p, "pruebas");
await p.goto(ORIGEN + "/intranet/");
await p.waitForSelector("#inCorreo");
await p.fill("#inCorreo", "mate@colegio-ejemplo.test");
await p.fill("#inClave", "Prueba.2026x");
await p.click("#inEntrar button[type=submit]");
await p.waitForTimeout(1200);
const despues5 = await p.$("text=Ahora no");
if (despues5) { await despues5.click(); await p.waitForTimeout(300); }
const menu5 = await p.textContent("#inMenu");
prueba("el menú «Pruebas» trae Mis pruebas, Crear prueba, Corregir con la cámara, Resultados por curso y Ayuda", ["Mis pruebas", "Crear prueba", "Corregir con la cámara", "Resultados por curso", "Ayuda de pruebas"].every((t) => menu5.includes(t)));
await p.click("#inMenu a[href='#v=pruebas']");
await p.waitForSelector("#inCy iframe");
const src = await p.getAttribute("#inCy iframe", "src");
const u = new URL(src);
prueba("abre corrigeya.cl/app/ en modo nativo: origen, perfil, color del colegio, letra e inicio", u.origin === "https://corrigeya.cl" && u.pathname === "/app/" && u.searchParams.get("intranet") === ORIGEN && /^[0-9a-f]{32}$/.test(u.searchParams.get("perfil") || "") && u.searchParams.get("nativa") === "1" && u.searchParams.get("color") === ESCRITO && u.searchParams.get("letra") === "0" && /^#[0-9a-f]{6}$/.test(u.searchParams.get("gf")) && u.hash === "#inicio", src);
prueba("el recuadro puede usar la cámara y compartir (Guardar en Google Drive), nada más", (await p.getAttribute("#inCy iframe", "allow")) === "camera; fullscreen; clipboard-write; web-share" && (await p.getAttribute("#inCy iframe", "referrerpolicy")) === "no-referrer");
const marco = () => p.frames().find((f) => f.url().startsWith("https://corrigeya.cl/"));
await p.waitForFunction(() => /Tu curso está en Pruebas/.test((document.getElementById("inCyEstado") || {}).textContent || ""), null, { timeout: 8000 }).catch(() => null);
let rec = await datosRecibidos(marco());
prueba("la intranet manda sus cursos solo cuando CorrigeYa avisa que está listo", rec.length === 1 && rec[0].v === 1, rec.length);
prueba("…con el colegio, el logo, el profe y la lista (sin RUT)", rec[0].colegio.nombre.startsWith("Colegio Ejemplo del Valle") && /^data:image\/png;base64,/.test(rec[0].colegio.logo || "") && rec[0].profesor.nombre === "Jorge Matemática Prueba" && rec[0].cursos[0].curso === "7° básico A" && rec[0].cursos[0].estudiantes.length === 18 && !/\d{6,8}-[\dkK]/.test(JSON.stringify(rec[0])), { colegio: rec[0].colegio && rec[0].colegio.nombre, n: rec[0].cursos && rec[0].cursos.map((c) => c.curso + ":" + c.estudiantes.length) });
prueba("si todo va bien, la intranet no pone cajas ni títulos propios (el aviso es solo para lectores de pantalla)", (await p.getAttribute("#inCyEstado", "class")) === "in-oculto" && !(await p.$("#intranet .in-vista-cab")));
prueba("el menú marca «Mis pruebas»", (await p.textContent("#inMenu .is-activo")).includes("Mis pruebas"));
const caja5 = await p.evaluate(() => { const r = document.getElementById("inCy").getBoundingClientRect(); return { bottom: r.bottom, alto: innerHeight, scroll: document.documentElement.scrollHeight, borde: getComputedStyle(document.getElementById("inCy")).borderTopWidth }; });
prueba("sin marco: las pruebas ocupan el resto de la pantalla, sin mover la página", caja5.borde === "0px" && Math.abs(caja5.bottom - caja5.alto) <= 1 && caja5.scroll <= caja5.alto + 1, caja5);
await foto(p, "50-pruebas-corrigeya");
// El menú lleva a cada parte sin recargar
await marco().evaluate(() => { window.marca = "sigo aquí"; });
await p.click("#inMenu a[href='#v=pruebas-corregir']");
await p.waitForTimeout(300);
prueba("«Corregir con la cámara» le pide a CorrigeYa esa parte, sin recargarlo", JSON.stringify(await marco().evaluate(() => window.recibidos.filter((m) => m.tipo === "intranet:ir").map((m) => m.seccion))) === '["corregir"]' && (await marco().evaluate(() => window.marca)) === "sigo aquí");
// Adentro se cambia de parte: el menú y la dirección lo siguen
await marco().evaluate(() => window.mandar({ tipo: "corrigeya:seccion", seccion: "cursos" }));
await p.waitForTimeout(300);
prueba("si adentro se cambia de parte, el menú y la dirección lo siguen", (await p.evaluate(() => location.hash)) === "#v=pruebas-cursos" && (await p.textContent("#inMenu .is-activo")).includes("Resultados por curso"));
await p.click("#inMenu a[href='#v=pruebas-cursos']");
await p.waitForTimeout(200);
prueba("…y no le vuelve a pedir esa misma parte", (await marco().evaluate(() => window.recibidos.filter((m) => m.tipo === "intranet:ir").length)) === 1);
// «Actualizar las listas» desde adentro
await marco().evaluate(() => window.mandar({ tipo: "corrigeya:pedir" }));
await p.waitForTimeout(700);
prueba("cuando CorrigeYa pide las listas, la intranet las vuelve a mandar", (await datosRecibidos(marco())).length === 2);
// Letra grande
await p.click("[data-letra-a='3']");
await p.waitForTimeout(200);
prueba("la letra muy grande de la intranet llega a CorrigeYa", JSON.stringify(await marco().evaluate(() => window.recibidos.filter((m) => m.tipo === "intranet:tema").map((m) => m.letra))) === "[2]");
await p.click("[data-letra-a='1']");
// Un error de CorrigeYa sí se ve, con «Reintentar»
await marco().evaluate(() => window.mandar({ tipo: "corrigeya:error", error: "No se pudieron guardar los cursos en este equipo." }));
await p.waitForTimeout(200);
prueba("si algo falla, la intranet lo muestra con «Reintentar»", (await p.getAttribute("#inCyEstado", "class")) === "in-cy__error" && (await p.textContent("#inCyEstado")).includes("No se pudieron guardar") && !!(await p.$("#inCyEstado [data-a=cy-actualizar]")));
await p.click("#inCyEstado [data-a=cy-actualizar]");
await p.waitForTimeout(700);
prueba("…«Reintentar» vuelve a mandar los cursos y el aviso se va", (await datosRecibidos(marco())).length === 3 && (await p.getAttribute("#inCyEstado", "class")) === "in-oculto");
// Un mensaje que no viene del recuadro de CorrigeYa no hace nada
await p.evaluate(() => window.postMessage({ tipo: "corrigeya:error", error: "inventado" }, "*"));
await p.evaluate(() => window.postMessage({ tipo: "corrigeya:seccion", seccion: "ayuda" }, "*"));
await p.waitForTimeout(200);
prueba("los mensajes que no vienen de CorrigeYa se ignoran", !/inventado/.test(await p.textContent("#inCyEstado")) && (await p.evaluate(() => location.hash)) === "#v=pruebas-cursos");
const ancho5 = await p.evaluate(() => document.documentElement.scrollWidth);
prueba("sin barra horizontal con las pruebas abiertas", ancho5 <= 1282, ancho5);
await p.click("#inMenu a[href='#v=perfil']").catch(async () => { await p.goto(ORIGEN + "/intranet/#v=perfil"); });
await p.waitForTimeout(400);
prueba("en otra parte de la intranet las pruebas se esconden", await p.isHidden("#inCy"));
await p.goto(ORIGEN + "/intranet/#v=pruebas-ayuda");
await p.waitForTimeout(500);
prueba("al volver, CorrigeYa sigue donde estaba (no se recarga) y va a la parte pedida", (await marco().evaluate(() => window.marca)) === "sigo aquí" && await p.isVisible("#inCy") && (await marco().evaluate(() => window.recibidos.filter((m) => m.tipo === "intranet:ir").map((m) => m.seccion).pop())) === "ayuda");
await p.goto(ORIGEN + "/intranet/#v=perfil");
await p.waitForTimeout(300);
await p.click("[data-a=salir]");
await p.waitForTimeout(500);
prueba("al cerrar sesión las pruebas del profe se quitan", (await p.$("#inCy iframe")) === null);
await ctx.close();
// Celular
ctx = await contexto({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ctx.route("https://corrigeya.cl/**", (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: CY_FALSO }));
p = await ctx.newPage(); vigilar(p, "pruebas-celular");
await p.goto(ORIGEN + "/intranet/");
await p.waitForSelector("#inCorreo");
await p.fill("#inCorreo", "mate@colegio-ejemplo.test");
await p.fill("#inClave", "Prueba.2026x");
await p.click("#inEntrar button[type=submit]");
await p.waitForTimeout(1200);
const despues6 = await p.$("text=Ahora no");
if (despues6) { await despues6.click(); await p.waitForTimeout(300); }
await p.goto(ORIGEN + "/intranet/#v=pruebas-corregir");
await p.waitForSelector("#inCy iframe");
await p.waitForTimeout(600);
prueba("en el celular abre directo en la parte pedida", new URL(await p.getAttribute("#inCy iframe", "src")).hash === "#corregir");
await foto(p, "51-celular-pruebas");
const ancho6 = await p.evaluate(() => document.documentElement.scrollWidth);
prueba("en el celular, las pruebas caben sin barra horizontal", ancho6 <= 392, ancho6);
const cel6 = await p.evaluate(() => { const r = document.getElementById("inCy").getBoundingClientRect(), b = document.querySelector(".barra").getBoundingClientRect(); return { top: r.top, barra: b.bottom, bottom: r.bottom, ancho: r.width }; });
prueba("en el celular llenan la pantalla bajo la barra, de borde a borde", Math.abs(cel6.top - cel6.barra) <= 2 && Math.abs(cel6.bottom - 844) <= 1 && cel6.ancho >= 389, cel6);
await ctx.close();
await navegador.close();
legible.probar(prueba);
prueba("sin errores de JavaScript en la página", errores.length === 0, errores.slice(0, 6));
resumen();
