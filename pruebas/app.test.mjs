// Prueba de la app de las familias, los estudiantes y los directivos, con un colegio inventado: códigos de acceso,
// entrar con RUT y código, notas, agenda, avisos, anotaciones, notificaciones (con un servicio de prueba), resumen
// para directivos, cambiar códigos, módulos apagados, plan sin app y seguridad.   node pruebas/app.test.mjs
import { api, entrar, env, w, sq, estado, empujes, rutDe, NOMBRES, APELLIDOS, prueba, resumen, ORIGEN } from "./arnes.mjs";

// Hora de Chile en enero (verano, UTC-3): 10:00 de Chile = 13:00 UTC
const chile = (dia, hora) => Date.UTC(2027, 0, dia, hora + 3, 0);
const cron = async (t) => { const ctx = { w: [], waitUntil(p) { this.w.push(p); } }; await w.scheduled({ scheduledTime: t }, env, ctx); await Promise.all(ctx.w); };
const mensajes = async (endpoint) => (await api("/push/mensajes", { endpoint }))[1].mensajes || [];
const RUT_EN = (o) => /\b2[45]\d{6}-[\dK]\b/.test(JSON.stringify(o));
let s, j;

console.log("Preparar un colegio");
const adm = await entrar("direccion@colegio-ejemplo.test");
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo del Valle", corto: "Ejemplo", color: "#2d6a4f",
  cursos: [{ nombre: "7° básico A", asignaturas: ["Lenguaje y Comunicación", "Matemática", "Inglés"] }, { nombre: "8° básico A", asignaturas: ["Lenguaje y Comunicación", "Matemática"] }],
  avisar: ["inspectoria@colegio-ejemplo.test"] } });
const filas = NOMBRES.slice(0, 20).map((n, i) => { const [a1, a2] = APELLIDOS[i % 10].split(" "); return { rut: rutDe(25000000 + i), nombre: `${a1} ${a2}, ${n}`, curso: i < 12 ? "7° básico A" : "8° básico A" }; });
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, filas, guardar: true });
prueba("se cargan 20 estudiantes", j.ok && j.guardados === 20, j);
[s, j] = await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: [
  { correo: "jefa7@colegio-ejemplo.test", nombre: "Carmen Jefa Prueba", cursos: ["7° básico A"], asignaturas: { "7° básico A": ["Lenguaje y Comunicación"] } },
  { correo: "mate@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: ["7° básico A", "8° básico A"], asignaturas: { "7° básico A": ["Matemática"], "8° básico A": ["Matemática"] } },
  { correo: "utp@colegio-ejemplo.test", nombre: "Paula UTP Prueba", cursos: [], directivo: true },
] });
prueba("se cargan los profesores (uno marcado como directivo)", j.ok && j.guardados === 3, j);
await api("/colegio/jefe", { sesion: adm, curso: "7° básico A", correo: "jefa7@colegio-ejemplo.test" });
[s, j] = await api("/colegio/datos", { sesion: adm });
prueba("la administración ve quién es directivo", j.profesores.find((p) => p.correo === "utp@colegio-ejemplo.test").directivo === true, j.profesores);
prueba("la administración sabe que el plan trae la app", j.planApp === true && j.modulosApp.includes("app"), { planApp: j.planApp });
const jefa = await entrar("jefa7@colegio-ejemplo.test"), mate = await entrar("mate@colegio-ejemplo.test"), utp = await entrar("utp@colegio-ejemplo.test");

