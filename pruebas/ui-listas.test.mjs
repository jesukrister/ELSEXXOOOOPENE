// Prueba en el navegador de lo que llega de otras partes y de lo que se escribe en dos partes a la vez, con datos inventados:
// listas y notas en .csv de Excel (Windows-1252, «;»), de Google (UTF-8, «,» y comillas) y en libros con varias hojas; la misma
// evaluación abierta en dos equipos; copias sin guardar; las invitaciones de un colegio grande; la copia de todo cuando se corta
// la red, y que las páginas no le pidan nada a otros sitios.   node pruebas/ui-listas.test.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { api, entrar, servir, sq, correos, rutDe, NOMBRES, APELLIDOS, prueba, resumen } from "./arnes.mjs";
import { COLOR, CARPETA as CAPTURAS, revisor } from "./legible.mjs";
import { azar, lista as listaAlAzar, palabras, csv } from "./azar.mjs";

const legible = revisor(), TEMPORAL = fs.mkdtempSync(path.join(os.tmpdir(), "listas-"));
const C1 = "1° básico A", C2 = "1° básico B", C7 = "7° básico A", MAT = "Matemática", DIR = "direccion@colegio-ejemplo.test";
const todas = (sql, ...a) => sq.prepare(sql).all(...a), cuantos = (t, donde = "1") => sq.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${donde}`).get().n;
const estado = (k, v) => sq.prepare("INSERT INTO estado (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2").run(k, JSON.stringify(v));
const caja = { module: undefined, exports: undefined }; vm.createContext(caja);
vm.runInContext(fs.readFileSync(new URL("../publico/base/xlsx/xlsx.core.min.js", import.meta.url), "utf8"), caja);
const X = caja.XLSX;

// ---------- Archivos como los entrega cada programa ----------
const archivo = (nombre, bytes) => { const f = path.join(TEMPORAL, nombre); fs.writeFileSync(f, bytes); return f; };
const deExcel = (nombre, filas) => archivo(nombre, Buffer.from(filas.map((f) => f.join(";")).join("\r\n") + "\r\n", "latin1")); // «CSV (delimitado por comas)» de un Excel en español
const deGoogle = (nombre, filas) => archivo(nombre, filas.map((f) => f.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\n"));
const libro = (nombre, hojas) => { const wb = X.utils.book_new(); for (const [n, filas, origen] of hojas) X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(filas, { origin: origen || "A1" }), n); return archivo(nombre, Buffer.from(X.write(wb, { type: "base64", bookType: path.extname(nombre).slice(1) }), "base64")); };

// ---------- Un colegio inventado ----------
const adm = await entrar(DIR, "Rio.Verde.2026");
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo del Valle", corto: "Colegio Ejemplo", color: COLOR, cursos: [{ nombre: C1, asignaturas: [] }, { nombre: C2, asignaturas: [] }, { nombre: C7, asignaturas: ["Lenguaje y Comunicación", MAT, "Historia"] }] } });
await api("/colegio/estudiantes/importar", { sesion: adm, guardar: true, filas: Array.from({ length: 12 }, (_, i) => ({ rut: rutDe(23000000 + i), nombre: `${APELLIDOS[i % 10]}, ${NOMBRES[i]}`, curso: C7 })) });
await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: [{ correo: "mate@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: [C7], asignaturas: { [C7]: [MAT] } }, { correo: "ayuda@colegio-ejemplo.test", nombre: "Sofía Ayudante Prueba", cursos: [C7], asignaturas: { [C7]: [MAT] } }] });
const mate = await entrar("mate@colegio-ejemplo.test"), ayuda = await entrar("ayuda@colegio-ejemplo.test");
const lista = (await api("/curso/intranet/curso", { sesion: mate, curso: C7 }))[1].estudiantes;
const evaluaciones = async () => (await api("/curso/evaluaciones", { sesion: mate, curso: C7 }))[1].evaluaciones;
const delCurso = async (curso) => (await api("/colegio/estudiantes", { sesion: adm, curso }))[1].estudiantes;

// ---------- Navegador ----------
const { origen, cerrar } = await servir();
const navegador = await chromium.launch({ env: { ...process.env, LANG: "C.UTF-8" } });
const errores = [], afuera = new Set();
async function equipo(nombre, sesion, opciones = {}) {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "es-CL", timezoneId: "America/Santiago", ...opciones });
  await ctx.route((u) => u.origin !== origen, (r) => { afuera.add(new URL(r.request().url()).host); return r.abort(); });
  if (sesion) await ctx.addInitScript((s) => localStorage.setItem("idoc-intranet", s), sesion);
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errores.push(`${nombre}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/net::|status of (4|5)\d\d/.test(m.text())) errores.push(`${nombre}: ${m.text()}`); });
  p.on("dialog", (d) => d.accept());
  return p;
}
const foto = async (p, n) => { await legible.mirar(p, n); await p.screenshot({ path: CAPTURAS + n + ".png" }); };
const espera = (p, sel, frase) => p.waitForFunction(([s, f]) => { const e = document.querySelector(s); return e && new RegExp(f).test(e.textContent); }, [sel, frase]).then(() => true, () => false);

