// Un colegio grande y lo que pasa de verdad en uno: 126 cursos y 2.772 estudiantes, todos por la misma conexión a internet,
// la misma evaluación abierta en dos equipos, listas escritas de otra forma, la copia de cada noche y el servicio de
// notificaciones caído. La base de prueba tiene los límites de la de Cloudflare (pruebas/d1-falso.mjs).
//   node pruebas/grande.test.mjs
import { api, crearBase, entrar, env, w, sq, estado, empujes, uso, rutDe, NOMBRES, APELLIDOS, prueba, resumen, ORIGEN } from "./arnes.mjs";
import { LIMITES } from "./d1-falso.mjs";

let s, j;
const uno = (sql, ...a) => sq.prepare(sql).get(...a), todas = (sql, ...a) => sq.prepare(sql).all(...a), cuantos = (t, d = "1") => uno(`SELECT COUNT(*) AS n FROM ${t} WHERE ${d}`).n;
const cron = async (t) => { const ctx = { w: [], waitUntil(p) { this.w.push(p); } }; await w.scheduled({ scheduledTime: t }, env, ctx); await Promise.all(ctx.w); };
const hoy = new Intl.DateTimeFormat("sv", { timeZone: "America/Santiago" }).format(new Date()), dia = (n) => new Date(Date.parse(hoy + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
// Lo que se lee al final de los logs del servidor, sin ensuciar la salida
const callado = async (f) => { const l = [], antes = console.log; console.log = (...x) => l.push(x.join(" ")); try { await f(); } finally { console.log = antes; } return l; };

console.log("Un colegio con 126 cursos");
const adm = await entrar("direccion@colegio-ejemplo.test"), ADM = "direccion@colegio-ejemplo.test";
const NIVELES = ["1° básico", "2° básico", "3° básico", "4° básico", "5° básico", "6° básico", "7° básico", "8° básico", "1° medio", "2° medio", "3° medio", "4° medio", "Kínder", "Prekínder"], LETRAS = "ABCDEFGHI".split("");
const CURSOS = NIVELES.flatMap((n) => LETRAS.map((l) => `${n} ${l}`)), C = CURSOS[0], C2 = CURSOS[1], POR = 22, ASIG = "Matemática", LEN = "Lenguaje y Comunicación";
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Grande de Ejemplo", cursos: CURSOS.slice(0, 120).map((nombre) => ({ nombre, asignaturas: [LEN, ASIG, "Inglés"] })), modulos: { app: true, appNotas: true, agenda: true, materiales: true, noticias: true } } });
const filas = CURSOS.flatMap((curso, c) => Array.from({ length: POR }, (_, i) => ({ rut: rutDe(24000000 + c * 100 + i), nombre: `${APELLIDOS[(i + c) % 10]}, ${NOMBRES[i % 24]}`, curso, imagen: i % 5 !== 0 })));
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, filas, guardar: true });
prueba("se cargan 2.772 estudiantes de una vez, con su autorización de imagen", s === 200 && j.guardados === 2772 && cuantos("estudiantes") === 2772 && cuantos("autorizacion_imagen") === 2772, j);
prueba("…con pocas consultas a la base", uso.consultas < 120, uso);
const PROFES = Array.from({ length: 150 }, (_, i) => ({ correo: `profe${i}@colegio-ejemplo.test`, nombre: `Profe ${i}`, cursos: i < 3 ? CURSOS : [CURSOS[i % 126], CURSOS[(i * 7) % 126]], asignaturas: {} }));
PROFES.forEach((p, i) => p.cursos.forEach((c) => { p.asignaturas[c] = [[ASIG], [LEN], ["Inglés"]][i % 3]; }));
[s, j] = await api("/colegio/profesores/importar", { sesion: adm, profesores: PROFES, guardar: true });
prueba("se cargan 150 profesores", s === 200 && j.guardados === 150, j);
prueba("quien hace clases en 126 cursos los conserva todos (antes quedaban 40)", JSON.parse(uno("SELECT cursos FROM profesores WHERE correo = 'profe0@colegio-ejemplo.test'").cursos).length === 126);
const mate = await entrar("profe0@colegio-ejemplo.test"), leng = await entrar("profe1@colegio-ejemplo.test"), ingl = await entrar("profe2@colegio-ejemplo.test");
for (const [ruta, d, bien] of [["/curso/intranet", {}, (x) => x.cursos.length === 126], ["/curso/fechas", {}, (x) => Array.isArray(x.fechas)], ["/curso/intranet/corrigeya", {}, (x) => x.cursos.length === 126 && x.cursos.every((c) => c.estudiantes.length === POR)],
  ["/curso/entrevistas", {}, () => true], ["/curso/materiales", {}, () => true], ["/curso/noticias", { ver: "mias" }, () => true]]) {
  [s, j] = await api(ruta, { sesion: mate, ...d }); prueba(`con 126 cursos abre ${ruta}`, s === 200 && bien(j), j);
}
for (const [ruta, d] of [["/colegio/datos", {}], ["/colegio/imagen", { curso: C }], ["/direccion/inicio", {}], ["/direccion/resumen", { semestre: "1" }], ["/panel/evaluaciones", {}], ["/direccion/avisos", {}]]) { [s, j] = await api(ruta, { sesion: adm, ...d }, { auth: "Sesion " + adm }); prueba(`…y la dirección, ${ruta}`, s === 200, j); }
[s, j] = await api("/curso/fecha", { sesion: mate, fecha: { cursos: CURSOS, curso: C, fecha: dia(5), titulo: "Día del deporte", tipo: "actividad" } });
prueba("una actividad para los 126 cursos queda en todos", s === 200 && j.ids.length === 126 && cuantos("fechas_curso") === 126, j);