console.log("La app se sirve con el nombre del colegio");
let r = await w.fetch(new Request(ORIGEN + "/app/"), env);
prueba("/app/ se sirve desde publico/", r.status === 200 && (await r.text()).includes("app.js"));
r = await w.fetch(new Request(ORIGEN + "/app/manifest.webmanifest"), env);
const man = await r.json();
prueba("el manifiesto de la app lleva el nombre del colegio", r.headers.get("Content-Type").includes("manifest") && man.name === "Colegio Ejemplo del Valle" && man.short_name === "Ejemplo" && man.start_url === "/app/", man);
r = await w.fetch(new Request(ORIGEN + "/icono/192.png"), env);
prueba("sin logo, la app usa el ícono genérico", r.status === 200 && r.headers.get("Content-Type") === "image/png");
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
await api("/colegio/guardar", { sesion: adm, colegio: { logo: png }, iconos: { i180: png, i192: png, i512: png } });
r = await w.fetch(new Request(ORIGEN + "/icono/512.png"), env);
const bytes = new Uint8Array(await r.arrayBuffer());
prueba("con logo, el ícono sale del logo del colegio", r.status === 200 && bytes.length < 200, bytes.length);
r = await w.fetch(new Request(ORIGEN + "/app/manifest.webmanifest"), env);
prueba("el manifiesto cambia de versión del ícono", (await r.json()).icons[0].src !== man.icons[0].src);

console.log("Códigos de acceso");
[s, j] = await api("/colegio/app/codigos", { sesion: adm, curso: "7° básico A" });
prueba("la administración obtiene los códigos del curso (apoderado y estudiante)", s === 200 && j.estudiantes.length === 12 && j.nuevos === 24 && j.roles.join() === "apo,est", { s, n: j.estudiantes && j.estudiantes.length, nuevos: j.nuevos });
prueba("cada código tiene 8 letras y números, sin 0, O, 1 ni I", j.estudiantes.every((e) => /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(e.apo.codigo) && e.apo.codigo !== e.est.codigo), j.estudiantes[0]);
const hoja = j.estudiantes;
[s, j] = await api("/colegio/app/codigos", { sesion: adm, curso: "7° básico A" });
prueba("al volver a abrir el curso salen los mismos códigos (para reimprimir)", j.nuevos === 0 && j.estudiantes[0].apo.codigo === hoja[0].apo.codigo, j.nuevos);
const dbCodigo = sq.prepare("SELECT hash, cifrado FROM accesos_app LIMIT 1").get();
prueba("en la base el código no está a la vista (huella y cifrado)", !JSON.stringify(dbCodigo).includes(hoja[0].apo.codigo.replace("-", "")), dbCodigo);
[s, j] = await api("/colegio/app/codigos", { sesion: mate, curso: "7° básico A" });
prueba("un profesor sin administración no ve los códigos", s === 403, j);

console.log("Familias: entrar");
const ana = hoja.find((e) => e.nombre.includes("Ana")), bruno = hoja.find((e) => e.nombre.includes("Bruno"));
[s, j] = await api("/familia/entrar", { rut: ana.rut, codigo: "AAAA-BBBB" });
prueba("con un código equivocado no entra (y el mensaje no dice si el RUT existe)", s === 401 && /RUT o el código/.test(j.error), j);
[s, j] = await api("/familia/entrar", { rut: rutDe(29999999), codigo: ana.apo.codigo });
prueba("con un RUT que no está, el mismo mensaje", s === 401 && /RUT o el código/.test(j.error), j);
const conPuntos = ana.rut.replace(/^(\d{2})(\d{3})(\d{3})-/, "$1.$2.$3-");
[s, j] = await api("/familia/entrar", { rut: conPuntos, codigo: ana.apo.codigo.toLowerCase() });
prueba("el apoderado entra con el RUT con puntos y el código en minúsculas", s === 200 && j.sesion && j.rol === "apo" && j.estudiante.curso === "7° básico A", j);
prueba("el nombre se muestra «Nombre Apellido»", j.estudiante.corto === "Ana Rojas", j.estudiante);
const sAna = j.sesion;
[s, j] = await api("/familia/entrar", { rut: ana.rut.replace("-", ""), codigo: ana.est.codigo.replace("-", " ") });
prueba("la estudiante entra con su propio código", s === 200 && j.rol === "est", j);
const sAnaEst = j.sesion;
[s, j] = await api("/familia/entrar", { rut: bruno.rut, codigo: bruno.apo.codigo });
const sBruno = j.sesion;
prueba("otro apoderado entra (hermanos en la misma app)", !!sBruno, j);
prueba("la sesión no trae el código", !sAna.includes(ana.apo.codigo.replace("-", "")));

