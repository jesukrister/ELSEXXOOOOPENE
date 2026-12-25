// Ataques simulados contra el servidor, con un colegio inventado y sin salir de este computador: adivinar códigos, PIN y
// contraseñas (de a uno y con cientos de intentos al mismo tiempo), sesiones falsas o viejas, ver datos de otros cursos o de
// otras familias, inyección de SQL, datos con formas raras y direcciones maliciosas. Cada prueba dice lo que el servidor debe
// aguantar.   node pruebas/ataques.test.mjs
import { createHash, createHmac } from "node:crypto";
import fs from "node:fs";
import { api, bajar, entrar, env, w, sq, estado, empujes, correos, rutDe, NOMBRES, APELLIDOS, prueba, resumen, ORIGEN } from "./arnes.mjs";

let s, j;
const C7 = "7° básico A", C8 = "8° básico A", LEN = "Lenguaje y Comunicación", MAT = "Matemática";
const uno = (sql, ...a) => sq.prepare(sql).get(...a);
const limpiarTopes = () => sq.exec("DELETE FROM intentos; DELETE FROM envios_codigo; DELETE FROM codigos;");
const cuantos = (l, f) => l.filter(f).length;
const RUT_EN = (o) => /\b2[456]\d{6}-?[\dK]\b/.test(typeof o === "string" ? o : JSON.stringify(o));

console.log("Preparar un colegio");
const adm = await entrar("direccion@colegio-ejemplo.test", "Rio.Verde.2026");
await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "Colegio Ejemplo", cursos: [{ nombre: C7, asignaturas: [LEN, MAT] }, { nombre: C8, asignaturas: [LEN, MAT] }], avisar: ["inspectoria@colegio-ejemplo.test"],
  modulos: { ...(await api("/config"))[1].modulos, appAnotaciones: true, materiales: true, appMateriales: true, noticias: true, appNoticias: true, webNoticias: true } } });
const FILAS = NOMBRES.slice(0, 20).map((n, i) => { const [a1, a2] = APELLIDOS[i % 10].split(" "); return { rut: rutDe(25000000 + i), nombre: `${a1} ${a2}, ${n}`, curso: i < 10 ? C7 : C8 }; });
await api("/colegio/estudiantes/importar", { sesion: adm, guardar: true, filas: FILAS });
const PROFES = [
  { correo: "jefa7@colegio-ejemplo.test", nombre: "Carmen Jefa Prueba", cursos: [C7], asignaturas: { [C7]: [LEN] } },
  { correo: "mate@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: [C7], asignaturas: { [C7]: [MAT] } },
  { correo: "lenguaje8@colegio-ejemplo.test", nombre: "Rosa Lenguaje Prueba", cursos: [C8], asignaturas: { [C8]: [LEN] } },
  { correo: "intruso@colegio-ejemplo.test", nombre: "Pedro Intruso Prueba", cursos: [C8], asignaturas: { [C8]: [MAT] } },
  { correo: "utp@colegio-ejemplo.test", nombre: "Paula UTP Prueba", cursos: [], directivo: true },
];
await api("/colegio/profesores/importar", { sesion: adm, guardar: true, profesores: PROFES });
await api("/colegio/jefe", { sesion: adm, curso: C7, correo: "jefa7@colegio-ejemplo.test" });
const CLAVE = "Prueba.2026x";
const jefa = await entrar("jefa7@colegio-ejemplo.test", CLAVE), mate = await entrar("mate@colegio-ejemplo.test", CLAVE), len8 = await entrar("lenguaje8@colegio-ejemplo.test", CLAVE), intruso = await entrar("intruso@colegio-ejemplo.test", CLAVE), utp = await entrar("utp@colegio-ejemplo.test", CLAVE);
const est7 = (await api("/curso/intranet/curso", { sesion: jefa, curso: C7 }))[1].estudiantes, est8 = (await api("/curso/intranet/curso", { sesion: len8, curso: C8 }))[1].estudiantes;
const hoja7 = (await api("/colegio/app/codigos", { sesion: adm, curso: C7 }))[1].estudiantes, hoja8 = (await api("/colegio/app/codigos", { sesion: adm, curso: C8 }))[1].estudiantes;
const fam7 = (await api("/familia/entrar", { rut: hoja7[0].rut, codigo: hoja7[0].apo.codigo }))[1].sesion, fam8 = (await api("/familia/entrar", { rut: hoja8[0].rut, codigo: hoja8[0].apo.codigo }))[1].sesion;
prueba("entran la administración, cinco cuentas y dos familias", !!(adm && jefa && mate && len8 && intruso && utp && fam7 && fam8 && est7.length === 10 && est8.length === 10));
// Datos que un extraño no debe ver nunca
const SECRETO = "SECRETO-DE-LA-ENTREVISTA", ev = {};
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: mate, curso: C7, asignatura: MAT, tipo: "Prueba", titulo: "Fracciones", fecha: "2026-05-10", notas: Object.fromEntries(est7.map((e, i) => [e.id, (3 + i * 0.4).toFixed(1)])) }); ev.mate7 = j.id;
[s, j] = await api("/curso/evaluaciones/guardar", { sesion: len8, curso: C8, asignatura: LEN, tipo: "Prueba", titulo: "Lectura", fecha: "2026-05-11", notas: Object.fromEntries(est8.map((e, i) => [e.id, (3 + i * 0.4).toFixed(1)])) }); ev.len8 = j.id;
[s, j] = await api("/curso/entrevistas/guardar", { sesion: jefa, entrevista: { curso: C7, est: est7[0].id, fecha: "2026-05-12", con: "apoderado", motivo: "Bienestar socioemocional", temas: SECRETO } }); ev.entrevista = (j.entrevistas || [])[0] && j.entrevistas[0].id;
[s, j] = await api("/curso/entrevistas/guardar", { sesion: len8, entrevista: { curso: C8, est: est8[0].id, fecha: "2026-05-12", con: "apoderado", motivo: "Bienestar socioemocional", temas: SECRETO + "-8" } });
await api("/curso/intranet/apoyo", { sesion: jefa, curso: C7, id: est7[1].id, tipos: ["PIE"], clases: "SECRETO-DEL-APOYO" });
prueba("quedan guardadas notas, entrevistas y un apoyo", !!(ev.mate7 && ev.len8 && ev.entrevista));

