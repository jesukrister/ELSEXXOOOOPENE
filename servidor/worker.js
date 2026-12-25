/* ==========================================================
   Intranet Docente — servidor de un colegio (Cloudflare Worker + base de datos D1)
   Cada colegio tiene su propia copia de este servidor y su propia base de datos: los datos de un colegio nunca
   se mezclan con los de otro. Las páginas (publico/) las sirve este mismo Worker.

   Qué atiende:
     GET  /config                 nombre, color, logo, cursos y asignaturas, módulos (lo lee la intranet al abrir)
     GET  /logo                   el logo del colegio (si se subió)
     GET  /estado                 versión y si la base está lista (para revisar una instalación)
     GET  /app/manifest.webmanifest  la app de las familias con el nombre, el color y el ícono del colegio
     GET  /icono/192.png ...      el ícono de la app (sale del logo; si no hay, uno genérico)
     GET  /push/clave             la llave pública para las notificaciones
     POST /push/mensajes          lo que muestra la notificación que llegó a un celular
     POST /curso/...              lo que usan los profesores (entrar, intranet, notas, anotaciones, entrevistas, agenda)
     POST /familia/...            la app de las familias y los estudiantes (entran con el RUT y su código)
     POST /direccion/...          la app para directivos y profesores jefe (resumen de los cursos y avisos)
     POST /colegio/...            administración del colegio (solo cuentas con «Administración»)
     POST /panel/evaluaciones...  «Notas de todos los cursos» (solo cuentas con «Administración»)
     POST /curso/materiales...    Banco de materiales (los profesores suben, buscan y descargan)
     POST /panel/materiales...    el banco para UTP y dirección (cuentas con «Directivo» o «Administración»)
     GET  /archivo/<enlace>/...   descarga de un material: enlace firmado que dura 10 minutos
     POST /curso/noticias...      Noticias con diseño (los profesores escriben; la dirección revisa y publica)
     GET  /foto/<enlace>          una foto o imagen de una noticia: enlace firmado que dura unas horas
     GET  /noticias/...           la página pública de noticias del colegio (si la encendió)
   Secretos (wrangler secret put): CORREO_URL y CORREO_CLAVE (script de correo), ADMIN_CORREO (primera cuenta
   de administración, se crea sola la primera vez). Opcionales: DRIVE_URL y DRIVE_CLAVE (script del Google Drive del
   colegio para el banco de materiales y las fotos de las noticias; lo normal es conectarlo después, en /admin/ › «Materiales»).
   Variables (las escribe scripts/comun.mjs desde colegios/<colegio>.json): COLEGIO_NOMBRE, COLEGIO_COLOR, PLAN
   ("intranet" = sin la app de las familias), MODULOS_APAGADOS (los que parten apagados) y SUSPENDIDO ("1" = solo se
   puede entrar y descargar el respaldo).
   ========================================================== */

// Versión de este código (se ve en /estado)
const VERSION = "2026-12-25-v1";
// Nombre del producto (aparece en los correos y en la intranet)
const PRODUCTO = "Intranet Docente";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const texto = (s) => new TextEncoder().encode(s);
// Una tabla de opciones sin nada heredado: con lo que venga de afuera, «constructor» o «toString» no son opciones
const tabla = (x) => Object.assign(Object.create(null), x);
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
  const dia = (v) => (esDia(v) ? v : "");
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
    const l = Array.isArray(v[c]) ? [...new Set(v[c].map((x) => String(x).trim().slice(0, 80)).filter(Boolean))].slice(0, 40) : [];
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
/* Contraseñas y PIN: se guarda solo su huella (PBKDF2 con una sal distinta para cada cuenta). Cloudflare deja hasta 100.000 vueltas
   por llamada: se encadenan 6, las 600.000 que recomienda OWASP. Con el secreto LLAVE_SECRETA (lo crea el instalador y vive fuera
   de la base) la huella además depende de él: quien consiga solo una copia de la base no puede ponerse a probar contraseñas.
   Se guarda «6p$huella» (cuántas veces 100.000 y si lleva la llave): si algún día cambian, las de antes siguen sirviendo. */
const VUELTAS = 6;
const hexDe = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const deB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const PARECE_TOKEN = /\b(github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,})/;
const formatoHuella = () => `${VUELTAS}${ENV.LLAVE_SECRETA ? "p" : ""}`;
async function huella(clave, sal, formato = formatoHuella()) {
  let b = texto(clave);
  if (formato.endsWith("p")) b = new Uint8Array(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", texto("clave|" + (ENV.LLAVE_SECRETA || "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), b));
  for (let i = 0; i < (parseInt(formato, 10) || 1); i++)
    b = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: texto(`${sal}|${i}`), iterations: 100000 }, await crypto.subtle.importKey("raw", b, "PBKDF2", false, ["deriveBits"]), 256));
  return `${formato}$${hexDe(b)}`;
}
// ¿Es esa la clave? Se compara con el mismo formato con que se guardó
const esClave = async (clave, sal, guardada) => mismaClave(await huella(clave, sal || "sin-cuenta", String(guardada || "").includes("$") ? String(guardada).split("$")[0] : undefined), guardada || "sin-clave");
// Las primeras que prueba cualquiera: solo números (RUT, teléfono, fechas), casi puras letras iguales, palabras típicas con un año, o el propio correo
const CLAVES_TIPICAS = /^(contrasena|contrasenia|password|passwd|pass|clave|miclave|qwerty(uiop)?|asdf(ghjkl)?|zxcvbnm|abc(d|de|def|defg|defgh)?|iloveyou|teamo|tequiero|hola|holamundo|admin(istrador|istradora|istracion)?|colegio|micolegio|escuela|liceo|profe(sor|sora)?|docente|intranet|director|directora|direccion|utp|chile|colocolo|santiago|usuario|bienvenid[oa]s?|secreto|princesa|matematicas?|lenguaje|historia|ciencias|ingles)$/;
function claveDebil(clave, correo) {
  const c = clave.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), letras = c.replace(/[^a-z]/g, ""), yo = String(correo || "").split("@")[0].replace(/[^a-z]/g, "");
  return /^[\d\s.,/-]+$/.test(c) || new Set(c).size < 5 || CLAVES_TIPICAS.test(letras) || (yo.length > 2 && letras === yo);
}
const diaChile = (t) => new Intl.DateTimeFormat("sv", { timeZone: "America/Santiago" }).format(new Date(t));
const hoyChile = () => diaChile(Date.now());
const horaDeChile = (t) => +new Intl.DateTimeFormat("en", { timeZone: "America/Santiago", hour: "numeric", hourCycle: "h23" }).format(new Date(t));
// «AAAA-MM-DD» de un día que existe (el 31 de febrero o el mes 13, no)
const esDia = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && !isNaN(new Date(v + "T12:00:00Z")) && new Date(v + "T12:00:00Z").toISOString().slice(0, 10) === v;
/* La base (D1) acepta hasta 100 datos por consulta, 2 MB por dato y 1.000 consultas por llamada. Con muchos cursos o
   estudiantes eso se pasa: las listas van como un solo dato, en JSON (`curso IN ${EN_LISTA}` con JSON.stringify(lista)). */
const EN_LISTA = "(SELECT value FROM json_each(?))";
// Guarda muchas filas con pocas consultas: cada una lee de json_each(?1) (json_extract(value, '$[0]'), '$[1]'…). consultas: [[sql, ...lo que va en ?2, ?3…]]
async function porLotes(db, filas, consultas, n = 400) {
  for (let i = 0; i < filas.length; i += n) {
    const l = JSON.stringify(filas.slice(i, i + n));
    await db.batch(consultas.map(([sql, ...fijos]) => db.prepare(sql).bind(l, ...fijos)));
  }
}
// Año escolar según el calendario de Chile: en enero y febrero todavía es el año que terminó
const anioEscolar = () => { const [y, m] = hoyChile().split("-").map(Number); return m <= 2 ? y - 1 : y; };
// Año de las listas: si el cierre de año se hizo de septiembre en adelante, ya son las del año siguiente
async function anioLista(db) { const e = await leerEstado(db, "anio_lista"); return Math.max(anioEscolar(), (e && e.anio) || 0); }
function respuesta(datos, origen, estado = 200) {
  const h = { ...CABECERAS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", ...(origen ? {} : { "Cross-Origin-Resource-Policy": "same-origin" }) };
  if (origen) { h["Access-Control-Allow-Origin"] = origen; h["Vary"] = "Origin"; }
  return new Response(JSON.stringify(datos), { status: estado, headers: h });
}
/* La conexión de quien llama, para los topes de intentos. Con IPv6 a cada casa le dan millones de direcciones (un bloque /64): todo el
   bloque cuenta como una sola; si no, bastaría con cambiar de dirección para seguir probando. */
function conexionDe(req) {
  const ip = String(req.headers.get("CF-Connecting-IP") || "?").trim().toLowerCase().slice(0, 64), v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(":")) return ip;
  const [a, b] = ip.split("::"), izq = a ? a.split(":") : [], der = b ? b.split(":") : [];
  return [...izq, ...Array(b === undefined ? 0 : Math.max(0, 8 - izq.length - der.length)).fill("0"), ...der].slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(":") + "::/64";
}
/* Lo que trae cada llamada: un objeto JSON con un tope de tamaño (más que eso llenaría la memoria del servidor), sin las llaves que
   JavaScript trata distinto («__proto__», «toString»…) y sin los signos que no se ven: controles, y los que dan vuelta el orden de
   las letras (sirven para disfrazar un nombre o un enlace). null = demasiado grande. */
const INVISIBLES = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;
const LLAVES_RARAS = new Set(["__proto__", "constructor", "prototype", "toString", "valueOf", "toJSON", "hasOwnProperty"]);
async function leerJson(req, tope) {
  if (+(req.headers.get("Content-Length") || 0) > tope) return null;
  const lector = req.body && req.body.getReader(), partes = [];
  let n = 0;
  while (lector) {
    const { done, value } = await lector.read();
    if (done) break;
    if ((n += value.length) > tope) { await lector.cancel().catch(() => null); return null; }
    partes.push(value);
  }
  const todo = new Uint8Array(n); let i = 0;
  for (const x of partes) { todo.set(x, i); i += x.length; }
  try { const d = JSON.parse(new TextDecoder().decode(todo), (k, v) => (LLAVES_RARAS.has(k) ? undefined : typeof v === "string" ? v.replace(INVISIBLES, "") : v)); return d && typeof d === "object" && !Array.isArray(d) ? d : {}; } catch (e) { return {}; }
}
const minutosTxt = (n) => (n === 1 ? "1 minuto" : `${n} minutos`);
/* Topes de intentos (contraseñas, códigos de las familias…). Cada intento se cuenta ANTES de revisar y en una sola consulta: aunque
   lleguen cientos al mismo tiempo, la base los atiende en fila y solo alcanzan a revisarse los permitidos. llaves: [[llave, tope,
   minutos]]; al llegar al tope se cierra por esos minutos, y el doble cada vez (hasta un día). Devuelve los minutos que faltan si
   está cerrado (cerrado: true) o los que habrá que esperar si este intento falla. Las llaves terminan en el día: se borran solas. */
async function tomarIntento(db, llaves) {
  const ahora = Date.now(), min = (hasta) => Math.max(1, Math.ceil((hasta - ahora) / 60000));
  const ya = (await db.prepare(`SELECT MAX(hasta) AS hasta FROM intentos WHERE ip IN ${EN_LISTA}`).bind(JSON.stringify(llaves.map(([k]) => k))).first()).hasta || 0;
  if (ya > ahora) return { cerrado: true, minutos: min(ya) };
  let hasta = 0;
  for (const [k, tope, m] of llaves) {
    const r = await db.prepare(`INSERT INTO intentos (ip, fallos, hasta) VALUES (?1, 1, 0) ON CONFLICT(ip) DO UPDATE SET fallos = fallos + 1,
      hasta = CASE WHEN fallos + 1 >= ?2 THEN ?3 + MIN(?4 * (1 << MIN(fallos + 1 - ?2, 12)), 86400000) ELSE 0 END WHERE hasta <= ?3 RETURNING hasta`).bind(k, tope, ahora, m * 60000).first();
    if (!r) return { cerrado: true, minutos: m };
    hasta = Math.max(hasta, r.hasta);
  }
  return { cerrado: false, minutos: hasta ? min(hasta) : 0 };
}
const soltarIntentos = (db, llaves) => db.prepare(`DELETE FROM intentos WHERE ip IN ${EN_LISTA}`).bind(JSON.stringify(llaves.map(([k]) => k))).run();
const DURACION_PROFE = 120 * 864e5, CLAVE_MIN = 10;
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
// Llave propia para firmar las sesiones (se crea sola la primera vez)
const CON_SECRETO = ["curso", "familia", "equipo", "codigo", "codigo-app"];
async function llaveCurso(db, uso = "curso", sinSecreto = false) {
  let k = await leerEstado(db, "llave_curso");
  if (!k) {
    await db.prepare("INSERT OR IGNORE INTO estado (k, v) VALUES ('llave_curso', ?)").bind(JSON.stringify(b64url(crypto.getRandomValues(new Uint8Array(32))))).run();
    k = await leerEstado(db, "llave_curso");
  }
  // Las sesiones y los códigos además dependen del secreto LLAVE_SECRETA (fuera de la base): con una copia de la base no se puede
  // fabricar una sesión ni leer el código de una familia
  const s = CON_SECRETO.includes(uso) && ENV.LLAVE_SECRETA && !sinSecreto ? `|${ENV.LLAVE_SECRETA}` : "";
  return crypto.subtle.importKey("raw", texto(uso + "|" + k + s), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
// ¿Está puesto el secreto, y es el de siempre? Si lo cambian, los códigos que ya se imprimieron para las familias dejan de servir:
// se ve en /estado y al revisar los colegios (scripts/estado-colegios.mjs)
async function estadoLlave(db) {
  if (!ENV.LLAVE_SECRETA) return "falta";
  const marca = hexDe(await crypto.subtle.sign("HMAC", await llaveCurso(db, "codigo"), texto("marca"))).slice(0, 16), antes = await leerEstado(db, "llave_marca");
  if (!antes) await guardarEstado(db, "llave_marca", marca);
  return !antes || antes === marca ? "ok" : "cambiada";
}
// Código de perfil para CorrigeYa dentro de la intranet: con él, CorrigeYa guarda aparte los datos de cada profe en
// el navegador (en un computador compartido, cada uno ve solo lo suyo). Firmado con la llave del colegio.
async function perfilCorrigeYa(db, correo) {
  const f = new Uint8Array(await crypto.subtle.sign("HMAC", await llaveCurso(db, "corrigeya-perfil"), texto(String(correo || ""))));
  return [...f.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sesionCurso(db, datos, duracion) {
  const p = b64url(texto(JSON.stringify({ ...datos, i: Date.now(), e: Date.now() + duracion })));
  return p + "." + b64url(await crypto.subtle.sign("HMAC", await llaveCurso(db), texto(p)));
}
/* Sesión de un profesor. k: cuándo escribió por última vez su contraseña o un código del correo (la administración lo pide cada 12
   horas); c: acaba de entrar con un código; corta: la de un PIN o la de un computador compartido (dura 12 horas y no se renueva). */
const sesionProfe = (db, correo, v, mas = {}) => sesionCurso(db, { r: "p", id: correo, v, ...mas }, mas.corta ? DURACION_PIN : DURACION_PROFE);
const CONFIRMADO = 12 * 3600e3;
const faltaConfirmar = (q) => !(q.sesionDatos && Date.now() - (q.sesionDatos.k || 0) < CONFIRMADO);
const PIDE_CLAVE = { error: "Por seguridad, escribe tu contraseña para abrir la administración.", estado: 403, pideClave: true };
/* Segundo paso. Las cuentas que ven a todo el colegio («Administración» y «Directivo») confirman con un código al correo la
   primera vez en cada equipo: aunque alguien consiga la contraseña, sin el correo no entra. Con el módulo «dosPasos», todos los
   profesores. El equipo guarda un comprobante firmado (dura 180 días y deja de servir al cambiar la contraseña). */
const DURACION_EQUIPO = 180 * 864e5;
async function comprobanteEquipo(db, correo, v) {
  const k = await llaveCurso(db, "equipo"), p = b64url(texto(JSON.stringify({ q: hexDe(await crypto.subtle.sign("HMAC", k, texto("cuenta|" + correo))).slice(0, 24), v, e: Date.now() + DURACION_EQUIPO })));
  return p + "." + b64url(await crypto.subtle.sign("HMAC", k, texto(p)));
}
async function equipoConocido(db, correo, v, lista) {
  const k = await llaveCurso(db, "equipo"), yo = hexDe(await crypto.subtle.sign("HMAC", k, texto("cuenta|" + correo))).slice(0, 24);
  for (const x of (Array.isArray(lista) ? lista : []).slice(0, 12)) {
    const m = typeof x === "string" && /^([A-Za-z0-9_-]{10,300})\.([A-Za-z0-9_-]{20,})$/.exec(x);
    if (!m || !(await crypto.subtle.verify("HMAC", k, deB64url(m[2]), texto(m[1])))) continue;
    let d; try { d = JSON.parse(new TextDecoder().decode(deB64url(m[1]))); } catch (e) { continue; }
    if (d.q === yo && d.v === v && d.e > Date.now()) return true;
  }
  return false;
}
async function entrarProfe(db, env, ip, d) {
  const r = await revisarClave(db, ip, normalizarCorreo(d.correo), String(d.clave || "").slice(0, 100)), p = r.p;
  if (!p) return r;
  if ((p.admin || p.directivo || (await moduloActivo(db, "dosPasos"))) && env.CORREO_URL && env.CORREO_CLAVE && !(await equipoConocido(db, p.correo, p.version, d.equipos))) {
    const c = await mandarCodigo(db, env, ip, p.correo, p.nombre, "profe", p.correo, "equipo");
    // (429: el código de hace un momento todavía sirve)
    return c.error && c.estado !== 429 ? c : { ...(c.error ? c : {}), pideCodigo: true, correo: ocultarCorreo(p.correo) };
  }
  return { sesion: await sesionProfe(db, p.correo, p.version, { k: Date.now(), ...(d.corta ? { corta: 1 } : {}) }) };
}
// Quién es la sesión: { rol: "profe", profe }. null si venció o ya no está en la lista de profesores.
async function quienCurso(db, sesion) {
  const m = typeof sesion === "string" && /^([A-Za-z0-9_-]{10,400})\.([A-Za-z0-9_-]{20,})$/.exec(sesion);
  if (!m || !(await crypto.subtle.verify("HMAC", await llaveCurso(db), deB64url(m[2]), texto(m[1])))) return null;
  let d; try { d = JSON.parse(new TextDecoder().decode(deB64url(m[1]))); } catch (e) { return null; }
  if (!d || d.e < Date.now()) return null;
  const q = await quienDe(db, d);
  if (q && d.s) q.soporte = true;
  if (q) q.sesionDatos = d;
  return q;
}
/* Límite de envíos: cada correo, 1 código por minuto, 6 por hora y 12 al día; cada conexión, 120 por hora (en un colegio todos salen a
   internet por la misma: el primer día piden su código uno tras otro). El envío se anota ANTES de mandar el correo, en una sola
   consulta: pedir cientos al mismo tiempo no llena la casilla de nadie ni gasta los correos del día. */
async function puedeEnviarCodigo(db, ip, correo, t) {
  const hora = t - 3600e3, dia = t - 864e5;
  await db.prepare("DELETE FROM envios_codigo WHERE t < ?").bind(dia).run();
  const r = await db.prepare(`INSERT INTO envios_codigo (ip, correo, t) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM envios_codigo WHERE ip = ?1 AND t > ?4) < 120
    AND (SELECT COUNT(*) FROM envios_codigo WHERE correo = ?2 AND t > ?4) < 6 AND (SELECT COUNT(*) FROM envios_codigo WHERE correo = ?2) < 12
    AND NOT EXISTS (SELECT 1 FROM envios_codigo WHERE correo = ?2 AND t > ?3 - 60000)`).bind(ip, correo, t, hora).run();
  if (r.meta.changes) return "";
  const c = await db.prepare("SELECT COUNT(*) AS dia, COALESCE(SUM(t > ?2), 0) AS n, MAX(t) AS ult FROM envios_codigo WHERE correo = ?1").bind(correo, hora).first();
  return c.ult && t - c.ult < 60e3 && c.n < 6 ? "Ya enviamos un código hace menos de un minuto. Revisa el correo (también la carpeta de spam)."
    : c.dia >= 12 ? "Hoy ya se enviaron muchos códigos a este correo. Usa el último que llegó o inténtalo mañana." : "Se enviaron muchos códigos. Espera una hora e inténtalo de nuevo.";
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
    body: JSON.stringify({ clave: env.CORREO_CLAVE, cuenta: env.COLEGIO_NOMBRE || "", ...datos }) }).catch((e) => ({ ok: false, status: 0, text: async () => String(e && e.message || e) }));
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
      : /^\s*cupo\s*$/i.test(resp) ? "Este colegio ya usó su parte de los correos de hoy (la cuenta de Google que los envía tiene un tope diario)."
      : !r.ok ? causaScript(r, resp, "correos")
      : "El script respondió algo inesperado.",
  })).run();
  return false;
}
// Envía un código de 6 dígitos al correo con el script de Google y lo guarda (solo su huella) por 15 minutos.
const huellaCodigo = async (db, llave, codigo) => hexDe(await crypto.subtle.sign("HMAC", await llaveCurso(db, "codigo"), texto(llave + "|" + codigo)));
async function mandarCodigo(db, env, ip, correo, nombre, quien, llave, motivo) {
  const t = Date.now(), espera = await puedeEnviarCodigo(db, ip, correo, t);
  if (espera) return { error: espera, estado: 429 };
  const codigo = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
  const hash = await huellaCodigo(db, llave, codigo);
  if (!(await llamarCorreo(db, env, { tipo: "codigo", para: correo, codigo, nombre, quien, ...(motivo ? { motivo } : {}), colegio: (await cargarColegio(db)).nombre }))) {
    await db.prepare("DELETE FROM envios_codigo WHERE ip = ? AND correo = ? AND t = ?").bind(ip, correo, t).run();
    return { error: "No se pudo enviar el correo con el código. Inténtalo de nuevo en unos minutos.", estado: 502 };
  }
  await db.prepare("INSERT INTO codigos (correo, hash, vence, intentos) VALUES (?1, ?2, ?3, 0) ON CONFLICT(correo) DO UPDATE SET hash = ?2, vence = ?3, intentos = 0").bind(llave, hash, Date.now() + VIGENCIA_CODIGO).run();
  return { ok: true, correo: ocultarCorreo(correo) };
}
// Revisa el código escrito: true si es correcto (y lo borra), o el error. 5 intentos y hay que pedir otro: cada uno se cuenta antes
// de revisarlo, en la misma consulta, y el bueno sirve una sola vez (aunque lleguen varios al mismo tiempo).
async function comprobarCodigo(db, llave, codigo) {
  codigo = String(codigo || "").replace(/\D/g, "");
  const reg = await db.prepare("UPDATE codigos SET intentos = intentos + 1 WHERE correo = ? AND intentos < 5 AND vence > ? RETURNING hash, intentos").bind(llave, Date.now()).first();
  if (!reg) return { error: "El código venció. Pide uno nuevo.", estado: 401 };
  const hash = await huellaCodigo(db, llave, codigo);
  if (!(await mismaClave(hash, reg.hash))) return { error: reg.intentos >= 5 ? "Código incorrecto. Pide uno nuevo." : "Código incorrecto. Revísalo e inténtalo otra vez.", estado: 401 };
  const r = await db.prepare("DELETE FROM codigos WHERE correo = ? AND hash = ?").bind(llave, reg.hash).run();
  if (!r.meta.changes) return { error: "Ese código ya se usó. Pide uno nuevo.", estado: 401 };
  // Ya se usó: si entra enseguida en otro equipo puede pedir otro sin esperar el minuto (los topes de la hora y del día siguen)
  await db.prepare("UPDATE envios_codigo SET t = t - 60000 WHERE correo = ?1 AND t > ?2 - 60000").bind(llave, Date.now()).run();
  return true;
}
/* Contraseña equivocada: con 5 intentos seguidos a una cuenta desde la misma conexión hay que esperar 15 minutos (y el doble
   cada vez). Como un colegio entero sale a internet por una sola conexión, el tope de la conexión es mucho más alto y vuelve a
   cero cuando alguien entra bien. El de la cuenta frena a quien prueba desde muchas conexiones; igual se puede entrar con el
   código que llega al correo. Devuelve { p } (la cuenta) o el error. */
const TOPE_CUENTA = 40;
async function revisarClave(db, ip, correo, clave) {
  const hoy = hoyChile(), llaves = [[`curso|${ip}|${hoy}`, 60, 15], ...(correo ? [[`clave|${ip}|${correo}|${hoy}`, 5, 15], [`cuenta|${correo}|${hoy}`, TOPE_CUENTA, 60]] : [])];
  const i = await tomarIntento(db, llaves);
  if (i.cerrado) return { error: `Demasiados intentos. Espera ${minutosTxt(i.minutos)} e inténtalo de nuevo, o entra con «Primera vez u olvidé mi contraseña».`, estado: 429 };
  const p = correo && await db.prepare("SELECT * FROM profesores WHERE correo = ?").bind(correo).first();
  if (p && !p.hash) return { error: "Aún no creas tu contraseña. Toca «Primera vez u olvidé mi contraseña».", estado: 401 };
  // (aunque la cuenta no exista se hace el mismo trabajo: el tiempo de respuesta no dice si está en la lista)
  const bien = await esClave(clave, p ? p.sal : "", p ? p.hash : "");
  if (p && clave && bien) {
    await soltarIntentos(db, llaves);
    // Guardada con menos vueltas o sin la llave secreta: se guarda de nuevo, sin que la persona haga nada
    if (!String(p.hash).startsWith(formatoHuella() + "$")) await db.prepare("UPDATE profesores SET hash = ? WHERE correo = ? AND hash = ?").bind(await huella(clave, p.sal), p.correo, p.hash).run();
    return { p };
  }
  if (p && i.minutos >= 60 && ((await db.prepare("SELECT fallos FROM intentos WHERE ip = ?").bind(`cuenta|${correo}|${hoy}`).first()) || {}).fallos === TOPE_CUENTA)
    await registrar(db, correo, "seguridad", `${TOPE_CUENTA} contraseñas equivocadas en el día: la cuenta quedó en espera`);
  return { error: i.minutos ? `Correo o contraseña incorrectos. Por seguridad, espera ${minutosTxt(i.minutos)} antes de volver a intentar, o entra con «Primera vez u olvidé mi contraseña».` : "Correo o contraseña incorrectos.", estado: 401 };
}
// Revisa una fecha que envía un profesor
function limpiarFecha(f, cursos) {
  const fecha = String(f.fecha || "");
  const fin = String(f.fin || "");
  const curso = String(f.curso || "");
  if (!cursos.includes(curso)) return { error: "No tienes ese curso asignado." };
  if (!esDia(fecha)) return { error: fecha ? "Esa fecha no existe: revisa el día y el mes." : "Elige la fecha." };
  const titulo = String(f.titulo || "").trim().slice(0, 120);
  if (!titulo) return { error: "Escribe un título, por ejemplo «Prueba de Matemática»." };
  const todo = JSON.stringify(f);
  if (PARECE_TOKEN.test(todo)) return { error: "El texto parece incluir una clave. No se guardó." };
  return { curso, fecha, fin: esDia(fin) && fin > fecha ? fin : "", hora: String(f.hora || "").trim().slice(0, 30), titulo,
    tipo: TIPOS_FECHA.includes(f.tipo) ? f.tipo : "otro", descripcion: String(f.descripcion || "").trim().slice(0, 800), asignatura: String(f.asignatura || "").trim().slice(0, 80) };
}
// La agenda muestra desde hace 45 días en adelante. El tope cuenta desde la última: si se pasara, faltarían las más antiguas,
// nunca las que vienen
const agendaDesde = () => diaChile(Date.now() - 45 * 864e5);
const fechasDe = async (db, cursos) => !cursos.length ? [] : (await db.prepare(
  `SELECT id, curso, fecha, fin, hora, titulo, tipo, descripcion, autor, asignatura, correo FROM fechas_curso WHERE curso IN ${EN_LISTA} AND COALESCE(NULLIF(fin, ''), fecha) >= ? ORDER BY fecha DESC, hora DESC, id DESC LIMIT 4000`)
  .bind(JSON.stringify(cursos), agendaDesde()).all()).results.reverse();
