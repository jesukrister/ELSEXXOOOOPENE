// Prueba completa del servidor con un colegio inventado: instalar, configurar, cargar listas, entrar, notas,
// anotaciones, módulos apagados, seguridad y respaldo.   node pruebas/api.test.mjs
import { api, entrar, env, w, sq, correos, estado, rutDe, NOMBRES, APELLIDOS, prueba, resumen, ORIGEN } from "./arnes.mjs";

console.log("Instalación");
let [s, j] = await api("/estado");
prueba("/estado responde y la base queda lista", s === 200 && j.ok && j.version, j);
prueba("la primera cuenta de administración se creó sola", j.admin === true, j);
prueba("el correo está configurado", j.correo === true, j);
[s, j] = await api("/config");
prueba("/config trae el nombre del colegio", j.nombre === "Colegio Ejemplo", j);
prueba("/config no trae datos personales", !JSON.stringify(j).includes("@"), j);
prueba("todos los módulos parten activos, menos las anotaciones en la app, el banco de materiales y las noticias (con todos sus interruptores)", Object.entries(j.modulos).every(([k, v]) => v === !["appAnotaciones", "materiales", "appMateriales", "noticias", "appNoticias", "webNoticias"].includes(k)), j.modulos);
const html = await w.fetch(new Request(ORIGEN + "/intranet/"), env);
prueba("la intranet se sirve desde publico/", html.status === 200 && (await html.text()).includes("intranet.js"));
const raiz = await w.fetch(new Request(ORIGEN + "/"), env);
prueba("la raíz muestra la portada (app e intranet)", raiz.status === 200 && /app\/[\s\S]*intranet\//.test(await raiz.text()));

console.log("Seguridad básica");
[s] = await api("/colegio/datos", { sesion: "x" }, { origen: "https://otro-sitio.test" });
prueba("otro sitio no puede llamar al servidor", s === 403);
[s, j] = await api("/colegio/datos", { sesion: "inventada" });
prueba("sin sesión no se administra", s === 401, j);
[s, j] = await api("/curso/codigo", { quien: "profe", id: "nadie@colegio-ejemplo.test" });
prueba("un correo que no está en la lista no recibe código", s === 404, j);

console.log("Administración: datos del colegio");
const adm = await entrar("direccion@colegio-ejemplo.test");
prueba("la administración entra con código + contraseña", !!adm);
prueba("el correo del código lleva el nombre del colegio", correos.some((c) => c.codigo && c.colegio === "Colegio Ejemplo"), correos.at(-1));
[s, j] = await api("/colegio/datos", { sesion: adm });
prueba("/colegio/datos responde", s === 200 && j.colegio && Array.isArray(j.profesores), j);
const CURSOS = [
  { nombre: "1° básico A", asignaturas: [] },
  { nombre: "7° básico A", asignaturas: ["Lenguaje y Comunicación", "Matemática", "Historia", "Ciencias Naturales", "Inglés", "Educación Física"] },
  { nombre: "2° medio A", asignaturas: ["Lengua y Literatura", "Matemática", "Biología", "Física", "Química", "Historia"] },
];
[s, j] = await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo del Valle", corto: "Ejemplo", color: "#2d6a4f", cursos: CURSOS, encargado: "Inspectoría General", avisar: ["inspectoria@colegio-ejemplo.test", "convivencia@colegio-ejemplo.test"] }, ajustes: { pesoProceso: 30 } });
prueba("se guardan nombre, color, cursos y a quién avisar", s === 200 && j.colegio.nombre === "Colegio Ejemplo del Valle" && j.colegio.cursos.length === 3, j);
[s, j] = await api("/colegio/guardar", { sesion: adm, colegio: { logo: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" } });
prueba("un logo SVG no se acepta (podría traer código)", !j.colegio || !j.colegio.logo, j.colegio && j.colegio.logo);
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
[s, j] = await api("/colegio/guardar", { sesion: adm, colegio: { logo: png } });
const logo = await w.fetch(new Request(ORIGEN + "/logo"), env);
prueba("un logo PNG se guarda y se sirve en /logo", logo.status === 200 && logo.headers.get("Content-Type") === "image/png");
[s, j] = await api("/config");
prueba("/config refleja los cambios", j.nombre === "Colegio Ejemplo del Valle" && j.color === "#2d6a4f" && j.cursos.length === 3 && j.logo.startsWith("/logo"), j);
prueba("un curso sin asignaturas usa las de base", j.cursos[0].asignaturas.includes("Matemática") && j.cursos[0].asignaturas.length >= 8, j.cursos[0]);

console.log("Administración: estudiantes");
const filas = [];
NOMBRES.forEach((n, i) => { const [a1, a2] = APELLIDOS[i % 10].split(" "); filas.push({ fila: i + 2, rut: rutDe(24000000 + i), nombre: `${a1} ${a2} ${n}`, curso: i < 16 ? "7° básico A" : "2° medio A" }); });
filas.push({ fila: 99, rut: "12.345.678-0", nombre: "RUT Malo", curso: "7° básico A" });
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, filas });
prueba("la carga primero muestra cuántos están bien y cuáles fallan", j.revisar && j.buenas === 24 && j.malas.length === 1 && /RUT/.test(j.malas[0].motivo), j);
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, filas, guardar: true });
prueba("se guardan los estudiantes válidos", j.ok && j.guardados === 24, j);
[s, j] = await api("/colegio/estudiantes", { sesion: adm, curso: "7° básico A" });
prueba("la administración ve el curso con RUT", j.estudiantes.length === 16 && j.estudiantes[0].rut, j.estudiantes && j.estudiantes.length);
// Reemplazar: sale uno del 7° básico
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, filas: filas.filter((f) => f.curso === "7° básico A" && f.fila !== 2), guardar: true, reemplazar: true });
prueba("reemplazar la lista saca a quien ya no viene", j.ok && j.salen === 1, j);
[s, j] = await api("/colegio/estudiantes/guardar", { sesion: adm, rut: rutDe(24000000), nombre: "Rojas Díaz Ana", curso: "7° básico A" });
prueba("agregar un estudiante a mano", j.ok, j);