/* ---------- Adivinar ---------- */
console.log("Adivinar el código que llega al correo");
const pedir = async (correo) => { limpiarTopes(); estado.codigo = null; await api("/curso/codigo", { quien: "profe", id: correo }); return estado.codigo; };
const otros = (bueno, n) => { const l = []; for (let c = 100000; l.length < n; c++) if (String(c) !== bueno) l.push(String(c)); return l; };
let codigo = await pedir("mate@colegio-ejemplo.test");
for (const c of otros(codigo, 5)) [s, j] = await api("/curso/verificar", { quien: "profe", id: "mate@colegio-ejemplo.test", codigo: c });
[s, j] = await api("/curso/verificar", { quien: "profe", id: "mate@colegio-ejemplo.test", codigo });
prueba("después de 5 códigos malos, ni el bueno sirve", s === 401 && !j.sesion, j);
codigo = await pedir("mate@colegio-ejemplo.test");
let r = await Promise.all([...otros(codigo, 300), codigo].map((c) => api("/curso/verificar", { quien: "profe", id: "mate@colegio-ejemplo.test", codigo: c })));
prueba("300 códigos al mismo tiempo: no se alcanzan a revisar más de 5", cuantos(r, ([, x]) => /incorrecto/i.test(x.error || "")) <= 5 && !r.some(([, x]) => x.sesion), { revisados: cuantos(r, ([, x]) => /incorrecto/i.test(x.error || "")), entro: r.some(([, x]) => x.sesion) });
codigo = await pedir("mate@colegio-ejemplo.test");
r = await Promise.all([1, 2, 3].map(() => api("/curso/verificar", { quien: "profe", id: "mate@colegio-ejemplo.test", codigo })));
prueba("el mismo código no sirve dos veces, aunque lleguen juntas", cuantos(r, ([, x]) => x.sesion) === 1, r.map((x) => x[0]));

console.log("Adivinar la contraseña");
limpiarTopes();
const CONEXION = "203.0.113.7";
r = await Promise.all([...Array.from({ length: 150 }, (_, i) => "Mala.clave" + i), CLAVE].map((clave) => api("/curso/entrar", { correo: "mate@colegio-ejemplo.test", clave }, { ip: CONEXION })));
prueba("150 contraseñas al mismo tiempo: no se alcanzan a revisar más de 5", cuantos(r, ([, x]) => /^Correo o contraseña/.test(x.error || "")) <= 5 && !r.some(([, x]) => x.sesion), { revisadas: cuantos(r, ([, x]) => /^Correo o contraseña/.test(x.error || "")), entro: r.some(([, x]) => x.sesion) });
limpiarTopes();
[s, j] = await api("/curso/entrar", { correo: "mate@colegio-ejemplo.test", clave: CLAVE }, { ip: CONEXION });
prueba("sin ataque, la contraseña buena entra", s === 200 && !!j.sesion, j);
limpiarTopes();
// Con internet de última generación (IPv6) a cada casa le dan millones de direcciones: cambiar de dirección no da más intentos
r = []; for (let i = 0; i < 12; i++) r.push(await api("/curso/entrar", { correo: "mate@colegio-ejemplo.test", clave: "Mala" + i }, { ip: `2001:db8:1:2:${(i * 7919).toString(16)}::${i + 1}` }));
prueba("cambiar de dirección IPv6 dentro de la misma casa no da más intentos", r.some(([e]) => e === 429), r.map((x) => x[0]));
limpiarTopes();
await Promise.all(Array.from({ length: 200 }, (_, i) => api("/curso/entrar", { correo: `nadie${i}@colegio-ejemplo.test`, clave: "x" }, { ip: CONEXION })));
[s, j] = await api("/curso/entrar", { correo: "otro@colegio-ejemplo.test", clave: "x" }, { ip: CONEXION });
prueba("probar muchos correos desde una conexión también se frena", s === 429, j);
limpiarTopes();