// Correos que no están en la lista: máximo 40 por hora desde una misma conexión (en un colegio todos salen por la misma)
const TOPE_NO_ENCONTRADO = 40;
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
  const l = JSON.stringify(cursos);
  return {
    est: new Map((await db.prepare(`SELECT curso, COUNT(*) AS n FROM estudiantes WHERE curso IN ${EN_LISTA} GROUP BY curso`).bind(l).all()).results.map((r) => [r.curso, r.n])),
    apo: new Map((await db.prepare(`SELECT e.curso, COUNT(*) AS n FROM apoyos a JOIN estudiantes e ON e.rut = a.rut WHERE e.curso IN ${EN_LISTA} GROUP BY e.curso`).bind(l).all()).results.map((r) => [r.curso, r.n])),
    salas: new Set((await db.prepare(`SELECT curso FROM salas WHERE anio = ? AND curso IN ${EN_LISTA}`).bind(anio, l).all()).results.map((r) => r.curso)),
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
// La lista de un curso en orden: por apellido, o como la dejó fijada el colegio (`o`: su fila de orden_lista)
function enOrden(filas, o) {
  const est = filas.map((e) => ({ ...e, ...nombreLista(e.nombre, e.correo), nombre: nombreBonito(e.nombre) })).sort((a, b) => a.orden.localeCompare(b.orden, "es"));
  let fijo = null;
  if (o) { try { fijo = JSON.parse(o.datos); } catch (e) { fijo = null; } }
  if (!Array.isArray(fijo) || !fijo.length) return { est, fijado: null };
  const pos = new Map(fijo.map((r, i) => [r, i]));
  const lista = [...est.filter((e) => pos.has(e.rut)).sort((a, b) => pos.get(a.rut) - pos.get(b.rut)), ...est.filter((e) => !pos.has(e.rut)).map((e) => ({ ...e, nuevo: true }))];
  return { est: lista, fijado: { por: o.por_nombre || "", t: o.t } };
}
async function estudiantesEnOrden(db, anio, curso) {
  const filas = (await db.prepare("SELECT rut, nombre, correo FROM estudiantes WHERE curso = ?").bind(curso).all()).results;
  return enOrden(filas, await db.prepare("SELECT datos, por_nombre, t FROM orden_lista WHERE anio = ? AND curso = ?").bind(anio, curso).first());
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
    const nueva = !q.soporte && !d0.corta && d0.e && d0.e - Date.now() < DURACION_PROFE - 7 * 864e5 && dv
      ? { nuevaSesion: await sesionProfe(db, p.correo, dv.version, d0.k ? { k: d0.k } : {}) } : {};
    // Para el menú: los módulos que el colegio tiene activos
    const mo = (await cargarColegio(db)).modulos, act = (k) => !!mo[k];
    const aj = await cargarAjustes(db);
    return { ...nueva, anio, nombre: p.nombre || "", correo: p.correo, admin: !!p.admin, directivo: !!p.directivo, notas: act("notas"), graficos: false, menu: true, anotaciones: act("anotaciones"),
      clases: false, agenda: act("agenda"), informes: false, entrevistas: act("entrevistas"), alertas: false, ordenLista: act("ordenLista"), libro: act("notas") && act("libro"), observaciones: false, notasAnio: act("notas") && act("notasAnio"), extensiones: false, borradores: act("borradores"),
      materiales: act("materiales"), materialesFam: act("app") && act("appMateriales"),
      noticias: act("noticias"), ...(act("noticias") ? { noticiasFam: noticiasEnApp(mo), noticiasWeb: noticiasEnWeb(mo), noticiasN: await cuentaNoticias(db, p.correo) } : {}),
      pruebas: act("pruebas"), ...(act("pruebas") ? { corrigeya: { perfil: await perfilCorrigeYa(db, p.correo) } } : {}),
      ...((await ordenTodos()) ? { ordenTodos: true, cursosOrden: await cursosConOrden(db, anio, jefes) } : {}), anioClases: { inicio: aj.inicioClases, fin: aj.finClases, invInicio: aj.invInicio, invFin: aj.invFin },
      app: {}, tipos: TIPOS_APOYO, medidas: MEDIDAS_APOYO, salaMax: SALA_MAX,
      cursos: cursos.map((x) => { const j = jefes.get(x), a = (p.asignaturas || {})[x];
        return { curso: x, jefe: !!j && j.correo === p.correo, jefeNombre: j ? j.nombre : "", hago: p.cursos.includes(x), asigs: Array.isArray(a) ? a : [], estudiantes: c.est.get(x) || 0, apoyos: c.apo.get(x) || 0, sala: c.salas.has(x) }; }) };
  }
  // Pruebas y hojas de respuestas (CorrigeYa dentro de la intranet): el colegio, el profe y sus cursos, cada uno con sus
  // asignaturas y la lista en orden (N° de lista, nombre y si es PIE o PACI). Nunca el RUT ni el detalle de los apoyos.
  if (ruta === "/curso/intranet/corrigeya") {
    const col = await cargarColegio(db);
    if (!col.modulos.pruebas) return { error: "Las pruebas y hojas de respuestas no están activas en tu colegio.", estado: 403 };
    const orden = col.cursos.map((c) => c.nombre), pos = (c) => (orden.indexOf(c) + 1) || 999;
    const l = JSON.stringify(cursos), por = (filas) => { const m = new Map(); filas.forEach((f) => m.set(f.curso, [...(m.get(f.curso) || []), f])); return m; };
    const est = por((await db.prepare(`SELECT curso, rut, nombre, correo FROM estudiantes WHERE curso IN ${EN_LISTA}`).bind(l).all()).results);
    const fijas = new Map((await db.prepare(`SELECT curso, datos, por_nombre, t FROM orden_lista WHERE anio = ? AND curso IN ${EN_LISTA}`).bind(anio, l).all()).results.map((o) => [o.curso, o]));
    const conPie = new Set((await db.prepare(`SELECT a.rut, a.datos FROM apoyos a JOIN estudiantes e ON e.rut = a.rut WHERE e.curso IN ${EN_LISTA}`).bind(l).all()).results
      .filter((a) => { try { const t = JSON.parse(a.datos).tipos; return Array.isArray(t) && (t.includes("PIE") || t.includes("PACI")); } catch (e) { return false; } })
      .map((a) => a.rut));
    const lista = [...cursos].sort((a, b) => pos(a) - pos(b) || a.localeCompare(b, "es", { numeric: true })).map((x) => {
      const asigs = (p.asignaturas || {})[x];
      return { curso: x, asignaturas: Array.isArray(asigs) ? asigs : [],
        estudiantes: enOrden(est.get(x) || [], fijas.get(x)).est.filter((e) => e.nombre).map((e, i) => ({ n: i + 1, nombre: e.nombre, ...(conPie.has(e.rut) ? { pie: true } : {}) })) };
    });
    return { colegio: { nombre: col.nombre, logo: col.logo }, profesor: { nombre: p.nombre || "" }, anio, cursos: lista };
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
/* ---------- Copias de los datos del colegio ----------
   Lo que va en la copia de cada noche y en la que descarga la administración: [tabla, columnas]. Los códigos de la app y
   las contraseñas no van. De los materiales y las noticias van los datos: los archivos y las fotos están en Google Drive. */
const TABLAS_COPIA = [
  ["estudiantes", "*"], ["profesores", "correo, nombre, cursos, asignaturas, admin, directivo"], ["jefaturas", "*"], ["apoyos", "*"], ["salas", "*"], ["orden_lista", "*"],
  ["evaluaciones", "*"], ["anotaciones", "*"], ["entrevistas", "*"], ["fechas_curso", "*"], ["avisos", "*"], ["autorizacion_imagen", "*"],
  ["materiales", () => COLUMNAS_MAT], ["noticias", "*"], ["noticias_fotos", "*"],
];
// Una fila de la base no puede pasar de 2 MB: cada tabla se copia por partes de 600.000 letras como mucho (con tildes y
// otros signos, bajo ese límite)
const PARTE_MAX = 600e3;
// Las filas que siguen a `desde` (rowid), hasta llenar una parte: { filas: [en JSON], hasta, fin }
async function parteDeTabla(db, [tabla, cols], desde) {
  const filas = [], c = typeof cols === "function" ? cols() : cols;
  let largo = 0, hasta = desde;
  for (;;) {
    const l = (await db.prepare(`SELECT rowid AS _r, ${c} FROM ${tabla} WHERE rowid > ? ORDER BY rowid LIMIT 400`).bind(hasta).all()).results;
    for (const { _r, ...x } of l) {
      const j = JSON.stringify(x);
      if (filas.length && largo + j.length > PARTE_MAX) return { filas, hasta, fin: false };
      filas.push(j); largo += j.length + 1; hasta = _r;
    }
    if (l.length < 400) return { filas, hasta, fin: true };
  }
}
/* La copia de cada noche queda en respaldo_diario, de a pocas partes por minuto entre las 3 y las 6 de la mañana de Chile
   (tabla|0, tabla|1…, más «colegio|0» con la configuración). Si una tabla falla, las demás se copian igual: se intenta hasta
   5 veces, queda anotada en `fallas` (lo ven /admin/ y scripts/estado-colegios.mjs) y sus copias anteriores no se borran. */
const PARTES_POR_MINUTO = 6, DIAS_DE_COPIAS = 30;
async function respaldoDiario(db, cuando) {
  const t = +new Date(cuando || Date.now()), hora = horaDeChile(t);
  if (hora < 3 || hora > 5) return 0;
  const dia = diaChile(t), antes = (await leerEstado(db, "respaldo_diario")) || {};
  if (antes.dia === dia && antes.listo) return 0;
  const e = antes.dia === dia && antes.van ? antes : { dia, listo: false, hechas: [], van: {}, fallas: {}, ultima: antes.listo && !Object.keys(antes.fallas || {}).length ? antes.dia : antes.ultima || "" };
  const guardar = (parte, datos) => db.prepare("INSERT INTO respaldo_diario (dia, parte, datos, t) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(dia, parte) DO UPDATE SET datos = ?3, t = ?4").bind(dia, parte, datos, Date.now()).run();
  const anotar = () => { e.t = Date.now(); return guardarEstado(db, "respaldo_diario", e); };
  const configuracion = async () => { const c = {}; for (const k of ["colegio", "ajustes", "faltas", "anio_lista"]) c[k] = await leerEstado(db, k); return JSON.stringify([c]); };
  const pendiente = ([k]) => !e.hechas.includes(k) && ((e.fallas[k] || {}).n || 0) < 5;
  let n = 0;
  for (const x of [["colegio"], ...TABLAS_COPIA]) {
    const k = x[0];
    while (n < PARTES_POR_MINUTO && pendiente(x)) {
      n++;
      try {
        if (k === "colegio") { await guardar("colegio|0", await configuracion()); e.hechas.push(k); }
        else {
          const { parte = 0, desde = 0 } = e.van[k] || {}, p = await parteDeTabla(db, x, desde);
          await guardar(`${k}|${parte}`, `[${p.filas.join(",")}]`);
          if (p.fin) { e.hechas.push(k); delete e.van[k]; } else e.van[k] = { parte: parte + 1, desde: p.hasta };
        }
        if (e.hechas.includes(k)) delete e.fallas[k];
      } catch (err) {
        console.log("copia de la noche", k, err && err.message);
        e.fallas[k] = { n: ((e.fallas[k] || {}).n || 0) + 1, error: String((err && err.message) || err).slice(0, 200) };
        break; // sigue con otra tabla; esta se intenta de nuevo en el próximo minuto
      }
      await anotar();
    }
  }
  if (![["colegio"], ...TABLAS_COPIA].some(pendiente)) {
    e.listo = true;
    if (!Object.keys(e.fallas).length) e.ultima = dia;
    await db.prepare(`DELETE FROM respaldo_diario WHERE dia < ? AND substr(parte, 1, instr(parte || '|', '|') - 1) NOT IN ${EN_LISTA}`).bind(diaChile(t - DIAS_DE_COPIAS * 864e5), JSON.stringify(Object.keys(e.fallas))).run();
  }
  await anotar();
  return n;
}
// Cómo va la copia de cada noche (para /admin/ y /estado): el último día que quedó completa y qué tablas fallan
async function estadoCopias(db) {
  const e = await leerEstado(db, "respaldo_diario").catch(() => null);
  return e ? { dia: e.dia || "", listo: !!e.listo, ultima: e.ultima || "", fallas: Object.keys(e.fallas || {}) } : null;
}
// La copia completa que descarga la administración: se lee y se envía por partes, así no importa cuánto tenga el colegio.
// Termina en "completo":true: si se corta, el navegador lo nota.
async function* copiaCompleta(db, env) {
  yield JSON.stringify({ producto: PRODUCTO, version: VERSION, fecha: new Date().toISOString(), colegio: await cargarColegio(db, env, true), ajustes: await cargarAjustes(db, true), faltas: await leerFaltas(db) }).slice(0, -1);
  for (const x of TABLAS_COPIA) {
    yield `,\n"${x[0]}":[`;
    for (let desde = 0, fin = false, coma = ""; !fin;) {
      const p = await parteDeTabla(db, x, desde);
      if (p.filas.length) { yield coma + p.filas.join(",\n"); coma = ",\n"; }
      desde = p.hasta; fin = p.fin;
    }
    yield "]";
  }
  yield ',\n"completo":true}';
}
const TIPOS_EVALUACION = ["Prueba", "Guía", "Trabajo", "Control", "Disertación", "Tarea", "Otra"];
// Notas de proceso y de producto: la intranet muestra cada grupo con su promedio
const GRUPOS_EVALUACION = ["proceso", "producto"];
// 1° o 2° semestre: el que eligió el profesor; si no, según la fecha (o el día en que se guardó) y «Ajustes»
const semestreDeFecha = (iso) => (String(iso || "").slice(5, 10) >= AJUSTES.segundoSemestre ? "2" : "1");
const semestreDe = (e) => (["1", "2"].includes(e.semestre) ? e.semestre : semestreDeFecha(e.fecha || new Date((e.t || Date.now()) - 3 * 3600e3).toISOString().slice(0, 10)));
const GRAVEDAD_ANOT = tabla({ leve: "Falta leve", grave: "Falta grave", gravisima: "Falta gravísima" });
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
    const hoy = hoyChile();
    return { anio, curso, jefe: soyJefe, faltas, avisoApo: !!(col.modulos.app && col.modulos.appAnotaciones), encargado: col.encargado, reglamento: col.reglamento, conAviso: col.avisar.length > 0,
      estudiantes: est.map((e) => ({ id: ids.get(e.rut), nombre: e.nombre || "", corto: e.corto, apo: false })),
      anotaciones: filas.filter((a) => ids.has(a.rut)).map((a) => { const av = a.avisos ? JSON.parse(a.avisos) : {}, f = a.falta ? JSON.parse(a.falta) : {};
        return { id: a.id, est: ids.get(a.rut), g: a.gravedad, c: a.codigo, corto: f.corto || "", asig: a.asignatura || "", autor: a.autor_nombre || a.autor, mio: a.autor === p.correo, t: a.t,
          insp: av.insp || 0, apo: av.apo || 0, borrable: a.autor === p.correo && a.gravedad === "leve" && diaChile(a.t) === hoy && !q.soporte }; }), ...(extra || {}) };
  };
  if (ruta === "/curso/anotaciones") return datos();
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  if (ruta === "/curso/anotaciones/borrar") {
    const a = await db.prepare("SELECT id, autor, gravedad, t FROM anotaciones WHERE id = ? AND anio = ? AND curso = ?").bind(+d.aid || 0, anio, curso).first();
    if (!a) return { error: "Esa anotación ya no está.", estado: 404 };
    if (a.autor !== p.correo) return { error: "Solo quien la anotó puede borrarla.", estado: 403 };
    if (a.gravedad !== "leve") return { error: `Las faltas graves y gravísimas ya se avisaron: si fue un error, avísale a ${col.encargado}.`, estado: 400 };
    if (diaChile(a.t) !== hoyChile()) return { error: "Solo se puede borrar el mismo día en que se anotó.", estado: 400 };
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
    // Con «Anotaciones en la app»: aviso al celular del apoderado (sin lo que escribió el profesor)
    if (col.modulos.app && col.modulos.appAnotaciones) {
      const eps = await endpointsDe(db, [e.rut], true);
      if (eps.length) await encolarMensajes(db, eps.map((ep) => [ep, `${GRAVEDAD_ANOT[falta.g]}: ${primerNombre(e.nombre)}`, `${falta.corto}${asig ? ` (${asig})` : ""}. Más detalles en la app del colegio.`]), "/app/#anotaciones");
      avisos.apo = eps.length;
    }
    await db.prepare("UPDATE anotaciones SET avisos = ? WHERE id = ?").bind(JSON.stringify({ insp: n, ...(avisos.apo ? { apo: avisos.apo } : {}) }), r.id).run();
  }
  return datos({ nueva: r.id, avisos });
}
const MOTIVOS_ENTREVISTA = ["Rendimiento académico", "Asistencia o atrasos", "Conducta o convivencia", "Bienestar socioemocional", "La pidió el apoderado", "Seguimiento de acuerdos", "Otro motivo"];
const CON_ENTREVISTA = tabla({ apoderado: "Apoderado/a", estudiante: "Estudiante", ambos: "Estudiante y apoderado/a", otro: "Otra persona" });
// Los cursos de un profesor en la intranet (donde hace clases o es jefe) y de cuáles es jefe
// (quien se marcó a sí mismo como jefe ve las entrevistas de los demás recién cuando la administración lo confirma)
async function cursosDelProfe(db, p) {
  const suyos = [...(await jefesDe(db, await anioLista(db)))].filter(([, j]) => j.correo === p.correo);
  return { cursos: [...new Set([...p.cursos, ...suyos.map(([c]) => c)])], jefe: new Set(suyos.filter(([, j]) => !j.solo || p.admin).map(([c]) => c)), porConfirmar: suyos.filter(([, j]) => j.solo && !p.admin).map(([c]) => c) };
}
async function entrevistasProfe(db, q, ruta, d) {
  if (q.rol !== "profe") return { error: "Solo para profesores.", estado: 403 };
  const p = q.profe, anio = anioEscolar(), { cursos, jefe, porConfirmar } = await cursosDelProfe(db, p);
  const lista = async (extra) => {
    const jc = [...jefe];
    const filas = (await db.prepare(`SELECT * FROM entrevistas WHERE anio = ? AND (autor = ? OR curso IN ${EN_LISTA}) ORDER BY fecha DESC, t DESC LIMIT 2000`)
      .bind(anio, p.correo, JSON.stringify(jc)).all()).results;
    const ids = await idsIntranet(db, [...new Set(filas.map((f) => f.rut))]);
    return { anio, motivos: MOTIVOS_ENTREVISTA, con: CON_ENTREVISTA, jefe: jc, ...(porConfirmar.length ? { porConfirmar } : {}),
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
  if (!esDia(fecha) || Math.abs(+fecha.slice(0, 4) - anio) > 1) return { error: "Revisa la fecha de la entrevista.", estado: 400 };
  const con = CON_ENTREVISTA[x.con] ? x.con : "", motivo = MOTIVOS_ENTREVISTA.includes(x.motivo) ? x.motivo : "";
  if (!con) return { error: "Elige con quién fue la entrevista.", estado: 400 };
  if (!motivo) return { error: "Elige el motivo de la entrevista.", estado: 400 };
  const asistentes = corto(x.asistentes, 160), temas = largo(x.temas, 3000);
  const acuerdos = (Array.isArray(x.acuerdos) ? x.acuerdos : []).slice(0, 12).map((a) => ({ t: largo(a && a.t, 400), f: esDia(String((a && a.f) || "")) ? String(a.f) : "", hecho: !!(a && a.hecho) })).filter((a) => a.t);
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
  const deLaLista = (n) => Object.fromEntries(Object.entries(n).filter(([r]) => ids.has(r)));
  if (ruta === "/curso/evaluaciones") {
    const leer = async () => (await db.prepare("SELECT * FROM evaluaciones WHERE anio = ? AND curso = ? ORDER BY COALESCE(fecha, '') DESC, t DESC").bind(anio, curso).all()).results;
    const filas = await leer();
    const vistas = filas.filter((e) => soyJefe || puede(e.asignatura));
    // Con la app de las familias: cuántos estudiantes con nota aún no saben de ella (las nuevas se avisan solas)
    const avisos = (await notasFamilia(db)) && !q.soporte;
    const sinAvisar = (e) => { const ya = new Set(e.avisados ? JSON.parse(e.avisados) : []), n = JSON.parse(e.notas || "{}"); return Object.keys(n).filter((r) => n[r] && ids.has(r) && !ya.has(r)).length; };
    return { anio, curso, tipos: TIPOS_EVALUACION, asignaturas: mias, jefe: soyJefe, pesoProceso: AJUSTES.pesoProceso, segundoSemestre: AJUSTES.segundoSemestre, avisos,
      evaluaciones: vistas.map((e) => {
        const n = JSON.parse(e.notas || "{}"), notas = {};
        for (const [rut, v] of Object.entries(n)) if (ids.has(rut)) notas[ids.get(rut)] = v;
        // Trabajos en dos partes: { código: [proceso, producto] }
        const pa = e.partes ? JSON.parse(e.partes) : null, partes = pa ? {} : null;
        if (pa) for (const [rut, v] of Object.entries(pa)) if (ids.has(rut)) partes[ids.get(rut)] = v;
        return { id: e.id, asignatura: e.asignatura, tipo: e.tipo, titulo: e.titulo, fecha: e.fecha || "", grupo: GRUPOS_EVALUACION.includes(e.grupo) ? e.grupo : "", semestre: semestreDe(e), creada: +e.creada || e.t, notas, partes, por: e.por_nombre || "", t: e.t, puede: puede(e.asignatura) && !q.soporte,
          ...(avisos && puede(e.asignatura) ? { sinAvisar: sinAvisar(e) } : {}) };
      }) };
  }
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  // Versiones anteriores de una evaluación (o las borradas, sin «id»), y recuperar una
  if (ruta === "/curso/evaluaciones/versiones") {
    const filas = (await (d.id ? db.prepare("SELECT id, accion, datos, t FROM historial_docente WHERE tabla = 'evaluaciones' AND clave = ?1 AND curso = ?2 ORDER BY t DESC LIMIT 30").bind(String(d.id), curso)
      // Las borradas de este año, de sus asignaturas y que nadie recuperó
      : db.prepare(`SELECT id, accion, datos, t FROM historial_docente h WHERE tabla = 'evaluaciones' AND curso = ?1 AND accion = 'borrar' AND json_extract(datos, '$.anio') = ?2
        AND (?3 OR json_extract(datos, '$.asignatura') IN (SELECT value FROM json_each(?4))) AND NOT EXISTS (SELECT 1 FROM evaluaciones e WHERE e.id = h.clave) ORDER BY t DESC LIMIT 30`)
        .bind(curso, anio, panel || todas ? 1 : 0, JSON.stringify(mias))).all()).results;
    return { versiones: filas.map((h) => ({ h: h.id, d: JSON.parse(h.datos), accion: h.accion, t: h.t })).filter((x) => puede(x.d.asignatura))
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
  // Avisar a las familias las notas que ya estaban anotadas antes de encender la app (las nuevas se avisan solas al guardar)
  if (ruta === "/curso/evaluaciones/avisar") {
    if (!(await notasFamilia(db))) return { error: "Las notas en la app de las familias no están activas.", estado: 403 };
    const evs = (await db.prepare(`SELECT id, asignatura, notas, avisados FROM evaluaciones WHERE anio = ? AND curso = ? AND id IN ${EN_LISTA}`).bind(anio, curso, JSON.stringify((Array.isArray(d.ids) ? d.ids : []).map(String).slice(0, 1000))).all()).results;
    const r = await encolarAvisosEval(db, evs.filter((e) => puede(e.asignatura)).map((e) => ({ id: e.id, notas: deLaLista(JSON.parse(e.notas || "{}")), avisados: e.avisados })));
    return { ok: true, ...r, conApp: (await endpointsDe(db, est)).length > 0 };
  }
  const buscar = () => db.prepare("SELECT * FROM evaluaciones WHERE id = ? AND anio = ? AND curso = ?").bind(String(d.id), anio, curso).first();
  const previa = d.id ? await buscar() : null;
  if (d.id && !previa) return ruta === "/curso/evaluaciones/guardar" ? EV_BORRADA : { error: "Esa evaluación ya no existe. Actualiza la página.", estado: 404 };
  if (previa && !puede(previa.asignatura)) return { error: "Esa evaluación es de una asignatura que no haces en este curso.", estado: 403 };
  if (ruta === "/curso/evaluaciones/borrar") {
    if (!previa) return { error: "Falta la evaluación.", estado: 400 };
    await guardarAntes(db, "evaluaciones", previa.id, curso, "borrar", previa, p.correo || "panel");
    await db.batch([db.prepare("DELETE FROM evaluaciones WHERE id = ?").bind(previa.id), db.prepare("DELETE FROM avisos_eval WHERE ev = ?").bind(previa.id)]);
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
    for (let ev = previa, i = 0; i < 5; i++) {
      const r = await guardarEvaluacion(db, d, ev, { puede, rutDe, ids, deLaLista, autor: autorDe(ev), por: p.nombre || p.correo, quien: p.correo || "panel", anio, curso });
      if (r) return r;
      ev = await buscar(); // justo ahora la guardó otro equipo: se parte de lo que quedó
      if (!ev) return EV_BORRADA;
    }
    return { error: "Varias personas están guardando esta evaluación a la vez. Inténtalo de nuevo.", estado: 409 };
  }
  return { error: "No encontrado", estado: 404 };
}
// La borraron mientras alguien la tenía abierta: el navegador la deja lista para guardarla como una nueva, sin perder lo escrito
const EV_BORRADA = { error: "Esa evaluación la borraron mientras la tenías abierta. Para conservar lo que está aquí, aprieta «Guardar» de nuevo: queda como una nueva.", estado: 404, cambio: true, borrada: true };
/* Guarda una evaluación sobre lo que hay ahora (`previa`). El navegador manda solo lo que cambió desde que la abrió: lo que no
   viene queda como está (y en `partes`, null deja igual esa mitad). Así, con la misma evaluación abierta en dos equipos,
   guardar en uno no borra lo que se anotó en el otro. En `base` viene cuándo se había guardado la que abrió: si ya es otra,
   se responde `junto` con quién la cambió. Devuelve null si alguien la guardó entremedio (hay que volver a partir). */
async function guardarEvaluacion(db, d, previa, { puede, rutDe, ids, deLaLista, autor, por, quien, anio, curso }) {
  const corto = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n), viene = (k) => !previa || d[k] !== undefined;
  const lista = (v) => Object.entries(v && typeof v === "object" ? v : {}).map(([id, x]) => [rutDe.get(String(id)), x]).filter(([rut]) => rut);
  const asignatura = viene("asignatura") ? corto(d.asignatura, 80) : previa.asignatura, titulo = viene("titulo") ? corto(d.titulo, 100) : previa.titulo;
  const tipo = viene("tipo") ? (TIPOS_EVALUACION.includes(d.tipo) ? d.tipo : "Otra") : previa.tipo, fecha = viene("fecha") ? (esDia(d.fecha) ? String(d.fecha) : "") : previa.fecha || "";
  // Notas de proceso o de producto; 1° o 2° semestre (si no viene ni lo tenía, según la fecha)
  const elGrupo = viene("grupo") ? d.grupo : previa.grupo, grupo = GRUPOS_EVALUACION.includes(elGrupo) ? elGrupo : "";
  const semestre = ["1", "2"].includes(String(d.semestre)) ? String(d.semestre) : previa ? semestreDe({ ...previa, ...(viene("fecha") ? { fecha } : {}) }) : semestreDeFecha(fecha || hoyChile());
  if (!asignatura || !puede(asignatura)) return { error: "Elige una de tus asignaturas de este curso.", estado: 400 };
  if (!titulo) return { error: "Escribe el título, por ejemplo «Fracciones».", estado: 400 };
  if (PARECE_TOKEN.test(titulo)) return { error: "El título parece incluir una clave. No se guardó.", estado: 400 };
  // Trabajo en dos partes: Proceso 40 % y Producto 60 % (o lo que use el colegio); la nota final se calcula aquí
  const tenia = !!(previa && previa.partes), dos = tipo === "Trabajo" && (previa && d.dos === undefined ? tenia : d.dos === true);
  const otraForma = dos ? lista(d.notas).length && !lista(d.partes).length : lista(d.partes).length;
  if (previa && d.dos === undefined && otraForma)
    return { error: `Mientras la editabas, ${previa.por_nombre || "otra persona"} cambió esta evaluación: ${dos ? "ahora se anota en dos partes (Proceso y Producto)" : "ya no se anota en dos partes"}. Ábrela de nuevo para poner tus notas.`, estado: 409, cambio: true };
  // Se parte de lo guardado: así tampoco se pierden las notas de estudiantes que ya no están en la lista
  const notas = previa ? JSON.parse(previa.notas || "{}") : {}, malas = [];
  let partes = null;
  if (!dos) for (const [rut, v] of lista(d.notas)) {
    const n = notaEvaluacion(v);
    if (n === null) malas.push(String(v).slice(0, 10)); else if (n) notas[rut] = n; else delete notas[rut];
  }
  else {
    partes = tenia ? JSON.parse(previa.partes) : {};
    for (const [rut, par] of lista(d.partes)) {
      if (!Array.isArray(par)) continue;
      const antes = partes[rut] || [], [pr, po] = [0, 1].map((k) => (par[k] === null ? antes[k] || "" : notaEvaluacion(par[k])));
      if (pr === null || po === null) malas.push(String(pr === null ? par[0] : par[1]).slice(0, 10)); else if (pr || po) partes[rut] = [pr, po]; else delete partes[rut];
    }
    for (const rut of Object.keys(notas)) if (partes[rut] || ids.has(rut)) delete notas[rut];
    for (const [rut, [pr, po]] of Object.entries(partes)) if (pr && po) notas[rut] = notaFinalTrabajo(pr, po);
  }
  if (malas.length) return { error: `Estas notas no se entienden: ${malas.slice(0, 5).join(", ")}. Van de 1,0 a 7,0.`, estado: 400 };
  const id = previa ? previa.id : crypto.randomUUID(), t = Math.max(Date.now(), previa ? previa.t + 1 : 0);
  if (previa) await guardarAntes(db, "evaluaciones", id, curso, "cambiar", previa, quien);
  const datos = [asignatura, tipo, titulo, fecha, JSON.stringify(notas), partes ? JSON.stringify(partes) : null, autor, por, t, grupo || null, semestre];
  // «creada» no cambia al editar: ordena las del mismo día como se crearon
  if (!previa) await db.prepare("INSERT INTO evaluaciones (asignatura, tipo, titulo, fecha, notas, partes, correo, por_nombre, t, grupo, semestre, creada, id, anio, curso) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(...datos, t, id, anio, curso).run();
  else if (!(await db.prepare("UPDATE evaluaciones SET asignatura = ?, tipo = ?, titulo = ?, fecha = ?, notas = ?, partes = ?, correo = ?, por_nombre = ?, t = ?, grupo = ?, semestre = ?, creada = COALESCE(creada, ?) WHERE id = ? AND t = ?").bind(...datos, previa.t, id, previa.t).run()).meta.changes) return null;
  // Con la app de las familias: a quien tenga nota nueva le llega un aviso en unos minutos (sin la nota)
  const avisos = (await notasFamilia(db)) ? (await encolarAvisosEval(db, [{ id, notas: deLaLista(notas), avisados: previa ? previa.avisados : null }])).avisos : 0;
  return { ok: true, id, t, conNota: Object.keys(notas).filter((r) => ids.has(r)).length, avisos, ...(previa && d.base && +d.base !== previa.t ? { junto: previa.por_nombre || "otra persona" } : {}) };
}
const RUTAS_EVALUACIONES = ["/curso/evaluaciones", "/curso/evaluaciones/guardar", "/curso/evaluaciones/borrar", "/curso/evaluaciones/versiones", "/curso/evaluaciones/recuperar", "/curso/evaluaciones/nombre", "/curso/evaluaciones/avisar"];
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
    // Cada intento se cuenta antes de revisarlo, en la misma consulta: aunque lleguen cientos a la vez, solo se revisan 5
    const r = equipo && await db.prepare("UPDATE pines SET fallos = fallos + 1 WHERE equipo = ? AND fallos < 5 RETURNING *").bind(equipo).first();
    if (!r) return { error: "Este equipo ya no tiene PIN. Entra con tu correo.", estado: 401, sinPin: true };
    const borrar = () => db.prepare("DELETE FROM pines WHERE equipo = ?").bind(equipo).run();
    const p = await db.prepare("SELECT correo, version FROM profesores WHERE correo = ?").bind(r.correo).first();
    if (!p || p.version !== r.version) { await borrar(); return { error: "Tu contraseña cambió: entra de nuevo con tu correo y crea otro PIN.", estado: 401, sinPin: true }; }
    if (/^\d{4}$/.test(pin) && await esClave(pin, r.sal, r.hash)) {
      await db.prepare("UPDATE pines SET fallos = 0, t = ? WHERE equipo = ?").bind(Date.now(), equipo).run();
      return { sesion: await sesionProfe(db, p.correo, p.version, { corta: 1 }), ...(r.fallos > 1 ? { fallidos: r.fallos - 1 } : {}) };
    }
    if (r.fallos >= 5) { await borrar(); return { error: "PIN equivocado 5 veces: por seguridad se borró. Entra con tu correo y crea uno nuevo.", estado: 401, sinPin: true }; }
    return { error: `PIN equivocado. Te ${5 - r.fallos === 1 ? "queda 1 intento" : `quedan ${5 - r.fallos} intentos`}.`, estado: 401 };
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
    return { ok: true, equipo, sesion: await sesionProfe(db, q.profe.correo, v, { corta: 1 }) };
  }
  if (ruta === "/curso/pin/quitar") {
    await db.prepare("DELETE FROM pines WHERE equipo = ? AND correo = ?").bind(String(d.equipo || "").slice(0, 80), q.profe.correo).run();
    // Sigue abierta hoy; después se entra con la contraseña (con el PIN solo no se consigue una sesión larga)
    return { ok: true, sesion: await sesionProfe(db, q.profe.correo, v, { corta: 1 }) };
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
    db.prepare("CREATE INDEX IF NOT EXISTS anotaciones_rut ON anotaciones (rut, anio)"),
    db.prepare("CREATE INDEX IF NOT EXISTS fechas_curso_curso ON fechas_curso (curso, fecha)"),
    db.prepare("CREATE TABLE IF NOT EXISTS entrevistas (id INTEGER PRIMARY KEY AUTOINCREMENT, anio INTEGER NOT NULL, rut TEXT NOT NULL, nombre TEXT, curso TEXT NOT NULL, fecha TEXT NOT NULL, hora TEXT, con TEXT NOT NULL, asistentes TEXT, motivo TEXT NOT NULL, temas TEXT, acuerdos TEXT NOT NULL DEFAULT '[]', autor TEXT NOT NULL, autor_nombre TEXT, t INTEGER NOT NULL, creada INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS entrevistas_curso ON entrevistas (anio, curso)"),
    db.prepare("CREATE TABLE IF NOT EXISTS evaluaciones (id TEXT PRIMARY KEY, anio INTEGER NOT NULL, curso TEXT NOT NULL, asignatura TEXT NOT NULL, tipo TEXT NOT NULL, titulo TEXT NOT NULL, fecha TEXT, notas TEXT NOT NULL DEFAULT '{}', partes TEXT, grupo TEXT, semestre TEXT, creada INTEGER, correo TEXT, por_nombre TEXT, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS evaluaciones_curso ON evaluaciones (anio, curso)"),
    db.prepare("CREATE TABLE IF NOT EXISTS historial_docente (id INTEGER PRIMARY KEY AUTOINCREMENT, tabla TEXT NOT NULL, clave TEXT NOT NULL, curso TEXT, accion TEXT NOT NULL, datos TEXT NOT NULL, correo TEXT, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS historial_docente_clave ON historial_docente (tabla, clave)"),
    db.prepare("CREATE INDEX IF NOT EXISTS historial_docente_curso ON historial_docente (tabla, curso, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS respaldo_diario (dia TEXT NOT NULL, parte TEXT NOT NULL, datos TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (dia, parte))"),
    db.prepare("CREATE TABLE IF NOT EXISTS pines (equipo TEXT PRIMARY KEY, correo TEXT NOT NULL, hash TEXT NOT NULL, sal TEXT NOT NULL, version INTEGER, fallos INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS registro_admin (id INTEGER PRIMARY KEY AUTOINCREMENT, correo TEXT NOT NULL, accion TEXT NOT NULL, detalle TEXT, t INTEGER NOT NULL)"),
    // App de las familias: códigos de acceso, celulares con notificaciones, mensajes por enviar y avisos del colegio
    db.prepare("CREATE TABLE IF NOT EXISTS accesos_app (rut TEXT NOT NULL, rol TEXT NOT NULL, hash TEXT NOT NULL, cifrado TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, creado INTEGER NOT NULL, ultimo INTEGER, PRIMARY KEY (rut, rol))"),
    db.prepare("CREATE TABLE IF NOT EXISTS subs (endpoint TEXT PRIMARY KEY, t INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS subs_est (endpoint TEXT NOT NULL, rut TEXT NOT NULL, rol TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (endpoint, rut))"),
    db.prepare("CREATE INDEX IF NOT EXISTS subs_est_rut ON subs_est (rut)"),
    db.prepare("CREATE TABLE IF NOT EXISTS notif (id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL, titulo TEXT, cuerpo TEXT, url TEXT, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS notif_endpoint ON notif (endpoint)"),
    db.prepare("CREATE TABLE IF NOT EXISTS cola_push (endpoint TEXT PRIMARY KEY, t INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS avisos_eval (rut TEXT NOT NULL, ev TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (rut, ev))"),
    db.prepare("CREATE TABLE IF NOT EXISTS avisos (id INTEGER PRIMARY KEY AUTOINCREMENT, titulo TEXT NOT NULL, texto TEXT, nivel TEXT NOT NULL, cursos TEXT NOT NULL DEFAULT '[]', firma TEXT, hasta TEXT, notificar INTEGER NOT NULL DEFAULT 1, celulares INTEGER, autor TEXT NOT NULL, autor_nombre TEXT, t INTEGER NOT NULL, creado INTEGER NOT NULL)"),
    // Banco de materiales: solo los datos (los archivos quedan en el Google Drive del colegio). «drive» es el código del archivo en Drive
    db.prepare("CREATE TABLE IF NOT EXISTS materiales (id TEXT PRIMARY KEY, titulo TEXT NOT NULL, tipo TEXT NOT NULL, asignatura TEXT NOT NULL, cursos TEXT NOT NULL DEFAULT '[]', descripcion TEXT, enlace TEXT, archivo TEXT, ext TEXT, bytes INTEGER NOT NULL DEFAULT 0, drive TEXT NOT NULL DEFAULT '', solo_profes INTEGER NOT NULL DEFAULT 0, oculto INTEGER NOT NULL DEFAULT 0, oculto_por TEXT, oculto_t INTEGER, vistas INTEGER NOT NULL DEFAULT 0, busca TEXT NOT NULL DEFAULT '', autor TEXT NOT NULL, autor_nombre TEXT, creado INTEGER NOT NULL, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS materiales_creado ON materiales (creado)"),
    db.prepare("CREATE INDEX IF NOT EXISTS materiales_autor ON materiales (autor, creado)"),
    db.prepare("CREATE TABLE IF NOT EXISTS materiales_curso (curso TEXT NOT NULL, material TEXT NOT NULL, t INTEGER NOT NULL, PRIMARY KEY (curso, material))"),
    db.prepare("CREATE INDEX IF NOT EXISTS materiales_curso_material ON materiales_curso (material)"),
    db.prepare("CREATE TABLE IF NOT EXISTS drive_carpetas (asignatura TEXT PRIMARY KEY, id TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS drive_pendientes (drive TEXT PRIMARY KEY, accion TEXT NOT NULL, intentos INTEGER NOT NULL DEFAULT 0, sigue INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL)"),
    // Noticias: el texto y quién aparece en las fotos (los RUT no salen de aquí). Las fotos quedan en el Google Drive del colegio:
    // uso «foto» = la que eligió quien escribió; «web» y «post» = la imagen ya armada, lo único que ven las familias y el público
    db.prepare("CREATE TABLE IF NOT EXISTS noticias (id TEXT PRIMARY KEY, diseno TEXT NOT NULL, titulo TEXT NOT NULL DEFAULT '', datos TEXT NOT NULL DEFAULT '{}', texto TEXT NOT NULL DEFAULT '', cursos TEXT NOT NULL DEFAULT '[]', personas TEXT NOT NULL DEFAULT '[]', sin_est INTEGER NOT NULL DEFAULT 0, otros INTEGER NOT NULL DEFAULT 0, estado TEXT NOT NULL DEFAULT 'borrador', comentario TEXT NOT NULL DEFAULT '', en_app INTEGER NOT NULL DEFAULT 0, en_web INTEGER NOT NULL DEFAULT 0, celulares INTEGER NOT NULL DEFAULT 0, vistas INTEGER NOT NULL DEFAULT 0, autor TEXT NOT NULL, autor_nombre TEXT, aprobo TEXT, aprobo_nombre TEXT, publicada INTEGER NOT NULL DEFAULT 0, creado INTEGER NOT NULL, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS noticias_estado ON noticias (estado, publicada)"),
    db.prepare("CREATE INDEX IF NOT EXISTS noticias_autor ON noticias (autor, t)"),
    db.prepare("CREATE TABLE IF NOT EXISTS noticias_fotos (id TEXT PRIMARY KEY, noticia TEXT NOT NULL, uso TEXT NOT NULL, orden INTEGER NOT NULL DEFAULT 0, drive TEXT NOT NULL DEFAULT '', bytes INTEGER NOT NULL DEFAULT 0, ancho INTEGER NOT NULL DEFAULT 0, alto INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS noticias_fotos_noticia ON noticias_fotos (noticia, uso, orden)"),
    db.prepare("CREATE TABLE IF NOT EXISTS autorizacion_imagen (rut TEXT PRIMARY KEY, si INTEGER NOT NULL, por TEXT, t INTEGER NOT NULL)"),
  ]);
  // Columnas que se agregaron después de la primera versión (una sola vez por base de datos)
  const esquema = (await leerEstado(db, "esquema")) || 1;
  if (esquema < 2) {
    for (const sql of ["ALTER TABLE profesores ADD COLUMN directivo INTEGER NOT NULL DEFAULT 0", "ALTER TABLE evaluaciones ADD COLUMN avisados TEXT"]) await db.prepare(sql).run().catch(() => null);
    await guardarEstado(db, "esquema", 2);
  }
  // Primera cuenta de administración: la que se anotó al instalar (secreto ADMIN_CORREO). Si ya hay una, no se toca.
  const primera = normalizarCorreo(env && env.ADMIN_CORREO);
  if (primera && !(await db.prepare("SELECT 1 FROM profesores WHERE admin = 1 LIMIT 1").first())) {
    await db.prepare("INSERT INTO profesores (correo, nombre, cursos, asignaturas, version, admin) VALUES (?1, ?2, '[]', '{}', ?3, 1) ON CONFLICT(correo) DO UPDATE SET admin = 1")
      .bind(primera, String((env && env.ADMIN_NOMBRE) || "Administración").slice(0, 80), versionNueva()).run();
  }
  preparada = true;
}
// Desde qué número parten las sesiones de una cuenta (o de un código) nueva: si se borra y se vuelve a crear, las de antes no reviven
const versionNueva = () => Math.floor(Date.now() / 1000);
const guardarEstado = (db, k, v) => db.prepare("INSERT INTO estado (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2").bind(k, JSON.stringify(v)).run();

/* ---------- Datos del colegio (los cambia la administración del colegio en /admin/) ----------
   Nombre, color, logo, cursos con sus asignaturas, módulos encendidos y a quién avisar las faltas graves. */
const MODULOS = tabla({
  notas: "Notas", libro: "Pasar al libro de clases", notasAnio: "Notas de todo el año", ordenLista: "Orden de la lista",
  anotaciones: "Anotaciones", entrevistas: "Registro de entrevistas", agenda: "Agenda de pruebas y entregas", borradores: "Guardado automático en el equipo",
  pruebas: "Pruebas y hojas de respuestas (CorrigeYa)", materiales: "Banco de materiales",
  noticias: "Noticias con diseño", webNoticias: "Página pública de noticias",
  app: "App para familias", appNotas: "Notas en la app", appEstudiantes: "Los estudiantes también entran a la app", appAnotaciones: "Anotaciones en la app", appMateriales: "Materiales de estudio en la app", appNoticias: "Noticias en la app",
  direccion: "Resumen para directivos",
  dosPasos: "Código al correo en cada equipo nuevo, para todos los profesores",
});
// Los de la app (no vienen en el plan «intranet»)
const MODULOS_APP = ["app", "appNotas", "appEstudiantes", "appAnotaciones", "appMateriales", "appNoticias", "direccion"];
// Al instalar, todo parte encendido menos las anotaciones en la app (el colegio decide si las familias las ven), el banco
// de materiales, que tiene dos interruptores: uno para los profesores y otro para que lo vean las familias, y las
// noticias, que tienen tres: la intranet, la app y la página pública
const MODULOS_APAGADOS = ["dosPasos", "appAnotaciones", "materiales", "appMateriales", "noticias", "appNoticias", "webNoticias"];
// Las variables de este colegio (las pone cada llamada; las usan los datos del colegio)
let ENV = {};
const conApp = (env) => String((env || ENV).PLAN || "").trim().toLowerCase() !== "intranet";
// Asignaturas que se usan en un curso que aún no tiene las suyas anotadas
const ASIGNATURAS_BASE = ["Lenguaje y Comunicación", "Matemática", "Historia, Geografía y Ciencias Sociales", "Ciencias Naturales", "Inglés", "Artes Visuales", "Música", "Educación Física y Salud", "Tecnología", "Orientación", "Religión"];
const COLEGIO_BASE = { nombre: "", corto: "", color: "#22577a", logo: "", cursos: [], modulos: Object.fromEntries(Object.keys(MODULOS).map((k) => [k, !MODULOS_APAGADOS.includes(k)])),
  encargado: "Convivencia Escolar", avisar: [], reglamento: "Reglamento Interno de Convivencia Escolar" };
const LOGO_MAX = 200 * 1024;
function limpiarColegio(x, env) {
  x = x && typeof x === "object" ? x : {};
  env = env || ENV || {};
  const corto = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const out = { ...COLEGIO_BASE, modulos: { ...COLEGIO_BASE.modulos } };
  out.nombre = corto(x.nombre, 90) || corto(env.COLEGIO_NOMBRE, 90) || "Mi colegio";
  out.corto = corto(x.corto, 40);
  if (/^#[0-9a-f]{6}$/i.test(String(env.COLEGIO_COLOR || ""))) out.color = String(env.COLEGIO_COLOR).toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(String(x.color || ""))) out.color = String(x.color).toLowerCase();
  // Antes de que el colegio guarde sus módulos: los que el instalador dejó apagados
  if (!x.modulos) String(env.MODULOS_APAGADOS || "").split(/[\s,;]+/).forEach((k) => { if (k in MODULOS) out.modulos[k] = false; });
  // Logo: PNG, JPG o WebP chico (nunca SVG: podría traer código)
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(x.logo || "")) && String(x.logo).length <= LOGO_MAX * 1.4) out.logo = String(x.logo);
  const vistos = new Set();
  out.cursos = (Array.isArray(x.cursos) ? x.cursos : []).map((c) => ({
    nombre: corto(c && c.nombre, 60),
    asignaturas: [...new Set((Array.isArray(c && c.asignaturas) ? c.asignaturas : []).map((a) => corto(a, 80)).filter(Boolean))].slice(0, 40),
  })).filter((c) => c.nombre && !vistos.has(c.nombre) && vistos.add(c.nombre)).slice(0, 120);
  for (const k of Object.keys(MODULOS)) if (x.modulos && typeof x.modulos[k] === "boolean") out.modulos[k] = x.modulos[k];
  if (!conApp(env)) MODULOS_APP.forEach((k) => { out.modulos[k] = false; });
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
  const p = await db.prepare("SELECT correo, nombre, cursos, version, hash, asignaturas, admin, directivo FROM profesores WHERE correo = ?").bind(d.id).first();
  return p && p.version === d.v ? { rol: "profe", profe: { correo: p.correo, nombre: p.nombre, cursos: JSON.parse(p.cursos || "[]"), asignaturas: asignaturasDe(p.asignaturas), conClave: !!p.hash, admin: !!p.admin, directivo: !!p.directivo } } : null;
}
async function buscarCuenta(db, id) {
  const correo = normalizarCorreo(id);
  const p = correo && await db.prepare("SELECT correo, nombre FROM profesores WHERE correo = ?").bind(correo).first();
  return p ? { correo: p.correo, nombre: p.nombre, id: p.correo } : null;
}
async function enviarCodigo(db, env, ip, d) {
  if (!env.CORREO_URL || !env.CORREO_CLAVE) return { error: "Falta activar el envío de códigos por correo. Avísale a la administración del colegio.", estado: 503 };
  const id = String(d.id || "").trim().slice(0, 120);
  // (el cupo se toma antes de buscar y se devuelve si está: así no sirve pedir muchos al mismo tiempo)
  const cupo = `nolista|${ip}|${new Date().getUTCHours()}|${hoyChile()}`;
  if (!(await tomarCupo(db, cupo, TOPE_NO_ENCONTRADO))) return { error: "Demasiados intentos con correos que no están en la lista. Espera una hora e inténtalo de nuevo.", estado: 429 };
  const c = await buscarCuenta(db, id);
  if (!c) return { error: "Ese correo no está en la lista de profesores. Pide a la administración del colegio que te agregue.", estado: 404 };
  await devolverCupo(db, cupo);
  return mandarCodigo(db, env, ip, c.correo, c.nombre, "profe", c.correo);
}
async function verificarCodigo(db, d) {
  const c = await buscarCuenta(db, String(d.id || "").trim().slice(0, 120));
  if (!c) return { error: "El código venció. Pide uno nuevo.", estado: 401 };
  const ok = await comprobarCodigo(db, c.correo, d.codigo);
  if (ok !== true) return ok;
  const p = await db.prepare("SELECT version, hash FROM profesores WHERE correo = ?").bind(c.correo).first();
  return { sesion: await sesionProfe(db, c.correo, p.version, { k: Date.now(), c: 1, ...(d.corta ? { corta: 1 } : {}) }), crearClave: !p.hash, equipo: await comprobanteEquipo(db, c.correo, p.version) };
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
      const cambio = ant.fecha !== f.fecha || ant.hora !== f.hora || ant.titulo !== f.titulo;
      return { ok: true, id, ...(cambio ? await avisarFecha(db, f, true, [f.curso]) : {}) };
    }
    const pedidos = Array.isArray((d.fecha || {}).cursos) ? [...new Set(d.fecha.cursos.map(String))] : [];
    const cursos = VARIOS_CURSOS.includes(f.tipo) && pedidos.length > 1 ? pedidos : [f.curso];
    const ajeno = cursos.find((c) => !p.cursos.includes(c));
    if (ajeno) return { error: `No tienes ${ajeno} asignado.`, estado: 403 };
    // El tope cuenta solo las que se ven en la agenda: las de años anteriores nadie las puede borrar y no estorban
    const llenos = (await db.prepare(`SELECT curso FROM fechas_curso WHERE curso IN ${EN_LISTA} AND COALESCE(NULLIF(fin, ''), fecha) >= ? GROUP BY curso HAVING COUNT(*) >= 400`).bind(JSON.stringify(cursos), agendaDesde()).all()).results;
    if (llenos.length) return { error: `${llenos[0].curso} ya tiene 400 fechas en la agenda. Borra algunas.`, estado: 400 };
    const creado = new Date().toISOString();
    const filas = await db.batch(cursos.map((c) => db.prepare("INSERT INTO fechas_curso (curso, fecha, fin, hora, titulo, tipo, descripcion, autor, creado, asignatura, correo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .bind(c, f.fecha, f.fin, f.hora, f.titulo, f.tipo, f.descripcion, autor, creado, f.asignatura, p.correo)));
    const ids = filas.map((x) => ((x.results || [])[0] || {}).id).filter(Boolean);
    return { ok: true, id: ids[0], ids, cursos, ...(await avisarFecha(db, f, false, cursos)) };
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
const MODULO_DE_RUTA = [["/curso/evaluaciones", "notas"], ["/curso/anotaciones", "anotaciones"], ["/curso/entrevistas", "entrevistas"], ["/curso/fecha", "agenda"], ["/curso/materiales", "materiales"], ["/curso/noticias", "noticias"]];
async function rutaCurso(db, env, req, url, d) {
  const ip = conexionDe(req);
  if (url.pathname === "/curso/codigo") return enviarCodigo(db, env, ip, d);
  if (url.pathname === "/curso/verificar") return verificarCodigo(db, d);
  if (url.pathname.startsWith("/curso/pin/")) return pinIntranet(db, ip, url.pathname, d);
  if (url.pathname === "/curso/entrar") return entrarProfe(db, env, ip, d);
  const q = await quienCurso(db, d.sesion);
  if (!q) return { error: "La sesión venció o ya no estás en la lista del colegio. Vuelve a entrar.", estado: 401, salir: true };
  const mod = (MODULO_DE_RUTA.find(([r]) => url.pathname === r || url.pathname.startsWith(r + "/") || (r === "/curso/fecha" && url.pathname === "/curso/fechas")) || [])[1];
  if (mod && !(await moduloActivo(db, mod))) return { error: "Esta parte no está activa en tu colegio.", estado: 403, apagada: true };
  const p = url.pathname;
  if (p === "/curso/yo") return { rol: "profe", nombre: q.profe.nombre, cursos: q.profe.cursos, asignaturas: q.profe.asignaturas, conClave: q.profe.conClave, admin: q.profe.admin, directivo: q.profe.directivo };
  if (p === "/curso/clave") {
    // Solo recién entrando con el código del correo: con una sesión que quedó abierta nadie se puede quedar con la cuenta
    const clave = String(d.clave || ""), s = q.sesionDatos || {}, correo = q.profe.correo;
    if (!s.c || Date.now() - s.i > 30 * 60e3) return { error: "Para cambiar tu contraseña, sal y toca «Primera vez u olvidé mi contraseña»: te llega un código al correo.", estado: 403 };
    if (clave.length < CLAVE_MIN || clave.length > 100) return { error: `La contraseña debe tener al menos ${CLAVE_MIN} caracteres.`, estado: 400 };
    if (claveDebil(clave, correo)) return { error: "Esa contraseña es de las primeras que prueba cualquiera (solo números, tu nombre o una palabra típica). Elige otra: por ejemplo, tres palabras que no tengan relación.", estado: 400 };
    const sal = hexDe(crypto.getRandomValues(new Uint8Array(16)));
    const v = await db.prepare("UPDATE profesores SET sal = ?, hash = ?, version = version + 1 WHERE correo = ? AND version = ? RETURNING version").bind(sal, await huella(clave, sal), correo, s.v).first();
    if (!v) return { error: "Tu contraseña ya se cambió desde otro lugar. Vuelve a entrar.", estado: 409, salir: true };
    return { ok: true, sesion: await sesionProfe(db, correo, v.version, { k: Date.now(), ...(s.corta ? { corta: 1 } : {}) }), equipo: await comprobanteEquipo(db, correo, v.version) };
  }
  if (p === "/curso/fechas" || p === "/curso/fecha" || p === "/curso/fecha/borrar") return fechasProfe(db, q, p, d);
  if (p.startsWith("/curso/evaluaciones")) return evaluacionesProfe(db, q, p, d);
  if (p === "/curso/intranet" || p.startsWith("/curso/intranet/")) return intranetProfe(db, q, p, d);
  if (p.startsWith("/curso/anotaciones")) return anotacionesProfe(db, env, q, p, d);
  if (p.startsWith("/curso/entrevistas")) return entrevistasProfe(db, q, p, d);
  if (p === "/curso/materiales" || p.startsWith("/curso/materiales/")) return materialesProfe(db, env, q, p, d);
  if (p === "/curso/noticias" || p.startsWith("/curso/noticias/")) return noticiasProfe(db, env, q, p, d);
  return { error: "No encontrado", estado: 404 };
}

/* ==========================================================
   Banco de materiales: las guías, lecturas y demás materiales que hacen los profesores
   - En la base van solo los datos (título, tipo, asignatura, cursos, quién lo subió). Los archivos, nunca: la base se
     llenaría en semanas. Quedan en el Google Drive del colegio, en la carpeta «Banco de materiales», con una subcarpeta
     por asignatura.
   - El permiso para usar ese Drive lo entrega un script chico que el colegio publica con su cuenta de Google
     (publico/admin/drive.gs). Con la clave, da un permiso de una hora que sirve solo para los archivos de este banco
     («drive.file»), nunca para el resto del Drive. El archivo pasa derecho del navegador a Drive y de Drive al navegador:
     no queda copia en el servidor.
   - En Drive no se comparten con nadie: se abren con un enlace firmado que dura 10 minutos y que vuelve a revisar el
     permiso al usarse. Las familias solo pueden abrir lo de su curso que no es «Solo para profesores» ni está escondido.
   - Dos interruptores independientes, apagados al inicio: «materiales» (la intranet) y «appMateriales» (la app).
   ========================================================== */
const MAT_TIPOS = tabla({ guia: "Guía", lectura: "Lectura", presentacion: "Presentación", video: "Video", ejercicios: "Ejercicios", resumen: "Resumen", otro: "Otro" });
const MAT_MAX = 20 * 1024 * 1024, MAT_POR_DIA = 40, MAT_PAGINA = 40, MAT_EN_APP = 300;
const DURACION_ARCHIVO = 10 * 60e3, DURACION_BOLETO = 30 * 60e3;
// Para lo que no es de una asignatura (hábitos de estudio, biblioteca, orientación al apoderado…)
const MAT_GENERAL = "General";
const OFFICE = "application/vnd.openxmlformats-officedocument.", ODF = "application/vnd.oasis.opendocument.";
const MAT_EXT = tabla({ pdf: "application/pdf", doc: "application/msword", docx: OFFICE + "wordprocessingml.document", ppt: "application/vnd.ms-powerpoint", pptx: OFFICE + "presentationml.presentation",
  pps: "application/vnd.ms-powerpoint", ppsx: OFFICE + "presentationml.slideshow", xls: "application/vnd.ms-excel", xlsx: OFFICE + "spreadsheetml.sheet",
  odt: ODF + "text", odp: ODF + "presentation", ods: ODF + "spreadsheet", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" });
const SIN_DRIVE = { error: "Por ahora no se pueden subir archivos: falta conectar el Google Drive del colegio. Mientras tanto, comparte un enlace.", estado: 503, sinDrive: true };
const MAT_LIMITE = { error: `Ya subiste ${MAT_POR_DIA} materiales hoy, que es el máximo por día. Mañana puedes seguir.`, estado: 429 };
// Todo menos «busca», que se vuelve a armar sola: lo que va en los respaldos
const COLUMNAS_MAT = "id, titulo, tipo, asignatura, cursos, descripcion, enlace, archivo, ext, bytes, drive, solo_profes, oculto, oculto_por, oculto_t, vistas, autor, autor_nombre, creado, t";
// Una letra cortada por la mitad (medio emoji) echaría a perder el nombre del archivo al descargarlo
const letrasEnteras = (s) => s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");
const unaLinea = (v, n) => letrasEnteras(String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n));
const variasLineas = (v, n) => letrasEnteras(String(v == null ? "" : v).replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n));
const sinAcentos = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const paraBuscar = (t) => sinAcentos(t).toLowerCase().replace(/[º˚]/g, "°").replace(/\s+/g, " ").trim();
const listaDe = (s) => { try { const l = JSON.parse(s || "[]"); return Array.isArray(l) ? l : []; } catch (e) { return []; } };

/* ---------- Datos firmados: el enlace de un archivo o de una foto y el «boleto» de una subida ---------- */
// (datos.e, si viene, es cuándo vence; llave: la de ese uso, si ya se tiene, para firmar varios de una vez)
async function firmarDatos(db, uso, datos, duracion, llave) {
  const p = b64url(texto(JSON.stringify({ e: Date.now() + duracion, ...datos })));
  return p + "." + b64url(await crypto.subtle.sign("HMAC", llave || (await llaveCurso(db, uso)), texto(p)));
}
async function leerFirmados(db, uso, t) {
  try {
    const m = /^([A-Za-z0-9_-]{8,16000})\.([A-Za-z0-9_-]{20,100})$/.exec(String(t || ""));
    if (!m || !(await crypto.subtle.verify("HMAC", await llaveCurso(db, uso), deB64url(m[2]), texto(m[1])))) return null;
    const d = JSON.parse(new TextDecoder().decode(deB64url(m[1])));
    return d && d.e > Date.now() ? d : null;
  } catch (e) { return null; }
}

/* ---------- El Google Drive del colegio ---------- */
const DRIVE = "https://www.googleapis.com/drive/v3", DRIVE_SUBIR = "https://www.googleapis.com/upload/drive/v3/files";
const CARPETA_DRIVE = "application/vnd.google-apps.folder", NOMBRE_CARPETA = "Banco de materiales";
const URL_SCRIPT = /^https:\/\/script\.google\.com\/(?:a\/macros\/[^/\s]+\/|a\/[^/\s]+\/macros\/|macros\/)s\/[A-Za-z0-9_-]{10,200}\/exec$/;
// causa: lo que pasó, para la administración; publico: lo que se le dice al profesor o a la familia. leve: no hace falta avisar
class ErrorDrive extends Error {
  constructor(causa, publico, estado, leve) { super(causa); this.causa = causa; this.publico = publico || ""; this.estado = estado || 502; this.leve = !!leve; }
}
const DRIVE_MAL = "No se pudo usar el Google Drive del colegio. Inténtalo de nuevo en unos minutos; si sigue igual, avísale a la administración del colegio.";
// La conexión: la que hizo la administración en /admin/ o, si no hay, la que dejó el instalador (DRIVE_URL y DRIVE_CLAVE)
async function confDrive(db, env) {
  const c = await leerEstado(db, "drive"), clave = c && c.url ? await descifrarTexto(db, c.clave) : "";
  if (clave) return { url: c.url, clave, cuenta: c.cuenta || "", t: c.t || 0 };
  const url = String((env && env.DRIVE_URL) || "").trim();
  return URL_SCRIPT.test(url) && env.DRIVE_CLAVE ? { url, clave: String(env.DRIVE_CLAVE).trim(), cuenta: "", t: 0, instalador: true } : null;
}
// El permiso de Google dura una hora: se guarda 40 minutos en memoria (y cifrado en la base, para los otros servidores)
let PERMISO = null;
async function permisoDrive(db, c, nuevo) {
  const vigente = (t) => Date.now() - t < 40 * 60e3, de = await huellaCorta(c.url + "|" + c.clave);
  if (!nuevo && PERMISO && PERMISO.de === de && vigente(PERMISO.t)) return PERMISO.token;
  if (!nuevo) {
    const g = await leerEstado(db, "drive_permiso"), token = g && g.de === de && vigente(g.t) ? await descifrarTexto(db, g.c) : "";
    if (token) { PERMISO = { de, token, t: g.t }; return token; }
  }
  const r = await fetch(c.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clave: c.clave, pide: "permiso" }), signal: AbortSignal.timeout(25e3) })
    .catch((e) => ({ ok: false, status: 0, text: async () => String((e && e.message) || e) }));
  const t = await r.text().catch(() => "");
  let j = null; try { j = JSON.parse(t); } catch (e) { j = null; }
  if (!r.ok || !j || !j.ok || !j.permiso) {
    throw new ErrorDrive(j && j.error === "clave" ? "El script respondió que la clave no coincide: copia de nuevo el código, pégalo completo y publica una versión nueva («Implementar» → «Gestionar implementaciones» → lápiz → «Nueva versión»)."
      : r.status === 401 || r.status === 403 || /iniciar sesi|sign in|accounts\.google/i.test(t) ? "Google pidió iniciar sesión: al publicar el script, «Quién tiene acceso» debe ser «Cualquier usuario»."
      : /autoriza|authoriz|permis/i.test(t) ? "Al script le falta el permiso: ejecuta la función «probar», acepta los permisos y vuelve a intentar."
      : !r.ok ? causaScript(r, t, "Drive") : `El script respondió algo inesperado${textoRespuesta(t, 120) ? `: «${textoRespuesta(t, 120)}»` : ""}. Revisa que hayas pegado el código completo.`);
  }
  PERMISO = { de, token: String(j.permiso), t: Date.now() };
  await guardarEstado(db, "drive_permiso", { de, c: await cifrarTexto(db, PERMISO.token), t: PERMISO.t });
  return PERMISO.token;
}
async function errorDrive(r) {
  const t = await r.text().catch(() => "");
  let e = {}; try { e = JSON.parse(t).error || {}; } catch (x) { e = {}; }
  const razon = ((e.errors || [])[0] || {}).reason || ((e.details || []).find((x) => x && x.reason) || {}).reason || "", dice = textoRespuesta(e.message || t, 160);
  if (/storageQuotaExceeded|teamDriveFileLimitExceeded/.test(razon)) return new ErrorDrive("El Google Drive está lleno: borra archivos, vacía la papelera de Drive o amplía el espacio de la cuenta.", "El Google Drive del colegio está lleno. Avísale a la administración; mientras tanto, comparte un enlace.", 507);
  if (/accessNotConfigured|SERVICE_DISABLED/.test(razon)) return new ErrorDrive("Falta activar «Drive API» en el script: en script.google.com, en «Servicios» (+), agrega «Drive API» y guarda. Después vuelve a probar.");
  if (/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientScopes/.test(razon)) return new ErrorDrive("El permiso del script no incluye Drive: pega el manifiesto (appsscript.json), ejecuta «probar», acepta los permisos y publica una versión nueva.");
  if (r.status === 429 || /ateLimitExceeded/.test(razon)) return new ErrorDrive("Google pidió esperar: hubo muchas solicitudes seguidas.", "Google Drive está recibiendo muchas solicitudes. Espera un minuto e inténtalo de nuevo.", 503, true);
  if (/cannotDownloadAbusiveFile/.test(razon)) return new ErrorDrive("Google marcó un archivo del banco como peligroso y no deja descargarlo.", "Google marcó este archivo como peligroso y no deja descargarlo.", 403);
  if (r.status === 401) return new ErrorDrive("Google no aceptó el permiso del script: ejecuta «probar», acepta los permisos y publica una versión nueva.");
  if (r.status === 404) return new ErrorDrive("Un archivo del banco ya no está en el Google Drive.", "El archivo ya no está en el Google Drive del colegio. Avísale a quien lo subió.", 404);
  return new ErrorDrive(`Google Drive respondió con el error ${r.status}${dice ? `: ${dice}` : ""}.`);
}
// Llama a Drive con el permiso; si Google dice que venció, pide otro una vez. nulo404: si el archivo no está, devuelve null
async function driveApi(db, c, ruta, o = {}) {
  const url = ruta.startsWith("https://") ? ruta : DRIVE + ruta + (ruta.startsWith("/files") ? (ruta.includes("?") ? "&" : "?") + "supportsAllDrives=true" : "");
  const va = async (nuevo) => fetch(url, { method: o.method || "GET", headers: { ...(o.headers || {}), Authorization: "Bearer " + (await permisoDrive(db, c, nuevo)), ...(o.json ? { "Content-Type": "application/json; charset=UTF-8" } : {}) },
    ...(o.json ? { body: JSON.stringify(o.json) } : {}) });
  let r;
  try { r = await va(false); if (r.status === 401) { await r.text().catch(() => ""); r = await va(true); } }
  catch (e) { throw e instanceof ErrorDrive ? e : new ErrorDrive(`No se pudo conectar con Google Drive: ${textoRespuesta(e && e.message, 120) || "sin respuesta"}.`); }
  if (r.status === 404 && o.nulo404) { await r.text().catch(() => ""); return null; }
  if (!r.ok) throw await errorDrive(r);
  return r;
}
async function driveJson(db, c, ruta, o) { const r = await driveApi(db, c, ruta, o); return r && r.json(); }
// Lo que falló queda anotado para la administración (en /admin/ › «Materiales»); a quien lo estaba usando se le dice algo que le sirva
async function falloDrive(db, e) {
  if (!(e instanceof ErrorDrive)) throw e;
  if (!e.leve) await guardarEstado(db, "drive_error", { t: Date.now(), causa: e.causa }).catch(() => null);
  return { error: e.publico || DRIVE_MAL, estado: e.estado };
}
/* Carpetas: «Banco de materiales» y dentro una por asignatura. Se usan siempre por su código (si el colegio les cambia el
   nombre o las mueve, siguen sirviendo). Si alguien las botó en Drive, se crean de nuevo. Nunca se toma una carpeta ajena
   solo porque se llame igual. */
