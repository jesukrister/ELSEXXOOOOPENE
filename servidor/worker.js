/* ==========================================================
   Intranet Docente — servidor de un colegio (Cloudflare Worker + base de datos D1)
   Cada colegio tiene su propia copia de este servidor y su propia base de datos: los datos de un colegio nunca
   se mezclan con los de otro. Las páginas (publico/) las sirve este mismo Worker.

   Qué atiende:
     GET  /config                 nombre, color, logo, cursos y asignaturas, módulos (lo lee la intranet al abrir)
     GET  /logo                   el logo del colegio (si se subió)
     GET  /estado                 versión y si la base está lista (para revisar una instalación)
     POST /curso/...              lo que usan los profesores (entrar, intranet, notas, anotaciones, entrevistas, agenda)
     POST /colegio/...            administración del colegio (solo cuentas con «Administración»)
     POST /panel/evaluaciones...  «Notas de todos los cursos» (solo cuentas con «Administración»)
   Secretos (wrangler secret put): CORREO_URL y CORREO_CLAVE (script de correo), ADMIN_CORREO (primera cuenta
   de administración, se crea sola la primera vez).
   Variables (las escribe scripts/comun.mjs desde colegios/<colegio>.json): COLEGIO_NOMBRE y SUSPENDIDO ("1" = solo
   se puede entrar y descargar el respaldo).
   ========================================================== */

// Versión de este código (se ve en /estado)
const VERSION = "2026-12-11-v1";
// Nombre del producto (aparece en los correos y en la intranet)
const PRODUCTO = "Intranet Docente";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const texto = (s) => new TextEncoder().encode(s);
const AJUSTES_BASE = { primerCiclo: [1, 2, 3, 4], pesoProceso: 40, segundoSemestre: "07-01", inicioClases: "", finClases: "", invInicio: "", invFin: "" };
let AJUSTES = { ...AJUSTES_BASE }, ajustesLeidos = 0;
function limpiarAjustes(a) {
  const x = a && typeof a === "object" ? a : {}, out = { ...AJUSTES_BASE };
  if (Array.isArray(x.primerCiclo)) out.primerCiclo = [...new Set(x.primerCiclo.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 8))].sort((a, b) => a - b);
  if (Number.isFinite(+x.pesoProceso) && x.pesoProceso !== "" && x.pesoProceso !== null) out.pesoProceso = Math.min(90, Math.max(10, Math.round(+x.pesoProceso)));
  // Día (mes-día) en que empieza el 2° semestre: decide el semestre de las evaluaciones que no lo eligieron
  const m = /^(\d{2})-(\d{2})$/.exec(String(x.segundoSemestre || ""));
  if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) out.segundoSemestre = x.segundoSemestre;
  // Año escolar (fechas completas, se cambian cada año): «Mis clases» de la intranet no muestra clases fuera de él
  // ni en las vacaciones de invierno. Vacío = sin límite.
  const dia = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !isNaN(new Date(v + "T12:00:00Z")) && new Date(v + "T12:00:00Z").toISOString().slice(0, 10) === v ? v : "");
  ["inicioClases", "finClases", "invInicio", "invFin"].forEach((k) => { if (k in x) out[k] = dia(x[k]); });
  if (out.inicioClases && out.finClases && out.finClases < out.inicioClases) out.finClases = "";
  if (!out.invInicio || !out.invFin || out.invFin < out.invInicio) { out.invInicio = ""; out.invFin = ""; }
  return out;
}
async function cargarAjustes(db, forzar) {
  if (!forzar && Date.now() - ajustesLeidos < 30e3) return AJUSTES;
  AJUSTES = limpiarAjustes(await leerEstado(db, "ajustes").catch(() => null));
  ajustesLeidos = Date.now();
  return AJUSTES;
}
// La asignatura de cada fecha y quién la publicó; las asignaturas de cada profesor por curso
const VARIOS_CURSOS = ["salida", "reunion", "actividad"];
const ESPECIALIDAD = /m[uú]sica|ingl[eé]s|educaci[oó]n f[ií]sica|^e\.\s*f\.|religi[oó]n/i;
const GENERALISTA = "*";
function puedeAsignatura(profe, curso, asignatura) {
  const lista = (profe.asignaturas || {})[curso];
  if (!Array.isArray(lista) || !lista.length) return true;
  const a = String(asignatura || "").trim();
  if (!a) return false;
  return lista.includes(a) || (lista.includes(GENERALISTA) && !ESPECIALIDAD.test(a));
}
// Una fecha ya publicada: la puede cambiar o borrar quien la publicó o quien tiene esa asignatura en el curso
const puedeFecha = (profe, f) => profe.cursos.includes(f.curso) && (f.correo === profe.correo || puedeAsignatura(profe, f.curso, f.asignatura));
const asignaturasDe = (v) => { try { const o = JSON.parse(v || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } };
function limpiarAsignaturas(v, cursos) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const o = {};
  for (const c of cursos) {
    const l = Array.isArray(v[c]) ? [...new Set(v[c].map((x) => String(x).trim().slice(0, 80)).filter(Boolean))].slice(0, 30) : [];
    if (l.length) o[c] = l;
  }
  return o;
}
const leerEstado = async (db, k) => {
  const r = await db.prepare("SELECT v FROM estado WHERE k = ?").bind(k).first();
  return r ? JSON.parse(r.v) : null;
};
// Compara la clave sin revelar por el tiempo de respuesta cuántas letras coinciden
async function mismaClave(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", texto(String(s)))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let dif = 0;
  for (let i = 0; i < u.length; i++) dif |= u[i] ^ v[i];
  return dif === 0;
}
const ITERACIONES = 20000;
const hexDe = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const deB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const PARECE_TOKEN = /\b(github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,})/;
async function huella(clave, sal) {
  const k = await crypto.subtle.importKey("raw", texto(clave), "PBKDF2", false, ["deriveBits"]);
  return hexDe(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: texto(sal), iterations: ITERACIONES }, k, 256));
}
const hoyChile = () => new Intl.DateTimeFormat("sv", { timeZone: "America/Santiago" }).format(new Date());
// Año escolar según el calendario de Chile: en enero y febrero todavía es el año que terminó
const anioEscolar = () => { const [y, m] = hoyChile().split("-").map(Number); return m <= 2 ? y - 1 : y; };
// Año de las listas: si el cierre de año se hizo de septiembre en adelante, ya son las del año siguiente
async function anioLista(db) { const e = await leerEstado(db, "anio_lista"); return Math.max(anioEscolar(), (e && e.anio) || 0); }
function respuesta(datos, origen, estado = 200) {
  const h = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (origen) { h["Access-Control-Allow-Origin"] = origen; h["Vary"] = "Origin"; }
  return new Response(JSON.stringify(datos), { status: estado, headers: h });
}
const DURACION_PROFE = 120 * 864e5;
const VIGENCIA_CODIGO = 15 * 60000;
const TIPOS_FECHA = ["prueba", "trabajo", "salida", "reunion", "actividad", "otro"];
// RUT: solo números y dígito verificador → «12345678-9». null si no es válido.
// Acepta los RUT provisorios (IPE) de estudiantes extranjeros, que parten en 100.000.000.
const dvRut = (cuerpo) => {
  let suma = 0, mult = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) { suma += +cuerpo[i] * mult; mult = mult === 7 ? 2 : mult + 1; }
  const r = 11 - (suma % 11);
  return r === 11 ? "0" : r === 10 ? "K" : String(r);
};
function normalizarRut(v) {
  const s = String(v || "").toUpperCase().replace(/[^0-9K]/g, "");
  if (s.length < 2 || s.length > 10) return null;
  const cuerpo = s.slice(0, -1), dv = s.slice(-1);
  if (!/^\d+$/.test(cuerpo)) return null;
  return dv === dvRut(cuerpo) ? `${+cuerpo}-${dv}` : null;
}
// Lo que se escribe como RUT: con o sin puntos, guion o espacios, «k» o «K», y con o sin el dígito
// verificador. Devuelve los RUT posibles, primero el que trae su dígito: «22.345.678-5», «223456785» y «22345678»
// llevan a 22345678-5. Si escribió guion, vale el dígito que puso.
function rutsPosibles(v) {
  const t = String(v || "").trim(), out = [];
  const conDv = normalizarRut(t);
  if (conDv) out.push(conDv);
  const s = t.replace(/[^0-9kK]/g, "");
  if (!/-/.test(t) && /^\d{7,9}$/.test(s)) { const r = `${+s}-${dvRut(s)}`; if (!out.includes(r)) out.push(r); }
  return out;
}
const normalizarCorreo = (v) => { const c = String(v || "").trim().toLowerCase(); return /^[^\s@]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/.test(c) && c.length <= 120 ? c : null; };
const ocultarCorreo = (c) => { const [u, d] = c.split("@"); return (u.length <= 2 ? u[0] + "*" : u.slice(0, 2) + "*".repeat(Math.min(u.length - 2, 6))) + "@" + d; };
// Llave propia para firmar las sesiones (se crea sola la primera vez; no necesita secretos)
async function llaveCurso(db, uso = "curso") {
  let k = await leerEstado(db, "llave_curso");
  if (!k) {
    await db.prepare("INSERT OR IGNORE INTO estado (k, v) VALUES ('llave_curso', ?)").bind(JSON.stringify(b64url(crypto.getRandomValues(new Uint8Array(32))))).run();
    k = await leerEstado(db, "llave_curso");
  }
  return crypto.subtle.importKey("raw", texto(uso + "|" + k), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function sesionCurso(db, datos, duracion) {
  const p = b64url(texto(JSON.stringify({ ...datos, i: Date.now(), e: Date.now() + duracion })));
  return p + "." + b64url(await crypto.subtle.sign("HMAC", await llaveCurso(db), texto(p)));
}
// Quién es la sesión: { rol: "profe", profe }. null si venció o ya no está en la lista de profesores.
async function quienCurso(db, sesion) {
  const m = /^([A-Za-z0-9_-]{10,400})\.([A-Za-z0-9_-]{20,})$/.exec(String(sesion || ""));
  if (!m || !(await crypto.subtle.verify("HMAC", await llaveCurso(db), deB64url(m[2]), texto(m[1])))) return null;
  let d; try { d = JSON.parse(new TextDecoder().decode(deB64url(m[1]))); } catch (e) { return null; }
  if (!d || d.e < Date.now()) return null;
  const q = await quienDe(db, d);
  if (q && d.s) q.soporte = true;
  if (q) q.sesionDatos = d;
  return q;
}
// Límite de envíos: cada correo, 1 código por minuto y 6 por hora; cada conexión, 15 por hora
async function puedeEnviarCodigo(db, ip, correo) {
  const hora = Date.now() - 3600e3;
  await db.prepare("DELETE FROM envios_codigo WHERE t < ?").bind(hora).run();
  const porIp = await db.prepare("SELECT COUNT(*) AS n FROM envios_codigo WHERE ip = ?").bind(ip).first();
  const porCorreo = await db.prepare("SELECT COUNT(*) AS n, MAX(t) AS ult FROM envios_codigo WHERE correo = ?").bind(correo).first();
  if (porIp.n >= 15 || porCorreo.n >= 6) return "Se enviaron muchos códigos. Espera una hora e inténtalo de nuevo.";
  if (porCorreo.ult && Date.now() - porCorreo.ult < 60e3) return "Ya enviamos un código hace menos de un minuto. Revisa el correo (también la carpeta de spam).";
  return "";
}
// Lo que dice una respuesta, en texto: sin <script> ni <style> (las páginas de error de Google parten con código, y el
// mensaje útil, por ejemplo «Exception: … (línea 40, archivo "Código")», viene después) y sin etiquetas.
const textoRespuesta = (t, n = 200) => String(t || "").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().slice(0, n);
// Por qué falló un script de Google publicado como aplicación web (para el panel y /estado)
const causaScript = (r, resp, cual) => r.status === 0 ? `No se pudo conectar con el script de ${cual}: ${textoRespuesta(resp, 120) || "sin respuesta"}.`
  : r.status === 404 ? `La dirección del script de ${cual} no existe (404): revisa que sea la URL de la aplicación web (termina en /exec) y que esa implementación siga activa.`
  : r.status >= 500 ? `El script de ${cual} se cayó al ejecutarse (error ${r.status} de Google). En script.google.com, ábrelo y mira «Ejecuciones»: ahí sale el error exacto.`
  : `El script de ${cual} no respondió bien (error ${r.status}).`;
// Pide al script de Google (correo/correo.gs) que envíe un correo. Si falla, la causa queda guardada (estado «correo»).
// «exito»: lo que debe responder el script (los tipos nuevos responden otra cosa, para notar un script antiguo).
async function llamarCorreo(db, env, datos, exito = /^\s*ok\s*$/i) {
  const r = await fetch(env.CORREO_URL, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clave: env.CORREO_CLAVE, ...datos }) }).catch((e) => ({ ok: false, status: 0, text: async () => String(e && e.message || e) }));
  const resp = await r.text().catch(() => "");
  if (r.ok && exito.test(resp)) {
    await db.prepare("INSERT INTO estado (k, v) VALUES ('correo', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(JSON.stringify({ ok: true, fecha: new Date().toISOString() })).run();
    return true;
  }
  // Queda anotado para verlo en /estado: «no» = la clave o el dominio no coinciden con el script
  await db.prepare("INSERT INTO estado (k, v) VALUES ('correo', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1").bind(JSON.stringify({
    ok: false, fecha: new Date().toISOString(), estado: r.status,
    respuesta: textoRespuesta(resp),
    causa: /^\s*no\s*$/i.test(resp) ? "El script respondió «no»: CORREO_CLAVE no es igual a la CLAVE del script, o el script publicado es una versión antigua (Implementar → Gestionar implementaciones → Nueva versión)."
      : r.status === 401 || r.status === 403 || /iniciar sesi|sign in|accounts\.google/i.test(resp) ? "Google pidió iniciar sesión: el acceso de la implementación debe ser «Cualquier usuario»."
      : !r.ok ? causaScript(r, resp, "correos")
      : "El script respondió algo inesperado.",
  })).run();
  return false;
}
// Envía un código de 6 dígitos al correo con el script de Google y lo guarda (solo su huella) por 15 minutos.

