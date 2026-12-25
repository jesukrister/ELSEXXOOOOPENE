// Prueba de las «Noticias con diseño» con colegios inventados y un Google Drive de mentira: interruptores, escribir y enviar,
// fotos, quién aparece y su autorización de imagen, revisar, devolver y publicar, lo que ven las familias, la página pública,
// retirar, borrar, las fallas de Google y la separación entre colegios.   node pruebas/noticias.test.mjs
import { createHmac } from "node:crypto";
import { api, subir, bajar, entrar, env, w, sq, drives, empujes, crearBase, ASSETS, rutDe, NOMBRES, APELLIDOS, prueba, resumen, ORIGEN } from "./arnes.mjs";
import { crearDrive, jpgDePrueba } from "./drive-falso.mjs";

let s, j, b, r;
const cron = async (t = Date.UTC(2026, 11, 22, 15, 0), e = env) => { const ctx = { l: [], waitUntil(p) { this.l.push(p); } }; await w.scheduled({ scheduledTime: t }, e, ctx); await Promise.all(ctx.l); };
const Reloj = Date, enElFuturo = async (ms, fn) => {
  globalThis.Date = class extends Reloj { constructor(...a) { if (a.length) super(...a); else super(Reloj.now() + ms); } static now() { return Reloj.now() + ms; } };
  try { return await fn(); } finally { globalThis.Date = Reloj; }
};
// Lo que Google tiene por botar se bota de a pocos, cada minuto
const botar = async () => { for (let i = 0; i < 30 && uno("SELECT COUNT(*) AS n FROM drive_pendientes").n; i++) await cron(); };
const uno = (sql, ...a) => sq.prepare(sql).get(...a), HORA = 3600e3, DIA = 864e5;
const modulos = async (sesion, m, extra) => api("/colegio/guardar", { sesion, colegio: { modulos: { ...(await api("/config", null, extra))[1].modulos, ...m } } }, extra);
const LEN = "Lenguaje y Comunicación", MAT = "Matemática", C7 = "7° básico A", C8 = "8° básico A", C5 = "5° básico A";
const JPG = jpgDePrueba(3000), TODAS = ["foto", "titular", "dato", "cita", "fecha", "ficha", "galeria", "felicita", "aviso", "diario"];
const N = (sesion, ruta, d = {}, extra) => api("/curso/noticias" + ruta, { sesion, ...d }, extra);
const sube = (sesion, boleto, bytes = JPG, extra) => subir(sesion, boleto, bytes, { ruta: "/curso/noticias/subir", ...extra });
// Guarda una noticia y sube sus fotos. Devuelve [estado, respuesta de guardar, respuestas de cada subida]
const guarda = async (sesion, d, bytes = JPG, extra) => { const [e, x] = await N(sesion, "/guardar", d, extra), l = []; for (const y of x.boletos || []) l.push(await sube(sesion, y.boleto, bytes, extra)); return [e, x, l]; };
const una = async (sesion, id, extra) => (await N(sesion, "/una", { id }, extra))[1].noticia;
const lista = async (sesion, ver, pagina = 0, extra) => (await N(sesion, "", { ver, pagina }, extra))[1];
const foto = (n = 1) => Array.from({ length: n }, () => ({ bytes: JPG.length, ancho: 1600, alto: 1200 }));
// Lo que hace la pantalla al publicar: si la noticia lleva foto, guarda antes la imagen armada en sus dos tamaños
const imagenes = async (sesion, id, extra) => { const n = await una(sesion, id, extra), [e, x] = await N(sesion, "/imagenes", { id, t: n.t, imagenes: { web: { bytes: JPG.length, ancho: 1200, alto: 630 }, post: { bytes: JPG.length, ancho: 1080, alto: 1350 } } }, extra); const l = []; for (const y of x.boletos || []) l.push(await sube(sesion, y.boleto, JPG, extra)); return [e, x, l]; };
const publica = async (sesion, id, d = { app: true, web: true }, extra) => { const n = await una(sesion, id, extra); if (n && n.fotos.length) await imagenes(sesion, id, extra); return N(sesion, "/publicar", { id, t: n && n.t, ...d }, extra); };
const pagina = async (ruta, o = {}) => { const x = await bajar(ruta, o); return { ...x, texto: new TextDecoder().decode(x.bytes) }; };

console.log("Preparar un colegio");
const adm = await entrar("direccion@colegio-ejemplo.test");
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo del Valle", color: "#1f6b4f", cursos: [{ nombre: C5, asignaturas: [LEN] }, { nombre: C7, asignaturas: [LEN, MAT] }, { nombre: C8, asignaturas: [LEN, MAT] }] } });
const FILAS = NOMBRES.slice(0, 20).map((n, i) => { const [a1, a2] = APELLIDOS[i % 10].split(" "); return { rut: rutDe(25000000 + i), nombre: `${a1} ${a2}, ${n}`, curso: i < 8 ? C7 : i < 15 ? C8 : C5 }; });
await api("/colegio/estudiantes/importar", { sesion: adm, guardar: true, filas: FILAS });
await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: [
  { correo: "ana@colegio-ejemplo.test", nombre: "ANA PÉREZ PRUEBA", cursos: [C7], asignaturas: { [C7]: [LEN] } },
  { correo: "jorge@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: [C7, C8], asignaturas: { [C7]: [MAT], [C8]: [MAT] } },
  { correo: "utp@colegio-ejemplo.test", nombre: "Paula UTP Prueba", cursos: [], directivo: true },
] });
const ana = await entrar("ana@colegio-ejemplo.test"), jorge = await entrar("jorge@colegio-ejemplo.test"), utp = await entrar("utp@colegio-ejemplo.test");
const familia = async (curso, i, rol = "apo", extra) => { const e = (await api("/colegio/app/codigos", { sesion: extra ? extra.adm : adm, curso }, extra))[1].estudiantes[i]; return { rut: e.rut, sesion: (await api("/familia/entrar", { rut: e.rut, codigo: e[rol].codigo }, extra))[1].sesion }; };
const fam7 = await familia(C7, 0), est7 = await familia(C7, 1, "est"), fam8 = await familia(C8, 0), fam5 = await familia(C5, 0);
const deFamilia = async (f, extra) => (await api("/familia/estudiante", { sesion: f.sesion }, extra))[1];
prueba("entran profesores, UTP y familias", !!(ana && jorge && utp && fam7.sesion && est7.sesion && fam8.sesion && fam5.sesion));