async function carpetaViva(db, c, id) {
  const a = id ? await driveJson(db, c, `/files/${encodeURIComponent(id)}?fields=id,trashed`, { nulo404: true }) : null;
  return !!a && !a.trashed;
}
const botarDeDrive = (db, c, id) => driveApi(db, c, `/files/${encodeURIComponent(id)}?fields=id`, { method: "PATCH", json: { trashed: true }, nulo404: true });
async function carpetaRaiz(db, c) {
  const antes = await leerEstado(db, "drive_carpeta");
  if (antes && (await carpetaViva(db, c, antes.id))) return antes;
  const f = await driveJson(db, c, "/files?fields=id,webViewLink", { method: "POST", json: { name: NOMBRE_CARPETA, mimeType: CARPETA_DRIVE,
    description: `Los materiales que suben los profesores a la intranet de ${(await cargarColegio(db)).nombre}. La intranet los ordena aquí sola: puedes mirar y descargar, pero no borres ni cambies los archivos.` } });
  const nueva = { id: f.id, enlace: f.webViewLink || `https://drive.google.com/drive/folders/${f.id}` };
  // Si dos subidas la crean a la vez, queda una sola
  const w = await db.prepare("INSERT INTO estado (k, v) VALUES ('drive_carpeta', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1 WHERE v = ?2").bind(JSON.stringify(nueva), antes ? JSON.stringify(antes) : "").run();
  if (w.meta.changes) return nueva;
  await botarDeDrive(db, c, nueva.id).catch(() => null);
  return leerEstado(db, "drive_carpeta");
}
async function carpetaDe(db, c, asignatura) {
  const antes = await db.prepare("SELECT id FROM drive_carpetas WHERE asignatura = ?").bind(asignatura).first();
  if (antes && (await carpetaViva(db, c, antes.id))) return antes.id;
  const nueva = await driveJson(db, c, "/files?fields=id", { method: "POST", json: { name: asignatura, mimeType: CARPETA_DRIVE, parents: [(await carpetaRaiz(db, c)).id] } });
  const w = await db.prepare("INSERT INTO drive_carpetas (asignatura, id) VALUES (?1, ?2) ON CONFLICT(asignatura) DO UPDATE SET id = ?2 WHERE id = ?3").bind(asignatura, nueva.id, antes ? antes.id : "").run();
  if (w.meta.changes) return nueva.id;
  await botarDeDrive(db, c, nueva.id).catch(() => null);
  return (await db.prepare("SELECT id FROM drive_carpetas WHERE asignatura = ?").bind(asignatura).first()).id;
}
const limpioArchivo = (s, n) => letrasEnteras(String(s || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n));
const nombreDescarga = (f) => `${limpioArchivo(f.titulo, 110) || "material"}.${f.ext}`;
const nombreEnDrive = (f) => `${limpioArchivo(f.titulo, 110) || "material"}${f.autor_nombre ? " - " + limpioArchivo(nombreBonito(f.autor_nombre), 60) : ""}.${f.ext}`;
/* Lo que hay que hacer en Drive con un archivo (botarlo, o cambiarle el nombre y la carpeta) se anota junto con el cambio
   en la base y se hace al tiro. Si Google falla en ese momento, se vuelve a intentar solo (cada vez más espaciado). */