console.log("Familias: ver");
[s, j] = await api("/familia/estudiante", { sesion: sAna });
prueba("la familia ve al estudiante, su curso y su profesora jefe", s === 200 && j.estudiante.curso === "7° básico A" && j.jefe === "Carmen Jefa Prueba", j);
prueba("parte sin notas, sin fechas y sin avisos", j.notas.asignaturas.length === 0 && j.agenda.length === 0 && j.avisos.length === 0, j);
prueba("las anotaciones no se ven (vienen apagadas)", j.ver.anotaciones === false && !j.anotaciones, j.ver);
[s, j] = await api("/familia/estudiante", { sesion: sAna.slice(0, -3) + "abc" });
prueba("una sesión alterada no sirve", s === 401 && j.salir, j);

console.log("Notificaciones: activar");
[s, j] = await api("/push/clave");
prueba("la llave pública de las notificaciones", s === 200 && /^[A-Za-z0-9_-]{80,}$/.test(j.clave), j);
const CEL = "https://push.prueba/celular-ana", CEL_EST = "https://push.prueba/celular-estudiante";
[s, j] = await api("/familia/push", { endpoint: CEL, sesiones: [sAna, sBruno, "inventada"] });
prueba("un celular se liga a los dos estudiantes de la familia", j.ok && j.estudiantes === 2, j);
[s, j] = await api("/familia/push", { endpoint: CEL_EST, sesiones: [sAnaEst] });
[s, j] = await api("/familia/push", { endpoint: "https://push.prueba/x", sesiones: ["inventada"] });
prueba("sin una sesión válida no se registra un celular", s === 401, j);
empujes.length = 0;
[s, j] = await api("/familia/push/probar", { endpoint: CEL });
prueba("«Enviar una prueba» llega al celular", j.ok && j.enviadas === 1 && empujes.length === 1 && empujes[0].endpoint === CEL, { j, empujes });
prueba("la notificación va firmada (VAPID)", /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/.test(empujes[0].auth), empujes[0].auth);
let m = await mensajes(CEL);
prueba("el celular lee el texto de la prueba", m.length === 1 && /Prueba recibida/.test(m[0].titulo), m);
prueba("y el texto ya no queda guardado", (await mensajes(CEL)).length === 0);

console.log("Notas nuevas → familias");
[s, j] = await api("/curso/intranet/curso", { sesion: mate, curso: "7° básico A" });
const ids = j.estudiantes.map((e) => e.id), idAna = j.estudiantes.find((e) => e.nombre.includes("Ana")).id, idBruno = j.estudiantes.find((e) => e.nombre.includes("Bruno")).id;
[s, j] = await api("/curso/evaluaciones", { sesion: mate, curso: "7° básico A" });
prueba("la intranet sabe que las notas se avisan a las familias", j.avisos === true, j.avisos);
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: mate, curso: "7° básico A", asignatura: "Matemática", tipo: "Prueba", titulo: "Fracciones", fecha: "2026-04-10", semestre: "1", grupo: "proceso",
  notas: { [idAna]: "6,5", [idBruno]: "3.8", [ids[5]]: "5.0" } });
prueba("al guardar, 3 familias quedan por avisar", j.ok && j.avisos === 3, j);
const evId = j.id;
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: mate, curso: "7° básico A", id: evId, asignatura: "Matemática", tipo: "Prueba", titulo: "Fracciones", fecha: "2026-04-10", semestre: "1", grupo: "proceso",
  notas: { [idAna]: "6,6", [idBruno]: "3.8", [ids[5]]: "5.0" } });
