// Prueba en el navegador de las «Noticias con diseño», de punta a punta y con datos inventados: encenderlas y anotar la
// autorización de imagen desde la administración, escribir (desde la agenda, con foto y sin foto), marcar quién aparece,
// recuperar lo que quedó sin guardar, devolver, publicar, descargar, verlas en la app y en la página pública, retirarlas y
// borrarlas. El colegio corre en un servidor de verdad (http://localhost) y el Drive es de mentira. Las fotos son dibujos
// hechos para esto (pruebas/fotos). Guarda capturas en capturas/.   node pruebas/ui-noticias.test.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import { api, entrar, servir, w, env, sq, drives, rutDe, NOMBRES, APELLIDOS, prueba, resumen } from "./arnes.mjs";
import { crearDrive } from "./drive-falso.mjs";
import { COLOR, CARPETA as CAPTURAS, revisor, recienEstrenado } from "./legible.mjs";

const legible = revisor(), FOTO = (n) => new URL(`./fotos/${n}.jpg`, import.meta.url).pathname;
const C7 = "7° básico A", C8 = "8° básico A", LEN = "Lenguaje y Comunicación", MAT = "Matemática", DIR = "direccion@colegio-ejemplo.test";
const uno = (sql, ...a) => sq.prepare(sql).get(...a), noticia = (id) => uno("SELECT * FROM noticias WHERE id = ?", id), porTitulo = (t) => uno("SELECT * FROM noticias WHERE datos LIKE ? ORDER BY t DESC", `%${t}%`);
const enDias = (n) => { const d = new Date(Date.now() + n * 864e5); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };

// ---------- Un colegio inventado ----------
const adm = await entrar(DIR, "Direccion.2026");
const COLEGIO = { nombre: "Colegio Ejemplo del Valle", corto: "Colegio Ejemplo", color: COLOR, logo: "data:image/png;base64," + fs.readFileSync(new URL("./logo-ejemplo.png", import.meta.url)).toString("base64"),
  cursos: ["5° básico A", "6° básico A", C7, C8, "1° medio A", "2° medio A"].map((nombre) => ({ nombre, asignaturas: [] })) };
await api("/colegio/guardar", { sesion: adm, colegio: COLEGIO });
await api("/colegio/estudiantes/importar", { sesion: adm, guardar: true, filas: NOMBRES.slice(0, 16).map((n, i) => { const [a1, a2] = APELLIDOS[i % 10].split(" "); return { rut: rutDe(25000000 + i), nombre: `${a1} ${a2}, ${n}`, curso: i < 10 ? C7 : C8, ...(i < 10 ? {} : { imagen: true }) }; }) });
await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: [
  { correo: "carmen@colegio-ejemplo.test", nombre: "Carmen Lenguaje Prueba", cursos: [C7], asignaturas: { [C7]: [LEN] } },
  { correo: "jorge@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: [C7, C8], asignaturas: { [C7]: [MAT], [C8]: [MAT] } },
  { correo: "utp@colegio-ejemplo.test", nombre: "Paula UTP Prueba", cursos: [], directivo: true },
] });
const ses = {};
for (const x of ["carmen", "jorge", "utp"]) ses[x] = await entrar(x + "@colegio-ejemplo.test");
const [en7, en8] = [C7, C8].map((curso) => api("/colegio/app/codigos", { sesion: adm, curso }).then(([, j]) => j.estudiantes)), e7 = await en7, e8 = await en8;
await api("/curso/fecha", { sesion: ses.carmen, fecha: { curso: C7, fecha: enDias(12), hora: "08:30", titulo: "Salida al museo de la ciudad", tipo: "salida", descripcion: "Vamos en bus. Volvemos a la hora de almuerzo." } });