const pendienteDrive = (db, id, accion) => db.prepare("INSERT INTO drive_pendientes (drive, accion, intentos, sigue, t) VALUES (?1, ?2, 0, 0, ?3) ON CONFLICT(drive) DO UPDATE SET accion = CASE WHEN accion = 'borrar' THEN accion ELSE ?2 END, intentos = 0, sigue = 0, t = ?3").bind(id, accion, Date.now());
async function atenderPendientes(db, env, max, solo) {
  const l = (await (solo ? db.prepare("SELECT drive, accion, intentos, t FROM drive_pendientes WHERE drive = ?").bind(solo)
    : db.prepare("SELECT drive, accion, intentos, t FROM drive_pendientes WHERE sigue <= ? ORDER BY sigue LIMIT ?").bind(Date.now(), max)).all()).results;
  const c = l.length ? await confDrive(db, env) : null;
  if (!c) return 0;
  let n = 0;
  for (const x of l) {
    try {
      if (x.accion === "borrar") await botarDeDrive(db, c, x.drive);
      else await ordenarEnDrive(db, c, x.drive);
      // (con «t»: si mientras tanto se pidió otro cambio, ese queda pendiente)
      await db.prepare("DELETE FROM drive_pendientes WHERE drive = ? AND accion = ? AND t = ?").bind(x.drive, x.accion, x.t).run();
      n++;
    } catch (e) {
      const i = x.intentos + 1;
      await falloDrive(db, e).catch(() => null);
      await db.prepare("UPDATE drive_pendientes SET intentos = ?, sigue = ? WHERE drive = ?").bind(i, Date.now() + Math.min(2 ** i, 720) * 60e3, x.drive).run().catch(() => null);
    }
  }
  return n;
}
async function ordenarEnDrive(db, c, id) {
  const f = await db.prepare("SELECT titulo, autor_nombre, asignatura, ext FROM materiales WHERE drive = ?").bind(id).first();
  const a = f ? await driveJson(db, c, `/files/${encodeURIComponent(id)}?fields=id,parents`, { nulo404: true }) : null;
  if (!a) return;
  const carpeta = await carpetaDe(db, c, f.asignatura), padres = a.parents || [], fuera = padres.filter((p) => p !== carpeta);
  await driveApi(db, c, `/files/${encodeURIComponent(id)}?fields=id${padres.includes(carpeta) ? "" : "&addParents=" + encodeURIComponent(carpeta)}${fuera.length ? "&removeParents=" + encodeURIComponent(fuera.join(",")) : ""}`, { method: "PATCH", json: { name: nombreEnDrive(f) } });
}