console.log("Listas de estudiantes, vengan de donde vengan");
const dir = await equipo("administración", adm);
await dir.goto(origen + "/admin/#estudiantes"); await dir.waitForSelector("#adEstArchivo", { state: "attached" });
// Elige un archivo y devuelve lo que dice la página (la revisión de la lista o un mensaje)
async function carga(que, ruta) {
  await dir.evaluate(() => { document.getElementById("adMsg").textContent = ""; const b = document.querySelector("[data-a=est-cancelar],[data-a=prof-cancelar-imp]"); if (b) b.click(); });
  await dir.setInputFiles(que === "est" ? "#adEstArchivo" : "#adProfArchivo", ruta);
  await dir.waitForFunction((q) => document.querySelector(`[data-a=${q}-cancelar],[data-a=${q}-cancelar-imp]`) || document.getElementById("adMsg").textContent.trim(), que);
  return (await dir.textContent("#adMsg")) + " " + (await dir.evaluate((q) => { const b = document.querySelector(`[data-a=${q}-cancelar],[data-a=${q}-cancelar-imp]`); return b ? b.closest(".tarjeta").innerText : ""; }, que));
}
const guarda = async (boton) => { await dir.click(`[data-a=${boton}]`); return espera(dir, "#adMsg", "Listo:"); };
let t = await carga("est", deExcel("ansi.csv", [["RUT", "Nombre", "Curso"], [rutDe(26000001), "Muñoz Peña, José Ángel", "1º BASICO A"], [rutDe(26000002), "Ñancupil Araya, María", "1º BASICO A"]]));
prueba("un .csv de Excel en español: dos estudiantes", /2 estudiantes listos en 1 curso: 1° básico A/.test(t), t);
prueba("el curso escrito distinto queda como el del colegio, y lo dice", /«1º BASICO A» queda como «1° básico A»/.test(t), t);
await foto(dir, "60-lista-nombres-iguales");
await guarda("est-guardar"); let l = await delCurso(C1);
prueba("las tildes y la ñ llegan bien", l.map((e) => e.nombre).sort().join("|") === "Muñoz Peña, José Ángel|Ñancupil Araya, María", l.map((e) => e.nombre));
prueba("no se creó un curso repetido", !(await api("/colegio/datos", { sesion: adm }))[1].cursos.some((c) => /BASICO/.test(c.curso)));
t = await carga("est", deGoogle("google.csv", [["RUT", "Nombre", "Curso", "Correo"], [rutDe(26000003), "Soto Vega, Ana", C1, ""], [rutDe(26000004), "Díaz, Luis", C1, "luis@colegio-ejemplo.test"]]));
prueba("un .csv de Google, con comas y comillas", /2 estudiantes listos en 1 curso: 1° básico A/.test(t), t);
t = await carga("est", deExcel("mineduc.csv", [["Año", "Desc Grado", "Letra Curso", "Run", "Dígito Ver.", "Nombres", "Apellido Paterno", "Apellido Materno", "Email", "Fecha Retiro"],
  ...[[26000011, "Bruno Andrés", "Pérez", "Díaz", "A", "01-01-1900"], [26000012, "Carla", "Núñez", "Vera", "B", ""], [26000013, "Diego", "Rojas", "Soto", "A", "14-08-2026"]].map(([n, no, a1, a2, letra, retiro]) => ["2026", "1° Básico", letra, String(n), rutDe(n).split("-")[1], no, a1, a2, "", retiro])]));
prueba("RUN y dígito en columnas aparte, y grado y letra aparte", /2 estudiantes listos en 2 cursos: 1° básico A, 1° básico B/.test(t), t);
prueba("quien ya se retiró no se carga, y lo dice", /1 estudiante tiene fecha de retiro: no se carga/.test(t), t);
await guarda("est-guardar");
prueba("quedan con apellidos y nombres", (await delCurso(C2)).map((e) => e.rut + " " + e.nombre).join() === rutDe(26000012) + " Núñez Vera, Carla", await delCurso(C2));
t = await carga("est", deExcel("apoderado.csv", [["Rut Apoderado", "Correo Apoderado", "Rut Alumno", "Nombre", "Apellido Paterno", "Apellido Materno", "Curso"], [rutDe(12000001), "mama@correo.test", rutDe(26000021), "Elena", "Castro", "Reyes", C2]]));
await guarda("est-guardar"); const elena = (await delCurso(C2)).find((e) => e.rut === rutDe(26000021));
prueba("se toma el RUT del estudiante, no el del apoderado", !!elena && !cuantos("estudiantes", `rut = '${rutDe(12000001)}'`), await delCurso(C2));
prueba("con «Nombre» y los apellidos aparte, queda el nombre completo", elena && elena.nombre === "Castro Reyes, Elena" && !elena.correo, elena);
t = await carga("est", deExcel("sin-dv.csv", [["RUT", "Nombre", "Curso"], ...Array.from({ length: 12 }, (_, i) => [String(26000100 + i), `Apellido${i}, Nombre`, C2])]));
prueba("si los RUT vienen sin su dígito, lo dice y no carga a nadie", /sin el dígito verificador/.test(t) && !/listos/.test(t), t);
t = await carga("est", libro("por-curso.xlsx", [["Portada", [["Colegio Ejemplo"], ["Matrícula 2026"]]], [C1, [["RUT", "Nombre"], [rutDe(26000031), "Araya Flores, Hugo"]], "B4"], ["1º Básico B", [["RUT", "Nombre"], [rutDe(26000032), "Vargas Herrera, Inés"], ["1-1", "Malo, Rut"]]]]));
prueba("un Excel con portada y una hoja por curso: lee la primera lista y dice cuál falta", /1 estudiante listo en 1 curso: 1° básico A/.test(t) && /leí solo la hoja «1° básico A»/.test(t) && /«1º Básico B»/.test(t), t);
await foto(dir, "61-lista-otras-hojas");
await dir.click("[data-a=est-hojas]"); await espera(dir, "#admin", "2 estudiantes listos");
t = await dir.textContent("#admin");
prueba("«Leer todas las hojas» toma el curso del nombre de cada hoja", /2 estudiantes listos en 2 cursos: 1° básico A, 1° básico B/.test(t), t.slice(0, 900));
prueba("y dice en qué hoja y fila está el problema", /Hoja «1º Básico B», fila 3: RUT no válido/.test(t), (t.match(/.{0,40}RUT no válido.{0,20}/) || [""])[0]);
t = await carga("est", libro("corrido.xlsx", [["Hoja1", [["RUT", "Nombre", "Curso"], ["1-1", "Malo, Rut", C1], [rutDe(26000041), "Bueno, Rut", C1]], "A6"]]));
prueba("si la lista no parte en la fila 1, la fila que dice es la de Excel", /Fila 7: RUT no válido/.test(t), t);
// Como las arma cada colegio
const T = ["N°", "RUT", "Apellidos y Nombres"];
t = await carga("est", deExcel("uno-bajo-el-otro.csv", [["Nómina 1° Básico A 2026"], T, ["1", rutDe(26000051), "Soto Vega, Ana"], ["", "", "Total: 1"], [], ["Curso: 1° BÁSICO B"], ["N°", "Nombre", "RUT"], ["1", "Lara Paz, Eva", rutDe(26000052)],
  ["", "Pasa al 1° básico A", ""], ["2", "Díaz Mora, Hugo", rutDe(26000053)], ["Profesora jefe: Rosa Mella"]]));