console.log("Tres interruptores, apagados al inicio");
[s, j] = await api("/curso/intranet", { sesion: ana });
prueba("la intranet dice que las noticias están apagadas", j.noticias === false && !("noticiasN" in j), j.noticias);
for (const p of ["", "/guardar", "/una", "/curso", "/publicar", "/borrar"]) { [s, j] = await N(ana, p, { diseno: "titular" }); prueba(`apagado: /curso/noticias${p} no responde`, s === 403 && j.apagada, j); }
[s, j] = await sube(ana, "x.y"); prueba("apagado: tampoco se sube una foto", s === 403 && j.apagada, j);
[s, j] = await api("/familia/estudiante", { sesion: fam7.sesion }); prueba("apagado: la app no muestra noticias", j.ver.noticias === false && !("noticias" in j), j.ver);
[s, j] = await api("/familia/noticias/vistas", { sesion: fam7.sesion, ids: ["x"] }); prueba("apagado: la app no cuenta vistas", s === 403, j);
b = await pagina("/noticias/"); prueba("apagado: la página pública dice que no está disponible", b.estado === 404 && /no está disponible/.test(b.texto) && b.h.get("content-type").includes("html"), b.estado);
prueba("…y no queda guardada en ninguna memoria", b.h.get("cache-control") === "no-store");
await modulos(adm, { noticias: true });
[s, j] = await api("/curso/intranet", { sesion: ana });
prueba("encendido solo en la intranet", j.noticias === true && j.noticiasFam === false && j.noticiasWeb === false && j.noticiasN.revisar === 0, j.noticiasN);
j = await lista(ana, "mias");
prueba("la lista parte vacía, con los cursos del profesor y sin Drive", j.noticias.length === 0 && j.mas === false && j.mios.join() === C7 && j.cursos.length === 3 && j.directiva === false && j.drive === false && j.app === false && j.web === false, j);
prueba("la dirección puede con todos los cursos", (await lista(utp, "revisar")).mios.length === 3 && (await lista(utp, "revisar")).directiva === true);
prueba("un profesor que pide «por revisar» recibe las suyas", (await lista(ana, "revisar")).ver === "mias");

console.log("Escribir una noticia");
const matricula = { diseno: "titular", datos: { etiqueta: "Matrícula 2027", titulo: "La matrícula abre el lunes 4 de enero", bajada: "Se hace en la app, con los datos del año pasado ya puestos." }, texto: "Quienes necesiten ayuda pueden venir a secretaría.\n\nDe 9:00 a 13:00.", cursos: [] };
[s, j] = await N(ana, "/guardar", matricula);
prueba("se guarda como borrador", s === 200 && j.ok && j.id && j.boletos.length === 0, j);
const idM = j.id;
let n = await una(ana, idM);
prueba("vuelve con todo lo que se escribió", n.estado === "borrador" && n.mia && n.diseno === "titular" && n.titulo === matricula.datos.titulo && n.datos.bajada === matricula.datos.bajada && n.texto === matricula.texto && n.cursos.length === 0 && n.autor === "Ana Pérez Prueba" && n.faltas.length === 0, n);
prueba("los datos que se leen aparte del dibujo van en líneas", n.lineas.join() === matricula.datos.bajada, n.lineas);
[s, j] = await N(utp, "/una", { id: idM }); prueba("un borrador no lo ve la dirección", s === 404, j);
[s, j] = await N(jorge, "/una", { id: idM }); prueba("…ni otro profesor", s === 404, j);
prueba("…ni sale en «por revisar»", (await lista(utp, "revisar")).noticias.length === 0);
[s, j] = await N(jorge, "/borrar", { id: idM, t: n.t }); prueba("…ni lo puede borrar otro", s === 404 && !!uno("SELECT id FROM noticias WHERE id = ?", idM), j);
[s, j] = await N(ana, "/guardar", { ...matricula, id: idM, t: n.t, datos: { ...matricula.datos, titulo: "La matrícula 2027 abre el lunes 4 de enero" } });
prueba("se cambia el título", s === 200 && (await una(ana, idM)).titulo.startsWith("La matrícula 2027"), j);
[s, j] = await N(ana, "/guardar", { ...matricula, id: idM, t: n.t });
prueba("si cambió mientras estaba abierta, no la pisa", s === 409 && j.cambio, j);
for (const [que, d, busca] of [["un diseño inventado", { diseno: "constructor" }, /diseño/], ["sin diseño", { diseno: "" }, /diseño/], ["un curso que ya no existe", { ...matricula, cursos: ["9° básico Z"] }, /cursos elegidos/]]) { [s, j] = await N(ana, "/guardar", d); prueba(`no se guarda con ${que}`, s === 400 && busca.test(j.error), j); }
[s, j] = await N(ana, "/guardar", { diseno: "ficha", datos: { titulo: "  Salida   al museo ", filas: "Cuándo: viernes\n\n\n  Llevar:   agua \n" + "x\n".repeat(20), numero: "no va", etiqueta: "E".repeat(80) } });
n = await una(ana, j.id);
prueba("limpia espacios, corta lo largo y bota lo que el diseño no lleva", n.titulo === "Salida al museo" && n.datos.filas.split("\n").length === 7 && n.datos.filas.startsWith("Cuándo: viernes\nLlevar: agua") && !("numero" in n.datos) && n.datos.etiqueta.length === 34, n.datos);
await N(ana, "/borrar", { id: n.id, t: n.t });
[s, j] = await N(ana, "/guardar", { diseno: "fecha", datos: { titulo: "Reunión", dia: "2027-02-31", hora: "19:00" } }); n = await una(ana, j.id);
prueba("un día que no existe queda vacío y se avisa que falta", n.datos.dia === "" && n.faltas.length === 1 && /el día/.test(n.faltas[0].t), n);
[s, j] = await N(ana, "/enviar", { id: n.id, t: n.t }); prueba("…y así no se envía", s === 400 && /Falta el día/.test(j.error), j);
await N(ana, "/borrar", { id: n.id, t: n.t });
prueba("borrar un borrador lo saca de la lista", (await lista(ana, "mias")).noticias.length === 1);
[s, j] = await N(ana, "/guardar", { diseno: "titular", datos: {} }); n = await una(ana, j.id);
prueba("se puede dejar a medias, y dice lo que falta", s === 200 && n.titulo === "Noticia sin título" && /Falta el título/.test(n.faltas[0].t), n.faltas);
await N(ana, "/borrar", { id: n.id, t: n.t });

