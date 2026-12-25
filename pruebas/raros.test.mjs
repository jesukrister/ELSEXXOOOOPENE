// Ataque con valores raros. Corre otra suite y, justo antes de cada llamada que funciona, la repite miles de veces cambiando un
// dato a la vez por algo que no corresponde (objetos, listas vacías, trozos de SQL, «constructor», números enormes, fechas que no
// existen…) y deshace cada una. Ninguna puede botar el servidor, contar cómo está hecho por dentro, tardar una eternidad ni mostrar
// el RUT de un estudiante fuera de la administración. Como usa las llamadas de las otras suites, lo que se agregue después queda
// atacado solo.   node --no-warnings pruebas/raros.test.mjs api|app|materiales|noticias     (Node 22.15 o más nuevo)
import * as modulo from "node:module";

const suite = process.argv[2] || "api";
if (!/^[a-z-]+$/.test(suite)) throw new Error("¿Qué suite?");
// El servidor recuerda por unos segundos los datos del colegio: aquí se le agrega (solo en la prueba) cómo olvidarlos
if (!modulo.registerHooks) { console.log("(se salta: necesita Node 22.15 o más nuevo)"); process.exit(0); }
modulo.registerHooks({ load(url, ctx, sigue) {
  const r = sigue(url, ctx);
  return /\/servidor\/worker\.js$/.test(url) ? { ...r, source: String(r.source) + "\nglobalThis.olvidar = () => { COLEGIO = null; ajustesLeidos = 0; PERMISO = null; HAY_ENVIOS = false; };" } : r;
} });
const { w, env, sq, ORIGEN, estado, correos, empujes } = await import("./arnes.mjs");
const { contando } = await import("./d1-falso.mjs");

let hondo = "x"; for (let i = 0; i < 60; i++) hondo = [hondo];
const RAROS = [null, true, 0, -1, 1e308, 1.5, "", "constructor", "__proto__", "toString", [], {}, [[]], [{}], [null], { toString: 1 }, { length: 5 }, [["constructor", 1]], { constructor: 1, hasOwnProperty: 2 }, hondo,
  "' OR 1=1 --", "\u0000", "\ud800", "%", "../../x", "=1+1", "9".repeat(400), "🙂".repeat(3000), "2026-02-31", "2026-13-01"];
const CUERPOS = ["", "null", "[]", "5", "{", "\u0000", '{"sesion":{}}', '{"__proto__":{"admin":1}}'];
const LENTAS = /^\/curso\/(entrar|clave|pin\/(crear|entrar))$|confirmar$/; // (cada contraseña cuesta 600.000 vueltas)
const caminos = (x, antes = [], out = []) => {
  if (x && typeof x === "object" && antes.length < 4) for (const k of Object.keys(x).slice(0, 14)) if (antes.length || k !== "sesion") { out.push([...antes, k]); caminos(x[k], [...antes, k], out); }
  return out;
};
const poner = (o, c, v) => { const r = structuredClone(o); let p = r; for (const k of c.slice(0, -1)) p = p[k]; p[c.at(-1)] = v; return r; };
// Dos llamadas con los mismos campos son la misma forma: se ataca una vez
const forma = (x, n = 0) => (!x || typeof x !== "object" ? "" : Array.isArray(x) ? `[${x.length ? forma(x[0], n + 1) : ""}]` : n > 2 ? "{}" : `{${Object.keys(x).sort().slice(0, 14).map((k) => (/^[a-záéíóúñ]\w*$/i.test(k) ? k + forma(x[k], n + 1) : "*")).join()}}`);

const real = async (...a) => (await contando(() => w0(...a)))[0], w0 = w.fetch.bind(w), exec = sq.exec.bind(sq);
const caidas = [], cuentan = [], eternas = [], conRut = [], vistas = new Set(), porRuta = new Map();
const pantalla = console.log, errores = []; let total = 0, buenas = 0, deshaciendo = false, lista = false;
sq.exec = (s) => exec(!deshaciendo ? s : s === "BEGIN" ? "SAVEPOINT lote" : s === "COMMIT" ? "RELEASE lote" : s === "ROLLBACK" ? "ROLLBACK TO lote; RELEASE lote" : s);
console.log = (...a) => { if (a[0] === "error") errores.push(a.slice(1).join(" ")); };