console.log("Agenda");
const fecha = (n, titulo, curso = C, extra = {}) => sq.prepare("INSERT INTO fechas_curso (curso, fecha, fin, hora, titulo, tipo, descripcion, autor, creado, asignatura, correo) VALUES (?, ?, '', '', ?, 'otro', '', 'Prueba', '', '', ?)").run(curso, dia(n), titulo, extra.correo || "profe0@colegio-ejemplo.test");
CURSOS.slice(0, 40).forEach((c) => { for (let i = 0; i < 20; i++) fecha(-40 + i, `Pasada ${i}`, c); }); fecha(200, "La última del año", CURSOS[60]);
[s, j] = await api("/curso/fechas", { sesion: mate });
prueba("con más de 900 fechas se ven las que vienen (antes se cortaban las últimas)", j.fechas.some((f) => f.titulo === "La última del año") && j.fechas.length === 927 && j.fechas.every((f, i, l) => !i || l[i - 1].fecha <= f.fecha), j.fechas && j.fechas.length);
for (let i = 0; i < 420; i++) fecha(-400 - (i % 300), "Del año pasado", C2);
[s, j] = await api("/curso/fecha", { sesion: mate, fecha: { curso: C2, fecha: dia(3), titulo: "Salida a terreno", tipo: "actividad" } });
prueba("420 fechas de años anteriores no impiden agregar una nueva", s === 200 && !!j.id, j);
[s, j] = await api("/curso/fecha", { sesion: mate, fecha: { curso: C2, fecha: "2027-02-31", titulo: "No existe", tipo: "actividad" } });
prueba("el 31 de febrero no se acepta", s === 400 && /no existe/.test(j.error), j);