console.log("Enviar, devolver, corregir y publicar");
n = await una(ana, idM);
[s, j] = await N(ana, "/publicar", { id: idM, t: n.t, app: true }); prueba("un profesor no publica", s === 403 && /dirección/.test(j.error), j);
[s, j] = await N(ana, "/devolver", { id: idM, t: n.t, comentario: "hola" }); prueba("…ni devuelve", s === 403, j);
[s, j] = await N(ana, "/enviar", { id: idM, t: n.t }); prueba("el profesor la envía a la dirección", s === 200 && j.ok, j);
[s, j] = await N(ana, "/enviar", { id: idM, t: j.t }); prueba("no se envía dos veces", s === 400 && /ya se envió/.test(j.error), j);
prueba("a la dirección le aparece una por revisar", (await api("/curso/intranet", { sesion: utp }))[1].noticiasN.revisar === 1 && (await lista(utp, "revisar")).noticias[0].id === idM);
prueba("otro profesor todavía no la ve", (await N(jorge, "/una", { id: idM }))[0] === 404 && (await lista(jorge, "publicadas")).noticias.length === 0);
n = await una(utp, idM);
[s, j] = await N(utp, "/devolver", { id: idM, t: n.t, comentario: " " }); prueba("para devolverla hay que decir qué cambiar", s === 400 && /qué hay que cambiar/.test(j.error), j);
[s, j] = await N(utp, "/devolver", { id: idM, t: n.t, comentario: "Agrega el horario de la tarde, por favor." }); prueba("la dirección la devuelve con un comentario", s === 200 && j.ok, j);
n = await una(ana, idM);
prueba("quien la escribió ve el comentario y de quién es", n.estado === "devuelta" && n.comentario.startsWith("Agrega") && n.reviso === "Paula UTP Prueba", n);
prueba("…y el menú le avisa", (await api("/curso/intranet", { sesion: ana }))[1].noticiasN.devueltas === 1);
[s, j] = await N(ana, "/guardar", { ...matricula, id: idM, t: n.t, texto: "De 9:00 a 13:00 y de 15:00 a 17:00." });
[s, j] = await N(ana, "/enviar", { id: idM, t: j.t }); n = await una(utp, idM);
prueba("la corrige y la envía otra vez: el comentario se va", s === 200 && n.estado === "propuesta" && n.comentario === "" && n.reviso === "", n);
[s, j] = await N(utp, "/publicar", { id: idM, t: n.t, app: true, web: true, avisar: true });
prueba("la dirección la publica; sin la app ni la página encendidas queda solo para descargar", s === 200 && j.ok && j.app === false && j.web === false && j.celulares === 0, j);
n = await una(ana, idM);
prueba("queda quién la escribió y quién la aprobó", n.estado === "publicada" && n.autor === "Ana Pérez Prueba" && n.aprobo === "Paula UTP Prueba" && n.publicada > 0, n);
prueba("…también en la base y en el registro de la administración", uno("SELECT autor, aprobo FROM noticias WHERE id = ?", idM).aprobo === "utp@colegio-ejemplo.test" && !!uno("SELECT 1 FROM registro_admin WHERE accion = 'noticia publicada'"));
prueba("los demás profesores la ven, sin lo de adentro", await una(jorge, idM).then((x) => x && !("faltas" in x) && !("personas" in x) && !("comentario" in x) && !("fotos" in x)));
[s, j] = await N(ana, "/guardar", { ...matricula, id: idM, t: n.t }); prueba("publicada, el profesor ya no la cambia", s === 403 && /pide a la dirección/.test(j.error), j);
[s, j] = await N(jorge, "/guardar", { ...matricula, id: idM, t: n.t }); prueba("…y otro profesor, menos", s === 403 && /es de Ana Pérez/.test(j.error), j);
[s, j] = await N(utp, "/publicar", { id: idM, t: 5 }); prueba("con una versión vieja no se publica", s === 409, j);
prueba("nunca viaja un correo a otra persona", !JSON.stringify([await una(jorge, idM), await lista(jorge, "publicadas"), await lista(utp, "revisar")]).includes("@"));

console.log("Las fotos necesitan el Google Drive del colegio");
[s, j] = await N(ana, "/guardar", { diseno: "foto", datos: { titulo: "Feria de ciencias" }, fotos: foto() });
prueba("sin Drive, una foto explica qué hacer mientras tanto", s === 503 && j.sinDrive && /diseño sin foto/.test(j.error), j);
[s, j] = await N(ana, "/guardar", { diseno: "foto", datos: { titulo: "Feria de ciencias" } });
prueba("el texto se puede guardar igual", s === 200 && j.ok, j);
await N(ana, "/borrar", { id: j.id, t: j.t });
const clave = (await api("/colegio/materiales/drive/clave", { sesion: adm }))[1].clave, g = crearDrive({ clave }); drives.push(g);
await api("/colegio/materiales/drive/conectar", { sesion: adm, url: g.url });
prueba("con el Drive conectado, la pantalla lo sabe", (await lista(ana, "mias")).drive === true);

console.log("Autorizaciones de imagen");
for (const x of [ana, utp]) { [s, j] = await api("/colegio/imagen", { sesion: x }); prueba("sin «Administración» no se ven ni se cambian", s === 403, j); }
[s, j] = await api("/colegio/imagen", { sesion: adm });
prueba("la administración ve cuántas faltan por curso", s === 200 && j.cursos.length === 3 && j.cursos[1].curso === C7 && j.cursos[1].n === 8 && j.cursos[1].si === 0 && !j.estudiantes, j);
[s, j] = await api("/colegio/imagen", { sesion: adm, curso: C7 });
prueba("…y la lista de un curso, en orden y sin registro al inicio", j.estudiantes.length === 8 && j.estudiantes.every((e) => e.si === null) && j.estudiantes[0].nombre <= j.estudiantes[1].nombre, j.estudiantes[0]);
const de7 = j.estudiantes, de8 = (await api("/colegio/imagen", { sesion: adm, curso: C8 }))[1].estudiantes;
[s, j] = await api("/colegio/imagen/guardar", { sesion: adm, curso: C7, lista: { [de7[0].rut]: true, [de7[1].rut]: true, [de7[2].rut]: true, [de7[3].rut]: false, "1-9": true } });
prueba("se anotan, y un RUT que no es del colegio no entra", s === 200 && j.cursos[1].si === 3 && j.cursos[1].no === 1 && !uno("SELECT 1 FROM autorizacion_imagen WHERE rut = '1-9'"), j.cursos);
prueba("queda quién lo anotó", uno("SELECT por FROM autorizacion_imagen WHERE rut = ?", de7[0].rut).por === "direccion@colegio-ejemplo.test");
[s, j] = await api("/colegio/imagen/guardar", { sesion: adm, curso: C7, lista: {} }); prueba("sin cambios, lo dice", s === 400, j);
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, filas: FILAS.map((f, i) => ({ ...f, imagen: i >= 8 && i < 10 ? true : "quizás" })) });
prueba("al revisar el Excel cuenta las autorizaciones que trae", j.revisar && j.imagen === 2, j);
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, guardar: true, filas: FILAS.map((f, i) => ({ ...f, imagen: i >= 8 && i < 10 ? true : undefined })) });
prueba("…y al guardarlo las anota, sin tocar las demás", s === 200 && uno("SELECT COUNT(*) AS n FROM autorizacion_imagen WHERE si = 1").n === 5 && uno("SELECT si FROM autorizacion_imagen WHERE rut = ?", de7[3].rut).si === 0, j);
[s, j] = await N(ana, "/curso", { curso: C7 });
prueba("el profesor ve a los suyos con un código y si están autorizados, sin RUT", j.estudiantes.length === 8 && j.estudiantes.filter((e) => e.si).length === 3 && !JSON.stringify(j).includes("rut") && !de7.some((e) => JSON.stringify(j).includes(e.rut)), j.estudiantes[0]);
const cod = j.estudiantes;
[s, j] = await N(ana, "/curso", { curso: C8 }); prueba("…y no la lista de otro curso", s === 403, j);
[s, j] = await N(utp, "/curso", { curso: C8 }); prueba("la dirección sí ve cualquier curso", s === 200 && j.estudiantes.length === 7);
const cod8 = j.estudiantes, si8 = cod8.filter((e) => e.si), no8 = cod8.filter((e) => !e.si);

