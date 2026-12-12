// Lo que comparten los scripts: leer las fichas de los colegios (colegios/*.json), escribir la configuración de
// Cloudflare de cada uno (.generado/<colegio>/wrangler.toml) y llamar a wrangler.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CARPETA_COLEGIOS = path.join(RAIZ, "colegios");
export const CARPETA_GENERADO = path.join(RAIZ, ".generado");
export const FECHA_COMPATIBILIDAD = "2026-11-01";

export const slugValido = (s) => /^[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$/.test(String(s || ""));
export const correoValido = (c) => /^[^\s@]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(c || ""));
export const dominioValido = (d) => !d || /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(d);
export const colorValido = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ""));
// «Colegio San José de Las Condes» → «colegio-san-jose-de-las-condes» (para el nombre de la base y del servidor)
export function slugDe(nombre) {
  let s = String(nombre || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ñ/g, "n").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (s.length > 42) s = s.slice(0, 42).replace(/-[^-]*$/, "") || s.slice(0, 42);
  s = s.replace(/-+$/, "");
  return slugValido(s) ? s : slugValido(s + "-intranet") ? s + "-intranet" : "";
}
// La app para familias viene en el plan completo; «app: false» = solo la intranet
export const conApp = (c) => c.app !== false;
export const versionCodigo = () => (/const VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(RAIZ, "servidor", "worker.js"), "utf8")) || [])[1];

// Fichas de los colegios (las que empiezan con «_» son ejemplos y no se instalan)
export function leerColegios() {
  if (!fs.existsSync(CARPETA_COLEGIOS)) return [];
  return fs.readdirSync(CARPETA_COLEGIOS).filter((f) => f.endsWith(".json") && !f.startsWith("_")).sort().map((f) => {
    const c = JSON.parse(fs.readFileSync(path.join(CARPETA_COLEGIOS, f), "utf8"));
    if (!slugValido(c.slug) || c.slug + ".json" !== f) throw new Error(`colegios/${f}: el «slug» debe ser igual al nombre del archivo (minúsculas, números y guiones).`);
    return c;
  });
}
export const fichaDe = (slug) => path.join(CARPETA_COLEGIOS, slug + ".json");
export function guardarFicha(c) {
  fs.mkdirSync(CARPETA_COLEGIOS, { recursive: true });
  fs.writeFileSync(fichaDe(c.slug), JSON.stringify(c, null, 2) + "\n");
}

const tomlTexto = (v) => JSON.stringify(String(v)); // las comillas de JSON sirven en TOML para textos simples

// Configuración de Cloudflare de un colegio. Se genera siempre desde la ficha: no se edita a mano.
export function escribirConfig(c) {
  if (!c.database_id) throw new Error(`${c.slug}: falta database_id en colegios/${c.slug}.json (se llena al instalar).`);
  if (!dominioValido(c.dominio)) throw new Error(`${c.slug}: el dominio «${c.dominio}» no es válido.`);
  const dir = path.join(CARPETA_GENERADO, c.slug);
  fs.mkdirSync(dir, { recursive: true });
  const l = [
    `# Generado por scripts/comun.mjs desde colegios/${c.slug}.json. No lo edites: cambia la ficha y vuelve a actualizar.`,
    `name = ${tomlTexto("intranet-" + c.slug)}`,
    `main = "../../servidor/worker.js"`,
    `compatibility_date = ${tomlTexto(FECHA_COMPATIBILIDAD)}`,
    `workers_dev = ${c.dominio ? "false" : "true"}`,
    `preview_urls = false`,
    ...(c.dominio ? [`routes = [ { pattern = ${tomlTexto(c.dominio)}, custom_domain = true } ]`] : []),
    ``,
    `[assets]`,
    `directory = "../../publico"`,
    `binding = "ASSETS"`,
    ``,
    `[[d1_databases]]`,
    `binding = "DB"`,
    `database_name = ${tomlTexto("intranet-" + c.slug)}`,
    `database_id = ${tomlTexto(c.database_id)}`,
    ``,
    `[triggers]`,
    // Cada minuto: avisos de notas a las familias, recordatorios, cola de notificaciones y respaldo de la noche
    `crons = ["* * * * *"]`,
    ``,
    `[vars]`,
    `COLEGIO_NOMBRE = ${tomlTexto(c.nombre || "")}`,
    `COLEGIO_COLOR = ${tomlTexto(colorValido(c.color) ? c.color.toLowerCase() : "")}`,
    `PLAN = ${tomlTexto(conApp(c) ? "completo" : "intranet")}`,
    `MODULOS_APAGADOS = ${tomlTexto(Array.isArray(c.modulos_apagados) ? c.modulos_apagados.join(",") : "")}`,
    `SUSPENDIDO = ${tomlTexto(c.estado === "suspendido" ? "1" : "0")}`,
    ``,
    `[observability]`,
    `enabled = true`,
    ``,
  ];
  const archivo = path.join(dir, "wrangler.toml");
  fs.writeFileSync(archivo, l.join("\n"));
  return archivo;
}

// Llama a wrangler (el de este proyecto: npm install). Devuelve { ok, salida }.
export function wrangler(args, { mostrar = true, entrada } = {}) {
  const r = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["--no-install", "wrangler", ...args], { cwd: RAIZ, encoding: "utf8", input: entrada, shell: process.platform === "win32", env: process.env });
  const salida = (r.stdout || "") + (r.stderr || "");
  if (mostrar) process.stdout.write(salida);
  return { ok: r.status === 0, salida };
}

// Argumentos: --nombre "Colegio X" --admin correo@... → { nombre, admin }
export function argumentos(lista = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=");
      if (v !== undefined) out[k] = v;
      else if (lista[i + 1] && !lista[i + 1].startsWith("--")) out[k] = lista[++i];
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

// Secretos del correo compartido: variables de entorno o secretos.local.json (nunca se sube a GitHub)
export function secretosLocales() {
  const f = path.join(RAIZ, "secretos.local.json");
  const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
  return { CORREO_URL: process.env.CORREO_URL || s.CORREO_URL || "", CORREO_CLAVE: process.env.CORREO_CLAVE || s.CORREO_CLAVE || "" };
}

export async function revisarEstado(url) {
  try {
    const r = await fetch(url.replace(/\/$/, "") + "/estado", { headers: { "Cache-Control": "no-cache" } });
    return r.ok ? await r.json() : { ok: false, error: "HTTP " + r.status };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}
export const urlDe = (c) => (c.dominio ? "https://" + c.dominio : c.url || "");