console.log("Administración: profesores");
const PROFES = [
  { correo: "jefa7@colegio-ejemplo.test", nombre: "Carmen Profesora Prueba", cursos: ["7° básico A"], asignaturas: { "7° básico A": ["Lenguaje y Comunicación"] } },
  { correo: "mate@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: ["7° básico A", "2° medio A"], asignaturas: { "7° básico A": ["Matemática"], "2° medio A": ["Matemática"] } },
  { correo: "malo", nombre: "Sin correo" },
];
[s, j] = await api("/colegio/profesores/importar", { sesion: adm, profesores: PROFES });
prueba("la carga de profesores avisa el correo malo", j.revisar && j.buenas === 2 && j.malas.length === 1, j);
[s, j] = await api("/colegio/profesores/importar", { sesion: adm, profesores: PROFES, guardar: true });
prueba("se guardan los profesores", j.ok && j.guardados === 2, j);
[s, j] = await api("/colegio/profesores/guardar", { sesion: adm, profesor: { correo: "direccion@colegio-ejemplo.test", nombre: "Dirección", cursos: [], admin: false } });
[s, j] = await api("/colegio/datos", { sesion: adm });
prueba("nadie se quita a sí mismo la administración", j.profesores.find((p) => p.correo === "direccion@colegio-ejemplo.test").admin === true, j.profesores);
[s, j] = await api("/colegio/profesores/borrar", { sesion: adm, correo: "direccion@colegio-ejemplo.test" });
prueba("nadie borra su propia cuenta", s === 400, j);
[s, j] = await api("/colegio/jefe", { sesion: adm, curso: "7° básico A", correo: "jefa7@colegio-ejemplo.test" });
prueba("asignar profesora jefe", j.ok, j);
const antes = correos.length;
[s, j] = await api("/colegio/profesores/invitar", { sesion: adm, correos: ["jefa7@colegio-ejemplo.test", "mate@colegio-ejemplo.test"] });
const inv = correos.slice(antes);
prueba("las invitaciones salen por correo", j.ok && j.enviados === 2 && inv.length === 2, j);
prueba("la invitación trae el enlace y el nombre del colegio", inv[0].cuerpo.includes(ORIGEN + "/intranet/#primeravez=") && inv[0].cuerpo.includes("Colegio Ejemplo del Valle"), inv[0] && inv[0].cuerpo);

console.log("Profesores: intranet");
const jefa = await entrar("jefa7@colegio-ejemplo.test");
const mate = await entrar("mate@colegio-ejemplo.test");
[s, j] = await api("/curso/intranet", { sesion: jefa });
prueba("la intranet de la profesora responde", s === 200, j);
prueba("ve su curso y que es jefa", JSON.stringify(j).includes("7° básico A"), j);
prueba("sus módulos vienen de la configuración", j.notas === true && j.anotaciones === true && j.admin !== true, { notas: j.notas, anotaciones: j.anotaciones, admin: j.admin });
[s, j] = await api("/curso/intranet/curso", { sesion: jefa, curso: "7° básico A" });
prueba("la lista del curso llega sin RUT", s === 200 && j.estudiantes.length === 16 && !JSON.stringify(j).match(/24\d{6}-/), j.estudiantes && j.estudiantes.slice(0, 2));
const ids = j.estudiantes.map((e) => e.id);

console.log("Notas");
[s, j] = await api("/curso/evaluaciones", { sesion: mate, curso: "7° básico A" });
prueba("el profesor de Matemática ve solo su asignatura", JSON.stringify(j.asignaturas) === JSON.stringify(["Matemática"]), j.asignaturas);
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: mate, curso: "7° básico A", asignatura: "Lenguaje y Comunicación", tipo: "Prueba", titulo: "Lectura", notas: {} });
prueba("no puede poner notas en otra asignatura", s === 400, j);
const notas = Object.fromEntries(ids.slice(0, 10).map((id, i) => [id, (4 + i * 0.3).toFixed(1)]));
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: mate, curso: "7° básico A", asignatura: "Matemática", tipo: "Prueba", titulo: "Fracciones", fecha: "2026-04-10", notas });
prueba("guarda una prueba con 10 notas", j.ok && j.conNota === 10, j);
const evId = j.id;
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: mate, curso: "7° básico A", asignatura: "Matemática", tipo: "Trabajo", titulo: "Maqueta", dos: true, partes: { [ids[0]]: ["6.0", "5.0"] } });
[s, j] = await api("/curso/evaluaciones", { sesion: mate, curso: "7° básico A" });
const maqueta = j.evaluaciones.find((e) => e.titulo === "Maqueta");
prueba("trabajo en dos partes con el peso de proceso del colegio (30 %)", maqueta && maqueta.notas[ids[0]] === "5.3", maqueta);
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: mate, curso: "7° básico A", id: evId, asignatura: "Matemática", tipo: "Prueba", titulo: "Fracciones", notas: { [ids[0]]: "9,5" } });
prueba("una nota fuera de 1,0 a 7,0 se rechaza", s === 400, j);
[s, j] = await api("/curso/evaluaciones", { sesion: jefa, curso: "7° básico A" });
prueba("la jefa ve las notas de Matemática de su curso (solo lectura)", j.evaluaciones.some((e) => e.id === evId && !e.puede), j.evaluaciones && j.evaluaciones.map((e) => [e.titulo, e.puede]));
[s, j] = await api("/curso/evaluaciones/borrar", { sesion: mate, curso: "7° básico A", id: evId });
[s, j] = await api("/curso/evaluaciones/versiones", { sesion: mate, curso: "7° básico A" });
prueba("una evaluación borrada se puede recuperar", j.versiones.some((v) => v.titulo === "Fracciones"), j);
[s, j] = await api("/curso/evaluaciones/recuperar", { sesion: mate, curso: "7° básico A", h: j.versiones.find((v) => v.titulo === "Fracciones").h });
prueba("…y vuelve con sus notas", j.ok && sq.prepare("SELECT notas FROM evaluaciones WHERE id = ?").get(evId).notas.length > 20, j);
[s, j] = await api("/panel/evaluaciones", {}, { auth: "Sesion " + mate });
prueba("«Notas de todos los cursos» no se abre sin administración", s === 403, j);
[s, j] = await api("/panel/evaluaciones", {}, { auth: "Sesion " + adm });
prueba("la administración ve todos los cursos", s === 200 && j.cursos.length >= 3, j);