console.log("Una noticia con foto");
const feria = { diseno: "foto", datos: { etiqueta: "Ciencias", titulo: "Un filtro de agua hecho en clases ganó la feria comunal", bajada: "Lo construyó el 7° básico A.", enc: 1, fx: 1.7, fy: .30004 }, cursos: [C7] };
let subidas;
[s, j, subidas] = await guarda(ana, { ...feria, fotos: foto() });
prueba("se guarda y la foto sube a Drive", s === 200 && j.boletos.length === 1 && subidas[0][0] === 200 && subidas[0][1].foto.url.startsWith("/foto/"), subidas);
const idF = j.id;
prueba("queda en la carpeta «Noticias» del Drive, con el título y quién la hizo", g.vivos().some((x) => /\/Noticias\/Un filtro de agua.*\(foto 1\) - Ana Pérez Prueba\.jpg$/.test(x)), g.vivos());
prueba("en la base va solo el texto: la foto no", JSON.stringify(uno("SELECT * FROM noticias WHERE id = ?", idF)).length < 1200 && uno("SELECT bytes, drive FROM noticias_fotos WHERE noticia = ?", idF).bytes === JPG.length);
n = await una(ana, idF);
prueba("el encuadre queda dentro de la foto", n.datos.enc === 1 && n.datos.fx === 1 && n.datos.fy === .3, n.datos);
prueba("falta marcar quién aparece", n.faltas.length === 1 && n.faltas[0].k === "personas", n.faltas);
[s, j] = await N(ana, "/enviar", { id: idF, t: n.t }); prueba("…y sin eso no se envía", s === 400 && /quién aparece/.test(j.error), j);
b = await bajar(n.fotos[0].url); prueba("el autor abre su foto", b.estado === 200 && Buffer.from(b.bytes).equals(JPG) && b.h.get("content-type") === "image/jpeg", b.estado);
prueba("…que no queda en memorias compartidas ni se puede incrustar", /^private/.test(b.h.get("cache-control")) && /sandbox/.test(b.h.get("content-security-policy")) && b.h.get("x-content-type-options") === "nosniff", b.h.get("cache-control"));
b = await bajar(n.fotos[0].url, { metodo: "HEAD" }); prueba("HEAD responde sin bajar la foto", b.estado === 200 && b.bytes.length === 0 && b.h.get("content-length") === String(JPG.length));
b = await bajar(n.fotos[0].url.slice(0, -3) + "abc"); prueba("un enlace cambiado no abre", b.estado === 404);
b = await enElFuturo(3 * HORA, () => bajar(n.fotos[0].url)); prueba("el enlace de la foto original vence", b.estado === 404);
prueba("el enlace es el mismo por un rato: el navegador no la baja cada vez", (await una(ana, idF)).fotos[0].url === n.fotos[0].url);
const sinA = cod.find((e) => e.nombre === de7[3].nombre), sinB = cod.filter((e) => !e.si && e.id !== sinA.id)[0], conA = cod.filter((e) => e.si);
const queda = (x) => x.fotos.map((f) => ({ id: f.id }));
[s, j] = await N(ana, "/guardar", { ...feria, id: idF, t: n.t, fotos: queda(n), personas: { [C7]: [conA[0].id, sinA.id, sinB.id, "inventado"], [C8]: [si8[0].id] } }); n = await una(ana, idF);
prueba("marca a los de su curso; a los de otro curso, no", n.personas.length === 3 && n.ajenos === 0 && n.personas.every((p) => p.curso === C7), n.personas);
prueba("la foto que ya estaba no se sube de nuevo", j.boletos.length === 0 && n.fotos.length === 1);
prueba("dice por nombre a quién le falta la autorización", n.faltas.length === 1 && n.faltas[0].k === "imagen" && n.faltas[0].t.includes(sinA.corto) && n.faltas[0].t.includes(sinB.corto) && / no tienen autorización/.test(n.faltas[0].t) && !n.faltas[0].t.includes(conA[0].corto), n.faltas);
prueba("en la base queda el RUT, y al navegador solo va un código", JSON.parse(uno("SELECT personas FROM noticias WHERE id = ?", idF).personas).every((x) => /^\d+-/.test(x)) && !de7.some((e) => JSON.stringify(n).includes(e.rut)));
[s, j] = await N(ana, "/enviar", { id: idF, t: n.t }); prueba("con alguien sin autorización no se envía", s === 400 && j.faltas[0].k === "imagen", j);
[s, j] = await N(ana, "/guardar", { ...feria, id: idF, t: n.t, fotos: queda(n), personas: { [C7]: [conA[0].id, conA[1].id] }, otros: true }); n = await una(ana, idF);
prueba("avisa que hay estudiantes de otros cursos", n.otros === true && n.faltas.length === 1 && n.faltas[0].k === "otros", n.faltas);
[s, j] = await N(ana, "/enviar", { id: idF, t: n.t }); prueba("…y eso no impide enviarla: lo completa la dirección", s === 200, j);
n = await una(utp, idF);
prueba("la dirección ve a los marcados y la foto", n.personas.length === 2 && n.fotos[0].url.startsWith("/foto/") && n.otros, n.personas);
[s, j] = await publica(utp, idF); prueba("…pero no la publica hasta completarlos", s === 400 && j.faltas[0].k === "otros", j);
n = await una(utp, idF);
[s, j] = await N(utp, "/guardar", { ...feria, id: idF, t: n.t, fotos: queda(n), personas: { [C7]: [conA[0].id, conA[1].id], [C8]: [no8[0].id] } }); n = await una(utp, idF);
prueba("si a uno de otro curso le falta la autorización, tampoco", n.estado === "propuesta" && n.faltas.length === 1 && n.faltas[0].t.includes(no8[0].corto) && / no tiene autorización/.test(n.faltas[0].t), n.faltas);
[s, j] = await publica(utp, idF); prueba("…no se publica", s === 400 && j.faltas[0].k === "imagen", j);
n = await una(utp, idF);
[s, j] = await N(utp, "/guardar", { ...feria, id: idF, t: n.t, fotos: queda(n), personas: { [C7]: [conA[0].id, conA[1].id], [C8]: [si8[0].id] } }); n = await una(utp, idF);
prueba("con todos autorizados ya no falta nada; el autor sigue siendo quien la escribió", n.faltas.length === 0 && n.autor === "Ana Pérez Prueba" && !n.mia && n.personas.length === 3, n);
const suya = await una(ana, idF); prueba("la profesora ve a los suyos y que hay otro marcado, sin su nombre", suya.personas.length === 2 && suya.ajenos === 1 && !JSON.stringify(suya).includes(si8[0].corto), suya.personas);
[s, j] = await N(ana, "/guardar", { ...feria, id: idF, t: n.t, fotos: queda(n), personas: { [C7]: [conA[0].id] } }); n = await una(utp, idF);
prueba("si ella corrige a los suyos, el que marcó la dirección se conserva", s === 200 && n.personas.length === 2 && n.personas.some((p) => p.curso === C8), n.personas);