/* ---------- Subir un archivo ---------- */
// Los primeros bytes dicen qué es de verdad: un programa que se llame «guía.pdf» no entra al banco
function esDeVerdad(ext, b) {
  const h = hexDe(b.slice(0, 8));
  if (ext === "pdf") return String.fromCharCode(...b.slice(0, 1024)).includes("%PDF-");
  if (ext === "jpg" || ext === "jpeg") return h.startsWith("ffd8ff");
  if (ext === "png") return h === "89504e470d0a1a0a";
  // Word, PowerPoint, Excel y OpenDocument: un ZIP, o el formato antiguo de Office (también lo usan los que llevan contraseña)
  return h.startsWith("504b0304") || h === "d0cf11e0a1b11ae1" || (ext === "doc" && h.startsWith("7b5c727466"));
}
async function primerosBytes(lector, minimo) {
  const partes = []; let n = 0;
  while (n < minimo) { const { value, done } = await lector.read(); if (done) break; partes.push(value); n += value.byteLength; }
  const u = new Uint8Array(n); let i = 0;
  for (const p of partes) { u.set(p, i); i += p.byteLength; }
  return u;
}
// El archivo pasa derecho del navegador a Drive, sin juntarse aquí: primero lo que ya se leyó para revisarlo, después el resto
async function cuerpoExacto(inicio, resto, bytes) {
  if (typeof FixedLengthStream !== "function") { // (en Node, para las pruebas y la demo)
    const fin = await primerosBytes(resto.getReader(), Infinity), todo = new Uint8Array(inicio.byteLength + fin.byteLength);
    todo.set(inicio); todo.set(fin, inicio.byteLength);
    if (todo.byteLength !== bytes) throw new Error("el archivo llegó incompleto");
    return { cuerpo: todo };
  }
  const { readable, writable } = new FixedLengthStream(bytes);
  (async () => { const e = writable.getWriter(); await e.write(inicio); e.releaseLock(); await resto.pipeTo(writable); })().catch(() => null);
  return { cuerpo: readable };
}
async function subirADrive(db, c, f, bytes, inicio, resto) {
  const mime = MAT_EXT[f.ext], carpeta = await carpetaDe(db, c, f.asignatura);
  const s = await driveApi(db, c, `${DRIVE_SUBIR}?uploadType=resumable&supportsAllDrives=true&fields=id,size`, { method: "POST", json: { name: nombreEnDrive(f), mimeType: mime, parents: [carpeta] },
    headers: { "X-Upload-Content-Type": mime, "X-Upload-Content-Length": String(bytes) } });
  const destino = s.headers.get("Location") || "";
  await s.text().catch(() => "");
  if (!/^https:\/\/[a-z0-9.-]+\.googleapis\.com\//.test(destino)) throw new ErrorDrive("Google Drive no entregó dónde subir el archivo.");
  const cortada = (e) => new ErrorDrive(`Se cortó la subida: ${textoRespuesta(e && e.message, 120)}`, "Se cortó la conexión mientras subía el archivo. Inténtalo de nuevo.", 502, true);
  const r = await cuerpoExacto(inicio, resto, bytes).then(({ cuerpo }) => fetch(destino, { method: "PUT", headers: { "Content-Type": mime }, body: cuerpo })).catch((e) => { throw cortada(e); });
  if (!r.ok) throw await errorDrive(r);
  const a = await r.json().catch((e) => { throw cortada(e); });
  if (!a.id) throw new ErrorDrive("Google Drive no confirmó un archivo.");
  if (a.size != null && +a.size !== bytes) { await botarDeDrive(db, c, a.id).catch(() => null); throw cortada(new Error("llegó incompleto")); }
  return a.id;
}
// Cupo del día: se toma antes de subir (dos subidas a la vez no se lo saltan) y se devuelve si algo falla
async function tomarCupo(db, k, tope = MAT_POR_DIA) {
  const r = await db.prepare("INSERT INTO intentos (ip, fallos, hasta) VALUES (?1, 1, 0) ON CONFLICT(ip) DO UPDATE SET fallos = fallos + 1 RETURNING fallos").bind(k).all();
  if (((r.results || [])[0] || {}).fallos <= tope) return true;
  await devolverCupo(db, k);
  return false;
}
const devolverCupo = (db, k) => db.prepare("UPDATE intentos SET fallos = fallos - 1 WHERE ip = ? AND fallos > 0").bind(k).run().catch(() => null);
const cupoMat = (correo, cambio) => `${cambio ? "matcambio" : "mat"}|${correo}|${hoyChile()}`;
const usadosHoy = async (db, correo) => ((await db.prepare("SELECT fallos FROM intentos WHERE ip = ?").bind(cupoMat(correo)).first()) || {}).fallos || 0;

async function limpiarMaterial(db, d, antes) {
  const titulo = unaLinea(d.titulo, 120), descripcion = variasLineas(d.descripcion, 600);
  if (titulo.length < 3) return { error: "Escribe el título del material.", estado: 400 };
  if (!Object.prototype.hasOwnProperty.call(MAT_TIPOS, String(d.tipo))) return { error: "Elige el tipo de material.", estado: 400 };
  const cat = await catalogoPruebas(db), pedidos = new Set((Array.isArray(d.cursos) ? d.cursos : []).map(String));
  const cursos = [...new Set([...cat.map((c) => c.curso), ...(antes ? listaDe(antes.cursos) : [])])].filter((c) => pedidos.has(c));
  if (!cursos.length) return { error: "Elige al menos un curso.", estado: 400 };
  const asignatura = unaLinea(d.asignatura, 80);
  if (!asignatura) return { error: "Elige la asignatura.", estado: 400 };
  const hay = [MAT_GENERAL, ...cat.filter((c) => pedidos.has(c.curso)).flatMap((c) => c.asignaturas.map((a) => a.nombre)), ...(antes ? [antes.asignatura] : [])];
  if (!hay.includes(asignatura)) return { error: `${asignatura} no está entre las asignaturas de ${cursos.length === 1 ? "ese curso" : "esos cursos"}.`, estado: 400 };
  if (PARECE_TOKEN.test(titulo) || PARECE_TOKEN.test(descripcion)) return { error: "El texto parece incluir una clave. No se guardó.", estado: 400 };
  return { titulo, tipo: String(d.tipo), asignatura, cursos, descripcion, soloProfes: !!d.soloProfes };
}
function limpiarEnlace(v) {
  const s = String(v == null ? "" : v).trim();
  if (!s) return { error: "Elige un archivo o pega un enlace.", estado: 400 };
  if (s.length > 500) return { error: "El enlace es demasiado largo (máximo 500 letras).", estado: 400 };
  let u; try { u = new URL(s); } catch (e) { u = null; }
  if (!u || /\s/.test(s) || u.protocol !== "https:" || u.username || u.password || !/\.[a-z][a-z0-9-]*[a-z0-9]$/i.test(u.hostname)) return { error: "Revisa el enlace: tiene que partir con https:// (por ejemplo, https://www.youtube.com/…).", estado: 400 };
  return { enlace: u.href };
}
function limpiarArchivo(a) {
  const nombre = letrasEnteras(String(a.nombre || "").replace(/[\u0000-\u001f]/g, "").trim().slice(-160)), ext = ((/\.([a-z0-9]{2,5})$/i.exec(nombre) || [])[1] || "").toLowerCase(), bytes = Math.round(+a.bytes);
  if (!Object.prototype.hasOwnProperty.call(MAT_EXT, ext)) return { error: "Ese tipo de archivo no se puede subir. Sirven PDF, Word, PowerPoint, Excel, OpenDocument, JPG y PNG.", estado: 400 };
  if (!(bytes > 0)) return { error: "El archivo está vacío.", estado: 400 };
  if (bytes > MAT_MAX) return { error: "El archivo pesa más de 20 MB. Achícalo (por ejemplo, guárdalo como PDF) o compártelo con un enlace.", estado: 413 };
  return { nombre, ext, bytes };
}

/* ---------- Profesores: ver, subir, editar y borrar ---------- */
const matPublico = (f, yo) => ({ id: f.id, titulo: f.titulo, tipo: f.tipo, asignatura: f.asignatura, cursos: listaDe(f.cursos), descripcion: f.descripcion || "", soloProfes: !!f.solo_profes, enlace: f.enlace || "", ext: f.ext || "", bytes: f.bytes || 0,
  autor: nombreBonito(f.autor_nombre || ""), t: f.creado, mio: f.autor === yo, ...(f.autor === yo ? { oculto: !!f.oculto, vistas: f.vistas || 0, archivo: f.archivo || "" } : {}) });
// Filtros que comparten el banco de los profesores y el panel: texto (sin tildes, todas las palabras), curso, asignatura y tipo
function filtrosMat(d) {
  const w = [], a = [], pon = (sql, ...x) => { w.push(sql); a.push(...x); };
  const curso = unaLinea(d.curso, 60), asig = unaLinea(d.asignatura, 80);
  if (curso) pon("EXISTS (SELECT 1 FROM materiales_curso c WHERE c.curso = ? AND c.material = m.id)", curso);
  if (asig) pon("m.asignatura = ?", asig);
  if (Object.prototype.hasOwnProperty.call(MAT_TIPOS, String(d.tipo))) pon("m.tipo = ?", String(d.tipo));
  paraBuscar(String(d.buscar || "").slice(0, 120)).split(" ").filter(Boolean).slice(0, 8).forEach((p) => pon("instr(m.busca, ?) > 0", p));
  return { w, a, pon };
}
async function paginaMat(db, f, pagina, total) {
  const donde = f.w.length ? " WHERE " + f.w.join(" AND ") : "", p = Math.max(0, Math.min(500, Math.floor(+pagina) || 0));
  if (total == null) total = (await db.prepare(`SELECT COUNT(*) AS n FROM materiales m${donde}`).bind(...f.a).first()).n;
  const filas = (await db.prepare(`SELECT m.* FROM materiales m${donde} ORDER BY m.creado DESC, m.id LIMIT ? OFFSET ?`).bind(...f.a, MAT_PAGINA, p * MAT_PAGINA).all()).results;
  return { total, pagina: p, filas, mas: total > (p + 1) * MAT_PAGINA };
}
// Cuántos hay de cada asignatura, y de esos cuántos son míos, en una sola pasada (para las pestañas y el filtro)
async function resumenMat(db, yo) {
  const l = (await db.prepare("SELECT asignatura, COUNT(*) AS n, SUM(CASE WHEN autor = ?1 THEN 1 ELSE 0 END) AS mios FROM materiales WHERE ?1 = '' OR oculto = 0 OR autor = ?1 GROUP BY asignatura").bind(yo).all()).results;
  return { todo: l.reduce((s, x) => s + x.n, 0), mios: l.reduce((s, x) => s + x.mios, 0), asignaturas: l.map((x) => x.asignatura).sort((a, b) => (a === MAT_GENERAL) - (b === MAT_GENERAL) || a.localeCompare(b, "es")) };
}
const nuevoIdMat = () => b64url(crypto.getRandomValues(new Uint8Array(12)));
async function materialesProfe(db, env, q, ruta, d) {
  const p = q.profe, yo = p.correo;
  if (ruta === "/curso/materiales") {
    const f = filtrosMat(d), n = await resumenMat(db, yo), libre = !f.w.length;
    // Lo escondido por el equipo directivo solo lo sigue viendo quien lo subió
    f.pon("(m.oculto = 0 OR m.autor = ?)", yo);
    if (d.mios) f.pon("m.autor = ?", yo);
    const { total, pagina, filas, mas } = await paginaMat(db, f, d.pagina, libre ? (d.mios ? n.mios : n.todo) : null);
    return { ...n, total, pagina, mas, materiales: filas.map((x) => matPublico(x, yo)), archivos: !!(await confDrive(db, env)), quedan: Math.max(0, MAT_POR_DIA - (await usadosHoy(db, yo))) };
  }
  const fila = d.id ? await db.prepare("SELECT * FROM materiales WHERE id = ?").bind(String(d.id).slice(0, 40)).first() : null;
  if (d.id && (!fila || (fila.oculto && fila.autor !== yo))) return { error: "Ese material ya no está en el banco.", estado: 404 };
  if (ruta === "/curso/materiales/archivo") return entregarArchivo(db, env, fila, { r: fila && fila.autor === yo ? "x" : "p" });
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  if (fila && fila.autor !== yo) return { error: `Este material es de ${nombreBonito(fila.autor_nombre) || "otra persona"}: solo quien lo subió puede ${ruta.endsWith("/borrar") ? "borrarlo" : "cambiarlo"}.`, estado: 403 };
  if (ruta === "/curso/materiales/borrar") {
    if (!fila) return { error: "Falta el material.", estado: 400 };
    await borrarMaterial(db, env, fila, yo);
    return { ok: true };
  }
  if (ruta !== "/curso/materiales/guardar") return { error: "No encontrado", estado: 404 };
  const x = await limpiarMaterial(db, d, fila);
  if (x.error) return x;
  if (!fila) {
    if (await db.prepare("SELECT 1 FROM materiales WHERE autor = ? AND titulo = ? AND creado > ?").bind(yo, x.titulo, Date.now() - 60e3).first()) return { error: "Ya subiste un material con ese título hace un momento: revisa si ya está en el banco.", estado: 409 };
    if ((await usadosHoy(db, yo)) >= MAT_POR_DIA) return MAT_LIMITE;
  }
  // Con un archivo (nuevo, o para reemplazar el que tenía): aquí se revisan los datos y se entrega un «boleto» para subirlo
  if (d.archivo && typeof d.archivo === "object") {
    if (fila && !fila.drive) return { error: "Este material es un enlace. Si quieres compartir un archivo, súbelo como un material nuevo.", estado: 400 };
    const a = limpiarArchivo(d.archivo);
    if (a.error) return a;
    if (!(await confDrive(db, env))) return SIN_DRIVE;
    return { ok: true, boleto: await firmarDatos(db, "subir-material", { u: yo, id: fila ? fila.id : nuevoIdMat(), cambia: !!fila, x, a }, DURACION_BOLETO) };
  }
  if (fila && fila.drive) return guardarMaterial(db, env, p, x, { fila });
  const l = limpiarEnlace(d.enlace);
  if (l.error) return l;
  if (fila) return guardarMaterial(db, env, p, x, { fila, enlace: l.enlace });
  const k = cupoMat(yo);
  if (!(await tomarCupo(db, k))) return MAT_LIMITE;
  try { return await guardarMaterial(db, env, p, x, { id: nuevoIdMat(), enlace: l.enlace }); }
  catch (e) { await devolverCupo(db, k); throw e; }
}
// El archivo llega solo en el cuerpo (no en JSON): la sesión y el boleto van en las cabeceras. Esto lo comparten los
// materiales y las fotos de las noticias. Devuelve { q, b } (quién y su boleto) o el error
async function abrirSubida(db, req, modulo, uso) {
  const m = /^Sesion\s+(.+)$/.exec(req.headers.get("Authorization") || ""), q = m ? await quienCurso(db, m[1]) : null;
  if (!q) return { error: "La sesión venció o ya no estás en la lista del colegio. Vuelve a entrar.", estado: 401, salir: true };
  if (!(await moduloActivo(db, modulo))) return { error: "Esta parte no está activa en tu colegio.", estado: 403, apagada: true };
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  const b = await leerFirmados(db, uso, req.headers.get("X-Boleto")), largo = +(req.headers.get("Content-Length") || 0);
  if (!b || b.u !== q.profe.correo) return { error: "La subida venció. Toca el botón otra vez.", estado: 400 };
  if (!req.body || (largo && largo !== (b.a || b).bytes)) return { error: "El archivo llegó incompleto. Inténtalo de nuevo.", estado: 400 };
  return { q, b };
}
async function subirMaterial(db, env, req) {
  const s = await abrirSubida(db, req, "materiales", "subir-material");
  if (s.error) return s;
  const { q, b } = s, yo = q.profe.correo, { x, a } = b;
  const fila = await db.prepare("SELECT * FROM materiales WHERE id = ?").bind(b.id).first();
  if (fila && fila.autor === yo && !b.cambia) return { ok: true, id: b.id }; // la misma subida, repetida: ya estaba
  if (b.cambia ? !fila || fila.autor !== yo || !fila.drive : !!fila) return { error: "Ese material ya no está en el banco.", estado: 404 };
  const c = await confDrive(db, env);
  if (!c) return SIN_DRIVE;
  const k = cupoMat(yo, b.cambia);
  if (!(await tomarCupo(db, k))) return b.cambia ? { error: "Hoy ya cambiaste muchos archivos. Mañana puedes seguir.", estado: 429 } : MAT_LIMITE;
  let drive = "", listo = false;
  try {
    const lector = req.body.getReader(), inicio = await primerosBytes(lector, Math.min(1024, a.bytes));
    if (!esDeVerdad(a.ext, inicio)) {
      await lector.cancel().catch(() => null);
      return { error: `Ese archivo no es de verdad un .${a.ext}, o está dañado. Ábrelo en tu computador, guárdalo de nuevo e inténtalo otra vez.`, estado: 400 };
    }
    lector.releaseLock();
    drive = await subirADrive(db, c, { ...x, autor_nombre: q.profe.nombre || "", ext: a.ext }, a.bytes, inicio, req.body);
    const r = await guardarMaterial(db, env, q.profe, x, { fila, id: b.id, archivo: { ...a, drive } });
    listo = true;
    return r;
  } catch (e) { return await falloDrive(db, e); }
  finally {
    if (!listo) {
      await devolverCupo(db, k);
      // El archivo alcanzó a llegar a Drive pero no quedó en el banco: se saca de ahí
      if (drive) await pendienteDrive(db, drive, "borrar").run().catch(() => null);
    }
  }
}
async function guardarMaterial(db, env, p, x, { fila, id, enlace, archivo }) {
  const t = Date.now(), autor = p.nombre || p.correo, cursos = JSON.stringify(x.cursos), ops = [];
  const busca = paraBuscar([x.titulo, MAT_TIPOS[x.tipo], x.asignatura, x.cursos.join(" "), x.descripcion, autor].join(" ")).slice(0, 3000);
  if (fila) {
    id = fila.id;
    await guardarAntes(db, "materiales", id, x.cursos[0], "cambiar", fila, p.correo);
    ops.push(db.prepare("UPDATE materiales SET titulo = ?, tipo = ?, asignatura = ?, cursos = ?, descripcion = ?, solo_profes = ?, busca = ?, autor_nombre = ?, t = ? WHERE id = ?").bind(x.titulo, x.tipo, x.asignatura, cursos, x.descripcion, x.soloProfes ? 1 : 0, busca, autor, t, id));
    if (enlace) ops.push(db.prepare("UPDATE materiales SET enlace = ? WHERE id = ?").bind(enlace, id));
    if (archivo) ops.push(db.prepare("UPDATE materiales SET archivo = ?, ext = ?, bytes = ?, drive = ? WHERE id = ?").bind(archivo.nombre, archivo.ext, archivo.bytes, archivo.drive, id));
    if (archivo && fila.drive) ops.push(pendienteDrive(db, fila.drive, "borrar"));
    else if (fila.drive && (fila.titulo !== x.titulo || fila.asignatura !== x.asignatura)) ops.push(pendienteDrive(db, fila.drive, "ordenar"));
  } else {
    ops.push(db.prepare("INSERT INTO materiales (id, titulo, tipo, asignatura, cursos, descripcion, enlace, archivo, ext, bytes, drive, solo_profes, busca, autor, autor_nombre, creado, t) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, x.titulo, x.tipo, x.asignatura, cursos, x.descripcion, enlace || "", archivo ? archivo.nombre : "", archivo ? archivo.ext : "", archivo ? archivo.bytes : 0, archivo ? archivo.drive : "", x.soloProfes ? 1 : 0, busca, p.correo, autor, t, t));
  }
  // Una fila por curso, con la fecha desde la que ese curso lo puede ver (la app la usa para marcar lo nuevo)
  ops.push(db.prepare("DELETE FROM materiales_curso WHERE material = ?1 AND curso NOT IN (SELECT value FROM json_each(?2))").bind(id, cursos),
    db.prepare("INSERT OR IGNORE INTO materiales_curso (curso, material, t) SELECT value, ?1, ?2 FROM json_each(?3)").bind(id, t, cursos));
  if (fila && fila.solo_profes && !x.soloProfes) ops.push(db.prepare("UPDATE materiales_curso SET t = ? WHERE material = ?").bind(t, id));
  await db.batch(ops);
  if (fila && fila.drive) await atenderPendientes(db, env, 1, fila.drive).catch(() => 0);
  return { ok: true, id };
}
async function borrarMaterial(db, env, f, correo) {
  await guardarAntes(db, "materiales", f.id, listaDe(f.cursos)[0], "borrar", f, correo);
  await db.batch([db.prepare("DELETE FROM materiales WHERE id = ?").bind(f.id), db.prepare("DELETE FROM materiales_curso WHERE material = ?").bind(f.id), ...(f.drive ? [pendienteDrive(db, f.drive, "borrar")] : [])]);
  if (f.drive) await atenderPendientes(db, env, 1, f.drive).catch(() => 0);
}

/* ---------- Abrir un archivo: enlace firmado de 10 minutos ----------
   r: «p» un profesor (lo que está a la vista), «x» quien lo subió o el equipo directivo, «f» una familia (con su curso).
   El permiso se vuelve a revisar al abrirlo. Sin nombres ni RUT en la dirección. */
const enlaceArchivo = async (db, f, quien) => `/archivo/${await firmarDatos(db, "archivo", { m: f.id, ...quien }, DURACION_ARCHIVO)}/${encodeURIComponent(nombreDescarga(f))}`;
// Antes de entregar el enlace se mira que el archivo siga en Drive: si algo falla, el aviso sale en la misma página
async function entregarArchivo(db, env, f, quien) {
  if (!f) return { error: "Falta el material.", estado: 400 };
  if (!f.drive) return { error: "Ese material no tiene un archivo.", estado: 400 };
  const c = await confDrive(db, env);
  if (!c) return { error: "Los archivos no están disponibles por ahora: falta conectar el Google Drive del colegio.", estado: 503 };
  try {
    const a = await driveJson(db, c, `/files/${encodeURIComponent(f.drive)}?fields=id,trashed`, { nulo404: true });
    if (!a || a.trashed) throw new ErrorDrive(a ? `Alguien borró a mano «${f.titulo}» en el Google Drive. Se puede recuperar de la papelera de Drive (dura 30 días).` : `El archivo de «${f.titulo}» ya no está en el Google Drive de la cuenta conectada.`,
      "El archivo ya no está en el Google Drive del colegio. Avísale a quien lo subió.", 404);
  } catch (e) { return falloDrive(db, e); }
  return { url: await enlaceArchivo(db, f, quien) };
}
const paginaArchivo = (titulo, detalle, estado) => new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title>
<body style="font:17px/1.5 Inter,system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f4f5f7;color:#151821;text-align:center;padding:1.5rem;box-sizing:border-box"><main style="max-width:26rem"><h1 style="font-size:1.35rem;margin:0 0 .5rem">${titulo}</h1><p style="margin:0;color:#4a5160">${detalle}</p></main></body></html>`,
  { status: estado, headers: { ...CABECERAS, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } });
async function abrirArchivo(db, env, req, url) {
  if (req.method !== "GET" && req.method !== "HEAD") return paginaArchivo("No se puede abrir así", "Vuelve a la intranet o a la app y toca de nuevo el material.", 405);
  if (env.SUSPENDIDO === "1") return paginaArchivo("Los materiales no están disponibles", "La intranet del colegio está suspendida por ahora.", 503);
  const t = await leerFirmados(db, "archivo", url.pathname.split("/")[2]);
  if (!t) return paginaArchivo("Este enlace ya venció", "Por seguridad, cada enlace dura 10 minutos. Vuelve a la intranet o a la app y toca de nuevo el material.", 410);
  const f = await db.prepare("SELECT * FROM materiales WHERE id = ?").bind(String(t.m)).first(), mo = (await cargarColegio(db, env)).modulos;
  const puede = !!f && !!f.drive && (t.r === "x" || (t.r === "p" && mo.materiales && !f.oculto) || (t.r === "f" && mo.app && mo.appMateriales && !f.oculto && !f.solo_profes && listaDe(f.cursos).includes(t.c)));
  if (!puede) return paginaArchivo("Este material ya no está disponible", "Lo borraron o lo cambiaron hace poco.", 404);
  const nombre = nombreDescarga(f), codif = encodeURIComponent(nombre).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  const h = new Headers({ ...CABECERAS, "Content-Type": MAT_EXT[f.ext] || "application/octet-stream", "Cache-Control": "private, no-store", "Accept-Ranges": "bytes", "Content-Security-Policy": "default-src 'none'; sandbox",
    "Content-Disposition": `attachment; filename="${sinAcentos(nombre).replace(/[^A-Za-z0-9._ -]+/g, "_")}"; filename*=UTF-8''${codif}` });
  if (req.method === "HEAD") { h.set("Content-Length", String(f.bytes)); return new Response(null, { headers: h }); }
  const c = await confDrive(db, env);
  if (!c) return paginaArchivo("El archivo no está disponible por ahora", "Falta conectar el Google Drive del colegio. Avísale a la administración.", 503);
  try {
    const rango = /^bytes=(\d+-\d*|-\d+)$/.exec(req.headers.get("Range") || "");
    const r = await driveApi(db, c, `/files/${encodeURIComponent(f.drive)}?alt=media`, { headers: { "Accept-Encoding": "identity", ...(rango ? { Range: rango[0] } : {}) } });
    // El tamaño solo se copia si Google lo manda sin comprimir (si no, no coincidiría)
    if (!r.headers.get("Content-Encoding")) ["Content-Length", "Content-Range"].forEach((k) => { const v = r.headers.get(k); if (v) h.set(k, v); });
    return new Response(r.body, { status: r.status === 206 ? 206 : 200, headers: h });
  } catch (e) {
    if (!(e instanceof ErrorDrive)) console.log("archivo", e && e.stack);
    const x = e instanceof ErrorDrive ? await falloDrive(db, e) : { error: "Algo falló en el servidor. Inténtalo de nuevo.", estado: 500 };
    return paginaArchivo("No se pudo abrir el archivo", x.error, x.estado);
  }
}

/* ---------- Familias y estudiantes ---------- */
const VE_FAMILIA = "m.oculto = 0 AND m.solo_profes = 0";
async function materialesFamilia(db, curso) {
  const filas = (await db.prepare(`SELECT m.id, m.titulo, m.tipo, m.asignatura, m.descripcion, m.enlace, m.ext, m.bytes, m.autor_nombre, c.t FROM materiales_curso c JOIN materiales m ON m.id = c.material WHERE c.curso = ? AND ${VE_FAMILIA} ORDER BY c.t DESC LIMIT ?`).bind(curso, MAT_EN_APP + 1).all()).results;
  const cat = ((await catalogoPruebas(db)).find((c) => c.curso === curso) || { asignaturas: [] }).asignaturas.map((a) => a.nombre), pos = (a) => (a === MAT_GENERAL ? 1000 : (cat.indexOf(a) + 1) || 999), por = new Map();
  for (const f of filas.slice(0, MAT_EN_APP)) {
    if (!por.has(f.asignatura)) por.set(f.asignatura, []);
    por.get(f.asignatura).push({ id: f.id, titulo: f.titulo, tipo: f.tipo, descripcion: f.descripcion || "", autor: nombreBonito(f.autor_nombre || ""), t: f.t, ...(f.enlace ? { enlace: f.enlace } : { ext: f.ext, bytes: f.bytes }) });
  }
  return { hayMas: filas.length > MAT_EN_APP, asignaturas: [...por].sort((a, b) => pos(a[0]) - pos(b[0]) || a[0].localeCompare(b[0], "es")).map(([nombre, materiales]) => ({ nombre, materiales })) };
}
// Al abrir un material se revisa que sea del curso del estudiante, y se cuenta
async function abrirMaterialFamilia(db, env, est, d) {
  const f = await db.prepare(`SELECT m.* FROM materiales_curso c JOIN materiales m ON m.id = c.material WHERE c.curso = ? AND m.id = ? AND ${VE_FAMILIA}`).bind(est.curso, String(d.id || "").slice(0, 40)).first();
  if (!f) return { error: "Ese material ya no está disponible para este curso.", estado: 404 };
  const r = f.drive ? await entregarArchivo(db, env, f, { r: "f", c: est.curso }) : { enlace: f.enlace };
  if (!r.error) await db.prepare("UPDATE materiales SET vistas = vistas + 1 WHERE id = ?").bind(f.id).run();
  return r;
}

/* ---------- Panel: UTP y dirección (cuentas con «Directivo» o «Administración») ---------- */
async function panelMateriales(db, env, url, d) {
  const q = await quienCurso(db, d.sesion);
  if (!q) return { error: "La sesión venció. Vuelve a entrar.", estado: 401, salir: true };
  const p = q.profe, ruta = url.pathname;
  if (!p.admin && !p.directivo) return { error: "Esta parte es para UTP y dirección.", estado: 403 };
  if (ruta === "/panel/materiales") {
    const f = filtrosMat(d), profe = normalizarCorreo(d.profesor), n = await resumenMat(db, "");
    if (profe) f.pon("m.autor = ?", profe);
    if (d.ver === "ocultos") f.pon("m.oculto = 1");
    if (d.ver === "profes") f.pon("m.solo_profes = 1");
    const { total, pagina, filas, mas } = await paginaMat(db, f, d.pagina, f.w.length ? null : n.todo), mo = (await cargarColegio(db, env)).modulos, anio = anioEscolar();
    // Cuánto ha subido cada quien. Salen todos los que hacen clases, también con 0; las cuentas de dirección sin cursos, solo si subieron algo
    const de = new Map((await db.prepare("SELECT autor, MAX(autor_nombre) AS nombre, COUNT(*) AS n, SUM(CASE WHEN creado >= ? THEN 1 ELSE 0 END) AS este, MAX(creado) AS ultimo, SUM(vistas) AS vistas FROM materiales GROUP BY autor").bind(Date.UTC(anio, 0, 1, 3)).all()).results.map((x) => [x.autor, x]));
    const lista = (await db.prepare("SELECT correo, nombre, cursos, admin, directivo FROM profesores").all()).results.filter((x) => de.has(x.correo) || !(x.admin || x.directivo) || listaDe(x.cursos).length);
    const profesores = [...lista.map((x) => ({ correo: x.correo, nombre: nombreBonito(x.nombre || x.correo) })), ...[...de.keys()].filter((c) => !lista.some((x) => x.correo === c)).map((c) => ({ correo: c, nombre: nombreBonito(de.get(c).nombre || c), salio: true }))]
      .map((x) => { const y = de.get(x.correo) || {}; return { ...x, n: y.n || 0, este: y.este || 0, ultimo: y.ultimo || 0, vistas: y.vistas || 0 }; }).sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, "es"));
    return { total, pagina, mas, todo: n.todo, asignaturas: n.asignaturas, profesores, anio, activo: { intranet: !!mo.materiales, familias: !!(mo.app && mo.appMateriales) },
      materiales: filas.map((x) => ({ ...matPublico(x, ""), correo: x.autor, oculto: !!x.oculto, ocultoPor: x.oculto_por || "", vistas: x.vistas || 0 })) };
  }
  const f = await db.prepare("SELECT * FROM materiales WHERE id = ?").bind(String(d.id || "").slice(0, 40)).first();
  if (!f) return { error: "Ese material ya no está en el banco.", estado: 404 };
  if (ruta === "/panel/materiales/archivo") return entregarArchivo(db, env, f, { r: "x" });
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  const cual = `«${f.titulo}», de ${f.autor_nombre || f.autor}`;
  if (ruta === "/panel/materiales/ocultar") {
    const t = Date.now(), si = !!d.ocultar;
    await db.batch([db.prepare("UPDATE materiales SET oculto = ?, oculto_por = ?, oculto_t = ? WHERE id = ?").bind(si ? 1 : 0, si ? nombreBonito(p.nombre || p.correo) : "", si ? t : 0, f.id),
      // Al volver a mostrarlo, las familias lo ven como nuevo (pudo quedar escondido antes de que lo abrieran)
      ...(!si && f.oculto ? [db.prepare("UPDATE materiales_curso SET t = ? WHERE material = ?").bind(t, f.id)] : [])]);
    await registrar(db, p.correo, si ? "material escondido" : "material a la vista", cual);
    return { ok: true };
  }
  if (ruta === "/panel/materiales/borrar") {
    await borrarMaterial(db, env, f, p.correo);
    await registrar(db, p.correo, "material borrado", cual);
    return { ok: true };
  }
  return { error: "No encontrado", estado: 404 };
}

/* ---------- Conectar el Google Drive del colegio (solo «Administración», en /admin/ › «Materiales») ---------- */
const quienDrive = (db, c) => driveJson(db, c, "/about?fields=user(emailAddress),storageQuota(limit,usage)").then((a) => ({ cuenta: (a.user || {}).emailAddress || "", usado: +(a.storageQuota || {}).usage || 0, total: +(a.storageQuota || {}).limit || 0 }));
const contarArchivos = (db) => db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS bytes FROM (SELECT bytes FROM materiales WHERE drive <> '' UNION ALL SELECT bytes FROM noticias_fotos WHERE drive <> '')").first();
async function estadoDrive(db, env, probar) {
  const c = await confDrive(db, env), n = await contarArchivos(db);
  let error = c ? await leerEstado(db, "drive_error") : null, carpeta = c ? await leerEstado(db, "drive_carpeta") : null, quien = null;
  if (c && probar) {
    try {
      quien = await quienDrive(db, c); carpeta = await carpetaRaiz(db, c); error = null;
      await db.prepare("DELETE FROM estado WHERE k = 'drive_error'").run();
    } catch (e) { if (!(e instanceof ErrorDrive)) throw e; await falloDrive(db, e); error = { t: Date.now(), causa: e.causa }; }
  }
  return { conectado: !!c, instalador: !!(c && c.instalador), cuenta: (quien && quien.cuenta) || (c ? c.cuenta : ""), desde: c ? c.t : 0, carpeta: carpeta ? carpeta.enlace : "", archivos: n.n, bytes: n.bytes, error,
    ...(quien ? { espacio: { usado: quien.usado, total: quien.total } } : {}), pendientes: (await db.prepare("SELECT COUNT(*) AS n FROM drive_pendientes").first()).n };
}
async function driveColegio(db, env, ruta, d, yo) {
  if (ruta === "/colegio/materiales/drive") return estadoDrive(db, env, !!d.probar);
  // La clave que va dentro del código del script: se inventa aquí, una vez, y queda guardada cifrada
  if (ruta === "/colegio/materiales/drive/clave") {
    let clave = d.nueva ? "" : await descifrarTexto(db, await leerEstado(db, "drive_clave"));
    if (!clave) { clave = b64url(crypto.getRandomValues(new Uint8Array(30))).replace(/^[-_]+/, "a"); await guardarEstado(db, "drive_clave", await cifrarTexto(db, clave)); }
    return { clave };
  }
  if (ruta === "/colegio/materiales/drive/conectar") {
    const url = String(d.url || "").trim().split(/[?#]/)[0], clave = await descifrarTexto(db, await leerEstado(db, "drive_clave")), c = { url, clave };
    if (/^https:\/\/script\.google\.com\/.+\/dev$/.test(url)) return { error: "Esa es la dirección de prueba: usa la que termina en /exec («Implementar» → «Gestionar implementaciones»).", estado: 400 };
    if (!URL_SCRIPT.test(url)) return { error: "Pega la dirección completa del script: parte con https://script.google.com/ y termina en /exec.", estado: 400 };
    if (!clave) return { error: "Primero copia el código del script: ahí va la clave.", estado: 400 };
    try {
      const { cuenta } = await quienDrive(db, c), antes = await leerEstado(db, "drive_carpeta"), viva = !!antes && (await carpetaViva(db, c, antes.id)), n = await contarArchivos(db);
      // Con otra cuenta o con un script nuevo, Google no deja ver los archivos que se subieron con el anterior
      if (antes && !viva && n.n && !d.confirmar) return { confirmar: true, archivos: n.n, cuenta };
      if (antes && !viva) await db.batch([db.prepare("DELETE FROM estado WHERE k = 'drive_carpeta'"), db.prepare("DELETE FROM drive_carpetas")]);
      await carpetaRaiz(db, c);
      await guardarEstado(db, "drive", { url, clave: await cifrarTexto(db, clave), cuenta, t: Date.now(), por: yo });
      await db.batch([db.prepare("DELETE FROM estado WHERE k = 'drive_error'"), db.prepare("UPDATE drive_pendientes SET sigue = 0")]);
      await registrar(db, yo, "drive conectado", cuenta);
      return { ok: true, ...(await estadoDrive(db, env, true)) };
    } catch (e) { if (!(e instanceof ErrorDrive)) throw e; return { error: e.causa, estado: 400 }; }
  }
  if (ruta === "/colegio/materiales/drive/desconectar") {
    await db.prepare("DELETE FROM estado WHERE k IN ('drive', 'drive_permiso', 'drive_error')").run();
    PERMISO = null;
    await registrar(db, yo, "drive desconectado", "");
    return { ok: true, ...(await estadoDrive(db, env, false)) };
  }
  return { error: "No encontrado", estado: 404 };
}

/* ==========================================================
   Noticias con diseño: lo que pasa en el colegio, en la app, en una página pública y como imagen para Instagram o el mural
   - El navegador dibuja cada noticia con uno de diez diseños (publico/base/noticias.js) y el nombre, el color y el logo
     del colegio. Aquí llegan el texto y, si lleva, las fotos ya achicadas.
   - Los profesores escriben y envían; la dirección (cuentas con «Directivo» o «Administración») corrige, devuelve con un
     comentario o publica. Queda guardado quién la escribió y quién la aprobó.
   - Fotos de estudiantes: al poner una foto se marca quién aparece. Si a alguien le falta la autorización de imagen (la
     anota la administración en /admin/ › «Noticias»), la noticia no se puede enviar ni publicar; si se la quitan después,
     deja de verse en ese momento. Los RUT no salen de aquí: al navegador va un código, como en el resto de la intranet.
   - Las fotos quedan en el Google Drive del colegio (la misma conexión del banco de materiales, carpeta «Noticias»). Al
     publicar, el navegador de quien aprueba guarda la imagen ya armada: es lo único que ven las familias y el público,
     nunca la foto original. Una noticia sin foto no necesita Drive: la dibuja quien la mira.
   - Tres interruptores, apagados al inicio: «noticias» (la intranet), «appNoticias» (la app) y «webNoticias» (/noticias/).
   ========================================================== */
// Lo que lleva cada diseño, en el orden en que se escribe. pide: lo que no puede faltar; fotos: cuántas acepta
const NOT_DISENOS = tabla({
  foto: { campos: ["etiqueta", "titulo", "bajada"], pide: ["titulo"], fotos: 1 }, titular: { campos: ["etiqueta", "titulo", "bajada"], pide: ["titulo"] },
  dato: { campos: ["etiqueta", "numero", "titulo", "bajada"], pide: ["numero", "titulo"] }, cita: { campos: ["frase", "autor", "cargo"], pide: ["frase", "autor"], fotos: 1 },
  fecha: { campos: ["titulo", "dia", "hora", "lugar"], pide: ["titulo", "dia"] }, ficha: { campos: ["etiqueta", "titulo", "filas"], pide: ["titulo", "filas"] },
  galeria: { campos: ["titulo", "bajada"], pide: ["titulo"], fotos: 4 }, felicita: { campos: ["etiqueta", "nombre", "titulo", "curso"], pide: ["nombre", "titulo"], fotos: 1 },
  aviso: { campos: ["nivel", "titulo", "bajada", "vence"], pide: ["titulo"] }, diario: { campos: ["cabecera", "titulo", "bajada", "otras"], pide: ["titulo"], fotos: 1 },
});
// Cada campo: letras como máximo, cómo se nombra si falta y, si va en varias líneas, cuántas
const NOT_CAMPOS = tabla({ etiqueta: [34, "el tema"], titulo: [110, "el título"], bajada: [220, "el texto"], numero: [9, "el número"], frase: [200, "la frase"], autor: [40, "quién lo dijo"], cargo: [44, "el cargo"], hora: [14, "la hora"], lugar: [48, "el lugar"],
  nombre: [44, "el nombre"], curso: [30, "el curso"], vence: [48, "hasta cuándo vale"], cabecera: [26, "el nombre del diario"], dia: [10, "el día"], nivel: [10, "el tipo de aviso"], filas: [420, "los datos", 7], otras: [260, "las otras noticias", 3] });
const NOT_TEXTO = 3000, NOT_PAGINA = 12, NOT_SIN_PUBLICAR = 40, NOT_FOTO_MAX = 4 * 1024 * 1024, NOT_SUBIDAS = 80, NOT_EN_APP = 30, NOT_POR_HOJA = 18, FOTO_DURA = 6 * 3600e3;
// La página pública muestra las noticias de los últimos dos años: las fotos de estudiantes no se quedan ahí para siempre
const NOT_EN_WEB = 730 * 864e5;
const SIN_DRIVE_FOTO = { error: "Por ahora no se pueden subir fotos: falta conectar el Google Drive del colegio. Mientras tanto, usa un diseño sin foto.", estado: 503, sinDrive: true };
const NOT_CAMBIO = { error: "Esta noticia cambió mientras la tenías abierta. Ábrela de nuevo para ver lo último.", estado: 409, cambio: true };
const noticiasEnApp = (mo) => !!(mo.noticias && mo.app && mo.appNoticias), noticiasEnWeb = (mo) => !!(mo.noticias && mo.webNoticias);
const esDirectiva = (p) => !!(p.admin || p.directivo);
const listaY = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}`);
const leerDatos = (s) => { try { const o = JSON.parse(s || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } };
const varias = (v, n, lineas) => variasLineas(v, n).split("\n").map((l) => l.trim()).filter(Boolean).slice(0, lineas).join("\n");
const fechaNoticia = (t) => { const [y, m, d] = diaChile(t).split("-").map(Number); return `${d} de ${MESES_TXT[m - 1]} de ${y}`; };
// El título con que sale en las listas y en la notificación
const tituloNoticia = (dis, x) => (dis === "cita" ? (x.frase ? `«${x.frase}»` : "") : dis === "felicita" ? [x.nombre, x.titulo].filter(Boolean).join(": ") : dis === "dato" ? [x.numero, x.titulo].filter(Boolean).join(" · ") : x.titulo || "");
// Lo demás que dice la imagen, en líneas: así también se puede leer, buscar y escuchar
function lineasNoticia(dis, x) {
  const l = dis === "cita" ? [[x.autor, x.cargo].filter(Boolean).join(", ")] : dis === "fecha" ? [x.dia ? diaTexto(x.dia).replace(/^./, (c) => c.toUpperCase()) + ` de ${x.dia.slice(0, 4)}` + (x.hora ? `, ${x.hora}` : "") : "", x.lugar]
    : dis === "ficha" ? String(x.filas || "").split("\n") : dis === "diario" ? [x.bajada, ...String(x.otras || "").split("\n")] : dis === "felicita" ? [x.curso] : [x.bajada, x.vence];
  return l.filter(Boolean);
}
function limpiarNoticia(d, cursosHay) {
  const diseno = String(d.diseno || ""), dis = NOT_DISENOS[diseno] || null, x = d.datos && typeof d.datos === "object" ? d.datos : {}, datos = {};
  if (!dis) return { error: "Elige un diseño.", estado: 400 };
  for (const k of dis.campos) {
    const [n, , lineas] = NOT_CAMPOS[k];
    datos[k] = k === "dia" ? (esDia(x.dia) ? x.dia : "") : k === "nivel" ? (["cambio", "urgente"].includes(x.nivel) ? x.nivel : "info") : lineas ? varias(x[k], n, lineas) : unaLinea(x[k], n);
  }
  // Encuadre: el punto de la foto que no puede quedar cortado
  const cerca = (v, si) => (Number.isFinite(+v) && v !== null && v !== "" ? Math.round(Math.min(1, Math.max(0, +v)) * 1000) / 1000 : si);
  if (dis.fotos === 1 && x.enc) Object.assign(datos, { enc: 1, fx: cerca(x.fx, .5), fy: cerca(x.fy, .42) });
  const texto = variasLineas(d.texto, NOT_TEXTO), pedidos = new Set((Array.isArray(d.cursos) ? d.cursos : []).map(String));
  if (PARECE_TOKEN.test(JSON.stringify(datos)) || PARECE_TOKEN.test(texto)) return { error: "El texto parece incluir una clave. No se guardó.", estado: 400 };
  const cursos = cursosHay.filter((c) => pedidos.has(c));
  // Sin cursos es para todo el colegio: si venían y ninguno sirve, no se puede tomar como «todos»
  if (pedidos.size && !cursos.length) return { error: "Los cursos elegidos ya no están en la lista del colegio. Elígelos de nuevo.", estado: 400 };
  return { diseno, datos, texto, cursos, titulo: tituloNoticia(diseno, datos).slice(0, 220), fotos: dis.fotos || 0 };
}
function limpiarFoto(f) {
  const bytes = Math.round(+(f && f.bytes)), lado = (v) => Math.min(6000, Math.max(1, Math.round(+v) || 1));
  if (!(bytes > 0)) return { error: "Falta una foto: elígela de nuevo.", estado: 400 };
  if (bytes > NOT_FOTO_MAX) return { error: "La foto pesa demasiado. Prueba con otra.", estado: 413 };
  return { bytes, ancho: lado(f.ancho), alto: lado(f.alto) };
}

/* ---------- Fotos y quién aparece ---------- */
async function fotosDeNoticias(db, ids) {
  const m = new Map(ids.map((id) => [id, []]));
  if (ids.length) (await db.prepare("SELECT * FROM noticias_fotos WHERE noticia IN (SELECT value FROM json_each(?)) ORDER BY uso, orden, t").bind(JSON.stringify(ids)).all()).results.forEach((f) => m.get(f.noticia).push(f));
  return m;
}
// Los marcados en unas noticias: RUT → { nombre, corto, curso, si } (si: con autorización de imagen)
async function gentesDeNoticias(db, filas) {
  const ruts = [...new Set(filas.flatMap((n) => listaDe(n.personas)))];
  return new Map(!ruts.length ? [] : (await db.prepare("SELECT v.value AS rut, e.nombre, e.correo, e.curso, COALESCE(a.si, 0) AS si FROM json_each(?) v LEFT JOIN estudiantes e ON e.rut = v.value LEFT JOIN autorizacion_imagen a ON a.rut = v.value").bind(JSON.stringify(ruts)).all()).results
    .map((x) => [x.rut, { nombre: nombreBonito(x.nombre) || "Alguien que ya no está en la lista", corto: x.nombre ? nombreLista(x.nombre, x.correo).corto : "", curso: x.curso || "", si: !!x.si }]));
}
// { curso: [códigos] } → RUT, solo de los cursos permitidos (los profesores, los suyos; la dirección, todos)
async function rutsMarcados(db, personas, permitidos) {
  const out = [];
  for (const [curso, codigos] of Object.entries(personas && typeof personas === "object" && !Array.isArray(personas) ? personas : {})) {
    if (!permitidos.includes(curso) || !Array.isArray(codigos) || !codigos.length) continue;
    const quiere = new Set(codigos.map(String));
    for (const [rut, id] of await idsIntranet(db, (await db.prepare("SELECT rut FROM estudiantes WHERE curso = ?").bind(curso).all()).results.map((r) => r.rut))) if (quiere.has(id)) out.push(rut);
  }
  return out;
}
// Lo que falta para enviarla o publicarla. k «otros»: lo completa la dirección, así que no impide enviarla
function faltasNoticia(n, fotos, gente) {
  const dis = NOT_DISENOS[n.diseno] || NOT_DISENOS.titular, x = leerDatos(n.datos), mal = [], falta = dis.pide.filter((k) => !x[k]);
  if (falta.length) mal.push({ k: "campos", t: `Falta ${listaY(falta.map((k) => NOT_CAMPOS[k][1]))}.` });
  if (!dis.fotos) return mal;
  const hay = fotos.filter((f) => f.uso === "foto" && f.drive).length, marcados = listaDe(n.personas);
  if (hay < Math.min(2, dis.fotos)) { mal.push({ k: "foto", t: dis.fotos > 1 ? "La galería necesita al menos dos fotos." : "Falta la foto." }); return mal; }
  if (!marcados.length && !n.sin_est && !n.otros) mal.push({ k: "personas", t: "Falta marcar quién aparece en la foto." });
  const sin = marcados.map((r) => gente.get(r)).filter((g) => g && !g.si);
  if (sin.length) mal.push({ k: "imagen", t: `${listaY(sin.map((g) => `${g.corto || g.nombre}${g.curso ? ` (${g.curso})` : ""}`))} no ${sin.length === 1 ? "tiene" : "tienen"} autorización de imagen. Usa otra foto o pide que la administración del colegio la anote.` });
  if (n.otros) mal.push({ k: "otros", t: "Falta marcar a los estudiantes de otros cursos: lo hace la dirección." });
  return mal;
}
// El enlace de una imagen dura entre 6 y 12 horas y es el mismo durante 6: así el navegador no la baja cada vez (el de la foto
// original, entre 1 y 2). El permiso se vuelve a revisar al abrirla. r: «x» quien la escribió o la dirección, «p» un profesor,
// «f» una familia (con su curso)
const enlaceFoto = async (db, llave, f, quien) => { const dura = f.uso === "foto" ? 3600e3 : FOTO_DURA; return `/foto/${await firmarDatos(db, "foto", { f: f.id, ...quien, e: (Math.floor(Date.now() / dura) + 2) * dura }, 0, llave)}`; };
// Las noticias como las recibe la intranet. Lo de adentro (quién aparece, la foto original, el comentario) solo va a quien la escribió y a la dirección
async function verNoticias(db, filas, { yo, directiva, mios }) {
  const llave = await llaveCurso(db, "foto"), fotos = await fotosDeNoticias(db, filas.map((n) => n.id)), gente = await gentesDeNoticias(db, filas.filter((n) => directiva || n.autor === yo)), ids = await idsIntranet(db, [...gente.keys()]), out = [];
  for (const n of filas) {
    const mia = n.autor === yo, dentro = mia || directiva, l = (fotos.get(n.id) || []).filter((f) => f.drive), una = (uso) => l.find((f) => f.uso === uso), link = (f) => (f ? enlaceFoto(db, llave, f, { r: dentro ? "x" : "p" }) : "");
    const datos = leerDatos(n.datos), v = { id: n.id, t: n.t, diseno: n.diseno, titulo: n.titulo || "Noticia sin título", datos, lineas: lineasNoticia(n.diseno, datos), texto: n.texto, cursos: listaDe(n.cursos), estado: n.estado, publicada: n.publicada || 0,
      autor: nombreBonito(n.autor_nombre || ""), mia, app: !!n.en_app, web: !!n.en_web, imagen: await link(una("post")), imagenWeb: await link(una("web")) };
    if (n.estado === "publicada") v.aprobo = nombreBonito(n.aprobo_nombre || "");
    if (dentro) {
      const marcados = listaDe(n.personas), suyos = marcados.filter((r) => directiva || mios.includes(gente.get(r).curso));
      Object.assign(v, { comentario: n.comentario, reviso: n.comentario ? nombreBonito(n.aprobo_nombre || "") : "", vistas: n.vistas, celulares: n.celulares, sinEst: !!n.sin_est, otros: !!n.otros, faltas: faltasNoticia(n, l, gente),
        personas: suyos.map((r) => ({ id: ids.get(r), ...gente.get(r) })), ajenos: marcados.length - suyos.length, fotos: await Promise.all(l.filter((f) => f.uso === "foto").map(async (f) => ({ id: f.id, url: await link(f), ancho: f.ancho, alto: f.alto }))) });
    }
    out.push(v);
  }
  return out;
}
// Para el menú: cuántas esperan a la dirección y cuántas me devolvieron
const cuentaNoticias = async (db, yo) => { const n = (await db.prepare("SELECT SUM(estado = 'propuesta') AS revisar, SUM(autor = ?1 AND estado = 'devuelta') AS devueltas, SUM(autor = ?1) AS mias, SUM(estado = 'publicada') AS publicadas FROM noticias").bind(yo).first()) || {}; return { revisar: n.revisar || 0, devueltas: n.devueltas || 0, mias: n.mias || 0, publicadas: n.publicadas || 0 }; };
// Saca unas fotos de una noticia; las que alcanzaron a llegar a Drive van a su papelera (en el minuto siguiente)
const quitarFotos = (db, l) => l.flatMap((f) => [db.prepare("DELETE FROM noticias_fotos WHERE id = ?").bind(f.id), ...(f.drive ? [pendienteDrive(db, f.drive, "borrar")] : [])]);

/* ---------- Escribir, revisar y publicar ---------- */
async function noticiasProfe(db, env, q, ruta, d) {
  const p = q.profe, yo = p.correo, directiva = esDirectiva(p), mo = (await cargarColegio(db, env)).modulos, todos = await cursosIntranet(db);
  const mios = directiva ? todos : [...new Set([...p.cursos, ...[...(await jefesDe(db, await anioLista(db)))].filter(([, j]) => j.correo === yo).map(([c]) => c)])], quien = { yo, directiva, mios };
  if (ruta === "/curso/noticias") {
    const ver = d.ver === "publicadas" || (d.ver === "revisar" && directiva) ? d.ver : "mias", pagina = Math.max(0, Math.min(500, Math.floor(+d.pagina) || 0));
    const [donde, orden] = ver === "mias" ? ["autor = ?1", "t DESC"] : ver === "revisar" ? ["?1 = ?1 AND estado IN ('propuesta', 'devuelta')", "estado = 'devuelta', t"] : [`?1 = ?1 AND estado IN ('publicada'${directiva ? ", 'retirada'" : ""})`, "publicada DESC"];
    const filas = (await db.prepare(`SELECT * FROM noticias WHERE ${donde} ORDER BY ${orden}, id LIMIT ?2 OFFSET ?3`).bind(yo, NOT_PAGINA + 1, pagina * NOT_PAGINA).all()).results;
    return { ver, pagina, mas: filas.length > NOT_PAGINA, noticias: await verNoticias(db, filas.slice(0, NOT_PAGINA), quien), n: await cuentaNoticias(db, yo), cursos: todos, mios, directiva, drive: !!(await confDrive(db, env)), app: noticiasEnApp(mo), web: noticiasEnWeb(mo) };
  }
  // La lista de un curso para marcar quién aparece: con un código y si tiene autorización, sin RUT
  if (ruta === "/curso/noticias/curso") {
    const curso = String(d.curso || "");
    if (!mios.includes(curso)) return { error: "Ese curso no está entre los tuyos.", estado: 403 };
    const { est } = await estudiantesEnOrden(db, await anioLista(db), curso), ids = await idsIntranet(db, est.map((e) => e.rut));
    const si = new Set((await db.prepare("SELECT a.rut FROM autorizacion_imagen a JOIN estudiantes e ON e.rut = a.rut WHERE e.curso = ? AND a.si = 1").bind(curso).all()).results.map((x) => x.rut));
    return { curso, estudiantes: est.map((e) => ({ id: ids.get(e.rut), nombre: e.nombre, corto: e.corto, si: si.has(e.rut) })) };
  }
  const n = d.id ? await db.prepare("SELECT * FROM noticias WHERE id = ?").bind(String(d.id).slice(0, 40)).first() : null, mia = !!n && n.autor === yo;
  if (d.id && !(n && (mia || (directiva && n.estado !== "borrador") || n.estado === "publicada"))) return { error: "Esa noticia ya no está.", estado: 404 };
  if (ruta === "/curso/noticias/una") return n ? { noticia: (await verNoticias(db, [n], quien))[0] } : { error: "Falta la noticia.", estado: 400 };
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  if (ruta !== "/curso/noticias/guardar" && !n) return { error: "Falta la noticia.", estado: 400 };
  if (n && !directiva && !mia) return { error: `Esta noticia es de ${nombreBonito(n.autor_nombre) || "otra persona"}: solo la cambian quien la escribió y la dirección.`, estado: 403 };
  if (n && !directiva && n.estado === "publicada") return { error: "Ya está publicada: pide a la dirección que la corrija o la quite.", estado: 403 };
  if (n && +d.t !== n.t) return NOT_CAMBIO;
  // (siempre avanza: si dos cambios caen en el mismo instante, el segundo se nota)
  const t = Math.max(Date.now(), n ? n.t + 1 : 0), cual = n ? `«${n.titulo || "Sin título"}», de ${n.autor_nombre || n.autor}` : "", de = n ? listaDe(n.cursos)[0] || "" : "";
  const pasar = async (accion, sql, ...a) => { await guardarAntes(db, "noticias", n.id, de, accion, n, yo); return (await db.prepare(`UPDATE noticias SET ${sql}, t = ? WHERE id = ? AND t = ?`).bind(...a, t, n.id, n.t).run()).meta.changes; };

  if (ruta === "/curso/noticias/guardar") {
    const x = limpiarNoticia(d, todos);
    if (x.error) return x;
    if (!n && (await db.prepare("SELECT COUNT(*) AS n FROM noticias WHERE autor = ? AND estado <> 'publicada'").bind(yo).first()).n >= NOT_SIN_PUBLICAR) return { error: `Tienes ${NOT_SIN_PUBLICAR} noticias sin publicar. Borra las que ya no sirvan para escribir otra.`, estado: 400 };
    const antes = n ? (await fotosDeNoticias(db, [n.id])).get(n.id) : [], quedan = [], nuevas = [];
    for (const [orden, f] of (Array.isArray(d.fotos) ? d.fotos : []).slice(0, x.fotos).entries()) {
      const ya = f && f.id ? antes.find((y) => y.id === f.id && y.uso === "foto" && y.drive) : null;
      if (ya) { quedan.push({ ...ya, orden }); continue; }
      const a = limpiarFoto(f);
      if (a.error) return a;
      nuevas.push({ ...a, orden, id: nuevoIdMat() });
    }
    if (nuevas.length && !(await confDrive(db, env))) return SIN_DRIVE_FOTO;
    // Quién aparece. Un profesor marca a los de sus cursos; a los de otros los marca la dirección, y lo que marcó se conserva mientras siga alguna de esas fotos
    const conFoto = quedan.length + nuevas.length > 0, sinEst = conFoto && !!d.sinEst; let personas = [];
    if (conFoto && !sinEst) {
      const gente = quedan.length ? await gentesDeNoticias(db, [n]) : new Map();
      personas = [...new Set([...(await rutsMarcados(db, d.personas, mios)), ...[...gente].filter(([, g]) => !mios.includes(g.curso)).map(([r]) => r)])];
    }
    const id = n ? n.id : nuevoIdMat(), ops = [], autor = p.nombre || yo;
    // Lo que corrige la dirección queda por publicar (también lo ya publicado: deja de verse mientras se corrige); una noticia retirada que retoma su autor vuelve a ser borrador
    const estado = !n || n.estado === "borrador" ? "borrador" : directiva ? "propuesta" : n.estado === "retirada" ? "borrador" : n.estado;
    const v = [x.diseno, x.titulo, JSON.stringify(x.datos), x.texto, JSON.stringify(x.cursos), JSON.stringify(personas), sinEst ? 1 : 0, conFoto && !sinEst && d.otros ? 1 : 0, estado];
    if (n) {
      await guardarAntes(db, "noticias", id, de, "cambiar", n, yo);
      ops.push(db.prepare(`UPDATE noticias SET diseno = ?, titulo = ?, datos = ?, texto = ?, cursos = ?, personas = ?, sin_est = ?, otros = ?, estado = ?, t = ?${mia ? ", autor_nombre = ?" : ""} WHERE id = ?`).bind(...v, t, ...(mia ? [autor] : []), id));
      // Se van las fotos que ya no usa y las imágenes armadas (se arman otra vez al publicar)
      ops.push(...quitarFotos(db, antes.filter((f) => !quedan.some((y) => y.id === f.id))), ...quedan.map((f) => db.prepare("UPDATE noticias_fotos SET orden = ? WHERE id = ?").bind(f.orden, f.id)));
    } else ops.push(db.prepare("INSERT INTO noticias (diseno, titulo, datos, texto, cursos, personas, sin_est, otros, estado, id, autor, autor_nombre, creado, t) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(...v, id, yo, autor, t, t));
    nuevas.forEach((f) => ops.push(db.prepare("INSERT INTO noticias_fotos (id, noticia, uso, orden, bytes, ancho, alto, t) VALUES (?, ?, 'foto', ?, ?, ?, ?, ?)").bind(f.id, id, f.orden, f.bytes, f.ancho, f.alto, t)));
    await db.batch(ops);
    return { ok: true, id, t, boletos: await Promise.all(nuevas.map(async (f) => ({ orden: f.orden, boleto: await firmarDatos(db, "subir-foto", { u: yo, f: f.id, bytes: f.bytes }, DURACION_BOLETO) }))) };
  }
  const fotos = (await fotosDeNoticias(db, [n.id])).get(n.id), faltas = () => gentesDeNoticias(db, [n]).then((g) => faltasNoticia(n, fotos, g)), frena = (l) => (l.length ? { error: l.map((f) => f.t).join(" "), faltas: l, estado: 400 } : null);
  if (ruta === "/curso/noticias/enviar") {
    if (!mia || !["borrador", "devuelta", "retirada"].includes(n.estado)) return { error: "Esta noticia ya se envió.", estado: 400 };
    const mal = frena((await faltas()).filter((f) => f.k !== "otros"));
    if (mal) return mal;
    if (!(await pasar("enviar", "estado = 'propuesta', comentario = '', aprobo = '', aprobo_nombre = ''"))) return NOT_CAMBIO;
    return { ok: true, id: n.id, t };
  }
  if (ruta === "/curso/noticias/borrar") {
    await guardarAntes(db, "noticias", n.id, de, "borrar", n, yo);
    await db.batch([db.prepare("DELETE FROM noticias WHERE id = ?").bind(n.id), ...quitarFotos(db, fotos)]);
    if (directiva) await registrar(db, yo, "noticia borrada", cual);
    return { ok: true };
  }
  if (!directiva) return { error: "Las noticias las publica la dirección.", estado: 403 };
  if (ruta === "/curso/noticias/devolver") {
    const comentario = variasLineas(d.comentario, 400);
    if (n.estado !== "propuesta") return { error: "Esta noticia no está por revisar.", estado: 400 };
    if (comentario.length < 3) return { error: "Escribe qué hay que cambiar.", estado: 400 };
    if (!(await pasar("devolver", "estado = 'devuelta', comentario = ?, aprobo = ?, aprobo_nombre = ?", comentario, yo, p.nombre || yo))) return NOT_CAMBIO;
    await registrar(db, yo, "noticia devuelta", cual);
    return { ok: true };
  }
  // Las imágenes ya armadas: las dibuja el navegador de quien publica y quedan en Drive
  if (ruta === "/curso/noticias/imagenes") {
    if (!(await confDrive(db, env))) return SIN_DRIVE_FOTO;
    const l = [];
    for (const uso of ["web", "post"]) {
      const f = limpiarFoto((d.imagenes || {})[uso]);
      if (f.error) return f;
      l.push({ ...f, uso, id: nuevoIdMat() });
    }
    await db.batch(l.map((f) => db.prepare("INSERT INTO noticias_fotos (id, noticia, uso, bytes, ancho, alto, t) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(f.id, n.id, f.uso, f.bytes, f.ancho, f.alto, t)));
    return { ok: true, boletos: await Promise.all(l.map(async (f) => ({ uso: f.uso, boleto: await firmarDatos(db, "subir-foto", { u: yo, f: f.id, bytes: f.bytes }, DURACION_BOLETO) }))) };
  }
  if (ruta === "/curso/noticias/publicar") {
    const mal = frena(await faltas()), app = !!d.app && noticiasEnApp(mo), web = !!d.web && noticiasEnWeb(mo);
    if (mal) return mal;
    if (NOT_DISENOS[n.diseno].fotos && !["web", "post"].every((uso) => fotos.some((f) => f.uso === uso && f.drive))) return { error: "Falta guardar la imagen de la noticia. Toca «Publicar» otra vez.", estado: 400 };
    const publicada = n.publicada || t;
    if (!(await pasar("publicar", "estado = 'publicada', comentario = '', aprobo = ?, aprobo_nombre = ?, en_app = ?, en_web = ?, publicada = ?", yo, p.nombre || yo, app ? 1 : 0, web ? 1 : 0, publicada))) return NOT_CAMBIO;
    await registrar(db, yo, "noticia publicada", `${cual}${app || web ? ` (${listaY([...(app ? ["app"] : []), ...(web ? ["página pública"] : [])])})` : ""}`);
    let celulares = 0;
    if (app && d.avisar) {
      const eps = await endpointsDeCursos(db, listaDe(n.cursos)), cuerpo = lineasNoticia(n.diseno, leerDatos(n.datos)).join(" · ") || n.texto || "Mírala en la app.";
      await encolarMensajes(db, eps.map((ep) => [ep, n.titulo.slice(0, 120), cuerpo.replace(/\s+/g, " ").slice(0, 200)]), "/app/#noticias");
      celulares = eps.length;
      await db.prepare("UPDATE noticias SET celulares = ? WHERE id = ?").bind(celulares, n.id).run();
    }
    return { ok: true, app, web, celulares };
  }
  if (ruta === "/curso/noticias/retirar") {
    if (n.estado !== "publicada") return { error: "Esta noticia no está publicada.", estado: 400 };
    if (!(await pasar("retirar", "estado = 'retirada', comentario = ''"))) return NOT_CAMBIO;
    await registrar(db, yo, "noticia retirada", cual);
    return { ok: true };
  }
  return { error: "No encontrado", estado: 404 };
}
// Una foto (o la imagen armada) llega sola en el cuerpo, ya achicada por el navegador
async function subirFoto(db, env, req) {
  const s = await abrirSubida(db, req, "noticias", "subir-foto");
  if (s.error) return s;
  const { q, b } = s, yo = q.profe.correo, f = await db.prepare("SELECT f.*, n.titulo, n.autor, n.autor_nombre FROM noticias_fotos f JOIN noticias n ON n.id = f.noticia WHERE f.id = ?").bind(b.f).first();
  if (!f || (f.autor !== yo && !esDirectiva(q.profe))) return { error: "Esa noticia ya no está.", estado: 404 };
  const listo = async () => ({ ok: true, foto: { id: f.id, orden: f.orden, url: await enlaceFoto(db, null, f, { r: "x" }), ancho: f.ancho, alto: f.alto } });
  if (f.drive) return listo(); // la misma subida, repetida: ya estaba
  const c = await confDrive(db, env), k = `not|${yo}|${hoyChile()}`;
  if (!c) return SIN_DRIVE_FOTO;
  if (!(await tomarCupo(db, k, NOT_SUBIDAS))) return { error: "Hoy ya subiste muchas fotos. Mañana puedes seguir.", estado: 429 };
  let drive = "", guardada = false;
  try {
    const lector = req.body.getReader(), inicio = await primerosBytes(lector, Math.min(1024, b.bytes)), mal = !esDeVerdad("jpg", inicio) ? "Ese archivo no es una foto JPG, o está dañado. Elige otra."
      // La intranet las guarda limpias; una foto directa del celular puede traer el lugar donde se tomó
      : String.fromCharCode(...inicio.slice(0, 1024)).includes("Exif\0") ? "Esa foto trae datos del celular (por ejemplo, el lugar). Elígela desde la intranet, que los saca sola." : "";
    if (mal) { await lector.cancel().catch(() => null); return { error: mal, estado: 400 }; }
    lector.releaseLock();
    drive = await subirADrive(db, c, { titulo: (f.titulo || "Noticia") + (f.uso === "foto" ? ` (foto ${f.orden + 1})` : f.uso === "web" ? " (imagen web)" : " (imagen)"), autor_nombre: f.autor_nombre || "", asignatura: "Noticias", ext: "jpg" }, b.bytes, inicio, req.body);
    guardada = !!(await db.prepare("UPDATE noticias_fotos SET drive = ? WHERE id = ? AND drive = ''").bind(drive, f.id).run()).meta.changes;
    if (!guardada) return { error: "Esa noticia ya no está.", estado: 404 };
    // La imagen armada reemplaza a la anterior
    if (f.uso !== "foto") {
      const fuera = quitarFotos(db, (await db.prepare("SELECT id, drive FROM noticias_fotos WHERE noticia = ? AND uso = ? AND id <> ?").bind(f.noticia, f.uso, f.id).all()).results);
      if (fuera.length) await db.batch(fuera); // D1 no acepta un lote vacío
    }
    return await listo();
  } catch (e) { return await falloDrive(db, e); }
  finally { if (!guardada) { await devolverCupo(db, k); if (drive) await pendienteDrive(db, drive, "borrar").run().catch(() => null); } }
}

/* ---------- Mostrar una foto ---------- */
// Una copia queda en la memoria de Cloudflare más cercana (si la hay): no se le pide a Google cada vez. Antes de usarla siempre se revisa el permiso
async function responderFoto(db, env, req, ctx, f, guardar) {
  const h = { ...CABECERAS, "Content-Type": "image/jpeg", "Cache-Control": guardar, "Content-Disposition": "inline", "Content-Security-Policy": "default-src 'none'; sandbox" };
  if (req.method === "HEAD") return new Response(null, { headers: { ...h, "Content-Length": String(f.bytes) } });
  const memoria = typeof caches === "object" && caches && caches.default ? caches.default : null, llave = `https://fotos.intranet.invalid/${f.id}`;
  try {
    const copia = memoria ? await memoria.match(llave).catch(() => null) : null;
    let b = copia ? await copia.arrayBuffer() : null;
    if (!b) {
      const c = await confDrive(db, env);
      if (!c) return new Response("No disponible", { status: 503, headers: CABECERAS });
      b = await (await driveApi(db, c, `/files/${encodeURIComponent(f.drive)}?alt=media`)).arrayBuffer();
      if (memoria) { const g = memoria.put(llave, new Response(b.slice(0), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400" } })).catch(() => null); if (ctx && ctx.waitUntil) ctx.waitUntil(g); else await g; }
    }
    return new Response(b, { headers: h });
  } catch (e) { const x = await falloDrive(db, e); return new Response("No disponible", { status: x.estado, headers: CABECERAS }); }
}
const SIN_FOTO = () => new Response("No disponible", { status: 404, headers: { ...CABECERAS, "Cache-Control": "no-store" } });
async function abrirFoto(db, env, req, url, ctx) {
  const t = env.SUSPENDIDO === "1" ? null : await leerFirmados(db, "foto", url.pathname.split("/")[2]);
  if (!t || !["GET", "HEAD"].includes(req.method)) return SIN_FOTO();
  const f = await db.prepare("SELECT f.*, n.estado, n.en_app, n.cursos FROM noticias_fotos f JOIN noticias n ON n.id = f.noticia WHERE f.id = ? AND f.drive <> ''").bind(String(t.f)).first(), mo = (await cargarColegio(db, env)).modulos;
  const puede = !!f && (t.r === "x" ? mo.noticias : f.estado === "publicada" && f.uso !== "foto" && (t.r === "p" ? mo.noticias : t.r === "f" && noticiasEnApp(mo) && !!f.en_app && (!listaDe(f.cursos).length || listaDe(f.cursos).includes(t.c))));
  return puede ? responderFoto(db, env, req, ctx, f, f.uso === "foto" ? "private, max-age=3600" : "private, max-age=21600") : SIN_FOTO();
}

/* ---------- Familias ---------- */
const DEL_CURSO = "(n.cursos = '[]' OR EXISTS (SELECT 1 FROM json_each(n.cursos) WHERE value = ?1))";
async function noticiasFamilia(db, curso) {
  const filas = (await db.prepare(`SELECT n.* FROM noticias n WHERE n.estado = 'publicada' AND n.en_app = 1 AND n.publicada > ?2 AND ${DEL_CURSO} ORDER BY n.publicada DESC LIMIT ?3`).bind(curso, Date.now() - 365 * 864e5, NOT_EN_APP).all()).results;
  const fotos = await fotosDeNoticias(db, filas.map((n) => n.id)), llave = await llaveCurso(db, "foto");
  return Promise.all(filas.map(async (n) => {
    const f = fotos.get(n.id).find((x) => x.uso === "post" && x.drive), datos = leerDatos(n.datos);
    return { id: n.id, titulo: n.titulo, lineas: lineasNoticia(n.diseno, datos), texto: n.texto, t: n.publicada, ...(f ? { imagen: await enlaceFoto(db, llave, f, { r: "f", c: curso }) } : { diseno: n.diseno, datos }) };
  }));
}
// La app avisa, una vez, cuáles se vieron en un celular
async function vistasNoticias(db, curso, d) {
  const ids = (Array.isArray(d.ids) ? d.ids : []).map(String).slice(0, NOT_EN_APP);
  if (ids.length) await db.prepare(`UPDATE noticias AS n SET vistas = vistas + 1 WHERE n.estado = 'publicada' AND n.en_app = 1 AND ${DEL_CURSO} AND n.id IN (SELECT value FROM json_each(?2))`).bind(curso, JSON.stringify(ids)).run();
  return { ok: true };
}

/* ---------- Página pública (/noticias/) ---------- */
const escHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
async function paginaNoticias(db, env, req, url, ctx) {
  const col = await cargarColegio(db, env), p = url.pathname, abierta = noticiasEnWeb(col.modulos) && env.SUSPENDIDO !== "1", imagen = /^\/noticias\/imagen\/([A-Za-z0-9_-]{8,40})\.jpg$/.exec(p), una = /^\/noticias\/([A-Za-z0-9_-]{8,40})\/?$/.exec(p);
  const A_LA_VISTA = "n.estado = 'publicada' AND n.en_web = 1 AND n.publicada > ?1", desde = Date.now() - NOT_EN_WEB;
  if (!["GET", "HEAD"].includes(req.method)) return new Response("Usa GET.", { status: 405, headers: CABECERAS });
  if (p === "/noticias") return new Response(null, { status: 301, headers: { ...CABECERAS, Location: "/noticias/" } });
  if (imagen) {
    const f = abierta ? await db.prepare(`SELECT f.* FROM noticias_fotos f JOIN noticias n ON n.id = f.noticia WHERE f.id = ?2 AND f.uso <> 'foto' AND f.drive <> '' AND ${A_LA_VISTA}`).bind(desde, imagen[1]).first() : null;
    return f ? responderFoto(db, env, req, ctx, f, "public, max-age=600") : SIN_FOTO();
  }
  const logo = col.logo ? "/logo?v=" + (await huellaCorta(col.logo)) : "";
  const hoja = ({ titulo, cuerpo, descripcion = `Lo que pasa en ${col.nombre}.`, foto = null, estado = 200 }) => new Response(req.method === "HEAD" ? null : `<!doctype html>
<html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(titulo)}</title><meta name="description" content="${escHtml(descripcion)}"><meta name="theme-color" content="${col.color}">
<meta property="og:type" content="${una ? "article" : "website"}"><meta property="og:site_name" content="${escHtml(col.nombre)}"><meta property="og:title" content="${escHtml(titulo)}"><meta property="og:description" content="${escHtml(descripcion)}">${estado === 200 ? `<meta property="og:url" content="${escHtml(url.origin + p)}">` : ""}${foto ? `
<meta property="og:image" content="${url.origin}/noticias/imagen/${foto.id}.jpg"><meta property="og:image:width" content="${foto.ancho}"><meta property="og:image:height" content="${foto.alto}"><meta name="twitter:card" content="summary_large_image">` : ""}
<link rel="icon" href="/icono/192.png"><link rel="stylesheet" href="/base/pagina-noticias.css?v=1"><style>:root{--color:${col.color}}</style></head>
<body data-colegio="${escHtml(JSON.stringify({ nombre: col.nombre, color: col.color, logo }))}"><a class="pn-saltar" href="#noticias">Ir al contenido</a><header class="pn-cab"><a href="/noticias/">${logo ? `<img src="${logo}" alt="" width="56" height="56">` : ""}<span>${escHtml(col.nombre)}</span></a></header>
<main id="noticias">${cuerpo}</main><footer class="pn-pie">${escHtml(col.nombre)}</footer>${/<canvas/.test(cuerpo) ? '<script src="/base/noticias.js?v=2"></script><script src="/base/pagina-noticias.js?v=1"></script>' : ""}</body></html>`,
    { status: estado, headers: { ...CABECERAS, "Content-Type": "text/html; charset=utf-8", "Cache-Control": estado === 200 ? "public, max-age=60" : "no-store", "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
  const nada = (t, x) => hoja({ titulo: t, estado: 404, cuerpo: `<div class="pn-nada"><h1>${t}</h1><p>${x}</p></div>` });
  if (!abierta) return nada("Esta página no está disponible", "El colegio todavía no publica noticias aquí.");
  // La imagen ya armada; si la noticia no la tiene (es sin foto y no hay Drive), la dibuja el navegador
  const dibujo = (n, l, grande) => {
    const de = (uso) => l.find((f) => f.uso === uso && f.drive), w = de("web"), s = de("post"), alt = escHtml([n.titulo, ...lineasNoticia(n.diseno, leerDatos(n.datos))].join(". ").slice(0, 400));
    if (!w) return `<canvas width="1200" height="630" role="img" aria-label="${alt}" data-n="${escHtml(JSON.stringify({ diseno: n.diseno, datos: leerDatos(n.datos) }))}"></canvas>`;
    const img = `<img src="/noticias/imagen/${w.id}.jpg" width="${w.ancho}" height="${w.alto}" alt="${grande ? alt : ""}"${grande ? "" : ' loading="lazy"'}>`;
    return grande && s ? `<picture><source media="(max-width: 640px)" srcset="/noticias/imagen/${s.id}.jpg" width="${s.ancho}" height="${s.alto}">${img}</picture>` : img;
  };
  if (una) {
    const n = await db.prepare(`SELECT n.* FROM noticias n WHERE n.id = ?2 AND ${A_LA_VISTA}`).bind(desde, una[1]).first();
    if (!n) return nada("Esta noticia ya no está", '<a href="/noticias/">Ver todas las noticias</a>');
    const l = (await fotosDeNoticias(db, [n.id])).get(n.id), lineas = lineasNoticia(n.diseno, leerDatos(n.datos)), parrafos = n.texto ? n.texto.split(/\n{2,}/) : [];
    return hoja({ titulo: n.titulo, descripcion: (lineas.join(" ") || n.texto || col.nombre).replace(/\s+/g, " ").slice(0, 200), foto: l.find((f) => f.uso === "web" && f.drive) || null,
      cuerpo: `<article class="pn-una"><p class="pn-volver"><a href="/noticias/">Todas las noticias</a></p>${dibujo(n, l, true)}<h1>${escHtml(n.titulo)}</h1><p class="pn-fecha"><time datetime="${diaChile(n.publicada)}">${fechaNoticia(n.publicada)}</time></p>${lineas.map((x) => `<p class="pn-dato">${escHtml(x)}</p>`).join("")}${parrafos.map((x) => `<p>${escHtml(x).replace(/\n/g, "<br>")}</p>`).join("")}</article>` });
  }
  if (p !== "/noticias/") return nada("No encontramos esa página", '<a href="/noticias/">Ver todas las noticias</a>');
  const pag = Math.max(1, Math.min(500, Math.floor(+url.searchParams.get("p")) || 1)), filas = (await db.prepare(`SELECT n.* FROM noticias n WHERE ${A_LA_VISTA} ORDER BY n.publicada DESC, n.id LIMIT ?2 OFFSET ?3`).bind(desde, NOT_POR_HOJA + 1, (pag - 1) * NOT_POR_HOJA).all()).results;
  const fotos = await fotosDeNoticias(db, filas.map((n) => n.id));
  return hoja({ titulo: `Noticias de ${col.nombre}`, cuerpo: `<h1>Noticias</h1>${filas.length ? `<ul class="pn-lista${pag === 1 ? " pn-lista--primera" : ""}">${filas.slice(0, NOT_POR_HOJA).map((n) => `<li><a href="/noticias/${n.id}">${dibujo(n, fotos.get(n.id))}<h2>${escHtml(n.titulo)}</h2><p class="pn-fecha"><time datetime="${diaChile(n.publicada)}">${fechaNoticia(n.publicada)}</time></p></a></li>`).join("")}</ul>` : '<p class="pn-vacio">Todavía no hay noticias publicadas.</p>'}${pag > 1 || filas.length > NOT_POR_HOJA
    ? `<nav class="pn-paginas" aria-label="Más noticias">${pag > 1 ? `<a href="/noticias/${pag > 2 ? `?p=${pag - 1}` : ""}">Más nuevas</a>` : ""}${filas.length > NOT_POR_HOJA ? `<a href="/noticias/?p=${pag + 1}">Más antiguas</a>` : ""}</nav>` : ""}` });
}

/* ---------- Autorizaciones de imagen (solo «Administración», en /admin/ › «Noticias») ---------- */
// Cambia la autorización de unos estudiantes: { RUT: true, false o null (sin registro) }. Si alguien deja de tenerla, lo publicado con su foto se quita
async function guardarImagen(db, lista, yo) {
  const t = Date.now(), l = [...lista], nada = l.filter(([, si]) => si == null).map(([rut]) => rut);
  if (nada.length) await db.prepare(`DELETE FROM autorizacion_imagen WHERE rut IN ${EN_LISTA}`).bind(JSON.stringify(nada)).run();
  await porLotes(db, l.filter(([, si]) => si != null).map(([rut, si]) => [rut, si ? 1 : 0]), [["INSERT INTO autorizacion_imagen (rut, si, por, t) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), ?2, ?3 FROM json_each(?1) WHERE true ON CONFLICT(rut) DO UPDATE SET si = excluded.si, por = ?2, t = ?3 WHERE si <> excluded.si", yo, t]]);
  const sin = l.filter(([, si]) => !si).map(([r]) => r), fuera = !sin.length ? [] : (await db.prepare("SELECT n.* FROM noticias n WHERE n.estado = 'publicada' AND EXISTS (SELECT 1 FROM json_each(n.personas) p WHERE p.value IN (SELECT value FROM json_each(?)))").bind(JSON.stringify(sin)).all()).results;
  for (const n of fuera) {
    await guardarAntes(db, "noticias", n.id, listaDe(n.cursos)[0], "retirar", n, yo);
    await db.prepare("UPDATE noticias SET estado = 'retirada', comentario = ?, aprobo = ?, aprobo_nombre = 'La intranet', t = ? WHERE id = ?").bind("Se quitó sola: alguien que aparece en la foto ya no tiene autorización de imagen.", yo, Math.max(t, n.t + 1), n.id).run();
    await registrar(db, yo, "noticia retirada", `«${n.titulo}»: sin autorización de imagen`);
  }
  return fuera.map((n) => n.titulo || "Sin título");
}
async function imagenColegio(db, ruta, d, yo) {
  if (ruta === "/colegio/imagen/guardar") {
    const hay = new Set((await db.prepare("SELECT rut FROM estudiantes").all()).results.map((x) => x.rut)), lista = Object.entries(d.lista && typeof d.lista === "object" ? d.lista : {}).filter(([r]) => hay.has(r));
    if (!lista.length) return { error: "No hay cambios para guardar.", estado: 400 };
    const retiradas = await guardarImagen(db, lista, yo);
    await registrar(db, yo, "autorización de imagen", `${limpiarCurso(d.curso)}: ${lista.length} ${lista.length === 1 ? "estudiante" : "estudiantes"}`);
    return { ok: true, retiradas, ...(await imagenColegio(db, "/colegio/imagen", d, yo)) };
  }
  if (ruta !== "/colegio/imagen") return { error: "No encontrado", estado: 404 };
  const de = new Map((await db.prepare("SELECT e.curso, COUNT(*) AS n, SUM(CASE WHEN a.si = 1 THEN 1 ELSE 0 END) AS si, SUM(CASE WHEN a.si = 0 THEN 1 ELSE 0 END) AS no FROM estudiantes e LEFT JOIN autorizacion_imagen a ON a.rut = e.rut GROUP BY e.curso").all()).results.map((x) => [x.curso, x]));
  const curso = limpiarCurso(d.curso), out = { cursos: (await cursosIntranet(db)).filter((c) => de.has(c)).map((c) => ({ curso: c, n: de.get(c).n, si: de.get(c).si || 0, no: de.get(c).no || 0 })), noticias: await cuentaNoticias(db, yo) };
  if (!de.has(curso)) return out;
  const { est } = await estudiantesEnOrden(db, await anioLista(db), curso), a = new Map((await db.prepare("SELECT a.rut, a.si, a.t FROM autorizacion_imagen a JOIN estudiantes e ON e.rut = a.rut WHERE e.curso = ?").bind(curso).all()).results.map((x) => [x.rut, x]));
  return { ...out, curso, estudiantes: est.map((e) => ({ rut: e.rut, nombre: e.nombre, si: a.has(e.rut) ? !!a.get(e.rut).si : null, t: a.has(e.rut) ? a.get(e.rut).t : 0 })) };
}

/* ---------- Administración del colegio (/admin/) ----------
   La usan las cuentas de profesores con «Administración» (la primera se crea sola al instalar). Cada cambio queda en
   registro_admin. Los estudiantes se cargan con su RUT, que nunca vuelve al navegador de los profesores. */
const MAX_IMPORTAR = 3000;
const registrar = (db, correo, accion, detalle) => db.prepare("INSERT INTO registro_admin (correo, accion, detalle, t) VALUES (?, ?, ?, ?)").bind(correo, accion, String(detalle || "").slice(0, 300), Date.now()).run().catch(() => null);
// (ningún nombre parte con = + - @: en las listas que se abren con Excel sería una fórmula)
const limpiarNombre = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").replace(/^[=+\-@\s]+/, "").trim().slice(0, 120);
const limpiarCurso = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 60);
const cursosLimpios = (v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(/[;,\n]+/)).map(limpiarCurso).filter(Boolean))].slice(0, 200);
// «7º básico A», «7° Básico  A» o «Matematica»: el mismo curso o asignatura escrito de otra forma. Se usa el nombre que ya tiene
// el colegio (o el primero que viene en el archivo): si no, quedarían dos cursos, cada uno con la mitad de la lista
const limpiarAsignatura = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 80);
const claveNombre = (v) => String(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s*[º°ª]\s*/g, "° ").replace(/\s+/g, " ").trim();
function mismoNombre(lista, masNombres = []) {
  const hay = new Set(lista), de = new Map(), otros = new Map();
  for (const x of [...lista, ...masNombres]) if (!de.has(claveNombre(x))) de.set(claveNombre(x), x);
  const f = (v) => {
    const k = claveNombre(v);
    if (!de.has(k)) de.set(k, v);
    if (hay.has(v) || de.get(k) === v) return v;
    otros.set(v, de.get(k));
    return de.get(k);
  };
  f.otros = () => [...otros]; // [[como venía, como quedó]]
  return f;
}
// Con los cursos del colegio (los de su lista y los de los estudiantes) y, si no están ahí, los que ya tienen los profesores
const mismoCurso = async (db) => mismoNombre(await cursosIntranet(db), (await db.prepare("SELECT cursos FROM profesores").all()).results.flatMap((p) => JSON.parse(p.cursos || "[]")));
async function adminColegio(db, env, req, url, d) {
  const q = await quienCurso(db, d.sesion);
  if (!q) return { error: "La sesión venció. Vuelve a entrar.", estado: 401, salir: true };
  if (!q.profe.admin) return { error: "Tu cuenta no tiene permiso de administración del colegio.", estado: 403 };
  const yo = q.profe.correo, ruta = url.pathname, anio = await anioLista(db);
  /* Aquí se ven los RUT y se descarga todo: además de la sesión, la contraseña (o un código del correo) en las últimas 12 horas. Un
     computador que quedó abierto, o el PIN de 4 números, no bastan. */
  if (ruta === "/colegio/confirmar") {
    const r = await revisarClave(db, conexionDe(req), yo, String(d.clave || "").slice(0, 100)), s = q.sesionDatos;
    return r.p ? { ok: true, sesion: await sesionProfe(db, yo, r.p.version, { k: Date.now(), ...(s.corta ? { corta: 1 } : {}) }) } : { error: r.estado === 401 && !/crea|espera/.test(r.error) ? "Esa no es tu contraseña." : r.error, estado: r.estado };
  }
  if (faltaConfirmar(q)) return PIDE_CLAVE;
  if (ruta === "/colegio/datos") {
    const col = await cargarColegio(db, env, true), aj = await cargarAjustes(db, true);
    const est = (await db.prepare("SELECT curso, COUNT(*) AS n FROM estudiantes GROUP BY curso").all()).results;
    const profes = (await db.prepare("SELECT correo, nombre, cursos, asignaturas, admin, directivo, hash IS NOT NULL AS activo, invitado FROM profesores ORDER BY nombre").all()).results
      .map((x) => ({ correo: x.correo, nombre: x.nombre || "", cursos: JSON.parse(x.cursos || "[]"), asignaturas: asignaturasDe(x.asignaturas), admin: !!x.admin, directivo: !!x.directivo, activo: !!x.activo, invitado: x.invitado || 0 }));
    const jefes = await jefesDe(db, anio);
    const cat = await catalogoPruebas(db);
    return { anio, yo, version: VERSION, colegio: col, ajustes: { pesoProceso: aj.pesoProceso, segundoSemestre: aj.segundoSemestre }, faltas: await leerFaltas(db), faltasPropias: Array.isArray(await leerEstado(db, "faltas")),
      modulos: MODULOS, modulosApp: MODULOS_APP, planApp: conApp(env), asignaturasBase: ASIGNATURAS_BASE, correoListo: !!(env.CORREO_URL && env.CORREO_CLAVE),
      iconos: !!(await leerEstado(db, "iconos")), driveListo: !!(await confDrive(db, env)), driveError: !!(await leerEstado(db, "drive_error")), ...(col.modulos.noticias ? { conImagen: (await db.prepare("SELECT COUNT(*) AS n FROM autorizacion_imagen a JOIN estudiantes e ON e.rut = a.rut").first()).n } : {}),
      cursos: cat.map((c) => ({ curso: c.curso, estudiantes: (est.find((e) => e.curso === c.curso) || {}).n || 0, asignaturas: c.asignaturas.map((a) => a.nombre), jefe: jefes.has(c.curso) ? jefes.get(c.curso).correo : "", ...(jefes.has(c.curso) && jefes.get(c.curso).solo && jefes.get(c.curso).correo !== yo ? { jefeSolo: true } : {}) })),
      profesores: profes,
      respaldo: await estadoCopias(db) };
  }
  if (ruta === "/colegio/guardar") {
    const actual = await cargarColegio(db, env, true);
    const nuevo = limpiarColegio({ ...actual, ...(d.colegio && typeof d.colegio === "object" ? d.colegio : {}) }, env);
    if (d.colegio && d.colegio.logo === "") nuevo.logo = "";
    await guardarEstado(db, "colegio", nuevo);
    // Íconos de la app (los hace el navegador con el logo): se borran si se quita el logo
    if (!nuevo.logo) await db.prepare("DELETE FROM estado WHERE k = 'iconos'").run();
    else if (d.iconos && typeof d.iconos === "object") {
      const ic = {}, png = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
      for (const k of ["i180", "i192", "i512"]) if (png.test(String(d.iconos[k] || "")) && String(d.iconos[k]).length <= 600e3) ic[k] = String(d.iconos[k]);
      if (Object.keys(ic).length === 3) await guardarEstado(db, "iconos", { ...ic, v: await huellaCorta(ic.i512) });
    }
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
  // Cargar estudiantes (Excel o CSV ya leído en el navegador): { filas: [{ rut, nombre, curso, correo, imagen }], reemplazar }.
  // imagen (opcional): true o false, si la familia autorizó usar su imagen. Sin nada, se deja como estaba.
  // «reemplazar»: en los cursos que vienen, sale de la lista quien no viene (sus notas y anotaciones se conservan).
  if (ruta === "/colegio/estudiantes/importar") {
    const filas = Array.isArray(d.filas) ? d.filas.slice(0, MAX_IMPORTAR + 1).map((x) => x || {}) : [];
    if (!filas.length) return { error: "El archivo no trae estudiantes.", estado: 400 };
    if (filas.length > MAX_IMPORTAR) return { error: `Son más de ${MAX_IMPORTAR} filas: súbelas por partes.`, estado: 400 };
    const malas = [], buenas = new Map(), mismo = await mismoCurso(db);
    filas.forEach((x, i) => {
      const fila = +x.fila || i + 2, rut = normalizarRut(x.rut), nombre = limpiarNombre(x.nombre), curso = mismo(limpiarCurso(x.curso));
      const correo = x.correo ? normalizarCorreo(x.correo) : null;
      if (!rut) return malas.push({ fila, motivo: `RUT no válido (${String(x.rut || "vacío").slice(0, 20)})` });
      if (!nombre) return malas.push({ fila, motivo: "Falta el nombre" });
      if (!curso) return malas.push({ fila, motivo: "Falta el curso" });
      if (x.correo && !correo) return malas.push({ fila, motivo: "Correo no válido" });
      if (buenas.has(rut)) return malas.push({ fila, motivo: `RUT repetido (${rut})` });
      buenas.set(rut, { rut, nombre, curso, correo, imagen: typeof x.imagen === "boolean" ? x.imagen : null });
    });
    const imagen = [...buenas.values()].filter((e) => e.imagen !== null).map((e) => [e.rut, e.imagen]);
    const cursos = [...new Set([...buenas.values()].map((e) => e.curso))];
    if (!d.guardar) return { revisar: true, buenas: buenas.size, malas, cursos, iguales: mismo.otros(), imagen: imagen.length };
    await porLotes(db, [...buenas.values()].map((e) => [e.rut, e.nombre, e.curso, e.correo]), [["INSERT INTO estudiantes (rut, nombre, curso, correo) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]') FROM json_each(?1) WHERE true ON CONFLICT(rut) DO UPDATE SET nombre = excluded.nombre, curso = excluded.curso, correo = COALESCE(excluded.correo, correo)"]]);
    const salen = !d.reemplazar || !cursos.length ? 0 : (await db.prepare(`DELETE FROM estudiantes WHERE curso IN ${EN_LISTA} AND rut NOT IN ${EN_LISTA}`).bind(JSON.stringify(cursos), JSON.stringify([...buenas.keys()])).run()).meta.changes;
    await registrar(db, yo, "estudiantes", `${buenas.size} cargados, ${salen} salen${imagen.length ? `, ${imagen.length} con autorización de imagen anotada` : ""}`);
    return { ok: true, guardados: buenas.size, salen, malas, retiradas: imagen.length ? await guardarImagen(db, imagen, yo) : [] };
  }
  if (ruta === "/colegio/estudiantes/guardar") {
    const rut = normalizarRut(d.rut), nombre = limpiarNombre(d.nombre), curso = (await mismoCurso(db))(limpiarCurso(d.curso)), correo = d.correo ? normalizarCorreo(d.correo) : null;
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
    const lista = ruta.endsWith("/guardar") ? [d.profesor || {}] : (Array.isArray(d.profesores) ? d.profesores.map((x) => x || {}) : []);
    if (!lista.length) return { error: "No vienen profesores.", estado: 400 };
    if (lista.length > 600) return { error: "Son más de 600 profesores: súbelos por partes.", estado: 400 };
    const malas = [], buenas = [], mismo = await mismoCurso(db), misma = mismoNombre([...new Set((await catalogoPruebas(db)).flatMap((c) => c.asignaturas.map((a) => a.nombre)))]);
    lista.forEach((x, i) => {
      const correo = normalizarCorreo(x.correo), nombre = limpiarNombre(x.nombre), cursos = [...new Set(cursosLimpios(x.cursos).map(mismo))], hace = {};
      for (const [c, l] of Object.entries(x.asignaturas && typeof x.asignaturas === "object" ? x.asignaturas : {})) if (Array.isArray(l)) (hace[mismo(limpiarCurso(c))] ||= []).push(...l.map((a) => misma(limpiarAsignatura(a))));
      if (!correo) return malas.push({ fila: +x.fila || i + 2, motivo: `Correo no válido (${String(x.correo || "vacío").slice(0, 40)})` });
      buenas.push({ correo, nombre, cursos, asignaturas: limpiarAsignaturas(hace, cursos), admin: x.admin === undefined ? null : x.admin ? 1 : 0, directivo: x.directivo === undefined ? null : x.directivo ? 1 : 0 });
    });
    if (ruta.endsWith("/guardar") && malas.length) return { error: malas[0].motivo, estado: 400 };
    if (!d.guardar && ruta.endsWith("/importar")) return { revisar: true, buenas: buenas.length, malas, iguales: [...mismo.otros(), ...misma.otros()] };
    // No se puede quitar la administración a uno mismo (para no quedar sin nadie)
    const ops = buenas.map((p) => db.prepare("INSERT INTO profesores (correo, nombre, cursos, asignaturas, version, admin, directivo) VALUES (?1, ?2, ?3, ?4, ?7, COALESCE(?5, 0), COALESCE(?6, 0)) ON CONFLICT(correo) DO UPDATE SET nombre = COALESCE(NULLIF(?2, ''), nombre), cursos = ?3, asignaturas = ?4, admin = COALESCE(?5, admin), directivo = COALESCE(?6, directivo)")
      .bind(p.correo, p.nombre, JSON.stringify(p.cursos), JSON.stringify(p.asignaturas), p.correo === yo ? 1 : p.admin, p.directivo, versionNueva()));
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
    const correos = (Array.isArray(d.correos) ? d.correos : [d.correo]).map(normalizarCorreo).filter(Boolean);
    if (correos.length > 60) return { error: "Son demasiadas invitaciones juntas: envíalas de a 60.", estado: 400 };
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
    await registrar(db, yo, "respaldo", "descargado");
    const partes = copiaCompleta(db, env), enc = new TextEncoder();
    return new Response(new ReadableStream({
      async pull(c) {
        try { const x = await partes.next(); if (x.done) c.close(); else c.enqueue(enc.encode(x.value)); }
        catch (e) { console.log("copia completa", e && e.stack); c.error(e); }
      },
    }), { headers: { ...CABECERAS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (ruta === "/colegio/registro") {
    return { registro: (await db.prepare("SELECT correo, accion, detalle, t FROM registro_admin ORDER BY t DESC LIMIT 200").all()).results };
  }
  if (ruta === "/colegio/materiales/drive" || ruta.startsWith("/colegio/materiales/drive/")) return driveColegio(db, env, ruta, d, yo);
  if (ruta === "/colegio/imagen" || ruta.startsWith("/colegio/imagen/")) return imagenColegio(db, ruta, d, yo);
  // App de las familias: cuántas familias entraron y tienen notificaciones, por curso
  if (ruta === "/colegio/app") return estadoAppColegio(db);
  // Códigos de acceso de un curso: los que faltan se crean solos (para imprimir las hojas)
  if (ruta === "/colegio/app/codigos") {
    if (!(await moduloActivo(db, "app"))) return { error: "Primero enciende «App para familias» en «Colegio».", estado: 403 };
    const curso = limpiarCurso(d.curso);
    if (!(await cursosIntranet(db)).includes(curso)) return { error: "Ese curso no tiene estudiantes en la lista.", estado: 404 };
    return codigosCurso(db, curso, yo);
  }
  // Cambiar el código de un estudiante (por ejemplo, si se perdió la hoja): el anterior deja de servir
  if (ruta === "/colegio/app/codigo") {
    const rut = normalizarRut(d.rut), rol = ROLES_APP[d.rol] ? d.rol : "";
    if (!rut || !rol) return { error: "Falta el estudiante.", estado: 400 };
    if (!(await db.prepare("SELECT 1 FROM estudiantes WHERE rut = ?").bind(rut).first())) return { error: "Ese estudiante ya no está en la lista.", estado: 404 };
    const codigo = await cambiarCodigoApp(db, rut, rol);
    await registrar(db, yo, "código app cambiado", `${rut} (${ROLES_APP[rol].toLowerCase()})`);
    return { ok: true, codigo };
  }
  return { error: "No encontrado", estado: 404 };
}

/* ==========================================================
   App del colegio (/app/): familias, estudiantes y directivos
   - El apoderado (y, si el colegio quiere, el estudiante) entra con el RUT del estudiante y un código de 8 letras y
     números que imprime la administración. El código se guarda como huella (para revisarlo) y cifrado (para volver a
     imprimir la hoja); «Cambiar código» deja sin efecto el anterior y las sesiones que entraron con él.
   - Ven las notas que los profesores anotan en la intranet, la agenda del curso, los avisos del colegio y, si el
     colegio lo activa, las anotaciones. Les llegan notificaciones al celular, nunca con la nota.
   - Directivos (cuentas con «Directivo» o «Administración») ven un resumen de cada curso y publican avisos; el
     profesor o la profesora jefe publica avisos a su curso.
   ========================================================== */
const DURACION_FAMILIA = 400 * 864e5;
// Sin letras ni números que se confunden (0 y O, 1 e I)
const LETRAS_CODIGO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROLES_APP = tabla({ apo: "Apoderado/a", est: "Estudiante" });
const NIVELES_AVISO = tabla({ info: "Aviso", importante: "Importante", urgente: "Urgente" });
const nuevoCodigoApp = () => [...crypto.getRandomValues(new Uint8Array(8))].map((x) => LETRAS_CODIGO[x & 31]).join("");
const codigoBonito = (c) => (c ? c.slice(0, 4) + "-" + c.slice(4) : "");
const limpiarCodigoApp = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
const primerNombre = (n) => { const x = String(n || ""), c = x.split(","); return nombreBonito((c.length === 2 ? c[1] : x).trim().split(/\s+/)[0] || ""); };
const notasFamilia = async (db) => { const mo = (await cargarColegio(db)).modulos; return !!(mo.app && mo.appNotas && mo.notas); };
async function huellaCodigoApp(db, rut, rol, codigo, sinSecreto) {
  return hexDe(await crypto.subtle.sign("HMAC", await llaveCurso(db, "codigo-app", sinSecreto), texto(`${rut}|${rol}|${codigo}`)));
}
// (los que se crearon antes de poner el secreto siguen sirviendo)
const esCodigoApp = async (db, f, codigo) => (await mismaClave(await huellaCodigoApp(db, f.rut, f.rol, codigo), f.hash)) || (!!ENV.LLAVE_SECRETA && (await mismaClave(await huellaCodigoApp(db, f.rut, f.rol, codigo, true), f.hash)));
async function llaveCifrado(db, sinSecreto) {
  await llaveCurso(db);
  const k = await leerEstado(db, "llave_curso"), s = ENV.LLAVE_SECRETA && !sinSecreto ? `|${ENV.LLAVE_SECRETA}` : "";
  return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", texto("cifrar-codigos|" + k + s)), "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function cifrarTexto(db, s, llave) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64url(iv) + "." + b64url(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, llave || (await llaveCifrado(db)), texto(s)));
}
async function descifrarTexto(db, s, llave) {
  const [a, b] = String(s || "").split(".");
  if (!a || !b) return "";
  const con = async (k) => new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64url(a) }, k, deB64url(b)));
  try { return await con(llave || (await llaveCifrado(db))); }
  catch (e) { return ENV.LLAVE_SECRETA ? con(await llaveCifrado(db, true)).catch(() => "") : ""; }
}
// Quiénes tienen código: el apoderado siempre; el estudiante si el colegio lo permite
const rolesApp = (mo) => (mo.appEstudiantes ? ["apo", "est"] : ["apo"]);

/* ---------- Códigos de acceso (administración) ---------- */
async function accesosDe(db, ruts) {
  const filas = (await db.prepare(`SELECT rut, rol, cifrado, version, ultimo FROM accesos_app WHERE rut IN ${EN_LISTA}`).bind(JSON.stringify(ruts)).all()).results;
  return new Map(filas.map((f) => [f.rut + "|" + f.rol, f]));
}
async function codigosCurso(db, curso, yo) {
  const mo = (await cargarColegio(db)).modulos, roles = rolesApp(mo);
  const { est } = await estudiantesEnOrden(db, await anioLista(db), curso);
  const ruts = est.map((e) => e.rut), llave = await llaveCifrado(db);
  let de = await accesosDe(db, ruts);
  const ops = [], t = Date.now();
  for (const e of est) for (const rol of roles) {
    if (de.has(e.rut + "|" + rol)) continue;
    const c = nuevoCodigoApp();
    ops.push(db.prepare("INSERT OR IGNORE INTO accesos_app (rut, rol, hash, cifrado, version, creado) VALUES (?, ?, ?, ?, ?, ?)").bind(e.rut, rol, await huellaCodigoApp(db, e.rut, rol, c), await cifrarTexto(db, c, llave), versionNueva(), t));
  }
  for (let i = 0; i < ops.length; i += 90) await db.batch(ops.slice(i, i + 90));
  if (ops.length) { await registrar(db, yo, "códigos app", `${curso}: ${ops.length} nuevos`); de = await accesosDe(db, ruts); }
  const filas = [];
  for (const e of est) {
    const x = { rut: e.rut, nombre: e.nombre, corto: e.corto };
    for (const rol of roles) { const f = de.get(e.rut + "|" + rol); x[rol] = f ? { codigo: codigoBonito(await descifrarTexto(db, f.cifrado, llave)), entro: f.ultimo || 0 } : null; }
    filas.push(x);
  }
  return { curso, roles, nuevos: ops.length, estudiantes: filas };
}
async function cambiarCodigoApp(db, rut, rol) {
  const c = nuevoCodigoApp(), t = Date.now();
  await db.batch([
    db.prepare("INSERT INTO accesos_app (rut, rol, hash, cifrado, version, creado) VALUES (?1, ?2, ?3, ?4, ?6, ?5) ON CONFLICT(rut, rol) DO UPDATE SET hash = ?3, cifrado = ?4, version = version + 1, creado = ?5, ultimo = NULL")
      .bind(rut, rol, await huellaCodigoApp(db, rut, rol, c), await cifrarTexto(db, c), t, versionNueva()),
    // Los celulares que entraron con el código anterior dejan de recibir avisos de este estudiante
    db.prepare("DELETE FROM subs_est WHERE rut = ? AND rol = ?").bind(rut, rol),
  ]);
  return codigoBonito(c);
}
async function estadoAppColegio(db) {
  const mo = (await cargarColegio(db)).modulos;
  const est = new Map((await db.prepare("SELECT curso, COUNT(*) AS n FROM estudiantes GROUP BY curso").all()).results.map((r) => [r.curso, r.n]));
  const cod = (await db.prepare("SELECT e.curso, a.rol, COUNT(*) AS n, SUM(CASE WHEN a.ultimo IS NULL THEN 0 ELSE 1 END) AS entraron FROM accesos_app a JOIN estudiantes e ON e.rut = a.rut GROUP BY e.curso, a.rol").all()).results;
  const push = new Map((await db.prepare("SELECT e.curso, COUNT(DISTINCT s.rut) AS n FROM subs_est s JOIN estudiantes e ON e.rut = s.rut GROUP BY e.curso").all()).results.map((r) => [r.curso, r.n]));
  const de = (c, rol, k) => ((cod.find((x) => x.curso === c && x.rol === rol) || {})[k]) || 0;
  const cursos = (await cursosIntranet(db)).map((c) => ({ curso: c, estudiantes: est.get(c) || 0, codigos: de(c, "apo", "n"), apoderados: de(c, "apo", "entraron"), estudiantesApp: de(c, "est", "entraron"), avisos: push.get(c) || 0 }));
  const n = async (sql, ...a) => ((await db.prepare(sql).bind(...a).first()) || {}).n || 0;
  return { modulos: { app: !!mo.app, appEstudiantes: !!mo.appEstudiantes, appNotas: !!mo.appNotas, appAnotaciones: !!mo.appAnotaciones }, cursos,
    celulares: await n("SELECT COUNT(*) AS n FROM subs"), avisos: await n("SELECT COUNT(*) AS n FROM avisos WHERE t > ?", Date.now() - 365 * 864e5), envio: await leerEstado(db, "push") };
}

/* ---------- Familias y estudiantes: entrar y ver ---------- */
// (la sesión queda guardada en el celular: el RUT va cifrado, no a la vista)
async function sesionFamilia(db, rut, rol, v) {
  const p = b64url(texto(JSON.stringify({ r: "f", q: await cifrarTexto(db, `${rut}|${rol}`), v, i: Date.now(), e: Date.now() + DURACION_FAMILIA })));
  return p + "." + b64url(await crypto.subtle.sign("HMAC", await llaveCurso(db, "familia"), texto(p)));
}
// Quién es: { rut, rol, est }. null si venció, si cambiaron su código o si ya no está en la lista.
async function quienFamilia(db, sesion) {
  const m = typeof sesion === "string" && /^([A-Za-z0-9_-]{10,400})\.([A-Za-z0-9_-]{20,})$/.exec(sesion);
  if (!m || !(await crypto.subtle.verify("HMAC", await llaveCurso(db, "familia"), deB64url(m[2]), texto(m[1])))) return null;
  let d; try { d = JSON.parse(new TextDecoder().decode(deB64url(m[1]))); } catch (e) { return null; }
  if (!d || d.r !== "f" || !(d.e > Date.now())) return null;
  [d.rut, d.rol] = (await descifrarTexto(db, d.q)).split("|");
  if (!d.rut || !ROLES_APP[d.rol]) return null;
  const a = await db.prepare("SELECT version FROM accesos_app WHERE rut = ? AND rol = ?").bind(d.rut, d.rol).first();
  if (!a || a.version !== d.v) return null;
  const e = await db.prepare("SELECT rut, nombre, curso, correo FROM estudiantes WHERE rut = ?").bind(d.rut).first();
  return e ? { rut: e.rut, rol: d.rol, est: e, datos: d } : null;
}
const resumenEstudiante = (e, rol) => ({ estudiante: { nombre: nombreBonito(e.nombre), corto: nombreLista(e.nombre, e.correo).corto, curso: e.curso }, rol });
// Códigos malos seguidos desde una conexión (en la reunión de apoderados, el curso entero entra por el wifi del colegio)
const TOPE_APP_CONEXION = 40;
const MALO_FAMILIA = { error: "El RUT o el código no coinciden. Revisa los dos: el código está en la hoja que entregó el colegio.", estado: 401 };
async function entrarFamilia(db, ip, d) {
  const mo = (await cargarColegio(db)).modulos;
  if (!mo.app) return { error: "La app aún no está activa en tu colegio.", estado: 403, apagada: true };
  const ruts = rutsPosibles(d.rut), codigo = limpiarCodigoApp(d.codigo), dia = hoyChile();
  if (!ruts.length) return { error: "Revisa el RUT del estudiante (con o sin puntos y guion).", estado: 400 };
  if (codigo.length !== 8) return { error: "El código tiene 8 letras y números (por ejemplo ABCD-EF23). Está en la hoja que entregó el colegio.", estado: 400 };
  /* Topes: por conexión, por estudiante desde una conexión, y por estudiante desde todas (alto: alguien de afuera no puede dejar
     sin entrar a la familia). Exista o no el RUT se hace y se responde lo mismo: nadie averigua por aquí quién estudia en el colegio. */
  const llaves = [[`app|${ip}|${dia}`, TOPE_APP_CONEXION, 15], ...[...(await idsIntranet(db, ruts)).values()].flatMap((r) => [[`apprut|${ip}|${r}|${dia}`, 8, 60], [`apprut|${r}|${dia}`, 60, 60]])];
  const i = await tomarIntento(db, llaves);
  if (i.cerrado) return { error: `Hubo muchos intentos. Por seguridad, espera ${minutosTxt(i.minutos)} e inténtalo de nuevo, o pide ayuda al colegio.`, estado: 429 };
  const filas = (await db.prepare(`SELECT e.rut, e.nombre, e.curso, e.correo, a.rol, a.hash, a.version FROM estudiantes e JOIN accesos_app a ON a.rut = e.rut WHERE e.rut IN (${ruts.map(() => "?").join(",")})`).bind(...ruts).all()).results;
  let ok = null;
  for (const f of filas.length ? filas : [{ rut: ruts[0], rol: "apo", hash: "no-existe" }, { rut: ruts[0], rol: "est", hash: "no-existe" }])
    if (await esCodigoApp(db, f, codigo)) ok = f;
  if (!ok) return MALO_FAMILIA;
  await soltarIntentos(db, llaves);
  if (ok.rol === "est" && !mo.appEstudiantes) return { error: "Por ahora la app es solo para apoderados: usa el código del apoderado.", estado: 403 };
  await db.prepare("UPDATE accesos_app SET ultimo = ? WHERE rut = ? AND rol = ?").bind(Date.now(), ok.rut, ok.rol).run();
  return { sesion: await sesionFamilia(db, ok.rut, ok.rol, ok.version), ...resumenEstudiante(ok, ok.rol) };
}
async function avisosDeCurso(db, curso) {
  const filas = (await db.prepare(`SELECT id, titulo, texto, nivel, firma, autor_nombre, hasta, t FROM avisos WHERE t > ?1 AND (COALESCE(hasta, '') = '' OR hasta >= ?2)
    AND (cursos = '[]' OR EXISTS (SELECT 1 FROM json_each(avisos.cursos) WHERE value = ?3)) ORDER BY t DESC LIMIT 40`).bind(Date.now() - 180 * 864e5, hoyChile(), curso).all()).results;
  return filas
    .map((a) => ({ id: a.id, titulo: a.titulo, texto: a.texto || "", nivel: a.nivel, de: a.firma || nombreBonito(a.autor_nombre || ""), hasta: a.hasta || "", t: a.t }));
}
async function datosFamilia(db, f) {
  const col = await cargarColegio(db), mo = col.modulos, anio = await anioLista(db), aj = await cargarAjustes(db), e = f.est;
  const ver = { notas: !!(mo.notas && mo.appNotas), agenda: !!mo.agenda, anotaciones: !!(mo.anotaciones && mo.appAnotaciones), materiales: !!mo.appMateriales, noticias: noticiasEnApp(mo) };
  const j = (await jefesDe(db, anio)).get(e.curso);
  const out = { ...resumenEstudiante(e, f.rol), anio, hoy: hoyChile(), ver, jefe: j ? nombreBonito(j.nombre) : "" };
  if (ver.notas) {
    const cat = ((await catalogoPruebas(db)).find((c) => c.curso === e.curso) || { asignaturas: [] }).asignaturas.map((a) => a.nombre);
    const evs = (await db.prepare("SELECT id, asignatura, tipo, titulo, fecha, notas, partes, grupo, semestre, creada, t FROM evaluaciones WHERE anio = ? AND curso = ?").bind(anio, e.curso).all()).results;
    const por = new Map();
    for (const x of evs) {
      const n = JSON.parse(x.notas || "{}")[e.rut];
      if (!n) continue;
      const pa = x.partes ? JSON.parse(x.partes)[e.rut] : null;
      if (!por.has(x.asignatura)) por.set(x.asignatura, []);
      por.get(x.asignatura).push({ id: x.id, tipo: x.tipo, titulo: x.titulo, fecha: x.fecha || "", grupo: GRUPOS_EVALUACION.includes(x.grupo) ? x.grupo : "", semestre: semestreDe(x), nota: n,
        ...(Array.isArray(pa) && pa[0] && pa[1] ? { partes: pa } : {}), creada: +x.creada || x.t, t: x.t });
    }
    const pos = (a) => { const i = cat.indexOf(a); return i < 0 ? 999 : i; };
    out.notas = { pesoProceso: aj.pesoProceso, semestre: semestreDeFecha(hoyChile()),
      asignaturas: [...por].sort((a, b) => pos(a[0]) - pos(b[0]) || a[0].localeCompare(b[0], "es"))
        .map(([nombre, l]) => ({ nombre, evaluaciones: l.sort((a, b) => (a.fecha || "").localeCompare(b.fecha || "") || a.creada - b.creada) })) };
  }
  if (ver.agenda) {
    const desde = diaChile(Date.now() - 7 * 864e5);
    out.agenda = (await fechasDe(db, [e.curso])).filter((x) => (x.fin || x.fecha) >= desde).slice(0, 80)
      .map((x) => ({ id: x.id, fecha: x.fecha, fin: x.fin || "", hora: x.hora || "", titulo: x.titulo, tipo: x.tipo, descripcion: x.descripcion || "", asignatura: x.asignatura || "" }));
  }
  if (ver.anotaciones) {
    out.anotaciones = (await db.prepare("SELECT gravedad, codigo, falta, asignatura, t FROM anotaciones WHERE rut = ? AND anio = ? ORDER BY t DESC LIMIT 100").bind(e.rut, anioEscolar()).all()).results
      .map((a) => { const fx = a.falta ? JSON.parse(a.falta) : {}; return { g: a.gravedad, c: a.codigo, corto: fx.corto || "", texto: fx.texto || "", asig: a.asignatura || "", t: a.t }; });
  }
  if (ver.materiales) out.materiales = await materialesFamilia(db, e.curso);
  if (ver.noticias) out.noticias = await noticiasFamilia(db, e.curso);
  out.avisos = await avisosDeCurso(db, e.curso);
  return out;
}
/* Adónde se mandan las notificaciones: solo a los servicios de los navegadores (Google, Mozilla, Apple y Microsoft). Si se aceptara
   cualquier dirección, el servidor del colegio serviría para llamar a donde quisiera un extraño. */
const PUSH_SERVICIOS = /^(fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;
const EQUIPOS_POR_ESTUDIANTE = 10;
function direccionPush(v) {
  let u; try { u = new URL(typeof v === "string" && v.length <= 1000 ? v : ""); } catch (e) { return ""; }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.pathname.length < 2) return "";
  if (PUSH_SERVICIOS.test(u.hostname) || (ENV.PUSH_PRUEBAS && u.hostname === ENV.PUSH_PRUEBAS)) return u.href;
  console.log("push: servicio desconocido", u.hostname);
  return "";
}
// Un celular que activa las notificaciones queda ligado a los estudiantes que tiene en la app
async function suscribirFamilia(db, url, d) {
  const ep = direccionPush(d.endpoint);
  if (!ep) return { error: "Este celular no entregó una dirección para las notificaciones.", estado: 400 };
  if (d.quitar) {
    await db.batch([db.prepare("DELETE FROM subs_est WHERE endpoint = ?").bind(ep), db.prepare("DELETE FROM subs WHERE endpoint = ?").bind(ep), db.prepare("DELETE FROM notif WHERE endpoint = ?").bind(ep)]);
    return { ok: true };
  }
  const vistos = [];
  for (const s of (Array.isArray(d.sesiones) ? d.sesiones : []).slice(0, 8)) {
    const f = await quienFamilia(db, s);
    if (f && !vistos.some((v) => v.rut === f.rut)) vistos.push(f);
  }
  if (!vistos.length) return { error: "Entra primero con el RUT y el código del estudiante.", estado: 401, salir: true };
  const t = Date.now();
  await db.batch([
    db.prepare("INSERT INTO subs (endpoint, t) VALUES (?1, ?2) ON CONFLICT(endpoint) DO UPDATE SET t = ?2").bind(ep, t),
    db.prepare("DELETE FROM subs_est WHERE endpoint = ?").bind(ep),
    ...vistos.map((f) => db.prepare("INSERT OR REPLACE INTO subs_est (endpoint, rut, rol, t) VALUES (?, ?, ?, ?)").bind(ep, f.rut, f.rol, t)),
    // Cada persona, hasta 10 equipos con avisos por estudiante: quedan los más nuevos
    ...vistos.map((f) => db.prepare(`DELETE FROM subs_est WHERE rut = ?1 AND rol = ?2 AND endpoint NOT IN (SELECT endpoint FROM subs_est WHERE rut = ?1 AND rol = ?2 ORDER BY t DESC, endpoint = ?3 DESC LIMIT ${EQUIPOS_POR_ESTUDIANTE})`).bind(f.rut, f.rol, ep)),
    db.prepare("DELETE FROM subs WHERE endpoint NOT IN (SELECT endpoint FROM subs_est)"),
  ]);
  // La dirección del colegio va en la firma de cada notificación (la piden Google y Apple)
  if ((await leerEstado(db, "sitio")) !== url.origin) await guardarEstado(db, "sitio", url.origin);
  return { ok: true, estudiantes: vistos.length };
}
async function probarPush(db, d) {
  const ep = String(d.endpoint || "").slice(0, 1000);
  if (!ep || !(await db.prepare("SELECT 1 FROM subs WHERE endpoint = ?").bind(ep).first())) return { error: "Este celular aún no tiene las notificaciones activadas.", estado: 404 };
  const k = `prueba|${await huellaCorta(ep)}|${hoyChile()}`;
  if ((await tomarIntento(db, [[k, 6, 60]])).cerrado) return { error: "Ya probaste varias veces. Espera un rato e inténtalo de nuevo.", estado: 429 };
  await encolarMensajes(db, [[ep, "Prueba recibida ✓", "Las notificaciones del colegio funcionan en este celular."]], "/app/");
  return { ok: true, enviadas: await vaciarCola(db, 1, ep) };
}
async function rutaFamilia(db, env, req, url, d) {
  const ip = conexionDe(req), ruta = url.pathname;
  if (ruta === "/familia/entrar") return entrarFamilia(db, ip, d);
  const mo = (await cargarColegio(db)).modulos;
  if (!mo.app) return { error: "La app aún no está activa en tu colegio.", estado: 403, apagada: true };
  if (ruta === "/familia/push") return suscribirFamilia(db, url, d);
  if (ruta === "/familia/push/probar") return probarPush(db, d);
  const f = await quienFamilia(db, d.sesion);
  if (!f) return { error: "Este acceso ya no sirve: el colegio pudo haber cambiado el código. Entra de nuevo con el código nuevo.", estado: 401, salir: true };
  if (f.rol === "est" && !mo.appEstudiantes) return { error: "Por ahora la app es solo para apoderados.", estado: 403, salir: true };
  if (ruta === "/familia/estudiante") {
    const r = await datosFamilia(db, f);
    // La sesión se renueva sola una vez al mes: no hay que volver a entrar
    if (f.datos.e - Date.now() < DURACION_FAMILIA - 30 * 864e5) r.nuevaSesion = await sesionFamilia(db, f.rut, f.rol, f.datos.v);
    return r;
  }
  if (ruta === "/familia/noticias/vistas") return noticiasEnApp(mo) ? vistasNoticias(db, f.est.curso, d) : { error: "Las noticias no están activas en la app.", estado: 403 };
  if (ruta === "/familia/material") return mo.appMateriales ? abrirMaterialFamilia(db, env, f.est, d) : { error: "Los materiales de estudio no están activos en la app.", estado: 403 };
  return { error: "No encontrado", estado: 404 };
}

/* ---------- Directivos y profesores jefe ---------- */
const redondear = (x) => Math.round(x * 10 + 1e-9) / 10;
const media = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
// Promedio de un estudiante en una asignatura y semestre, como en la intranet: proceso y producto con su peso si tiene de
// los dos; si no, el promedio de todas sus notas
function promedioAsignatura(evs, rut, w) {
  const prom = (l) => { const v = l.map((x) => x.n[rut]).filter(Boolean).map(Number); return v.length ? redondear(media(v)) : null; };
  const pr = evs.filter((x) => x.grupo === "proceso"), po = evs.filter((x) => x.grupo === "producto");
  if (pr.length && po.length) { const a = prom(pr), b = prom(po); if (a != null && b != null) return redondear(w * a + (1 - w) * b); }
  return prom(evs);
}
// Las evaluaciones de un semestre: curso → asignatura → [{ grupo, n }]
async function evaluacionesSemestre(db, anio, sem, curso) {
  const filas = (await db.prepare(`SELECT curso, asignatura, grupo, semestre, fecha, t, notas FROM evaluaciones WHERE anio = ?${curso ? " AND curso = ?" : ""}`).bind(...(curso ? [anio, curso] : [anio])).all()).results;
  const out = new Map(), ultima = new Map();
  for (const f of filas) {
    if (semestreDe(f) !== sem) continue;
    if (!out.has(f.curso)) out.set(f.curso, new Map());
    const m = out.get(f.curso);
    if (!m.has(f.asignatura)) m.set(f.asignatura, []);
    m.get(f.asignatura).push({ grupo: f.grupo, n: JSON.parse(f.notas || "{}") });
    ultima.set(f.curso, Math.max(ultima.get(f.curso) || 0, f.t));
  }
  return { porCurso: out, ultima };
}
function alumnosCurso(est, asigs, w) {
  return est.map((e) => {
    const proms = {};
    for (const [a, evs] of asigs || []) { const p = promedioAsignatura(evs, e.rut, w); if (p != null) proms[a] = p; }
    const v = Object.values(proms);
    return { e, proms, gen: v.length ? redondear(media(v)) : null, rojas: Object.entries(proms).filter(([, p]) => p < 4) };
  });
}
async function gravesRecientes(db, curso) {
  const filas = (await db.prepare(`SELECT curso, rut, gravedad FROM anotaciones WHERE anio = ? AND t > ?${curso ? " AND curso = ?" : ""}`).bind(...(curso ? [anioEscolar(), Date.now() - 30 * 864e5, curso] : [anioEscolar(), Date.now() - 30 * 864e5])).all()).results;
  return filas;
}
// El semestre que se pidió; si no se pidió, el de hoy, salvo que aún no haya notas del 2° (entonces el 1°)
async function semestreVisible(db, anio, d, curso) {
  if (["1", "2"].includes(String(d.semestre))) return String(d.semestre);
  const sem = semestreDeFecha(hoyChile());
  if (sem === "1") return sem;
  const filas = (await db.prepare(`SELECT semestre, fecha, t FROM evaluaciones WHERE anio = ?${curso ? " AND curso = ?" : ""}`).bind(...(curso ? [anio, curso] : [anio])).all()).results;
  return !filas.length || filas.some((f) => semestreDe(f) === "2") ? "2" : "1";
}
async function resumenDireccion(db, anio, cursos, d) {
  const sem = await semestreVisible(db, anio, d), w = AJUSTES.pesoProceso / 100;
  const { porCurso, ultima } = await evaluacionesSemestre(db, anio, sem);
  const anot = await gravesRecientes(db), cat = await catalogoPruebas(db);
  const estTodos = (await db.prepare("SELECT rut, curso FROM estudiantes").all()).results;
  const lista = cursos.map((c) => {
    const est = estTodos.filter((e) => e.curso === c), asigs = porCurso.get(c) || new Map(), al = alumnosCurso(est, asigs, w), con = al.filter((a) => a.gen != null);
    const catC = ((cat.find((x) => x.curso === c) || {}).asignaturas || []).map((a) => a.nombre);
    const graves = anot.filter((a) => a.curso === c && a.gravedad !== "leve");
    return { curso: c, estudiantes: est.length, conNotas: con.length, promedio: con.length ? redondear(media(con.map((a) => a.gen))) : null,
      bajo4: con.filter((a) => a.gen < 4).length, conRojas: con.filter((a) => a.rojas.length).length, graves: graves.length, leves: anot.filter((a) => a.curso === c && a.gravedad === "leve").length,
      evaluaciones: [...asigs.values()].reduce((n, l) => n + l.length, 0), ultima: ultima.get(c) || 0, sinNotas: catC.filter((a) => !asigs.has(a)) };
  });
  const con = lista.filter((c) => c.promedio != null);
  return { anio, semestre: sem, actual: semestreDeFecha(hoyChile()), cursos: lista,
    total: { estudiantes: lista.reduce((n, c) => n + c.estudiantes, 0), promedio: con.length ? redondear(media(con.map((c) => c.promedio))) : null, conRojas: lista.reduce((n, c) => n + c.conRojas, 0),
      graves: lista.reduce((n, c) => n + c.graves, 0), evaluaciones: lista.reduce((n, c) => n + c.evaluaciones, 0) } };
}
async function cursoDireccion(db, anio, cursos, d) {
  const curso = String(d.curso || "");
  if (!cursos.includes(curso)) return { error: "Ese curso no está en la lista del colegio.", estado: 404 };
  const sem = await semestreVisible(db, anio, d, curso), w = AJUSTES.pesoProceso / 100;
  const { porCurso } = await evaluacionesSemestre(db, anio, sem, curso);
  const asigs = porCurso.get(curso) || new Map();
  const { est } = await estudiantesEnOrden(db, anio, curso);
  const al = alumnosCurso(est, asigs, w), anot = await gravesRecientes(db, curso), ids = await idsIntranet(db, est.map((e) => e.rut));
  const j = (await jefesDe(db, anio)).get(curso);
  const asignaturas = [...asigs].map(([nombre, evs]) => {
    const v = al.map((a) => a.proms[nombre]).filter((p) => p != null);
    return { nombre, evaluaciones: evs.length, promedio: v.length ? redondear(media(v)) : null, bajo4: v.filter((p) => p < 4).length };
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const estudiantes = al.map((a) => ({ id: ids.get(a.e.rut), nombre: a.e.nombre, corto: a.e.corto, gen: a.gen, rojas: a.rojas.map(([asig, p]) => ({ asig, p })).sort((x, y) => x.p - y.p),
    graves: anot.filter((x) => x.rut === a.e.rut && x.gravedad !== "leve").length, leves: anot.filter((x) => x.rut === a.e.rut && x.gravedad === "leve").length }))
    .sort((x, y) => y.rojas.length - x.rojas.length || y.graves - x.graves || (x.gen == null) - (y.gen == null) || (x.gen || 0) - (y.gen || 0));
  return { anio, curso, semestre: sem, jefe: j ? nombreBonito(j.nombre) : "", asignaturas, estudiantes };
}
async function listaAvisos(db, p, directivo, mias) {
  const filas = (await db.prepare(`SELECT * FROM avisos WHERE t > ?1 AND (?2 OR autor = ?3 OR EXISTS (SELECT 1 FROM json_each(avisos.cursos) c WHERE c.value IN (SELECT value FROM json_each(?4)))) ORDER BY t DESC LIMIT 400`)
    .bind(Date.now() - 365 * 864e5, directivo ? 1 : 0, p.correo, JSON.stringify(mias)).all()).results;
  return { avisos: filas
    .map((a) => ({ id: a.id, titulo: a.titulo, texto: a.texto || "", nivel: a.nivel, cursos: JSON.parse(a.cursos || "[]"), firma: a.firma || "", hasta: a.hasta || "", notificar: !!a.notificar,
      celulares: a.celulares || 0, autor: nombreBonito(a.autor_nombre || a.autor), t: a.t, puede: directivo || a.autor === p.correo })) };
}
async function rutaDireccion(db, url, d) {
  const q = await quienCurso(db, d.sesion);
  if (!q) return { error: "La sesión venció. Vuelve a entrar.", estado: 401, salir: true };
  const p = q.profe, ruta = url.pathname, mo = (await cargarColegio(db)).modulos, anio = await anioLista(db);
  const directivo = !!(p.admin || p.directivo);
  // (los avisos llegan a los celulares de las familias: quien se marcó a sí mismo como jefe los publica recién cuando la administración lo confirma)
  const jefes = await jefesDe(db, anio), suyas = [...jefes].filter(([, j]) => j.correo === p.correo), mias = suyas.filter(([, j]) => !j.solo).map(([c]) => c);
  const todos = await cursosIntranet(db);
  if (ruta === "/direccion/inicio") return { nombre: nombreBonito(p.nombre || ""), directivo, admin: !!p.admin, jefaturas: mias, cursos: directivo ? todos : mias, niveles: NIVELES_AVISO,
    ver: { resumen: directivo && !!mo.direccion && !!mo.notas, avisos: !!mo.app && (directivo || mias.length > 0), app: !!mo.app } };
  if (ruta === "/direccion/resumen" || ruta === "/direccion/curso") {
    if (!directivo) return { error: "El resumen de los cursos es para directivos.", estado: 403 };
    if (!mo.direccion || !mo.notas) return { error: "El resumen para directivos no está activo en tu colegio.", estado: 403, apagada: true };
    return ruta === "/direccion/resumen" ? resumenDireccion(db, anio, todos, d) : cursoDireccion(db, anio, todos, d);
  }
  if (!mo.app) return { error: "La app para familias no está activa: los avisos no le llegarían a nadie.", estado: 403, apagada: true };
  if (!directivo && !mias.length) return { error: suyas.length ? `Para publicar avisos falta que la administración del colegio confirme que eres profesor/a jefe de ${suyas[0][0]}.` : "Los avisos los publican los directivos y los profesores jefe (a su curso).", estado: 403 };
  if (ruta === "/direccion/avisos") return listaAvisos(db, p, directivo, mias);
  if (q.soporte) return { error: "Mirando como otra persona no se cambia nada.", estado: 403 };
  const x = d.aviso || {}, previa = x.id || d.id ? await db.prepare("SELECT * FROM avisos WHERE id = ?").bind(+(x.id || d.id) || 0).first() : null;
  if ((x.id || d.id) && !previa) return { error: "Ese aviso ya no está.", estado: 404 };
  if (previa && !directivo && previa.autor !== p.correo) return { error: "Solo quien publicó el aviso (o un directivo) puede cambiarlo.", estado: 403 };
  if (ruta === "/direccion/aviso/borrar") {
    if (!previa) return { error: "Falta el aviso.", estado: 400 };
    await db.prepare("DELETE FROM avisos WHERE id = ?").bind(previa.id).run();
    return { ...(await listaAvisos(db, p, directivo, mias)), borrado: previa.id };
  }
  if (ruta !== "/direccion/aviso") return { error: "No encontrado", estado: 404 };
  const corto = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
  const titulo = corto(x.titulo, 100), cuerpo = String(x.texto == null ? "" : x.texto).replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1500);
  const nivel = NIVELES_AVISO[x.nivel] ? x.nivel : "info", firma = corto(x.firma, 60);
  const pedidos = [...new Set((Array.isArray(x.cursos) ? x.cursos : []).map(String))], cursos = pedidos.filter((c) => todos.includes(c)), noEstan = pedidos.filter((c) => !todos.includes(c));
  const hasta = esDia(x.hasta) && String(x.hasta) >= hoyChile() ? String(x.hasta) : "";
  if (!titulo) return { error: "Escribe el título del aviso.", estado: 400 };
  // Sin cursos es para todo el colegio: si venían y alguno ya no está, no se puede tomar como «todos» ni dejarlo fuera callado
  if (noEstan.length) return { error: `${noEstan.join(", ")} ya no está${noEstan.length > 1 ? "n" : ""} en la lista del colegio. Elige los cursos de nuevo.`, estado: 400 };
  if ([titulo, cuerpo, firma].some((v) => PARECE_TOKEN.test(v))) return { error: "El texto parece incluir una clave. No se guardó.", estado: 400 };
  // El profesor jefe, solo a su curso; los directivos a cualquiera (sin cursos = todo el colegio)
  if (!directivo && (!cursos.length || cursos.some((c) => !mias.includes(c)))) return { error: "Elige tu curso: como profesor/a jefe publicas avisos a tu curso.", estado: 403 };
  const ahora = Date.now();
  if (previa) {
    await db.prepare("UPDATE avisos SET titulo = ?, texto = ?, nivel = ?, cursos = ?, firma = ?, hasta = ?, t = ? WHERE id = ?").bind(titulo, cuerpo, nivel, JSON.stringify(cursos), firma, hasta, ahora, previa.id).run();
    return { ...(await listaAvisos(db, p, directivo, mias)), guardado: previa.id, celulares: 0 };
  }
  if (await db.prepare("SELECT id FROM avisos WHERE autor = ? AND titulo = ? AND creado > ?").bind(p.correo, titulo, ahora - 60e3).first()) return { error: "Ya publicaste este aviso hace un momento.", estado: 409 };
  const notificar = x.notificar !== false;
  const r = await db.prepare("INSERT INTO avisos (titulo, texto, nivel, cursos, firma, hasta, notificar, autor, autor_nombre, t, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(titulo, cuerpo, nivel, JSON.stringify(cursos), firma, hasta, notificar ? 1 : 0, p.correo, p.nombre || p.correo, ahora, ahora).first();
  let celulares = 0;
  if (notificar) {
    const eps = await endpointsDeCursos(db, cursos);
    await encolarMensajes(db, eps.map((ep) => [ep, (nivel === "info" ? titulo : `${NIVELES_AVISO[nivel]}: ${titulo}`).slice(0, 120), (cuerpo || "Toca para leerlo en la app.").slice(0, 200)]), "/app/#avisos");
    celulares = eps.length;
    await db.prepare("UPDATE avisos SET celulares = ? WHERE id = ?").bind(celulares, r.id).run();
  }
  return { ...(await listaAvisos(db, p, directivo, mias)), guardado: r.id, celulares };
}

/* ---------- Notificaciones (Web Push sin contenido: el celular pide el texto al recibirla) ---------- */
async function llavesPush(db) {
  let g = await leerEstado(db, "vapid");
  if (!g) {
    const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    g = { privada: await crypto.subtle.exportKey("jwk", par.privateKey), publica: b64url(await crypto.subtle.exportKey("raw", par.publicKey)) };
    await db.prepare("INSERT OR IGNORE INTO estado (k, v) VALUES ('vapid', ?)").bind(JSON.stringify(g)).run();
    g = await leerEstado(db, "vapid");
  }
  return g;
}
async function firmaPush(g, audiencia, sitio) {
  const key = await crypto.subtle.importKey("jwk", g.privada, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const cab = b64url(texto(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const cue = b64url(texto(JSON.stringify({ aud: audiencia, exp: Math.floor(Date.now() / 1000) + 3600, sub: sitio })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, texto(`${cab}.${cue}`));
  return `vapid t=${cab}.${cue}.${b64url(sig)}, k=${g.publica}`;
}
// Sin encabezado «Topic»: Apple lo rechaza y no hace falta
function empujar(g, firmas, endpoint, sitio) {
  const aud = new URL(endpoint).origin;
  firmas[aud] = firmas[aud] || firmaPush(g, aud, sitio);
  return firmas[aud].then((a) => fetch(endpoint, { method: "POST", headers: { Authorization: a, TTL: "43200", Urgency: "high", "Content-Length": "0" }, signal: AbortSignal.timeout(10e3) }));
}
// Celulares de unos estudiantes (los del estudiante solo si el colegio deja entrar a los estudiantes)
async function endpointsDe(db, ruts, soloApoderados) {
  const mo = (await cargarColegio(db)).modulos, out = new Set();
  (await db.prepare(`SELECT endpoint, rol FROM subs_est WHERE rut IN ${EN_LISTA}`).bind(JSON.stringify(ruts)).all()).results
    .forEach((r) => { if (r.rol === "apo" || (mo.appEstudiantes && !soloApoderados)) out.add(r.endpoint); });
  return [...out];
}
// Celulares de unos cursos (sin cursos: todo el colegio)
async function endpointsDeCursos(db, cursos) {
  const mo = (await cargarColegio(db)).modulos, out = new Set();
  const filas = cursos.length ? (await db.prepare(`SELECT s.endpoint, s.rol FROM subs_est s JOIN estudiantes e ON e.rut = s.rut WHERE e.curso IN ${EN_LISTA}`).bind(JSON.stringify(cursos)).all()).results
    : (await db.prepare("SELECT s.endpoint, s.rol FROM subs_est s JOIN estudiantes e ON e.rut = s.rut").all()).results;
  filas.forEach((r) => { if (r.rol === "apo" || mo.appEstudiantes) out.add(r.endpoint); });
  return [...out];
}
// Deja mensajes para unos celulares; salen en el próximo minuto (o al tiro, después de responder)
let HAY_ENVIOS = false;
async function encolarMensajes(db, mensajes, url) {
  if (!mensajes.length) return;
  const t = Date.now();
  await porLotes(db, mensajes.map(([ep, titulo, cuerpo]) => [ep, letrasEnteras(String(titulo).slice(0, 120)), letrasEnteras(String(cuerpo).slice(0, 240))]), [
    ["INSERT INTO notif (endpoint, titulo, cuerpo, url, t) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), ?2, ?3 FROM json_each(?1)", url, t],
    ["INSERT INTO cola_push (endpoint, t) SELECT json_extract(value, '$[0]'), ?2 FROM json_each(?1) WHERE true ON CONFLICT(endpoint) DO UPDATE SET t = ?2", t],
  ]);
  HAY_ENVIOS = true;
}
/* Despierta a los celulares que están en la cola (o solo a uno, con soloEp). Van de a 36 y se sacan de la cola al leerlos: así
   otra llamada no los repite y, si esta se corta, quedan pocos a medias. Lo que no alcanza sale en el minuto siguiente. */
async function vaciarCola(db, max, soloEp) {
  const fin = Date.now() + 18e3, firmas = {}, borra = "DELETE FROM cola_push WHERE endpoint";
  let g, sitio, n = 0, ok = 0, vencidos = 0, malo = null;
  while (n < max && Date.now() < fin) {
    const tanda = Math.min(36, max - n), eps = (await (soloEp ? db.prepare(`${borra} = ? RETURNING endpoint`).bind(soloEp)
      : db.prepare(`${borra} IN (SELECT endpoint FROM cola_push WHERE t <= ? ORDER BY t LIMIT ?) RETURNING endpoint`).bind(Date.now(), tanda)).all()).results.map((f) => f.endpoint);
    if (!eps.length) break;
    if (!g) { g = await llavesPush(db); sitio = (await leerEstado(db, "sitio")) || "https://localhost"; }
    const res = await Promise.all(eps.map((ep) => empujar(g, firmas, ep, sitio).catch(() => null))), los = (que) => eps.filter((ep, i) => que(res[i]));
    // Celulares que ya no existen (desinstalaron la app o bloquearon las notificaciones): se borran
    const muertos = los((r) => r && (r.status === 404 || r.status === 410));
    if (muertos.length) await db.batch(["subs", "subs_est", "notif"].map((t) => db.prepare(`DELETE FROM ${t} WHERE endpoint IN ${EN_LISTA}`).bind(JSON.stringify(muertos))));
    // El servicio de notificaciones no respondió o pidió esperar: se intenta de nuevo cada minuto, hasta una hora después del mensaje
    const luego = los((r) => !r || r.status === 429 || r.status >= 500), ahora = Date.now();
    if (luego.length) await db.prepare("INSERT INTO cola_push (endpoint, t) SELECT j.value, ?2 FROM json_each(?1) j WHERE EXISTS (SELECT 1 FROM notif n WHERE n.endpoint = j.value AND n.t > ?3) ON CONFLICT(endpoint) DO NOTHING").bind(JSON.stringify(luego), ahora + 50e3, ahora - 3600e3).run();
    ok += res.filter((r) => r && r.ok).length; vencidos += muertos.length;
    malo = res.find((r) => r && !r.ok && r.status !== 404 && r.status !== 410) || malo;
    n += eps.length;
    if (eps.length < tanda) break;
  }
  if (!n) return 0;
  const antes = (await leerEstado(db, "push")) || {};
  await guardarEstado(db, "push", { ultimo: Date.now(), ok: (antes.ok || 0) + ok, vencidos: (antes.vencidos || 0) + vencidos,
    ...(malo ? { error: { estado: malo.status, t: Date.now() } } : antes.error ? { error: antes.error } : {}) });
  return ok;
}
// Lo que muestra la notificación: el celular lo pide al recibirla (hasta 6; después se borran)
async function mensajesPush(db, d) {
  const ep = String(d.endpoint || "").slice(0, 1000);
  if (!ep) return { mensajes: [] };
  const ms = (await db.prepare("SELECT id, titulo, cuerpo, url FROM notif WHERE endpoint = ? AND t > ? ORDER BY id LIMIT 6").bind(ep, Date.now() - 2 * 864e5).all()).results;
  if (ms.length) await db.prepare(`DELETE FROM notif WHERE id IN (${ms.map(() => "?").join(",")})`).bind(...ms.map((m) => m.id)).run();
  return { mensajes: ms.map(({ id, ...m }) => m) };
}
// Deja en la cola el aviso a las familias de los estudiantes que tienen nota en esas evaluaciones y a quienes aún no se les
// avisó. evs: [{ id, notas, avisados }]. Devuelve en cuántas evaluaciones había notas sin avisar y cuántas eran.
async function encolarAvisosEval(db, evs) {
  const pares = [], marcas = [];
  for (const { id, notas, avisados } of evs) {
    const ya = new Set(avisados ? JSON.parse(avisados) : []), nuevos = Object.keys(notas).filter((r) => notas[r] && !ya.has(r));
    if (!nuevos.length) continue;
    nuevos.forEach((r) => pares.push([r, id])); marcas.push([id, JSON.stringify([...ya, ...nuevos])]);
  }
  await porLotes(db, pares, [["INSERT INTO avisos_eval (rut, ev, t) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), ?2 FROM json_each(?1) WHERE true ON CONFLICT(rut, ev) DO UPDATE SET t = ?2", Date.now()]]);
  await porLotes(db, marcas, [["UPDATE evaluaciones SET avisados = (SELECT json_extract(value, '$[1]') FROM json_each(?1) WHERE json_extract(value, '$[0]') = evaluaciones.id) WHERE id IN (SELECT json_extract(value, '$[0]') FROM json_each(?1))"]], 100);
  return { evaluaciones: marcas.length, avisos: pares.length };
}
/* Cada minuto: los estudiantes con notas nuevas desde hace 3 minutos o más (sin otra nueva en esos 3 minutos) reciben
   un solo aviso, a su celular y al del apoderado, con las asignaturas y evaluaciones, nunca la nota. De noche (21:00 a
   8:00 de Chile) esperan a la mañana. */
async function avisarNotasFamilias(db, ahora) {
  const hora = horaDeChile(ahora);
  if (hora < 8 || hora >= 21) return 0;
  const listos = (await db.prepare("SELECT rut FROM avisos_eval GROUP BY rut HAVING MAX(t) <= ? LIMIT 40").bind(ahora - 3 * 60e3).all()).results.map((r) => r.rut);
  let n = 0;
  for (const rut of listos) {
    const filas = (await db.prepare("SELECT a.ev, e.asignatura, e.titulo, e.notas FROM avisos_eval a LEFT JOIN evaluaciones e ON e.id = a.ev WHERE a.rut = ? ORDER BY a.t").bind(rut).all()).results
      .filter((f) => f.asignatura && JSON.parse(f.notas || "{}")[rut]);
    await db.prepare("DELETE FROM avisos_eval WHERE rut = ?").bind(rut).run();
    const est = await db.prepare("SELECT nombre FROM estudiantes WHERE rut = ?").bind(rut).first();
    if (!filas.length || !est) continue;
    const eps = await endpointsDe(db, [rut]);
    if (!eps.length) continue;
    const porAsig = new Map();
    filas.forEach((f) => porAsig.set(f.asignatura, [...(porAsig.get(f.asignatura) || []), f.titulo]));
    let lista = [...porAsig].map(([a, ts]) => `${a} (${ts.join(", ")})`).join("; ");
    if (lista.length > 120) lista = [...porAsig].map(([a, ts]) => `${a}${ts.length > 1 ? ` (${ts.length})` : ""}`).join(", ");
    if (lista.length > 120) lista = lista.slice(0, 117) + "…";
    await encolarMensajes(db, eps.map((ep) => [ep, filas.length === 1 ? "Nota nueva" : "Notas nuevas", `${primerNombre(est.nombre)}: ${lista}. ${filas.length === 1 ? "Mírala" : "Míralas"} en la app.`]), "/app/#notas");
    n++;
  }
  return n;
}
const MESES_TXT = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS_TXT = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const diaTexto = (f) => { const [y, m, d] = f.split("-").map(Number); return `${DIAS_TXT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} de ${MESES_TXT[m - 1]}`; };
// Fecha nueva (o cambiada) en la agenda de un curso: aviso a los celulares del curso
async function avisarFecha(db, f, cambio, cursos) {
  const mo = (await cargarColegio(db)).modulos;
  if (!mo.app || !mo.agenda || f.fecha < hoyChile()) return {};
  const eps = await endpointsDeCursos(db, cursos);
  const titulo = ((cambio ? "Cambió una fecha · " : "Nueva fecha · ") + cursos.join(", ")).slice(0, 80);
  await encolarMensajes(db, eps.map((ep) => [ep, titulo, `${f.titulo} · ${diaTexto(f.fecha)}${f.hora ? ", " + f.hora : ""}`]), "/app/#agenda");
  return { celulares: eps.length };
}
// La tarde anterior (desde las 18:00 de Chile): las pruebas, entregas y actividades de mañana de cada curso. Una vez al día.
async function recordatoriosManana(db, ahora) {
  const hora = horaDeChile(ahora);
  if (hora < 18 || hora >= 22) return 0;
  const manana = diaChile(ahora + 864e5);
  const antes = await leerEstado(db, "recordatorio");
  if (antes && antes.dia === manana) return 0;
  // Solo una llamada lo arma aunque lleguen dos juntas
  const w = await db.prepare("INSERT INTO estado (k, v) VALUES ('recordatorio', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1 WHERE v = ?2").bind(JSON.stringify({ dia: manana }), antes ? JSON.stringify(antes) : "").run();
  if (!w.meta.changes) return 0;
  const fechas = (await db.prepare("SELECT curso, titulo, hora FROM fechas_curso WHERE fecha = ? ORDER BY hora, id").bind(manana).all()).results;
  const porCurso = new Map();
  fechas.forEach((f) => porCurso.set(f.curso, [...(porCurso.get(f.curso) || []), f.titulo + (f.hora ? ` (${f.hora})` : "")]));
  let n = 0;
  for (const [curso, l] of porCurso) {
    const eps = await endpointsDeCursos(db, [curso]);
    await encolarMensajes(db, eps.map((ep) => [ep, l.length === 1 ? `Mañana: ${l[0]}` : `Mañana en ${curso}`, l.length === 1 ? `${curso} · revisa la agenda en la app.` : l.join(" · ")]), "/app/#agenda");
    n += eps.length;
  }
  return n;
}
async function tareasApp(db, cuando) {
  const mo = (await cargarColegio(db)).modulos;
  if (!mo.app || ENV.SUSPENDIDO === "1") return;
  if (mo.appNotas && mo.notas) await avisarNotasFamilias(db, cuando).catch((e) => console.log("notas", e && e.message));
  if (mo.agenda) await recordatoriosManana(db, cuando).catch((e) => console.log("recordatorios", e && e.message));
  await vaciarCola(db, 250).catch((e) => console.log("cola", e && e.message));
}

/* ---------- La app con el nombre, el color y el ícono del colegio ---------- */
async function manifiestoApp(db, env) {
  const c = await cargarColegio(db, env), ic = await leerEstado(db, "iconos"), v = ic ? ic.v : "base";
  const corto = c.corto || c.nombre;
  return { name: c.nombre, short_name: corto.length > 14 ? corto.slice(0, 14).trim() : corto, description: `Notas, agenda y avisos de ${c.nombre}.`,
    id: "/app/", start_url: "/app/", scope: "/app/", display: "standalone", lang: "es-CL", background_color: "#f4f5f7", theme_color: "#ffffff",
    icons: [{ src: `/icono/192.png?v=${v}`, sizes: "192x192", type: "image/png", purpose: "any" }, { src: `/icono/512.png?v=${v}`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `/icono/512.png?v=${v}`, sizes: "512x512", type: "image/png", purpose: "maskable" }] };
}
async function iconoApp(db, env, req, tam) {
  const ic = await leerEstado(db, "iconos"), m = ic && /^data:image\/png;base64,(.+)$/.exec(ic["i" + tam] || "");
  if (m) return new Response(Uint8Array.from(atob(m[1]), (x) => x.charCodeAt(0)), { headers: { ...CABECERAS, "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" } });
  // Sin logo: el ícono genérico
  if (env.ASSETS) return env.ASSETS.fetch(new Request(new URL(`/app/icono-${tam}.png`, req.url)));
  return new Response("Sin ícono", { status: 404, headers: CABECERAS });
}

/* ---------- Lo que la intranet necesita saber del colegio al abrir (público, sin datos personales) ---------- */
async function configPublica(db, env) {
  // (es pública: no dice cómo entran los profesores)
  const c = await cargarColegio(db, env), cat = await catalogoPruebas(db), { dosPasos, ...modulos } = c.modulos;
  return { producto: PRODUCTO, nombre: c.nombre, corto: c.corto || c.nombre, color: c.color, logo: c.logo ? "/logo?v=" + (await huellaCorta(c.logo)) : "", encargado: c.encargado, reglamento: c.reglamento,
    modulos, cursos: cat.map((x) => ({ nombre: x.curso, asignaturas: x.asignaturas.map((a) => a.nombre) })) };
}
async function huellaCorta(s) { return hexDe(await crypto.subtle.digest("SHA-256", texto(s))).slice(0, 10); }

/* ---------- Cada minuto: notificaciones de la app; la copia diaria corre de 3 a 6 de la mañana de Chile y la limpieza,
   una vez al día ---------- */
async function tareas(db, cuando) {
  cuando = cuando || Date.now();
  await tareasApp(db, cuando).catch((e) => console.log("app", e && e.message));
  await respaldoDiario(db, cuando).catch((e) => console.log("copia de la noche", e && e.message));
  await atenderPendientes(db, ENV, 6).catch((e) => console.log("drive", e && e.message));
  const t = new Date(cuando), dia = t.toISOString().slice(0, 10), lim = await leerEstado(db, "limpieza").catch(() => null);
  if (t.getUTCHours() >= 9 && (!lim || lim.dia !== dia)) {
    await guardarEstado(db, "limpieza", { dia });
    await db.batch([
      db.prepare("DELETE FROM notif WHERE t < ?").bind(Date.now() - 3 * 864e5),
      db.prepare("DELETE FROM cola_push WHERE t < ?").bind(Date.now() - 3 * 864e5),
      db.prepare("DELETE FROM avisos_eval WHERE t < ?").bind(Date.now() - 3 * 864e5),
      db.prepare("DELETE FROM avisos WHERE t < ?").bind(Date.now() - 730 * 864e5),
      // Los topes de intentos son del día (o de una hora): los de días anteriores ya no cuentan
      db.prepare("DELETE FROM intentos WHERE ip NOT LIKE ? AND hasta < ?").bind("%|" + hoyChile(), Date.now()),
      db.prepare("DELETE FROM historial_docente WHERE t < ?").bind(Date.now() - 120 * 864e5),
      db.prepare("DELETE FROM pines WHERE t < ?").bind(Date.now() - 400 * 864e5),
      db.prepare("DELETE FROM envios_codigo WHERE t < ?").bind(Date.now() - 864e5),
      db.prepare("DELETE FROM codigos WHERE vence < ?").bind(Date.now() - 864e5),
      db.prepare("DELETE FROM registro_admin WHERE t < ?").bind(Date.now() - 730 * 864e5),
      // Fotos que nunca llegaron a subirse, y autorizaciones de imagen de quienes ya no están en el colegio
      db.prepare("DELETE FROM noticias_fotos WHERE drive = '' AND t < ?").bind(Date.now() - 2 * 864e5),
      db.prepare("DELETE FROM autorizacion_imagen WHERE t < ? AND rut NOT IN (SELECT rut FROM estudiantes)").bind(Date.now() - 730 * 864e5),
    ]).catch((e) => console.log("limpieza", e && e.message));
  }
}

const RUTAS_SUSPENDIDO = ["/curso/codigo", "/curso/verificar", "/curso/entrar", "/curso/clave", "/curso/pin/entrar", "/curso/yo", "/colegio/confirmar", "/colegio/datos", "/colegio/respaldo", "/colegio/registro"];
// Las mismas de publico/_headers (ese archivo vale solo para los archivos fijos, no para lo que responde el servidor)
const CABECERAS = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow", "X-Frame-Options": "DENY", "Strict-Transport-Security": "max-age=31536000" };
export default {
  async fetch(req, env, ctx) {
    ENV = env;
    const url = new URL(req.url);
    // Solo la propia página usa el servidor: no se responde a otros sitios
    const o = req.headers.get("Origin");
    if (req.method === "POST" && o && o !== url.origin && !(env.ORIGEN_PRUEBAS && o === env.ORIGEN_PRUEBAS)) return respuesta({ error: "Origen no permitido" }, "", 403);
    const origen = o && env.ORIGEN_PRUEBAS && o === env.ORIGEN_PRUEBAS ? o : "";
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: origen ? { "Access-Control-Allow-Origin": origen, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type, Authorization", Vary: "Origin" } : {} });
    const icono = /^\/icono\/(180|192|512)\.png$/.exec(url.pathname);
    const archivo = url.pathname.startsWith("/archivo/"), foto = url.pathname.startsWith("/foto/"), noticias = url.pathname === "/noticias" || url.pathname.startsWith("/noticias/");
    const api = ["/config", "/logo", "/estado", "/app/manifest.webmanifest"].includes(url.pathname) || !!icono || archivo || foto || noticias || /^\/(curso|colegio|panel|familia|direccion|push)\//.test(url.pathname);
    if (!api) {
      if (env.ASSETS) return env.ASSETS.fetch(req);
      return new Response("No encontrado", { status: 404 });
    }
    if (!env.DB) return respuesta({ error: "Falta enlazar la base de datos D1 con el nombre DB." }, origen, 500);
    const db = env.DB;
    try {
      await preparar(db, env);
      await cargarAjustes(db);
      if (url.pathname === "/estado") {
        const mo = (await cargarColegio(db, env)).modulos;
        return respuesta({ ok: true, version: VERSION, llave: await estadoLlave(db), suspendido: env.SUSPENDIDO === "1", correo: !!(env.CORREO_URL && env.CORREO_CLAVE), admin: !!(await db.prepare("SELECT 1 FROM profesores WHERE admin = 1 LIMIT 1").first()),
          app: !!mo.app, plan: conApp(env) ? "completo" : "intranet", materiales: !!mo.materiales, noticias: !!mo.noticias, drive: (await confDrive(db, env)) ? ((await leerEstado(db, "drive_error")) ? "error" : true) : false, copias: await estadoCopias(db) }, origen);
      }
      if (url.pathname === "/app/manifest.webmanifest") return new Response(JSON.stringify(await manifiestoApp(db, env)), { headers: { ...CABECERAS, "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "no-cache" } });
      if (icono) return iconoApp(db, env, req, icono[1]);
      if (url.pathname === "/push/clave") return respuesta({ clave: (await llavesPush(db)).publica }, origen);
      if (url.pathname === "/config") return respuesta(await configPublica(db, env), origen);
      if (url.pathname === "/logo") {
        const c = await cargarColegio(db, env), m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(c.logo || "");
        if (!m) return new Response("Sin logo", { status: 404, headers: CABECERAS });
        return new Response(Uint8Array.from(atob(m[2]), (x) => x.charCodeAt(0)), { headers: { ...CABECERAS, "Content-Type": m[1], "Cache-Control": "public, max-age=86400" } });
      }
      if (archivo) return await abrirArchivo(db, env, req, url);
      if (foto) return await abrirFoto(db, env, req, url, ctx);
      if (noticias) return await paginaNoticias(db, env, req, url, ctx);
      if (req.method !== "POST") return respuesta({ error: "Usa POST." }, origen, 405);
      // Servicio suspendido (variable SUSPENDIDO = "1"): solo se puede entrar y descargar el respaldo del colegio
      if (env.SUSPENDIDO === "1" && !RUTAS_SUSPENDIDO.includes(url.pathname))
        return respuesta({ error: url.pathname.startsWith("/familia/") || url.pathname.startsWith("/push/") ? "La app del colegio no está disponible por ahora." : "La intranet de tu colegio está suspendida. La administración del colegio puede descargar el respaldo de sus datos en «Administración del colegio» › «Respaldo».", suspendida: true }, origen, 503);
      let r;
      HAY_ENVIOS = false;
      // Lo que viene en la llamada, con tope de tamaño (los archivos van aparte: pasan derecho a Drive)
      const archivoSube = url.pathname === "/curso/materiales/subir" || url.pathname === "/curso/noticias/subir";
      const d = archivoSube ? null : await leerJson(req, url.pathname.startsWith("/colegio/") ? 12e6 : 3e6);
      if (!archivoSube && !d) return respuesta({ error: "Eso es demasiado grande. Envíalo por partes." }, origen, 413);
      if (url.pathname === "/curso/materiales/subir") r = await subirMaterial(db, env, req);
      else if (url.pathname === "/curso/noticias/subir") r = await subirFoto(db, env, req);
      else if (url.pathname.startsWith("/curso/")) r = await rutaCurso(db, env, req, url, d);
      else if (url.pathname.startsWith("/familia/")) r = await rutaFamilia(db, env, req, url, d);
      else if (url.pathname.startsWith("/direccion/")) r = await rutaDireccion(db, url, d);
      else if (url.pathname === "/push/mensajes") r = await mensajesPush(db, d);
      else if (url.pathname.startsWith("/colegio/")) r = await adminColegio(db, env, req, url, d);
      else if (url.pathname === "/panel/materiales" || url.pathname.startsWith("/panel/materiales/")) r = await panelMateriales(db, env, url, d);
      else if (url.pathname === "/panel/evaluaciones" || url.pathname.startsWith("/panel/evaluaciones/")) {
        // «Notas de todos los cursos»: la sesión de una cuenta con «Administración»
        const m = /^Sesion\s+(.+)$/.exec(req.headers.get("Authorization") || "");
        const q = m ? await quienCurso(db, m[1]) : null;
        if (!q) r = { error: "La sesión venció. Vuelve a entrar a la intranet.", estado: 401, salir: true };
        else if (!q.profe.admin) r = { error: "Solo para cuentas con «Administración».", estado: 403 };
        else if (faltaConfirmar(q)) r = PIDE_CLAVE;
        else if (!(await moduloActivo(db, "notas"))) r = { error: "Las notas no están activas en tu colegio.", estado: 403, apagada: true };
        else r = await evaluacionesPanel(db, url.pathname, d);
      } else r = { error: "No encontrado", estado: 404 };
      // Avisos recién dejados en la cola (un aviso del colegio, una fecha nueva, una falta grave): salen después de responder
      if (HAY_ENVIOS && ctx && ctx.waitUntil) { HAY_ENVIOS = false; ctx.waitUntil(vaciarCola(db, 100).catch(() => 0)); }
      if (r instanceof Response) return r;
      const { estado, ...datos } = r || {};
      return respuesta(datos, origen, estado || 200);
    } catch (e) {
      console.log("error", url.pathname, e && e.stack);
      return respuesta({ error: "Algo falló en el servidor. Inténtalo de nuevo." }, origen, 500);
    }
  },
  async scheduled(evento, env, ctx) {
    if (!env.DB) return;
    ENV = env;
    ctx.waitUntil((async () => { await preparar(env.DB, env); await cargarAjustes(env.DB); await tareas(env.DB, evento.scheduledTime); })());
  },
};