console.log("La misma evaluación abierta en dos equipos");
const ids = (await api("/curso/intranet/curso", { sesion: mate, curso: C }))[1].estudiantes.map((e) => e.id), ev = (d, ses = mate) => api("/curso/evaluaciones/guardar", { sesion: ses, curso: C, ...d });
const lee = async (id) => (await api("/curso/evaluaciones", { sesion: mate, curso: C }))[1].evaluaciones.find((e) => e.id === id);
[s, j] = await ev({ asignatura: ASIG, tipo: "Prueba", titulo: "Fracciones", fecha: dia(-3), grupo: "producto", semestre: "1", notas: { [ids[0]]: "5,0", [ids[1]]: "4,0" } });
const e1 = j.id, t1 = j.t;
[s, j] = await ev({ id: e1, base: t1, notas: { [ids[0]]: "7,0" } }); prueba("el computador cambia solo una nota", s === 200 && j.conNota === 2 && !j.junto, j);
[s, j] = await ev({ id: e1, base: t1, notas: { [ids[2]]: "6,5" }, titulo: "Fracciones y decimales" });
let x = await lee(e1);
prueba("el celular, que la abrió antes, agrega otra: no se pierde ninguna", s === 200 && x.notas[ids[0]] === "7.0" && x.notas[ids[1]] === "4.0" && x.notas[ids[2]] === "6.5" && x.titulo === "Fracciones y decimales", x);
prueba("…y avisa que se juntó con lo del otro", j.junto === "Profe 0", j);
prueba("lo que no vino queda igual (tipo, fecha, grupo, semestre)", x.tipo === "Prueba" && x.fecha === dia(-3) && x.grupo === "producto" && x.semestre === "1", x);
await ev({ id: e1, notas: { [ids[1]]: "" } }); prueba("borrar una nota sigue borrándola", (await lee(e1)).notas[ids[1]] === undefined);
const varios = await Promise.all(ids.slice(3, 9).map((id, i) => ev({ id: e1, base: x.t, notas: { [id]: `${i + 1},0` } }))); x = await lee(e1);
prueba("seis equipos guardan en el mismo instante y quedan las seis notas", varios.every(([e]) => e === 200) && ids.slice(3, 9).every((id, i) => x.notas[id] === `${i + 1}.0`), [varios.map(([e]) => e), x.notas]);
prueba("cada cambio dejó su copia anterior", todas("SELECT 1 FROM historial_docente WHERE clave = ?", e1).length >= 9);
[s, j] = await ev({ asignatura: ASIG, tipo: "Trabajo", titulo: "Maqueta", dos: true, partes: { [ids[0]]: ["6,0", ""], [ids[1]]: ["5,0", "5,0"] } }); const e2 = j.id, t2 = j.t;
await ev({ id: e2, base: t2, partes: { [ids[0]]: [null, "7,0"] } });
[s, j] = await ev({ id: e2, base: t2, partes: { [ids[0]]: ["4,0", null] } }); x = await lee(e2);
prueba("en dos partes, uno pone el producto y otro el proceso: quedan los dos y la nota se calcula", x.partes[ids[0]].join() === "4.0,7.0" && x.notas[ids[0]] === "5.8" && x.notas[ids[1]] === "5.0", x);
[s, j] = await ev({ id: e2, base: t2, notas: { [ids[2]]: "6,0" } }); prueba("si el otro la pasó a dos partes, no se pierde nada: lo dice", s === 409 && /dos partes/.test(j.error), j);
[s, j] = await ev({ id: e1, base: x.t, partes: { [ids[2]]: ["6,0", null] } }); prueba("…y al revés también", s === 409 && /ya no se anota en dos partes/.test(j.error), j);
// Una nota de alguien que ya no está en la lista
const n1 = JSON.parse(uno("SELECT notas FROM evaluaciones WHERE id = ?", e1).notas); sq.prepare("UPDATE evaluaciones SET notas = ? WHERE id = ?").run(JSON.stringify({ ...n1, "11111111-1": "6.6" }), e1);
x = await lee(e1); await ev({ id: e1, tipo: "Trabajo", dos: true, partes: Object.fromEntries(Object.entries(x.notas).map(([k, v]) => [k, ["", v]])) });
prueba("al pasarla a dos partes se conserva la nota de quien se fue del curso", JSON.parse(uno("SELECT notas FROM evaluaciones WHERE id = ?", e1).notas)["11111111-1"] === "6.6");
[s, j] = await ev({ id: e2, asignatura: LEN }); prueba("cambiarla a una asignatura que no es suya no se puede", s === 400, j);