// ---------- Navegador ----------
const { origen, cerrar } = await servir();
const navegador = await chromium.launch({ env: { ...process.env, LANG: "C.UTF-8" } });
const errores = [], celular = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
async function pagina(nombre, opciones = {}) {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "es-CL", timezoneId: "America/Santiago", permissions: ["clipboard-read", "clipboard-write", "notifications"], ...opciones });
  await ctx.route((u) => u.origin !== origen, (r) => r.abort());
  await recienEstrenado(ctx);
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errores.push(`${nombre}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/net::|status of (4|5)\d\d/.test(m.text())) errores.push(`${nombre}: ${m.text()}`); });
  // Las preguntas del navegador («¿Salir?»): se anotan y se responden con p.acepta
  p.acepta = true; p.preguntas = [];
  p.on("dialog", (d) => { p.preguntas.push(d.type() === "beforeunload" ? "beforeunload" : d.message()); (p.acepta ? d.accept() : d.dismiss()).catch(() => null); });
  return p;
}
async function intranet(correo, opciones, clave = "Prueba.2026x") {
  const p = await pagina(correo.split("@")[0], opciones);
  await p.goto(origen + "/intranet/");
  await p.fill("#inCorreo", correo); await p.fill("#inClave", clave); await p.click("#inEntrar button[type=submit]");
  await p.waitForSelector("#inMenu .in-menu__grupo", { state: "attached" });
  const despues = await p.$("text=Ahora no"); if (despues) await despues.click();
  return p;
}
async function app(e, rol, opciones = celular) {
  const p = await pagina("app", opciones);
  await p.goto(origen + "/app/"); await p.waitForSelector("#apFormFamilia");
  await p.fill("[name=rut]", e.rut); await p.fill("[name=codigo]", e[rol].codigo); await p.click("#apFormFamilia button[type=submit]");
  await p.waitForSelector("#apTabs:not([hidden])");
  return p;
}
// Captura de la página entera: se agranda la ventana, para que la barra de arriba y el menú salgan en su lugar
async function foto(p, n, completa = true) {
  const v = p.viewportSize();
  if (completa) { await p.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 0); }); await p.setViewportSize({ width: v.width, height: Math.max(v.height, Math.min(2600, await p.evaluate(() => document.documentElement.scrollHeight))) }); await p.waitForTimeout((await p.$(".not-tira")) ? 900 : 350); }
  await legible.mirar(p, n); await p.screenshot({ path: CAPTURAS + n + ".png" });
  if (completa) await p.setViewportSize(v);
}
const texto = (p, s = "body") => p.textContent(s);
const ancho = (p) => p.evaluate(() => document.documentElement.scrollWidth);
const bytesDe = async (p, accion) => { const [d] = await Promise.all([p.waitForEvent("download"), accion()]); return { nombre: d.suggestedFilename(), b: fs.readFileSync(await d.path()) }; };
// Espera a que un lugar de la página diga algo. Si no lo dice, devuelve lo que decía
async function dice(p, re, s = ".mat-aviso") {
  try { await p.waitForFunction(([d, r]) => { const e = document.querySelector(d); return !!e && new RegExp(r).test(e.textContent); }, [s, re.source]); return true; } catch (e) { return false; }
}
const aviso = async (p, nombre, re, s) => prueba(nombre, await dice(p, re, s), await p.$$eval(s || ".mat-aviso, [data-n-faltan]", (l) => l.map((x) => x.textContent)));
// El ancho y el alto que dice adentro un JPG o un PNG
function medidas(b) {
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)].join("×");
  for (let i = 2; i < b.length;) { const m = b[i + 1], l = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)].join("×"); i += 2 + l; }
  return "?";
}
// Un lienzo dibujado de verdad: sin transparencias y con varios colores
const dibujado = (p, s) => p.waitForFunction((d) => { const c = document.querySelector(d); if (!c || !c.width) return false; const x = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, v = new Set(); for (let i = 3; i < x.length; i += 4) if (x[i] < 255) return false; for (let i = 0; i < x.length; i += 4 * 997) { v.add(x[i] + "," + x[i + 1] + "," + x[i + 2]); } return v.size >= 4; }, s, { polling: 100 }).then(() => true, () => false);
const ve = async (p, h, s) => { await p.goto(origen + "/intranet/" + h); await p.waitForSelector(s); };
async function escribe(p, diseno, campos) {
  await ve(p, "#v=noticias&k=nueva", ".not-editor");
  await p.click(`[data-n=diseno][data-v=${diseno}]`);
  for (const [k, v] of Object.entries(campos)) await p.fill(`#not-${k}`, v);
}
const abierta = (p) => p.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("k"));
const publica = (camino, x) => fetch(origen + camino, x);

console.log("Apagadas al inicio: nadie las ve");
const carmen = await intranet("carmen@colegio-ejemplo.test"), hijo = await app(e7[0], "est");
prueba("no están en el menú de la intranet", !(await carmen.$("#inMenu a[href='#v=noticias']")));
prueba("ni en la app", !(await hijo.$(".ap-tab[data-v=noticias]")));
let r = await publica("/noticias/"); prueba("la página pública dice que no está disponible", r.status === 404 && /no está disponible/.test(await r.text()), r.status);
await ve(carmen, "#v=agenda", "[data-a=ag-editar]"); prueba("la agenda sigue igual que antes", !(await carmen.$("[data-a=ag-noticia]")));

console.log("La administración las enciende y anota las autorizaciones de imagen");
const admin = await intranet(DIR, {}, "Direccion.2026");
await admin.goto(origen + "/admin/#noticias"); await admin.waitForSelector("[data-a=not-modulo]");
const encendidos = () => admin.$$eval("[data-a=not-modulo]", (l) => l.map((x) => +x.checked).join(""));
prueba("los tres interruptores vienen apagados", (await encendidos()) === "000", await encendidos());
await admin.check("[data-a=not-modulo][value=noticias]"); await aviso(admin, "se enciende el de la intranet", /ya ven «Noticias»/, "#adMsg .insp__msg--ok");
prueba("…solo ese", (await encendidos()) === "100", await encendidos());
await admin.waitForSelector(`[data-a=img-curso][data-c="${C7}"]`); await admin.click(`[data-a=img-curso][data-c="${C7}"]`); await admin.waitForSelector("[name=img-9]", { state: "attached" });
await admin.click("[data-a=img-todos]"); await admin.check('[name=img-3][value="no"]', { force: true }); await admin.check('[name=img-4][value=""]', { force: true });
prueba("cuenta los cambios antes de guardar", /Guardar 9 cambios/.test(await texto(admin, "#adImgGuardar")), await texto(admin, "#adImgGuardar"));
await foto(admin, "80-noticias-autorizacion-de-imagen");
await admin.click("#adImgGuardar"); await aviso(admin, "guarda las autorizaciones", /se guardó/, "#adMsg");
await admin.click("[data-a=img-volver]"); await admin.waitForSelector("[data-a=img-curso]");
prueba("el resumen queda con 8 que sí, 1 que no y 1 sin registro", /7° básico A8118? ?|7° básico A811/.test((await texto(admin, "#adImagen")).replace(/\s+/g, " ").replace(/(\d) (?=\d)/g, "$1")), (await texto(admin, "#adImagen")).slice(0, 400));
const [conSi, , , conNo] = e7;