prueba("un curso debajo del otro en la misma hoja: cada estudiante en el suyo", /3 estudiantes listos en 2 cursos: 1° básico A, 1° básico B/.test(t), t);
prueba("los totales y las firmas no son estudiantes; una fila sin RUT sí se avisa", /1 fila tiene problemas y no se carga:\s*Fila 9: RUT no válido \(vacío\)/.test(t), t);
await guarda("est-guardar"); const en = async (n) => { for (const c of [C1, C2]) { const e = (await delCurso(c)).find((x) => x.rut === rutDe(n)); if (e) return `${c}: ${e.nombre}`; } return "no está"; };
prueba("y así se guardan", (await en(26000051)) === "1° básico A: Soto Vega, Ana" && (await en(26000052)) === "1° básico B: Lara Paz, Eva" && (await en(26000053)) === "1° básico B: Díaz Mora, Hugo", [await en(26000051), await en(26000052), await en(26000053)]);
t = await carga("est", libro("dos-filas.xlsx", [["Hoja1", [["N°", "NOMBRE DEL ESTUDIANTE", "", "", "RUT", "Curso"], ["", "Paterno", "Materno", "Nombres"], [1, "Mora", "Paz", "Rosa", rutDe(26000061), C1], [2, "Vera", "", "Iván", rutDe(26000062), "1 basico C"]]]]));
prueba("títulos en dos filas («Nombre del estudiante» y, debajo, apellidos y nombres)", /2 estudiantes listos en 2 cursos: 1° básico A, 1 basico C/.test(t) && !/problemas/.test(t), t);
prueba("un curso que no está en la lista se avisa: puede ser uno del colegio, escrito de otra forma", /Ojo: «1 basico C» no está en la lista de cursos: se agrega como un curso nuevo/.test(t), t);
t = await carga("est", deExcel("un-titulo.csv", [["RUT", "Nombre del estudiante", "", "", "", "Curso"], [rutDe(26000061), "Mora", "Paz", "Rosa Inés", "Regular", C1], [rutDe(26000062), "Vera", "", "Iván", "Regular", C1], [rutDe(26000063), "Pino", "Mora", "Luz Elena", "Regular", C1]]));
await guarda("est-guardar");
prueba("un solo título sobre los apellidos y los nombres: queda el nombre completo", (await en(26000061)) === "1° básico A: Mora Paz, Rosa Inés" && (await en(26000062)) === "1° básico A: Vera, Iván" && (await en(26000063)) === "1° básico A: Pino Mora, Luz Elena", [await en(26000061), await en(26000062), await en(26000063)]);
t = await carga("est", deExcel("rut.csv", [["RUT", "Nombres", "Apellidos", "Curso"], [rutDe(26000071), "Rut", "Vera Pino", C2], [rutDe(26000072), "Ruth Elena", "Soto Díaz", C2], ["", "Rut", "Sin Número", C2], ["11.111.111-2", "Rut", "Malo", C2]]));
prueba("quien se llama Rut o Ruth no es el título de una columna: se carga, o se avisa qué le falta", /2 estudiantes listos en 1 curso: 1° básico B/.test(t) && /2 filas tienen problemas/.test(t) && /Fila 4: RUT no válido \(vacío\)/.test(t) && /Fila 5: RUT no válido \(11\.111\.111-2\)/.test(t), t);
t = await carga("est", archivo("roto.xlsx", Buffer.from("PK\u0003\u0004 esto no es un excel")));
prueba("un Excel dañado se explica en palabras", /No pude leer ese Excel/.test(t), t);