console.log("Anotaciones");
[s, j] = await api("/curso/anotaciones", { sesion: jefa, curso: "7° básico A" });
prueba("trae las faltas de ejemplo y a quién se avisa", s === 200 && j.faltas.length >= 6 && j.encargado === "Inspectoría General" && j.conAviso, { n: j.faltas && j.faltas.length, enc: j.encargado });
const leve = j.faltas.find((f) => f.g === "leve"), grave = j.faltas.find((f) => f.g === "grave");
const antes2 = correos.length;
[s, j] = await api("/curso/anotaciones/guardar", { sesion: jefa, curso: "7° básico A", id: ids[1], codigo: leve.c, asignatura: "Lenguaje y Comunicación" });
prueba("una falta leve se anota sin correo", s === 200 && correos.length === antes2, j);
[s, j] = await api("/curso/anotaciones/guardar", { sesion: jefa, curso: "7° básico A", id: ids[2], codigo: grave.c, asignatura: "Lenguaje y Comunicación", nota: "Descripción de prueba" });
const av = correos.slice(antes2);
prueba("una falta grave avisa por correo a quienes eligió el colegio", s === 200 && av.length === 2 && av.every((c) => c.tipo === "mensaje"), { s, j, av: av.map((c) => c.para) });
prueba("el correo de aviso no trae el RUT", av.length && !JSON.stringify(av).match(/24\d{6}-/));
[s, j] = await api("/colegio/faltas", { sesion: adm, faltas: [{ c: "A1", g: "leve", corto: "Atraso", texto: "Llega tarde a clases" }, { c: "B1", g: "grave", corto: "Agresión verbal", texto: "Insulta a un compañero" }] });
prueba("el colegio carga su propio reglamento", j.ok && j.faltas.length === 2, j);
[s, j] = await api("/curso/anotaciones", { sesion: jefa, curso: "7° básico A" });
prueba("las anotaciones antiguas conservan su nombre", j.faltas.length === 2 && j.anotaciones.every((a) => a.corto), j.anotaciones && j.anotaciones.map((a) => a.corto));