console.log("Sin Google Drive: los diseños sin foto funcionan igual");
await carmen.reload(); await carmen.waitForSelector("#inMenu a[href='#v=noticias']", { state: "attached" }); await carmen.click("#inMenu a[href='#v=noticias']"); await carmen.waitForSelector("a[href='#v=noticias&k=nueva']");
prueba("parte vacía e invita a escribir la primera", /Aún no has escrito noticias/.test(await texto(carmen, ".mat-vacio")));
await carmen.click("a[href='#v=noticias&k=nueva']"); await carmen.waitForSelector(".not-editor");
prueba("están los diez diseños", (await carmen.$$("[data-n=diseno]")).length === 10);
await carmen.click("[data-n=diseno][data-v=foto]"); prueba("los que llevan foto dicen qué falta", /conecte el Google Drive/.test(await texto(carmen, "[data-n-fotos]")));
await carmen.click("[data-n=diseno][data-v=aviso]"); await carmen.click("[data-n=enviar-ya]"); await aviso(carmen, "sin título no se envía", /Falta el título/, "[data-n-faltan]");
prueba("…y el cursor queda en lo que falta", (await carmen.evaluate(() => document.activeElement.id)) === "not-titulo");
await carmen.check("[data-f=nivel][value=cambio]", { force: true }); await carmen.fill("#not-titulo", "Mañana la salida es a las 12:30"); await carmen.fill("#not-bajada", "Por el consejo de profesores no hay clases en la tarde."); await carmen.fill("#not-vence", "Vale solo para mañana");
prueba("la vista previa se dibuja", await dibujado(carmen, ".not-hoja canvas"));
await carmen.click("[data-n=enviar-ya]"); await aviso(carmen, "se envía a la dirección", /Enviada/);
const idAviso = porTitulo("12:30").id; prueba("queda por revisar", noticia(idAviso).estado === "propuesta", noticia(idAviso).estado);
prueba("la profesora no la puede publicar", !(await carmen.$("[data-n=publicar]")));
await admin.reload(); await admin.waitForSelector("[data-a=not-modulo]"); for (const x of ["appNoticias", "webNoticias"]) { await admin.check(`[data-a=not-modulo][value=${x}]`); await admin.waitForSelector("#adMsg .insp__msg--ok"); await admin.waitForTimeout(150); }
prueba("se encienden la app y la página pública", (await encendidos()) === "111", await encendidos());
await foto(admin, "79-noticias-encender");
const paula = await intranet("utp@colegio-ejemplo.test");
prueba("la dirección ve en el inicio que hay una por revisar", /Hay una noticia por revisar/.test(await texto(paula, "#inApp, main")), "");
await ve(paula, `#v=noticias&k=${idAviso}`, "[data-n=publicar]"); await paula.click("[data-n=publicar]"); await aviso(paula, "la publica sin tener Drive", /Publicada en la app y en la página pública/);
const visita = await pagina("visita"); await visita.goto(origen + "/noticias/" + idAviso); prueba("la página pública la dibuja en el navegador de quien la mira", await dibujado(visita, "canvas"));

