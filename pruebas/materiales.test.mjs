// Prueba del «Banco de materiales» con colegios inventados y un Google Drive de mentira: interruptores, conectar el Drive,
// subir archivos y enlaces, buscar, editar, esconder, borrar, lo que ven las familias (y lo que no pueden abrir), el límite
// del día, las fallas de Google y la separación entre colegios.   node pruebas/materiales.test.mjs
import fs from "node:fs";
import vm from "node:vm";
import { api, subir, bajar, entrar, env, w, sq, drives, crearBase, ASSETS, rutDe, NOMBRES, APELLIDOS, prueba, resumen, ORIGEN } from "./arnes.mjs";
import { crearDrive, pdfDePrueba, zipDePrueba } from "./drive-falso.mjs";

let s, j, b, r;
const cron = async (t = Date.UTC(2026, 11, 22, 15, 0), e = env) => { const ctx = { l: [], waitUntil(p) { this.l.push(p); } }; await w.scheduled({ scheduledTime: t }, e, ctx); await Promise.all(ctx.l); };
// Hace algo «ms» más adelante en el tiempo (adelanta el reloj completo y después lo devuelve)
const Reloj = Date, enElFuturo = async (ms, fn) => {
  globalThis.Date = class extends Reloj { constructor(...a) { if (a.length) super(...a); else super(Reloj.now() + ms); } static now() { return Reloj.now() + ms; } };
  try { return await fn(); } finally { globalThis.Date = Reloj; }
};
const uno = (sql, ...a) => sq.prepare(sql).get(...a);
const modulos = async (sesion, m, extra) => api("/colegio/guardar", { sesion, colegio: { modulos: { ...(await api("/config", null, extra))[1].modulos, ...m } } }, extra);
const LEN = "Lenguaje y Comunicación", MAT = "Matemática", ING = "Inglés", C7 = "7° básico A", C8 = "8° básico A";

console.log("Preparar un colegio");
const adm = await entrar("direccion@colegio-ejemplo.test");
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo del Valle", cursos: [{ nombre: C7, asignaturas: [LEN, MAT, ING] }, { nombre: C8, asignaturas: [LEN, MAT] }] } });
await api("/colegio/estudiantes/importar", { sesion: adm, guardar: true, filas: NOMBRES.slice(0, 20).map((n, i) => { const [a1, a2] = APELLIDOS[i % 10].split(" "); return { rut: rutDe(25000000 + i), nombre: `${a1} ${a2}, ${n}`, curso: i < 12 ? C7 : C8 }; }) });
await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: [
  { correo: "ana@colegio-ejemplo.test", nombre: "ANA PÉREZ PRUEBA", cursos: [C7], asignaturas: { [C7]: [LEN] } },
  { correo: "jorge@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: [C7, C8], asignaturas: { [C7]: [MAT], [C8]: [MAT] } },
  { correo: "sin@colegio-ejemplo.test", nombre: "Sofía Sin Subir", cursos: [C8], asignaturas: {} },
  { correo: "utp@colegio-ejemplo.test", nombre: "Paula UTP Prueba", cursos: [], directivo: true },
] });
const ana = await entrar("ana@colegio-ejemplo.test"), jorge = await entrar("jorge@colegio-ejemplo.test"), utp = await entrar("utp@colegio-ejemplo.test");
const familia = async (curso, i, rol = "apo", extra) => { const e = (await api("/colegio/app/codigos", { sesion: extra ? extra.adm : adm, curso }, extra))[1].estudiantes[i]; return { rut: e.rut, sesion: (await api("/familia/entrar", { rut: e.rut, codigo: e[rol].codigo }, extra))[1].sesion }; };
const fam7 = await familia(C7, 0), est7 = await familia(C7, 1, "est"), fam8 = await familia(C8, 0);
prueba("entran profesores, UTP, familias y una estudiante", !!(ana && jorge && utp && fam7.sesion && est7.sesion && fam8.sesion));

console.log("Dos interruptores, apagados al inicio");
const enlaceOk = { titulo: "Las fracciones en la vida diaria", tipo: "video", asignatura: MAT, cursos: [C7], descripcion: "Un video de 6 minutos.", enlace: "https://www.youtube.com/watch?v=abc123" };
[s, j] = await api("/curso/intranet", { sesion: ana });
prueba("la intranet dice que el banco está apagado", j.materiales === false && j.materialesFam === false, { m: j.materiales, f: j.materialesFam });
for (const p of ["", "/guardar", "/borrar", "/archivo"]) { [s, j] = await api("/curso/materiales" + p, { sesion: ana, ...enlaceOk }); prueba(`apagado: /curso/materiales${p} no responde`, s === 403 && j.apagada, j); }
[s, j] = await subir(ana, "x.y", pdfDePrueba("x"));
prueba("apagado: tampoco se sube un archivo", s === 403 && j.apagada, j);
[s, j] = await api("/familia/estudiante", { sesion: fam7.sesion });
prueba("apagado: la app no muestra materiales", j.ver.materiales === false && !("materiales" in j), j.ver);
[s, j] = await api("/familia/material", { sesion: fam7.sesion, id: "x" });
prueba("apagado: la app no abre materiales", s === 403, j);
await modulos(adm, { materiales: true });
[s, j] = await api("/curso/materiales", { sesion: ana });
prueba("encendido solo en la intranet: los profesores ven el banco, vacío", s === 200 && j.total === 0 && j.materiales.length === 0 && j.quedan === 40, j);
[s, j] = await api("/familia/estudiante", { sesion: fam7.sesion });
prueba("…y las familias todavía no", j.ver.materiales === false && !("materiales" in j), j.ver);

console.log("Sin Google Drive conectado");
prueba("el banco dice que aún no se pueden subir archivos", (await api("/curso/materiales", { sesion: ana }))[1].archivos === false);
[s, j] = await api("/curso/materiales/guardar", { sesion: ana, titulo: "Guía sin Drive", tipo: "guia", asignatura: LEN, cursos: [C7], archivo: { nombre: "guia.pdf", bytes: 900 } });
prueba("subir un archivo explica qué falta y qué hacer mientras tanto", s === 503 && /falta conectar el Google Drive/.test(j.error) && /enlace/.test(j.error), j);
[s, j] = await api("/curso/materiales/guardar", { sesion: jorge, ...enlaceOk });
prueba("un enlace se puede compartir igual", s === 200 && j.ok && j.id, j);
const idVideo = j.id;