console.log("Recuperar borradas y avisar notas");
const borrar = async (ses, asignatura, n) => { for (let i = 0; i < n; i++) { const [, y] = await ev({ asignatura, tipo: "Control", titulo: `${asignatura} ${i}`, notas: { [ids[0]]: "5,0" } }, ses); await api("/curso/evaluaciones/borrar", { sesion: ses, curso: C, id: y.id }); } };
await borrar(mate, ASIG, 2); await borrar(leng, LEN, 35);
[s, j] = await api("/curso/evaluaciones/versiones", { sesion: mate, curso: C });
prueba("aunque otra asignatura borre 35, cada profesor encuentra las suyas", s === 200 && j.versiones.length === 2 && j.versiones.every((v) => v.asignatura === ASIG), j.versiones);
[s, j] = await api("/curso/evaluaciones/recuperar", { sesion: mate, curso: C, h: j.versiones[0].h }); prueba("…y las recupera", s === 200, j);
sq.exec("UPDATE evaluaciones SET avisados = NULL; DELETE FROM avisos_eval");
const muchas = []; for (let i = 0; i < 90; i++) muchas.push((await ev({ asignatura: ASIG, tipo: "Control", titulo: `Control ${i}`, notas: Object.fromEntries(ids.map((id) => [id, "5,5"])) }))[1].id);
sq.exec("UPDATE evaluaciones SET avisados = NULL; DELETE FROM avisos_eval");
[s, j] = await api("/curso/evaluaciones/avisar", { sesion: mate, curso: C, ids: muchas });
prueba("avisar 90 evaluaciones juntas las avisa todas (antes, solo 60)", s === 200 && j.evaluaciones === 90 && j.avisos === 90 * POR && cuantos("avisos_eval") === 90 * POR, j);
[s, j] = await api("/curso/evaluaciones/avisar", { sesion: mate, curso: C, ids: muchas }); prueba("…y no se repiten", j.evaluaciones === 0, j);
sq.exec("DELETE FROM avisos_eval");

console.log("Todo el colegio por la misma conexión");
const IP = { ip: "200.1.2.3" }, malo = (n, clave = "no-es-esta", extra = IP) => api("/curso/entrar", { correo: `profe${n}@colegio-ejemplo.test`, clave }, extra);
for (let i = 0; i < 4; i++) await malo(1);
prueba("cuatro errores de clave no cierran la cuenta", (await malo(1, "Prueba.2026x"))[0] === 200);
for (let i = 0; i < 5; i++) [s, j] = await malo(1);
prueba("al quinto error seguido hay que esperar, y lo dice", s === 401 && /espera 15 minutos/.test(j.error), j);
[s, j] = await malo(1, "Prueba.2026x"); prueba("…aunque después escriba la buena", s === 429 && /Espera 15 minutos/.test(j.error) && /olvidé mi contraseña/.test(j.error), j);
prueba("el resto del colegio entra igual por esa conexión", (await malo(0, "Prueba.2026x"))[0] === 200);
prueba("y esa cuenta, desde otra conexión", (await malo(1, "Prueba.2026x", { ip: "200.9.9.9" }))[0] === 200);
for (let i = 0; i < 38; i++) await malo(1, "probando", { ip: `190.0.${i}.1` });
[s, j] = await malo(1, "probando", { ip: "190.1.1.1" }); [s, j] = await malo(1, "probando", { ip: "190.1.1.2" }); [s, j] = await malo(1, "Prueba.2026x", { ip: "190.1.1.3" });
prueba("probar claves de una cuenta desde muchas conexiones se frena", s === 429, j);
for (let i = 0; i < 60; i++) [s, j] = await api("/curso/entrar", { correo: `nadie${i}@colegio-ejemplo.test`, clave: "al azar" }, { ip: "190.7.7.7" });
[s, j] = await malo(0, "Prueba.2026x", { ip: "190.7.7.7" }); prueba("probar claves de muchas cuentas desde una conexión, también", s === 429, j);
let codigos = 0; for (let i = 3; i < 103; i++) codigos += (await api("/curso/codigo", { quien: "profe", id: `profe${i}@colegio-ejemplo.test` }, IP))[0] === 200;
prueba("el primer día, 100 profesores piden su código por el wifi del colegio (antes, 15)", codigos === 100, codigos);