let cuantos = 0, algunRut = null;
const muestraRut = (t) => {
  const { n } = sq.prepare("SELECT COUNT(*) AS n FROM estudiantes").get();
  if (n !== cuantos) { cuantos = n; algunRut = n ? new RegExp(sq.prepare("SELECT rut FROM estudiantes LIMIT 400").all().map((x) => x.rut.replace(/^(\d+)(\d{3})(\d{3})-/, "$1\\.?$2\\.?$3-?")).join("|")) : null; }
  return !!algunRut && algunRut.test(t);
};
async function atacar(ruta, cabeceras, cuerpo, que) {
  total++; errores.length = 0; deshaciendo = true; exec("SAVEPOINT ataque");
  const antes = [correos.length, empujes.length, estado.codigo], t = performance.now();
  let s, texto = "";
  try {
    const r = await real(new Request(ORIGEN + ruta, { method: "POST", headers: { ...cabeceras, "cf-connecting-ip": `10.${total % 250}.${(total >> 8) % 250}.7` }, body: cuerpo }), env, { waitUntil: (p) => p && p.catch(() => 0) });
    s = r.status; texto = await r.text();
  } catch (e) { s = 599; errores.push(e.stack); }
  for (let i = 0; i < 3; i++) await 0;
  exec("ROLLBACK TO ataque; RELEASE ataque"); deshaciendo = false; globalThis.olvidar();
  [correos.length, empujes.length, estado.codigo] = antes;
  const caso = `${ruta} ${que}`;
  if (s === 200) buenas++;
  if (s >= 500 && s !== 502 && s !== 503) caidas.push(caso + " → " + (errores[0] || "").split("\n").slice(0, 2).join(" "));
  if (/D1_ERROR|SQLITE|TypeError|ReferenceError|RangeError|\.js:\d+/.test(texto)) cuentan.push(caso);
  if (performance.now() - t > 4000) eternas.push(caso);
  if (!ruta.startsWith("/colegio/") && muestraRut(texto)) conRut.push(caso);
  return s;
}
async function conAtaque(req, e, ctx) {
  if (e === env && !lista) { lista = true; await real(new Request(ORIGEN + "/config"), env); } // (crea las tablas)
  if (e !== env || req.method !== "POST" || /\/subir$/.test(req.url)) return real(req, e, ctx);
  const cuerpo = await req.clone().text(), ruta = new URL(req.url).pathname, cabeceras = Object.fromEntries(req.headers);
  let d; try { d = JSON.parse(cuerpo); } catch (x) { d = null; }
  const n = porRuta.get(ruta) || 0, llave = ruta + forma(d);
  if (d && !Array.isArray(d) && typeof d === "object" && n < 4 && !vistas.has(llave) && (await atacar(ruta, cabeceras, cuerpo, "tal cual")) === 200) {
    vistas.add(llave); porRuta.set(ruta, n + 1);
    const raros = (n ? RAROS.filter((_, i) => (i + n) % 3 === 0) : RAROS).slice(0, LENTAS.test(ruta) ? 8 : 99);
    for (const c of caminos(d).slice(0, 60)) for (const v of raros) await atacar(ruta, cabeceras, JSON.stringify(poner(d, c, v)), `${c.join(".")} = ${JSON.stringify(v).slice(0, 40)}`);
    for (const k of Object.keys(d)) { const { [k]: _, ...resto } = d; await atacar(ruta, cabeceras, JSON.stringify(resto), "sin " + k); }
    if (!n) for (const c of CUERPOS) await atacar(ruta, cabeceras, c, "con el cuerpo " + JSON.stringify(c));
  }
  return real(req, e, ctx);
}
let fila = Promise.resolve(); // (de a una: cada ataque se deshace entero antes del siguiente)
w.fetch = (...a) => { const p = fila.then(() => conAtaque(...a)); fila = p.catch(() => 0); return p; };
await import(`./${suite}.test.mjs`);
console.log = pantalla;

// (la otra suite ya cuenta lo suyo cuando corre sola: aquí se cuentan solo los ataques)
let bien = 0, mal = 0;
const revisar = (nombre, malos) => { if (malos.length) mal++; else bien++; console.log(`  ${malos.length ? "✗" : "✓"} ${nombre}${malos.length ? ` (${malos.length})\n      ` + malos.slice(0, 5).join("\n      ") : ""}`); };
console.log(`Valores raros sobre «${suite}»: ${total} llamadas a ${porRuta.size} rutas (el ${Math.round((buenas / total) * 100)} % pasó la entrada)`);
revisar("se atacaron muchas rutas, y por dentro", porRuta.size >= 20 && buenas > total / 2 ? [] : [`${porRuta.size} rutas, ${buenas} de ${total}`]);
revisar("ninguna bota el servidor", caidas);
revisar("ninguna respuesta cuenta cómo está hecho por dentro", cuentan);
revisar("ninguna lo deja pegado", eternas);
revisar("ninguna muestra el RUT de un estudiante fuera de la administración", conRut);
console.log(`\n${bien} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);
