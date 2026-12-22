// Prueba en el navegador del «Banco de materiales», de punta a punta y con datos inventados: encenderlo y conectar el Google
// Drive desde la administración, subir un archivo y un enlace, buscar, descargar, editar, verlo en la app, esconder y borrar,
// y que un estudiante no pueda abrir lo de otro curso ni lo que es solo para profesores. El colegio corre en un servidor de
// verdad (http://localhost) y el Drive es de mentira. Guarda capturas en capturas/.   node pruebas/ui-materiales.test.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { api, entrar, servir, sq, drives, rutDe, NOMBRES, APELLIDOS, prueba, resumen } from "./arnes.mjs";
import { crearDrive, pdfDePrueba, zipDePrueba } from "./drive-falso.mjs";

const CAPTURAS = new URL("../capturas/", import.meta.url).pathname, TEMPORAL = fs.mkdtempSync(path.join(os.tmpdir(), "materiales-"));
fs.mkdirSync(CAPTURAS, { recursive: true });
const C7 = "7° básico A", C8 = "8° básico A", LEN = "Lenguaje y Comunicación", MAT = "Matemática", DIR = "direccion@colegio-ejemplo.test";
const uno = (sql, ...a) => sq.prepare(sql).get(...a);

// ---------- Un colegio inventado ----------
const adm = await entrar(DIR, "Direccion.2026");
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo del Valle", corto: "Colegio Ejemplo", color: "#2d6a4f", logo: "data:image/png;base64," + fs.readFileSync(new URL("./logo-ejemplo.png", import.meta.url)).toString("base64"),
  cursos: ["5° básico A", "6° básico A", C7, C8, "1° medio A", "2° medio A"].map((nombre) => ({ nombre, asignaturas: [] })) } });
await api("/colegio/estudiantes/importar", { sesion: adm, guardar: true, filas: NOMBRES.slice(0, 16).map((n, i) => { const [a1, a2] = APELLIDOS[i % 10].split(" "); return { rut: rutDe(25000000 + i), nombre: `${a1} ${a2}, ${n}`, curso: i < 10 ? C7 : C8 }; }) });
await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: [
  { correo: "carmen@colegio-ejemplo.test", nombre: "Carmen Lenguaje Prueba", cursos: [C7, C8], asignaturas: { [C7]: [LEN], [C8]: [LEN] } },
  { correo: "jorge@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: [C7, C8], asignaturas: { [C7]: [MAT], [C8]: [MAT] } },
  { correo: "sofia@colegio-ejemplo.test", nombre: "Sofía Historia Prueba", cursos: [C7], asignaturas: {} },
  { correo: "utp@colegio-ejemplo.test", nombre: "Paula UTP Prueba", cursos: [], directivo: true },
] });
const sesiones = {};
for (const x of ["carmen", "jorge", "sofia", "utp"]) sesiones[x] = await entrar(x + "@colegio-ejemplo.test");
const { estudiantes } = (await api("/colegio/app/codigos", { sesion: adm, curso: C7 }))[1];

