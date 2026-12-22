// El banco de materiales en el motor de Cloudflare (workerd, el mismo de los colegios) con el Drive de mentira: los archivos
// pasan por el servidor sin guardarse, con su tamaño exacto, por partes, y sin dejar nada si se corta la conexión.
// Necesita «npm install» (usa Miniflare, que viene con wrangler).   node pruebas/con-workerd.mjs
import http from "node:http";
import { createRequire } from "node:module";
import { crearDrive, pdfDePrueba } from "./drive-falso.mjs";
process.chdir(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")); // las rutas de abajo son desde la carpeta del proyecto
const { Miniflare, convertV4MiniflareOptions, Response: RespuestaMF } = createRequire(import.meta.url)("miniflare");
const g = crearDrive({ url: "https://script.google.com/macros/s/AKfycbWorkerd000/exec", clave: "clave-wd" });
let codigo = "", puts = [];
const salida = async (request) => {
  const u = request.url;
  if (u.startsWith("https://correo.prueba/")) { const b = await request.json(); codigo = b.codigo || codigo; return new RespuestaMF("ok"); }
  const h = Object.fromEntries(request.headers);
  if (request.method === "PUT") puts.push({ largo: h["content-length"], te: h["transfer-encoding"], tipo: h["content-type"] });
  const cuerpo = ["GET", "HEAD"].includes(request.method) ? undefined : new Uint8Array(await request.arrayBuffer());
  const r = await g.fetch(u, { method: request.method, headers: h, body: cuerpo && (request.method === "PUT" ? cuerpo : new TextDecoder().decode(cuerpo)) });
  return new RespuestaMF(Buffer.from(await r.arrayBuffer()), { status: r.status, headers: Object.fromEntries(r.headers) });
};
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, scriptPath: "servidor/worker.js", modulesRoot: "servidor", compatibilityDate: "2026-11-01", d1Databases: ["DB"], port: 0,
  bindings: { CORREO_URL: "https://correo.prueba/exec", CORREO_CLAVE: "x", ADMIN_CORREO: "direccion@colegio.test", COLEGIO_NOMBRE: "Colegio Workerd", DRIVE_URL: g.url, DRIVE_CLAVE: "clave-wd" },
  outboundService: salida }));
