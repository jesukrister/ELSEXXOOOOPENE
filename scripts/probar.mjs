// Corre las pruebas, con colegios inventados. Aquí está la única lista: la usan «npm run probar», «Instalar un colegio nuevo»
// y «Actualizar los colegios» (si alguna falla, no se publica nada).
//   node scripts/probar.mjs               las del servidor y los archivos (no necesitan nada más que Node)
//   node scripts/probar.mjs --navegador   además, las del navegador (necesitan Playwright y Chromium)
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVIDOR = ["ataques", "raros api", "raros app", "raros materiales", "raros noticias", "api", "app", "materiales", "noticias", "grande", "color", "archivos"];
const NAVEGADOR = ["ui-seguridad", "ui", "ui-listas", "ui-materiales", "ui-noticias", "disenos-noticias"];

const correr = (nombre) => new Promise((ok) => {
  const [archivo, ...datos] = nombre.split(" "), p = spawn(process.execPath, ["--no-warnings", `pruebas/${archivo}.test.mjs`, ...datos], { cwd: RAIZ });
  let salida = ""; for (const s of [p.stdout, p.stderr]) { s.setEncoding("utf8"); s.on("data", (t) => { salida += t; }); }
  p.on("close", (codigo) => ok({ nombre, codigo, salida }));
});

// Varias a la vez, según el computador: cada una es un colegio aparte, así que no se topan. true si todas pasan
export async function probar({ navegador = false } = {}) {
  const cola = [...SERVIDOR, ...(navegador ? NAVEGADOR : [])], malas = [];
  const uno = async () => {
    for (let n = cola.shift(); n; n = cola.shift()) {
      const r = await correr(n); console.log(`  ${n}: ${r.salida.trim().split("\n").pop()}`);
      if (r.codigo !== 0) malas.push(r);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(3, os.cpus().length - 1)) }, uno));
  for (const r of malas) console.error(`\n===== ${r.nombre}\n${r.salida}`);
  return !malas.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bien = await probar({ navegador: process.argv.includes("--navegador") });
  if (!bien) { console.error("\n✗ Hay pruebas que fallan."); process.exit(1); }
  console.log("\n✓ Todas las pruebas pasan.");
}