console.log("Avisos a las familias");
const cod = async (curso) => (await api("/colegio/app/codigos", { sesion: adm, curso }))[1].estudiantes, fams = await cod(C), WIFI = { ip: "200.4.4.4" };
let malas = 0; for (let i = 0; i < 15; i++) malas += (await api("/familia/entrar", { rut: fams[i].rut, codigo: "AAAA-BBBB" }, WIFI))[0] === 401;
[s, j] = await api("/familia/entrar", { rut: fams[0].rut, codigo: fams[0].apo.codigo }, WIFI); const fam = j.sesion;
prueba("en la reunión, 15 códigos mal escritos no dejan afuera a los demás", malas === 15 && s === 200, j);
await api("/direccion/aviso", { sesion: adm, aviso: { titulo: "Para el 1° A", cursos: [C], notificar: false } });
const inserta = sq.prepare("INSERT INTO avisos (titulo, texto, nivel, cursos, firma, hasta, notificar, autor, autor_nombre, t, creado) VALUES (?, '', 'info', ?, '', '', 0, 'x', 'x', ?, ?)");
for (let i = 0; i < 350; i++) inserta.run(`Otro curso ${i}`, JSON.stringify([CURSOS[2 + (i % 100)]]), Date.now() + i, Date.now() + i);
[s, j] = await api("/familia/estudiante", { sesion: fam });
prueba("350 avisos a otros cursos no tapan el suyo", j.avisos.length === 1 && j.avisos[0].titulo === "Para el 1° A", j.avisos);
[s, j] = await api("/direccion/aviso", { sesion: adm, aviso: { titulo: "Solo al 9° Z", cursos: ["9° básico Z"] } });
prueba("un aviso a un curso que ya no está no sale a todo el colegio", s === 400 && /9° básico Z ya no está/.test(j.error) && !uno("SELECT 1 FROM avisos WHERE titulo = 'Solo al 9° Z'"), j);
const CEL = "https://push.prueba/cel-1"; await api("/familia/push", { endpoint: CEL, sesiones: [fam] });
const alta = (endpoint, rut) => { sq.prepare("INSERT INTO subs_est (endpoint, rut, rol, t) VALUES (?, ?, 'apo', 1)").run(endpoint, rut); };
const celulares = filas.slice(1, 1201).map((f, i) => { alta("https://push.prueba/m" + i, f.rut); return i; });
empujes.length = 0; estado.push = 503;
[s, j] = await api("/direccion/aviso", { sesion: adm, aviso: { titulo: "Mañana no hay clases 😀".padEnd(99, "!") + "😀", texto: "Por la lluvia. ".repeat(20) } });
prueba("un aviso a 1.201 celulares se pone en la cola", s === 200 && j.celulares === 1201 && cuantos("cola_push") === 1201 && cuantos("notif") === 1201, j);
await cron(Date.now()); prueba("si el servicio de notificaciones está caído, nadie se pierde el aviso", empujes.length === 0 && cuantos("cola_push") === 1201, cuantos("cola_push"));
estado.push = "red"; sq.exec("UPDATE cola_push SET t = 1"); await cron(Date.now()); prueba("…ni si no se puede conectar", cuantos("cola_push") === 1201);
estado.push = 0; sq.exec("UPDATE cola_push SET t = 1"); for (let i = 0; i < 6; i++) await cron(Date.now());
prueba("cuando vuelve, salen todos, una sola vez", empujes.length === 1201 && new Set(empujes.map((e) => e.endpoint)).size === 1201 && cuantos("cola_push") === 0, [empujes.length, cuantos("cola_push")]);
[, j] = await api("/push/mensajes", { endpoint: CEL }); prueba("el celular lee el mensaje, sin letras partidas", j.mensajes.length === 1 && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(j.mensajes[0].titulo), j);
sq.prepare("UPDATE notif SET t = ?").run(Date.now() - 2 * 3600e3); sq.prepare("INSERT INTO cola_push (endpoint, t) VALUES (?, 1)").run("https://push.prueba/m5"); estado.push = 503; await cron(Date.now()); estado.push = 0;
prueba("después de una hora ya no se insiste", cuantos("cola_push") === 0);