prueba("corregir una nota no repite el aviso", j.ok && j.avisos === 0, j);
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: mate, curso: "7° básico A", asignatura: "Matemática", tipo: "Trabajo", titulo: "Maqueta", semestre: "1", grupo: "producto", notas: { [idAna]: "7.0" } });
empujes.length = 0;
await cron(chile(15, 2));
prueba("de noche no salen avisos de notas", empujes.length === 0, empujes);
await cron(chile(15, 10));
prueba("de día sale un solo aviso por celular aunque haya varias notas", empujes.filter((e) => e.endpoint === CEL).length === 1 && empujes.some((e) => e.endpoint === CEL_EST), empujes);
m = await mensajes(CEL);
prueba("el aviso dice el nombre y las asignaturas, nunca la nota", m.length === 2 && m.some((x) => x.titulo === "Notas nuevas" && /^Ana: Matemática \(Fracciones, Maqueta\)/.test(x.cuerpo)) && m.some((x) => /^Bruno:/.test(x.cuerpo)) && !/\d[,.]\d/.test(JSON.stringify(m)), m);
prueba("al tocarla abre las notas", m[0].url === "/app/#notas", m[0]);
[s, j] = await api("/familia/estudiante", { sesion: sAna });
const mat = j.notas.asignaturas.find((a) => a.nombre === "Matemática");
prueba("la familia ve sus notas con proceso y producto", mat && mat.evaluaciones.length === 2 && mat.evaluaciones.find((x) => x.titulo === "Fracciones").nota === "6.6" && mat.evaluaciones.some((x) => x.grupo === "producto"), mat);
prueba("…y solo las de su estudiante (no las del curso)", !JSON.stringify(j).includes('"3.8"') && !RUT_EN(j), j.notas);
[s, j] = await api("/familia/estudiante", { sesion: sAnaEst });
prueba("la estudiante ve lo mismo con su código", s === 200 && j.rol === "est" && j.notas.asignaturas.length === 1, j.rol);

console.log("Notas anotadas antes de encender la app");
await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/config"))[1].modulos, app: false } } });
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: mate, curso: "8° básico A", asignatura: "Matemática", tipo: "Prueba", titulo: "Ecuaciones", semestre: "1", notas: Object.fromEntries((await api("/curso/intranet/curso", { sesion: mate, curso: "8° básico A" }))[1].estudiantes.slice(0, 4).map((e) => [e.id, "5.5"])) });
prueba("con la app apagada no se avisa", j.ok && j.avisos === 0, j);
await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/config"))[1].modulos, app: true } } });
[s, j] = await api("/curso/evaluaciones", { sesion: mate, curso: "8° básico A" });
const ecu = j.evaluaciones.find((x) => x.titulo === "Ecuaciones");
prueba("al encenderla, la intranet muestra las notas sin avisar", ecu && ecu.sinAvisar === 4, ecu);
[s, j] = await api("/curso/evaluaciones/avisar", { sesion: mate, curso: "8° básico A", ids: [ecu.id] });
prueba("«Avisar a las familias» las deja en la cola", j.ok && j.avisos === 4 && j.evaluaciones === 1 && j.conApp === false, j);

console.log("Agenda y recordatorios");
empujes.length = 0;
[s, j] = await api("/curso/fecha", { sesion: mate, fecha: { curso: "7° básico A", fecha: "2027-01-16", hora: "08:00", titulo: "Prueba de geometría", tipo: "prueba", asignatura: "Matemática" } });
prueba("una fecha nueva avisa a los celulares del curso", j.ok && j.celulares === 2, j);
m = await mensajes(CEL);
prueba("«Nueva fecha · 7° básico A» con el día", m.length === 1 && m[0].titulo === "Nueva fecha · 7° básico A" && /sábado 16 de enero, 08:00/.test(m[0].cuerpo), m);
[s, j] = await api("/familia/estudiante", { sesion: sAna });
prueba("la fecha aparece en la agenda de la familia", j.agenda.some((f) => f.titulo === "Prueba de geometría") && !JSON.stringify(j.agenda).includes("@"), j.agenda);
await cron(chile(15, 19));
m = await mensajes(CEL);
prueba("la tarde anterior llega el recordatorio", m.some((x) => x.titulo === "Mañana: Prueba de geometría (08:00)"), m);
await cron(chile(15, 20));
prueba("el recordatorio sale una sola vez", (await mensajes(CEL)).length === 0);