console.log("Con Google Drive: escribir con foto y marcar quién aparece");
const clave = (await api("/colegio/materiales/drive/clave", { sesion: adm }))[1].clave, g = crearDrive({ clave }); drives.push(g);
const [cx] = await api("/colegio/materiales/drive/conectar", { sesion: adm, url: g.url }); prueba("se conecta el Drive del colegio", cx === 200, cx);
await carmen.reload(); await escribe(carmen, "foto", { etiqueta: "Ciencias", titulo: "El huerto del colegio dio sus primeras lechugas", bajada: "Las sembraron en agosto y ya están en la mesa del casino." });
await carmen.setInputFiles("#not-foto", FOTO("huerto")); await carmen.waitForSelector(".not-foco");
const punto = () => carmen.$eval("[data-n-foco] i", (i) => [parseFloat(i.style.left), parseFloat(i.style.top)].map(Math.round));
let caja = await (await carmen.$(".not-foco")).boundingBox(); await carmen.mouse.click(caja.x + caja.width * .3, caja.y + caja.height * .6);
prueba("se marca lo más importante tocando la foto", (await punto()).join() === "30,60", await punto());
await carmen.keyboard.press("ArrowRight"); await carmen.keyboard.press("ArrowUp"); prueba("…y se corre con las flechas", (await punto()).join() === "35,55", await punto());
await carmen.mouse.move(caja.x + caja.width * .3, caja.y + caja.height * .6); await carmen.mouse.down(); await carmen.mouse.move(caja.x + caja.width * .5, caja.y + caja.height * .5); await carmen.mouse.up(); prueba("…o arrastrando", (await punto()).join() === "50,50", await punto());
await carmen.click("[data-n=enviar-ya]"); await aviso(carmen, "no se envía sin decir si aparecen estudiantes", /Falta decir si aparecen estudiantes/, "[data-n-faltan]");
await carmen.check("[data-quien][value=si]", { force: true }); await carmen.waitForSelector(".not-personas");
prueba("con un solo curso, la lista aparece sola", (await carmen.$$(".not-personas [data-per]")).length === 10);
prueba("se ve de inmediato quién no tiene autorización", (await carmen.$$(".not-per.is-sin")).length === 2);
const marcaA = async (p, nombre) => { await p.click(`.not-personas label:has-text("${nombre}")`); await p.waitForTimeout(60); };
const corto = (e) => e.nombre.split(", ")[0].split(" ")[0]; // el primer apellido
await marcaA(carmen, corto(conSi)); await marcaA(carmen, corto(conNo)); await carmen.click("[data-n=enviar-ya]");
await aviso(carmen, "con alguien sin autorización no se envía, y dice quién", /no tiene autorización de imagen/, "[data-n-faltan]");
await carmen.evaluate(() => window.scrollTo(0, document.querySelector(".not-quien").getBoundingClientRect().top + scrollY - 90)); await carmen.waitForTimeout(100); await foto(carmen, "82-noticias-quien-aparece", false);
await carmen.click(".not-marcados .not-chip--devuelta"); prueba("se quita con un toque", (await carmen.$$(".not-marcados button")).length === 1);
await carmen.check("[data-otros]", { force: true }); await carmen.fill("[data-texto]", "Participó todo el taller de ciencias.\nLas próximas en salir son las acelgas.");
await carmen.click("[data-n=diseno][data-v=titular]"); prueba("al cambiar de diseño el texto pasa de uno a otro", (await carmen.inputValue("#not-titulo")).startsWith("El huerto") && !(await carmen.$(".not-foco")));
await carmen.click("[data-n=diseno][data-v=foto]"); prueba("…y la foto y lo marcado siguen ahí al volver", !!(await carmen.$(".not-foco")) && (await carmen.$$(".not-marcados button")).length === 1);
for (const f of ["historia", "web", "carta", "post"]) { await carmen.click(`[data-n=formato][data-v=${f}]`); prueba(`la vista previa en «${f}» queda pintada hasta el borde`, await dibujado(carmen, ".not-hoja canvas")); }
await foto(carmen, "81-noticias-editor");
await carmen.click("[data-n=enviar-ya]"); await aviso(carmen, "se envía con su foto", /Enviada/);
const idHuerto = porTitulo("lechugas").id; prueba("la foto quedó en el Drive del colegio", g.vivos().filter((x) => /\.jpg/.test(x)).length === 1, g.vivos());

console.log("Desde la agenda");
await ve(carmen, "#v=agenda", "[data-a=ag-noticia]"); await carmen.click("[data-a=ag-noticia]"); await carmen.waitForSelector(".not-editor");
prueba("una salida parte como ficha práctica, ya escrita", (await carmen.getAttribute("[data-n=diseno][data-v=ficha]", "aria-pressed")) === "true" && (await carmen.inputValue("#not-titulo")) === "Salida al museo de la ciudad" && /Hora: 08:30/.test(await carmen.inputValue("#not-filas")), await carmen.inputValue("#not-filas"));
prueba("con su descripción y su curso", /Vamos en bus/.test(await carmen.inputValue("[data-texto]")) && (await carmen.isChecked(`#not-cursos input[value="${C7}"]`)));
await carmen.click("[data-n=guardar]"); await aviso(carmen, "queda como borrador", /Borrador guardado/); const idMuseo = await abierta(carmen);
prueba("el borrador lo ve solo quien lo escribió", noticia(idMuseo).estado === "borrador" && (await api("/curso/noticias/una", { sesion: ses.jorge, id: idMuseo }))[0] === 404);

console.log("Lo que quedó sin guardar no se pierde");
await escribe(carmen, "cita", { frase: "Leer en voz alta me sacó la vergüenza.", autor: "Estudiante inventada" });
carmen.acepta = false; carmen.preguntas.length = 0; await carmen.click("#inMenu a[href='#v=noticias']"); await carmen.waitForTimeout(150);
prueba("al salir pregunta, y se puede quedar", /Tienes una noticia sin guardar/.test(carmen.preguntas[0] || "") && (await carmen.inputValue("#not-frase")).startsWith("Leer"), carmen.preguntas);
carmen.acepta = true; await carmen.waitForTimeout(1200); await carmen.reload(); await carmen.waitForSelector("[data-a=borr-recuperar]");
prueba("al cerrar la página también avisa", carmen.preguntas.includes("beforeunload"), carmen.preguntas);
await carmen.click("[data-a=borr-recuperar]"); await carmen.waitForSelector("#not-frase"); prueba("al volver se recupera lo escrito", (await carmen.inputValue("#not-frase")) === "Leer en voz alta me sacó la vergüenza." && (await carmen.inputValue("#not-autor")) === "Estudiante inventada");
await carmen.setInputFiles("#not-foto", FOTO("biblioteca")); await carmen.waitForSelector(".not-foco"); await carmen.check("[data-quien][value=no]", { force: true });
await carmen.click("[data-n=guardar]"); await aviso(carmen, "se guarda", /Borrador guardado/); const idCita = await abierta(carmen);
await ve(carmen, "#v=noticias&m=mias", ".not-lista"); prueba("ya no queda nada por recuperar", !(await carmen.$("[data-a=borr-recuperar]")) && (await carmen.$$(".not-lista li")).length === 4, (await carmen.$$(".not-lista li")).length);

