// Revisa cómo está cada colegio (lee /estado de cada uno): si responde, su versión, si tiene correo, si la app está
// encendida, si conectó su Google Drive (para el banco de materiales y las fotos de las noticias), si se está haciendo la copia
// de cada noche y si está suspendido. No necesita claves de Cloudflare.
//   node scripts/estado-colegios.mjs
// En GitHub Actions escribe la tabla en el resumen del trabajo y termina con error si un colegio activo no responde.
import fs from "node:fs";
import { leerColegios, revisarEstado, urlDe, versionCodigo, conApp } from "./comun.mjs";

const colegios = leerColegios(), version = versionCodigo();
if (!colegios.length) { console.log("Aún no hay colegios en colegios/."); process.exit(0); }
const filas = [];
// La copia de cada noche: qué no se pudo copiar, o hace cuántos días que no queda completa
const problemaCopias = (k) => {
  if (!k || !k.dia) return "";
  if (k.listo && k.fallas && k.fallas.length) return `la copia de la noche no pudo guardar: ${k.fallas.join(", ")}`;
  const dias = k.ultima ? Math.floor((Date.now() - Date.parse(k.ultima)) / 864e5) : 0;
  return dias > 2 ? `hace ${dias} días que no se completa la copia de la noche` : "";
};
for (const c of colegios) {
  const url = urlDe(c), e = url ? await revisarEstado(url) : { ok: false, error: "sin dirección en la ficha" };
  const problemas = [];
  if (!e.ok) problemas.push("no responde" + (e.error ? ` (${e.error})` : ""));
  else {
    if (e.version !== version) problemas.push(`versión ${e.version}`);
    if (!e.correo) problemas.push("sin correo");
    if (!e.admin) problemas.push("sin cuenta de administración");
    if (e.llave === "falta") problemas.push("sin LLAVE_SECRETA: instálala con nuevo-colegio.mjs --continuar");
    if (e.llave === "cambiada") problemas.push("cambió su LLAVE_SECRETA: los códigos de las familias entregados antes no sirven");
    if (e.materiales && !e.drive) problemas.push("banco de materiales encendido, pero sin Google Drive");
    if (e.drive === "error") problemas.push("el Google Drive del colegio no responde (materiales y fotos de las noticias)");
    if (problemaCopias(e.copias)) problemas.push(problemaCopias(e.copias));
    if ((c.estado === "suspendido") !== !!e.suspendido) problemas.push(c.estado === "suspendido" ? "la ficha dice suspendido pero está activo" : "está suspendido pero la ficha dice activo");
  }
  filas.push({ c, url, e, problemas });
}
const si = (v) => (v ? "sí" : "no");
// El banco de materiales es opcional: sin Drive no es un problema, salvo que esté encendido (ahí falta un paso). Las noticias
// sin foto funcionan sin Drive: por eso no se avisa
const driveTxt = (e) => (e.drive === "error" ? "con problemas" : e.drive ? "conectado" : "sin conectar");
console.log(`Versión del código: ${version}\n`);
for (const { c, url, e, problemas } of filas)
  console.log(`${problemas.length ? "✗" : "✓"} ${c.nombre} (${c.slug}) ${url || ""}\n    ${e.ok ? `versión ${e.version} · correo ${si(e.correo)} · app ${conApp(c) ? (e.app ? "encendida" : "apagada") : "no incluida"} · Drive ${driveTxt(e)}${e.suspendido ? " · SUSPENDIDO" : ""}` : ""}${problemas.length ? (e.ok ? " · " : "") + "Revisar: " + problemas.join(", ") : ""}`);
const caidos = filas.filter((f) => f.c.estado !== "suspendido" && !f.e.ok);
console.log(`\n${filas.length - filas.filter((f) => f.problemas.length).length} de ${filas.length} sin problemas.`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const celda = (t) => String(t == null ? "" : t).replace(/\|/g, "/");
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
    `## Estado de los colegios`, "", `Versión del código: \`${version}\``, "",
    "| | Colegio | Dirección | Versión | Correo | App | Drive | Plan | Revisar |", "|---|---|---|---|---|---|---|---|---|",
    ...filas.map(({ c, url, e, problemas }) => `| ${problemas.length ? "✗" : "✓"} | ${celda(c.nombre)}${c.estado === "suspendido" ? " (suspendido)" : ""} | ${celda(url)} | ${celda(e.version || "—")} | ${e.ok ? si(e.correo) : "—"} | ${conApp(c) ? (e.ok ? (e.app ? "encendida" : "apagada") : "—") : "no incluida"} | ${e.ok ? driveTxt(e) : "—"} | ${celda(c.plan || "")} | ${celda(problemas.join(", "))} |`),
    "",
  ].join("\n"));
}
if (caidos.length) { console.error(`\n✗ No responden: ${caidos.map((f) => f.c.slug).join(", ")}`); process.exitCode = 1; }