console.log("Módulos apagados");
[s, j] = await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { anotaciones: false, entrevistas: false } } });
[s, j] = await api("/curso/anotaciones", { sesion: jefa, curso: "7° básico A" });
prueba("si el colegio no contrató anotaciones, el servidor no las atiende", s === 403 && j.apagada, j);
[s, j] = await api("/curso/intranet", { sesion: jefa });
prueba("…y la intranet no las muestra", j.anotaciones === false && j.entrevistas === false, { a: j.anotaciones, e: j.entrevistas });
[s, j] = await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { anotaciones: true, entrevistas: true } } });

console.log("Pruebas y hojas de respuestas (CorrigeYa dentro de la intranet)");
{
  let [s1, i1] = await api("/curso/intranet", { sesion: mate });
  const [, i2] = await api("/curso/intranet", { sesion: jefa });
  prueba("el módulo parte encendido y la intranet lo muestra", s1 === 200 && i1.pruebas === true && !!i1.corrigeya, { pruebas: i1.pruebas, cy: i1.corrigeya });
  prueba("cada profe tiene su código de perfil (32 caracteres, firmado)", /^[0-9a-f]{32}$/.test(i1.corrigeya.perfil) && /^[0-9a-f]{32}$/.test(i2.corrigeya.perfil) && i1.corrigeya.perfil !== i2.corrigeya.perfil, [i1.corrigeya, i2.corrigeya]);
  const [, i3] = await api("/curso/intranet", { sesion: mate });
  prueba("el código de perfil no cambia entre visitas", i3.corrigeya.perfil === i1.corrigeya.perfil);
  const [, c7] = await api("/curso/intranet/curso", { sesion: jefa, curso: "7° básico A" });
  const [pieId, difId] = [c7.estudiantes[1].id, c7.estudiantes[2].id];
  let [sa, ja] = await api("/curso/intranet/apoyo", { sesion: jefa, curso: "7° básico A", id: pieId, tipos: ["PIE"], medidas: ["Más tiempo en las evaluaciones"] });
  prueba("la jefa anota un estudiante PIE", sa === 200 && ja.ok, ja);
  [sa, ja] = await api("/curso/intranet/apoyo", { sesion: jefa, curso: "7° básico A", id: difId, tipos: ["Evaluación diferenciada"] });
  const [sc, cy] = await api("/curso/intranet/corrigeya", { sesion: mate });
  prueba("CorrigeYa recibe el colegio, el logo y el profe", sc === 200 && cy.colegio.nombre === "Colegio Ejemplo del Valle" && cy.colegio.logo.startsWith("data:image/png;base64,") && cy.profesor.nombre === "Jorge Matemática Prueba" && cy.anio === i1.anio, { colegio: cy.colegio && cy.colegio.nombre, profe: cy.profesor });
  prueba("…sus cursos en el orden del colegio, con sus asignaturas", JSON.stringify(cy.cursos.map((c) => [c.curso, c.asignaturas])) === JSON.stringify([["7° básico A", ["Matemática"]], ["2° medio A", ["Matemática"]]]), cy.cursos.map((c) => [c.curso, c.asignaturas]));
  const k7 = cy.cursos[0];
  prueba("…la lista en el orden de la intranet, con N° de lista desde el 1", k7.estudiantes.length === c7.estudiantes.length && k7.estudiantes.every((e, i) => e.n === i + 1 && e.nombre === c7.estudiantes[i].nombre), k7.estudiantes.slice(0, 3));
  prueba("…PIE solo para quien tiene PIE o PACI (la evaluación diferenciada no)", k7.estudiantes.filter((e) => e.pie).map((e) => e.n).join() === "2", k7.estudiantes.filter((e) => e.pie));
  prueba("…nunca el RUT, el correo ni el detalle de los apoyos", !/\d{6,8}-[\dkK]/.test(JSON.stringify(cy)) && !JSON.stringify(cy).includes("@") && !JSON.stringify(cy).includes("Más tiempo"), JSON.stringify(cy).slice(0, 200));
  const [, cj] = await api("/curso/intranet/corrigeya", { sesion: jefa });
  prueba("cada profe recibe solo sus cursos", JSON.stringify(cj.cursos.map((c) => [c.curso, c.asignaturas])) === JSON.stringify([["7° básico A", ["Lenguaje y Comunicación"]]]), cj.cursos.map((c) => c.curso));
  const [sx] = await api("/curso/intranet/corrigeya", { sesion: "inventada" });
  prueba("sin sesión no hay datos para CorrigeYa", sx === 401);
  const pagina = await (await w.fetch(new Request(ORIGEN + "/intranet/"), env)).text();
  prueba("la intranet solo deja abrir corrigeya.cl en un recuadro", pagina.includes("frame-src https://corrigeya.cl;") && pagina.includes('id="inCy"'));
  await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { pruebas: false } } });
  [s1, i1] = await api("/curso/intranet", { sesion: mate });
  prueba("apagado: la intranet no lo muestra", i1.pruebas === false && !i1.corrigeya, { pruebas: i1.pruebas, cy: i1.corrigeya });
  const [so, jo] = await api("/curso/intranet/corrigeya", { sesion: mate });
  prueba("apagado: el servidor no entrega los datos", so === 403 && /no están activas/.test(jo.error), jo);
  await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { pruebas: true } } });
  await api("/curso/intranet/apoyo/borrar", { sesion: jefa, curso: "7° básico A", id: pieId });
  await api("/curso/intranet/apoyo/borrar", { sesion: jefa, curso: "7° básico A", id: difId });
}