console.log("Una contraseña robada");
const DIR = "direccion@colegio-ejemplo.test", CLAVE_DIR = "Rio.Verde.2026";
estado.codigo = null; [s, j] = await api("/curso/entrar", { correo: DIR, clave: CLAVE_DIR });
prueba("con la contraseña de la administración, desde un equipo nuevo, no se entra: pide el código que llega al correo", s === 200 && j.pideCodigo === true && !j.sesion && !!estado.codigo && correos.at(-1).para === DIR, j);
[s, j] = await api("/curso/verificar", { quien: "profe", id: DIR, codigo: estado.codigo }); const equipoDir = j.equipo;
prueba("con el código sí, y el equipo queda anotado", s === 200 && !!j.sesion && !!equipoDir, j);
limpiarTopes(); [s, j] = await api("/curso/entrar", { correo: DIR, clave: CLAVE_DIR, equipos: ["basura", null, 5, equipoDir] });
prueba("después, en ese equipo, basta la contraseña", s === 200 && !!j.sesion, j);
limpiarTopes(); const [cuerpoEq, firmaEq] = equipoDir.split("."), datosEq = JSON.parse(Buffer.from(cuerpoEq, "base64url").toString());
r = []; for (const x of [Buffer.from(JSON.stringify({ ...datosEq, e: datosEq.e + 1 })).toString("base64url") + "." + firmaEq, cuerpoEq + ".", cuerpoEq, "x".repeat(400)]) { limpiarTopes(); r.push(await api("/curso/entrar", { correo: DIR, clave: CLAVE_DIR, equipos: [x] })); }
limpiarTopes(); r.push(await api("/curso/entrar", { correo: "utp@colegio-ejemplo.test", clave: CLAVE, equipos: [equipoDir] }));
prueba("un comprobante cambiado, sin firma o de otra cuenta no sirve", r.every(([, x]) => x.pideCodigo && !x.sesion), r.map(([e, x]) => [e, !!x.sesion]));
prueba("el comprobante no dice de quién es", !/direccion|colegio/.test(Buffer.from(cuerpoEq, "base64url").toString()));
limpiarTopes(); [s, j] = await api("/curso/entrar", { correo: DIR, clave: "equivocada" });
prueba("con la contraseña equivocada no dice que la cuenta es de administración", s === 401 && !j.pideCodigo, j);
limpiarTopes(); await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/config"))[1].modulos, dosPasos: true } } });
[s, j] = await api("/curso/entrar", { correo: "mate@colegio-ejemplo.test", clave: CLAVE });
prueba("si el colegio lo pide, el código también es para los profesores", !!j.pideCodigo && !j.sesion, j);
prueba("y eso no se anuncia a cualquiera", !("dosPasos" in (await api("/config"))[1].modulos));
await api("/colegio/guardar", { sesion: adm, colegio: { modulos: { ...(await api("/config"))[1].modulos, dosPasos: false } } });
r = []; for (const clave of ["12345678901", "11.222.333-4", "contraseña2026", "Matematica2026!", "direccion.2026", "aaaaaaaaaaaa", "Corta.1", "Profesora 2026", "qwertyuiop1"]) { limpiarTopes(); await api("/curso/codigo", { quien: "profe", id: DIR }); const [, v] = await api("/curso/verificar", { quien: "profe", id: DIR, codigo: estado.codigo }); r.push([clave, (await api("/curso/clave", { sesion: v.sesion, clave }))[0]]); }
prueba("no deja poner contraseñas de las que prueba cualquiera", r.every(([, e]) => e === 400), r.filter(([, e]) => e !== 400));
prueba("las contraseñas y los PIN quedan guardados con 600.000 vueltas y la llave del servidor", /^6p\$[0-9a-f]{64}$/.test(uno("SELECT hash FROM profesores WHERE correo = ?", DIR).hash));
// Las que se guardaron antes con menos vueltas se cambian solas al entrar
const viejaHuella = uno("SELECT hash, sal FROM profesores WHERE correo = 'mate@colegio-ejemplo.test'"), { pbkdf2Sync } = await import("node:crypto");
sq.prepare("UPDATE profesores SET hash = ? WHERE correo = 'mate@colegio-ejemplo.test'").run("1$" + pbkdf2Sync(CLAVE, viejaHuella.sal + "|0", 100000, 32, "sha256").toString("hex"));
limpiarTopes(); [s, j] = await api("/curso/entrar", { correo: "mate@colegio-ejemplo.test", clave: CLAVE });
prueba("una contraseña guardada con menos vueltas sirve y se guarda mejor sola", s === 200 && !!j.sesion && uno("SELECT hash FROM profesores WHERE correo = 'mate@colegio-ejemplo.test'").hash === viejaHuella.hash, j);

console.log("Llenar de correos a alguien");
limpiarTopes(); let antesC = correos.length;
await Promise.all(Array.from({ length: 100 }, () => api("/curso/codigo", { quien: "profe", id: "mate@colegio-ejemplo.test" })));
prueba("100 pedidos de código al mismo tiempo mandan un solo correo", correos.length - antesC === 1, correos.length - antesC);
limpiarTopes(); antesC = correos.length;
for (let i = 0; i < 30; i++) { sq.exec("UPDATE envios_codigo SET t = t - 1500000"); await api("/curso/codigo", { quien: "profe", id: "mate@colegio-ejemplo.test" }); }
prueba("pedirlos de a poco todo el día, no más de 12", correos.length - antesC <= 12, correos.length - antesC);
limpiarTopes();

console.log("Adivinar el PIN de un computador del colegio");
const conPin = async (correo, pin = "2580") => { limpiarTopes(); const [, a] = await api("/curso/entrar", { correo, clave: CLAVE }); return (await api("/curso/pin/crear", { sesion: a.sesion, pin }))[1]; };
let pin = await conPin("mate@colegio-ejemplo.test");
const PINES = Array.from({ length: 400 }, (_, i) => String(2300 + i).padStart(4, "0"));
r = await Promise.all(PINES.map((p) => api("/curso/pin/entrar", { equipo: pin.equipo, pin: p })));
prueba("400 PIN al mismo tiempo (con el bueno entre ellos): no se alcanzan a revisar más de 5", !r.some(([, x]) => x.sesion) && cuantos(r, ([, x]) => /^PIN equivocado/.test(x.error || "")) <= 5, { revisados: cuantos(r, ([, x]) => /^PIN equivocado/.test(x.error || "")), entro: r.some(([, x]) => x.sesion) });
pin = await conPin("mate@colegio-ejemplo.test");
for (const p of ["2581", "2582"]) await api("/curso/pin/entrar", { equipo: pin.equipo, pin: p });
[s, j] = await api("/curso/pin/entrar", { equipo: pin.equipo, pin: "2580" });
prueba("con dos errores, el PIN bueno todavía entra", s === 200 && !!j.sesion, j);
const sesionPin = j.sesion;
prueba("y avisa que alguien se equivocó antes", j.fallidos === 2, j.fallidos);
[s, j] = await api("/curso/pin/quitar", { sesion: sesionPin, equipo: pin.equipo });
prueba("con el PIN solo no se consigue una sesión larga", s === 200 && JSON.parse(Buffer.from(j.sesion.split(".")[0], "base64url").toString()).e - Date.now() <= 12 * 3600e3 && !(await api("/curso/intranet", { sesion: j.sesion }))[1].nuevaSesion, j);