console.log("Conectar el Google Drive del colegio");
for (const x of [ana, utp]) { [s, j] = await api("/colegio/materiales/drive", { sesion: x }); prueba("sin «Administración» no se ve ni se cambia la conexión", s === 403, j); }
[s, j] = await api("/colegio/materiales/drive/conectar", { sesion: adm, url: "https://script.google.com/macros/s/AKfycbDePrueba000/exec" });
prueba("no se conecta antes de copiar el código", s === 400 && /copia el código/.test(j.error), j);
[s, j] = await api("/colegio/materiales/drive/clave", { sesion: adm });
const clave = j.clave;
prueba("la intranet inventa la clave del script", /^[A-Za-z0-9_-]{36,44}$/.test(clave), clave);
prueba("…y es la misma al copiarlo de nuevo", (await api("/colegio/materiales/drive/clave", { sesion: adm }))[1].clave === clave);
const g = crearDrive({ clave }); drives.push(g);
[s, j] = await api("/colegio/materiales/drive/conectar", { sesion: adm, url: "https://otro-sitio.test/macros/s/AKfycbDePrueba000/exec" });
prueba("una dirección que no es de Google no se acepta", s === 400 && /script\.google\.com/.test(j.error), j);
[s, j] = await api("/colegio/materiales/drive/conectar", { sesion: adm, url: g.url.replace("/exec", "/dev") });
prueba("la dirección de prueba (/dev) avisa cuál usar", s === 400 && /\/exec/.test(j.error), j);
g.clave = "otra";
[s, j] = await api("/colegio/materiales/drive/conectar", { sesion: adm, url: g.url });
prueba("si la clave no coincide, dice cómo arreglarlo", s === 400 && /clave no coincide/.test(j.error), j);
g.clave = clave;
for (const [resp, que, busca] of [[() => new Response("<html><title>Iniciar sesión: Cuentas de Google</title></html>"), "si Google pide iniciar sesión", /Cualquier usuario/], [() => new Response("<div>Exception: Se requiere autorización para realizar esa acción. (línea 21, archivo \"Código\")</div>"), "si falta el permiso", /probar/], [() => new Response("no está", { status: 404 }), "si el script ya no existe", /404/]]) {
  g.script = resp; [s, j] = await api("/colegio/materiales/drive/conectar", { sesion: adm, url: g.url }); prueba(`${que}, lo explica`, s === 400 && busca.test(j.error), j);
}
g.script = null; g.proxima = [403, "accessNotConfigured", "Google Drive API has not been used in project 123 before or it is disabled."];
[s, j] = await api("/colegio/materiales/drive/conectar", { sesion: adm, url: g.url });
prueba("si falta activar la API de Drive, lo explica", s === 400 && /Drive API/.test(j.error) && /Servicios/.test(j.error), j);
prueba("ninguna de esas pruebas dejó algo conectado", (await api("/curso/materiales", { sesion: ana }))[1].archivos === false);
[s, j] = await api("/colegio/materiales/drive/conectar", { sesion: adm, url: g.url + "?x=1" });
prueba("conecta y muestra la cuenta, el espacio y la carpeta", s === 200 && j.ok && j.conectado && j.cuenta === "intranet@colegio-ejemplo.test" && j.espacio.total > 0 && /^https:\/\/drive\.google\.com\/drive\/folders\//.test(j.carpeta), j);
prueba("crea la carpeta «Banco de materiales»", g.vivos().join() === "Banco de materiales", g.vivos());
const secreto = JSON.stringify([sq.prepare("SELECT k, v FROM estado WHERE k LIKE 'drive%'").all(), (await api("/colegio/datos", { sesion: adm }))[1], (await api("/colegio/materiales/drive", { sesion: adm }))[1], (await api("/colegio/respaldo", { sesion: adm }))[1]]);
prueba("la clave y el permiso de Google no quedan a la vista (ni en la base, ni en la administración, ni en el respaldo)", !secreto.includes(clave) && ![...g.permisos].some((p) => secreto.includes(p)));

console.log("Subir un archivo");
const pdf = pdfDePrueba("Guía de comprensión lectora", ["1. Lee el cuento y responde."], 30000);
const guia = { titulo: "Guía de comprensión lectora: el cuento", tipo: "guia", asignatura: LEN, cursos: [C7], descripcion: "Preguntas de inferencia,\ncon espacio para responder.", archivo: { nombre: "guia 1.pdf", bytes: pdf.length } };
const sube = async (sesion, datos, bytes, extra) => { const [e, x] = await api("/curso/materiales/guardar", { sesion, ...datos, archivo: { nombre: "archivo.pdf", bytes: bytes.length, ...(datos.archivo || {}) } }, extra); return x.boleto ? subir(sesion, x.boleto, bytes, extra) : [e, x]; };
[s, j] = await api("/curso/materiales/guardar", { sesion: ana, ...guia });
prueba("primero se revisan los datos y se entrega un boleto para subirlo", s === 200 && j.ok && j.boleto && !j.id, j);
prueba("todavía no hay nada en la base ni en Drive", uno("SELECT COUNT(*) AS n FROM materiales").n === 1 && g.vivos().length === 1);
const boletoGuia = j.boleto;
[s, j] = await subir(ana, boletoGuia, pdf);
prueba("el archivo sube y el material queda en el banco", s === 200 && j.ok && j.id, j);
const idGuia = j.id;
prueba("queda en Drive ordenado por asignatura, con el título y quién lo hizo", g.vivos().includes(`Banco de materiales/${LEN}/Guía de comprensión lectora el cuento - Ana Pérez Prueba.pdf`), g.vivos());
const filaGuia = uno("SELECT * FROM materiales WHERE id = ?", idGuia);
prueba("en la base van solo los datos: el archivo no", filaGuia.bytes === pdf.length && filaGuia.drive.startsWith("drv") && JSON.stringify(filaGuia).length < 1500, JSON.stringify(filaGuia).length);
prueba("el archivo llegó entero", g.bytesDe(filaGuia.drive).equals ? g.bytesDe(filaGuia.drive).equals(pdf) : Buffer.from(g.bytesDe(filaGuia.drive)).equals(pdf));
[s, j] = await subir(ana, boletoGuia, pdf);
prueba("la misma subida repetida (se cortó la respuesta) no lo duplica", s === 200 && j.id === idGuia && uno("SELECT COUNT(*) AS n FROM materiales").n === 2 && g.vivos().length === 3, j);
[s, j] = await api("/curso/materiales/guardar", { sesion: ana, ...guia });
prueba("el mismo título de nuevo, al minuto, avisa", s === 409, j);
[s, j] = await api("/curso/materiales", { sesion: ana });
const enLista = j.materiales.find((m) => m.id === idGuia);
prueba("sale en la lista con sus datos", j.total === 2 && j.todo === 2 && j.mios === 1 && enLista.titulo === guia.titulo && enLista.autor === "Ana Pérez Prueba" && enLista.mio && enLista.ext === "pdf" && enLista.descripcion.includes("\n"), enLista);
prueba("a los demás profesores no les llega el correo de quien lo subió", !JSON.stringify((await api("/curso/materiales", { sesion: jorge }))[1]).includes("@"));
for (const [n, dat] of [["prueba.docx", zipDePrueba()], ["clase.pptx", zipDePrueba()], ["notas.ods", zipDePrueba("mimetype")], ["antiguo.doc", Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.alloc(600)])], ["afiche.PNG", Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(50)])], ["foto.jpeg", Buffer.concat([Buffer.from("ffd8ffe0", "hex"), Buffer.alloc(50)])]]) {
  [s, j] = await sube(jorge, { titulo: "Tipo " + n, tipo: "otro", asignatura: "General", cursos: [C8], soloProfes: true, archivo: { nombre: n } }, dat);
  prueba(`se puede subir ${n}`, s === 200 && j.ok, j);
}
prueba("lo que no es de una asignatura va en la carpeta «General»", g.vivos().includes("Banco de materiales/General/Tipo clase.pptx - Jorge Matemática Prueba.pptx"), g.vivos());
[s, j] = await sube(jorge, { titulo: "🎉 ¿Qué es un ángulo? 📐", tipo: "resumen", asignatura: MAT, cursos: [C7, C8] }, pdf);
prueba("un título con emojis y signos no molesta", s === 200 && j.ok, j);
const idEmoji = j.id;