console.log("Listas escritas de otra forma");
const otra = [{ rut: rutDe(27000001), nombre: "Rojas Díaz, Ana", curso: "1º BASICO  a" }, { rut: rutDe(27000002), nombre: "Soto Muñoz, Bruno", curso: "1 ° Básico A" }, { rut: rutDe(27000003), nombre: "Vega Soto, Carla", curso: "Taller de Robótica" }, { rut: rutDe(27000004), nombre: "Vega Soto, Diego", curso: "taller de robotica" }];
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, filas: otra });
prueba("«1º BASICO a» es «1° básico A»: se avisa antes de guardar", s === 200 && j.cursos.join() === "1° básico A,Taller de Robótica" && j.iguales.length === 3 && j.iguales[0].join() === "1º BASICO a,1° básico A", j);
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, filas: otra, guardar: true }); prueba("…y queda en el curso que ya existe", cuantos("estudiantes", `curso = '${C}'`) === POR + 2 && cuantos("estudiantes", "curso = 'Taller de Robótica'") === 2 && cuantos("estudiantes", "curso LIKE '%BASICO%' AND curso <> '1° básico A' AND curso LIKE '1º%'") === 0, j);
[s, j] = await api("/colegio/estudiantes/guardar", { sesion: adm, rut: rutDe(27000005), nombre: "Mora Paz, Eva", curso: "1º básico a" }); prueba("al agregar a mano, también", uno("SELECT curso FROM estudiantes WHERE rut = ?", rutDe(27000005)).curso === C, j);
[s, j] = await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: [{ correo: "nueva@colegio-ejemplo.test", nombre: "Nueva", cursos: ["1º Basico A", "2° básico a"], asignaturas: { "1º Basico A": ["matematica"], "2° básico a": ["MATEMÁTICA", "Taller de Ajedrez"] } }] });
x = uno("SELECT cursos, asignaturas FROM profesores WHERE correo = 'nueva@colegio-ejemplo.test'"); prueba("con los profesores, los cursos y las asignaturas", x.cursos === JSON.stringify([C, CURSOS[9]]) && x.asignaturas === JSON.stringify({ [C]: [ASIG], [CURSOS[9]]: [ASIG, "Taller de Ajedrez"] }), x);
[s, j] = await api("/colegio/estudiantes/importar", { sesion: adm, guardar: true, reemplazar: true, filas: filas.filter((f) => f.curso !== C || f.rut !== filas[3].rut) });
prueba("«reemplazar» saca de sus cursos a quien no viene, y no toca los otros", s === 200 && j.salen === 4 && cuantos("estudiantes", "curso = 'Taller de Robótica'") === 2 && !uno("SELECT 1 FROM estudiantes WHERE rut = ?", filas[3].rut), j);
[s, j] = await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: Array.from({ length: 601 }, (_, i) => ({ correo: `z${i}@colegio-ejemplo.test`, nombre: "Z", cursos: [] })) }); prueba("más de 600 profesores juntos: lo dice, no los corta callado", s === 400 && /600/.test(j.error), j);
[s, j] = await api("/colegio/profesores/invitar", { sesion: adm, correos: PROFES.slice(0, 61).map((p) => p.correo) }); prueba("más de 60 invitaciones juntas: lo dice", s === 400 && /60/.test(j.error), j);

