// Planillas al azar, armadas como las arman los colegios y los profesores, con nombres inventados y tramposos (Rut, Segundo, Primo, hermanos
// con los mismos apellidos…). Cada una viene con lo que se debería leer. La misma semilla da siempre la misma planilla.
import { rutDe } from "./arnes.mjs";

export const azar = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const NOMBRES = "Ana,Rut,Ruth Elena,Segundo,Segundo Andrés,Octavio,José Ángel,Martina Jesús,María de los Ángeles,Luis,Eva,Íñigo,Ámbar,Primo,Benjamín Alonso,Constanza,Emilia Paz,Renata Isidora,Bastián,Medardo,Dayanna Nicole,Tomás,Abril,Rosa Luz,Noé,Zoe,Ian,Olga,Daniel,Daniela,Luz".split(",");
const APELLIDOS = "Soto,Rojas,Díaz,Vega,Muñoz,Medina,Básaez,Primo,O'Higgins,de la Fuente,San Juan,Cursach,Núñez,Ñancupil,Letelier,Lara,Paz,Mora,Pino,Castro,Reyes,Araya,Cortés,Peña,Ríos,Tapia,Vargas,Mella,Quispe,Mamani,Choque,Condori,Kinderman,Bastías,Medel,Oñate,Grado,Curín,Runcán,Rutherford,Letra".split(",");
const una = (r) => (l) => l[Math.floor(r() * l.length)];
/** Las palabras de un nombre, en cualquier orden, sin tildes ni comas: para comparar */
export const palabras = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
/** Como la guarda un Excel en español: Windows-1252, separada por «;» */
export const csv = (filas) => Buffer.from(filas.map((f) => f.map((v) => (/[;"\n]/.test(v) ? `"${v}"` : v)).join(";")).join("\r\n") + "\r\n", "latin1");

/** Una lista de estudiantes de uno o más `cursos`: { filas, gente: [{ curso, nombre, rut }], elegido } (`elegido`: el curso que hay que indicar, si el archivo no lo trae) */
export function lista(r, cursosDelColegio) {
  const uno = una(r), si = (p) => r() < p, cursos = [...new Set(Array.from({ length: si(0.4) ? 1 : 2 + Math.floor(r() * 3) }, () => uno(cursosDelColegio)))], usados = new Set();
  const grupos = cursos.map((curso) => Array.from({ length: 4 + Math.floor(r() * 9) }, (_, k) => {
    let e; do e = { curso, k: k + 1, a: uno(APELLIDOS), b: si(0.93) ? uno(APELLIDOS) : "", n: uno(NOMBRES) }; while (usados.has(palabras(`${e.a} ${e.b} ${e.n}`)));
    usados.add(palabras(`${e.a} ${e.b} ${e.n}`)); return { ...e, ap: [e.a, e.b].filter(Boolean).join(" "), rut: rutDe(20000000 + Math.floor(r() * 5e6)) };
  }));
  const T = uno(["Nombre", "Nombre del estudiante", "Nombre completo", "Estudiante", "Alumno"]);
  // Cada columna: [título, título de la segunda fila, valor]
  const nombre = uno([
    [[uno([T, "Apellidos y Nombres"]), "", (e) => `${e.ap}, ${e.n}`]], [[uno([T, "Nombres y Apellidos"]), "", (e) => `${e.n} ${e.ap}`]],
    [["Apellido Paterno", "", (e) => e.a], ["Apellido Materno", "", (e) => e.b], ["Nombres", "", (e) => e.n]], [["Nombres", "", (e) => e.n], ["Apellidos", "", (e) => e.ap]],
    [["Apellidos y Nombres", "", (e) => e.a], ["", "", (e) => e.b], ["", "", (e) => e.n]], [["NOMBRE DEL ESTUDIANTE", "Paterno", (e) => e.a], ["", "Materno", (e) => e.b], ["", "Nombres", (e) => e.n]]]);
  const rut = uno([[[uno(["RUT", "RUN", "R.U.T."]), "", (e) => e.rut]], [["RUN", "", (e) => e.rut.split("-")[0]], ["Dígito Ver.", "", (e) => e.rut.split("-")[1]]]]);
  const donde = uno(cursos.length > 1 ? ["columna", "titulo", "aparte"] : ["columna", "titulo", "elegido"]), grupo = [nombre, rut];
  if (donde === "columna") grupo.push([["Curso", "", (e) => e.curso]]);
  if (donde === "aparte") grupo.push([["Desc Grado", "", (e) => e.curso.replace(/ .$/, "")], ["Letra Curso", "", (e) => e.curso.slice(-1)]]);
  if (si(0.3)) grupo.push([["Comuna", "", () => uno(["Santiago", "Valdivia"])], ["Estado", "", () => "Regular"]]);
  grupo.sort(() => r() - 0.5); if (si(0.7)) grupo.unshift([["N°", "", (e) => String(e.k)]]);
  const cols = grupo.flat(), titulos = cols.some((c) => c[1]) ? [cols.map((c) => c[0]), cols.map((c) => c[1])] : [cols.map((c) => c[0])], fila = (e) => cols.map((c) => c[2](e));
  const filas = si(0.3) ? [["Colegio Ejemplo del Valle"], []] : [];
  if (donde === "titulo") for (const g of grupos) {
    filas.push([uno([`Curso: ${g[0].curso}`, `Nómina ${g[0].curso}`, g[0].curso, `Curso ${g[0].curso} 2026`])], ...titulos, ...g.map(fila));
    if (si(0.4)) filas.push(cols.map((c) => (/nom|estud|alumn|apell/i.test(c[0]) ? `Total: ${g.length}` : "")), []);
  } else {
    filas.push(...titulos); grupos.flat().forEach((e, k) => filas.push(...(k && k % 12 === 0 ? titulos : []), fila(e))); // los títulos se repiten en cada página
    if (si(0.3)) filas.push([], ["Firma director"]);
  }
  return { filas, gente: grupos.flat().map((e) => ({ curso: e.curso, nombre: `${e.ap}, ${e.n}`, rut: e.rut })), elegido: donde === "elegido" ? cursos[0] : "" };
}

/** Un curso y una planilla con sus notas: { curso: [{ id, nombre }], filas, cols: [{ etq, no }], de: [{ nombre, id, notas }] } (`id` "" = no está en el curso;
    `corto`: el nombre viene abreviado, así que puede no reconocerse, pero nunca confundirse) */
export function planillaDeNotas(r) {
  const uno = una(r), si = (p) => r() < p, usados = new Set(), curso = [];
  const persona = (ap) => { let e; do e = { a: ap ? ap.a : uno(APELLIDOS), b: ap ? ap.b : si(0.95) ? uno(APELLIDOS) : "", n: uno(NOMBRES) }; while (usados.has(palabras(`${e.a} ${e.b} ${e.n}`))); usados.add(palabras(`${e.a} ${e.b} ${e.n}`)); return { ...e, ap: [e.a, e.b].filter(Boolean).join(" ") }; };
  for (let k = 0, n = 5 + Math.floor(r() * 25); k < n; k++) curso.push({ ...persona(k && si(0.1) ? curso[k - 1] : null), id: `e${k}` });
  // En el archivo no vienen todos, y vienen algunos que ya no están: también el hermano o la hermana de alguien
  const afuera = Array.from({ length: si(0.5) ? 1 + Math.floor(r() * 2) : 0 }, () => ({ ...persona(si(0.7) ? uno(curso) : null), id: "" }));
  const vienen = [...curso.filter(() => si(0.95)), ...afuera].sort((x, y) => (`${x.ap} ${x.n}` < `${y.ap} ${y.n}` ? -1 : 1));
  const forma = uno(["coma", "corrido", "mayusculas", "tres", "dos", "unTitulo", "dosFilas", "corto"]), sin = si(0.12) && forma !== "unTitulo" && forma !== "dosFilas"; // sin títulos
  const llano = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase(), T = uno(["Nombre", "Estudiante", "Nombre del estudiante", "Alumno/a", "Apellidos y nombres"]);
  const nombre = { coma: [[T, "", (e) => `${e.ap}, ${e.n}`]], corrido: [[T, "", (e) => `${e.n} ${e.ap}`]], mayusculas: [[T.toUpperCase(), "", (e) => llano(`${e.ap} ${e.n}`)]], corto: [[T, "", (e) => `${e.n.split(" ")[0]} ${e.a}`]],
    tres: [["Apellido Paterno", "", (e) => e.a], ["Apellido Materno", "", (e) => e.b], ["Nombres", "", (e) => e.n]], dos: [["Apellidos", "", (e) => e.ap], ["Nombres", "", (e) => e.n]],
    unTitulo: [["Apellidos y nombres", "", (e) => e.a], ["", "", (e) => e.b], ["", "", (e) => e.n]], dosFilas: [["NOMBRE", "Paterno", (e) => e.a], ["", "Materno", (e) => e.b], ["", "Nombres", (e) => e.n]] }[forma];
  const antes = [], datos = []; let k = 0;
  if (si(0.7)) antes.push([[uno(["N°", "Nº", "N° lista", "#"]), "", (e) => String(e.k)]]);
  if (si(0.25)) antes.push([["RUT", "", (e) => rutDe(20000000 + e.k)]]);
  if (si(0.2)) antes.push([["Curso", "", () => "7° Básico A"]]);
  if (si(0.15) && !sin) antes.push([["Edad", "", () => uno(["12", "13"])]]); // (sin títulos no hay cómo saber que no es una nota)
  if (si(0.15)) antes.push([["Correo", "", (e) => `e${e.k}@correo.test`]]);
  const titulos = ["Nota 1", "N2", "Prueba de fracciones", "Control 2", "Lista de cotejo", "Edad Media", "Porcentajes", "Puntos cardinales", "Trabajo grupal", "1", "2"].sort(() => r() - 0.5).slice(0, 1 + Math.floor(r() * 4)), coma = si(0.5);
  const nota = () => { const v = 10 + Math.floor(r() * 61); return si(0.08) ? [uno(["", "P", "NSP", "-"]), null] : [uno([(v / 10).toFixed(1), (v / 10).toFixed(1), (v / 10).toFixed(2), v % 10 ? String(v) : String(v / 10)]).replace(".", coma ? "," : "."), v / 10]; };
  const cols = titulos.map((t) => ({ t, etq: /^\d$/.test(t) ? `Evaluación ${t}` : t, no: false }));
  if (si(0.25) && !sin) cols.splice(Math.floor(r() * (cols.length + 1)), 0, { t: uno(["Puntaje", "% logro", "Respuestas correctas"]), no: true });
  if (si(0.4)) cols.push({ t: "Promedio", etq: "Promedio", no: false });
  vienen.forEach((e) => { e.k = ++k; e.notas = cols.map((c) => (c.no ? [String(Math.floor(r() * 60)), null] : nota())); });
  const grupo = [...antes, nombre, ...(si(0.15) ? [[["Estado", "", () => "Regular"]]] : [])].sort((x, y) => (x[0][0][0] === "N" && x !== nombre && x[0][0].length < 9 ? -1 : y[0][0][0] === "N" && y !== nombre && y[0][0].length < 9 ? 1 : r() - 0.5)).flat(), c0 = grupo.length;
  const filas = si(0.4) && !sin ? [["Colegio Ejemplo del Valle"], ...(si(0.5) ? [["Curso:", "7° Básico A"], ["Semestre:", "1"], ["Asignatura", "Matemática"]] : []), []] : [], iN = grupo.findIndex((c) => nombre.includes(c));
  const titulo = (j) => [...grupo.map((c) => c[j]), ...cols.map((c) => (j ? "" : c.t))];
  if (!sin) { filas.push(titulo(0)); if (nombre.some((c) => c[1])) filas.push(titulo(1)); if (si(0.2)) filas.push([...grupo.map((_, j) => (j === iN ? "Ponderación" : "")), ...cols.map(() => uno(["20%", "30", "25"]))]); if (si(0.2)) filas.push([...grupo.map((_, j) => (j === iN ? "Fecha" : "")), ...cols.map(() => uno(["12-03", "05/04/2026"]))]); }
  for (const e of vienen) { filas.push([...grupo.map((c) => c[2](e)), ...e.notas.map((x) => x[0])]); if (!sin && e.k % 15 === 0 && si(0.3)) filas.push(titulo(0)); }
  if (si(0.4)) filas.push([...grupo.map((_, j) => (j === (si(0.5) ? iN : 0) ? uno(["Promedio", "Promedio curso", ""]) : "")), ...cols.map(() => "5,1")]);
  return { curso: curso.map((e) => ({ id: e.id, nombre: `${e.ap}, ${e.n}` })), filas, corto: forma === "corto", forma: `${forma}${sin ? " sin títulos" : ""}`,
    cols: cols.map((c, j) => ({ etq: sin ? `Columna ${c0 + j + 1}` : c.etq || c.t, no: !sin && c.no })), de: vienen.map((e) => ({ nombre: `${e.ap}, ${e.n}`, id: e.id, notas: e.notas.map((x) => x[1]) })) };
}
