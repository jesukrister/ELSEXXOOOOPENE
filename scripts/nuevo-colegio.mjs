// Instala un colegio nuevo (intranet, administración y, en el plan completo, la app para familias y directivos):
// crea su base de datos, publica el servidor y deja lista la primera cuenta de administración.
// Necesita haber entrado a Cloudflare (npx wrangler login) o CLOUDFLARE_API_TOKEN.
//
//   node scripts/nuevo-colegio.mjs --nombre "Colegio Ejemplo" --admin direccion@colegioejemplo.cl
//   Opcional: --slug colegio-ejemplo  (si no, sale del nombre)
//             --color "#2d6a4f"  (color principal; el colegio lo puede cambiar después)
//             --app no  (solo la intranet, sin la app para familias; por defecto la incluye)
//             --plan "hasta 300 estudiantes"  (texto libre para tu registro)
//             --dominio intranet.colegioejemplo.cl  (el dominio tiene que estar en tu cuenta de Cloudflare)
//             --correo-url URL --correo-clave CLAVE (si el colegio usa su propio script de correo; si no, el compartido)
//             --drive-url URL --drive-clave CLAVE (el script del Google Drive de ESE colegio, si ya lo publicaste con
//               publico/admin/drive.gs. Lo normal es no ponerlos: el colegio conecta su Drive en /admin/ › «Materiales»)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { argumentos, slugValido, slugDe, colorValido, correoValido, dominioValido, fichaDe, guardarFicha, escribirConfig, wrangler, secretosLocales, revisarEstado, urlDe, versionCodigo, conApp } from "./comun.mjs";

const a = argumentos();
const nombre = String(a.nombre || process.env.NOMBRE || "").trim();
const slug = String(a.slug || process.env.SLUG || "").trim().toLowerCase() || slugDe(nombre);
const color = String(a.color || process.env.COLOR || "").trim();
// «no», «Solo intranet»… = sin la app; vacío, «sí» o «Intranet + App…» = con la app
const textoApp = String(a.app === undefined ? process.env.APP || "" : a.app).trim().toLowerCase();
const app = !/^(no|false|0|solo)/.test(textoApp);
const plan = String(a.plan || process.env.PLAN_TEXTO || "").trim();
const admin = String(a.admin || process.env.ADMIN || "").trim().toLowerCase();
const dominio = String(a.dominio || process.env.DOMINIO || "").trim().toLowerCase();
const fallar = (m) => { console.error("\n✗ " + m + "\n"); process.exit(1); };

if (!nombre) fallar("Falta --nombre con el nombre del colegio entre comillas.");
if (!slugValido(slug)) fallar("El --slug debe ser un nombre corto con minúsculas, números y guiones (ej.: colegio-los-andes).");
if (color && !colorValido(color)) fallar("El --color debe ser como #2d6a4f.");
if (!correoValido(admin)) fallar("Falta --admin con el correo de quien administrará la intranet en el colegio.");
if (!dominioValido(dominio)) fallar("El --dominio no es válido (ej.: intranet.colegioejemplo.cl).");
const sec = secretosLocales();
const correoUrl = a["correo-url"] || sec.CORREO_URL, correoClave = a["correo-clave"] || sec.CORREO_CLAVE;
if (!correoUrl || !correoClave) fallar("Falta el script de correo: pon CORREO_URL y CORREO_CLAVE en secretos.local.json (o --correo-url y --correo-clave). Ver correo/correo.gs.");

// El Drive es de un solo colegio: nunca sale de secretos.local.json, que es compartido (los archivos de un colegio
// terminarían en el Drive de otro)
const driveUrl = String(a["drive-url"] || process.env.DRIVE_URL || "").trim(), driveClave = String(a["drive-clave"] || process.env.DRIVE_CLAVE || "").trim();
if (!!driveUrl !== !!driveClave) fallar("Para dejar conectado el Google Drive hacen falta los dos: --drive-url y --drive-clave. O no pongas ninguno y conéctalo después en /admin/ › «Materiales».");
if (driveUrl && !/^https:\/\/script\.google\.com\/\S+\/exec$/.test(driveUrl)) fallar("--drive-url debe ser la dirección del script: parte con https://script.google.com/ y termina en /exec.");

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

ficha = { slug, nombre, dominio, database_id: id, estado: "activo", app, ...(color ? { color: color.toLowerCase() } : {}),
  ...(plan || (ficha && ficha.plan) ? { plan: plan || ficha.plan } : {}), alta: new Date().toISOString().slice(0, 10) };
guardarFicha(ficha);

console.log("\n2/4 Publicando la intranet");
const config = escribirConfig(ficha);
const d = wrangler(["deploy", "-c", config]);
if (!d.ok) fallar("No se pudo publicar. Revisa el mensaje de arriba.");
const url = dominio ? "https://" + dominio : (/https:\/\/[a-z0-9.-]+\.workers\.dev/i.exec(d.salida) || [])[0] || "";
if (url && !dominio) { ficha.url = url; guardarFicha(ficha); }

