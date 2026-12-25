/* App del colegio (/app/)
   - Familias y estudiantes: entran con el RUT del estudiante y el código de la hoja que entrega el colegio. Ven las notas
     (con promedios por semestre y del año), la agenda del curso, los avisos del colegio y, si el colegio lo activa, las
     noticias, las anotaciones y los materiales de estudio que suben los profesores. Pueden tener varios estudiantes
     (hermanos) en la misma app y activar avisos al celular.
   - Equipo del colegio (directivos y profesores jefe): entran con su cuenta de la intranet. Los directivos ven el
     resumen de cada curso; los directivos y los profesores jefe publican avisos a las familias.
   Lo que se guarda en el equipo: las sesiones de cada estudiante (no el RUT ni el código) y lo último que se vio, para
   abrir rápido y sin conexión. «Salir» lo borra todo. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const leer = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const guardar = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };
  const leerJSON = (k, def) => { try { const v = JSON.parse(leer(k)); return v == null ? def : v; } catch (e) { return def; } };
  const K_EST = "idoc-app-estudiantes", K_ACT = "idoc-app-activo", K_EQ = "idoc-app-equipo", K_MODO = "idoc-app-modo", K_VISTO = "idoc-app-visto", K_CACHE = "idoc-app-datos", K_SYNC = "idoc-app-push", K_NOT = "idoc-app-noticias";
  // La sesión de la intranet (si el profesor ya entró ahí en este equipo, no tiene que volver a entrar)
  const K_INTRANET = "idoc-intranet";
  // Comprobantes de que en este equipo ya se confirmó con un código al correo (los mismos de la intranet)
  const K_EQUIPOS = "idoc-equipos";
  const leerEquipos = () => { const l = leerJSON(K_EQUIPOS, []); return Array.isArray(l) ? l.filter((x) => typeof x === "string") : []; };

  let C = null;                 // datos del colegio (/config)
  let estudiantes = leerJSON(K_EST, []).filter((e) => e && e.sesion);
  let activo = Math.max(0, Math.min(+leer(K_ACT) || 0, estudiantes.length - 1));
  let D = null;                 // lo del estudiante elegido
  const st = { vista: "", sem: "", entrar: "familia", msg: null, error: "", cargando: false, hoja: false, salir: false, push: null, instalar: null, ocupado: false,
    mat: { abiertas: {}, desde: {} },
    eq: { sesion: "", inicio: null, vista: "", resumen: null, sem: "", curso: null, cursoSel: "", avisos: null, form: null, error: "" } };

  /* ---------- Utilidades ---------- */
  async function api(ruta, body) {
    let r;
    try { r = await fetch(ruta, { method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, cache: "no-store" }); }
    catch (e) { const err = new Error("Sin conexión. Revisa tu internet e inténtalo de nuevo."); err.red = true; throw err; }
    let j = {};
    try { j = await r.json(); } catch (e) { j = {}; }
    if (!r.ok) { const err = new Error(j.error || "Algo falló. Inténtalo de nuevo."); Object.assign(err, j, { status: r.status }); throw err; }
    return j;
  }
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const MESES_C = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const DIAS_C = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  const fechaUTC = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const diasEntre = (a, b) => Math.round((fechaUTC(b) - fechaUTC(a)) / 864e5);
  const fechaLarga = (s) => { const f = fechaUTC(s); return `${DIAS[f.getUTCDay()]} ${f.getUTCDate()} de ${MESES[f.getUTCMonth()]}`; };
  const fechaCorta = (s) => { const f = fechaUTC(s); return `${f.getUTCDate()} ${MESES_C[f.getUTCMonth()]}`; };
  const cuando = (t) => { const d = new Date(t), hoy = new Date(); const mismo = d.toDateString() === hoy.toDateString();
    return mismo ? `hoy, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : `${d.getDate()} de ${MESES[d.getMonth()]}${d.getFullYear() !== hoy.getFullYear() ? ` de ${d.getFullYear()}` : ""}`; };
  const coma = (n) => (typeof n === "number" ? n.toFixed(1).replace(".", ",") : "–");
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const iniciales = (n) => String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  const claveEst = (e) => (e ? `${e.nombre}|${e.curso}` : "");
  const guardarEstudiantes = () => { guardar(K_EST, JSON.stringify(estudiantes)); guardar(K_ACT, String(activo)); };
  const ICO = {
    inicio: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-6h4v6"/>',
    notas: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 16v-5"/><path d="M12 16V8"/><path d="M16 16v-3"/>',
    agenda: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17"/><path d="M8 3v4M16 3v4"/>',
    avisos: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    noticias: '<path d="M7 4h13v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9h4"/><path d="M7 4v14a2 2 0 0 1-2 2"/><path d="M11 8h5v4h-5zM11 16h5"/>',
    materiales: '<path d="M12 6.5C10 5 7.5 4.5 4 4.5v13.5c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4.5c-3.5 0-6 .5-8 2z"/><path d="M12 6.5V20"/>',
    anotaciones: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h7M9 17h5"/>',
    resumen: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    mas: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICO[k]}</svg>`;
  const msgHtml = () => (st.msg ? `<div class="ap-msg ap-msg--${st.msg.tipo === "ok" ? "ok" : "error"}" role="${st.msg.tipo === "ok" ? "status" : "alert"}">${esc(st.msg.texto)}</div>` : "");

  /* ---------- El colegio: nombre, logo y color ---------- */
  function aplicarColegio() {
    if (!C) return;
    document.title = C.corto || C.nombre || "App del colegio";
    $("apColegio").textContent = C.nombre || "App del colegio";
    if (C.logo) $("apLogo").src = C.logo;
    window.COLOR.poner(C.color);
  }
  const appActiva = () => !!(C && C.modulos && C.modulos.app);

  /* ---------- Notificaciones al celular ---------- */
  const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const instalada = () => (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  // «Apellido Apellido, Nombres» → «Nombres Apellido Apellido»
  const nombreLeible = (n) => { const c = String(n || "").split(","); return c.length === 2 ? `${c[1].trim()} ${c[0].trim()}` : String(n || ""); };
  const soportaPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const conTiempo = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), ms))]);
  let pushListo = null; // la revisión que se hace al abrir: la app se muestra sin esperarla
  async function revisarPush() {
    if (!soportaPush()) { st.push = { soporta: false }; return; }
    try {
      const reg = await conTiempo(navigator.serviceWorker.ready, 4000);
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      st.push = { soporta: true, permiso: Notification.permission, activa: !!sub && Notification.permission === "granted", endpoint: sub ? sub.endpoint : "" };
    } catch (e) { st.push = { soporta: true, permiso: Notification.permission, activa: false }; }
  }
  const bytesDe = (b64) => { const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
  async function activarPush() {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error(perm === "denied" ? "Los avisos quedaron bloqueados. Para activarlos, permítelos en los ajustes del navegador para este sitio." : "No se activaron los avisos.");
    const reg = await conTiempo(navigator.serviceWorker.ready, 8000);
    if (!reg) throw new Error("La app todavía se está instalando. Espera unos segundos e inténtalo de nuevo.");
    const { clave } = await api("/push/clave");
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesDe(clave) });
    await api("/familia/push", { endpoint: sub.endpoint, sesiones: estudiantes.map((e) => e.sesion) });
    guardar(K_SYNC, String(Date.now()));
    await revisarPush();
  }
  async function desactivarPush() {
    const reg = await conTiempo(navigator.serviceWorker.ready, 4000);
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) { await api("/familia/push", { endpoint: sub.endpoint, quitar: true }).catch(() => null); await sub.unsubscribe().catch(() => null); }
    guardar(K_SYNC, null);
    await revisarPush();
  }
  // Una vez al día (y al agregar o quitar un estudiante) el servidor vuelve a saber qué estudiantes tiene este celular
  async function sincronizarPush(forzar) {
    await pushListo;
    if (!st.push || !st.push.activa || !st.push.endpoint || !estudiantes.length) return;
    if (!forzar && Date.now() - (+leer(K_SYNC) || 0) < 864e5) return;
    try { await api("/familia/push", { endpoint: st.push.endpoint, sesiones: estudiantes.map((e) => e.sesion) }); guardar(K_SYNC, String(Date.now())); } catch (e) { /* se intenta otro día */ }
  }

  /* ---------- Entrar ---------- */
  function sesionEquipo() { return leer(K_EQ) || leer(K_INTRANET) || ""; }
  function pintarEntrar() {
    document.body.classList.remove("con-tabs");
    $("apTabs").hidden = true; $("apHijos").hidden = true; $("apAjustes").hidden = !estudiantes.length;
    $("apQuien").textContent = "";
    const familia = st.entrar !== "equipo", nombre = C ? C.nombre : "el colegio";
    const logo = C && C.logo ? `<img class="ap-entrar__logo" src="${esc(C.logo)}" alt="">` : "";
    const yaEquipo = !!sesionEquipo();
    $("app").className = "ap-contenido";
    $("app").innerHTML = `<div class="ap-entrar">
      <div class="ap-entrar__cab">${logo}<h1 class="ap-h1">${familia ? (estudiantes.length ? "Agregar otro estudiante" : `Bienvenidos a la app de ${esc(nombre)}`) : "Equipo del colegio"}</h1>
        <p class="ap-sub">${familia ? "Notas, agenda y avisos del colegio en tu celular." : "Para directivos y profesores jefe: resumen de los cursos y avisos a las familias."}</p></div>
      ${msgHtml()}
      ${familia ? (appActiva() ? `<form class="ap-tarjeta" id="apFormFamilia" autocomplete="off" novalidate>
          <label class="ap-campo"><span>RUT del estudiante</span><input class="ap-input" name="rut" inputmode="text" autocomplete="off" placeholder="12.345.678-5" required></label>
          <label class="ap-campo"><span>Código de acceso</span><input class="ap-input ap-input--codigo" name="codigo" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="ABCD-EF23" required>
            <small>Está en la hoja que entregó el colegio (hay un código para el apoderado y otro para el estudiante). Si no la tienes, pídela al profesor jefe.</small></label>
          <button class="ap-btn ap-btn--ancho" type="submit"${st.ocupado ? " disabled" : ""}>${st.ocupado ? "Entrando…" : "Entrar"}</button>
        </form>` : `<div class="ap-tarjeta ap-tarjeta--aviso"><strong>La app para las familias aún no está activa en ${esc(nombre)}.</strong><p>Cuando el colegio la active, entrarás aquí con el RUT del estudiante y tu código.</p></div>`)
        : st.codigoDe ? `<form class="ap-tarjeta" id="apFormCodigo" novalidate>
          <p>Es la primera vez que entras en este equipo. Te enviamos un código de 6 números a <strong>${esc(st.codigoDe.oculto)}</strong>. Si no llega, revisa la carpeta de spam.</p>
          <label class="ap-campo"><span>Código</span><input class="ap-input ap-input--codigo" name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label>
          <button class="ap-btn ap-btn--ancho" type="submit"${st.ocupado ? " disabled" : ""}>${st.ocupado ? "Entrando…" : "Entrar"}</button>
          <p class="ap-ayuda"><button type="button" class="ap-link" data-a="eq-otra">Volver</button></p>
        </form>` : `<form class="ap-tarjeta" id="apFormEquipo" novalidate>
          ${yaEquipo ? `<p>Ya entraste a la intranet en este equipo.</p><button class="ap-btn ap-btn--ancho" type="button" data-a="eq-seguir">Seguir con mi cuenta</button><p class="ap-ayuda">O entra con otra cuenta:</p>` : ""}
          <label class="ap-campo"><span>Correo</span><input class="ap-input" name="correo" type="email" autocomplete="username" required></label>
          <label class="ap-campo"><span>Contraseña</span><input class="ap-input" name="clave" type="password" autocomplete="current-password" required></label>
          <button class="ap-btn ap-btn--ancho" type="submit"${st.ocupado ? " disabled" : ""}>${st.ocupado ? "Entrando…" : "Entrar"}</button>
          <p class="ap-ayuda">¿Primera vez o no recuerdas tu contraseña? Créala en la <a href="/intranet/">intranet docente</a> («Primera vez u olvidé mi contraseña») y vuelve aquí.</p>
        </form>`}
      <p class="ap-entrar__pie">${familia ? (estudiantes.length ? '<button type="button" class="ap-link" data-a="volver-familia">Volver</button> · ' : "") + '¿Trabajas en el colegio? <button type="button" class="ap-link" data-a="entrar-equipo">Entra aquí</button>'
        : `<button type="button" class="ap-link" data-a="entrar-familia">${estudiantes.length ? "Volver a la app de la familia" : "Soy apoderado o estudiante"}</button>`}</p>
    </div>`;
  }
  async function entrarFamilia(f) {
    const rut = f.rut.value.trim(), codigo = f.codigo.value.trim();
    if (!rut || !codigo) { st.msg = { texto: "Escribe el RUT del estudiante y el código.", tipo: "error" }; pintarEntrar(); return; }
    st.ocupado = true; st.msg = null; pintarEntrar();
    try {
      const j = await api("/familia/entrar", { rut, codigo });
      const nuevo = { sesion: j.sesion, nombre: j.estudiante.nombre, corto: j.estudiante.corto, curso: j.estudiante.curso, rol: j.rol };
      const i = estudiantes.findIndex((e) => claveEst(e) === claveEst(nuevo) && e.rol === nuevo.rol);
      if (i >= 0) estudiantes[i] = nuevo; else estudiantes.push(nuevo);
      activo = i >= 0 ? i : estudiantes.length - 1;
      guardarEstudiantes();
      st.ocupado = false; st.entrar = "familia"; st.vista = "inicio"; D = null;
      st.msg = { texto: j.rol === "est" ? `Listo, ${j.estudiante.corto || j.estudiante.nombre}: ya estás en la app.` : `Listo: entraste como apoderado/a de ${j.estudiante.corto || j.estudiante.nombre}.`, tipo: "ok" };
      await abrirFamilia();
      sincronizarPush(true);
    } catch (e) { st.ocupado = false; st.msg = { texto: e.message, tipo: "error" }; pintarEntrar(); const x = document.querySelector("#apFormFamilia [name=rut]"); if (x) x.value = rut; }
  }
  async function entrarEquipo(f) {
    const correo = f.correo.value.trim(), clave = f.clave.value;
    if (!correo || !clave) { st.msg = { texto: "Escribe tu correo y tu contraseña.", tipo: "error" }; pintarEntrar(); return; }
    st.ocupado = true; st.msg = null; pintarEntrar();
    try {
      const j = await api("/curso/entrar", { correo, clave, equipos: leerEquipos() }).catch((e) => { if (e.pideCodigo) return { pideCodigo: true, correo: e.correo, aviso: e.message }; throw e; });
      if (j.pideCodigo) { st.ocupado = false; st.codigoDe = { correo, oculto: j.correo || correo }; st.msg = j.aviso ? { texto: j.aviso, tipo: "error" } : null; pintarEntrar(); return; }
      guardar(K_EQ, j.sesion); st.ocupado = false; st.msg = null;
      await abrirEquipo(j.sesion);
    } catch (e) { st.ocupado = false; st.msg = { texto: e.message, tipo: "error" }; pintarEntrar(); }
  }
  async function entrarConCodigo(f) {
    const codigo = f.codigo.value.replace(/\D/g, "");
    if (codigo.length !== 6) { st.msg = { texto: "El código tiene 6 números.", tipo: "error" }; pintarEntrar(); return; }
    st.ocupado = true; st.msg = null; pintarEntrar();
    try {
      const j = await api("/curso/verificar", { quien: "profe", id: st.codigoDe.correo, codigo });
      if (j.equipo) guardar(K_EQUIPOS, JSON.stringify([j.equipo, ...leerEquipos()].slice(0, 12)));
      guardar(K_EQ, j.sesion); st.ocupado = false; st.codigoDe = null;
      await abrirEquipo(j.sesion);
    } catch (e) { st.ocupado = false; st.msg = { texto: e.message, tipo: "error" }; pintarEntrar(); }
  }

  /* ---------- Familia ---------- */
  function vistasFamilia() {
    const v = (D && D.ver) || {};
    return [["inicio", "Inicio"], ...(v.notas ? [["notas", "Notas"]] : []), ...(v.agenda ? [["agenda", "Agenda"]] : []), ["avisos", "Avisos"], ...(v.noticias ? [["noticias", "Noticias"]] : []), ...(v.materiales ? [["materiales", "Materiales"]] : []), ...(v.anotaciones ? [["anotaciones", "Anotaciones"]] : [])];
  }
  const visto = () => leerJSON(K_VISTO, {})[claveEst(estudiantes[activo])] || {};
  function marcarVisto(k, t) {
    const o = leerJSON(K_VISTO, {}), c = claveEst(estudiantes[activo]);
    o[c] = { ...(o[c] || {}), [k]: Math.max(t || 0, (o[c] || {})[k] || 0) };
    guardar(K_VISTO, JSON.stringify(o));
  }
  const todasLasNotas = () => (D && D.notas ? D.notas.asignaturas.flatMap((a) => a.evaluaciones.map((x) => ({ ...x, asig: a.nombre }))) : []);
  function nuevas() {
    const v = visto(), notas = todasLasNotas(), avisos = (D && D.avisos) || [];
    return { notas: v.n ? notas.filter((x) => x.t > v.n).length : 0, avisos: v.a ? avisos.filter((x) => x.t > v.a).length : 0, noticias: v.no ? noticias().filter((x) => x.t > v.no).length : 0, materiales: matNuevos().length, v };
  }
  async function abrirFamilia() {
    guardar(K_MODO, "familia");
    if (!estudiantes.length) { st.entrar = "familia"; pintarEntrar(); return; }
    activo = Math.max(0, Math.min(activo, estudiantes.length - 1));
    const cache = leerJSON(K_CACHE, {})[claveEst(estudiantes[activo])];
    D = cache || null;
    if (!st.vista || !vistasFamilia().some(([k]) => k === st.vista)) st.vista = (location.hash.slice(1) || "inicio");
    pintarFamilia();
    await cargarEstudiante();
    // Si se abrió desde una notificación y la sección recién aparece al llegar los datos, se va a ella
    const pedida = location.hash.slice(1);
    if (D && st.vista === "inicio" && vistasFamilia().some(([k]) => k === pedida)) st.vista = pedida;
    pintarFamilia();
  }
  async function cargarEstudiante() {
    const e = estudiantes[activo];
    if (!e) return;
    st.cargando = true;
    try {
      const j = await api("/familia/estudiante", { sesion: e.sesion });
      if (j.nuevaSesion) { e.sesion = j.nuevaSesion; delete j.nuevaSesion; }
      Object.assign(e, { nombre: j.estudiante.nombre, corto: j.estudiante.corto, curso: j.estudiante.curso, rol: j.rol });
      guardarEstudiantes();
      D = j; st.error = "";
      const cache = leerJSON(K_CACHE, {}); cache[claveEst(e)] = j;
      // Solo lo de los estudiantes que siguen en la app
      Object.keys(cache).forEach((k) => { if (!estudiantes.some((x) => claveEst(x) === k)) delete cache[k]; });
      guardar(K_CACHE, JSON.stringify(cache));
      // Primera vez: lo que ya había no se marca como nuevo
      const v = visto();
      if (!v.n) marcarVisto("n", Math.max(0, ...todasLasNotas().map((x) => x.t)) || 1);
      if (!v.a) marcarVisto("a", Math.max(0, ...(j.avisos || []).map((x) => x.t)) || 1);
      if (!v.m && j.materiales) marcarVisto("m", Date.now() - 7 * 864e5); // en los materiales y las noticias, nuevo es lo de la última semana
      if (!v.no && j.noticias) marcarVisto("no", Date.now() - 7 * 864e5);
    } catch (err) {
      if (err.salir) {
        st.msg = { texto: `El acceso de ${e.corto || e.nombre} ya no sirve: el colegio cambió el código. Entra de nuevo con el código nuevo.`, tipo: "error" };
        quitarEstudiante(activo, true);
        if (!estudiantes.length) { st.entrar = "familia"; pintarEntrar(); }
        return;
      }
      if (err.apagada) { C = C || {}; C.modulos = { ...(C.modulos || {}), app: false }; st.entrar = "familia"; pintarEntrar(); return; }
      st.error = err.message;
    } finally { st.cargando = false; }
  }
  function quitarEstudiante(i, silencioso) {
    const e = estudiantes[i];
    if (!e) return;
    const cache = leerJSON(K_CACHE, {}); delete cache[claveEst(e)]; guardar(K_CACHE, JSON.stringify(cache));
    estudiantes.splice(i, 1);
    activo = Math.max(0, Math.min(activo, estudiantes.length - 1));
    guardarEstudiantes(); D = null;
    Promise.resolve(pushListo).then(() => { if (st.push && st.push.activa) { if (estudiantes.length) sincronizarPush(true); else desactivarPush(); } });
    if (!silencioso && estudiantes.length) abrirFamilia();
  }
  function pintarHijos() {
    const h = $("apHijos");
    if (estudiantes.length < 2) { h.hidden = true; return; }
    h.hidden = false;
    h.innerHTML = estudiantes.map((e, i) => `<button type="button" class="ap-hijo" data-a="hijo" data-i="${i}" aria-pressed="${i === activo}">${esc(e.corto || e.nombre)}<small>${esc(e.curso)}</small></button>`).join("")
      + '<button type="button" class="ap-hijo ap-hijo--mas" data-a="agregar">+ Agregar</button>';
  }
  function pintarTabs(lista, actual) {
    const t = $("apTabs"), nv = D ? nuevas() : {};
    t.hidden = false; document.body.classList.add("con-tabs");
    t.classList.toggle("ap-tabs--muchas", lista.length > 5);
    t.innerHTML = lista.map(([k, n]) => { const punto = (k !== "inicio" && nv[k]) || 0;
      return `<button type="button" class="ap-tab" data-a="ir" data-v="${k}"${k === actual ? ' aria-current="page"' : ""}>${svg(k)}<span>${n}</span>${punto ? `<span class="ap-tab__punto" aria-label="${punto} sin ver">${punto > 99 ? "99+" : punto}</span>` : ""}</button>`; }).join("");
  }
  function pintarFamilia() {
    const e = estudiantes[activo];
    if (!e) { pintarEntrar(); return; }
    $("apAjustes").hidden = false;
    $("apQuien").textContent = `${e.corto || e.nombre} · ${e.curso}`;
    pintarHijos();
    const vistas = vistasFamilia();
    if (!vistas.some(([k]) => k === st.vista)) st.vista = "inicio";
    pintarTabs(vistas, st.vista);
    const c = $("app");
    c.className = "ap-contenido";
    if (!D) { c.innerHTML = msgHtml() + (st.error ? `<div class="ap-tarjeta ap-tarjeta--error"><strong>No se pudo abrir.</strong><p>${esc(st.error)}</p><button class="ap-btn ap-btn--suave ap-btn--chico" type="button" data-a="recargar">Reintentar</button></div>` : '<p class="ap-cargando">Cargando…</p>'); return; }
    const aviso = st.error ? `<div class="ap-tarjeta ap-tarjeta--aviso"><strong>Estás viendo lo último que se cargó.</strong><p>${esc(st.error)}</p></div>` : "";
    const vista = { inicio: vInicio, notas: vNotas, agenda: vAgenda, avisos: vAvisos, noticias: vNoticias, materiales: vMateriales, anotaciones: vAnotaciones }[st.vista] || vInicio;
    c.innerHTML = msgHtml() + aviso + vista();
    if (st.vista === "notas" && D.notas) marcarVisto("n", Math.max(0, ...todasLasNotas().map((x) => x.t)));
    if (st.vista === "avisos") marcarVisto("a", Math.max(0, ...(D.avisos || []).map((x) => x.t)));
    if (st.vista === "noticias") marcarVisto("no", Math.max(0, ...noticias().map((x) => x.t)));
    alistarNoticias();
  }

  // Promedios como en la intranet: proceso y producto con su peso si hay de los dos; si no, el de todas las notas
  const r1 = (x) => Math.round(x * 10 + 1e-9) / 10;
  const promDe = (l) => { const v = l.map((x) => parseFloat(x.nota)).filter((n) => !isNaN(n)); return v.length ? r1(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  function promSemestre(evs) {
    const w = ((D.notas && D.notas.pesoProceso) || 40) / 100;
    const pr = evs.filter((x) => x.grupo === "proceso"), po = evs.filter((x) => x.grupo === "producto");
    if (pr.length && po.length) { const a = promDe(pr), b = promDe(po); if (a != null && b != null) return r1(w * a + (1 - w) * b); }
    return promDe(evs);
  }
  // Final del año: (1° + 2°) ÷ 2 a una décima; con un solo semestre, esa nota
  const finalAnio = (a, b) => { const v = [a, b].filter((n) => typeof n === "number").map((n) => Math.round(n * 10)); return v.length ? Math.floor(v.reduce((x, y) => x + y, 0) / v.length + 0.5 + 1e-9) / 10 : null; };
  const notaChip = (n, extra) => `<span class="ap-nota${typeof n === "number" && n < 4 ? " is-bajo" : ""}${n == null ? " ap-nota--vacia" : ""}"${extra || ""}>${coma(n)}</span>`;
  const TIPOS_F = { prueba: "Prueba", trabajo: "Entrega", salida: "Salida", reunion: "Reunión", actividad: "Actividad", otro: "Otro" };
  const GRAV = { leve: "Falta leve", grave: "Falta grave", gravisima: "Falta gravísima" };

  function cardPush() {
    const p = st.push;
    if (!p || (p.activa)) return "";
    if (esIOS() && !instalada()) return `<div class="ap-tarjeta ap-tarjeta--suave ap-noprint"><strong>Recibe avisos en tu iPhone</strong>
      <p>Para que te lleguen las notas nuevas, las fechas de pruebas y los avisos del colegio, primero agrega la app a tu pantalla de inicio:</p>
      <ol class="ap-pasos"><li>Toca el botón <strong>Compartir</strong> (el cuadrado con una flecha).</li><li>Elige <strong>Agregar a pantalla de inicio</strong>.</li><li>Abre la app desde el nuevo ícono y toca <strong>Activar avisos</strong>.</li></ol></div>`;
    if (!p.soporta) return "";
    if (p.permiso === "denied") return `<div class="ap-tarjeta ap-tarjeta--aviso ap-noprint"><strong>Los avisos están bloqueados en este navegador.</strong><p>Para recibirlos, permite las notificaciones de este sitio en los ajustes del navegador y vuelve a abrir la app.</p></div>`;
    return `<div class="ap-tarjeta ap-tarjeta--suave ap-noprint"><strong>Activa los avisos en este celular</strong><p>Te avisamos cuando haya notas nuevas (sin la nota), fechas de pruebas y avisos del colegio.</p>
      <button class="ap-btn ap-btn--chico" type="button" data-a="push-activar"${st.ocupado ? " disabled" : ""}>Activar avisos</button></div>`;
  }
  function cardInstalar() {
    if (!st.instalar || instalada()) return "";
    return `<div class="ap-tarjeta ap-noprint"><div class="ap-cab"><div><strong>Instala la app</strong><p class="ap-ayuda">Queda como un ícono en tu celular, sin ocupar espacio.</p></div>
      <button class="ap-btn ap-btn--suave ap-btn--chico" type="button" data-a="instalar">Instalar</button></div></div>`;
  }
  function vInicio() {
    const e = estudiantes[activo], v = visto(), hoy = D.hoy;
    const notas = todasLasNotas().sort((a, b) => b.t - a.t).slice(0, 5);
    const prox = (D.agenda || []).filter((f) => (f.fin || f.fecha) >= hoy).slice(0, 3);
    const avisos = (D.avisos || []).slice(0, 2), mats = matNuevos(), nots = noticias().slice(0, 2);
    return `<section class="ap-tarjeta"><div class="ap-hola"><span class="ap-avatar" aria-hidden="true">${esc(iniciales(e.corto || e.nombre))}</span>
        <div><h1 class="ap-h2">${esc(nombreLeible(D.estudiante.nombre))}</h1><p class="ap-sub">${esc(D.estudiante.curso)}${D.jefe ? ` · Profesor/a jefe: ${esc(D.jefe)}` : ""}</p>
        <p class="ap-ayuda">${D.rol === "est" ? "Entraste como estudiante" : "Entraste como apoderado/a"}</p></div></div></section>
      ${cardPush()}${cardInstalar()}
      ${avisos.length ? `<section class="ap-tarjeta"><div class="ap-cab"><h2 class="ap-h2">Avisos del colegio</h2><button class="ap-link" type="button" data-a="ir" data-v="avisos">Ver todos</button></div>
        <ul class="ap-lista">${avisos.map((a) => `<li><div class="ap-lista__txt"><strong>${a.nivel !== "info" ? `<span class="ap-etq ap-etq--${esc(a.nivel)}">${a.nivel === "urgente" ? "Urgente" : "Importante"}</span>` : ""}${esc(a.titulo)}${v.a && a.t > v.a ? '<span class="ap-nuevo">Nuevo</span>' : ""}</strong>
          <small>${esc(a.de ? a.de + " · " : "")}${esc(cuando(a.t))}</small></div></li>`).join("")}</ul></section>` : ""}
      ${nots.length ? `<section class="ap-tarjeta"><div class="ap-cab"><h2 class="ap-h2">Noticias</h2><button class="ap-link" type="button" data-a="ir" data-v="noticias">Ver todas</button></div>
        <ul class="ap-lista">${nots.map((n) => `<li><button type="button" class="ap-not-mini" data-a="noticia" data-id="${esc(n.id)}">${imagenNot(n, true)}<span class="ap-lista__txt"><strong>${esc(n.titulo)}${v.no && n.t > v.no ? ' <span class="ap-nuevo">Nueva</span>' : ""}</strong><small>${esc(cuando(n.t))}</small></span></button></li>`).join("")}</ul></section>` : ""}
      ${D.ver.notas ? `<section class="ap-tarjeta"><div class="ap-cab"><h2 class="ap-h2">Últimas notas</h2>${notas.length ? '<button class="ap-link" type="button" data-a="ir" data-v="notas">Ver todas</button>' : ""}</div>
        ${notas.length ? `<ul class="ap-lista">${notas.map((x) => `<li><div class="ap-lista__txt"><strong>${esc(x.asig)}${v.n && x.t > v.n ? '<span class="ap-nuevo">Nueva</span>' : ""}</strong><small>${esc(x.titulo)}${x.fecha ? " · " + esc(fechaCorta(x.fecha)) : ""}</small></div>${notaChip(parseFloat(x.nota))}</li>`).join("")}</ul>`
          : '<p class="ap-ayuda">Todavía no hay notas este año.</p>'}</section>` : ""}
      ${D.ver.agenda ? `<section class="ap-tarjeta"><div class="ap-cab"><h2 class="ap-h2">Próximas fechas</h2>${prox.length ? '<button class="ap-link" type="button" data-a="ir" data-v="agenda">Ver agenda</button>' : ""}</div>
        ${prox.length ? `<ul class="ap-lista">${prox.map(itemFecha).join("")}</ul>` : '<p class="ap-ayuda">No hay pruebas ni actividades anotadas por ahora.</p>'}</section>` : ""}
      ${mats.length ? `<section class="ap-tarjeta"><div class="ap-cab"><h2 class="ap-h2">Materiales nuevos</h2><button class="ap-link" type="button" data-a="ir" data-v="materiales">Ver todos</button></div>
        <ul class="ap-lista">${mats.slice(0, 3).map((m) => `<li><div class="ap-lista__txt"><strong>${esc(m.titulo)}</strong><small>${esc(m.asig)} · ${esc(TIPOS_M[m.tipo] || "Material")}</small></div></li>`).join("")}</ul></section>` : ""}`;
  }
  function vNotas() {
    const N = D.notas;
    if (!N) return '<p class="ap-vacio">Las notas no están disponibles.</p>';
    // Parte en el semestre de hoy; si en el 2° aún no hay notas, en el 1°
    const hay = (k) => N.asignaturas.some((a) => a.evaluaciones.some((x) => x.semestre === k));
    const sem = st.sem || (N.semestre === "2" && !hay("2") && hay("1") ? "1" : N.semestre || "1"), v = visto();
    const seg = `<div class="ap-seg" role="group" aria-label="Periodo">${[["1", "1° semestre"], ["2", "2° semestre"], ["t", "Año"]].map(([k, n]) => `<button type="button" data-a="sem" data-v="${k}" aria-pressed="${k === sem}">${n}</button>`).join("")}</div>`;
    const filas = N.asignaturas.map((a) => {
      const e1 = a.evaluaciones.filter((x) => x.semestre === "1"), e2 = a.evaluaciones.filter((x) => x.semestre === "2");
      const p1 = e1.length ? promSemestre(e1) : null, p2 = e2.length ? promSemestre(e2) : null;
      return { a, e1, e2, p1, p2, fin: finalAnio(p1, p2) };
    });
    const visibles = sem === "t" ? filas.filter((f) => f.fin != null) : filas.filter((f) => (sem === "1" ? f.e1 : f.e2).length);
    const valores = visibles.map((f) => (sem === "t" ? f.fin : sem === "1" ? f.p1 : f.p2)).filter((n) => typeof n === "number");
    const general = valores.length ? r1(valores.reduce((x, y) => x + y, 0) / valores.length) : null;
    const w = N.pesoProceso || 40;
    const ev = (x) => `<div class="ap-ev"><div class="ap-ev__txt"><strong>${esc(x.titulo)}${v.n && x.t > v.n ? '<span class="ap-nuevo">Nueva</span>' : ""}</strong>
        <small>${esc(x.tipo)}${x.fecha ? " · " + esc(fechaCorta(x.fecha)) : ""}${x.partes ? ` · proceso ${esc(coma(parseFloat(x.partes[0])))} y producto ${esc(coma(parseFloat(x.partes[1])))}` : ""}</small></div>${notaChip(parseFloat(x.nota))}</div>`;
    const cuerpo = (f) => {
      if (sem === "t") return `<ul class="ap-lista"><li><div class="ap-lista__txt"><strong>1° semestre</strong></div>${notaChip(f.p1)}</li><li><div class="ap-lista__txt"><strong>2° semestre</strong></div>${notaChip(f.p2)}</li>
        <li><div class="ap-lista__txt"><strong>Promedio del año</strong><small>${f.p1 != null && f.p2 != null ? "(1° + 2°) ÷ 2" : "Con un solo semestre, es esa nota"}</small></div>${notaChip(f.fin)}</li></ul>`;
      const evs = sem === "1" ? f.e1 : f.e2, pr = evs.filter((x) => x.grupo === "proceso"), po = evs.filter((x) => x.grupo === "producto"), otras = evs.filter((x) => !x.grupo);
      if (pr.length && po.length) return `<div class="ap-grupo"><div class="ap-grupo__t"><span>Notas de proceso (${w} %)</span><span>${coma(promDe(pr))}</span></div>${pr.map(ev).join("")}</div>
        <div class="ap-grupo"><div class="ap-grupo__t"><span>Notas de producto (${100 - w} %)</span><span>${coma(promDe(po))}</span></div>${po.map(ev).join("")}</div>
        ${otras.length ? `<div class="ap-grupo"><div class="ap-grupo__t"><span>Otras</span></div>${otras.map(ev).join("")}</div>` : ""}`;
      return evs.map(ev).join("");
    };
    const n = (f) => (sem === "t" ? f.e1.length + f.e2.length : (sem === "1" ? f.e1 : f.e2).length);
    return `<div><h1 class="ap-h1">Notas</h1><p class="ap-sub">${esc(D.estudiante.corto || D.estudiante.nombre)} · ${esc(D.estudiante.curso)} · ${esc(D.anio)}</p></div>${seg}
      ${visibles.length ? `<section class="ap-tarjeta ap-prom"><span class="ap-prom__n${typeof general === "number" && general < 4 ? " is-bajo" : ""}">${coma(general)}</span>
          <div><strong>Promedio general${sem === "t" ? " del año" : ""}</strong><p class="ap-ayuda">De ${plural(valores.length, "asignatura", "asignaturas")}.</p></div></section>
        ${visibles.map((f) => { const p = sem === "t" ? f.fin : sem === "1" ? f.p1 : f.p2, nuevasA = v.n ? (sem === "t" ? [...f.e1, ...f.e2] : sem === "1" ? f.e1 : f.e2).filter((x) => x.t > v.n).length : 0;
          return `<details class="ap-asig"><summary><span class="ap-asig__nombre"><strong>${esc(f.a.nombre)}${nuevasA ? '<span class="ap-nuevo">Nueva</span>' : ""}</strong><small>${plural(n(f), "nota", "notas")}</small></span>${notaChip(p)}</summary>
            <div class="ap-asig__cuerpo">${cuerpo(f)}</div></details>`; }).join("")}`
        : `<p class="ap-vacio">${sem === "t" ? "Todavía no hay notas este año." : `Todavía no hay notas del ${sem === "1" ? "primer" : "segundo"} semestre.`}</p>`}
      <p class="ap-ayuda">Los promedios se calculan con las notas que los profesores anotan aquí${N.asignaturas.some((a) => a.evaluaciones.some((x) => x.grupo)) ? ` (proceso ${w} % y producto ${100 - w} %)` : ""}. Son una estimación: las notas oficiales son las que entrega el colegio.</p>`;
  }
  function itemFecha(f) {
    const d = fechaUTC(f.fecha), hoy = f.fecha === D.hoy;
    return `<li><span class="ap-dia${hoy ? " ap-dia--hoy" : ""}"><b>${d.getUTCDate()}</b><small>${hoy ? "hoy" : DIAS_C[d.getUTCDay()]}</small></span>
      <div class="ap-lista__txt"><strong>${esc(f.titulo)}</strong><small><span class="ap-etq ap-etq--${esc(f.tipo)}">${esc(TIPOS_F[f.tipo] || "Otro")}</span>${f.asignatura ? esc(f.asignatura) + " · " : ""}${esc(fechaLarga(f.fecha))}${f.fin ? " al " + esc(fechaCorta(f.fin)) : ""}${f.hora ? ", " + esc(f.hora) : ""}</small>
      ${f.descripcion ? `<small>${esc(f.descripcion)}</small>` : ""}</div></li>`;
  }
  function vAgenda() {
    const hoy = D.hoy, l = (D.agenda || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.hora || "").localeCompare(b.hora || ""));
    const prox = l.filter((f) => (f.fin || f.fecha) >= hoy), pas = l.filter((f) => (f.fin || f.fecha) < hoy).reverse();
    const dow = (fechaUTC(hoy).getUTCDay() + 6) % 7, finSemana = 6 - dow;
    const grupos = [["Hoy", (f) => f.fecha <= hoy], ["Mañana", (f) => diasEntre(hoy, f.fecha) === 1], ["Esta semana", (f) => diasEntre(hoy, f.fecha) <= finSemana], ["Próxima semana", (f) => diasEntre(hoy, f.fecha) <= finSemana + 7], ["Más adelante", () => true]];
    const usados = new Set(), html = grupos.map(([n, fn]) => { const g = prox.filter((f) => !usados.has(f) && fn(f)); g.forEach((f) => usados.add(f));
      return g.length ? `<section class="ap-tarjeta"><h2 class="ap-h2">${n}</h2><ul class="ap-lista">${g.map(itemFecha).join("")}</ul></section>` : ""; }).join("");
    return `<div><h1 class="ap-h1">Agenda</h1><p class="ap-sub">Pruebas, entregas y actividades de ${esc(D.estudiante.curso)}.</p></div>
      ${html || '<p class="ap-vacio">No hay pruebas ni actividades anotadas por ahora.</p>'}
      ${pas.length ? `<details class="ap-tarjeta ap-pasadas"><summary>Pasadas (última semana)</summary><ul class="ap-lista">${pas.map(itemFecha).join("")}</ul></details>` : ""}`;
  }
  function vAvisos() {
    const l = D.avisos || [], v = visto();
    return `<div><h1 class="ap-h1">Avisos</h1><p class="ap-sub">Del colegio para ${esc(D.estudiante.curso)} y para todos.</p></div>
      ${l.length ? l.map((a) => `<article class="ap-tarjeta ap-aviso ap-aviso--${esc(a.nivel)}">
        <h2 class="ap-h2">${a.nivel !== "info" ? `<span class="ap-etq ap-etq--${esc(a.nivel)}">${a.nivel === "urgente" ? "Urgente" : "Importante"}</span>` : ""}${esc(a.titulo)}${v.a && a.t > v.a ? '<span class="ap-nuevo">Nuevo</span>' : ""}</h2>
        ${a.texto ? `<p class="ap-aviso__texto">${esc(a.texto)}</p>` : ""}<p class="ap-aviso__pie">${esc(a.de ? a.de + " · " : "")}${esc(cuando(a.t))}${a.hasta ? " · vigente hasta el " + esc(fechaLarga(a.hasta)) : ""}</p></article>`).join("")
        : '<p class="ap-vacio">No hay avisos por ahora.</p>'}`;
  }
  /* Noticias del colegio. Las que llevan foto llegan como una imagen ya armada; las demás se dibujan aquí, con el mismo
     dibujo de la intranet (base/noticias.js), que se baja recién cuando hay una a la vista. */
  const noticias = () => (D && D.ver && D.ver.noticias && D.noticias) || [];
  const imagenNot = (n, chica) => `<span class="ap-not__img">${n.imagen ? `<img src="${esc(n.imagen)}" alt="" width="1080" height="1350"${chica ? "" : ' loading="lazy"'} decoding="async">` : `<canvas width="1080" height="1350" data-dibuja="${esc(n.id)}" aria-hidden="true"></canvas>`}</span>`;
  function vNoticias() {
    const l = noticias(), v = visto();
    // Mientras se está en la sección, la marca de «Nueva» sigue a la vista
    if (st.notDesde == null) st.notDesde = v.no || 0;
    return `<div><h1 class="ap-h1">Noticias</h1><p class="ap-sub">Lo que pasa en el colegio.</p></div>
      ${l.length ? l.map((n) => `<article class="ap-tarjeta ap-not" data-noticia="${esc(n.id)}" tabindex="-1">${imagenNot(n)}
          <div class="ap-not__t"><p class="ap-not__cab">${st.notDesde && n.t > st.notDesde ? '<span class="ap-nuevo">Nueva</span>' : ""}<span>${esc(cuando(n.t))}</span></p><h2 class="ap-h2">${esc(n.titulo)}</h2>
          ${n.lineas.length ? `<p class="ap-not__datos">${n.lineas.map(esc).join("<br>")}</p>` : ""}${n.texto ? `<p class="ap-not__texto">${esc(n.texto)}</p>` : ""}</div></article>`).join("")
        : '<p class="ap-vacio">Todavía no hay noticias. Cuando el colegio publique una, aparecerá aquí.</p>'}`;
  }
  let motorNot = null, miraNot = null, relojNot = 0;
  const vistasNot = new Set(leerJSON(K_NOT, [])), porAvisar = new Set();
  const traerMotorNot = () => motorNot || (motorNot = new Promise((ok, mal) => {
    if (window.NOTICIAS) return ok();
    const sc = document.createElement("script"); sc.src = new URL("../base/noticias.js?v=2", location.href).href; sc.onload = ok; sc.onerror = () => { sc.remove(); mal(new Error("sin noticias")); }; document.head.append(sc);
  }).then(() => Promise.all([window.NOTICIAS.cargarLetras(true), window.NOTICIAS.colegio({ nombre: C && C.nombre, color: C && C.color, logo: C && C.logo })])).then(([, col]) => col).catch((e) => { motorNot = null; throw e; }));
  async function dibujarNot(c) {
    try { const col = await traerMotorNot(), n = noticias().find((x) => x.id === c.dataset.dibuja); if (n && c.isConnected) window.NOTICIAS.mostrar(c, n, col); } catch (e) { /* sin conexión: igual se lee el texto */ }
  }
  // Se cuenta una vez por celular cuando la noticia estuvo a la vista
  function avisarVistas() {
    const e = estudiantes[activo], ids = [...porAvisar]; porAvisar.clear();
    if (!e || !ids.length || navigator.onLine === false) return;
    api("/familia/noticias/vistas", { sesion: e.sesion, ids }).then(() => { ids.forEach((x) => vistasNot.add(x)); guardar(K_NOT, JSON.stringify([...vistasNot].slice(-200))); }).catch(() => null);
  }
  function alistarNoticias() {
    if (miraNot) miraNot.disconnect();
    miraNot = null; clearTimeout(relojNot); porAvisar.clear();
    const lienzos = document.querySelectorAll("#app [data-dibuja]"), cartas = document.querySelectorAll("#app .ap-not");
    if (!window.IntersectionObserver) { lienzos.forEach(dibujarNot); return; }
    if (!lienzos.length && !cartas.length) return;
    miraNot = new IntersectionObserver((l) => l.forEach((x) => {
      if (x.target.dataset.dibuja) { if (x.isIntersecting) { miraNot.unobserve(x.target); dibujarNot(x.target); } return; }
      const id = x.target.dataset.noticia;
      if (x.intersectionRatio < .3 || vistasNot.has(id)) return;
      miraNot.unobserve(x.target); porAvisar.add(id); clearTimeout(relojNot); relojNot = setTimeout(avisarVistas, 1200);
    }), { threshold: [0, .3] });
    lienzos.forEach((c) => miraNot.observe(c)); cartas.forEach((c) => miraNot.observe(c));
  }

  // Materiales de estudio: los del curso, por asignatura (cada una se abre y se cierra). Uno es «nuevo» hasta que se abre su
  // asignatura; mientras se está en la sección la marca sigue a la vista (st.mat.desde), para alcanzar a verla.
  const umbralMat = (asig) => { const v = visto(); return Math.max(v.m || 0, v["m|" + asig] || 0); };
  const asigsMat = () => (D && D.materiales && D.materiales.asignaturas) || [];
  function matNuevos() { return asigsMat().flatMap((a) => { const u = umbralMat(a.nombre); return u ? a.materiales.filter((m) => m.t > u).map((m) => ({ ...m, asig: a.nombre })) : []; }).sort((x, y) => y.t - x.t); }
  // Al abrir una asignatura, lo suyo queda visto
  function verAsigMat(nombre) {
    const a = asigsMat().find((x) => x.nombre === nombre);
    if (!a) return;
    if (st.mat.desde[nombre] == null) st.mat.desde[nombre] = umbralMat(nombre);
    marcarVisto("m|" + nombre, Math.max(...a.materiales.map((m) => m.t)));
  }
  const pesoMat = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace(".", ",").replace(",0", "")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const TIPOS_M = { guia: "Guía", lectura: "Lectura", presentacion: "Presentación", video: "Video", ejercicios: "Ejercicios", resumen: "Resumen", otro: "Material" };
  function vMateriales() {
    const l = asigsMat(), una = l.length === 1;
    const item = (m, desde) => `<article class="ap-mat"><p class="ap-mat__cab">${desde && m.t > desde ? '<span class="ap-nuevo">Nuevo</span>' : ""}<span>${esc(TIPOS_M[m.tipo] || "Material")} · ${esc(cuando(m.t))}</span></p>
        <h3>${esc(m.titulo)}</h3>${m.descripcion ? `<p class="ap-mat__desc">${esc(m.descripcion)}</p>` : ""}${m.autor ? `<p class="ap-ayuda">${esc(m.autor)}</p>` : ""}
        ${m.enlace ? `<a class="ap-btn ap-btn--chico" href="${esc(/^https:\/\//.test(m.enlace) ? m.enlace : "#")}" target="_blank" rel="noopener noreferrer" data-a="mat-enlace" data-id="${esc(m.id)}">Abrir enlace</a>`
          : `<button type="button" class="ap-btn ap-btn--chico" data-a="mat-bajar" data-id="${esc(m.id)}">Descargar <small>(${esc(String(m.ext || "").toUpperCase())}${m.bytes ? ", " + pesoMat(m.bytes) : ""})</small></button>`}</article>`;
    return `<div><h1 class="ap-h1">Materiales de estudio</h1><p class="ap-sub">Guías, lecturas y presentaciones que los profesores subieron para ${esc(D.estudiante.curso)}.</p></div>
      ${l.length ? l.map((a) => {
        const abierta = a.nombre in st.mat.abiertas ? st.mat.abiertas[a.nombre] : una;
        if (abierta) verAsigMat(a.nombre);
        const desde = st.mat.desde[a.nombre] == null ? umbralMat(a.nombre) : st.mat.desde[a.nombre], hay = !!desde && a.materiales.some((m) => m.t > desde);
        return `<details class="ap-asig" data-asig-mat="${esc(a.nombre)}"${abierta ? " open" : ""}><summary><span class="ap-asig__nombre"><strong>${esc(a.nombre)}</strong><small>${plural(a.materiales.length, "material", "materiales")}${hay ? ' · <b class="ap-mat__hay">hay nuevos</b>' : ""}</small></span></summary>
          <div class="ap-asig__cuerpo">${a.materiales.map((m) => item(m, desde)).join("")}</div></details>`; }).join("")
        : `<p class="ap-vacio">Todavía no hay materiales para ${esc(D.estudiante.curso)}. Cuando un profesor suba una guía o una lectura, aparecerá aquí.</p>`}
      ${D.materiales && D.materiales.hayMas ? '<p class="ap-ayuda">Aquí están los más recientes. Si buscas uno más antiguo, pídelo a tu profesor o profesora.</p>' : ""}`;
  }
  // Descargar: el servidor revisa que el material siga siendo para este estudiante y entrega un enlace que dura unos minutos
  async function bajarMat(b) {
    if (st.ocupado) return;
    const e = estudiantes[activo], antes = b.innerHTML;
    st.ocupado = true; st.msg = null; b.disabled = true; b.textContent = "Abriendo…";
    try {
      const j = await api("/familia/material", { sesion: e.sesion, id: b.dataset.id });
      location.href = j.url;
      setTimeout(() => { st.ocupado = false; b.disabled = false; b.innerHTML = antes; }, 1500);
    } catch (err) {
      st.ocupado = false; st.msg = { texto: err.message, tipo: "error" };
      // Cambió algo (lo borraron, o el código del estudiante): se vuelve a pedir todo
      if (!err.red) await cargarEstudiante();
      if (estudiantes.length && !document.querySelector(".ap-entrar")) { pintarFamilia(); window.scrollTo(0, 0); }
    }
  }

  function vAnotaciones() {
    const l = D.anotaciones || [];
    const n = { leve: 0, grave: 0, gravisima: 0 }; l.forEach((a) => { n[a.g] = (n[a.g] || 0) + 1; });
    return `<div><h1 class="ap-h1">Anotaciones</h1><p class="ap-sub">${esc(D.estudiante.corto || D.estudiante.nombre)} · ${esc(D.anio)}</p></div>
      ${l.length ? `<section class="ap-tiles">${["leve", "grave", "gravisima"].map((g) => `<div class="ap-tile${g !== "leve" && n[g] ? " ap-tile--alerta" : ""}"><b>${n[g]}</b><span>${GRAV[g].replace("Falta ", "")}${n[g] === 1 ? "" : "s"}</span></div>`).join("")}</section>
        <section class="ap-tarjeta"><ul class="ap-lista">${l.map((a) => `<li><div class="ap-lista__txt"><strong><span class="ap-etq ap-etq--${esc(a.g)}">${esc(GRAV[a.g] || "Falta")}</span>${esc(a.corto)}</strong>
          <small>${a.asig ? esc(a.asig) + " · " : ""}${esc(cuando(a.t))}</small>${a.texto && a.texto !== a.corto ? `<small>${esc(a.texto)}</small>` : ""}</div></li>`).join("")}</ul></section>`
        : '<p class="ap-vacio">No hay anotaciones este año. ¡Bien!</p>'}
      <p class="ap-ayuda">Las faltas son las del reglamento del colegio. Si tienes dudas, conversa con el profesor o la profesora jefe.</p>`;
  }

  /* ---------- Ajustes (familia) ---------- */
  function pintarHoja() {
    let fondo = $("apHojaFondo"), hoja = $("apHoja");
    if (!st.hoja) { if (fondo) fondo.remove(); if (hoja) hoja.remove(); return; }
    if (!fondo) { fondo = document.createElement("div"); fondo.id = "apHojaFondo"; fondo.className = "ap-hoja-fondo"; fondo.dataset.a = "hoja-cerrar"; document.body.append(fondo); }
    if (!hoja) { hoja = document.createElement("div"); hoja.id = "apHoja"; hoja.className = "ap-hoja"; hoja.setAttribute("role", "dialog"); hoja.setAttribute("aria-modal", "true"); hoja.setAttribute("aria-label", "Ajustes"); document.body.append(hoja); }
    const p = st.push || {}, letra = document.documentElement.getAttribute("data-letra") || "1";
    const push = !st.push ? "<p>Revisando si están activados…</p>" : !p.soporta ? (esIOS() && !instalada() ? "<p>En iPhone, los avisos funcionan con la app agregada a la pantalla de inicio (Compartir › Agregar a pantalla de inicio).</p>" : "<p>Este navegador no permite avisos. Prueba con Chrome, Edge o Safari actualizados.</p>")
      : p.activa ? `<p>Los avisos están <strong>activados</strong> en este celular.</p><div class="ap-acciones"><button class="ap-btn ap-btn--suave ap-btn--chico" type="button" data-a="push-probar">Enviar una prueba</button><button class="ap-btn ap-btn--linea ap-btn--chico" type="button" data-a="push-quitar">Desactivar</button></div>`
      : p.permiso === "denied" ? "<p>Están bloqueados en este navegador: permítelos en sus ajustes para este sitio.</p>"
      : '<p>Están desactivados.</p><button class="ap-btn ap-btn--chico" type="button" data-a="push-activar">Activar avisos</button>';
    hoja.innerHTML = `<div class="ap-cab"><h2 class="ap-h1">Ajustes</h2><button class="ap-btn ap-btn--linea ap-btn--chico" type="button" data-a="hoja-cerrar">Cerrar</button></div>
      ${msgHtml()}
      ${estudiantes.length ? `<section class="ap-tarjeta"><h3 class="ap-h2">Avisos al celular</h3>${push}</section>` : ""}
      <section class="ap-tarjeta"><h3 class="ap-h2">Tamaño de la letra</h3><div class="ap-letra" role="group" aria-label="Tamaño de la letra">
        ${["1", "2", "3"].map((n) => `<button type="button" class="ap-letra__${n}" data-letra-a="${n}" aria-pressed="${n === letra}" aria-label="${["Letra normal", "Letra grande", "Letra muy grande"][n - 1]}">A</button>`).join("")}</div></section>
      ${estudiantes.length ? `<section class="ap-tarjeta"><h3 class="ap-h2">Estudiantes en esta app</h3><ul class="ap-lista">${estudiantes.map((e, i) => `<li><div class="ap-lista__txt"><strong>${esc(e.nombre)}</strong><small>${esc(e.curso)} · ${e.rol === "est" ? "como estudiante" : "como apoderado/a"}</small></div>
          <button class="ap-btn ap-btn--linea ap-btn--chico" type="button" data-a="quitar" data-i="${i}">Quitar</button></li>`).join("")}</ul>
        <button class="ap-btn ap-btn--suave ap-btn--chico" type="button" data-a="agregar">Agregar otro estudiante</button></section>` : ""}
      ${!instalada() ? `<section class="ap-tarjeta"><h3 class="ap-h2">Instalar la app</h3>${st.instalar ? '<button class="ap-btn ap-btn--suave ap-btn--chico" type="button" data-a="instalar">Instalar</button>'
        : esIOS() ? '<p>En Safari: botón Compartir › <strong>Agregar a pantalla de inicio</strong>.</p>' : "<p>En el menú del navegador (⋮), elige <strong>Instalar app</strong> o <strong>Agregar a la pantalla de inicio</strong>.</p>"}</section>` : ""}
      <section class="ap-tarjeta"><h3 class="ap-h2">¿Trabajas en el colegio?</h3><p>Directivos y profesores jefe: resumen de los cursos y avisos a las familias.</p><button class="ap-btn ap-btn--linea ap-btn--chico" type="button" data-a="entrar-equipo">Entrar como equipo</button></section>
      ${estudiantes.length ? `<button class="ap-btn ap-btn--peligro" type="button" data-a="salir">${st.salir ? "Toca de nuevo para salir y borrar todo de este equipo" : "Salir de la app en este equipo"}</button>` : ""}`;
  }

  /* ---------- Equipo del colegio: directivos y profesores jefe ---------- */
  async function abrirEquipo(sesion) {
    st.eq.sesion = sesion || sesionEquipo();
    if (!st.eq.sesion) { st.entrar = "equipo"; pintarEntrar(); return; }
    guardar(K_MODO, "equipo");
    $("apHijos").hidden = true; $("apAjustes").hidden = true;
    $("app").className = "ap-contenido ap-contenido--ancho";
    $("app").innerHTML = '<p class="ap-cargando">Cargando…</p>';
    try { st.eq.inicio = await api("/direccion/inicio", { sesion: st.eq.sesion }); }
    catch (e) {
      if (e.salir) { guardar(K_EQ, null); st.eq.sesion = ""; st.msg = { texto: "Tu sesión venció. Vuelve a entrar.", tipo: "error" }; st.entrar = "equipo"; if (leer(K_INTRANET) && !sesion) { /* la de la intranet también venció */ } pintarEntrar(); return; }
      st.eq.error = e.message; pintarEquipo(); return;
    }
    if (sesion || !leer(K_EQ)) guardar(K_EQ, st.eq.sesion);
    const I = st.eq.inicio;
    st.eq.vista = [location.hash.slice(1)].find((k) => vistasEquipo().some(([x]) => x === k)) || vistasEquipo()[0][0];
    pintarEquipo();
    cargarVistaEquipo();
    return I;
  }
  function vistasEquipo() {
    const I = st.eq.inicio || { ver: {} };
    return [...(I.ver.resumen ? [["resumen", "Cursos"]] : []), ...(I.ver.avisos ? [["avisos", "Avisos"]] : []), ["mas", "Más"]];
  }
  async function cargarVistaEquipo() {
    const E = st.eq;
    try {
      if (E.vista === "resumen" && !E.cursoSel && (!E.resumen || E.resumen.semestre !== (E.sem || E.resumen.semestre))) E.resumen = await api("/direccion/resumen", { sesion: E.sesion, semestre: E.sem || undefined });
      if (E.vista === "resumen" && E.cursoSel && (!E.curso || E.curso.curso !== E.cursoSel || E.curso.semestre !== (E.sem || E.curso.semestre))) E.curso = await api("/direccion/curso", { sesion: E.sesion, curso: E.cursoSel, semestre: E.sem || undefined });
      if (E.vista === "avisos" && !E.avisos) E.avisos = (await api("/direccion/avisos", { sesion: E.sesion })).avisos;
      E.error = "";
    } catch (e) { if (e.salir) { guardar(K_EQ, null); st.entrar = "equipo"; pintarEntrar(); return; } E.error = e.message; }
    pintarEquipo();
  }
  function pintarEquipo() {
    const E = st.eq, I = E.inicio;
    $("apQuien").textContent = I ? `Equipo · ${I.nombre || ""}` : "Equipo del colegio";
    const c = $("app");
    c.className = "ap-contenido ap-contenido--ancho";
    if (!I) { c.innerHTML = msgHtml() + `<div class="ap-tarjeta ap-tarjeta--error"><strong>No se pudo abrir.</strong><p>${esc(E.error)}</p><button class="ap-btn ap-btn--suave ap-btn--chico" type="button" data-a="eq-recargar">Reintentar</button></div>`; return; }
    pintarTabs(vistasEquipo(), E.vista);
    const err = E.error ? `<div class="ap-tarjeta ap-tarjeta--error"><p>${esc(E.error)}</p></div>` : "";
    c.innerHTML = msgHtml() + err + ({ resumen: E.cursoSel ? vCursoEq : vResumen, avisos: vAvisosEq, mas: vMasEq }[E.vista] || vMasEq)();
  }
  const segSem = (sem) => `<div class="ap-seg" role="group" aria-label="Semestre">${["1", "2"].map((k) => `<button type="button" data-a="eq-sem" data-v="${k}" aria-pressed="${k === sem}">${k}° semestre</button>`).join("")}</div>`;
  function vResumen() {
    const R = st.eq.resumen;
    if (!R) return '<p class="ap-cargando">Cargando…</p>';
    const T = R.total;
    return `<div><h1 class="ap-h1">Cursos</h1><p class="ap-sub">Con las notas de la intranet, ${R.semestre === "1" ? "primer" : "segundo"} semestre ${esc(R.anio)}. Toca un curso para ver a sus estudiantes.</p></div>
      ${segSem(R.semestre)}
      <section class="ap-tiles"><div class="ap-tile"><b>${T.estudiantes}</b><span>estudiantes</span></div><div class="ap-tile"><b>${coma(T.promedio)}</b><span>promedio del colegio</span></div>
        <div class="ap-tile${T.conRojas ? " ap-tile--alerta" : ""}"><b>${T.conRojas}</b><span>con alguna asignatura bajo 4,0</span></div><div class="ap-tile${T.graves ? " ap-tile--alerta" : ""}"><b>${T.graves}</b><span>faltas graves o gravísimas (30 días)</span></div></section>
      <div class="ap-cursos">${R.cursos.map((x) => `<button type="button" class="ap-curso" data-a="eq-curso" data-c="${esc(x.curso)}">
        <span class="ap-curso__cab"><strong>${esc(x.curso)}</strong>${notaChip(x.promedio)}</span>
        <span class="ap-curso__datos"><span>${plural(x.estudiantes, "estudiante", "estudiantes")}</span><span>${plural(x.evaluaciones, "evaluación", "evaluaciones")}</span>
          ${x.conRojas ? `<span class="is-alerta">${x.conRojas} con rojos</span>` : ""}${x.graves ? `<span class="is-alerta">${plural(x.graves, "falta grave", "faltas graves")}</span>` : ""}</span>
        ${x.sinNotas.length && x.estudiantes ? `<span class="ap-curso__falta">Sin notas: ${esc(x.sinNotas.slice(0, 4).join(", "))}${x.sinNotas.length > 4 ? ` y ${x.sinNotas.length - 4} más` : ""}</span>` : ""}
        ${x.ultima ? `<span class="ap-ayuda">Última nota: ${esc(cuando(x.ultima))}</span>` : ""}</button>`).join("")}</div>
      <p class="ap-ayuda">«Con rojos»: estudiantes con al menos una asignatura con promedio bajo 4,0. Los promedios son una estimación con las notas de la intranet.</p>`;
  }
  function vCursoEq() {
    const X = st.eq.curso;
    const volver = '<button type="button" class="ap-volver" data-a="eq-volver">‹ Todos los cursos</button>';
    if (!X || X.curso !== st.eq.cursoSel) return volver + '<p class="ap-cargando">Cargando…</p>';
    const conRojas = X.estudiantes.filter((e) => e.rojas.length).length, prom = X.estudiantes.map((e) => e.gen).filter((n) => typeof n === "number");
    return `${volver}<div><h1 class="ap-h1">${esc(X.curso)}</h1><p class="ap-sub">${X.jefe ? `Profesor/a jefe: ${esc(X.jefe)} · ` : ""}${X.semestre === "1" ? "Primer" : "Segundo"} semestre</p></div>
      ${segSem(X.semestre)}
      <section class="ap-tiles"><div class="ap-tile"><b>${X.estudiantes.length}</b><span>estudiantes</span></div><div class="ap-tile"><b>${coma(prom.length ? r1(prom.reduce((a, b) => a + b, 0) / prom.length) : null)}</b><span>promedio del curso</span></div>
        <div class="ap-tile${conRojas ? " ap-tile--alerta" : ""}"><b>${conRojas}</b><span>con rojos</span></div><div class="ap-tile"><b>${X.asignaturas.length}</b><span>asignaturas con notas</span></div></section>
      <section class="ap-tarjeta"><h2 class="ap-h2">Asignaturas</h2>${X.asignaturas.length ? `<table class="ap-tabla"><thead><tr><th>Asignatura</th><th class="num">Notas</th><th class="num">Bajo 4,0</th><th class="num">Promedio</th></tr></thead>
        <tbody>${X.asignaturas.map((a) => `<tr><td>${esc(a.nombre)}</td><td class="num">${a.evaluaciones}</td><td class="num${a.bajo4 ? " ap-rojo" : ""}">${a.bajo4}</td><td class="num">${coma(a.promedio)}</td></tr>`).join("")}</tbody></table>`
        : '<p class="ap-ayuda">Todavía no hay notas este semestre.</p>'}</section>
      <section class="ap-tarjeta"><h2 class="ap-h2">Estudiantes</h2><p class="ap-ayuda">Primero quienes tienen más asignaturas bajo 4,0 y faltas graves (últimos 30 días).</p>
        <ul class="ap-lista">${X.estudiantes.map((e) => `<li><div class="ap-lista__txt"><strong>${esc(e.nombre)}</strong>
          ${e.rojas.length ? `<span class="ap-rojas">${e.rojas.map((r) => `<span>${esc(r.asig)} ${esc(coma(r.p))}</span>`).join("")}</span>` : ""}
          ${e.graves || e.leves ? `<small>${e.graves ? `<span class="ap-rojo">${plural(e.graves, "falta grave", "faltas graves")}</span>${e.leves ? " · " : ""}` : ""}${e.leves ? plural(e.leves, "falta leve", "faltas leves") : ""}</small>` : ""}</div>${notaChip(e.gen)}</li>`).join("")}</ul></section>`;
  }
  function vAvisosEq() {
    const E = st.eq, I = E.inicio, F = E.form || (E.form = { titulo: "", texto: "", nivel: "info", cursos: I.directivo ? [] : I.jefaturas.slice(0, 1), firma: "", hasta: "", notificar: true });
    const cursos = I.directivo ? I.cursos : I.jefaturas;
    return `<div><h1 class="ap-h1">Avisos a las familias</h1><p class="ap-sub">${I.directivo ? "Llegan a la app de las familias del colegio o de los cursos que elijas." : `Como profesor/a jefe, publicas avisos a ${esc(I.jefaturas.join(" y "))}.`}</p></div>
      <form class="ap-tarjeta" id="apFormAviso" novalidate>
        <h2 class="ap-h2">${F.id ? "Cambiar aviso" : "Nuevo aviso"}</h2>
        <label class="ap-campo"><span>Título</span><input class="ap-input" name="titulo" maxlength="100" value="${esc(F.titulo)}" placeholder="Reunión de apoderados" required></label>
        <label class="ap-campo"><span>Texto</span><textarea class="ap-input" name="texto" maxlength="1500" placeholder="Qué, cuándo y dónde.">${esc(F.texto)}</textarea></label>
        <div class="ap-campo"><span>Importancia</span><div class="ap-chips" role="group" aria-label="Importancia">${Object.entries(I.niveles).map(([k, n]) => `<button type="button" class="ap-chip-sel" data-a="av-nivel" data-v="${k}" aria-pressed="${F.nivel === k}">${esc(n)}</button>`).join("")}</div></div>
        <div class="ap-campo"><span>¿A quiénes?</span><div class="ap-chips" role="group" aria-label="Cursos">
          ${I.directivo ? `<button type="button" class="ap-chip-sel" data-a="av-todos" aria-pressed="${!F.cursos.length}">Todo el colegio</button>` : ""}
          ${cursos.map((c) => `<button type="button" class="ap-chip-sel" data-a="av-curso" data-c="${esc(c)}" aria-pressed="${F.cursos.includes(c)}">${esc(c)}</button>`).join("")}</div></div>
        <label class="ap-campo"><span>Firma (opcional)</span><input class="ap-input" name="firma" maxlength="60" value="${esc(F.firma)}" placeholder="${I.directivo ? "Dirección" : "Profesor/a jefe"}"></label>
        <label class="ap-campo"><span>Mostrar hasta (opcional)</span><input class="ap-input" name="hasta" type="date" value="${esc(F.hasta)}"><small>Después de ese día, el aviso deja de verse en la app.</small></label>
        ${F.id ? "" : `<label class="ap-check"><input type="checkbox" name="notificar"${F.notificar ? " checked" : ""}><span>Enviar una notificación a los celulares</span></label>`}
        <div class="ap-acciones"><button class="ap-btn" type="submit"${st.ocupado ? " disabled" : ""}>${st.ocupado ? "Publicando…" : F.id ? "Guardar cambios" : "Publicar aviso"}</button>${F.id ? '<button class="ap-btn ap-btn--linea" type="button" data-a="av-cancelar">Cancelar</button>' : ""}</div>
      </form>
      <section class="ap-tarjeta"><h2 class="ap-h2">Publicados</h2>${!E.avisos ? '<p class="ap-cargando">Cargando…</p>' : E.avisos.length ? `<ul class="ap-lista">${E.avisos.map((a) => `<li><div class="ap-lista__txt">
          <strong>${a.nivel !== "info" ? `<span class="ap-etq ap-etq--${esc(a.nivel)}">${esc(I.niveles[a.nivel])}</span>` : ""}${esc(a.titulo)}</strong>
          <small>${esc(a.cursos.length ? a.cursos.join(", ") : "Todo el colegio")} · ${esc(cuando(a.t))} · ${esc(a.autor)}${a.notificar ? ` · ${plural(a.celulares, "celular avisado", "celulares avisados")}` : ""}${a.hasta ? ` · hasta el ${esc(fechaCorta(a.hasta))}` : ""}</small></div>
          ${a.puede ? `<span class="ap-acciones"><button class="ap-btn ap-btn--linea ap-btn--chico" type="button" data-a="av-editar" data-id="${a.id}">Cambiar</button><button class="ap-btn ap-btn--peligro ap-btn--chico" type="button" data-a="av-borrar" data-id="${a.id}">${E.borrar === a.id ? "¿Borrar?" : "Borrar"}</button></span>` : ""}</li>`).join("")}</ul>`
        : '<p class="ap-ayuda">Todavía no hay avisos publicados.</p>'}</section>`;
  }
  function vMasEq() {
    const I = st.eq.inicio, letra = document.documentElement.getAttribute("data-letra") || "1";
    return `<div><h1 class="ap-h1">Más</h1><p class="ap-sub">${esc(I.nombre)}${I.jefaturas.length ? ` · Profesor/a jefe de ${esc(I.jefaturas.join(" y "))}` : ""}</p></div>
      ${!I.ver.resumen && !I.ver.avisos ? `<div class="ap-tarjeta ap-tarjeta--suave"><strong>Esta parte de la app es para directivos y profesores jefe.</strong><p>Tu trabajo diario (notas, anotaciones, agenda) está en la intranet docente.</p></div>` : ""}
      <section class="ap-tarjeta"><ul class="ap-lista"><li><div class="ap-lista__txt"><strong>Intranet docente</strong><small>Notas, estudiantes con apoyo, sala, anotaciones y agenda.</small></div><a class="ap-btn ap-btn--suave ap-btn--chico" href="/intranet/">Abrir</a></li>
        ${I.admin ? '<li><div class="ap-lista__txt"><strong>Administración del colegio</strong><small>Cursos, estudiantes, profesores, códigos de la app y respaldo.</small></div><a class="ap-btn ap-btn--suave ap-btn--chico" href="/admin/">Abrir</a></li>' : ""}
        ${estudiantes.length ? '<li><div class="ap-lista__txt"><strong>App de mi familia</strong><small>Volver a la vista de apoderado.</small></div><button class="ap-btn ap-btn--suave ap-btn--chico" type="button" data-a="entrar-familia">Abrir</button></li>' : ""}</ul></section>
      <section class="ap-tarjeta"><h3 class="ap-h2">Tamaño de la letra</h3><div class="ap-letra" role="group" aria-label="Tamaño de la letra">
        ${["1", "2", "3"].map((n) => `<button type="button" class="ap-letra__${n}" data-letra-a="${n}" aria-pressed="${n === letra}" aria-label="${["Letra normal", "Letra grande", "Letra muy grande"][n - 1]}">A</button>`).join("")}</div></section>
      <button class="ap-btn ap-btn--linea" type="button" data-a="eq-salir">Salir del equipo en esta app</button>`;
  }
  async function guardarAviso(f) {
    const E = st.eq, F = E.form;
    F.titulo = f.titulo.value; F.texto = f.texto.value; F.firma = f.firma.value; F.hasta = f.hasta.value; if (f.notificar) F.notificar = f.notificar.checked;
    if (!F.titulo.trim()) { st.msg = { texto: "Escribe el título del aviso.", tipo: "error" }; pintarEquipo(); return; }
    st.ocupado = true; st.msg = null; pintarEquipo();
    try {
      const j = await api("/direccion/aviso", { sesion: E.sesion, aviso: F });
      E.avisos = j.avisos; E.form = null;
      st.msg = { texto: F.id ? "Listo: el aviso quedó cambiado." : `Listo: el aviso ya está en la app${F.notificar ? (j.celulares ? ` y les llegará a ${plural(j.celulares, "celular", "celulares")} en un momento` : " (todavía nadie de esos cursos tiene los avisos activados)") : ""}.`, tipo: "ok" };
    } catch (e) { st.msg = { texto: e.message, tipo: "error" }; }
    st.ocupado = false; pintarEquipo(); window.scrollTo(0, 0);
  }

  /* ---------- Toques ---------- */
  const otraVista = () => { st.mat = { abiertas: {}, desde: {} }; st.notDesde = null; };
  function ir(v) {
    otraVista();
    if (history.replaceState) history.replaceState(null, "", "#" + v); else location.hash = v;
    st.msg = null;
    if (leer(K_MODO) === "equipo" && st.eq.inicio) { st.eq.vista = v; st.eq.cursoSel = ""; pintarEquipo(); cargarVistaEquipo(); }
    else { st.vista = v; pintarFamilia(); }
    window.scrollTo(0, 0);
  }
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-a]");
    if (!b) return;
    const a = b.dataset.a;
    if (a === "ir") return ir(b.dataset.v);
    if (a === "sem") { st.sem = b.dataset.v; pintarFamilia(); return; }
    if (a === "noticia") { ir("noticias"); const x = [...document.querySelectorAll(".ap-not")].find((y) => y.dataset.noticia === b.dataset.id); if (x) { x.scrollIntoView({ block: "start" }); x.focus({ preventScroll: true }); } return; }
    if (a === "mat-bajar") return bajarMat(b);
    // El enlace se abre solo; aparte se cuenta
    if (a === "mat-enlace") { fetch("/familia/material", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sesion: estudiantes[activo].sesion, id: b.dataset.id }), keepalive: true }).catch(() => null); return; }
    if (a === "hijo") { otraVista(); activo = +b.dataset.i; guardarEstudiantes(); st.msg = null; st.error = ""; await abrirFamilia(); return; }
    if (a === "agregar") { st.hoja = false; pintarHoja(); st.entrar = "familia"; st.msg = null; pintarEntrar(); return; }
    if (a === "volver-familia" || a === "entrar-familia") { st.msg = null; st.hoja = false; pintarHoja(); if (estudiantes.length) { guardar(K_MODO, "familia"); await abrirFamilia(); } else { st.entrar = "familia"; pintarEntrar(); } return; }
    if (a === "entrar-equipo") { st.hoja = false; pintarHoja(); st.entrar = "equipo"; st.msg = null; pintarEntrar(); return; }
    if (a === "eq-otra") { st.codigoDe = null; st.msg = null; pintarEntrar(); return; }
    if (a === "eq-seguir") { await abrirEquipo(sesionEquipo()); return; }
    if (a === "recargar") { st.error = ""; await cargarEstudiante(); pintarFamilia(); return; }
    if (a === "hoja-cerrar") { st.hoja = false; st.salir = false; st.msg = null; pintarHoja(); return; }
    if (a === "quitar") { quitarEstudiante(+b.dataset.i); st.hoja = !!estudiantes.length; pintarHoja(); if (!estudiantes.length) { st.entrar = "familia"; pintarEntrar(); } return; }
    if (a === "salir") {
      if (!st.salir) { st.salir = true; pintarHoja(); return; }
      await pushListo;
      if (st.push && st.push.activa) await desactivarPush().catch(() => null);
      estudiantes = []; activo = 0; D = null;
      [K_EST, K_ACT, K_CACHE, K_VISTO, K_SYNC, K_MODO, K_NOT].forEach((k) => guardar(k, null)); vistasNot.clear();
      st.hoja = false; st.salir = false; pintarHoja(); st.entrar = "familia"; st.msg = { texto: "Listo: saliste y se borró todo lo de la app en este equipo.", tipo: "ok" }; pintarEntrar(); return;
    }
    if (a === "push-activar") {
      st.ocupado = true; pintarFamilia(); if (st.hoja) pintarHoja();
      try { await activarPush(); st.msg = { texto: "Listo: los avisos quedaron activados en este celular.", tipo: "ok" }; }
      catch (e) { st.msg = { texto: e.message, tipo: "error" }; }
      st.ocupado = false; pintarFamilia(); if (st.hoja) pintarHoja(); return;
    }
    if (a === "push-probar") {
      try { const j = await api("/familia/push/probar", { endpoint: st.push.endpoint }); st.msg = { texto: j.enviadas ? "Te enviamos una prueba: debería llegarte en unos segundos." : "No se pudo enviar la prueba. Desactiva y vuelve a activar los avisos.", tipo: j.enviadas ? "ok" : "error" }; }
      catch (e) { st.msg = { texto: e.message, tipo: "error" }; }
      pintarHoja(); return;
    }
    if (a === "push-quitar") { await desactivarPush().catch(() => null); st.msg = { texto: "Los avisos quedaron desactivados en este celular.", tipo: "ok" }; pintarHoja(); pintarFamilia(); return; }
    if (a === "instalar" && st.instalar) { st.instalar.prompt(); try { await st.instalar.userChoice; } catch (e) { /* nada */ } st.instalar = null; pintarFamilia(); if (st.hoja) pintarHoja(); return; }
    // Equipo
    if (a === "eq-recargar") { await abrirEquipo(); return; }
    if (a === "eq-sem") { st.eq.sem = b.dataset.v; pintarEquipo(); await cargarVistaEquipo(); return; }
    if (a === "eq-curso") { st.eq.cursoSel = b.dataset.c; st.eq.curso = null; pintarEquipo(); window.scrollTo(0, 0); await cargarVistaEquipo(); return; }
    if (a === "eq-volver") { st.eq.cursoSel = ""; pintarEquipo(); await cargarVistaEquipo(); return; }
    if (a === "eq-salir") { guardar(K_EQ, null); guardar(K_MODO, estudiantes.length ? "familia" : null); st.eq = { ...st.eq, sesion: "", inicio: null, resumen: null, curso: null, avisos: null, form: null, vista: "", cursoSel: "" };
      if (estudiantes.length) { await abrirFamilia(); } else { st.entrar = "familia"; pintarEntrar(); } return; }
    const F = st.eq.form;
    const tomarForm = () => { const f = $("apFormAviso"); if (f && F) { F.titulo = f.titulo.value; F.texto = f.texto.value; F.firma = f.firma.value; F.hasta = f.hasta.value; if (f.notificar) F.notificar = f.notificar.checked; } };
    if (a === "av-nivel" && F) { tomarForm(); F.nivel = b.dataset.v; pintarEquipo(); return; }
    if (a === "av-todos" && F) { tomarForm(); F.cursos = []; pintarEquipo(); return; }
    if (a === "av-curso" && F) { tomarForm(); const c = b.dataset.c; F.cursos = F.cursos.includes(c) ? F.cursos.filter((x) => x !== c) : [...F.cursos, c]; pintarEquipo(); return; }
    if (a === "av-cancelar") { st.eq.form = null; pintarEquipo(); return; }
    if (a === "av-editar") { const x = st.eq.avisos.find((y) => y.id === +b.dataset.id); if (x) { st.eq.form = { id: x.id, titulo: x.titulo, texto: x.texto, nivel: x.nivel, cursos: x.cursos.slice(), firma: x.firma, hasta: x.hasta, notificar: false }; pintarEquipo(); window.scrollTo(0, 0); } return; }
    if (a === "av-borrar") {
      const id = +b.dataset.id;
      if (st.eq.borrar !== id) { st.eq.borrar = id; pintarEquipo(); return; }
      try { const j = await api("/direccion/aviso/borrar", { sesion: st.eq.sesion, id }); st.eq.avisos = j.avisos; st.msg = { texto: "El aviso se borró de la app.", tipo: "ok" }; }
      catch (e) { st.msg = { texto: e.message, tipo: "error" }; }
      st.eq.borrar = null; pintarEquipo(); return;
    }
  });
  document.addEventListener("submit", (ev) => {
    const f = ev.target;
    ev.preventDefault();
    if (f.id === "apFormFamilia") entrarFamilia(f);
    else if (f.id === "apFormEquipo") entrarEquipo(f);
    else if (f.id === "apFormCodigo") entrarConCodigo(f);
    else if (f.id === "apFormAviso") guardarAviso(f);
  });
  $("apAjustes").addEventListener("click", () => { st.hoja = true; st.msg = null; pintarHoja(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && st.hoja) { st.hoja = false; pintarHoja(); } });
  window.addEventListener("hashchange", () => {
    const v = location.hash.slice(1);
    if (leer(K_MODO) === "equipo") { if (st.eq.inicio && vistasEquipo().some(([k]) => k === v) && v !== st.eq.vista) { st.eq.vista = v; st.msg = null; pintarEquipo(); cargarVistaEquipo(); } }
    else if (D && vistasFamilia().some(([k]) => k === v) && v !== st.vista) { otraVista(); st.vista = v; st.msg = null; pintarFamilia(); }
  });
  // La imagen de una noticia que no cargó (sin conexión, o el enlace ya venció): queda el texto
  document.addEventListener("error", (ev) => { const x = ev.target.closest && ev.target.closest(".ap-not__img"); if (x) x.hidden = true; }, true);
  // Abrir o cerrar una asignatura (toggle no burbujea: por eso con «true»)
  document.addEventListener("toggle", (ev) => {
    const n = ev.target.dataset && ev.target.dataset.asigMat;
    if (n == null || !D || !ev.target.isConnected) return;
    st.mat.abiertas[n] = ev.target.open;
    if (ev.target.open) { verAsigMat(n); pintarTabs(vistasFamilia(), st.vista); }
  }, true);
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); st.instalar = e; if (D && st.vista === "inicio") pintarFamilia(); });
  const red = () => { $("apSinRed").hidden = navigator.onLine !== false; };
  window.addEventListener("online", () => { red(); if (D && leer(K_MODO) !== "equipo") cargarEstudiante().then(pintarFamilia); });
  window.addEventListener("offline", red);
  // Al volver a la app (por ejemplo, desde una notificación), lo nuevo
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (leer(K_MODO) !== "equipo" && estudiantes.length && D) cargarEstudiante().then(pintarFamilia);
  });

  /* ---------- Al abrir ---------- */
  (async function iniciar() {
    red();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => null);
    try { C = await api("/config"); } catch (e) { C = null; }
    aplicarColegio();
    // Puede tardar segundos (la primera vez, o si el navegador no deja instalar la app): cuando está, aparece su tarjeta
    pushListo = revisarPush().then(() => { if (st.hoja) pintarHoja(); if (D && st.vista === "inicio" && !$("apTabs").hidden && leer(K_MODO) !== "equipo" && cardPush()) pintarFamilia(); });
    const modo = leer(K_MODO);
    if (modo === "equipo" && sesionEquipo()) { await abrirEquipo(); return; }
    if (estudiantes.length) { await abrirFamilia(); sincronizarPush(); return; }
    st.entrar = modo === "equipo" ? "equipo" : "familia";
    pintarEntrar();
  })();
})();