console.log("Avisos del colegio");
[s, j] = await api("/direccion/inicio", { sesion: utp });
prueba("la directiva ve el resumen y los avisos", s === 200 && j.directivo && j.ver.resumen && j.ver.avisos && j.cursos.length === 2, j);
[s, j] = await api("/direccion/inicio", { sesion: jefa });
prueba("la profesora jefe publica avisos a su curso (sin resumen)", j.ver.avisos && !j.ver.resumen && j.cursos.join() === "7° básico A", j);
[s, j] = await api("/direccion/avisos", { sesion: mate });
prueba("un profesor que no es jefe ni directivo no publica avisos", s === 403, j);
empujes.length = 0;
[s, j] = await api("/direccion/aviso", { sesion: utp, aviso: { titulo: "Suspensión de clases", texto: "El viernes no hay clases por jornada de evaluación.", nivel: "importante", cursos: [], firma: "Dirección" } });
prueba("la directiva publica un aviso a todo el colegio", j.guardado && j.celulares === 2 && j.avisos.length === 1, j);
await new Promise((ok) => setTimeout(ok, 10));
m = await mensajes(CEL);
prueba("la notificación del aviso dice «Importante: …»", m.length === 1 && m[0].titulo === "Importante: Suspensión de clases" && m[0].url === "/app/#avisos", m);
[s, j] = await api("/direccion/aviso", { sesion: jefa, aviso: { titulo: "Reunión de apoderados 7° A", cursos: ["7° básico A"], notificar: false } });
prueba("la jefa publica a su curso sin notificar", j.guardado && j.celulares === 0, j);
[s, j] = await api("/direccion/aviso", { sesion: jefa, aviso: { titulo: "Aviso a otro curso", cursos: ["8° básico A"] } });
prueba("la jefa no puede publicar a otro curso", s === 403, j);
[s, j] = await api("/direccion/aviso", { sesion: jefa, aviso: { titulo: "Aviso a todos", cursos: [] } });
prueba("ni a todo el colegio", s === 403, j);
[s, j] = await api("/familia/estudiante", { sesion: sAna });
prueba("la familia de 7° ve los dos avisos, con la firma", j.avisos.length === 2 && j.avisos.some((a) => a.de === "Dirección" && a.nivel === "importante"), j.avisos);
const avisoId = (await api("/direccion/avisos", { sesion: utp }))[1].avisos.find((a) => a.titulo.startsWith("Reunión")).id;
[s, j] = await api("/direccion/aviso/borrar", { sesion: utp, id: avisoId });
prueba("un directivo puede borrar un aviso", j.borrado === avisoId && j.avisos.length === 1, j);

console.log("Resumen para directivos");
[s, j] = await api("/direccion/resumen", { sesion: utp, semestre: "1" });
const c7 = j.cursos && j.cursos.find((c) => c.curso === "7° básico A");
prueba("el resumen trae cada curso con su promedio y quiénes tienen rojos", s === 200 && c7 && c7.estudiantes === 12 && c7.conNotas === 3 && c7.conRojas === 1 && c7.promedio !== null, c7);
prueba("…y las asignaturas sin notas", c7 && c7.sinNotas.includes("Inglés") && !c7.sinNotas.includes("Matemática"), c7 && c7.sinNotas);
prueba("el resumen no trae RUT", !RUT_EN(j));
[s, j] = await api("/direccion/curso", { sesion: utp, curso: "7° básico A", semestre: "1" });
prueba("el detalle de un curso ordena primero a quien tiene rojos", s === 200 && j.estudiantes[0].nombre.includes("Bruno") && j.estudiantes[0].rojas[0].asig === "Matemática", j.estudiantes && j.estudiantes[0]);
const anaR = j.estudiantes.find((e) => e.nombre.includes("Ana"));
prueba("el promedio usa proceso y producto con su peso (40 % y 60 %)", anaR && anaR.gen === 6.8, anaR);
prueba("el detalle no trae RUT", !RUT_EN(j));
[s, j] = await api("/direccion/resumen", { sesion: jefa });
prueba("un profesor jefe no ve el resumen del colegio", s === 403, j);