console.log("La imagen armada");
await botar();
await modulos(adm, { noticias: true, appNoticias: true, webNoticias: true });
n = await una(utp, idF);
[s, j] = await N(utp, "/publicar", { id: idF, t: n.t, app: true, web: true }); prueba("sin la imagen armada no se publica", s === 400 && /Falta guardar la imagen/.test(j.error), j);
[s, j] = await N(ana, "/imagenes", { id: idF, t: n.t, imagenes: { web: foto()[0], post: foto()[0] } }); prueba("las imágenes armadas las guarda la dirección", s === 403, j);
[s, j] = await N(utp, "/imagenes", { id: idF, t: n.t, imagenes: { web: foto()[0] } }); prueba("hacen falta los dos tamaños", s === 400, j);
[s, j, subidas] = await imagenes(utp, idF); prueba("se guardan los dos tamaños en Drive", s === 200 && subidas.length === 2 && subidas.every((x) => x[0] === 200) && g.vivos().filter((x) => /Un filtro.*\(imagen( web)?\)/.test(x)).length === 2, g.vivos());
const antesEmpujes = empujes.length;
[s, j] = await N(utp, "/publicar", { id: idF, t: n.t, app: true, web: true, avisar: true });
prueba("se publica en la app y en la página", s === 200 && j.app && j.web, j);
[s, j] = await imagenes(utp, idF); prueba("volver a guardar las imágenes reemplaza a las anteriores", uno("SELECT COUNT(*) AS n FROM noticias_fotos WHERE noticia = ? AND uso <> 'foto'", idF).n === 2 && uno("SELECT COUNT(*) AS n FROM drive_pendientes").n === 2, uno("SELECT COUNT(*) AS n FROM drive_pendientes"));
await botar(); prueba("…y las viejas van a la papelera del Drive", uno("SELECT COUNT(*) AS n FROM drive_pendientes").n === 0 && g.vivos().filter((x) => /Un filtro.*\(imagen( web)?\)/.test(x)).length === 2, g.vivos());

console.log("La app de las familias");
j = await deFamilia(fam7); let f7 = j.noticias;
prueba("la familia del curso la ve, con su imagen", j.ver.noticias === true && f7.length === 1 && f7[0].id === idF && f7[0].titulo === feria.datos.titulo && f7[0].imagen.startsWith("/foto/") && f7[0].lineas.join() === feria.datos.bajada, f7);
prueba("sin nombres de profesores ni de estudiantes, ni la foto original", !JSON.stringify(f7).includes("Ana") && !JSON.stringify(f7).includes(conA[0].corto) && !("fotos" in f7[0]) && !("autor" in f7[0]) && !("personas" in f7[0]), Object.keys(f7[0]));
prueba("la estudiante también", (await deFamilia(est7)).noticias.length === 1);
prueba("la familia de otro curso no", (await deFamilia(fam8)).noticias.length === 0);
b = await bajar(f7[0].imagen); prueba("la imagen se abre", b.estado === 200 && Buffer.from(b.bytes).equals(JPG));
[s, j] = await api("/familia/noticias/vistas", { sesion: fam7.sesion, ids: [idF, "x"] }); await api("/familia/noticias/vistas", { sesion: fam8.sesion, ids: [idF] });
prueba("cuenta la vista, y solo de su curso", s === 200 && (await una(utp, idF)).vistas === 1, (await una(utp, idF)).vistas);
[s, j] = await N(jorge, "", { ver: "publicadas" }); const deJorge = j.noticias.find((x) => x.id === idF);
prueba("los profesores ven la imagen armada", deJorge.imagen.startsWith("/foto/") && deJorge.imagenWeb.startsWith("/foto/") && (await bajar(deJorge.imagen)).estado === 200);
prueba("…y no la foto original ni quién aparece", !("fotos" in deJorge) && !("personas" in deJorge));
[s, j] = await N(utp, "/guardar", { diseno: "aviso", datos: { nivel: "cambio", titulo: "Mañana la salida es a las 12:30", bajada: "Habrá corte de agua en el sector.", vence: "Vale solo para el martes" }, cursos: [C8] }); const idA = j.id;
[s, j] = await publica(utp, idA, { app: true, web: false }); prueba("la dirección escribe y publica directo, sin enviarla", s === 200 && j.app && !j.web, j);
prueba("un aviso sin foto llega con su diseño, para dibujarlo en el celular", await deFamilia(fam8).then((x) => x.noticias.length === 1 && x.noticias[0].diseno === "aviso" && x.noticias[0].datos.nivel === "cambio" && !x.noticias[0].imagen && x.noticias[0].lineas.length === 2));
prueba("…y al otro curso no le llega", (await deFamilia(fam7)).noticias.length === 1);
[s, j] = await N(utp, "/guardar", { ...matricula, id: idM, t: (await una(utp, idM)).t }); prueba("corregir una publicada la deja por publicar", (await una(utp, idM)).estado === "propuesta");
[s, j] = await publica(utp, idM); prueba("se publica para todo el colegio", s === 200 && (await deFamilia(fam5)).noticias.length === 1 && (await deFamilia(fam7)).noticias.length === 2);

console.log("Avisar a los celulares");
const CEL = "https://push.prueba/fam7", mensajes = async () => (await api("/push/mensajes", { endpoint: CEL }))[1].mensajes || [];
await api("/familia/push", { endpoint: CEL, sesiones: [fam7.sesion] });
{
  [s, j] = await N(utp, "/guardar", { diseno: "fecha", datos: { titulo: "Primera reunión de apoderados", dia: "2027-03-11", hora: "19:00", lugar: "Gimnasio" }, cursos: [C7] }); const idR = j.id;
  [s, j] = await publica(utp, idR, { app: true, web: true, avisar: true }); prueba("avisa a los celulares del curso", s === 200 && j.celulares === 1, j);
  await cron(); const m = await mensajes(); prueba("la notificación lleva el título, los datos y abre las noticias", empujes.length === antesEmpujes + 1 && m.length === 1 && m[0].titulo === "Primera reunión de apoderados" && /11 de marzo de 2027, 19:00 · Gimnasio/.test(m[0].cuerpo) && m[0].url === "/app/#noticias", m);
  [s, j] = await N(utp, "/guardar", { diseno: "titular", datos: { titulo: "Sin avisar" }, cursos: [C7] }); await publica(utp, j.id, { app: true }); await cron(); prueba("si no se marca «avisar», no suena ningún celular", empujes.length === antesEmpujes + 1 && (await mensajes()).length === 0);
  [s, j] = await N(utp, "/guardar", { diseno: "aviso", datos: { titulo: "Solo octavo" }, cursos: [C8] }); [s, j] = await publica(utp, j.id, { app: true, avisar: true }); prueba("a un curso sin celulares no avisa a nadie", s === 200 && j.celulares === 0, j);
}