// ---------- Navegador ----------
const { origen, cerrar } = await servir();
// Sin un idioma con tildes, este Chromium guarda «download» en vez del nombre del archivo: es cosa del equipo de pruebas
const navegador = await chromium.launch({ env: { ...process.env, LANG: "C.UTF-8" } });
const errores = [], celular = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
async function pagina(nombre, opciones = {}) {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "es-CL", timezoneId: "America/Santiago", permissions: ["clipboard-read", "clipboard-write", "notifications"], ...opciones });
  await ctx.route((u) => u.origin !== origen, (r) => (/youtube/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: "text/html", body: "<title>Video de prueba</title>" }) : r.abort()));
  // El navegador de las pruebas trae los avisos bloqueados: en las capturas, que se vea lo mismo que en un celular recién estrenado
  await ctx.addInitScript(() => { if (window.Notification) Object.defineProperty(Notification, "permission", { get: () => "default" }); });
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errores.push(`${nombre}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/net::|fonts\.g|status of (4|5)\d\d/.test(m.text())) errores.push(`${nombre}: ${m.text()}`); });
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
  if (completa) { await p.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 0); }); await p.setViewportSize({ width: v.width, height: Math.max(v.height, Math.min(2600, await p.evaluate(() => document.documentElement.scrollHeight))) }); await p.waitForTimeout(150); }
  await p.screenshot({ path: CAPTURAS + n + ".png" });
  if (completa) await p.setViewportSize(v);
}
const texto = (p, s = "body") => p.textContent(s);
const cartas = (p) => p.$$eval(".mat-lista .mat-carta h2", (l) => l.map((x) => x.textContent));
const cuentaCartas = (p, n) => p.waitForFunction((x) => document.querySelectorAll(".mat-lista .mat-carta").length === x, n);
const ancho = (p) => p.evaluate(() => document.documentElement.scrollWidth);
async function descarga(p, accion) { const [d] = await Promise.all([p.waitForEvent("download"), accion()]); return { nombre: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) }; }
const archivo = (nombre, bytes) => { const f = path.join(TEMPORAL, nombre); fs.writeFileSync(f, bytes); return f; };

console.log("Apagado al inicio: nadie lo ve");
let carmen = await intranet("carmen@colegio-ejemplo.test"), hijo = await app(estudiantes[0], "est");
prueba("la intranet no muestra el banco en el menú", !(await carmen.$("#inMenu a[href='#v=materiales']")));
prueba("la app no muestra «Materiales»", !(await hijo.$(".ap-tab[data-v=materiales]")));

console.log("La administración lo enciende para los profesores y conecta el Google Drive");
const admin = await intranet(DIR, {}, "Direccion.2026");
await admin.goto(origen + "/admin/#materiales");
await admin.waitForSelector("[data-a=mat-modulo]");
prueba("los dos interruptores vienen apagados", (await admin.$$eval("[data-a=mat-modulo]", (l) => l.map((x) => x.checked).join())) === "false,false");
await admin.check("[data-a=mat-modulo][value=materiales]");
await admin.waitForSelector("#adMsg .insp__msg--ok");
prueba("se encienden por separado", (await admin.$$eval("[data-a=mat-modulo]", (l) => l.map((x) => x.checked).join())) === "true,false" && !uno("SELECT 1 FROM estado WHERE k = 'drive_url'"));
await admin.waitForSelector("[data-a=mat-copiar][data-v=codigo]:not([disabled])");
await foto(admin, "68-materiales-encender-y-conectar");
await admin.click("[data-a=mat-copiar][data-v=codigo]"); await admin.waitForSelector("text=Copiado");
const codigo = await admin.evaluate(() => navigator.clipboard.readText()), clave = (/^const CLAVE = "(.+)";$/m.exec(codigo) || [])[1];
prueba("el código se copia con la clave de este colegio puesta", !!clave && clave.length >= 30 && clave !== "cambia-esta-clave" && codigo.includes("function doPost"), clave && clave.length);
// El colegio publica ese código en su cuenta: aquí, un Drive de mentira que solo responde a esa clave
const g = crearDrive({ clave, cuenta: "materiales@colegio-ejemplo.test" }); drives.push(g);
await admin.fill("#adMatUrl", g.url.replace("/exec", "/dev")); await admin.click("#adMatForm button[type=submit]");
await admin.waitForSelector("#adMatDrive [role=alert]");
prueba("una dirección equivocada dice qué hacer", /\/exec/.test(await texto(admin, "#adMatDrive [role=alert]")));
await admin.fill("#adMatUrl", g.url); await admin.click("#adMatForm button[type=submit]");
await admin.waitForSelector("#adMatDrive .ad-chip--si");
prueba("queda conectado y dice en qué cuenta", (await texto(admin, "#adMatDrive")).includes("materiales@colegio-ejemplo.test"));

console.log("Una profesora sube un archivo");
await carmen.reload(); await carmen.waitForSelector("#inMenu a[href='#v=materiales']", { state: "attached" });
prueba("el banco aparece en «Clases y planificación»", (await carmen.$eval("#inMenu a[href='#v=materiales']", (a) => a.closest(".in-menu__grupo").textContent)).includes("Clases y planificación"));
prueba("«Revisar materiales» no aparece a los profesores", !(await carmen.$("#inMenu a[href='#v=materiales-panel']")));
await carmen.click("#inMenu a[href='#v=materiales']");
await carmen.waitForSelector("[data-a=mat-nuevo]");
prueba("el banco parte vacío e invita a subir el primero", /El banco está vacío/.test(await texto(carmen, "#inMatLista")));
await carmen.click("[data-a=mat-nuevo]"); await carmen.waitForSelector("#inMatForm");
await carmen.setInputFiles("#inMatArchivo", archivo("virus.exe", Buffer.from("MZ")));
await carmen.waitForSelector("#inMatAviso .insp__msg--error");
prueba("un archivo que no corresponde se rechaza al elegirlo", /PDF, Word, PowerPoint/.test(await texto(carmen, "#inMatAviso")));
await carmen.setInputFiles("#inMatArchivo", archivo("falso.pdf", Buffer.from("esto no es un pdf")));
await carmen.waitForFunction(() => /no es de verdad un \.pdf/.test(document.querySelector("#inMatAviso").textContent));
prueba("y uno con el nombre cambiado, también", true);
const pdf = pdfDePrueba("Guía de comprensión lectora: el cuento", ["Lee el cuento y responde.", "1. ¿Quién narra la historia?"], 199000);
await carmen.setInputFiles("#inMatArchivo", archivo("Guia_comprension-lectora.pdf", pdf)); await carmen.waitForSelector(".mat-soltar.con-archivo");
prueba("el título se propone con el nombre del archivo", (await carmen.inputValue("#inMatForm [name=titulo]")) === "Guia comprension lectora");
await carmen.fill("#inMatForm [name=titulo]", "Guía de comprensión lectora: el cuento");
await carmen.check(`#inMatForm [name=cursos][value="${C7}"]`, { force: true });
prueba("si hace una sola asignatura en ese curso, queda elegida", (await carmen.inputValue("#inMatAsig")) === LEN);
await carmen.click("#inMatForm button[type=submit]"); await carmen.waitForSelector("#inMatAviso .insp__msg--error");
prueba("si falta un dato, lo dice y no se pierde nada", /tipo de material/.test(await texto(carmen, "#inMatAviso")) && (await texto(carmen, ".mat-soltar")).includes("Guia_comprension-lectora.pdf"));
await carmen.check("#inMatForm [name=tipo][value=guia]", { force: true });
prueba("al corregirlo, el aviso se va", (await texto(carmen, "#inMatAviso")) === "");
await carmen.fill("#inMatForm [name=descripcion]", "Preguntas de inferencia y vocabulario. Unidad 1.");
await foto(carmen, "69-materiales-subir");
await carmen.click("#inMatForm button[type=submit]"); await carmen.waitForSelector(".insp__msg--ok");
prueba("el material queda en el banco", (await cartas(carmen)).join() === "Guía de comprensión lectora: el cuento");
prueba("el archivo está en el Drive, en «Banco de materiales» y en la carpeta de su asignatura", g.vivos().includes(`Banco de materiales/${LEN}/Guía de comprensión lectora el cuento - Carmen Lenguaje Prueba.pdf`), g.vivos());
const fila = uno("SELECT * FROM materiales");
prueba("en la base de datos quedan solo los datos, no el archivo", fila.bytes === pdf.length && JSON.stringify(fila).length < 1500, JSON.stringify(fila).length);

console.log("Otro profesor sube un enlace, una pauta y material de otro curso");
const jorge = await intranet("jorge@colegio-ejemplo.test");
async function subirUno({ enlace, nombre, bytes, titulo, tipo, cursos, descripcion, soloProfes }) {
  await jorge.click("[data-a=mat-nuevo]"); await jorge.waitForSelector("#inMatForm");
  if (enlace) { await jorge.check("#inMatForm [name=modo][value=enlace]", { force: true }); await jorge.fill("#inMatForm [name=enlace]", enlace); }
  else { await jorge.setInputFiles("#inMatArchivo", archivo(nombre, bytes)); await jorge.waitForSelector(".mat-soltar.con-archivo"); }
  await jorge.fill("#inMatForm [name=titulo]", titulo); await jorge.check(`#inMatForm [name=tipo][value=${tipo}]`, { force: true });
  for (const c of cursos) await jorge.check(`#inMatForm [name=cursos][value="${c}"]`, { force: true });
  if (descripcion) await jorge.fill("#inMatForm [name=descripcion]", descripcion);
  if (soloProfes) await jorge.check("#inMatForm [name=soloProfes]", { force: true });
  await jorge.click("#inMatForm button[type=submit]"); await jorge.waitForSelector(".insp__msg--ok");
}
await jorge.goto(origen + "/intranet/#v=materiales"); await cuentaCartas(jorge, 1);
await subirUno({ nombre: "fracciones.pdf", bytes: pdfDePrueba("Fracciones", ["1. Calcula 1/2 + 1/4."], 88000), titulo: "Fracciones: ejercicios con respuestas", tipo: "ejercicios", cursos: [C7], descripcion: "20 ejercicios, con las respuestas al final." });
await subirUno({ enlace: "https://www.youtube.com/watch?v=abc123", titulo: "¿Para qué sirven los porcentajes?", tipo: "video", cursos: [C7, C8], descripcion: "Míralo antes de la clase del lunes." });
await subirUno({ nombre: "pauta.pdf", bytes: pdfDePrueba("Pauta", ["1. 3/4"]), titulo: "Pauta de la prueba de fracciones", tipo: "otro", cursos: [C7], soloProfes: true });
await subirUno({ nombre: "potencias.pptx", bytes: zipDePrueba(), titulo: "Potencias y raíces", tipo: "presentacion", cursos: [C8] });
prueba("el banco tiene los cinco, cada uno con su autor", (await cartas(jorge)).length === 5 && (await texto(jorge, "#inMatLista")).includes("Carmen Lenguaje Prueba"));
const id = (titulo) => uno("SELECT id FROM materiales WHERE titulo = ?", titulo).id;
const idGuia = fila.id, idFrac = id("Fracciones: ejercicios con respuestas"), idVideo = id("¿Para qué sirven los porcentajes?"), idPauta = id("Pauta de la prueba de fracciones"), id8 = id("Potencias y raíces");

console.log("Todos buscan, filtran y descargan; cada uno edita y borra lo suyo");
await carmen.goto(origen + "/intranet/#v=perfil"); await carmen.goto(origen + "/intranet/#v=materiales"); await cuentaCartas(carmen, 5);
await foto(carmen, "70-materiales-banco");
await carmen.fill("[data-mf=buscar]", "fraccion"); await cuentaCartas(carmen, 2);
prueba("buscar encuentra sin fijarse en tildes", (await cartas(carmen)).every((t) => /fracciones/i.test(t)));
await carmen.selectOption("[data-mf=tipo]", "ejercicios"); await cuentaCartas(carmen, 1);
prueba("los filtros se suman", (await cartas(carmen))[0] === "Fracciones: ejercicios con respuestas");
await carmen.click("[data-a=mat-limpiar]"); await cuentaCartas(carmen, 5);
await carmen.selectOption("[data-mf=curso]", C8); await cuentaCartas(carmen, 2);
prueba("se puede filtrar por curso", (await cartas(carmen)).join().includes("Potencias"));
await carmen.click("[data-a=mat-limpiar]"); await cuentaCartas(carmen, 5);
let d = await descarga(carmen, () => carmen.click(`[data-a=mat-bajar][data-id="${idGuia}"]`));
prueba("descarga desde la intranet: el mismo archivo, con su título", d.nombre === "Guía de comprensión lectora el cuento.pdf" && d.bytes.equals(pdf), [d.nombre, d.bytes.length]);
d = await descarga(carmen, () => carmen.click(`[data-a=mat-bajar][data-id="${idPauta}"]`));
prueba("un profesor también descarga lo de sus colegas y lo «Solo para profesores»", d.nombre === "Pauta de la prueba de fracciones.pdf", d.nombre);
prueba("solo puede editar y borrar lo suyo", (await carmen.$$eval("[data-a=mat-editar]", (l) => l.map((x) => x.dataset.id))).join() === idGuia && (await carmen.$$("[data-a=mat-borrar]")).length === 1);
const sCarmen = sesiones.carmen;
prueba("…y el servidor no la deja cambiar ni borrar lo de otro aunque lo intente", (await api("/curso/materiales/borrar", { sesion: sCarmen, id: idFrac }))[0] === 403 && (await api("/curso/materiales/guardar", { sesion: sCarmen, id: idFrac, titulo: "Cambiado", tipo: "guia", asignatura: MAT, cursos: [C7] }))[0] === 403);
await carmen.click(`[data-a=mat-editar][data-id="${idGuia}"]`); await carmen.waitForSelector("#inMatForm");
await carmen.fill("#inMatForm [name=titulo]", "Guía de lectura: el cuento"); await carmen.click("#inMatForm button[type=submit]"); await carmen.waitForSelector(".insp__msg--ok");
prueba("editar cambia el título en el banco y el nombre en el Drive", (await cartas(carmen)).includes("Guía de lectura: el cuento") && g.vivos().includes(`Banco de materiales/${LEN}/Guía de lectura el cuento - Carmen Lenguaje Prueba.pdf`), g.vivos());

console.log("La app: con su propio interruptor");
await hijo.reload(); await hijo.waitForSelector("#apTabs:not([hidden])");
prueba("con el banco encendido solo en la intranet, la app sigue sin mostrarlo", !(await hijo.$(".ap-tab[data-v=materiales]")));
await admin.check("[data-a=mat-modulo][value=appMateriales]");
await admin.waitForFunction(() => /familias ya ven/.test(document.querySelector("#adMsg").textContent));
await admin.reload(); await admin.waitForSelector("#adMatPanel .mat-tabla"); await admin.waitForFunction(() => /La cuenta usa/.test(document.querySelector("#adMatDrive").textContent));
await foto(admin, "71-materiales-administracion");
await hijo.reload(); await hijo.waitForSelector(".ap-tab[data-v=materiales]");
prueba("al encender el segundo interruptor aparece «Materiales», con los nuevos marcados", (await texto(hijo, ".ap-tab[data-v=materiales] .ap-tab__punto")) === "3");
await hijo.waitForSelector("text=Materiales nuevos"); await foto(hijo, "72-app-materiales-inicio");
await hijo.click(".ap-tab[data-v=materiales]"); await hijo.waitForSelector(".ap-asig");
prueba("ordenados por asignatura", (await hijo.$$eval(".ap-asig strong", (l) => l.map((x) => x.textContent))).join() === [LEN, MAT].join() && (await hijo.$$(".ap-mat__hay")).length === 2);
for (const s of await hijo.$$(".ap-asig:not([open]) summary")) await s.click();
await hijo.waitForTimeout(250); await foto(hijo, "73-app-materiales");
const enApp = await hijo.$$eval(".ap-mat h3", (l) => l.map((x) => x.textContent));
prueba("ve los de su curso, y no los de otro ni los que son solo para profesores", enApp.length === 3 && !enApp.some((t) => /Pauta|Potencias/.test(t)), enApp);
prueba("la página de la app ni siquiera los recibe", !/Pauta de la prueba|Potencias/.test(await hijo.content()) && !JSON.stringify((await api("/familia/estudiante", { sesion: await hijo.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /estudiantes/.test(k)))).map((e) => e.sesion)[0]) }))[1]).includes("Pauta de la prueba"));
d = await descarga(hijo, () => hijo.click(`[data-a=mat-bajar][data-id="${idGuia}"]`));
prueba("un estudiante descarga desde la app el mismo archivo", d.nombre === "Guía de lectura el cuento.pdf" && d.bytes.equals(pdf), d.nombre);
await hijo.waitForSelector(`[data-a=mat-enlace][data-id="${idVideo}"]`);
const [video] = await Promise.all([hijo.context().waitForEvent("page"), hijo.click(`[data-a=mat-enlace][data-id="${idVideo}"]`)]);
await video.waitForLoadState(); prueba("un enlace se abre en otra pestaña, y la app sigue abierta", video.url().startsWith("https://www.youtube.com/watch") && (await hijo.isVisible(".ap-asig"))); await video.close();
const vistas = (x) => uno("SELECT vistas FROM materiales WHERE id = ?", x).vistas;
await hijo.waitForTimeout(200); prueba("cada apertura se cuenta (las de los profesores, no)", vistas(idGuia) === 1 && vistas(idVideo) === 1 && vistas(idPauta) === 0, [vistas(idGuia), vistas(idVideo), vistas(idPauta)]);
// Un estudiante curioso que conoce el código de otros materiales: lo pide desde la misma app, con su sesión
const pide = (p, x) => p.evaluate(async (idM) => { const s = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /estudiantes/.test(k))))[0].sesion;
  const r = await fetch("/familia/material", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sesion: s, id: idM }) }); return [r.status, JSON.stringify(await r.json())]; }, x);
