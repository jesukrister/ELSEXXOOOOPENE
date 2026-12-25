/* Planillas que llegan como texto: los .csv y .txt (de Excel, de Google o de otra plataforma) y los «.xls» que por dentro son una
   página web. Excel en español guarda el .csv en Windows-1252 y separado por «;»; Google, en UTF-8, separado por «,» y con comillas
   («"Soto, Ana","6,5"»). Aquí se reconoce solo, para que las tildes, los nombres y las notas lleguen bien.
   Los Excel de verdad (.xlsx, .xls antiguo, .ods y la «Hoja de cálculo XML») los lee base/xlsx: `leer` dice cuál es cuál.
   Lo usan la intranet (notas) y la administración (listas y reglamento). */
(function () {
  "use strict";
  const LECTOR = typeof document === "undefined" ? "" : new URL("xlsx/lector.js", document.currentScript.src).href;
  const limpio = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();

  function texto(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (e) { return new TextDecoder("windows-1252").decode(b); }
  }

  // Las celdas de un texto. Entre comillas puede venir cualquier cosa (el separador, un salto de línea; "" es una comilla)
  function separar(txt, sep) {
    const t = String(txt).replace(/\r\n?/g, "\n"), filas = [];
    let f = [], v = "", dentro = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (dentro) { if (c !== '"') v += c; else if (t[i + 1] === '"') { v += c; i++; } else dentro = false; }
      else if (c === '"' && !v.trim()) { dentro = true; v = ""; }
      else if (c === sep) { f.push(limpio(v)); v = ""; }
      else if (c === "\n") { f.push(limpio(v)); filas.push(f); f = []; v = ""; }
      else v += c;
    }
    // Una comilla suelta que nunca se cierra no puede tragarse el resto del archivo: ahí las comillas no mandan
    if (dentro) return t.replace(/\n$/, "").split("\n").map((l) => (sep ? l.split(sep) : [l]).map((x) => limpio(x.trim().replace(/^"([^"]*)"?$|^([^"]*)"$/, "$1$2"))));
    if (v || f.length) { f.push(limpio(v)); filas.push(f); }
    return filas;
  }

  /* Con qué está separado: lo que deja más filas con la misma cantidad de celdas. Mirar si aparece un «;» o una «,» no basta:
     las asignaturas van con comas («Matemática, Historia»), los nombres también («Soto, Ana») y las notas llevan coma («6,5»). */
  function separador(txt) {
    const muestra = String(txt).replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim()).slice(0, 200).join("\n");
    let mejor = "", punt = 0;
    for (const sep of ["\t", ";", ","]) {
      // Si todas las comas van entre dos números, son decimales
      if (sep === "," && !/(^|[^\d]),|,([^\d]|$)/m.test(muestra)) continue;
      const cuantas = new Map();
      for (const f of separar(muestra, sep)) if (f.length > 1) cuantas.set(f.length, (cuantas.get(f.length) || 0) + 1);
      const n = Math.max(0, ...cuantas.values());
      if (n > punt) { mejor = sep; punt = n; }
    }
    return mejor;
  }

  // Una tabla de una página web, con sus celdas en su columna (también si hay celdas combinadas)
  function deTabla(tabla) {
    const trs = [...tabla.rows], filas = trs.map(() => []);
    trs.forEach((tr, i) => {
      let c = 0;
      for (const td of tr.cells) {
        while (filas[i][c] !== undefined) c++;
        const ancho = Math.min(td.colSpan || 1, 200), alto = Math.min(td.rowSpan || 1, trs.length - i);
        for (let a = 0; a < alto; a++) for (let b = 0; b < ancho; b++) filas[i + a][c + b] = a || b ? "" : limpio(td.textContent);
        c += ancho;
      }
    });
    return filas.map((f) => Array.from(f, (v) => v || ""));
  }

  /* Un archivo (ArrayBuffer) → { filas: [[celda, …], …] } si es texto, o { libro, tipo } si lo tiene que leer base/xlsx
     (hojas, aquí abajo). Las filas vacías se dejan, para poder decir «fila 12» igual que en Excel. */
  function leer(buf) {
    const b = new Uint8Array(buf);
    if ((b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf)) return { libro: b, tipo: "array" };
    let t = texto(b);
    if (/<(\w+:)?Workbook[\s>]/i.test(t.slice(0, 4000))) return { libro: t, tipo: "string" };
    if (/<table[\s>]/i.test(t)) return { filas: [...new DOMParser().parseFromString(t, "text/html").querySelectorAll("table")].filter((x) => !x.querySelector("table")).flatMap(deTabla) };
    const dice = /^\s*"?sep=(.)"?[ \t]*\r?\n/i.exec(t); // «sep=;»: la primera línea que ponen algunas plataformas para Excel
    if (dice) t = t.slice(dice[0].length);
    return { filas: separar(t, dice ? dice[1] : separador(t)) };
  }

  /* Las hojas de un Excel, de lo que da `leer`: [{ hoja, desde, filas }]. `desde`: en qué fila de Excel parte. Con `crudo`, los números
     llegan como números y sin las filas vacías. Se abre en un proceso aparte (base/xlsx/lector.js) y con tiempo límite: un archivo dañado,
     o hecho para dañar, no toca la página ni la deja pegada. */
  const ERRORES = { clave: "Ese Excel tiene contraseña. Quítasela (o guarda una copia sin contraseña) y elígelo de nuevo.", grande: "Ese Excel es demasiado grande. Deja solo la lista en un libro nuevo y elígelo de nuevo.",
    malo: "No pude leer ese Excel. Prueba guardándolo de nuevo desde Excel como «Libro de Excel (.xlsx)».", red: "No pude abrir el lector de Excel. Revisa tu conexión e inténtalo de nuevo." };
  function hojas({ libro, tipo }, crudo) {
    return new Promise((ok, fail) => {
      if (libro.length > 60e6) { fail(new Error(ERRORES.grande)); return; }
      const w = new Worker(LECTOR), fin = (r) => { clearTimeout(tope); w.terminate(); if (r.hojas) ok(r.hojas); else fail(new Error(ERRORES[r.error])); };
      // Primero se descarga el lector (con mala conexión puede tardar); el tiempo para leer el archivo corre desde que está listo
      let tope = setTimeout(() => fin({ error: "red" }), 60000);
      w.onmessage = ({ data }) => {
        if (!data.listo) { fin(data); return; }
        clearTimeout(tope); tope = setTimeout(() => fin({ error: "malo" }), 20000);
        w.postMessage({ libro, tipo, crudo: !!crudo });
      };
      w.onerror = (e) => { e.preventDefault(); fin({ error: "red" }); };
    });
  }

  /* Las columnas que van bajo un mismo título: «Nombre del estudiante» puede ser una celda combinada sobre los apellidos y los nombres.
     Son las de al lado que no tienen título propio y traen nombres variados: hay cursos, y más todavía colegios enteros, donde los
     apellidos se repiten, pero nunca tanto como un «Presente». Si la primera trae una sola palabra, es un apellido: lo que falta
     (hasta dos columnas) está al lado, aunque se repita. `titulos`: el de cada columna; `filas`: las de datos; `k`: la columna que tiene el título. */
  function columnasDe(titulos, filas, k) {
    const datos = filas.filter((f) => f[k]), cols = [k], soloApellido = datos.filter((f) => !/\s/.test(String(f[k]).trim())).length >= datos.length * 0.6;
    const conNombres = (c) => {
      const v = datos.map((f) => String(f[c] || "").toLowerCase()).filter((x) => /[a-záéíóúüñ]{2}/.test(x) && !/[\d@:]/.test(x)), n = v.length, distintos = new Set(v).size;
      if (!n || n < datos.length * 0.6) return false;
      return (soloApellido && c - k < 3 && distintos >= Math.min(n, c - k + 1)) || (n > 1 && distintos >= Math.max(n * 0.15, Math.min(n * 0.4, 31), Math.min(n * 0.7, 5)));
    };
    // Si pocos tienen segundo apellido, esa columna viene casi vacía entre el primero y los nombres
    for (let c = k + 1; cols.length < 4 && !titulos[c]; c++) {
      if (conNombres(c)) cols.push(c); else if (soloApellido && c === k + 1 && !titulos[c + 1] && conNombres(c + 1) && datos.every((f) => !/\d/.test(f[c] || ""))) cols.push(c, ++c); else break;
    }
    return cols;
  }

  /* ---------- Notas ---------- */
  const sinTildes = (v) => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const plano = (v) => sinTildes(v).replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  const llano = (v) => sinTildes(v).replace(/[^a-z0-9%#]+/g, " ").trim();
  // Lo que dice la celda del nombre en la fila de títulos (también con los apellidos aparte)
  const ES_NOMBRE = /^(n |no )?(nombres?|nombres? completos?|nombres? (y )?apellidos?|apellidos?( y)?( nombres?)?|nomina|(apellido|ap) (paterno|materno)|(primer|segundo) apellido|paterno|materno)( (de |del )?(la |el |los |las )?(alumn[oa]|estudiante)s?( as?)?)?$|^(alumn[oa]|estudiante)s?( as?)?$/;
  // Columnas que traen números y no notas: las que se saltan, y los puntajes, que se ofrecen sin marcar
  const NO_ES_COLUMNA = /^(#|(n|no|nro|num|numero)( (de )?(lista|orden|matricula|registro|estudiante|alumno).*)?|orden|lista|id|codigo|matricula|(rut|run)( .*)?|dv|digito( ver(ificador)?)?|curso( y letra)?|nivel|(desc )?grado|letra( curso)?|edad|semestre|periodo|ano)$/;
  const NO_ES_NOTA = /^(puntajes?|ptjes?|pjes?|pts|puntos)( (obtenidos?|total(es)?|ideal|real|max(imo)?|p?\d+))?$|^%|%$|^porcentaje$|^porcentaje (de )?(logro|asistencia|aprobacion)|^(nivel (de )?)?logro$|^(in)?asistencias?$|^atrasos$|^anotaciones$|^((n|no|nro|numero|total|respuestas|preguntas|cantidad) (de )?)*(correctas|incorrectas|buenas|malas|omitidas)$/;
  // Lo que va en el lugar del nombre y no es un estudiante: el resumen del curso, o las fechas y ponderaciones bajo los títulos
  const ES_RESUMEN = /^(promedios?|prom|total(es)?|suma|max(im[oa]s?)?|min(im[oa]s?)?|notas? (maxima|minima|mas alta|mas baja|promedio)|mediana|moda|desviacion|varianza|aprobad[oa]s|reprobad[oa]s|ausentes|presentes|porcentajes?|ponderacion(es)?|coeficientes?|pesos?|fechas?|puntajes?|exigencia|(n |numero de )?(preguntas|items?)|firma|profesora?|docente|curso|asignatura|semestre|periodo|colegio|escuela|liceo|observacion(es)?|cantidad|n de|numero de)( |$)/;
  const esResumen = (v) => ES_RESUMEN.test(plano(v));
  const conLetras = (v) => /[a-záéíóúüñ]{2}/i.test(v) && !/[\d@:]/.test(v), esTitulo = (v) => ES_NOMBRE.test(plano(v)) && !/\d/.test(v);
  // Lo que se anota en vez de la nota cuando falta: ni es una nota ni es un título
  const PENDIENTE = /^([-–—.*xpje]+|pte\.?|pend\.?|pendientes?|nsp|np|ns|s\/?n|n\/?a|ne|aus\.?|ausente|ex\.?|exent[oa]|eximid[oa]|just\.?|justificad[oa]|lic\.?|licencia|ret\.?|retirad[oa])$/i;
  // «6,50» es 6,5, como en un Excel
  const aDecima = (v) => (/^[1-7][.,]\d{2,}$/.test(v) ? String(Math.round(+v.replace(",", ".") * 10 + 1e-9) / 10) : v);

  /* Las notas de una planilla: { cols: [{ c, n, etq, no }], datos, colNombre, otra }. `leerNota` da el número, "" si está vacía o null si
     no es una nota. Los títulos se buscan por la celda del nombre («Estudiante», «Apellidos»…); sin títulos, el nombre es la columna con más
     nombres distintos. En `datos`, cada fila lleva en `colNombre` el nombre completo, aunque venga en varias columnas. `no`: es un puntaje
     o algo así. `otra`: más abajo hay otra tabla con otros títulos, que no se leyó. */
  function notasDe(planilla, leerNota) {
    const ancho = Math.max(0, ...planilla.map((f) => f.length)), columnas = Array.from({ length: ancho }, (_, c) => c), esNota = (v) => typeof leerNota(v) === "number";
    const filas = planilla.map((f) => columnas.map((c) => aDecima(limpio(f[c])))), nada = { cols: [], datos: [], colNombre: ancho };
    const nombre = (f, junto) => junto.map((c) => f[c]).filter(Boolean).join(" ");
    const conNombre = (f, junto) => { const n = nombre(f, junto); return conLetras(n) && !esResumen(n) && !f.some(esTitulo); }, esDeAlguien = (f, junto) => conNombre(f, junto) && f.some((v, c) => !junto.includes(c) && esNota(v));
    // Las columnas del nombre según la fila de títulos `i`, que puede seguir en la de abajo («Nombre del estudiante»: «Paterno», «Materno» y «Nombres»)
    const segun = (i) => {
      const abajo = filas[i + 1] || [], dos = abajo.some(esTitulo), cab = columnas.map((c) => filas[i][c] || (dos ? abajo[c] : "")), desde = i + (dos ? 2 : 1), datos = filas.slice(desde);
      return { desde, junto: [...new Set(columnas.filter((c) => esTitulo(filas[i][c]) || (dos && esTitulo(abajo[c]))).flatMap((c) => columnasDe(cab, datos, c)))].sort((a, b) => a - b) };
    };
    let t0 = -1, desde = 0, junto = [];
    for (let i = 0; i < Math.min(filas.length, 60) && t0 < 0; i++) {
      if (!filas[i].some(esTitulo) || filas[i].filter(Boolean).length < 2) continue;
      const s = segun(i);
      if (filas.slice(s.desde, s.desde + 8).some((f) => esDeAlguien(f, s.junto))) { t0 = i; ({ desde, junto } = s); }
    }
    if (t0 < 0) {
      const lleva = columnas.map((c) => filas.map((f) => f[c]).filter(conLetras)), distintos = lleva.map((l) => new Set(l.map(plano)).size), k = distintos.indexOf(Math.max(0, ...distintos));
      if (k < 0) return nada;
      // Los apellidos y los nombres, aparte y sin títulos: las columnas de al lado que también traen nombres distintos
      const va = (c) => junto.length < 4 && c >= 0 && c < ancho && lleva[c].length * 2 >= lleva[k].length && distintos[c] >= Math.max(2, Math.min(lleva[c].length * 0.4, 12)) && !filas.some((f) => esNota(f[c]));
      junto = [k]; while (va(junto[0] - 1)) junto.unshift(junto[0] - 1); while (va(junto[junto.length - 1] + 1)) junto.push(junto[junto.length - 1] + 1);
    }
    let i0 = filas.findIndex((f, i) => i >= desde && (t0 < 0 ? esDeAlguien : conNombre)(f, junto));
    if (i0 < 0) return nada;
    if (t0 < 0) {
      // Los primeros de la lista pueden no tener nota («NSP», «P» o nada): sus filas no son los títulos
      const conNotas = columnas.filter((c) => !junto.includes(c) && filas.slice(i0).some((f) => esNota(f[c])));
      while (i0 > 0 && conNombre(filas[i0 - 1], junto) && conNotas.every((c) => !filas[i0 - 1][c] || PENDIENTE.test(filas[i0 - 1][c]))) i0--;
      for (t0 = i0; t0 > 0 && i0 - t0 < 4 && filas[t0 - 1].filter(Boolean).length > 1;) t0--;
    }
    // El título de una columna: el más cercano a los datos. Entre los títulos y las notas puede haber filas con las fechas o las ponderaciones
    const cabezas = filas.slice(t0, i0).filter((f) => f.some(esTitulo) || !esResumen(nombre(f, junto))).reverse();
    const titulo = (c) => { const l = cabezas.map((f) => f[c]).filter(Boolean); return l.find((v) => !/^[\d.,]+ ?%$|^\d{1,4}[-/.]\d{1,2}([-/.]\d{2,4})?$/.test(v)) || l[0] || ""; };
    // Los títulos se pueden repetir en cada página; con otros títulos, es otra tabla
    const otros = filas.findIndex((f, i) => i > i0 && f.some(esTitulo) && f.filter(Boolean).length > 1 && f.some((v, c) => v && !filas.slice(t0, i0).some((g) => g[c] === v)));
    const datos = filas.slice(i0, otros < 0 ? undefined : otros).filter((f) => !f.some(esTitulo)).map((f) => [...f, nombre(f, junto)]);
    // Bajo el último estudiante quedan los promedios del curso, a veces sin decir qué son
    while (datos.length && (!datos[datos.length - 1][ancho] || esResumen(datos[datos.length - 1][ancho]))) datos.pop();
    const cols = [], vistos = new Map();
    for (const c of columnas) {
      const t = titulo(c), v = datos.filter((f) => !esResumen(f[ancho])).map((f) => f[c]).filter(Boolean), n = v.filter(esNota).length;
      if (junto.includes(c) || !n || NO_ES_COLUMNA.test(llano(t))) continue;
      // El número de lista (1, 2, 3…; sin título, aunque se salte alguno), o números que en su mayoría no pueden ser notas
      const e = v.every((x) => /^\d+$/.test(x)) ? v.map(Number) : [], salto = t ? 1 : 1.6;
      if (e.length > (e[0] === 1 && !t ? 2 : 4) && e[0] < 4 && e.every((x, i) => !i || x > e[i - 1]) && e[e.length - 1] - e[0] <= (e.length - 1) * salto) continue;
      if (v.filter((x) => /^\d+([.,]\d+)?$/.test(x) && !esNota(x) && +x.replace(",", ".")).length * 2 > n) continue;
      const etq = !t ? `Columna ${c + 1}` : esNota(t) || !/[a-záéíóúñ]/i.test(t) ? `Evaluación ${t}` : t.slice(0, 100);
      // Dos columnas con el mismo título serían la misma evaluación, y las notas de una quedarían sobre las de la otra
      const ya = (vistos.get(llano(etq)) || 0) + 1; vistos.set(llano(etq), ya);
      cols.push({ c, n, etq: ya > 1 ? `${etq.slice(0, 94)} (${ya})` : etq, no: NO_ES_NOTA.test(llano(t)) });
    }
    return { cols, datos, colNombre: ancho, otra: otros >= 0 };
  }

  /* ---------- Quién es quién ---------- */
  const NEXOS = new Set(["de", "del", "la", "las", "los", "y", "e", "van", "von", "da", "di"]);
  const palabrasDe = (v) => plano(v).split(" ").filter((w) => w.length > 1 && !NEXOS.has(w));
  const dentro = (a, b) => { const l = [...b]; return a.every((w) => { const i = l.indexOf(w); if (i >= 0) l.splice(i, 1); return i >= 0; }); };
  /* Quién es cada nombre del archivo en la lista del curso (`lista`: [{ id, nombre }]): Map de nombre a id, "" si no es seguro.
     Una nota en otra persona es el peor error, así que ante la duda no se decide y lo elige el profesor. Es seguro si dice lo mismo
     (en cualquier orden), o si uno de los dos nombres está entero dentro del otro («Ana Soto» y «Soto Vega, Ana María») y no hay otro
     que calce. Con los mismos apellidos y otro nombre puede ser un hermano o hermana, así que no basta. `fijos`: los que ya eligió el profesor. */
  function emparejar(nombres, lista, fijos) {
    const orden = (p) => [...p].sort().join(" "), gente = lista.map((e) => { const p = palabrasDe(e.nombre); return { id: e.id, p, o: orden(p) }; }), r = new Map(), veces = new Map(), dudas = [];
    const filas = [...new Set(nombres)].map((n) => { const p = palabrasDe(n), o = orden(p), g = !p.length ? [] : gente.filter((e) => dentro(p, e.p) || (e.p.length > 2 && dentro(e.p, p))); return { n, g, iguales: g.filter((e) => e.o === o), fijo: fijos && fijos(n) }; });
    // En un archivo con los nombres abreviados, «Ana Soto» puede ser «Soto, Ana» o también «Soto Vega, Ana»
    const completos = filas.filter((x) => x.iguales.length).length * 2 >= filas.length;
    for (const { n, g, iguales, fijo } of filas) {
      const seguro = fijo || (iguales.length === 1 && (completos || g.length === 1) ? iguales[0].id : "");
      r.set(n, seguro); if (seguro) veces.set(seguro, 2); else if (g.length === 1) dudas.push([n, g[0].id]);
    }
    // Dos nombres distintos del archivo que calzan con la misma persona: uno de los dos no es
    for (const [, id] of dudas) veces.set(id, (veces.get(id) || 0) + 1);
    for (const [n, id] of dudas) if (veces.get(id) === 1) r.set(n, id);
    return r;
  }
  // Dos palabras se parecen si son iguales, una empieza con la otra (4 letras o más) o difieren en una letra o en dos cambiadas de lugar
  function parecidas(a, b) {
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 4) return false;
    if (a.startsWith(b) || b.startsWith(a)) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (a[i] === b[i]) i++;
    const x = a.slice(i), y = b.slice(i);
    return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
  }
  /* Para un nombre que no se reconoció: { id, seguro } de quien más se le parece (sin contar los de `usados`), o null si no hay uno
     solo. `seguro` es falso si los dos traen una palabra que el otro no tiene («Soto Vega, Pedro» y «Soto Vega, Ana»). */
  function parecido(nombre, lista, usados) {
    const p = palabrasDe(nombre); let mejor = null, punt = 0, empate = false;
    for (const e of lista) {
      if (usados.has(e.id)) continue;
      const q = palabrasDe(e.nombre), sobran = p.filter((w) => !q.some((z) => parecidas(w, z))).length, n = p.length - sobran;
      if (n > punt) { mejor = { id: e.id, seguro: !sobran || q.every((z) => p.some((w) => parecidas(w, z))) }; punt = n; empate = false; } else if (n === punt && n) empate = true;
    }
    return mejor && !empate && punt >= Math.min(2, p.length) ? mejor : null;
  }

  window.ARCHIVOS = { leer, hojas, separar, columnasDe, notasDe, esResumen, emparejar, parecido, plano };
})();