console.log("Página pública");
b = await pagina("/noticias/"); prueba("/noticias/ muestra las publicadas en la página", b.estado === 200 && b.texto.includes("Un filtro de agua") && b.texto.includes("La matrícula abre") && b.texto.includes("Noticias de Colegio Ejemplo del Valle"), b.estado);
prueba("…y no las que son solo de la app", !b.texto.includes("Mañana la salida"));
prueba("sin nombres de quien la escribió, de quien la aprobó ni de quienes aparecen", !/Ana Pérez|Paula|@/.test(b.texto) && !cod.some((e) => b.texto.includes(e.nombre)));
prueba("con las reglas de seguridad de la página", /default-src 'none'/.test(b.h.get("content-security-policy")) && b.h.get("x-frame-options") === "DENY" && /^public/.test(b.h.get("cache-control")), b.h.get("content-security-policy"));
b = await bajar("/noticias"); prueba("/noticias lleva a /noticias/", b.estado === 301 && b.h.get("location") === "/noticias/");
b = await pagina("/noticias/" + idF); const imgWeb = /og:image" content="[^"]*(\/noticias\/imagen\/[^"]+)"/.exec(b.texto);
prueba("cada noticia tiene su página, con la vista previa para compartir", b.estado === 200 && !!imgWeb && /<picture>/.test(b.texto) && b.texto.includes("<h1>Un filtro") && !/<script/.test(b.texto), b.texto.slice(0, 900));
b = await bajar(imgWeb[1]); prueba("la imagen se abre sin entrar", b.estado === 200 && b.h.get("content-type") === "image/jpeg" && /^public/.test(b.h.get("cache-control")));
b = await bajar(`/noticias/imagen/${uno("SELECT id FROM noticias_fotos WHERE noticia = ? AND uso = 'foto'", idF).id}.jpg`); prueba("la foto original no", b.estado === 404);
b = await pagina("/noticias/" + idM); prueba("la que no lleva foto la dibuja el navegador, con su texto también escrito", /<canvas[^>]+data-n=/.test(b.texto) && b.texto.includes("/base/noticias.js") && b.texto.includes("<p>De 9:00 a 13:00.</p>") && b.texto.includes("datos del año pasado"), b.texto.slice(0, 1500));
b = await bajar("/noticias/" + idM, { metodo: "HEAD" }); prueba("HEAD responde sin contenido", b.estado === 200 && b.bytes.length === 0);
b = await pagina("/noticias/" + idA); prueba("una que no es de la página no se encuentra", b.estado === 404 && /ya no está/.test(b.texto));
b = await pagina("/noticias/%3Cscript%3E"); prueba("una dirección rara no se encuentra ni se repite en la página", b.estado === 404 && !b.texto.includes("%3Cscript") && !b.texto.includes("<script>"));
r = await w.fetch(new Request(ORIGEN + "/noticias/", { method: "POST" }), env, {}); prueba("no acepta escribir por ahí", r.status === 405);
[s, j] = await N(utp, "/guardar", { diseno: "titular", datos: { titulo: `<img src=x onerror=alert(1)> "Comillas" & 'más'`, bajada: "</script><script>alert(2)</script>" }, texto: "<b>fuerte</b>\n\n<script>alert(3)</script>", cursos: [] }); const idX = j.id; await publica(utp, idX);
b = await pagina("/noticias/" + idX); prueba("lo que se escribe nunca se vuelve código en la página", !/<img src=x|<script>alert|<b>fuerte/.test(b.texto) && b.texto.includes("&lt;b&gt;fuerte&lt;/b&gt;") && b.texto.includes("&lt;img src=x"), b.texto.slice(0, 1500));
await N(utp, "/borrar", { id: idX, t: (await una(utp, idX)).t });
for (let i = 0; i < 19; i++) sq.prepare("INSERT INTO noticias (id, diseno, titulo, datos, estado, en_web, publicada, creado, t, autor) VALUES (?, 'titular', ?, ?, 'publicada', 1, ?, 1, 1, 'x')").run("relleno-" + i, "Relleno " + i, JSON.stringify({ titulo: "Relleno " + i }), Date.now() - (i + 2) * DIA);
b = await pagina("/noticias/"); const b2 = await pagina("/noticias/?p=2"); prueba("de a 18 por hoja, con la siguiente", (b.texto.match(/<li>/g) || []).length === 18 && /\?p=2/.test(b.texto) && (b2.texto.match(/<li>/g) || []).length >= 3 && /Más nuevas/.test(b2.texto), [(b.texto.match(/<li>/g) || []).length, (b2.texto.match(/<li>/g) || []).length]);
sq.exec("UPDATE noticias SET publicada = 1000 WHERE id = 'relleno-0'"); prueba("lo de hace más de dos años deja de verse", (await pagina("/noticias/relleno-0")).estado === 404 && (await pagina("/noticias/relleno-1")).estado === 200);
sq.exec("DELETE FROM noticias WHERE id LIKE 'relleno-%'");
r = await w.fetch(new Request(ORIGEN + "/robots.txt"), env); prueba("los buscadores solo pueden mirar /noticias/", /Disallow: \/\s+Allow: \/noticias\//.test(await r.text()));

console.log("Si alguien quita la autorización");
[s, j] = await api("/colegio/imagen/guardar", { sesion: adm, curso: C7, lista: { [de7.find((e) => e.nombre === conA[0].nombre).rut]: false } });
prueba("la administración sabe qué noticia se quitó", s === 200 && j.retiradas.join() === feria.datos.titulo, j.retiradas);
n = await una(utp, idF); prueba("la noticia se retira sola y dice por qué", n.estado === "retirada" && /ya no tiene autorización/.test(n.comentario), n.comentario);
prueba("deja de verse en la app", !(await deFamilia(fam7)).noticias.some((x) => x.id === idF));
prueba("…y en la página", (await pagina("/noticias/" + idF)).estado === 404 && !(await pagina("/noticias/")).texto.includes("Un filtro"));
b = await bajar(f7[0].imagen); prueba("el enlace que ya tenía una familia deja de abrir la imagen", b.estado === 404);
b = await bajar(imgWeb[1]); prueba("la imagen pública tampoco", b.estado === 404);
b = await bajar(deJorge.imagen); prueba("…ni la que veían los demás profesores", b.estado === 404);
[s, j] = await publica(utp, idF); prueba("no se puede volver a publicar así", s === 400 && j.faltas[0].k === "imagen", j);
[s, j] = await api("/colegio/imagen/guardar", { sesion: adm, curso: C7, lista: { [de7.find((e) => e.nombre === conA[0].nombre).rut]: null } }); prueba("«sin registro» es lo mismo que no tener", (await una(utp, idF)).faltas[0].k === "imagen");
await api("/colegio/imagen/guardar", { sesion: adm, curso: C7, lista: { [de7.find((e) => e.nombre === conA[0].nombre).rut]: true } });
n = await una(ana, idF); [s, j] = await N(ana, "/enviar", { id: idF, t: n.t }); prueba("con la autorización de vuelta, su autora la envía otra vez", s === 200, j);
[s, j] = await publica(utp, idF); prueba("…y se publica", s === 200 && (await deFamilia(fam7)).noticias.some((x) => x.id === idF), j);

console.log("Sacar una noticia");
n = await una(utp, idF);
[s, j] = await N(ana, "/retirar", { id: idF, t: n.t }); prueba("un profesor no la retira", s === 403, j);
[s, j] = await N(ana, "/borrar", { id: idF, t: n.t }); prueba("…ni la borra publicada", s === 403, j);
[s, j] = await N(utp, "/retirar", { id: idF, t: n.t }); prueba("la dirección la retira", s === 200 && (await una(utp, idF)).estado === "retirada" && (await pagina("/noticias/" + idF)).estado === 404, j);
prueba("sigue en la lista de la dirección, no en la de los profesores", (await lista(utp, "publicadas")).noticias.some((x) => x.id === idF) && !(await lista(jorge, "publicadas")).noticias.some((x) => x.id === idF));
n = await una(utp, idF); [s, j] = await N(utp, "/borrar", { id: idF, t: n.t }); prueba("al borrarla se van también sus fotos", s === 200 && uno("SELECT COUNT(*) AS n FROM noticias_fotos WHERE noticia = ?", idF).n === 0, j);
await botar(); prueba("…a la papelera del Drive", !g.vivos().some((x) => /Un filtro/.test(x)), g.vivos());
prueba("lo borrado queda en el historial, por si hay que recuperarlo", !!uno("SELECT 1 FROM historial_docente WHERE tabla = 'noticias' AND clave = ? AND accion = 'borrar'", idF));

console.log("Galería y cambio de diseño");
[s, j, subidas] = await guarda(jorge, { diseno: "galeria", datos: { titulo: "Una semana llena de vida" }, fotos: foto(6), sinEst: true, cursos: [C8] }); const idG = j.id;
prueba("acepta hasta cuatro fotos", j.boletos.length === 4 && subidas.every((x) => x[0] === 200), j.boletos.length);
n = await una(jorge, idG); prueba("sin estudiantes en las fotos no pide marcar a nadie", n.sinEst && n.faltas.length === 0 && n.fotos.length === 4, n.faltas);
[s, j, subidas] = await guarda(jorge, { diseno: "galeria", datos: { titulo: "Una semana llena de vida" }, id: idG, t: n.t, fotos: [{ id: n.fotos[3].id }, { id: n.fotos[1].id }, foto()[0]], sinEst: true, cursos: [C8] }); const n2 = await una(jorge, idG);
prueba("se reordenan, se sacan y se agregan", n2.fotos.length === 3 && n2.fotos[0].id === n.fotos[3].id && n2.fotos[1].id === n.fotos[1].id && j.boletos.length === 1, n2.fotos);
[s, j] = await N(jorge, "/guardar", { diseno: "galeria", datos: { titulo: "Una sola" }, id: idG, t: n2.t, fotos: [{ id: n2.fotos[0].id }], sinEst: true }); prueba("con una sola avisa que faltan", (await una(jorge, idG)).faltas[0].k === "foto");
n = await una(jorge, idG); [s, j] = await N(jorge, "/guardar", { diseno: "titular", datos: { titulo: "Ahora sin fotos" }, id: idG, t: n.t, fotos: n.fotos.map((f) => ({ id: f.id })), sinEst: true, otros: true });
n = await una(jorge, idG); prueba("al pasar a un diseño sin foto, las fotos se van", n.fotos.length === 0 && n.sinEst === false && n.otros === false && n.faltas.length === 0, n);
[s, j] = await N(jorge, "/guardar", { diseno: "foto", datos: { titulo: "Robada" }, fotos: [{ id: subidas[0][1].foto.id }] }); prueba("no se puede usar la foto de otra noticia", s === 400, j);
await N(jorge, "/borrar", { id: idG, t: n.t });
for (const x of TODAS) {
  const datos = { etiqueta: "Tema", titulo: "Título de prueba", bajada: "Texto", numero: "94 %", frase: "Una frase", autor: "Elena Ríos", cargo: "Profesora", dia: "2027-03-11", hora: "19:00", lugar: "Gimnasio", filas: "Cuándo: viernes", nombre: "Tomás", curso: "8° B", nivel: "urgente", vence: "Hoy", cabecera: "Al día", otras: "Una\nDos" }, con = ["foto", "cita", "galeria", "felicita", "diario"].includes(x);
  [s, j] = await guarda(utp, { diseno: x, datos, fotos: con ? foto(x === "galeria" ? 2 : 1) : [], sinEst: true, cursos: [C5] }); const id = j.id;
  n = await una(utp, id); const [e2, j2] = await publica(utp, id), f5 = (await deFamilia(fam5)).noticias.find((y) => y.id === id), p2 = await pagina("/noticias/" + id);
  prueba(`el diseño «${x}» se escribe, se publica y se ve en la app y en la página`, n.faltas.length === 0 && e2 === 200 && !!f5 && f5.titulo.length > 3 && !!f5.imagen === con && p2.estado === 200 && /<canvas/.test(p2.texto) === !con, [n.faltas, j2, f5]);
  await N(utp, "/borrar", { id, t: (await una(utp, id)).t });
}
await botar(); prueba("al final no queda ninguna foto suelta en Drive", !g.vivos().some((x) => x.includes("/Noticias/")), g.vivos());

console.log("Lo que no se puede subir");
const pideBoleto = async (sesion, bytes) => { const [, x] = await N(sesion, "/guardar", { diseno: "foto", datos: { titulo: "Pruebas de fotos" }, fotos: [{ bytes, ancho: 10, alto: 10 }] }); return x; };
for (const [que, bytes, busca] of [["un PNG disfrazado", Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(900)]), /JPG/], ["una foto con datos del celular", jpgDePrueba(500, "Exif\0\0GPS"), /lugar/]]) {
  const x = await pideBoleto(ana, bytes.length), v = g.vivos().length; [s, j] = await sube(ana, x.boletos[0].boleto, bytes); prueba(`${que} no entra`, s === 400 && busca.test(j.error) && g.vivos().length === v, j); await N(ana, "/borrar", { id: x.id, t: x.t });
}
[s, j] = await N(ana, "/guardar", { diseno: "foto", datos: { titulo: "Grande" }, fotos: [{ bytes: 5 * 1024 * 1024, ancho: 1, alto: 1 }] }); prueba("más de 4 MB no entra", s === 413 && /pesa/.test(j.error), j);
let x = await pideBoleto(ana, JPG.length);
[s, j] = await sube(jorge, x.boletos[0].boleto); prueba("el boleto de una persona no le sirve a otra", s === 400, j);
[s, j] = await sube(ana, x.boletos[0].boleto, jpgDePrueba(10), { largo: 100 }); prueba("si el tamaño no es el que dijo, no se sube", s === 400 && /incompleto/.test(j.error), j);
[s, j] = await sube(ana, x.boletos[0].boleto, jpgDePrueba(10)); prueba("…ni si llega cortada", s >= 500 && /Se cortó/.test(j.error), j);
[s, j] = await enElFuturo(3 * HORA, () => sube(ana, x.boletos[0].boleto)); prueba("el boleto vence", s === 400 || s === 401, j);
g.corta = true; [s, j] = await sube(ana, x.boletos[0].boleto); g.corta = false;
prueba("si Google falla, lo dice y se puede intentar de nuevo", s >= 500 && !!j.error, j);
[s, j] = await sube(ana, x.boletos[0].boleto); prueba("…con el mismo boleto", s === 200, j);
[s, j] = await sube(ana, x.boletos[0].boleto); prueba("repetida, no la duplica", s === 200 && g.vivos().filter((y) => /Pruebas de fotos/.test(y)).length === 1, g.vivos());
n = await una(ana, x.id); await N(ana, "/borrar", { id: x.id, t: n.t }); x = await pideBoleto(ana, JPG.length); await N(ana, "/borrar", { id: x.id, t: x.t });
[s, j] = await sube(ana, x.boletos[0].boleto); prueba("si la noticia se borró entremedio, la foto no queda botada", s === 404, j);
await botar(); prueba("…ni en Drive", !g.vivos().some((y) => /Pruebas de fotos/.test(y)), g.vivos());
sq.prepare("INSERT INTO intentos (ip, fallos, hasta) VALUES (?, 80, ?) ON CONFLICT(ip) DO UPDATE SET fallos = 80").run("not|ana@colegio-ejemplo.test|" + new Intl.DateTimeFormat("sv", { timeZone: "America/Santiago" }).format(new Date()), Date.now() + DIA);
x = await pideBoleto(ana, JPG.length); [s, j] = await sube(ana, x.boletos[0].boleto); prueba("hay un tope de fotos por día", s === 429, j);
await N(ana, "/borrar", { id: x.id, t: x.t }); sq.exec("DELETE FROM intentos");
for (let i = 0; i < 40; i++) sq.prepare("INSERT INTO noticias (id, diseno, titulo, datos, estado, creado, t, autor) VALUES (?, 'titular', 'x', '{}', 'borrador', 1, 1, 'jorge@colegio-ejemplo.test')").run("lleno-" + i);
[s, j] = await N(jorge, "/guardar", matricula); prueba("hay un tope de noticias sin publicar por persona", s === 400 && /40 noticias sin publicar/.test(j.error), j);
j = await lista(jorge, "mias"); prueba("la lista viene de a 12", j.noticias.length === 12 && j.mas === true && (await lista(jorge, "mias", 3)).noticias.length === 4 && (await lista(jorge, "mias", 3)).mas === false);
sq.exec("DELETE FROM noticias WHERE id LIKE 'lleno-%'");
[s, j] = await N(ana, "/guardar", { ...matricula, texto: "mi clave es ghp" + "_abcdefghijklmnopqrstuvwxyz0123456789" }); prueba("una clave pegada por error no se guarda", s === 400 && /clave/.test(j.error), j);