// Un Excel bueno al que le cambian algo por dentro, como haría quien quiere romper la página (llega por correo, o de otro computador)
const trampa = (nombre, cambia, filas = [["RUT", "Nombre", "Curso"], [rutDe(26000081), "Paz Rojas, Inés", C2]]) => {
  const c = X.CFB.read(fs.readFileSync(libro("base.xlsx", [["Hoja1", filas]])).toString("base64"), { type: "base64" }), partes = {}, z = X.CFB.utils.cfb_new();
  c.FullPaths.forEach((r, i) => { if (!r.endsWith("/")) partes[r.replace(/^[^/]*\//, "")] = Buffer.from(c.FileIndex[i].content).toString("utf8"); });
  cambia(partes); for (const [n, v] of Object.entries(partes)) X.CFB.utils.cfb_add(z, "/" + n, [...Buffer.from(v)]);
  return archivo(nombre, Buffer.from(X.CFB.write(z, { fileType: "zip", type: "base64", compression: true }), "base64"));
};
const HOJA = "xl/worksheets/sheet1.xml", RELS = "http://schemas.openxmlformats.org/", cambiar = (de, a) => (p) => { const v = p[HOJA].replace(de, a); if (v === p[HOJA]) throw new Error("la trampa no calza"); p[HOJA] = v; };
const TRAMPAS = [
  ["que quiere cambiar los objetos de la página (CVE-2023-30533)", (p) => {
    p["[Content_Types].xml"] = p["[Content_Types].xml"].replace("</Types>", '<Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/></Types>');
    p["xl/worksheets/_rels/sheet1.xml.rels"] = `<?xml version="1.0"?><Relationships xmlns="${RELS}package/2006/relationships"><Relationship Id="rId1" Type="${RELS}officeDocument/2006/relationships/comments" Target="../comments1.xml"/></Relationships>`;
    p["xl/comments1.xml"] = `<?xml version="1.0"?><comments xmlns="${RELS}spreadsheetml/2006/main"><authors><author>x</author></authors><commentList><comment ref="__proto__" authorId="0"><text><r><t>PISADO</t></r></text></comment></commentList></comments>`; }],
  ["que dice tener un millón de filas", cambiar(/<dimension ref="[^"]*"\/>/, '<dimension ref="A1:XFD1048576"/>')],
  ["con una celda en el último rincón", cambiar("</sheetData>", '<row r="1048576"><c r="XFD1048576" t="str"><v>x</v></c></row></sheetData>')],
  ["con etiquetas sin cerrar", cambiar("</worksheet>", "<a" + " b".repeat(60000) + "</worksheet>")],
];
for (const [que, cambia] of TRAMPAS) {
  const t0 = Date.now(); t = await carga("est", trampa("trampa.xlsx", cambia)); const ms = Date.now() - t0;
  prueba(`un Excel ${que}: se lee la lista, y a la página no le pasa nada`, /1 estudiante listo en 1 curso: 1° básico B/.test(t) && ms < 5000 && (await dir.evaluate(() => { const o = {}; for (const k in o) return false; return o.c === undefined; })), `${ms} ms ${t.slice(0, 200)}`);
}
// Pocos KB que dicen inflarse a 1 GB: ni se abre
const bomba = fs.readFileSync(trampa("bomba.xlsx", () => {})); for (let i = 0; i < bomba.length - 46; i++) if (bomba.readUInt32LE(i) === 0x02014b50) { bomba.writeUInt32LE(1e9, i + 24); break; }
t = await carga("est", archivo("bomba.xlsx", bomba)); prueba("un Excel de pocos KB que se infla a 1 GB no se abre, y lo dice", /demasiado grande/.test(t), t.slice(0, 200));
await dir.evaluate(() => { window.lector = new Worker("/base/xlsx/lector.js"); }); await dir.waitForFunction(() => window.lector); while (!dir.workers().length) await dir.waitForTimeout(20);
prueba("el proceso que abre los Excel no puede conectarse a nada", (await dir.workers()[0].evaluate(() => fetch("/config").then(() => "se conectó", () => "no puede"))) === "no puede");
await dir.evaluate(() => window.lector.terminate());

// Lo que la página manda a revisar, con listas al azar armadas de muchas maneras: nadie se pierde ni cambia de curso
const CURSOS = ["Pre-kínder A", "Kínder A", "Kínder B", C1, C2, "5° básico A", C7, "7° básico B", "1° medio A", "2° medio B"], malas = []; let manda = null;
await dir.route("**/colegio/datos", async (r) => { const x = await r.fetch(), j = await x.json(); j.cursos = CURSOS.map((curso) => ({ ...j.cursos[0], curso })); await r.fulfill({ response: x, json: j }); });
await dir.route("**/colegio/estudiantes/importar", (r) => { const { filas } = JSON.parse(r.request().postData()); manda(filas); return r.fulfill({ json: { revisar: true, buenas: filas.length, malas: [], cursos: [...new Set(filas.map((x) => x.curso))], iguales: [], imagen: 0 } }); });
await dir.reload(); await dir.waitForSelector("#adEstArchivo", { state: "attached" });
for (let s = 1; s <= 150; s++) {
  const x = listaAlAzar(azar(s), CURSOS); await dir.selectOption("#adEstCurso", x.elegido);
  const llega = new Promise((ok) => { manda = ok; setTimeout(() => ok([]), 3000); });
  await dir.setInputFiles("#adEstArchivo", { name: `lista-${s}.csv`, mimeType: "text/csv", buffer: csv(x.filas) });
  const clave = (e) => `${e.rut} ${e.curso.toLowerCase()} ${palabras(e.nombre)}`, son = (await llega).map(clave).sort().join("\n"), eran = x.gente.map(clave).sort().join("\n");
  if (son !== eran) malas.push(s);
}
prueba("150 listas al azar: cada estudiante con su nombre completo, su RUT y su curso", !malas.length, malas);
await dir.unroute("**/colegio/datos"); await dir.unroute("**/colegio/estudiantes/importar"); await dir.reload(); await dir.waitForSelector("#adEstArchivo", { state: "attached" });

console.log("Listas de profesores");
await dir.goto(origen + "/admin/#profesores"); await dir.waitForSelector("#adProfArchivo", { state: "attached" });
t = await carga("prof", deExcel("profes.csv", [["Correo", "Nombre", "Curso", "Asignaturas"], ["nueva@colegio-ejemplo.test", "Inés Nuñez", "7º BÁSICO A", "Matematica, Historia, Lenguaje y Comunicación"], ["otro@colegio-ejemplo.test", "Raúl Peña", "7º BÁSICO A", "Matematica, Historia, Lenguaje y Comunicación"], ["nueva@colegio-ejemplo.test", "Inés Nuñez", "4° medio Z", ""]]));
prueba("las comas de las asignaturas no confunden las columnas", /2 profesores listos/.test(t), t);
prueba("cursos y asignaturas escritos distinto quedan como en el colegio", /«7º BÁSICO A» queda como «7° básico A»/.test(t) && /«Matematica» queda como «Matemática»/.test(t), t);
prueba("solo avisa del curso que de verdad no existe", /Ojo: 4° medio Z no está en la lista/.test(t), t);
await guarda("prof-guardar-imp"); const ines = (await api("/colegio/datos", { sesion: adm }))[1].profesores.find((x) => x.correo === "nueva@colegio-ejemplo.test");
prueba("quedan con su nombre y sus asignaturas", ines && ines.nombre === "Inés Nuñez" && ines.asignaturas[C7].join() === "Matemática,Historia,Lenguaje y Comunicación", ines);

console.log("Invitar a los profesores de un colegio grande");
await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: Array.from({ length: 21 }, (_, i) => ({ correo: `profe${i}@colegio-ejemplo.test`, nombre: `Profe ${i}`, cursos: [C7] })) });
await dir.reload(); await dir.waitForSelector("[data-a=prof-invitar-todos]");
const pedidos = []; dir.on("request", (r) => { if (/profesores\/invitar$/.test(r.url())) pedidos.push(JSON.parse(r.postData()).correos.length); });
const antes = correos.length, sinEntrar = cuantos("profesores", "sal IS NULL OR sal = ''");
await dir.click("[data-a=prof-invitar-todos]"); await espera(dir, "#adMsg", "Listo: envié");
prueba("van de a 10 y llegan a todos", pedidos.length === Math.ceil(sinEntrar / 10) && Math.max(...pedidos) === 10 && correos.length - antes === sinEntrar, { pedidos, sinEntrar, salieron: correos.length - antes });
await dir.route("**/colegio/profesores/invitar", (r) => (pedidos.length > 4 ? r.abort() : r.continue())); pedidos.length = 3;
await dir.click("[data-a=prof-invitar-todos]"); await espera(dir, "#adMsg", "ahí se cortó");
t = await dir.textContent("#adMsg"); prueba("si se corta, dice cuántas alcanzaron a salir", /Envié 10 invitaciones y ahí se cortó/.test(t), t);
await dir.unroute("**/colegio/profesores/invitar");

console.log("Reglamento pegado desde Excel");
await dir.goto(origen + "/admin/#reglamento"); await dir.waitForSelector("#adFaltasPegar");
await dir.fill("#adFaltasPegar", 'L1\tleve\tAtraso\t"Llegar tarde a la sala\nsin justificación"\nG1\tgrave\tOfensa\t"Decir ""garabatos"" a un compañero"\n');
await dir.click("[data-a=falta-pegar]"); await espera(dir, "#adMsg", "Leí");
prueba("una celda con salto de línea o comillas queda en una sola falta", (await dir.$$eval('[data-f="texto"]', (x) => x.map((e) => e.value))).join("|") === 'Llegar tarde a la sala sin justificación|Decir "garabatos" a un compañero', await dir.$$eval('[data-f="texto"]', (x) => x.map((e) => e.value)));

console.log("La copia de todo y la de cada noche");
await dir.goto(origen + "/admin/#respaldo"); await dir.waitForSelector("[data-a=respaldo]");
const [baja] = await Promise.all([dir.waitForEvent("download"), dir.click("[data-a=respaldo]")]);
const copia = JSON.parse(fs.readFileSync(await baja.path(), "utf8"));
prueba("la copia baja completa y con la fecha de hoy en Chile", copia.completo === true && copia.estudiantes.length === cuantos("estudiantes") && baja.suggestedFilename() === `respaldo-intranet-${new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" })}.json`, baja.suggestedFilename());
let bajo = false; dir.on("download", () => { bajo = true; });
await dir.route("**/colegio/respaldo", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"producto":"x","estudiantes":[{"rut":"1-9"' }));
await dir.click("[data-a=respaldo]"); await espera(dir, "#adMsg", "cortada");
t = await dir.textContent("#adMsg"); prueba("si llega cortada, lo dice y no entrega un archivo a medias", /llegó cortada y no sirve/.test(t) && !bajo, t);
estado("respaldo_diario", { dia: "2026-12-20", listo: true, ultima: "2026-12-18", hechas: [], van: {}, fallas: { evaluaciones: { n: 5, error: "x" }, fechas_curso: { n: 5, error: "x" } } });
await dir.reload(); await dir.waitForSelector("[data-a=respaldo]"); t = await dir.textContent("#admin");
prueba("si la copia de la noche falla, dice qué no se guardó", /no pudo guardar las notas y la agenda/.test(t) && /última copia completa es del 18 de diciembre de 2026/.test(t), t.slice(0, 900));
await foto(dir, "62-copia-con-problemas");
await dir.goto(origen + "/admin/#inicio"); await espera(dir, "#admin", "Hola"); prueba("y se avisa en el inicio", /no pudo guardar las notas y la agenda/.test(await dir.textContent("#admin")));
sq.exec("DELETE FROM estado WHERE k = 'respaldo_diario'");
await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/config"))[1].modulos, app: true } } });
estado("push", { ultimo: Date.now(), ok: 31, vencidos: 0, error: { estado: 503, t: Date.now() } });
await dir.goto(origen + "/admin/#app"); await dir.reload(); await espera(dir, "#admin", "Último envío"); t = await dir.textContent("#admin");
prueba("un problema con las notificaciones se explica en palabras", /31 enviadas en total/.test(t) && /no respondió: se intentó de nuevo solo/.test(t) && !/object Object|undefined/.test(t), (t.match(/Último envío.{0,260}/) || [""])[0]);

console.log("La misma evaluación abierta en dos equipos");
const irNotas = async (p) => { await p.goto(origen + "/intranet/#c=" + encodeURIComponent(C7) + "&p=notas"); await p.waitForSelector("[data-a=ev-nueva]"); };
const abrir = async (p, id) => { await p.evaluate(() => { for (let b, i = 0; i < 20 && (b = document.querySelector("[data-a=grupo-abrir][aria-expanded=false]")); i++) b.click(); }); await p.click(`[data-a=ev-abrir][data-id="${id}"]`); await p.waitForSelector("#nt-0-0"); };
const guardaEv = async (p) => { await p.click('#intranet form button[type=submit]'); await espera(p, "#inMsg", "Listo: guardada"); return p.textContent("#inMsg"); };
const base = Object.fromEntries(lista.map((e) => [e.id, "5.0"]));
const ev = (await api("/curso/evaluaciones/guardar", { sesion: mate, curso: C7, asignatura: MAT, tipo: "Prueba", titulo: "Fracciones", fecha: "2026-10-01", grupo: "proceso", notas: base }))[1].id;
const pc = await equipo("computador", mate), celu = await equipo("celular", ayuda, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await irNotas(pc); await irNotas(celu); await abrir(pc, ev); await abrir(celu, ev);
await pc.fill("#nt-0-0", "7"); await guardaEv(pc);
await celu.fill("#nt-0-1", "3,5"); t = await guardaEv(celu);
let n = (await evaluaciones()).find((x) => x.id === ev);
prueba("quedan las dos notas nuevas: la del computador y la del celular", n.notas[lista[0].id] === "7.0" && n.notas[lista[1].id] === "3.5" && Object.keys(n.notas).length === 12, n.notas);
prueba("al segundo le dice que se juntó con lo del primero", /la guardó también Jorge Matemática Prueba: quedaron los dos cambios juntos/.test(t), t);
await foto(celu, "63-dos-equipos");
await abrir(celu, ev); await celu.fill("#nt-0-2", "6,1"); t = await guardaEv(celu);
prueba("si nadie más la tocó, no dice nada de eso", !/juntos/.test(t), t);
prueba("borrar una nota también se manda", await (async () => { await abrir(celu, ev); await celu.fill("#nt-0-2", ""); await guardaEv(celu); return !(lista[2].id in (await evaluaciones()).find((x) => x.id === ev).notas); })());
const tr = (await api("/curso/evaluaciones/guardar", { sesion: mate, curso: C7, asignatura: MAT, tipo: "Trabajo", titulo: "Afiche", fecha: "2026-10-02", grupo: "producto", dos: true, partes: Object.fromEntries(lista.map((e) => [e.id, ["6.0", ""]])) }))[1].id;
await irNotas(pc); await pc.reload(); await irNotas(celu); await celu.reload(); await abrir(pc, tr); await abrir(celu, tr);
await pc.fill("#nt-1-0", "7"); await guardaEv(pc); await celu.fill("#nt-0-0", "5"); await guardaEv(celu);
n = (await evaluaciones()).find((x) => x.id === tr);
prueba("en un trabajo, uno pone el producto y el otro el proceso del mismo estudiante", n.partes[lista[0].id].join() === "5.0,7.0" && n.notas[lista[0].id] === "6.2", [n.partes[lista[0].id], n.notas[lista[0].id]]);

console.log("Lo que quedó sin guardar en este equipo");
await abrir(pc, ev); await pc.fill("#nt-0-4", "4,4"); await pc.waitForTimeout(500); await pc.reload(); await pc.waitForSelector("[data-a=borr-recuperar]");
await abrir(celu, ev); await celu.fill("#nt-0-5", "6,6"); await guardaEv(celu); await pc.reload(); await pc.waitForSelector("[data-a=borr-recuperar]");
await pc.click("[data-a=borr-recuperar]"); await espera(pc, "#inMsg", "Recuperado"); t = await pc.textContent("#inMsg");
prueba("al recuperarlo se junta con lo que otro guardó después", /Sofía Ayudante Prueba guardó esta evaluación/.test(t) && (await pc.inputValue("#nt-0-4")) === "4,4" && (await pc.inputValue("#nt-0-5")) === "6,6", [t, await pc.inputValue("#nt-0-4"), await pc.inputValue("#nt-0-5")]);
await foto(pc, "64-recuperar-junta"); await guardaEv(pc); n = (await evaluaciones()).find((x) => x.id === ev);
prueba("y al guardar quedan las dos", n.notas[lista[4].id] === "4.4" && n.notas[lista[5].id] === "6.6" && n.notas[lista[0].id] === "7.0", n.notas);
await abrir(pc, ev); await pc.fill("#nt-0-6", "2,2"); await api("/curso/evaluaciones/borrar", { sesion: mate, curso: C7, id: ev });
await pc.click("#intranet form button[type=submit]"); await espera(pc, "#inMsg", "la borraron"); t = await pc.textContent("#inMsg");
prueba("si la borraron mientras la tenía abierta, no se pierde lo escrito", /aprieta «Guardar» de nuevo: queda como una nueva/.test(t) && (await pc.inputValue("#nt-0-6")) === "2,2", t);
await guardaEv(pc); n = (await evaluaciones()).find((x) => x.titulo === "Fracciones");
prueba("y «Guardar» de nuevo la deja completa", n && n.id !== ev && n.notas[lista[6].id] === "2.2" && n.notas[lista[5].id] === "6.6", n && n.notas);

console.log("Notas desde un archivo");
const cargaNotas = async (ruta) => { await pc.setInputFiles("#inXlsLista", ruta); await pc.waitForSelector("#nt-0-0"); };
await irNotas(pc); await pc.reload(); await pc.waitForSelector("#inXlsLista", { state: "attached" });
await cargaNotas(deExcel("notas.csv", [["Estudiante", "Geometría"], ...lista.map((e, i) => [e.nombre, i === 1 ? "6,5" : "5,5"])]));
prueba("un .csv de Excel: reconoce a todos, también con tildes y ñ", (await pc.inputValue("#nt-0-1")) === "6,5" && !/No encontré en la lista/.test(await pc.textContent("#inMsg")) && (await pc.inputValue("[name=titulo]")) === "Geometría", [await pc.textContent("#inMsg"), await pc.inputValue("[name=titulo]")]);
await pc.click("[data-a=ev-cerrar]"); await pc.waitForSelector("#inXlsLista", { state: "attached" });
await cargaNotas(deGoogle("google-notas.csv", [["Estudiante", "Álgebra"], ...lista.map((e, i) => [e.nombre, i === 1 ? "6,5" : "4,8"])]));
prueba("un .csv de Google: «6,5» es una nota y no dos columnas", (await pc.inputValue("#nt-0-1")) === "6,5" && (await pc.inputValue("#nt-0-0")) === "4,8", [await pc.inputValue("#nt-0-0"), await pc.inputValue("#nt-0-1")]);
await pc.click("[data-a=ev-cerrar]"); await pc.waitForSelector("#inXlsLista", { state: "attached" });
await cargaNotas(deExcel("tres-columnas.csv", [["N°", "Apellido Paterno", "Apellido Materno", "Nombres", "Geometría"], ...lista.map((e, i) => { const [ap, no] = e.nombre.split(", "); return [String(i + 1), ...ap.split(" "), no, i === 1 ? "6,5" : "5,5"]; })]));
prueba("con los dos apellidos y los nombres en tres columnas, reconoce a todos (también a los hermanos)", (await pc.inputValue("#nt-0-1")) === "6,5" && (await pc.inputValue(`#nt-0-${lista.length - 1}`)) === "5,5" && !/No encontré en la lista/.test(await pc.textContent("#inMsg")), await pc.textContent("#inMsg"));
await pc.click("[data-a=ev-cerrar]");
// Quien no se reconoce: se pregunta quién es, y nunca se le pone su nota a otra persona
const notaDe = (e) => pc.evaluate((nom) => { const f = [...document.querySelectorAll("#intranet form tr, #intranet form li")].find((x) => x.querySelector(".in-nota") && x.textContent.includes(nom)); return f ? f.querySelector(".in-nota").value : "(no está)"; }, e.nombre);
const pregunta = async (ruta) => { await pc.waitForSelector("#inXlsLista", { state: "attached" }); await pc.setInputFiles("#inXlsLista", ruta); await pc.waitForSelector(".in-vincular"); return pc.innerText(".in-vincular"); };
const uno = lista[3], [susApellidos] = uno.nombre.split(", "), hermano = `${susApellidos}, Ramiro`;
t = await pregunta(deExcel("hermano.csv", [["Estudiante", "Ecuaciones"], ...lista.map((e) => [e.nombre, "6,0"]), [hermano, "2,0"]]));
prueba("un hermano que ya no está en el curso: pregunta quién es, sin suponer nada", t.includes(`«${hermano}»`) && (await pc.inputValue(".in-vincular__sel")) === "" && /No reconocí a 1 estudiante/.test(t), t);
await pc.selectOption(".in-vincular__sel", "-"); await pc.click("[data-a=ev-seguir]"); await pc.waitForSelector("#nt-0-0"); t = await pc.textContent("#inMsg");
prueba("su nota no le cae a quien sí está", (await notaDe(uno)) === "6,0" && /Cargué 12 notas/.test(t) && !/No encontré/.test(t), [await notaDe(uno), t]);
await pc.click("[data-a=ev-cerrar]");
t = await pregunta(deExcel("sin-el-otro.csv", [["Estudiante", "Ecuaciones"], ...lista.filter((e) => e !== uno).map((e) => [e.nombre, "6,0"]), [hermano, "2,0"]]));
prueba("si el otro no viene en el archivo, dice a quién se parece, pero no lo deja marcado", t.includes(`¿Es «${uno.nombre}»? Se parecen, pero no son iguales.`) && (await pc.inputValue(".in-vincular__sel")) === "", t);
await foto(pc, "65-quien-es");
await pc.click("[data-a=ev-seguir]"); await pc.waitForSelector("#nt-0-0"); t = await pc.textContent("#inMsg");
prueba("si no se elige, queda sin nota y lo dice", (await notaDe(uno)) === "" && t.includes(`No encontré en la lista a: ${hermano}.`), [await notaDe(uno), t]);
await pc.click("[data-a=ev-cerrar]");
const conError = uno.nombre.replace(/(.)(.)$/, "$2$1"); t = await pregunta(deExcel("error.csv", [["Estudiante", "Ecuaciones"], ...lista.map((e) => [e === uno ? conError : e.nombre, e === uno ? "3,3" : "6,0"])]));
prueba("con un error al escribirlo, lo ofrece marcado para revisarlo", /parecido/.test(t) && (await pc.inputValue(".in-vincular__sel")) === uno.id, t);
await pc.click("[data-a=ev-seguir]"); await pc.waitForSelector("#nt-0-0"); prueba("y al seguir le pone su nota", (await notaDe(uno)) === "3,3", await notaDe(uno));
await pc.click("[data-a=ev-cerrar]"); await pc.waitForSelector("#inXlsLista", { state: "attached" });
await cargaNotas(deExcel("dos-veces.csv", [["Estudiante", "Ecuaciones"], ...lista.map((e) => [e.nombre, "6,0"]), [uno.nombre, "2,0"], [lista[4].nombre, "6,0"]])); t = await pc.textContent("#inMsg");
prueba("si alguien viene dos veces con notas distintas, no elige una: lo avisa", (await notaDe(uno)) === "" && t.includes(`${uno.nombre} viene más de una vez con notas distintas: le falta la nota, ponla a mano.`) && (await notaDe(lista[4])) === "6,0", [await notaDe(uno), t]);
await pc.click("[data-a=ev-cerrar]"); await pc.waitForSelector("#inXlsLista", { state: "attached" });
await cargaNotas(deExcel("primero-sin-nota.csv", [["N°", "Estudiante", "Puntaje", "Control de lectura"], ...lista.map((e, i) => [String(i + 1), e.nombre, String(20 + i), i ? "5,50" : "NSP"])]));
prueba("si a quien va primero le falta la nota, igual lee bien el título, y no confunde el puntaje con la nota", (await pc.inputValue("[name=titulo]")) === "Control de lectura" && (await pc.inputValue("#nt-0-0")) === "" && (await pc.inputValue("#nt-0-1")) === "5,5", [await pc.inputValue("[name=titulo]"), await pc.inputValue("#nt-0-1")]);
await pc.click("[data-a=ev-cerrar]"); await pc.waitForSelector("#inXlsLista", { state: "attached" });
// Una hoja por curso: la de otro curso trae más notas y a un hermano de alguien de aquí
await cargaNotas(libro("mis-cursos.xlsx", [["8° A", [["Estudiante", "Final", "Otra"], ...Array.from({ length: 20 }, (_, i) => [`${APELLIDOS[i % 10]}, ${["Ramiro", "Ximena"][i < 10 ? 0 : 1]}`, 2, 3])]], ["7° A", [["Estudiante", "Final"], ...lista.map((e) => [e.nombre, 6.5])]]])); t = await pc.textContent("#inMsg");
prueba("de un Excel con una hoja por curso, toma la de este curso", /Cargué 12 notas de «mis-cursos\.xlsx» \(hoja «7° A»\)/.test(t) && (await pc.inputValue("#nt-0-1")) === "6,5", t);
await pc.click("[data-a=ev-cerrar]");

console.log("Las páginas no dependen de nadie más");
const suelta = await equipo("visita", "");
for (const r of ["/", "/intranet/", "/app/", "/admin/", "/noticias"]) { await suelta.goto(origen + r); await suelta.waitForTimeout(150); }
prueba("ninguna le pide algo a otro sitio (ni letras a Google)", !afuera.size, [...afuera]);
const cod = (await api("/colegio/app/codigos", { sesion: adm, curso: C7 }))[1].estudiantes[0];
const fam = await equipo("familia", "", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await fam.addInitScript(() => Object.defineProperty(navigator, "serviceWorker", { value: { ready: new Promise(() => {}), register: () => new Promise(() => {}), addEventListener() {} } }));
await fam.goto(origen + "/app/"); await fam.waitForSelector("#apFormFamilia");
await fam.fill("[name=rut]", cod.rut); await fam.fill("[name=codigo]", cod.apo.codigo); await fam.click("#apFormFamilia button[type=submit]"); await fam.waitForSelector("#apTabs:not([hidden])");
const t0 = Date.now(); await fam.reload(); await fam.waitForSelector("#apTabs:not([hidden])"); const tardo = Date.now() - t0;
prueba("la app se muestra sin esperar a las notificaciones", tardo < 3000, tardo + " ms");

legible.probar(prueba);
prueba("sin errores de JavaScript en ninguna página", !errores.length, errores.slice(0, 6));
await navegador.close(); cerrar(); fs.rmSync(TEMPORAL, { recursive: true, force: true });
resumen();