console.log("PIN y sesión");
[s, j] = await api("/curso/pin/crear", { sesion: mate, pin: "4826" });
prueba("crear un PIN en un equipo", s === 200 && j.ok && j.equipo, j);
const equipo = j.equipo;
[s, j] = await api("/curso/pin/crear", { sesion: mate, pin: "1234" });
prueba("un PIN fácil (1234) se rechaza", s === 400, j);
[s, j] = await api("/curso/pin/entrar", { pin: "0000", equipo });
prueba("un PIN equivocado no entra", s === 401 && !j.sesion, j);
[s, j] = await api("/curso/pin/entrar", { pin: "4826", equipo });
prueba("entrar con el PIN", s === 200 && j.sesion, j);
[s, j] = await api("/curso/entrar", { correo: "mate@colegio-ejemplo.test", clave: "otra-clave-mala" });
prueba("una contraseña mala no entra", s === 401 || s === 403 || s === 400, j);
[s, j] = await api("/colegio/datos", { sesion: mate });
prueba("un profesor sin administración no entra al panel", s === 403, j);

console.log("Respaldo y tareas");
[s, j] = await api("/colegio/respaldo", { sesion: adm });
prueba("el respaldo trae todo el colegio", j.estudiantes.length === 24 && j.evaluaciones.length === 2 && j.anotaciones.length === 2 && j.profesores.length === 3, { e: j.estudiantes && j.estudiantes.length, ev: j.evaluaciones && j.evaluaciones.length });
[s, j] = await api("/colegio/registro", { sesion: adm });
prueba("cada cambio de la administración queda registrado", j.registro.length >= 8, j.registro && j.registro.length);
// 3:30 de la mañana de Chile (06:30 UTC en verano)
const ctx = { waits: [], waitUntil(p) { this.waits.push(p); } };
await w.scheduled({ scheduledTime: Date.UTC(2026, 11, 12, 6, 30) }, env, ctx);
await Promise.all(ctx.waits);
const rd = sq.prepare("SELECT COUNT(*) AS n FROM respaldo_diario").get().n;
prueba("la copia diaria de las 3 AM se guarda en la base", rd > 0, rd);

console.log("Servicio suspendido");
env.SUSPENDIDO = "1";
[s, j] = await api("/curso/intranet", { sesion: jefa });
prueba("suspendido: la intranet de los profesores no abre", s === 503 && j.suspendida, j);
[s, j] = await api("/colegio/respaldo", { sesion: adm });
prueba("suspendido: el colegio igual descarga su respaldo", s === 200 && j.estudiantes.length === 24, s);
[s, j] = await api("/estado");
prueba("suspendido: /estado lo dice", j.suspendido === true, j);
delete env.SUSPENDIDO;
[s, j] = await api("/curso/intranet", { sesion: jefa });
prueba("al reactivar vuelve a funcionar", s === 200, j);

console.log("Correo caído");
estado.correoFalla = true;
[s, j] = await api("/curso/codigo", { quien: "profe", id: "jefa7@colegio-ejemplo.test" });
prueba("si el correo falla, el profesor ve un aviso claro", s >= 400 && j.error, j);
estado.correoFalla = false;
[s, j] = await api("/estado");
prueba("/estado sigue respondiendo", s === 200, j);

resumen();
