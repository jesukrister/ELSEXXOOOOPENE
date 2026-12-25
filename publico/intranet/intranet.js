/* ==========================================================
   Intranet Docente (/intranet/): cada profesor entra con su correo y su contraseña (la primera vez, con un código que
   le llega al correo) y ve sus cursos.
   - Notas: cada evaluación (tipo, título, fecha) con una nota por estudiante, en las asignaturas que el profesor hace en
     ese curso; notas de proceso y de producto con su promedio, por semestre y de todo el año; «Cargar Excel»,
     «Descargar .xls» y «Pasar al libro de clases».
   - Estudiantes con apoyo (PACI, PIE, evaluación diferenciada…): los anota el profesor jefe con lo que les ayuda en
     clases; los demás profesores del curso los ven. Sin diagnósticos ni datos de salud.
   - Orden de la sala y orden de la lista, anotaciones con las faltas del reglamento del colegio, registro de
     entrevistas y agenda de pruebas y entregas.
   - Se entra una sola vez (la sesión se renueva sola). Si el profesor quiere, protege la intranet en ese equipo con un
     PIN de 4 dígitos (el servidor guarda solo su huella); si lo olvida, entra con un código a su correo y crea otro.
   - Lo que el profesor escribe queda guardado en su equipo mientras no se guarde (por si se corta internet).
   El servidor del colegio revisa quién es cada uno; los estudiantes llegan con un código, nunca con su RUT.
   Qué módulos se ven lo decide la administración del colegio en /admin/.
   ========================================================== */
(function () {
  "use strict";

  // El lector de archivos de Excel (.xlsx y .xls antiguos) es el del panel; se descarga solo cuando alguien carga uno
  const URL_XLSX = new URL("../base/xlsx/xlsx.core.min.js", (document.currentScript && document.currentScript.src) || location.href).href;
  let xlsxListo = null;
  const cargarXLSX = () => xlsxListo || (xlsxListo = new Promise((ok, fail) => {
    if (window.XLSX) return ok(window.XLSX);
    const sc = document.createElement("script");
    sc.src = URL_XLSX;
    sc.onload = () => (window.XLSX ? ok(window.XLSX) : fail(new Error("sin lector")));
    sc.onerror = () => { xlsxListo = null; fail(new Error("sin lector")); };
    document.head.append(sc);
  }));
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const guardar = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };
  const leer = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const SESION = "idoc-intranet";
  const APP = "idoc-app-micurso";
  const GIRO = "idoc-intranet-girar";
  // Después de «Cerrar sesión» no se vuelve a entrar solo con la sesión de la app (hasta entrar de nuevo aquí)
  const SIN_APP = "idoc-intranet-sin-app";
  const ADELANTE = "Sentarse adelante";
  // Con PIN: el equipo guarda solo su código de equipo (y el correo, para «Olvidé mi PIN»); la sesión corta va en esta pestaña
  const EQUIPO = "idoc-intranet-equipo", CORREO = "idoc-intranet-correo";
  const { leer: leerCorta, guardar: guardarCorta } = window.SESION_CORTA;
  const conPin = () => !!leer(EQUIPO);
  // Comprobantes de que en este equipo ya se confirmó con un código al correo (los firma el servidor y no dicen de quién son)
  const EQUIPOS = "idoc-equipos";
  const leerEquipos = () => { try { const l = JSON.parse(leer(EQUIPOS) || "[]"); return Array.isArray(l) ? l.filter((x) => typeof x === "string") : []; } catch (e) { return []; } };
  const guardarEquipo = (x) => { if (x) guardar(EQUIPOS, JSON.stringify([x, ...leerEquipos().filter((y) => y !== x)].slice(0, 12))); };
  // Un computador que usan varias personas (se marca al entrar y queda marcado): la sesión vive solo en esta pestaña y dura 12 horas
  const COMPARTIDO = "idoc-intranet-compartido", compartido = () => leer(COMPARTIDO) === "1";
  const anotarCompartido = () => { const x = $("inCompartido"); if (x) guardar(COMPARTIDO, x.checked ? "1" : null); };
  /* «Notas de todos los cursos» (/intranet/?panel): para las cuentas con «Administración». Usa la misma sesión de la
     intranet, muestra todos los cursos y solo sus notas. */
  const PANEL = new URLSearchParams(location.search).has("panel");
  const ADMIN = "idoc-admin";
  let credPanel = "";
  function credencialesPanel() {
    const x = leerCorta() || leer(SESION);
    return x ? "Sesion " + x : "";
  }
  const pideClave = (e) => !!(PANEL && e && e.datos && e.datos.pideClave);
  if (PANEL) {
    document.title = "Notas de todos los cursos";
    const t = document.querySelector(".barra__texto strong");
    if (t) t.textContent = "Notas de todos los cursos";
  }
  if (PANEL) ["pointerdown", "keydown"].forEach((ev) => window.addEventListener(ev, () => { if (credPanel) guardar(ADMIN + "-uso", String(Date.now())); }, { passive: true }));

  let sitio = null;
  let sesion = "";
  let sesionDeApp = false;
  let info = null;
  let cur = null;
  let st = { paso: "cargando", ev: null, evCambios: false, recuperarPin: false, correo: "", correoOculto: "", msg: null, ocupado: false, error: "", editApoyo: null, sala: null, elegido: "", cambios: false, girar: leer(GIRO) === "1", abiertos: new Set(), libro: null, libroPos: {}, ordenando: null };

  const caja = () => $("intranet");
  // El servidor es el mismo sitio de la intranet
  const servidor = () => location.origin;
  const nombreColegio = () => (sitio && sitio.nombre) || "";
  const enc = () => (sitio && sitio.encargado) || "Convivencia Escolar";
  const pedir = async (ruta, cuerpo) => {
    const r = await fetch(servidor() + ruta, { method: "POST", headers: { "Content-Type": "application/json", ...(PANEL && credPanel ? { Authorization: credPanel } : {}) }, body: JSON.stringify(cuerpo || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(j.error || (r.status === 404 ? "Esta parte aún no está activa." : "No se pudo conectar con el servidor."));
      e.salir = !!j.salir; e.apagada = !!j.apagada; e.sinPin = !!j.sinPin; e.datos = j;
      throw e;
    }
    return j;
  };
  const RUTA_PANEL = { "/curso/intranet": "/panel/evaluaciones", "/curso/intranet/curso": "/panel/evaluaciones/curso", "/curso/intranet/orden": "/panel/evaluaciones/orden", "/curso/evaluaciones": "/panel/evaluaciones/lista" };
  const conSesion = (ruta, cuerpo) => (PANEL ? pedir(RUTA_PANEL[ruta] || ruta.replace(/^\/curso\/evaluaciones\//, "/panel/evaluaciones/"), cuerpo || {}) : pedir(ruta, { ...(cuerpo || {}), sesion }));

  // Íconos simples (trazo) para las pestañas y el botón de volver
  const ico = (d) => `<svg class="in-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const ICONOS = {
    volver: ico('<path d="m15 18-6-6 6-6"/>'),
    notas: ico('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>'),
    apoyos: ico('<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>'),
    graficos: ico('<path d="M21 12a1 1 0 0 0 1-1 10 10 0 0 0-10-9.95 1 1 0 0 0-1 1V11a1 1 0 0 0 1 1Z"/><path d="M21.2 15.9A10 10 0 1 1 8 2.8"/>'),
    obs: ico('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/>'),
    sala: ico('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  };

  /* ---------- Fechas, nombres y cursos ---------- */
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const fechaLarga = (t) => { const d = new Date(t); return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`; };
  const primerNombre = (n) => String(n || "").trim().split(/\s+/)[0] || "";
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const ordenHorarios = () => ((sitio && sitio.cursos) || []).map((c) => c.nombre);
  const ordenarCursos = (l) => {
    const o = ordenHorarios(), pos = (c) => (o.indexOf(c) + 1) || 999;
    return [...l].sort((a, b) => pos(a.curso) - pos(b.curso) || a.curso.localeCompare(b.curso, "es", { numeric: true }));
  };
  // Asignaturas del curso: las que anotó el colegio (o las de base) más las de sus profesores
  const asigsCurso = (c) => {
    const hc = ((sitio && sitio.cursos) || []).find((x) => x.nombre === c);
    return [...new Set((hc && hc.asignaturas) || [])].sort((a, b) => a.localeCompare(b, "es"));
  };
  const listaY = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " y " + l[l.length - 1] : l[0] || "");

  /* ---------- Mensajes y trabajo con el servidor ---------- */
  const msgHtml = () => (st.msg ? `<p class="insp__msg insp__msg--${st.msg.tipo}" role="status">${esc(st.msg.texto)}</p>` : "");
  const mensaje = (texto, tipo) => { st.msg = texto ? { texto, tipo: tipo || "error" } : null; const c = $("inMsg"); if (c) c.innerHTML = msgHtml(); };
  async function trabajar(fn) {
    if (st.ocupado) return;
    st.ocupado = true;
    // Se desactivan los botones mientras responde el servidor (y después vuelven solo los que estaban activos)
    const activos = [...caja().querySelectorAll("button:not([disabled])")];
    activos.forEach((b) => { b.disabled = true; });
    try { await fn(); }
    catch (e) { fallo(e); }
    finally {
      st.ocupado = false;
      activos.forEach((b) => { b.disabled = false; });
    }
  }
  function fallo(e) {
    // Lo que estaba escribiendo queda en este equipo antes de cualquier cosa (guardado automático)
    instantanea();
    const copia = conBorr() && hayBorrPropio();
    if (PANEL && e && (e.salir || /token/.test(e.message || ""))) { st.paso = "panelSin"; pintar(); return; }
    if (pideClave(e)) { st.paso = "panelClave"; st.msg = null; pintar(); return; }
    if (e && e.salir && sesion) { salir(); mensaje("Tu sesión venció. Vuelve a entrar." + (copia ? " Lo que escribiste quedó guardado en este equipo: al entrar, toca «Recuperar»." : ""), "error"); return; }
    // Un módulo que el colegio apagó: se avisa y se vuelve al inicio (la intranet sigue)
    if (e && e.apagada) { if (info) { location.hash = ""; mensaje("Esa parte de la intranet no está activa en tu colegio.", "error"); return; } st.paso = "apagada"; pintar(); return; }
    const sinRed = e && /^(Failed to fetch|Load failed)$|NetworkError/.test(e.message || "");
    mensaje(sinRed ? "Sin conexión. Inténtalo cuando tengas internet." + (copia ? " Lo que escribiste quedó guardado en este equipo." : "") : (e && e.message) || "Algo falló. Inténtalo de nuevo.", "error");
  }
  function salir(aMano) {
    if (aMano && conBorr()) {
      instantanea();
      if (Object.keys(misBorr()).length && !confirm("En este equipo quedaron cambios sin guardar. Si cierras sesión, se borran. ¿Cerrar sesión igual?")) return;
      quitarBorr(() => true);
    }
    sesion = ""; info = null; cur = null; guardar(SESION, null); guardarCorta(null);
    // (la app del colegio pudo tomar esta misma cuenta: también se cierra)
    if (aMano) { guardar(SIN_APP, "1"); guardar(EQUIPO, null); guardar("idoc-app-equipo", null); }
    st.ev = null; st.evCambios = false; st.versiones = null; st.importar = null;
    st = { ...st, paso: "entrar", editApoyo: null, sala: null, elegido: "", cambios: false, msg: null, anot: null, cl: null, fe: null, av: null, ag: null, agBorrar: null, plPre: null, plQuitar: null, oaEdit: null, oaGuardado: "", inf: null, en: null, enForm: null, enEst: null, enVer: null, enBorrar: null, al: null, mat: null, matForm: null, matArchivo: null, matBorrar: "", matPanel: null, not: null, notError: "" };
    if (st.matSube) st.matSube.abort();
    // La sesión de la app no se toca, pero no se vuelve a usar aquí si ya no sirve
    sesionDeApp = false;
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    hashAntes = "";
    $("quien").textContent = nombreColegio();
    if (conPin()) st.paso = "pin";
    pintar();
  }

  // Con PIN o en un computador compartido: 30 minutos sin tocar nada y se cierra (lo que se estaba escribiendo queda guardado)
  window.SESION_CORTA.alDormir(() => {
    if (PANEL) { guardarCorta(null); if (st.paso !== "panelSin") { st.paso = "panelSin"; pintar(); } return; }
    if (!sesion) return;
    instantanea();
    const copia = conBorr() && hayBorrPropio();
    salir();
    mensaje(`Pasaron 30 minutos sin uso y cerramos tu sesión.${copia ? " Lo que estabas escribiendo quedó guardado: al entrar, toca «Recuperar»." : ""}`, "ok");
  });

  /* ---------- Navegación: #c=<curso>&p=apoyos|sala (el botón «atrás» del celular vuelve a la lista) ---------- */
  const ruta = () => { const p = new URLSearchParams(location.hash.slice(1)); return { curso: p.get("c") || "", vista: PANEL ? "" : p.get("v") || "", k: p.get("k") || "", e: p.get("e") || "", s: p.get("s") || "", m: p.get("m") || "", f: p.get("f") || "", pestana: PANEL ? "notas" : ["sala", "notas", "apoyos", "graficos", "observaciones"].includes(p.get("p")) ? p.get("p") : (info && info.notas ? "notas" : "apoyos") }; };
  const ir = (curso, pestana) => {
    const h = curso ? "#" + new URLSearchParams({ c: curso, p: pestana || (info && info.notas ? "notas" : "apoyos") }).toString() : "#";
    if (location.hash === h || (h === "#" && !location.hash)) { mostrar(); return; }
    location.hash = h;
  };
  let hashAntes = location.hash;
  window.addEventListener("hashchange", () => {
    const r = ruta();
    if (st.cambios && !(cur && r.curso === cur.curso && r.pestana === "sala")) {
      if (!confirm("Tienes cambios sin guardar en el orden de la sala. ¿Salir sin guardarlos?")) { history.replaceState(null, "", hashAntes || location.pathname + location.search); return; }
      st.cambios = false; st.sala = null;
    }
    if (st.evCambios && !(cur && r.curso === cur.curso && r.pestana === "notas")) {
      // (con el guardado automático, lo escrito queda en este equipo y se ofrece recuperarlo al volver)
      if (!confirm(conBorr() ? "Tienes notas sin guardar. Si sales, quedan en este equipo y las puedes recuperar al volver. ¿Salir?" : "Tienes notas sin guardar. ¿Salir sin guardarlas?")) { history.replaceState(null, "", hashAntes || location.pathname + location.search); return; }
      instantanea(); st.evCambios = false; st.ev = null;
    }
    if (st.matSube && r.vista !== "materiales") {
      if (!confirm("Se está subiendo tu archivo. Si sales de esta página, se cancela. ¿Salir igual?")) { history.replaceState(null, "", hashAntes || location.pathname + location.search); return; }
      st.matSube.abort();
    }
    if (st.not && st.not.sucia() && !(!r.curso && r.vista === "noticias" && st.not.mismo(r.k, r.m))) {
      if (!confirm(conBorr() ? "Tienes una noticia sin guardar. Si sales, el texto queda en este equipo y lo puedes recuperar al volver (las fotos nuevas hay que elegirlas otra vez). ¿Salir?" : "Tienes una noticia sin guardar. ¿Salir sin guardarla?")) { history.replaceState(null, "", hashAntes || location.pathname + location.search); return; }
      instantanea(); st.not.soltar();
    }
    if (st.ordenando && st.ordenando.cambios && !(st.ordV ? r.vista === "orden" && r.k === st.ordV.curso : cur && r.curso === cur.curso && r.pestana === "notas")) {
      if (!confirm("¿Salir sin guardar el orden de la lista?")) { history.replaceState(null, "", hashAntes || location.pathname + location.search); return; }
      st.ordenando = null;
    }
    hashAntes = location.hash;
    st.msg = null;
    mostrar();
  });
  window.addEventListener("beforeunload", (e) => { if (st.cambios || st.evCambios || st.matSube || (st.not && st.not.sucia())) { e.preventDefault(); e.returnValue = ""; } });

  async function mostrar() {
    if (st.paso !== "listo") return pintar();
    if (st.matForm) leerFormMat(); // lo que se está escribiendo no se pierde al volver a dibujar
    const r = ruta();
    // «Orden de las listas» (cuentas que pueden ordenar cualquier curso): al salir de ahí se olvida la lista abierta
    if (st.ordV && !(r.vista === "orden" && !r.curso && r.k === st.ordV.curso)) { st.ordV = null; st.ordenando = null; }
    const existe = info && info.cursos.some((c) => c.curso === r.curso);
    if (r.curso && existe) {
      if (!cur || cur.curso !== r.curso) {
        cur = null; st.sala = null; st.editApoyo = null; st.elegido = ""; st.cambios = false; st.msg = null; st.error = ""; st.ev = null; st.evCambios = false; st.versiones = null; st.importar = null; st.abiertos = new Set(); st.libro = null; st.libroPos = {}; st.ordenando = null; st.obsVer = null; st.obsTxt = {}; st.obsK = {}; st.obsV = 0;
        pintar();
        try { cur = await conSesion("/curso/intranet/curso", { curso: r.curso }); }
        catch (e) {
          if (e && (e.salir || e.apagada)) { fallo(e); return; }
          st.error = (e && e.message) || "error";
          st.msg = { texto: st.error === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : st.error, tipo: "error" };
        }
      }
      if (r.pestana !== "sala") { st.sala = null; st.elegido = ""; st.cambios = false; }
      if (r.pestana !== "notas") { st.ev = null; st.evCambios = false; st.versiones = null; st.importar = null; st.libro = null; st.ordenando = null; }
      if (r.pestana === "notas" && cur && !cur.evs && !cur.evError) await cargarNotas();
      if (r.pestana === "graficos" && info.graficos && cur && !cur.graf && !cur.grafError) await cargarGraficos();
      if (r.pestana === "observaciones" && cur && cur.jefe && info.observaciones && !(cur.obs && cur.obs[perObs()]) && !cur.obsError) await cargarObs(perObs(), st.obsV);
      if (r.pestana !== "observaciones") st.obsVer = null;
    } else { cur = null; st.sala = null; st.editApoyo = null; st.elegido = ""; st.cambios = false; }
    if (!r.curso && info && (info.clases || (info.agenda && r.vista === "agenda")) && info.menu && !PANEL && VISTAS_CL.includes(r.vista)) await cargarVistaCl(r);
    if (!r.curso && info && info.menu && !PANEL && VISTAS_SEG.includes(r.vista) && info[r.vista]) await cargarVistaSeg(r);
    // En el inicio, «Hoy» muestra lo planificado: se pide sin esperar
    if (!r.curso && !r.vista && info && info.clases && info.menu && !PANEL && (!st.cl || !st.fe)) {
      Promise.all([st.cl ? null : cargarDe("cl", "/curso/clases"), st.fe ? null : cargarDe("fe", "/curso/fechas")]).then(() => { const x = ruta(); if (!x.curso && !x.vista && st.paso === "listo") pintar(); });
    }
    if (!r.curso && r.vista === "extensiones" && info && info.extensiones && !PANEL) await cargarExtensiones();
    if (!r.curso && r.vista === "materiales" && info && info.materiales && !PANEL) { pintar(); await cargarMat(); }
    if (!r.curso && r.vista === "materiales-panel" && st.matPanel) st.matPanel.refrescar();
    if (!r.curso && r.vista === "noticias" && info && info.noticias && !PANEL) { if (!st.not) pintar(); await traerNoticias(); if (st.paso !== "listo" || ruta().vista !== "noticias") return; }
    if (!r.curso && r.vista === "orden" && r.k && info && info.ordenTodos && !PANEL && !st.ordV) await cargarOrdenVista(r.k);
    if (!r.curso && r.vista === "anotaciones" && info && info.anotaciones && !PANEL) {
      if (r.e !== st.anotEst) { st.anotEst = r.e; st.anotConf = null; st.anotUlt = null; }
      const k = cursoAnot(r);
      if (k && (!st.anot || st.anot.curso !== k)) await cargarAnot(k);
    }
    pintar();
    window.scrollTo(0, 0);
    if (!r.curso && r.vista === "noticias" && st.not) st.not.abrir();
  }

  /* ---------- Pantallas ---------- */
  function pintar() {
    marcoCY();
    pintarMenu();
    document.body.classList.remove("en-noticias");
    const c = caja();
    if (!c) return;
    if (st.paso === "cargando") { c.innerHTML = '<p class="vacio">Cargando…</p>'; return; }
    if (st.paso === "sinservidor") { c.innerHTML = '<div class="tarjeta"><strong>La intranet aún no está disponible.</strong><p>Falta conectarla con el servidor del colegio.</p></div>'; return; }
    if (st.paso === "apagada") {
      c.innerHTML = `<div class="tarjeta in-apagada"><strong>Esta parte de la intranet no está activa en tu colegio.</strong><p>Si la necesitas, pídela a la administración del colegio.</p></div>
        <button type="button" class="btn-texto" data-a="salir">Salir</button>`;
      return;
    }
    if (st.paso === "error") {
      c.innerHTML = `<div class="tarjeta"><strong>No se pudo abrir la intranet.</strong><p>${esc(st.error === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : st.error)}</p></div>
        <button type="button" class="btn btn--grande" data-a="reintentar">Reintentar</button>`;
      return;
    }
    if (st.paso === "entrar") return pintarEntrar(c);
    if (st.paso === "codigo") return pintarCodigo(c);
    if (st.paso === "clave") return pintarClave(c);
    if (st.paso === "pin") return pintarPin(c);
    if (st.paso === "pinNuevo") return pintarPinNuevo(c);
    if (st.paso === "panelSin") {
      c.innerHTML = `<section class="tarjeta in-entrar">
          <h1 class="in-h1">Entra primero a la intranet</h1>
          <p class="in-ayuda">Las notas de todos los cursos son para las cuentas con «Administración». Entra a la intranet con tu correo y vuelve a abrir esta opción desde el menú.</p>
          <a class="btn btn--grande" href="./">Ir a la intranet</a>
        </section>`;
      return;
    }
    if (st.paso === "panelClave") return pintarPanelClave(c);
    if (!info) { c.innerHTML = '<p class="vacio">Cargando…</p>'; return; }
    const r = ruta();
    if (r.curso && info.cursos.some((x) => x.curso === r.curso)) return pintarCurso(c, r);
    if (r.vista === "anotaciones" && info.anotaciones && !PANEL) return pintarAnot(c, r);
    if (r.vista === "extensiones" && info.extensiones && !PANEL) return pintarExtensiones(c);
    if (r.vista === "orden" && info.ordenTodos && !PANEL) return pintarOrdenTodos(c, r);
    if (r.vista && info.menu) return pintarVista(c, r);
    return pintarCursos(c);
  }

  function pintarEntrar(c) {
    c.innerHTML = `<section class="tarjeta in-entrar">
        <h1 class="in-h1">Entra a la intranet</h1>
        <p class="in-ayuda">Usa tu correo y tu contraseña. La primera vez, escribe tu correo y toca «Primera vez u olvidé mi contraseña».</p>
        <form id="inEntrar" class="in-form" novalidate>
          <label class="campo">Correo del colegio<input id="inCorreo" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="nombre@colegio.cl" value="${esc(st.correo)}" required></label>
          <label class="campo">Contraseña<input id="inClave" type="password" autocomplete="current-password" required></label>
          <label class="casilla in-compartido"><input id="inCompartido" type="checkbox"${compartido() ? " checked" : ""}><span>Este computador lo usan otras personas<small>Tu sesión se cierra sola al cerrar la pestaña o a los 30 minutos sin uso.</small></span></label>
          <div id="inMsg">${msgHtml()}</div>
          <button type="submit" class="btn btn--grande">Entrar</button>
        </form>
        <button type="button" class="btn-texto" data-a="primera">Primera vez u olvidé mi contraseña</button>
      </section>`;
    $("inEntrar").addEventListener("submit", (e) => {
      e.preventDefault();
      const correo = $("inCorreo").value.trim(), clave = $("inClave").value;
      st.correo = correo; anotarCompartido();
      if (!correo || !clave) { mensaje("Escribe tu correo y tu contraseña."); return; }
      trabajar(async () => {
        const j = await pedir("/curso/entrar", { correo, clave, corta: compartido(), equipos: leerEquipos() }).catch((e) => { if (e.datos && e.datos.pideCodigo) return e.datos; throw e; });
        // Equipo nuevo: falta el código que llega al correo (cuentas de administración y dirección, o todas si el colegio lo pide)
        if (j.pideCodigo) { st.segundoPaso = true; st.correoOculto = j.correo || correo; st.paso = "codigo"; st.msg = j.error ? { texto: j.error, tipo: "error" } : null; pintar(); return; }
        await entrarCon(j.sesion, false);
      });
    });
  }
  function pintarCodigo(c) {
    c.innerHTML = `<section class="tarjeta in-entrar">
        <h1 class="in-h1">Revisa tu correo</h1>
        <p class="in-ayuda">${st.segundoPaso ? "Es la primera vez que entras en este equipo. " : ""}Te enviamos un código de 6 números a <strong>${esc(st.correoOculto || st.correo)}</strong>. Si no llega, revisa la carpeta de spam.</p>
        <form id="inCodigo" class="in-form" novalidate>
          <label class="campo">Código<input id="inCod" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*" required></label>
          <div id="inMsg">${msgHtml()}</div>
          <button type="submit" class="btn btn--grande">Seguir</button>
        </form>
        <div class="in-fila-botones"><button type="button" class="btn-texto" data-a="otro-codigo">Pedir otro código</button><button type="button" class="btn-texto" data-a="volver-entrar">Volver</button></div>
      </section>`;
    $("inCodigo").addEventListener("submit", (e) => {
      e.preventDefault();
      const codigo = $("inCod").value.replace(/\D/g, "");
      if (codigo.length !== 6) { mensaje("El código tiene 6 números."); return; }
      trabajar(async () => {
        const j = await pedir("/curso/verificar", { quien: "profe", id: st.correo, codigo, corta: compartido() });
        sesion = j.sesion; sesionDeApp = false; guardarEquipo(j.equipo);
        if (st.segundoPaso) { st.segundoPaso = false; await entrarCon(sesion, false); return; }
        // «Olvidé mi PIN»: con el código basta; se crea otro PIN (la contraseña no cambia)
        if (st.recuperarPin) { st.recuperarPin = false; await entrarCon(sesion, false); if (info) { st.paso = "pinNuevo"; st.msg = null; pintar(); } return; }
        st.paso = "clave"; st.msg = null; pintar();
      });
    });
    $("inCod").focus();
  }
  function pintarClave(c) {
    c.innerHTML = `<section class="tarjeta in-entrar">
        <h1 class="in-h1">Crea tu contraseña</h1>
        <p class="in-ayuda">Al menos 10 caracteres. Lo más fácil de recordar y difícil de adivinar son tres palabras sin relación. Si ya tenías una, esta la reemplaza.</p>
        <form id="inClaveNueva" class="in-form" novalidate>
          <input type="email" autocomplete="username" value="${esc(st.correo)}" hidden>
          <label class="campo">Contraseña nueva<input id="inC1" type="password" autocomplete="new-password" minlength="10" required></label>
          <label class="campo">Repítela<input id="inC2" type="password" autocomplete="new-password" minlength="10" required></label>
          <div id="inMsg">${msgHtml()}</div>
          <button type="submit" class="btn btn--grande">Guardar y entrar</button>
        </form>
      </section>`;
    $("inClaveNueva").addEventListener("submit", (e) => {
      e.preventDefault();
      const a = $("inC1").value, b = $("inC2").value;
      if (a.length < 10) { mensaje("La contraseña debe tener al menos 10 caracteres."); return; }
      if (a !== b) { mensaje("Las dos contraseñas no son iguales."); return; }
      trabajar(async () => { const j = await pedir("/curso/clave", { sesion, clave: a }); guardarEquipo(j.equipo); await entrarCon(j.sesion || sesion, false); });
    });
  }
  // «Notas de todos los cursos» muestra a todo el colegio: pide la contraseña una vez al día
  function pintarPanelClave(c) {
    c.innerHTML = `<section class="tarjeta in-entrar">
        <h1 class="in-h1">Escribe tu contraseña</h1>
        <p class="in-ayuda">Aquí se ven las notas de todo el colegio: por seguridad, se pide una vez al día.</p>
        <form id="inPanelClave" class="in-form" novalidate>
          <label class="campo">Contraseña<input id="inPClave" type="password" autocomplete="current-password" required></label>
          <div id="inMsg">${msgHtml()}</div>
          <button type="submit" class="btn btn--grande">Seguir</button>
        </form>
      </section>`;
    $("inPanelClave").addEventListener("submit", (e) => {
      e.preventDefault();
      const clave = $("inPClave").value;
      if (!clave) { mensaje("Escribe tu contraseña."); return; }
      trabajar(async () => {
        const j = await pedir("/colegio/confirmar", { sesion: leerCorta() || leer(SESION), clave });
        if (leerCorta()) guardarCorta(j.sesion); else guardar(SESION, j.sesion);
        credPanel = credencialesPanel(); await entrarCon("panel", false);
      });
    });
    $("inPClave").focus();
  }
  async function entrarCon(s, deApp) {
    sesion = s; sesionDeApp = !!deApp;
    st.msg = null; st.paso = "cargando"; pintar();
    try { info = await conSesion("/curso/intranet"); }
    catch (e) {
      if (e && e.apagada) { if (!deApp) guardar(SESION, sesion); st.paso = "apagada"; pintar(); return; }
      // La sesión ya no sirve: a entrar de nuevo (la de la app no se toca)
      if (PANEL && e && (e.salir || /token/.test(e.message || ""))) { st.paso = "panelSin"; pintar(); return; }
      if (pideClave(e)) { st.paso = "panelClave"; pintar(); return; }
      if (e && e.salir) {
        sesion = ""; sesionDeApp = false; guardar(SESION, null); guardarCorta(null);
        st.paso = conPin() ? "pin" : "entrar"; pintar(); if (!deApp && !conPin()) mensaje("Tu sesión venció. Vuelve a entrar."); return;
      }
      info = null; st.paso = "error"; st.error = (e && e.message) || ""; pintar();
      return;
    }
    if (info.nuevaSesion) { sesion = info.nuevaSesion; if (deApp) sesionDeApp = false; }
    if (!PANEL && (!deApp || info.nuevaSesion)) {
      if (conPin() || compartido()) { guardarCorta(sesion); guardar(SESION, null); } else guardar(SESION, sesion);
      guardar(SIN_APP, null);
    }
    $("quien").textContent = PANEL ? nombreColegio() : [info.nombre, nombreColegio()].filter(Boolean).join(" · ");
    st.paso = "listo";
    mostrar();
  }

  /* ---------- Menú (interruptor «intranet_menu») ----------
     En el computador queda al costado (el botón de tres rayas lo esconde o lo muestra); en el celular se abre encima.
     Cada grupo se abre y se cierra (se recuerda en este equipo). Lo que es de un curso (notas, apoyos, sala…) va al curso
     que se está mirando o, si no, a elegir el curso. */
  const MENU_PC = "idoc-intranet-menu", MENU_GRUPOS = "idoc-intranet-menu-grupos";
  const MICO = {
    numeros: ico('<path d="M10 12h11"/><path d="M10 18h11"/><path d="M10 6h11"/><path d="M4 10h2"/><path d="M4 6h1v4"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>'),
    pieza: ico('<path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/>'),
    inicio: ico('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>'),
    libro: ico('<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3Z"/>'),
    clases: ico('<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>'),
    plan: ico('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>'),
    oa: ico('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>'),
    subir: ico('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>'),
    barras: ico('<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>'),
    informe: ico('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 18v-2"/><path d="M12 18v-4"/><path d="M16 18v-6"/>'),
    grupo: ico('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
    jefe: ico('<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9Z"/>'),
    anotacion: ico('<path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4"/><path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><path d="M21.4 5.6a2.1 2.1 0 1 0-3-3L12.5 8.5l-1 4 4-1Z"/>'),
    entrevista: ico('<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2Z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>'),
    alerta: ico('<path d="m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>'),
    agenda: ico('<path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h5"/><circle cx="16" cy="16" r="6"/><path d="M16 14v2l1 1"/>'),
    calendario: ico('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/>'),
    mensajes: ico('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>'),
    perfil: ico('<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>'),
    salir: ico('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>'),
    cerrar: ico('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
    ext: ico('<path d="M7 17 17 7"/><path d="M7 7h10v10"/>'),
    flecha: ico('<path d="m6 9 6 6 6-6"/>'),
    noticia: ico('<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>'),
    prueba: ico('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/>'),
    lapiz: ico('<path d="M12 20h9"/><path d="M16.38 3.62a1 1 0 0 1 3 3L7.37 18.64a2 2 0 0 1-.86.5l-2.87.84a.5.5 0 0 1-.62-.62l.84-2.87a2 2 0 0 1 .5-.86z"/>'),
    camara: ico('<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>'),
    resultados: ico('<path d="M21 12c.55 0 1-.45.95-1A10 10 0 0 0 13 2.05c-.55-.06-1 .4-1 .95v8a1 1 0 0 0 1 1z"/><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/>'),
    ayuda: ico('<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>'),
  };
  /* ext: se abre en la app (o en el sitio); "" = esa función está apagada → «Pronto». curso: pestaña de un curso.
     Sin destino: aún no existe → «Pronto», con lo que hará (d). */
  function menuDef() {
    const grupos = [
      { g: "notas", t: "Notas", ico: "barras", items: [
        { id: "notas", t: "Notas", ico: "notas", curso: "notas", activo: !!info.notas },
      ] },
      { g: "clases", t: "Clases y planificación", ico: "libro", items: [
        { id: "materiales", t: "Banco de materiales", ico: "libro", vista: true, activo: !!info.materiales },
        { id: "materiales-panel", t: "Revisar materiales", ico: "resultados", vista: true, activo: !!info.materiales && esDirectivo() },
      ] },
      { g: "pruebas", t: "Pruebas", ico: "prueba", items: [
        { id: "pruebas", t: "Mis pruebas", ico: "prueba", vista: true, activo: !!info.pruebas },
        { id: "pruebas-crear", t: "Crear prueba", ico: "lapiz", vista: true, activo: !!info.pruebas },
        { id: "pruebas-corregir", t: "Corregir con la cámara", ico: "camara", vista: true, activo: !!info.pruebas },
        { id: "pruebas-cursos", t: "Resultados por curso", ico: "resultados", vista: true, activo: !!info.pruebas },
        { id: "pruebas-ayuda", t: "Ayuda de pruebas", ico: "ayuda", vista: true, activo: !!info.pruebas },
      ] },
      { g: "estudiantes", t: "Mis estudiantes", ico: "grupo", items: [
        { id: "jefatura", t: "Jefatura", ico: "jefe", vista: true },
        { id: "apoyos", t: "Estudiantes PIE y con apoyo", ico: "apoyos", curso: "apoyos", activo: true },
        { id: "sala", t: "Orden de la sala", ico: "sala", curso: "sala", activo: true },
        { id: "anotaciones", t: "Anotaciones", ico: "anotacion", vista: true, activo: !!info.anotaciones },
        { id: "entrevistas", t: "Registro de entrevistas", ico: "entrevista", vista: true, activo: !!info.entrevistas },
        ...(info.ordenTodos ? [{ id: "orden", t: "Orden de las listas", ico: "numeros", vista: true, activo: true }] : []),
      ] },
      { g: "agenda", t: !info.noticias ? "Agenda" : info.agenda ? "Agenda y noticias" : "Noticias", ico: info.noticias && !info.agenda ? "noticia" : "calendario", items: [
        { id: "agenda", t: "Agenda de mis cursos", ico: "agenda", vista: true, activo: !!info.agenda },
        { id: "noticias", t: "Noticias", ico: "noticia", vista: true, activo: !!info.noticias, n: porVerNot() },
      ] },
      { g: "herramientas", t: "Administración", ico: "pieza", items: info.admin ? [
        { id: "admin", t: "Administración del colegio", ico: "pieza", ext: "../admin/", sitio: true },
        ...(info.notas ? [{ id: "todas", t: "Notas de todos los cursos", ico: "notas", ext: "./?panel", sitio: true }] : []),
      ] : [] },
    ];
    // Solo lo que el colegio tiene activo (nada de «Pronto»)
    return grupos.map((g) => ({ ...g, items: g.items.filter((x) => x.activo !== false) })).filter((g) => g.items.length);
  }
  const itemMenu = (id) => menuDef().flatMap((g) => g.items).find((x) => x.id === id) || null;
  const grupoDe = (id) => menuDef().find((g) => g.items.some((x) => x.id === id)) || null;
  const iniciales = (n) => String(n || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
  const jefaturas = () => ((info && info.cursos) || []).filter((x) => x.jefe).map((x) => x.curso);
  const rolTexto = () => { const j = jefaturas(); return j.length ? `Profesor/a jefe de ${listaY(j)}` : `Docente · ${plural(((info && info.cursos) || []).length, "curso", "cursos")}`; };
  const esPC = () => window.matchMedia("(min-width: 1100px)").matches;
  const gruposCerrados = () => { try { const v = JSON.parse(leer(MENU_GRUPOS) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  function menuActivo() {
    const r = ruta();
    if (r.curso) return { notas: "notas", graficos: "estadisticas", apoyos: "apoyos", sala: "sala" }[r.pestana] || "";
    if (r.vista === "pronto") return r.k;
    return r.vista || "inicio";
  }
  // Adónde lleva cada opción y cómo se ve: en la intranet, en la app (↗) o «Pronto»
  function destino(it) {
    const r = ruta();
    if ("ext" in it) return it.ext ? { href: it.ext, ext: it.sitio ? "sitio" : "app" } : { href: "#" + new URLSearchParams({ v: "pronto", k: it.id }), pronto: true };
    if (it.curso) {
      if (!it.activo) return { href: "#" + new URLSearchParams({ v: "pronto", k: it.id }), pronto: true };
      return { href: r.curso ? "#" + new URLSearchParams({ c: r.curso, p: it.curso }) : "#v=" + it.id };
    }
    if (it.vista) return it.activo === false ? { href: "#" + new URLSearchParams({ v: "pronto", k: it.id }), pronto: true } : { href: "#v=" + it.id };
    return { href: "#" + new URLSearchParams({ v: "pronto", k: it.id }), pronto: true };
  }
  function htmlMenu() {
    const act = menuActivo(), cerrados = gruposCerrados();
    const opcion = (it) => {
      const dd = destino(it), activo = act === it.id;
      const tit = dd.ext ? ' title="Se abre en otra pantalla"' : "";
      return `<li><a class="in-menu__item${activo ? " is-activo" : ""}${dd.pronto ? " is-pronto" : ""}" href="${esc(dd.href)}"${activo ? ' aria-current="page"' : ""}${tit}>
          ${MICO[it.ico] || ICONOS[it.ico] || ""}<span class="in-menu__t">${esc(it.t)}</span>${it.n ? `<span class="in-menu__n">${it.n}<span class="in-oculto"> por ver</span></span>` : ""}${dd.pronto ? '<span class="in-menu__pronto">Pronto</span>' : dd.ext ? `<span class="in-menu__ext">${MICO.ext}<span class="in-oculto">(otra pantalla)</span></span>` : ""}</a></li>`;
    };
    const grupo = (g) => {
      const abierto = !cerrados.includes(g.g) || g.items.some((x) => x.id === act);
      return `<div class="in-menu__grupo in-menu__grupo--${g.g}">
          <button type="button" class="in-menu__gcab" data-m="grupo" data-g="${g.g}" aria-expanded="${abierto}" aria-controls="inMenu-${g.g}">
            <span class="in-menu__gico">${MICO[g.ico]}</span><span class="in-menu__gt">${esc(g.t)}</span><span class="in-menu__flecha">${MICO.flecha}</span></button>
          <ul class="in-menu__items" id="inMenu-${g.g}"${abierto ? "" : " hidden"}>${g.items.map(opcion).join("")}</ul>
        </div>`;
    };
    return `<div class="in-menu__cab"><span class="in-menu__marca">Menú</span><button type="button" class="in-menu__cerrar" data-m="cerrar" aria-label="Cerrar el menú">${MICO.cerrar}</button></div>
      <a class="in-menu__perfil${act === "perfil" ? " is-activo" : ""}" href="#v=perfil"><span class="in-avatar" aria-hidden="true">${esc(iniciales(info.nombre))}</span>
        <span class="in-menu__quien"><strong>${esc(info.nombre || "Profesor/a")}</strong><small>${esc(rolTexto())}</small></span></a>
      <ul class="in-menu__items in-menu__items--sueltos">${[{ id: "inicio", t: "Inicio", ico: "inicio" }].map((it) => `<li><a class="in-menu__item${act === "inicio" ? " is-activo" : ""}" href="#"${act === "inicio" ? ' aria-current="page"' : ""}>${MICO.inicio}<span class="in-menu__t">Inicio · mis cursos</span></a></li>`).join("")}</ul>
      ${menuDef().map(grupo).join("")}
      <ul class="in-menu__items in-menu__items--pie">
        <li><a class="in-menu__item${act === "perfil" ? " is-activo" : ""}" href="#v=perfil">${MICO.perfil}<span class="in-menu__t">Mi perfil</span></a></li>
        <li><button type="button" class="in-menu__item" data-m="salir">${MICO.salir}<span class="in-menu__t">Cerrar sesión</span></button></li>
      </ul>`;
  }
  function pintarMenu() {
    const nav = $("inMenu"), btn = $("inMenuBtn"), fondo = $("inMenuFondo");
    const on = !PANEL && st.paso === "listo" && !!info && !!info.menu;
    document.body.classList.toggle("con-menu", on);
    document.body.classList.toggle("menu-cerrado", on && leer(MENU_PC) === "cerrado");
    if (btn) { btn.hidden = !on; btn.setAttribute("aria-expanded", String(on && (esPC() ? leer(MENU_PC) !== "cerrado" : !!(nav && nav.classList.contains("is-abierto"))))); btn.setAttribute("aria-label", esPC() ? (leer(MENU_PC) === "cerrado" ? "Mostrar el menú" : "Esconder el menú") : "Abrir el menú"); }
    if (!nav) return;
    if (!on) { nav.hidden = true; nav.classList.remove("is-abierto"); if (fondo) fondo.hidden = true; document.body.classList.remove("menu-abierto"); nav.innerHTML = ""; return; }
    nav.hidden = false;
    const y = nav.scrollTop; nav.innerHTML = htmlMenu(); nav.scrollTop = y;
    altoBarra();
  }
  // El menú queda justo debajo de la barra de arriba
  const altoBarra = () => { const b = document.querySelector(".barra"); if (b) document.documentElement.style.setProperty("--in-barra", b.offsetHeight + "px"); };
  window.addEventListener("resize", () => { altoBarra(); if (esPC()) cerrarMenu(true); if (document.body.classList.contains("con-menu")) pintarMenu(); });
  function abrirMenu() {
    const nav = $("inMenu");
    if (!nav || nav.hidden) return;
    nav.classList.add("is-abierto"); $("inMenuFondo").hidden = false; document.body.classList.add("menu-abierto");
    $("inMenuBtn").setAttribute("aria-expanded", "true");
    const f = nav.querySelector(".is-activo") || nav.querySelector("a, button"); if (f) setTimeout(() => f.focus({ preventScroll: true }), 50);
  }
  function cerrarMenu(sinFoco) {
    const nav = $("inMenu");
    if (!nav || !nav.classList.contains("is-abierto")) return;
    nav.classList.remove("is-abierto"); $("inMenuFondo").hidden = true; document.body.classList.remove("menu-abierto");
    $("inMenuBtn").setAttribute("aria-expanded", "false");
    if (!sinFoco) $("inMenuBtn").focus({ preventScroll: true });
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("#inMenuBtn")) {
      if (esPC()) { guardar(MENU_PC, leer(MENU_PC) === "cerrado" ? null : "cerrado"); pintarMenu(); }
      else if ($("inMenu").classList.contains("is-abierto")) cerrarMenu(); else abrirMenu();
      return;
    }
    if (e.target.closest("#inMenuFondo")) { cerrarMenu(); return; }
    const nav = e.target.closest("#inMenu");
    if (!nav) return;
    const m = e.target.closest("[data-m]");
    if (m && m.dataset.m === "cerrar") { cerrarMenu(); return; }
    if (m && m.dataset.m === "grupo") {
      const l = gruposCerrados().filter((x) => x !== m.dataset.g), abierto = m.getAttribute("aria-expanded") === "true";
      if (abierto) l.push(m.dataset.g);
      guardar(MENU_GRUPOS, JSON.stringify(l));
      m.setAttribute("aria-expanded", String(!abierto)); $("inMenu-" + m.dataset.g).hidden = abierto;
      return;
    }
    if (m && m.dataset.m === "salir") { cerrarMenu(true); salir(true); return; }
    // Al elegir una opción en el celular, el menú se cierra
    if (e.target.closest("a")) cerrarMenu(true);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("inMenu") && $("inMenu").classList.contains("is-abierto")) cerrarMenu(); });

  /* ---------- Páginas del menú: elegir el curso, Jefatura, Mi perfil y las que vienen «Pronto» ---------- */
  function htmlPin() {
    if (compartido() && !conPin()) return '<div class="tarjeta in-pin-caja"><strong>Marcaste que este computador lo usan otras personas.</strong><p class="in-ayuda">Tu sesión se cierra sola al cerrar la pestaña, o a las 12 horas. Si te vas antes, toca «Cerrar sesión».</p></div>';
    return `<div class="tarjeta in-pin-caja">${conPin()
      ? '<strong>Esta intranet está protegida con tu PIN.</strong><div class="in-fila-botones"><button type="button" class="btn-texto" data-a="pin-cambiar">Cambiar PIN</button><button type="button" class="btn-texto" data-a="pin-quitar">Quitar PIN</button></div>'
      : '<strong>Ya no tienes que volver a entrar en este equipo.</strong><p class="in-ayuda">Si quieres, protégela con un PIN de 4 números: se pide al abrir la intranet.</p><button type="button" class="btn btn--suave btn--chico" data-a="pin-cambiar">Poner un PIN</button>'}</div>`;
  }
  function pintarVista(c, r) {
    const cursos = ordenarCursos(info.cursos);
    const cab = (it, titulo, ayuda) => { const g = it && grupoDe(it.id);
      return `<div id="inMsg">${msgHtml()}</div><div class="in-vista-cab">${it ? `<span class="in-vista-ico in-menu__grupo--${g ? g.g : "inicio"}">${MICO[it.ico] || ICONOS[it.ico] || ""}</span>` : ""}<div><h1 class="in-h1">${esc(titulo)}</h1>${ayuda ? `<p class="in-ayuda">${ayuda}</p>` : ""}</div></div>${htmlBorr({ v: r.vista })}`; };
    const it = itemMenu(r.vista === "pronto" ? r.k : r.vista);
    if ((info.clases || (info.agenda && r.vista === "agenda")) && VISTAS_CL.includes(r.vista)) return { clases: pintarMisClases, planificaciones: pintarPlanificaciones, oa: pintarOa, agenda: pintarAgenda, calendario: pintarCalendario }[r.vista](c, r, cab);
    if (VISTAS_SEG.includes(r.vista) && info[r.vista]) return { informes: pintarInformes, entrevistas: pintarEntrevistas, alertas: pintarAlertas }[r.vista](c, r, cab);
    if (esVistaCY(r.vista) && info.pruebas) return pintarPruebas(c);
    if (r.vista === "materiales" && info.materiales) return pintarMateriales(c, r, cab);
    if (r.vista === "materiales-panel" && info.materiales && esDirectivo()) return pintarPanelMat(c, cab);
    if (r.vista === "noticias" && info.noticias) return pintarNoticias(c, cab);
    if (r.vista === "perfil") {
      const j = jefaturas();
      c.innerHTML = cab({ id: "perfil", ico: "perfil" }, "Mi perfil", "") + `
        <section class="tarjeta in-perfil"><span class="in-avatar in-avatar--grande" aria-hidden="true">${esc(iniciales(info.nombre))}</span>
          <div><strong>${esc(info.nombre || "Profesor/a")}</strong><span>${esc(info.correo || "")}</span><span>${esc(rolTexto())}</span></div></section>
        <section class="tarjeta in-perfil__bloque"><h2>Mis cursos ${esc(info.anio)}</h2>
          <p class="in-chips">${cursos.map((x) => `<span class="in-chip${x.jefe ? " in-chip--oro" : ""}">${esc(x.curso)}${x.jefe ? " · jefatura" : ""}</span>`).join("") || "Aún no tienes cursos."}</p>
          <p class="in-ayuda">Si falta o sobra un curso${j.length ? "" : " o tu jefatura"}, pide a la administración del colegio que lo corrija.</p></section>
        ${htmlPin()}
        <section class="tarjeta in-perfil__bloque"><h2>Tamaño de la letra</h2><p class="in-ayuda">Usa las tres «A» de arriba: la más grande agranda todo. Queda guardado en este equipo.</p></section>
        <button type="button" class="btn btn--suave in-perfil__salir" data-a="salir">${MICO.salir}<span>Cerrar sesión</span></button>`;
      return;
    }
    if (r.vista === "jefatura") {
      const mios = cursos.filter((x) => x.jefe);
      const enlace = (curso, p, t) => `<a class="btn btn--suave btn--chico" href="#${new URLSearchParams({ c: curso, p })}">${t}</a>`;
      c.innerHTML = cab(itemMenu("jefatura"), "Jefatura", mios.length ? "Tu curso como profesor/a jefe: aquí anotas a los estudiantes con apoyo y armas el orden de la sala." : "")
        + (mios.length ? mios.map((x) => `<section class="tarjeta in-jefatura">
            <div class="in-jefatura__cab"><h2>${esc(x.curso)}</h2><span class="in-chip in-chip--oro">Eres profesor/a jefe</span></div>
            <p class="in-ayuda">${plural(x.estudiantes, "estudiante", "estudiantes")} · ${x.apoyos ? plural(x.apoyos, "con apoyo", "con apoyo") : "nadie con apoyo anotado"} · ${x.sala ? "orden de sala listo" : "sin orden de sala"}</p>
            <div class="in-fila-botones in-jefatura__acc">${enlace(x.curso, "apoyos", "Estudiantes con apoyo")}${enlace(x.curso, "sala", "Orden de la sala")}${info.notas ? enlace(x.curso, "notas", "Notas del curso") : ""}${info.graficos ? enlace(x.curso, "graficos", "Estadísticas") : ""}${info.observaciones ? enlace(x.curso, "observaciones", "Observaciones e informes de notas") : ""}</div>
          </section>`).join("")
          : `<div class="tarjeta"><strong>No tienes jefatura en la intranet.</strong><p class="in-ayuda">Si eres profesor/a jefe, entra a tu curso desde «Inicio» y márcalo, o pide a la administración del colegio que te asigne.</p></div>`);
      return;
    }
    if (r.vista === "pronto" && it) {
      c.innerHTML = cab(it, it.t, "") + `<section class="tarjeta in-pronto"><span class="in-menu__pronto">Pronto</span>
          <p>${esc(it.d || "Esta sección está en preparación.")}</p>
          <p class="in-ayuda">Esta sección todavía está en preparación. Cuando esté lista, aparecerá aquí mismo.</p>
          <a class="btn btn--suave btn--chico" href="#">Volver al inicio</a></section>`;
      return;
    }
    // Opciones de un curso: primero se elige el curso
    if (it && it.curso && it.activo) {
      const fila = (x) => `<li><button type="button" class="in-curso" data-a="curso" data-c="${esc(x.curso)}" data-p="${it.curso}">
          <span class="in-curso__nombre">${esc(x.curso)}</span>
          ${x.jefe ? '<span class="in-curso__jefe"><span class="in-chip in-chip--oro">Eres profesor/a jefe</span></span>' : ""}
          <span class="in-curso__datos">${plural(x.estudiantes, "estudiante", "estudiantes")}${it.curso === "apoyos" ? ` · ${x.apoyos ? plural(x.apoyos, "con apoyo", "con apoyo") : "nadie con apoyo anotado"}` : it.curso === "sala" ? ` · ${x.sala ? "orden de sala listo" : "sin orden de sala"}` : ""}</span>
        </button></li>`;
      c.innerHTML = cab(it, it.t, "Elige el curso.") + (cursos.length ? `<ul class="in-cursos">${cursos.map(fila).join("")}</ul>` : '<p class="vacio">Aún no tienes cursos en la lista del colegio.</p>');
      return;
    }
    pintarCursos(c);
  }

  /* ---------- Inicio con el menú: una tarjeta por asignatura y curso, con el color de la asignatura en los horarios
     del sitio y, si el profesor quiere, una imagen de fondo muy suave (queda solo en este equipo) ---------- */
  const PALETA_HOR = ["#cfe3ff", "#ffd9c2", "#d4f0d9", "#f6d4ec", "#fff0b3", "#d9d4f7", "#c8eef0", "#ffd3d3", "#e4ecc4", "#f1dcc4", "#d0e6f5", "#ecd5f2", "#d9f2c4", "#fde2b8", "#cde0dc", "#f3cfd9"];
  const normA = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  function colorAsig(a) {
    const col = (sitio && sitio.colores) || {};
    const k = Object.keys(col).find((x) => normA(x) === normA(a));
    if (k && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(col[k]).trim())) return String(col[k]).trim();
    return PALETA_HOR[[...normA(a)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % PALETA_HOR.length];
  }
  const FONDOS = "idoc-intranet-fondos";
  const fondos = () => { try { const o = JSON.parse(leer(FONDOS) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } };
  const guardarFondos = (o) => { try { localStorage.setItem(FONDOS, JSON.stringify(o)); return true; } catch (e) { return false; } };
  // La foto se achica (lado mayor 640 px, JPEG) para que quepa en el equipo
  function ponerFondo(k, archivo) {
    if (!/^image\//.test(archivo.type || "")) { mensaje("Elige una imagen (foto .jpg o .png)."); return; }
    const lector = new FileReader();
    lector.onload = () => {
      const img = new Image();
      img.onload = () => {
        const f = Math.min(1, 640 / Math.max(img.width, img.height)), cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(img.width * f)); cv.height = Math.max(1, Math.round(img.height * f));
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        const o = fondos(); o[k] = cv.toDataURL("image/jpeg", 0.72);
        if (!guardarFondos(o)) { mensaje("No cupo la imagen en este equipo. Prueba con otra o quita alguna."); return; }
        pintar();
      };
      img.onerror = () => mensaje("No pude abrir esa imagen. Prueba con una foto .jpg o .png.");
      img.src = lector.result;
    };
    lector.onerror = () => mensaje("No pude leer esa imagen.");
    lector.readAsDataURL(archivo);
  }
  document.addEventListener("change", (e) => {
    const i = e.target && e.target.matches && e.target.matches("input[data-fondo]") ? e.target : null;
    if (i && i.files && i.files[0]) { ponerFondo(i.dataset.fondo, i.files[0]); i.value = ""; }
  });
  const CAMARA = ico('<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3"/>');
  function pintarInicio(c, cursos) {
    const fo = fondos(), tarjetas = [];
    cursos.forEach((x) => {
      const lista = x.hago ? (x.asigs || []).filter((a) => a !== "*") : [];
      lista.forEach((a) => tarjetas.push({ x, asig: a, titulo: a, color: colorAsig(a) }));
      if (x.hago && (!lista.length || (x.asigs || []).includes("*"))) tarjetas.push({ x, asig: "", titulo: (x.asigs || []).includes("*") ? "Todas las asignaturas (generalista)" : "Todas las asignaturas", color: "#f3d4de" });
      if (!x.hago && x.jefe) tarjetas.push({ x, asig: "", titulo: "Jefatura", color: "#fde7b0" });
    });
    const tarjeta = (t) => {
      const k = t.x.curso + "|" + t.asig, img = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(fo[k] || "") ? fo[k] : "";
      return `<li class="in-clase${img ? " con-imagen" : ""}" style="--c:${t.color};${img ? `--img:url('${img}')` : ""}">
          <button type="button" class="in-clase__ir" data-a="curso" data-c="${esc(t.x.curso)}" data-s="${esc(t.asig)}">
            <span class="in-clase__asig">${esc(t.titulo)}</span>
            <span class="in-clase__curso">${esc(t.x.curso)}</span>
            <span class="in-clase__datos">${plural(t.x.estudiantes, "estudiante", "estudiantes")} · ${t.x.apoyos ? plural(t.x.apoyos, "con apoyo", "con apoyo") : "nadie con apoyo anotado"}</span>
            ${t.x.jefe ? '<span class="in-chip in-chip--oro">Eres profesor/a jefe</span>' : t.x.jefeNombre ? `<span class="in-clase__jefe">Profesor/a jefe: ${esc(t.x.jefeNombre)}</span>` : ""}
          </button>
          <label class="in-clase__foto" title="${img ? "Cambiar la imagen de fondo" : "Poner una imagen de fondo"}">${CAMARA}<span class="in-oculto">${img ? "Cambiar" : "Poner"} una imagen de fondo en ${esc(t.titulo)}, ${esc(t.x.curso)}</span><input type="file" accept="image/*" class="in-oculto" data-fondo="${esc(k)}"></label>
          ${img ? `<button type="button" class="in-clase__quitar" data-a="fondo-quitar" data-k="${esc(k)}" title="Quitar la imagen de fondo" aria-label="Quitar la imagen de fondo de ${esc(t.titulo)}, ${esc(t.x.curso)}">${MICO.cerrar}</button>` : ""}
        </li>`;
    };
    c.innerHTML = `<div id="inMsg">${msgHtml()}</div>
      <h1 class="in-h1">Hola${info.nombre ? ", " + esc(primerNombre(info.nombre)) : ""}</h1>
      <p class="in-ayuda">Tus clases ${esc(info.anio)}. Toca una para ver ${info.notas ? "sus notas, " : ""}a los estudiantes que necesitan apoyo y el orden de la sala.</p>
      ${htmlBorrInicio()}
      ${htmlNotInicio()}
      ${htmlHoy()}
      ${tarjetas.length ? `<ul class="in-clases">${tarjetas.map(tarjeta).join("")}</ul>
        <p class="pie-nota">Cada asignatura tiene su color. Con la cámara le pones una imagen de fondo a una tarjeta (queda en este equipo).</p>`
        : '<div class="tarjeta"><strong>Aún no tienes cursos en la lista del colegio.</strong><p>Pide a la administración del colegio que te agregue con tus cursos.</p></div>'}`;
  }

  /* ---------- Clases y planificación (interruptor «Mis clases, planificaciones y agenda en la intranet docente», con el menú) ----------
     El horario del profesor sale del horario de cada curso (sitio.horarios) y de las asignaturas que hace en él (las que marcó
     la administración; «*» = generalista: todas menos las de especialidad, igual que en el servidor). Con eso:
     «Mis clases» (la semana con sus fechas, y por curso y asignatura cada clase con lo planificado y si se hizo),
     «Planificaciones» (el Word se lee en este equipo con js/planificacion-docx.js), «Cobertura curricular (OA)», «Agenda»
     (fechas de pruebas y trabajos de los cursos) y el calendario del colegio. Sin clases los feriados del calendario del
     sitio, fuera del año escolar ni en vacaciones de invierno (fechas de «Ajustes»). */
  const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"], DIAS_C = ["Lun", "Mar", "Mié", "Jue", "Vie"];
  const ESPECIALIDAD = /m[uú]sica|ingl[eé]s|educaci[oó]n f[ií]sica|^e\.\s*f\.|religi[oó]n/i;
  const TIPO_FE = { prueba: "Prueba", trabajo: "Trabajo", salida: "Salida pedagógica", reunion: "Reunión", actividad: "Actividad", otro: "Otro" };
  const TIPO_EV = { feriado: "Feriado", evaluacion: "Evaluación", evento: "Actividad", reunion: "Reunión" };
  const isoDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const diaDe = (iso) => { const [y, m, d] = String(iso).split("-").map(Number); return new Date(y, m - 1, d); };
  const esIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && isoDe(diaDe(v)) === v;
  const masDias = (iso, n) => { const d = diaDe(iso); d.setDate(d.getDate() + n); return isoDe(d); };
  const lunesDe = (iso) => { const d = diaDe(iso); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDe(d); };
  const diaSem = (iso) => (diaDe(iso).getDay() + 6) % 7; // 0 = lunes … 6 = domingo
  const fechaDia = (iso, largo) => { const d = diaDe(iso), w = diaSem(iso), nom = w < 5 ? (largo ? DIAS[w] : DIAS_C[w]) : largo ? (w === 5 ? "Sábado" : "Domingo") : (w === 5 ? "Sáb" : "Dom");
    return largo ? `${nom} ${d.getDate()} de ${MESES[d.getMonth()]}` : `${nom} ${d.getDate()}`; };
  const fechaDiaMes = (iso) => `${fechaDia(iso)} ${MESES[diaDe(iso).getMonth()].slice(0, 3)}`;
  const mesTxt = (m) => { const [y, n] = m.split("-").map(Number); return `${MESES[n - 1]} ${y}`; };
  const mesMas = (m, n) => { const [y, x] = m.split("-").map(Number), d = new Date(y, x - 1 + n, 1); return isoDe(d).slice(0, 7); };
  const horasDe = (h) => (String(h || "").match(/\d{1,2}:\d{2}/g) || []).map((t) => t.padStart(5, "0"));
  const asigsCelda = (celda) => String(celda || "").split(/\s*\|\s*/).map((x) => { x = x.trim(); return /^Taller/i.test(x) ? x : x.split(" · ")[0].trim(); })
    .filter((a) => a && !/^(recreo|colaci[oó]n|almuerzo)$/i.test(a));
  const hagoAsig = (x, a) => (x.asigs || []).some((y) => y !== "*" && normA(y) === normA(a)) || ((x.asigs || []).includes("*") && !ESPECIALIDAD.test(a));
  const claveCA = (curso, asig) => curso + "~" + asig;
  const partesCA = (k) => { const i = String(k || "").indexOf("~"); return i < 0 ? ["", ""] : [k.slice(0, i), k.slice(i + 1)]; };
  const nombrePl = (p) => `${p.n ? "Clase " + p.n + " · " : ""}${p.titulo || ""}`;
  const hashCl = (o) => "#" + new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v != null));

  // Mi horario: los bloques de cada día (los seguidos de la misma clase, sin recreo entre medio, son una sola clase)
  let horarioCache = null;
  function miHorario() {
    if (horarioCache && horarioCache.info === info && horarioCache.sitio === sitio) return horarioCache;
    const hor = (sitio && sitio.horarios && sitio.horarios.cursos) || [];
    const bloques = [], sinAsigs = [], sinHorario = [];
    ordenarCursos(info.cursos).filter((x) => x.hago).forEach((x) => {
      const hc = hor.find((h) => h.nombre === x.curso);
      if (!hc) { sinHorario.push(x.curso); return; }
      if (!(x.asigs || []).length) { sinAsigs.push(x.curso); return; }
      (hc.filas || []).forEach((f) => {
        const [ini, fin] = horasDe(f.hora);
        if (!ini || !fin) return;
        (f.celdas || []).slice(0, 5).forEach((celda, dia) => asigsCelda(celda).filter((a) => hagoAsig(x, a)).forEach((asig) => bloques.push({ dia, ini, fin, curso: x.curso, asig })));
      });
    });
    const sesiones = [];
    [...bloques].sort((a, b) => a.dia - b.dia || a.curso.localeCompare(b.curso) || a.asig.localeCompare(b.asig) || a.ini.localeCompare(b.ini)).forEach((b) => {
      const u = sesiones[sesiones.length - 1];
      if (u && u.dia === b.dia && u.curso === b.curso && u.asig === b.asig && u.fin === b.ini) { u.fin = b.fin; u.bloques++; } else sesiones.push({ ...b, bloques: 1 });
    });
    sesiones.sort((a, b) => a.dia - b.dia || a.ini.localeCompare(b.ini) || a.curso.localeCompare(b.curso));
    const filas = [...new Map(bloques.map((b) => [b.ini + "-" + b.fin, { ini: b.ini, fin: b.fin }])).values()].sort((a, b) => a.ini.localeCompare(b.ini) || a.fin.localeCompare(b.fin));
    horarioCache = { info, sitio, bloques, sesiones, filas, sinAsigs, sinHorario };
    return horarioCache;
  }
  // Cursos y asignaturas del profesor: los del horario y los que tienen clases planificadas
  function paresCl() {
    const o = ordenHorarios(), pos = (c) => (o.indexOf(c) + 1) || 999;
    const l = new Set(miHorario().sesiones.map((s) => claveCA(s.curso, s.asig)));
    ((st.cl && st.cl.datos && st.cl.datos.clases) || []).forEach((p) => l.add(claveCA(p.curso, p.asig)));
    return [...l].sort((a, b) => { const [ca, aa] = partesCA(a), [cb, ab] = partesCA(b); return pos(ca) - pos(cb) || ca.localeCompare(cb, "es", { numeric: true }) || aa.localeCompare(ab, "es"); });
  }
  // Un día sin clases: antes o después del año escolar, vacaciones de invierno o feriado
  function diaLibre(iso) {
    const a = (info && info.anioClases) || {};
    if (a.inicio && iso < a.inicio) return "Aún no empiezan las clases";
    if (a.fin && iso > a.fin) return "Terminaron las clases";
    if (a.invInicio && a.invFin && iso >= a.invInicio && iso <= a.invFin) return "Vacaciones de invierno";
    const f = ((sitio && sitio.eventos) || []).find((e) => e.tipo === "feriado" && e.fecha && iso >= e.fecha && iso <= (e.fin || e.fecha));
    return f ? "Feriado" + (f.titulo ? ": " + f.titulo : "") : "";
  }
  const planesDe = (curso, asig, iso) => ((st.cl && st.cl.datos && st.cl.datos.clases) || [])
    .filter((p) => p.curso === curso && normA(p.asig) === normA(asig) && (!iso || p.fecha === iso)).sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.n || 0) - (b.n || 0));
  const fechasDia = (curso, asig, iso) => ((st.fe && st.fe.datos && st.fe.datos.fechas) || [])
    .filter((f) => f.curso === curso && iso >= f.fecha && iso <= (f.fin || f.fecha) && (!f.asignatura || normA(f.asignatura) === normA(asig)));
  // Las clases de un día (de un curso y asignatura, o todas), con lo planificado para esa fecha repartido en orden
  function clasesDelDia(iso, k) {
    const w = diaSem(iso);
    if (w > 4) return [];
    const out = miHorario().sesiones.filter((s) => s.dia === w && (!k || claveCA(s.curso, s.asig) === k)).map((s) => ({ ...s, fecha: iso, planes: [] }));
    const grupos = new Map();
    out.forEach((s) => { const x = claveCA(s.curso, s.asig); if (!grupos.has(x)) grupos.set(x, []); grupos.get(x).push(s); });
    grupos.forEach((l, x) => { const [c, a] = partesCA(x); planesDe(c, a, iso).forEach((p, i) => l[Math.min(i, l.length - 1)].planes.push(p)); });
    return out;
  }
  const estadoPl = (p, hoy) => (p.estado === "hecha" ? ["hecha", "Realizada"] : p.estado === "no" ? ["no", "No se hizo"] : p.fecha <= hoy ? ["pend", "Por marcar"] : ["fut", "Planificada"]);
  const MARCA_EST = { hecha: "✓", no: "✕", pend: "•", fut: "" };
  const cuentaPl = (l, hoy) => { const pas = l.filter((p) => p.fecha <= hoy); return { total: l.length, pasadas: pas.length, hechas: pas.filter((p) => p.estado === "hecha").length, no: pas.filter((p) => p.estado === "no").length, sin: pas.filter((p) => !p.estado).length }; };
  const barra = (pct, etq) => `<span class="in-progreso" role="img" aria-label="${esc(etq)}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span>`;

  // Datos del servidor de cada página (se piden al entrar y se guardan mientras la intranet está abierta)
  const pidiendo = {};
  function cargarDe(k, ruta) {
    if (pidiendo[k]) return pidiendo[k];
    const o = (st[k] = { datos: null, error: "" });
    return (pidiendo[k] = (async () => {
      try { o.datos = await conSesion(ruta, {}); }
      catch (e) { if (e && e.salir) { fallo(e); return; } o.error = e && e.apagada ? "Esta parte aún no está activa." : e && e.message === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : (e && e.message) || "error"; }
      finally { delete pidiendo[k]; }
    })());
  }
  const VISTAS_CL = ["clases", "planificaciones", "oa", "agenda", "calendario"];
  async function cargarVistaCl(r) {
    const pide = [];
    if (["clases", "planificaciones", "oa"].includes(r.vista) && !(st.cl && st.cl.datos)) pide.push(cargarDe("cl", "/curso/clases"));
    if (["clases", "agenda"].includes(r.vista) && !(st.fe && st.fe.datos)) pide.push(cargarDe("fe", "/curso/fechas"));
    if (r.vista === "oa" && !(st.av && st.av.datos)) pide.push(cargarDe("av", "/curso/avance").then(() => { const A = st.av && st.av.datos; if (A && Array.isArray(A.items)) { const I = {}; A.items.forEach((x) => { I[claveCA(x.curso, x.asig)] = x; }); A.items = I; } }));
    if (!pide.length) return;
    pintar();
    await Promise.all(pide);
  }
  const errorCarga = (x, que) => (x && x.error ? `<p class="insp__msg insp__msg--error">No se pudo cargar ${que}: ${esc(x.error)} <button type="button" class="btn-texto" data-a="cl-recargar">Reintentar</button></p>` : "");
  const cargando = (x) => !x || (!x.datos && !x.error);

  // Una clase (en la tabla de la semana, en el celular y en «Hoy»): asignatura, curso, lo planificado y las fechas del día
  function htmlClase(s, hoy) {
    const fe = fechasDia(s.curso, s.asig, s.fecha), p = s.planes[0], est = p ? estadoPl(p, hoy) : null;
    return `<a class="in-hor__clase" style="--c:${colorAsig(s.asig)}" href="${hashCl({ v: "clases", k: claveCA(s.curso, s.asig), m: s.fecha.slice(0, 7), f: s.fecha })}">
        <span class="in-hor__asig">${esc(s.asig)}</span><span class="in-hor__curso">${esc(s.curso)}</span>
        ${p ? `<span class="in-hor__plan in-hor__plan--${est[0]}" title="${esc(est[1])}"><b aria-hidden="true">${MARCA_EST[est[0]]}</b>${esc(nombrePl(p))}<span class="in-oculto"> (${esc(est[1])})</span></span>` : ""}
        ${fe.map((x) => `<span class="in-hor__ev">${esc(TIPO_FE[x.tipo] || "Fecha")}${x.titulo ? ": " + esc(x.titulo) : ""}</span>`).join("")}</a>`;
  }
  const horaTxt = (s) => `${s.ini}–${s.fin}`;

  function avisosHorario() {
    const H = miHorario(), l = [];
    if (H.sinAsigs.length) l.push(`En ${esc(listaY(H.sinAsigs))} no tienes asignaturas marcadas, así que no sé qué clases haces ahí. Pide a la administración del colegio que las marque.`);
    if (H.sinHorario.length) l.push(`${esc(listaY(H.sinHorario))} no ${H.sinHorario.length === 1 ? "está" : "están"} en los horarios del sitio.`);
    if (!H.sesiones.length && !l.length) l.push("No encontré tus clases en los horarios de tus cursos. Pide a la administración del colegio que revise tus cursos y asignaturas.");
    return l.length ? `<div class="tarjeta in-aviso-cl">${l.map((x) => `<p>${x}</p>`).join("")}</div>` : "";
  }

  /* «Mis clases»: la semana (tabla con las horas y los días con su fecha) o un curso y asignatura (cada clase del mes) */
  function pintarMisClases(c, r, cab) {
    const vista = r.k ? "curso" : "semana";
    const k0 = paresCl()[0] || "";
    const nav = `<nav class="in-seg" aria-label="Ver mis clases">
        <a class="in-seg__b" href="#v=clases"${vista === "semana" ? ' aria-current="page"' : ""}>Mi semana</a>
        <a class="in-seg__b" href="${hashCl({ v: "clases", k: r.k || k0 })}"${vista === "curso" ? ' aria-current="page"' : ""}>Por curso y asignatura</a></nav>`;
    c.innerHTML = cab(itemMenu("clases"), "Mis clases", "Tu horario con las fechas de cada semana. Sale del horario de cada curso y de las asignaturas que haces en él.")
      + nav + avisosHorario() + errorCarga(st.cl, "tus clases planificadas") + (vista === "semana" ? htmlSemana(r) : htmlPorCurso(r));
    if (vista === "curso" && esIso(r.f)) requestAnimationFrame(() => { const f = $("cl-" + r.f); if (f) f.scrollIntoView({ block: "center" }); });
  }
  function htmlSemana(r) {
    const H = miHorario(), hoy = hoyIso(), lun = esIso(r.s) ? lunesDe(r.s) : lunesDe(hoy), estaSemana = lunesDe(hoy);
    const dias = [0, 1, 2, 3, 4].map((i) => masDias(lun, i)), libres = dias.map(diaLibre);
    const delDia = dias.map((d, i) => (libres[i] ? [] : clasesDelDia(d)));
    const d1 = diaDe(dias[0]), d5 = diaDe(dias[4]);
    const rango = d1.getMonth() === d5.getMonth() ? `del ${d1.getDate()} al ${d5.getDate()} de ${MESES[d5.getMonth()]}` : `del ${d1.getDate()} de ${MESES[d1.getMonth()]} al ${d5.getDate()} de ${MESES[d5.getMonth()]}`;
    const todas = delDia.flat(), conPlan = todas.filter((s) => s.planes.length), porMarcar = todas.filter((s) => s.planes.some((p) => p.fecha <= hoy && !p.estado));
    const navSem = `<div class="in-semana-nav">
        <a class="in-semana-nav__b" href="${hashCl({ v: "clases", s: masDias(lun, -7) })}" aria-label="Semana anterior">‹<span> Anterior</span></a>
        <div class="in-semana-nav__t"><strong>Semana ${esc(rango)}</strong><small>${[lun === estaSemana ? "Esta semana" : masDias(lun, 7) === estaSemana ? "La semana pasada" : lun === masDias(estaSemana, 7) ? "La próxima semana" : "", lun !== estaSemana ? '<a href="#v=clases">Volver a esta semana</a>' : ""].filter(Boolean).join(" · ")}</small></div>
        <a class="in-semana-nav__b" href="${hashCl({ v: "clases", s: masDias(lun, 7) })}" aria-label="Semana siguiente"><span>Siguiente </span>›</a></div>`;
    const resumen = `<p class="in-ayuda in-semana-res">${todas.length ? `${plural(todas.length, "clase", "clases")} esta semana${conPlan.length ? ` · ${conPlan.length} con lo planificado` : ""}${porMarcar.length ? ` · <b>${porMarcar.length} por marcar</b>` : ""}` : libres.every(Boolean) ? "Esta semana no hay clases." : "Sin clases tuyas esta semana."}</p>`;
    if (!H.filas.length) return navSem;
    // Tabla (computador y tablet): filas = horas de mis bloques; una clase de varios bloques seguidos ocupa varias filas
    const cubre = (s, f) => f.ini >= s.ini && f.fin <= s.fin;
    const usadas = dias.map(() => new Set());
    const cuerpo = [];
    H.filas.forEach((f, ri) => {
      if (ri && H.filas[ri - 1].fin < f.ini) cuerpo.push(`<tr class="in-hor__recreo" aria-hidden="true"><th></th>${dias.map((d, di) => `<td${libres[di] ? ' class="is-libre"' : d === hoy ? ' class="is-hoy"' : ""}></td>`).join("")}</tr>`);
      const celdas = dias.map((d, di) => {
        const cls = d === hoy ? " is-hoy" : "";
        if (libres[di]) return `<td class="is-libre">${ri === 0 ? `<span class="in-hor__libre">${esc(libres[di])}</span>` : ""}</td>`;
        const aqui = delDia[di].filter((s) => cubre(s, f));
        if (!aqui.length) return `<td class="in-hor__vacia${cls}"></td>`;
        if (aqui.length === 1 && usadas[di].has(aqui[0])) return "";
        if (aqui.length === 1) {
          const s = aqui[0], span = H.filas.filter((g) => cubre(s, g));
          if (span.length > 1 && span.every((g) => delDia[di].filter((x) => cubre(x, g)).length === 1)) { usadas[di].add(s); return `<td class="in-hor__c${cls}" rowspan="${span.length}">${htmlClase(s, hoy)}</td>`; }
        }
        return `<td class="in-hor__c${cls}">${aqui.map((s) => htmlClase(s, hoy)).join("")}</td>`;
      });
      cuerpo.push(`<tr><th scope="row"><span>${esc(f.ini)}</span><small>${esc(f.fin)}</small></th>${celdas.join("")}</tr>`);
    });
    const tabla = `<div class="in-hor"><table class="in-hor__t"><caption class="in-oculto">Mis clases de la semana ${esc(rango)}</caption>
        <thead><tr><th scope="col"><span class="in-oculto">Hora</span></th>${dias.map((d, di) => `<th scope="col"${d === hoy ? ' class="is-hoy"' : libres[di] ? ' class="is-libre"' : ""}><span>${DIAS[di]}</span><small>${diaDe(d).getDate()} de ${MESES[diaDe(d).getMonth()]}</small>${d === hoy ? '<em class="in-chip in-chip--hoy">Hoy</em>' : ""}</th>`).join("")}</tr></thead>
        <tbody>${cuerpo.join("")}</tbody></table></div>`;
    // Celular: un día debajo del otro
    const lista = `<div class="in-dias">${dias.map((d, di) => `<section class="in-dia${d === hoy ? " is-hoy" : ""}${libres[di] ? " is-libre" : ""}">
        <h2 class="in-dia__t">${esc(fechaDia(d, true))}${d === hoy ? ' <em class="in-chip in-chip--hoy">Hoy</em>' : ""}</h2>
        ${libres[di] ? `<p class="in-dia__libre">${esc(libres[di])}</p>` : delDia[di].length ? `<ul class="in-dia__clases">${delDia[di].map((s) => `<li><span class="in-dia__hora">${horaTxt(s)}</span>${htmlClase(s, hoy)}</li>`).join("")}</ul>` : '<p class="in-dia__libre">Sin clases tuyas.</p>'}
      </section>`).join("")}</div>`;
    return navSem + resumen + tabla + lista + `<p class="pie-nota">Toca una clase para ver todas sus fechas${st.cl && st.cl.datos ? " y marcar si se hizo" : ""}. ${st.cl && st.cl.datos && !(st.cl.datos.clases || []).length ? 'Con tu planificación en Word, cada clase dice además qué toca ese día: <a href="#v=planificaciones">sube tu planificación</a>.' : ""}</p>`;
  }
  function htmlPorCurso(r) {
    const pares = paresCl(), hoy = hoyIso();
    if (!pares.length) return "";
    const k = pares.includes(r.k) ? r.k : pares[0], [curso, asig] = partesCA(k);
    const mes = /^\d{4}-\d{2}$/.test(r.m) ? r.m : hoy.slice(0, 7);
    const chips = `<nav class="in-pares" aria-label="Curso y asignatura">${pares.map((p) => { const [c1, a1] = partesCA(p);
      return `<a class="in-par" style="--c:${colorAsig(a1)}" href="${hashCl({ v: "clases", k: p, m: r.m })}"${p === k ? ' aria-current="true"' : ""}><span class="in-par__a">${esc(a1)}</span><span class="in-par__c">${esc(c1)}</span></a>`; }).join("")}</nav>`;
    // Filas del mes: cada clase del horario (con lo planificado) y lo planificado que no calza con el horario
    const filas = [];
    for (let d = mes + "-01"; d.slice(0, 7) === mes; d = masDias(d, 1)) {
      const w = diaSem(d), libre = w < 5 ? diaLibre(d) : "";
      const ses = w < 5 ? miHorario().sesiones.filter((s) => s.dia === w && claveCA(s.curso, s.asig) === k) : [];
      if (libre) {
        const pl = planesDe(curso, asig, d), u = filas[filas.length - 1];
        if (!ses.length && !pl.length) continue;
        // Varios días seguidos sin clases (vacaciones, fin del año) van en una sola fila
        if (!pl.length && u && u.libre === libre && !u.planes.length) { u.hasta = d; u.ini = ""; continue; }
        filas.push({ fecha: d, libre, ini: ses[0] ? ses[0].ini : "", fin: ses.length ? ses[ses.length - 1].fin : "", planes: pl });
        continue;
      }
      const cl = w < 5 ? clasesDelDia(d, k) : [];
      if (cl.length) cl.forEach((s) => filas.push(s));
      else planesDe(curso, asig, d).forEach((p) => filas.push({ fecha: d, fuera: true, planes: [p] }));
    }
    const motivos = (st.cl && st.cl.datos && st.cl.datos.motivos) || [];
    const estado = (p) => {
      const est = estadoPl(p, hoy);
      if (p.fecha > hoy) return `<span class="in-est in-est--fut">Planificada</span>`;
      return `<div class="in-marca" role="group" aria-label="¿Se hizo ${esc(nombrePl(p))}?">
          <button type="button" class="in-marca__b in-marca__b--si" data-a="cl-marca" data-id="${p.id}" data-v="hecha" aria-pressed="${p.estado === "hecha"}">✓ Realizada</button>
          <button type="button" class="in-marca__b in-marca__b--no" data-a="cl-marca" data-id="${p.id}" data-v="no" aria-pressed="${p.estado === "no"}">No se hizo</button></div>
        ${p.estado === "no" ? `<label class="in-motivo"><span class="in-oculto">Motivo</span><select data-a="cl-motivo" data-id="${p.id}"><option value="">¿Por qué no se hizo?</option>${motivos.map((m) => `<option${p.motivo === m ? " selected" : ""}>${esc(m)}</option>`).join("")}${p.motivo && !motivos.includes(p.motivo) ? `<option selected>${esc(p.motivo)}</option>` : ""}</select></label>` : ""}
        ${est[0] === "pend" ? '<span class="in-oculto">Por marcar</span>' : ""}`;
    };
    const fila = (s) => {
      const fe = fechasDia(curso, asig, s.fecha), p = s.planes || [];
      const clase = p.length ? p.map((x) => `<strong>${esc(nombrePl(x))}</strong>${x.oa ? `<small>OA ${esc(x.oa)}</small>` : ""}`).join("") : s.libre ? "" : `<span class="in-suave">${s.fecha < hoy ? "Sin planificación" : "Aún sin planificar"}</span>`;
      return `<tr id="cl-${s.fecha}" class="${[s.fecha === hoy ? "is-hoy" : "", s.libre ? "is-libre" : "", r.f === s.fecha ? "is-sel" : "", p.some((x) => x.fecha <= hoy && !x.estado) ? "is-pend" : ""].filter(Boolean).join(" ")}">
          <td data-l="Fecha"><strong>${esc(fechaDia(s.fecha))}${s.hasta ? " al " + esc(fechaDia(s.hasta)) : ""}</strong>${s.fecha === hoy ? ' <em class="in-chip in-chip--hoy">Hoy</em>' : ""}</td>
          <td data-l="Hora">${s.ini ? esc(horaTxt(s)) : s.fuera ? '<span class="in-suave">Fuera del horario</span>' : ""}</td>
          <td data-l="Clase">${s.libre ? `<span class="in-cl-libre">${esc(s.libre)}</span>` : ""}${clase}${fe.map((x) => `<span class="in-hor__ev">${esc(TIPO_FE[x.tipo] || "Fecha")}: ${esc(x.titulo)}</span>`).join("")}</td>
          <td data-l="Estado"${p.length ? "" : ' class="in-td-vacia"'}>${p.length ? p.map(estado).join("") : '<span class="in-suave" aria-label="Nada que marcar">—</span>'}</td></tr>`;
    };
    const todos = planesDe(curso, asig), cu = cuentaPl(todos, hoy), pct = cu.pasadas ? Math.round((cu.hechas / cu.pasadas) * 100) : 0;
    const resumen = `<div class="tarjeta in-cl-res" style="--c:${colorAsig(asig)}"><div><strong>${esc(asig)} · ${esc(curso)}</strong>
        <span>${todos.length ? (cu.pasadas ? `${cu.hechas} de ${cu.pasadas} clases planificadas hechas hasta hoy (${pct} %)${cu.no ? ` · ${cu.no} no se ${cu.no === 1 ? "hizo" : "hicieron"}` : ""}` : "Aún no llega la primera clase planificada") : "Aún no subes la planificación de esta asignatura."}</span>
        ${todos.length ? barra(pct, pct + " % de las clases planificadas hechas") + `<small>${cu.sin ? `<b>${cu.sin} por marcar</b> · ` : ""}${plural(todos.length, "clase planificada", "clases planificadas")} en el año</small>` : ""}</div>
        <a class="btn btn--suave btn--chico" href="#v=planificaciones">${todos.length ? "Subir otra planificación" : "Subir planificación"}</a></div>`;
    const navMes = `<div class="in-semana-nav in-semana-nav--mes">
        <a class="in-semana-nav__b" href="${hashCl({ v: "clases", k, m: mesMas(mes, -1) })}" aria-label="Mes anterior">‹<span> ${esc(MESES[+mesMas(mes, -1).slice(5) - 1])}</span></a>
        <div class="in-semana-nav__t"><strong>${esc(mesTxt(mes).replace(/^./, (x) => x.toUpperCase()))}</strong>${mes !== hoy.slice(0, 7) ? `<small><a href="${hashCl({ v: "clases", k })}">Volver a este mes</a></small>` : ""}</div>
        <a class="in-semana-nav__b" href="${hashCl({ v: "clases", k, m: mesMas(mes, 1) })}" aria-label="Mes siguiente"><span>${esc(MESES[+mesMas(mes, 1).slice(5) - 1])} </span>›</a></div>`;
    return chips + resumen + navMes + (filas.length ? `<div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas in-cl-tabla"><caption class="in-oculto">Clases de ${esc(asig)} en ${esc(curso)}, ${esc(mesTxt(mes))}</caption>
        <thead><tr><th scope="col">Fecha</th><th scope="col">Hora</th><th scope="col">Clase planificada</th><th scope="col">¿Se hizo?</th></tr></thead>
        <tbody>${filas.map(fila).join("")}</tbody></table></div>` : `<p class="vacio">No hay clases de ${esc(asig)} en ${esc(curso)} este mes.</p>`)
      + `<p class="pie-nota">Las fechas salen del horario del curso; los feriados y las vacaciones quedan sin clases. Lo que marcas lo ven tú, los otros docentes de esta asignatura en el curso y UTP (solo mira).</p>`;
  }
  async function marcarClase(id, estado, motivo) {
    const p = ((st.cl && st.cl.datos && st.cl.datos.clases) || []).find((x) => x.id === id);
    if (!p) return;
    await trabajar(async () => {
      const j = await conSesion("/curso/clases/marcar", { id, estado, motivo: motivo || "" });
      p.estado = j.marca || null; p.motivo = j.motivo || ""; p.t_marca = j.t_marca || null;
      st.msg = null; pintar();
    });
  }

  /* «Planificaciones»: subir el Word (se lee en este equipo), revisar curso y asignatura, y la lista de lo subido */
  const cargarPlanDocx = () => (window.PlanificacionDocx ? Promise.resolve(window.PlanificacionDocx) : new Promise((ok, fail) => {
    const sc = document.createElement("script");
    sc.src = new URL("../js/planificacion-docx.js", location.href).href;
    sc.onload = () => (window.PlanificacionDocx ? ok(window.PlanificacionDocx) : fail(new Error("No se pudo cargar el lector de Word.")));
    sc.onerror = () => fail(new Error("No se pudo cargar el lector de Word. Revisa tu conexión."));
    document.head.append(sc);
  }));
  const misCursosCl = () => ordenarCursos(info.cursos).filter((x) => x.hago).map((x) => x.curso);
  function opcionesPl(curso) {
    const x = info.cursos.find((y) => y.curso === curso) || {}, l = x.asigs || [], todas = asigsCurso(curso);
    if (!l.length) return todas;
    return [...new Set([...l.filter((a) => a !== "*"), ...(l.includes("*") ? todas.filter((a) => !ESPECIALIDAD.test(a)) : [])])];
  }
  function leerPlanes(files) {
    if (!files || !files.length) return;
    trabajar(async () => {
      const P = await cargarPlanDocx(), cursos = misCursosCl();
      const v = await P.leerVarios([...files]);
      if (!v.clases.length) throw new Error(v.errores[0] || "No encontré clases con fecha en ese Word. Cada clase debe decir «Clase N», su fecha (día/mes) y sus OA, en la primera columna de la tabla.");
      const curso = P.cursoDe(v.curso, cursos) || (cursos.length === 1 ? cursos[0] : "");
      const ops = curso ? opcionesPl(curso) : [];
      st.plPre = { v, curso, asig: curso ? P.asignaturaDe(v.asignatura, ops) || (ops.length === 1 ? ops[0] : "") : "" };
      st.msg = null; pintar(); window.scrollTo(0, 0);
    });
  }
  function htmlPlanPre() {
    const p = st.plPre, v = p.v, cursos = misCursosCl(), ops = p.curso ? opcionesPl(p.curso) : [], hoy = hoyIso();
    const ya = new Set(planesDe(p.curso, p.asig).map((x) => (x.n ? "n" + x.n : x.fecha + "|" + String(x.titulo).toLowerCase())));
    const repetidas = p.asig ? v.clases.filter((x) => ya.has(x.n ? "n" + x.n : x.fecha + "|" + String(x.titulo).toLowerCase())).length : 0;
    const k = claveCA(p.curso, p.asig), dias = new Set(miHorario().sesiones.filter((s) => claveCA(s.curso, s.asig) === k).map((s) => s.dia));
    const calza = (x) => { const libre = diaLibre(x.fecha), w = diaSem(x.fecha);
      if (!p.asig) return ""; if (libre) return `<span class="in-est in-est--no">${esc(libre)}</span>`;
      if (w > 4) return '<span class="in-est in-est--no">Es fin de semana</span>';
      return dias.has(w) ? '<span class="in-est in-est--hecha">Calza con tu horario</span>' : dias.size ? `<span class="in-est in-est--pend">Ese ${DIAS[w].toLowerCase()} no tienes ${esc(p.asig)} en el horario</span>` : ""; };
    const chip = (a, v2, on, t) => `<button type="button" class="in-anot-curso" data-a="${a}" data-v="${esc(v2)}" aria-pressed="${on}">${esc(t)}</button>`;
    return `<section class="tarjeta in-pl-pre">
        <h2>Revisa antes de guardar</h2>
        <p>Leí <strong>${plural(v.clases.length, "clase", "clases")}</strong> en ${v.docs.length === 1 ? "«" + esc(v.docs[0].archivo || "el archivo") + "»" : v.docs.length + " archivos"}${v.unidad ? ` · ${esc(v.unidad)}` : ""}.</p>
        ${v.errores.length ? `<p class="insp__msg insp__msg--error">${v.errores.map(esc).join("<br>")}</p>` : ""}
        <div class="in-pl-elegir"><span class="in-pl-elegir__t">Curso${v.curso && !p.curso ? `<small>El Word dice «${esc(v.curso)}»: elige cuál es.</small>` : ""}</span>
          <div class="in-anot-cursos" role="group" aria-label="Curso">${cursos.map((x) => chip("pl-curso", x, x === p.curso, x)).join("")}</div></div>
        ${p.curso ? `<div class="in-pl-elegir"><span class="in-pl-elegir__t">Asignatura${v.asignatura && !p.asig ? `<small>El Word dice «${esc(v.asignatura)}»: elige cuál es en el horario.</small>` : ""}</span>
          ${ops.length ? `<div class="in-anot-cursos" role="group" aria-label="Asignatura">${ops.map((x) => chip("pl-asig", x, x === p.asig, x)).join("")}</div>` : '<p class="in-ayuda">No hay asignaturas de este curso en el horario publicado. Pide a la administración del colegio que revise tus asignaturas.</p>'}</div>` : ""}
        <div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas in-pl-tabla"><caption class="in-oculto">Clases leídas del Word</caption>
          <thead><tr><th scope="col">Fecha</th><th scope="col">Clase</th><th scope="col">OA</th><th scope="col">Horario</th></tr></thead>
          <tbody>${v.clases.map((x) => `<tr${x.fecha < hoy ? ' class="is-pasada"' : ""}><td data-l="Fecha"><strong>${esc(fechaDiaMes(x.fecha))}</strong></td><td data-l="Clase">${esc(nombrePl(x))}</td><td data-l="OA">${x.oa ? esc(x.oa) : '<span class="in-suave">—</span>'}</td><td data-l="Horario">${calza(x)}</td></tr>`).join("")}</tbody></table></div>
        ${repetidas ? `<p class="in-ayuda">${repetidas === 1 ? "1 clase ya estaba" : repetidas + " clases ya estaban"}: se actualizan con lo del Word y conservan lo que ya marcaste.</p>` : ""}
        <div class="in-fila-botones"><button type="button" class="btn" data-a="pl-guardar"${!p.curso || !p.asig ? " disabled" : ""}>Guardar ${plural(v.clases.length, "clase", "clases")}</button>
          <button type="button" class="btn btn--suave" data-a="pl-cancelar">Cancelar</button></div>
      </section>`;
  }
  function pintarPlanificaciones(c, r, cab) {
    const top = cab(itemMenu("planificaciones"), "Planificaciones", "Sube tu planificación en Word y se arma sola la lista de tus clases, cada una con su fecha y sus OA.");
    if (cargando(st.cl)) { c.innerHTML = top + '<p class="vacio">Cargando…</p>'; return; }
    if (st.plPre) { c.innerHTML = top + htmlPlanPre(); return; }
    const hoy = hoyIso(), todas = (st.cl.datos && st.cl.datos.clases) || [];
    const grupos = new Map();
    todas.forEach((p) => { const k = claveCA(p.curso, p.asig); if (!grupos.has(k)) grupos.set(k, new Map()); const g = grupos.get(k), a = p.archivo || "Sin nombre"; if (!g.has(a)) g.set(a, []); g.get(a).push(p); });
    const orden = paresCl().filter((k) => grupos.has(k));
    const subir = `<label class="in-pl-zona" id="inPlanZona">
        <input type="file" id="inPlanArchivo" class="in-oculto" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple>
        <span class="in-pl-zona__ico">${MICO.subir}</span>
        <strong>${todas.length ? "Subir otra planificación" : "Subir mi planificación (Word)"}</strong>
        <span>Toca para elegir el archivo o arrástralo aquí. Puedes subir varios de una vez.</span></label>
      <p class="pie-nota">Sirve la plantilla «Planificación Unidad Didáctica»: en la tabla de la secuencia, cada clase con «Clase N: título», la fecha (día/mes) y sus OA. El archivo no se guarda: solo la lista de clases. Si cambias la planificación, súbela otra vez: se actualiza sin perder lo marcado.</p>`;
    const bloque = (k) => {
      const [curso, asig] = partesCA(k), g = grupos.get(k), l = [...g.values()].flat(), cu = cuentaPl(l, hoy);
      return `<section class="tarjeta in-pl-grupo" style="--c:${colorAsig(asig)}">
          <div class="in-pl-grupo__cab"><h2><span class="in-par__a">${esc(asig)}</span> ${esc(curso)}</h2>
            <a class="btn-texto" href="${hashCl({ v: "clases", k })}">Ver mis clases</a></div>
          <p class="in-ayuda">${plural(l.length, "clase planificada", "clases planificadas")} · ${cu.hechas} de ${cu.pasadas} hechas hasta hoy${cu.sin ? ` · <b>${cu.sin} por marcar</b>` : ""}</p>
          <div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas in-pl-tabla"><caption class="in-oculto">Planificaciones de ${esc(asig)} en ${esc(curso)}</caption>
            <thead><tr><th scope="col">Planificación</th><th scope="col">Clases</th><th scope="col">Fechas</th><th scope="col"><span class="in-oculto">Quitar</span></th></tr></thead>
            <tbody>${[...g.entries()].map(([a, xs]) => { const f = xs.map((x) => x.fecha).sort(), qk = k + "~" + a, cx = cuentaPl(xs, hoy);
              return `<tr><td data-l="Planificación"><strong class="in-pl-arch">${esc(a)}</strong>${xs[0].unidad ? `<small>${esc(xs[0].unidad)}</small>` : ""}</td>
                <td data-l="Clases">${xs.length}${cx.pasadas ? ` <small class="in-suave">(${cx.hechas} hechas)</small>` : ""}</td>
                <td data-l="Fechas">${esc(fechaCorta(f[0]))}${f.length > 1 ? " al " + esc(fechaCorta(f[f.length - 1])) : ""}</td>
                <td data-l="">${st.plQuitar === qk ? `<span class="in-pl-seguro">¿Quitar ${plural(xs.length, "clase", "clases")}?<button type="button" class="btn btn--peligro btn--chico" data-a="pl-quitar-si" data-k="${esc(qk)}">Quitar</button><button type="button" class="btn-texto" data-a="pl-quitar-no">No</button></span>`
                  : `<button type="button" class="btn-texto" data-a="pl-quitar" data-k="${esc(qk)}">Quitar</button>`}</td></tr>`; }).join("")}</tbody></table></div>
        </section>`;
    };
    c.innerHTML = top + errorCarga(st.cl, "tus planificaciones") + subir + (orden.length ? orden.map(bloque).join("") : st.cl.datos ? '<p class="vacio">Aún no subes planificaciones.</p>' : "");
  }

  /* «Cobertura curricular (OA)»: los OA de las clases planificadas (cuántas se hicieron) y el registro por unidad */
  function oaDePlanes(curso, asig) {
    const hoy = hoyIso(), txt = {};
    ((st.cl && st.cl.datos && st.cl.datos.oas) || []).filter((o) => o.curso === curso && normA(o.asig) === normA(asig)).forEach((o) => { txt[String(o.num)] = o.texto; });
    const m = new Map();
    planesDe(curso, asig).forEach((p) => String(p.oa || "").split(/\D+/).filter(Boolean).forEach((n) => {
      const o = m.get(n) || { n, plan: 0, pasadas: 0, hechas: 0, ultima: "" };
      o.plan++; if (p.fecha <= hoy) o.pasadas++; if (p.estado === "hecha") { o.hechas++; if (p.fecha > o.ultima) o.ultima = p.fecha; }
      m.set(n, o);
    }));
    return [...m.values()].sort((a, b) => a.n - b.n).map((o) => ({ ...o, texto: txt[o.n] || "" }));
  }
  const OA_EST = [["", "Pendiente"], ["p", "En parte"], ["l", "Logrado"]];
  const avDe = (curso, asig) => { const I = st.av.datos.items, k = claveCA(curso, asig); if (!I[k]) I[k] = { curso, asig, datos: { u: [] } }; return I[k].datos; };
  const cuentaAv = (d) => { const oas = (d.u || []).flatMap((u) => u.oa); return { total: oas.length, l: oas.filter((o) => o.e === "l").length, p: oas.filter((o) => o.e === "p").length }; };
  let guardaOa = 0;
  function guardarOa(curso, asig) {
    const d = avDe(curso, asig);
    st.oaGuardado = "Guardando…"; const g0 = $("inOaGuardado"); if (g0) g0.textContent = st.oaGuardado;
    clearTimeout(guardaOa);
    guardaOa = setTimeout(async () => {
      try { await conSesion("/curso/avance/guardar", { curso, asig, datos: d }); st.oaGuardado = "Guardado"; }
      catch (e) { st.oaGuardado = "No se guardó: " + ((e && e.message) || "error"); }
      const g = $("inOaGuardado"); if (g) g.textContent = st.oaGuardado;
    }, 600);
  }
  function leerUnidadOa() {
    const E = st.oaEdit;
    if (!E || !st.av || !st.av.datos) return;
    const u = avDe(E.curso, E.asig).u[E.u]; if (!u) return;
    if ($("inOaU")) u.n = $("inOaU").value.replace(/\s+/g, " ").trim().slice(0, 80);
    u.oa.forEach((o, j) => { const x = $("inOaO" + j); if (x) o.t = x.value.replace(/\s+/g, " ").trim().slice(0, 160); });
  }
  function pintarOa(c, r, cab) {
    const top = cab(itemMenu("oa"), "Cobertura curricular (OA)", "Los objetivos de aprendizaje de cada curso: los de tus clases planificadas y tu registro por unidad, para el informe del semestre.");
    const pares = paresCl();
    if (st.av && st.av.datos) Object.values(st.av.datos.items).forEach((x) => { if (x.datos.u.length && !pares.includes(claveCA(x.curso, x.asig))) pares.push(claveCA(x.curso, x.asig)); });
    if (cargando(st.cl) || cargando(st.av)) { c.innerHTML = top + '<p class="vacio">Cargando…</p>'; return; }
    if (!pares.length) { c.innerHTML = top + avisosHorario(); return; }
    const k = pares.includes(r.k) ? r.k : pares[0], [curso, asig] = partesCA(k);
    const chips = `<nav class="in-pares" aria-label="Curso y asignatura">${pares.map((p) => { const [c1, a1] = partesCA(p);
      return `<a class="in-par" style="--c:${colorAsig(a1)}" href="${hashCl({ v: "oa", k: p })}"${p === k ? ' aria-current="true"' : ""}><span class="in-par__a">${esc(a1)}</span><span class="in-par__c">${esc(c1)}</span></a>`; }).join("")}</nav>`;
    // 1) Según las clases planificadas
    const oas = oaDePlanes(curso, asig), cub = oas.filter((o) => o.hechas && o.hechas >= o.plan).length, enCurso = oas.filter((o) => o.hechas && o.hechas < o.plan).length;
    const estOa = (o) => (o.hechas && o.hechas >= o.plan ? ["hecha", "Cubierto"] : o.hechas ? ["pend", "En curso"] : o.pasadas ? ["no", "Sin clases hechas"] : ["fut", "Por trabajar"]);
    const sec1 = `<section class="tarjeta in-oa-sec"><h2>Según tus clases planificadas</h2>
        ${oas.length ? `<p class="in-ayuda">${cub} de ${plural(oas.length, "OA cubierto", "OA cubiertos")} (todas sus clases hechas)${enCurso ? ` · ${enCurso} en curso` : ""}.</p>${barra(oas.length ? Math.round((cub / oas.length) * 100) : 0, `${cub} de ${oas.length} OA cubiertos`)}
          <div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas in-oa-tabla"><caption class="in-oculto">OA de las clases planificadas de ${esc(asig)} en ${esc(curso)}</caption>
            <thead><tr><th scope="col">OA</th><th scope="col">Qué dice</th><th scope="col">Clases hechas</th><th scope="col">Estado</th></tr></thead>
            <tbody>${oas.map((o) => { const e = estOa(o); return `<tr><td data-l="OA"><strong>OA ${esc(o.n)}</strong></td><td data-l="Qué dice">${o.texto ? esc(o.texto) : '<span class="in-suave">—</span>'}</td>
              <td data-l="Clases hechas">${o.hechas} de ${o.plan}${o.ultima ? ` <small class="in-suave">(última: ${esc(fechaCorta(o.ultima))})</small>` : ""}</td><td data-l="Estado"><span class="in-est in-est--${e[0]}">${e[1]}</span></td></tr>`; }).join("")}</tbody></table></div>`
        : `<p class="in-ayuda">Aún no hay clases planificadas con OA en ${esc(asig)} de ${esc(curso)}. <a href="#v=planificaciones">Sube tu planificación</a> y aquí verás cada OA con sus clases hechas.</p>`}
      </section>`;
    // 2) Registro por unidad (el mismo de la app): cada OA pendiente, en parte o logrado
    let sec2;
    if (!st.av || st.av.error) sec2 = `<section class="tarjeta in-oa-sec"><h2>Mi registro por unidad</h2>${errorCarga(st.av, "tu registro de OA")}</section>`;
    else {
      const d = avDe(curso, asig), cu = cuentaAv(d), E = st.oaEdit && st.oaEdit.curso === curso && st.oaEdit.asig === asig ? st.oaEdit : null;
      const unidad = (u, i) => {
        if (E && E.u === i) return `<section class="in-oa-u is-edit"><label class="campo"><span>Nombre de la unidad</span><input id="inOaU" maxlength="80" value="${esc(u.n)}" placeholder="Ej.: Unidad 1: Números"></label>
            <ol class="in-oa-edit">${u.oa.map((o, j) => `<li><input id="inOaO${j}" maxlength="160" value="${esc(o.t)}" placeholder="OA ${j + 1} (opcional: escribe cuál es)" aria-label="OA ${j + 1}"><button type="button" class="btn-texto" data-a="oa-menos" data-u="${i}" data-o="${j}" aria-label="Quitar OA ${j + 1}">Quitar</button></li>`).join("")}</ol>
            <div class="in-fila-botones"><button type="button" class="btn btn--suave btn--chico" data-a="oa-mas" data-u="${i}">+ Un OA más</button><button type="button" class="btn btn--chico" data-a="oa-listo">Listo</button>
              ${E.borrar ? `<span class="in-pl-seguro">¿Borrar la unidad con lo marcado?<button type="button" class="btn btn--peligro btn--chico" data-a="oa-borrar-si" data-u="${i}">Borrar</button><button type="button" class="btn-texto" data-a="oa-borrar-no">No</button></span>` : `<button type="button" class="btn-texto in-texto-suave" data-a="oa-borrar" data-u="${i}">Borrar esta unidad</button>`}</div></section>`;
        const ru = cuentaAv({ u: [u] });
        return `<section class="in-oa-u"><div class="in-oa-u__cab"><h3>${esc(u.n || "Unidad " + (i + 1))}</h3><span class="in-suave">${ru.l} de ${ru.total} logrados${ru.p ? ` · ${ru.p} en parte` : ""}</span><button type="button" class="btn-texto" data-a="oa-editar" data-u="${i}">Editar</button></div>
            <div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas in-oa-tabla in-oa-tabla--u"><caption class="in-oculto">${esc(u.n || "Unidad " + (i + 1))}</caption>
              <thead><tr><th scope="col">OA</th><th scope="col">Estado</th><th scope="col">Desde</th></tr></thead>
              <tbody>${u.oa.map((o, j) => `<tr><td data-l="OA">${esc(o.t || "OA " + (j + 1))}</td>
                <td data-l="Estado"><div class="in-marca in-marca--3" role="group" aria-label="Estado de ${esc(o.t || "OA " + (j + 1))}">${OA_EST.map(([v, t]) => `<button type="button" class="in-marca__b in-marca__b--${v || "n"}" data-a="oa-estado" data-u="${i}" data-o="${j}" data-v="${v}" aria-pressed="${(o.e || "") === v}">${t}</button>`).join("")}</div></td>
                <td data-l="Desde">${o.e && o.f ? esc(fechaCorta(o.f)) : '<span class="in-suave">—</span>'}</td></tr>`).join("")}</tbody></table></div></section>`;
      };
      sec2 = `<section class="tarjeta in-oa-sec"><div class="in-oa-sec__cab"><h2>Mi registro por unidad</h2><small id="inOaGuardado" class="in-suave" aria-live="polite">${esc(st.oaGuardado || "")}</small></div>
          <p class="in-ayuda">${cu.total ? `${cu.l} de ${cu.total} OA logrados${cu.p ? ` y ${cu.p} en parte` : ""}.` : "Arma las unidades de la asignatura con sus OA y ve marcando los que se logran. Es el mismo registro de la app."}</p>
          ${cu.total ? barra(Math.round((cu.l / cu.total) * 100), `${cu.l} de ${cu.total} OA logrados`) : ""}
          ${d.u.map(unidad).join("")}
          <div class="in-oa-nueva"><strong>${d.u.length ? "Agregar otra unidad" : "Arma la primera unidad"}</strong>
            <div class="in-oa-nueva__f"><label class="campo"><span>Nombre</span><input id="inOaNueva" maxlength="80" placeholder="Ej.: Unidad 1: Números"></label>
              <label class="campo in-oa-cant"><span>Cuántos OA</span><input id="inOaCant" type="number" min="1" max="25" value="4" inputmode="numeric"></label>
              <button type="button" class="btn btn--suave" data-a="oa-nueva">Agregar unidad</button></div></div>
        </section>`;
    }
    c.innerHTML = top + chips + errorCarga(st.cl, "tus clases planificadas") + sec1 + sec2;
  }
  function accionOa(a, b) {
    const r = ruta(), pares = paresCl();
    if (!st.av || !st.av.datos) return;
    Object.values(st.av.datos.items).forEach((x) => { if (x.datos.u.length && !pares.includes(claveCA(x.curso, x.asig))) pares.push(claveCA(x.curso, x.asig)); });
    const [curso, asig] = partesCA(pares.includes(r.k) ? r.k : pares[0]);
    if (!curso) return;
    leerUnidadOa();
    const d = avDe(curso, asig), u = +b.dataset.u, o = +b.dataset.o;
    if (a === "oa-estado") { const x = d.u[u] && d.u[u].oa[o]; if (!x) return; x.e = b.dataset.v; if (x.e) x.f = x.f || hoyIso(); else { delete x.f; delete x.c; delete x.x; } guardarOa(curso, asig); pintar(); return; }
    if (a === "oa-editar") { if (st.oaEdit) guardarOa(curso, asig); st.oaEdit = { curso, asig, u }; pintar(); const i = $("inOaU"); if (i) i.focus(); return; }
    if (a === "oa-listo") { st.oaEdit = null; guardarOa(curso, asig); pintar(); return; }
    if (a === "oa-mas") { if (d.u[u] && d.u[u].oa.length < 25) d.u[u].oa.push({ t: "", e: "" }); pintar(); const i = $("inOaO" + (d.u[u].oa.length - 1)); if (i) i.focus(); return; }
    if (a === "oa-menos") { if (!d.u[u]) return; d.u[u].oa.splice(o, 1); if (!d.u[u].oa.length) { d.u.splice(u, 1); st.oaEdit = null; } guardarOa(curso, asig); pintar(); return; }
    if (a === "oa-borrar") { st.oaEdit = { ...st.oaEdit, borrar: true }; pintar(); return; }
    if (a === "oa-borrar-no") { st.oaEdit = { ...st.oaEdit, borrar: false }; pintar(); return; }
    if (a === "oa-borrar-si") { d.u.splice(u, 1); st.oaEdit = null; guardarOa(curso, asig); pintar(); return; }
    if (a === "oa-nueva") {
      const n = Math.round(+(($("inOaCant") || {}).value) || 0);
      if (!(n >= 1 && n <= 25)) { mensaje("Escribe cuántos OA tiene la unidad (de 1 a 25)."); return; }
      if (d.u.length >= 12) { mensaje("Hasta 12 unidades por asignatura."); return; }
      d.u.push({ n: (($("inOaNueva") || {}).value || "").replace(/\s+/g, " ").trim().slice(0, 80), oa: Array.from({ length: n }, () => ({ t: "", e: "" })) });
      st.msg = null; guardarOa(curso, asig); pintar();
    }
  }

  /* «Agenda»: pruebas, trabajos y actividades de mis cursos */
  function opcionesAg(curso) {
    const x = info.cursos.find((y) => y.curso === curso) || {};
    return (x.asigs || []).length ? opcionesPl(curso) : asigsCurso(curso);
  }
  function htmlFormAg() {
    const g = st.ag, cursos = misCursosCl(), ops = g.curso ? opcionesAg(g.curso) : [];
    const sel = (n, l, v, vacio) => `<select name="${n}"${n === "curso" ? " required" : ""}>${vacio != null ? `<option value="">${esc(vacio)}</option>` : ""}${l.map(([k, t]) => `<option value="${esc(k)}"${k === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    return `<form class="tarjeta in-ag-form" id="inAgForm" novalidate>
        <h2>${g.id ? "Cambiar la fecha" : "Nueva fecha"}</h2>
        <div class="in-ag-campos">
          <label class="campo"><span>Curso</span>${sel("curso", cursos.map((x) => [x, x]), g.curso, cursos.length > 1 ? "Elige el curso" : null)}</label>
          <label class="campo"><span>Tipo</span>${sel("tipo", Object.entries(TIPO_FE), g.tipo)}</label>
          <label class="campo"><span>Asignatura${["prueba", "trabajo"].includes(g.tipo) ? "" : " (opcional)"}</span>${sel("asignatura", ops.map((x) => [x, x]), g.asignatura, ["prueba", "trabajo"].includes(g.tipo) ? "Elige la asignatura" : "Todo el curso")}</label>
          <label class="campo"><span>Fecha</span><input type="date" name="fecha" value="${esc(g.fecha || "")}" required></label>
          <label class="campo"><span>Hora (opcional)</span><input name="hora" maxlength="30" value="${esc(g.hora || "")}" placeholder="Ej.: 10:00"></label>
          <label class="campo in-ag-ancho"><span>Título</span><input name="titulo" maxlength="120" value="${esc(g.titulo || "")}" required placeholder="Ej.: Prueba de fracciones"></label>
          <label class="campo in-ag-ancho"><span>Detalle (opcional)</span><textarea name="descripcion" maxlength="800" rows="3" placeholder="Ej.: contenidos, materiales">${esc(g.descripcion || "")}</textarea></label>
        </div>
        <div class="in-fila-botones"><button type="submit" class="btn">${g.id ? "Guardar cambios" : "Guardar fecha"}</button><button type="button" class="btn btn--suave" data-a="ag-cancelar">Cancelar</button></div>
      </form>`;
  }
  const leerFormAg = () => { const f = $("inAgForm"); if (!f || !st.ag) return; ["curso", "tipo", "asignatura", "fecha", "hora", "titulo", "descripcion"].forEach((n) => { if (f.elements[n]) st.ag[n] = f.elements[n].value; }); st.ag.avisar = false; };
  function pintarAgenda(c, r, cab) {
    const top = cab(itemMenu("agenda"), "Agenda", "Las pruebas, trabajos y actividades de tus cursos. Los demás profesores del curso también las ven, para no juntar pruebas el mismo día.");
    if (cargando(st.fe)) { c.innerHTML = top + '<p class="vacio">Cargando…</p>'; return; }
    const hoy = hoyIso(), todas = ((st.fe.datos && st.fe.datos.fechas) || []).slice().sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.hora || "").localeCompare(String(b.hora || "")));
    const proximas = todas.filter((f) => (f.fin || f.fecha) >= hoy), pasadas = todas.filter((f) => (f.fin || f.fecha) < hoy).reverse();
    const lista = st.agPasadas ? pasadas : proximas;
    const semanas = new Map();
    lista.forEach((f) => { const k = lunesDe(f.fecha); if (!semanas.has(k)) semanas.set(k, []); semanas.get(k).push(f); });
    const lunHoy = lunesDe(hoy);
    const titSem = (k) => (k === lunHoy ? "Esta semana" : k === masDias(lunHoy, 7) ? "La próxima semana" : `Semana del ${fechaCorta(k)}`);
    const fila = (f) => `<tr class="in-ag-fila"><td data-l="Fecha"><strong>${esc(fechaDiaMes(f.fecha))}</strong>${f.fin ? ` <small>al ${esc(fechaCorta(f.fin))}</small>` : ""}${f.hora ? ` <small class="in-suave">${esc(f.hora)}</small>` : ""}</td>
        <td data-l="Curso">${esc(f.curso)}</td>
        <td data-l="Qué"><span class="in-ag-tipo in-ag-tipo--${esc(f.tipo || "otro")}">${esc(TIPO_FE[f.tipo] || "Otro")}</span> <strong>${esc(f.titulo)}</strong>${f.asignatura ? `<small>${esc(f.asignatura)}</small>` : ""}${f.descripcion ? `<small class="in-suave">${esc(f.descripcion)}</small>` : ""}</td>
        <td data-l="">${f.puede ? (st.agBorrar === f.id ? `<span class="in-pl-seguro">¿Borrar?<button type="button" class="btn btn--peligro btn--chico" data-a="ag-borrar-si" data-id="${f.id}">Borrar</button><button type="button" class="btn-texto" data-a="ag-borrar-no">No</button></span>`
          : `<span class="in-ag-acc">${info.noticias && ["salida", "reunion", "actividad"].includes(f.tipo) && !st.agPasadas ? `<button type="button" class="btn-texto" data-a="ag-noticia" data-id="${f.id}">Hacer noticia<span class="in-oculto"> de ${esc(f.titulo)}</span></button>` : ""}<button type="button" class="btn-texto" data-a="ag-editar" data-id="${f.id}">Cambiar</button><button type="button" class="btn-texto in-texto-suave" data-a="ag-borrar" data-id="${f.id}">Borrar</button></span>`) : `<small class="in-suave">${esc(f.autor || "")}</small>`}</td></tr>`;
    c.innerHTML = top + errorCarga(st.fe, "la agenda")
      + (st.ag ? htmlFormAg() : `<div class="in-fila-botones in-ag-barra"><button type="button" class="btn" data-a="ag-nueva">+ Agregar una fecha</button>
          ${pasadas.length || st.agPasadas ? `<button type="button" class="btn-texto" data-a="ag-pasadas" aria-pressed="${!!st.agPasadas}">${st.agPasadas ? "Ver las próximas" : `Ver las pasadas (${pasadas.length})`}</button>` : ""}</div>`)
      + (semanas.size ? [...semanas.entries()].map(([k, l]) => `<section class="in-ag-sem"><h2 class="in-ag-sem__t">${esc(st.agPasadas ? `Semana del ${fechaCorta(k)}` : titSem(k))}</h2>
          <div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas in-ag-tabla"><colgroup><col class="in-ag-c1"><col class="in-ag-c2"><col><col class="in-ag-c4"></colgroup><thead><tr><th scope="col">Fecha</th><th scope="col">Curso</th><th scope="col">Qué</th><th scope="col"><span class="in-oculto">Acciones</span></th></tr></thead>
          <tbody>${l.map(fila).join("")}</tbody></table></div></section>`).join("")
        : `<p class="vacio">${st.agPasadas ? "No hay fechas pasadas en las últimas semanas." : "No hay fechas próximas en tus cursos."}</p>`);
    if (st.ag) { const f = $("inAgForm"); if (f && !f.dataset.listo) { f.dataset.listo = "1"; f.addEventListener("submit", (e) => { e.preventDefault(); guardarAg(); }); } }
  }
  function guardarAg() {
    leerFormAg();
    const g = st.ag;
    if (!g.curso) { mensaje("Elige el curso."); return; }
    if (["prueba", "trabajo"].includes(g.tipo) && !g.asignatura) { mensaje("Elige la asignatura de la " + (g.tipo === "prueba" ? "prueba." : "entrega.")); return; }
    if (!esIso(g.fecha)) { mensaje("Elige la fecha."); return; }
    if (!String(g.titulo || "").trim()) { mensaje("Escribe un título, por ejemplo «Prueba de fracciones»."); return; }
    trabajar(async () => {
      const j = await conSesion("/curso/fecha", { fecha: { id: g.id || undefined, curso: g.curso, tipo: g.tipo, asignatura: g.asignatura, fecha: g.fecha, hora: g.hora, titulo: g.titulo.trim(), descripcion: g.descripcion }, avisar: g.avisar !== false });
      quitarDeBorr("ag", null, g.id, g._k); st.ag = null; await cargarDe("fe", "/curso/fechas");
      st.msg = { texto: `Listo: ${g.id ? "se guardaron los cambios" : "la fecha quedó en la agenda de " + g.curso}${j.celulares ? `. Avisamos a ${plural(j.celulares, "celular", "celulares")}` : ""}.`, tipo: "ok" };
      pintar(); window.scrollTo(0, 0);
    });
  }

  /* Calendario del colegio (el del sitio): lo que viene, mes a mes */
  function pintarCalendario(c, r, cab) {
    const hoy = hoyIso(), a = info.anioClases || {};
    const ev = ((sitio && sitio.eventos) || []).filter((e) => esIso(e.fecha) && (e.fin || e.fecha) >= hoy).sort((x, y) => x.fecha.localeCompare(y.fecha));
    const meses = new Map();
    ev.forEach((e) => { const k = e.fecha.slice(0, 7); if (!meses.has(k)) meses.set(k, []); meses.get(k).push(e); });
    const anio = a.inicio || a.fin || a.invInicio ? `<section class="tarjeta in-cal-anio"><h2>Año escolar</h2><ul>${a.inicio || a.fin ? `<li>Clases${a.inicio ? " desde el " + esc(fechaCorta(a.inicio)) : ""}${a.fin ? " hasta el " + esc(fechaCorta(a.fin)) : ""}</li>` : ""}${a.invInicio ? `<li>Vacaciones de invierno del ${esc(fechaCorta(a.invInicio))} al ${esc(fechaCorta(a.invFin))}</li>` : ""}</ul></section>` : "";
    const item = (e) => `<li class="in-cal-ev in-cal-ev--${esc(e.tipo || "evento")}"><span class="in-cal-ev__f"><strong>${diaDe(e.fecha).getDate()}</strong><small>${esc(fechaDia(e.fecha).split(" ")[0])}</small></span>
        <span class="in-cal-ev__t"><span class="in-cal-ev__tipo">${esc(TIPO_EV[e.tipo] || "Actividad")}</span><strong>${esc(e.titulo || "")}</strong>
        ${e.fin && e.fin !== e.fecha ? `<small>Hasta el ${esc(fechaCorta(e.fin))}</small>` : ""}${e.hora || e.lugar ? `<small>${esc([e.hora, e.lugar].filter(Boolean).join(" · "))}</small>` : ""}${e.descripcion ? `<small class="in-suave">${esc(e.descripcion)}</small>` : ""}</span></li>`;
    c.innerHTML = cab(itemMenu("calendario"), "Calendario del colegio", "Feriados, evaluaciones nacionales, reuniones y actividades de todo el colegio. Las fechas de tus cursos están en «Agenda».")
      + anio + (meses.size ? [...meses.entries()].map(([k, l]) => `<section class="tarjeta in-cal-mes"><h2>${esc(mesTxt(k).replace(/^./, (x) => x.toUpperCase()))}</h2><ul class="in-cal-lista">${l.map(item).join("")}</ul></section>`).join("") : '<p class="vacio">No hay fechas próximas en el calendario del colegio.</p>')
      + '<p class="pie-nota"><a href="../calendario/">Ver el calendario en el sitio del colegio</a></p>';
  }

  // «Hoy» en el inicio: las clases del día, con lo planificado
  function htmlHoy() {
    if (!info.clases) return "";
    const hoy = hoyIso(), w = diaSem(hoy), libre = w < 5 ? diaLibre(hoy) : "", l = w < 5 && !libre ? clasesDelDia(hoy) : [];
    if (!miHorario().sesiones.length) return "";
    return `<section class="tarjeta in-hoy"><div class="in-hoy__cab"><h2>Hoy, ${esc(fechaDia(hoy, true).replace(/^./, (x) => x.toLowerCase()))}</h2><a class="btn-texto" href="#v=clases">Mi semana</a></div>
        ${w > 4 ? "<p class=\"in-ayuda\">Fin de semana: sin clases.</p>" : libre ? `<p class="in-ayuda">${esc(libre)}: sin clases.</p>` : l.length ? `<ul class="in-dia__clases">${l.map((s) => `<li><span class="in-dia__hora">${horaTxt(s)}</span>${htmlClase(s, hoy)}</li>`).join("")}</ul>` : '<p class="in-ayuda">Hoy no tienes clases en tu horario.</p>'}</section>`;
  }

  function accionClases(a, b) {
    if (a === "cl-recargar") { st.cl = null; st.fe = null; st.av = null; mostrar(); return; }
    if (a === "cl-marca") { const id = +b.dataset.id, p = ((st.cl && st.cl.datos && st.cl.datos.clases) || []).find((x) => x.id === id); if (!p) return; marcarClase(id, p.estado === b.dataset.v ? "" : b.dataset.v, ""); return; }
    if (a === "pl-cancelar") { st.plPre = null; st.msg = null; pintar(); return; }
    if (a === "pl-curso") { const p = st.plPre; if (!p) return; p.curso = b.dataset.v; const ops = opcionesPl(p.curso); p.asig = (window.PlanificacionDocx && window.PlanificacionDocx.asignaturaDe(p.v.asignatura, ops)) || (ops.includes(p.asig) ? p.asig : ops.length === 1 ? ops[0] : ""); pintar(); return; }
    if (a === "pl-asig") { if (st.plPre) { st.plPre.asig = b.dataset.v; pintar(); } return; }
    if (a === "pl-guardar") {
      const p = st.plPre; if (!p || !p.curso || !p.asig) return;
      const v = p.v;
      trabajar(async () => {
        const j = await conSesion("/curso/clases/subir", { curso: p.curso, asig: p.asig, unidad: v.unidad, docente: v.docente, oas: v.oas, archivo: v.docs.length === 1 ? v.docs[0].archivo : "",
          clases: v.clases.map((x) => ({ n: x.n, titulo: x.titulo, fecha: x.fecha, oa: x.oa, objetivo: x.objetivo, archivo: x.archivo })) });
        st.plPre = null; await cargarDe("cl", "/curso/clases");
        st.msg = { texto: `Listo: ${j.nuevas ? plural(j.nuevas, "clase nueva", "clases nuevas") : ""}${j.nuevas && j.actualizadas ? " y " : ""}${j.actualizadas ? plural(j.actualizadas, "clase actualizada", "clases actualizadas") : ""} en ${p.asig} de ${p.curso}. Ya aparecen en «Mis clases».`, tipo: "ok" };
        pintar(); window.scrollTo(0, 0);
      });
      return;
    }
    if (a === "pl-quitar") { st.plQuitar = b.dataset.k; pintar(); return; }
    if (a === "pl-quitar-no") { st.plQuitar = null; pintar(); return; }
    if (a === "pl-quitar-si") {
      const k = b.dataset.k, i = k.lastIndexOf("~"), [curso, asig] = partesCA(k.slice(0, i)), arch = k.slice(i + 1);
      const ids = planesDe(curso, asig).filter((p) => (p.archivo || "Sin nombre") === arch).map((p) => p.id);
      if (!ids.length) return;
      trabajar(async () => {
        await conSesion("/curso/clases/borrar", { ids });
        st.plQuitar = null; await cargarDe("cl", "/curso/clases");
        st.msg = { texto: `Listo: se quitó «${arch}» (${plural(ids.length, "clase", "clases")}).`, tipo: "ok" }; pintar();
      });
      return;
    }
    if (a.startsWith("oa-")) { accionOa(a, b); return; }
    if (a === "ag-nueva") { const cs = misCursosCl(); st.ag = { curso: cs.length === 1 ? cs[0] : "", tipo: "prueba", asignatura: "", fecha: "", hora: "", titulo: "", descripcion: "", avisar: true }; st.agBorrar = null; st.msg = null; pintar(); const f = $("inAgForm"); if (f) f.elements[cs.length === 1 ? "asignatura" : "curso"].focus(); return; }
    if (a === "ag-editar") { const f = ((st.fe && st.fe.datos && st.fe.datos.fechas) || []).find((x) => x.id === +b.dataset.id); if (!f) return; st.ag = { id: f.id, curso: f.curso, tipo: f.tipo || "otro", asignatura: f.asignatura || "", fecha: f.fecha, hora: f.hora || "", titulo: f.titulo || "", descripcion: f.descripcion || "", avisar: false }; st.msg = null; pintar(); window.scrollTo(0, 0); return; }
    if (a === "ag-noticia") { const f = ((st.fe && st.fe.datos && st.fe.datos.fechas) || []).find((x) => x.id === +b.dataset.id); if (f && info.noticias) noticiaDeFecha(f); return; }
    if (a === "ag-cancelar") { quitarBorr(st.ag && st.ag._k); st.ag = null; st.msg = null; pintar(); return; }
    if (a === "ag-pasadas") { st.agPasadas = !st.agPasadas; pintar(); return; }
    if (a === "ag-borrar") { st.agBorrar = +b.dataset.id; pintar(); return; }
    if (a === "ag-borrar-no") { st.agBorrar = null; pintar(); return; }
    if (a === "ag-borrar-si") {
      const id = +b.dataset.id;
      trabajar(async () => {
        await conSesion("/curso/fecha/borrar", { id });
        quitarDeBorr("ag", null, id); st.agBorrar = null; await cargarDe("fe", "/curso/fechas");
        st.msg = { texto: "Listo: se borró la fecha.", tipo: "ok" }; pintar();
      });
    }
  }
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (!t || !caja() || !caja().contains(t)) return;
    if (t.id === "inPlanArchivo") { const f = [...(t.files || [])]; t.value = ""; leerPlanes(f); return; }
    if (t.matches && t.matches('select[data-a="cl-motivo"]')) { marcarClase(+t.dataset.id, "no", t.value); return; }
    if (t.form && t.form.id === "inAgForm" && (t.name === "curso" || t.name === "tipo")) { leerFormAg(); if (t.name === "curso" && !opcionesAg(st.ag.curso).includes(st.ag.asignatura)) st.ag.asignatura = ""; pintar(); const f = $("inAgForm"); if (f && f.elements[t.name]) f.elements[t.name].focus(); }
  });
  // Arrastrar el Word sobre la zona de «Planificaciones»
  ["dragover", "drop", "dragleave"].forEach((tipo) => document.addEventListener(tipo, (e) => {
    const z = e.target && e.target.closest && e.target.closest("#inPlanZona");
    if (!z) return;
    e.preventDefault();
    z.classList.toggle("is-encima", tipo === "dragover");
    if (tipo === "drop") leerPlanes([...((e.dataTransfer && e.dataTransfer.files) || [])].filter((f) => /\.docx$/i.test(f.name)));
  }));

  /* ---------- Informes, Registro de entrevistas y Alertas (interruptores «Informes…», «Registro de entrevistas…» y
     «Alertas en la intranet docente»). Informes: las notas de la intranet de un curso y asignatura en un semestre, con
     las clases y los OA, para imprimir o bajar en Excel (el jefe, además, el resumen de todo su curso). Entrevistas:
     lo conversado y los acuerdos, que se imprimen como acta para firmar. Alertas: los estudiantes de mis cursos con
     notas bajo 4,0, poca asistencia o faltas graves, con el enlace para registrar una entrevista. ---------- */
  const VISTAS_SEG = ["informes", "entrevistas", "alertas"];
  const hashSeg = (o) => "#" + new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v != null));
  const semNombre = (s) => (s === "2" ? "Segundo semestre" : "Primer semestre");
  const promL = (l) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10 + 1e-9) / 10 : null);
  const nota1 = (v) => (typeof v === "number" ? coma(v.toFixed(1)) : "");
  const celNota = (v) => (typeof v === "number" ? `<span class="in-inf-n${v < 4 ? " is-bajo" : ""}">${coma(v.toFixed(1))}</span>` : '<span class="in-suave">–</span>');
  const errorTxt = (e) => (e === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : e);

  /* Informes */
  // Lo que se puede pedir: cada asignatura tuya en cada curso donde haces clases y, en tu jefatura, el resumen del curso
  function paresInf() {
    const l = [];
    ordenarCursos(info.cursos).forEach((x) => {
      if (x.jefe) l.push(claveCA(x.curso, "*"));
      if (x.hago) opcionesPl(x.curso).forEach((a) => l.push(claveCA(x.curso, a)));
    });
    return [...new Set(l)];
  }
  // Estudiantes y evaluaciones de un curso (una vez por visita)
  async function cargarInf(curso) {
    st.inf = st.inf || {};
    if (st.inf[curso] && (st.inf[curso].est || st.inf[curso].cargando || st.inf[curso].error)) return;
    const x = (st.inf[curso] = { cargando: true, est: null, evs: null, error: "", evError: "" });
    pintar();
    try {
      const [c, e] = await Promise.all([conSesion("/curso/intranet/curso", { curso }),
        info.notas ? conSesion("/curso/evaluaciones", { curso }).catch((err) => { if (err && err.salir) throw err; x.evError = err && err.apagada ? "Las notas en la intranet aún no están activas." : (err && err.message) || "error"; return null; }) : null]);
      x.est = c.estudiantes || []; x.evs = e;
    } catch (err) { if (err && err.salir) { fallo(err); return; } x.error = (err && err.message) || "error"; }
    finally { x.cargando = false; }
  }
  // Promedio de un estudiante en una asignatura: el de proceso, el de producto y el del semestre (con sus pesos si hay de los dos; si no, de todas)
  function promAsig(evs, id, w) {
    const de = (g) => evs.filter((x) => (x.grupo || "") === g).map((x) => leerNota(x.notas[id])).filter((n) => typeof n === "number");
    const pr = de("proceso"), po = de("producto"), ot = de("");
    const p1 = promL(pr), p2 = promL(po);
    return { proceso: p1, producto: p2, sem: p1 != null && p2 != null ? Math.round((w * p1 + (1 - w) * p2) * 10 + 1e-9) / 10 : promL([...pr, ...po, ...ot]) };
  }
  // Fechas de un semestre (para contar las clases): el 1° hasta el día antes del 2°
  function rangoSem(sem, E) {
    const anio = String(info.anio || hoyIso().slice(0, 4)), seg = (E && E.segundoSemestre) || "07-01";
    return sem === "2" ? [`${anio}-${seg}`, `${anio}-12-31`] : [`${anio}-01-01`, masDias(`${anio}-${seg}`, -1)];
  }
  const semInf = (r) => (r.s === "1" || r.s === "2" ? r.s : hoyIso().slice(5) >= "07-01" ? "2" : "1");
  function htmlTramos(vals, titulo) {
    if (!vals.length) return "";
    const cuentas = [0, 0, 0, 0];
    vals.forEach((v) => { cuentas[tramoDe(v)]++; });
    const prom = vals.reduce((a, b) => a + b, 0) / vals.length;
    return `<div class="in-torta" aria-label="${esc(titulo)}">${htmlTorta(cuentas, vals.length, una(prom))}
        <ul class="in-leyenda">${TRAMOS.map((t, i) => `<li data-tramo="${i}" data-tip="${esc(`${t.nombre}: ${plural(cuentas[i], "estudiante", "estudiantes")} (${pctDe(cuentas[i], vals.length)} %)`)}"><i style="background:${t.color}"></i><span>${t.nombre}</span><b>${cuentas[i]}</b><small>${pctDe(cuentas[i], vals.length)} %</small></li>`).join("")}</ul>
        <div class="in-tip" role="status" hidden></div></div>`;
  }
  // El informe de una asignatura: notas, promedios, tramos, quiénes están bajo 4,0, clases y OA
  function datosInfAsig(curso, asig, sem) {
    const X = st.inf[curso], E = X.evs, w = ((E && +E.pesoProceso) || 40) / 100;
    const evs = enOrden(((E && E.evaluaciones) || []).filter((x) => x.semestre === sem && normA(x.asignatura) === normA(asig)));
    const filas = X.est.map((e, i) => ({ n: i + 1, e, notas: evs.map((x) => leerNota(x.notas[e.id])), ...promAsig(evs, e.id, w) }));
    return { E, w, evs, filas, con: filas.filter((f) => f.sem != null), grupos: { proceso: evs.some((x) => x.grupo === "proceso"), producto: evs.some((x) => x.grupo === "producto") } };
  }
  function htmlInfAsig(curso, asig, sem) {
    const X = st.inf[curso], D = datosInfAsig(curso, asig, sem), { evs, filas, con, grupos, w } = D;
    const prom = con.length ? con.reduce((a, f) => a + f.sem, 0) / con.length : null, bajo = con.filter((f) => f.sem < 4);
    const apr = con.length - bajo.length;
    let notas;
    if (X.evError) notas = `<p class="in-ayuda">${esc(errorTxt(X.evError))}</p>`;
    else if (!info.notas) notas = '<p class="in-ayuda">Las notas en la intranet aún no están activas: por ahora el informe muestra las clases y los OA.</p>';
    else if (!evs.length) notas = `<p class="in-ayuda">Aún no hay notas de ${esc(asig)} del ${sem === "2" ? "segundo" : "primer"} semestre en la intranet. Se anotan en el curso, en «Notas».</p>`;
    else {
      const gEtq = (x) => (x.grupo === "proceso" ? "Proceso" : x.grupo === "producto" ? "Producto" : "");
      notas = `<div class="in-inf-res">
          <div><strong>${prom != null ? una(prom) : "–"}</strong><span>promedio del curso</span></div>
          <div><strong>${apr} de ${con.length}</strong><span>aprueban (${pctDe(apr, con.length)} %)</span></div>
          <div${bajo.length ? ' class="is-bajo"' : ""}><strong>${bajo.length}</strong><span>bajo 4,0</span></div>
          <div><strong>${evs.length}</strong><span>${evs.length === 1 ? "evaluación" : "evaluaciones"}</span></div>
        </div>
        ${htmlTramos(con.map((f) => f.sem), "Tramos de notas del semestre")}
        <h3 class="in-inf-h3">Notas de cada estudiante</h3>
        <div class="in-tabla-marco in-inf-marco"><table class="in-inf-tabla"><caption class="in-oculto">Notas de ${esc(asig)} en ${esc(curso)}, ${esc(semNombre(sem).toLowerCase())}</caption>
          <thead><tr><th scope="col" class="in-inf-num">N°</th><th scope="col" class="in-inf-est">Estudiante</th>${evs.map((x) => `<th scope="col" class="in-inf-ev"><span>${esc(x.titulo)}</span><small>${esc([x.tipo, gEtq(x), x.fecha ? fechaCorta(x.fecha) : ""].filter(Boolean).join(" · "))}</small></th>`).join("")}
            ${grupos.proceso ? `<th scope="col" class="in-inf-p">Proceso<small>${Math.round(w * 100)} %</small></th>` : ""}${grupos.producto ? `<th scope="col" class="in-inf-p">Producto<small>${100 - Math.round(w * 100)} %</small></th>` : ""}<th scope="col" class="in-inf-p in-inf-fin">Semestre</th></tr></thead>
          <tbody>${filas.map((f) => `<tr><td class="in-inf-num">${f.n}</td><th scope="row" class="in-inf-est">${esc(f.e.nombre || f.e.corto || "Estudiante")}</th>${f.notas.map((v) => `<td>${v === null ? '<span class="in-suave">?</span>' : celNota(v)}</td>`).join("")}
            ${grupos.proceso ? `<td class="in-inf-p">${celNota(f.proceso)}</td>` : ""}${grupos.producto ? `<td class="in-inf-p">${celNota(f.producto)}</td>` : ""}<td class="in-inf-p in-inf-fin">${celNota(f.sem)}</td></tr>`).join("")}</tbody>
        </table></div>
        <p class="in-ayuda">${grupos.proceso && grupos.producto ? `El promedio del semestre es el de proceso (${Math.round(w * 100)} %) y el de producto (${100 - Math.round(w * 100)} %).` : "El promedio del semestre es el de todas las notas."} Es una estimación con las notas de la intranet: la nota oficial es la del libro de clases.</p>
        ${bajo.length ? `<h3 class="in-inf-h3">Bajo 4,0 (${bajo.length})</h3><ul class="in-inf-bajo">${bajo.sort((a, b) => a.sem - b.sem).map((f) => `<li><span>${esc(f.e.nombre || f.e.corto)}</span><b class="in-rojo">${coma(f.sem.toFixed(1))}</b><small>${f.notas.filter((v) => typeof v === "number" && v < 4).length} de ${f.notas.filter((v) => typeof v === "number").length} notas bajo 4,0</small></li>`).join("")}</ul>` : ""}`;
    }
    return `<section class="tarjeta in-inf-sec"><h2>Notas</h2>${notas}</section>${htmlInfClases(curso, asig, sem)}${htmlInfOa(curso, asig)}`;
  }
  // Las clases planificadas del semestre: hechas, no hechas (con su motivo) y por marcar
  function htmlInfClases(curso, asig, sem) {
    if (!info.clases) return "";
    if (cargando(st.cl)) return '<section class="tarjeta in-inf-sec"><h2>Clases</h2><p class="vacio">Cargando…</p></section>';
    const X = st.inf[curso], [d0, d1] = rangoSem(sem, X && X.evs), hoy = hoyIso();
    const pl = planesDe(curso, asig).filter((p) => p.fecha >= d0 && p.fecha <= d1), n = cuentaPl(pl, hoy);
    if (!pl.length) return `<section class="tarjeta in-inf-sec"><h2>Clases</h2><p class="in-ayuda">No hay clases planificadas de ${esc(asig)} en ${esc(curso)} este semestre. Se suben en «Planificaciones».</p></section>`;
    const motivos = new Map();
    pl.filter((p) => p.estado === "no").forEach((p) => { const m = p.motivo || "Sin motivo"; motivos.set(m, (motivos.get(m) || 0) + 1); });
    return `<section class="tarjeta in-inf-sec"><h2>Clases</h2>
        <p>${n.hechas} de ${plural(n.pasadas, "clase planificada", "clases planificadas")} hasta hoy se hicieron (${pctDe(n.hechas, n.pasadas)} %)${n.no ? ` · ${n.no} no se ${n.no === 1 ? "hizo" : "hicieron"}` : ""}${n.sin ? ` · ${n.sin} sin marcar` : ""} · ${plural(n.total, "clase", "clases")} en el semestre.</p>
        ${barra(pctDe(n.hechas, n.pasadas), `${n.hechas} de ${n.pasadas} clases hechas`)}
        ${motivos.size ? `<p class="in-ayuda">Por qué no se hicieron: ${esc(listaY([...motivos].map(([m, k]) => `${m.toLowerCase()} (${k})`)))}.</p>` : ""}</section>`;
  }
  // Los OA: según las clases hechas y el registro por unidad
  function htmlInfOa(curso, asig) {
    if (!info.clases || cargando(st.av) || cargando(st.cl)) return "";
    const oas = oaDePlanes(curso, asig), cub = oas.filter((o) => o.hechas && o.hechas >= o.plan).length;
    const reg = ((st.av.datos && st.av.datos.items) || {})[claveCA(curso, asig)], u = (reg && reg.datos && reg.datos.u) || [];
    const lista = u.flatMap((x) => (x.oa || []).map((o) => ({ ...o, unidad: x.n })));
    if (!oas.length && !lista.length) return "";
    const c = cuentaAv({ u });
    return `<section class="tarjeta in-inf-sec"><h2>Cobertura curricular (OA)</h2>
        ${oas.length ? `<p>Según las clases hechas: ${cub} de ${plural(oas.length, "OA cubierto", "OA cubiertos")}.</p>` : ""}
        ${lista.length ? `<p>En el registro por unidad: ${c.l} ${c.l === 1 ? "logrado" : "logrados"}, ${c.p} en parte y ${c.total - c.l - c.p} ${c.total - c.l - c.p === 1 ? "pendiente" : "pendientes"} de ${c.total}.</p>
          <ul class="in-inf-oa">${lista.map((o) => `<li><span class="in-est in-est--${o.e === "l" ? "hecha" : o.e === "p" ? "pend" : "fut"}">${o.e === "l" ? "Logrado" : o.e === "p" ? "En parte" : "Pendiente"}</span><span>${esc(o.t)}</span></li>`).join("")}</ul>` : ""}</section>`;
  }
  // Resumen del curso (profesor jefe): el promedio de cada estudiante en cada asignatura y el general
  function datosInfCurso(curso, sem) {
    const X = st.inf[curso], E = X.evs, w = ((E && +E.pesoProceso) || 40) / 100;
    const evs = ((E && E.evaluaciones) || []).filter((x) => x.semestre === sem);
    const orden = asigsCurso(curso), pos = (a) => { const i = orden.findIndex((y) => normA(y) === normA(a)); return i < 0 ? 999 : i; };
    const asigs = [...new Set(evs.map((x) => x.asignatura))].sort((a, b) => pos(a) - pos(b) || a.localeCompare(b, "es"));
    const filas = X.est.map((e, i) => { const p = asigs.map((a) => promAsig(evs.filter((x) => x.asignatura === a), e.id, w).sem);
      return { n: i + 1, e, p, gen: promL(p.filter((v) => v != null)) }; });
    return { asigs, filas };
  }
  function htmlInfCurso(curso, sem) {
    const X = st.inf[curso];
    if (X.evError) return `<section class="tarjeta in-inf-sec"><p class="in-ayuda">${esc(errorTxt(X.evError))}</p></section>`;
    if (!info.notas) return '<section class="tarjeta in-inf-sec"><p class="in-ayuda">Las notas en la intranet aún no están activas.</p></section>';
    const { asigs, filas } = datosInfCurso(curso, sem), con = filas.filter((f) => f.gen != null);
    if (!asigs.length) return `<section class="tarjeta in-inf-sec"><p class="in-ayuda">Aún no hay notas del ${sem === "2" ? "segundo" : "primer"} semestre de ${esc(curso)} en la intranet.</p></section>`;
    const conBajo = filas.filter((f) => f.p.some((v) => v != null && v < 4));
    const promA = asigs.map((a, j) => promL(filas.map((f) => f.p[j]).filter((v) => v != null)));
    const prom = con.length ? con.reduce((s, f) => s + f.gen, 0) / con.length : null;
    return `<section class="tarjeta in-inf-sec"><h2>Notas del curso</h2>
        <div class="in-inf-res">
          <div><strong>${prom != null ? una(prom) : "–"}</strong><span>promedio general del curso</span></div>
          <div${conBajo.length ? ' class="is-bajo"' : ""}><strong>${conBajo.length}</strong><span>con alguna asignatura bajo 4,0</span></div>
          <div><strong>${asigs.length}</strong><span>${asigs.length === 1 ? "asignatura con notas" : "asignaturas con notas"}</span></div>
        </div>
        ${htmlTramos(con.map((f) => f.gen), "Tramos del promedio general")}
        <h3 class="in-inf-h3">Promedio de cada estudiante por asignatura</h3>
        <div class="in-tabla-marco in-inf-marco"><table class="in-inf-tabla"><caption class="in-oculto">Promedios de ${esc(curso)}, ${esc(semNombre(sem).toLowerCase())}</caption>
          <thead><tr><th scope="col" class="in-inf-num">N°</th><th scope="col" class="in-inf-est">Estudiante</th>${asigs.map((a) => `<th scope="col" class="in-inf-ev"><span>${esc(a)}</span></th>`).join("")}<th scope="col" class="in-inf-p in-inf-fin">General</th></tr></thead>
          <tbody>${filas.map((f) => `<tr><td class="in-inf-num">${f.n}</td><th scope="row" class="in-inf-est">${esc(f.e.nombre || f.e.corto || "Estudiante")}</th>${f.p.map((v) => `<td>${celNota(v)}</td>`).join("")}<td class="in-inf-p in-inf-fin">${celNota(f.gen)}</td></tr>`).join("")}</tbody>
          <tfoot><tr><td></td><th scope="row" class="in-inf-est">Promedio del curso</th>${promA.map((v) => `<td>${celNota(v)}</td>`).join("")}<td class="in-inf-p in-inf-fin">${celNota(prom != null ? Math.round(prom * 10 + 1e-9) / 10 : null)}</td></tr></tfoot>
        </table></div>
        <p class="in-ayuda">Cada promedio sale de las notas que los profesores anotan en la intranet (proceso y producto con sus pesos). Es una estimación: la nota oficial es la del libro de clases.</p>
        ${conBajo.length ? `<h3 class="in-inf-h3">Con alguna asignatura bajo 4,0 (${conBajo.length})</h3><ul class="in-inf-bajo">${conBajo.map((f) => `<li><span>${esc(f.e.nombre || f.e.corto)}</span><small>${esc(listaY(asigs.map((a, j) => [a, f.p[j]]).filter(([, v]) => v != null && v < 4).map(([a, v]) => `${a} ${coma(v.toFixed(1))}`)))}</small></li>`).join("")}</ul>` : ""}
      </section>`;
  }
  function pintarInformes(c, r, cab) {
    const top = cab(itemMenu("informes"), "Informes", "Elige el curso, la asignatura y el semestre: el informe queda listo para imprimir, guardar en PDF o bajar en Excel.");
    const pares = paresInf();
    if (!pares.length) { c.innerHTML = top + '<div class="tarjeta"><strong>Aún no tienes cursos con asignaturas.</strong><p class="in-ayuda">Pide a la administración del colegio que marque tus asignaturas.</p></div>'; return; }
    const k = pares.includes(r.k) ? r.k : pares[0], [curso, asig] = partesCA(k), sem = semInf(r);
    const chips = `<nav class="in-pares in-noprint" aria-label="Curso y asignatura">${pares.map((p) => { const [c1, a1] = partesCA(p);
      return `<a class="in-par" style="--c:${a1 === "*" ? "#f3e3b5" : colorAsig(a1)}" href="${hashSeg({ v: "informes", k: p, s: r.s })}"${p === k ? ' aria-current="true"' : ""}><span class="in-par__a">${a1 === "*" ? "Todo el curso" : esc(a1)}</span><span class="in-par__c">${esc(c1)}</span></a>`; }).join("")}</nav>`;
    const sems = `<div class="in-opciones in-semestres in-noprint" role="group" aria-label="Semestre">${SEMESTRES.map(([v, nom]) => `<a class="in-opcion${v === sem ? " is-activa" : ""}" href="${hashSeg({ v: "informes", k, s: v })}" aria-current="${v === sem}">${nom}</a>`).join("")}</div>`;
    const X = st.inf && st.inf[curso];
    if (!X || X.cargando) { c.innerHTML = top + chips + sems + '<p class="vacio">Cargando…</p>'; return; }
    if (X.error) { c.innerHTML = top + chips + sems + `<div class="tarjeta"><strong>No se pudo abrir el informe.</strong><p>${esc(errorTxt(X.error))}</p><button type="button" class="btn btn--suave btn--chico" data-a="inf-recargar" data-c="${esc(curso)}">Reintentar</button></div>`; return; }
    const titulo = asig === "*" ? `Resumen de ${curso}` : `${asig} · ${curso}`;
    const yo = info.nombre ? `${asig === "*" ? "Profesor/a jefe" : "Docente"}: ${esc(info.nombre)} · ` : "";
    c.innerHTML = top + chips + sems + `<article class="in-inf" id="inInforme">
        <header class="tarjeta in-inf-cab">
          <p class="in-inf-colegio">${esc(nombreColegio())} · Informe ${asig === "*" ? "del curso" : "de notas y avance"}</p>
          <h2>${esc(titulo)}</h2>
          <p class="in-ayuda">${esc(semNombre(sem))} ${esc(info.anio || "")} · ${yo}${esc(fechaLarga(Date.now()))}</p>
          <div class="in-fila-botones in-noprint"><button type="button" class="btn" data-a="inf-imprimir">Imprimir o guardar en PDF</button>${info.notas && !X.evError ? '<button type="button" class="btn btn--suave" data-a="inf-xls">Descargar Excel</button>' : ""}</div>
        </header>
        ${asig === "*" ? htmlInfCurso(curso, sem) : htmlInfAsig(curso, asig, sem)}
      </article>`;
  }
  function excelInforme() {
    const r = ruta(), pares = paresInf(), k = pares.includes(r.k) ? r.k : pares[0], [curso, asig] = partesCA(k), sem = semInf(r);
    if (!st.inf || !st.inf[curso] || !st.inf[curso].est) return;
    const nom = `Informe ${curso} - ${asig === "*" ? "curso" : asig} - ${sem === "2" ? "2do" : "1er"} semestre`;
    if (asig === "*") {
      const { asigs, filas } = datosInfCurso(curso, sem);
      bajarXls(nom, ["N°", "Estudiante", ...asigs, "General"], filas.map((f) => [f.n, f.e.nombre, ...f.p.map(nota1), nota1(f.gen)]));
      return;
    }
    const D = datosInfAsig(curso, asig, sem);
    bajarXls(nom, ["N°", "Estudiante", ...D.evs.map((x) => x.titulo), ...(D.grupos.proceso ? ["Proceso"] : []), ...(D.grupos.producto ? ["Producto"] : []), "Semestre"],
      D.filas.map((f) => [f.n, f.e.nombre, ...f.notas.map(nota1), ...(D.grupos.proceso ? [nota1(f.proceso)] : []), ...(D.grupos.producto ? [nota1(f.producto)] : []), nota1(f.sem)]));
  }
  function imprimirCon(clase) {
    document.body.classList.add(clase);
    const fin = () => { document.body.classList.remove(clase); window.removeEventListener("afterprint", fin); };
    window.addEventListener("afterprint", fin);
    window.print();
    setTimeout(fin, 1500);
  }

  /* Registro de entrevistas */
  const CON_EN = { apoderado: "Apoderado/a", estudiante: "Estudiante", ambos: "Estudiante y apoderado/a", otro: "Otra persona" };
  const MOTIVOS_EN = ["Rendimiento académico", "Asistencia o atrasos", "Conducta o convivencia", "Bienestar socioemocional", "La pidió el apoderado", "Seguimiento de acuerdos", "Otro motivo"];
  const misCursosEn = () => ordenarCursos(info.cursos).filter((x) => x.hago || x.jefe).map((x) => x.curso);
  // La lista de un curso para elegir al estudiante (se pide una vez)
  async function estudiantesEn(curso) {
    st.enEst = st.enEst || {};
    if (!curso || st.enEst[curso]) return;
    st.enEst[curso] = { cargando: true };
    try { st.enEst[curso] = { lista: (await conSesion("/curso/intranet/curso", { curso })).estudiantes || [] }; }
    catch (e) { if (e && e.salir) { fallo(e); return; } st.enEst[curso] = { error: (e && e.message) || "error" }; }
    if (st.enForm && st.enForm.curso === curso) { leerFormEn(); pintar(); }
  }
  function nuevaEn(curso, est) {
    const cs = misCursosEn(), c0 = cs.includes(curso) ? curso : cs.length === 1 ? cs[0] : "";
    st.enForm = { curso: c0, est: c0 ? est || "" : "", fecha: hoyIso(), hora: "", con: "apoderado", asistentes: "", motivo: "", temas: "", acuerdos: [{ t: "", f: "" }] };
    st.enBorrar = null; st.msg = null;
    if (c0) estudiantesEn(c0);
  }
  function leerFormEn() {
    const f = $("inEnForm"), g = st.enForm;
    if (!f || !g) return;
    ["curso", "est", "fecha", "hora", "asistentes", "motivo", "temas"].forEach((n) => { const x = f.elements[n]; if (x && !x.disabled) g[n] = x.value; });
    const con = f.querySelector('input[name="con"]:checked'); if (con) g.con = con.value;
    g.acuerdos = [...f.querySelectorAll(".in-en-ac")].map((row) => ({ t: row.querySelector("[data-ac=t]").value, f: row.querySelector("[data-ac=f]").value, hecho: row.dataset.hecho === "1" }));
  }
  function htmlFormEn() {
    const g = st.enForm, cursos = misCursosEn(), L = g.curso && st.enEst && st.enEst[g.curso];
    const ests = L && L.lista ? L.lista : [];
    const sel = (n, l, v, vacio, extra) => `<select name="${n}"${extra || ""}>${vacio != null ? `<option value="">${esc(vacio)}</option>` : ""}${l.map(([k, t]) => `<option value="${esc(k)}"${k === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    const estCampo = !g.curso ? '<select name="est" disabled><option>Elige primero el curso</option></select>'
      : L && L.error ? `<p class="in-ayuda">No se pudo cargar la lista: ${esc(errorTxt(L.error))}</p>`
      : !L || L.cargando ? '<select name="est" disabled><option>Cargando la lista…</option></select>'
      : sel("est", [...(g.id && g.est === "" && g.nombre ? [["", g.nombre + " (ya no está en la lista)"]] : []), ...ests.map((e) => [e.id, e.nombre || e.corto])], g.est, g.id && g.est === "" && g.nombre ? null : "Elige al estudiante");
    return `<form class="tarjeta in-en-form" id="inEnForm" novalidate>
        <h2>${g.id ? "Cambiar la entrevista" : "Registrar una entrevista"}</h2>
        <div class="in-ag-campos">
          <label class="campo"><span>Curso</span>${sel("curso", cursos.map((x) => [x, x]), g.curso, cursos.length > 1 ? "Elige el curso" : null)}</label>
          <label class="campo"><span>Estudiante</span>${estCampo}</label>
          <label class="campo"><span>Fecha</span><input type="date" name="fecha" value="${esc(g.fecha || "")}" required></label>
          <label class="campo"><span>Hora (opcional)</span><input type="time" name="hora" value="${esc(g.hora || "")}"></label>
        </div>
        <fieldset class="in-en-con"><legend>¿Con quién fue?</legend>${Object.entries(CON_EN).map(([k, t]) => `<label class="in-en-op"><input type="radio" name="con" value="${k}"${g.con === k ? " checked" : ""}><span>${t}</span></label>`).join("")}</fieldset>
        <div class="in-ag-campos">
          <label class="campo"><span>Quiénes asistieron (opcional)</span><input name="asistentes" maxlength="160" value="${esc(g.asistentes || "")}" placeholder="Ej.: su mamá y la orientadora"></label>
          <label class="campo"><span>Motivo</span>${sel("motivo", MOTIVOS_EN.map((x) => [x, x]), g.motivo, "Elige el motivo")}</label>
          <label class="campo in-ag-ancho"><span>Lo que se conversó</span><textarea name="temas" maxlength="3000" rows="5" placeholder="Qué se habló, qué dijo cada uno.">${esc(g.temas || "")}</textarea></label>
        </div>
        <p class="in-ayuda">No anotes diagnósticos ni datos de salud: solo lo conversado y los acuerdos.</p>
        <fieldset class="in-en-acs"><legend>Acuerdos</legend>
          ${g.acuerdos.map((a, i) => `<div class="in-en-ac" data-hecho="${a.hecho ? "1" : ""}"><label class="campo"><span>Acuerdo ${i + 1}</span><input data-ac="t" maxlength="400" value="${esc(a.t || "")}" placeholder="Ej.: revisar la agenda todos los viernes"></label>
            <label class="campo in-en-ac__f"><span>Revisar el</span><input type="date" data-ac="f" value="${esc(a.f || "")}"></label>
            <button type="button" class="btn-texto in-texto-suave" data-a="en-ac-quitar" data-i="${i}" aria-label="Quitar el acuerdo ${i + 1}">Quitar</button></div>`).join("")}
          ${g.acuerdos.length < 12 ? '<button type="button" class="btn-texto" data-a="en-ac-mas">+ Otro acuerdo</button>' : ""}
        </fieldset>
        <div class="in-fila-botones"><button type="submit" class="btn">${g.id ? "Guardar cambios" : "Guardar entrevista"}</button><button type="button" class="btn btn--suave" data-a="en-cancelar">Cancelar</button></div>
      </form>`;
  }
  function guardarEn() {
    leerFormEn();
    const g = st.enForm;
    if (!g.curso) { mensaje("Elige el curso."); return; }
    if (!g.est && !(g.id && g.nombre)) { mensaje("Elige al estudiante."); return; }
    if (!esIso(g.fecha)) { mensaje("Elige la fecha de la entrevista."); return; }
    if (!g.motivo) { mensaje("Elige el motivo."); return; }
    const acuerdos = g.acuerdos.filter((a) => String(a.t || "").trim());
    if (!String(g.temas || "").trim() && !acuerdos.length) { mensaje("Escribe lo que se conversó o al menos un acuerdo."); return; }
    trabajar(async () => {
      await conSesion("/curso/entrevistas/guardar", { id: g.id || undefined, entrevista: { curso: g.curso, est: g.est, fecha: g.fecha, hora: g.hora, con: g.con, asistentes: g.asistentes, motivo: g.motivo, temas: g.temas, acuerdos } });
      const quien = ((st.enEst[g.curso] && st.enEst[g.curso].lista) || []).find((e) => e.id === g.est);
      quitarDeBorr("en", null, g.id, g._k); st.enForm = null; await cargarDe("en", "/curso/entrevistas"); if (st.al) st.al = null;
      st.msg = { texto: `Listo: ${g.id ? "se guardaron los cambios" : `quedó registrada la entrevista${quien ? " de " + (quien.corto || quien.nombre) : ""}`}. Puedes imprimir el acta para firmarla.`, tipo: "ok" };
      pintar(); window.scrollTo(0, 0);
    });
  }
  // «venció el 3 de diciembre» (en rojo), «se revisa hoy» o «se revisa el lunes 7 de diciembre»; con M, la primera letra en mayúscula
  const fechaSeg = (f, hoy, M) => { const s = f < hoy ? `venció el ${fechaCorta(f)}` : f === hoy ? "se revisa hoy" : `se revisa el ${fechaDia(f, true).replace(/^./, (x) => x.toLowerCase())}`, t = esc(M ? s.replace(/^./, (x) => x.toUpperCase()) : s);
    return f < hoy ? `<b class="in-rojo">${t}</b>` : f === hoy ? `<b>${t}</b>` : t; };
  function htmlActa(x) {
    const filas = [["Estudiante", x.nombre], ["Curso", x.curso], ["Fecha", fechaDia(x.fecha, true) + " de " + x.fecha.slice(0, 4) + (x.hora ? ", a las " + x.hora : "")], ["Entrevista con", CON_EN[x.con] || x.con],
      ...(x.asistentes ? [["Asistentes", x.asistentes]] : []), ["Motivo", x.motivo], ["Entrevistó", x.autor]];
    return `<div class="in-acta">
        <p class="in-acta__colegio">${esc(nombreColegio())}</p>
        <h1>Registro de entrevista</h1>
        <table class="in-acta__datos">${filas.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>
        <h2>Lo que se conversó</h2><p class="in-acta__texto">${esc(x.temas || "—")}</p>
        <h2>Acuerdos</h2>${x.acuerdos.length ? `<ol class="in-acta__acuerdos">${x.acuerdos.map((a) => `<li>${esc(a.t)}${a.f ? ` <small>(se revisa el ${esc(fechaCorta(a.f))})</small>` : ""}</li>`).join("")}</ol>` : "<p>Sin acuerdos.</p>"}
        <div class="in-acta__firmas"><div><span></span>Firma de quien entrevistó</div><div><span></span>Firma ${x.con === "estudiante" ? "del estudiante" : x.con === "otro" ? "del asistente" : "del apoderado/a"}</div></div>
      </div>`;
  }
  function imprimirActa(id) {
    const x = ((st.en && st.en.datos && st.en.datos.entrevistas) || []).find((y) => y.id === id);
    if (!x) return;
    let d = $("inActaImp");
    if (!d) { d = document.createElement("div"); d.id = "inActaImp"; document.body.appendChild(d); }
    d.innerHTML = htmlActa(x);
    imprimirCon("in-acta-imp");
  }
  function pintarEntrevistas(c, r, cab) {
    const top = cab(itemMenu("entrevistas"), "Registro de entrevistas", "Las entrevistas con estudiantes y apoderados: lo conversado y los acuerdos. Las ves tú y el profesor/a jefe del curso.");
    if (!misCursosEn().length) { c.innerHTML = top + '<div class="tarjeta"><strong>Aún no tienes cursos en la lista del colegio.</strong></div>'; return; }
    if (cargando(st.en)) { c.innerHTML = top + '<p class="vacio">Cargando…</p>'; return; }
    if (st.en.error) { c.innerHTML = top + `<div class="tarjeta"><strong>No se pudo abrir el registro.</strong><p>${esc(st.en.error)}</p><button type="button" class="btn btn--suave btn--chico" data-a="en-recargar">Reintentar</button></div>`; return; }
    if (st.enForm) {
      c.innerHTML = top + htmlFormEn();
      const f = $("inEnForm"); if (f && !f.dataset.listo) { f.dataset.listo = "1"; f.addEventListener("submit", (e) => { e.preventDefault(); guardarEn(); }); }
      return;
    }
    const hoy = hoyIso(), todas = st.en.datos.entrevistas || [];
    const cursos = [...new Set(todas.map((x) => x.curso))], filtro = cursos.includes(r.k) ? r.k : "";
    const lista = todas.filter((x) => (!filtro || x.curso === filtro) && (!r.e || x.est === r.e));
    const quien = r.e && lista[0] ? lista[0].nombre : "";
    // Acuerdos sin cumplir que se revisan hasta en una semana (o ya vencieron)
    const sinConfirmar = (st.en.datos.porConfirmar || []).length ? `<p class="in-ayuda">La administración del colegio aún no confirma que eres profesor/a jefe de ${esc(listaY(st.en.datos.porConfirmar))}: por ahora ves solo las entrevistas que registraste tú.</p>` : "";
    const porRevisar = lista.flatMap((x) => x.acuerdos.map((a, i) => ({ x, a, i }))).filter(({ a }) => !a.hecho && a.f && a.f <= masDias(hoy, 7)).sort((p, q) => p.a.f.localeCompare(q.a.f));
    const casilla = (x, a, i) => (x.mio ? `<label class="in-en-hecho"><input type="checkbox" data-hecho-ac="1" data-id="${x.id}" data-i="${i}"${a.hecho ? " checked" : ""}><span>Cumplido</span></label>` : a.hecho ? '<span class="in-est in-est--hecha">Cumplido</span>' : "");
    const revisar = porRevisar.length ? `<section class="tarjeta in-en-revisar"><h2>Acuerdos por revisar</h2><ul>${porRevisar.map(({ x, a, i }) => `<li><span class="in-en-revisar__t"><strong>${esc(a.t)}</strong><small>${esc(x.nombre)} · ${esc(x.curso)} · ${fechaSeg(a.f, hoy)}</small></span>${casilla(x, a, i)}</li>`).join("")}</ul></section>` : "";
    const fila = (x) => {
      const pend = x.acuerdos.filter((a) => !a.hecho).length, abierta = st.enVer === x.id;
      const det = abierta ? `<tr class="in-en-det"><td colspan="5">
          <div class="in-en-det__cols"><div><h3>Lo que se conversó</h3><p class="in-en-texto">${x.temas ? esc(x.temas) : '<span class="in-suave">—</span>'}</p>
            ${x.asistentes ? `<p class="in-ayuda">Asistieron: ${esc(x.asistentes)}</p>` : ""}</div>
          <div><h3>Acuerdos</h3>${x.acuerdos.length ? `<ul class="in-en-acuerdos">${x.acuerdos.map((a, i) => `<li><span><strong>${esc(a.t)}</strong>${a.f ? `<small>${a.hecho ? "Se revisaba el " + esc(fechaCorta(a.f)) : fechaSeg(a.f, hoy, true)}</small>` : ""}</span>${casilla(x, a, i)}</li>`).join("")}</ul>` : '<p class="in-ayuda">Sin acuerdos.</p>'}</div></div>
          <p class="in-ayuda">Registrada por ${esc(x.autor)}.</p>
          <div class="in-fila-botones"><button type="button" class="btn btn--suave btn--chico" data-a="en-acta" data-id="${x.id}">Imprimir acta para firmar</button>
            ${x.mio ? (st.enBorrar === x.id ? `<span class="in-pl-seguro">¿Borrar esta entrevista?<button type="button" class="btn btn--peligro btn--chico" data-a="en-borrar-si" data-id="${x.id}">Borrar</button><button type="button" class="btn-texto" data-a="en-borrar-no">No</button></span>`
              : `<button type="button" class="btn-texto" data-a="en-editar" data-id="${x.id}">Cambiar</button><button type="button" class="btn-texto in-texto-suave" data-a="en-borrar" data-id="${x.id}">Borrar</button>`) : ""}</div></td></tr>` : "";
      return `<tr class="in-en-fila${abierta ? " is-abierta" : ""}"><td data-l="Fecha"><strong>${esc(fechaDiaMes(x.fecha))}</strong>${x.hora ? ` <small class="in-suave">${esc(x.hora)}</small>` : ""}</td>
          <td data-l="Estudiante"><strong>${esc(x.nombre)}</strong><small>${esc(x.curso)}</small></td>
          <td data-l="Motivo">${esc(x.motivo)}<small>Con ${esc((CON_EN[x.con] || x.con).toLowerCase())}</small></td>
          <td data-l="Acuerdos">${x.acuerdos.length ? (pend ? `${pend} ${pend === 1 ? "pendiente" : "pendientes"}` : '<span class="in-est in-est--hecha">Cumplidos</span>') : '<span class="in-suave">Sin acuerdos</span>'}</td>
          <td data-l=""><button type="button" class="btn-texto" data-a="en-ver" data-id="${x.id}" aria-expanded="${abierta}">${abierta ? "Cerrar" : "Ver"}</button></td></tr>${det}`;
    };
    const chips = cursos.length > 1 ? `<nav class="in-pares in-en-cursos" aria-label="Curso">${["", ...cursos].map((k) => `<a class="in-par in-par--solo" href="${hashSeg({ v: "entrevistas", k })}"${k === filtro && !r.e ? ' aria-current="true"' : ""}><span class="in-par__c">${esc(k || "Todos los cursos")}</span></a>`).join("")}</nav>` : "";
    c.innerHTML = top + `<div class="in-fila-botones in-ag-barra"><button type="button" class="btn" data-a="en-nueva">+ Registrar entrevista</button></div>` + sinConfirmar + chips
      + (r.e ? `<p class="in-en-filtro">Entrevistas de <strong>${esc(quien || "este estudiante")}</strong> · <a href="${hashSeg({ v: "entrevistas", k: filtro })}">Ver todas</a></p>` : "") + revisar
      + (lista.length ? `<div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas in-en-tabla"><colgroup><col class="in-en-c1"><col><col><col class="in-en-c4"><col class="in-en-c5"></colgroup>
          <thead><tr><th scope="col">Fecha</th><th scope="col">Estudiante</th><th scope="col">Motivo</th><th scope="col">Acuerdos</th><th scope="col"><span class="in-oculto">Ver</span></th></tr></thead>
          <tbody>${lista.map(fila).join("")}</tbody></table></div>`
        : `<p class="vacio">${r.e ? "Aún no hay entrevistas registradas de este estudiante." : `Aún no hay entrevistas registradas${filtro ? " en " + esc(filtro) : ""} este año.`}</p>`);
  }
  function accionEn(a, b) {
    const id = +b.dataset.id, lista = (st.en && st.en.datos && st.en.datos.entrevistas) || [];
    if (a === "en-recargar") { st.en = null; mostrar(); return; }
    if (a === "en-nueva") { const r = ruta(); nuevaEn(r.k, r.e); pintar(); window.scrollTo(0, 0); return; }
    if (a === "en-cancelar") { quitarBorr(st.enForm && st.enForm._k); st.enForm = null; st.msg = null; pintar(); return; }
    if (a === "en-ac-mas") { leerFormEn(); st.enForm.acuerdos.push({ t: "", f: "" }); pintar(); const l = document.querySelectorAll(".in-en-ac [data-ac=t]"); if (l.length) l[l.length - 1].focus(); return; }
    if (a === "en-ac-quitar") { leerFormEn(); st.enForm.acuerdos.splice(+b.dataset.i, 1); if (!st.enForm.acuerdos.length) st.enForm.acuerdos.push({ t: "", f: "" }); pintar(); return; }
    if (a === "en-ver") { st.enVer = st.enVer === id ? null : id; st.enBorrar = null; pintar(); return; }
    if (a === "en-acta") { imprimirActa(id); return; }
    if (a === "en-editar") {
      const x = lista.find((y) => y.id === id); if (!x) return;
      st.enForm = { id: x.id, curso: x.curso, est: x.est || "", nombre: x.nombre, fecha: x.fecha, hora: x.hora, con: x.con, asistentes: x.asistentes, motivo: x.motivo, temas: x.temas, acuerdos: x.acuerdos.length ? x.acuerdos.map((y) => ({ ...y })) : [{ t: "", f: "" }] };
      estudiantesEn(x.curso); st.msg = null; pintar(); window.scrollTo(0, 0); return;
    }
    if (a === "en-borrar") { st.enBorrar = id; pintar(); return; }
    if (a === "en-borrar-no") { st.enBorrar = null; pintar(); return; }
    if (a === "en-borrar-si") {
      trabajar(async () => {
        const j = await conSesion("/curso/entrevistas/borrar", { id });
        quitarDeBorr("en", null, id); st.en.datos = j; st.enBorrar = null; st.enVer = null; st.al = null;
        st.msg = { texto: "Listo: se borró la entrevista.", tipo: "ok" }; pintar();
      });
    }
  }
  async function marcarAcuerdo(id, i, hecho) {
    const x = ((st.en && st.en.datos && st.en.datos.entrevistas) || []).find((y) => y.id === id);
    if (!x || !x.acuerdos[i]) return;
    x.acuerdos[i].hecho = hecho; pintar();
    try { st.en.datos = await conSesion("/curso/entrevistas/acuerdo", { id, i, hecho }); }
    catch (e) { x.acuerdos[i].hecho = !hecho; fallo(e); }
    pintar();
  }

  /* Alertas */
  const NIVEL_AL = { alto: ["Prioridad alta", "Alta"], medio: ["Prioridad media", "Media"], bajo: ["Prioridad baja", "Baja"] };
  const TIPO_AL = { notas: "Notas", asistencia: "Asistencia", conducta: "Conducta" };
  function pintarAlertas(c, r, cab) {
    const top = cab(itemMenu("alertas"), "Alertas", "Los estudiantes de tus cursos con notas bajo 4,0, asistencia bajo 85 % o faltas graves, de más a menos urgente, para actuar a tiempo.");
    if (cargando(st.al)) { c.innerHTML = top + '<p class="vacio">Cargando…</p>'; return; }
    if (st.al.error) { c.innerHTML = top + `<div class="tarjeta"><strong>No se pudieron revisar las alertas.</strong><p>${esc(st.al.error)}</p><button type="button" class="btn btn--suave btn--chico" data-a="al-recargar">Reintentar</button></div>`; return; }
    const D = st.al.datos, todos = D.alumnos || [], cursos = D.cursos || [];
    const filtro = cursos.some((x) => x.curso === r.k) ? r.k : "", lista = todos.filter((x) => !filtro || x.curso === filtro);
    const n = { alto: 0, medio: 0, bajo: 0 }; lista.forEach((x) => { n[x.nivel]++; });
    const cuenta = (k) => todos.filter((x) => !k || x.curso === k).length;
    const chips = cursos.length > 1 ? `<nav class="in-pares in-al-cursos" aria-label="Curso">${[{ curso: "" }, ...cursos].map((x) => `<a class="in-par in-par--solo" href="${hashSeg({ v: "alertas", k: x.curso })}"${x.curso === filtro ? ' aria-current="true"' : ""}><span class="in-par__c">${esc(x.curso || "Todos los cursos")}</span><span class="in-par__n">${cuenta(x.curso)}</span></a>`).join("")}</nav>` : "";
    const res = `<div class="in-al-res" role="group" aria-label="Cuántos hay de cada prioridad">${["alto", "medio", "bajo"].map((k) => `<div class="in-al-res__n in-al-res__n--${k}"><strong>${n[k]}</strong><span>${NIVEL_AL[k][0].toLowerCase()}</span></div>`).join("")}</div>`;
    const seg = (x) => {
      const l = [];
      if (info.entrevistas) l.push(`<small>${x.entrevista ? `Última entrevista: ${esc(fechaCorta(x.entrevista))}` : "Sin entrevistas este año"}</small><a class="btn btn--suave btn--chico" href="${hashSeg({ v: "entrevistas", k: x.curso, e: x.id, f: "nueva" })}">Registrar entrevista</a>`);
      if (info.anotaciones && x.motivos.some((m) => m.tipo === "conducta")) l.push(`<a class="btn-texto" href="${hashSeg({ v: "anotaciones", k: x.curso, e: x.id })}">Ver anotaciones</a>`);
      return l.join("");
    };
    const fila = (x) => `<tr class="in-al-fila in-al-fila--${x.nivel}"><td data-l="Estudiante"><strong>${esc(x.nombre || "Estudiante")}</strong><small>${esc(x.curso)}</small></td>
        <td data-l="Por qué"><ul class="in-al-motivos">${x.motivos.map((m) => `<li><span class="in-al-tipo in-al-tipo--${m.tipo}">${TIPO_AL[m.tipo] || ""}</span>${esc(m.texto)}</li>`).join("")}</ul></td>
        <td data-l="Prioridad"><span class="in-al-nivel in-al-nivel--${x.nivel}">${NIVEL_AL[x.nivel][1]}</span></td>
        ${info.entrevistas || info.anotaciones ? `<td data-l="Seguimiento"><div class="in-al-seg">${seg(x)}</div></td>` : ""}</tr>`;
    const sinWc = cursos.filter((x) => !x.per).map((x) => x.curso), jefe = cursos.filter((x) => x.jefe).map((x) => x.curso);
    const conWc = cursos.filter((x) => x.per && x.t);
    const fuente = `<p class="pie-nota">Notas y asistencia del último resumen de Webclass que subió UTP${conWc.length === 1 ? ` (${conWc[0].per === "t" ? "total anual" : conWc[0].per + "° semestre"}, el ${esc(fechaLarga(conWc[0].t))})` : ""}; notas de la intranet de este semestre; faltas graves y gravísimas de las anotaciones y avisos de Inspectoría de este año.
        ${sinWc.length ? ` Sin resumen de Webclass aún: ${esc(listaY(sinWc))}.` : ""} ${jefe.length ? `Como profesor/a jefe de ${esc(listaY(jefe))} ves todas sus asignaturas y el promedio general; en los demás cursos, solo tus asignaturas.` : "Ves solo tus asignaturas en cada curso."}</p>`;
    c.innerHTML = top + chips + res
      + (lista.length ? `<div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas in-al-tabla"><thead><tr><th scope="col">Estudiante</th><th scope="col">Por qué</th><th scope="col">Prioridad</th>${info.entrevistas || info.anotaciones ? '<th scope="col">Seguimiento</th>' : ""}</tr></thead>
          <tbody>${lista.map(fila).join("")}</tbody></table></div>`
        : `<div class="tarjeta"><strong>${filtro ? `Nadie de ${esc(filtro)} tiene alertas por ahora.` : "Ningún estudiante de tus cursos tiene alertas por ahora."}</strong></div>`)
      + `<details class="in-al-como"><summary>¿Cómo se ordena?</summary><p class="in-ayuda">Suma puntos: promedio general bajo 4,0 (3), cada asignatura bajo 4,0 (1 a 3), asistencia bajo 85 % (2) o bajo 75 % (3), faltas graves (1 o 2) o gravísimas (3). Con 5 o más es prioridad alta; con 3 o 4, media; si no, baja.</p></details>`
      + fuente;
  }

  async function cargarVistaSeg(r) {
    if (r.vista === "alertas" && !(st.al && (st.al.datos || st.al.error))) { pintar(); await cargarDe("al", "/curso/alertas"); }
    if (r.vista === "entrevistas") {
      if (r.f === "nueva") {
        nuevaEn(r.k, r.e);
        history.replaceState(null, "", hashSeg({ v: "entrevistas", k: r.k }));
        hashAntes = location.hash;
      }
      if (!(st.en && (st.en.datos || st.en.error))) { pintar(); await cargarDe("en", "/curso/entrevistas"); }
    }
    if (r.vista === "informes") {
      const pares = paresInf(), k = pares.includes(r.k) ? r.k : pares[0];
      const pide = [];
      if (k) pide.push(cargarInf(partesCA(k)[0]));
      if (info.clases && !(st.cl && st.cl.datos)) pide.push(cargarDe("cl", "/curso/clases"));
      if (info.clases && !(st.av && st.av.datos)) pide.push(cargarDe("av", "/curso/avance").then(() => { const A = st.av && st.av.datos; if (A && Array.isArray(A.items)) { const I = {}; A.items.forEach((x) => { I[claveCA(x.curso, x.asig)] = x; }); A.items = I; } }));
      if (pide.length) { pintar(); await Promise.all(pide); }
    }
  }
  function accionSeg(a, b) {
    if (a === "inf-imprimir") { imprimirCon("in-imprimiendo-inf"); return; }
    if (a === "inf-xls") { excelInforme(); return; }
    if (a === "inf-recargar") { if (st.inf) delete st.inf[b.dataset.c]; mostrar(); return; }
    if (a === "al-recargar") { st.al = null; mostrar(); return; }
    if (a.startsWith("en-")) accionEn(a, b);
  }
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (!t || !caja() || !caja().contains(t)) return;
    if (t.matches && t.matches("input[data-hecho-ac]")) { marcarAcuerdo(+t.dataset.id, +t.dataset.i, t.checked); return; }
    if (t.form && t.form.id === "inEnForm" && t.name === "curso") { leerFormEn(); st.enForm.est = ""; estudiantesEn(st.enForm.curso); pintar(); const f = $("inEnForm"); if (f) f.elements.curso.focus(); }
  });

  /* ---------- Banco de materiales (interruptor «Banco de materiales»): las guías, lecturas y presentaciones que hacen los
     profesores. Todos buscan, filtran y descargan el banco completo; cada uno cambia o borra solo lo suyo. Los datos se
     revisan primero y el archivo sube después, solo, con un aviso de cuánto falta; queda en el Google Drive del colegio y se
     baja con un enlace que dura pocos minutos. «Revisar materiales» es el panel de UTP y dirección (base/materiales.js). ---------- */
  const MAT = window.MATERIALES, MAT_GENERAL = "General", MAT_MAX = 20 * 1024 * 1024;
  const MAT_EXT = ["pdf", "doc", "docx", "ppt", "pptx", "pps", "ppsx", "xls", "xlsx", "odt", "odp", "ods", "jpg", "jpeg", "png"];
  const esDirectivo = () => !!(info && (info.admin || info.directivo));
  const filtrosMat = () => ({ buscar: "", curso: "", asignatura: "", tipo: "" });
  let matTurno = 0, matReloj = 0;
  async function cargarMat(mas) {
    const M = (st.mat = st.mat || { q: filtrosMat(), D: null, lista: [], error: "" }), n = ++matTurno;
    try {
      const j = await conSesion("/curso/materiales", { ...M.q, mios: ruta().m === "mios", pagina: mas && M.D ? M.D.pagina + 1 : 0 });
      if (n !== matTurno) return;
      M.lista = mas ? [...M.lista, ...j.materiales.filter((x) => !M.lista.some((y) => y.id === x.id))] : j.materiales;
      M.D = j; M.error = "";
    } catch (e) {
      if (n !== matTurno) return;
      if (e && (e.salir || e.apagada)) { fallo(e); return; }
      M.error = errorTxt((e && e.message) || "error");
    }
  }
  function htmlMat(m) {
    const vistas = m.mio && info.materialesFam && !m.soloProfes && m.vistas ? ` · abierto ${plural(m.vistas, "vez", "veces")} en la app` : "";
    return `<li class="tarjeta mat-carta${m.oculto ? " is-oculto" : ""}">
        <p class="mat-chips">${MAT.chipTipo(m.tipo)}${m.soloProfes ? MAT.chip("profes", "Solo profesores") : ""}${m.mio ? MAT.chip("tuyo", "Tuyo") : ""}${m.oculto ? MAT.chip("oculto", "Escondido") : ""}</p>
        <h2>${esc(m.titulo)}</h2>
        <p><strong>${esc(m.asignatura)}</strong> · <span title="${esc(m.cursos.join(", "))}">${esc(MAT.cursosTxt(m.cursos, ordenHorarios().length))}</span></p>
        ${m.descripcion ? `<p class="mat-desc">${esc(m.descripcion)}</p>` : ""}
        <p class="mat-quien">${esc(m.autor)} · ${esc(fechaLarga(m.t))}${vistas}</p>
        ${m.oculto ? '<p class="mat-nota">El equipo directivo escondió este material: por ahora lo ves solo tú. Si tienes dudas, conversa con ellos.</p>' : ""}
        <div class="in-fila-botones mat-botones">${st.matBorrar === m.id
          ? `<span class="in-pl-seguro">¿Borrar este material?${m.enlace ? "" : " Se borra también el archivo."}<button type="button" class="btn btn--peligro btn--chico" data-a="mat-borrar-si" data-id="${esc(m.id)}">Borrar</button><button type="button" class="btn-texto" data-a="mat-borrar-no">No</button></span>`
          : MAT.boton(m, 'data-a="mat-bajar"') + (m.mio ? `<button type="button" class="btn btn--suave btn--chico" data-a="mat-editar" data-id="${esc(m.id)}">Editar<span class="in-oculto"> ${esc(m.titulo)}</span></button><button type="button" class="btn-texto" data-a="mat-borrar" data-id="${esc(m.id)}">Borrar<span class="in-oculto"> ${esc(m.titulo)}</span></button>` : "")}</div></li>`;
  }
  function htmlListaMat() {
    const M = st.mat, D = M.D, mios = ruta().m === "mios", hay = mios ? D.mios : D.todo;
    if (M.error) return `<div class="tarjeta"><strong>No se pudo cargar el banco.</strong><p>${esc(M.error)}</p><button type="button" class="btn btn--suave btn--chico" data-a="mat-recargar">Reintentar</button></div>`;
    if (!hay) return `<div class="tarjeta mat-vacio"><strong>${mios ? "Aún no has subido materiales." : "El banco está vacío."}</strong><p>${mios ? "Lo que subas queda aquí para cambiarlo o borrarlo cuando quieras." : "Sube el primero: una guía, una lectura, una presentación o un enlace que te haya servido."}</p></div>`;
    return `<p class="mat-cuantos" role="status">${plural(D.total, "material", "materiales")}${MAT.conFiltros(M.q) ? ` de ${hay} · <button type="button" class="btn-texto" data-a="mat-limpiar">Quitar los filtros</button>` : ""}</p>`
      + (M.lista.length ? `<ul class="mat-lista">${M.lista.map(htmlMat).join("")}</ul>` : '<p class="vacio">No hay materiales con esos filtros.</p>')
      + (D.mas ? '<button type="button" class="btn btn--suave mat-mas" data-a="mat-mas">Ver más</button>' : "");
  }
  const pintarListaMat = () => { const z = $("inMatLista"); if (z && st.mat && st.mat.D) z.innerHTML = htmlListaMat(); };
  function pintarMateriales(c, r, cab) {
    const top = cab(itemMenu("materiales"), "Banco de materiales", "Las guías, lecturas y presentaciones que hacen los profesores del colegio. Sube las tuyas y usa las de tus colegas.");
    if (st.matForm) { c.innerHTML = top + htmlFormMat(); const f = $("inMatForm"); f.addEventListener("submit", (e) => { e.preventDefault(); guardarMat(); }); return; }
    const M = st.mat;
    if (!M || (!M.D && !M.error)) { c.innerHTML = top + '<p class="vacio">Cargando…</p>'; return; }
    if (!M.D) { c.innerHTML = top + `<div class="tarjeta"><strong>No se pudo cargar el banco.</strong><p>${esc(M.error)}</p><button type="button" class="btn btn--suave btn--chico" data-a="mat-recargar">Reintentar</button></div>`; return; }
    const D = M.D, mios = r.m === "mios";
    const pes = (v, t, n) => `<button type="button" role="tab" aria-selected="${mios === !!v}" data-a="mat-ver" data-m="${v}">${t} <span class="in-tab-n">${n}</span></button>`;
    c.innerHTML = top + `<p class="in-ayuda">${info.materialesFam ? "Lo que subes lo ven también los estudiantes y apoderados de los cursos que marques, en la app (salvo lo que marques «Solo para profesores»)." : "Por ahora los materiales los ven solo los profesores del colegio."}</p>
      ${D.quedan ? `<button type="button" class="btn btn--grande" data-a="mat-nuevo">+ Subir material</button>${D.quedan <= 5 ? `<p class="in-ayuda">Hoy puedes subir ${plural(D.quedan, "material", "materiales")} más.</p>` : ""}` : '<p class="insp__msg insp__msg--ok">Hoy ya subiste 40 materiales, que es el máximo por día. ¡Gracias! Mañana puedes seguir.</p>'}
      <div class="mc__pestanas mat-pestanas" role="tablist" aria-label="Qué materiales ver">${pes("", "Todo el banco", D.todo)}${pes("mios", "Mis materiales", D.mios)}</div>
      ${D.todo ? MAT.filtros(M.q, ordenHorarios(), D.asignaturas) : ""}
      <div id="inMatLista" class="mat-zona">${htmlListaMat()}</div>`;
  }

  /* El formulario: qué se comparte (archivo o enlace), los datos y para qué cursos sirve */
  // Asignaturas de los cursos marcados: primero las que hace el profesor en ellos
  function asigsMat(g) {
    const hay = new Set(g.cursos.flatMap(asigsCurso)), orden = (l) => [...l].sort((a, b) => a.localeCompare(b, "es"));
    if (g.antes && g.antes.asignatura !== MAT_GENERAL) hay.add(g.antes.asignatura);
    hay.delete(MAT_GENERAL);
    const mias = new Set(info.cursos.filter((x) => g.cursos.includes(x.curso)).flatMap((x) => (x.asigs || []).filter((a) => hay.has(a))));
    return { mias: orden(mias), otras: orden([...hay].filter((a) => !mias.has(a))) };
  }
  function opcionesAsigMat(g) {
    const { mias, otras } = asigsMat(g), op = (a, t) => `<option value="${esc(a)}"${a === g.asignatura ? " selected" : ""}>${esc(t || a)}</option>`;
    if (!g.cursos.length) return '<option value="">Elige primero los cursos</option>';
    const general = op(MAT_GENERAL, "General (no es de una asignatura)");
    return `<option value="">Elige la asignatura</option>` + (mias.length ? `<optgroup label="Las que haces">${mias.map((a) => op(a)).join("")}</optgroup><optgroup label="Otras">${otras.map((a) => op(a)).join("")}${general}</optgroup>` : otras.map((a) => op(a)).join("") + general);
  }
  // Si la asignatura elegida no está en los cursos marcados se quita; si el profesor hace una sola, queda elegida
  function ajustarAsigMat(g) {
    const { mias, otras } = asigsMat(g);
    if (g.asignatura && g.asignatura !== MAT_GENERAL && ![...mias, ...otras].includes(g.asignatura)) g.asignatura = "";
    if (!g.asignatura && g.cursos.length && mias.length === 1) g.asignatura = mias[0];
  }
  function nuevoMat() {
    const mios = ordenarCursos(info.cursos).map((x) => x.curso);
    st.matForm = { id: "", titulo: "", tipo: "", asignatura: "", cursos: mios.length === 1 ? mios : [], descripcion: "", soloProfes: false, modo: st.mat && st.mat.D && !st.mat.D.archivos ? "enlace" : "archivo", enlace: "" };
    ajustarAsigMat(st.matForm); st.matArchivo = null; st.matBorrar = ""; st.msg = null;
  }
  function editarMat(m) {
    st.matForm = { id: m.id, titulo: m.titulo, tipo: m.tipo, asignatura: m.asignatura, cursos: [...m.cursos], descripcion: m.descripcion, soloProfes: m.soloProfes, modo: m.enlace ? "enlace" : "archivo", enlace: m.enlace, antes: { titulo: m.titulo, asignatura: m.asignatura, cursos: [...m.cursos], archivo: m.archivo, ext: m.ext, bytes: m.bytes } };
    st.matArchivo = null; st.matBorrar = ""; st.msg = null;
  }
  function leerFormMat() {
    const f = $("inMatForm"), g = st.matForm; if (!f || !g) return;
    const fd = new FormData(f);
    ["titulo", "asignatura", "descripcion"].forEach((k) => { g[k] = String(fd.get(k) || ""); });
    if (fd.has("enlace")) g.enlace = String(fd.get("enlace")).trim();
    if (fd.has("modo")) g.modo = String(fd.get("modo"));
    g.tipo = String(fd.get("tipo") || ""); g.soloProfes = fd.has("soloProfes"); g.cursos = fd.getAll("cursos").map(String);
  }
  const htmlArchivoMat = (g) => { const a = st.matArchivo, x = g.antes;
    return `<div class="mat-soltar${a ? " con-archivo" : ""}">${MICO.subir}<span class="mat-soltar__t">${a ? `<strong>${esc(a.name)}</strong><small>${esc(MAT.quePesa({ ext: extDe(a.name), bytes: a.size }))} · toca para elegir otro</small>`
      : x ? `<strong>Cambiar el archivo (opcional)</strong><small>El de ahora: ${esc(x.archivo || x.titulo)} (${esc(MAT.quePesa(x))})</small>` : '<strong>Elige el archivo<span class="mat-arrastra"> o arrástralo aquí</span></strong><small>PDF, Word, PowerPoint, Excel, OpenDocument, JPG o PNG, hasta 20 MB</small>'}</span>
      <input type="file" id="inMatArchivo" aria-label="${x ? "Cambiar el archivo" : "Elegir el archivo"}" accept="${MAT_EXT.map((e) => "." + e).join(",")}"></div>`; };
  function htmlFormMat() {
    const g = st.matForm, D = (st.mat && st.mat.D) || {}, todos = ordenHorarios(), mios = ordenarCursos(info.cursos).map((x) => x.curso).filter((c) => todos.includes(c));
    const viejos = g.cursos.filter((c) => !todos.includes(c)), otros = [...todos.filter((c) => !mios.includes(c)), ...viejos];
    const curso = (c) => `<label class="in-opcion"><input type="checkbox" name="cursos" value="${esc(c)}"${g.cursos.includes(c) ? " checked" : ""}><span>${esc(c)}</span></label>`;
    const radio = (n, v, t, si, off) => `<label class="in-en-op"><input type="radio" name="${n}" value="${v}"${si ? " checked" : ""}${off ? " disabled" : ""}><span>${t}</span></label>`;
    return `<form class="tarjeta in-en-form mat-form" id="inMatForm" novalidate>
        <h2>${g.id ? "Editar el material" : "Subir un material"}</h2>
        ${g.id ? "" : `<fieldset class="in-en-con"><legend>¿Qué vas a compartir?</legend>${radio("modo", "archivo", "Un archivo", g.modo === "archivo", D.archivos === false)}${radio("modo", "enlace", "Un enlace", g.modo === "enlace")}
          ${D.archivos === false ? '<p class="in-ayuda">Por ahora no se pueden subir archivos: falta que la administración conecte el Google Drive del colegio. Los enlaces sí.</p>' : ""}</fieldset>`}
        <div id="inMatQue">${g.modo === "enlace" ? `<label class="campo"><span>Enlace</span><input name="enlace" type="url" inputmode="url" maxlength="500" autocomplete="off" value="${esc(g.enlace)}" placeholder="https://www.youtube.com/…"><small>De YouTube, Google Drive u otra página. Si es de Drive, revisa que se pueda abrir con el enlace.</small></label>` : htmlArchivoMat(g)}</div>
        <label class="campo"><span>Título</span><input name="titulo" maxlength="120" value="${esc(g.titulo)}" placeholder="Ej.: Guía de comprensión lectora: el cuento" autocomplete="off"></label>
        <fieldset class="in-en-con"><legend>Tipo</legend>${Object.entries(MAT.TIPOS).map(([k, t]) => radio("tipo", k, t, g.tipo === k)).join("")}</fieldset>
        <fieldset class="mat-cursos"><legend>¿Para qué cursos sirve?</legend>
          ${mios.length ? `<div class="in-opciones">${mios.map(curso).join("")}</div>` : ""}
          ${otros.length ? `<details class="mat-otros"${!mios.length || otros.some((c) => g.cursos.includes(c)) ? " open" : ""}><summary>${mios.length ? "Otros cursos del colegio" : "Cursos del colegio"}</summary><div class="in-opciones">${otros.map(curso).join("")}</div></details>` : ""}
          ${todos.length > 3 ? '<button type="button" class="btn-texto mat-todos" data-a="mat-todos">Marcar todos los cursos</button>' : ""}</fieldset>
        <label class="campo mat-asig"><span>Asignatura</span><select name="asignatura" id="inMatAsig"${g.cursos.length ? "" : " disabled"}>${opcionesAsigMat(g)}</select></label>
        <label class="campo"><span>Descripción (opcional)</span><textarea name="descripcion" maxlength="600" rows="3" placeholder="De qué trata, para qué unidad u OA sirve, cómo usarla…">${esc(g.descripcion)}</textarea></label>
        <label class="casilla mat-solo"><input type="checkbox" name="soloProfes"${g.soloProfes ? " checked" : ""}><span><strong>Solo para profesores</strong><small>Para pautas, solucionarios y material de apoyo docente. Los estudiantes y apoderados no lo ven.</small></span></label>
        <p class="in-ayuda">No subas archivos con datos de estudiantes (listas, notas, informes) y comparte solo lo que hiciste tú o que se puede compartir.</p>
        <div id="inMatAviso" role="alert"></div>
        <div id="inMatSube" class="mat-sube" role="status" hidden></div>
        <div class="in-fila-botones"><button type="submit" class="btn">${g.id ? "Guardar cambios" : "Subir al banco"}</button><button type="button" class="btn btn--suave" data-a="mat-cancelar">Cancelar</button></div>
      </form>`;
  }
  const extDe = (n) => ((/\.([a-z0-9]{2,5})$/i.exec(String(n || "").trim()) || [])[1] || "").toLowerCase();
  // El aviso va junto al botón (el formulario es largo) y se enfoca lo que falta
  function avisoMat(texto, campo) {
    const a = $("inMatAviso"), f = $("inMatForm"); if (a) a.innerHTML = texto ? `<p class="insp__msg insp__msg--error">${esc(texto)}</p>` : "";
    const x = texto && f && campo && (campo === "archivo" ? $("inMatArchivo") : f.querySelector(`[name="${campo}"]`)); if (x) { x.focus({ preventScroll: true }); x.scrollIntoView({ block: "center" }); }
  }
  // Lo mismo que revisa el servidor, antes de gastar internet: el tipo, el peso y que por dentro sea lo que dice su nombre
  async function revisarArchivoMat(a) {
    const ext = extDe(a.name);
    if (!MAT_EXT.includes(ext)) return "Ese tipo de archivo no se puede subir. Sirven PDF, Word, PowerPoint, Excel, OpenDocument, JPG y PNG.";
    if (a.size > MAT_MAX) return `Ese archivo pesa ${MAT.peso(a.size)} y el máximo es 20 MB. Achícalo (por ejemplo, guárdalo como PDF) o compártelo con un enlace.`;
    if (!a.size) return "Ese archivo está vacío.";
    let b;
    try { b = new Uint8Array(await a.slice(0, 1024).arrayBuffer()); } catch (e) { return "No pude leer el archivo: quizás lo cambiaste o lo moviste después de elegirlo. Elígelo de nuevo."; }
    const h = [...b.slice(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join("");
    const bien = ext === "pdf" ? String.fromCharCode(...b).includes("%PDF-") : ext === "png" ? h === "89504e470d0a1a0a" : /^jpe?g$/.test(ext) ? h.startsWith("ffd8ff") : h.startsWith("504b0304") || h === "d0cf11e0a1b11ae1" || (ext === "doc" && h.startsWith("7b5c727466"));
    return bien ? "" : `Ese archivo no es de verdad un .${ext}, o está dañado. Ábrelo en tu computador, guárdalo de nuevo e inténtalo otra vez.`;
  }
  async function elegirArchivoMat(a) {
    if (!a) return;
    leerFormMat();
    const g = st.matForm, mal = await revisarArchivoMat(a);
    if (st.matForm !== g) return;
    if (!mal) {
      st.matArchivo = a; g._b = 1;
      // Se adelanta lo que se puede saber: el título (del nombre del archivo) y, en una presentación, el tipo
      if (!g.titulo.trim()) g.titulo = a.name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
      if (!g.tipo && /^(pp|odp)/.test(extDe(a.name))) g.tipo = "presentacion";
      const f = $("inMatForm"); f.elements.titulo.value = g.titulo; const t = g.tipo && f.querySelector(`[name="tipo"][value="${g.tipo}"]`); if (t) t.checked = true;
    }
    $("inMatQue").innerHTML = htmlArchivoMat(g); $("inMatArchivo").focus({ preventScroll: true }); avisoMat(mal);
  }
  // x: el pedido (para poder cancelarlo) · corte: qué decir si se corta la conexión
  const subirA = (ruta, x, boleto, a, avance, corte) => new Promise((ok, mal) => {
    x.open("POST", servidor() + ruta);
    Object.entries({ Authorization: "Sesion " + sesion, "X-Boleto": boleto, "Content-Type": "application/octet-stream" }).forEach(([k, v]) => x.setRequestHeader(k, v));
    x.upload.onprogress = (e) => { if (e.lengthComputable) avance(Math.min(99, Math.floor((e.loaded / e.total) * 100))); };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch (e) { /* no era JSON */ } if (x.status === 200) { ok(j); return; } mal(Object.assign(new Error(j.error || "No se pudo subir el archivo. Inténtalo de nuevo."), { salir: !!j.salir, apagada: !!j.apagada, datos: j })); };
    x.onerror = () => mal(new Error(corte));
    x.onabort = () => mal(Object.assign(new Error("Cancelaste la subida."), { cancelada: true }));
    x.send(a);
  });
  const subirArchivoMat = (boleto, a, avance) => subirA("/curso/materiales/subir", (st.matSube = new XMLHttpRequest()), boleto, a, avance, "Se cortó la conexión mientras subía el archivo. Toca «Subir al banco» para intentarlo de nuevo.");
  async function guardarMat() {
    if (st.ocupado) return;
    leerFormMat(); avisoMat("");
    const g = st.matForm, a = g.modo === "archivo" ? st.matArchivo : null;
    if (g.modo === "archivo" && !a && !g.id) return avisoMat("Elige el archivo que quieres compartir.", "archivo");
    if (g.modo === "enlace" && !/^https:\/\/\S+\.\S+$/i.test(g.enlace)) return avisoMat(g.enlace ? "Revisa el enlace: tiene que partir con https://" : "Pega el enlace que quieres compartir.", "enlace");
    if (g.titulo.trim().length < 3) return avisoMat("Escribe el título del material.", "titulo");
    if (!g.tipo) return avisoMat("Elige el tipo de material.", "tipo");
    if (!g.cursos.length) return avisoMat("Elige al menos un curso.", "cursos");
    if (!g.asignatura) return avisoMat("Elige la asignatura.", "asignatura");
    const cuerpo = { id: g.id || undefined, titulo: g.titulo, tipo: g.tipo, asignatura: g.asignatura, cursos: g.cursos, descripcion: g.descripcion, soloProfes: g.soloProfes, ...(g.modo === "enlace" ? { enlace: g.enlace } : a ? { archivo: { nombre: a.name, bytes: a.size } } : {}) };
    await trabajar(async () => {
      try {
        if (a) { const mal = await revisarArchivoMat(a); if (mal) { avisoMat(mal, "archivo"); return; } }
        // Si se cortó justo al final, se sigue con el mismo boleto: así nunca queda dos veces
        const clave = JSON.stringify([cuerpo, a && a.lastModified]);
        let j = g._boleto && g._boleto.clave === clave && Date.now() - g._boleto.t < 25 * 60e3 ? { boleto: g._boleto.boleto } : await conSesion("/curso/materiales/guardar", cuerpo);
        if (j.boleto) {
          g._boleto = { clave, boleto: j.boleto, t: Date.now() };
          const z = $("inMatSube"), pon = (n) => { if (z) { z.querySelector("progress").value = n; z.querySelector("strong").textContent = n < 99 ? `Subiendo el archivo… ${n} %` : "Guardando en el Google Drive del colegio…"; } };
          if (z) { z.innerHTML = '<strong>Subiendo el archivo…</strong><progress max="100" value="0"></progress><p class="in-ayuda">No cierres esta página hasta que termine.</p><button type="button" class="btn-texto">Cancelar la subida</button>'; z.hidden = false; z.querySelector("button").addEventListener("click", () => { if (st.matSube) st.matSube.abort(); }); z.scrollIntoView({ block: "nearest" }); }
          try { j = await subirArchivoMat(j.boleto, a, pon); } finally { st.matSube = null; if (z) z.hidden = true; }
        }
      } catch (e) {
        if (e && (e.salir || e.apagada)) throw e;
        avisoMat(errorTxt((e && e.message) || "Algo falló. Inténtalo de nuevo.")); return;
      }
      quitarDeBorr("mat", null, g.id, g._k); st.matForm = null; st.matArchivo = null;
      st.msg = { texto: g.id ? "Listo: se guardaron los cambios." : "Listo: tu material ya está en el banco. ¡Gracias por compartirlo!", tipo: "ok" };
      if (!g.id) { if (st.mat) st.mat.q = filtrosMat(); if (ruta().m) { history.replaceState(null, "", "#v=materiales"); hashAntes = location.hash; } }
      await cargarMat(); pintar(); window.scrollTo(0, 0);
    });
  }
  function accionMat(a, b) {
    const id = b.dataset.id, m = ((st.mat && st.mat.lista) || []).find((x) => x.id === id);
    if (a === "mat-recargar") { trabajar(async () => { await cargarMat(); pintar(); }); return; }
    if (a === "mat-ver") { st.matBorrar = ""; location.hash = hashSeg({ v: "materiales", m: b.dataset.m }); return; }
    if (a === "mat-nuevo") { nuevoMat(); pintar(); window.scrollTo(0, 0); return; }
    if (a === "mat-cancelar") { quitarBorr(st.matForm && st.matForm._k); st.matForm = null; st.matArchivo = null; st.msg = null; pintar(); window.scrollTo(0, 0); return; }
    if (a === "mat-limpiar") { st.mat.q = filtrosMat(); trabajar(async () => { await cargarMat(); pintar(); }); return; }
    if (a === "mat-mas") { trabajar(async () => { await cargarMat(true); pintarListaMat(); }); return; }
    if (a === "mat-todos") { const f = $("inMatForm"), l = [...f.querySelectorAll('[name="cursos"]')], si = l.some((x) => !x.checked); l.forEach((x) => { x.checked = si; }); const o = f.querySelector(".mat-otros"); if (o && si) o.open = true; b.textContent = si ? "Desmarcar todos los cursos" : "Marcar todos los cursos"; cambioCursosMat(); st.matForm._b = 1; return; }
    if (a === "mat-borrar") { st.matBorrar = id; pintarListaMat(); const s = caja().querySelector('[data-a="mat-borrar-si"]'); if (s) s.focus(); return; }
    if (a === "mat-borrar-no") { st.matBorrar = ""; pintarListaMat(); return; }
    if (!m) return;
    if (a === "mat-bajar") { trabajar(async () => { location.href = (await conSesion("/curso/materiales/archivo", { id })).url; }); return; }
    if (a === "mat-editar") { editarMat(m); pintar(); window.scrollTo(0, 0); return; }
    if (a === "mat-borrar-si") trabajar(async () => { await conSesion("/curso/materiales/borrar", { id }); quitarDeBorr("mat", null, id); st.matBorrar = ""; await cargarMat(); st.msg = { texto: `Listo: se borró «${m.titulo}».`, tipo: "ok" }; pintar(); });
  }
  function cambioCursosMat() {
    leerFormMat(); const g = st.matForm; ajustarAsigMat(g);
    const s = $("inMatAsig"); if (s) { s.disabled = !g.cursos.length; s.innerHTML = opcionesAsigMat(g); }
  }
  const buscarMat = () => cargarMat().then(pintarListaMat);
  ["input", "change"].forEach((tipo) => document.addEventListener(tipo, (e) => {
    const t = e.target, r = ruta(); if (!t || !caja() || !caja().contains(t) || r.curso || r.vista !== "materiales") return;
    if (st.matForm && t.form && t.form.id === "inMatForm") {
      if (t.id !== "inMatArchivo" && $("inMatAviso").firstChild) $("inMatAviso").innerHTML = ""; // ya lo está arreglando
      if (tipo === "change" && t.id === "inMatArchivo") { elegirArchivoMat(t.files && t.files[0]); return; }
      if (tipo === "change" && t.name === "cursos") { cambioCursosMat(); return; }
      if (tipo === "change" && t.name === "modo") { leerFormMat(); avisoMat(""); pintar(); const x = $("inMatForm").querySelector('[name="modo"]:checked'); if (x) x.focus(); return; }
      if (tipo === "change" && t.name === "enlace" && /youtu\.?be|vimeo/i.test(t.value) && !$("inMatForm").querySelector('[name="tipo"]:checked')) $("inMatForm").querySelector('[name="tipo"][value="video"]').checked = true;
      return;
    }
    const k = t.dataset && t.dataset.mf; if (!k || !st.mat || (tipo === "input" && k !== "buscar") || st.mat.q[k] === t.value) return;
    st.mat.q[k] = t.value; st.matBorrar = ""; clearTimeout(matReloj);
    if (tipo === "input") matReloj = setTimeout(buscarMat, 300); else buscarMat();
  }));
  // «Revisar materiales»: el panel de UTP y dirección
  function pintarPanelMat(c, cab) {
    c.innerHTML = cab(itemMenu("materiales-panel"), "Revisar materiales", "Todo lo que han subido los profesores: puedes descargarlo, esconderlo o borrarlo, y ver cuánto ha subido cada uno.")
      + (info.materialesFam ? "" : '<p class="in-ayuda">Las familias todavía no ven el banco en la app: eso se enciende en la administración del colegio.</p>') + '<div id="inMatPanel"></div>';
    st.matPanel = st.matPanel || MAT.panel({ pedir: conSesion, cursos: ordenHorarios, fallo: (e) => { if (e && (e.salir || e.apagada)) { fallo(e); return true; } return false; } });
    st.matPanel.montar($("inMatPanel"));
  }

  /* ---------- Noticias con diseño (interruptor «Noticias con diseño») ----------
     Los profesores escriben y la dirección publica: en la app, en la página pública o como imagen para Instagram y el mural.
     Las pantallas están en editor-noticias.js y el dibujo de los diez diseños en base/noticias.js; se bajan recién al entrar. */
  const URL_NOT = [["../base/noticias.js?v=2", "NOTICIAS"], ["editor-noticias.js?v=1", "EDITOR_NOTICIAS"]].map(([u, k]) => [new URL(u, (document.currentScript && document.currentScript.src) || location.href).href, k]);
  async function traerNoticias() {
    if (st.not) return;
    st.notError = "";
    try {
      for (const [src, k] of URL_NOT) {
        if (!window[k]) await new Promise((ok, mal) => { const sc = document.createElement("script"); sc.src = src; sc.onload = () => (window[k] ? ok() : mal(new Error("sin noticias"))); sc.onerror = () => { sc.remove(); mal(new Error("sin noticias")); }; document.head.append(sc); });
      }
      if (st.paso === "listo" && !st.not) st.not = window.EDITOR_NOTICIAS.crear({
        pedir: conSesion, base: servidor(), cursos: ordenHorarios, lugar: ruta, colegio: () => ({ nombre: nombreColegio(), color: sitio && sitio.color, logo: sitio && sitio.logo }),
        subir: (boleto, blob, avance) => subirA("/curso/noticias/subir", new XMLHttpRequest(), boleto, blob, avance, "Se cortó la conexión mientras subía la foto. Lo escrito quedó guardado: inténtalo de nuevo."),
        fallo: (e) => { if (e && (e.salir || e.apagada)) { fallo(e); return true; } return false; },
        ir: (k, m, reemplaza) => { const x = "#" + new URLSearchParams(Object.entries({ v: "noticias", k, m }).filter(([, v]) => v)); if (reemplaza) { history.replaceState(null, "", x); hashAntes = x; } else if (location.hash === x) mostrar(); else location.hash = x; },
        contar: (n) => { info.noticiasN = n; pintarMenu(); }, guardada: (id, k) => quitarDeBorr("not", null, id, k),
      });
    } catch (e) { st.notError = "No se pudo cargar esta parte. Revisa tu conexión e inténtalo de nuevo."; }
  }
  function pintarNoticias(c, cab) {
    document.body.classList.add("en-noticias");
    const lista = !ruta().k;
    c.innerHTML = cab(itemMenu("noticias"), st.not ? st.not.titulo() : "Noticias", !lista ? "" : esDirectivo() ? "Escribe, revisa y publica lo que pasa en el colegio. Cada noticia sale con el nombre, el color y el logo del colegio." : "Cuenta lo que pasa en tus cursos. La dirección la revisa y la publica.") + '<div id="inNot"></div>';
    if (st.not) st.not.montar($("inNot"));
    else $("inNot").innerHTML = st.notError ? `<div class="tarjeta"><strong>${esc(st.notError)}</strong><div class="in-fila-botones"><button type="button" class="btn btn--suave btn--chico" data-a="not-reintentar">Reintentar</button></div></div>` : '<p class="vacio">Cargando…</p>';
  }
  // Para el menú y el inicio: lo que espera a esta persona (por revisar, si es de la dirección, y las que le devolvieron)
  const porVerNot = () => { const n = (info && info.noticiasN) || {}; return (esDirectivo() ? n.revisar || 0 : 0) + (n.devueltas || 0); };
  function htmlNotInicio() {
    const n = info.noticias && info.noticiasN; if (!n) return "";
    const l = [esDirectivo() && n.revisar ? [n.revisar === 1 ? "Hay una noticia por revisar" : `Hay ${n.revisar} noticias por revisar`, "revisar", "Revisar"] : null, n.devueltas ? [n.devueltas === 1 ? "Te devolvieron una noticia con un comentario" : `Te devolvieron ${n.devueltas} noticias con comentarios`, "mias", "Ver"] : null].filter(Boolean);
    return l.map(([t, m, b]) => `<div class="tarjeta in-not-aviso">${MICO.noticia}<strong>${t}</strong><a class="btn btn--suave btn--chico" href="#v=noticias&amp;m=${m}">${b}</a></div>`).join("");
  }
  // Desde la agenda: una salida parte como ficha práctica y lo demás como «Guarda la fecha», con todos los cursos que van
  function noticiaDeFecha(f) {
    const juntas = ((st.fe && st.fe.datos && st.fe.datos.fechas) || []).filter((x) => x.fecha === f.fecha && x.tipo === f.tipo && x.titulo === f.titulo), cursos = ordenarCursos(juntas.map((x) => ({ curso: x.curso }))).map((x) => x.curso), salida = f.tipo === "salida";
    const dia = fechaDiaMes(f.fecha).replace(/^./, (x) => x.toLowerCase());
    const nueva = { diseno: salida ? "ficha" : "fecha", cursos, para: "cursos", texto: f.descripcion || "", datos: salida ? { etiqueta: "Salida pedagógica", titulo: f.titulo, filas: [`Cuándo: ${dia}${f.fin ? ` al ${fechaCorta(f.fin)}` : ""}`, f.hora ? `Hora: ${f.hora}` : "", cursos.length ? `${cursos.length > 1 ? "Cursos" : "Curso"}: ${listaY(cursos)}` : ""].filter(Boolean).join("\n") } : { titulo: f.titulo, dia: f.fecha, hora: f.hora || "" } };
    trabajar(async () => { await traerNoticias(); if (!st.not) { mensaje(st.notError); return; } st.not.nueva(nueva); });
  }

  /* ---------- Anotaciones (interruptor «Anotaciones en la intranet docente»): el curso, el estudiante y la falta del
     reglamento del colegio en botones (leves, graves, gravísimas). Las leves quedan anotadas al tocarlas (se pueden deshacer
     el mismo día); las graves y gravísimas piden confirmar y le llegan por correo a quien el colegio eligió. ---------- */
  const ANOT_ASIG = "idoc-intranet-anot-asig";
  const G_ANOT = { leve: ["Leve", "Leves", "Faltas leves"], grave: ["Grave", "Graves", "Faltas graves"], gravisima: ["Gravísima", "Gravísimas", "Faltas gravísimas"] };
  const misCursosAnot = () => ordenarCursos((info && info.cursos) || []).filter((x) => x.hago || x.jefe);
  function cursoAnot(r) {
    const l = misCursosAnot();
    if (r.k && l.some((x) => x.curso === r.k)) return r.k;
    return l.length === 1 ? l[0].curso : "";
  }
  async function cargarAnot(k) {
    st.anot = { curso: k, datos: null, error: "" };
    pintar();
    try { st.anot.datos = await conSesion("/curso/anotaciones", { curso: k }); }
    catch (e) { if (e && (e.salir || e.apagada)) { fallo(e); return; } st.anot.error = (e && e.message) || "error"; }
  }
  const hashAnot = (o) => "#" + new URLSearchParams({ v: "anotaciones", ...o });
  const asigGuardada = (k) => { try { return (JSON.parse(leer(ANOT_ASIG) || "{}") || {})[k]; } catch (e) { return undefined; } };
  const guardarAsig = (k, v) => { let o = {}; try { o = JSON.parse(leer(ANOT_ASIG) || "{}") || {}; } catch (e) { o = {}; } o[k] = v; guardar(ANOT_ASIG, JSON.stringify(o)); };
  function opcionesAsig(k) {
    const x = info.cursos.find((y) => y.curso === k) || {}, mias = (x.asigs || []).filter((a) => a !== "*");
    return x.hago && mias.length && !(x.asigs || []).includes("*") ? mias : asigsCurso(k);
  }
  const fechaHora = (t) => { const d = new Date(t); return `${d.getDate()} de ${MESES[d.getMonth()]}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  function cuentaAnot(l) {
    const n = { leve: 0, grave: 0, gravisima: 0 };
    l.forEach((a) => { n[a.g] = (n[a.g] || 0) + 1; });
    return n;
  }
  const chipsAnot = (n) => ["leve", "grave", "gravisima"].filter((g) => n[g]).map((g) => `<span class="in-anot-g in-anot-g--${g}">${n[g]} ${n[g] === 1 ? G_ANOT[g][0].toLowerCase() : G_ANOT[g][1].toLowerCase()}</span>`).join("");
  // Qué pasó con los avisos de una falta grave o gravísima recién anotada
  function textoAvisos(av) {
    const apo = av.apo ? " Al apoderado/a le llegó un aviso al celular." : "";
    if (av.insp) return `Se avisó por correo a ${enc()}.${apo}`;
    return (av.sinInsp ? `El colegio aún no anota a quién avisar las faltas graves: avísale en persona a ${enc()}.` : `No se pudo enviar el correo a ${enc()}: avísale en persona.`) + apo;
  }
  function pintarAnot(c, r) {
    const cursos = misCursosAnot(), k = cursoAnot(r), A = st.anot;
    const cab = (sub) => `<div id="inMsg">${msgHtml()}</div>${info.menu ? "" : '<div class="in-cab"><button type="button" class="in-volver" data-a="volver">' + ICONOS.volver + "<span>Mis cursos</span></button></div>"}
      <div class="in-vista-cab"><span class="in-vista-ico in-menu__grupo--estudiantes">${MICO.anotacion}</span><div><h1 class="in-h1">Anotaciones</h1>${sub ? `<p class="in-ayuda">${sub}</p>` : ""}</div></div>`;
    if (!cursos.length) { c.innerHTML = cab("") + '<div class="tarjeta"><strong>Aún no tienes cursos en la lista del colegio.</strong><p>Pide a la administración del colegio que te agregue con tus cursos.</p></div>'; return; }
    const chipsCursos = cursos.length > 1 ? `<div class="in-anot-cursos" role="group" aria-label="Curso">${cursos.map((x) => `<button type="button" class="in-anot-curso" data-a="anot-curso" data-c="${esc(x.curso)}" aria-pressed="${x.curso === k}">${esc(x.curso)}</button>`).join("")}</div>` : "";
    if (!k) {
      c.innerHTML = cab("Elige el curso y después al estudiante.") + `<ul class="in-cursos">${cursos.map((x) => `<li><button type="button" class="in-curso" data-a="anot-curso" data-c="${esc(x.curso)}">
          <span class="in-curso__nombre">${esc(x.curso)}</span>${x.jefe ? '<span class="in-curso__jefe"><span class="in-chip in-chip--oro">Eres profesor/a jefe</span></span>' : ""}
          <span class="in-curso__datos">${plural(x.estudiantes, "estudiante", "estudiantes")}</span></button></li>`).join("")}</ul>`;
      return;
    }
    if (!A || A.curso !== k || (!A.datos && !A.error)) { c.innerHTML = cab("") + chipsCursos + '<p class="vacio">Cargando…</p>'; return; }
    if (A.error) { c.innerHTML = cab("") + chipsCursos + `<div class="tarjeta"><strong>No se pudieron abrir las anotaciones.</strong><p>${esc(A.error === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : A.error)}</p><button type="button" class="btn btn--suave btn--chico" data-a="anot-recargar">Reintentar</button></div>`; return; }
    const D = A.datos, e = D.estudiantes.find((x) => x.id === r.e);
    const porEst = new Map(); D.anotaciones.forEach((a) => { if (!porEst.has(a.est)) porEst.set(a.est, []); porEst.get(a.est).push(a); });
    if (!e) {
      const fila = (x) => { const l = porEst.get(x.id) || [];
        return `<li data-n="${esc(normA(x.nombre + " " + x.corto))}"><a class="in-anot-est" href="${hashAnot({ k, e: x.id })}"><span class="in-anot-est__n">${esc(x.nombre || x.corto)}</span>
          <span class="in-anot-est__c">${l.length ? chipsAnot(cuentaAnot(l)) : '<span class="in-anot-est__sin">Sin anotaciones</span>'}</span></a></li>`; };
      c.innerHTML = cab(`Elige al estudiante y toca la falta. ${D.conAviso ? `Las graves y gravísimas le llegan al instante a ${esc(enc())}.` : ""}${D.avisoApo ? " El apoderado/a ve las graves y gravísimas en la app del colegio (sin lo que escribas en la nota)." : ""} Es un apoyo: el libro de clases sigue igual.`) + chipsCursos + `
        <section class="tarjeta in-anot-curso-caja">
          <div class="in-anot-cab"><h2>${esc(k)}</h2><span class="in-texto-suave">${plural(D.estudiantes.length, "estudiante", "estudiantes")} · ${plural(D.anotaciones.length, "anotación", "anotaciones")} en ${esc(D.anio)}</span></div>
          ${D.estudiantes.length > 8 ? '<label class="in-anot-buscar"><span class="in-oculto">Buscar estudiante</span><input type="search" id="inAnotBuscar" placeholder="Buscar por nombre" autocomplete="off"></label>' : ""}
          ${D.estudiantes.length ? `<ul class="in-anot-lista">${D.estudiantes.map(fila).join("")}</ul><p class="in-ayuda" id="inAnotNadie" hidden>Nadie con ese nombre en ${esc(k)}.</p>` : '<p class="vacio">Este curso aún no tiene estudiantes en la lista del colegio.</p>'}
        </section>`;
      const b = $("inAnotBuscar");
      if (b) b.addEventListener("input", () => {
        const q = normA(b.value).trim().split(/\s+/).filter(Boolean); let n = 0;
        c.querySelectorAll(".in-anot-lista > li").forEach((li) => { const v = q.every((w) => li.dataset.n.includes(w)); li.hidden = !v; if (v) n++; });
        $("inAnotNadie").hidden = n > 0;
      });
      return;
    }
    // Un estudiante: sus botones de faltas y lo anotado este año
    const g = st.anotG || "leve", mias = porEst.get(e.id) || [], n = cuentaAnot(mias);
    const ops = opcionesAsig(k), guardada = asigGuardada(k), elegida = guardada != null && (guardada === "" || ops.includes(guardada)) ? guardada : ops[0] || "";
    const conf = st.anotConf && D.faltas.find((f) => f.c === st.anotConf);
    const ult = st.anotUlt;
    const avisoTxt = (f) => f.g === "leve" ? "" : (D.conAviso ? `Al anotarla le llega un correo a ${enc()}.` : `Avísale también en persona a ${enc()}.`) + (D.avisoApo ? " El apoderado/a la ve en la app y le llega un aviso al celular." : "");
    const boton = (f) => `<li><button type="button" class="in-falta" data-a="anot-falta" data-c="${esc(f.c)}" title="${esc(f.texto)}"><span class="in-falta__c">${esc(f.c)}</span><span class="in-falta__t">${esc(f.corto)}</span></button></li>`;
    const item = (a) => { const f = D.faltas.find((x) => x.c === a.c) || { corto: a.corto || a.c, texto: "" };
      const av = a.g === "leve" || !a.insp ? "" : "avisada a " + esc(enc());
      return `<li class="in-anot-item"><span class="in-anot-g in-anot-g--${a.g}">${G_ANOT[a.g][0]}</span>
          <div class="in-anot-item__txt"><strong>${esc(a.c)} · ${esc(f.corto)}</strong><small>${esc(fechaHora(a.t))}${a.asig ? " · " + esc(a.asig) : ""} · ${a.mio ? "tú" : esc(a.autor)}${av ? " · " + av : ""}</small></div>
          ${a.borrable ? `<button type="button" class="btn-texto" data-a="anot-borrar" data-id="${a.id}">Borrar</button>` : ""}</li>`; };
    c.innerHTML = cab("") + `
      <div class="in-cab"><a class="in-volver" href="${hashAnot({ k })}">${ICONOS.volver}<span>Todo ${esc(k)}</span></a></div>
      <section class="tarjeta in-anot-ficha">
        <div class="in-anot-cab"><h2>${esc(e.nombre || e.corto)}</h2><span class="in-texto-suave">${esc(k)}</span></div>
        <div class="in-anot-resumen">${mias.length ? chipsAnot(n) : '<span class="in-anot-est__sin">Sin anotaciones este año</span>'}</div>
        ${ops.length ? `<label class="in-anot-asig"><span>Asignatura o momento</span><select id="inAnotAsig">${ops.map((o) => `<option${o === elegida ? " selected" : ""}>${esc(o)}</option>`).join("")}<option value=""${elegida === "" ? " selected" : ""}>Otro momento (recreo, acto, formación)</option></select></label>` : ""}
      </section>
      ${ult ? `<div class="in-anot-listo in-anot-listo--${ult.g}" role="status"><strong>Anotada: ${esc(ult.texto)}.</strong>${ult.avisos ? ` <span>${esc(ult.avisos)}</span>` : ""}${ult.g === "leve" ? ` <button type="button" class="btn-texto" data-a="anot-borrar" data-id="${ult.id}">Deshacer</button>` : ""}</div>` : ""}
      <div class="in-anot-tabs" role="group" aria-label="Tipo de falta">${["leve", "grave", "gravisima"].map((x) => `<button type="button" class="in-anot-tab in-anot-tab--${x}" data-a="anot-g" data-g="${x}" aria-pressed="${x === g}">${G_ANOT[x][1]}</button>`).join("")}</div>
      ${conf ? `<section class="tarjeta in-anot-conf in-anot-conf--${conf.g}" aria-labelledby="inAnotConfT">
          <span class="in-anot-g in-anot-g--${conf.g}" id="inAnotConfT">Falta ${G_ANOT[conf.g][0].toLowerCase()} · ${esc(conf.c)}</span>
          <p class="in-anot-conf__t">${esc(conf.texto)}</p>
          <p class="in-ayuda">${esc(avisoTxt(conf))} Después no se puede borrar.</p>
          <label class="in-anot-nota"><span>Qué pasó (opcional, va en el correo)</span><textarea id="inAnotNota" maxlength="500" rows="3"></textarea></label>
          <div class="in-fila-botones"><button type="button" class="btn" data-a="anot-confirmar">${D.conAviso ? "Anotar y avisar" : "Anotar"}</button><button type="button" class="btn btn--suave" data-a="anot-cancelar">Cancelar</button></div>
        </section>`
        : `<p class="in-ayuda">${g === "leve" ? "Toca la falta y queda anotada." : `Toca la falta y confirma. ${esc(avisoTxt({ g }))}`}</p>
        <ul class="in-faltas in-faltas--${g}">${D.faltas.filter((f) => f.g === g).map(boton).join("")}</ul>`}
      <section class="tarjeta in-anot-hist"><h2>Anotaciones de ${esc(e.corto || e.nombre)} en ${esc(D.anio)}</h2>
        ${mias.length ? `<ul class="in-anot-items">${mias.map(item).join("")}</ul>` : '<p class="in-ayuda">Aún no tiene anotaciones este año.</p>'}</section>`;
    const sel = $("inAnotAsig"); if (sel) sel.addEventListener("change", () => guardarAsig(k, sel.value));
    if (conf) { const t = $("inAnotNota"); if (t) t.focus({ preventScroll: true }); }
  }
  function guardarAnot(codigo, nota) {
    const r = ruta(), k = st.anot && st.anot.curso, D = st.anot && st.anot.datos, f = D && D.faltas.find((x) => x.c === codigo);
    if (!k || !f) return;
    const sel = $("inAnotAsig");
    trabajar(async () => {
      const j = await conSesion("/curso/anotaciones/guardar", { curso: k, id: r.e, codigo, asignatura: sel ? sel.value : "", nota: nota || "" });
      st.anot.datos = j; st.anotConf = null; st.msg = null;
      const e = j.estudiantes.find((x) => x.id === r.e);
      st.anotUlt = { id: j.nueva, g: f.g, texto: `falta ${G_ANOT[f.g][0].toLowerCase()} ${f.c} · ${f.corto}`, avisos: f.g === "leve" ? "" : textoAvisos(j.avisos || {}) };
      pintar();
      const n = caja().querySelector(".in-anot-listo"); if (n && e) n.scrollIntoView({ block: "nearest" });
    });
  }

  /* ---------- Mis cursos ---------- */
  /* ---------- Pruebas y hojas de respuestas: CorrigeYa dentro de la intranet (módulo «pruebas») ----------
     CorrigeYa (corrigeya.cl) se abre en modo nativo: con los colores del colegio, la letra y los títulos de la intranet, y
     sin su marca ni sus pestañas (en el computador las partes están en el menú «Pruebas»; en el celular, abajo). Así el
     profe arma pruebas con el membrete del colegio, imprime las hojas de respuestas y las corrige con la cámara sin salir.
     La intranet le manda por postMessage, solo a corrigeya.cl, el nombre y el logo del colegio, el nombre del profe y sus
     cursos con la lista en orden (N° de lista y nombre; nunca el RUT). Con ?perfil=, CorrigeYa guarda aparte en este
     navegador lo de cada profe (computadores compartidos). El recuadro vive fuera de #intranet: al cambiar de parte o
     repintar no se recarga y no se pierde lo que el profe está haciendo. */
  const CORRIGEYA = "https://corrigeya.cl";
  // Parte del menú → sección de CorrigeYa (y al revés, para marcar el menú cuando se cambia de parte adentro)
  const CY_VISTAS = { pruebas: "inicio", "pruebas-crear": "crear", "pruebas-corregir": "corregir", "pruebas-cursos": "cursos", "pruebas-ayuda": "ayuda" };
  const CY_DE_SECCION = Object.fromEntries(Object.entries(CY_VISTAS).map(([v, s]) => [s, v]));
  const CY_PESTANA = { inicio: "inicio", crear: "prueba", corregir: "corregir", cursos: "cursos", ayuda: "manual" };
  // Los colores del grupo «Pruebas» del menú (los mismos de intranet.css), para el ícono de cada título
  const CY_GRUPO = { gf: "#e6f6f1", gt: "#0f766e" };
  const esVistaCY = (v) => Object.prototype.hasOwnProperty.call(CY_VISTAS, v);
  let cyDatos = null;
  const marcoDeCY = () => { const m = $("inCy"); return m ? m.querySelector("iframe") : null; };
  const letraCY = () => Math.max(0, Math.min(2, (Number(document.documentElement.getAttribute("data-letra")) || 1) - 1));
  // Con un color claro va su tono legible, el mismo de los enlaces de la intranet: CorrigeYa escribe en blanco encima
  function colorCY() {
    const c = getComputedStyle(document.documentElement).getPropertyValue("--primario-texto").trim();
    return /^#[0-9a-fA-F]{6}$/.test(c) ? c : "";
  }
  function mandarCY(msg) {
    const f = marcoDeCY();
    if (f && f.contentWindow) f.contentWindow.postMessage({ v: 1, ...msg }, CORRIGEYA);
  }
  function marcoCY() {
    const m = $("inCy");
    if (!m) return;
    const r = ruta();
    const ver = st.paso === "listo" && !!info && !!info.pruebas && !!info.corrigeya && !PANEL && !r.curso && esVistaCY(r.vista);
    const perfil = info && info.corrigeya ? info.corrigeya.perfil : "";
    let f = m.querySelector("iframe");
    // Sin sesión o con otro profe: el recuadro se quita (el siguiente profe abre el suyo)
    if (f && (!info || !perfil || f.dataset.perfil !== perfil)) { f.remove(); f = null; cyDatos = null; st.cyEstado = ""; st.cyError = false; st.cySeccion = ""; }
    const seccion = ver ? CY_VISTAS[r.vista] : "";
    if (ver && !f) {
      f = document.createElement("iframe");
      f.dataset.perfil = perfil;
      f.title = "Pruebas y hojas de respuestas";
      f.allow = "camera; fullscreen; clipboard-write; web-share";
      f.referrerPolicy = "no-referrer";
      const q = { intranet: location.origin, perfil, nativa: "1", letra: String(letraCY()), gf: CY_GRUPO.gf, gt: CY_GRUPO.gt };
      if (colorCY()) q.color = colorCY();
      f.src = `${CORRIGEYA}/app/?${new URLSearchParams(q)}#${CY_PESTANA[seccion]}`;
      st.cySeccion = seccion;
      m.append(f);
    } else if (ver && seccion !== st.cySeccion) {
      // Otra parte del menú: CorrigeYa cambia de parte sin recargarse
      st.cySeccion = seccion;
      mandarCY({ tipo: "intranet:ir", seccion });
    }
    document.body.classList.toggle("en-pruebas", ver);
    m.hidden = !ver;
  }
  async function enviarDatosCY(forzar) {
    if (!marcoDeCY()) return;
    try {
      if (forzar || !cyDatos || Date.now() - cyDatos.t > 5 * 60e3) {
        cyDatos = { j: await conSesion("/curso/intranet/corrigeya"), t: Date.now() };
      }
      mandarCY({ tipo: "intranet:datos", ...cyDatos.j });
    } catch (e) {
      if (e && e.salir) { fallo(e); return; }
      estadoCY("No se pudieron llevar tus cursos a las pruebas: " + ((e && e.message === "Failed to fetch") ? "sin conexión." : (e && e.message) || "inténtalo de nuevo."), true);
    }
  }
  // Lo que pasa con los cursos: si todo va bien solo lo oye un lector de pantalla; si algo falla, se ve arriba.
  function estadoCY(texto, error) {
    st.cyEstado = texto; st.cyError = !!error;
    const x = $("inCyEstado");
    if (!x) return;
    x.className = error ? "in-cy__error" : "in-oculto";
    x.innerHTML = error ? `<span>${esc(texto)}</span><button type="button" class="btn btn--suave btn--chico" data-a="cy-actualizar">Reintentar</button>` : esc(texto);
    requestAnimationFrame(altoCY);
  }
  window.addEventListener("message", (e) => {
    const f = marcoDeCY();
    if (!f || e.source !== f.contentWindow || e.origin !== CORRIGEYA || !info) return;
    const d = e.data && typeof e.data === "object" ? e.data : {};
    if (d.tipo === "corrigeya:listo") enviarDatosCY(false);
    else if (d.tipo === "corrigeya:pedir") enviarDatosCY(true);
    else if (d.tipo === "corrigeya:recibido") estadoCY(+d.cursos === 1 ? "Tu curso está en Pruebas, con la lista de la intranet." : `Tus ${+d.cursos || 0} cursos están en Pruebas (uno por asignatura), con la lista de la intranet.`);
    else if (d.tipo === "corrigeya:rechazado") estadoCY("Tus cursos no se traspasaron a Pruebas.", true);
    else if (d.tipo === "corrigeya:error") estadoCY(String(d.error || "No se pudieron recibir tus cursos.").slice(0, 200), true);
    else if (d.tipo === "corrigeya:seccion" && Object.prototype.hasOwnProperty.call(CY_DE_SECCION, d.seccion)) {
      // Se cambió de parte adentro (por ejemplo, de «Imprimir» a «Corregir»): el menú y la dirección lo siguen
      st.cySeccion = d.seccion;
      const r = ruta(), v = CY_DE_SECCION[d.seccion];
      if (!r.curso && esVistaCY(r.vista) && r.vista !== v) {
        history.replaceState(null, "", "#v=" + v);
        hashAntes = location.hash;
        pintarMenu();
      }
    }
  });
  // Letra grande en la intranet → también en las pruebas
  new MutationObserver(() => { if (marcoDeCY()) mandarCY({ tipo: "intranet:tema", letra: letraCY() }); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-letra"] });
  function pintarPruebas(c) {
    c.innerHTML = `<div id="inMsg">${msgHtml()}</div><div id="inCyEstado" class="${st.cyError ? "in-cy__error" : "in-oculto"}" role="status">${st.cyError
      ? `<span>${esc(st.cyEstado)}</span><button type="button" class="btn btn--suave btn--chico" data-a="cy-actualizar">Reintentar</button>` : esc(st.cyEstado || "")}</div>`;
    requestAnimationFrame(altoCY);
  }
  // Las pruebas ocupan todo lo que queda de la pantalla (sin mover la página): sus ventanas quedan centradas en lo que se ve
  function altoCY() {
    const m = $("inCy");
    if (!m || m.hidden || document.fullscreenElement === m) return;
    const arriba = m.getBoundingClientRect().top + window.scrollY;
    m.style.height = Math.max(window.innerWidth <= 700 ? 440 : 520, Math.floor(window.innerHeight - arriba)) + "px";
  }
  window.addEventListener("resize", () => requestAnimationFrame(altoCY));

  /* ---------- Biblioteca de extensiones (interruptor «intranet_extensiones») ----------
     Las extensiones de Edge o Chrome que hace el colegio (como «Notas a Webclass»). La lista y los .zip están en el sitio
     (intranet/extensiones/lista.json); los sube el dueño desde el panel. Cada una con para qué sirve, su versión, el botón
     para descargarla y los pasos para instalarla y actualizarla. Si en este equipo se descargó una versión anterior, avisa. */
  const EXT_BAJADAS = "idoc-intranet-extensiones";
  const verNum = (v) => String(v || "").split(".").map((n) => parseInt(n, 10) || 0);
  const verMayor = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  const bajadas = () => { try { const v = JSON.parse(leer(EXT_BAJADAS) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
  const ARCHIVO_EXT = /^[a-z0-9][a-z0-9._-]*\.zip$/i;
  async function cargarExtensiones() {
    try {
      const r = await fetch("extensiones/lista.json?t=" + Date.now(), { cache: "no-store" });
      if (r.status === 404) { st.ext = { lista: [] }; return; }
      if (!r.ok) throw new Error("error");
      const j = await r.json();
      st.ext = { lista: (Array.isArray(j.extensiones) ? j.extensiones : []).filter((x) => x && x.id && x.nombre && x.visible !== false && ARCHIVO_EXT.test(x.archivo || "")) };
    } catch (e) { st.ext = { error: e && e.message === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : "No pude abrir la biblioteca. Inténtalo de nuevo." }; }
  }
  const tamanoArchivo = (b) => (b >= 1048576 ? `${coma((b / 1048576).toFixed(1))} MB` : b > 0 ? `${Math.max(1, Math.round(b / 1024))} KB` : "");
  const parrafos = (t) => String(t || "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const copiable = (t) => `<code>${esc(t)}</code> <button type="button" class="btn-texto in-ext__copiar" data-a="ext-copiar" data-t="${esc(t)}">Copiar</button>`;
  const PASOS_INSTALAR = `<ol class="in-ext__pasos">
      <li>Toca «Descargar». Abre la carpeta Descargas, haz clic derecho en el .zip y elige «Extraer todo». Deja la carpeta en un lugar que no vayas a borrar, por ejemplo en Documentos.</li>
      <li>En Edge, escribe en la barra de direcciones ${copiable("edge://extensions")} y presiona Enter. En Chrome es ${copiable("chrome://extensions")}</li>
      <li>Activa «Modo de desarrollador» (en Edge está a la izquierda; en Chrome, arriba a la derecha).</li>
      <li>Aprieta «Cargar desempaquetada» y elige la carpeta que extrajiste (la que tiene el archivo manifest.json).</li>
      <li>Recarga con F5 la página donde la vas a usar.</li>
    </ol>
    <p class="in-ayuda">Si mueves o borras la carpeta, o apagas «Modo de desarrollador», la extensión deja de funcionar. Si Edge muestra un aviso para desactivar las extensiones en modo de desarrollador, ciérralo sin desactivarlas.</p>`;
  const PASOS_ACTUALIZAR = `<ol class="in-ext__pasos">
      <li>Descarga la versión nueva y extráela en la misma carpeta de antes (acepta reemplazar los archivos).</li>
      <li>Entra a ${copiable("edge://extensions")} (o chrome://extensions) y aprieta «Volver a cargar» (la flecha en círculo) en la extensión.</li>
      <li>Recarga con F5 la página donde la usas.</li>
    </ol>`;
  function pintarExtensiones(c) {
    const E = st.ext, ya = bajadas(), it = itemMenu("extensiones");
    const cabeza = `<div id="inMsg">${msgHtml()}</div>${info.menu ? "" : '<div class="in-cab"><button type="button" class="in-volver" data-a="volver">' + ICONOS.volver + "<span>Mis cursos</span></button></div>"}
      <div class="in-vista-cab"><span class="in-vista-ico in-menu__grupo--herramientas">${MICO.pieza}</span><div><h1 class="in-h1">${esc(it ? it.t : "Biblioteca de extensiones")}</h1>
        <p class="in-ayuda">Herramientas para el navegador del computador (Microsoft Edge o Google Chrome) hechas para el colegio. Se instalan una vez y se actualizan cuando sale una versión nueva.</p></div></div>`;
    if (!E) { c.innerHTML = cabeza + '<p class="vacio">Cargando…</p>'; return; }
    if (E.error) { c.innerHTML = cabeza + `<div class="tarjeta"><p>${esc(E.error)}</p><button type="button" class="btn btn--suave btn--chico" data-a="ext-recargar">Reintentar</button></div>`; return; }
    if (!E.lista.length) { c.innerHTML = cabeza + '<div class="tarjeta"><strong>Todavía no hay extensiones.</strong><p class="in-ayuda">Cuando el colegio suba una, aparecerá aquí.</p></div>'; return; }
    const tarjeta = (x) => {
      const mia = ya[x.id] && ya[x.id].v, nueva = !!mia && verMayor(x.version, mia), peso = tamanoArchivo(+x.bytes || 0);
      return `<article class="tarjeta in-ext" id="ext-${esc(x.id)}">
          <div class="in-ext__cab"><span class="in-ext__ico" aria-hidden="true">${MICO.pieza}</span>
            <div class="in-ext__tit"><h2 class="in-ext__nombre">${esc(x.nombre)}</h2>
              <p class="in-ext__datos">Versión ${esc(x.version || "")}${x.fecha ? ` · ${esc(fechaCorta(x.fecha))}` : ""}${x.para ? ` · sirve en ${esc(x.para)}` : ""} · ${esc(x.navegadores || "Edge o Chrome")}</p></div>
            ${nueva ? '<span class="in-chip in-ext__nueva">Versión nueva</span>' : mia ? '<span class="in-chip">Ya la descargaste</span>' : ""}
          </div>
          ${x.resumen ? `<p class="in-ext__resumen">${esc(x.resumen)}</p>` : ""}
          ${nueva ? `<p class="in-aviso">En este equipo descargaste la versión ${esc(mia)}. Descarga la ${esc(x.version)} y sigue «Cómo actualizarla».</p>` : ""}
          <div class="in-fila-botones"><a class="btn in-ext__bajar" href="extensiones/${encodeURIComponent(x.archivo)}" download="${esc(x.archivo)}" data-ext-bajar="${esc(x.id)}" data-v="${esc(x.version || "")}">Descargar${peso ? ` <small>(.zip, ${peso})</small>` : ""}</a></div>
          ${x.detalle ? `<details class="in-ext__mas"><summary>Qué hace</summary><div class="in-ext__txt">${parrafos(x.detalle)}</div></details>` : ""}
          ${x.novedades ? `<details class="in-ext__mas"${nueva ? " open" : ""}><summary>Novedades de la versión ${esc(x.version || "")}</summary><div class="in-ext__txt">${parrafos(x.novedades)}</div></details>` : ""}
          <details class="in-ext__mas"><summary>Cómo instalarla</summary><div class="in-ext__txt">${PASOS_INSTALAR}</div></details>
          <details class="in-ext__mas"${nueva ? " open" : ""}><summary>Cómo actualizarla</summary><div class="in-ext__txt">${PASOS_ACTUALIZAR}</div></details>
        </article>`;
    };
    c.innerHTML = cabeza + `<p class="in-aviso in-ext__pc">Funcionan en el computador (no en el celular ni en la tablet).</p>
      <div class="in-exts">${E.lista.map(tarjeta).join("")}</div>
      <p class="pie-nota">Instala solo las extensiones de esta biblioteca. Si una no funciona, avisa a UTP con el nombre y la versión.</p>`;
  }
  // Al descargar, se recuerda la versión en este equipo (para avisar cuando haya una nueva)
  document.addEventListener("click", (e) => {
    const a = e.target.closest ? e.target.closest("[data-ext-bajar]") : null;
    if (!a) return;
    const ya = bajadas(); ya[a.dataset.extBajar] = { v: a.dataset.v, f: hoyIso() }; guardar(EXT_BAJADAS, JSON.stringify(ya));
    setTimeout(() => { if (ruta().vista === "extensiones" && st.paso === "listo") pintar(); }, 600);
  });
  /* ---------- Orden de las listas (cuentas elegidas en «Ajustes» del panel, con «intranet_orden_lista») ----------
     Además del profesor jefe de cada curso, estas cuentas pueden fijar el número de lista de cualquier curso del colegio,
     aunque no hagan clases ahí. Solo ven la lista (sin notas, apoyos ni sala). */
  async function cargarOrdenVista(k) {
    try {
      st.ordV = await conSesion("/curso/intranet/orden/ver", { curso: k });
      st.ordenando = { lista: st.ordV.estudiantes.map((e) => e.id), cambios: false, movido: "" };
    } catch (e) {
      if (e && e.salir) { fallo(e); return; }
      st.ordV = null; st.ordenando = null;
      st.msg = { texto: e && e.message === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : (e && e.message) || "No pude abrir esa lista.", tipo: "error" };
    }
  }
  function pintarOrdenTodos(c, r) {
    const volver = info.menu ? "" : '<div class="in-cab"><button type="button" class="in-volver" data-a="volver">' + ICONOS.volver + "<span>Mis cursos</span></button></div>";
    if (r.k && st.ordV && st.ordenando) { c.innerHTML = volver + htmlOrdenLista(st.ordV, true); return; }
    const l = info.cursosOrden || [], fij = l.filter((x) => x.fijado).length;
    c.innerHTML = `<div id="inMsg">${msgHtml()}</div>${volver}
      <div class="in-vista-cab"><span class="in-vista-ico in-menu__grupo--estudiantes">${MICO.numeros}</span><div><h1 class="in-h1">Orden de las listas</h1>
        <p class="in-ayuda">Puedes poner a cada estudiante en su número de lista en cualquier curso del colegio (además del profesor/a jefe de cada uno). Elige el curso.</p></div></div>
      <p class="in-ayuda">${fij ? `${plural(fij, "curso tiene", "cursos tienen")} el orden fijado; los demás van por apellido.` : "Todos los cursos van por apellido."}</p>
      <ul class="in-cursos in-orden-cursos">${l.map((x) => `<li><a class="in-curso" href="#${new URLSearchParams({ v: "orden", k: x.curso })}">
          <span class="in-curso__nombre">${esc(x.curso)}</span>
          <span class="in-curso__jefe">${x.jefeNombre ? `Profesor/a jefe: ${esc(x.jefeNombre)}` : '<span class="in-suave">Sin profesor/a jefe en la intranet</span>'}</span>
          <span class="in-curso__datos">${x.fijado ? '<span class="in-chip in-chip--oro">Orden fijado</span>' : "Por apellido"}</span>
        </a></li>`).join("")}</ul>`;
  }
  function pintarCursos(c) {
    const cursos = ordenarCursos(info.cursos);
    if (info.menu && !PANEL) return pintarInicio(c, cursos);
    if (PANEL) {
      const filaPanel = (x) => `<li><button type="button" class="in-curso" data-a="curso" data-c="${esc(x.curso)}">
          <span class="in-curso__nombre">${esc(x.curso)}</span>
          <span class="in-curso__datos">${plural(x.estudiantes, "estudiante", "estudiantes")} · ${x.evaluaciones ? plural(x.evaluaciones, "evaluación", "evaluaciones") : "sin evaluaciones"}</span>
        </button></li>`;
      c.innerHTML = `<div id="inMsg">${msgHtml()}</div>
        <div class="in-cab"><a class="in-volver" href="../admin/">${ICONOS.volver}<span>Panel del colegio</span></a></div>
        <h1 class="in-h1">Notas de todos los cursos ${esc(info.anio)}</h1>
        <p class="in-ayuda">Toca un curso para ver sus notas o subir un Excel. Lo que guardes aquí lo ven los profesores de esa asignatura en su intranet, y lo pueden cambiar.</p>
        ${htmlBorrInicio()}
        ${cursos.length ? `<ul class="in-cursos">${cursos.map(filaPanel).join("")}</ul>` : '<p class="vacio">Aún no hay cursos en las listas del colegio.</p>'}`;
      return;
    }
    const fila = (x) => {
      const jefe = x.jefe ? '<span class="in-chip in-chip--oro">Eres profesor/a jefe</span>' : x.jefeNombre ? `<span>Profesor/a jefe: ${esc(x.jefeNombre)}</span>` : '<span class="in-suave">Sin profesor/a jefe en la intranet</span>';
      return `<li><button type="button" class="in-curso" data-a="curso" data-c="${esc(x.curso)}">
          <span class="in-curso__nombre">${esc(x.curso)}</span>
          <span class="in-curso__jefe">${jefe}</span>
          <span class="in-curso__datos">${plural(x.estudiantes, "estudiante", "estudiantes")} · ${x.apoyos ? plural(x.apoyos, "con apoyo", "con apoyo") : "nadie con apoyo anotado"} · ${x.sala ? "orden de sala listo" : "sin orden de sala"}</span>
        </button></li>`;
    };
    c.innerHTML = `<div id="inMsg">${msgHtml()}</div>
      <h1 class="in-h1">Hola${info.nombre ? ", " + esc(primerNombre(info.nombre)) : ""}</h1>
      <p class="in-ayuda">Tus cursos ${esc(info.anio)}. Toca uno para ver ${info.notas ? "sus notas, " : ""}a los estudiantes que necesitan apoyo y el orden de la sala.</p>
      ${htmlBorrInicio()}
      ${info.anotaciones || info.extensiones || info.ordenTodos ? `<div class="in-fila-botones">${info.anotaciones ? `<a class="btn btn--suave in-anot-ir" href="#v=anotaciones">${MICO.anotacion}<span>Anotaciones de mis cursos</span></a>` : ""}${info.extensiones ? `<a class="btn btn--suave in-anot-ir" href="#v=extensiones">${MICO.pieza}<span>Biblioteca de extensiones</span></a>` : ""}${info.ordenTodos ? `<a class="btn btn--suave in-anot-ir" href="#v=orden">${MICO.numeros}<span>Orden de las listas</span></a>` : ""}</div>` : ""}
      ${cursos.length ? `<ul class="in-cursos">${cursos.map(fila).join("")}</ul>`
        : '<div class="tarjeta"><strong>Aún no tienes cursos en la lista del colegio.</strong><p>Pide a la administración del colegio que te agregue con tus cursos.</p></div>'}
      ${htmlPin()}
      <p class="pie-nota in-pie">Entraste como ${esc(info.nombre || "profesor/a")}. <button type="button" class="btn-texto" data-a="salir">Cerrar sesión</button></p>`;
  }

  /* ---------- Un curso: pestañas «Estudiantes con apoyo» y «Orden de la sala» ---------- */
  function pintarCurso(c, r) {
    const x = info.cursos.find((y) => y.curso === r.curso);
    const cab = `<div class="in-cab in-noprint">
        <button type="button" class="in-volver" data-a="volver" aria-label="Volver a ${PANEL ? "todos los cursos" : "mis cursos"}">${ICONOS.volver}<span>${PANEL ? "Todos los cursos" : "Mis cursos"}</span></button>
      </div>
      <h1 class="in-h1 in-noprint">${esc(r.curso)}</h1>`;
    if (!cur) {
      c.innerHTML = cab + (st.error ? `<div id="inMsg">${msgHtml()}</div><button type="button" class="btn btn--grande" data-a="recargar">Reintentar</button>` : '<p class="vacio">Cargando…</p>');
      return;
    }
    const jefe = cur.jefe ? '<p class="in-jefe in-noprint"><span class="in-chip in-chip--oro">Eres el profesor o la profesora jefe</span></p>'
      : cur.jefeNombre ? `<p class="in-jefe in-noprint">Profesor/a jefe: <strong>${esc(cur.jefeNombre)}</strong></p>` : "";
    const marcarse = !cur.jefe && cur.puedeMarcarse ? `<div class="tarjeta in-marcarse in-noprint">
        <strong>¿Eres el profesor o la profesora jefe de ${esc(r.curso)}?</strong>
        <p>Este curso aún no tiene profesor/a jefe en la intranet. Márcalo para anotar a los estudiantes con apoyo y armar el orden de la sala. Cuando la administración del colegio lo confirme, verás también las entrevistas que registren otros profesores del curso.</p>
        <button type="button" class="btn btn--chico" data-a="marcarme">Sí, soy profesor/a jefe de este curso</button>
      </div>` : "";
    const conObs = !PANEL && !!cur.jefe && !!info.observaciones;
    const nTabs = 2 + (info.notas ? 1 : 0) + (info.graficos ? 1 : 0) + (conObs ? 1 : 0);
    const pestanas = PANEL ? "" : `<div class="mc__pestanas in-noprint${nTabs > 2 ? " in-pestanas" + nTabs : ""}" role="tablist">
        ${info.notas ? `<button type="button" role="tab" aria-selected="${r.pestana === "notas"}" data-a="pestana" data-p="notas">${ICONOS.notas}<span>Notas</span></button>` : ""}
        ${info.graficos ? `<button type="button" role="tab" aria-selected="${r.pestana === "graficos"}" data-a="pestana" data-p="graficos">${ICONOS.graficos}<span><span class="in-tab-largo">Gráficos de notas</span><span class="in-tab-corto">Gráficos</span></span></button>` : ""}
        ${conObs ? `<button type="button" role="tab" aria-selected="${r.pestana === "observaciones"}" data-a="pestana" data-p="observaciones">${ICONOS.obs}<span><span class="in-tab-largo">Observaciones e informes</span><span class="in-tab-corto">Informes</span></span></button>` : ""}
        <button type="button" role="tab" aria-selected="${r.pestana === "apoyos"}" data-a="pestana" data-p="apoyos">${ICONOS.apoyos}<span><span class="in-tab-largo">Estudiantes con apoyo</span><span class="in-tab-corto">Apoyos</span>${cur.apoyos.length ? ` <span class="in-tab-n">${cur.apoyos.length}</span>` : ""}</span></button>
        <button type="button" role="tab" aria-selected="${r.pestana === "sala"}" data-a="pestana" data-p="sala">${ICONOS.sala}<span><span class="in-tab-largo">Orden de la sala</span><span class="in-tab-corto">Sala</span></span></button>
      </div>`;
    const cuerpo = r.pestana === "notas" && info.notas ? htmlNotas() : r.pestana === "graficos" && info.graficos ? htmlGraficos() : r.pestana === "observaciones" && conObs ? htmlObservaciones() : r.pestana === "sala" ? htmlSala() : st.editApoyo ? htmlEditorApoyo() : htmlApoyos();
    const dejar = cur.jefe && !st.editApoyo && !st.sala && r.pestana !== "notas" && r.pestana !== "graficos" && r.pestana !== "observaciones" ? `<p class="pie-nota in-noprint"><button type="button" class="btn-texto in-texto-suave" data-a="dejar">Dejar de ser profesor/a jefe de este curso</button></p>` : "";
    // Los editores traen su propio aviso junto a «Guardar»
    c.innerHTML = cab + jefe + (cuerpo.includes('id="inMsg"') ? "" : `<div id="inMsg">${msgHtml()}</div>`) + marcarse + pestanas + htmlBorr({ c: r.curso, p: r.pestana }) + cuerpo + dejar;
    if (st.editApoyo) prepararEditor();
    if (r.pestana === "notas" && st.ev) prepararNotas();
    else if (r.pestana === "notas") prepararLista();
    if (x && cur) { x.apoyos = cur.apoyos.length; x.sala = !!cur.sala; x.jefe = cur.jefe; }
  }

  /* ---------- Estudiantes con apoyo ---------- */
  const nombreDe = (id) => ((cur.estudiantes.find((e) => e.id === id) || {}).nombre || "Estudiante");
  function htmlApoyos() {
    const lista = [...cur.apoyos].sort((a, b) => nombreDe(a.id).localeCompare(nombreDe(b.id), "es"));
    const tarjeta = (a) => {
      const tipos = a.tipos.map((t) => `<span class="in-chip">${esc(t === "Otro apoyo" && a.otro ? a.otro : t)}</span>`).join("");
      const asigs = a.asigs && a.asigs.length ? `En ${esc(listaY(a.asigs))}` : "En todas las asignaturas";
      return `<article class="tarjeta in-apoyo">
          <div class="in-apoyo__cab"><h2>${esc(nombreDe(a.id))}</h2>${cur.jefe ? `<button type="button" class="btn btn--suave btn--chico" data-a="editar-apoyo" data-id="${esc(a.id)}">Editar</button>` : ""}</div>
          <div class="in-chips">${tipos}</div>
          <p class="in-apoyo__asig">${asigs}</p>
          ${a.medidas && a.medidas.length ? `<ul class="in-medidas">${a.medidas.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
          ${a.clases ? `<p class="in-apoyo__texto">${esc(a.clases)}</p>` : ""}
          ${a.contacto ? `<p class="in-apoyo__contacto"><strong>Lo apoya:</strong> ${esc(a.contacto)}</p>` : ""}
          <p class="in-apoyo__pie">Actualizado el ${esc(fechaLarga(a.t))}${a.por ? ` por ${esc(a.por)}` : ""}</p>
        </article>`;
    };
    const libres = cur.estudiantes.filter((e) => !cur.apoyos.some((a) => a.id === e.id));
    return `<section class="in-seccion">
        ${cur.jefe ? (libres.length ? `<button type="button" class="btn btn--grande in-noprint" data-a="nuevo-apoyo">+ Agregar estudiante con apoyo</button>` : "")
          : '<p class="in-ayuda in-noprint">Los anota el profesor o la profesora jefe del curso. Si falta alguien, avísale.</p>'}
        ${lista.length ? lista.map(tarjeta).join("") : `<p class="vacio">${cur.estudiantes.length ? "Todavía no hay estudiantes con apoyo anotados en este curso." : "El curso aún no tiene estudiantes en la lista del colegio."}</p>`}
      </section>`;
  }
  function htmlEditorApoyo() {
    const a = st.editApoyo, nuevo = !a.id;
    const asigs = [...new Set([...asigsCurso(cur.curso), ...(a.asigs || [])])];
    const marca = (l, v) => (l || []).includes(v) ? " checked" : "";
    const libres = cur.estudiantes.filter((e) => !cur.apoyos.some((x) => x.id === e.id));
    return `<form id="inApoyo" class="tarjeta in-editor" novalidate>
        <h2 class="mc-titulo">${nuevo ? "Agregar estudiante con apoyo" : esc(nombreDe(a.id))}</h2>
        ${nuevo ? `<label class="campo">Estudiante<select name="id" required><option value="">Elige al estudiante</option>${libres.map((e) => `<option value="${esc(e.id)}"${e.id === a.elegir ? " selected" : ""}>${esc(e.nombre)}</option>`).join("")}</select></label>` : ""}
        <fieldset class="in-grupo"><legend>Tipo de apoyo <small>(marca uno o más)</small></legend>
          ${info.tipos.map((t) => `<label class="casilla"><input type="checkbox" name="tipos" value="${esc(t)}"${marca(a.tipos, t)}><span>${esc(t)}</span></label>`).join("")}
          <label class="campo in-otro"${(a.tipos || []).includes("Otro apoyo") ? "" : " hidden"}>¿Cuál?<input name="otro" maxlength="60" value="${esc(a.otro || "")}" placeholder="Ej.: apoyo psicopedagógico"></label>
        </fieldset>
        <fieldset class="in-grupo"><legend>¿En qué asignaturas? <small>(si no marcas ninguna, es en todas)</small></legend>
          <div class="in-opciones">${asigs.map((s) => `<label class="in-opcion"><input type="checkbox" name="asigs" value="${esc(s)}"${marca(a.asigs, s)}><span>${esc(s)}</span></label>`).join("") || '<p class="in-ayuda">Este curso aún no tiene asignaturas anotadas.</p>'}</div>
        </fieldset>
        <fieldset class="in-grupo"><legend>Qué le ayuda <small>(marca lo que corresponda)</small></legend>
          ${info.medidas.map((m) => `<label class="casilla"><input type="checkbox" name="medidas" value="${esc(m)}"${marca(a.medidas, m)}><span>${esc(m)}</span></label>`).join("")}
        </fieldset>
        <label class="campo"><span>Qué más hacer en clases <small>(opcional)</small></span><textarea name="clases" maxlength="800" placeholder="Ej.: darle las instrucciones por escrito y revisar que haya entendido antes de empezar.">${esc(a.clases || "")}</textarea></label>
        <label class="campo"><span>Quién lo apoya <small>(opcional)</small></span><input name="contacto" maxlength="120" value="${esc(a.contacto || "")}" placeholder="Ej.: educadora diferencial del PIE"></label>
        <p class="in-aviso">Escribe solo lo que ayuda en clases. No anotes diagnósticos, medicamentos ni datos de salud: eso queda en la ficha del estudiante.</p>
        <div id="inMsg">${msgHtml()}</div>
        <div class="in-acciones">
          <button type="submit" class="btn">Guardar</button>
          <button type="button" class="btn btn--suave" data-a="cancelar-apoyo">Cancelar</button>
        </div>
        ${nuevo ? "" : '<button type="button" class="btn-texto in-quitar" data-a="quitar-apoyo">Quitar de la lista de apoyos</button>'}
      </form>`;
  }
  function prepararEditor() {
    const f = $("inApoyo");
    if (!f) return;
    const otro = f.querySelector(".in-otro"), tipoOtro = f.querySelector('input[name="tipos"][value="Otro apoyo"]');
    if (tipoOtro) tipoOtro.addEventListener("change", () => { otro.hidden = !tipoOtro.checked; if (tipoOtro.checked) otro.querySelector("input").focus(); });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const id = st.editApoyo.id || String(fd.get("id") || "");
      const datos = { tipos: fd.getAll("tipos"), otro: String(fd.get("otro") || ""), asigs: fd.getAll("asigs"), medidas: fd.getAll("medidas"), clases: String(fd.get("clases") || ""), contacto: String(fd.get("contacto") || "") };
      st.editApoyo = { ...st.editApoyo, ...datos, elegir: id };
      if (!id) { mensaje("Elige al estudiante."); return; }
      if (!datos.tipos.length) { mensaje("Marca al menos un tipo de apoyo."); return; }
      trabajar(async () => {
        const r = await conSesion("/curso/intranet/apoyo", { curso: cur.curso, id, ...datos });
        const i = cur.apoyos.findIndex((x) => x.id === id), fila = { id, ...datos, otro: datos.tipos.includes("Otro apoyo") ? datos.otro.trim() : "", clases: datos.clases.trim(), contacto: datos.contacto.trim(), por: info.nombre || "", t: r.t || Date.now() };
        if (i >= 0) cur.apoyos[i] = fila; else cur.apoyos.push(fila);
        quitarDeBorr("apoyo", cur.curso, id, st.editApoyo && st.editApoyo._k); quitarBorr((d) => d.k === "apoyo" && d.c === cur.curso && !d.id && d.datos.elegir === id);
        st.editApoyo = null; st.msg = { texto: `Listo: guardado el apoyo de ${nombreDe(id)}.`, tipo: "ok" };
        pintar(); window.scrollTo(0, 0);
      });
    });
  }

  /* ---------- Orden de la sala ---------- */
  const conApoyo = () => new Set(cur.apoyos.map((a) => a.id));
  const adelante = () => new Set(cur.apoyos.filter((a) => (a.medidas || []).includes(ADELANTE)).map((a) => a.id));
  const ubicados = (s) => new Set(Object.values(s.puestos));
  const puestoDe = (s, id) => Object.keys(s.puestos).find((k) => s.puestos[k] === id) || "";
  // Llena los puestos desde adelante (fila 0), de izquierda a derecha. Primero quienes deben sentarse adelante.
  function llenar(s, ids) {
    const ad = adelante(), orden = [...ids.filter((i) => ad.has(i)), ...ids.filter((i) => !ad.has(i))];
    const puestos = {};
    let n = 0;
    for (let f = 0; f < s.filas && n < orden.length; f++) for (let c = 0; c < s.cols && n < orden.length; c++) puestos[`${f}-${c}`] = orden[n++];
    s.puestos = puestos;
  }
  const mezclar = (l) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function nuevaSala() {
    const n = cur.estudiantes.length || 30, cols = Math.min(info.salaMax, n > 36 ? 8 : 6);
    const s = { filas: Math.min(info.salaMax, Math.max(1, Math.ceil(n / cols))), cols, pares: true, puestos: {} };
    llenar(s, cur.estudiantes.map((e) => e.id));
    return s;
  }
  function copiaSala() { const s = cur.sala; return s ? { filas: s.filas, cols: s.cols, pares: !!s.pares, puestos: { ...s.puestos } } : nuevaSala(); }

  // En el plano va el nombre corto («Benjamín Castro»); si dos se llaman igual, el nombre completo
  const cortos = () => {
    const n = {};
    cur.estudiantes.forEach((e) => { const k = e.corto || e.nombre; n[k] = (n[k] || 0) + 1; });
    return new Map(cur.estudiantes.map((e) => [e.id, n[e.corto || e.nombre] > 1 ? e.nombre : e.corto || e.nombre]));
  };
  function htmlGrilla(s, editable) {
    const nombres = cortos(), apoyo = conApoyo();
    const filas = [...Array(s.filas).keys()], cols = [...Array(s.cols).keys()];
    if (st.girar) { filas.reverse(); cols.reverse(); }
    const pasillo = (a, b) => s.pares && Math.min(a, b) % 2 === 1;
    const plantilla = cols.map((col, i) => (i && pasillo(cols[i - 1], col) ? "var(--in-pasillo) " : "") + "minmax(var(--in-puesto), 1fr)").join(" ");
    const celdas = [];
    for (const f of filas) cols.forEach((c, i) => {
      if (i && pasillo(cols[i - 1], c)) celdas.push('<span class="in-pasillo" aria-hidden="true"></span>');
      const k = `${f}-${c}`, id = s.puestos[k], nom = id ? nombres.get(id) || "" : "";
      const clase = `in-puesto${id ? "" : " is-vacio"}${id && apoyo.has(id) ? " con-apoyo" : ""}${editable && id && st.elegido === id ? " is-elegido" : ""}`;
      const contenido = id ? `<span class="in-puesto__nombre">${esc(nom)}</span>${apoyo.has(id) ? '<i class="in-puesto__punto" aria-hidden="true"></i>' : ""}` : "";
      const etiqueta = `Fila ${f + 1}, puesto ${c + 1}: ${id ? nom + (apoyo.has(id) ? " (tiene apoyo)" : "") : "vacío"}`;
      celdas.push(editable ? `<button type="button" class="${clase}" data-a="puesto" data-k="${k}" aria-label="${esc(etiqueta)}">${contenido}</button>`
        : `<div class="${clase}" role="img" aria-label="${esc(etiqueta)}">${contenido}</div>`);
    });
    const pizarra = '<div class="in-pizarra">Pizarra</div>';
    return `<div class="in-sala-marco"><div class="in-sala">${st.girar ? "" : pizarra}
        <div class="in-grilla" style="grid-template-columns:${plantilla}">${celdas.join("")}</div>${st.girar ? pizarra : ""}</div></div>`;
  }
  function htmlSala() {
    const s = st.sala;
    const giro = `<button type="button" class="btn btn--suave btn--chico" data-a="girar" aria-pressed="${st.girar}">${st.girar ? "Ver con la pizarra arriba" : "Ver desde la pizarra"}</button>`;
    if (!s) {
      if (!cur.sala) {
        return `<section class="in-seccion">${cur.jefe ? `<div class="tarjeta"><strong>Aún no está el orden de la sala.</strong><p>Arma el plano en un par de minutos: se ordena solo por lista (o al azar) y después cambias de puesto a quien quieras.</p></div>
            <button type="button" class="btn btn--grande" data-a="armar">Armar el orden de la sala</button>`
          : '<p class="vacio">El profesor o la profesora jefe aún no sube el orden de la sala.</p>'}</section>`;
      }
      const sin = cur.estudiantes.filter((e) => !ubicados(cur.sala).has(e.id));
      return `<section class="in-seccion in-hoja">
          <p class="in-titulo-impresion">${esc(cur.curso)} · Orden de la sala${cur.jefeNombre ? ` · Profesor/a jefe: ${esc(cur.jefeNombre)}` : ""} · ${esc(fechaLarga(cur.sala.t))}</p>
          ${htmlGrilla(cur.sala, false)}
          <p class="in-leyenda"><i class="in-puesto__punto" aria-hidden="true"></i> Tiene apoyo (ver «Estudiantes con apoyo»)${sin.length ? ` · Sin puesto: ${esc(listaY(sin.map((e) => e.nombre)))}` : ""}</p>
          <p class="in-apoyo__pie in-noprint">Actualizado el ${esc(fechaLarga(cur.sala.t))}${cur.sala.por ? ` por ${esc(cur.sala.por)}` : ""}</p>
          <div class="in-acciones in-noprint">
            <button type="button" class="btn btn--chico" data-a="imprimir">Imprimir</button>
            ${giro}
            ${cur.jefe ? '<button type="button" class="btn btn--suave btn--chico" data-a="armar">Cambiar el orden</button>' : ""}
          </div>
        </section>`;
    }
    // Armando el orden (solo el profesor jefe)
    const usados = ubicados(s), sin = cur.estudiantes.filter((e) => !usados.has(e.id));
    const elegido = st.elegido ? cur.estudiantes.find((e) => e.id === st.elegido) : null;
    const enPuesto = elegido && puestoDe(s, elegido.id);
    const total = s.filas * s.cols;
    const paso = (que, valor, min) => `<div class="in-paso"><span>${que}</span>
        <button type="button" class="in-mas" data-a="tam" data-que="${que === "Filas" ? "filas" : "cols"}" data-d="-1" aria-label="Menos ${que.toLowerCase()}"${valor <= min ? " disabled" : ""}>−</button>
        <strong>${valor}</strong>
        <button type="button" class="in-mas" data-a="tam" data-que="${que === "Filas" ? "filas" : "cols"}" data-d="1" aria-label="Más ${que.toLowerCase()}"${valor >= info.salaMax ? " disabled" : ""}>+</button></div>`;
    return `<section class="in-seccion in-armar">
        <div class="tarjeta in-herr">
          <div class="in-tam">${paso("Filas", s.filas, 1)}${paso("Columnas", s.cols, 1)}
            <label class="casilla in-pares"><input type="checkbox" data-a="pares"${s.pares ? " checked" : ""}><span>Mesas de a dos</span></label></div>
          <div class="in-rapido"><span>Ordenar:</span>
            <button type="button" class="btn btn--suave btn--chico" data-a="por-lista">Por lista</button>
            <button type="button" class="btn btn--suave btn--chico" data-a="azar">Al azar</button>
            <button type="button" class="btn btn--suave btn--chico" data-a="vaciar">Vaciar</button></div>
          <p class="in-ayuda">Toca un nombre y después el puesto donde va. Si el puesto tiene a alguien, se cambian de lugar. ${adelante().size ? "Al ordenar, quienes deben «sentarse adelante» quedan en la primera fila." : ""}</p>
          ${total < cur.estudiantes.length ? `<p class="in-aviso">Hay ${total} puestos para ${cur.estudiantes.length} estudiantes: agrega filas o columnas.</p>` : ""}
        </div>
        <div class="in-elegido" aria-live="polite">${elegido ? `<span>Elegiste a <strong>${esc(elegido.nombre)}</strong>: toca el puesto donde va.</span>
            ${enPuesto ? '<button type="button" class="btn btn--suave btn--chico" data-a="sacar">Sacar del puesto</button>' : ""}
            <button type="button" class="btn-texto" data-a="soltar">Cancelar</button>` : "<span>Toca un nombre de la lista o un puesto con alguien.</span>"}</div>
        ${htmlGrilla(s, true)}
        <div class="in-bandeja">
          <h3>Sin puesto${sin.length ? ` (${sin.length})` : ""}</h3>
          ${sin.length ? `<div class="in-chips">${sin.map((e) => `<button type="button" class="in-ficha${st.elegido === e.id ? " is-elegido" : ""}${conApoyo().has(e.id) ? " con-apoyo" : ""}" data-a="ficha" data-id="${esc(e.id)}" aria-pressed="${st.elegido === e.id}" title="${esc(e.nombre)}">${esc(cortos().get(e.id))}</button>`).join("")}</div>`
            : '<p class="in-ayuda">Todos tienen puesto.</p>'}
        </div>
        <div id="inMsgSala"></div>
        <div class="in-acciones in-acciones--fijas">
          <button type="button" class="btn" data-a="guardar-sala"${st.cambios || !cur.sala ? "" : " disabled"}>Guardar el orden</button>
          <button type="button" class="btn btn--suave" data-a="cancelar-sala">${st.cambios ? "Cancelar" : "Listo"}</button>
          ${cur.sala ? '<button type="button" class="btn-texto in-quitar" data-a="borrar-sala">Borrar el plano</button>' : ""}
        </div>
      </section>`;
  }
  function tocarPuesto(k) {
    const s = st.sala, ocupa = s.puestos[k] || "";
    if (!st.elegido) { if (ocupa) st.elegido = ocupa; pintar(); return; }
    if (ocupa === st.elegido) { st.elegido = ""; pintar(); return; }
    const desde = puestoDe(s, st.elegido);
    if (desde) { if (ocupa) s.puestos[desde] = ocupa; else delete s.puestos[desde]; }
    s.puestos[k] = st.elegido;
    st.elegido = ""; st.cambios = true;
    pintar();
  }
  function cambiarTam(que, d) {
    const s = st.sala, v = Math.max(1, Math.min(info.salaMax, s[que] + d));
    if (v === s[que]) return;
    s[que] = v;
    for (const k of Object.keys(s.puestos)) { const [f, c] = k.split("-").map(Number); if (f >= s.filas || c >= s.cols) delete s.puestos[k]; }
    if (st.elegido && !cur.estudiantes.some((e) => e.id === st.elegido)) st.elegido = "";
    st.cambios = true; pintar();
  }
  function imprimir() {
    document.body.classList.add("in-imprimiendo");
    const fin = () => { document.body.classList.remove("in-imprimiendo"); window.removeEventListener("afterprint", fin); };
    window.addEventListener("afterprint", fin);
    window.print();
    setTimeout(fin, 1500);
  }

  /* ---------- PIN de 4 dígitos ---------- */
  function pintarPin(c) {
    c.innerHTML = `<section class="tarjeta in-entrar">
        <h1 class="in-h1">Escribe tu PIN</h1>
        <p class="in-ayuda">Los 4 números que elegiste para abrir la intranet en este equipo.</p>
        <form id="inPin" class="in-form" novalidate>
          <label class="campo">PIN<input id="inPinTxt" class="in-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]*" required></label>
          <div id="inMsg">${msgHtml()}</div>
          <button type="submit" class="btn btn--grande">Entrar</button>
        </form>
        <div class="in-fila-botones"><button type="button" class="btn-texto" data-a="pin-olvide">Olvidé mi PIN</button><button type="button" class="btn-texto" data-a="pin-otra">Entrar con otra cuenta</button></div>
      </section>`;
    const f = $("inPin"), t = $("inPinTxt");
    const enviar = () => {
      const pin = t.value.replace(/\D/g, "");
      if (pin.length !== 4) { mensaje("El PIN son 4 números."); return; }
      trabajar(async () => {
        try {
          const j = await pedir("/curso/pin/entrar", { equipo: leer(EQUIPO), pin });
          guardarCorta(j.sesion); await entrarCon(j.sesion, false);
          if (j.fallidos && info) mensaje(`Antes de ahora hubo ${plural(j.fallidos, "intento", "intentos")} con un PIN equivocado en este equipo. Si no fuiste tú, cambia el PIN.`);
        } catch (e) {
          t.value = "";
          if (e && e.sinPin) { guardar(EQUIPO, null); st.paso = "entrar"; pintar(); }
          throw e;
        }
      });
    };
    f.addEventListener("submit", (e) => { e.preventDefault(); enviar(); });
    t.addEventListener("input", () => { t.value = t.value.replace(/\D/g, "").slice(0, 4); if (t.value.length === 4) enviar(); });
    t.focus();
  }
  function pintarPinNuevo(c) {
    c.innerHTML = `<section class="tarjeta in-entrar">
        <h1 class="in-h1">${conPin() ? "Crea tu PIN nuevo" : "Pon un PIN"}</h1>
        <p class="in-ayuda">4 números para abrir la intranet en este equipo. Si lo olvidas, entras con un código a tu correo y creas otro.</p>
        <form id="inPinNuevo" class="in-form" novalidate>
          <label class="campo">PIN<input id="inP1" class="in-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]*" required></label>
          <label class="campo">Repítelo<input id="inP2" class="in-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]*" required></label>
          <div id="inMsg">${msgHtml()}</div>
          <button type="submit" class="btn btn--grande">Guardar PIN</button>
        </form>
        <button type="button" class="btn-texto" data-a="pin-cancelar">Ahora no</button>
      </section>`;
    ["inP1", "inP2"].forEach((k) => $(k).addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 4); if (k === "inP1" && e.target.value.length === 4) $("inP2").focus(); }));
    $("inPinNuevo").addEventListener("submit", (e) => {
      e.preventDefault();
      const a = $("inP1").value, b = $("inP2").value;
      if (!/^\d{4}$/.test(a)) { mensaje("El PIN son 4 números."); return; }
      if (a !== b) { mensaje("Los dos PIN no son iguales."); $("inP2").value = ""; return; }
      trabajar(async () => {
        const j = await conSesion("/curso/pin/crear", { pin: a, equipo: leer(EQUIPO) });
        guardar(EQUIPO, j.equipo); if (info && info.correo) guardar(CORREO, info.correo);
        guardar(SESION, null); sesion = j.sesion; sesionDeApp = false; guardarCorta(sesion);
        st.paso = "listo"; st.msg = { texto: "Listo: desde ahora la intranet pide tu PIN al abrirla en este equipo.", tipo: "ok" };
        mostrar();
      });
    });
    $("inP1").focus();
  }

  /* ---------- Notas ---------- */
  const TIPOS_EV = ["Prueba", "Guía", "Trabajo", "Control", "Disertación", "Tarea", "Otra"];
  // El tipo de una evaluación según el título de su columna en un Excel (si no se sabe, «Prueba», como al crear una a mano)
  const tipoDeTitulo = (t) => { const p = plano(t); return /\bguia/.test(p) ? "Guía" : /trabaj|proyect|inform/.test(p) ? "Trabajo" : /control|quiz/.test(p) ? "Control" : /diserta|exposic|presentac/.test(p) ? "Disertación" : /tarea/.test(p) ? "Tarea" : "Prueba"; };
  const OMITIR_COL = /^(promedio|prom\b|total\b|p\.\s?[pf]\.?$)/i;
  // Notas de proceso (van a N1 en Webclass) y de producto (N2): la lista las agrupa, cada grupo con su promedio debajo
  const GRUPOS = [["proceso", "Notas de proceso", "N1"], ["producto", "Notas de producto", "N2"]];
  const nombreGrupo = (g) => (GRUPOS.find((x) => x[0] === g) || [0, "Sin grupo"])[1];
  // El grupo que sugiere un archivo («Notas N2.xls», «Promedio N1»…)
  const grupoDeArchivo = (txt) => (/\bn\s?2\b|producto/i.test(txt) ? "producto" : /\bn\s?1\b|proceso/i.test(txt) ? "proceso" : "");
  // 1° y 2° semestre: la lista muestra uno a la vez (parte en el de hoy, según «Ajustes» del colegio)
  const SEMESTRES = [["1", "Primer semestre"], ["2", "Segundo semestre"]];
  const semHoy = () => (hoyIso().slice(5) >= ((cur && cur.evs && cur.evs.segundoSemestre) || "07-01") ? "2" : "1");
  const semVista = () => (st.sem === "1" || st.sem === "2" ? st.sem : semHoy());
  // «Todo el año» (interruptor «intranet_notas_anio»): los promedios de los dos semestres y el final de cada asignatura
  const anual = () => st.sem === "t" && !!(info && info.notasAnio);
  // («1S», «2S»: como los nombra la extensión «Notas a Webclass», por ejemplo «Notas 4A 1S N1.xls»)
  const semestreDeArchivo = (txt) => (/(\b2\s*(do|°|º|o)?|segundo)\s*sem|\bs\s?2\b|\b2s\b|\bii\s*sem/i.test(txt) ? "2" : /(\b1\s*(er|°|º|o|ro)?|primer)\s*sem|\bs\s?1\b|\b1s\b|\bi\s*sem/i.test(txt) ? "1" : "");
  // El curso en corto («4° básico A» → 4A, «1° medio A» → 1MA), en el nombre de un archivo («Notas 4A 1S N1.xls»,
  // «8 basico B - Matematica - …») o de un curso de aquí. Sirve para avisar si el archivo parece de otro curso.
  const ORD_CURSO = { primero: 1, segundo: 2, tercero: 3, cuarto: 4, quinto: 5, sexto: 6, septimo: 7, octavo: 8 };
  const codigoCurso = (txt) => {
    const p = String(txt || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[°º]/g, " ");
    let m = /(?:^|[^a-z0-9])([1-8])(m?)([a-h])(?![a-z0-9])/.exec(p);
    if (m) return m[1] + (m[2] ? "M" : "") + m[3].toUpperCase();
    m = /(?:^|[^a-z0-9])([1-8]|primero|segundo|tercero|cuarto|quinto|sexto|septimo|octavo)\s*(basico|medio)\s+([a-h])(?![a-z0-9])/.exec(p);
    return m ? (ORD_CURSO[m[1]] || m[1]) + (m[2] === "medio" ? "M" : "") + m[3].toUpperCase() : "";
  };
  // Títulos que no dicen de qué es la nota («Columna 1», «Evaluación 2»): se pide cambiarlos
  const tituloGenerico = (t) => /^(columna|evaluaci[oó]n|nota|n)\s*\d+$/i.test(String(t || "").trim());
  const hoyIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const coma = (v) => String(v == null ? "" : v).replace(".", ",");
  // «6,5», «6.5», «65» o «7» → 6.5 / 7; vacío → ""; otra cosa → null (igual que el servidor)
  function leerNota(v) {
    const x0 = String(v == null ? "" : v).trim().replace(",", ".");
    if (!x0) return "";
    if (!/^\d{1,2}(\.\d)?$/.test(x0)) return null;
    let x = parseFloat(x0);
    if (x >= 10 && x <= 70 && !x0.includes(".")) x /= 10;
    return x >= 1 && x <= 7 ? Math.round(x * 10) / 10 : null;
  }
  // Trabajos en dos partes: Proceso y Producto (por defecto 40 % y 60 %, lo ajusta el colegio; igual que el servidor: a una décima, 0,05 sube)
  const pesoP = () => ((cur && cur.evs && +cur.evs.pesoProceso) || 40);
  const finalTrabajo = (pr, po) => { const w = pesoP() / 100; return typeof pr === "number" && typeof po === "number" ? Math.round((w * pr + (1 - w) * po) * 10 + 1e-9) / 10 : ""; };
  const conDos = (x) => x.tipo === "Trabajo" && !!x.dos;
  // La nota de cada estudiante tal como queda (en dos partes, la final calculada)
  const notaDe = (x, id) => { if (!conDos(x)) return leerNota(x.notas[id]); const par = x.partes[id] || [], a = leerNota(par[0]), b = leerNota(par[1]); return a === null || b === null ? null : finalTrabajo(a, b); };
  const fechaCorta = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ""); return m ? `${+m[3]} de ${MESES[+m[2] - 1]}` : ""; };
  // Promedio de cada estudiante (en el orden de la lista) en un grupo de evaluaciones: a una décima, 0,05 sube; "" si no tiene notas ahí
  function promediosGrupo(evs) {
    const xs = evs.map((x) => ({ ...x, dos: !!x.partes, partes: x.partes || {} }));
    return cur.estudiantes.map((e) => {
      const v = xs.map((x) => notaDe(x, e.id)).filter((n) => typeof n === "number");
      return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10 + 1e-9) / 10 : "";
    });
  }
  // Dentro de un grupo, en el orden de Webclass: por fecha y, el mismo día, en el orden en que se crearon (las de un Excel, como sus columnas)
  // (las que llegaron de Webclass van primero, en el orden de sus columnas: las nuevas de aquí son las columnas que siguen)
  const enOrden = (evs) => [...evs].sort((a, b) => (b.webclass ? 1 : 0) - (a.webclass ? 1 : 0) || (a.webclass && b.webclass ? (a.creada || 0) - (b.creada || 0) : 0) || (a.fecha || "").localeCompare(b.fecha || "") || (a.creada || a.t || 0) - (b.creada || b.t || 0) || String(a.titulo).localeCompare(String(b.titulo), "es", { numeric: true, sensitivity: "base" }));
  // El promedio del curso en un grupo (de los promedios de cada estudiante) y cuántos quedan bajo 4,0
  function resumenGrupo(evs) {
    const v = promediosGrupo(evs).filter((n) => typeof n === "number");
    return { n: v.length, media: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, bajo: v.filter((n) => n < 4).length };
  }
  // «3 evaluaciones: 2 pruebas y 1 guía» (o «2 pruebas», si son todas del mismo tipo)
  const PLURAL_TIPO = { Prueba: "pruebas", "Guía": "guías", Trabajo: "trabajos", Control: "controles", "Disertación": "disertaciones", Tarea: "tareas", Otra: "otras" };
  function cuentaTipos(evs) {
    const m = new Map();
    evs.forEach((x) => m.set(x.tipo, (m.get(x.tipo) || 0) + 1));
    const partes = [...m].map(([t, n]) => `${n} ${n === 1 ? String(t).toLowerCase() : PLURAL_TIPO[t] || String(t).toLowerCase()}`);
    return m.size > 1 ? `${plural(evs.length, "evaluación", "evaluaciones")}: ${listaY(partes)}` : partes[0];
  }
  function htmlPromedio(asig, g, evs) {
    const proms = promediosGrupo(evs), v = proms.filter((n) => typeof n === "number");
    const xs = evs.map((x) => ({ ...x, dos: !!x.partes, partes: x.partes || {} }));
    // Por estudiante: su promedio y, al tocarlo, la nota de cada prueba, guía… de las que sale
    const detalle = (e) => `<ul class="in-prom__det">${xs.map((x) => { const nn = notaDe(x, e.id), tiene = typeof nn === "number";
      return `<li><span>${esc(x.tipo)} · ${esc(x.titulo)}${x.fecha ? ` <small>${esc(fechaCorta(x.fecha))}</small>` : ""}</span><b${tiene && nn < 4 ? ' class="in-rojo"' : ""}>${tiene ? coma(nn.toFixed(1)) : "sin nota"}</b></li>`; }).join("")}</ul>`;
    const clave = asig + "|" + g + "|" + semVista(), abierto = st.verProm === clave, bajo = v.filter((n) => n < 4).length;
    const media = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    return `<div class="in-prom">
        <div class="in-ev__cab"><strong>Promedio de ${g}</strong></div>
        <span class="in-ev__datos">${v.length} de ${cur.estudiantes.length} con promedio${media != null ? ` · promedio del curso ${coma(media.toFixed(1))}` : ""}${bajo ? ` · <b class="in-rojo">${bajo} bajo 4,0</b>` : ""}</span>
        <p class="in-ayuda">No es una nota aparte: es el promedio de ${evs.length === 1 ? "la nota" : `las ${evs.length} notas`} de arriba.</p>
        <div class="in-prom__acc in-noprint">
          <button type="button" class="btn btn--suave btn--chico" data-a="prom-ver" data-s="${esc(asig)}" data-g="${g}" aria-expanded="${abierto}">${abierto ? "Ocultar" : "Ver por estudiante"}</button>
          <button type="button" class="btn btn--suave btn--chico" data-a="prom-copiar" data-s="${esc(asig)}" data-g="${g}">Copiar para Webclass</button>
          <button type="button" class="btn btn--suave btn--chico" data-a="prom-xls" data-s="${esc(asig)}" data-g="${g}">Descargar .xls</button>
        </div>
        ${abierto ? `<p class="in-ayuda in-noprint">Toca un nombre para ver de qué notas sale su promedio.</p><ol class="in-prom__lista">${cur.estudiantes.map((e, i) => `<li><details><summary><span>${esc(e.nombre)}</span><b${typeof proms[i] === "number" && proms[i] < 4 ? ' class="in-rojo"' : ""}>${typeof proms[i] === "number" ? coma(proms[i].toFixed(1)) : "–"}</b></summary>${detalle(e)}</details></li>`).join("")}</ol>` : ""}
      </div>`;
  }
  // Las notas de un grupo como tabla: cada evaluación (por fecha) y el promedio; solo los estudiantes con alguna nota
  function tablaGrupo(asig, g) {
    const evs = enOrden(cur.evs.evaluaciones.filter((x) => x.asignatura === asig && x.grupo === g && x.semestre === semVista()));
    const xs = evs.map((x) => ({ ...x, dos: !!x.partes, partes: x.partes || {} })), proms = promediosGrupo(evs);
    const val = (n) => (typeof n === "number" ? coma(n.toFixed(1)) : "");
    const filas = cur.estudiantes.map((e, i) => ({ i, e, notas: xs.map((x) => notaDe(x, e.id)), prom: proms[i] })).filter((f) => typeof f.prom === "number");
    return { evs, enc: [...evs.map((x) => x.titulo), `Promedio de ${g}`], filas: filas.map((f) => ({ n: f.i + 1, nombre: f.e.nombre, celdas: [...f.notas.map(val), val(f.prom)] })) };
  }
  function resumenNotas(x) {
    const l = cur.estudiantes.map((e) => notaDe(x, e.id)), v = l.filter((n) => typeof n === "number");
    const prom = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    return { n: v.length, total: cur.estudiantes.length, prom, bajo: v.filter((n) => n < 4).length, malas: l.filter((n) => n === null).length };
  }
  // Para el editor: notas con coma y, en los trabajos, las dos partes
  const paraEditar = (x) => ({ ...x, notas: Object.fromEntries(Object.entries(x.notas).map(([k, v]) => [k, coma(v)])), dos: x.partes ? true : x.tipo !== "Trabajo",
    partes: Object.fromEntries(Object.entries(x.partes || {}).map(([k, v]) => [k, (v || []).map((y) => coma(y || ""))])) });
  /* La misma evaluación puede estar abierta en dos equipos (el computador de la sala y el celular, o dos profesores a la vez):
     al abrirla se recuerda cómo estaba (`orig`) y al guardar se manda solo lo que cambió, para no borrar lo que se anotó en el
     otro. `base` es la hora de la que se abrió: si ya es otra, el servidor junta los dos cambios y dice quién la guardó. */
  const DATOS_EV = ["asignatura", "tipo", "titulo", "fecha", "grupo", "semestre"];
  function deEv(x) {
    const nota = (v) => { const n = leerNota(v); return typeof n === "number" ? n.toFixed(1) : ""; }, dos = conDos(x), porCada = (f) => Object.fromEntries(cur.estudiantes.map((e) => [e.id, f(e.id)]));
    return { asignatura: x.asignatura, tipo: x.tipo, titulo: String(x.titulo || "").replace(/\s+/g, " ").trim(), fecha: x.fecha || "", grupo: x.grupo || "", semestre: x.semestre || semVista(), dos,
      notas: dos ? {} : porCada((id) => nota(x.notas[id])), partes: dos ? porCada((id) => [0, 1].map((k) => nota((x.partes[id] || [])[k]))) : {} };
  }
  const abrirEv = (x) => { const e = paraEditar(x); return { ...e, orig: deEv(e) }; };
  function cambiosEv(x) {
    const n = deEv(x), o = x.id && x.orig;
    if (!o) return n;
    const d = { base: x.t, ...Object.fromEntries(DATOS_EV.filter((k) => n[k] !== o[k]).map((k) => [k, n[k]])) };
    // Si pasó a dos partes (o dejó de tenerlas), va completa
    if (n.dos !== o.dos) return { ...d, dos: n.dos, notas: n.notas, partes: n.partes };
    const notas = Object.entries(n.notas).filter(([id, v]) => v !== (o.notas[id] || ""));
    const partes = Object.entries(n.partes).map(([id, par]) => [id, par.map((v, k) => (v === ((o.partes[id] || [])[k] || "") ? null : v))]).filter(([, par]) => par.some((v) => v !== null));
    return { ...d, ...(notas.length ? { notas: Object.fromEntries(notas) } : {}), ...(partes.length ? { partes: Object.fromEntries(partes) } : {}) };
  }
  async function cargarNotas() {
    try { cur.evs = await conSesion("/curso/evaluaciones", { curso: cur.curso }); cur.evError = ""; }
    catch (e) {
      if (e && (e.salir || e.apagada)) { cur.evError = e.apagada ? "Las notas en la intranet aún no están activas." : ""; if (e.salir) fallo(e); return; }
      cur.evError = (e && e.message) || "error";
    }
  }
  /* Avisar a las familias las notas que ya estaban anotadas (con «Notas de la intranet para las familias»): las nuevas
     se avisan solas al guardar. A cada estudiante le llega un solo aviso con todas sus notas nuevas, sin la nota. */
  function htmlAvisar() {
    const E = cur.evs;
    if (!E || !E.avisos) return "";
    const pend = enOrden(E.evaluaciones.filter((x) => x.puede && x.sinAvisar > 0)).sort((a, b) => (a.semestre || "").localeCompare(b.semestre || "") || a.asignatura.localeCompare(b.asignatura, "es"));
    if (!pend.length) return "";
    const total = pend.reduce((n, x) => n + x.sinAvisar, 0);
    if (!st.avisar) return `<div class="in-avisar in-noprint"><p><strong>Las familias aún no saben de ${plural(pend.length, "evaluación", "evaluaciones")} con notas</strong> (${plural(total, "nota", "notas")}).</p>
        <button type="button" class="btn btn--chico" data-a="av-abrir">Elegir y avisar</button></div>`;
    return `<div class="in-avisar in-noprint" role="group" aria-label="Avisar a las familias">
        <strong>¿De cuáles evaluaciones les aviso a las familias?</strong>
        <ul>${pend.map((x) => `<li><label class="in-importar__check"><input type="checkbox" data-av="${esc(x.id)}" checked>
          <span><strong>${esc(x.asignatura)} · ${esc(x.titulo)}</strong> <small>${x.semestre === "2" ? "2° semestre" : "1° semestre"}${x.grupo ? " · " + esc(nombreGrupo(x.grupo)).toLowerCase() : ""}${x.fecha ? " · " + esc(fechaCorta(x.fecha)) : ""} · ${plural(x.sinAvisar, "estudiante", "estudiantes")}</small></span></label></li>`).join("")}</ul>
        <p class="in-ayuda">A cada estudiante y a su apoderado les llega un solo aviso al celular con todas sus notas nuevas (la asignatura y la evaluación, sin la nota), en unos minutos y entre las 8:00 y las 21:00. Solo les llega a quienes tienen la app con avisos activados; igual ven las notas en «Mis notas». Desde ahora, las notas nuevas se avisan solas cuando guardas.</p>
        <div class="in-avisar__acc"><button type="button" class="btn btn--chico" data-a="av-enviar">Avisar a las familias</button><button type="button" class="btn-texto" data-a="av-cerrar">Ahora no</button></div>
      </div>`;
  }
  // «Cambiar nombre» de una evaluación (las que llegaron de Webclass como «Nota 1»…): solo el nombre, sin abrirla
  function guardarNombre(f) {
    const id = f.dataset.id, titulo = String(($("inRenombrar") || {}).value || "").replace(/\s+/g, " ").trim();
    if (!titulo) { mensaje("Escribe el nombre, por ejemplo «Prueba de fracciones»."); return; }
    trabajar(async () => {
      const j = await conSesion("/curso/evaluaciones/nombre", { curso: cur.curso, id, titulo });
      const x = cur.evs.evaluaciones.find((y) => y.id === id);
      if (x) { x.titulo = j.titulo || titulo; x.t = j.t || x.t; }
      st.renombrar = null; mensaje("Nombre guardado.", "ok"); pintar();
    });
  }
  document.addEventListener("submit", (e) => { const f = e.target && e.target.closest ? e.target.closest(".in-renombrar") : null; if (f) { e.preventDefault(); guardarNombre(f); } });
  // Escape cierra el cambio de nombre sin guardar
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && st.renombrar && e.target && e.target.id === "inRenombrar") { st.renombrar = null; pintar(); } });
  /* Con «Notas de Webclass en la intranet»: si en este semestre llegaron notas de Webclass, cómo ponerles nombre; si no
     llegaron, por qué (no se ha subido el Excel de todas las notas de este curso, o no trae tus asignaturas) */
  function htmlNotaWebclass(sem) {
    const E = cur.evs || {}, W = E.webclass, l = (E.evaluaciones || []).filter((x) => x.webclass && x.semestre === sem);
    if (l.length) return `<p class="in-ayuda in-wc-nota">Las notas de Webclass llegan solas: cada nota de N1 está en las de proceso y cada una de N2 en las de producto, con el nombre «Nota 1», «Nota 2»…${l.some((x) => x.puede) ? " Para ponerles un nombre que diga de qué son, toca «Cambiar nombre» debajo de cada una." : ""}</p>`;
    if (!W) return "";
    const mias = (W.hay && W.hay[sem]) || [], otras = (W.otras && W.otras[sem]) || 0, sems = sem === "2" ? "2° semestre" : "1° semestre";
    if (mias.length) return "";
    if (otras) return `<p class="in-ayuda in-wc-nota">Las notas de Webclass del ${sems} de este curso no traen ${E.asignaturas.length === 1 ? "tu asignatura" : "tus asignaturas"} (${esc(E.asignaturas.join(", "))}). Si haces otra, pide a UTP que la marque.</p>`;
    return `<p class="in-ayuda in-wc-nota">Todavía no llegan las notas de Webclass del ${sems} de este curso. ${(W.conResumen || []).includes(sem) ? "Se subió el resumen, pero sin cada nota: hay que" : "Hay que"} subir en el panel, en «Notas de Webclass», el Excel de «Descargar todas las notas» y guardar este curso.</p>`;
  }
  /* ---------- Pasar al libro de clases (interruptor «intranet_libro») ----------
     Todas las notas del semestre de una asignatura, cada estudiante en una sola fila (proceso, producto y las demás),
     con la fila del estudiante en amarillo: Enter baja al siguiente y Shift+Enter (o ↑) vuelve. Así, al copiar las notas
     al libro físico, uno no se confunde de estudiante. Tocar el título de una nota la marca para copiar columna por columna. */
  function datosLibro(asig, sem) {
    if (sem === "t") { // Todo el año: tres columnas (los dos semestres y el final), como en el libro
      const A = datosAnio(asig), col = (id, titulo, k) => ({ id, titulo, tipo: "Promedio", dos: false, partes: {}, notas: Object.fromEntries(A.filas.map((f) => [f.e.id, f[k]])) });
      const evs = A.n1 + A.n2 ? [col("s1", "1er semestre", "s1"), col("s2", "2do semestre", "s2"), col("fin", "Final del año", "fin")] : [];
      return { grupos: evs.length ? [{ g: "anio", nombre: "Promedios del año", evs }] : [], cols: evs };
    }
    const evs = cur.evs.evaluaciones.filter((x) => x.asignatura === asig && x.semestre === sem).map((x) => ({ ...x, dos: !!x.partes, partes: x.partes || {} }));
    const grupos = [...GRUPOS.map(([g, nombre]) => ({ g, nombre: nombre.replace("Notas de ", "").replace(/^./, (c) => c.toUpperCase()), evs: enOrden(evs.filter((x) => x.grupo === g)) })),
      { g: "", nombre: "Otras", evs: enOrden(evs.filter((x) => !x.grupo)) }].filter((x) => x.evs.length);
    return { grupos, cols: grupos.flatMap((x) => x.evs) };
  }
  // Promedio de un estudiante en unas evaluaciones (a una décima, 0,05 sube); "" si no tiene notas ahí
  const promDe = (evs, id) => { const v = evs.map((x) => notaDe(x, id)).filter((n) => typeof n === "number"); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10 + 1e-9) / 10 : ""; };
  /* El promedio del semestre de cada estudiante en una asignatura: proceso y producto con su peso (40 % y 60 %, de «Ajustes»)
     si tiene de los dos; si no, el promedio de todas sus notas del semestre. Es una estimación: la oficial es la del libro de clases */
  function promsSemestre(asig, sem) {
    const { grupos, cols } = datosLibro(asig, sem), w = pesoP() / 100;
    const pr = grupos.find((x) => x.g === "proceso"), po = grupos.find((x) => x.g === "producto");
    return (id) => {
      if (pr && po) { const a = promDe(pr.evs, id), b = promDe(po.evs, id); if (typeof a === "number" && typeof b === "number") return Math.round((w * a + (1 - w) * b) * 10 + 1e-9) / 10; }
      return promDe(cols, id);
    };
  }
  // Final del año como Webclass: (1° + 2°) ÷ 2 a un decimal (5,45 → 5,5); con un solo semestre, esa nota. En décimas, para no fallar al redondear
  const finalAnio = (a, b) => { const v = [a, b].filter((n) => typeof n === "number").map((n) => Math.round(n * 10)); return v.length ? Math.floor(v.reduce((x, y) => x + y, 0) / v.length + 0.5 + 1e-9) / 10 : ""; };
  function datosAnio(asig) {
    const p1 = promsSemestre(asig, "1"), p2 = promsSemestre(asig, "2"), de = (sem) => cur.evs.evaluaciones.filter((x) => x.asignatura === asig && x.semestre === sem).length;
    const filas = cur.estudiantes.map((e, i) => { const s1 = p1(e.id), s2 = p2(e.id); return { i, e, s1, s2, fin: finalAnio(s1, s2), uno: (typeof s1 === "number") !== (typeof s2 === "number") }; });
    const media = (k) => { const v = filas.map((f) => f[k]).filter((n) => typeof n === "number"); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
    return { filas, n1: de("1"), n2: de("2"), m1: media("s1"), m2: media("s2"), mf: media("fin"), bajo: filas.filter((f) => typeof f.fin === "number" && f.fin < 4).length, uno: filas.filter((f) => f.uno).length };
  }
  const celLibro = (n, extra) => `<td class="in-libro__nota${extra || ""}${typeof n === "number" && n < 4 ? " is-bajo" : ""}">${typeof n === "number" ? coma(n.toFixed(1)) : n === null ? "?" : ""}</td>`;
  function textoLibroActual() {
    const L = st.libro, n = cur.estudiantes.length, e = cur.estudiantes[L.fila];
    if (!e) return "El curso no tiene estudiantes en la lista.";
    const col = L.col >= 0 ? datosLibro(L.asig, L.sem).cols[L.col] : null;
    return `<span class="in-libro__n">N° ${L.fila + 1}</span> <strong>${esc(e.nombre)}</strong> <small>(${L.fila + 1} de ${n}${L.fin ? " · terminaste la lista" : ""})</small>${col ? `<small class="in-libro__colsel">Columna ${L.col + 1}: ${esc(col.titulo)}</small>` : ""}`;
  }
  function htmlLibro() {
    const L = st.libro, sem = L.sem, anio = sem === "t", { grupos, cols } = datosLibro(L.asig, sem);
    const conProm = !!L.prom && !anio, peso = (g) => (g === "proceso" ? ` ${pesoP()} %` : g === "producto" ? ` ${100 - pesoP()} %` : "");
    const semDe = anio ? () => "" : promsSemestre(L.asig, sem);
    const cuando = anio ? "todo el año" : sem === "2" ? "segundo semestre" : "primer semestre";
    let c = 0;
    const nCols = cols.length + (conProm ? grupos.filter((x) => x.g).length + 1 : 0);
    const cab1 = grupos.map((x) => `<th scope="colgroup" colspan="${x.evs.length + (conProm && x.g ? 1 : 0)}" class="in-libro__grupo in-libro__grupo--${x.g || "otras"}">${esc(x.nombre)}${peso(x.g)}</th>`).join("") + (conProm ? '<th scope="col" rowspan="2" class="in-libro__prom in-libro__fin">Prom. sem.</th>' : "");
    const cab2 = grupos.map((x) => x.evs.map((ev) => { const i = c++; return `<th scope="col" class="in-libro__ev${L.col === i ? " is-col" : ""}"><button type="button" data-a="libro-col" data-c="${i}" title="${esc(ev.tipo + " · " + ev.titulo + (ev.fecha ? " · " + fechaCorta(ev.fecha) : ""))}" aria-pressed="${L.col === i}"><span class="in-libro__k">${i + 1}</span><span class="in-libro__t">${esc(ev.titulo)}</span></button></th>`; }).join("")
      + (conProm && x.g ? '<th scope="col" class="in-libro__prom">Prom.</th>' : "")).join("");
    const filas = cur.estudiantes.map((e, i) => {
      let k = 0;
      const celdas = grupos.map((x) => x.evs.map((ev) => celLibro(notaDe(ev, e.id), L.col === k++ ? " is-col" : "")).join("") + (conProm && x.g ? celLibro(promDe(x.evs, e.id), " in-libro__prom") : "")).join("");
      return `<tr data-a="libro-fila" data-i="${i}"${i === L.fila ? ' class="is-actual" aria-current="true"' : ""}><td class="in-libro__num">${i + 1}</td><th scope="row" class="in-libro__est"><span class="in-libro__largo">${esc(e.nombre)}</span><span class="in-libro__corto">${esc(e.corto || e.nombre)}</span></th>${celdas}${conProm ? celLibro(semDe(e.id), " in-libro__prom in-libro__fin") : ""}</tr>`;
    }).join("");
    const nav = `<div class="in-libro__nav" role="group" aria-label="Moverse por la lista">
        <button type="button" class="btn btn--suave" data-a="libro-mover" data-d="-1" aria-label="Estudiante anterior">↑ Anterior</button>
        <button type="button" class="btn" data-a="libro-mover" data-d="1" aria-label="Estudiante siguiente">Siguiente ↓</button></div>`;
    return `<section class="in-seccion in-libro">
        <div class="in-libro__cab">
          <div><h2 class="in-libro__h">Pasar al libro de clases</h2><p class="in-ayuda">${esc(L.asig)} · ${cuando} · ${anio ? "los promedios de cada semestre y el final" : plural(cols.length, "nota", "notas") + " por estudiante"}</p></div>
          <button type="button" class="btn btn--suave btn--chico" data-a="libro-cerrar">Volver a las notas</button>
        </div>
        ${cols.length ? `<p class="in-ayuda in-libro__ayuda"><b>Enter</b> pasa al siguiente estudiante y <b>Shift+Enter</b> (o la flecha ↑) vuelve al anterior. También puedes tocar una fila. Si copias una nota a la vez, toca su título para marcar esa columna.</p>
        ${anio ? '<p class="in-ayuda in-libro__opc">Son una estimación con las notas de la intranet: la nota oficial es la del libro de clases.</p>' : `<label class="in-importar__check in-libro__opc"><input type="checkbox" data-a="libro-prom"${conProm ? " checked" : ""}> <span>Mostrar los promedios (estimación con estas notas: la nota oficial es la del libro de clases)</span></label>`}
        <div class="in-libro__barra"><p class="in-libro__actual" role="status" aria-live="polite">${textoLibroActual()}</p>${nav}</div>
        <div class="in-libro__marco"><table class="in-libro__tabla" data-n="${nCols}"><caption class="in-oculto">Notas de ${esc(L.asig)} de ${esc(cur.curso)} para pasar al libro</caption>
          <colgroup><col class="in-libro__c-num"><col class="in-libro__c-est">${'<col>'.repeat(nCols)}</colgroup>
          <thead><tr><th scope="col" rowspan="2" class="in-libro__num">N°</th><th scope="col" rowspan="2" class="in-libro__est">Estudiante</th>${cab1}</tr><tr>${cab2}</tr></thead>
          <tbody>${filas}</tbody></table></div>
        <ol class="in-libro__leyenda" aria-label="Qué es cada columna">${cols.map((ev, i) => `<li><b>${i + 1}</b> ${esc(ev.titulo)}</li>`).join("")}</ol>`
        : `<p class="vacio">Aún no hay notas de ${esc(L.asig)} ${anio ? "este año" : `en el ${cuando}`}.</p>`}
      </section>`;
  }
  // Mueve la fila amarilla sin volver a dibujar la pantalla (así no salta) y la deja a la vista
  function moverLibro(i) {
    const L = st.libro, n = cur ? cur.estudiantes.length : 0;
    if (!L || !n) return;
    L.fin = i >= n; L.fila = Math.max(0, Math.min(n - 1, i)); st.libroPos[L.asig + "|" + L.sem] = L.fila;
    const t = caja().querySelector(".in-libro__tabla");
    if (!t) return;
    t.querySelectorAll("tr.is-actual").forEach((r) => { r.classList.remove("is-actual"); r.removeAttribute("aria-current"); });
    const r = t.querySelector(`tr[data-i="${L.fila}"]`);
    if (r) { r.classList.add("is-actual"); r.setAttribute("aria-current", "true"); r.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" }); }
    const p = caja().querySelector(".in-libro__actual");
    if (p) p.innerHTML = textoLibroActual();
  }
  /* La tabla cabe siempre en el ancho de la pantalla, sin barra para arrastrar de lado: las columnas de notas se reparten
     el espacio, la letra se achica si son muchas y, si no alcanza, el nombre se acorta o se esconde (queda el N° y el
     nombre en la barra amarilla) y los títulos se cambian por su número con la lista debajo */
  function ajustarLibro() {
    const m = document.querySelector(".in-libro__marco"), t = m && m.querySelector(".in-libro__tabla");
    if (!t || !m.clientWidth) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const W = m.clientWidth - 2, n = Math.max(1, +t.dataset.n || 1), num = (W < 520 ? (n > 12 ? 1.6 : 2) : 2.6) * rem, minCol = 2.3 * rem;
    let nombre = Math.min(17 * rem, Math.max(10 * rem, W * 0.27)), modo = "largo";
    // Primero se angosta el nombre (hasta 10rem) para que se lean los títulos; si ni así caben las notas, se acorta
    if ((W - num - nombre) / n < 4.4 * rem) nombre = Math.max(10 * rem, W - num - n * 4.4 * rem);
    if (W - num - nombre < n * minCol) { nombre = W - num - n * minCol; modo = nombre >= 9 * rem ? "largo" : "corto"; }
    if (nombre < 5.2 * rem) { nombre = 0; modo = "sin"; }
    const col = (W - num - nombre) / n;
    t.style.setProperty("--num", num + "px");
    t.style.setProperty("--nombre", nombre + "px");
    t.style.setProperty("--fuente", Math.max(10, Math.min(17, col / 2.4)).toFixed(1) + "px");
    t.classList.toggle("is-apretado", col < 1.8 * rem);
    t.classList.toggle("is-corto", modo === "corto");
    t.classList.toggle("is-sin-nombre", modo === "sin");
    const soloNum = col < 3.6 * rem;
    t.classList.toggle("is-solo-num", soloNum);
    const ley = m.parentNode.querySelector(".in-libro__leyenda");
    if (ley) ley.hidden = !soloNum;
    const f1 = t.querySelector("thead tr");
    if (f1) t.style.setProperty("--cab1", f1.offsetHeight + "px");
  }
  new MutationObserver(() => { if (document.querySelector(".in-libro__tabla")) ajustarLibro(); }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", () => ajustarLibro());
  document.addEventListener("keydown", (e) => {
    if (!st.libro || !cur || st.paso !== "listo" || ruta().pestana !== "notas" || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || (t.tagName === "INPUT" && t.type !== "checkbox"))) return;
    const L = st.libro, n = cur.estudiantes.length;
    let i = null;
    if (e.key === "Enter") i = L.fila + (e.shiftKey ? -1 : 1);
    else if (e.key === "ArrowDown") i = L.fila + 1;
    else if (e.key === "ArrowUp") i = L.fila - 1;
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = n - 1;
    else if (e.key === "Escape") { st.libro = null; pintarEditor(); return; }
    if (i === null) return;
    e.preventDefault();
    moverLibro(i);
  });

  /* ---------- Orden de la lista (interruptor «intranet_orden_lista») ----------
     Por defecto, la lista va por apellido. El profesor jefe puede poner a cada estudiante en su número de lista (por
     ejemplo, quien se matriculó después o cambió de apellido). Al guardar, el orden queda fijo: los que se agreguen
     después a la lista del colegio quedan al final. Se usa en toda la intranet. */
  function htmlOrdenLista(C = cur, enVista = false) {
    const O = st.ordenando, puede = !!C.puedeOrdenar, porId = new Map(C.estudiantes.map((e) => [e.id, e])), F = C.ordenFijado;
    const nuevos = O.lista.filter((id) => (porId.get(id) || {}).nuevo).length;
    const filas = O.lista.map((id, i) => {
      const e = porId.get(id) || { nombre: "Estudiante" };
      return `<li class="in-orden__fila${O.movido === id ? " is-movido" : ""}">
          ${puede ? `<input class="in-orden__n" type="number" inputmode="numeric" min="1" max="${O.lista.length}" value="${i + 1}" data-orden-id="${esc(id)}" aria-label="Número de lista de ${esc(e.nombre)}">` : `<span class="in-orden__n">${i + 1}</span>`}
          <span class="in-orden__nombre">${esc(e.nombre)}${e.nuevo ? ' <span class="in-chip in-chip--oro">Agregado después</span>' : ""}</span>
          ${puede ? `<span class="in-orden__mover"><button type="button" class="btn btn--suave btn--chico" data-a="orden-mover" data-id="${esc(id)}" data-d="-1" aria-label="Subir a ${esc(e.nombre)}"${i === 0 ? " disabled" : ""}>↑</button><button type="button" class="btn btn--suave btn--chico" data-a="orden-mover" data-id="${esc(id)}" data-d="1" aria-label="Bajar a ${esc(e.nombre)}"${i === O.lista.length - 1 ? " disabled" : ""}>↓</button></span>` : ""}
        </li>`;
    }).join("");
    return `<section class="in-seccion in-orden">
        <div class="in-libro__cab">
          <div><${enVista ? "h1" : "h2"} class="in-libro__h">Orden de la lista${enVista ? ` de ${esc(C.curso)}` : ""}</${enVista ? "h1" : "h2"}><p class="in-ayuda">${enVista ? (C.jefeNombre ? `Profesor/a jefe: ${esc(C.jefeNombre)}. ` : "Sin profesor/a jefe en la intranet. ") : ""}${F ? `Orden fijado${F.por ? ` por ${esc(F.por)}` : ""}${F.t ? ` el ${esc(fechaLarga(F.t))}` : ""}.` : "Ahora va por apellido."}</p></div>
          <button type="button" class="btn btn--suave btn--chico" data-a="orden-cerrar">${enVista ? "Elegir otro curso" : "Volver a las notas"}</button>
        </div>
        <div id="inMsg">${msgHtml()}</div>
        <p class="in-ayuda">${puede ? "Pon a cada estudiante en su número de lista, como en el libro de clases: por ejemplo, a quien se matriculó después o cambió de apellido. Escribe el número o usa las flechas." : `Este orden lo cambia el profesor/a jefe${C.jefeNombre ? ` (${esc(C.jefeNombre)})` : " del curso (aún no hay uno marcado en la intranet)"}.`}
          Al guardarlo queda fijo: si después llega alguien nuevo a la lista del colegio, queda al final. Este orden se usa en toda la intranet (notas, sala, apoyos y anotaciones).</p>
        ${nuevos && F ? `<p class="in-aviso">${nuevos === 1 ? "Hay 1 estudiante agregado" : `Hay ${nuevos} estudiantes agregados`} a la lista después de fijar el orden: ${nuevos === 1 ? "quedó" : "quedaron"} al final. Si está bien, guarda para dejarlo fijo.</p>` : ""}
        ${O.lista.length ? `<ol class="in-orden__lista">${filas}</ol>` : '<p class="vacio">Este curso aún no tiene estudiantes en la lista del colegio.</p>'}
        ${puede && O.lista.length ? `<div class="in-fila-botones in-orden__acc">
            <button type="button" class="btn" data-a="orden-guardar">${F ? "Guardar el orden" : "Guardar y fijar este orden"}</button>
            <button type="button" class="btn btn--suave" data-a="orden-cerrar">Cancelar</button>
            ${F ? '<button type="button" class="btn-texto" data-a="orden-alfabetico">Volver al orden por apellido</button>' : ""}
          </div>` : ""}
      </section>`;
  }
  // Pone a un estudiante en la posición «a» (desde 0) y vuelve a dibujar, con el foco donde estaba
  function moverEnOrden(id, a, foco) {
    const O = st.ordenando, l = O.lista, de = l.indexOf(id);
    if (de < 0) return;
    a = Math.max(0, Math.min(l.length - 1, a));
    l.splice(de, 1); l.splice(a, 0, id);
    O.movido = id; O.cambios = true; st.msg = null;
    pintarEditor();
    const x = caja().querySelector(foco === "n" ? `input[data-orden-id="${CSS.escape(id)}"]` : `[data-a="orden-mover"][data-id="${CSS.escape(id)}"][data-d="${foco}"]`);
    if (x && !x.disabled) x.focus(); else { const y = caja().querySelector(`input[data-orden-id="${CSS.escape(id)}"]`); if (y) y.focus(); }
  }
  const numeroOrden = (inp) => { const v = parseInt(inp.value, 10); if (st.ordenando && Number.isFinite(v)) moverEnOrden(inp.dataset.ordenId, v - 1, "n"); };
  document.addEventListener("change", (e) => { const t = e.target; if (t && t.dataset && t.dataset.ordenId && st.ordenando) numeroOrden(t); });
  document.addEventListener("keydown", (e) => { const t = e.target; if (e.key === "Enter" && t && t.dataset && t.dataset.ordenId && st.ordenando) { e.preventDefault(); numeroOrden(t); } });
  function htmlNotas() {
    if (cur.evError) return `<section class="in-seccion"><p class="vacio">${esc(cur.evError === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : cur.evError)}</p><button type="button" class="btn btn--suave" data-a="ev-recargar">Reintentar</button></section>`;
    if (!cur.evs) return '<p class="vacio">Cargando…</p>';
    if (st.ev) return htmlEditorNotas();
    if (st.libro && info.libro) return htmlLibro();
    if (st.ordenando && info.ordenLista) return htmlOrdenLista();
    const E = cur.evs, filtro = st.evFiltro && E.evaluaciones.some((x) => x.asignatura === st.evFiltro) ? st.evFiltro : "";
    const asigs = [...new Set(E.evaluaciones.map((x) => x.asignatura))];
    const sem = semVista(), deAsig = E.evaluaciones.filter((x) => !filtro || x.asignatura === filtro);
    const lista = deAsig.filter((x) => x.semestre === sem);
    const tarjeta = (x) => {
      const r = resumenNotas({ ...x, dos: !!x.partes, partes: x.partes || {} });
      // Las que llegaron de Webclass («Nota 1», «Nota 2»…) se renombran ahí mismo, sin abrirlas
      if (st.renombrar === x.id) return `<li><form class="in-renombrar" data-id="${esc(x.id)}">
          <label for="inRenombrar">Nombre de la evaluación</label>
          <div class="in-renombrar__fila"><input id="inRenombrar" type="text" maxlength="100" value="${esc(x.titulo)}" autocomplete="off" placeholder="Por ejemplo: Prueba de fracciones">
          <button type="submit" class="btn btn--chico">Guardar</button><button type="button" class="btn-texto" data-a="ev-nombre-no">Cancelar</button></div>
        </form></li>`;
      const renombrar = x.webclass && x.puede ? `<button type="button" class="btn-texto in-ev__renombrar in-noprint" data-a="ev-nombre" data-id="${esc(x.id)}">Cambiar nombre</button>` : "";
      return `<li${renombrar ? ' class="con-renombrar"' : ""}><button type="button" class="in-ev" data-a="ev-abrir" data-id="${esc(x.id)}">
          <span class="in-ev__txt">
          <span class="in-ev__cab"><span class="in-chip">${esc(x.tipo)}${x.partes ? " · proceso y producto" : ""}</span><strong>${esc(x.titulo)}</strong></span>
          <span class="in-ev__datos">${esc(x.asignatura)}${x.fecha ? " · " + esc(fechaCorta(x.fecha)) : ""}</span>
          <span class="in-ev__datos">${r.n} de ${r.total} con nota${r.bajo ? ` · <b class="in-rojo">${r.bajo} bajo 4,0</b>` : ""}${x.puede ? "" : " · solo lectura"}${x.sinAvisar ? ` · <span class="in-ev__sinaviso">sin avisar a las familias</span>` : ""}${x.webclass ? " · de Webclass" : ""}</span>
          ${x.puede && !x.webclass && tituloGenerico(x.titulo) ? `<span class="in-ev__aviso">Ábrela y cámbiale el nombre: «${esc(x.titulo)}» no dice de qué es la nota.</span>` : ""}
          </span>
          ${r.prom != null ? `<span class="in-ev__nota${r.prom < 4 ? " is-bajo" : ""}"><strong>${coma(r.prom.toFixed(1))}</strong><small>promedio</small></span>` : ""}
        </button>${renombrar}</li>`;
    };
    // Por asignatura: «Notas de proceso» (N1) y «Notas de producto» (N2), cada una con su promedio debajo; después, las demás
    const materias = filtro ? [filtro] : [...new Set([...E.asignaturas, ...asigs])];
    const bloque = (asig) => {
      const evs = lista.filter((x) => x.asignatura === asig), mia = E.asignaturas.includes(asig) && !!cur.estudiantes.length;
      /* Cada grupo cerrado muestra su peso y el promedio del curso; al tocarlo se abre con cada prueba, guía… y su nota */
      const grupos = GRUPOS.map(([g, nombre, n]) => {
        const del = enOrden(evs.filter((x) => x.grupo === g));
        if (!del.length && !mia) return "";
        const titulo = `${esc(nombre)} <span class="in-grupo__peso">(${g === "proceso" ? pesoP() : 100 - pesoP()} %)</span>`;
        const mas = mia ? `<button type="button" class="btn-texto in-grupo__mas in-noprint" data-a="ev-nueva" data-g="${g}" data-s="${esc(asig)}">+ Agregar nota de ${g}</button>` : "";
        const etq = `${esc(nombre)}${materias.length > 1 ? " de " + esc(asig) : ""}`;
        if (!del.length) return `<section class="in-grupo" aria-label="${etq}"><h3 class="in-grupo__titulo">${titulo}</h3><p class="in-ayuda">Aún no hay ${esc(nombre.toLowerCase())}.</p>${mas}</section>`;
        const k = asig + "|" + g + "|" + sem, abierto = st.abiertos.has(k), r = resumenGrupo(del);
        return `<section class="in-grupo${abierto ? " is-abierto" : ""}" aria-label="${etq}">
            <h3 class="in-grupo__h"><button type="button" class="in-grupo__cab" data-a="grupo-abrir" data-k="${esc(k)}" aria-expanded="${abierto}">
              <span class="in-grupo__titulo">${titulo}</span>
              <span class="in-grupo__res">${cuentaTipos(del)}${r.bajo ? ` · <b class="in-rojo">${r.bajo} bajo 4,0</b>` : ""}</span>
              <span class="in-grupo__ver">${abierto ? "Ocultar el detalle" : "Ver el detalle"}</span>
              <span class="in-grupo__prom${r.media != null && r.media < 4 ? " is-bajo" : ""}"><strong>${r.media != null ? coma(r.media.toFixed(1)) : "–"}</strong><small>promedio del curso</small></span>
            </button></h3>
            ${abierto ? `<ul class="in-evs">${del.map(tarjeta).join("")}</ul>${htmlPromedio(asig, g, del)}` : ""}
            ${mas}
          </section>`;
      }).join("");
      const otras = evs.filter((x) => !x.grupo);
      const libro = info.libro && evs.length ? `<div class="in-libro-abrir in-noprint"><button type="button" class="btn btn--suave btn--chico" data-a="libro-abrir" data-s="${esc(asig)}">Pasar al libro de clases</button><span class="in-ayuda">Las notas de cada estudiante en una fila, en amarillo, para copiarlas sin confundirse.</span></div>` : "";
      return (materias.length > 1 ? `<h2 class="in-materia">${esc(asig)}</h2>` : "") + libro + grupos
        + (otras.length ? `<section class="in-grupo in-grupo--otras"><h3 class="in-grupo__titulo">Otras evaluaciones <span class="in-ayuda">(sin grupo)</span></h3><ul class="in-evs">${otras.map(tarjeta).join("")}</ul></section>` : "");
    };
    /* «Todo el año»: por asignatura, el promedio de cada estudiante en cada semestre y el final, en una tabla
       (abierta si es una sola asignatura; con varias, cada una se abre al tocarla) */
    const bloqueAnio = (asig) => {
      const solo = materias.length === 1, A = datosAnio(asig), k = asig + "|anio" + (solo ? "|solo" : ""), abierto = solo ? !st.abiertos.has(k) : st.abiertos.has(k);
      const tit = materias.length > 1 ? `<h2 class="in-materia">${esc(asig)}</h2>` : "";
      if (!A.n1 && !A.n2) return tit + `<p class="in-ayuda in-anio__vacio">Aún no hay notas de ${esc(asig)} este año.</p>`;
      const val = (n, fin) => (typeof n === "number" ? `<td class="in-anio__nota${fin ? " in-anio__fin" : ""}${n < 4 ? " is-bajo" : ""}">${coma(n.toFixed(1))}</td>` : `<td class="in-anio__nota${fin ? " in-anio__fin" : ""} is-vacia">–</td>`);
      const media = (m, fin) => `<td class="in-anio__nota${fin ? " in-anio__fin" : ""}${m != null && m < 4 ? " is-bajo" : ""}">${m != null ? coma(m.toFixed(1)) : "–"}</td>`;
      const filas = A.filas.map((f) => `<tr><td class="in-anio__num">${f.i + 1}</td><th scope="row" class="in-anio__est">${esc(f.e.nombre)}</th>${val(f.s1)}${val(f.s2)}${typeof f.fin === "number" ? `<td class="in-anio__nota in-anio__fin${f.fin < 4 ? " is-bajo" : ""}">${coma(f.fin.toFixed(1))}${f.uno ? '<span class="in-anio__ast" title="Con un solo semestre">*</span>' : ""}</td>` : val("", true)}</tr>`).join("");
      const cuerpo = `<p class="in-ayuda">Cada semestre: proceso ${pesoP()} % y producto ${100 - pesoP()} % (si tiene notas de los dos; si no, el promedio de sus notas). El final del año es el promedio de los dos semestres. Es una estimación con las notas de la intranet: la nota oficial es la del libro de clases.</p>
          <div class="in-anio__marco"><table class="in-anio__tabla"><caption class="in-oculto">Promedios del año de ${esc(asig)} de ${esc(cur.curso)}</caption>
            <thead><tr><th scope="col" class="in-anio__num">N°</th><th scope="col" class="in-anio__est">Estudiante</th><th scope="col">1er sem.</th><th scope="col">2do sem.</th><th scope="col" class="in-anio__fin">Final del año</th></tr></thead>
            <tbody>${filas}</tbody>
            <tfoot><tr><td class="in-anio__num"></td><th scope="row" class="in-anio__est">Promedio del curso</th>${media(A.m1)}${media(A.m2)}${media(A.mf, true)}</tr></tfoot></table></div>
          ${A.uno ? `<p class="in-ayuda">* Con notas de un solo semestre: el final es la nota de ese semestre${A.uno === 1 ? " (1 estudiante)" : ` (${A.uno} estudiantes)`}.</p>` : ""}
          <div class="in-fila-botones in-anio__acc in-noprint"><button type="button" class="btn btn--suave btn--chico" data-a="anio-xls" data-s="${esc(asig)}">Descargar .xls</button>${info.libro ? `<button type="button" class="btn btn--suave btn--chico" data-a="libro-abrir" data-s="${esc(asig)}" data-sem="t">Pasar al libro de clases</button>` : ""}</div>`;
      return tit + `<section class="in-grupo in-anio${abierto ? " is-abierto" : ""}" aria-label="Promedios del año${materias.length > 1 ? " de " + esc(asig) : ""}">
          <h3 class="in-grupo__h"><button type="button" class="in-grupo__cab" data-a="grupo-abrir" data-k="${esc(k)}" aria-expanded="${abierto}">
            <span class="in-grupo__titulo">Promedios del año</span>
            <span class="in-grupo__res">1er semestre ${A.m1 != null ? coma(A.m1.toFixed(1)) : "–"} · 2do semestre ${A.m2 != null ? coma(A.m2.toFixed(1)) : "–"}${A.bajo ? ` · <b class="in-rojo">${A.bajo} bajo 4,0</b>` : ""}</span>
            <span class="in-grupo__ver">${abierto ? "Ocultar la tabla" : "Ver por estudiante"}</span>
            <span class="in-grupo__prom${A.mf != null && A.mf < 4 ? " is-bajo" : ""}"><strong>${A.mf != null ? coma(A.mf.toFixed(1)) : "–"}</strong><small>final del curso</small></span>
          </button></h3>
          ${abierto ? cuerpo : ""}
        </section>`;
    };
    const cuantas = (v) => (v === "t" ? deAsig.length : deAsig.filter((x) => x.semestre === v).length);
    const tabs = info.notasAnio ? [...SEMESTRES, ["t", "Todo el año"]] : SEMESTRES, vista = anual() ? "t" : sem;
    return `<section class="in-seccion">
        ${htmlAvisar()}
        <div class="in-opciones in-semestres${tabs.length > 2 ? " in-semestres--3" : ""}" role="group" aria-label="Semestre">${tabs.map(([v, nom]) => `<button type="button" class="in-opcion${v === vista ? " is-activa" : ""}" data-a="ev-sem" data-v="${v}" aria-pressed="${v === vista}">${nom}<small>${plural(cuantas(v), "evaluación", "evaluaciones")}</small></button>`).join("")}</div>
        ${vista === "t" ? `<p class="in-ayuda in-noprint">Para ver o cambiar cada evaluación, elige «Primer semestre» o «Segundo semestre».</p>` : htmlNotaWebclass(sem)}
        ${E.asignaturas.length ? `<div class="in-ev__nuevas in-noprint"><button type="button" class="btn btn--grande" data-a="ev-nueva">+ Nueva evaluación</button>
            <label class="btn btn--suave in-archivo">Cargar Excel<input type="file" id="inXlsLista" accept=".xlsx,.xls,.xlsm,.ods,.csv,.txt,.htm,.html" hidden></label></div>
            ${st.importar ? htmlImportar(false) : `<p class="in-ayuda in-noprint">Con «Cargar Excel» se crea una evaluación por cada columna de notas del archivo.</p>`}`
          : `<p class="in-ayuda">${E.jefe ? "Como profesor/a jefe ves las notas de todas las asignaturas del curso. " : ""}${PANEL ? "Este curso aún no tiene asignaturas anotadas." : cur && info.cursos.some((y) => y.curso === cur.curso) && !E.jefe ? "No encontré tus asignaturas de este curso: pide a la administración del colegio que las marque." : ""}</p>`}
        ${asigs.length > 1 ? `<div class="in-opciones" role="group" aria-label="Asignatura">${["", ...asigs].map((a) => `<button type="button" class="in-opcion${a === filtro ? " is-activa" : ""}" data-a="ev-filtro" data-v="${esc(a)}" aria-pressed="${a === filtro}">${esc(a || "Todas")}</button>`).join("")}</div>` : ""}
        ${info.ordenLista && cur.estudiantes.length ? `<p class="in-orden-link in-noprint">N° de lista: ${cur.ordenFijado ? "orden fijado por el curso" : "por apellido"}. <button type="button" class="btn-texto" data-a="orden-abrir">${cur.puedeOrdenar ? "Cambiar el orden de la lista" : "Ver el orden de la lista"}</button></p>` : ""}
        ${materias.length && (vista !== "t" || cur.estudiantes.length) ? materias.map(vista === "t" ? bloqueAnio : bloque).join("") : `<p class="vacio">${cur.estudiantes.length ? `Aún no hay evaluaciones ${vista === "t" ? "este año" : `del ${sem === "2" ? "segundo" : "primer"} semestre`} en este curso.` : "El curso aún no tiene estudiantes en la lista del colegio."}</p>`}
        ${E.asignaturas.length ? htmlVersiones("") : ""}
      </section>`;
  }
  function htmlEditorNotas() {
    const x = st.ev, E = cur.evs, nuevo = !x.id, lee = !x.puede;
    const r = resumenNotas(x), dos = conDos(x);
    const asig = lee || E.asignaturas.length < 2 ? `<p class="in-ev__fijo"><span>Asignatura</span><strong>${esc(x.asignatura)}</strong></p>`
      : `<label class="campo">Asignatura<select name="asignatura">${E.asignaturas.map((a) => `<option${a === x.asignatura ? " selected" : ""}>${esc(a)}</option>`).join("")}</select></label>`;
    const grupos = lee ? "" : `<fieldset class="in-ev__grupo"><legend>Va en</legend><div class="in-opciones" role="radiogroup" aria-label="Va en">${[...GRUPOS.map(([g, nom, n]) => [g, `${nom} (${n})`]), ["", "Sin grupo"]].map(([g, etq]) => `<label class="in-opcion"><input type="radio" name="grupo" value="${g}"${(x.grupo || "") === g ? " checked" : ""}><span>${esc(etq)}</span></label>`).join("")}</div></fieldset>`;
    const semestres = lee ? "" : `<fieldset class="in-ev__grupo"><legend>Semestre</legend><div class="in-opciones" role="radiogroup" aria-label="Semestre">${SEMESTRES.map(([v, nom]) => `<label class="in-opcion"><input type="radio" name="semestre" value="${v}"${(x.semestre || semVista()) === v ? " checked" : ""}><span>${nom}</span></label>`).join("")}</div></fieldset>`;
    const tipos = lee ? "" : `<div class="in-opciones in-ev__tipos" role="radiogroup" aria-label="Tipo">${TIPOS_EV.map((t) => `<label class="in-opcion"><input type="radio" name="tipo" value="${esc(t)}"${t === x.tipo ? " checked" : ""}><span>${esc(t)}</span></label>`).join("")}</div>`;
    const clase = (v) => { const n = leerNota(v); return n === null ? " is-mala" : typeof n === "number" && n < 4 ? " is-baja" : ""; };
    const casilla = (e, i, col, v, etq) => `<input id="nt-${col}-${i}" class="in-nota${clase(v)}" data-id="${esc(e.id)}" data-i="${i}" data-col="${col}" inputmode="decimal" autocomplete="off" maxlength="4" value="${esc(v)}"${lee ? " readonly" : ""} aria-label="${etq} de ${esc(e.nombre)}">`;
    const filas = cur.estudiantes.map((e, i) => {
      if (!dos) return `<li class="in-nota-fila"><span class="in-nota-n">${i + 1}</span><label for="nt-0-${i}">${esc(e.nombre)}</label>${casilla(e, i, 0, x.notas[e.id] == null ? "" : coma(x.notas[e.id]), "Nota")}</li>`;
      const par = x.partes[e.id] || ["", ""], f = notaDe(x, e.id);
      return `<li class="in-nota-fila in-nota-fila--dos"><span class="in-nota-n">${i + 1}</span><label for="nt-0-${i}">${esc(e.nombre)}</label>${casilla(e, i, 0, par[0] || "", "Proceso")}${casilla(e, i, 1, par[1] || "", "Producto")}<output class="in-nota-final${typeof f === "number" && f < 4 ? " is-baja" : ""}" id="nf-${i}">${typeof f === "number" ? coma(f.toFixed(1)) : "–"}</output></li>`;
    }).join("");
    const cabDos = dos ? `<li class="in-nota-fila in-nota-fila--dos in-nota-cab" aria-hidden="true"><span></span><span></span><span>Proceso<br>${pesoP()} %</span><span>Producto<br>${100 - pesoP()} %</span><span>Nota</span></li>` : "";
    const toggle = !lee && x.tipo === "Trabajo" ? `<label class="in-opcion in-dos"><input type="checkbox" name="dos"${dos ? " checked" : ""}><span>En dos partes: Proceso ${pesoP()} % y Producto ${100 - pesoP()} %</span></label>` : "";
    return `<form id="inEv" class="tarjeta in-editor in-ev-editor" novalidate>
        <div class="in-cab"><h2 class="mc-titulo">${nuevo ? "Nueva evaluación" : lee ? `${esc(x.tipo)} · ${esc(x.titulo)}` : "Editar evaluación"}</h2></div>
        ${lee ? `<p class="in-ayuda">${esc(x.asignatura)}${x.semestre === "2" ? " · 2° semestre" : x.semestre === "1" ? " · 1° semestre" : ""}${x.grupo ? " · " + esc(nombreGrupo(x.grupo)) : ""}${x.fecha ? " · " + esc(fechaCorta(x.fecha)) : ""}${x.por ? ` · la anotó ${esc(x.por)}` : ""}${dos ? ` · Proceso ${pesoP()} % y Producto ${100 - pesoP()} %` : ""}. Solo lectura.</p>` : `
        <div class="in-ev__campos">${asig}
          <label class="campo">Fecha<input type="date" name="fecha" value="${esc(x.fecha || "")}"></label></div>
        ${semestres}
        ${grupos}
        ${tipos}
        <label class="campo">Título<input name="titulo" maxlength="100" value="${esc(x.titulo || "")}" placeholder="Ej.: Fracciones" required></label>`}
        ${toggle}
        <div class="in-ev__xls in-noprint">
          ${lee ? "" : '<label class="btn btn--suave btn--chico in-archivo">Cargar Excel<input type="file" id="inXls" accept=".xlsx,.xls,.xlsm,.ods,.csv,.txt,.htm,.html" hidden></label>'}
          <button type="button" class="btn btn--suave btn--chico" data-a="ev-xls">Descargar .xls</button>
          ${lee ? "" : '<span class="in-ayuda">Por ejemplo, el que descargas de tu plataforma de notas.</span>'}
        </div>
        ${st.importar ? htmlImportar(dos) : ""}
        <p class="in-ev__resumen" id="inEvResumen">${htmlResumen(r)}</p>
        <ol class="in-notas${dos ? " in-notas--dos" : ""}">${cabDos}${filas}</ol>
        ${!lee && E.avisos ? '<p class="in-ayuda in-ev__avisos">Al guardar, a quienes tengan nota nueva (y a su apoderado) les llega un aviso al celular, sin la nota.</p>' : ""}
        ${lee ? "" : `<p class="in-ayuda">Escribe 6,5 o 65 y aprieta Enter para pasar al siguiente${dos ? ` de la misma columna. La nota se calcula sola: ${pesoP()} % el proceso y ${100 - pesoP()} % el producto` : ""}. También puedes pegar una columna de notas copiada de Excel.</p>`}
        <div id="inMsg">${msgHtml()}</div>
        <div class="in-acciones in-acciones--fijas">
          ${lee ? "" : '<button type="submit" class="btn">Guardar</button>'}
          <button type="button" class="btn btn--suave" data-a="ev-copiar">Copiar para Webclass</button>
          <button type="button" class="btn btn--suave" data-a="ev-cerrar">${lee || !st.evCambios ? "Volver" : "Cancelar"}</button>
        </div>
        ${!nuevo && !lee ? '<button type="button" class="btn-texto in-quitar" data-a="ev-borrar">Borrar esta evaluación</button>' + htmlVersiones(x.id) : ""}
      </form>`;
  }
  // Copias guardadas antes de cada cambio (de una evaluación) o las evaluaciones borradas (id vacío)
  function htmlVersiones(id) {
    const v = st.versiones && st.versiones.para === id ? st.versiones : null;
    const titulo = id ? "Versiones anteriores" : "Recuperar una evaluación borrada";
    if (!v) return `<button type="button" class="btn-texto in-versiones-abrir in-noprint" data-a="ev-versiones" data-id="${esc(id)}">${titulo}</button>`;
    const cuando = (t) => new Date(t).toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const fila = (h) => `<li class="in-version"><span><strong>${id ? cuando(h.guardada || h.t) : `${esc(h.tipo)} · ${esc(h.titulo)}`}</strong>
        <span class="in-ev__datos">${id ? "" : `${esc(h.asignatura)} · borrada el ${cuando(h.t)} · `}${plural(h.conNota, "nota", "notas")}${h.por ? ` · ${esc(h.por)}` : ""}</span></span>
        <button type="button" class="btn btn--suave" data-a="ev-recuperar" data-h="${h.h}">Recuperar</button></li>`;
    return `<section class="in-versiones in-noprint"><h3>${titulo}</h3>
        ${v.cargando ? '<p class="in-ayuda">Buscando…</p>' : v.lista.length ? `<p class="in-ayuda">${id ? "Antes de cada cambio se guarda una copia. Al recuperar una, lo que hay ahora también queda guardado." : "Se pueden recuperar durante 4 meses."}</p><ul class="in-evs">${v.lista.map(fila).join("")}</ul>`
          : `<p class="in-ayuda">${id ? "Esta evaluación aún no tiene cambios guardados." : "No hay evaluaciones borradas de tus asignaturas."}</p>`}
      </section>`;
  }
  /* ---------- .xls: descargar la evaluación y cargar notas desde un archivo ----------
     El .xls que se descarga es una tabla HTML (como los que descarga Webclass y la extensión «Notas a Webclass»).
     Se cargan esos, los Excel de verdad (.xlsx, .xls antiguo, .ods, con el lector del panel) y los .csv. */
  function descargarXls() {
    const x = st.ev, dos = conDos(x);
    const enc = dos ? ["N°", "Estudiante", "Proceso", "Producto", "Nota"] : ["N°", "Estudiante", "Nota"];
    const val = (v) => { const n = leerNota(v); return typeof n === "number" ? coma(n.toFixed(1)) : ""; };
    const filas = cur.estudiantes.map((e, i) => { const n = notaDe(x, e.id); const par = (x.partes || {})[e.id] || [];
      return [i + 1, e.nombre, ...(dos ? [val(par[0]), val(par[1])] : []), typeof n === "number" ? coma(n.toFixed(1)) : ""]; });
    bajarXls(`${cur.curso} - ${x.asignatura || ""} - ${x.tipo} ${x.titulo || "sin título"}`, enc, filas);
  }
  // Un .xls (tabla HTML que abre Excel; un texto que parta con = + - @ va marcado como texto, para que no sea una fórmula); el nombre del archivo, sin tildes ni símbolos (algunos navegadores los rechazan)
  function bajarXls(nombre, enc, filas) {
    const html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body><table border="1">'
      + "<tr>" + enc.map((c) => `<th>${esc(c)}</th>`).join("") + "</tr>" + filas.map((f) => "<tr>" + f.map((c) => `<td${/^[=+\-@]/.test(c) ? ' style=\'mso-number-format:"\\@"\'' : ""}>${esc(c)}</td>`).join("") + "</tr>").join("") + "</table></body></html>";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + html], { type: "application/vnd.ms-excel" }));
    a.download = nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[°º]/g, "").replace(/[^\x20-\x7e]/g, "").replace(/[\\/:*?"<>|]+/g, "-") + ".xls";
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  const plano = (v) => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  /* Vínculos: cuando un nombre del archivo no se reconoce («anahis cayo» y en la lista «Anahías Cayó»), el profesor
     elige quién es. Se recuerda en este equipo, por curso (nombre del archivo → código del estudiante), para la próxima carga.
     «-» = no está en el curso (solo para esa carga). */
  const VINCULOS = "idoc-intranet-vinculos";
  const vinculosGuardados = () => { try { const v = JSON.parse(localStorage.getItem(VINCULOS) || "{}"); return (v && v[cur.curso]) || {}; } catch (e) { return {}; } };
  function recordarVinculos(nuevos) {
    const buenos = Object.entries(nuevos || {}).filter(([k, id]) => k && id && id !== "-" && cur.estudiantes.some((e) => e.id === id));
    if (!buenos.length) return;
    try { const v = JSON.parse(localStorage.getItem(VINCULOS) || "{}") || {}; v[cur.curso] = { ...(v[cur.curso] || {}), ...Object.fromEntries(buenos) }; localStorage.setItem(VINCULOS, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ }
  }
  // Quién es un nombre del archivo: el elegido en esta carga, o el que calza sin dudas (ARCHIVOS.emparejar); "omitir" si se dijo que no está
  function quien(nombre) {
    const imp = st.importar, elegido = imp.vinculos[plano(nombre)];
    return elegido === "-" ? "omitir" : cur.estudiantes.find((x) => x.id === (elegido || imp.quienes.get(nombre))) || null;
  }
  // Las notas de una columna del archivo. Si alguien viene más de una vez con notas distintas, no se elige una: queda sin nota y se avisa
  function repartir(c) {
    const imp = st.importar, notas = {}, faltan = new Set(), dobles = new Map();
    for (const f of imp.datos) {
      const v = leerNota(f[c]), nombre = f[imp.colNombre];
      if (typeof v !== "number") continue;
      const e = quien(nombre);
      if (e === "omitir" || (!e && window.ARCHIVOS.esResumen(nombre))) continue;
      if (!e) faltan.add(nombre || "(sin nombre)");
      else if (e.id in notas && notas[e.id] !== v) dobles.set(e.id, e.nombre);
      else notas[e.id] = v;
    }
    for (const id of dobles.keys()) delete notas[id];
    return { notas, faltan: [...faltan], dobles: [...dobles.values()] };
  }
  const hasta6 = (l) => `${l.slice(0, 6).join(", ")}${l.length > 6 ? ` y ${l.length - 6} más` : ""}`;
  const pendientes = (faltan, dobles) => `${faltan.length ? ` No encontré en la lista a: ${hasta6(faltan)}.` : ""}${dobles.length ? ` ${hasta6(dobles)} ${dobles.length > 1 ? "vienen" : "viene"} más de una vez con notas distintas: ${dobles.length > 1 ? "les" : "le"} falta la nota, ponla a mano.` : ""}`;
  // Dos nombres de asignatura que son la misma («Lenguaje» y «Lenguaje y Comunicación», «Matemática» y «Matemáticas»)
  const mismaAsig = (a, b) => {
    const x = plano(a), y = plano(b);
    if (!x || !y) return false;
    if (x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)))) return true;
    const p = x.split(" ")[0], q = y.split(" ")[0];
    return p.length >= 5 && q.length >= 5 && (p.startsWith(q) || q.startsWith(p));
  };
  // El Excel de «Descargar todas las notas» (extensión «Notas a Webclass»): una hoja «Resumen» (Curso, Asignatura,
  // Semestre… Hoja) y una hoja por curso, asignatura y semestre. Se toma la de este curso: la de la asignatura que se mira
  // (o una de las del profesor) y el semestre que se mira. Sin hoja de este curso, se dice qué cursos trae.
  function hojaDeTodas(X, wb, ctx) {
    if (!wb.Sheets.Resumen) return null;
    const r = X.utils.sheet_to_json(wb.Sheets.Resumen, { header: 1, raw: false, defval: "" });
    const c = (r[0] || []).map(plano), iH = c.indexOf("hoja");
    if (c[0] !== "curso" || c[1] !== "asignatura" || c[2] !== "semestre" || iH < 0) return null;
    const filas = r.slice(1).map((f) => ({ curso: String(f[0] || "").trim(), asig: String(f[1] || "").trim(), sem: semestreDeArchivo(String(f[2] || "")), hoja: String(f[iH] || "").trim() }))
      .filter((f) => f.hoja && wb.Sheets[f.hoja]);
    const yo = codigoCurso(ctx.curso), cursos = [...new Set(filas.map((f) => codigoCurso(f.curso) || f.curso))];
    const mias = filas.filter((f) => yo && codigoCurso(f.curso) === yo);
    if (!mias.length) return { hoja: "", cursos };
    const asigDe = (a) => (ctx.asignaturas || []).find((x) => mismaAsig(x, a)) || "";
    const punt = (f) => (ctx.asig && mismaAsig(ctx.asig, f.asig) ? 8 : 0) + (asigDe(f.asig) ? 4 : 0) + (f.sem === ctx.sem ? 2 : 0);
    const mejor = mias.slice().sort((a, b) => punt(b) - punt(a))[0];
    return { ...mejor, asigAqui: asigDe(mejor.asig), otras: mias.length - 1, cursos };
  }
  // Un Excel de verdad (.xlsx, .xls antiguo, .ods), como filas de texto (los números, a una décima). Con una hoja por curso, se toma la que
  // trae a más estudiantes de este; entre varias de este curso, la de la asignatura o el semestre que se mira, y si no, la que tiene más notas
  function filasDeExcel(X, { libro, tipo }, ctx = {}) {
    const wb = X.read(libro, { type: tipo });
    const comoFilas = (hoja) => X.utils.sheet_to_json(wb.Sheets[hoja], { header: 1, raw: true, defval: "", blankrows: false })
      .map((f) => Array.from(f, (v) => (typeof v === "number" ? String(Math.round(v * 10 + 1e-9) / 10) : typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "")));
    const todas = hojaDeTodas(X, wb, ctx);
    if (todas) return { filas: todas.hoja ? comoFilas(todas.hoja) : [], hoja: todas.hoja, todas };
    const hojas = wb.SheetNames.map((hoja) => {
      const filas = comoFilas(hoja), N = window.ARCHIVOS.notasDe(filas, leerNota), suyos = window.ARCHIVOS.emparejar(N.datos.map((f) => f[N.colNombre]).filter(Boolean), cur.estudiantes);
      return { hoja, filas, de: [...suyos.values()].filter(Boolean).length, aqui: (ctx.asig && mismaAsig(ctx.asig, hoja) ? 2 : 0) + (semestreDeArchivo(hoja) === ctx.sem ? 1 : 0),
        n: filas.reduce((s, f) => s + f.filter((v) => typeof leerNota(v) === "number").length, 0) };
    });
    const tope = Math.max(0, ...hojas.map((h) => h.de)), mejor = hojas.filter((h) => h.de >= tope * 0.7).sort((a, b) => b.aqui - a.aqui || b.n - a.n)[0];
    return { filas: mejor ? mejor.filas : [], hoja: mejor && hojas.length > 1 ? mejor.hoja : "" };
  }
  async function leerArchivo(archivo, asigPedida) {
    // Un .csv, un .txt o un «.xls» de Webclass (o de aquí), que por dentro es una página web, vienen con sus filas (base/archivos.js)
    const leido = window.ARCHIVOS.leer(await archivo.arrayBuffer());
    let filas = leido.filas, hoja = "", todas = null;
    if (!filas) {
      let X;
      try { X = await cargarXLSX(); } catch (e) { mensaje("No pude abrir el lector de Excel. Revisa tu conexión e inténtalo de nuevo."); return; }
      const ctx = { curso: cur.curso, sem: st.ev ? st.ev.semestre || semVista() : semVista(), asig: asigPedida || (st.ev ? st.ev.asignatura : st.evFiltro), asignaturas: cur.evs.asignaturas };
      try { ({ filas, hoja, todas } = filasDeExcel(X, leido, ctx)); } catch (e) {
        mensaje(/password/i.test(String(e && e.message)) ? "Ese Excel tiene contraseña. Quítasela (o guarda una copia sin contraseña) y cárgalo de nuevo." : "No pude leer ese Excel. Prueba guardándolo de nuevo desde Excel como «Libro de Excel (.xlsx)».");
        return;
      }
    }
    if (todas && !todas.hoja) { mensaje(`Ese Excel (el de «Descargar todas las notas») no trae notas de ${cur.curso}${todas.cursos.length ? `: trae ${todas.cursos.join(", ")}` : ""}.`); return; }
    filas = filas.filter((f) => f.some(Boolean));
    if (!filas.length) { mensaje("El archivo está vacío."); return; }
    const { cols, datos, colNombre, otra } = window.ARCHIVOS.notasDe(filas, leerNota);
    if (!cols.length) { mensaje("No encontré notas en el archivo (van de 1,0 a 7,0)."); return; }
    // Para «una evaluación por columna»: el tipo según el título, y se dejan sin marcar los promedios
    // (y, en un trabajo descargado de aquí con Proceso, Producto y Nota, las dos partes)
    const final = cols.some((k) => /^nota\b/i.test(k.etq)) && cols.some((k) => /proceso|producto/i.test(k.etq));
    const omitir = (k) => k.no || OMITIR_COL.test(k.etq) || (final && !/^nota\b/i.test(k.etq));
    const todasOmit = cols.every(omitir);
    cols.forEach((k) => { k.tipo = tipoDeTitulo(k.etq); k.crear = todasOmit || !omitir(k); k.promedio = !todasOmit && OMITIR_COL.test(k.etq); });
    // Hoja de «Descargar todas las notas»: las parciales de N1 van a proceso y las de N2 a producto, como «Columna 1, 2…»
    // (igual que «Copiar para Webclass»); N1 y N2 con parciales son promedios; el examen no se crea solo
    if (todas) {
      const conPartes = new Set(cols.map((k) => (/^n(\d+)\.\d+$/i.exec(k.etq) || [])[1]).filter(Boolean));
      const g = (x) => (x === "1" ? "proceso" : x === "2" ? "producto" : "");
      for (const k of cols) {
        const m = /^n(\d+)\.(\d+)$/i.exec(k.etq), n = /^n(\d+)$/i.exec(k.etq);
        if (m) Object.assign(k, { grupo: g(m[1]), etq: +m[1] <= 2 ? `Columna ${m[2]}` : `N${m[1]} columna ${m[2]}`, crear: true, promedio: false });
        else if (n && conPartes.has(n[1])) Object.assign(k, { crear: false, promedio: true });
        else if (n) Object.assign(k, { grupo: g(n[1]), crear: true, promedio: false });
        else if (/^ex/i.test(k.etq)) Object.assign(k, { grupo: "", crear: false, promedio: false });
        k.tipo = tipoDeTitulo(k.etq);
      }
    }
    const E = cur.evs;
    // El grupo: el que dice el archivo («Notas N1.xls», «Promedio N2»), o el de la evaluación abierta, o proceso
    const grupo = grupoDeArchivo([archivo.name, hoja, ...cols.filter((k) => OMITIR_COL.test(k.etq)).map((k) => k.etq)].join(" ")) || (st.ev ? st.ev.grupo || "" : "proceso");
    // El semestre: el que dice el archivo («2do semestre»), o el de la evaluación abierta, o el que se está mirando
    const semestre = (todas && todas.sem) || semestreDeArchivo([archivo.name, hoja].join(" ")) || (st.ev ? st.ev.semestre || semVista() : semVista());
    // Si el nombre del archivo dice otro curso, u otro semestre que la evaluación abierta, se avisa (no se impide)
    const cA = codigoCurso(archivo.name), cY = codigoCurso(cur.curso), sA = semestreDeArchivo(archivo.name);
    const otroCurso = cA && cY && cA !== cY ? cA : "", otroSem = st.ev && sA && (st.ev.semestre || "") && sA !== st.ev.semestre ? sA : "";
    st.importar = { cols, datos, colNombre, nombre: archivo.name, hoja, grupo: todas ? "" : grupo, semestre, otroCurso, otroSem, vinculos: {}, todas, archivo, otra,
      asig: st.ev ? "" : todas && todas.asigAqui ? todas.asigAqui : (st.evFiltro && E.asignaturas.includes(st.evFiltro) ? st.evFiltro : E.asignaturas[0]) };
    // Los nombres con notas que no se reconocen: se ofrece elegir quién es cada uno (con una sugerencia si hay uno parecido)
    // (si solo comparte los apellidos, se dice a quién se parece, pero no se deja marcado: puede ser un hermano o hermana)
    const A = window.ARCHIVOS, antes = vinculosGuardados(), quienes = (st.importar.quienes = A.emparejar(datos.map((f) => f[colNombre]).filter(Boolean), cur.estudiantes, (n) => cur.estudiantes.some((e) => e.id === antes[plano(n)]) && antes[plano(n)]));
    const usados = new Set(quienes.values()), conNota = datos.filter((f) => f[colNombre] && cols.some((k) => typeof leerNota(f[k.c]) === "number")).map((f) => f[colNombre]), sinReconocer = [];
    for (const nombre of new Set(conNota)) if (!quienes.get(nombre) && !A.esResumen(nombre) && !sinReconocer.some((x) => plano(x.nombre) === plano(nombre))) sinReconocer.push({ nombre });
    for (const x of sinReconocer) {
      const p = A.parecido(x.nombre, cur.estudiantes, usados);
      if (p && p.seguro) { x.sug = st.importar.vinculos[plano(x.nombre)] = p.id; usados.add(p.id); } else if (p) x.casi = p.id;
    }
    st.importar.faltan = sinReconocer;
    const utiles = cols.filter((k) => !k.promedio && !k.no);
    // (con un aviso de otro curso o semestre se muestra el cuadro, para que se lea antes de seguir)
    const directo = !sinReconocer.length && !otroCurso && !otroSem && !todas;
    if (directo && !st.ev && utiles.length === 1) { abrirConColumna(utiles[0]); return; }
    if (directo && st.ev && cols.filter((k) => !k.no).length === 1 && !conDos(st.ev)) { usarColumna(cols.find((k) => !k.no).c, -1); return; }
    st.msg = null; pintarEditor();
  }
  // Desde la lista, con una sola columna de notas (sin contar un promedio): una evaluación nueva con esas notas, para revisarla y guardarla
  function abrirConColumna(k) {
    const imp = st.importar;
    st.ev = { id: "", asignatura: imp.asig, tipo: k.tipo, titulo: tituloGenerico(k.etq) ? "" : k.etq, fecha: hoyIso(), grupo: imp.todas ? k.grupo || "" : imp.grupo, semestre: imp.semestre || semVista(), notas: {}, partes: {}, dos: k.tipo !== "Trabajo", puede: true };
    st.evCambios = false; st.versiones = null;
    usarColumna(k.c, -1); window.scrollTo(0, 0);
  }
  // La evaluación que ya existe con ese título en esa asignatura (para agregarle las notas en vez de repetirla)
  // (se comparan también los números: «Columna 1» y «Columna 2» son distintas)
  const mismoTitulo = (v) => String(v || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  // («Columna 1» de N1 y de N2, o del 1° y del 2° semestre, son distintas: se busca en el mismo semestre y grupo, o entre las sin grupo)
  function existente(asig, titulo, sem, g) {
    const c = cur.evs.evaluaciones.filter((x) => x.puede && x.asignatura === asig && x.semestre === sem && mismoTitulo(x.titulo) === mismoTitulo(titulo));
    return c.find((x) => (x.grupo || "") === (g || "")) || c.find((x) => !x.grupo) || null;
  }
  // Una evaluación por cada columna marcada del archivo (o, si ya existe una con ese título, se le agregan las notas)
  function crearEvaluaciones() {
    const imp = st.importar, enEditor = !!st.ev;
    const marcadas = [...caja().querySelectorAll(".in-importar__crear input[type=checkbox]:checked")].map((i) => imp.cols.find((k) => k.c === +i.dataset.c)).filter(Boolean);
    if (!marcadas.length) { mensaje("Marca al menos una columna."); return; }
    const asig = enEditor ? st.ev.asignatura : imp.asig, fecha = (enEditor && st.ev.fecha) || hoyIso();
    const r = caja().querySelector('input[name="inImpGrupo"]:checked'), gElegido = r ? r.value : imp.grupo || "";
    const r2 = caja().querySelector('input[name="inImpSem"]:checked'), sem = r2 ? r2.value : imp.semestre || semVista();
    recordarVinculos(imp.vinculos);
    trabajar(async () => {
      const creadas = [], sumadas = [], faltan = new Set(), dobles = new Set();
      let avisos = 0;
      let error = null;
      try {
        for (const k of marcadas) {
          const r = repartir(k.c), notas = Object.fromEntries(Object.entries(r.notas).map(([id, v]) => [id, v.toFixed(1)]));
          for (const x of r.faltan) faltan.add(x);
          for (const x of r.dobles) dobles.add(x);
          // El nombre que le puso el profesor en el cuadro (o el de la columna)
          const titulo = String(k.titulo == null ? k.etq : k.titulo).replace(/\s+/g, " ").trim().slice(0, 100) || k.etq;
          const g = imp.todas ? k.grupo || "" : gElegido;
          if (g) st.abiertos.add(asig + "|" + g + "|" + sem);
          const ya = existente(asig, titulo, sem, g) || existente(asig, k.etq, sem, g);
          if (!Object.keys(notas).length || (ya && (ya.partes || (enEditor && ya.id === st.ev.id)))) continue;
          // (a la que ya existe se le agregan las notas; el nombre solo cambia si el profesor escribió otro en el cuadro)
          const rj = await conSesion("/curso/evaluaciones/guardar", ya ? { curso: cur.curso, id: ya.id, base: ya.t, notas, ...(k.titulo != null || mismoTitulo(ya.titulo) !== mismoTitulo(titulo) ? { titulo } : {}), ...(g ? { grupo: g } : {}) }
            : { curso: cur.curso, id: "", asignatura: asig, tipo: titulo !== k.etq ? tipoDeTitulo(titulo) : k.tipo, titulo, fecha, grupo: g, semestre: sem, notas });
          avisos += (rj && rj.avisos) || 0;
          (ya ? sumadas : creadas).push(`«${titulo}»`);
        }
      } catch (e) { error = e; }
      st.importar = null; st.sem = sem;
      if (enEditor && !st.ev.id && !st.evCambios) st.ev = null;
      await cargarNotas();
      const hecho = [creadas.length ? `Creé ${plural(creadas.length, "evaluación", "evaluaciones")} (${creadas.join(", ")})` : "", sumadas.length ? `${creadas.length ? "y agregué" : "Agregué"} las notas a ${sumadas.length === 1 ? "la que ya existía" : "las que ya existían"} (${sumadas.join(", ")})` : ""].filter(Boolean).join(" ");
      const falta = pendientes([...faltan], [...dobles]);
      if (error) { fallo(error); if (hecho) st.msg = { texto: `${hecho}, pero después algo falló: ${st.msg ? st.msg.texto : "inténtalo de nuevo"}`, tipo: "error" }; }
      else st.msg = { texto: hecho ? `${hecho} en ${asig}, ${sem === "2" ? "segundo" : "primer"} semestre${!imp.todas && gElegido ? ` («${nombreGrupo(gElegido)}»)` : ""}. Ábrelas para revisarlas.${avisos ? " Las familias con nota nueva recibirán un aviso." : ""}${falta}` : "No había notas nuevas para guardar.", tipo: falta ? "error" : "ok" };
      pintar(); window.scrollTo(0, 0);
    });
  }
  function usarColumna(c, destino) {
    const imp = st.importar, x = st.ev, r = repartir(c), falta = pendientes(r.faltan, r.dobles), n = Object.keys(r.notas).length;
    recordarVinculos(imp.vinculos);
    for (const [id, v] of Object.entries(r.notas)) {
      const t = coma(v.toFixed(1));
      if (destino < 0) x.notas[id] = t;
      else { const par = (x.partes[id] = (x.partes[id] || ["", ""]).slice()); par[destino] = t; }
    }
    st.importar = null; st.evCambios = true;
    st.msg = { texto: `Cargué ${plural(n, "nota", "notas")} de «${imp.nombre}»${imp.hoja ? ` (hoja «${imp.hoja}»)` : ""}${destino >= 0 ? (destino ? " en Producto" : " en Proceso") : ""}. Revísalas y aprieta Guardar.${falta}${imp.otra ? " Más abajo en la hoja hay otra tabla con otros títulos: tomé solo la primera." : ""}`, tipo: falta || imp.otra ? "error" : "ok" };
    pintarEditor();
  }
  function htmlImportar(dos) {
    const imp = st.importar, enEditor = !!st.ev, E = cur.evs, varias = imp.cols.length > 1;
    const de = `«${esc(imp.nombre)}»${imp.hoja ? ` (hoja «${esc(imp.hoja)}»)` : ""}`;
    // Nombres que no se reconocieron: elegir quién es cada uno (se recuerda para la próxima carga de este curso)
    const faltan = imp.faltan || [];
    const opciones = (sel) => `<option value=""${!sel ? " selected" : ""}>Elige quién es…</option><option value="-"${sel === "-" ? " selected" : ""}>No está en este curso</option>`
      + cur.estudiantes.map((e) => `<option value="${esc(e.id)}"${sel === e.id ? " selected" : ""}>${esc(e.nombre)}</option>`).join("");
    const vincular = !faltan.length ? "" : `<div class="in-vincular">
        <strong>No reconocí ${faltan.length === 1 ? "a 1 estudiante" : `a ${faltan.length} estudiantes`} del archivo</strong>
        <p class="in-ayuda">Elige quién es en la lista del curso${faltan.some((x) => x.sug) ? " (dejé marcado el nombre más parecido: revísalo)" : ""}. Lo recuerdo en este equipo para la próxima vez.</p>
        <ul>${faltan.map((x, i) => { const sel = imp.vinculos[plano(x.nombre)] || "";
          return `<li><span class="in-vincular__de">«${esc(x.nombre)}»</span><select class="in-vincular__sel" data-v="${i}" aria-label="¿Quién es «${esc(x.nombre)}»?">${opciones(sel)}</select>${x.sug && sel === x.sug ? '<small class="in-ayuda">parecido</small>' : x.casi ? `<small class="in-ayuda">¿Es «${esc((cur.estudiantes.find((e) => e.id === x.casi) || {}).nombre)}»? Se parecen, pero no son iguales.</small>` : ""}</li>`; }).join("")}</ul>
      </div>`;
    const usar = !enEditor ? "" : `<strong>¿Qué columna de ${de} quieres usar${varias ? " en esta evaluación" : ""}?</strong>
        <ul>${imp.cols.map((k) => `<li><span>${esc(k.etq)} <small>(${plural(k.n, "nota", "notas")})</small></span>
          ${dos ? `<button type="button" class="btn btn--suave btn--chico" data-a="ev-usar" data-c="${k.c}" data-d="0">Proceso</button><button type="button" class="btn btn--suave btn--chico" data-a="ev-usar" data-c="${k.c}" data-d="1">Producto</button>`
            : `<button type="button" class="btn btn--suave btn--chico" data-a="ev-usar" data-c="${k.c}" data-d="-1">Usar</button>`}</li>`).join("")}</ul>`;
    const radios = (name, lista, actual) => `<div class="in-opciones" role="radiogroup">${lista.map(([v, etq]) => `<label class="in-opcion"><input type="radio" name="${name}" value="${v}"${actual === v ? " checked" : ""}><span>${esc(etq)}</span></label>`).join("")}</div>`;
    const utiles = imp.cols.filter((k) => !k.promedio && (!k.no || k.crear));
    let crear = "";
    if (varias && E.asignaturas.length && utiles.length) {
      const asig = enEditor ? st.ev.asignatura : imp.asig, sem = imp.semestre || semVista(), g = imp.grupo || "";
      const elegirAsig = !enEditor && E.asignaturas.length > 1 ? `<label class="campo">Asignatura<select id="inImpAsig">${E.asignaturas.map((x) => `<option${x === asig ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></label>` : "";
      const fila = (k) => {
        const titulo = k.titulo == null ? k.etq : k.titulo, gk = imp.todas ? k.grupo || "" : g;
        const ya = existente(asig, titulo, sem, gk) || existente(asig, k.etq, sem, gk), no = ya && (ya.partes || (enEditor && ya.id === st.ev.id));
        const nota = ya ? (no ? (ya.partes ? " · ya existe en dos partes: ábrela para cargarle las notas" : " · es la que estás editando: usa «Usar»") : " · ya existe: le agrego estas notas") : "";
        return `<li class="in-importar__fila"><input type="checkbox" data-c="${k.c}"${k.crear && !no ? " checked" : ""}${no ? " disabled" : ""} aria-label="Crear «${esc(titulo)}»">
          <span class="in-importar__datos"><input type="text" class="in-importar__nombre${tituloGenerico(titulo) ? " is-generico" : ""}" data-t="${k.c}" maxlength="100" value="${esc(titulo)}" aria-label="Nombre de la evaluación de la columna «${esc(k.etq)}»">
            <small>${esc(ya ? ya.tipo : k.tipo)} · ${plural(k.n, "nota", "notas")}${imp.todas ? ` · ${esc(gk ? nombreGrupo(gk) : "sin grupo")}` : ""}${nota}</small>
            <small class="in-importar__aviso"${tituloGenerico(titulo) ? "" : " hidden"}>Ponle un nombre que diga de qué es, por ejemplo «Prueba de fracciones».</small></span></li>`;
      };
      crear = `<strong>${enEditor ? "O crea una evaluación por columna" : `${de} trae ${utiles.length} columnas de notas: crea una evaluación por columna`}${enEditor || E.asignaturas.length > 1 ? "" : ` (${esc(asig)})`}</strong>
        ${elegirAsig}
        <fieldset class="in-ev__grupo"><legend>Semestre</legend>${radios("inImpSem", SEMESTRES, sem)}</fieldset>
        ${imp.todas ? "" : `<fieldset class="in-ev__grupo"><legend>Van en</legend>${radios("inImpGrupo", [...GRUPOS.map(([v, nom, n]) => [v, `${nom} (${n})`]), ["", "Sin grupo"]], g)}</fieldset>`}
        <p class="in-ayuda">Puedes cambiar el nombre de cada una aquí mismo.</p>
        <ul class="in-importar__crear">${utiles.map(fila).join("")}</ul>
        ${imp.cols.some((k) => k.promedio) ? `<p class="in-ayuda">${imp.cols.filter((k) => k.promedio).map((k) => `«${esc(k.etq)}»`).join(", ")} no se crea${imp.cols.filter((k) => k.promedio).length > 1 ? "n" : ""}: el promedio de cada grupo lo calcula la intranet.</p>` : ""}
        ${imp.cols.some((k) => k.no && !k.crear) ? `<p class="in-ayuda">${imp.cols.filter((k) => k.no && !k.crear).map((k) => `«${esc(k.etq)}»`).join(", ")} no se crea${imp.cols.filter((k) => k.no && !k.crear).length > 1 ? "n" : ""}: no son notas.</p>` : ""}
        <p class="in-ayuda">Cada una queda con la fecha de ${enEditor ? "esta evaluación" : "hoy"}; después puedes abrirla para cambiar el tipo, la fecha o alguna nota.</p>
        <div><button type="button" class="btn btn--chico" data-a="ev-crear">Crear las evaluaciones marcadas</button></div>`;
    } else if (!enEditor && utiles.length === 1) {
      // Una sola columna, desde la lista: después de elegir a quién no se reconoció, se abre la evaluación con esas notas
      crear = `<strong>${de}: «${esc(utiles[0].etq)}» (${plural(utiles[0].n, "nota", "notas")})</strong>
        <div><button type="button" class="btn btn--chico" data-a="ev-seguir" data-c="${utiles[0].c}">Seguir</button></div>`;
    }
    const T = imp.todas, semT = (x) => (x === "2" ? "2° semestre" : "1° semestre");
    const deTodas = !T ? "" : `<p class="in-ayuda">Es el Excel de «Descargar todas las notas»: tomé la hoja <strong>«${esc(T.hoja)}»</strong> (${esc(T.asig)}, ${semT(T.sem)}).${T.otras && !enEditor && E.asignaturas.length > 1 ? " Si querías otra asignatura de este curso, elígela abajo." : ""}</p>`
      + (T.asigAqui ? "" : `<p class="in-aviso">Ojo: esa hoja es de <strong>${esc(T.asig)}</strong>, que no está entre tus asignaturas de ${esc(cur.curso)}. Revisa antes de seguir.</p>`);
    const ojo = deTodas + (imp.otroCurso ? `<p class="in-aviso">Ojo: el nombre del archivo dice <strong>${esc(imp.otroCurso)}</strong> y este curso es <strong>${esc(cur.curso)}</strong>. Revisa que sea el archivo correcto antes de seguir.</p>`
      : imp.otroSem && enEditor ? `<p class="in-aviso">Ojo: el nombre del archivo dice <strong>${imp.otroSem === "2" ? "2° semestre" : "1° semestre"}</strong> y esta evaluación es del <strong>${st.ev.semestre === "2" ? "2° semestre" : "1° semestre"}</strong>. Revisa que sea el archivo correcto antes de seguir.</p>` : "");
    return `<div class="in-importar" role="group" aria-label="Notas del archivo">${ojo}${vincular}${usar}${usar && crear ? '<hr class="in-importar__sep">' : ""}${crear}
        <button type="button" class="btn-texto" data-a="ev-usar-no">Cancelar</button>
      </div>`;
  }
  const pintarEditor = () => { const y = window.scrollY; pintar(); window.scrollTo(0, y); };
  const htmlResumen = (r) => `<strong>${r.n} de ${r.total}</strong> con nota${r.prom != null ? ` · promedio <strong>${coma(r.prom.toFixed(1))}</strong>` : ""}${r.bajo ? ` · <b class="in-rojo">${r.bajo} bajo 4,0</b>` : ""}${r.malas ? ` · <b class="in-rojo">${r.malas} sin entender</b>` : ""}`;
  // En la lista de evaluaciones: «Cargar Excel» y la asignatura de las que se crean
  function prepararLista() {
    const xls = $("inXlsLista");
    if (xls) xls.addEventListener("change", () => { const a = xls.files && xls.files[0]; xls.value = ""; if (a) leerArchivo(a).catch(() => mensaje("No pude leer ese archivo.")); });
    const sel = $("inImpAsig");
    if (sel) sel.addEventListener("change", () => {
      if (!st.importar) return;
      // Con el Excel de todas las notas, otra asignatura es otra hoja: se vuelve a leer
      if (st.importar.todas && st.importar.archivo) { leerArchivo(st.importar.archivo, sel.value).catch(() => mensaje("No pude leer ese archivo.")); return; }
      st.importar.asig = sel.value; pintarEditor();
    });
    prepararImportar();
  }
  // En el cuadro del archivo: semestre y grupo (se vuelve a pintar para ver cuáles ya existen), nombres y vínculos
  function prepararImportar() {
    const c = caja().querySelector(".in-importar");
    if (!c || c.dataset.listo) return;
    c.dataset.listo = "1";
    c.addEventListener("change", (e) => {
      const t = e.target, imp = st.importar;
      if (!imp) return;
      if (t.name === "inImpGrupo" || t.name === "inImpSem") { e.stopPropagation(); imp[t.name === "inImpGrupo" ? "grupo" : "semestre"] = t.value; pintarEditor(); return; }
      if (t.classList.contains("in-vincular__sel")) { const x = (imp.faltan || [])[+t.dataset.v]; if (x) imp.vinculos[plano(x.nombre)] = t.value; }
    });
    // Enter en un nombre no guarda la evaluación abierta
    c.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.classList.contains("in-importar__nombre")) e.preventDefault(); });
    c.addEventListener("input", (e) => {
      const t = e.target, imp = st.importar;
      if (!imp || !t.classList.contains("in-importar__nombre")) return;
      e.stopPropagation();
      const k = imp.cols.find((y) => y.c === +t.dataset.t);
      if (k) k.titulo = t.value;
      const gen = tituloGenerico(t.value), aviso = t.parentNode.querySelector(".in-importar__aviso");
      t.classList.toggle("is-generico", gen);
      if (aviso) aviso.hidden = !gen;
    });
  }
  function prepararNotas() {
    const f = $("inEv");
    if (!f) return;
    const casillas = [...f.querySelectorAll(".in-nota")];
    const marcar = (inp) => {
      const n = leerNota(inp.value);
      inp.classList.toggle("is-mala", n === null);
      inp.classList.toggle("is-baja", typeof n === "number" && n < 4);
    };
    const dos = conDos(st.ev);
    const resumen = () => { $("inEvResumen").innerHTML = htmlResumen(resumenNotas(st.ev)); };
    // Guarda lo escrito en la casilla y, en dos partes, recalcula la nota final de esa fila
    const anotar = (inp) => {
      if (!st.ev) return;
      const id = inp.dataset.id, v = inp.value.trim();
      if (!dos) { st.ev.notas[id] = v; return; }
      const par = (st.ev.partes[id] = (st.ev.partes[id] || ["", ""]).slice());
      par[+inp.dataset.col] = v;
      const f = notaDe(st.ev, id), o = $("nf-" + inp.dataset.i);
      if (o) { o.textContent = typeof f === "number" ? coma(f.toFixed(1)) : "–"; o.classList.toggle("is-baja", typeof f === "number" && f < 4); }
    };
    const enCol = (col, i) => $(`nt-${col}-${i}`);
    const cambio = () => {
      if (!st.evCambios) { st.evCambios = true; const b = f.querySelector('[data-a="ev-cerrar"]'); if (b) b.textContent = "Cancelar"; }
    };
    casillas.forEach((inp) => {
      inp.addEventListener("input", () => { anotar(inp); marcar(inp); resumen(); cambio(); });
      // Al salir de la casilla, «65» queda como «6,5»
      inp.addEventListener("blur", () => { const n = leerNota(inp.value); if (typeof n === "number") { inp.value = coma(n.toFixed(1)); anotar(inp); } });
      inp.addEventListener("keydown", (e) => {
        // Enter y las flechas bajan o suben por la misma columna
        if (e.key === "Enter" || (e.key === "ArrowDown")) { e.preventDefault(); const s2 = enCol(inp.dataset.col, +inp.dataset.i + 1); if (s2) { s2.focus(); s2.select(); } else inp.blur(); }
        if (e.key === "ArrowUp") { e.preventDefault(); const s2 = enCol(inp.dataset.col, +inp.dataset.i - 1); if (s2) { s2.focus(); s2.select(); } }
      });
      // Pegar una columna de Excel: llena desde esta casilla hacia abajo (si viene con nombre y nota, toma la última columna)
      inp.addEventListener("paste", (e) => {
        const t = (e.clipboardData || window.clipboardData).getData("text");
        const lineas = String(t || "").replace(/\r/g, "").split("\n").filter((l, i, a) => l.trim() || i < a.length - 1);
        if (lineas.length < 2) return;
        e.preventDefault();
        lineas.forEach((l, k) => { const inp2 = enCol(inp.dataset.col, +inp.dataset.i + k); if (!inp2) return; const celdas = l.split("\t"); inp2.value = celdas[celdas.length - 1].trim(); anotar(inp2); marcar(inp2); });
        resumen(); cambio();
      });
    });
    const xls = $("inXls");
    if (xls) xls.addEventListener("change", () => { const a = xls.files && xls.files[0]; xls.value = ""; if (a) leerArchivo(a).catch(() => mensaje("No pude leer ese archivo.")); });
    prepararImportar();
    f.addEventListener("input", (e) => { const t = e.target; if (t.name === "titulo" || t.name === "fecha" || t.name === "asignatura") { st.ev[t.name] = t.value; cambio(); } });
    f.addEventListener("change", (e) => {
      const t = e.target;
      if (t.name === "tipo" || t.name === "asignatura" || t.name === "fecha" || t.name === "grupo" || t.name === "semestre") { st.ev[t.name] = t.value; cambio(); }
      // Pasar a Trabajo (o volver) y el «en dos partes» cambian las casillas: se vuelve a pintar con lo escrito
      if (t.name !== "dos" && t.name !== "tipo") return;
      const hay = (o) => Object.values(o).some((v) => (Array.isArray(v) ? v.join("") : String(v || "")).trim());
      if (t.name === "dos") {
        if (t.checked && hay(st.ev.notas) && !hay(st.ev.partes) && !confirm("Las notas que ya escribiste quedan como «Producto». ¿Seguir?")) { t.checked = false; return; }
        st.ev.dos = t.checked; cambio();
      }
      if (t.name === "tipo" && t.value === "Trabajo" && !dos && hay(st.ev.notas)) st.ev.dos = false; // con notas ya escritas, no se parten solas
      if (conDos(st.ev) === dos && (st.ev.tipo === "Trabajo") === !!f.querySelector('[name="dos"]')) return;
      if (!dos && conDos(st.ev) && !hay(st.ev.partes)) cur.estudiantes.forEach((y) => { const v = String(st.ev.notas[y.id] || "").trim(); if (v) st.ev.partes[y.id] = ["", v]; });
      if (dos && !conDos(st.ev)) cur.estudiantes.forEach((y) => { const n = notaDe({ ...st.ev, tipo: "Trabajo", dos: true }, y.id); if (typeof n === "number") st.ev.notas[y.id] = coma(n.toFixed(1)); });
      const y = window.scrollY; pintar(); window.scrollTo(0, y);
    });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const x = st.ev;
      if (!String(x.titulo || "").trim()) { mensaje("Escribe el título, por ejemplo «Fracciones»."); f.querySelector('[name="titulo"]').focus(); return; }
      const malas = cur.estudiantes.filter((y) => notaDe(x, y.id) === null);
      if (malas.length) { mensaje(`Revisa ${malas.length === 1 ? "la nota de " + malas[0].nombre : malas.length + " notas en rojo"}: van de 1,0 a 7,0.`); return; }
      const incompletas = Object.values(deEv(x).partes).filter((par) => par.filter(Boolean).length === 1).length;
      if (incompletas && !confirm(`${incompletas === 1 ? "Un estudiante tiene" : incompletas + " estudiantes tienen"} solo una de las dos partes: quedan sin nota final hasta completar la otra. ¿Guardar igual?`)) return;
      trabajar(async () => {
        const j = await conSesion("/curso/evaluaciones/guardar", { curso: cur.curso, id: x.id || "", ...cambiosEv(x) }).catch(async (e) => {
          // Si mientras tanto la pasaron a dos partes (o la borraron), se traen las de ahora; la borrada queda aquí como una nueva
          if (e && e.datos && e.datos.cambio) { await cargarNotas(); if (e.datos.borrada) { x.id = ""; delete x.orig; } pintar(); }
          throw e;
        });
        quitarDeBorr("ev", cur.curso, x.id, x._k);
        st.sem = x.semestre || semVista(); st.ev = null; st.evCambios = false; st.versiones = null; st.importar = null;
        if (x.grupo) st.abiertos.add(x.asignatura + "|" + x.grupo + "|" + st.sem);
        await cargarNotas();
        st.msg = { texto: `Listo: guardada «${x.tipo} · ${String(x.titulo).trim()}» con ${plural(j.conNota, "nota", "notas")}.${j.avisos ? ` Les llegará un aviso a ${plural(j.avisos, "familia", "familias")} con nota nueva.` : ""}${j.junto ? ` Mientras la tenías abierta, ${info.nombre && j.junto === info.nombre ? "la guardaste también desde otro equipo" : `la guardó también ${j.junto}`}: quedaron los dos cambios juntos (si anotaron la misma nota, quedó la de ahora; la anterior está en «Versiones anteriores»).` : ""}`, tipo: "ok" };
        pintar(); window.scrollTo(0, 0);
      });
    });
    if (st.ev.puede && !st.ev.id && !st.ev.titulo) { const t = f.querySelector('[name="titulo"]'); if (t) t.focus(); }
  }
  async function copiarTexto(txt) {
    try { await navigator.clipboard.writeText(txt); return true; } catch (e) {
      const ta = document.createElement("textarea"); ta.value = txt; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand("copy"); } catch (e2) { ok = false; } ta.remove(); return ok;
    }
  }
  async function copiarWebclass() {
    const x = st.ev;
    const filas = cur.estudiantes.map((e) => [e.nombre, notaDe(x, e.id)]).filter(([, n]) => typeof n === "number");
    if (!filas.length) { mensaje("Todavía no hay notas para copiar."); return; }
    const ok = await copiarTexto(filas.map(([nom, n]) => `${nom}\t${coma(n.toFixed(1))}`).join("\n"));
    mensaje(ok ? `Copié ${plural(filas.length, "nota", "notas")} con sus nombres. En Webclass abre «Configurar N…», toca «Pegar notas» y pega con Ctrl+V.` : "No pude copiar. Inténtalo de nuevo.", ok ? "ok" : "error");
  }

  /* ---------- Gráficos de notas (interruptor «intranet_graficos») ----------
     Las notas del resumen de Webclass que sube UTP: una torta con cuántos estudiantes hay en cada tramo y una barra con la
     nota de cada uno (la raya es el 4,0). Bajo 4,0 en rojo; de 4,0 hacia arriba, azul cada vez más oscuro. */
  const TRAMOS = [
    { nombre: "Bajo 4,0", color: "#dc3c3d" },
    { nombre: "4,0 a 4,9", color: "#84b9f3" },
    { nombre: "5,0 a 5,9", color: "#257de0" },
    { nombre: "6,0 a 7,0", color: "#0f4a96" },
  ];
  const tramoDe = (v) => (v < 4 ? 0 : v < 5 ? 1 : v < 6 ? 2 : 3);
  const una = (v) => coma((Math.round(v * 10 + 1e-9) / 10).toFixed(1));
  const pctDe = (n, t) => (t ? Math.round((n / t) * 100) : 0);
  /* ---------- Observaciones del informe de notas (interruptor «intranet_observaciones», solo el profesor jefe) ----------
     Una observación sugerida por estudiante y periodo (1er semestre, 2do semestre o el año), que el profesor jefe revisa,
     cambia y guarda. Con ellas, el informe de notas de cada estudiante en PDF (como el de Webclass), para imprimir. */
  const PERIODOS_OBS = [["1", "1er semestre"], ["2", "2do semestre"], ["t", "Año completo"]];
  const perObs = () => st.obsPer || (hoyIso().slice(5) >= ((cur && cur.evs && cur.evs.segundoSemestre) || "07-01") ? "2" : "1");
  async function cargarObs(per, v) {
    const k = per;
    try { (cur.obs ||= {})[k] = await conSesion("/curso/observaciones", { curso: cur.curso, per, v: v || 0, informe: true }); cur.obsError = ""; }
    catch (e) {
      if (e && (e.salir || e.apagada)) { cur.obsError = e.apagada ? "Las observaciones aún no están activas." : ""; if (e.salir) fallo(e); return; }
      cur.obsError = (e && e.message) || "error";
    }
  }
  const obsEdit = (per) => ((st.obsTxt ||= {})[per] ||= {});
  const valorObs = (per, e) => { const m = obsEdit(per); return m[e.id] != null ? m[e.id] : e.texto != null ? e.texto : e.sugerencia; };
  const estadoObs = (per, e) => { const v = valorObs(per, e); return e.texto != null && v === e.texto ? "guardada" : e.texto == null && v === e.sugerencia ? "sugerencia" : "cambiada"; };
  const ESTADO_OBS = { guardada: ["Guardada", "in-chip--ok"], sugerencia: ["Sugerencia sin guardar", "in-chip--oro"], cambiada: ["Cambiada, sin guardar", "in-chip--oro"] };
  const chipObs = (s) => `<span class="in-chip ${ESTADO_OBS[s][1]}">${ESTADO_OBS[s][0]}</span>`;
  function datosObs(O, e) {
    const D = e.datos || {}, l = [];
    if (D.prom != null) l.push(`Promedio <b${D.prom < 4 ? ' class="in-rojo"' : ""}>${una(D.prom)}</b>${D.lugar ? ` (lugar ${D.lugar} de ${D.de}${O.cursoProm != null ? `; curso ${una(O.cursoProm)}` : ""})` : ""}`);
    if (D.antes != null && O.per !== "1") l.push(`1er semestre ${una(D.antes)}`);
    if (D.asis != null) l.push(`Asistencia <b${D.asis < 85 ? ' class="in-rojo"' : ""}>${coma(Math.round(D.asis * 10) / 10)} %</b>${O.cursoAsis != null ? ` (curso ${coma(O.cursoAsis)} %)` : ""}`);
    if ((D.bajo || []).length) l.push(`Bajo 4,0: <b class="in-rojo">${D.bajo.map((o) => `${esc(o.n)} ${una(o.v)}`).join(", ")}</b>`);
    if ((D.fuertes || []).length) l.push(`Sobre 6,0: ${D.fuertes.slice(0, 3).map((o) => `${esc(o.n)} ${una(o.v)}`).join(", ")}`);
    if (D.cambioSem != null && Math.abs(D.cambioSem) >= 0.5) l.push(D.cambioSem < 0 ? "bajó hacia el final del semestre" : "subió hacia el final del semestre");
    const an = [D.leves ? plural(D.leves, "leve", "leves") : "", D.graves ? plural(D.graves, "grave", "graves") : "", D.gravisimas ? plural(D.gravisimas, "gravísima", "gravísimas") : ""].filter(Boolean);
    l.push(an.length ? `Anotaciones y avisos: ${an.join(", ")}` : "Sin anotaciones");
    return l.join(" · ");
  }
  function htmlObservaciones() {
    if (cur.obsError) return `<section class="in-seccion"><p class="vacio">${esc(cur.obsError === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : cur.obsError)}</p><button type="button" class="btn btn--suave" data-a="obs-recargar">Reintentar</button></section>`;
    const per = perObs(), O = cur.obs && cur.obs[per];
    const selector = `<div class="in-opciones in-semestres in-noprint" role="group" aria-label="Periodo del informe">${PERIODOS_OBS.map(([v, nom]) => `<button type="button" class="in-opcion${v === per ? " is-activa" : ""}" data-a="obs-per" data-v="${v}" aria-pressed="${v === per}">${nom}</button>`).join("")}</div>`;
    if (!O) return `<section class="in-seccion">${selector}<p class="vacio">Cargando…</p></section>`;
    if (st.obsVer) return htmlInformes(O);
    const L = O.estudiantes, n = L.filter((e) => estadoObs(per, e) === "guardada").length;
    const tarjeta = (e) => {
      const s = estadoObs(per, e), v = valorObs(per, e);
      return `<li class="in-obs" data-obs="${esc(e.id)}">
          <div class="in-obs__cab"><span class="in-obs__n">${e.n}</span><strong>${esc(e.nombre)}</strong><span class="in-obs__estado">${chipObs(s)}</span></div>
          <p class="in-obs__datos">${datosObs(O, e)}</p>
          <label class="in-oculto" for="inObs-${esc(e.id)}">Observación de ${esc(e.nombre)}</label>
          <textarea id="inObs-${esc(e.id)}" class="in-obs__txt" rows="4" maxlength="1000" data-obs-id="${esc(e.id)}">${esc(v)}</textarea>
          <div class="in-obs__pie"><small class="in-obs__largo">${v.length} caracteres</small>
            <button type="button" class="btn btn--chico" data-a="obs-guardar" data-id="${esc(e.id)}">Guardar</button>
            ${v !== e.sugerencia ? `<button type="button" class="btn btn--suave btn--chico" data-a="obs-sugerida" data-id="${esc(e.id)}">Usar la sugerencia</button>` : ""}
            <button type="button" class="btn btn--suave btn--chico" data-a="obs-copiar" data-id="${esc(e.id)}">Copiar</button>
            <button type="button" class="btn btn--suave btn--chico" data-a="obs-ver" data-id="${esc(e.id)}">Ver informe</button></div>
        </li>`;
    };
    return `<section class="in-seccion in-obs-sec">
        ${selector}
        ${O.conWebclass ? "" : `<p class="in-aviso">Aún no están las notas de Webclass del ${per === "1" ? "1er" : "2do"} semestre de este curso: las sugerencias solo miran la asistencia y las anotaciones. UTP las sube en el panel («Notas de Webclass»).</p>`}
        <p class="in-ayuda">Cada observación es una sugerencia que sale de las notas de Webclass ${per === "t" ? "del año (con el 2do semestre)" : "del semestre"}, si subió o bajó, la asistencia y las anotaciones e avisos de Inspectoría${per === "t" ? " del año" : " del semestre"}, comparados con el resto del curso. No nombra las faltas ni compara a la baja con los compañeros. Revísala, cámbiala si quieres y guárdala.</p>
        <div class="in-obs__acc in-noprint">
          <button type="button" class="btn" data-a="obs-guardar-todas">Guardar todas</button>
          <button type="button" class="btn btn--suave" data-a="obs-ver" data-id="">Informes en PDF</button>
          <button type="button" class="btn btn--suave" data-a="obs-otra">Sugerir otra redacción</button>
          <button type="button" class="btn btn--suave" data-a="obs-copiar-todas">Copiar todas</button>
          <button type="button" class="btn btn--suave" data-a="obs-xls">Descargar Excel</button>
        </div>
        <p class="in-ayuda in-obs__cuenta">${n} de ${L.length} guardadas. «Sugerir otra redacción» cambia solo las que no has escrito tú.</p>
        <ol class="in-obs__lista">${L.map(tarjeta).join("")}</ol>
      </section>`;
  }
  // Al escribir: se guarda el texto en la pantalla (sin volver a dibujar) y se pone al día el estado y el largo
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (!t || !t.dataset || !t.dataset.obsId || !cur || !cur.obs) return;
    const per = perObs(), O = cur.obs[per], x = O && O.estudiantes.find((y) => y.id === t.dataset.obsId);
    if (!x) return;
    obsEdit(per)[x.id] = t.value;
    const li = t.closest(".in-obs");
    if (li) { li.querySelector(".in-obs__estado").innerHTML = chipObs(estadoObs(per, x)); li.querySelector(".in-obs__largo").textContent = `${t.value.length} caracteres`; }
  });
  async function guardarObs(lista) {
    const per = perObs(), O = cur.obs[per];
    await conSesion("/curso/observaciones/guardar", { curso: cur.curso, per, lista: lista.map((e) => { const v = valorObs(per, e).replace(/\s+/g, " ").trim(); return { id: e.id, texto: v, auto: v === e.sugerencia }; }) });
    const t = Date.now();
    lista.forEach((e) => { const v = valorObs(per, e).replace(/\s+/g, " ").trim(); if (v) { e.texto = v; e.auto = v === e.sugerencia; e.t = t; } else delete e.texto; delete obsEdit(per)[e.id]; });
    instantanea();
    return O;
  }

  /* El informe de notas de cada estudiante, como el de Webclass: encabezado, notas de cada asignatura con cada N (y su %),
     P.P, examen y P.F; el detalle de las notas acumulativas; las notas que no influyen y la observación. «Año completo»: los
     dos semestres lado a lado y el promedio del año. Se imprime o se guarda en PDF (una hoja horizontal por estudiante). */
  const notaInf = (v) => (typeof v === "number" ? `<span${v < 4 ? ' class="in-rojo"' : ""}>${coma(v.toFixed(1))}</span>` : v ? esc(v) : "");
  const nCols = (filas) => Math.max(2, ...filas.flatMap((f) => (f ? f.a : [])).map((o) => (o.e || []).filter((x) => /^N\d+$/.test(x.k)).reduce((m, x) => Math.max(m, +x.k.slice(1)), 0)));
  function celdasSem(o, k) {
    if (!o) return Array.from({ length: k + 3 }, () => "<td></td>").join("");
    const e = o.e || [], nk = (i) => e.find((x) => x.k === "N" + i), pp = e.find((x) => x.k === "P.P"), ex = e.find((x) => x.k === "EX");
    const fin = o.c ? esc(o.c) : notaInf(o.v), mark = o.x ? "*" : "";
    return Array.from({ length: k }, (_, i) => { const x = nk(i + 1); return `<td>${x ? `${notaInf(x.v)}${x.w ? ` <small>(${x.w}%)</small>` : ""}` : ""}</td>`; }).join("")
      + `<td class="in-infn__pp">${pp ? notaInf(pp.v) : fin}${mark}</td><td class="in-infn__ne">${ex ? notaInf(ex.v) : ""}</td><td class="in-infn__pf">${fin}${mark}</td>`;
  }
  const detalleAcum = (o) => (o.e || []).filter((x) => Array.isArray(x.p) && x.p.some((y) => y != null)).map((x) => `${x.k}: ${x.p.map((y) => (y == null ? "–" : notaInf(y))).join(" | ")}`).join("&nbsp;&nbsp;&nbsp;");
  function promFinal(I, per) {
    if (per === "t") {
      if (I.pt && I.pt.pf != null) return I.pt.pf;
      const v = asigsInf(I).map((n) => finalAnual(I, n)).filter((x) => typeof x.v === "number" && !x.x).map((x) => x.v);
      return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10 + 1e-9) / 10 : null;
    }
    const f = I["p" + per];
    if (!f) return null;
    if (f.pf != null) return f.pf;
    const v = f.a.filter((o) => typeof o.v === "number" && !o.c && !o.x).map((o) => o.v);
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10 + 1e-9) / 10 : null;
  }
  const asigsInf = (I) => { const l = []; [I.p1, I.p2, I.pt].forEach((f) => (f ? f.a : []).forEach((o) => { if (!l.includes(o.n)) l.push(o.n); })); return l; };
  const deAsig = (f, n) => (f ? f.a.find((o) => o.n === n) : null);
  // Promedio del año de una asignatura: el del total de Webclass o el de los dos semestres
  function finalAnual(I, n) {
    const t = deAsig(I.pt, n), a = deAsig(I.p1, n), b = deAsig(I.p2, n);
    if (t && (t.v != null || t.c)) return { v: t.v, c: t.c, x: t.x };
    const c = (b && b.c) || (a && a.c);
    if (c) return { c, x: !!((a && a.x) || (b && b.x)) };
    const l = [a, b].filter((o) => o && typeof o.v === "number").map((o) => o.v);
    return { v: l.length ? Math.round((l.reduce((s, x) => s + x, 0) / l.length) * 10 + 1e-9) / 10 : null, x: !!((a && a.x) || (b && b.x)) };
  }
  function htmlUnInforme(O, e, txt, hoy) {
    const I = e.informe || {}, per = O.per, asis = per === "t" ? ((I.pt && I.pt.asis) ?? (I.p2 && I.p2.asis)) : (I["p" + per] || {}).asis;
    const pc = O.promCurso && O.promCurso[per], pf = promFinal(I, per), asigs = asigsInf(I);
    const cab = `<header class="in-infn__cab">
        <div class="in-infn__logo">${sitio && sitio.logo ? `<img src="${esc(sitio.logo)}" alt="">` : ""}<span><b>${esc(nombreColegio().toUpperCase())}</b></span></div>
        <div class="in-infn__fila3">
          <p>Fecha de emisión:<br><b>${esc(hoy)}</b></p>
          <div class="in-infn__titulo"><h2>INFORME DE NOTAS</h2><p>Año escolar: ${esc(O.anio)}</p>${pc != null ? `<p>Promedio general del curso: <b>${coma(pc.toFixed(1))}</b></p>` : ""}</div>
          <p>% Asistencia:<br><b>${asis != null ? coma(Math.round(asis * 10) / 10) + " %" : "–"}</b></p>
        </div>
        <div class="in-infn__alumno"><p><b>Estudiante:</b> ${esc(e.nombre)}<br><b>Profesor/a jefe:</b> ${esc(O.jefeNombre || cur.jefeNombre || "")}</p><p><b>RUN:</b> ${esc(I.run || "")}<br><b>Curso:</b> ${esc(cur.curso)}</p></div>
      </header>`;
    let tabla, det = "";
    if (per !== "t") {
      const f = I["p" + per], k = nCols([f]), nom = per === "1" ? "1er" : "2do";
      tabla = `<table class="in-infn__tabla"><thead><tr><th rowspan="2" class="in-infn__asig">Asignaturas</th><th colspan="${k + 3}">Notas ${nom} semestre</th></tr>
          <tr>${Array.from({ length: k }, (_, i) => `<th>N${i + 1}</th>`).join("")}<th>P.P</th><th>N.E</th><th>P.F</th></tr></thead>
        <tbody>${(f ? f.a : []).map((o) => `<tr><th scope="row" class="in-infn__asig">${esc(o.n)}</th>${celdasSem(o, k)}</tr>`).join("") || `<tr><td colspan="${k + 4}">Aún no hay notas de Webclass de este semestre.</td></tr>`}</tbody>
        <tfoot><tr><td colspan="${k + 3}" class="in-infn__prom">Promedio ${per === "2" ? "parcial" : "del semestre"} del estudiante:</td><td class="in-infn__pf"><b>${pf != null ? coma(pf.toFixed(1)) : "–"}</b></td></tr></tfoot></table>`;
      const filasDet = (f ? f.a : []).filter((o) => detalleAcum(o));
      if (filasDet.length) det = `<table class="in-infn__tabla in-infn__det"><thead><tr><th class="in-infn__asig">Asignaturas</th><th>Detalle de notas acumulativas ${nom} semestre</th></tr></thead>
          <tbody>${filasDet.map((o) => `<tr><th scope="row" class="in-infn__asig">${esc(o.n)}</th><td class="in-infn__acum">${detalleAcum(o)}</td></tr>`).join("")}</tbody></table>`;
    } else {
      const k1 = nCols([I.p1]), k2 = nCols([I.p2]);
      tabla = `<table class="in-infn__tabla in-infn__tabla--anio"><thead><tr><th rowspan="2" class="in-infn__asig">Asignaturas</th><th colspan="${k1 + 3}">Notas 1er semestre</th><th colspan="${k2 + 3}">Notas 2do semestre</th><th rowspan="2">P.P.G</th><th rowspan="2">N.E.G</th><th rowspan="2">P.F.G</th></tr>
          <tr>${Array.from({ length: k1 }, (_, i) => `<th>N${i + 1}</th>`).join("")}<th>P.P</th><th>N.E</th><th>P.F</th>${Array.from({ length: k2 }, (_, i) => `<th>N${i + 1}</th>`).join("")}<th>P.P</th><th>N.E</th><th>P.F</th></tr></thead>
        <tbody>${asigs.map((n) => { const a = deAsig(I.p1, n), b = deAsig(I.p2, n), fa = finalAnual(I, n), fin = fa.c ? esc(fa.c) : notaInf(fa.v), mark = fa.x ? "*" : "";
          return `<tr><th scope="row" class="in-infn__asig">${esc(n)}</th>${celdasSem(a, k1)}${celdasSem(b, k2)}<td class="in-infn__pp">${fin}${mark}</td><td class="in-infn__ne"></td><td class="in-infn__pf">${fin}${mark}</td></tr>`; }).join("")}</tbody>
        <tfoot><tr><td colspan="${k1 + k2 + 8}" class="in-infn__prom">Promedio final del estudiante:</td><td class="in-infn__pf"><b>${pf != null ? coma(pf.toFixed(1)) : "–"}</b></td></tr></tfoot></table>`;
    }
    return `<article class="in-infn">${cab}${tabla}${det}
        <p class="in-infn__nota">(*): La nota no influye en el promedio del estudiante. &nbsp; (–): Nota no ingresada. &nbsp; P.P: promedio antes del examen · N.E: nota del examen · P.F: promedio final.</p>
        <div class="in-infn__obs"><b>Observaciones:</b><p>${txt ? esc(txt) : "&nbsp;"}</p></div>
        <div class="in-infn__firmas"><span>Profesor/a jefe</span><span>Dirección</span></div>
      </article>`;
  }
  function htmlInformes(O) {
    const per = O.per, lista = st.obsVer === "todos" ? O.estudiantes : O.estudiantes.filter((e) => e.id === st.obsVer);
    const sinGuardar = lista.filter((e) => estadoObs(per, e) !== "guardada").length;
    const d = new Date(), hoy = `${["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"][d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
    const nom = PERIODOS_OBS.find(([v]) => v === per)[1];
    return `<section class="in-seccion in-infn-sec">
        <div class="in-libro__cab in-noprint">
          <div><h2 class="in-libro__h">Informe de notas · ${esc(nom)}</h2><p class="in-ayuda">${lista.length === 1 ? esc(lista[0].nombre) : plural(lista.length, "estudiante", "estudiantes")} · una hoja horizontal por estudiante</p></div>
          <div class="in-fila-botones"><button type="button" class="btn" data-a="obs-imprimir">Imprimir o guardar en PDF</button>${lista.length === 1 ? '<button type="button" class="btn btn--suave btn--chico" data-a="obs-ver" data-id="todos">Todos los estudiantes</button>' : ""}<button type="button" class="btn btn--suave btn--chico" data-a="obs-ver-cerrar">Volver</button></div>
        </div>
        <div class="in-opciones in-semestres in-noprint" role="group" aria-label="Periodo del informe">${PERIODOS_OBS.map(([v, n]) => `<button type="button" class="in-opcion${v === per ? " is-activa" : ""}" data-a="obs-per" data-v="${v}" aria-pressed="${v === per}">${n}</button>`).join("")}</div>
        ${sinGuardar ? `<p class="in-aviso in-noprint">${sinGuardar === 1 && lista.length === 1 ? "Esta observación no está guardada" : `${plural(sinGuardar, "observación no está guardada", "observaciones no están guardadas")}`}: el informe usa lo que está escrito en la pantalla. Guárdalas para no perderlas.</p>` : ""}
        <p class="in-ayuda in-noprint">Para el PDF: en la ventana de imprimir, elige «Guardar como PDF». Las notas son las del último Excel de Webclass que subió UTP.</p>
        <div class="in-infn-lista">${lista.map((e) => htmlUnInforme(O, e, valorObs(per, e).replace(/\s+/g, " ").trim(), hoy)).join("")}</div>
      </section>`;
  }
  async function cargarGraficos() {
    try { cur.graf = await conSesion("/curso/graficos", { curso: cur.curso }); cur.grafError = ""; }
    catch (e) {
      if (e && (e.salir || e.apagada)) { cur.grafError = e.apagada ? "Los gráficos de notas aún no están activos." : ""; if (e.salir) fallo(e); return; }
      cur.grafError = (e && e.message) || "error";
    }
  }
  // La torta (con un hoyo al medio, donde va el promedio): cada tramo con su parte; al tocarla, dice cuántos son
  function htmlTorta(cuentas, total, prom) {
    const C = 80, R = 76, r = 46, pt = (rad, a) => `${(C + rad * Math.cos(a)).toFixed(2)} ${(C + rad * Math.sin(a)).toFixed(2)}`;
    const tip = (i) => `${TRAMOS[i].nombre}: ${plural(cuentas[i], "estudiante", "estudiantes")} (${pctDe(cuentas[i], total)} %)`;
    let a0 = -Math.PI / 2, partes = "";
    const llenos = cuentas.filter((n) => n > 0).length;
    cuentas.forEach((n, i) => {
      if (!n) return;
      const atr = `fill="${TRAMOS[i].color}" data-tramo="${i}" data-tip="${esc(tip(i))}" tabindex="0" role="img" aria-label="${esc(tip(i))}"`;
      if (llenos === 1) { partes += `<path d="M ${pt(R, 0)} A ${R} ${R} 0 1 1 ${pt(R, Math.PI)} A ${R} ${R} 0 1 1 ${pt(R, 0)} Z M ${pt(r, 0)} A ${r} ${r} 0 1 0 ${pt(r, Math.PI)} A ${r} ${r} 0 1 0 ${pt(r, 0)} Z" fill-rule="evenodd" ${atr}/>`; return; }
      const a1 = a0 + (n / total) * 2 * Math.PI, g = a1 - a0 > Math.PI ? 1 : 0;
      partes += `<path d="M ${pt(R, a0)} A ${R} ${R} 0 ${g} 1 ${pt(R, a1)} L ${pt(r, a1)} A ${r} ${r} 0 ${g} 0 ${pt(r, a0)} Z" ${atr}/>`;
      a0 = a1;
    });
    return `<svg viewBox="0 0 160 160" class="in-torta__svg" role="group" aria-label="Gráfico de torta">${partes}
        <text x="80" y="80" class="in-torta__prom" text-anchor="middle">${prom}</text>
        <text x="80" y="100" class="in-torta__sub" text-anchor="middle">promedio</text></svg>`;
  }
  // Una barra por fila: nombre, la barra (de 1,0 a 7,0, con la raya en el 4,0) y la nota
  const filaBarra = (nombre, v, extra, attrs) => {
    const ancho = Math.min(100, Math.max(0, ((v - 1) / 6) * 100)).toFixed(1), t = tramoDe(v);
    return `<li class="in-barra${t === 0 ? " in-barra--bajo" : ""}"${attrs || ""} title="${esc(nombre)}: ${una(v)}">
        <span class="in-barra__nombre">${esc(nombre)}${extra ? ` <small>${extra}</small>` : ""}</span>
        <span class="in-barra__pista"><i style="width:${ancho}%;background:${TRAMOS[t].color}"></i></span>
        <b class="in-barra__v">${una(v)}</b></li>`;
  };
  const ejeBarras = '<li class="in-barra in-barra--eje" aria-hidden="true"><span class="in-barra__nombre"></span><span class="in-barra__pista"><em style="left:0">1,0</em><em style="left:50%">4,0</em><em style="left:100%">7,0</em></span><b class="in-barra__v"></b></li>';
  function htmlGraficos() {
    if (cur.grafError) return `<section class="in-seccion"><p class="vacio">${esc(cur.grafError === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : cur.grafError)}</p><button type="button" class="btn btn--suave" data-a="gr-recargar">Reintentar</button></section>`;
    const G = cur.graf;
    if (!G) return '<p class="vacio">Cargando…</p>';
    if (!G.periodos.length) return `<section class="in-seccion"><div class="tarjeta"><strong>Todavía no hay notas de Webclass de ${esc(cur.curso)} este año${G.jefe ? "" : " en tus asignaturas"}.</strong>
        <p class="in-ayuda">Los gráficos aparecen cuando UTP sube el resumen de notas de Webclass del curso en el panel («Notas de Webclass»).</p></div></section>`;
    const P = G.periodos.find((x) => x.per === st.grPer) || G.periodos[G.periodos.length - 1];
    const conPf = G.jefe && P.estudiantes.some((e) => typeof e.pf === "number");
    const ops = [...(conPf ? [["", "Promedio final (P.F)"]] : []), ...P.asigs.map((a) => [a, a])];
    const sel = ops.some(([k]) => k === st.grAsig) ? st.grAsig : ops[0][0];
    const valor = (e) => (sel ? e.notas[sel] : e.pf);
    const nombreEst = (e) => e.nombre || "Estudiante sin nombre en la lista";
    const con = P.estudiantes.filter((e) => typeof valor(e) === "number");
    const sin = P.estudiantes.filter((e) => typeof valor(e) !== "number");
    const titulo = sel || "Promedio final (P.F)";
    const periodos = G.periodos.length > 1 ? `<div class="in-opciones in-semestres" role="group" aria-label="Periodo">${G.periodos.map((x) => `<button type="button" class="in-opcion${x === P ? " is-activa" : ""}" data-a="gr-per" data-v="${esc(x.per)}" aria-pressed="${x === P}">${esc(x.nombre)}</button>`).join("")}</div>` : `<p class="in-graf__per">${esc(P.nombre)}</p>`;
    const asigs = ops.length > 1 ? `<div class="in-opciones" role="group" aria-label="Asignatura">${ops.map(([k, t]) => `<button type="button" class="in-opcion${k === sel ? " is-activa" : ""}" data-a="gr-asig" data-v="${esc(k)}" aria-pressed="${k === sel}">${esc(t)}</button>`).join("")}</div>` : "";
    const pie = `<p class="pie-nota">Del resumen de Webclass que subió UTP${P.t ? " el " + esc(fechaLarga(P.t)) : ""}. ${G.jefe ? "Como profesor/a jefe ves todas las asignaturas del curso." : "Ves solo tus asignaturas de este curso."} Las notas se cambian en Webclass.</p>`;
    if (!con.length) return `<section class="in-seccion">${periodos}${asigs}<p class="vacio">Nadie tiene nota de ${esc(titulo)} en este periodo.</p>${pie}</section>`;
    const v = con.map(valor), prom = v.reduce((a, b) => a + b, 0) / v.length;
    const cuentas = [0, 0, 0, 0];
    v.forEach((x) => { cuentas[tramoDe(x)]++; });
    const tabla = `<details class="in-graf__tabla"><summary>Ver como tabla</summary><table><thead><tr><th>Tramo</th><th>Estudiantes</th><th>%</th></tr></thead>
        <tbody>${TRAMOS.map((t, i) => `<tr><td>${t.nombre}</td><td>${cuentas[i]}</td><td>${pctDe(cuentas[i], con.length)} %</td></tr>`).join("")}</tbody></table></details>`;
    const torta = `<section class="tarjeta in-graf" aria-label="Tramos de notas de ${esc(titulo)}">
        <div class="in-graf__cab"><h2>${esc(titulo)}</h2>
          <p>${plural(con.length, "estudiante", "estudiantes")} con nota · promedio del curso <b>${una(prom)}</b>${cuentas[0] ? ` · <b class="in-rojo">${cuentas[0]} bajo 4,0</b>` : " · nadie bajo 4,0"}</p></div>
        <div class="in-torta">
          ${htmlTorta(cuentas, con.length, una(prom))}
          <ul class="in-leyenda">${TRAMOS.map((t, i) => `<li data-tramo="${i}" data-tip="${esc(`${t.nombre}: ${plural(cuentas[i], "estudiante", "estudiantes")} (${pctDe(cuentas[i], con.length)} %)`)}"><i style="background:${t.color}"></i><span>${t.nombre}</span><b>${cuentas[i]}</b><small>${pctDe(cuentas[i], con.length)} %</small></li>`).join("")}</ul>
          <div class="in-tip" role="status" hidden></div>
        </div>
        ${tabla}
      </section>`;
    const porNota = st.grOrden === "nota";
    const lista = porNota ? [...con].sort((a, b) => valor(a) - valor(b) || 0) : con;
    const barras = `<section class="tarjeta in-graf" aria-label="Nota de cada estudiante en ${esc(titulo)}">
        <div class="in-graf__cab in-graf__cab--fila"><h2>Nota de cada estudiante</h2>
          <div class="in-opciones in-opciones--chicas" role="group" aria-label="Orden">${[["", "Orden de lista"], ["nota", "De menor a mayor"]].map(([k, t]) => `<button type="button" class="in-opcion${(k === "nota") === porNota ? " is-activa" : ""}" data-a="gr-orden" data-v="${k}" aria-pressed="${(k === "nota") === porNota}">${t}</button>`).join("")}</div></div>
        <p class="in-ayuda">La raya marca el 4,0. En rojo, bajo 4,0.</p>
        <ul class="in-barras">${ejeBarras}${lista.map((e) => filaBarra(nombreEst(e), valor(e))).join("")}</ul>
        ${sin.length ? `<p class="in-ayuda">Sin nota de ${esc(titulo)}: ${esc(listaY(sin.map(nombreEst)))}.</p>` : ""}
      </section>`;
    // Promedio del curso en cada asignatura (si hay más de una): tocar una la elige arriba
    const proms = P.asigs.map((a) => { const l = P.estudiantes.map((e) => e.notas[a]).filter((x) => typeof x === "number"); return { a, n: l.length, p: l.length ? l.reduce((x, y) => x + y, 0) / l.length : null, bajo: l.filter((x) => x < 4).length }; }).filter((x) => x.n);
    const porAsig = proms.length > 1 ? `<section class="tarjeta in-graf" aria-label="Promedio del curso por asignatura">
        <div class="in-graf__cab"><h2>Promedio del curso en ${G.jefe ? "cada asignatura" : "tus asignaturas"}</h2></div>
        <p class="in-ayuda">Toca una asignatura para ver sus gráficos.</p>
        <ul class="in-barras in-barras--asig">${ejeBarras}${proms.map((x) => filaBarra(x.a, x.p, x.bajo ? `${x.bajo} bajo 4,0` : "", ` data-a="gr-asig" data-v="${esc(x.a)}" tabindex="0" role="button" aria-pressed="${x.a === sel}"`)).join("")}</ul>
      </section>` : "";
    return `<section class="in-seccion" id="inGraficos">${periodos}${asigs}${torta}${barras}${htmlCadaNota(P, sel, nombreEst)}${porAsig}${pie}</section>`;
  }
  /* Cada nota de Webclass de la asignatura elegida (si se subió el Excel de «Descargar todas las notas»): una fila por
     estudiante con N1, N2… (debajo, chicas, las notas que forman esa N), la nota antes del examen, el examen y el promedio */
  const ETQ_CADA = { "P.P": "Antes del examen", EX: "Examen" };
  const ordenCada = (k) => (k === "P.P" ? 900 : k === "EX" ? 901 : +String(k).replace(/\D/g, "") || 800);
  const valCada = (v) => (v == null ? "–" : typeof v === "number" ? una(v) : esc(String(v)));
  function htmlCadaNota(P, sel, nombreEst) {
    if (!sel) return "";
    const l = P.estudiantes.filter((e) => e.det && e.det[sel]);
    if (!l.length) return "";
    const ks = [], w = {}, tl = {};
    l.forEach((e) => e.det[sel].forEach((o) => { if (!ks.includes(o.k)) ks.push(o.k); if (o.w) w[o.k] = o.w; if (o.t) tl[o.k] = o.t; }));
    ks.sort((a, b) => ordenCada(a) - ordenCada(b));
    const celda = (o) => (!o ? '<td class="in-cada__nada">–</td>'
      : `<td${typeof o.v === "number" && o.v < 4 ? ' class="in-cada__bajo"' : ""}><b>${valCada(o.v)}</b>${o.p ? `<small>${o.p.map(valCada).join(" · ")}</small>` : ""}</td>`);
    const filas = l.map((e) => {
      const m = new Map(e.det[sel].map((o) => [o.k, o])), pr = e.notas[sel];
      return `<tr><th scope="row">${esc(nombreEst(e))}</th>${ks.map((k) => celda(m.get(k))).join("")}<td class="in-cada__prom${typeof pr === "number" && pr < 4 ? " in-cada__bajo" : ""}"><b>${typeof pr === "number" ? una(pr) : "–"}</b></td></tr>`;
    }).join("");
    const parciales = l.some((e) => e.det[sel].some((o) => o.p));
    return `<section class="tarjeta in-graf" aria-label="Cada nota de ${esc(sel)}">
        <div class="in-graf__cab"><h2>Cada nota en Webclass</h2><p>${esc(sel)} · ${plural(l.length, "estudiante", "estudiantes")}</p></div>
        <div class="in-cada" tabindex="0" role="region" aria-label="Tabla con cada nota de ${esc(sel)}"><table>
          <thead><tr><th scope="col">Estudiante</th>${ks.map((k) => `<th scope="col">${esc(tl[k] || ETQ_CADA[k] || k)}${w[k] ? `<small>${w[k]} %</small>` : ""}</th>`).join("")}<th scope="col">Promedio</th></tr></thead>
          <tbody>${filas}</tbody></table></div>
        <p class="in-ayuda">${parciales ? "Debajo de una N, en chico, las notas que la forman. " : ""}En rojo, bajo 4,0. ${Object.keys(tl).length ? "Ciencias Naturales es el promedio de Biología, Física y Química (un decimal)." : "Son las notas tal como están en Webclass."}</p>
      </section>`;
  }
  // Al pasar el mouse, tocar o enfocar una parte de la torta (o de su leyenda) se ve cuántos estudiantes son
  function tipGrafico(ev) {
    const z = ev.target && ev.target.closest ? ev.target.closest(".in-torta [data-tip]") : null;
    document.querySelectorAll(".in-torta").forEach((g) => {
      if (z && g.contains(z)) return;
      const t = g.querySelector(".in-tip");
      if (t) t.hidden = true;
      g.querySelectorAll(".is-tenue").forEach((x) => x.classList.remove("is-tenue"));
    });
    if (!z) return;
    const g = z.closest(".in-torta"), t = g.querySelector(".in-tip"), caja0 = g.getBoundingClientRect();
    let x, y;
    if (ev.type !== "focusin" && ev.clientX != null && !z.closest(".in-leyenda")) { x = ev.clientX - caja0.left; y = ev.clientY - caja0.top; }
    else { const b = z.getBoundingClientRect(); x = b.left + b.width / 2 - caja0.left; y = b.top - caja0.top; }
    t.textContent = z.dataset.tip; t.hidden = false;
    t.style.left = Math.max(0, Math.min(caja0.width - t.offsetWidth, x - t.offsetWidth / 2)) + "px";
    t.style.top = Math.max(-t.offsetHeight, y - t.offsetHeight - 12) + "px";
    g.querySelectorAll("[data-tramo]").forEach((el) => el.classList.toggle("is-tenue", el.dataset.tramo !== z.dataset.tramo));
  }
  ["pointerover", "pointermove", "focusin", "click"].forEach((t) => document.addEventListener(t, tipGrafico));
  // Una asignatura de la lista se elige también con el teclado
  document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches('li[data-a="gr-asig"]')) { e.preventDefault(); e.target.click(); } });

  /* ---------- Botones ---------- */
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-a]");
    if (!b || !caja() || !caja().contains(b) || st.ocupado) return;
    const a = b.dataset.a, r = ruta();
    if (a === "salir") { salir(true); return; }
    if (a === "cy-actualizar") { enviarDatosCY(true); return; }
    if (a === "primera") {
      const correo = ($("inCorreo") && $("inCorreo").value.trim()) || st.correo;
      st.correo = correo; st.segundoPaso = false; anotarCompartido();
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(correo)) { mensaje("Escribe primero tu correo del colegio."); return; }
      trabajar(async () => { const j = await pedir("/curso/codigo", { quien: "profe", id: correo }); st.correoOculto = j.correo || correo; st.paso = "codigo"; st.msg = null; pintar(); });
      return;
    }
    if (a === "otro-codigo") { trabajar(async () => { const j = await pedir("/curso/codigo", { quien: "profe", id: st.correo }); st.correoOculto = j.correo || st.correo; mensaje("Te enviamos un código nuevo.", "ok"); }); return; }
    if (a === "volver-entrar") { st.paso = "entrar"; st.segundoPaso = false; st.msg = null; pintar(); return; }
    if (a === "reintentar") { if (sesion) entrarCon(sesion, sesionDeApp); else { st.paso = "entrar"; pintar(); } return; }
    if (a === "curso") { st.msg = null; if (b.dataset.s != null) st.evFiltro = b.dataset.s; ir(b.dataset.c, b.dataset.p || ""); return; }
    if (a === "anot-curso") { st.msg = null; location.hash = hashAnot({ k: b.dataset.c }); return; }
    if (a === "anot-recargar") { st.anot = null; mostrar(); return; }
    if (a === "anot-g") { st.anotG = b.dataset.g; st.anotConf = null; pintar(); return; }
    if (a === "anot-cancelar") { st.anotConf = null; pintar(); return; }
    if (a === "anot-falta") {
      const f = st.anot && st.anot.datos && st.anot.datos.faltas.find((x) => x.c === b.dataset.c);
      if (!f) return;
      if (f.g === "leve") { guardarAnot(f.c, ""); return; }
      st.anotConf = f.c; st.anotUlt = null; pintar();
      const cf = caja().querySelector(".in-anot-conf"); if (cf) cf.scrollIntoView({ block: "nearest" });
      return;
    }
    if (a === "anot-confirmar") { guardarAnot(st.anotConf, ($("inAnotNota") && $("inAnotNota").value) || ""); return; }
    if (a === "anot-borrar") {
      const k = st.anot && st.anot.curso;
      if (!k) return;
      trabajar(async () => {
        const j = await conSesion("/curso/anotaciones/borrar", { curso: k, aid: +b.dataset.id });
        st.anot.datos = j; st.anotUlt = null; st.msg = { texto: "Listo: se borró la anotación.", tipo: "ok" }; pintar();
      });
      return;
    }
    if (/^(cl|pl|oa|ag)-/.test(a)) { accionClases(a, b); return; }
    if (/^(inf|en|al)-/.test(a)) { accionSeg(a, b); return; }
    if (/^mat-/.test(a)) { accionMat(a, b); return; }
    if (a === "not-reintentar") { mostrar(); return; }
    if (a === "fondo-quitar") { const o = fondos(); delete o[b.dataset.k]; guardarFondos(o); pintar(); return; }
    if (a === "volver") { st.msg = null; ir("", ""); return; }
    if (a === "ext-copiar") { copiarTexto(b.dataset.t).then((ok) => mensaje(ok ? `Copié ${b.dataset.t}: pégalo en la barra de direcciones del navegador.` : "No pude copiar. Escríbelo tal cual.", ok ? "ok" : "error")); return; }
    if (a === "ext-recargar") { st.ext = null; pintar(); cargarExtensiones().then(() => { if (ruta().vista === "extensiones") pintar(); }); return; }
    if (a === "recargar") { cur = null; st.error = ""; mostrar(); return; }
    if (a === "pestana") { st.msg = null; st.editApoyo = null; ir(r.curso, b.dataset.p); return; }
    if (a === "pin-olvide") {
      const correo = leer(CORREO);
      if (!correo) { guardar(EQUIPO, null); st.paso = "entrar"; st.msg = null; pintar(); mensaje("Entra con tu correo y tu contraseña (o «Primera vez u olvidé mi contraseña»). Después puedes crear otro PIN.", "ok"); return; }
      st.correo = correo; st.recuperarPin = true; st.segundoPaso = false;
      trabajar(async () => { const j = await pedir("/curso/codigo", { quien: "profe", id: correo }); st.correoOculto = j.correo || correo; st.paso = "codigo"; st.msg = null; pintar(); });
      return;
    }
    if (a === "pin-otra") { guardar(EQUIPO, null); guardarCorta(null); st.paso = "entrar"; st.msg = null; pintar(); return; }
    if (a === "pin-cambiar") { st.paso = "pinNuevo"; st.msg = null; pintar(); return; }
    if (a === "pin-cancelar") { st.paso = info ? "listo" : "entrar"; st.msg = null; if (info) mostrar(); else pintar(); return; }
    if (a === "pin-quitar") {
      if (!confirm("¿Quitar el PIN? La próxima vez entrarás en este equipo con tu correo y tu contraseña.")) return;
      trabajar(async () => {
        const j = await conSesion("/curso/pin/quitar", { equipo: leer(EQUIPO) });
        guardar(EQUIPO, null); sesion = j.sesion; guardarCorta(sesion);
        st.msg = { texto: "Listo: se quitó el PIN. La próxima vez entras con tu contraseña.", tipo: "ok" }; pintar();
      });
      return;
    }
    if (!cur && !(st.ordV && /^orden-/.test(a))) return; // en «Orden de las listas» no hay un curso abierto
    if (a === "gr-recargar") { cur.graf = null; cur.grafError = ""; pintar(); trabajar(async () => { await cargarGraficos(); pintar(); }); return; }
    if (a === "gr-per") { st.grPer = b.dataset.v; pintar(); return; }
    if (a === "gr-orden") { st.grOrden = b.dataset.v; pintar(); return; }
    if (a === "gr-asig") {
      st.grAsig = b.dataset.v; pintar();
      // Desde la lista de asignaturas (abajo), se sube a los gráficos de la elegida
      if (b.tagName === "LI") { const g = $("inGraficos"); if (g) g.scrollIntoView({ behavior: "smooth", block: "start" }); }
      return;
    }
    if (a === "ev-recargar") { cur.evs = null; cur.evError = ""; pintar(); trabajar(async () => { await cargarNotas(); pintar(); }); return; }
    if (a === "ev-filtro") { st.evFiltro = b.dataset.v; pintar(); return; }
    if (a === "av-abrir") { st.avisar = true; pintarEditor(); return; }
    if (a === "av-cerrar") { st.avisar = false; pintarEditor(); return; }
    if (a === "av-enviar") {
      const ids = [...caja().querySelectorAll(".in-avisar input[data-av]:checked")].map((i) => i.dataset.av);
      if (!ids.length) { mensaje("Marca al menos una evaluación."); return; }
      trabajar(async () => {
        try {
          const j = await conSesion("/curso/evaluaciones/avisar", { curso: cur.curso, ids });
          st.avisar = false; await cargarNotas();
          st.msg = { texto: j.avisos ? `Listo: les avisaré a las familias de ${plural(j.avisos, "nota", "notas")} de ${plural(j.evaluaciones, "evaluación", "evaluaciones")}, en unos minutos (un aviso por estudiante).${j.conApp ? "" : " Ojo: en este curso nadie tiene la app con avisos activados todavía; igual verán las notas en «Mis notas»."}` : "No había notas sin avisar.", tipo: "ok" };
        } catch (e) { fallo(e); }
        pintar(); window.scrollTo(0, 0);
      });
      return;
    }
    if (a === "ev-sem") { st.sem = b.dataset.v; st.verProm = ""; pintar(); return; }
    if (a === "ev-nueva") {
      const E = cur.evs;
      const s0 = b.dataset.s && E.asignaturas.includes(b.dataset.s) ? b.dataset.s : (st.evFiltro && E.asignaturas.includes(st.evFiltro)) ? st.evFiltro : E.asignaturas[0];
      st.ev = { id: "", asignatura: s0, tipo: "Prueba", titulo: "", fecha: hoyIso(), grupo: b.dataset.g != null ? b.dataset.g : "proceso", semestre: semVista(), notas: {}, partes: {}, dos: true, puede: true };
      if (b.dataset.g) st.abiertos.add(s0 + "|" + b.dataset.g + "|" + semVista());
      st.evCambios = false; st.versiones = null; st.importar = null; st.msg = null; pintar(); window.scrollTo(0, 0); return;
    }
    if (a === "ev-nombre") { st.renombrar = b.dataset.id; pintar(); const i = $("inRenombrar"); if (i) { i.focus(); i.select(); } return; }
    if (a === "ev-nombre-no") { st.renombrar = null; pintar(); return; }
    if (a === "ev-abrir") {
      const x = cur.evs.evaluaciones.find((y) => y.id === b.dataset.id);
      if (x) { st.ev = abrirEv(x); st.evCambios = false; st.versiones = null; st.importar = null; st.msg = null; pintar(); window.scrollTo(0, 0); }
      return;
    }
    if (a === "obs-per") { st.obsPer = b.dataset.v; const v = b.dataset.v; if (!(cur.obs && cur.obs[v])) { pintar(); trabajar(async () => { await cargarObs(v, st.obsV); pintarEditor(); }); } else pintarEditor(); return; }
    if (a === "obs-recargar") { cur.obs = null; cur.obsError = ""; mostrar(); return; }
    if (a === "obs-ver") { st.obsVer = b.dataset.id || "todos"; st.msg = null; pintar(); window.scrollTo(0, 0); return; }
    if (a === "obs-ver-cerrar") { st.obsVer = null; pintar(); return; }
    if (a === "obs-imprimir") { window.print(); return; }
    if (a.startsWith("obs-") && cur && cur.obs && cur.obs[perObs()]) {
      const per = perObs(), O = cur.obs[per], x = b.dataset.id ? O.estudiantes.find((y) => y.id === b.dataset.id) : null, nom = PERIODOS_OBS.find(([v]) => v === per)[1];
      if (a === "obs-sugerida" && x) { obsEdit(per)[x.id] = x.sugerencia; pintarEditor(); return; }
      if (a === "obs-copiar" && x) { copiarTexto(valorObs(per, x)).then((ok) => mensaje(ok ? `Copié la observación de ${x.nombre}.` : "No pude copiar. Inténtalo de nuevo.", ok ? "ok" : "error")); return; }
      if (a === "obs-copiar-todas") { copiarTexto(O.estudiantes.map((e) => [e.n, e.nombre, valorObs(per, e).replace(/\s+/g, " ").trim()].join("\t")).join("\n")).then((ok) => mensaje(ok ? `Copié las ${O.estudiantes.length} observaciones (N°, estudiante y observación, una por fila).` : "No pude copiar. Inténtalo de nuevo.", ok ? "ok" : "error")); return; }
      if (a === "obs-xls") { bajarXls(`${cur.curso} - Observaciones - ${nom}`, ["N°", "Estudiante", "Observación"], O.estudiantes.map((e) => [e.n, e.nombre, valorObs(per, e).replace(/\s+/g, " ").trim()])); return; }
      if (a === "obs-guardar" && x) { trabajar(async () => { await guardarObs([x]); st.msg = { texto: `Listo: se guardó la observación de ${x.nombre}.`, tipo: "ok" }; pintarEditor(); }); return; }
      if (a === "obs-guardar-todas") {
        const l = O.estudiantes.filter((e) => estadoObs(per, e) !== "guardada");
        if (!l.length) { mensaje("Ya están todas guardadas.", "ok"); return; }
        trabajar(async () => { await guardarObs(l); st.msg = { texto: `Listo: se ${l.length === 1 ? "guardó 1 observación" : `guardaron ${l.length} observaciones`} del ${nom.toLowerCase()}.`, tipo: "ok" }; pintarEditor(); });
        return;
      }
      if (a === "obs-otra") { st.obsV = (st.obsV || 0) + 1; trabajar(async () => { await cargarObs(per, st.obsV); st.msg = { texto: "Listo: cambié la redacción de las sugerencias que no has escrito tú.", tipo: "ok" }; pintarEditor(); }); return; }
    }
    if (a === "libro-abrir") { const sem = b.dataset.sem === "t" ? "t" : semVista(), k = b.dataset.s + "|" + sem; st.libro = { asig: b.dataset.s, sem, fila: st.libroPos[k] || 0, col: -1, prom: false }; st.msg = null; pintar(); window.scrollTo(0, 0); return; }
    if (a === "anio-xls") {
      const A = datosAnio(b.dataset.s), val = (n) => (typeof n === "number" ? coma(n.toFixed(1)) : "");
      bajarXls(`${cur.curso} - ${b.dataset.s} - Promedios del año`, ["N°", "Estudiante", "1er semestre", "2do semestre", "Final del año"], A.filas.map((f) => [f.i + 1, f.e.nombre, val(f.s1), val(f.s2), val(f.fin) + (f.uno ? " *" : "")]));
      return;
    }
    if (a === "libro-cerrar") { st.libro = null; pintar(); return; }
    if (a === "libro-mover") { if (st.libro) moverLibro(st.libro.fila + +b.dataset.d); return; }
    if (a === "libro-fila") { if (st.libro) moverLibro(+b.dataset.i); return; }
    if (a === "libro-col") { if (st.libro) { st.libro.col = st.libro.col === +b.dataset.c ? -1 : +b.dataset.c; pintarEditor(); } return; }
    if (a === "libro-prom") { if (st.libro) { st.libro.prom = b.checked; pintarEditor(); } return; }
    if (a === "orden-abrir") { st.ordenando = { lista: cur.estudiantes.map((e) => e.id), cambios: false, movido: "" }; st.msg = null; pintar(); window.scrollTo(0, 0); return; }
    if (a === "orden-cerrar") {
      if (st.ordenando && st.ordenando.cambios && !confirm("¿Salir sin guardar el orden de la lista?")) return;
      st.ordenando = null; st.msg = null;
      if (st.ordV) { st.ordV = null; location.hash = "#v=orden"; return; }
      pintar(); return;
    }
    if (a === "orden-mover") { const id = b.dataset.id, d = +b.dataset.d; if (st.ordenando) moverEnOrden(id, st.ordenando.lista.indexOf(id) + d, b.dataset.d); return; }
    if (a === "orden-guardar" || a === "orden-alfabetico") {
      if (a === "orden-alfabetico" && !confirm("¿Volver al orden por apellido? Los estudiantes que moviste vuelven a su lugar alfabético.")) return;
      const V = st.ordV;
      if (V) { // «Orden de las listas»: queda abierta, con el orden recién guardado
        trabajar(async () => {
          await conSesion("/curso/intranet/orden", a === "orden-alfabetico" ? { curso: V.curso, alfabetico: true } : { curso: V.curso, orden: st.ordenando.lista });
          st.ordV = await conSesion("/curso/intranet/orden/ver", { curso: V.curso });
          st.ordenando = { lista: st.ordV.estudiantes.map((e) => e.id), cambios: false, movido: "" };
          const x = (info.cursosOrden || []).find((y) => y.curso === V.curso); if (x) x.fijado = a !== "orden-alfabetico";
          st.msg = { texto: a === "orden-alfabetico" ? `Listo: la lista de ${V.curso} volvió al orden por apellido.` : `Listo: quedó guardado el orden de la lista de ${V.curso}.`, tipo: "ok" }; pintar(); window.scrollTo(0, 0);
        });
        return;
      }
      trabajar(async () => {
        await conSesion("/curso/intranet/orden", a === "orden-alfabetico" ? { curso: cur.curso, alfabetico: true } : { curso: cur.curso, orden: st.ordenando.lista });
        Object.assign(cur, await conSesion("/curso/intranet/curso", { curso: cur.curso }));
        st.ordenando = null; st.msg = { texto: a === "orden-alfabetico" ? "Listo: la lista volvió al orden por apellido." : "Listo: quedó guardado el orden de la lista.", tipo: "ok" }; pintar(); window.scrollTo(0, 0);
      });
      return;
    }
    if (a === "ev-cerrar") { if (st.evCambios && !confirm("¿Salir sin guardar las notas?")) return; quitarBorr(st.ev && st.ev._k); st.ev = null; st.evCambios = false; st.versiones = null; st.importar = null; st.msg = null; pintar(); return; }
    if (a === "ev-copiar") { copiarWebclass(); return; }
    if (a === "ev-xls") { descargarXls(); return; }
    if (a === "ev-usar") { if (st.importar) usarColumna(+b.dataset.c, +b.dataset.d); return; }
    if (a === "ev-usar-no") { st.importar = null; pintarEditor(); return; }
    if (a === "ev-crear") { if (st.importar) crearEvaluaciones(); return; }
    if (a === "ev-seguir") { const k = st.importar && st.importar.cols.find((y) => y.c === +b.dataset.c); if (k) abrirConColumna(k); return; }
    if (a === "grupo-abrir") { const k = b.dataset.k; if (st.abiertos.has(k)) st.abiertos.delete(k); else st.abiertos.add(k); pintarEditor(); return; }
    if (a === "prom-ver") { const k = b.dataset.s + "|" + b.dataset.g + "|" + semVista(); st.verProm = st.verProm === k ? "" : k; pintarEditor(); return; }
    if (a === "prom-copiar" || a === "prom-xls") {
      const t = tablaGrupo(b.dataset.s, b.dataset.g);
      if (!t.filas.length) { mensaje("Todavía no hay notas para copiar."); return; }
      if (a === "prom-xls") { bajarXls(`${cur.curso} - ${b.dataset.s} - ${nombreGrupo(b.dataset.g)} - ${semVista() === "2" ? "2do" : "1er"} semestre`, ["N°", "Estudiante", ...t.enc], t.filas.map((f) => [f.n, f.nombre, ...f.celdas])); return; }
      // Para Webclass, cada evaluación del grupo es una columna de «Configurar N1/N2», en orden: la 1ª va a la Columna 1, la 2ª a la 2…
      // (la extensión pone «Columna k» en la columna k, aunque aquí la evaluación tenga otro nombre)
      const txt = [["Estudiante", ...t.evs.map((x, i) => `Columna ${i + 1}`), t.enc[t.enc.length - 1]], ...t.filas.map((f) => [f.nombre, ...f.celdas])].map((f) => f.join("\t")).join("\n");
      copiarTexto(txt).then((ok) => mensaje(ok ? `Copié ${plural(t.evs.length, "nota", "notas")} de ${t.filas.length} estudiantes y su promedio. En Webclass abre «Configurar ${b.dataset.g === "producto" ? "N2" : "N1"}» del ${semVista() === "2" ? "2°" : "1°"} semestre, toca «Pegar notas» y pega con Ctrl+V: ${t.evs.length > 1 ? `van en orden, «${t.evs[0].titulo}» en la Columna 1, «${t.evs[1].titulo}» en la 2…` : `«${t.evs[0].titulo}» va en la Columna 1`} (el promedio no se sube).` : "No pude copiar. Inténtalo de nuevo.", ok ? "ok" : "error"));
      return;
    }
    if (a === "ev-versiones") {
      const id = b.dataset.id || "";
      st.versiones = { para: id, cargando: true, lista: [] }; pintar();
      trabajar(async () => {
        try { const j = await conSesion("/curso/evaluaciones/versiones", { curso: cur.curso, id }); st.versiones = { para: id, lista: j.versiones || [] }; }
        catch (e) { st.versiones = null; st.importar = null; pintar(); throw e; }
        pintar();
      });
      return;
    }
    if (a === "ev-recuperar") {
      if (st.evCambios && !confirm("Tienes cambios sin guardar. ¿Recuperar la versión anterior igual?")) return;
      if (!st.evCambios && !confirm("¿Recuperar esta versión? Lo que hay ahora queda guardado como otra versión.")) return;
      trabajar(async () => {
        await conSesion("/curso/evaluaciones/recuperar", { curso: cur.curso, h: b.dataset.h });
        quitarBorr(st.ev && st.ev._k); st.ev = null; st.evCambios = false; st.versiones = null; st.importar = null; await cargarNotas();
        st.msg = { texto: "Listo: se recuperó la evaluación.", tipo: "ok" }; pintar(); window.scrollTo(0, 0);
      });
      return;
    }
    if (a === "ev-borrar") {
      const x = st.ev;
      if (!x || !confirm(`¿Borrar «${x.tipo} · ${x.titulo}» y sus notas? No se puede deshacer.`)) return;
      trabajar(async () => {
        await conSesion("/curso/evaluaciones/borrar", { curso: cur.curso, id: x.id });
        quitarDeBorr("ev", cur.curso, x.id, x._k); st.ev = null; st.evCambios = false; st.versiones = null; st.importar = null; await cargarNotas();
        st.msg = { texto: "Listo: se borró la evaluación.", tipo: "ok" }; pintar();
      });
      return;
    }
    if (a === "marcarme") {
      trabajar(async () => {
        await conSesion("/curso/intranet/jefe", { curso: cur.curso });
        cur.jefe = true; cur.puedeMarcarse = false; cur.jefeNombre = info.nombre || "";
        st.msg = { texto: "Listo: quedaste como profesor/a jefe de este curso.", tipo: "ok" }; pintar();
      });
      return;
    }
    if (a === "dejar") {
      if (!confirm(`¿Dejar de ser profesor/a jefe de ${cur.curso} en la intranet? Lo que anotaste se mantiene.`)) return;
      trabajar(async () => {
        await conSesion("/curso/intranet/jefe", { curso: cur.curso, dejar: true });
        cur.jefe = false; cur.jefeNombre = ""; cur.puedeMarcarse = true;
        st.msg = { texto: "Listo. La administración del colegio puede asignar otro profesor/a jefe.", tipo: "ok" }; pintar();
      });
      return;
    }
    if (a === "nuevo-apoyo") { st.editApoyo = { id: "", tipos: [], asigs: [], medidas: [] }; st.msg = null; pintar(); return; }
    if (a === "editar-apoyo") { const x = cur.apoyos.find((y) => y.id === b.dataset.id); if (x) { st.editApoyo = { ...x }; st.msg = null; pintar(); window.scrollTo(0, 0); } return; }
    if (a === "cancelar-apoyo") { quitarBorr(st.editApoyo && st.editApoyo._k); st.editApoyo = null; st.msg = null; pintar(); return; }
    if (a === "quitar-apoyo") {
      const id = st.editApoyo && st.editApoyo.id;
      if (!id || !confirm(`¿Quitar a ${nombreDe(id)} de la lista de estudiantes con apoyo?`)) return;
      trabajar(async () => {
        await conSesion("/curso/intranet/apoyo/borrar", { curso: cur.curso, id });
        quitarDeBorr("apoyo", cur.curso, id, st.editApoyo && st.editApoyo._k); cur.apoyos = cur.apoyos.filter((x) => x.id !== id);
        st.editApoyo = null; st.msg = { texto: `Listo: ${nombreDe(id)} ya no está en la lista de apoyos.`, tipo: "ok" }; pintar();
      });
      return;
    }
    if (a === "girar") { st.girar = !st.girar; guardar(GIRO, st.girar ? "1" : null); pintar(); return; }
    if (a === "imprimir") { imprimir(); return; }
    if (a === "armar") { st.sala = copiaSala(); st.cambios = !cur.sala; st.elegido = ""; st.msg = null; pintar(); return; }
    if (!st.sala) return;
    if (a === "puesto") { tocarPuesto(b.dataset.k); return; }
    if (a === "ficha") { st.elegido = st.elegido === b.dataset.id ? "" : b.dataset.id; pintar(); return; }
    if (a === "soltar") { st.elegido = ""; pintar(); return; }
    if (a === "sacar") { const k = puestoDe(st.sala, st.elegido); if (k) { delete st.sala.puestos[k]; st.cambios = true; } st.elegido = ""; pintar(); return; }
    if (a === "tam") { cambiarTam(b.dataset.que, +b.dataset.d); return; }
    if (a === "por-lista" || a === "azar") {
      if (Object.keys(st.sala.puestos).length && !confirm("Se van a ordenar de nuevo todos los puestos. ¿Seguir?")) return;
      const ids = cur.estudiantes.map((x) => x.id);
      llenar(st.sala, a === "azar" ? mezclar(ids) : ids);
      st.elegido = ""; st.cambios = true; pintar(); return;
    }
    if (a === "vaciar") { if (!confirm("¿Dejar todos los puestos vacíos?")) return; st.sala.puestos = {}; st.elegido = ""; st.cambios = true; pintar(); return; }
    if (a === "cancelar-sala") { if (st.cambios && cur.sala && !confirm("¿Salir sin guardar los cambios?")) return; st.sala = null; st.cambios = false; st.elegido = ""; pintar(); return; }
    if (a === "guardar-sala") {
      const s = st.sala;
      trabajar(async () => {
        const j = await conSesion("/curso/intranet/sala", { curso: cur.curso, filas: s.filas, cols: s.cols, pares: s.pares, puestos: s.puestos });
        cur.sala = { ...s, puestos: { ...s.puestos }, por: info.nombre || "", t: j.t || Date.now() };
        st.sala = null; st.cambios = false; st.elegido = "";
        st.msg = { texto: "Listo: guardado el orden de la sala. Los profesores del curso ya lo ven.", tipo: "ok" }; pintar(); window.scrollTo(0, 0);
      });
      return;
    }
    if (a === "borrar-sala") {
      if (!confirm("¿Borrar el plano de la sala? Los profesores del curso dejarán de verlo.")) return;
      trabajar(async () => {
        await conSesion("/curso/intranet/sala", { curso: cur.curso, borrar: true });
        cur.sala = null; st.sala = null; st.cambios = false; st.elegido = "";
        st.msg = { texto: "Listo: se borró el plano de la sala.", tipo: "ok" }; pintar();
      });
    }
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t && t.dataset && t.dataset.a === "pares" && st.sala) { st.sala.pares = t.checked; st.cambios = true; pintar(); }
  });

  /* ---------- Guardado automático en este equipo (interruptor «intranet_borradores») ----------
     Mientras el profesor escribe (las notas de una evaluación, un estudiante con apoyo, una fecha de la agenda, una entrevista
     o las observaciones del informe), se guarda una copia en el navegador de este equipo (localStorage), aparte por cuenta.
     Si se corta internet, se cierra la pestaña o vence la sesión antes de «Guardar», al volver aparece «Quedó sin guardar en
     este equipo» con «Recuperar» y «Descartar» (en el inicio y en la pantalla donde estaba). Cada vez que se abre un editor
     escribe en su propia copia, así una copia vieja no se pisa con lo nuevo. Se borra al guardar, al cancelar, al cerrar
     sesión (avisa antes) y a los 14 días. Solo guarda los ids de los estudiantes (nunca el RUT) y lo que escribió el profesor.
     En un computador compartido la copia queda solo en la pestaña: al cerrarla no queda nada de los estudiantes en el equipo. */
  const BORR = "idoc-intranet-borradores", BORR_DIAS = 14, BORR_MAX = 40;
  const ICO_BORR = ico('<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>');
  const conBorr = () => !!(info && info.borradores);
  const yoBorr = () => (PANEL ? "panel" : String((info && info.correo) || "").toLowerCase());
  const azarBorr = () => Math.random().toString(36).slice(2, 8);
  const vigenteBorr = (d) => !!d && typeof d === "object" && d.datos && d.t > Date.now() - BORR_DIAS * 864e5;
  const dondeCopia = () => (compartido() ? sessionStorage : localStorage);
  function todosBorr() { try { const o = JSON.parse(dondeCopia().getItem(BORR) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
  function misBorr() {
    const m = yoBorr() ? todosBorr()[yoBorr()] : null;
    return m && typeof m === "object" ? Object.fromEntries(Object.entries(m).filter(([, d]) => vigenteBorr(d))) : {};
  }
  let borrFallo = false;
  const ultimoBorr = {}; // clave → lo último que se escribió desde esta pestaña (para no escribir lo mismo)
  function escribirBorr(fn) {
    const o = todosBorr();
    // (de paso se limpian las copias vencidas de todas las cuentas de este equipo)
    Object.keys(o).forEach((u) => { const m = o[u]; if (!m || typeof m !== "object") { delete o[u]; return; } Object.keys(m).forEach((k) => { if (!vigenteBorr(m[k])) delete m[k]; }); if (!Object.keys(m).length) delete o[u]; });
    const yo = yoBorr(), m = o[yo] || {};
    fn(m);
    Object.keys(m).sort((a, b) => m[b].t - m[a].t).slice(BORR_MAX).forEach((k) => { delete m[k]; });
    if (Object.keys(m).length) o[yo] = m; else delete o[yo];
    try { const l = dondeCopia(); if (Object.keys(o).length) l.setItem(BORR, JSON.stringify(o)); else l.removeItem(BORR); borrFallo = false; return true; }
    catch (e) { if (!borrFallo) { borrFallo = true; mensaje("No se pudo guardar una copia en este equipo (el navegador no tiene espacio o no lo permite). Guarda pronto."); } return false; }
  }
  function ponerBorr(k, d) {
    const j = JSON.stringify(d.datos);
    if (ultimoBorr[k] === j) return;
    if (escribirBorr((m) => { m[k] = { ...d, t: Date.now() }; })) ultimoBorr[k] = j;
  }
  // Quita una copia (por su clave) o las que cumplan una condición (d, clave) => true
  function quitarBorr(cual) {
    if (!cual || !yoBorr()) return;
    const m = misBorr(), ks = Object.keys(m).filter((k) => (typeof cual === "string" ? k === cual : cual(m[k], k)));
    if (typeof cual === "string") delete ultimoBorr[cual];
    if (!ks.length) return;
    ks.forEach((k) => { delete ultimoBorr[k]; });
    escribirBorr((x) => ks.forEach((k) => { delete x[k]; }));
  }
  // Al guardar o borrar algo en el colegio, se van su copia y las que había de lo mismo
  const quitarDeBorr = (kind, curso, id, k) => { quitarBorr(k); if (id !== "" && id != null) quitarBorr((d) => d.k === kind && String(d.id) === String(id) && (curso == null || d.c === curso)); };
  const tituloEv = (x) => `${x.tipo}${String(x.titulo || "").trim() ? " · " + String(x.titulo).trim() : ""}${x.asignatura ? " (" + x.asignatura + ")" : ""}`;

  // Copia de lo que está abierto y con cambios (se llama un momento después de cada tecla, al salir de la pestaña y si algo falla)
  let borrReloj = 0;
  const programarBorr = () => { if (!conBorr()) return; clearTimeout(borrReloj); borrReloj = setTimeout(instantanea, 350); };
  function instantanea() {
    clearTimeout(borrReloj);
    if (!conBorr() || !yoBorr() || st.paso !== "listo") return;
    const x = st.ev;
    if (cur && x && x.puede && st.evCambios) {
      x._k = x._k || `ev|${cur.curso}|${x.id || "n"}|${azarBorr()}`;
      ponerBorr(x._k, { k: "ev", c: cur.curso, id: x.id || "", base: x.t || 0, q: "Notas: " + tituloEv(x),
        datos: { id: x.id || "", asignatura: x.asignatura, tipo: x.tipo, titulo: x.titulo || "", fecha: x.fecha || "", grupo: x.grupo || "", semestre: x.semestre || "", notas: x.notas || {}, partes: x.partes || {}, dos: !!x.dos, ...(x.id && x.orig ? { orig: x.orig } : {}) } });
    }
    const a = st.editApoyo, fa = $("inApoyo");
    if (cur && a && a._b && fa) {
      const fd = new FormData(fa);
      a._k = a._k || `apoyo|${cur.curso}|${a.id || "n"}|${azarBorr()}`;
      ponerBorr(a._k, { k: "apoyo", c: cur.curso, id: a.id || "", q: a.id ? "Estudiante con apoyo" : "Nuevo estudiante con apoyo",
        datos: { elegir: a.id || String(fd.get("id") || ""), tipos: fd.getAll("tipos"), otro: String(fd.get("otro") || ""), asigs: fd.getAll("asigs"), medidas: fd.getAll("medidas"), clases: String(fd.get("clases") || ""), contacto: String(fd.get("contacto") || "") } });
    }
    if (st.ag && st.ag._b && $("inAgForm")) {
      leerFormAg();
      const g = st.ag;
      g._k = g._k || `ag|${g.id || "n"}|${azarBorr()}`;
      ponerBorr(g._k, { k: "ag", c: g.curso || "", id: g.id || "", q: "Agenda: " + (String(g.titulo || "").trim() || TIPO_FE[g.tipo] || "fecha nueva"),
        datos: { id: g.id || "", curso: g.curso || "", tipo: g.tipo, asignatura: g.asignatura || "", fecha: g.fecha || "", hora: g.hora || "", titulo: g.titulo || "", descripcion: g.descripcion || "", avisar: g.avisar !== false } });
    }
    if (st.enForm && st.enForm._b && $("inEnForm")) {
      leerFormEn();
      const g = st.enForm;
      g._k = g._k || `en|${g.id || "n"}|${azarBorr()}`;
      ponerBorr(g._k, { k: "en", c: g.curso || "", id: g.id || "", q: "Entrevista" + (esIso(g.fecha) ? " del " + fechaCorta(g.fecha) : ""),
        datos: { id: g.id || "", curso: g.curso || "", est: g.est || "", fecha: g.fecha || "", hora: g.hora || "", con: g.con, asistentes: g.asistentes || "", motivo: g.motivo || "", temas: g.temas || "", acuerdos: g.acuerdos || [] } });
    }
    if (st.matForm && st.matForm._b && $("inMatForm")) {
      leerFormMat();
      const { _b, _k, _boleto, ...datos } = st.matForm;
      st.matForm._k = _k || `mat|${datos.id || "n"}|${azarBorr()}`;
      ponerBorr(st.matForm._k, { k: "mat", c: "", id: datos.id || "", q: "Material: " + (datos.titulo.trim() || "sin título"), datos });
    }
    const nt = st.not && st.not.copia();
    if (nt) {
      nt.E.k = nt.E.k || `not|${nt.datos.id || "n"}|${azarBorr()}`;
      ponerBorr(nt.E.k, { k: "not", c: "", id: nt.datos.id || "", q: "Noticia: " + nt.titulo, datos: nt.datos });
    }
    // Observaciones: las que se escribieron y aún no se guardan, de cada periodo
    if (cur && st.obsTxt) Object.keys(st.obsTxt).forEach((per) => {
      const O = cur.obs && cur.obs[per], m = st.obsTxt[per], datos = {}, ks = (st.obsK = st.obsK || {});
      Object.keys(m).forEach((id) => { const e = O && O.estudiantes.find((y) => y.id === id); if (!e || (e.texto != null ? m[id] !== e.texto : m[id] !== e.sugerencia)) datos[id] = m[id]; });
      if (!Object.keys(datos).length) { if (ks[per]) { quitarBorr(ks[per]); delete ks[per]; } return; }
      ks[per] = ks[per] || `obs|${cur.curso}|${per}|${azarBorr()}`;
      ponerBorr(ks[per], { k: "obs", c: cur.curso, id: "", per, q: "Observaciones del informe: " + ((PERIODOS_OBS.find(([v]) => v === per) || [])[1] || per).toLowerCase(), datos });
    });
  }
  const hayBorrPropio = () => Object.keys(misBorr()).some((k) => k in ultimoBorr);
  // Qué se está escribiendo: se marca al tocar una casilla de ese editor
  const marcarBorr = (e) => {
    if (!conBorr()) return;
    const t = e.target;
    if (t && t.closest) {
      if (st.editApoyo && t.closest("#inApoyo")) st.editApoyo._b = 1;
      if (st.ag && t.closest("#inAgForm")) st.ag._b = 1;
      if (st.matForm && t.closest("#inMatForm") && e.type !== "click") st.matForm._b = 1;
      if (st.enForm && (t.closest("#inEnForm") || (e.type === "click" && t.closest('[data-a="en-ac-mas"],[data-a="en-ac-quitar"]')))) st.enForm._b = 1;
    }
    programarBorr();
  };
  ["input", "change", "click"].forEach((t) => document.addEventListener(t, marcarBorr));
  window.addEventListener("pagehide", instantanea);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") instantanea(); });

  /* Dónde se recupera cada copia y si este profesor todavía puede abrirla ahí */
  const dondeBorr = (d) => (d.k === "ag" ? { v: "agenda" } : d.k === "en" ? { v: "entrevistas" } : d.k === "mat" ? { v: "materiales" } : d.k === "not" ? { v: "noticias" } : { c: d.c, p: d.k === "ev" ? "notas" : d.k === "apoyo" ? "apoyos" : "observaciones" });
  const hrefBorr = (d) => { const w = dondeBorr(d); return "#" + new URLSearchParams(w.v ? { v: w.v } : { c: w.c, p: w.p }).toString(); };
  function sirveBorr(d) {
    if (d.k === "ag") return !PANEL && !!(info.menu && (info.clases || info.agenda));
    if (d.k === "en") return !PANEL && !!(info.menu && info.entrevistas);
    if (d.k === "mat") return !PANEL && !!(info.menu && info.materiales);
    if (d.k === "not") return !PANEL && !!(info.menu && info.noticias);
    const x = info.cursos.find((y) => y.curso === d.c);
    if (!x) return false;
    if (d.k === "ev") return !!info.notas;
    if (d.k === "obs") return !PANEL && !!x.jefe && !!info.observaciones;
    return d.k === "apoyo" && !PANEL && !!x.jefe;
  }
  // La que se está escribiendo ahora mismo no se ofrece
  const enUsoBorr = (k) => [st.ev, st.editApoyo, st.ag, st.enForm, st.matForm].some((o) => o && o._k === k) || (st.not && st.not.clave() === k) || Object.values(st.obsK || {}).includes(k);
  const haceBorr = (t) => {
    const m = Math.floor((Date.now() - t) / 6e4);
    return m < 1 ? "hace un momento" : m < 60 ? `hace ${plural(m, "minuto", "minutos")}` : m < 1440 ? `hace ${plural(Math.floor(m / 60), "hora", "horas")}` : `hace ${plural(Math.floor(m / 1440), "día", "días")}`;
  };
  const listaBorr = (filtro) => (conBorr() && info ? Object.entries(misBorr()).filter(([k, d]) => !enUsoBorr(k) && sirveBorr(d) && (!filtro || filtro(d))).sort(([, a], [, b]) => b.t - a.t) : []);
  // En la pantalla donde se escribió (w = { c, p } de un curso o { v } de una vista del menú)
  function htmlBorr(w) {
    const l = listaBorr((d) => { const x = dondeBorr(d); return w.v ? x.v === w.v : x.c === w.c && x.p === w.p; });
    if (!l.length) return "";
    return `<div class="in-borr in-noprint">${l.map(([k, d]) => `<div class="in-borr__fila" role="status">${ICO_BORR}
        <div class="in-borr__txt"><strong>Quedó sin guardar en este equipo: «${esc(d.q)}»</strong><small>${esc([w.v ? d.c : "", haceBorr(d.t)].filter(Boolean).join(" · "))}. Recupéralo, revísalo y toca «Guardar».</small></div>
        <div class="in-borr__acc"><button type="button" class="btn btn--chico" data-a="borr-recuperar" data-k="${esc(k)}">Recuperar</button><button type="button" class="btn-texto in-texto-suave" data-a="borr-descartar" data-k="${esc(k)}">Descartar</button></div>
      </div>`).join("")}</div>`;
  }
  // En el inicio: todo lo que quedó, con el enlace a donde se recupera
  function htmlBorrInicio() {
    const l = listaBorr();
    if (!l.length) return "";
    return `<section class="in-borr in-borr--inicio in-noprint"><div class="in-borr__cab">${ICO_BORR}<strong>${l.length === 1 ? "Quedó algo sin guardar en este equipo" : `Quedaron ${l.length} cosas sin guardar en este equipo`}</strong></div>
        <ul class="in-borr__lista">${l.map(([k, d]) => `<li><span class="in-borr__txt"><strong>${esc(d.q)}</strong><small>${esc([d.c, haceBorr(d.t)].filter(Boolean).join(" · "))}</small></span>
          <span class="in-borr__acc"><a class="btn btn--chico" href="${esc(hrefBorr(d))}">Ir a recuperarlo</a><button type="button" class="btn-texto in-texto-suave" data-a="borr-descartar" data-k="${esc(k)}">Descartar</button></span></li>`).join("")}</ul>
      </section>`;
  }
  // «Recuperar»: vuelve a abrir el editor con lo que quedó (y sigue guardando en esa misma copia)
  function recuperarBorr(k) {
    const d = misBorr()[k];
    if (!d || !sirveBorr(d)) { pintar(); return; }
    const x = d.datos, listo = (texto, tipo) => { st.msg = { texto, tipo: tipo || "ok" }; pintar(); window.scrollTo(0, 0); };
    const revisa = "Revisa y toca «Guardar» para que quede en el colegio.";
    if (d.k === "ev") {
      if (!cur || cur.curso !== d.c) return;
      if (!cur.evs) { mensaje("Espera a que carguen las notas."); return; }
      if (st.ev && st.evCambios && !enUsoBorr(k) && !confirm("Tienes otras notas sin guardar abiertas. ¿Cambiarlas por las que quedaron en este equipo?")) return;
      const ex = x.id ? cur.evs.evaluaciones.find((y) => y.id === x.id) : null;
      if (ex && !ex.puede) { mensaje("Ya no puedes cambiar esa evaluación."); return; }
      const { orig: o, ...mia } = x, hoy = ex && abrirEv(ex), otra = !!ex && !!d.base && ex.t !== d.base;
      // Si después la guardaron desde otra parte: lo que hay ahora, más lo que alcanzó a escribir aquí (salvo que haya cambiado entre una nota y dos partes)
      const juntas = otra && o && conDos(mia) === o.dos && hoy.orig.dos === o.dos;
      if (juntas) {
        const cambio = (v, antes) => String(v == null ? "" : v).trim() !== coma(antes || ""), m = deEv(mia);
        DATOS_EV.forEach((c) => { if (m[c] !== o[c]) hoy[c] = mia[c]; });
        Object.entries(mia.notas).forEach(([id, v]) => { if (cambio(v, o.notas[id])) hoy.notas[id] = v; });
        Object.entries(mia.partes).forEach(([id, par]) => { const a = o.partes[id] || []; [0, 1].forEach((n) => { if (o.dos && cambio(par[n], a[n])) { hoy.partes[id] = (hoy.partes[id] || ["", ""]).slice(); hoy.partes[id][n] = par[n]; } }); });
      }
      st.ev = { ...(hoy || {}), ...(juntas ? {} : mia), id: ex ? ex.id : "", puede: true, _k: k };
      st.evCambios = true; st.versiones = null; st.importar = null; st.libro = null; st.ordenando = null;
      if (x.id && !ex) return listo("Recuperado. Esa evaluación ya no está en la intranet: al guardar, queda como una nueva. " + revisa, "error");
      if (juntas) return listo(`Recuperado. Después de que escribiste esto, ${ex.por && ex.por === info.nombre ? "la guardaste desde otro equipo" : `${ex.por || "alguien"} guardó esta evaluación`}: aquí está lo que hay ahora más lo que escribiste. ` + revisa);
      if (otra) return listo("Recuperado. Ojo: alguien guardó esta evaluación después de que escribiste esto. Revisa las notas antes de guardar (lo de ahora queda en «Versiones anteriores»).", "error");
      return listo("Recuperado. " + revisa);
    }
    if (d.k === "apoyo") {
      if (!cur || cur.curso !== d.c) return;
      if (st.editApoyo && st.editApoyo._b && !confirm("Tienes otro apoyo a medio escribir. ¿Cambiarlo por el que quedó en este equipo?")) return;
      const ex = cur.apoyos.find((y) => y.id === (d.id || x.elegir)), libre = cur.estudiantes.some((e) => e.id === x.elegir);
      st.editApoyo = ex ? { ...ex, ...x, elegir: ex.id, _b: 1, _k: k } : { id: "", tipos: [], asigs: [], medidas: [], ...x, elegir: libre ? x.elegir : "", _b: 1, _k: k };
      return listo(d.id && !ex ? "Recuperado. Ese estudiante ya no estaba en la lista de apoyos: elígelo de nuevo si corresponde. " + revisa : "Recuperado. " + revisa, d.id && !ex ? "error" : "ok");
    }
    if (d.k === "ag") {
      if (cargando(st.fe) || !st.fe.datos) { mensaje("Espera a que cargue la agenda."); return; }
      if (st.ag && st.ag._b && !confirm("Tienes otra fecha a medio escribir. ¿Cambiarla por la que quedó en este equipo?")) return;
      const ex = x.id ? (st.fe.datos.fechas || []).find((y) => String(y.id) === String(x.id)) : null;
      st.ag = { ...x, id: ex ? ex.id : "", _b: 1, _k: k }; st.agBorrar = null;
      return listo(x.id && !ex ? "Recuperado. Esa fecha ya no está en la agenda: al guardar, queda como una nueva. " + revisa : "Recuperado. " + revisa, x.id && !ex ? "error" : "ok");
    }
    if (d.k === "en") {
      if (cargando(st.en) || !st.en.datos) { mensaje("Espera a que carguen las entrevistas."); return; }
      if (st.enForm && st.enForm._b && !confirm("Tienes otra entrevista a medio escribir. ¿Cambiarla por la que quedó en este equipo?")) return;
      const ex = x.id ? (st.en.datos.entrevistas || []).find((y) => String(y.id) === String(x.id)) : null;
      st.enForm = { ...x, id: ex ? ex.id : "", ...(ex ? { nombre: ex.nombre } : {}), acuerdos: x.acuerdos && x.acuerdos.length ? x.acuerdos : [{ t: "", f: "" }], _b: 1, _k: k };
      st.enBorrar = null;
      if (st.enForm.curso) estudiantesEn(st.enForm.curso);
      return listo(x.id && !ex ? "Recuperada. Esa entrevista ya no está en el registro: al guardar, queda como una nueva. " + revisa : "Recuperada. " + revisa, x.id && !ex ? "error" : "ok");
    }
    if (d.k === "mat") {
      if (st.matForm && st.matForm._b && !confirm("Tienes otro material a medio escribir. ¿Cambiarlo por el que quedó en este equipo?")) return;
      st.matForm = { ...x, cursos: Array.isArray(x.cursos) ? x.cursos : [], _b: 1, _k: k }; st.matArchivo = null; st.matBorrar = "";
      return listo(`Recuperado. ${x.modo === "archivo" ? (x.id ? "Si habías elegido otro archivo, elígelo de nuevo. " : "Elige de nuevo el archivo. ") : ""}Revisa y toca «${x.id ? "Guardar cambios" : "Subir al banco"}».`);
    }
    if (d.k === "not") {
      if (!st.not) { mensaje("Espera a que carguen las noticias."); return; }
      if (st.not.sucia() && !confirm("Tienes otra noticia a medio escribir. ¿Cambiarla por la que quedó en este equipo?")) return;
      st.not.soltar(); st.not.recuperar(x, k); pintar(); return;
    }
    if (d.k === "obs") {
      if (!cur || cur.curso !== d.c) return;
      trabajar(async () => {
        st.obsPer = d.per; st.obsVer = null;
        if (!(cur.obs && cur.obs[d.per])) { pintar(); await cargarObs(d.per, st.obsV); }
        const O = cur.obs && cur.obs[d.per];
        if (!O) { pintar(); return; }
        const m = obsEdit(d.per), ids = new Set(O.estudiantes.map((e) => e.id)), ks = (st.obsK = st.obsK || {});
        let n = 0;
        Object.entries(x).forEach(([id, v]) => { if (ids.has(id) && typeof v === "string") { m[id] = v; n++; } });
        if (ks[d.per] && ks[d.per] !== k) quitarBorr(ks[d.per]);
        ks[d.per] = k; delete ultimoBorr[k];
        instantanea();
        listo(`Recuperado: ${plural(n, "observación", "observaciones")}. Revisa y toca «Guardar» (o «Guardar todas»).`);
      });
    }
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest('[data-a^="borr-"]');
    if (!b || !caja() || !caja().contains(b) || st.ocupado) return;
    const k = b.dataset.k || "";
    if (b.dataset.a === "borr-recuperar") { recuperarBorr(k); return; }
    if (b.dataset.a === "borr-descartar") {
      if (!confirm("¿Borrar lo que quedó sin guardar en este equipo? No se puede deshacer.")) return;
      quitarBorr(k); const y = window.scrollY; pintar(); window.scrollTo(0, y);
    }
  });

  /* ---------- Inicio ---------- */
  // Nombre, logo y color del colegio (los elige la administración del colegio)
  function marcaColegio() {
    const n = nombreColegio();
    if (n) { document.title = (PANEL ? "Notas de todos los cursos" : "Intranet docente") + " | " + n; const q = $("quien"); if (q) q.textContent = n; }
    if (sitio.logo) { const l = document.querySelector(".barra__logo"); if (l) l.src = sitio.logo; }
    window.COLOR.poner(sitio.color);
  }
  async function iniciar() {
    try { sitio = await fetch("../config", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)); } catch (e) { sitio = null; }
    if (!sitio) { st.paso = "error"; st.error = navigator.onLine === false ? "Failed to fetch" : "No se pudo abrir la intranet del colegio."; pintar(); return; }
    marcaColegio();
    // Enlace de la invitación (#primeravez=correo): el correo queda escrito
    const pv = /(?:^#|&)primeravez=([^&]+)/.exec(location.hash);
    if (pv) { try { st.correo = decodeURIComponent(pv[1]); } catch (e) { st.correo = ""; } history.replaceState(null, "", location.pathname + location.search); }
    if (PANEL) {
      credPanel = credencialesPanel();
      if (!credPanel) { st.paso = "panelSin"; pintar(); return; }
      await entrarCon("panel", false);
      return;
    }
    // Con PIN en este equipo: se pide el PIN (salvo que esta pestaña ya lo haya escrito)
    const corta = leerCorta();
    if (corta) { await entrarCon(corta, false); return; }
    if (conPin()) { st.paso = "pin"; pintar(); return; }
    const propia = leer(SESION);
    if (propia) { await entrarCon(propia, false); return; }
    st.paso = "entrar";
    if (pv && st.correo) st.msg = { texto: "Bienvenido/a. Para entrar la primera vez, toca «Primera vez u olvidé mi contraseña».", tipo: "ok" };
    pintar();
  }
  const red = () => { const s = $("sinRed"); if (s) s.hidden = navigator.onLine !== false; };
  window.addEventListener("online", red);
  window.addEventListener("offline", red);
  red();
  if (!PANEL) window.INSTALAR($("instalar"), "la intranet");
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { /* se usa sin instalar */ });
  iniciar();
})();