console.log("Anotaciones en la app");
const mod = (await api("/config"))[1].modulos;
await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...mod, appAnotaciones: true } } });
[s, j] = await api("/curso/anotaciones", { sesion: jefa, curso: "7° básico A" });
prueba("la intranet sabe que las graves le llegan al apoderado", j.avisoApo === true, j.avisoApo);
const grave = j.faltas.find((f) => f.g === "grave"), leve = j.faltas.find((f) => f.g === "leve");
const idAnaA = j.estudiantes.find((e) => e.nombre.includes("Ana")).id;
empujes.length = 0;
[s, j] = await api("/curso/anotaciones/guardar", { sesion: jefa, curso: "7° básico A", id: idAnaA, codigo: leve.c });
prueba("una falta leve no se notifica", s === 200 && empujes.length === 0 && !(j.avisos && j.avisos.apo), j.avisos);
[s, j] = await api("/curso/anotaciones/guardar", { sesion: jefa, curso: "7° básico A", id: idAnaA, codigo: grave.c, asignatura: "Lenguaje y Comunicación", nota: "Texto privado de la profesora" });
prueba("una falta grave avisa al celular del apoderado (no al de la estudiante)", j.avisos.apo === 1, j.avisos);
m = await mensajes(CEL);
prueba("la notificación dice la falta, no lo que escribió la profesora", m.length === 1 && /^Falta grave: Ana/.test(m[0].titulo) && !JSON.stringify(m).includes("privado"), m);
m = await mensajes(CEL_EST);
prueba("…y no llega al celular de la estudiante", !m.some((x) => /^Falta/.test(x.titulo)), m);
[s, j] = await api("/familia/estudiante", { sesion: sAna });
prueba("la familia ve sus anotaciones, sin el texto de la profesora", j.anotaciones.length === 2 && !JSON.stringify(j.anotaciones).includes("privado"), j.anotaciones);

console.log("Cambiar un código");
[s, j] = await api("/colegio/app/codigo", { sesion: adm, rut: ana.rut, rol: "apo" });
prueba("la administración cambia el código del apoderado", j.ok && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(j.codigo) && j.codigo !== ana.apo.codigo, j);
const nuevoCod = j.codigo;
[s, j] = await api("/familia/estudiante", { sesion: sAna });
prueba("la sesión del código anterior deja de servir", s === 401 && j.salir, j);
[s, j] = await api("/familia/entrar", { rut: ana.rut, codigo: ana.apo.codigo });
prueba("el código anterior ya no entra", s === 401, j);
[s, j] = await api("/familia/entrar", { rut: ana.rut, codigo: nuevoCod });
prueba("el código nuevo sí", s === 200, j);
prueba("ese celular deja de recibir avisos de Ana hasta que entre de nuevo", !sq.prepare("SELECT 1 FROM subs_est WHERE endpoint = ? AND rut = ?").get(CEL, ana.rut));
[s, j] = await api("/familia/estudiante", { sesion: sAnaEst });
prueba("el código de la estudiante sigue sirviendo", s === 200, s);