console.log("La dirección revisa: devuelve, corrige y publica");
await ve(paula, "#v=noticias&m=revisar", ".not-lista"); await paula.reload(); await paula.waitForSelector(".not-lista li");
prueba("ve solo lo que le enviaron", (await paula.$$(".not-lista li")).length === 1);
await ve(paula, `#v=noticias&k=${idHuerto}`, "[data-n=publicar]");
prueba("no se publica mientras falten estudiantes de otros cursos por marcar", (await paula.isDisabled("[data-n=publicar]")) && /otros cursos/.test(await texto(paula, ".not-publicar")), await texto(paula, ".not-publicar"));
await paula.click("[data-n=devolver]"); await aviso(paula, "para devolver hay que decir qué cambiar", /Escribe qué hay que cambiar/);
await paula.fill("[data-comentario]", "Agrega quiénes sembraron el huerto."); await paula.click("[data-n=devolver]"); await aviso(paula, "la devuelve con su comentario", /Devuelta a Carmen/);
await carmen.goto(origen + "/intranet/"); await carmen.reload(); await carmen.waitForSelector(".in-not-aviso"); prueba("la profesora lo ve en el inicio", /Te devolvieron una noticia con un comentario/.test(await texto(carmen, ".in-not-aviso")));
await carmen.click(".in-not-aviso a"); await carmen.waitForSelector(".not-carta__pide"); prueba("…y en la lista, con el comentario", /Agrega quiénes sembraron/.test(await texto(carmen, ".not-carta__pide")));
await ve(carmen, `#v=noticias&k=${idHuerto}&m=editar`, ".not-nota"); await carmen.waitForSelector(".not-foco"); prueba("el editor vuelve a abrir con la foto y lo marcado", (await carmen.$$(".not-marcados button")).length === 1 && (await carmen.isChecked("[data-otros]")));
await carmen.fill("#not-bajada", "Las sembró 7° básico en agosto y ya están en la mesa del casino."); await carmen.click("[data-n=enviar-ya]"); await aviso(carmen, "la corrige y la envía de nuevo", /Enviada/);
await ve(paula, `#v=noticias&k=${idHuerto}&m=editar`, "[data-otros]"); await paula.selectOption("#not-quien-curso", C8); await paula.waitForSelector(".not-personas"); await marcaA(paula, corto(e8[1])); await paula.uncheck("[data-otros]", { force: true });
await paula.click("[data-n=seguir]"); await paula.waitForSelector("[data-n=publicar]:not([disabled])"); prueba("la dirección marca a los que faltaban", JSON.parse(noticia(idHuerto).personas).join() === [conSi.rut, e8[1].rut].join(), noticia(idHuerto).personas);
await foto(paula, "84-noticias-publicar");
await paula.click("[data-n=publicar]"); await aviso(paula, "la publica", /Publicada en la app y en la página pública/);
prueba("quedan quién la escribió y quién la publicó", noticia(idHuerto).autor === "carmen@colegio-ejemplo.test" && /La escribió\s*Carmen/.test(await texto(paula, ".not-datos")) && /por Paula/.test(await texto(paula, ".not-datos")), await texto(paula, ".not-datos"));

