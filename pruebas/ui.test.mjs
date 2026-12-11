// Prueba en el navegador (Chromium + Playwright) con un colegio inventado: la intranet y la administración,
// en computador y en celular. Guarda capturas en capturas/.   node pruebas/ui.test.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import { api, entrar, env, w, estado, rutDe, NOMBRES, APELLIDOS, prueba, resumen, ORIGEN } from "./arnes.mjs";

const CAPTURAS = new URL("../capturas/", import.meta.url).pathname;
fs.mkdirSync(CAPTURAS, { recursive: true });

// ---------- Un colegio inventado ----------
const adm = await entrar("direccion@colegio-ejemplo.test", "Direccion.2026");
const logo = "data:image/png;base64," + fs.readFileSync(new URL("./logo-ejemplo.png", import.meta.url)).toString("base64");
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo del Valle", corto: "Colegio Ejemplo", color: "#2d6a4f", logo,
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
const foto = (p, n) => p.screenshot({ path: CAPTURAS + n + ".png", fullPage: false });

console.log("Profesora: primera vez desde la invitación");
let ctx = await contexto({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
let p = await ctx.newPage(); vigilar(p, "intranet");
await p.goto(ORIGEN + "/intranet/#primeravez=" + encodeURIComponent("jefa7@colegio-ejemplo.test"));
await p.waitForSelector("#inCorreo");
prueba("el enlace de la invitación deja el correo escrito", (await p.inputValue("#inCorreo")) === "jefa7@colegio-ejemplo.test");
prueba("la intranet muestra el nombre del colegio", (await p.textContent("body")).includes("Colegio Ejemplo"));
const primario = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primario").trim());
prueba("usa el color del colegio", primario.toLowerCase() === "#2d6a4f", primario);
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
await p.fill("#inClave", "Direccion.2026");
await p.click("#inEntrar button[type=submit]");
await p.waitForTimeout(1200);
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
await p.fill("#inClave", "Direccion.2026");
await p.click("#inEntrar button[type=submit]");
await p.waitForTimeout(1000);
await p.goto(ORIGEN + "/admin/#estudiantes");
await p.waitForSelector("#adEstArchivo", { state: "attached" });
await p.setInputFiles("#adEstArchivo", new URL("./estudiantes-ejemplo.csv", import.meta.url).pathname);
await p.waitForSelector("[data-a=est-guardar]", { timeout: 8000 }).catch(() => null);
await foto(p, "17-admin-importar-estudiantes");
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
await p.fill("#inClave", "Direccion.2026");
await p.click("#inEntrar button[type=submit]");
await p.waitForTimeout(1000);
await p.goto(ORIGEN + "/admin/#profesores");
await p.waitForTimeout(800);
await foto(p, "32-celular-admin-profesores");
const ancho2 = await p.evaluate(() => document.documentElement.scrollWidth);
prueba("la administración en el celular no tiene barra horizontal", ancho2 <= 392, ancho2);
await ctx.close();

await navegador.close();
prueba("sin errores de JavaScript en la página", errores.length === 0, errores.slice(0, 6));
resumen();
