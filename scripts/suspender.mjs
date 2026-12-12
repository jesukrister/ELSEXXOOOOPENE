// Suspende o reactiva un colegio: cambia «estado» en su ficha y publica solo ese colegio.
// Suspendido, la intranet, la administración y la app muestran un aviso y nadie puede entrar; los datos se guardan.
//   node scripts/suspender.mjs --slug colegio-ejemplo --accion suspender
//   node scripts/suspender.mjs --slug colegio-ejemplo --accion reactivar
import fs from "node:fs";
import { argumentos, slugValido, fichaDe, guardarFicha, escribirConfig, wrangler, revisarEstado, urlDe } from "./comun.mjs";

const a = argumentos();
const slug = String(a.slug || process.env.SLUG || "").trim().toLowerCase();
const accion = String(a.accion || process.env.ACCION || "").trim().toLowerCase();
const fallar = (m) => { console.error("\n✗ " + m + "\n"); process.exit(1); };
if (!slugValido(slug) || !fs.existsSync(fichaDe(slug))) fallar(`No hay un colegio «${slug}» en colegios/. Revisa el nombre corto (el de su ficha).`);
if (!/^(suspender|reactivar)/.test(accion)) fallar("Falta --accion suspender o --accion reactivar.");
const c = JSON.parse(fs.readFileSync(fichaDe(slug), "utf8"));
const nuevo = accion.startsWith("suspender") ? "suspendido" : "activo";
const antes = c.estado || "activo";
c.estado = nuevo;
if (nuevo === "suspendido") c.suspendido_desde = new Date().toISOString().slice(0, 10); else delete c.suspendido_desde;
guardarFicha(c);
console.log(`${c.nombre}: ${antes} → ${nuevo}. Publicando…`);
const r = wrangler(["deploy", "-c", escribirConfig(c)], { mostrar: false });
if (!r.ok) { console.log(r.salida.split("\n").slice(-15).join("\n")); fallar("No se pudo publicar. La ficha quedó cambiada: vuelve a intentarlo."); }
const url = urlDe(c), e = url ? await revisarEstado(url) : null;
const listo = e && e.ok && !!e.suspendido === (nuevo === "suspendido");
console.log(listo ? `✓ Listo: ${c.nombre} quedó ${nuevo}.` : `Publicado. ${e ? (e.ok ? "Aún responde con el estado anterior: espera un minuto y revisa." : "No respondió: " + e.error) : "La ficha no tiene dirección para revisar."}`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${c.nombre}: ${nuevo}\n\n${nuevo === "suspendido" ? "Nadie puede entrar; los datos se guardan. Para volver: corre este mismo trabajo con «Reactivar»." : "Ya pueden entrar de nuevo."}\n`);
