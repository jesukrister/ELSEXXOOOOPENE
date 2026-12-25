/* Abre un Excel en un proceso aparte (un Web Worker): desde aquí no se ve la página, ni la sesión, ni la red. Un archivo hecho para
   dañar puede aprovechar una falla de xlsx.core.min.js o dejarlo pegado; lo único que alcanza es este proceso, que vive para un solo
   archivo y que base/archivos.js corta si se demora. De aquí solo salen textos y números. */
"use strict";
importScripts("xlsx.core.min.js");

// Hasta dónde se lee: muy por encima de la lista de cualquier colegio
const FILAS = 20000, COLUMNAS = 300, LARGO = 1000, LETRAS = 30e6, INFLADO = 300e6;

// Un .xlsx es un ZIP, y unos pocos KB pueden inflarse a varios GB: cuánto dice que ocupa ya descomprimido
function inflado(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let n = 0;
  for (let i = 0; i + 46 <= b.length; i++) if (b[i] === 0x50 && v.getUint32(i, true) === 0x02014b50) n += v.getUint32(i + 24, true);
  return n;
}

let letras = 0;
const celda = (v) => {
  if (typeof v === "number") return v;
  const t = typeof v === "string" ? v.slice(0, LARGO) : "";
  if ((letras += t.length) > LETRAS) throw new Error("grande");
  return t;
};

// Las filas de una hoja. Hasta dónde llega se mide en sus celdas: el archivo puede decir que tiene un millón de filas y no traerlas
function filasDe(h, crudo) {
  const U = XLSX.utils, r = { s: { r: FILAS, c: COLUMNAS }, e: { r: -1, c: -1 } };
  for (const k of Object.keys(h)) {
    const { r: f, c } = k[0] === "!" ? { r: -1, c: -1 } : U.decode_cell(k);
    if (!(f >= 0 && c >= 0 && f < FILAS && c < COLUMNAS)) continue;
    if (f < r.s.r) r.s.r = f; if (f > r.e.r) r.e.r = f; if (c < r.s.c) r.s.c = c; if (c > r.e.c) r.e.c = c;
  }
  if (r.e.r < 0) return { desde: 1, filas: [] };
  h["!ref"] = U.encode_range(r);
  return { desde: r.s.r + 1, filas: U.sheet_to_json(h, { header: 1, raw: crudo, defval: "", blankrows: !crudo }).map((f) => Array.from(f, celda)) };
}

onmessage = ({ data: { libro, tipo, crudo } }) => {
  try {
    if (typeof libro !== "string" && inflado(libro) > INFLADO) throw new Error("grande");
    const wb = XLSX.read(libro, { type: tipo, cellFormula: false, cellHTML: false });
    postMessage({ hojas: wb.SheetNames.map((hoja) => ({ hoja: String(hoja), ...filasDe(wb.Sheets[hoja] || {}, crudo) })) });
  } catch (e) {
    const m = String(e && e.message);
    postMessage({ error: /password/i.test(m) ? "clave" : m === "grande" ? "grande" : "malo" });
  }
};
postMessage({ listo: true });