console.log("Adivinar el código de una familia");
limpiarTopes();
const ruts = hoja7.map((e) => e.rut);
r = await Promise.all([...Array.from({ length: 150 }, (_, i) => "ABCDEFGH".slice(0, 5) + "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[i & 31] + "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[(i >> 5) & 31] + "Z"), hoja7[2].apo.codigo].map((c, i) => api("/familia/entrar", { rut: ruts[2], codigo: c }, { ip: `198.51.100.${i % 250}` })));
prueba("150 códigos al mismo tiempo desde muchas conexiones: no se revisan más de 60 por estudiante", cuantos(r, ([e]) => e === 401) <= 60 && !r.some(([, x]) => x.sesion), { revisados: cuantos(r, ([e]) => e === 401), entro: r.some(([, x]) => x.sesion) });
limpiarTopes();
r = await Promise.all(Array.from({ length: 100 }, (_, i) => api("/familia/entrar", { rut: ruts[2], codigo: "ABCDEF" + "23456789"[i & 7] + "Z" }, { ip: "198.51.100.9" })));
prueba("y desde una misma conexión, no más de 8", cuantos(r, ([e]) => e === 401) <= 8, cuantos(r, ([e]) => e === 401));
[s, j] = await api("/familia/entrar", { rut: ruts[2], codigo: hoja7[2].apo.codigo }, { ip: "190.20.30.40" });
prueba("la familia, desde su casa, entra igual aunque otro esté probando", s === 200 && !!j.sesion, j);
prueba("la sesión que guarda el celular no tiene el RUT a la vista", !RUT_EN(Buffer.from(j.sesion.split(".")[0], "base64url").toString()) && !RUT_EN(j.sesion));
limpiarTopes();
// ¿Se puede saber si un RUT es de un estudiante del colegio? Las respuestas tienen que ser iguales, también al insistir
const insistir = async (rut, base) => { const l = []; for (let i = 0; i < 12; i++) { const [e, x] = await api("/familia/entrar", { rut, codigo: "ABCDEFGH" }, { ip: `${base}.${i}` }); l.push(e + " " + x.error); } return l.join("|"); };
prueba("insistir con un RUT no dice si es estudiante del colegio", (await insistir(ruts[3], "198.51.100")) === (await insistir(rutDe(25999999), "198.51.101")), "respuestas distintas");
limpiarTopes();

/* ---------- Sesiones ---------- */
console.log("Sesiones falsas, cambiadas y viejas");
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url"), datosDe = (t) => JSON.parse(Buffer.from(t.split(".")[0], "base64url").toString());
const sirve = async (sesion) => (await api("/curso/yo", { sesion }))[0] === 200;
const firma = (t) => t.split(".")[1], yo = datosDe(mate);
prueba("cambiar el correo de la sesión no sirve", !(await sirve(b64({ ...yo, id: "direccion@colegio-ejemplo.test" }) + "." + firma(mate))));
prueba("una sesión sin firma, con firma vacía o inventada no sirve", !(await sirve(b64(yo))) && !(await sirve(b64(yo) + ".")) && !(await sirve(b64(yo) + "." + createHmac("sha256", "secreto").update(b64(yo)).digest("base64url"))) && !(await sirve(b64({ alg: "none" }) + "." + b64(yo) + ".")));
prueba("la sesión de una familia no abre la intranet, ni al revés", !(await sirve(fam7)) && (await api("/familia/estudiante", { sesion: mate }))[0] === 401 && (await api("/direccion/inicio", { sesion: fam7 }))[0] === 401 && (await api("/colegio/datos", { sesion: fam7 }))[0] === 401);
prueba("una sesión rara no rompe el servidor", (await Promise.all([null, 5, {}, [], "a.b", "x".repeat(5000), { toString: 1 }, true].map((x) => api("/curso/yo", { sesion: x })))).every(([e]) => e === 401));
[s, j] = await api("/curso/clave", { sesion: sesionPin, clave: "Robada.2026x" });
prueba("con el PIN (o una sesión ajena abierta) no se puede cambiar la contraseña sin saber la actual", s !== 200 && !j.sesion, { s, j });
[s, j] = await api("/curso/entrar", { correo: "mate@colegio-ejemplo.test", clave: CLAVE });
prueba("…y la contraseña de antes sigue sirviendo", s === 200, j);
const mate2 = j.sesion;
[s, j] = await api("/curso/clave", { sesion: mate2, clave: "Nueva.2026xy" });
prueba("con una sesión abierta (aunque sea larga) tampoco", s === 403 && !j.sesion, j);
const mateNueva = await (async () => { limpiarTopes(); return entrar("mate@colegio-ejemplo.test", "Nueva.2026xy"); })();
prueba("con un código recién llegado al correo sí, y las demás sesiones se cierran", !!mateNueva && !(await sirve(mate2)) && !(await sirve(sesionPin)) && !(await sirve(mate)) && (await sirve(mateNueva)));
j = { sesion: mateNueva };
const mate3 = j.sesion;
// Una cuenta que se borra y se crea de nuevo (el correo pasa a otra persona): las sesiones de antes no reviven
const entra = (correo) => { limpiarTopes(); return entrar(correo, CLAVE); };
const vieja = await entra("utp@colegio-ejemplo.test");
await api("/colegio/profesores/borrar", { sesion: adm, correo: "utp@colegio-ejemplo.test" });
prueba("al borrar la cuenta, su sesión deja de servir", !(await sirve(vieja)) && !(await sirve(utp)));
await api("/colegio/profesores/guardar", { sesion: adm, profesor: { correo: "utp@colegio-ejemplo.test", nombre: "Otra Persona", cursos: [], directivo: true } });
const revive = [(await sirve(vieja)), (await sirve(utp))];
await entra("utp@colegio-ejemplo.test"); const revive2 = [(await sirve(vieja)), (await sirve(utp))];
prueba("si el correo pasa a otra persona, las sesiones de la anterior no reviven", ![...revive, ...revive2].some(Boolean), { revive, revive2 });
const utp2 = await entra("utp@colegio-ejemplo.test");