async function mandarCodigo(db, env, ip, correo, nombre, quien, llave) {
  const espera = await puedeEnviarCodigo(db, ip, correo);
  if (espera) return { error: espera, estado: 429 };
  const codigo = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
  const hash = hexDe(await crypto.subtle.digest("SHA-256", texto(llave + "|" + codigo)));
  if (!(await llamarCorreo(db, env, { tipo: "codigo", para: correo, codigo, nombre, quien, colegio: (await cargarColegio(db)).nombre }))) {
    return { error: "No se pudo enviar el correo con el código. Inténtalo de nuevo en unos minutos.", estado: 502 };
  }
  await db.batch([
    db.prepare("INSERT INTO codigos (correo, hash, vence, intentos) VALUES (?1, ?2, ?3, 0) ON CONFLICT(correo) DO UPDATE SET hash = ?2, vence = ?3, intentos = 0").bind(llave, hash, Date.now() + VIGENCIA_CODIGO),
    db.prepare("INSERT INTO envios_codigo (ip, correo, t) VALUES (?, ?, ?)").bind(ip, correo, Date.now()),
  ]);
  return { ok: true, correo: ocultarCorreo(correo) };
}
// Revisa el código escrito: true si es correcto (y lo borra), o el error. 5 intentos y hay que pedir otro.
async function comprobarCodigo(db, llave, codigo) {
  codigo = String(codigo || "").replace(/\D/g, "");
  const reg = await db.prepare("SELECT hash, vence, intentos FROM codigos WHERE correo = ?").bind(llave).first();
  if (!reg || reg.vence < Date.now() || reg.intentos >= 5) return { error: "El código venció. Pide uno nuevo.", estado: 401 };
  const hash = hexDe(await crypto.subtle.digest("SHA-256", texto(llave + "|" + codigo)));
  if (!(await mismaClave(hash, reg.hash))) {
    await db.prepare("UPDATE codigos SET intentos = intentos + 1 WHERE correo = ?").bind(llave).run();
    return { error: reg.intentos >= 4 ? "Código incorrecto. Pide uno nuevo." : "Código incorrecto. Revísalo e inténtalo otra vez.", estado: 401 };
  }
  await db.prepare("DELETE FROM codigos WHERE correo = ?").bind(llave).run();
  return true;
}
async function entrarProfe(db, ip, correo, clave) {
  const ahora = Date.now(), llave = "curso|" + ip;
  const reg = await db.prepare("SELECT fallos, hasta FROM intentos WHERE ip = ?").bind(llave).first();
  if (reg && reg.hasta > ahora) return { error: `Demasiados intentos. Espera ${Math.ceil((reg.hasta - ahora) / 60000)} minutos e inténtalo de nuevo.`, estado: 429 };
  const p = correo && await db.prepare("SELECT * FROM profesores WHERE correo = ?").bind(correo).first();
  if (p && !p.hash) return { error: "Aún no creas tu contraseña. Toca «Primera vez u olvidé mi contraseña».", estado: 401 };
  const h = await huella(clave, p ? p.sal : "sin-cuenta");
  if (p && clave && await mismaClave(h, p.hash)) {
    await db.prepare("DELETE FROM intentos WHERE ip = ?").bind(llave).run();
    return { sesion: await sesionCurso(db, { r: "p", id: p.correo, v: p.version }, DURACION_PROFE) };
  }
  const fallos = (reg ? reg.fallos : 0) + 1;
  const hasta = fallos >= 5 ? ahora + Math.min(15 * 60000 * 2 ** (fallos - 5), 864e5) : 0;
  await db.prepare("INSERT INTO intentos (ip, fallos, hasta) VALUES (?1, ?2, ?3) ON CONFLICT(ip) DO UPDATE SET fallos = ?2, hasta = ?3").bind(llave, fallos, hasta).run();
  return { error: fallos >= 5 ? "Correo o contraseña incorrectos. Por seguridad, espera 15 minutos antes de volver a intentar." : "Correo o contraseña incorrectos.", estado: 401 };
}
// Revisa una fecha que envía un profesor
function limpiarFecha(f, cursos) {
  const fecha = String(f.fecha || "");
  const fin = String(f.fin || "");
  const curso = String(f.curso || "");
  if (!cursos.includes(curso)) return { error: "No tienes ese curso asignado." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { error: "Elige la fecha." };
  const titulo = String(f.titulo || "").trim().slice(0, 120);
  if (!titulo) return { error: "Escribe un título, por ejemplo «Prueba de Matemática»." };
  const todo = JSON.stringify(f);
  if (PARECE_TOKEN.test(todo)) return { error: "El texto parece incluir una clave. No se guardó." };
  return { curso, fecha, fin: /^\d{4}-\d{2}-\d{2}$/.test(fin) && fin > fecha ? fin : "", hora: String(f.hora || "").trim().slice(0, 30), titulo,
    tipo: TIPOS_FECHA.includes(f.tipo) ? f.tipo : "otro", descripcion: String(f.descripcion || "").trim().slice(0, 800), asignatura: String(f.asignatura || "").trim().slice(0, 80) };
}
const fechasDe = async (db, cursos) => !cursos.length ? [] : (await db.prepare(
  `SELECT id, curso, fecha, fin, hora, titulo, tipo, descripcion, autor, asignatura, correo FROM fechas_curso WHERE curso IN (${cursos.map(() => "?").join(",")}) AND COALESCE(NULLIF(fin, ''), fecha) >= ? ORDER BY fecha, hora LIMIT 500`)
  .bind(...cursos, new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)).all()).results;
// RUT o correo que no está en la lista: máximo 30 por hora desde una misma conexión.
// Frena a quien prueba RUT al azar para encontrar estudiantes (y entrar con la clave inicial).
const TOPE_NO_ENCONTRADO = 30;
async function sinBusquedas(db, ip) {
  const reg = await db.prepare("SELECT fallos, hasta FROM intentos WHERE ip = ?").bind("famnf|" + ip).first();
  return reg && reg.fallos >= TOPE_NO_ENCONTRADO && reg.hasta > Date.now() ? "Demasiados intentos con RUT o correos que no están en la lista. Espera una hora e inténtalo de nuevo." : "";
}
async function noEncontrado(db, ip) {
  const ahora = Date.now(), llave = "famnf|" + ip;
  const reg = await db.prepare("SELECT fallos, hasta FROM intentos WHERE ip = ?").bind(llave).first();
  const fallos = reg && reg.hasta > ahora ? reg.fallos + 1 : 1;
  const hasta = fallos === 1 || fallos >= TOPE_NO_ENCONTRADO ? ahora + 3600e3 : reg.hasta;
  await db.prepare("INSERT INTO intentos (ip, fallos, hasta) VALUES (?1, ?2, ?3) ON CONFLICT(ip) DO UPDATE SET fallos = ?2, hasta = ?3").bind(llave, fallos, hasta).run();
}
const TIPOS_APOYO = ["PACI", "PIE", "Evaluación diferenciada", "Otro apoyo"];
const MEDIDAS_APOYO = ["Más tiempo en las evaluaciones", "Prueba adaptada", "Leerle las instrucciones", "Instrucciones de a una", "Sentarse adelante",
  "Pausas durante la clase", "Apoyo visual (imágenes o esquemas)", "Revisar que anote las tareas"];