console.log("La copia de cada noche");
const largo = "Se conversa con el curso y se acuerda una medida. ".repeat(11);
const anota = sq.prepare("INSERT INTO anotaciones (anio, rut, curso, asignatura, codigo, gravedad, falta, nota, autor, autor_nombre, t) VALUES (2026, ?, ?, ?, 'L1', 'leve', 'Interrumpe la clase', ?, 'x', 'x', ?)");
sq.exec("BEGIN"); for (let i = 0; i < 6000; i++) anota.run(filas[i % 2772].rut, filas[i % 2772].curso, ASIG, largo, i); sq.exec("COMMIT");
const MADRUGADA = (d, m) => Date.UTC(2026, 11, d, 6, m), noche = async (d, n = 40) => { for (let i = 0; i < n; i++) await cron(MADRUGADA(d, i)); };
await noche(20);
const lista = todas("SELECT parte, datos FROM respaldo_diario WHERE dia = '2026-12-20'"), junta = (t) => lista.filter((p) => p.parte.startsWith(t + "|")).sort((a, b) => a.parte.split("|")[1] - b.parte.split("|")[1]).flatMap((p) => JSON.parse(p.datos));
prueba("6.000 anotaciones (más de 3 MB) se copian por partes, ninguna de más de 2 MB", lista.filter((p) => p.parte.startsWith("anotaciones|")).length > 4 && lista.every((p) => Buffer.byteLength(p.datos) < LIMITES.dato), lista.map((p) => p.parte));
prueba("…y están todas, una vez cada una", junta("anotaciones").length === 6000 && new Set(junta("anotaciones").map((a) => a.id)).size === 6000 && junta("anotaciones")[0].nota === largo);
prueba("la copia trae también a los estudiantes y la configuración del colegio", junta("estudiantes").length === cuantos("estudiantes") && junta("evaluaciones").length === cuantos("evaluaciones") && junta("colegio")[0].colegio.nombre === "Colegio Grande de Ejemplo");
prueba("los profesores van sin contraseña", junta("profesores").length === cuantos("profesores") && !JSON.stringify(junta("profesores")).includes("hash"));
[s, j] = await api("/estado"); prueba("/estado dice que la copia está al día", j.copias.ultima === "2026-12-20" && !j.copias.fallas.length, j.copias);
sq.exec("ALTER TABLE salas RENAME TO salas_rota"); const logs = await callado(() => noche(21));
prueba("si una tabla falla, las demás se copian igual", todas("SELECT 1 FROM respaldo_diario WHERE dia = '2026-12-21'").length === lista.length - 1, todas("SELECT parte FROM respaldo_diario WHERE dia = '2026-12-21'").length);
[s, j] = await api("/estado"); prueba("…y se sabe: cuál falla y qué día quedó la última completa", j.copias.fallas.join() === "salas" && j.copias.ultima === "2026-12-20" && logs.some((l) => l.includes("salas")), j.copias);
[s, j] = await api("/colegio/datos", { sesion: adm }); prueba("la administración también lo ve", j.respaldo.fallas.join() === "salas", j.respaldo);
sq.exec("ALTER TABLE salas_rota RENAME TO salas; UPDATE respaldo_diario SET dia = '2026-11-01' WHERE dia = '2026-12-20'"); await noche(22);
[s, j] = await api("/estado"); prueba("al arreglarse, queda al día y se borran las de más de 30 días", j.copias.ultima === "2026-12-22" && !j.copias.fallas.length && !cuantos("respaldo_diario", "dia = '2026-11-01'"), j.copias);
const antesN = cuantos("respaldo_diario", "dia = '2026-12-22'"); await cron(MADRUGADA(22, 50)); prueba("una vez lista, no se repite", cuantos("respaldo_diario", "dia = '2026-12-22'") === antesN);
await cron(Date.UTC(2026, 11, 23, 12, 0)); prueba("de día no se copia", !cuantos("respaldo_diario", "dia = '2026-12-23'"));

console.log("La copia que descarga la administración");
const r = await w.fetch(new Request(ORIGEN + "/colegio/respaldo", { method: "POST", headers: { origin: ORIGEN, "Content-Type": "application/json" }, body: JSON.stringify({ sesion: adm }) }), env), txt = await r.text(), copia = JSON.parse(txt);
prueba("sale completa, por partes, y termina con su marca", r.status === 200 && copia.completo === true && txt.trimEnd().endsWith('"completo":true}') && copia.anotaciones.length === 6000 && copia.estudiantes.length === cuantos("estudiantes") && copia.fechas_curso.length === cuantos("fechas_curso"), Object.keys(copia));
prueba("no la guarda nadie en el camino", /no-store/.test(r.headers.get("Cache-Control")) && r.headers.get("X-Content-Type-Options") === "nosniff");
prueba("sin permiso no se descarga", (await api("/colegio/respaldo", { sesion: mate }))[0] === 403);

console.log("Otro colegio en el mismo servidor");
const { default: w2 } = await import("../servidor/worker.js?otro"); [s, j] = await api("/estado", null, { en: { w: w2, env: { ...env, DB: crearBase().DB } } });
prueba("una base nueva parte sin copias (y sin error)", s === 200 && j.copias === null, j);
prueba(`ninguna llamada pasó de ${LIMITES.consultas} consultas (la mayor: ${uso.consultas}, ${uso.ruta})`, uso.consultas < 400, uso);
resumen();
