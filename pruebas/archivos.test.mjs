// Los archivos de texto que llegan de otras partes (base/archivos.js), byte a byte como los guarda cada programa.   node pruebas/archivos.test.mjs
import fs from "node:fs"; import vm from "node:vm";
import { prueba, resumen } from "./arnes.mjs";
import { azar, planillaDeNotas, palabras, csv } from "./azar.mjs";
const ventana = {}; vm.runInNewContext(fs.readFileSync(new URL("../publico/base/archivos.js", import.meta.url), "utf8"), { window: ventana, TextDecoder, Uint8Array });
const { leer, separar, columnasDe, notasDe, emparejar, parecido, esResumen } = ventana.ARCHIVOS, junta = (b) => leer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const lat = (t) => new Uint8Array(Buffer.from(t, "latin1")), utf = (t) => new Uint8Array(Buffer.from(t, "utf8")), utf16 = (t) => new Uint8Array([0xff, 0xfe, ...Buffer.from(t, "utf16le")]);
const da = (nombre, b, filas) => { const r = JSON.stringify(junta(b).filas); prueba(nombre, r === JSON.stringify(filas), r); };

console.log("Quién lo guardó");
da("Excel en español (Windows-1252, «;»)", lat("RUT;Nombre;Curso\r\n11.111.111-1;Muñoz Pérez, José;1º básico A\r\n"), [["RUT", "Nombre", "Curso"], ["11.111.111-1", "Muñoz Pérez, José", "1º básico A"]]);
da("Excel, «CSV UTF-8» (con marca al comienzo)", utf("\ufeffRUT;Nombre\r\n1-9;Ñandú\r\n"), [["RUT", "Nombre"], ["1-9", "Ñandú"]]);
da("Excel, «Texto Unicode» (UTF-16, con tabulaciones)", utf16("Nombre\tNota\r\nMuñoz\t6,5\r\n"), [["Nombre", "Nota"], ["Muñoz", "6,5"]]);
da("Google (UTF-8, «,» y comillas)", utf('Nombre,Nota\n"Soto, Ana","6,5"\n"Rojas, Luis",7\n'), [["Nombre", "Nota"], ["Soto, Ana", "6,5"], ["Rojas, Luis", "7"]]);
da("una plataforma que avisa con «sep=»", utf("sep=,\r\nNombre,Nota\r\nAna,6\r\n"), [["Nombre", "Nota"], ["Ana", "6"]]);
console.log("Comas que no separan");
const asig = "Correo;Nombre;Curso;Asignaturas", ramos = "Matemática, Ciencias, Historia, Música, Arte";
da("las de una lista de asignaturas", utf([asig, ...["a", "b", "c"].map((x) => `${x}@x.cl;${x};7° A;${ramos}`)].join("\n")), [asig.split(";"), ...["a", "b", "c"].map((x) => [`${x}@x.cl`, x, "7° A", ramos])]);
da("las de las notas", utf("Nombre;N1;N2\nSoto Ana;6,5;5,0\nRojas;4,5;6,0"), [["Nombre", "N1", "N2"], ["Soto Ana", "6,5", "5,0"], ["Rojas", "4,5", "6,0"]]);
da("las de las notas, sin ningún separador", utf("Soto Ana 6,5\nRojas Luis 5,0\n"), [["Soto Ana 6,5"], ["Rojas Luis 5,0"]]);
console.log("Comillas y saltos de línea");
da("un salto de línea y comillas dentro de una celda", utf('Nombre;"Nota\nfinal"\nLuis;"dijo ""hola"""\n'), [["Nombre", "Nota final"], ["Luis", 'dijo "hola"']]);
da("una comilla que nunca se cierra no se traga el resto", utf('Nombre;Nota\n"El Pepe;6,5\nAna;5,0\n'), [["Nombre", "Nota"], ["El Pepe", "6,5"], ["Ana", "5,0"]]);
da("las filas vacías quedan, para que «fila 4» sea la fila 4 de Excel", utf("Nombre;Nota\n\n\nAna;5,0\n"), [["Nombre", "Nota"], [""], [""], ["Ana", "5,0"]]);
da("una sola columna", utf("Ana Soto\nLuis Rojas\n"), [["Ana Soto"], ["Luis Rojas"]]);
da("un archivo vacío", utf(""), []);
prueba("lo pegado desde Excel se separa por tabulaciones", JSON.stringify(separar('L1\tleve\t"Llegar tarde\na la sala"', "\t")) === JSON.stringify([["L1", "leve", "Llegar tarde a la sala"]]));
console.log("Un título sobre varias columnas");
const bajo = (nombre, titulos, filas, cols) => { const r = columnasDe(titulos, filas, 1).join(); prueba(nombre, r === cols, r); };
const curso = [["1", "Soto", "Vega", "Ana María", "11-1"], ["2", "Rojas", "Díaz", "Luis", "22-2"], ["3", "Lara", "", "Eva", "33-3"]];
bajo("«Nombre» sobre los dos apellidos y los nombres", ["N°", "Nombre", "", "", "RUT"], curso, "1,2,3");
bajo("si cada columna tiene su título, no se juntan", ["N°", "Paterno", "Materno", "Nombres", "RUT"], curso, "1");
bajo("lo que está al lado y no es un nombre no se junta", ["N°", "Nombre", "", "", "RUT"], curso.map((f) => [f[0], `${f[1]}, ${f[3]}`, "Presente", "7° A", f[4]]), "1");
const ape = Array.from({ length: 90 }, (_, i) => "Ape" + String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26)));
bajo("en la lista del colegio entero, aunque los apellidos se repitan", ["N°", "Nombre", "", "", "RUT"], Array.from({ length: 600 }, (_, i) => [String(i), ape[i % 90], ape[(i * 7) % 90], "Ana " + ape[(i * 11) % 90], `${i}-0`]), "1,2,3");
console.log("Las notas de una planilla");
// (la misma función de la intranet: «6,5», «6.5», «65» o «7»; vacía → ""; otra cosa → null)
const intranet = fs.readFileSync(new URL("../publico/intranet/intranet.js", import.meta.url), "utf8"), leerNota = new Function(`${/  function leerNota\(v\) \{[\s\S]*?\n  \}\n/.exec(intranet)[0]} return leerNota;`)();
const notas = (nombre, filas, cols, primero) => { const r = notasDe(filas, leerNota), t = r.cols.map((k) => (k.no ? `(${k.etq})` : k.etq)).join("|"), d = r.datos.map((f) => f[r.colNombre]).join("|"); prueba(nombre, t === cols && (!primero || d === primero), [t, d]); };
const tres = [["Soto Vega, Ana", "NSP", "5,0"], ["Rojas Díaz, Luis", "6,5", "4,0"], ["Lara, Eva", "3,9", ""]];
notas("si el primero de la lista no tiene nota, su fila no es la de los títulos", [["Estudiante", "Control 2", "Guía"], ...tres], "Control 2|Guía", "Soto Vega, Ana|Rojas Díaz, Luis|Lara, Eva");
notas("tampoco si el archivo viene sin títulos", tres, "Columna 2|Columna 3", "Soto Vega, Ana|Rojas Díaz, Luis|Lara, Eva");
notas("el número de lista, el RUT, el curso, la edad y el semestre no son notas", [["Semestre:", "1"], [], ["N° lista", "Edad", "Curso", "Nombre", "Edad Media"], ["1", "12", "7", "Soto, Ana", "5,0"], ["2", "13", "7", "Rojas, Luis", "6,5"], ["4", "12", "7", "Lara, Eva", "4,4"]], "Edad Media", "Soto, Ana|Rojas, Luis|Lara, Eva");
notas("los puntajes se reconocen aparte de la nota", [["Nombre", "Puntaje", "% logro", "Nota"], ["Soto, Ana", "23", "57", "4,5"], ["Rojas, Luis", "38", "95", "6,7"], ["Lara, Eva", "12", "30", "2,6"]], "(Puntaje)|(% logro)|Nota");
notas("las fechas, las ponderaciones y los promedios del curso no son estudiantes", [["N°", "Nombre", "N1", "N2"], ["", "Fecha", "12-03", "15-04"], ["", "Ponderación", "30", "70"], ["1", "Soto, Ana", "5", "6"], ["2", "Rojas, Luis", "4", "7"], ["", "", "4,5", "6,5"]], "N1|N2", "Soto, Ana|Rojas, Luis");
notas("«6,50» es 6,5", [["Nombre", "Nota"], ["Soto, Ana", "6,50"], ["Rojas, Luis", "4,00"]], "Nota");
notas("dos columnas con el mismo título quedan distintas", [["Nombre", "N1", "N1"], ["Soto, Ana", "5,0", "6,0"], ["Rojas, Luis", "4,0", "7,0"]], "N1|N1 (2)");
console.log("Quién es cada uno");
const cursoDe = (...l) => l.map((nombre) => ({ id: nombre, nombre })), quien = (nombre, lista, archivo, son) => { const r = emparejar(archivo, cursoDe(...lista)), t = archivo.map((n) => r.get(n) || "?").join("|"); prueba(nombre, t === son.join("|"), t); };
quien("en cualquier orden, sin tildes y en mayúsculas", ["Muñoz Peña, José Ángel", "Soto Vega, Ana"], ["JOSE ANGEL MUNOZ PENA", "Ana Soto Vega"], ["Muñoz Peña, José Ángel", "Soto Vega, Ana"]);
quien("un hermano que ya no está no se confunde con quien sí está", ["Soto Vega, Ana", "Rojas Díaz, Luis"], ["Soto Vega, Pedro", "Rojas Díaz, Camila"], ["?", "?"]);
quien("con un nombre dentro del otro, cada uno es quien es", ["Pino Lara, Ana", "Pino Lara, Ana María"], ["Pino Lara, Ana María", "Pino Lara, Ana"], ["Pino Lara, Ana María", "Pino Lara, Ana"]);
quien("abreviado, si es el único", ["Soto Vega, Ana María", "Rojas Díaz, Luis"], ["Ana Soto", "Luis Rojas"], ["Soto Vega, Ana María", "Rojas Díaz, Luis"]);
quien("abreviado, si puede ser cualquiera de dos, no se decide", ["Soto Vega, Ana", "Soto Lara, Ana"], ["Ana Soto"], ["?"]);
quien("dos del archivo que calzan con la misma persona: no se decide", ["Soto Vega, Ana María"], ["Ana Soto", "María Soto"], ["?", "?"]);
quien("con el mismo apellido dos veces", ["Díaz Medina, Medardo"], ["Medardo Díaz Díaz"], ["?"]);
const casi = (nombre, archivo, lista, son) => { const r = JSON.stringify(parecido(archivo, cursoDe(...lista), new Set())); prueba(nombre, r === JSON.stringify(son), r); };
casi("una letra distinta, o dos cambiadas de lugar: se ofrece marcado", "Soto Vega, Pedor", ["Soto Vega, Pedro", "Lara, Eva"], { id: "Soto Vega, Pedro", seguro: true });
casi("con los mismos apellidos y otro nombre: se dice a quién se parece, sin marcarlo", "Soto Vega, Pedro", ["Soto Vega, Ana", "Lara, Eva"], { id: "Soto Vega, Ana", seguro: false });
casi("si se parece a dos, no se ofrece ninguno", "Soto Vega, Pedro", ["Soto Vega, Ana", "Soto Vega, Eva"], null);
let leidas = 0; const erradas = [];
for (let s = 1; s <= 3000; s++) {
  const x = planillaDeNotas(azar(s)), { cols, datos, colNombre } = notasDe((s % 2 ? junta(new Uint8Array(csv(x.filas))).filas : x.filas).filter((f) => f.some(Boolean)), leerNota), suyas = cols.filter((k) => !k.no);
  const con = x.cols.map((c, j) => ({ ...c, j })).filter((c) => !c.no && x.de.some((e) => typeof e.notas[c.j] === "number")), suyos = datos.filter((f) => !esResumen(f[colNombre])), son = emparejar(datos.map((f) => f[colNombre]), x.curso);
  const bien = suyas.map((k) => k.etq).join("|") === con.map((c) => c.etq).join("|") && suyos.length === x.de.length && suyos.every((f, i) => {
    const e = x.de[i], id = son.get(f[colNombre]); leidas++;
    // Abreviado puede quedar sin reconocer; lo que no puede es ser otro (salvo quien no está en el curso y se llama igual que uno que sí)
    const suyo = id === e.id || (x.corto && (!id || (!e.id && palabras(f[colNombre]).split(" ").every((w) => palabras(x.curso.find((y) => y.id === id).nombre).split(" ").includes(w)))));
    return suyo && con.every((c, j) => { const v = leerNota(f[suyas[j].c]); return Math.abs((typeof v === "number" ? v : 0) - (e.notas[c.j] || 0)) < 0.001; });
  });
  if (!bien) erradas.push(s);
}
prueba(`tres mil planillas al azar (${leidas} filas): cada nota en su columna y en su estudiante, y nunca en otro`, !erradas.length && leidas > 40000, erradas.slice(0, 20));
console.log("Los que son un Excel de verdad van al otro lector");
prueba("un .xlsx o .ods", junta(new Uint8Array([0x50, 0x4b, 3, 4])).tipo === "array"); prueba("un .xls antiguo", junta(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])).tipo === "array");
prueba("una «Hoja de cálculo XML»", junta(utf('<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"></Workbook>')).tipo === "string");
resumen();