console.log("Lo que no se puede subir");
const malo = async (que, datos, bytes, estado, busca) => { const antes = [uno("SELECT COUNT(*) AS n FROM materiales").n, g.vivos().length]; const [e, x] = bytes ? await sube(ana, { ...guia, titulo: "No debería quedar", ...datos }, bytes) : await api("/curso/materiales/guardar", { sesion: ana, ...guia, titulo: "No debería quedar", ...datos });
  prueba(que, e === estado && busca.test(x.error) && uno("SELECT COUNT(*) AS n FROM materiales").n === antes[0] && g.vivos().length === antes[1], [e, x]); };
await malo("un programa (.exe) no entra", { archivo: { nombre: "juego.exe", bytes: 500 } }, null, 400, /Sirven PDF, Word/);
await malo("un Word con macros (.docm) no entra", { archivo: { nombre: "guia.docm", bytes: 500 } }, null, 400, /Sirven PDF, Word/);
await malo("un programa disfrazado de PDF no entra", { archivo: { nombre: "guia.pdf" } }, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(900)]), 400, /no es de verdad un \.pdf/);
await malo("más de 20 MB no entra", { archivo: { nombre: "video.pdf", bytes: 20 * 1024 * 1024 + 1 } }, null, 413, /20 MB/);
await malo("un archivo vacío no entra", { archivo: { nombre: "nada.pdf", bytes: 0 } }, null, 400, /vacío/);
await malo("sin título no se guarda", { titulo: " a " }, null, 400, /título/);
await malo("sin curso no se guarda", { cursos: [] }, null, 400, /curso/);
await malo("un curso que no existe no se guarda", { cursos: ["9° básico Z"] }, null, 400, /curso/);
await malo("una asignatura que no es de esos cursos no se guarda", { cursos: [C8], asignatura: ING }, null, 400, /Inglés no está entre/);
await malo("un tipo inventado no se guarda", { tipo: "constructor" }, null, 400, /tipo/);
for (const [l, que] of [["http://www.youtube.com/x", "sin https"], ["javascript:alert(1)", "con javascript"], ["data:text/html,hola", "con data:"], ["https://ana:clave@sitio.cl/x", "con usuario y clave"], ["https://intranet-interna/x", "sin dominio"], ["www.youtube.com", "sin https://"], ["", "vacío"]]) {
  [s, j] = await api("/curso/materiales/guardar", { sesion: ana, ...enlaceOk, titulo: "Enlace malo", enlace: l }); prueba(`un enlace ${que} no se acepta`, s === 400 && /enlace/.test(j.error), j);
}
const pedirBoleto = async (sesion, datos = {}) => (await api("/curso/materiales/guardar", { sesion, ...guia, titulo: "Boletos " + Math.random(), ...datos }))[1].boleto;
let bol = await pedirBoleto(ana);
[s, j] = await subir(jorge, bol, pdf); prueba("el boleto de una persona no le sirve a otra", s === 400, j);
[s, j] = await subir(ana, bol.replace(/^./, (c) => (c === "e" ? "f" : "e")), pdf); prueba("un boleto cambiado no sirve", s === 400, j);
[s, j] = await subir(ana, "", pdf); prueba("sin boleto no se sube nada", s === 400, j);
[s, j] = await subir("inventada", bol, pdf); prueba("sin sesión no se sube nada", s === 401 && j.salir, j);
[s, j] = await subir(ana, bol, pdf, { largo: 100 }); prueba("si el tamaño no es el que dijo, no se sube", s === 400 && /incompleto/.test(j.error), j);
[s, j] = await subir(ana, bol, pdf.subarray(0, 2000)); prueba("si el archivo llega cortado, no queda", s === 502 && /Se cortó/.test(j.error), j);
[s, j] = await enElFuturo(31 * 60e3, () => subir(ana, bol, pdf)); prueba("un boleto de hace media hora ya no sirve", s === 400 && /venció/.test(j.error), j);
prueba("nada de eso gastó el cupo del día (1 material de Ana)", (await api("/curso/materiales", { sesion: ana }))[1].quedan === 39, (await api("/curso/materiales", { sesion: ana }))[1].quedan);

console.log("Buscar y filtrar");
const busca = async (o, quien = ana) => (await api("/curso/materiales", { sesion: quien, ...o }))[1];
prueba("busca sin tildes ni mayúsculas, en el título y la descripción", (await busca({ buscar: "COMPRENSION inferencia" })).materiales.map((m) => m.id).join() === idGuia);
prueba("busca por quien lo subió", (await busca({ buscar: "perez" })).total === 1);
prueba("busca por el tipo y el curso escritos", (await busca({ buscar: "guia 7º básico" })).total === 1, await busca({ buscar: "guia 7º básico" }));
prueba("los signos raros no rompen la búsqueda", (await busca({ buscar: "100% _ ' \" --" })).total === 0);
prueba("filtra por curso", (await busca({ curso: C8 })).total === 7 && (await busca({ curso: C7 })).total === 3, [(await busca({ curso: C8 })).total, (await busca({ curso: C7 })).total]);
prueba("filtra por asignatura y tipo", (await busca({ asignatura: MAT, tipo: "video" })).materiales[0].id === idVideo && (await busca({ asignatura: MAT })).total === 2);
prueba("«Mis materiales»", (await busca({ mios: true })).total === 1 && (await busca({ mios: true }, jorge)).total === 8);
prueba("la lista de asignaturas deja «General» al final", (await busca({})).asignaturas.join("|") === `${LEN}|${MAT}|General`, (await busca({})).asignaturas);