const base = (await mf.ready).origin;
let ok = 0, mal = 0; const prueba = (n, c, d) => { c ? ok++ : mal++; console.log(`  ${c ? "✓" : "✗"} ${n}${c ? "" : "  → " + JSON.stringify(d).slice(0, 400)}`); };
const api = async (ruta, cuerpo, h = {}) => { const r = await fetch(base + ruta, { method: cuerpo ? "POST" : "GET", headers: { "Content-Type": "application/json", Origin: base, ...h }, body: cuerpo ? JSON.stringify(cuerpo) : undefined }); const t = await r.text(); try { return [r.status, JSON.parse(t)]; } catch (e) { return [r.status, t]; } };
let [s, j] = await api("/estado"); prueba("workerd arranca con la base y dice que hay Drive", s === 200 && j.drive === true, j);
await api("/curso/codigo", { quien: "profe", id: "direccion@colegio.test" });
[s, j] = await api("/curso/verificar", { quien: "profe", id: "direccion@colegio.test", codigo }); 
const ses = (await api("/curso/clave", { sesion: j.sesion, clave: "Prueba.2026x" }))[1].sesion;
[s, j] = await api("/colegio/guardar", { sesion: ses, colegio: { cursos: [{ nombre: "7° básico A", asignaturas: ["Matemática"] }], modulos: { materiales: true, appMateriales: true } } }); prueba("se enciende el banco", s === 200 && j.colegio.modulos.materiales, j);
// XHR del navegador: cuerpo con Content-Length
const sube = (boleto, bytes, { cortarEn, h = {} } = {}) => new Promise((listo) => {
  const u = new URL(base), q = http.request({ host: u.hostname, port: u.port, path: "/curso/materiales/subir", method: "POST", headers: { Origin: base, Authorization: "Sesion " + ses, "X-Boleto": boleto, "Content-Type": "application/octet-stream", "Content-Length": bytes.length, ...h } }, (r) => { const p = []; r.on("data", (d) => p.push(d)); r.on("end", () => { let x = Buffer.concat(p).toString(); try { x = JSON.parse(x); } catch (e) { /* texto */ } listo([r.statusCode, x]); }); });
  q.on("error", (e) => listo([0, e.message]));
  if (cortarEn) { q.write(bytes.subarray(0, cortarEn)); setTimeout(() => q.destroy(), 300); } else { for (let i = 0; i < bytes.length; i += 65536) q.write(bytes.subarray(i, i + 65536)); q.end(); }
});
const datos = (titulo, bytes) => ({ sesion: ses, titulo, tipo: "guia", asignatura: "Matemática", cursos: ["7° básico A"], archivo: { nombre: "g.pdf", bytes } });
for (const [n, kb] of [["un PDF chico", 1], ["uno de 200 KB", 200], ["uno de 19,9 MB", 20370]]) {
  const pdf = pdfDePrueba(n, ["x"], Math.max(0, kb * 1024 - 1200)); puts = [];
  [s, j] = await api("/curso/materiales/guardar", datos("Subida de " + n, pdf.length));
  const t0 = Date.now(); [s, j] = await sube(j.boleto, pdf);
  prueba(`sube ${n} (${(pdf.length / 1024).toFixed(0)} KB, ${Date.now() - t0} ms)`, s === 200 && j.ok, [s, j]);
  prueba("  a Drive le llega con su tamaño exacto (Content-Length, no por trozos)", puts.length === 1 && puts[0].largo === String(pdf.length) && !puts[0].te && puts[0].tipo === "application/pdf", puts);
  const [, a] = await api("/curso/materiales/archivo", { sesion: ses, id: j.id });
  const r = await fetch(base + a.url), b = Buffer.from(await r.arrayBuffer());
  prueba("  baja igual", r.status === 200 && b.equals(pdf) && r.headers.get("content-length") === String(pdf.length), [r.status, b.length, r.headers.get("content-length")]);
  const p = await fetch(base + a.url, { headers: { Range: "bytes=100-299" } }), pb = Buffer.from(await p.arrayBuffer());
  prueba("  y por partes", p.status === 206 && pb.equals(pdf.subarray(100, 300)) && p.headers.get("content-range") === `bytes 100-299/${pdf.length}`, [p.status, pb.length, p.headers.get("content-range")]);
  const hd = await fetch(base + a.url, { method: "HEAD" }); prueba("  HEAD", hd.status === 200 && hd.headers.get("content-length") === String(pdf.length), [hd.status, hd.headers.get("content-length")]);
}
const pdf = pdfDePrueba("cortado", [], 3e6);
[s, j] = await api("/curso/materiales/guardar", datos("Subida cortada", pdf.length)); const antes = g.vivos().length;
[s] = await sube(j.boleto, pdf, { cortarEn: 1e6 }); await new Promise((r) => setTimeout(r, 1500));
[, j] = await api("/curso/materiales", { sesion: ses }); prueba("si se corta la conexión a la mitad, no queda nada en el banco ni en Drive", !j.materiales.some((m) => m.titulo === "Subida cortada") && g.vivos().length === antes, [j.materiales.map((m) => m.titulo), g.vivos()]);
[s, j] = await api("/curso/materiales/guardar", datos("Programa", 5e6)); [s, j] = await sube(j.boleto, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(5e6 - 2)])); prueba("un programa disfrazado se rechaza en cuanto llegan los primeros bytes", s === 400 && /no es de verdad/.test(j.error), [s, j]);
g.lleno = true; [s, j] = await api("/curso/materiales/guardar", datos("Lleno", pdf.length)); [s, j] = await sube(j.boleto, pdf); g.lleno = false; prueba("Drive lleno se explica", s === 507 && /lleno/.test(j.error), [s, j]);
g.vencer(); [s, j] = await api("/curso/materiales/guardar", datos("Con permiso vencido", pdf.length)); [s, j] = await sube(j.boleto, pdf); prueba("con el permiso vencido, pide otro y sigue", s === 200, [s, j]);
[s, j] = await api("/curso/materiales/borrar", { sesion: ses, id: j.id }); prueba("borra también en Drive", s === 200 && !g.vivos().some((x) => x.includes("vencido")), g.vivos());
const w = await mf.getWorker(); await w.scheduled({ scheduledTime: new Date() }); prueba("las tareas de cada minuto corren sin error", true);
console.log(`\n${ok} bien, ${mal} mal`);
await mf.dispose(); process.exit(mal ? 1 : 0);