const SALA_MAX = 12;
async function idsIntranet(db, ruts) {
  const k = await llaveCurso(db, "intranet"), m = new Map();
  for (const r of ruts) m.set(r, hexDe(await crypto.subtle.sign("HMAC", k, texto(r))).slice(0, 16));
  return m;
}
// Cursos del colegio en el orden de los horarios, más los que estén en las listas y no en los horarios
async function cursosIntranet(db) {
  const hor = (await catalogoPruebas(db).catch(() => [])).map((c) => c.curso);
  const lista = (await db.prepare("SELECT DISTINCT curso FROM estudiantes").all()).results.map((r) => r.curso).filter(Boolean);
  return [...new Set([...hor, ...lista.sort((a, b) => a.localeCompare(b, "es", { numeric: true }))])];
}
async function jefesDe(db, anio) {
  const filas = (await db.prepare("SELECT j.curso, j.correo, j.por, j.t, p.nombre FROM jefaturas j LEFT JOIN profesores p ON p.correo = j.correo WHERE j.anio = ?").bind(anio).all()).results;
  return new Map(filas.map((j) => [j.curso, { correo: j.correo, nombre: j.nombre || j.correo, solo: j.por === j.correo, t: j.t }]));
}
function limpiarApoyo(d) {
  const corto = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const marcados = (l, de) => de.filter((x) => (Array.isArray(l) ? l : []).includes(x));
  const tipos = marcados(d.tipos, TIPOS_APOYO);
  if (!tipos.length) return { error: "Marca al menos un tipo de apoyo.", estado: 400 };
  return {
    tipos, otro: tipos.includes("Otro apoyo") ? corto(d.otro, 60) : "",
    asigs: [...new Set((Array.isArray(d.asigs) ? d.asigs : []).map((x) => corto(x, 80)).filter(Boolean))].slice(0, 25),
    medidas: marcados(d.medidas, MEDIDAS_APOYO),
    clases: String(d.clases == null ? "" : d.clases).replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 800),
    contacto: corto(d.contacto, 120),
  };
}
// Orden de la sala: filas y columnas (de 1 a 12), mesas de a dos o no, y en cada puesto «fila-columna» (desde 0) un estudiante
function limpiarSala(d, rutDe) {
  const filas = Math.round(+d.filas), cols = Math.round(+d.cols);
  if (!(filas >= 1 && filas <= SALA_MAX && cols >= 1 && cols <= SALA_MAX)) return { error: `La sala puede tener de 1 a ${SALA_MAX} filas y de 1 a ${SALA_MAX} columnas.`, estado: 400 };
  const puestos = {}, usados = new Set();
  for (const [k, id] of Object.entries(d.puestos && typeof d.puestos === "object" ? d.puestos : {})) {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(k), rut = rutDe.get(String(id));
    if (!m || +m[1] >= filas || +m[2] >= cols || !rut || usados.has(rut)) continue;
    usados.add(rut); puestos[`${+m[1]}-${+m[2]}`] = rut;
  }
  return { filas, cols, pares: !!d.pares, puestos };
}
async function cuentaIntranet(db, anio, cursos) {
  if (!cursos.length) return { est: new Map(), apo: new Map(), salas: new Set() };
  const m = cursos.map(() => "?").join(",");
  return {
    est: new Map((await db.prepare(`SELECT curso, COUNT(*) AS n FROM estudiantes WHERE curso IN (${m}) GROUP BY curso`).bind(...cursos).all()).results.map((r) => [r.curso, r.n])),
    apo: new Map((await db.prepare(`SELECT e.curso, COUNT(*) AS n FROM apoyos a JOIN estudiantes e ON e.rut = a.rut WHERE e.curso IN (${m}) GROUP BY e.curso`).bind(...cursos).all()).results.map((r) => [r.curso, r.n])),
    salas: new Set((await db.prepare(`SELECT curso FROM salas WHERE anio = ? AND curso IN (${m})`).bind(anio, ...cursos).all()).results.map((r) => r.curso)),
  };
}
// Nombre corto para el plano de la sala («Benjamín Castro») y orden de lista por apellidos. Con coma («Castro Rojas,
// Benjamín Andrés»): apellidos antes de la coma. Si no, y el correo del estudiante sigue la regla
// apellido1.apellido2.primernombre@…, se usa; si no, las dos primeras palabras del nombre.
function nombreLista(nombre, correo) {
  const plano = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const palabras = String(nombre || "").trim().split(/\s+/).filter(Boolean);
  const bonito = (p) => (p === p.toUpperCase() && p !== p.toLowerCase() ? p.charAt(0) + p.slice(1).toLowerCase() : p);
  const coma = String(nombre || "").split(",");
  if (coma.length === 2 && coma[0].trim() && coma[1].trim()) {
    const ap = coma[0].trim().split(/\s+/), no = coma[1].trim().split(/\s+/);
    return { corto: `${bonito(no[0])} ${bonito(ap[0])}`, orden: plano(coma[0] + " " + coma[1]) };
  }
  const m = /^([a-z]+)\.([a-z]+)\.([a-z]+)\d*@/.exec(String(correo || "").toLowerCase());
  if (m) {
    const nom = palabras.find((p) => plano(p) === m[3]), ap = palabras.find((p) => plano(p) === m[1]);
    if (nom && ap && nom !== ap) return { corto: `${bonito(nom)} ${bonito(ap)}`, orden: `${m[1]} ${m[2]} ${m[3]}` };
  }
  return { corto: palabras.slice(0, 2).map(bonito).join(" "), orden: plano(nombre) };
}
// «SEBASTIÁN ARAYA DE LA FUENTE» → «Sebastián Araya de la Fuente» (solo si viene todo en mayúsculas)
const PARTICULAS = new Set(["de", "del", "la", "las", "los", "y", "e", "van", "von", "da", "di", "le"]);
const nombreBonito = (n) => { n = String(n || "").replace(/\s+/g, " ").trim(); return n && n === n.toUpperCase() && n !== n.toLowerCase()
  ? n.toLowerCase().split(" ").map((w, i) => (i && PARTICULAS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ") : n; };
async function estudiantesEnOrden(db, anio, curso) {
  const est = (await db.prepare("SELECT rut, nombre, correo FROM estudiantes WHERE curso = ?").bind(curso).all()).results
    .map((e) => ({ ...e, ...nombreLista(e.nombre, e.correo), nombre: nombreBonito(e.nombre) })).sort((a, b) => a.orden.localeCompare(b.orden, "es"));
  const o = await db.prepare("SELECT datos, por_nombre, t FROM orden_lista WHERE anio = ? AND curso = ?").bind(anio, curso).first().catch(() => null);
  let fijo = null;
  if (o) { try { fijo = JSON.parse(o.datos); } catch (e) { fijo = null; } }
  if (!Array.isArray(fijo) || !fijo.length) return { est, fijado: null };
  const pos = new Map(fijo.map((r, i) => [r, i]));
  const lista = [...est.filter((e) => pos.has(e.rut)).sort((a, b) => pos.get(a.rut) - pos.get(b.rut)), ...est.filter((e) => !pos.has(e.rut)).map((e) => ({ ...e, nuevo: true }))];
  return { est: lista, fijado: { por: o.por_nombre || "", t: o.t } };
}
// Un curso: sus estudiantes (con su código, en orden de lista), los apoyos y el orden de la sala
async function cursoIntranet(db, anio, curso) {
  const { est, fijado } = await estudiantesEnOrden(db, anio, curso);
  const ids = await idsIntranet(db, est.map((e) => e.rut));
  const apoyos = (await db.prepare("SELECT a.rut, a.datos, a.por_nombre, a.t FROM apoyos a JOIN estudiantes e ON e.rut = a.rut WHERE e.curso = ?").bind(curso).all()).results;
  const s = await db.prepare("SELECT datos, por_nombre, t FROM salas WHERE anio = ? AND curso = ?").bind(anio, curso).first();
  let sala = null;
  if (s) {
    const x = JSON.parse(s.datos), puestos = {};
    for (const [k, rut] of Object.entries(x.puestos || {})) if (ids.has(rut)) puestos[k] = ids.get(rut);
    sala = { filas: x.filas, cols: x.cols, pares: !!x.pares, puestos, por: s.por_nombre || "", t: s.t };
  }
  return { anio, curso, ordenFijado: fijado, estudiantes: est.map((e) => ({ id: ids.get(e.rut), nombre: e.nombre || "", corto: e.corto, ...(e.nuevo ? { nuevo: true } : {}) })),
    apoyos: apoyos.map((a) => ({ id: ids.get(a.rut), ...JSON.parse(a.datos), por: a.por_nombre || "", t: a.t })), sala };
}
// Todos los cursos del colegio, con su profesor jefe y si ya tienen el orden de la lista fijado (para quien puede cambiarlo en todos)
async function cursosConOrden(db, anio, jefes) {
  const fij = new Set((await db.prepare("SELECT curso FROM orden_lista WHERE anio = ?").bind(anio).all()).results.map((r) => r.curso));
  return (await cursosIntranet(db)).map((c) => ({ curso: c, fijado: fij.has(c), jefeNombre: jefes.has(c) ? jefes.get(c).nombre : "" }));
}
async function intranetProfe(db, q, ruta, d) {
  if (q.rol !== "profe") return { error: "La intranet es solo para profesores.", estado: 403 };
  const p = q.profe, anio = await anioLista(db), jefes = await jefesDe(db, anio);
  const cursos = [...new Set([...p.cursos, ...[...jefes].filter(([, j]) => j.correo === p.correo).map(([c]) => c)])];
  // ¿Puede cambiar el orden de la lista de cualquier curso? Las cuentas con «Administración» (si el módulo está activo)
  let ordenTodosV = null;
  const ordenTodos = async () => {
    if (ordenTodosV === null) ordenTodosV = !!p.admin && (await moduloActivo(db, "ordenLista"));
    return ordenTodosV;
  };
  if (ruta === "/curso/intranet") {
    const c = await cuentaIntranet(db, anio, cursos);
    // Se entra una sola vez: si la sesión tiene más de una semana, va una nueva (la del PIN es corta y no se renueva)
    const d0 = q.sesionDatos || {}, dv = await db.prepare("SELECT version FROM profesores WHERE correo = ?").bind(p.correo).first();
    const nueva = !q.soporte && !d0.pin && d0.e && d0.e - Date.now() < DURACION_PROFE - 7 * 864e5 && dv
      ? { nuevaSesion: await sesionCurso(db, { r: "p", id: p.correo, v: dv.version }, DURACION_PROFE) } : {};
    // Para el menú: los módulos que el colegio tiene activos
    const mo = (await cargarColegio(db)).modulos, act = (k) => !!mo[k];
    const aj = await cargarAjustes(db);
    return { ...nueva, anio, nombre: p.nombre || "", correo: p.correo, admin: !!p.admin, notas: act("notas"), graficos: false, menu: true, anotaciones: act("anotaciones"),
      clases: false, agenda: act("agenda"), informes: false, entrevistas: act("entrevistas"), alertas: false, ordenLista: act("ordenLista"), libro: act("notas") && act("libro"), observaciones: false, notasAnio: act("notas") && act("notasAnio"), extensiones: false, borradores: act("borradores"),
      ...((await ordenTodos()) ? { ordenTodos: true, cursosOrden: await cursosConOrden(db, anio, jefes) } : {}), anioClases: { inicio: aj.inicioClases, fin: aj.finClases, invInicio: aj.invInicio, invFin: aj.invFin },
      app: {}, tipos: TIPOS_APOYO, medidas: MEDIDAS_APOYO, salaMax: SALA_MAX,
      cursos: cursos.map((x) => { const j = jefes.get(x), a = (p.asignaturas || {})[x];
        return { curso: x, jefe: !!j && j.correo === p.correo, jefeNombre: j ? j.nombre : "", hago: p.cursos.includes(x), asigs: Array.isArray(a) ? a : [], estudiantes: c.est.get(x) || 0, apoyos: c.apo.get(x) || 0, sala: c.salas.has(x) }; }) };
  }
  const curso = String(d.curso || "");
  // Orden de la lista de cualquier curso (aunque no haga clases ahí): solo la lista, sin apoyos ni sala
  if (ruta === "/curso/intranet/orden/ver" || (ruta === "/curso/intranet/orden" && !cursos.includes(curso))) {
    if (!(await ordenTodos())) return { error: "No tienes permiso para cambiar el orden de la lista de ese curso.", estado: 403 };
    if (!(await cursosIntranet(db)).includes(curso)) return { error: "Ese curso no está en la lista del colegio.", estado: 404 };
    const j = jefes.get(curso);
    if (ruta === "/curso/intranet/orden/ver") {
      const { est, fijado } = await estudiantesEnOrden(db, anio, curso), ids = await idsIntranet(db, est.map((e) => e.rut));
      return { anio, curso, ordenFijado: fijado, jefeNombre: j ? j.nombre : "", jefe: !!j && j.correo === p.correo, puedeOrdenar: !q.soporte,
        estudiantes: est.map((e) => ({ id: ids.get(e.rut), nombre: e.nombre || "", ...(e.nuevo ? { nuevo: true } : {}) })) };
    }
    if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
    return guardarOrdenLista(db, anio, curso, d, p.correo, p.nombre || p.correo);
  }
  if (!cursos.includes(curso)) return { error: "Ese curso no está entre los tuyos.", estado: 403 };
  const jefe = jefes.get(curso), soyJefe = !!jefe && jefe.correo === p.correo;
  if (ruta === "/curso/intranet/curso") return { ...(await cursoIntranet(db, anio, curso)), jefe: soyJefe, jefeNombre: jefe ? jefe.nombre : "", puedeMarcarse: !jefe && p.cursos.includes(curso),
    puedeOrdenar: !q.soporte && (soyJefe || (await ordenTodos())) };
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  // Marcarse como profesor jefe de un curso que aún no tiene (la administración lo puede cambiar), o dejar de serlo
  if (ruta === "/curso/intranet/jefe") {
    if (d.dejar) {
      if (!soyJefe) return { error: "No eres profesor/a jefe de ese curso.", estado: 400 };
      await db.prepare("DELETE FROM jefaturas WHERE anio = ? AND curso = ? AND correo = ?").bind(anio, curso, p.correo).run();
      return { ok: true };
    }
    if (jefe) return { error: soyJefe ? "Ya eres profesor/a jefe de este curso." : `${curso} ya tiene profesor/a jefe (${jefe.nombre}). Si no corresponde, pide a la administración del colegio que lo cambie.`, estado: 409 };
    if (!p.cursos.includes(curso)) return { error: "Ese curso no está entre los tuyos.", estado: 403 };
    await db.prepare("INSERT OR IGNORE INTO jefaturas (anio, curso, correo, por, t) VALUES (?, ?, ?, ?, ?)").bind(anio, curso, p.correo, p.correo, Date.now()).run();
    const ahora = await db.prepare("SELECT correo FROM jefaturas WHERE anio = ? AND curso = ?").bind(anio, curso).first();
    return ahora && ahora.correo === p.correo ? { ok: true } : { error: "Otra persona se marcó recién como profesor/a jefe de este curso.", estado: 409 };
  }
  if (!soyJefe && !(ruta === "/curso/intranet/orden" && (await ordenTodos()))) return { error: "Solo el profesor o la profesora jefe del curso puede cambiar esto.", estado: 403 };
  const ruts = (await db.prepare("SELECT rut FROM estudiantes WHERE curso = ?").bind(curso).all()).results.map((r) => r.rut);
  const rutDe = new Map([...(await idsIntranet(db, ruts))].map(([r, i]) => [i, r]));
  const t = Date.now();
  if (ruta === "/curso/intranet/apoyo" || ruta === "/curso/intranet/apoyo/borrar") {
    const rut = rutDe.get(String(d.id || ""));
    if (!rut) return { error: "Ese estudiante ya no está en el curso. Actualiza la página.", estado: 404 };
    const antes = await db.prepare("SELECT * FROM apoyos WHERE rut = ?").bind(rut).first();
    await guardarAntes(db, "apoyos", rut, curso, ruta.endsWith("/borrar") ? "borrar" : "cambiar", antes, p.correo);
    if (ruta === "/curso/intranet/apoyo/borrar") { await db.prepare("DELETE FROM apoyos WHERE rut = ?").bind(rut).run(); return { ok: true }; }
    const datos = limpiarApoyo(d);
    if (datos.error) return datos;
    await db.prepare("INSERT INTO apoyos (rut, datos, por, por_nombre, t) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(rut) DO UPDATE SET datos = ?2, por = ?3, por_nombre = ?4, t = ?5")
      .bind(rut, JSON.stringify(datos), p.correo, p.nombre || p.correo, t).run();
    return { ok: true, t };
  }
  if (ruta === "/curso/intranet/sala") {
    await guardarAntes(db, "salas", anio + "|" + curso, curso, d.borrar ? "borrar" : "cambiar", await db.prepare("SELECT * FROM salas WHERE anio = ? AND curso = ?").bind(anio, curso).first(), p.correo);
    if (d.borrar) { await db.prepare("DELETE FROM salas WHERE anio = ? AND curso = ?").bind(anio, curso).run(); return { ok: true }; }
    const s = limpiarSala(d, rutDe);
    if (s.error) return s;
    await db.prepare("INSERT INTO salas (anio, curso, datos, por, por_nombre, t) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(anio, curso) DO UPDATE SET datos = ?3, por = ?4, por_nombre = ?5, t = ?6")
      .bind(anio, curso, JSON.stringify(s), p.correo, p.nombre || p.correo, t).run();
    return { ok: true, t, ubicados: Object.keys(s.puestos).length };
  }
  if (ruta === "/curso/intranet/orden") {
    if (!(await moduloActivo(db, "ordenLista"))) return { error: "El orden de la lista no está activo en tu colegio.", estado: 403 };
    return guardarOrdenLista(db, anio, curso, d, p.correo, p.nombre || p.correo);
  }
  return { error: "No encontrado", estado: 404 };
}
// Guarda el orden de la lista (d.orden = códigos de la intranet, en orden) o vuelve al orden por apellido (d.alfabetico)
async function guardarOrdenLista(db, anio, curso, d, correo, nombre) {
  const antes = await db.prepare("SELECT * FROM orden_lista WHERE anio = ? AND curso = ?").bind(anio, curso).first();
  await guardarAntes(db, "orden_lista", anio + "|" + curso, curso, d.alfabetico ? "borrar" : "cambiar", antes, correo);
  if (d.alfabetico) { await db.prepare("DELETE FROM orden_lista WHERE anio = ? AND curso = ?").bind(anio, curso).run(); return { ok: true }; }
  const est = (await db.prepare("SELECT rut FROM estudiantes WHERE curso = ?").bind(curso).all()).results.map((r) => r.rut);
  const ids = await idsIntranet(db, est), rutDe = new Map([...ids].map(([r, i]) => [i, r]));
  const orden = [...new Set((Array.isArray(d.orden) ? d.orden : []).map((i) => rutDe.get(String(i))).filter(Boolean))];
  if (!orden.length) return { error: "Falta el orden de la lista.", estado: 400 };
  // Los que no vinieron (por ejemplo, alguien que se agregó mientras tanto) quedan al final
  const t = Date.now();
  await db.prepare("INSERT INTO orden_lista (anio, curso, datos, por, por_nombre, t) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(anio, curso) DO UPDATE SET datos = ?3, por = ?4, por_nombre = ?5, t = ?6")
    .bind(anio, curso, JSON.stringify(orden), correo, nombre, t).run();
  return { ok: true, t, fijados: orden.length };
}
async function guardarAntes(db, tabla, clave, curso, accion, fila, correo) {
  if (!fila) return;
  await db.prepare("INSERT INTO historial_docente (tabla, clave, curso, accion, datos, correo, t) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(tabla, String(clave), curso || "", accion, JSON.stringify(fila), correo || "", Date.now()).run().catch(() => null);
}
const PARTES_FIJAS = [
  ["apoyos", "SELECT * FROM apoyos"], ["salas", "SELECT * FROM salas"], ["orden_lista", "SELECT * FROM orden_lista"], ["jefaturas", "SELECT * FROM jefaturas"], ["anotaciones", "SELECT * FROM anotaciones"],
  ["fechas", "SELECT * FROM fechas_curso"], ["profesores", "SELECT correo, nombre, cursos, asignaturas FROM profesores"], ["entrevistas", "SELECT * FROM entrevistas"],
];
async function respaldoDiario(db, cuando) {
  const t = new Date(cuando || Date.now());
  const hora = +new Intl.DateTimeFormat("en", { timeZone: "America/Santiago", hour: "numeric", hourCycle: "h23" }).format(t);
  if (hora !== 3) return 0;
  const dia = new Intl.DateTimeFormat("sv", { timeZone: "America/Santiago" }).format(t);
  const e = (await leerEstado(db, "respaldo_diario")) || {};
  if (e.dia === dia && e.listo) return 0;
  const hechas = new Set(e.dia === dia ? e.hechas || [] : []);
  const cursos = (await db.prepare("SELECT DISTINCT curso FROM evaluaciones").all()).results.map((r) => r.curso);
  const partes = [...PARTES_FIJAS.map(([k]) => k), ...cursos.map((c) => "evaluaciones|" + c)].filter((k) => !hechas.has(k));
  // Pocas partes por minuto (el plan gratis limita las conexiones por vez); el resto, en los minutos siguientes
  for (const k of partes.slice(0, 6)) {
    const fija = PARTES_FIJAS.find(([x]) => x === k);
    const filas = fija ? (await db.prepare(fija[1]).all()).results
      : (await db.prepare("SELECT * FROM evaluaciones WHERE curso = ?").bind(k.slice(13)).all()).results;
    await db.prepare("INSERT INTO respaldo_diario (dia, parte, datos, t) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(dia, parte) DO UPDATE SET datos = ?3, t = ?4")
      .bind(dia, k, JSON.stringify(filas), Date.now()).run();
    hechas.add(k);
  }
  const listo = partes.length <= 6;
  if (listo) await db.prepare("DELETE FROM respaldo_diario WHERE dia < ?").bind(new Intl.DateTimeFormat("sv", { timeZone: "America/Santiago" }).format(new Date(t.getTime() - 30 * 864e5))).run();
  await db.prepare("INSERT INTO estado (k, v) VALUES ('respaldo_diario', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1")
    .bind(JSON.stringify({ dia, listo, hechas: [...hechas], t: Date.now() })).run();
  return Math.min(partes.length, 6);
}
const TIPOS_EVALUACION = ["Prueba", "Guía", "Trabajo", "Control", "Disertación", "Tarea", "Otra"];
// Notas de proceso y de producto: la intranet muestra cada grupo con su promedio
const GRUPOS_EVALUACION = ["proceso", "producto"];
// 1° o 2° semestre: el que eligió el profesor; si no, según la fecha (o el día en que se guardó) y «Ajustes»
const semestreDeFecha = (iso) => (String(iso || "").slice(5, 10) >= AJUSTES.segundoSemestre ? "2" : "1");
const semestreDe = (e) => (["1", "2"].includes(e.semestre) ? e.semestre : semestreDeFecha(e.fecha || new Date((e.t || Date.now()) - 3 * 3600e3).toISOString().slice(0, 10)));
const GRAVEDAD_ANOT = { leve: "Falta leve", grave: "Falta grave", gravisima: "Falta gravísima" };
const cuandoChile = (t) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(t));
// Un profesor anota a un estudiante de un curso donde hace clases (o es jefe), con las faltas del reglamento del colegio.
// Leves: solo quedan registradas (el autor las puede borrar el mismo día). Graves y gravísimas: correo a quienes el
// colegio anotó en «A quién avisar» (por ejemplo, Convivencia Escolar o Inspectoría). No se borran.
async function anotacionesProfe(db, env, q, ruta, d) {
  if (q.rol !== "profe") return { error: "Solo para profesores.", estado: 403 };
  const p = q.profe, curso = String(d.curso || "");
  const jefe = (await jefesDe(db, await anioLista(db))).get(curso), soyJefe = !!jefe && jefe.correo === p.correo;
  if (!soyJefe && !p.cursos.includes(curso)) return { error: "Ese curso no está entre los tuyos.", estado: 403 };
  const anio = anioEscolar(), col = await cargarColegio(db), faltas = await leerFaltas(db);
  const { est } = await estudiantesEnOrden(db, await anioLista(db), curso);
  const ids = await idsIntranet(db, est.map((e) => e.rut)), rutDe = new Map(est.map((e) => [ids.get(e.rut), e]));
  const datos = async (extra) => {
    const filas = (await db.prepare("SELECT id, rut, gravedad, codigo, asignatura, autor, autor_nombre, t, avisos, falta FROM anotaciones WHERE anio = ? AND curso = ? ORDER BY t DESC").bind(anio, curso).all()).results;
    const hoy = hoyChile(), diaDe = (t) => new Intl.DateTimeFormat("sv", { timeZone: "America/Santiago" }).format(new Date(t));
    return { anio, curso, jefe: soyJefe, faltas, avisoApo: false, encargado: col.encargado, reglamento: col.reglamento, conAviso: col.avisar.length > 0,
      estudiantes: est.map((e) => ({ id: ids.get(e.rut), nombre: e.nombre || "", corto: e.corto, apo: false })),
      anotaciones: filas.filter((a) => ids.has(a.rut)).map((a) => { const av = a.avisos ? JSON.parse(a.avisos) : {}, f = a.falta ? JSON.parse(a.falta) : {};
        return { id: a.id, est: ids.get(a.rut), g: a.gravedad, c: a.codigo, corto: f.corto || "", asig: a.asignatura || "", autor: a.autor_nombre || a.autor, mio: a.autor === p.correo, t: a.t,
          insp: av.insp || 0, apo: "", borrable: a.autor === p.correo && a.gravedad === "leve" && diaDe(a.t) === hoy && !q.soporte }; }), ...(extra || {}) };
  };
  if (ruta === "/curso/anotaciones") return datos();
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  if (ruta === "/curso/anotaciones/borrar") {
    const a = await db.prepare("SELECT id, autor, gravedad, t FROM anotaciones WHERE id = ? AND anio = ? AND curso = ?").bind(+d.aid || 0, anio, curso).first();
    if (!a) return { error: "Esa anotación ya no está.", estado: 404 };
    if (a.autor !== p.correo) return { error: "Solo quien la anotó puede borrarla.", estado: 403 };
    if (a.gravedad !== "leve") return { error: `Las faltas graves y gravísimas ya se avisaron: si fue un error, avísale a ${col.encargado}.`, estado: 400 };
    if (new Intl.DateTimeFormat("sv", { timeZone: "America/Santiago" }).format(new Date(a.t)) !== hoyChile()) return { error: "Solo se puede borrar el mismo día en que se anotó.", estado: 400 };
    await guardarAntes(db, "anotaciones", a.id, curso, "borrar", await db.prepare("SELECT * FROM anotaciones WHERE id = ?").bind(a.id).first(), p.correo);
    await db.prepare("DELETE FROM anotaciones WHERE id = ?").bind(a.id).run();
    return datos({ borrada: a.id });
  }
  // Guardar
  const e = rutDe.get(String(d.id || ""));
  if (!e) return { error: "Ese estudiante no está en la lista del curso.", estado: 404 };
  const falta = faltas.find((f) => f.c === String(d.codigo || ""));
  if (!falta) return { error: "Elige una falta de la lista.", estado: 400 };
  const asig = String(d.asignatura || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const nota = falta.g === "leve" ? "" : String(d.nota || "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 500);
  if (PARECE_TOKEN.test(nota)) return { error: "El texto parece incluir una clave. No se guardó.", estado: 400 };
  const ahora = Date.now();
  // Por si se toca dos veces: la misma falta al mismo estudiante por el mismo profesor, una vez por minuto
  if (await db.prepare("SELECT id FROM anotaciones WHERE rut = ? AND codigo = ? AND autor = ? AND t > ?").bind(e.rut, falta.c, p.correo, ahora - 60e3).first())
    return { error: `Ya anotaste «${falta.corto}» a ${e.corto} hace un momento.`, estado: 409 };
  const r = await db.prepare("INSERT INTO anotaciones (anio, rut, curso, gravedad, codigo, asignatura, nota, autor, autor_nombre, t, falta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(anio, e.rut, curso, falta.g, falta.c, asig || null, nota || null, p.correo, p.nombre || p.correo, ahora, JSON.stringify({ corto: falta.corto, texto: falta.texto })).first();
  const avisos = {};
  if (falta.g !== "leve") {
    const autor = nombreBonito(p.nombre || p.correo), quienEs = `${autor}${asig ? ` (${asig})` : ""}`;
    const asunto = `${GRAVEDAD_ANOT[falta.g]}: ${e.nombre} (${curso})`;
    const cuerpo = `Hola:\n\n${quienEs} registró en la intranet docente una anotación por ${GRAVEDAD_ANOT[falta.g].toLowerCase()}.\n\n`
      + `Estudiante: ${e.nombre} (${curso})\nFalta: ${falta.c} · ${falta.texto}\n${asig ? `Asignatura: ${asig}\n` : ""}Cuándo: ${cuandoChile(ahora)}\n`
      + (nota ? `Lo que anotó: «${nota}»\n` : "") + `\nSegún el ${col.reglamento}, corresponde seguir el procedimiento para este tipo de falta.\n\nSi respondes este correo, le llega a ${autor}.\n\n${col.nombre} · Intranet docente`;
    let n = 0;
    if (env.CORREO_URL && env.CORREO_CLAVE) for (const c of col.avisar.slice(0, 6)) if (await llamarCorreo(db, env, { tipo: "mensaje", para: c, asunto: asunto.slice(0, 150), cuerpo, responder: p.correo, colegio: col.nombre })) n++;
    avisos.insp = n;
    if (!col.avisar.length) avisos.sinInsp = true;
    await db.prepare("UPDATE anotaciones SET avisos = ? WHERE id = ?").bind(JSON.stringify({ insp: n }), r.id).run();
  }
  return datos({ nueva: r.id, avisos });
}
const MOTIVOS_ENTREVISTA = ["Rendimiento académico", "Asistencia o atrasos", "Conducta o convivencia", "Bienestar socioemocional", "La pidió el apoderado", "Seguimiento de acuerdos", "Otro motivo"];
const CON_ENTREVISTA = { apoderado: "Apoderado/a", estudiante: "Estudiante", ambos: "Estudiante y apoderado/a", otro: "Otra persona" };
// Los cursos de un profesor en la intranet (donde hace clases o es jefe) y de cuáles es jefe
async function cursosDelProfe(db, p) {
  const jefes = await jefesDe(db, await anioLista(db));
  const jefe = new Set([...jefes].filter(([, j]) => j.correo === p.correo).map(([c]) => c));
  return { cursos: [...new Set([...p.cursos, ...jefe])], jefe };
}
async function entrevistasProfe(db, q, ruta, d) {
  if (q.rol !== "profe") return { error: "Solo para profesores.", estado: 403 };
  const p = q.profe, anio = anioEscolar(), { cursos, jefe } = await cursosDelProfe(db, p);
  const lista = async (extra) => {
    const jc = [...jefe];
    const filas = (await db.prepare(`SELECT * FROM entrevistas WHERE anio = ? AND (autor = ?${jc.length ? ` OR curso IN (${jc.map(() => "?").join(",")})` : ""}) ORDER BY fecha DESC, t DESC LIMIT 400`)
      .bind(anio, p.correo, ...jc).all()).results;
    const ids = await idsIntranet(db, [...new Set(filas.map((f) => f.rut))]);
    return { anio, motivos: MOTIVOS_ENTREVISTA, con: CON_ENTREVISTA, jefe: jc,
      entrevistas: filas.map((f) => ({ id: f.id, est: ids.get(f.rut), nombre: f.nombre || "", curso: f.curso, fecha: f.fecha, hora: f.hora || "", con: f.con, asistentes: f.asistentes || "",
        motivo: f.motivo, temas: f.temas || "", acuerdos: JSON.parse(f.acuerdos || "[]"), autor: f.autor_nombre || f.autor, mio: f.autor === p.correo && !q.soporte, t: f.t, creada: f.creada })), ...(extra || {}) };
  };
  if (ruta === "/curso/entrevistas") return lista();
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  const previa = d.id ? await db.prepare("SELECT * FROM entrevistas WHERE id = ? AND anio = ?").bind(+d.id || 0, anio).first() : null;
  if (d.id && !previa) return { error: "Esa entrevista ya no está. Actualiza la página.", estado: 404 };
  if (previa && previa.autor !== p.correo) return { error: "Solo quien registró la entrevista puede cambiarla.", estado: 403 };
  if (ruta === "/curso/entrevistas/borrar") {
    if (!previa) return { error: "Falta la entrevista.", estado: 400 };
    await guardarAntes(db, "entrevistas", previa.id, previa.curso, "borrar", previa, p.correo);
    await db.prepare("DELETE FROM entrevistas WHERE id = ?").bind(previa.id).run();
    return lista({ borrada: previa.id });
  }
  // Marcar un acuerdo como cumplido (o no)
  if (ruta === "/curso/entrevistas/acuerdo") {
    if (!previa) return { error: "Falta la entrevista.", estado: 400 };
    const ac = JSON.parse(previa.acuerdos || "[]"), i = +d.i;
    if (!Number.isInteger(i) || !ac[i]) return { error: "Ese acuerdo ya no está.", estado: 404 };
    ac[i].hecho = !!d.hecho;
    await db.prepare("UPDATE entrevistas SET acuerdos = ?, t = ? WHERE id = ?").bind(JSON.stringify(ac), Date.now(), previa.id).run();
    return lista();
  }
  // Guardar (nueva o cambio)
  const x = d.entrevista || {}, curso = String(x.curso || "");
  if (!cursos.includes(curso)) return { error: "Ese curso no está entre los tuyos.", estado: 403 };
  const est = (await db.prepare("SELECT rut, nombre FROM estudiantes WHERE curso = ?").bind(curso).all()).results;
  const ids = await idsIntranet(db, est.map((e) => e.rut));
  let e = est.find((y) => ids.get(y.rut) === String(x.est || ""));
  // Al cambiar una entrevista de un estudiante que ya no está en la lista del curso, se conserva
  if (!e && previa && previa.curso === curso && String(x.est || "") === "") e = { rut: previa.rut, nombre: previa.nombre };
  if (!e) return { error: "Elige al estudiante de la lista del curso.", estado: 400 };
  const corto = (v, n) => String(v == null ? "" : v).replace(/[ \t]+/g, " ").trim().slice(0, n);
  const largo = (v, n) => String(v == null ? "" : v).replace(/[ \t]+/g, " ").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
  const fecha = String(x.fecha || ""), hora = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(x.hora || "")) ? String(x.hora) : "";
  const fechaOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T12:00:00Z")) && new Date(v + "T12:00:00Z").toISOString().slice(0, 10) === v;
  if (!fechaOk(fecha) || Math.abs(+fecha.slice(0, 4) - anio) > 1) return { error: "Revisa la fecha de la entrevista.", estado: 400 };
  const con = CON_ENTREVISTA[x.con] ? x.con : "", motivo = MOTIVOS_ENTREVISTA.includes(x.motivo) ? x.motivo : "";
  if (!con) return { error: "Elige con quién fue la entrevista.", estado: 400 };
  if (!motivo) return { error: "Elige el motivo de la entrevista.", estado: 400 };
  const asistentes = corto(x.asistentes, 160), temas = largo(x.temas, 3000);
  const acuerdos = (Array.isArray(x.acuerdos) ? x.acuerdos : []).slice(0, 12).map((a) => ({ t: largo(a && a.t, 400), f: fechaOk(String((a && a.f) || "")) ? String(a.f) : "", hecho: !!(a && a.hecho) })).filter((a) => a.t);
  if (!temas && !acuerdos.length) return { error: "Escribe lo que se conversó o al menos un acuerdo.", estado: 400 };
  if ([asistentes, temas, ...acuerdos.map((a) => a.t)].some((v) => PARECE_TOKEN.test(v))) return { error: "El texto parece incluir una clave. No se guardó.", estado: 400 };
  const ahora = Date.now(), nombre = nombreBonito(e.nombre || "");
  if (previa) {
    await guardarAntes(db, "entrevistas", previa.id, previa.curso, "cambiar", previa, p.correo);
    await db.prepare("UPDATE entrevistas SET rut = ?, nombre = ?, curso = ?, fecha = ?, hora = ?, con = ?, asistentes = ?, motivo = ?, temas = ?, acuerdos = ?, autor_nombre = ?, t = ? WHERE id = ?")
      .bind(e.rut, nombre, curso, fecha, hora, con, asistentes, motivo, temas, JSON.stringify(acuerdos), p.nombre || p.correo, ahora, previa.id).run();
    return lista({ guardada: previa.id });
  }
  // Por si se toca dos veces «Guardar»
  if (await db.prepare("SELECT id FROM entrevistas WHERE rut = ? AND autor = ? AND fecha = ? AND creada > ?").bind(e.rut, p.correo, fecha, ahora - 60e3).first())
    return { error: "Ya guardaste una entrevista de este estudiante hace un momento.", estado: 409 };
  const r = await db.prepare("INSERT INTO entrevistas (anio, rut, nombre, curso, fecha, hora, con, asistentes, motivo, temas, acuerdos, autor, autor_nombre, t, creada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(anio, e.rut, nombre, curso, fecha, hora, con, asistentes, motivo, temas, JSON.stringify(acuerdos), p.correo, p.nombre || p.correo, ahora, ahora).first();
  return lista({ guardada: r.id });
}
// «6,5», «6.5», «65» o «7» → "6.5" / "7.0"; vacío → ""; otra cosa → null
function notaEvaluacion(v) {
  const x0 = String(v == null ? "" : v).trim().replace(",", ".");
  if (!x0) return "";
  if (!/^\d{1,2}(\.\d)?$/.test(x0)) return null;
  let x = parseFloat(x0);
  if (x >= 10 && x <= 70 && !x0.includes(".")) x /= 10;
  return x >= 1 && x <= 7 ? (Math.round(x * 10) / 10).toFixed(1) : null;
}
// Peso del proceso en los trabajos en dos partes: «Ajustes» (por defecto 40 %; el producto, el resto)
const notaFinalTrabajo = (pr, po) => { const w = AJUSTES.pesoProceso / 100; return (Math.round((w * +pr + (1 - w) * +po) * 10 + 1e-9) / 10).toFixed(1); };
async function evaluacionesProfe(db, q, ruta, d) {
  if (q.rol !== "profe") return { error: "Solo para profesores.", estado: 403 };
  const p = q.profe, anio = await anioLista(db), curso = String(d.curso || "");
  // Desde «Notas de todos los cursos» (cuentas con «Administración»): cualquier curso y asignatura. Lo que cambia ahí
  // conserva el profesor que anotó la evaluación y queda «por Administración del colegio».
  const panel = !!q.panel;
  const jefe = (await jefesDe(db, anio)).get(curso), soyJefe = !panel && !!jefe && jefe.correo === p.correo;
  const hago = panel || p.cursos.includes(curso);
  if (!hago && !soyJefe) return { error: "Ese curso no está entre los tuyos.", estado: 403 };
  const catalogo = ((await catalogoPruebas(db).catch(() => [])).find((c) => c.curso === curso) || { asignaturas: [] }).asignaturas.map((a) => a.nombre);
  const marcadas = p.asignaturas[curso];
  const todas = hago && (!Array.isArray(marcadas) || !marcadas.length || marcadas.includes("*"));
  const mias = !hago ? [] : panel ? [...new Set([...catalogo, ...(await db.prepare("SELECT DISTINCT asignatura FROM evaluaciones WHERE anio = ? AND curso = ?").bind(anio, curso).all()).results.map((r) => r.asignatura)])].sort((a, b) => a.localeCompare(b, "es"))
    : todas ? catalogo : marcadas.filter((a) => a !== "*");
  const puede = (a) => panel || (hago && (todas || mias.includes(a)));
  // Quién queda como autor: el profesor; desde el panel, el que ya la tenía (o nadie si la crea el panel)
  const autorDe = (fila) => (panel ? (fila && fila.correo) || "" : p.correo);
  const est = (await db.prepare("SELECT rut FROM estudiantes WHERE curso = ?").bind(curso).all()).results.map((r) => r.rut);
  const ids = await idsIntranet(db, est), rutDe = new Map([...ids].map(([r, i]) => [i, r]));
  if (ruta === "/curso/evaluaciones") {
    const leer = async () => (await db.prepare("SELECT * FROM evaluaciones WHERE anio = ? AND curso = ? ORDER BY COALESCE(fecha, '') DESC, t DESC").bind(anio, curso).all()).results;
    const filas = await leer();
    const vistas = filas.filter((e) => soyJefe || puede(e.asignatura));
    return { anio, curso, tipos: TIPOS_EVALUACION, asignaturas: mias, jefe: soyJefe, pesoProceso: AJUSTES.pesoProceso, segundoSemestre: AJUSTES.segundoSemestre, avisos: false,
      evaluaciones: vistas.map((e) => {
        const n = JSON.parse(e.notas || "{}"), notas = {};
        for (const [rut, v] of Object.entries(n)) if (ids.has(rut)) notas[ids.get(rut)] = v;
        // Trabajos en dos partes: { código: [proceso, producto] }
        const pa = e.partes ? JSON.parse(e.partes) : null, partes = pa ? {} : null;
        if (pa) for (const [rut, v] of Object.entries(pa)) if (ids.has(rut)) partes[ids.get(rut)] = v;
        return { id: e.id, asignatura: e.asignatura, tipo: e.tipo, titulo: e.titulo, fecha: e.fecha || "", grupo: GRUPOS_EVALUACION.includes(e.grupo) ? e.grupo : "", semestre: semestreDe(e), creada: +e.creada || e.t, notas, partes, por: e.por_nombre || "", t: e.t, puede: puede(e.asignatura) && !q.soporte,
        };
      }) };
  }
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  // Versiones anteriores de una evaluación (o las borradas, sin «id»), y recuperar una
  if (ruta === "/curso/evaluaciones/versiones") {
    const filas = (await db.prepare(`SELECT id, clave, accion, datos, correo, t FROM historial_docente WHERE tabla = 'evaluaciones' AND curso = ? ${d.id ? "AND clave = ?" : "AND accion = 'borrar'"} ORDER BY t DESC LIMIT 30`)
      .bind(...(d.id ? [curso, String(d.id)] : [curso])).all()).results;
    const vivas = new Set((await db.prepare("SELECT id FROM evaluaciones WHERE anio = ? AND curso = ?").bind(anio, curso).all()).results.map((r) => r.id));
    return { versiones: filas.map((h) => ({ h: h.id, d: JSON.parse(h.datos), accion: h.accion, t: h.t })).filter((x) => puede(x.d.asignatura) && (d.id || !vivas.has(x.d.id)))
      .map((x) => ({ h: x.h, t: x.t, accion: x.accion, tipo: x.d.tipo, titulo: x.d.titulo, asignatura: x.d.asignatura, fecha: x.d.fecha || "", guardada: x.d.t, por: x.d.por_nombre || "",
        conNota: Object.keys(JSON.parse(x.d.notas || "{}")).filter((r) => ids.has(r)).length })) };
  }
  if (ruta === "/curso/evaluaciones/recuperar") {
    const h = await db.prepare("SELECT datos FROM historial_docente WHERE id = ? AND tabla = 'evaluaciones' AND curso = ?").bind(+d.h || 0, curso).first();
    if (!h) return { error: "Esa versión ya no está guardada.", estado: 404 };
    const x = JSON.parse(h.datos);
    if (x.anio !== anio || !puede(x.asignatura)) return { error: "Esa evaluación es de una asignatura que no haces en este curso.", estado: 403 };
    const ahora = await db.prepare("SELECT * FROM evaluaciones WHERE id = ?").bind(x.id).first();
    await guardarAntes(db, "evaluaciones", x.id, curso, "cambiar", ahora, p.correo || "panel");
    await db.prepare("INSERT INTO evaluaciones (id, anio, curso, asignatura, tipo, titulo, fecha, notas, partes, correo, por_nombre, t, grupo, semestre, creada) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?12, ?9, ?10, ?11, ?13, ?14, ?15) ON CONFLICT(id) DO UPDATE SET asignatura = ?4, tipo = ?5, titulo = ?6, fecha = ?7, notas = ?8, partes = ?12, correo = ?9, por_nombre = ?10, t = ?11, grupo = ?13, semestre = ?14, creada = ?15")
      .bind(x.id, anio, curso, x.asignatura, x.tipo, x.titulo, x.fecha || "", x.notas || "{}", autorDe(ahora || x), p.nombre || p.correo, Date.now(), x.partes || null, x.grupo || null, x.semestre || null, x.creada || x.t || null).run();
    return { ok: true, id: x.id };
  }
  const previa = d.id ? await db.prepare("SELECT * FROM evaluaciones WHERE id = ? AND anio = ? AND curso = ?").bind(String(d.id), anio, curso).first() : null;
  if (d.id && !previa) return { error: "Esa evaluación ya no existe. Actualiza la página.", estado: 404 };
  if (previa && !puede(previa.asignatura)) return { error: "Esa evaluación es de una asignatura que no haces en este curso.", estado: 403 };
  if (ruta === "/curso/evaluaciones/borrar") {
    if (!previa) return { error: "Falta la evaluación.", estado: 400 };
    await guardarAntes(db, "evaluaciones", previa.id, curso, "borrar", previa, p.correo || "panel");
    await db.prepare("DELETE FROM evaluaciones WHERE id = ?").bind(previa.id).run();
    return { ok: true };
  }
  // Cambiar solo el nombre (por ejemplo, «Columna 1» de un Excel → «Prueba de fracciones»)
  if (ruta === "/curso/evaluaciones/nombre") {
    if (!previa) return { error: "Falta la evaluación.", estado: 400 };
    const titulo = String(d.titulo == null ? "" : d.titulo).replace(/\s+/g, " ").trim().slice(0, 100);
    if (!titulo) return { error: "Escribe el nombre, por ejemplo «Prueba de fracciones».", estado: 400 };
    if (PARECE_TOKEN.test(titulo)) return { error: "El nombre parece incluir una clave. No se guardó.", estado: 400 };
    await guardarAntes(db, "evaluaciones", previa.id, curso, "cambiar", previa, p.correo || "panel");
    const t = Date.now();
    await db.prepare("UPDATE evaluaciones SET titulo = ?1, t = ?2 WHERE id = ?3").bind(titulo, t, previa.id).run();
    return { ok: true, id: previa.id, titulo, t };
  }
  if (ruta === "/curso/evaluaciones/guardar") {
    const corto = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
    const asignatura = corto(d.asignatura, 80), titulo = corto(d.titulo, 100), tipo = TIPOS_EVALUACION.includes(d.tipo) ? d.tipo : "Otra";
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(d.fecha || "")) ? String(d.fecha) : "";
    // Notas de proceso o de producto; si no viene, queda la que tenía
    const grupo = d.grupo === undefined ? (previa && GRUPOS_EVALUACION.includes(previa.grupo) ? previa.grupo : "") : GRUPOS_EVALUACION.includes(d.grupo) ? d.grupo : "";
    // 1° o 2° semestre: el elegido; si no viene, el que tenía; si no, según la fecha
    const semestre = ["1", "2"].includes(String(d.semestre)) ? String(d.semestre) : previa && ["1", "2"].includes(previa.semestre) ? previa.semestre : semestreDeFecha(fecha || new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10));
    if (!asignatura || !puede(asignatura)) return { error: "Elige una de tus asignaturas de este curso.", estado: 400 };
    if (!titulo) return { error: "Escribe el título, por ejemplo «Fracciones».", estado: 400 };
    if (PARECE_TOKEN.test(titulo)) return { error: "El título parece incluir una clave. No se guardó.", estado: 400 };
    // Se parte de lo guardado: así no se pierden las notas de estudiantes que ya no están en la lista
    const notas = previa ? JSON.parse(previa.notas || "{}") : {}, malas = [];
    for (const [id, v] of Object.entries(d.notas && typeof d.notas === "object" ? d.notas : {})) {
      const rut = rutDe.get(String(id));
      if (!rut) continue;
      const n = notaEvaluacion(v);
      if (n === null) { malas.push(String(v).slice(0, 10)); continue; }
      if (n) notas[rut] = n; else delete notas[rut];
    }
    // Trabajo en dos partes: Proceso 40 % y Producto 60 %; la nota final se calcula aquí (redondeo a una décima, 0,05 sube)
    let partes = null;
    if (tipo === "Trabajo" && d.dos === true) {
      partes = previa && previa.partes ? JSON.parse(previa.partes) : {};
      for (const [id, par] of Object.entries(d.partes && typeof d.partes === "object" ? d.partes : {})) {
        const rut = rutDe.get(String(id));
        if (!rut || !Array.isArray(par)) continue;
        const [pr, po] = [notaEvaluacion(par[0]), notaEvaluacion(par[1])];
        if (pr === null || po === null) { malas.push(String(pr === null ? par[0] : par[1]).slice(0, 10)); continue; }
        if (pr || po) partes[rut] = [pr, po]; else delete partes[rut];
      }
      for (const k of Object.keys(notas)) delete notas[k];
      for (const [rut, [pr, po]] of Object.entries(partes)) if (pr && po) notas[rut] = notaFinalTrabajo(pr, po);
    }
    if (malas.length) return { error: `Estas notas no se entienden: ${malas.slice(0, 5).join(", ")}. Van de 1,0 a 7,0.`, estado: 400 };
    const id = previa ? previa.id : crypto.randomUUID(), t = Date.now();
    if (previa) await guardarAntes(db, "evaluaciones", id, curso, "cambiar", previa, p.correo || "panel");
    // «creada» no cambia al editar: ordena las del mismo día como se crearon
    await db.prepare("INSERT INTO evaluaciones (id, anio, curso, asignatura, tipo, titulo, fecha, notas, partes, correo, por_nombre, t, grupo, semestre, creada) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?12, ?9, ?10, ?11, ?13, ?14, ?15) ON CONFLICT(id) DO UPDATE SET asignatura = ?4, tipo = ?5, titulo = ?6, fecha = ?7, notas = ?8, partes = ?12, correo = ?9, por_nombre = ?10, t = ?11, grupo = ?13, semestre = ?14, creada = COALESCE(creada, ?15)")
      .bind(id, anio, curso, asignatura, tipo, titulo, fecha, JSON.stringify(notas), autorDe(previa), p.nombre || p.correo, t, partes ? JSON.stringify(partes) : null, grupo || null, semestre, previa ? previa.creada || previa.t : t).run();
    return { ok: true, id, t, conNota: Object.keys(notas).filter((r) => ids.has(r)).length, avisos: 0 };
  }
  return { error: "No encontrado", estado: 404 };
}
const RUTAS_EVALUACIONES = ["/curso/evaluaciones", "/curso/evaluaciones/guardar", "/curso/evaluaciones/borrar", "/curso/evaluaciones/versiones", "/curso/evaluaciones/recuperar", "/curso/evaluaciones/nombre"];
async function evaluacionesPanel(db, ruta, d) {
  const anio = await anioLista(db), cursos = await cursosIntranet(db);
  if (ruta === "/panel/evaluaciones") {
    const c = await cuentaIntranet(db, anio, cursos);
    const evs = new Map((await db.prepare("SELECT curso, COUNT(*) AS n FROM evaluaciones WHERE anio = ? GROUP BY curso").bind(anio).all()).results.map((r) => [r.curso, r.n]));
    const mo = (await cargarColegio(db)).modulos;
    return { panel: true, nombre: "", anio, notas: true, ordenLista: !!mo.ordenLista, libro: !!mo.libro, notasAnio: !!mo.notasAnio, borradores: !!mo.borradores, tipos: TIPOS_APOYO, medidas: MEDIDAS_APOYO, salaMax: SALA_MAX,
      cursos: cursos.map((x) => ({ curso: x, estudiantes: c.est.get(x) || 0, evaluaciones: evs.get(x) || 0, apoyos: 0, sala: false, jefe: false })) };
  }
  const curso = String(d.curso || "");
  if (!cursos.includes(curso)) return { error: "Ese curso no está en la lista del colegio.", estado: 404 };
  if (ruta === "/panel/evaluaciones/curso") {
    const x = await cursoIntranet(db, anio, curso);
    return { anio, curso, estudiantes: x.estudiantes, ordenFijado: x.ordenFijado, apoyos: [], sala: null, jefe: false, jefeNombre: "", puedeMarcarse: false, puedeOrdenar: true };
  }
  if (ruta === "/panel/evaluaciones/orden" && !(await moduloActivo(db, "ordenLista"))) return { error: "El orden de la lista no está activo.", estado: 403 };
  if (ruta === "/panel/evaluaciones/orden") return guardarOrdenLista(db, anio, curso, d, "panel", "Administración del colegio");
  const sub = ruta === "/panel/evaluaciones/lista" ? "/curso/evaluaciones" : ruta.replace("/panel/evaluaciones/", "/curso/evaluaciones/");
  if (!RUTAS_EVALUACIONES.includes(sub)) return { error: "No encontrado", estado: 404 };
  return evaluacionesProfe(db, { rol: "profe", panel: true, profe: { correo: "", nombre: "Administración del colegio", cursos, asignaturas: {} } }, sub, d);
}
const DURACION_PIN = 12 * 3600e3;
async function pinIntranet(db, ip, ruta, d) {
  const pin = String(d.pin || "");
  if (ruta === "/curso/pin/entrar") {
    const equipo = String(d.equipo || "").slice(0, 80);
    const r = equipo && await db.prepare("SELECT * FROM pines WHERE equipo = ?").bind(equipo).first();
    if (!r) return { error: "Este equipo ya no tiene PIN. Entra con tu correo.", estado: 401, sinPin: true };
    const p = await db.prepare("SELECT correo, version FROM profesores WHERE correo = ?").bind(r.correo).first();
    if (!p || p.version !== r.version) { await db.prepare("DELETE FROM pines WHERE equipo = ?").bind(equipo).run(); return { error: "Tu contraseña cambió: entra de nuevo con tu correo y crea otro PIN.", estado: 401, sinPin: true }; }
    if (/^\d{4}$/.test(pin) && await mismaClave(await huella(pin, r.sal), r.hash)) {
      await db.prepare("UPDATE pines SET fallos = 0, t = ? WHERE equipo = ?").bind(Date.now(), equipo).run();
      return { sesion: await sesionCurso(db, { r: "p", id: p.correo, v: p.version, pin: 1 }, DURACION_PIN) };
    }
    const fallos = (r.fallos || 0) + 1;
    if (fallos >= 5) { await db.prepare("DELETE FROM pines WHERE equipo = ?").bind(equipo).run(); return { error: "PIN equivocado 5 veces: por seguridad se borró. Entra con tu correo y crea uno nuevo.", estado: 401, sinPin: true }; }
    await db.prepare("UPDATE pines SET fallos = ? WHERE equipo = ?").bind(fallos, equipo).run();
    return { error: `PIN equivocado. Te ${5 - fallos === 1 ? "queda 1 intento" : `quedan ${5 - fallos} intentos`}.`, estado: 401 };
  }
  const q = await quienCurso(db, d.sesion);
  if (!q || q.rol !== "profe") return { error: "La sesión venció. Vuelve a entrar.", estado: 401, salir: true };
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  const v = (await db.prepare("SELECT version FROM profesores WHERE correo = ?").bind(q.profe.correo).first() || {}).version;
  if (ruta === "/curso/pin/crear") {
    if (!/^\d{4}$/.test(pin)) return { error: "El PIN son 4 números.", estado: 400 };
    if (/^(\d)\1{3}$/.test(pin) || ["0123", "1234", "2345", "3456", "4567", "5678", "6789", "9876", "4321", "1212"].includes(pin)) return { error: "Ese PIN es muy fácil de adivinar. Elige otro.", estado: 400 };
    const viejo = String(d.equipo || "").slice(0, 80);
    if (viejo) await db.prepare("DELETE FROM pines WHERE equipo = ? AND correo = ?").bind(viejo, q.profe.correo).run();
    // Cada profesor, como mucho 5 equipos con PIN (se borra el más antiguo)
    await db.prepare("DELETE FROM pines WHERE correo = ?1 AND equipo NOT IN (SELECT equipo FROM pines WHERE correo = ?1 ORDER BY t DESC LIMIT 4)").bind(q.profe.correo).run();
    const equipo = b64url(crypto.getRandomValues(new Uint8Array(24))), sal = b64url(crypto.getRandomValues(new Uint8Array(16)));
    await db.prepare("INSERT INTO pines (equipo, correo, hash, sal, version, fallos, t) VALUES (?, ?, ?, ?, ?, 0, ?)").bind(equipo, q.profe.correo, await huella(pin, sal), sal, v, Date.now()).run();
    return { ok: true, equipo, sesion: await sesionCurso(db, { r: "p", id: q.profe.correo, v, pin: 1 }, DURACION_PIN) };
  }
  if (ruta === "/curso/pin/quitar") {
    await db.prepare("DELETE FROM pines WHERE equipo = ? AND correo = ?").bind(String(d.equipo || "").slice(0, 80), q.profe.correo).run();
    return { ok: true, sesion: await sesionCurso(db, { r: "p", id: q.profe.correo, v }, DURACION_PROFE) };
  }
  return { error: "No encontrado", estado: 404 };
}

/* ---------- Base de datos: se crea sola la primera vez ---------- */
let preparada = false;
async function preparar(db, env) {
  if (preparada) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS estado (k TEXT PRIMARY KEY, v TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS intentos (ip TEXT PRIMARY KEY, fallos INTEGER NOT NULL, hasta INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS estudiantes (rut TEXT PRIMARY KEY, nombre TEXT, curso TEXT NOT NULL, correo TEXT)"),
    db.prepare("CREATE INDEX IF NOT EXISTS estudiantes_curso ON estudiantes (curso)"),
    db.prepare("CREATE TABLE IF NOT EXISTS profesores (correo TEXT PRIMARY KEY, nombre TEXT, cursos TEXT NOT NULL DEFAULT '[]', asignaturas TEXT, sal TEXT, hash TEXT, version INTEGER NOT NULL DEFAULT 1, admin INTEGER NOT NULL DEFAULT 0, invitado INTEGER)"),
    db.prepare("CREATE TABLE IF NOT EXISTS codigos (correo TEXT PRIMARY KEY, hash TEXT NOT NULL, vence INTEGER NOT NULL, intentos INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS envios_codigo (ip TEXT NOT NULL, correo TEXT NOT NULL, t INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS fechas_curso (id INTEGER PRIMARY KEY AUTOINCREMENT, curso TEXT NOT NULL, fecha TEXT NOT NULL, fin TEXT, hora TEXT, titulo TEXT NOT NULL, tipo TEXT, descripcion TEXT, autor TEXT, creado TEXT, asignatura TEXT, correo TEXT)"),
    db.prepare("CREATE TABLE IF NOT EXISTS jefaturas (anio INTEGER NOT NULL, curso TEXT NOT NULL, correo TEXT NOT NULL, por TEXT, t INTEGER NOT NULL, PRIMARY KEY (anio, curso))"),
    db.prepare("CREATE TABLE IF NOT EXISTS apoyos (rut TEXT PRIMARY KEY, datos TEXT NOT NULL, por TEXT, por_nombre TEXT, t INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS salas (anio INTEGER NOT NULL, curso TEXT NOT NULL, datos TEXT NOT NULL, por TEXT, por_nombre TEXT, t INTEGER NOT NULL, PRIMARY KEY (anio, curso))"),
    db.prepare("CREATE TABLE IF NOT EXISTS orden_lista (anio INTEGER NOT NULL, curso TEXT NOT NULL, datos TEXT NOT NULL, por TEXT, por_nombre TEXT, t INTEGER NOT NULL, PRIMARY KEY (anio, curso))"),
    db.prepare("CREATE TABLE IF NOT EXISTS anotaciones (id INTEGER PRIMARY KEY AUTOINCREMENT, anio INTEGER NOT NULL, rut TEXT NOT NULL, curso TEXT NOT NULL, gravedad TEXT NOT NULL, codigo TEXT NOT NULL, asignatura TEXT, nota TEXT, autor TEXT NOT NULL, autor_nombre TEXT, t INTEGER NOT NULL, avisos TEXT, falta TEXT)"),
    db.prepare("CREATE INDEX IF NOT EXISTS anotaciones_curso ON anotaciones (anio, curso)"),
    db.prepare("CREATE TABLE IF NOT EXISTS entrevistas (id INTEGER PRIMARY KEY AUTOINCREMENT, anio INTEGER NOT NULL, rut TEXT NOT NULL, nombre TEXT, curso TEXT NOT NULL, fecha TEXT NOT NULL, hora TEXT, con TEXT NOT NULL, asistentes TEXT, motivo TEXT NOT NULL, temas TEXT, acuerdos TEXT NOT NULL DEFAULT '[]', autor TEXT NOT NULL, autor_nombre TEXT, t INTEGER NOT NULL, creada INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS entrevistas_curso ON entrevistas (anio, curso)"),
    db.prepare("CREATE TABLE IF NOT EXISTS evaluaciones (id TEXT PRIMARY KEY, anio INTEGER NOT NULL, curso TEXT NOT NULL, asignatura TEXT NOT NULL, tipo TEXT NOT NULL, titulo TEXT NOT NULL, fecha TEXT, notas TEXT NOT NULL DEFAULT '{}', partes TEXT, grupo TEXT, semestre TEXT, creada INTEGER, correo TEXT, por_nombre TEXT, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS evaluaciones_curso ON evaluaciones (anio, curso)"),
    db.prepare("CREATE TABLE IF NOT EXISTS historial_docente (id INTEGER PRIMARY KEY AUTOINCREMENT, tabla TEXT NOT NULL, clave TEXT NOT NULL, curso TEXT, accion TEXT NOT NULL, datos TEXT NOT NULL, correo TEXT, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS historial_docente_clave ON historial_docente (tabla, clave)"),
    db.prepare("CREATE TABLE IF NOT EXISTS respaldo_diario (dia TEXT NOT NULL, parte TEXT NOT NULL, datos TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (dia, parte))"),
    db.prepare("CREATE TABLE IF NOT EXISTS pines (equipo TEXT PRIMARY KEY, correo TEXT NOT NULL, hash TEXT NOT NULL, sal TEXT NOT NULL, version INTEGER, fallos INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS registro_admin (id INTEGER PRIMARY KEY AUTOINCREMENT, correo TEXT NOT NULL, accion TEXT NOT NULL, detalle TEXT, t INTEGER NOT NULL)"),
  ]);
  // Primera cuenta de administración: la que se anotó al instalar (secreto ADMIN_CORREO). Si ya hay una, no se toca.
  const primera = normalizarCorreo(env && env.ADMIN_CORREO);
  if (primera && !(await db.prepare("SELECT 1 FROM profesores WHERE admin = 1 LIMIT 1").first())) {
    await db.prepare("INSERT INTO profesores (correo, nombre, cursos, asignaturas, version, admin) VALUES (?1, ?2, '[]', '{}', 1, 1) ON CONFLICT(correo) DO UPDATE SET admin = 1")
      .bind(primera, String((env && env.ADMIN_NOMBRE) || "Administración").slice(0, 80)).run();
  }
  preparada = true;
}
const guardarEstado = (db, k, v) => db.prepare("INSERT INTO estado (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2").bind(k, JSON.stringify(v)).run();

/* ---------- Datos del colegio (los cambia la administración del colegio en /admin/) ----------
   Nombre, color, logo, cursos con sus asignaturas, módulos encendidos y a quién avisar las faltas graves. */
const MODULOS = {
  notas: "Notas", libro: "Pasar al libro de clases", notasAnio: "Notas de todo el año", ordenLista: "Orden de la lista",
  anotaciones: "Anotaciones", entrevistas: "Registro de entrevistas", agenda: "Agenda de pruebas y entregas", borradores: "Guardado automático en el equipo",
};
// Asignaturas que se usan en un curso que aún no tiene las suyas anotadas
const ASIGNATURAS_BASE = ["Lenguaje y Comunicación", "Matemática", "Historia, Geografía y Ciencias Sociales", "Ciencias Naturales", "Inglés", "Artes Visuales", "Música", "Educación Física y Salud", "Tecnología", "Orientación", "Religión"];
const COLEGIO_BASE = { nombre: "", corto: "", color: "#22577a", logo: "", cursos: [], modulos: Object.fromEntries(Object.keys(MODULOS).map((k) => [k, true])),
  encargado: "Convivencia Escolar", avisar: [], reglamento: "Reglamento Interno de Convivencia Escolar" };
const LOGO_MAX = 200 * 1024;
function limpiarColegio(x, env) {
  x = x && typeof x === "object" ? x : {};
  const corto = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const out = { ...COLEGIO_BASE, modulos: { ...COLEGIO_BASE.modulos } };
  out.nombre = corto(x.nombre, 90) || corto(env && env.COLEGIO_NOMBRE, 90) || "Mi colegio";
  out.corto = corto(x.corto, 40);
  if (/^#[0-9a-f]{6}$/i.test(String(x.color || ""))) out.color = String(x.color).toLowerCase();
  // Logo: PNG, JPG o WebP chico (nunca SVG: podría traer código)
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(x.logo || "")) && String(x.logo).length <= LOGO_MAX * 1.4) out.logo = String(x.logo);
  const vistos = new Set();
  out.cursos = (Array.isArray(x.cursos) ? x.cursos : []).map((c) => ({
    nombre: corto(c && c.nombre, 60),
    asignaturas: [...new Set((Array.isArray(c && c.asignaturas) ? c.asignaturas : []).map((a) => corto(a, 80)).filter(Boolean))].slice(0, 40),
  })).filter((c) => c.nombre && !vistos.has(c.nombre) && vistos.add(c.nombre)).slice(0, 120);
  for (const k of Object.keys(MODULOS)) if (x.modulos && typeof x.modulos[k] === "boolean") out.modulos[k] = x.modulos[k];
  out.encargado = corto(x.encargado, 60) || COLEGIO_BASE.encargado;
  out.reglamento = corto(x.reglamento, 100) || COLEGIO_BASE.reglamento;
  out.avisar = [...new Set((Array.isArray(x.avisar) ? x.avisar : String(x.avisar || "").split(/[\s,;]+/)).map(normalizarCorreo).filter(Boolean))].slice(0, 6);
  return out;
}
let COLEGIO = null, colegioLeido = 0;
async function cargarColegio(db, env, forzar) {
  if (!forzar && COLEGIO && Date.now() - colegioLeido < 30e3) return COLEGIO;
  COLEGIO = limpiarColegio(await leerEstado(db, "colegio").catch(() => null), env);
  colegioLeido = Date.now();
  return COLEGIO;
}
const moduloActivo = async (db, k) => !!(await cargarColegio(db)).modulos[k];
// Asignaturas de cada curso: las anotadas por el colegio (o las de base) más las que tienen asignadas sus profesores.
// Misma forma que tenía el catálogo de horarios: [{ curso, asignaturas: [{ nombre }] }]
async function catalogoPruebas(db) {
  const col = await cargarColegio(db);
  const profes = (await db.prepare("SELECT cursos, asignaturas FROM profesores").all()).results;
  const extra = new Map();
  for (const p of profes) for (const [c, l] of Object.entries(asignaturasDe(p.asignaturas))) if (Array.isArray(l)) l.filter((a) => a && a !== GENERALISTA).forEach((a) => { if (!extra.has(c)) extra.set(c, new Set()); extra.get(c).add(String(a)); });
  const lista = (await db.prepare("SELECT DISTINCT curso FROM estudiantes").all()).results.map((r) => r.curso).filter(Boolean);
  const nombres = [...new Set([...col.cursos.map((c) => c.nombre), ...lista.sort((a, b) => a.localeCompare(b, "es", { numeric: true }))])];
  return nombres.map((curso) => {
    const c = col.cursos.find((x) => x.nombre === curso), base = c && c.asignaturas.length ? c.asignaturas : ASIGNATURAS_BASE;
    return { curso, asignaturas: [...new Set([...base, ...(extra.get(curso) || [])])].map((nombre) => ({ nombre })) };
  });
}

/* ---------- Faltas del reglamento para las anotaciones ----------
   Cada colegio pega las de su propio reglamento en la administración. Estas son solo un ejemplo para partir. */
const FALTAS_EJEMPLO = [
  ["L1", "leve", "Interrumpe la clase", "Interrumpir el desarrollo de la clase después de haber sido advertido por el docente."],
  ["L2", "leve", "Atraso a la sala", "Llegar tarde a la sala al inicio de la clase o después del recreo, sin justificación."],
  ["L3", "leve", "Sin materiales", "Presentarse sin los materiales solicitados para la clase, en forma reiterada."],
  ["L4", "leve", "Uso del celular sin permiso", "Usar el celular u otro dispositivo durante la clase sin autorización del docente."],
  ["G1", "grave", "Falta de respeto a un compañero", "Insultar, burlarse o descalificar a otro estudiante, en persona o por medios digitales."],
  ["G2", "grave", "Falta de respeto a un adulto", "Faltar el respeto a un docente, asistente de la educación, directivo o apoderado."],
  ["G3", "grave", "Copia en una evaluación", "Copiar, permitir la copia o presentar como propio un trabajo ajeno."],
  ["G4", "grave", "Daño a bienes (reparable)", "Dañar intencionalmente bienes del establecimiento o de otras personas, cuando el daño es reparable."],
  ["GV1", "gravisima", "Agresión física", "Agredir físicamente a cualquier miembro de la comunidad educativa."],
  ["GV2", "gravisima", "Acoso escolar", "Cometer acoso escolar o ciberacoso contra otro miembro de la comunidad."],
  ["GV3", "gravisima", "Amenazas", "Amenazar, por cualquier medio, a un miembro de la comunidad educativa."],
  ["GV4", "gravisima", "Alcohol o drogas", "Portar, consumir o distribuir alcohol o drogas en el establecimiento o en actividades escolares."],
].map(([c, g, corto, texto]) => ({ c, g, corto, texto }));
function limpiarFaltas(l) {
  const corto = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const vistos = new Set(), out = [];
  for (const f of Array.isArray(l) ? l : []) {
    const g = ["leve", "grave", "gravisima"].includes(f && f.g) ? f.g : "";
    const c = corto(f && f.c, 10).toUpperCase(), cortoT = corto(f && f.corto, 70), t = corto(f && f.texto, 600) || cortoT;
    if (!g || !c || !cortoT || vistos.has(c)) continue;
    vistos.add(c); out.push({ c, g, corto: cortoT, texto: t });
  }
  return out.slice(0, 150);
}
async function leerFaltas(db) {
  const l = await leerEstado(db, "faltas").catch(() => null);
  return Array.isArray(l) && l.length ? limpiarFaltas(l) : FALTAS_EJEMPLO;
}

/* ---------- Profesores: entrar, crear contraseña ---------- */
async function quienDe(db, d) {
  if (d.r !== "p") return null;
  const p = await db.prepare("SELECT correo, nombre, cursos, version, hash, asignaturas, admin FROM profesores WHERE correo = ?").bind(d.id).first();
  return p && p.version === d.v ? { rol: "profe", profe: { correo: p.correo, nombre: p.nombre, cursos: JSON.parse(p.cursos || "[]"), asignaturas: asignaturasDe(p.asignaturas), conClave: !!p.hash, admin: !!p.admin } } : null;
}
async function buscarCuenta(db, id) {
  const correo = normalizarCorreo(id);
  const p = correo && await db.prepare("SELECT correo, nombre FROM profesores WHERE correo = ?").bind(correo).first();
  return p ? { correo: p.correo, nombre: p.nombre, id: p.correo } : null;
}
async function enviarCodigo(db, env, ip, d) {
  if (!env.CORREO_URL || !env.CORREO_CLAVE) return { error: "Falta activar el envío de códigos por correo. Avísale a la administración del colegio.", estado: 503 };
  const id = String(d.id || "").trim().slice(0, 120);
  const limite = await sinBusquedas(db, ip);
  if (limite) return { error: limite, estado: 429 };
  const c = await buscarCuenta(db, id);
  if (!c) { await noEncontrado(db, ip); return { error: "Ese correo no está en la lista de profesores. Pide a la administración del colegio que te agregue.", estado: 404 }; }
  return mandarCodigo(db, env, ip, c.correo, c.nombre, "profe", c.correo);
}
async function verificarCodigo(db, d) {
  const c = await buscarCuenta(db, String(d.id || "").trim().slice(0, 120));
  if (!c) return { error: "El código venció. Pide uno nuevo.", estado: 401 };
  const ok = await comprobarCodigo(db, c.correo, d.codigo);
  if (ok !== true) return ok;
  const p = await db.prepare("SELECT version FROM profesores WHERE correo = ?").bind(c.correo).first();
  return { sesion: await sesionCurso(db, { r: "p", id: c.correo, v: p.version }, DURACION_PROFE), crearClave: true };
}

/* ---------- Agenda: pruebas, trabajos y actividades de cada curso ---------- */
async function fechasProfe(db, q, ruta, d) {
  const p = q.profe;
  if (ruta === "/curso/fechas") {
    const fechas = await fechasDe(db, p.cursos);
    return { fechas: fechas.map(({ correo, ...f }) => ({ ...f, puede: puedeFecha(p, { ...f, correo }) })), hoy: hoyChile() };
  }
  if (ruta === "/curso/fecha") {
    const f = limpiarFecha(d.fecha || {}, p.cursos);
    if (f.error) return { error: f.error, estado: 400 };
    const general = !f.asignatura && !["prueba", "trabajo"].includes(f.tipo);
    if (!general && !puedeAsignatura(p, f.curso, f.asignatura)) return { error: f.asignatura ? `En ${f.curso} no tienes asignada ${f.asignatura}. Si es un error, pide a la administración del colegio que lo corrija.` : "Elige la asignatura.", estado: 403 };
    const id = +((d.fecha || {}).id) || 0, autor = p.nombre || p.correo;
    if (id) {
      const ant = await db.prepare("SELECT * FROM fechas_curso WHERE id = ?").bind(id).first();
      if (!ant || !p.cursos.includes(ant.curso)) return { error: "Esa fecha ya no existe o no es de tus cursos.", estado: 404 };
      if (!puedeFecha(p, ant)) return { error: ant.asignatura ? `Esa fecha es de ${ant.asignatura}: solo la cambia quien la publicó o quien tiene esa asignatura.` : "Esa fecha la publicó otro profesor: solo la cambia quien la publicó.", estado: 403 };
      await guardarAntes(db, "fechas_curso", id, ant.curso, "cambiar", ant, p.correo);
      await db.prepare("UPDATE fechas_curso SET curso = ?, fecha = ?, fin = ?, hora = ?, titulo = ?, tipo = ?, descripcion = ?, autor = ?, asignatura = ?, correo = COALESCE(correo, ?) WHERE id = ?")
        .bind(f.curso, f.fecha, f.fin, f.hora, f.titulo, f.tipo, f.descripcion, autor, f.asignatura, p.correo, id).run();
      return { ok: true, id };
    }
    const pedidos = Array.isArray((d.fecha || {}).cursos) ? [...new Set(d.fecha.cursos.map(String))] : [];
    const cursos = VARIOS_CURSOS.includes(f.tipo) && pedidos.length > 1 ? pedidos : [f.curso];
    const ajeno = cursos.find((c) => !p.cursos.includes(c));
    if (ajeno) return { error: `No tienes ${ajeno} asignado.`, estado: 403 };
    const llenos = (await db.prepare(`SELECT curso FROM fechas_curso WHERE curso IN (${cursos.map(() => "?").join(",")}) GROUP BY curso HAVING COUNT(*) >= 400`).bind(...cursos).all()).results;
    if (llenos.length) return { error: `${llenos[0].curso} tiene demasiadas fechas guardadas. Borra algunas antiguas.`, estado: 400 };
    const creado = new Date().toISOString();
    const filas = await db.batch(cursos.map((c) => db.prepare("INSERT INTO fechas_curso (curso, fecha, fin, hora, titulo, tipo, descripcion, autor, creado, asignatura, correo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .bind(c, f.fecha, f.fin, f.hora, f.titulo, f.tipo, f.descripcion, autor, creado, f.asignatura, p.correo)));
    const ids = filas.map((x) => ((x.results || [])[0] || {}).id).filter(Boolean);
    return { ok: true, id: ids[0], ids, cursos };
  }
  if (ruta === "/curso/fecha/borrar") {
    const ant = await db.prepare("SELECT * FROM fechas_curso WHERE id = ?").bind(+d.id || 0).first();
    if (ant && !puedeFecha(p, ant)) return { error: ant.asignatura ? `Esa fecha es de ${ant.asignatura}: solo la borra quien la publicó o quien tiene esa asignatura.` : "Esa fecha la publicó otro profesor: solo la borra quien la publicó.", estado: 403 };
    if (ant) {
      await guardarAntes(db, "fechas_curso", ant.id, ant.curso, "borrar", ant, p.correo);
      await db.prepare("DELETE FROM fechas_curso WHERE id = ?").bind(ant.id).run();
    }
    return { ok: true };
  }
  return { error: "No encontrado", estado: 404 };
}

/* ---------- Rutas de los profesores ---------- */
const MODULO_DE_RUTA = [["/curso/evaluaciones", "notas"], ["/curso/anotaciones", "anotaciones"], ["/curso/entrevistas", "entrevistas"], ["/curso/fecha", "agenda"]];
async function rutaCurso(db, env, req, url) {
  const d = await req.json().catch(() => ({}));
  const ip = req.headers.get("CF-Connecting-IP") || "?";
  if (url.pathname === "/curso/codigo") return enviarCodigo(db, env, ip, d);
  if (url.pathname === "/curso/verificar") return verificarCodigo(db, d);
  if (url.pathname.startsWith("/curso/pin/")) return pinIntranet(db, ip, url.pathname, d);
  if (url.pathname === "/curso/entrar") return entrarProfe(db, ip, normalizarCorreo(d.correo), String(d.clave || "").slice(0, 100));
  const q = await quienCurso(db, d.sesion);
  if (!q) return { error: "La sesión venció o ya no estás en la lista del colegio. Vuelve a entrar.", estado: 401, salir: true };
  const mod = (MODULO_DE_RUTA.find(([r]) => url.pathname === r || url.pathname.startsWith(r + "/") || (r === "/curso/fecha" && url.pathname === "/curso/fechas")) || [])[1];
  if (mod && !(await moduloActivo(db, mod))) return { error: "Esta parte no está activa en tu colegio.", estado: 403, apagada: true };
  const p = url.pathname;
  if (p === "/curso/yo") return { rol: "profe", nombre: q.profe.nombre, cursos: q.profe.cursos, asignaturas: q.profe.asignaturas, conClave: q.profe.conClave, admin: q.profe.admin };
  if (p === "/curso/clave") {
    const clave = String(d.clave || "");
    if (clave.length < 8 || clave.length > 100) return { error: "La contraseña debe tener al menos 8 caracteres.", estado: 400 };
    const sal = hexDe(crypto.getRandomValues(new Uint8Array(16)));
    await db.prepare("UPDATE profesores SET sal = ?, hash = ?, version = version + 1 WHERE correo = ?").bind(sal, await huella(clave, sal), q.profe.correo).run();
    const v = await db.prepare("SELECT version FROM profesores WHERE correo = ?").bind(q.profe.correo).first();
    return { ok: true, sesion: await sesionCurso(db, { r: "p", id: q.profe.correo, v: v.version }, DURACION_PROFE) };
  }
  if (p === "/curso/fechas" || p === "/curso/fecha" || p === "/curso/fecha/borrar") return fechasProfe(db, q, p, d);
  if (p.startsWith("/curso/evaluaciones")) return evaluacionesProfe(db, q, p, d);
  if (p === "/curso/intranet" || p.startsWith("/curso/intranet/")) return intranetProfe(db, q, p, d);
  if (p.startsWith("/curso/anotaciones")) return anotacionesProfe(db, env, q, p, d);
  if (p.startsWith("/curso/entrevistas")) return entrevistasProfe(db, q, p, d);
  return { error: "No encontrado", estado: 404 };
}

/* ---------- Administración del colegio (/admin/) ----------
   La usan las cuentas de profesores con «Administración» (la primera se crea sola al instalar). Cada cambio queda en
   registro_admin. Los estudiantes se cargan con su RUT, que nunca vuelve al navegador de los profesores. */
const MAX_IMPORTAR = 3000;
const registrar = (db, correo, accion, detalle) => db.prepare("INSERT INTO registro_admin (correo, accion, detalle, t) VALUES (?, ?, ?, ?)").bind(correo, accion, String(detalle || "").slice(0, 300), Date.now()).run().catch(() => null);
const limpiarNombre = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 120);
const limpiarCurso = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 60);
const cursosLimpios = (v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(/[;,\n]+/)).map(limpiarCurso).filter(Boolean))].slice(0, 40);
async function adminColegio(db, env, req, url) {
  const d = await req.json().catch(() => ({}));
  const q = await quienCurso(db, d.sesion);
  if (!q) return { error: "La sesión venció. Vuelve a entrar.", estado: 401, salir: true };
  if (!q.profe.admin) return { error: "Tu cuenta no tiene permiso de administración del colegio.", estado: 403 };
  const yo = q.profe.correo, ruta = url.pathname, anio = await anioLista(db);
  if (q.sesionDatos && q.sesionDatos.pin && ruta !== "/colegio/datos") { /* con PIN también puede administrar */ }
  if (ruta === "/colegio/datos") {
    const col = await cargarColegio(db, env, true), aj = await cargarAjustes(db, true);
    const est = (await db.prepare("SELECT curso, COUNT(*) AS n FROM estudiantes GROUP BY curso").all()).results;
    const profes = (await db.prepare("SELECT correo, nombre, cursos, asignaturas, admin, hash IS NOT NULL AS activo, invitado FROM profesores ORDER BY nombre").all()).results
      .map((x) => ({ correo: x.correo, nombre: x.nombre || "", cursos: JSON.parse(x.cursos || "[]"), asignaturas: asignaturasDe(x.asignaturas), admin: !!x.admin, activo: !!x.activo, invitado: x.invitado || 0 }));
    const jefes = await jefesDe(db, anio);
    const cat = await catalogoPruebas(db);
    return { anio, yo, version: VERSION, colegio: col, ajustes: { pesoProceso: aj.pesoProceso, segundoSemestre: aj.segundoSemestre }, faltas: await leerFaltas(db), faltasPropias: Array.isArray(await leerEstado(db, "faltas")),
      modulos: MODULOS, asignaturasBase: ASIGNATURAS_BASE, correoListo: !!(env.CORREO_URL && env.CORREO_CLAVE),
      cursos: cat.map((c) => ({ curso: c.curso, estudiantes: (est.find((e) => e.curso === c.curso) || {}).n || 0, asignaturas: c.asignaturas.map((a) => a.nombre), jefe: jefes.has(c.curso) ? jefes.get(c.curso).correo : "" })),
      profesores: profes,
      respaldo: await leerEstado(db, "respaldo_diario") };
  }
  if (ruta === "/colegio/guardar") {
    const actual = await cargarColegio(db, env, true);
    const nuevo = limpiarColegio({ ...actual, ...(d.colegio && typeof d.colegio === "object" ? d.colegio : {}) }, env);
    if (d.colegio && d.colegio.logo === "") nuevo.logo = "";
    await guardarEstado(db, "colegio", nuevo);
    if (d.ajustes && typeof d.ajustes === "object") { await guardarEstado(db, "ajustes", limpiarAjustes({ ...(await cargarAjustes(db, true)), ...d.ajustes })); await cargarAjustes(db, true); }
    await cargarColegio(db, env, true);
    await registrar(db, yo, "colegio", Object.keys(d.colegio || {}).join(", "));
    return { ok: true, colegio: COLEGIO };
  }
  if (ruta === "/colegio/faltas") {
    const l = d.ejemplo ? null : limpiarFaltas(d.faltas);
    if (l && !l.length) return { error: "La lista quedó vacía. Revisa que cada falta tenga código, gravedad y nombre corto.", estado: 400 };
    if (l) await guardarEstado(db, "faltas", l); else await db.prepare("DELETE FROM estado WHERE k = 'faltas'").run();
    await registrar(db, yo, "faltas", l ? l.length + " faltas" : "ejemplo");
    return { ok: true, faltas: await leerFaltas(db) };
  }
  // Estudiantes de un curso (con RUT: solo para la administración)
  if (ruta === "/colegio/estudiantes") {
    const curso = limpiarCurso(d.curso);
    const filas = (await db.prepare("SELECT rut, nombre, correo, curso FROM estudiantes WHERE curso = ? ORDER BY nombre").bind(curso).all()).results;
    return { curso, estudiantes: filas.map((e) => ({ ...e, ...nombreLista(e.nombre, e.correo) })).sort((a, b) => a.orden.localeCompare(b.orden, "es")).map(({ orden, corto, ...e }) => e) };
  }
  // Cargar estudiantes (Excel o CSV ya leído en el navegador): { filas: [{ rut, nombre, curso, correo }], reemplazar }.
  // «reemplazar»: en los cursos que vienen, sale de la lista quien no viene (sus notas y anotaciones se conservan).
  if (ruta === "/colegio/estudiantes/importar") {
    const filas = Array.isArray(d.filas) ? d.filas.slice(0, MAX_IMPORTAR + 1) : [];
    if (!filas.length) return { error: "El archivo no trae estudiantes.", estado: 400 };
    if (filas.length > MAX_IMPORTAR) return { error: `Son más de ${MAX_IMPORTAR} filas: súbelas por partes.`, estado: 400 };
    const malas = [], buenas = new Map();
    filas.forEach((x, i) => {
      const fila = +x.fila || i + 2, rut = normalizarRut(x.rut), nombre = limpiarNombre(x.nombre), curso = limpiarCurso(x.curso);
      const correo = x.correo ? normalizarCorreo(x.correo) : null;
      if (!rut) return malas.push({ fila, motivo: `RUT no válido (${String(x.rut || "vacío").slice(0, 20)})` });
      if (!nombre) return malas.push({ fila, motivo: "Falta el nombre" });
      if (!curso) return malas.push({ fila, motivo: "Falta el curso" });
      if (x.correo && !correo) return malas.push({ fila, motivo: "Correo no válido" });
      if (buenas.has(rut)) return malas.push({ fila, motivo: `RUT repetido (${rut})` });
      buenas.set(rut, { rut, nombre, curso, correo });
    });
    if (!d.guardar) return { revisar: true, buenas: buenas.size, malas, cursos: [...new Set([...buenas.values()].map((e) => e.curso))] };
    const ops = [...buenas.values()].map((e) => db.prepare("INSERT INTO estudiantes (rut, nombre, curso, correo) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(rut) DO UPDATE SET nombre = ?2, curso = ?3, correo = COALESCE(?4, correo)").bind(e.rut, e.nombre, e.curso, e.correo));
    let salen = 0;
    if (d.reemplazar) {
      const cursos = [...new Set([...buenas.values()].map((e) => e.curso))];
      const antes = (await db.prepare(`SELECT rut FROM estudiantes WHERE curso IN (${cursos.map(() => "?").join(",")})`).bind(...cursos).all()).results.map((r) => r.rut).filter((r) => !buenas.has(r));
      salen = antes.length;
      antes.forEach((r) => ops.push(db.prepare("DELETE FROM estudiantes WHERE rut = ?").bind(r)));
    }
    for (let i = 0; i < ops.length; i += 90) await db.batch(ops.slice(i, i + 90));
    await registrar(db, yo, "estudiantes", `${buenas.size} cargados, ${salen} salen`);
    return { ok: true, guardados: buenas.size, salen, malas };
  }
  if (ruta === "/colegio/estudiantes/guardar") {
    const rut = normalizarRut(d.rut), nombre = limpiarNombre(d.nombre), curso = limpiarCurso(d.curso), correo = d.correo ? normalizarCorreo(d.correo) : null;
    if (!rut) return { error: "Revisa el RUT (con su dígito verificador).", estado: 400 };
    if (!nombre || !curso) return { error: "Falta el nombre o el curso.", estado: 400 };
    if (d.correo && !correo) return { error: "Revisa el correo.", estado: 400 };
    await db.prepare("INSERT INTO estudiantes (rut, nombre, curso, correo) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(rut) DO UPDATE SET nombre = ?2, curso = ?3, correo = ?4").bind(rut, nombre, curso, correo).run();
    await registrar(db, yo, "estudiante", `${rut} → ${curso}`);
    return { ok: true };
  }
  if (ruta === "/colegio/estudiantes/borrar") {
    const rut = normalizarRut(d.rut);
    if (!rut) return { error: "Falta el RUT.", estado: 400 };
    await db.prepare("DELETE FROM estudiantes WHERE rut = ?").bind(rut).run();
    await registrar(db, yo, "estudiante sale", rut);
    return { ok: true };
  }
  // Profesores: { profesores: [{ correo, nombre, cursos, asignaturas: { curso: [..] }, admin }] }
  if (ruta === "/colegio/profesores/importar" || ruta === "/colegio/profesores/guardar") {
    const lista = ruta.endsWith("/guardar") ? [d.profesor || {}] : (Array.isArray(d.profesores) ? d.profesores : []).slice(0, 400);
    if (!lista.length) return { error: "No vienen profesores.", estado: 400 };
    const malas = [], buenas = [];
    lista.forEach((x, i) => {
      const correo = normalizarCorreo(x.correo), nombre = limpiarNombre(x.nombre), cursos = cursosLimpios(x.cursos);
      if (!correo) return malas.push({ fila: +x.fila || i + 2, motivo: `Correo no válido (${String(x.correo || "vacío").slice(0, 40)})` });
      buenas.push({ correo, nombre, cursos, asignaturas: limpiarAsignaturas(x.asignaturas, cursos), admin: x.admin === undefined ? null : x.admin ? 1 : 0 });
    });
    if (ruta.endsWith("/guardar") && malas.length) return { error: malas[0].motivo, estado: 400 };
    if (!d.guardar && ruta.endsWith("/importar")) return { revisar: true, buenas: buenas.length, malas };
    // No se puede quitar la administración a uno mismo (para no quedar sin nadie)
    const ops = buenas.map((p) => db.prepare("INSERT INTO profesores (correo, nombre, cursos, asignaturas, version, admin) VALUES (?1, ?2, ?3, ?4, 1, COALESCE(?5, 0)) ON CONFLICT(correo) DO UPDATE SET nombre = COALESCE(NULLIF(?2, ''), nombre), cursos = ?3, asignaturas = ?4, admin = COALESCE(?5, admin)")
      .bind(p.correo, p.nombre, JSON.stringify(p.cursos), JSON.stringify(p.asignaturas), p.correo === yo ? 1 : p.admin));
    for (let i = 0; i < ops.length; i += 90) await db.batch(ops.slice(i, i + 90));
    await registrar(db, yo, "profesores", buenas.map((p) => p.correo).join(", "));
    return { ok: true, guardados: buenas.length, malas };
  }
  if (ruta === "/colegio/profesores/borrar") {
    const correo = normalizarCorreo(d.correo);
    if (!correo) return { error: "Falta el correo.", estado: 400 };
    if (correo === yo) return { error: "No puedes borrar tu propia cuenta.", estado: 400 };
    // Sus evaluaciones, anotaciones y entrevistas se conservan (quedan con su nombre)
    await db.batch([db.prepare("DELETE FROM profesores WHERE correo = ?").bind(correo), db.prepare("DELETE FROM pines WHERE correo = ?").bind(correo), db.prepare("DELETE FROM jefaturas WHERE correo = ?").bind(correo)]);
    await registrar(db, yo, "profesor sale", correo);
    return { ok: true };
  }
  // Correo de bienvenida con el enlace y los pasos para entrar la primera vez
  if (ruta === "/colegio/profesores/invitar") {
    if (!env.CORREO_URL || !env.CORREO_CLAVE) return { error: "Falta activar el envío de correos (CORREO_URL y CORREO_CLAVE).", estado: 503 };
    const col = await cargarColegio(db, env), base = new URL(req.url).origin;
    const correos = (Array.isArray(d.correos) ? d.correos : [d.correo]).map(normalizarCorreo).filter(Boolean).slice(0, 60);
    let enviados = 0;
    const fallidos = [];
    for (const c of correos) {
      const p = await db.prepare("SELECT correo, nombre, cursos FROM profesores WHERE correo = ?").bind(c).first();
      if (!p) { fallidos.push(c); continue; }
      const enlace = `${base}/intranet/#primeravez=${encodeURIComponent(p.correo)}`;
      const cuerpo = `Hola${p.nombre ? " " + p.nombre.split(" ")[0] : ""}:\n\n${col.nombre} ya tiene su intranet docente: tus cursos, notas, estudiantes con apoyo, orden de la sala${col.modulos.anotaciones ? ", anotaciones" : ""}${col.modulos.entrevistas ? ", entrevistas" : ""} y más, en el computador y en el celular.\n\n`
        + `Para entrar la primera vez:\n1. Abre ${enlace}\n2. Toca «Primera vez u olvidé mi contraseña».\n3. Te llega un código de 6 números a este correo. Escríbelo.\n4. Crea tu contraseña. Listo: en ese equipo ya no tienes que volver a entrar.\n\n`
        + `Puedes instalarla como app: en el celular, desde el menú del navegador, «Agregar a la pantalla de inicio».\n\nSaludos,\n${col.nombre}`;
      if (await llamarCorreo(db, env, { tipo: "mensaje", para: p.correo, asunto: `Tu intranet docente de ${col.nombre}`.slice(0, 150), cuerpo, colegio: col.nombre })) {
        enviados++; await db.prepare("UPDATE profesores SET invitado = ? WHERE correo = ?").bind(Date.now(), p.correo).run();
      } else fallidos.push(c);
    }
    await registrar(db, yo, "invitaciones", `${enviados} enviadas`);
    return { ok: true, enviados, fallidos };
  }
  if (ruta === "/colegio/jefe") {
    const curso = limpiarCurso(d.curso), correo = d.correo ? normalizarCorreo(d.correo) : "";
    if (!curso) return { error: "Falta el curso.", estado: 400 };
    if (!correo) { await db.prepare("DELETE FROM jefaturas WHERE anio = ? AND curso = ?").bind(anio, curso).run(); await registrar(db, yo, "jefatura", `${curso}: sin jefe`); return { ok: true }; }
    const p = await db.prepare("SELECT cursos FROM profesores WHERE correo = ?").bind(correo).first();
    if (!p) return { error: "Ese profesor no está en la lista.", estado: 404 };
    await db.prepare("INSERT INTO jefaturas (anio, curso, correo, por, t) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(anio, curso) DO UPDATE SET correo = ?3, por = ?4, t = ?5").bind(anio, curso, correo, yo, Date.now()).run();
    // El jefe tiene el curso entre los suyos
    const cursos = JSON.parse(p.cursos || "[]");
    if (!cursos.includes(curso)) await db.prepare("UPDATE profesores SET cursos = ? WHERE correo = ?").bind(JSON.stringify([...cursos, curso]), correo).run();
    await registrar(db, yo, "jefatura", `${curso}: ${correo}`);
    return { ok: true };
  }
  // Copia completa de los datos del colegio (para guardarla en el computador). Incluye RUT: es solo para la administración.
  if (ruta === "/colegio/respaldo") {
    const tablas = ["estudiantes", "jefaturas", "apoyos", "salas", "orden_lista", "anotaciones", "entrevistas", "evaluaciones", "fechas_curso"];
    const out = { producto: PRODUCTO, version: VERSION, fecha: new Date().toISOString(), colegio: await cargarColegio(db, env, true), ajustes: await cargarAjustes(db, true), faltas: await leerFaltas(db),
      profesores: (await db.prepare("SELECT correo, nombre, cursos, asignaturas, admin FROM profesores").all()).results };
    for (const t of tablas) out[t] = (await db.prepare(`SELECT * FROM ${t}`).all()).results;
    await registrar(db, yo, "respaldo", "descargado");
    return out;
  }
  if (ruta === "/colegio/registro") {
    return { registro: (await db.prepare("SELECT correo, accion, detalle, t FROM registro_admin ORDER BY t DESC LIMIT 200").all()).results };
  }
  return { error: "No encontrado", estado: 404 };
}

/* ---------- Lo que la intranet necesita saber del colegio al abrir (público, sin datos personales) ---------- */
async function configPublica(db, env) {
  const c = await cargarColegio(db, env), cat = await catalogoPruebas(db);
  return { producto: PRODUCTO, nombre: c.nombre, corto: c.corto || c.nombre, color: c.color, logo: c.logo ? "/logo?v=" + (await huellaCorta(c.logo)) : "", encargado: c.encargado, reglamento: c.reglamento,
    modulos: c.modulos, cursos: cat.map((x) => ({ nombre: x.curso, asignaturas: x.asignaturas.map((a) => a.nombre) })) };
}
async function huellaCorta(s) { return hexDe(await crypto.subtle.digest("SHA-256", texto(s))).slice(0, 10); }

/* ---------- Copia diaria y limpieza (cada 5 minutos; la copia corre de 3 a 4 de la mañana de Chile) ---------- */
async function tareas(db, cuando) {
  await respaldoDiario(db, cuando).catch(() => 0);
  const t = new Date(cuando || Date.now());
  if (t.getUTCMinutes() < 5 && t.getUTCHours() === 9) {
    await db.batch([
      db.prepare("DELETE FROM historial_docente WHERE t < ?").bind(Date.now() - 120 * 864e5),
      db.prepare("DELETE FROM pines WHERE t < ?").bind(Date.now() - 400 * 864e5),
      db.prepare("DELETE FROM envios_codigo WHERE t < ?").bind(Date.now() - 864e5),
      db.prepare("DELETE FROM codigos WHERE vence < ?").bind(Date.now() - 864e5),
      db.prepare("DELETE FROM registro_admin WHERE t < ?").bind(Date.now() - 730 * 864e5),
    ]).catch(() => null);
  }
}

const RUTAS_SUSPENDIDO = ["/curso/codigo", "/curso/verificar", "/curso/entrar", "/curso/clave", "/curso/pin/entrar", "/curso/yo", "/colegio/datos", "/colegio/respaldo", "/colegio/registro"];
const CABECERAS = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // Solo la propia página usa el servidor: no se responde a otros sitios
    const o = req.headers.get("Origin");
    if (req.method === "POST" && o && o !== url.origin && !(env.ORIGEN_PRUEBAS && o === env.ORIGEN_PRUEBAS)) return respuesta({ error: "Origen no permitido" }, "", 403);
    const origen = o && env.ORIGEN_PRUEBAS && o === env.ORIGEN_PRUEBAS ? o : "";
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: origen ? { "Access-Control-Allow-Origin": origen, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type, Authorization", Vary: "Origin" } : {} });
    if (url.pathname === "/" ) return Response.redirect(url.origin + "/intranet/", 302);
    const api = url.pathname === "/config" || url.pathname === "/logo" || url.pathname === "/estado" || /^\/(curso|colegio|panel)\//.test(url.pathname);
    if (!api) {
      if (env.ASSETS) return env.ASSETS.fetch(req);
      return new Response("No encontrado", { status: 404 });
    }
    if (!env.DB) return respuesta({ error: "Falta enlazar la base de datos D1 con el nombre DB." }, origen, 500);
    const db = env.DB;
    try {
      await preparar(db, env);
      await cargarAjustes(db);
      if (url.pathname === "/estado") return respuesta({ ok: true, version: VERSION, suspendido: env.SUSPENDIDO === "1", correo: !!(env.CORREO_URL && env.CORREO_CLAVE), admin: !!(await db.prepare("SELECT 1 FROM profesores WHERE admin = 1 LIMIT 1").first()) }, origen);
      if (url.pathname === "/config") return respuesta(await configPublica(db, env), origen);
      if (url.pathname === "/logo") {
        const c = await cargarColegio(db, env), m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(c.logo || "");
        if (!m) return new Response("Sin logo", { status: 404, headers: CABECERAS });
        return new Response(Uint8Array.from(atob(m[2]), (x) => x.charCodeAt(0)), { headers: { ...CABECERAS, "Content-Type": m[1], "Cache-Control": "public, max-age=86400" } });
      }
      if (req.method !== "POST") return respuesta({ error: "Usa POST." }, origen, 405);
      // Servicio suspendido (variable SUSPENDIDO = "1"): solo se puede entrar y descargar el respaldo del colegio
      if (env.SUSPENDIDO === "1" && !RUTAS_SUSPENDIDO.includes(url.pathname))
        return respuesta({ error: "La intranet de tu colegio está suspendida. La administración del colegio puede descargar el respaldo de sus datos en «Administración del colegio» › «Respaldo».", suspendida: true }, origen, 503);
      let r;
      if (url.pathname.startsWith("/curso/")) r = await rutaCurso(db, env, req, url);
      else if (url.pathname.startsWith("/colegio/")) r = await adminColegio(db, env, req, url);
      else if (url.pathname === "/panel/evaluaciones" || url.pathname.startsWith("/panel/evaluaciones/")) {
        // «Notas de todos los cursos»: la sesión de una cuenta con «Administración»
        const m = /^Sesion\s+(.+)$/.exec(req.headers.get("Authorization") || "");
        const q = m ? await quienCurso(db, m[1]) : null;
        if (!q) r = { error: "La sesión venció. Vuelve a entrar a la intranet.", estado: 401, salir: true };
        else if (!q.profe.admin) r = { error: "Solo para cuentas con «Administración».", estado: 403 };
        else if (!(await moduloActivo(db, "notas"))) r = { error: "Las notas no están activas en tu colegio.", estado: 403, apagada: true };
        else r = await evaluacionesPanel(db, url.pathname, await req.json().catch(() => ({})));
      } else r = { error: "No encontrado", estado: 404 };
      const { estado, ...datos } = r || {};
      return respuesta(datos, origen, estado || 200);
    } catch (e) {
      console.log("error", url.pathname, e && e.stack);
      return respuesta({ error: "Algo falló en el servidor. Inténtalo de nuevo." }, origen, 500);
    }
  },
  async scheduled(evento, env, ctx) {
    if (!env.DB) return;
    ctx.waitUntil((async () => { await preparar(env.DB, env); await tareas(env.DB, evento.scheduledTime); })());
  },
};