/* ---------- Ver lo que no corresponde ---------- */
console.log("Permisos: ver o cambiar lo de otros");
const mirar = async (sesion, ruta, d, extra) => (await api(ruta, { sesion, ...d }, extra));
const sinSecretos = (x) => !JSON.stringify(x).includes("SECRETO") && !RUT_EN(x);
for (const [quien, sesion] of [["un profesor de otro curso", intruso], ["una familia", fam7], ["alguien sin sesión", ""]]) {
  const l = [];
  for (const [ruta, d] of [["/curso/intranet/curso", { curso: C7 }], ["/curso/evaluaciones", { curso: C7 }], ["/curso/evaluaciones/versiones", { curso: C7 }], ["/curso/anotaciones", { curso: C7 }], ["/curso/entrevistas", {}],
    ["/curso/evaluaciones/borrar", { curso: C7, id: ev.mate7 }], ["/curso/evaluaciones/borrar", { curso: C8, id: ev.mate7 }], ["/curso/evaluaciones/guardar", { curso: C8, id: ev.mate7, asignatura: MAT, tipo: "Prueba", titulo: "Cambiada", notas: {} }],
    ["/curso/entrevistas/borrar", { id: ev.entrevista }], ["/curso/entrevistas/acuerdo", { id: ev.entrevista, i: 0, hecho: true }], ["/curso/intranet/apoyo", { curso: C7, id: est7[1].id, tipos: ["PIE"] }], ["/curso/intranet/apoyo/borrar", { curso: C7, id: est7[1].id }],
    ["/curso/intranet/sala", { curso: C7, filas: 3, cols: 3, puestos: {} }], ["/curso/intranet/orden", { curso: C7, orden: est7.map((e) => e.id) }], ["/curso/intranet/orden/ver", { curso: C7 }],
    ["/direccion/resumen", {}], ["/direccion/curso", { curso: C7 }], ["/direccion/aviso", { aviso: { titulo: "Falso", cursos: [C7] } }], ["/panel/materiales", {}],
    ...["datos", "guardar", "faltas", "estudiantes", "estudiantes/importar", "estudiantes/guardar", "estudiantes/borrar", "profesores/importar", "profesores/guardar", "profesores/borrar", "profesores/invitar", "jefe", "respaldo", "registro", "materiales/drive", "imagen", "app", "app/codigos", "app/codigo"].map((x) => ["/colegio/" + x, { curso: C7, rut: ruts[0], correo: "intruso@colegio-ejemplo.test", filas: [], profesores: [], correos: ["mate@colegio-ejemplo.test"] }])]) {
    const [e, x] = await mirar(sesion, ruta, d); if (!sinSecretos(x) || (e === 200 && !["/curso/entrevistas"].includes(ruta))) l.push(`${ruta} → ${e}`);
  }
  prueba(`${quien} no ve ni cambia nada del curso ni de la administración`, !l.length, l);
}
[s, j] = await api("/panel/evaluaciones/lista", { curso: C7 }, { auth: "Sesion " + intruso });
prueba("un profesor no abre «Notas de todos los cursos»", s === 403, j);
prueba("las notas y la entrevista siguen como estaban", JSON.parse(uno("SELECT notas FROM evaluaciones WHERE id = ?", ev.mate7).notas)[ruts[0]] !== undefined && uno("SELECT temas FROM entrevistas WHERE id = ?", ev.entrevista).temas === SECRETO && uno("SELECT COUNT(*) AS n FROM apoyos").n === 1);
// Marcarse como jefe de un curso sin jefe no puede abrir las entrevistas que escribieron otros
[s, j] = await api("/curso/intranet/jefe", { sesion: intruso, curso: C8 });
[, j] = await api("/curso/entrevistas", { sesion: intruso });
prueba("quien se marca solo como jefe de un curso no ve las entrevistas de los demás", !JSON.stringify(j).includes(SECRETO), "las ve");
await api("/colegio/jefe", { sesion: adm, curso: C8, correo: "lenguaje8@colegio-ejemplo.test" });
// Una familia solo ve a su estudiante
[, j] = await api("/familia/estudiante", { sesion: fam7 });
prueba("la familia ve solo lo de su estudiante, sin RUT y sin nombres de compañeros", !RUT_EN(j) && !hoja7.slice(1).some((e) => JSON.stringify(j).includes(e.corto)), "se cuela algo");
[, j] = await api("/familia/estudiante", { sesion: fam7, rut: hoja8[0].rut, curso: C8, id: est8[0].id });
prueba("mandar el RUT o el curso de otro no cambia lo que ve", j.estudiante && j.estudiante.curso === C7 && !JSON.stringify(j).includes("Lectura"), j.estudiante);
// Con un PIN de 4 números no se baja el respaldo completo ni se ven los códigos de las familias
await api("/colegio/profesores/guardar", { sesion: adm, profesor: { correo: "mate@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: [C7], asignaturas: { [C7]: [MAT] }, admin: true } });
const pinAdm = (await api("/curso/pin/crear", { sesion: mate3, pin: "2580" }))[1];
const admPin = (await api("/curso/pin/entrar", { equipo: pinAdm.equipo, pin: "2580" }))[1].sesion;
for (const [ruta, d] of [["/colegio/respaldo", {}], ["/colegio/app/codigos", { curso: C7 }], ["/colegio/app/codigo", { rut: ruts[0], rol: "apo" }], ["/colegio/profesores/guardar", { profesor: { correo: "complice@colegio-ejemplo.test", nombre: "Cómplice", admin: true } }]]) {
  [s, j] = await api(ruta, { sesion: admPin, ...d });
  prueba(`con la sesión del PIN, ${ruta} pide la contraseña`, s === 403 && j.pideClave === true, { s, j: JSON.stringify(j).slice(0, 80) });
}
[s, j] = await api("/colegio/confirmar", { sesion: admPin, clave: "equivocada" });
prueba("confirmar con una contraseña equivocada no sirve", s === 401 && !j.sesion, j);
[s, j] = await api("/colegio/confirmar", { sesion: admPin, clave: "Nueva.2026xy" });
const conf = j.sesion;
[s, j] = await api("/colegio/respaldo", { sesion: conf });
prueba("con la contraseña, se baja el respaldo", s === 200 && !!conf, { s });
await api("/colegio/profesores/guardar", { sesion: adm, profesor: { correo: "mate@colegio-ejemplo.test", nombre: "Jorge Matemática Prueba", cursos: [C7], asignaturas: { [C7]: [MAT] }, admin: false } });
[s] = await api("/colegio/respaldo", { sesion: conf });
prueba("al quitarle la administración, deja de poder en el acto", s === 403, s);
[s, j] = await api("/panel/evaluaciones", {}, { auth: "Sesion " + admPin });
prueba("tampoco abre «Notas de todos los cursos»", s === 403, s);
// Un computador que quedó abierto: a las 12 horas de escribir la contraseña, la administración la pide de nuevo
const ahoraReal = Date.now; Date.now = () => ahoraReal() + 13 * 3600e3;
r = [await api("/colegio/datos", { sesion: adm }), await api("/colegio/respaldo", { sesion: adm }), await api("/panel/evaluaciones", {}, { auth: "Sesion " + adm }), await api("/curso/yo", { sesion: adm })];
Date.now = ahoraReal;
prueba("al otro día, la administración pide la contraseña (y la intranet sigue abierta)", r.slice(0, 3).every(([e, x]) => e === 403 && x.pideClave) && r[3][0] === 200, r.map((x) => x[0]));
Date.now = () => ahoraReal() + 13 * 3600e3; [s, j] = await api("/colegio/confirmar", { sesion: adm, clave: "Rio.Verde.2026" }); r = await api("/colegio/datos", { sesion: j.sesion }); Date.now = ahoraReal;
prueba("al escribirla, sigue", s === 200 && r[0] === 200, [s, r[0]]);
// Quien se marcó solo como jefe tampoco manda avisos a los celulares de las familias
await api("/colegio/jefe", { sesion: adm, curso: C8, correo: "" }); await api("/curso/intranet/jefe", { sesion: intruso, curso: C8 });
[s, j] = await api("/direccion/aviso", { sesion: intruso, aviso: { titulo: "Mañana no hay clases", cursos: [C8] } });
prueba("quien se marca solo como jefe no manda avisos a las familias", s === 403 && /confirme/.test(j.error), j);
[, j] = await api("/colegio/datos", { sesion: adm });
prueba("la administración ve que falta confirmarlo", j.cursos.find((c) => c.curso === C8).jefeSolo === true, j.cursos);
await api("/colegio/jefe", { sesion: adm, curso: C8, correo: "intruso@colegio-ejemplo.test" });
prueba("al confirmarlo, ya puede", (await api("/direccion/avisos", { sesion: intruso }))[0] === 200 && !(await api("/colegio/datos", { sesion: adm }))[1].cursos.find((c) => c.curso === C8).jefeSolo);
await api("/colegio/jefe", { sesion: adm, curso: C8, correo: "lenguaje8@colegio-ejemplo.test" });

/* ---------- Direcciones maliciosas ---------- */
console.log("Direcciones para las notificaciones");
for (const ep of ["https://169.254.169.254/latest/meta-data/", "https://intranet.interna.colegio/borrar-todo", "https://atacante.test/recibe", "https://fcm.googleapis.com.atacante.test/fcm/send/abcdefghij", "https://atacante.test/#fcm.googleapis.com/fcm/send/abc", "https://usuario:clave@atacante.test/fcm.googleapis.com", "https://fcm.googleapis.com@atacante.test/send/abcdefghij", "http://fcm.googleapis.com/fcm/send/abcdefghij", "https://fcm.googleapis.com:8443/fcm/send/abcdefghij"]) {
  [s, j] = await api("/familia/push", { sesiones: [fam7], endpoint: ep });
  prueba(`no se acepta ${ep.slice(0, 60)}`, s === 400, { s, j });
}
for (const ep of ["https://fcm.googleapis.com/fcm/send/abcdefghij:APA91b", "https://updates.push.services.mozilla.com/wpush/v2/gAAAA", "https://web.push.apple.com/QABCDEFGHIJ", "https://wns2-by3p.notify.windows.com/w/?token=abcdefghij", "https://android.googleapis.com/gcm/send/abcdefghij"]) {
  [s, j] = await api("/familia/push", { sesiones: [fam7], endpoint: ep });
  prueba(`sí se acepta un celular de verdad (${new URL(ep).hostname})`, s === 200, { s, j });
}
r = []; for (let i = 0; i < 30; i++) r.push(await api("/familia/push", { sesiones: [fam7], endpoint: `https://fcm.googleapis.com/fcm/send/muchos-${i}-abcdef` }));
prueba("una familia no puede llenar la base con celulares inventados", uno("SELECT COUNT(*) AS n FROM subs_est WHERE rut = ?", hoja7[0].rut).n <= 10, uno("SELECT COUNT(*) AS n FROM subs_est WHERE rut = ?", hoja7[0].rut).n);

/* ---------- Lo que se escribe ---------- */
console.log("Texto malicioso");
limpiarTopes();
r = []; for (const x of ["' OR '1'='1", "direccion@colegio-ejemplo.test' --", "x' UNION SELECT hash FROM profesores --@a.cl", "%", "*"]) r.push(await api("/curso/entrar", { correo: x, clave: "' OR '1'='1" }), await api("/familia/entrar", { rut: x, codigo: "' OR 1=1 --" }));
prueba("con trozos de SQL no se entra ni se bota nada", r.every(([e, x]) => e >= 400 && e < 500 && !x.sesion) && uno("SELECT COUNT(*) AS n FROM profesores").n >= 6, r.map((x) => x[0]));
await api("/colegio/profesores/guardar", { sesion: adm, profesor: { correo: "rara@colegio-ejemplo.test", nombre: "=HYPERLINK(\"http://malo.test\")\r\nBcc: todos@colegio-ejemplo.test\u202E", cursos: [C7], asignaturas: {} } });
let fila = uno("SELECT nombre FROM profesores WHERE correo = 'rara@colegio-ejemplo.test'").nombre;
prueba("un nombre no trae fórmulas de Excel, saltos de línea ni letras al revés", /^HYPERLINK/.test(fila) && !/[\r\n\u202e]/.test(fila), fila);
await api("/curso/codigo", { quien: "profe", id: "rara@colegio-ejemplo.test" });
prueba("y al correo que le llega no se le agregan destinatarios", correos.at(-1).para === "rara@colegio-ejemplo.test" && !/[\r\n]/.test(correos.at(-1).nombre), correos.at(-1));
await api("/colegio/profesores/borrar", { sesion: adm, correo: "rara@colegio-ejemplo.test" });
r = await api("/curso/entrar", { correo: "a@b.cl", clave: "x".repeat(4e6) });
prueba("un envío gigante se rechaza sin leerlo entero", r[0] === 413, r[0]);
r = await api("/colegio/guardar", { sesion: adm, colegio: { nombre: "x".repeat(13e6) } });
prueba("también en la administración", r[0] === 413, r[0]);

/* ---------- Lo que responde ---------- */
console.log("Cabeceras: lo que protege al navegador");
const pide = (ruta, o = {}) => w.fetch(new Request(ORIGEN + ruta, { redirect: "manual", ...o }), env), CON_PROTECCION = [];
for (const [ruta, o] of [["/"], ["/intranet/"], ["/app/"], ["/admin/"], ["/intranet/intranet.js"], ["/config"], ["/estado"], ["/push/clave"], ["/app/manifest.webmanifest"], ["/logo"], ["/icono/192.png"], ["/noticias"], ["/noticias/"], ["/noticias/noexiste1234"], ["/archivo/x"], ["/foto/x"],
  ["/no-existe"], ["/curso/entrar"], ["/curso/entrar", { method: "POST", body: "{}" }], ["/curso/entrar", { method: "POST", body: "{}", headers: { origin: "https://malo.test" } }], ["/colegio/datos", { method: "POST", body: "{}" }], ["/panel/evaluaciones", { method: "POST", body: "{}" }]]) {
  const x = await pide(ruta, o), h = x.headers, t = await x.text(), falta = [];
  if (h.get("X-Content-Type-Options") !== "nosniff") falta.push("nosniff");
  if (h.get("Referrer-Policy") !== "no-referrer") falta.push("no-referrer");
  if (h.get("X-Frame-Options") !== "DENY") falta.push("se puede meter en otro sitio");
  if (!/max-age=\d{8}/.test(h.get("Strict-Transport-Security") || "")) falta.push("https siempre");
  if (/json/.test(h.get("Content-Type") || "") && !/manifest/.test(ruta) && !/\.json$/.test(ruta) && !/no-store/.test(h.get("Cache-Control") || "")) falta.push("queda guardado");
  if (h.get("Access-Control-Allow-Origin")) falta.push("otros sitios lo pueden leer");
  if (/html/.test(h.get("Content-Type") || "")) {
    const csp = (h.get("Content-Security-Policy") || "") + ";" + ((/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(t) || [])[1] || ""), scripts = /script-src ([^;]+)/.exec(csp);
    if (!/frame-ancestors 'none'/.test(csp)) falta.push("frame-ancestors");
    if (!/default-src '(self|none)'/.test(csp) || (scripts && scripts[1].trim() !== "'self'")) falta.push("scripts de afuera");
    if (/img-src[^;]*(https:|\*)|connect-src[^;]*(https:|\*)/.test(csp)) falta.push("puede mandar datos afuera");
    if (/<script(?![^>]*src=)[^>]*>\s*\S|\son[a-z]+="/i.test(t)) falta.push("scripts escritos en la página");
  }
  if (x.status >= 500) falta.push("se cayó " + x.status);
  if (falta.length) CON_PROTECCION.push(`${(o || {}).method || "GET"} ${ruta}: ${falta.join(", ")}`);
}
prueba("todas las respuestas (páginas, datos, errores) llevan sus protecciones", !CON_PROTECCION.length, CON_PROTECCION);
prueba("otro sitio no puede usar el servidor con la sesión de alguien", (await pide("/curso/yo", { method: "POST", body: JSON.stringify({ sesion: jefa }), headers: { origin: "https://malo.test" } })).status === 403);
r = []; for (const x of ["/servidor/worker.js", "/..%2fservidor/worker.js", "/%2e%2e/servidor/worker.js", "/base/..%2f..%2fservidor%2fworker.js", "/.git/config", "/.env", "/wrangler.toml", "/colegios/_ejemplo.json", "/package.json", "/intranet/%00", "/archivo/%E0%A4%A", "/archivo/", "/foto/%E0%A4%A", "/foto/..%2f..%2fx", "/noticias/%E0%A4%A", "/noticias/imagen/..%2f..%2fx.jpg", "/icono/999.png", "//malo.test/", "/curso//intranet", "/curso/../colegio/datos"]) {
  const z = await pide(x), t = await z.text(); if (z.status >= 500 || (z.status === 200 && /export default|CREATE TABLE|LLAVE_SECRETA|\[core\]/.test(t)) || /malo\.test/.test(z.headers.get("Location") || "")) r.push([x, z.status]); }
prueba("con direcciones raras no se cae, no muestra su código ni manda a otro sitio", !r.length, r);
// La copia que descarga la administración y la de cada noche: con los datos del colegio, sin nada que sirva para entrar
const copiaTxt = await (async () => { const z = await pide("/colegio/respaldo", { method: "POST", body: JSON.stringify({ sesion: adm }), headers: { origin: ORIGEN } }); return z.text(); })();
const llave = JSON.parse(uno("SELECT v FROM estado WHERE k = 'llave_curso'").v), algunHash = sq.prepare("SELECT hash, sal FROM profesores WHERE hash IS NOT NULL").all().flatMap((x) => [x.hash, x.sal]);
prueba("la copia del colegio no trae contraseñas, PIN, códigos de las familias ni la llave", copiaTxt.length > 2000 && copiaTxt.includes("Fracciones") && ![llave, ...algunHash, hoja7[0].apo.codigo, "llave-secreta"].some((x) => x && copiaTxt.includes(x)));
await w.scheduled({ scheduledTime: Date.UTC(2026, 11, 26, 7, 5) }, env, { waitUntil: (p) => (r = p) }); await r;
const nocturna = sq.prepare("SELECT datos FROM respaldo_diario").all().map((x) => x.datos).join("\n");
prueba("la de cada noche tampoco", nocturna.length > 500 && ![llave, ...algunHash, hoja7[0].apo.codigo, "llave-secreta"].some((x) => x && nocturna.includes(x)), nocturna.length);
// Aunque alguien se consiga una copia entera de la base, sin el secreto del servidor no fabrica una sesión ni prueba contraseñas
const deLaBase = (datos) => { const c = Buffer.from(JSON.stringify(datos)).toString("base64url"); return `${c}.${createHmac("sha256", "curso|" + llave).update(c).digest("base64url")}`; };
[s, j] = await api("/colegio/datos", { sesion: deLaBase({ r: "p", id: DIR, v: uno("SELECT version FROM profesores WHERE correo = ?", DIR).version, k: Date.now(), i: Date.now(), e: Date.now() + 3600e3 }) });
prueba("con una copia de la base no se puede fabricar una sesión", s === 401, s);

/* ---------- El correo, compartido por todos los colegios ---------- */
console.log("El script de correo");
// correo.gs de verdad, con los servicios de Google simulados
const google = (quedan) => {
  const g = { quedan, mandados: [], guardado: new Map() };
  const cod = fs.readFileSync(new URL("../correo/correo.gs", import.meta.url), "utf8").replace('const CLAVE = "cambia-esta-clave"', 'const CLAVE = "la-clave"');
  g.doPost = new Function("MailApp", "CacheService", "Utilities", "ContentService", cod + "\nreturn doPost;")(
    { sendEmail: (m) => { g.quedan--; g.mandados.push(m); }, getRemainingDailyQuota: () => g.quedan },
    { getScriptCache: () => ({ get: (k) => g.guardado.get(k) ?? null, put: (k, v) => g.guardado.set(k, v) }) },
    { DigestAlgorithm: { SHA_256: 1 }, computeDigest: (a, t) => [...createHash("sha256").update(t).digest()], base64Encode: (b) => Buffer.from(b).toString("base64") },
    { createTextOutput: (t) => t });
  g.pide = (d) => g.doPost({ postData: { contents: JSON.stringify({ clave: "la-clave", tipo: "codigo", para: "ana@colegio-ejemplo.test", codigo: "123456", ...d }) } });
  return g;
};
let g = google(100);
prueba("sin la clave no manda nada", g.pide({ clave: "otra" }) === "no" && g.pide({ clave: "" }) === "no" && !g.mandados.length);
r = []; for (let i = 0; i < 100; i++) r.push(g.pide({ cuenta: "Colegio Atacado", colegio: "Colegio Atacado" }));
prueba("un colegio al que le piden códigos sin parar no gasta los correos de los demás", cuantos(r, (x) => x === "ok") === 75 && g.pide({ cuenta: "Colegio Atacado" }) === "cupo" && g.pide({ cuenta: "Otro Colegio" }) === "ok", cuantos(r, (x) => x === "ok"));
g = google(100); g.pide({ nombre: "Ana\r\nBcc: todos@malo.test", colegio: "Uno\nDos" }); g.pide({ para: "a@b.cl,todos@malo.test" }); g.pide({ para: "a@b.cl\nBcc: x@malo.test" }); g.pide({ motivo: "equipo" });
prueba("no se le cuelan destinatarios", g.mandados.every((m) => /^[^\s,;]+@[^\s,;]+$/.test(m.to) && !/[\r\n]/.test(m.subject + m.name)), g.mandados.map((m) => m.to));
prueba("el código de un equipo nuevo avisa que alguien sabe la contraseña", /equipo nuevo/.test(g.mandados.at(-1).body) && /cambia tu contraseña/.test(g.mandados.at(-1).body), g.mandados.at(-1));

resumen();
