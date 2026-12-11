// Instala la intranet para un colegio nuevo: crea su base de datos, publica el servidor y deja lista la primera
// cuenta de administración. Necesita haber entrado a Cloudflare (npx wrangler login) o CLOUDFLARE_API_TOKEN.
//
//   node scripts/nuevo-colegio.mjs --slug colegio-ejemplo --nombre "Colegio Ejemplo" --admin direccion@colegioejemplo.cl
//   Opcional: --dominio intranet.colegioejemplo.cl  (el dominio tiene que estar en tu cuenta de Cloudflare)
//             --correo-url URL --correo-clave CLAVE (si el colegio usa su propio script de correo; si no, el compartido)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { argumentos, slugValido, correoValido, dominioValido, fichaDe, guardarFicha, escribirConfig, wrangler, secretosLocales, revisarEstado, urlDe, versionCodigo } from "./comun.mjs";

const a = argumentos();
const slug = String(a.slug || process.env.SLUG || "").trim().toLowerCase();
const nombre = String(a.nombre || process.env.NOMBRE || "").trim();
const admin = String(a.admin || process.env.ADMIN || "").trim().toLowerCase();
const dominio = String(a.dominio || process.env.DOMINIO || "").trim().toLowerCase();
const fallar = (m) => { console.error("\n✗ " + m + "\n"); process.exit(1); };

if (!slugValido(slug)) fallar("Falta --slug: un nombre corto con minúsculas, números y guiones (ej.: colegio-los-andes).");
if (!nombre) fallar("Falta --nombre con el nombre del colegio entre comillas.");
if (!correoValido(admin)) fallar("Falta --admin con el correo de quien administrará la intranet en el colegio.");
if (!dominioValido(dominio)) fallar("El --dominio no es válido (ej.: intranet.colegioejemplo.cl).");
const sec = secretosLocales();
const correoUrl = a["correo-url"] || sec.CORREO_URL, correoClave = a["correo-clave"] || sec.CORREO_CLAVE;
if (!correoUrl || !correoClave) fallar("Falta el script de correo: pon CORREO_URL y CORREO_CLAVE en secretos.local.json (o --correo-url y --correo-clave). Ver correo/correo.gs.");

let ficha = fs.existsSync(fichaDe(slug)) ? JSON.parse(fs.readFileSync(fichaDe(slug), "utf8")) : null;
if (ficha && ficha.database_id && !a.continuar) fallar(`${slug} ya está instalado. Para actualizarlo: node scripts/actualizar-todos.mjs --solo ${slug}`);

console.log(`\n1/4 Base de datos de ${nombre}`);
const base = "intranet-" + slug;
const buscarBase = () => {
  const r = wrangler(["d1", "list", "--json"], { mostrar: false });
  try { return (JSON.parse(r.salida.slice(r.salida.indexOf("["))).find((d) => d.name === base) || {}).uuid || ""; } catch (e) { return ""; }
};
let id = buscarBase();
if (!id) {
  const r = wrangler(["d1", "create", base]);
  if (!r.ok) fallar("No se pudo crear la base de datos. ¿Entraste a Cloudflare (npx wrangler login)?");
  id = buscarBase() || ((/database_id\W+([0-9a-f-]{36})/i.exec(r.salida) || [])[1]) || "";
}
if (!id) fallar("Se creó la base pero no encontré su identificador. Revisa en Cloudflare › D1.");
console.log("   Base: " + base + " (" + id + ")");

ficha = { slug, nombre, dominio, database_id: id, estado: "activo", alta: new Date().toISOString().slice(0, 10), ...(ficha && ficha.plan ? { plan: ficha.plan } : {}) };
guardarFicha(ficha);

console.log("\n2/4 Publicando la intranet");
const config = escribirConfig(ficha);
const d = wrangler(["deploy", "-c", config]);
if (!d.ok) fallar("No se pudo publicar. Revisa el mensaje de arriba.");
const url = dominio ? "https://" + dominio : (/https:\/\/[a-z0-9.-]+\.workers\.dev/i.exec(d.salida) || [])[0] || "";
if (url && !dominio) { ficha.url = url; guardarFicha(ficha); }

console.log("\n3/4 Claves (correo y primera cuenta de administración)");
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "idoc-")), "secretos.json");
fs.writeFileSync(tmp, JSON.stringify({ ADMIN_CORREO: admin, CORREO_URL: correoUrl, CORREO_CLAVE: correoClave }), { mode: 0o600 });
const s = wrangler(["secret", "bulk", tmp, "-c", config]);
fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
if (!s.ok) fallar("No se pudieron guardar las claves. Reintenta con --continuar.");

console.log("\n4/4 Revisando");
const e = url ? await revisarEstado(url) : { ok: false, error: "sin dirección" };
console.log(e.ok ? `   Listo: versión ${e.version}, correo ${e.correo ? "activo" : "SIN CONFIGURAR"}, administración ${e.admin ? "creada" : "pendiente"}.`
  : `   Aún no responde (${e.error}). Con un dominio propio puede tardar unos minutos en activarse.`);
if (e.ok && e.version !== versionCodigo()) console.log("   Ojo: la versión publicada no es la de este código.");

console.log(`
✓ ${nombre} instalado.
   Intranet:        ${urlDe(ficha) || "(revisa la dirección en Cloudflare › Workers)"}/intranet/
   Administración:  ${urlDe(ficha) || "…"}/admin/
   Primera cuenta:  ${admin} (entra con «Primera vez u olvidé mi contraseña»: le llega un código al correo)

   No olvides subir colegios/${slug}.json a GitHub para que las actualizaciones lleguen a este colegio.
`);