console.log("Descargar desde la intranet");
[s, j] = await api("/curso/materiales/archivo", { sesion: jorge, id: idGuia });
prueba("cualquier profesor pide el archivo y recibe un enlace corto", s === 200 && j.url.startsWith("/archivo/"), j);
const urlGuia = j.url;
b = await bajar(urlGuia);
prueba("el archivo baja igual al que se subió", b.estado === 200 && b.bytes.equals(pdf), [b.estado, b.bytes.length]);
prueba("baja como archivo, con su nombre", /^attachment; filename="Guia de comprension lectora el cuento\.pdf"; filename\*=UTF-8''Gu%C3%ADa%20de%20comprensi%C3%B3n/.test(b.h.get("Content-Disposition")) && b.h.get("Content-Type") === "application/pdf", b.h.get("Content-Disposition"));
prueba("no queda guardado en el camino ni se ejecuta nada", b.h.get("Cache-Control").includes("no-store") && b.h.get("X-Content-Type-Options") === "nosniff" && /sandbox/.test(b.h.get("Content-Security-Policy")));
const dentro = Buffer.from(urlGuia.split("/")[2].split(".")[0], "base64url").toString();
prueba("el enlace no lleva nombres, correos ni RUT", !/@|ana|jorge|\d{7}-/i.test(dentro), dentro);
b = await bajar(urlGuia, { metodo: "HEAD" }); prueba("HEAD responde el tamaño", b.estado === 200 && b.bytes.length === 0 && b.h.get("Content-Length") === String(pdf.length));
b = await bajar(urlGuia, { headers: { Range: "bytes=0-99" } }); prueba("se puede bajar por partes (celulares)", b.estado === 206 && b.bytes.equals(pdf.subarray(0, 100)) && b.h.get("Content-Range") === `bytes 0-99/${pdf.length}`, b.h.get("Content-Range"));
b = await bajar(urlGuia.replace("/archivo/e", "/archivo/f")); prueba("un enlace cambiado no abre nada", b.estado === 410);
b = await bajar("/archivo/hola/x.pdf"); prueba("un enlace inventado no abre nada", b.estado === 410 && /venció/.test(b.bytes.toString()));
b = await enElFuturo(11 * 60e3, () => bajar(urlGuia)); prueba("a los 10 minutos el enlace vence", b.estado === 410);
[s, j] = await api("/curso/materiales/archivo", { sesion: jorge, id: idEmoji }); b = await bajar(j.url);
prueba("el de los emojis también baja", b.estado === 200 && b.bytes.equals(pdf), b.estado);
[s, j] = await api("/curso/materiales/archivo", { sesion: jorge, id: idVideo }); prueba("un enlace no tiene archivo que bajar", s === 400, j);

console.log("Editar: solo quien lo subió");
for (const [quien, sesion] of [["otro profesor", jorge], ["la administración", adm]]) {
  [s, j] = await api("/curso/materiales/guardar", { sesion, id: idGuia, ...guia, archivo: undefined, titulo: "Cambiado por otro" }); prueba(`${quien} no puede editarlo`, s === 403 && /Ana Pérez Prueba/.test(j.error), j);
  [s, j] = await api("/curso/materiales/borrar", { sesion, id: idGuia }); prueba(`${quien} no puede borrarlo desde el banco`, s === 403, j);
}
prueba("sigue igual", uno("SELECT titulo FROM materiales WHERE id = ?", idGuia).titulo === guia.titulo);
[s, j] = await api("/curso/materiales/guardar", { sesion: ana, id: idGuia, ...guia, archivo: undefined, titulo: "Guía 1: el cuento", asignatura: ING, descripcion: "" });
prueba("quien lo subió cambia título y asignatura", s === 200 && j.ok, j);
prueba("en Drive cambia de nombre y de carpeta, sin duplicarse", g.vivos().includes("Banco de materiales/Inglés/Guía 1 el cuento - Ana Pérez Prueba.pdf") && !g.vivos().some((x) => x.includes("comprensión")), g.vivos());
prueba("la versión anterior queda en el historial", uno("SELECT COUNT(*) AS n FROM historial_docente WHERE tabla = 'materiales' AND clave = ?", idGuia).n === 1);
const pdf2 = pdfDePrueba("Guía corregida", [], 5000), driveAntes = uno("SELECT drive FROM materiales WHERE id = ?", idGuia).drive;
[s, j] = await sube(ana, { ...guia, id: idGuia, titulo: "Guía 1: el cuento", archivo: { nombre: "guia corregida.pdf" } }, pdf2);
prueba("puede reemplazar el archivo", s === 200 && j.id === idGuia, j);
[s, j] = await api("/curso/materiales/archivo", { sesion: jorge, id: idGuia }); b = await bajar(j.url);
prueba("ahora baja el nuevo, y el anterior va a la papelera de Drive", b.bytes.equals(pdf2) && g.archivos.get(driveAntes).trashed === true, b.bytes.length);
prueba("reemplazar no gasta el cupo de materiales nuevos", (await busca({})).quedan === 39, (await busca({})).quedan);
[s, j] = await api("/curso/materiales/guardar", { sesion: jorge, id: idVideo, ...enlaceOk, archivo: { nombre: "x.pdf", bytes: 500 } }); prueba("un enlace no se convierte en archivo", s === 400, j);
[s, j] = await api("/curso/materiales/guardar", { sesion: jorge, id: idVideo, ...enlaceOk, enlace: "https://youtu.be/otro456" }); prueba("se puede cambiar un enlace", s === 200 && uno("SELECT enlace FROM materiales WHERE id = ?", idVideo).enlace === "https://youtu.be/otro456", j);