for (const [x, que] of [[id8, "de otro curso"], [idPauta, "solo para profesores"]]) { const [estado, cuerpo] = await pide(hijo, x); prueba(`pedir un material ${que} al servidor no funciona, ni sabiendo su código`, estado === 404 && !/url|enlace"/.test(cuerpo), [estado, cuerpo]); }
prueba("tampoco sirve un enlace de descarga inventado", (await hijo.evaluate(async () => (await fetch("/archivo/abc.def/Pauta.pdf")).status)) >= 400);
const apoderado = await app(estudiantes[1], "apo");
await apoderado.click(".ap-tab[data-v=materiales]"); await apoderado.waitForSelector(".ap-asig");
prueba("el apoderado ve lo mismo que su estudiante", /Fracciones/.test(await texto(apoderado)) && !/Pauta de la prueba|Potencias/.test(await texto(apoderado)));
prueba("en el celular cabe sin barra horizontal", (await ancho(apoderado)) <= 390 && (await ancho(hijo)) <= 390);

console.log("UTP revisa: ve todo, cuánto ha subido cada profesor, esconde y borra");
const utp = await intranet("utp@colegio-ejemplo.test");
await utp.goto(origen + "/intranet/#v=materiales-panel"); await utp.waitForSelector(".mat-tabla");
prueba("ve todo lo subido, con lo que se ha abierto", (await utp.$$(".mat-tabla .mat-fila")).length === 5 && /1 vez/.test(await texto(utp, ".mat-tabla")));
d = await descarga(utp, () => utp.click(`[data-mp=bajar][data-id="${id8}"]`));
prueba("descarga cualquiera", d.nombre === "Potencias y raíces.pptx" && d.bytes.equals(zipDePrueba()), d.nombre);
await foto(utp, "74-materiales-revisar");
await utp.click("[data-mp=ver][data-v=profes]"); await utp.waitForSelector(".mat-tabla-p");
const porProfe = await utp.$$eval(".mat-tabla-p tbody tr", (l) => l.map((x) => [x.cells[0].textContent, x.cells[1].textContent.trim()].join(": ")));
prueba("ve cuánto ha subido cada profesor, también quien lleva 0", porProfe[0] === "Jorge Matemática Prueba: 4" && porProfe.includes("Carmen Lenguaje Prueba: 1") && porProfe.includes("Sofía Historia Prueba: 0"), porProfe);
await foto(utp, "75-materiales-por-profesor");
await utp.click("[data-mp=ver][data-v=todos]"); await utp.waitForSelector(".mat-tabla");
await utp.click(`[data-mp=ocultar][data-id="${idFrac}"]`); await utp.waitForSelector(".mat-aviso .insp__msg--ok");
prueba("esconder lo marca en el panel", (await utp.$$(".mat-fila.is-oculto")).length === 1);
await foto(utp, "76-materiales-escondido", false);
let [estado] = await pide(hijo, idFrac); prueba("un material escondido ya no se abre en la app, aunque la tenga abierta", estado === 404, estado);
await hijo.reload(); await hijo.waitForSelector(".ap-tab[data-v=materiales]"); await hijo.click(".ap-tab[data-v=materiales]"); await hijo.waitForSelector(".ap-asig");
prueba("…y desaparece de la lista", !/Fracciones/.test(await texto(hijo)));
await jorge.goto(origen + "/intranet/#v=perfil"); await jorge.goto(origen + "/intranet/#v=materiales"); await jorge.waitForSelector(".mat-carta.is-oculto");
prueba("quien lo subió lo sigue viendo, y sabe que está escondido", (await cartas(jorge)).length === 5 && /El equipo directivo escondió este material/.test(await texto(jorge, ".mat-carta.is-oculto")));
await carmen.goto(origen + "/intranet/#v=perfil"); await carmen.goto(origen + "/intranet/#v=materiales"); await cuentaCartas(carmen, 4);
prueba("sus colegas no", !(await cartas(carmen)).some((t) => /Fracciones: ejercicios/.test(t)));
const driveFrac = uno("SELECT drive FROM materiales WHERE id = ?", idFrac).drive;
await utp.click(`[data-mp=borrar][data-id="${idFrac}"]`); await utp.click(`[data-mp=borrar-si][data-id="${idFrac}"]`);
await utp.waitForFunction(() => document.querySelectorAll(".mat-fila").length === 4);
prueba("al borrarlo desaparece del banco y su archivo sale del Drive (queda en la papelera)", !uno("SELECT 1 FROM materiales WHERE id = ?", idFrac) && g.archivos.get(driveFrac).trashed === true && !g.vivos().some((x) => /Fracciones/.test(x)), g.vivos());
const driveGuia = uno("SELECT drive FROM materiales WHERE id = ?", idGuia).drive;
await carmen.click(`[data-a=mat-borrar][data-id="${idGuia}"]`); await carmen.click(`[data-a=mat-borrar-si][data-id="${idGuia}"]`); await carmen.waitForSelector(".insp__msg--ok");
prueba("la autora borra lo suyo, con su archivo", (await cuentaCartas(carmen, 3), true) && g.archivos.get(driveGuia).trashed === true);

console.log("En el celular de un profesor");
const cel = await intranet("jorge@colegio-ejemplo.test", celular);
await cel.goto(origen + "/intranet/#v=materiales"); await cuentaCartas(cel, 3); await foto(cel, "77-celular-materiales");
prueba("el banco cabe sin barra horizontal", (await ancho(cel)) <= 390, await ancho(cel));
await cel.click("[data-a=mat-nuevo]"); await cel.waitForSelector("#inMatForm");
prueba("el formulario también", (await ancho(cel)) <= 390, await ancho(cel));
await foto(cel, "78-celular-subir-material");

console.log("Apagarlo");
await admin.uncheck("[data-a=mat-modulo][value=appMateriales]"); await admin.waitForFunction(() => /ya no ven los materiales/.test(document.querySelector("#adMsg").textContent));
[estado] = await pide(hijo, idVideo); prueba("apagado para las familias: la app deja de abrirlos de inmediato", estado === 403, estado);
prueba("…y la intranet sigue igual", (await api("/curso/materiales", { sesion: sCarmen }))[1].total === 3);

await navegador.close(); await cerrar();
fs.rmSync(TEMPORAL, { recursive: true, force: true });
prueba("sin errores de JavaScript en las páginas", errores.length === 0, errores.slice(0, 6));
resumen();