console.log("\n3/4 Claves (correo y primera cuenta de administración)");
/* LLAVE_SECRETA: un número al azar que vive solo en Cloudflare (no se muestra ni se guarda en otra parte). Con ella se firman las
   sesiones y se cifran los códigos de las familias: aunque alguien se consiga una copia de la base, no puede entrar con ella.
   Se crea una sola vez: si cambiara, los códigos ya entregados a las familias dejarían de servir. Por eso, si no se alcanza a
   saber si ya existe, no se sigue. */
const lista = wrangler(["secret", "list", "-c", config], { mostrar: false });
let puestas = null;
try { puestas = JSON.parse(lista.salida.slice(lista.salida.indexOf("["), lista.salida.lastIndexOf("]") + 1)).map((x) => x.name); } catch (e) { /* se avisa abajo */ }
if (!Array.isArray(puestas)) fallar("No se pudo revisar qué claves tiene ya este colegio. Reintenta con --continuar.");
const llave = puestas.includes("LLAVE_SECRETA") ? {} : { LLAVE_SECRETA: randomBytes(32).toString("base64url") };
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "idoc-")), "secretos.json");
fs.writeFileSync(tmp, JSON.stringify({ ...llave, ADMIN_CORREO: admin, CORREO_URL: correoUrl, CORREO_CLAVE: correoClave, ...(driveUrl ? { DRIVE_URL: driveUrl, DRIVE_CLAVE: driveClave } : {}) }), { mode: 0o600 });
const s = wrangler(["secret", "bulk", tmp, "-c", config]);
fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
if (!s.ok) fallar("No se pudieron guardar las claves. Reintenta con --continuar.");

console.log("\n4/4 Revisando");
const e = url ? await revisarEstado(url) : { ok: false, error: "sin dirección" };
if (e.ok && e.llave !== "ok") console.log("   OJO: la llave secreta del colegio no quedó bien puesta (" + (e.llave || "sin datos") + "). Vuelve a instalar con --continuar.");
console.log(e.ok ? `   Listo: versión ${e.version}, correo ${e.correo ? "activo" : "SIN CONFIGURAR"}, administración ${e.admin ? "creada" : "pendiente"}.`
  : `   Aún no responde (${e.error}). Con un dominio propio puede tardar unos minutos en activarse.`);
if (e.ok && e.version !== versionCodigo()) console.log("   Ojo: la versión publicada no es la de este código.");

const base2 = urlDe(ficha) || "(revisa la dirección en Cloudflare › Workers)";
console.log(`
✓ ${nombre} instalado${conApp(ficha) ? " (intranet + app para familias)" : " (solo intranet)"}.
   Intranet:        ${base2}/intranet/
   Administración:  ${base2}/admin/${conApp(ficha) ? `
   App familias:    ${base2}/app/` : ""}
   Primera cuenta:  ${admin} (entra con «Primera vez u olvidé mi contraseña»: le llega un código al correo)
   Materiales:      el banco de materiales viene apagado. Para usarlo: ${base2}/admin/#materiales
                    (ahí se enciende y se conecta el Google Drive del colegio${driveUrl ? ", que ya quedó puesto" : ""})
   Noticias:        también vienen apagadas. Para usarlas: ${base2}/admin/#noticias

   No olvides subir colegios/${slug}.json a GitHub para que las actualizaciones lleguen a este colegio.
`);
// En GitHub Actions: el resumen del trabajo y el slug para guardar la ficha
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `slug=${slug}\n`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
  `## ✓ ${nombre} quedó instalado`, "",
  "| | Dirección |", "|---|---|",
  `| Intranet docente | ${base2}/intranet/ |`, `| Administración del colegio | ${base2}/admin/ |`,
  ...(conApp(ficha) ? [`| App para familias y directivos | ${base2}/app/ |`] : []), "",
  `**Primera cuenta:** ${admin.replace(/^(.{2}).*(@.*)$/, "$1…$2")}. Entra a la intranet con «Primera vez u olvidé mi contraseña»: le llega un código al correo.`, "",
  `**Banco de materiales:** viene apagado. En ${base2}/admin/#materiales se enciende y se conecta el Google Drive del colegio (5 minutos, con la cuenta de Google del colegio).`, "",
  `**Noticias:** también vienen apagadas. En ${base2}/admin/#noticias se encienden y se anotan las autorizaciones de imagen. Para usar fotos hace falta el mismo Google Drive.`, "",
  `Plan: ${conApp(ficha) ? "intranet + app" : "solo intranet"}${ficha.plan ? " · " + ficha.plan : ""}. Ficha: \`colegios/${slug}.json\`.`,
  e.ok ? `Revisión: versión ${e.version}, correo ${e.correo ? "activo" : "**sin configurar**"}.` : `Revisión: aún no responde (${e.error}). Con un dominio propio puede tardar unos minutos.`, "",
].join("\n"));