console.log("Familias y estudiantes: solo lo de su curso");
[s, j] = await sube(jorge, { titulo: "Solucionario de la prueba", tipo: "otro", asignatura: MAT, cursos: [C7], soloProfes: true }, pdf); const idPauta = j.id;
[s, j] = await sube(jorge, { titulo: "Ejercicios de 8°", tipo: "ejercicios", asignatura: MAT, cursos: [C8] }, pdf); const id8 = j.id;
[s, j] = await sube(jorge, { titulo: "Guía que se va a esconder", tipo: "guia", asignatura: MAT, cursos: [C7] }, pdf); const idEsc = j.id;
[s, j] = await api("/familia/material", { sesion: fam7.sesion, id: idGuia }); prueba("con el interruptor de las familias apagado, no se abre ni sabiendo el código", s === 403, j);
await modulos(adm, { appMateriales: true });
const deFam = async (f) => (await api("/familia/estudiante", { sesion: f.sesion }))[1].materiales;
let m7 = await deFam(fam7), m8 = await deFam(fam8);
const ids = (m) => m.asignaturas.flatMap((a) => a.materiales.map((x) => x.id));
prueba("la familia ve los materiales de su curso, por asignatura", m7.asignaturas.map((a) => a.nombre).join("|") === `${LEN}|${MAT}` && ids(m7).includes(idGuia) && ids(m7).includes(idVideo), m7.asignaturas.map((a) => [a.nombre, a.materiales.length]));
prueba("los más nuevos van primero", m7.asignaturas[1].materiales.map((x) => x.t).every((t, i, l) => !i || l[i - 1] >= t));
prueba("no le llegan los de otro curso", !ids(m7).includes(id8) && ids(m8).includes(id8) && !ids(m8).includes(idGuia));
prueba("no le llegan los «Solo para profesores»", !ids(m7).includes(idPauta) && !ids(m8).some((i) => uno("SELECT solo_profes AS s FROM materiales WHERE id = ?", i).s));
prueba("no le llega nada de más (ni correos, ni códigos de Drive, ni si es solo para profesores)", !/@|drv\d|solo|oculto|vistas/i.test(JSON.stringify(m7)), JSON.stringify(m7).slice(0, 200));
const abre = async (f, id) => api("/familia/material", { sesion: f.sesion, id });
[s, j] = await abre(fam7, idGuia); prueba("abre el de su curso", s === 200 && j.url, j); const urlFam = j.url;
b = await bajar(urlFam); prueba("…y baja entero", b.estado === 200 && b.bytes.equals(pdf2), b.estado);
prueba("el enlace de la familia no lleva su RUT ni su nombre", !Buffer.from(urlFam.split("/")[2].split(".")[0], "base64url").toString().includes(fam7.rut.slice(0, 8)));
[s, j] = await abre(est7, idVideo); prueba("la estudiante abre un enlace", s === 200 && j.enlace === "https://youtu.be/otro456", j);
await abre(est7, idGuia); await abre(fam7, idVideo);
prueba("se cuenta cada vez que se abre", uno("SELECT vistas FROM materiales WHERE id = ?", idGuia).vistas === 2 && uno("SELECT vistas FROM materiales WHERE id = ?", idVideo).vistas === 2, [uno("SELECT vistas FROM materiales WHERE id = ?", idGuia), uno("SELECT vistas FROM materiales WHERE id = ?", idVideo)]);
const noHay = await abre(fam7, "no-existe-000");
for (const [que, f, id] of [["uno de otro curso", fam7, id8], ["un «Solo para profesores»", fam7, idPauta], ["uno de 7° desde 8°", fam8, idGuia], ["un «Solo para profesores», siendo estudiante", est7, idPauta]]) {
  [s, j] = await abre(f, id); prueba(`no puede abrir ${que} (y la respuesta es la misma que si no existiera)`, s === 404 && j.error === noHay[1].error && !j.url, [s, j]);
}
prueba("esos intentos no cuentan como aperturas", uno("SELECT vistas FROM materiales WHERE id = ?", id8).vistas === 0 && uno("SELECT vistas FROM materiales WHERE id = ?", idPauta).vistas === 0);
[s, j] = await api("/curso/materiales", { sesion: fam7.sesion }); prueba("la sesión de la app no sirve en la intranet", s === 401, j);
[s, j] = await api("/panel/materiales", { sesion: fam7.sesion }); prueba("…ni en el panel", s === 401, j);
[s, j] = await subir(fam7.sesion, bol, pdf); prueba("…ni para subir", s === 401, j);
[s, j] = await api("/familia/material", { sesion: ana, id: idPauta }); prueba("la sesión de un profesor no sirve en la app", s === 401, j);

console.log("Panel de UTP y dirección");
for (const p of ["", "/ocultar", "/borrar", "/archivo"]) { [s, j] = await api("/panel/materiales" + p, { sesion: jorge, id: idGuia, ocultar: true }); prueba(`un profesor no entra a /panel/materiales${p}`, s === 403, j); }
[s, j] = await api("/panel/materiales", { sesion: utp });
prueba("UTP ve todo lo subido", s === 200 && j.total === uno("SELECT COUNT(*) AS n FROM materiales").n && j.materiales.some((m) => m.id === idPauta), j.total);
const filaP = (n) => j.profesores.find((p) => p.nombre.startsWith(n));
prueba("ve cuánto ha subido cada profesor, también los que llevan 0", filaP("Ana").n === 1 && filaP("Jorge").n === 11 && filaP("Sofía").n === 0 && filaP("Sofía").ultimo === 0, j.profesores);
prueba("no aparecen las cuentas de dirección sin cursos", !filaP("Paula") && !filaP("Dirección"), j.profesores.map((p) => p.nombre));
prueba("ve cuántas veces lo abrieron las familias", filaP("Ana").vistas === 2 && j.materiales.find((m) => m.id === idGuia).vistas === 2);
prueba("filtra por profesor", (await api("/panel/materiales", { sesion: utp, profesor: "ana@colegio-ejemplo.test" }))[1].total === 1);
prueba("filtra los «Solo para profesores»", (await api("/panel/materiales", { sesion: utp, ver: "profes" }))[1].total === 7);
[s, j] = await api("/panel/materiales/archivo", { sesion: utp, id: idPauta }); b = await bajar(j.url); prueba("descarga cualquiera", b.estado === 200 && b.bytes.equals(pdf), b.estado);
[s, j] = await abre(fam7, idEsc); const urlEsc = j.url; prueba("antes de esconderlo, la familia lo abre", (await bajar(urlEsc)).estado === 200);
const urlProfe = (await api("/curso/materiales/archivo", { sesion: ana, id: idEsc }))[1].url;
[s, j] = await api("/panel/materiales/ocultar", { sesion: utp, id: idEsc, ocultar: true }); prueba("UTP lo esconde", s === 200 && j.ok, j);
prueba("escondido: la familia ya no lo ve ni lo abre", !ids(await deFam(fam7)).includes(idEsc) && (await abre(fam7, idEsc))[0] === 404);
prueba("escondido: los enlaces que ya se habían entregado dejan de servir", (await bajar(urlEsc)).estado === 404 && (await bajar(urlProfe)).estado === 404);
prueba("escondido: los demás profesores no lo ven ni lo bajan", !(await busca({})).materiales.some((m) => m.id === idEsc) && (await api("/curso/materiales/archivo", { sesion: ana, id: idEsc }))[0] === 404);
j = (await busca({ mios: true }, jorge)).materiales.find((m) => m.id === idEsc); prueba("escondido: quien lo subió lo sigue viendo, marcado", j && j.oculto === true, j);
prueba("el panel los filtra y dice quién lo escondió", (await api("/panel/materiales", { sesion: utp, ver: "ocultos" }))[1].materiales[0].ocultoPor === "Paula UTP Prueba");
const tAntes = uno("SELECT t FROM materiales_curso WHERE material = ?", idEsc).t;
[s, j] = await enElFuturo(5000, () => api("/panel/materiales/ocultar", { sesion: utp, id: idEsc, ocultar: false }));
prueba("al mostrarlo de nuevo, vuelve para la familia como nuevo", ids(await deFam(fam7)).includes(idEsc) && uno("SELECT t FROM materiales_curso WHERE material = ?", idEsc).t > tAntes);
const dEsc = uno("SELECT drive FROM materiales WHERE id = ?", idEsc).drive;
[s, j] = await api("/panel/materiales/borrar", { sesion: utp, id: idEsc });
prueba("UTP lo borra: sale de la base y el archivo sale del Drive (a la papelera)", s === 200 && !uno("SELECT 1 FROM materiales WHERE id = ?", idEsc) && !uno("SELECT 1 FROM materiales_curso WHERE material = ?", idEsc) && g.archivos.get(dEsc).trashed === true && uno("SELECT COUNT(*) AS n FROM drive_pendientes").n === 0, j);
prueba("cada cosa que hizo UTP queda registrada", ["material escondido", "material a la vista", "material borrado"].every((a) => uno("SELECT 1 FROM registro_admin WHERE accion = ? AND correo = 'utp@colegio-ejemplo.test'", a)));
await modulos(adm, { materiales: false, appMateriales: false });
prueba("con los dos interruptores apagados, el panel igual sirve para revisar", (await api("/panel/materiales", { sesion: utp }))[0] === 200);
await modulos(adm, { materiales: true, appMateriales: true });