console.log("Dos personas en la misma noticia");
const jorge = await intranet("jorge@colegio-ejemplo.test");
await escribe(jorge, "dato", { etiqueta: "Asistencia de noviembre", numero: "94 %", titulo: "El mes con más asistencia del año", bajada: "Tres puntos más que en octubre." }); await jorge.click("[data-n=enviar-ya]"); await dice(jorge, /Enviada/); const idDato = porTitulo("94 %").id;
await ve(jorge, `#v=noticias&k=${idDato}&m=editar`, "#not-bajada"); await jorge.fill("#not-bajada", "Tres puntos más que en octubre. ¡Gracias a las familias!");
await ve(paula, `#v=noticias&k=${idDato}&m=editar`, "#not-bajada"); await paula.fill("#not-etiqueta", "Asistencia"); await paula.click("[data-n=seguir]"); await dice(paula, /Guardada/);
await jorge.click("[data-n=enviar-ya]"); await aviso(jorge, "a quien guarda después se le avisa, sin borrarle lo escrito", /Alguien cambió esta noticia mientras la escribías/);
prueba("…lo suyo sigue en pantalla", /Gracias a las familias/.test(await jorge.inputValue("#not-bajada"))); await jorge.click("[data-n=enviar-ya]"); await aviso(jorge, "…y si insiste, queda lo suyo", /Guardada/);
prueba("quedó lo último", JSON.parse(noticia(idDato).datos).bajada.includes("Gracias"));
await ve(paula, "#v=noticias&m=mias", ".mat-pestanas"); await ve(paula, `#v=noticias&k=${idDato}`, "[data-n=publicar]"); await paula.uncheck('[data-pub="web"]', { force: true }); await paula.click("[data-n=publicar]"); await aviso(paula, "se puede publicar solo en la app", /Publicada en la app\./);
await escribe(jorge, "felicita", { nombre: "Estudiante inventado", curso: C8, titulo: "Primer lugar en la olimpiada regional de matemática" }); await jorge.setInputFiles("#not-foto", FOTO("estudiante")); await jorge.waitForSelector(".not-foco"); await jorge.check("[data-quien][value=si]", { force: true });
await jorge.selectOption("#not-quien-curso", C8); await jorge.waitForSelector(".not-personas"); await marcaA(jorge, corto(e8[0])); await jorge.check("[data-para][value=cursos]", { force: true }); await jorge.check(`#not-cursos input[value="${C8}"]`, { force: true }); await jorge.click("[data-n=enviar-ya]"); await aviso(jorge, "una felicitación solo para un curso", /Enviada/); const idFel = porTitulo("olimpiada").id;
await escribe(jorge, "galeria", { titulo: "Una semana llena de vida" }); await jorge.setInputFiles("#not-foto", ["feria", "cancha", "patio"].map(FOTO)); await jorge.waitForFunction(() => document.querySelectorAll(".not-galeria li").length === 3); await jorge.click('[data-n=foto-primero][data-i="2"]'); await jorge.check("[data-quien][value=no]", { force: true });
const cortado = "Los cursos de primer ciclo sembraron el huerto, ordenaron la biblioteca, jugaron la final de vóleibol y pintaron el patio con sus familias. "; prueba("mientras cabe todo, no hay aviso de texto cortado", (await jorge.waitForTimeout(900), await texto(jorge, ".not-corte")) === "");
await jorge.fill("#not-bajada", (cortado + cortado).slice(0, 220)); await jorge.fill("#not-titulo", cortado.slice(0, 109)); await aviso(jorge, "si el texto no cabe entero en un tamaño, se avisa en cuál antes de enviarla", /«Publicación».*no cabe todo el texto: sale cortado\. Acórtalo un poco/, ".not-corte"); await (await jorge.$(".not-vista")).screenshot({ path: CAPTURAS + "94-noticias-texto-largo.png" });
await jorge.fill("#not-bajada", ""); await jorge.fill("#not-titulo", "Una semana llena de vida"); prueba("…y al acortarlo el aviso se va", await jorge.waitForFunction(() => document.querySelector(".not-corte").textContent === "", null, { timeout: 4000 }).then(() => true, () => false));
await foto(jorge, "91-noticias-galeria"); await jorge.click("[data-n=enviar-ya]"); await aviso(jorge, "una galería de tres fotos", /Enviada/); const idGal = porTitulo("llena de vida").id;
await ve(paula, "#v=noticias&m=revisar", ".not-lista"); await paula.reload(); await paula.waitForFunction(() => document.querySelectorAll(".not-lista li").length === 2); await paula.waitForTimeout(500); await foto(paula, "83-noticias-por-revisar");
await ve(paula, `#v=noticias&k=${idFel}`, "[data-n=publicar]"); prueba("lo que es de un curso no va de partida en la página pública", !(await paula.isChecked('[data-pub="web"]')) && (await paula.isChecked('[data-pub="app"]')));
await paula.click("[data-n=publicar]"); await aviso(paula, "se publica la felicitación", /Publicada en la app\./);
await ve(paula, `#v=noticias&k=${idGal}`, "[data-n=publicar]"); await paula.click("[data-n=publicar]"); await aviso(paula, "se publica la galería", /Publicada en la app y en la página pública/);

console.log("Descargar para Instagram, el mural y el correo");
await ve(paula, `#v=noticias&k=${idHuerto}`, "[data-n=bajar]");
for (const [f, m, n] of [["post", "1080×1350", "publicacion.jpg"], ["historia", "1080×1920", "historia.jpg"], ["web", "1200×630", "web.jpg"]]) { const d = await bytesDe(paula, () => paula.click(`[data-n=bajar][data-v=${f}]`)); prueba(`${f}: ${m}`, medidas(d.b) === m && d.nombre === `el-huerto-del-colegio-dio-sus-primeras-${n}`, [d.nombre, medidas(d.b)]); await paula.waitForSelector("[data-n=bajar]:not([disabled])"); }
let d = await bytesDe(paula, () => paula.click("[data-n=bajar][data-v=carta]")); prueba("afiche: un PDF tamaño carta", d.b.subarray(0, 5).toString() === "%PDF-" && /MediaBox\[0 0 612 792\]/.test(d.b.toString("latin1")) && /\/Width 1700\/Height 2200/.test(d.b.toString("latin1")) && /\.pdf$/.test(d.nombre), d.nombre);
await paula.waitForSelector("[data-n=bajar]:not([disabled])"); d = await bytesDe(paula, () => paula.click("[data-n=bajar][data-v=todas]")); prueba("los cuatro juntos en un .zip", d.b.readUInt32LE(0) === 0x04034b50 && d.b.readUInt16LE(d.b.length - 12) === 4 && /\.zip$/.test(d.nombre), d.nombre);
await paula.waitForSelector("[data-n=copiar]:not([disabled])"); await paula.click("[data-n=copiar]"); await aviso(paula, "copia el enlace de la página pública", /Enlace copiado/); prueba("…y es el que corresponde", (await paula.evaluate(() => navigator.clipboard.readText())) === `${origen}/noticias/${idHuerto}`);