console.log("Cuando Google falla");
[s, j] = await guarda(utp, { diseno: "foto", datos: { titulo: "Con foto y sin Google" }, fotos: foto(), sinEst: true }); const idS = j.id; await publica(utp, idS);
const enlace = (await deFamilia(fam5)).noticias.find((y) => y.id === idS).imagen;
g.caida = true; b = await bajar(enlace); prueba("la imagen no se ve, pero la app sigue", b.estado >= 500 && (await deFamilia(fam5)).noticias.some((y) => y.id === idS), b.estado); g.caida = false;
b = await bajar(enlace); prueba("cuando vuelve, se ve", b.estado === 200);

console.log("Respaldo y limpieza");
[s, j] = await api("/colegio/respaldo", { sesion: adm }); prueba("el respaldo completo trae las noticias, sus fotos y las autorizaciones", j.noticias.length === uno("SELECT COUNT(*) AS n FROM noticias").n && j.noticias_fotos.length === uno("SELECT COUNT(*) AS n FROM noticias_fotos").n && (j.autorizacion_imagen || (j.tablas || {}).autorizacion_imagen || []).length === uno("SELECT COUNT(*) AS n FROM autorizacion_imagen").n, Object.keys(j));
sq.exec("DELETE FROM respaldo_diario; DELETE FROM estado WHERE k = 'respaldo_diario'"); for (let i = 0; i < 5; i++) await cron(Date.UTC(2026, 11, 22, 6, 10 + i));
prueba("el respaldo de cada noche también", ["noticias|0", "noticias_fotos|0", "autorizacion_imagen|0"].every((p) => sq.prepare("SELECT 1 FROM respaldo_diario WHERE parte = ?").get(p)), sq.prepare("SELECT parte FROM respaldo_diario").all().map((y) => y.parte));
sq.prepare("INSERT INTO noticias_fotos (id, noticia, uso, t) VALUES ('vieja', 'nada', 'foto', 1)").run(); sq.prepare("INSERT INTO autorizacion_imagen (rut, si, por, t) VALUES ('2-7', 1, 'x', 1)").run();
await cron(Date.UTC(2026, 11, 24, 10, 0));
prueba("la limpieza saca las fotos que nunca llegaron y las autorizaciones de quienes se fueron hace dos años", !uno("SELECT 1 FROM noticias_fotos WHERE id = 'vieja'") && !uno("SELECT 1 FROM autorizacion_imagen WHERE rut = '2-7'") && uno("SELECT COUNT(*) AS n FROM autorizacion_imagen").n >= 5);