console.log("De «Solo para profesores» a visible");
[s, j] = await enElFuturo(9000, () => api("/curso/materiales/guardar", { sesion: jorge, id: idPauta, titulo: "Pauta que ahora se comparte", tipo: "otro", asignatura: MAT, cursos: [C7, C8], soloProfes: false }));
m7 = await deFam(fam7);
prueba("al quitar «Solo para profesores», la familia lo ve, y como nuevo", s === 200 && m7.asignaturas[1].materiales[0].id === idPauta && ids(await deFam(fam8)).includes(idPauta), m7.asignaturas[1].materiales.map((x) => x.titulo));
[s, j] = await api("/curso/materiales/guardar", { sesion: jorge, id: idPauta, titulo: "Pauta que ahora se comparte", tipo: "otro", asignatura: MAT, cursos: [C8], soloProfes: false });
prueba("al sacar un curso, ese curso deja de verlo", !ids(await deFam(fam7)).includes(idPauta) && (await abre(fam7, idPauta))[0] === 404 && ids(await deFam(fam8)).includes(idPauta));

console.log("Límite de 40 al día");
for (let i = uno("SELECT fallos FROM intentos WHERE ip LIKE 'mat|jorge%'").fallos; i < 38; i++) await api("/curso/materiales/guardar", { sesion: jorge, ...enlaceOk, titulo: "Enlace " + i });
const dos = await Promise.all([1, 2, 3].map((i) => sube(jorge, { titulo: "A la vez " + i, tipo: "guia", asignatura: MAT, cursos: [C8] }, pdf)));
prueba("tres subidas a la vez con 2 cupos: entran 2", dos.filter(([e]) => e === 200).length === 2 && dos.filter(([e]) => e === 429).length === 1, dos.map(([e]) => e));
[s, j] = await api("/curso/materiales/guardar", { sesion: jorge, ...enlaceOk, titulo: "El número 41" }); prueba("el 41 no entra, y dice por qué", s === 429 && /40 materiales/.test(j.error), j);
prueba("quedan 0 por hoy", (await busca({}, jorge)).quedan === 0);
const idBorra = (await busca({ mios: true, buscar: "Enlace 20" }, jorge)).materiales[0].id;
[s, j] = await api("/curso/materiales/borrar", { sesion: jorge, id: idBorra }); prueba("quien lo subió lo puede borrar", s === 200 && !uno("SELECT 1 FROM materiales WHERE id = ?", idBorra), j);
prueba("borrar no devuelve el cupo", (await api("/curso/materiales/guardar", { sesion: jorge, ...enlaceOk, titulo: "Otra vez" }))[0] === 429);
prueba("a los demás no les afecta", (await busca({})).quedan === 39);
[s, j] = await enElFuturo(24 * 3600e3, () => api("/curso/materiales/guardar", { sesion: jorge, ...enlaceOk, titulo: "Al día siguiente" })); prueba("al día siguiente se puede de nuevo", s === 200, j);
await enElFuturo(24 * 3600e3, async () => { for (let i = 0; i < 3; i++) await api("/curso/materiales/guardar", { sesion: jorge, ...enlaceOk, titulo: "Del día siguiente " + i }); });
j = await busca({}); const j2 = await busca({ pagina: 1 });
prueba("la lista viene de a 40", j.materiales.length === 40 && j.mas === true && j2.materiales.length === j.total - 40 && !j2.mas && !j2.materiales.some((m) => j.materiales.some((x) => x.id === m.id)), [j.total, j2.materiales.length]);