console.log("En la app de las familias");
await hijo.reload(); await hijo.waitForSelector(".ap-tab[data-v=noticias]"); await hijo.waitForSelector(".ap-not-mini");
prueba("el inicio muestra las dos últimas, marcadas como nuevas", (await hijo.$$(".ap-not-mini")).length === 2 && (await hijo.$$(".ap-not-mini .ap-nuevo")).length === 2); await hijo.waitForTimeout(400); await foto(hijo, "85-app-noticias-inicio");
await hijo.click(".ap-tab[data-v=noticias]"); await hijo.waitForSelector(".ap-not");
prueba("están las de todo el colegio y no la de otro curso", (await hijo.$$(".ap-not")).length === 4 && !/olimpiada/.test(await texto(hijo)), (await hijo.$$(".ap-not")).length);
await hijo.$eval(`.ap-not[data-noticia="${idAviso}"]`, (x) => x.scrollIntoView()); prueba("las que no tienen foto se dibujan en el celular", await dibujado(hijo, `.ap-not[data-noticia="${idAviso}"] canvas`)); await foto(hijo, "86-app-noticias");
prueba("caben sin barra horizontal", (await ancho(hijo)) <= 390, await ancho(hijo));
await hijo.$eval(`.ap-not[data-noticia="${idHuerto}"]`, (x) => x.scrollIntoView()); for (let i = 0; i < 20 && !noticia(idHuerto).vistas; i++) await hijo.waitForTimeout(100); prueba("se cuenta en cuántos celulares se abrió", noticia(idHuerto).vistas === 1, noticia(idHuerto).vistas);
const otro = await app(e8[0], "apo"); await otro.click(".ap-tab[data-v=noticias]"); await otro.waitForSelector(".ap-not"); prueba("la familia de ese curso sí ve la suya", /olimpiada/.test(await texto(otro)));

console.log("La página pública");
await visita.goto(origen + "/noticias/"); await visita.waitForSelector(".pn-lista a"); prueba("se ve sin entrar a nada, y solo lo que va ahí", (await visita.$$(".pn-lista li")).length === 3 && !/olimpiada|94 %/.test(await texto(visita)), (await visita.$$(".pn-lista li")).length);
await visita.waitForTimeout(500); await foto(visita, "87-pagina-publica-noticias"); await visita.click(`.pn-lista a[href="/noticias/${idHuerto}"]`); await visita.waitForSelector(".pn-una");
const og = await visita.getAttribute("meta[property='og:image']", "content"); r = await fetch(og); prueba("al compartir el enlace aparece con su imagen", r.status === 200 && r.headers.get("content-type") === "image/jpeg" && medidas(Buffer.from(await r.arrayBuffer())) === "1200×630", og);
await foto(visita, "88-pagina-publica-noticia"); const apellido = (e) => e.nombre.split(", ")[0]; const todo = await visita.content(); prueba("no dice quién aparece en la foto ni quién la escribió", ![conSi, e8[1]].some((e) => todo.includes(apellido(e))) && !/Carmen|Paula|colegio-ejemplo\.test/.test(todo));
const chica = await pagina("visita-celular", celular); await chica.goto(origen + "/noticias/"); await chica.waitForSelector(".pn-lista a"); await chica.waitForTimeout(400); prueba("cabe en un celular", (await ancho(chica)) <= 390, await ancho(chica)); await foto(chica, "90-celular-pagina-publica");

console.log("Retirar y borrar");
const imagen = (/\/noticias\/imagen\/[\w-]+\.jpg/.exec(og) || [])[0]; await ve(paula, `#v=noticias&k=${idGal}`, "[data-n=retirar]"); await paula.click("[data-n=retirar]"); prueba("pregunta antes de retirar", await paula.isVisible("[data-n=retirar-si]")); await paula.click("[data-n=no]"); prueba("…y se puede decir que no", noticia(idGal).estado === "publicada");
await paula.click("[data-n=retirar]"); await paula.click("[data-n=retirar-si]"); await aviso(paula, "se retira", /Retirada: ya no se ve en ninguna parte/); r = await publica("/noticias/" + idGal); prueba("la página pública dice que ya no está", r.status === 404 && /ya no está/.test(await r.text()), r.status);
await hijo.reload(); await hijo.click(".ap-tab[data-v=noticias]"); await hijo.waitForSelector(".ap-not"); prueba("y sale de la app", !/llena de vida/.test(await texto(hijo)));
await ve(carmen, `#v=noticias&k=${idCita}`, "[data-n=borrar]"); const deCita = uno("SELECT drive FROM noticias_fotos WHERE noticia = ?", idCita).drive; await carmen.click("[data-n=borrar]"); await carmen.click("[data-n=borrar-si]"); await aviso(carmen, "quien la escribió borra su borrador", /Noticia borrada/);
const ctx = { l: [], waitUntil(x) { this.l.push(x); } }; await w.scheduled({ scheduledTime: Date.UTC(2026, 11, 22, 15, 0) }, env, ctx); await Promise.all(ctx.l); // Google bota de a pocos, cada minuto
prueba("…y su foto sale del Drive", !noticia(idCita) && g.archivos.get(deCita).trashed === true, g.archivos.get(deCita));
prueba("lo publicado ya no lo cambia quien lo escribió", (await ve(carmen, `#v=noticias&k=${idHuerto}`, ".not-datos"), !(await carmen.$("[data-n=borrar]")) && /pídelo a la dirección/.test(await texto(carmen, ".not-forma"))));

