// Publica la versión actual del código en todos los colegios (o en uno: --solo slug).
// Antes corre las pruebas: si alguna falla, no se publica nada.
//   node scripts/actualizar-todos.mjs            todos
//   node scripts/actualizar-todos.mjs --solo x   solo ese colegio
//   node scripts/actualizar-todos.mjs --sin-pruebas
import { spawnSync } from "node:child_process";
import { argumentos, leerColegios, escribirConfig, wrangler, revisarEstado, urlDe, versionCodigo, RAIZ } from "./comun.mjs";

const a = argumentos();
const solo = String(a.solo || process.env.SOLO || "").trim();
const version = versionCodigo();

if (!a["sin-pruebas"]) {
  console.log("Pruebas…");
  for (const prueba of ["pruebas/api.test.mjs", "pruebas/app.test.mjs", "pruebas/materiales.test.mjs", "pruebas/noticias.test.mjs"]) {
    const p = spawnSync(process.execPath, ["--no-warnings", prueba], { cwd: RAIZ, encoding: "utf8" });
    const fin = (p.stdout || "").trim().split("\n").pop();
    console.log(`  ${prueba}: ${fin}`);
    if (p.status !== 0) { console.error((p.stdout || "") + (p.stderr || "") + "\n✗ Hay pruebas que fallan: no se publicó nada."); process.exit(1); }
  }
}

const colegios = leerColegios().filter((c) => !solo || c.slug === solo);
if (!colegios.length) { console.log(solo ? `No hay un colegio «${solo}» en colegios/.` : "Aún no hay colegios en colegios/."); process.exit(solo ? 1 : 0); }

console.log(`\nPublicando la versión ${version} en ${colegios.length} ${colegios.length === 1 ? "colegio" : "colegios"}…`);
const resultado = [];
for (const c of colegios) {
  process.stdout.write(`\n— ${c.nombre} (${c.slug})${c.estado === "suspendido" ? " [suspendido]" : ""}\n`);
  try {
    const r = wrangler(["deploy", "-c", escribirConfig(c)], { mostrar: false });
    if (!r.ok) { console.log(r.salida.split("\n").slice(-15).join("\n")); resultado.push([c, "falló al publicar"]); continue; }
    const url = urlDe(c);
    const e = url ? await revisarEstado(url) : null;
    resultado.push([c, !e ? "publicado (sin dirección para revisar)" : e.ok && e.version === version ? "ok" : e.ok ? `responde con ${e.version}` : "no responde: " + e.error]);
  } catch (e) { resultado.push([c, String(e.message || e)]); }
  console.log("  " + resultado.at(-1)[1]);
}
const malos = resultado.filter(([, r]) => r !== "ok" && !r.startsWith("publicado"));
console.log(`\n${resultado.length - malos.length} de ${resultado.length} al día.` + (malos.length ? "\nRevisar: " + malos.map(([c, r]) => `${c.slug} (${r})`).join(", ") : ""));
if (malos.length) process.exitCode = 1;
