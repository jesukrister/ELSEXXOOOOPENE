// El banco de materiales y las fotos de las noticias en el motor de Cloudflare (workerd, el mismo de los colegios) con el Drive
// de mentira: los archivos pasan por el servidor sin guardarse, con su tamaño exacto, por partes, y sin dejar nada si se corta
// la conexión. Y la página pública de noticias, con sus imágenes en la memoria de Cloudflare.
// Necesita «npm install» (usa Miniflare, que viene con wrangler).   node pruebas/con-workerd.mjs
import http from "node:http";
import { createRequire } from "node:module";
import { crearDrive, pdfDePrueba, jpgDePrueba } from "./drive-falso.mjs";
process.chdir(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")); // las rutas de abajo son desde la carpeta del proyecto
const { Miniflare, convertV4MiniflareOptions, Response: RespuestaMF } = createRequire(import.meta.url)("miniflare");
const g = crearDrive({ url: "https://script.google.com/macros/s/AKfycbWorkerd000/exec", clave: "clave-wd" });
let codigo = "", puts = [], bajadas = 0;
const salida = async (request) => {
  const u = request.url;
  if (u.startsWith("https://correo.prueba/")) { const b = await request.json(); codigo = b.codigo || codigo; return new RespuestaMF("ok"); }
  const h = Object.fromEntries(request.headers);
  if (/alt=media/.test(u)) bajadas++;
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
const sube = (boleto, bytes, { cortarEn, h = {}, ruta = "/curso/materiales/subir" } = {}) => new Promise((listo) => {
  const u = new URL(base), q = http.request({ host: u.hostname, port: u.port, path: ruta, method: "POST", headers: { Origin: base, Authorization: "Sesion " + ses, "X-Boleto": boleto, "Content-Type": "application/octet-stream", "Content-Length": bytes.length, ...h } }, (r) => { const p = []; r.on("data", (d) => p.push(d)); r.on("end", () => { let x = Buffer.concat(p).toString(); try { x = JSON.parse(x); } catch (e) { /* texto */ } listo([r.statusCode, x]); }); });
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
// Noticias: la foto entra, sale la imagen armada en la página pública y la segunda vez no se le pide a Google
[s, j] = await api("/colegio/guardar", { sesion: ses, colegio: { modulos: { materiales: true, noticias: true, webNoticias: true } } }); prueba("se encienden las noticias y su página", s === 200 && j.colegio.modulos.noticias && j.colegio.modulos.webNoticias, j);
const fotoJ = jpgDePrueba(2.5e6), armada = { web: jpgDePrueba(180e3), post: jpgDePrueba(260e3) }, NOT = { ruta: "/curso/noticias/subir" };
[s, j] = await api("/curso/noticias/guardar", { sesion: ses, diseno: "foto", datos: { titulo: "El huerto dio lechugas" }, sinEst: true, fotos: [{ bytes: fotoJ.length, ancho: 2000, alto: 1500 }] }); const not = j; puts = [];
[s, j] = await sube(not.boletos[0].boleto, fotoJ, NOT); prueba("sube una foto de 2,5 MB, con su tamaño exacto", s === 200 && j.ok && puts[0].largo === String(fotoJ.length) && puts[0].tipo === "image/jpeg", [s, j, puts]);
{ const r = await fetch(base + j.foto.url), b = Buffer.from(await r.arrayBuffer()); prueba("  quien la escribe la vuelve a ver, igual", r.status === 200 && b.equals(fotoJ) && r.headers.get("content-type") === "image/jpeg", [r.status, b.length]); }
[s, j] = await api("/curso/noticias/imagenes", { sesion: ses, id: not.id, t: not.t, imagenes: { web: { bytes: armada.web.length, ancho: 1200, alto: 630 }, post: { bytes: armada.post.length, ancho: 1080, alto: 1350 } } });
for (const x of j.boletos) prueba(`sube la imagen armada (${x.uso})`, (await sube(x.boleto, armada[x.uso], NOT))[0] === 200);
[s, j] = await api("/curso/noticias/publicar", { sesion: ses, id: not.id, t: not.t, web: true }); prueba("se publica", s === 200 && j.web === true, j);
// Lo demás de las noticias, de punta a punta: D1 no es igual a la base con que corren las otras pruebas
const rutDe = (n) => { let x = 0, m = 2; for (const c of String(n).split("").reverse()) { x += +c * m; m = m === 7 ? 2 : m + 1; } const r = 11 - (x % 11); return `${n}-${r === 11 ? 0 : r === 10 ? "K" : r}`; }, C = "7° básico A";
[s, j] = await api("/colegio/estudiantes/importar", { sesion: ses, guardar: true, filas: ["Ana", "Bruno", "Carla"].map((n, i) => ({ rut: rutDe(25000000 + i), nombre: `Prueba ${"ABC"[i]}, ${n}`, curso: C, ...(i < 2 ? { imagen: i === 0 } : {}) })) }); prueba("carga estudiantes con su autorización de imagen", s === 200 && j.guardados === 3, j);
[s, j] = await api("/colegio/imagen", { sesion: ses, curso: C }); prueba("la administración ve quién autoriza", s === 200 && j.estudiantes.map((e) => e.si).join() === "true,false,", j);
[s, j] = await api("/colegio/guardar", { sesion: ses, colegio: { modulos: { noticias: true, webNoticias: true, app: true, appNoticias: true } } });
[s, j] = await api("/curso/noticias/curso", { sesion: ses, curso: C }); const [conSi, conNo] = j.estudiantes; prueba("la lista para marcar quién aparece", s === 200 && conSi.si && !conNo.si && !JSON.stringify(j).includes("25000000"), j);
const guarda = async (d) => { const [e, x] = await api("/curso/noticias/guardar", { sesion: ses, ...d }); for (const b of (x && x.boletos) || []) await sube(b.boleto, fotoJ, NOT); return [e, x]; };
[s, j] = await guarda({ diseno: "felicita", datos: { nombre: "Ana", titulo: "Primer lugar" }, cursos: [C], personas: { [C]: [conSi.id] }, fotos: [{ bytes: fotoJ.length, ancho: 1200, alto: 1200 }] }); const fel = j;
[s, j] = await api("/curso/noticias/imagenes", { sesion: ses, id: fel.id, t: fel.t, imagenes: { web: { bytes: armada.web.length, ancho: 1200, alto: 630 }, post: { bytes: armada.post.length, ancho: 1080, alto: 1350 } } }); for (const x of j.boletos) await sube(x.boleto, armada[x.uso], NOT);
[s, j] = await api("/curso/noticias/publicar", { sesion: ses, id: fel.id, t: fel.t, app: true, avisar: true }); prueba("publica una con un estudiante marcado, con aviso a los celulares", s === 200 && j.app === true, j);
[s, j] = await guarda({ diseno: "ficha", datos: { titulo: "Salida al museo", filas: "Salida: 08:30\nRegreso: 13:00" } }); [s, j] = await api("/curso/noticias/enviar", { sesion: ses, id: j.id, t: j.t }); const fic = j; prueba("escribe y envía una sin foto", s === 200 && !!fic.t, j);
[s, j] = await api("/curso/noticias/devolver", { sesion: ses, id: fic.id, t: fic.t, comentario: "Falta el día." }); prueba("la devuelve con un comentario", s === 200, j);
for (const ver of ["mias", "revisar", "publicadas"]) { [s, j] = await api("/curso/noticias", { sesion: ses, ver }); prueba(`la lista «${ver}»`, s === 200 && j.noticias.length === { mias: 3, revisar: 1, publicadas: 2 }[ver], j); }
[s, j] = await api("/curso/intranet", { sesion: ses }); prueba("el inicio de la intranet trae cuántas hay", s === 200 && j.noticias === true && j.noticiasN.publicadas === 2, j);
const codA = (await api("/colegio/app/codigos", { sesion: ses, curso: C }))[1].estudiantes[1], famA = (await api("/familia/entrar", { rut: codA.rut, codigo: codA.apo.codigo }))[1].sesion;
[s, j] = await api("/familia/estudiante", { sesion: famA }); prueba("la familia la ve en la app, con su imagen", s === 200 && j.noticias.length === 1 && (await fetch(base + j.noticias[0].imagen)).status === 200, j.noticias || j); const enlaceF = j.noticias[0].imagen;
[s, j] = await api("/familia/noticias/vistas", { sesion: famA, ids: [fel.id] }); prueba("cuenta que se vio", s === 200, j);
[s, j] = await api("/colegio/imagen/guardar", { sesion: ses, curso: C, lista: { [rutDe(25000000)]: false } }); prueba("al quitarle la autorización, la noticia se retira sola", s === 200 && j.retiradas.length === 1 && (await fetch(base + enlaceF)).status === 404, j);
[s, j] = await api("/curso/noticias/una", { sesion: ses, id: fel.id }); [s, j] = await api("/curso/noticias/borrar", { sesion: ses, id: fel.id, t: j.noticia.t }); prueba("borra la noticia", s === 200, j);
[s, j] = await api("/colegio/respaldo", { sesion: ses }); prueba("el respaldo las trae", s === 200 && j.datos ? j.datos.noticias.length === 2 : JSON.stringify(j).includes("Salida al museo"), Object.keys(j));
const hoja = await (await fetch(base + "/noticias/")).text(), img = (/\/noticias\/imagen\/[A-Za-z0-9_-]+\.jpg/.exec(hoja) || [])[0]; prueba("la página pública la muestra", hoja.includes("El huerto dio lechugas") && !!img, hoja.slice(0, 300));
bajadas = 0; for (const n of ["la imagen armada se ve sin entrar a nada", "la segunda vez sale de la memoria, sin pedírsela a Google"]) { const r = await fetch(base + img), b = Buffer.from(await r.arrayBuffer()); prueba(n, r.status === 200 && b.equals(armada.web) && bajadas === 1, [r.status, b.length, bajadas]); }
[s, j] = await api("/curso/noticias/una", { sesion: ses, id: not.id }); [s, j] = await api("/curso/noticias/retirar", { sesion: ses, id: not.id, t: j.noticia.t }); prueba("al retirarla deja de verse al tiro, aunque estuviera en la memoria", s === 200 && (await fetch(base + img)).status === 404 && !(await (await fetch(base + "/noticias/")).text()).includes("El huerto"), [s, j]);
const w = await mf.getWorker(); await w.scheduled({ scheduledTime: new Date() }); prueba("las tareas de cada minuto corren sin error", true);
console.log(`\n${ok} bien, ${mal} mal`);
await mf.dispose(); process.exit(mal ? 1 : 0);