console.log("Una familia retira la autorización de imagen");
await admin.reload(); await admin.waitForSelector(`[data-a=img-curso][data-c="${C7}"]`); await admin.click(`[data-a=img-curso][data-c="${C7}"]`); await admin.waitForSelector("[name=img-0]", { state: "attached" });
await admin.check('[name=img-0][value="no"]', { force: true }); await admin.click("#adImgGuardar"); await aviso(admin, "la administración ve qué noticia se retiró", /lechugas/, "#adMsg"); await admin.evaluate(() => window.scrollTo(0, 0)); await foto(admin, "92-noticias-autorizacion-retirada", false);
prueba("la noticia sale sola de todas partes, con su imagen", noticia(idHuerto).estado === "retirada" && (await publica("/noticias/" + idHuerto)).status === 404 && (await publica(imagen)).status === 404, noticia(idHuerto).estado);
await ve(paula, "#v=noticias&m=mias", ".mat-pestanas"); await ve(paula, `#v=noticias&k=${idHuerto}`, ".not-publicar"); prueba("no se puede volver a publicar así, y dice por qué", (await paula.isDisabled("[data-n=publicar]")) && /autorización de imagen/.test(await texto(paula, ".not-publicar")), await texto(paula, ".not-publicar"));

console.log("En el celular de una profesora, con la letra más grande");
const cel = await intranet("carmen@colegio-ejemplo.test", celular); await cel.evaluate(() => { document.documentElement.dataset.letra = "3"; });
await ve(cel, "#v=noticias&m=mias", ".not-lista"); prueba("la lista cabe sin barra horizontal", (await ancho(cel)) <= 390, await ancho(cel));
await ve(cel, `#v=noticias&k=${idMuseo}`, ".not-datos"); prueba("una noticia también", (await ancho(cel)) <= 390, await ancho(cel));
await escribe(cel, "foto", { titulo: "La feria de ciencias llenó el gimnasio" }); await cel.setInputFiles("#not-foto", FOTO("feria")); await cel.waitForSelector(".not-foco"); await cel.check("[data-quien][value=si]", { force: true }); await cel.waitForSelector(".not-personas"); prueba("el editor con todo abierto, igual", (await ancho(cel)) <= 390, await ancho(cel));
await cel.evaluate(() => { document.documentElement.dataset.letra = "1"; }); await cel.waitForTimeout(300); await foto(cel, "89-celular-noticias-editor");

console.log("Con un color claro y al apagarlas");
await api("/colegio/guardar", { sesion: adm, colegio: { color: "#ffd400" } }); await jorge.goto(origen + "/intranet/"); await jorge.reload(); await jorge.waitForSelector("#inMenu .in-menu__grupo", { state: "attached" });
await ve(jorge, "#v=noticias&k=nueva", ".not-editor"); const pares = await jorge.evaluate(() => { const N = window.NOTICIAS, P = N.paleta("#ffd400"); return Object.fromEntries(Object.entries(P).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, v])); }); await jorge.fill("#not-titulo", "Con un color claro igual se lee"); await jorge.waitForTimeout(900); await foto(jorge, "93-noticias-color-claro"); prueba("el diseño toma el color nuevo del colegio", Object.keys(pares).length > 0 && (await dibujado(jorge, ".not-hoja canvas")), pares);
jorge.acepta = true; await api("/colegio/guardar", { sesion: adm, colegio: { color: COLOR } });
const guardadas = uno("SELECT COUNT(*) AS n FROM noticias").n; await admin.goto(origen + "/admin/#inicio"); await admin.goto(origen + "/admin/#noticias"); await admin.waitForSelector("[data-a=not-modulo]"); await admin.uncheck("[data-a=not-modulo][value=noticias]"); await admin.waitForSelector("#adMsg .insp__msg--ok");
prueba("al apagarlas se cierra la página pública de inmediato", (await publica("/noticias/")).status === 404 && (await publica("/noticias/" + idAviso)).status === 404);
await hijo.reload(); await hijo.waitForSelector(".ap-tab"); prueba("…salen de la app", !(await hijo.$(".ap-tab[data-v=noticias]"))); prueba("…y de la intranet, sin borrar nada", (await api("/curso/noticias", { sesion: ses.carmen }))[0] === 403 && uno("SELECT COUNT(*) AS n FROM noticias").n === guardadas);

await navegador.close(); await cerrar();
legible.probar(prueba);
prueba("sin errores de JavaScript en las páginas", errores.length === 0, errores.slice(0, 6));
resumen();