console.log("Mirar como otra persona, suspendido y plan sin app");
// Una sesión de soporte (de solo mirar), firmada como la firmaría el servidor
const carga = Buffer.from(JSON.stringify({ r: "p", id: "ana@colegio-ejemplo.test", v: uno("SELECT version FROM profesores WHERE correo = 'ana@colegio-ejemplo.test'").version, s: 1, e: Date.now() + HORA })).toString("base64url");
const como = `${carga}.${createHmac("sha256", "curso|" + JSON.parse(uno("SELECT v FROM estado WHERE k = 'llave_curso'").v) + "|" + env.LLAVE_SECRETA).update(carga).digest("base64url")}`;
[s, j] = await N(como, "", { ver: "mias" }); prueba("mirando como la profesora se ven sus noticias", s === 200 && j.ver === "mias", j);
[s, j] = await N(como, "/guardar", matricula); prueba("…sin cambiar nada", s === 403 && /otra persona/.test(j.error), j);
await modulos(adm, { appNoticias: false }); prueba("apagar la app esconde las noticias a las familias al tiro", !("noticias" in (await deFamilia(fam5))) && (await bajar(enlace)).estado === 404);
await modulos(adm, { appNoticias: true, webNoticias: false }); prueba("apagar la página la cierra al tiro", (await pagina("/noticias/")).estado === 404 && (await pagina("/noticias/" + idM)).estado === 404);
await modulos(adm, { webNoticias: true, noticias: false }); prueba("apagar «Noticias» apaga las tres", (await pagina("/noticias/")).estado === 404 && !("noticias" in (await deFamilia(fam5))) && (await N(ana, "", {}))[0] === 403);
await modulos(adm, { noticias: true });
env.SUSPENDIDO = "1"; prueba("suspendido, ni la página ni las fotos", (await pagina("/noticias/")).estado === 404 && (await bajar(enlace)).estado === 404); delete env.SUSPENDIDO;
env.PLAN = "intranet"; await api("/colegio/datos", { sesion: adm }); [s, j] = await N(utp, "", { ver: "publicadas" }); prueba("en el plan sin app, la página pública funciona igual", j.app === false && j.web === true && (await pagina("/noticias/")).estado === 200, j.app); delete env.PLAN; await api("/colegio/datos", { sesion: adm });

console.log("Otro colegio: todo separado");
const base2 = crearBase(), { default: w2 } = await import("../servidor/worker.js?colegio=2");
const en = { w: w2, env: { DB: base2.DB, ASSETS, CORREO_URL: "https://correo.prueba/exec", CORREO_CLAVE: "x", ADMIN_CORREO: "direccion@otro-colegio.test", ADMIN_NOMBRE: "Dirección Dos", COLEGIO_NOMBRE: "Colegio Dos" } }, ex = { en };
const adm2 = await entrar("direccion@otro-colegio.test", undefined, ex); await modulos(adm2, { noticias: true, webNoticias: true, appNoticias: true }, ex);
prueba("el otro colegio no ve ninguna de estas noticias", (await lista(adm2, "publicadas", 0, ex)).noticias.length === 0 && (await N(adm2, "/una", { id: idM }, ex))[0] === 404 && (await pagina("/noticias/" + idM, ex)).estado === 404);
b = await bajar(enlace, ex); prueba("un enlace de un colegio no abre en otro", b.estado === 404);
[s, j] = await N(adm2, "/guardar", { diseno: "foto", datos: { titulo: "x" }, fotos: foto() }, ex); prueba("sin su propio Drive no puede subir fotos", s === 503, j);

resumen();