console.log("Cuando Google falla");
g.vencer(); let guiones = g.llamadas.filter((l) => l === "POST script").length;
[s, j] = await sube(ana, { titulo: "Con el permiso vencido", tipo: "guia", asignatura: LEN, cursos: [C7] }, pdf);
prueba("si el permiso venció, se pide otro solo y sigue", s === 200 && j.ok && g.llamadas.filter((l) => l === "POST script").length === guiones + 1, j);
const idF = j.id; guiones = g.llamadas.filter((l) => l === "POST script").length; await bajar((await api("/curso/materiales/archivo", { sesion: ana, id: idF }))[1].url);
prueba("…y no se pide uno cada vez", g.llamadas.filter((l) => l === "POST script").length === guiones);
const cupo = async () => (await busca({})).quedan, antes = await cupo();
g.lleno = true; [s, j] = await sube(ana, { titulo: "Drive lleno", tipo: "guia", asignatura: LEN, cursos: [C7] }, pdf); g.lleno = false;
prueba("Drive lleno: dice qué hacer", s === 507 && /lleno/.test(j.error) && /enlace/.test(j.error), j);
g.corta = true; [s, j] = await sube(ana, { titulo: "Se corta", tipo: "guia", asignatura: LEN, cursos: [C7] }, pdf); g.corta = false;
prueba("se corta la subida: lo dice y no queda nada a medias", s === 502 && /Se cortó/.test(j.error) && !uno("SELECT 1 FROM materiales WHERE titulo = 'Se corta'"), j);
prueba("lo que falló no gasta cupo", (await cupo()) === antes, [await cupo(), antes]);
[s, j] = await api("/colegio/materiales/drive", { sesion: adm }); prueba("la administración ve la causa del último problema", j.error && /lleno/.test(j.error.causa), j.error);
[s, j] = await api("/colegio/datos", { sesion: adm }); prueba("…y el inicio de la administración sabe que algo falla", j.driveListo === true && j.driveError === true, [j.driveListo, j.driveError]);
[s, j] = await api("/estado"); prueba("…y también el estado que revisa quien instala", j.drive === "error" && j.materiales === true, j);
g.caida = true;
[s, j] = await api("/curso/materiales/archivo", { sesion: ana, id: idF }); prueba("Google caído: el profesor ve un mensaje simple", s === 502 && /Google Drive/.test(j.error) && !/fetch/.test(j.error), j);
[s, j] = await abre(fam7, idF); prueba("Google caído: la familia también, y no cuenta como abierto", s === 502 && uno("SELECT vistas FROM materiales WHERE id = ?", idF).vistas === 0, j);
const dF = uno("SELECT drive FROM materiales WHERE id = ?", idF).drive;
[s, j] = await api("/curso/materiales/borrar", { sesion: ana, id: idF }); prueba("Google caído: igual se borra del banco", s === 200 && !uno("SELECT 1 FROM materiales WHERE id = ?", idF), j);
prueba("…y el archivo queda anotado para borrarlo después", uno("SELECT accion FROM drive_pendientes WHERE drive = ?", dF).accion === "borrar" && g.archivos.get(dF).trashed === false);
g.caida = false; await cron(); prueba("todavía no (espera un poco antes de insistir)", g.archivos.get(dF).trashed === false);
await enElFuturo(3 * 60e3, () => cron()); prueba("a los minutos se borra solo del Drive", g.archivos.get(dF).trashed === true && uno("SELECT COUNT(*) AS n FROM drive_pendientes").n === 0);
await api("/colegio/materiales/drive", { sesion: adm, probar: true });
prueba("al probar la conexión y salir bien, se olvida el problema", (await api("/colegio/materiales/drive", { sesion: adm }))[1].error === null);
[s, j] = await sube(ana, { titulo: "Borrado a mano", tipo: "guia", asignatura: LEN, cursos: [C7] }, pdf); const idMano = j.id; g.archivos.get(uno("SELECT drive FROM materiales WHERE id = ?", idMano).drive).trashed = true;
[s, j] = await abre(fam7, idMano); prueba("si alguien lo botó a mano en Drive, se explica", s === 404 && /ya no está en el Google Drive/.test(j.error), j);
[s, j] = await api("/colegio/materiales/drive", { sesion: adm }); prueba("…y la administración sabe cuál es y cómo recuperarlo", /«Borrado a mano»/.test(j.error.causa) && /papelera/.test(j.error.causa), j.error);
const raiz = [...g.archivos.values()].find((a) => a.name === "Banco de materiales"); raiz.trashed = true;
[s, j] = await sube(ana, { titulo: "Después de botar la carpeta", tipo: "guia", asignatura: LEN, cursos: [C7] }, pdf);
prueba("si botan la carpeta completa, se crea otra", s === 200 && g.vivos().includes(`Banco de materiales/${LEN}/Después de botar la carpeta - Ana Pérez Prueba.pdf`), g.vivos());
raiz.trashed = false;
const nuevas = await Promise.all([1, 2].map((i) => sube(ana, { titulo: "Carpeta nueva " + i, tipo: "guia", asignatura: ING, cursos: [C7] }, pdf)));
prueba("dos subidas a la vez de una asignatura sin carpeta dejan una sola carpeta", nuevas.every(([e]) => e === 200) && new Set(sq.prepare("SELECT drive FROM materiales WHERE titulo LIKE 'Carpeta nueva%'").all().map((x) => g.archivos.get(x.drive).parents[0])).size === 1);

console.log("Respaldo");
[s, j] = await api("/colegio/respaldo", { sesion: adm });
prueba("el respaldo completo trae los datos de los materiales", j.materiales.length === uno("SELECT COUNT(*) AS n FROM materiales").n && j.materiales[0].drive !== undefined && !("busca" in j.materiales[0]), j.materiales && j.materiales.length);
sq.exec("DELETE FROM respaldo_diario; DELETE FROM estado WHERE k = 'respaldo_diario'");
for (let i = 0; i < 4; i++) await cron(Date.UTC(2026, 11, 22, 6, 10 + i));
const partes = sq.prepare("SELECT parte, datos FROM respaldo_diario WHERE parte LIKE 'materiales|%'").all();
prueba("la copia de las 3 AM también", partes.length === 1 && JSON.parse(partes[0].datos).length === uno("SELECT COUNT(*) AS n FROM materiales").n, partes.map((p) => p.parte));

console.log("Profesor que se va, servicio suspendido y plan sin app");
await api("/colegio/profesores/borrar", { sesion: adm, correo: "ana@colegio-ejemplo.test" });
[s, j] = await api("/panel/materiales", { sesion: utp });
prueba("si un profesor deja el colegio, sus materiales quedan", j.profesores.find((p) => p.correo === "ana@colegio-ejemplo.test").salio === true && j.materiales.some((m) => m.autor === "Ana Pérez Prueba"));
const urlS = (await api("/panel/materiales/archivo", { sesion: utp, id: id8 }))[1].url;
env.SUSPENDIDO = "1";
prueba("suspendido: no se bajan archivos ni con un enlace vigente", (await bajar(urlS)).estado === 503);
prueba("suspendido: tampoco se suben", (await subir(jorge, bol, pdf))[0] === 503);
delete env.SUSPENDIDO; env.PLAN = "intranet"; await api("/colegio/datos", { sesion: adm });
prueba("plan «intranet»: el banco sirve en la intranet y no en la app", (await api("/curso/materiales", { sesion: jorge }))[0] === 200 && (await abre(fam7, idGuia))[0] === 403 && (await api("/config"))[1].modulos.appMateriales === false);
delete env.PLAN; await api("/colegio/datos", { sesion: adm });

