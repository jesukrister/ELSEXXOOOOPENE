// La base D1 de mentira (sobre node:sqlite) de las pruebas y de scripts/local.mjs. Tiene los límites de la verdadera
// (https://developers.cloudflare.com/d1/platform/limits/): con un colegio grande, lo que fallaría en Cloudflare falla aquí.
import { AsyncLocalStorage } from "node:async_hooks";

export const LIMITES = { datos: 100, dato: 2e6, sql: 100e3, consultas: 1000 };
// Cada llamada al servidor lleva su cuenta: await contando(() => w.fetch(...)) → [respuesta, consultas]
const cuenta = new AsyncLocalStorage();
export async function contando(f) { const c = { n: 0 }; return [await cuenta.run(c, f), c.n]; }

const largo = (v) => (typeof v === "string" ? Buffer.byteLength(v) : v && v.byteLength ? v.byteLength : 8);
const error = (m) => { throw new Error("D1_ERROR: " + m); };
// Cuántos datos espera la consulta («?» toma el número siguiente al mayor; «?3» es el tercero)
const esperados = new Map();
function datosDe(sql) {
  if (!esperados.has(sql)) {
    let n = 0;
    for (const [, k] of sql.replace(/'(?:[^']|'')*'/g, "''").matchAll(/\?(\d*)/g)) n = k ? Math.max(n, +k) : n + 1;
    esperados.set(sql, n);
  }
  return esperados.get(sql);
}

export function crearD1(sq) {
  const revisar = (sql, args) => {
    const c = cuenta.getStore();
    if (c && ++c.n > LIMITES.consultas) error(`más de ${LIMITES.consultas} consultas en una llamada`);
    if (Buffer.byteLength(sql) > LIMITES.sql) error("la consulta pasa de 100 KB");
    if (args.length > LIMITES.datos) error(`too many SQL variables (${args.length})`);
    if (args.length !== datosDe(sql)) error(`Wrong number of parameter bindings for SQL query (${args.length} de ${datosDe(sql)}): ${sql.slice(0, 200)}`);
    if (args.some((x) => x === undefined)) error("Type 'undefined' not supported for value 'undefined': " + sql.slice(0, 200));
    if (args.some((x) => largo(x) > LIMITES.dato)) error("string or blob too big: SQLITE_TOOBIG");
  };
  const filas = (sql, args) => {
    revisar(sql, args);
    const l = sq.prepare(sql).all(...args);
    if (l.some((f) => Object.values(f).reduce((s, x) => s + largo(x), 0) > LIMITES.dato)) error("string or blob too big: SQLITE_TOOBIG");
    return l;
  };
  const correr = (sql, args) => {
    if (/RETURNING/i.test(sql)) { const l = filas(sql, args); return { results: l, meta: { changes: l.length } }; }
    revisar(sql, args);
    return { results: [], meta: { changes: Number(sq.prepare(sql).run(...args).changes) } };
  };
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    ya: () => correr(sql, args),
    run: async () => correr(sql, args),
    first: async () => filas(sql, args)[0] || null,
    all: async () => ({ results: filas(sql, args) }),
  });
  return {
    prepare: (s) => stmt(s),
    // Una transacción: se guarda todo o nada
    batch: async (l) => {
      if (!l.length) error("No SQL statements detected.");
      sq.exec("BEGIN");
      try { const r = l.map((x) => x.ya()); sq.exec("COMMIT"); return r; } catch (e) { sq.exec("ROLLBACK"); throw e; }
    },
  };
}