console.log("Seguridad: muchos intentos");
const carla = hoja.find((e) => e.nombre.includes("Carla"));
for (let i = 0; i < 8; i++) await api("/familia/entrar", { rut: carla.rut, codigo: "WXYZ-2345" }, { ip: "203.0.113.7" });
[s, j] = await api("/familia/entrar", { rut: carla.rut, codigo: carla.apo.codigo }, { ip: "203.0.113.7" });
prueba("tras 8 códigos malos con un RUT, esa conexión no puede seguir probando", s === 429, j);
[s, j] = await api("/familia/entrar", { rut: carla.rut, codigo: carla.apo.codigo }, { ip: "203.0.113.8" });
prueba("pero la familia, desde otra conexión, entra igual (nadie la deja afuera a propósito)", s === 200 && !!j.sesion, j);
for (let i = 0; i < 60; i++) await api("/familia/entrar", { rut: carla.rut, codigo: "WXYZ-2345" });
[s, j] = await api("/familia/entrar", { rut: carla.rut, codigo: carla.apo.codigo });
prueba("y tras 60 códigos malos desde muchas conexiones, ese RUT se cierra por una hora", s === 429, j);

console.log("Celulares que ya no existen");
[s, j] = await api("/familia/push", { endpoint: "https://push.prueba/vencido-1", sesiones: [sBruno] });
await api("/direccion/aviso", { sesion: utp, aviso: { titulo: "Prueba de celular vencido", cursos: ["7° básico A"] } });
await cron(chile(16, 11));
prueba("un celular que ya no existe se borra solo", !sq.prepare("SELECT 1 FROM subs WHERE endpoint = ?").get("https://push.prueba/vencido-1"));
[s, j] = await api("/colegio/app", { sesion: adm });
const e7 = j.cursos.find((c) => c.curso === "7° básico A");
prueba("la administración ve cuántas familias entraron y tienen avisos", e7.codigos === 12 && e7.apoderados >= 2 && e7.avisos >= 1 && j.celulares >= 2, e7);

console.log("Módulos y plan");
await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/config"))[1].modulos, appEstudiantes: false } } });
[s, j] = await api("/familia/estudiante", { sesion: sAnaEst });
prueba("sin «estudiantes en la app», la estudiante ya no entra", s === 403 && j.salir, j);
[s, j] = await api("/familia/entrar", { rut: ana.rut, codigo: ana.est.codigo });
prueba("…ni con su código", s === 403, j);
await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/config"))[1].modulos, app: false } } });
[s, j] = await api("/familia/entrar", { rut: ana.rut, codigo: nuevoCod });
prueba("con la app apagada nadie entra", s === 403 && j.apagada, j);
[s, j] = await api("/direccion/aviso", { sesion: utp, aviso: { titulo: "Nadie lo vería" } });
prueba("con la app apagada no se publican avisos", s === 403, j);
await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/config"))[1].modulos, app: true } } });
env.PLAN = "intranet";
[s, j] = await api("/colegio/datos", { sesion: adm });
prueba("plan «intranet»: la administración ve que no trae la app", j.planApp === false && j.colegio.modulos.app === false, { planApp: j.planApp, app: j.colegio.modulos.app });
[s, j] = await api("/familia/entrar", { rut: ana.rut, codigo: nuevoCod });
prueba("plan «intranet»: la app no se abre", s === 403, j);
[s, j] = await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/colegio/datos", { sesion: adm }))[1].colegio.modulos, app: true } } });
prueba("plan «intranet»: no se puede encender la app desde el colegio", j.colegio.modulos.app === false, j.colegio && j.colegio.modulos);
delete env.PLAN;
await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/colegio/datos", { sesion: adm }))[1].colegio.modulos, app: true } } });
[s, j] = await api("/estado");
prueba("/estado dice si la app está activa y el plan", j.app === true && j.plan === "completo", j);

console.log("Suspendido y respaldo");
env.SUSPENDIDO = "1";
[s, j] = await api("/familia/estudiante", { sesion: sAnaEst });
prueba("suspendido: la app no abre", s === 503 && j.suspendida, j);
delete env.SUSPENDIDO;
[s, j] = await api("/colegio/respaldo", { sesion: adm });
prueba("el respaldo incluye los avisos (y no los códigos)", Array.isArray(j.avisos) && j.avisos.length >= 1 && !JSON.stringify(j).includes(nuevoCod.replace("-", "")), j.avisos && j.avisos.length);

resumen();