console.log("Otro colegio: todo separado");
const base2 = crearBase(), { default: w2 } = await import("../servidor/worker.js?colegio=2");
const env2 = { ...env, DB: base2.DB, ASSETS, ADMIN_CORREO: "direccion@otro-colegio.test", COLEGIO_NOMBRE: "Otro Colegio", DRIVE_URL: "https://script.google.com/macros/s/AKfycbOtroColegio/exec", DRIVE_CLAVE: "clave-del-instalador-2" };
const en2 = { en: { w: w2, env: env2 } }, g2 = crearDrive({ url: env2.DRIVE_URL, clave: env2.DRIVE_CLAVE, cuenta: "drive@otro-colegio.test" }); drives.push(g2);
const adm2 = await entrar("direccion@otro-colegio.test", undefined, en2);
await api("/colegio/guardar", { sesion: adm2, colegio: { cursos: [{ nombre: C7, asignaturas: [LEN, MAT, ING] }] } }, en2);
await modulos(adm2, { materiales: true, appMateriales: true }, en2);
[s, j] = await api("/curso/materiales", { sesion: adm2 }, en2); prueba("el otro colegio parte con su banco vacío", s === 200 && j.todo === 0 && j.asignaturas.length === 0, j);
prueba("con DRIVE_URL y DRIVE_CLAVE (instalador) queda conectado sin pasar por la administración", j.archivos === true && (await api("/estado", null, en2))[1].drive === true);
{
  const sin = { ...env2, DRIVE_URL: "", DRIVE_CLAVE: "" };
  [s, j] = await api("/estado", null, { en: { w: w2, env: sin } }); prueba("encendido y sin Drive: el estado lo dice", j.materiales === true && j.drive === false, j);
}
[s, j] = await sube(adm2, { titulo: "Guía del otro colegio", tipo: "guia", asignatura: MAT, cursos: [C7] }, pdf, en2);
prueba("sus archivos van a su propio Drive", s === 200 && g2.vivos().length === 3 && !g.vivos().some((x) => x.includes("otro colegio")), g2.vivos()); const id2 = j.id;
[s, j] = await api("/curso/materiales", { sesion: jorge }, en2); prueba("una sesión de un colegio no sirve en el otro", s === 401, j);
[s, j] = await api("/panel/materiales/archivo", { sesion: adm2, id: id8 }, en2); prueba("un material de un colegio no existe en el otro", s === 404, j);
[s, j] = await api("/panel/materiales/archivo", { sesion: adm, id: id2 }); prueba("…y al revés", s === 404, j);
const url8 = (await api("/panel/materiales/archivo", { sesion: utp, id: id8 }))[1].url;
prueba("un enlace firmado por un colegio no abre nada en el otro", (await bajar(url8)).estado === 200 && (await bajar(url8, en2)).estado === 410);
await api("/colegio/estudiantes/importar", { sesion: adm2, guardar: true, filas: [{ rut: rutDe(26000001), nombre: "Rojas Díaz, Elisa", curso: C7 }] }, en2);
const famB = await familia(C7, 0, "apo", { ...en2, adm: adm2 });
[s, j] = await api("/familia/estudiante", { sesion: famB.sesion }, en2); prueba("una familia ve solo los materiales de su colegio, aunque el curso se llame igual", ids(j.materiales).join() === id2, ids(j.materiales));
[s, j] = await api("/colegio/materiales/drive", { sesion: adm2, probar: true }, en2); prueba("la administración ve que viene del instalador, con su cuenta", j.instalador === true && j.cuenta === "drive@otro-colegio.test", j);
const clave2 = (await api("/colegio/materiales/drive/clave", { sesion: adm2 }, en2))[1].clave, g3 = crearDrive({ url: "https://script.google.com/a/macros/otro-colegio.test/s/AKfycbNuevo000/exec", clave: clave2, cuenta: "nueva@otro-colegio.test" }); drives.push(g3);
[s, j] = await api("/colegio/materiales/drive/conectar", { sesion: adm2, url: g3.url }, en2); prueba("al cambiar de cuenta avisa que los archivos anteriores no se van a poder abrir", s === 200 && j.confirmar && j.archivos === 1 && j.cuenta === "nueva@otro-colegio.test", j);
prueba("…y mientras no se confirme, no cambia nada", (await api("/colegio/materiales/drive", { sesion: adm2 }, en2))[1].instalador === true);
[s, j] = await api("/colegio/materiales/drive/conectar", { sesion: adm2, url: g3.url, confirmar: true }, en2); prueba("al confirmar, usa la cuenta nueva (la de la administración vale sobre la del instalador)", j.ok && !j.instalador && g3.vivos().join() === "Banco de materiales", j);
[s, j] = await api("/colegio/materiales/drive/desconectar", { sesion: adm2 }, en2); prueba("al desconectar, vuelve a la del instalador", j.ok && j.instalador === true, j);

console.log("El script del colegio (publico/admin/drive.gs)");
const codigo = fs.readFileSync(new URL("../publico/admin/drive.gs", import.meta.url), "utf8"), man = JSON.parse(fs.readFileSync(new URL("../publico/admin/drive-manifiesto.json", import.meta.url), "utf8"));
const correr = (src, drive) => { const reg = [], c = { ScriptApp: { getOAuthToken: () => "ya29.del-script" }, ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) }, console: { log: (x) => reg.push(x) }, Drive: drive, JSON, Error, String, Number }; vm.runInNewContext(src + ";this.f = { doPost, doGet, probar };", c); return { ...c.f, reg }; };
const conClave = codigo.replace('"cambia-esta-clave"', '"clave-buena"'), pide = (f, cuerpo) => JSON.parse(f.doPost({ postData: { contents: cuerpo } }).t);
prueba("tiene un solo lugar donde va la clave", codigo.split('const CLAVE = "cambia-esta-clave";').length === 2);
prueba("con la clave entrega el permiso", pide(correr(conClave), '{"clave":"clave-buena"}').permiso === "ya29.del-script");
prueba("con otra clave, no", JSON.stringify(pide(correr(conClave), '{"clave":"mala"}')) === '{"ok":false,"error":"clave"}');
prueba("sin cambiar la clave de ejemplo, tampoco", pide(correr(codigo), '{"clave":"cambia-esta-clave"}').ok === false);
prueba("con algo que no es JSON, responde sin caerse", pide(correr(conClave), "hola").error === "datos");
const about = { About: { get: () => ({ user: { emailAddress: "x@y.test" }, storageQuota: { usage: "1073741824", limit: "16106127360" } }) } }, pr = correr(conClave, about); pr.probar();
prueba("«probar» dice en qué cuenta quedarán", /x@y\.test \(usa 1,0 GB de 15,0 GB\)/.test(pr.reg[0]), pr.reg);
let msg = ""; try { correr(conClave, undefined).probar(); } catch (e) { msg = e.message; } prueba("«probar» avisa si falta el manifiesto", /manifiesto/.test(msg), msg);
prueba("el permiso es el más chico que hay: solo los archivos del banco", man.oauthScopes.join() === "https://www.googleapis.com/auth/drive.file" && man.webapp.executeAs === "USER_DEPLOYING" && man.dependencies.enabledAdvancedServices[0].serviceId === "drive");

resumen();
