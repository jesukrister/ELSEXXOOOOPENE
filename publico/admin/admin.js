/* ==========================================================
   Administración del colegio (/admin/): para las cuentas de la intranet con «Administración».
   - Inicio: lo que falta para dejar lista la intranet (datos, cursos, estudiantes, profesores, invitaciones).
   - Colegio: nombre, logo, color, módulos, a quién avisar las faltas graves y cómo se calculan las notas.
   - Cursos: el orden de los cursos, sus asignaturas y su profesor/a jefe.
   - Estudiantes y Profesores: se cargan desde Excel (o uno por uno) y se invita a los profesores por correo.
   - App: la app para familias y directivos (cuántos entraron, códigos de acceso por curso y hojas para imprimir).
   - Materiales: el banco de materiales (sus dos interruptores, la conexión con el Google Drive del colegio y todo lo que
     han subido los profesores).
   - Noticias: sus tres interruptores (intranet, app y página pública) y la autorización de imagen de cada estudiante, sin
     la que no se puede publicar una foto donde aparece.
   - Reglamento: las faltas (leves, graves y gravísimas) que salen como botones en «Anotaciones».
   - Respaldo: una copia de todo para guardar en el computador y el registro de cambios.
   Usa la misma sesión de la intranet (se entra allá) y además pide la contraseña una vez al día: el RUT de los
   estudiantes solo se ve aquí.
   ========================================================== */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const leerLS = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const CORTA = window.SESION_CORTA;
  const sesion = () => CORTA.leer() || leerLS("idoc-intranet") || "";
  const guardarSesion = (s) => { if (CORTA.leer()) CORTA.guardar(s); else try { localStorage.setItem("idoc-intranet", s); } catch (e) { /* sin almacenamiento */ } };
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const listaY = (l) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}` : l[0] || "");
  const norm = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const fecha = (t) => { const d = new Date(t); return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`; };
  const fechaIso = (iso) => { const [a, m, d] = String(iso).split("-").map(Number); return m && d ? `${d} de ${MESES[m - 1]} de ${a}` : ""; };
  const hoyIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  // El mismo nombre aunque se escriba distinto («1º BASICO A» y «1° básico A»): igual que el servidor
  const claveNombre = (v) => norm(v).replace(/\s*[º°ª]\s*/g, "° ").replace(/\s+/g, " ").trim();
  const fechaHora = (t) => { const d = new Date(t); return `${fecha(t)}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const TABS = [["inicio", "Inicio"], ["colegio", "Colegio"], ["cursos", "Cursos"], ["estudiantes", "Estudiantes"], ["profesores", "Profesores"], ["app", "App"], ["materiales", "Materiales"], ["noticias", "Noticias"], ["reglamento", "Reglamento"], ["respaldo", "Respaldo"]];
  const G = { leve: "Leve", grave: "Grave", gravisima: "Gravísima" };

  let D = null, ocupado = false;
  const st = { tab: "inicio", cursos: [], faltas: [], logo: undefined, estCurso: "", est: null, editEst: null, impEst: null, impProf: null, editProf: null, registro: null, app: null, appCurso: "", appCod: null, iconos: undefined,
    mat: { drive: null, error: "", revisando: false, pasos: false, url: "", codigo: "", manifiesto: "", confirmar: null, aviso: "" }, matPanel: null,
    img: { D: null, error: "", curso: "", cambios: {} } };

  /* ---------- Servidor ---------- */
  async function pedir(ruta, cuerpo, comoTexto) {
    const r = await fetch(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(cuerpo || {}), sesion: sesion() }) });
    if (r.ok && comoTexto) return r.text();
    const j = await r.json().catch(() => ({}));
    if (j.pideClave) { await confirmarClave(); return pedir(ruta, cuerpo, comoTexto); }
    if (!r.ok) { const e = new Error(j.error || "No se pudo conectar con el servidor."); e.salir = !!j.salir; e.estado = r.status; throw e; }
    return j;
  }
  // La contraseña, una vez al día: en un recuadro encima, para no perder lo que se estaba escribiendo. Al confirmar, sigue solo.
  let confirmando = null;
  function confirmarClave() {
    return confirmando || (confirmando = new Promise((ok, mal) => {
      const d = document.createElement("dialog"); d.className = "ad-clave";
      d.innerHTML = `<form class="in-form" novalidate><h2>Escribe tu contraseña</h2>
          <p class="in-ayuda">Aquí se ven los datos de todo el colegio: por seguridad, se pide una vez al día.</p>
          <label class="campo">Contraseña<input type="password" name="clave" autocomplete="current-password" required></label>
          <div role="alert"></div>
          <div class="in-fila-botones"><button type="submit" class="btn">Seguir</button><button type="button" class="btn-texto">Cancelar</button></div></form>`;
      const f = d.querySelector("form"), aviso = d.querySelector('[role="alert"]'), [seguir, cancelar] = d.querySelectorAll("button");
      const fin = (e) => { confirmando = null; d.remove(); if (e) mal(e); else ok(); };
      const cerrar = () => { const e = new Error("Para seguir en la administración hay que escribir la contraseña."); e.sinClave = true; fin(e); };
      cancelar.addEventListener("click", cerrar);
      d.addEventListener("cancel", (e) => { e.preventDefault(); cerrar(); });
      f.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!f.elements.clave.value || seguir.disabled) return;
        seguir.disabled = true; aviso.textContent = "";
        try {
          const r = await fetch("/colegio/confirmar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sesion: sesion(), clave: f.elements.clave.value }) }), j = await r.json().catch(() => ({}));
          if (r.ok) { guardarSesion(j.sesion); fin(); return; }
          if (j.salir) { const x = new Error(j.error); x.salir = true; fin(x); return; }
          aviso.innerHTML = `<p class="insp__msg insp__msg--error">${esc(j.error || "No se pudo conectar con el servidor.")}</p>`; f.elements.clave.select();
        } catch (x) { aviso.innerHTML = '<p class="insp__msg insp__msg--error">Se cortó la conexión. Inténtalo cuando tengas internet.</p>'; }
        seguir.disabled = false;
      });
      document.body.append(d); d.showModal();
    }));
  }
  function msg(texto, tipo) {
    const c = $("adMsg");
    c.innerHTML = texto ? `<p class="insp__msg insp__msg--${tipo || "error"}" role="status">${esc(texto)}</p>` : "";
    if (texto) c.scrollIntoView({ block: "nearest" });
  }
  async function trabajar(fn) {
    if (ocupado) return;
    ocupado = true;
    const bs = [...document.querySelectorAll("#admin button:not([disabled])")];
    bs.forEach((b) => { b.disabled = true; });
    try { await fn(); }
    catch (e) {
      if (e && e.salir) { pintarSinSesion(); return; }
      msg(e && /Failed to fetch|Load failed|network/i.test(e.message || "") ? "Se cortó la conexión. Inténtalo cuando tengas internet." : (e && e.message) || "Algo falló.");
    } finally { ocupado = false; bs.forEach((b) => { if (b.isConnected) b.disabled = false; }); }
  }
  // Con PIN o en un computador compartido: 30 minutos sin tocar nada y se cierra (y no quedan RUT en la pantalla)
  CORTA.alDormir(() => { CORTA.guardar(null); D = null; document.querySelectorAll("dialog").forEach((d) => d.remove()); $("adMsg").innerHTML = ""; const h = $("adImprimir"); if (h) h.remove(); pintarSinSesion(); });
  function pintarSinSesion() {
    $("adTabs").hidden = true;
    $("admin").innerHTML = `<section class="tarjeta in-entrar"><h1 class="in-h1">Entra primero a la intranet</h1>
      <p class="in-ayuda">La administración del colegio usa tu cuenta de la intranet. Entra allá con tu correo y vuelve aquí desde el menú («Administración del colegio»).</p>
      <a class="btn btn--grande" href="../intranet/">Ir a la intranet</a></section>`;
  }
  async function cargar(recordar) {
    D = await pedir("/colegio/datos");
    if (!recordar || !st.cursos.length) st.cursos = cursosEditables();
    // (con cambios sin guardar en «Cursos», los que acaban de llegar con una lista de estudiantes se agregan al final)
    else cursosEditables().forEach((c) => { if (c.fuera && !st.cursos.some((x) => x.nombre === c.nombre)) st.cursos.push(c); });
    st.faltas = D.faltas.map((f) => ({ ...f }));
    st.logo = undefined;
    marca();
  }
  function cursosEditables() {
    const conf = D.colegio.cursos || [];
    const l = conf.map((c) => ({ nombre: c.nombre, asignaturas: c.asignaturas.join(", "), nuevo: false }));
    D.cursos.forEach((c) => { if (!l.some((x) => x.nombre === c.curso)) l.push({ nombre: c.curso, asignaturas: "", nuevo: false, fuera: true }); });
    return l;
  }
  function marca() {
    $("adColegio").textContent = D.colegio.nombre || "";
    document.title = "Administración | " + (D.colegio.nombre || "colegio");
    window.COLOR.poner(D.colegio.color);
    $("adLogo").src = D.colegio.logo || "../intranet/icono-192.png";
  }
  const datoCurso = (n) => D.cursos.find((c) => c.curso === n) || { estudiantes: 0, asignaturas: [], jefe: "" };

  /* ---------- Pestañas ---------- */
  function pintar() {
    const t = $("adTabs");
    t.hidden = false;
    t.innerHTML = TABS.map(([k, n]) => `<a class="ad-tab" href="#${k}"${k === st.tab ? ' aria-current="page"' : ""}>${n}</a>`).join("");
    const act = t.querySelector("[aria-current]");
    if (act && t.scrollWidth > t.clientWidth) t.scrollLeft = act.offsetLeft - (t.clientWidth - act.offsetWidth) / 2;
    const c = $("admin");
    ({ inicio: pintarInicio, colegio: pintarColegio, cursos: pintarCursos, estudiantes: pintarEstudiantes, profesores: pintarProfesores, app: pintarApp, materiales: pintarMateriales, noticias: pintarNoticias, reglamento: pintarReglamento, respaldo: pintarRespaldo }[st.tab] || pintarInicio)(c);
  }
  window.addEventListener("hashchange", () => { const k = location.hash.slice(1); if (TABS.some(([x]) => x === k)) { st.tab = k; msg(""); pintar(); window.scrollTo(0, 0); if (k === "respaldo" && !st.registro) cargarRegistro(); if (k === "app") cargarApp(); if (k === "materiales") { cargarDrive(); if (st.matPanel) st.matPanel.refrescar(); } if (k === "noticias") cargarImagen(); } });

  /* ---------- Inicio ---------- */
  function pintarInicio(c) {
    const est = D.cursos.reduce((n, x) => n + x.estudiantes, 0), activos = D.profesores.filter((p) => p.activo).length;
    const sinJefe = D.cursos.filter((x) => x.estudiantes && !x.jefe).length, porConfirmar = D.cursos.filter((x) => x.jefeSolo).map((x) => x.curso);
    const mo = D.colegio.modulos, enDrive = [mo.materiales || mo.appMateriales ? "los materiales" : "", mo.noticias ? "las fotos de las noticias" : ""].filter(Boolean);
    const pasos = [
      [!!D.colegio.nombre && D.colegio.nombre !== "Mi colegio", "Datos del colegio", "Nombre, logo, color y a quién avisar las faltas graves.", "colegio"],
      [D.cursos.length > 0, "Cursos y asignaturas", "La lista de cursos en orden, con sus asignaturas.", "cursos"],
      [est > 0, "Estudiantes", "Sube el Excel con RUT, nombre y curso.", "estudiantes"],
      [D.profesores.length > 1, "Profesores", "Sube el Excel con correo, nombre, cursos y asignaturas.", "profesores"],
      [D.faltasPropias, "Reglamento", "Pega las faltas de tu reglamento para las anotaciones.", "reglamento"],
      [D.profesores.some((p) => p.invitado || p.activo) && D.profesores.length > 1, "Invitar a los profesores", "Les llega un correo con el enlace y los pasos para entrar.", "profesores"],
      // Solo si el banco de materiales o las noticias están encendidos
      ...(enDrive.length ? [[D.driveListo && !D.driveError, `Google Drive para ${listaY(enDrive)}`, D.driveError ? "Dejó de funcionar: mientras tanto no se pueden subir ni descargar archivos." : D.driveListo ? "Ahí se guardan los archivos que suben los profesores." : `Conéctalo para que los profesores puedan subir archivos. Mientras tanto solo pueden ${listaY([mo.materiales || mo.appMateriales ? "compartir enlaces" : "", mo.noticias ? "hacer noticias sin foto" : ""].filter(Boolean))}.`, "materiales"]] : []),
      ...(mo.noticias ? [[D.conImagen > 0, "Autorización de imagen", "Anota qué familias la dieron: sin eso no se puede publicar una foto donde aparece un estudiante.", "noticias"]] : []),
    ];
    const yo = D.profesores.find((p) => p.correo === D.yo), pila = yo && yo.nombre && !/^administraci|^direcci/i.test(yo.nombre) ? ", " + yo.nombre.split(" ")[0] : "";
    c.innerHTML = `<h1 class="in-h1">Hola${esc(pila)}</h1>
      <section class="tarjeta ad-sec"><div class="ad-estado">
        <div><strong>${D.cursos.length}</strong>cursos</div><div><strong>${est}</strong>estudiantes</div>
        <div><strong>${D.profesores.length}</strong>profesores</div><div><strong>${activos}</strong>ya entraron</div></div></section>
      <section class="tarjeta ad-sec"><h2>Para dejar lista la intranet</h2>
        <ol class="ad-pasos">${pasos.map(([ok, t, d, k]) => `<li><span class="ad-chip ${ok ? "ad-chip--si" : "ad-chip--no"}">${ok ? "Listo" : "Falta"}</span> <a href="#${k}"><strong>${t}</strong></a><br><span class="ad-bajo">${d}</span></li>`).join("")}</ol>
        ${porConfirmar.length ? `<p class="in-ayuda">Falta confirmar al profesor/a jefe de ${esc(listaY(porConfirmar))}: se marcó en la intranet. Revísalo en <a href="#cursos">Cursos</a> (hasta entonces no ve las entrevistas de otros profesores ni publica avisos).</p>` : ""}
        ${sinJefe ? `<p class="in-ayuda">${plural(sinJefe, "curso no tiene", "cursos no tienen")} profesor/a jefe: asígnalo en «Cursos».</p>` : ""}
        ${D.correoListo ? "" : '<p class="insp__msg insp__msg--error">Falta activar el envío de correos: sin eso los profesores no reciben el código para entrar la primera vez. Avísale a quien instaló la intranet.</p>'}
        ${copias().mal ? `<p class="insp__msg insp__msg--error">${esc(copias().mal)} <a href="#respaldo">Ir a «Respaldo»</a></p>` : ""}</section>
      <section class="tarjeta ad-sec"><h2>Atajos</h2><div class="in-fila-botones">
        <a class="btn btn--suave" href="../intranet/">Abrir la intranet</a>${D.colegio.modulos.app ? '<a class="btn btn--suave" href="../app/">Abrir la app</a>' : ""}${D.colegio.modulos.notas ? '<a class="btn btn--suave" href="../intranet/?panel">Notas de todos los cursos</a>' : ""}</div></section>`;
  }

  /* ---------- Colegio ---------- */
  function pintarColegio(c) {
    const C = D.colegio, A = D.ajustes, anio = new Date().getFullYear();
    const logo = st.logo !== undefined ? st.logo : C.logo;
    c.innerHTML = `<h1 class="in-h1">Datos del colegio</h1>
      <form class="ad-form" id="adColegioForm" novalidate>
        <section class="tarjeta ad-sec"><h2>Nombre y apariencia</h2><div class="ad-grid">
          <label class="campo">Nombre del colegio<input type="text" name="nombre" maxlength="90" value="${esc(C.nombre)}"></label>
          <label class="campo">Nombre corto (opcional)<input type="text" name="corto" maxlength="40" value="${esc(C.corto)}"></label>
          <div class="campo">Color principal<div class="ad-color"><input type="color" name="color" value="${esc(C.color)}" aria-label="Color principal"><span class="ad-bajo">Botones, pestañas y menú de la intranet.</span></div></div>
          <div class="campo">Logo<div class="ad-logo">${logo ? `<img src="${esc(logo)}" alt="Logo del colegio">` : '<span class="ad-bajo">Sin logo</span>'}
            <label class="btn btn--suave btn--chico in-archivo">Elegir imagen<input type="file" id="adLogoArchivo" accept="image/png,image/jpeg,image/webp" hidden></label>
            ${logo ? '<button type="button" class="btn-texto" data-a="logo-quitar">Quitar</button>' : ""}</div><span class="ad-bajo">PNG o JPG, idealmente cuadrado.</span></div>
        </div></section>
        <section class="tarjeta ad-sec"><h2>Módulos de la intranet</h2><p class="in-ayuda">Lo que no marques no aparece en la intranet de los profesores.</p>
          <div class="ad-modulos">${Object.entries(D.modulos).filter(([k]) => !esApp(k) && k !== "dosPasos").map(casillaModulo).join("")}</div></section>
        <section class="tarjeta ad-sec"><h2>App para familias y directivos</h2>
          <p class="in-ayuda">${D.planApp ? "Las familias entran con el RUT del estudiante y un código que imprimes en la pestaña «App». Ven las notas que anotan los profesores (si «Notas» está encendido), la agenda del curso y los avisos; las anotaciones, solo si las marcas aquí." : "Tu plan no incluye la app para familias. Si la quieren, pídesela a quien les instaló la intranet."}</p>
          <div class="ad-modulos">${Object.entries(D.modulos).filter(([k]) => esApp(k)).map(casillaModulo).join("")}</div></section>
        <section class="tarjeta ad-sec"><h2>Seguridad al entrar</h2>
          <p class="in-ayuda">Las cuentas con «Administración» o «Directivo» confirman con un código al correo la primera vez que entran en cada equipo: con la contraseña sola no basta. Puedes pedírselo a todos los profesores (cada uno necesita abrir su correo una vez por equipo).</p>
          <div class="ad-modulos">${casillaModulo(["dosPasos", D.modulos.dosPasos])}</div></section>
        <section class="tarjeta ad-sec"><h2>Anotaciones: a quién avisar</h2><div class="ad-grid">
          <label class="campo">Cargo que recibe las faltas graves<input type="text" name="encargado" maxlength="60" value="${esc(C.encargado)}" placeholder="Ej.: Inspectoría General"></label>
          <label class="campo">Nombre del reglamento<input type="text" name="reglamento" maxlength="100" value="${esc(C.reglamento)}"></label>
          <label class="campo ad-ancho">Correos que reciben las faltas graves y gravísimas (hasta 6)<textarea name="avisar" rows="2" placeholder="convivencia@colegio.cl">${esc((C.avisar || []).join(", "))}</textarea></label>
        </div></section>
        <section class="tarjeta ad-sec"><h2>Notas</h2><div class="ad-grid">
          <label class="campo">Peso de las notas de proceso (%)<input type="number" name="pesoProceso" min="10" max="90" step="1" value="${esc(A.pesoProceso)}"><span class="ad-bajo">El producto vale el resto (${100 - A.pesoProceso} %).</span></label>
          <label class="campo">Día en que empieza el 2° semestre<input type="date" name="segundoSemestre" value="${anio}-${esc(A.segundoSemestre)}"><span class="ad-bajo">Solo cuenta el día y el mes.</span></label>
        </div></section>
        <div class="in-fila-botones"><button type="submit" class="btn btn--grande">Guardar los datos del colegio</button></div>
      </form>`;
    $("adColegioForm").addEventListener("submit", (e) => { e.preventDefault(); guardarColegio(); });
    $("adLogoArchivo").addEventListener("change", (e) => leerLogo(e.target.files && e.target.files[0]));
  }
  const esApp = (k) => (D.modulosApp || []).includes(k);
  function casillaModulo([k, n]) {
    const fuera = esApp(k) && !D.planApp;
    return `<label class="casilla"><input type="checkbox" name="mod" value="${k}"${D.colegio.modulos[k] && !fuera ? " checked" : ""}${fuera ? " disabled" : ""}><span>${esc(n)}${fuera ? ' <span class="ad-bajo">(no incluido en tu plan)</span>' : ""}</span></label>`;
  }
  // Íconos de la app (los que se ven en la pantalla del celular): el logo centrado sobre fondo blanco
  function iconosDe(img) {
    const hacer = (tam, k) => {
      const cv = document.createElement("canvas"); cv.width = cv.height = tam;
      const x = cv.getContext("2d"), lado = tam * k, f = Math.min(lado / img.width, lado / img.height), w = img.width * f, h = img.height * f;
      x.fillStyle = "#fff"; x.fillRect(0, 0, tam, tam);
      x.imageSmoothingQuality = "high"; x.drawImage(img, (tam - w) / 2, (tam - h) / 2, w, h);
      return cv.toDataURL("image/png");
    };
    for (const k of [0.62, 0.5]) {
      const i = { i180: hacer(180, k + 0.1), i192: hacer(192, k), i512: hacer(512, k) };
      if (Object.values(i).every((v) => v.length < 590000)) return i;
    }
    return null;
  }
  const imagenDe = (src) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
  function leerLogo(f) {
    if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => {
      const k = Math.min(1, 256 / Math.max(img.width, img.height)), cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      let d = cv.toDataURL("image/png");
      if (d.length > 250000) d = cv.toDataURL("image/jpeg", 0.88);
      URL.revokeObjectURL(url);
      st.logo = d; st.iconos = iconosDe(img); leerFormColegio(); pintar();
      msg("Logo listo. Toca «Guardar los datos del colegio».", "ok");
    };
    img.onerror = () => { URL.revokeObjectURL(url); msg("No pude abrir esa imagen. Usa un PNG o JPG."); };
    img.src = url;
  }
  let borradorColegio = null;
  function leerFormColegio() {
    const f = $("adColegioForm");
    if (!f) return null;
    const v = (n) => f.elements[n].value;
    const ss = /^\d{4}-(\d{2}-\d{2})$/.exec(v("segundoSemestre"));
    borradorColegio = {
      colegio: { nombre: v("nombre"), corto: v("corto"), color: v("color"), encargado: v("encargado"), reglamento: v("reglamento"), avisar: v("avisar"),
        modulos: Object.fromEntries([...f.querySelectorAll('input[name="mod"]')].map((x) => [x.value, x.checked])), ...(st.logo !== undefined ? { logo: st.logo } : {}) },
      ajustes: { pesoProceso: +v("pesoProceso"), ...(ss ? { segundoSemestre: ss[1] } : {}) },
    };
    Object.assign(D.colegio, { ...borradorColegio.colegio, logo: st.logo !== undefined ? st.logo : D.colegio.logo });
    Object.assign(D.ajustes, borradorColegio.ajustes);
    return borradorColegio;
  }
  function guardarColegio() {
    const x = leerFormColegio();
    if (!x.colegio.nombre.trim()) { msg("Escribe el nombre del colegio."); return; }
    const malos = String(x.colegio.avisar).split(/[\s,;]+/).filter(Boolean).filter((c) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c));
    if (malos.length) { msg("Revisa estos correos: " + malos.join(", ")); return; }
    trabajar(async () => {
      // El ícono de la app sale del logo (si el logo se subió antes de tener la app, se hace ahora)
      const logo = st.logo !== undefined ? st.logo : D.colegio.logo;
      if (logo && st.iconos === undefined && !D.iconos) { const im = await imagenDe(logo); st.iconos = im ? iconosDe(im) : null; }
      if (logo && st.iconos) x.iconos = st.iconos;
      await pedir("/colegio/guardar", x);
      st.iconos = undefined;
      await cargar(true); pintar(); msg("Listo: se guardaron los datos del colegio.", "ok");
    });
  }

  /* ---------- Cursos ---------- */
  function pintarCursos(c) {
    const profs = D.profesores.slice().sort((a, b) => (a.nombre || a.correo).localeCompare(b.nombre || b.correo, "es"));
    const opJefe = (sel) => `<option value="">Sin profesor/a jefe</option>${profs.map((p) => `<option value="${esc(p.correo)}"${p.correo === sel ? " selected" : ""}>${esc(p.nombre || p.correo)}</option>`).join("")}`;
    const fila = (x, i) => { const d = datoCurso(x.nombre);
      return `<tr><td data-l="Curso">${x.nuevo ? `<input type="text" data-cur="nombre" data-i="${i}" value="${esc(x.nombre)}" maxlength="60" aria-label="Nombre del curso">` : `<strong>${esc(x.nombre)}</strong>${x.fuera ? '<br><span class="ad-bajo">Viene de la lista de estudiantes</span>' : ""}`}</td>
        <td data-l="Asignaturas"><textarea data-cur="asignaturas" data-i="${i}" rows="2" placeholder="Si lo dejas vacío: las de base" aria-label="Asignaturas de ${esc(x.nombre)}">${esc(x.asignaturas)}</textarea>
          <button type="button" class="btn-texto ad-bajo" data-a="cur-copiar" data-i="${i}">Usar estas en todos</button></td>
        <td data-l="Estudiantes" class="ad-num">${d.estudiantes}</td>
        <td data-l="Profesor/a jefe">${x.nuevo || x.nombre !== (D.cursos.find((y) => y.curso === x.nombre) || {}).curso ? '<span class="ad-bajo">Guarda primero</span>' : `<select data-a="cur-jefe" data-c="${esc(x.nombre)}" aria-label="Profesor/a jefe de ${esc(x.nombre)}">${opJefe(d.jefe)}</select>${d.jefeSolo ? `<span class="ad-bajo">Se marcó en la intranet.</span> <button type="button" class="btn-texto" data-a="cur-confirmar" data-c="${esc(x.nombre)}" data-p="${esc(d.jefe)}">Confirmar</button>` : ""}`}</td>
        <td class="ad-acc"><button type="button" class="btn-texto" data-a="cur-subir" data-i="${i}" aria-label="Subir ${esc(x.nombre)}"${i ? "" : " disabled"}>↑</button><button type="button" class="btn-texto" data-a="cur-bajar" data-i="${i}" aria-label="Bajar ${esc(x.nombre)}"${i < st.cursos.length - 1 ? "" : " disabled"}>↓</button>
          ${d.estudiantes ? "" : `<button type="button" class="btn-texto" data-a="cur-quitar" data-i="${i}">Quitar</button>`}</td></tr>`; };
    c.innerHTML = `<h1 class="in-h1">Cursos y asignaturas</h1>
      <p class="in-ayuda">El orden de esta lista es el orden en que los profesores ven sus cursos. Separa las asignaturas con comas. Un curso sin asignaturas usa las de base: ${esc(D.asignaturasBase.join(", "))}.</p>
      <section class="tarjeta ad-sec"><div class="ad-marco"><table class="ad-tabla ad-tabla--cartas"><thead><tr><th>Curso</th><th>Asignaturas</th><th class="ad-num">Estudiantes</th><th>Profesor/a jefe</th><th><span class="in-oculto">Acciones</span></th></tr></thead>
        <tbody>${st.cursos.map(fila).join("") || '<tr><td colspan="5" class="vacio">Aún no hay cursos. Agrégalos abajo o sube los estudiantes.</td></tr>'}</tbody></table></div>
        <div class="in-fila-botones" style="margin-top:1rem"><button type="button" class="btn" data-a="cur-guardar">Guardar cursos y asignaturas</button></div></section>
      <section class="tarjeta ad-sec ad-form"><h2>Agregar cursos</h2><label class="campo">Uno por línea, escrito igual que en el Excel de estudiantes<textarea id="adCursosNuevos" rows="4" placeholder="1° básico A&#10;1° básico B&#10;2° básico A"></textarea></label>
        <button type="button" class="btn btn--suave" data-a="cur-agregar">Agregar a la lista</button></section>`;
  }
  function leerCursos() {
    document.querySelectorAll("[data-cur]").forEach((el) => { const x = st.cursos[+el.dataset.i]; if (x) x[el.dataset.cur] = el.value; });
  }

  /* ---------- Excel / CSV ---------- */
  let xlsxListo = null;
  const cargarXLSX = () => xlsxListo || (xlsxListo = new Promise((ok, fail) => {
    if (window.XLSX) return ok(window.XLSX);
    const sc = document.createElement("script");
    sc.src = "../base/xlsx/xlsx.core.min.js";
    sc.onload = () => (window.XLSX ? ok(window.XLSX) : fail(new Error("sin lector")));
    sc.onerror = () => { xlsxListo = null; fail(new Error("No se pudo cargar el lector de Excel.")); };
    document.head.append(sc);
  }));
  // Las hojas de un archivo, con sus filas como texto y en qué fila parten (para decir «fila 12» igual que en Excel). Un .csv es una sola
  async function hojasArchivo(f) {
    const a = window.ARCHIVOS.leer(await f.arrayBuffer());
    if (a.filas) return [{ hoja: "", desde: 1, filas: a.filas }];
    const X = await cargarXLSX();
    let wb;
    try { wb = X.read(a.libro, { type: a.tipo }); }
    catch (e) { throw new Error(/password/i.test(String(e && e.message)) ? "Ese Excel tiene contraseña. Quítasela (o guarda una copia sin contraseña) y elígelo de nuevo." : "No pude leer ese Excel. Prueba guardándolo de nuevo desde Excel como «Libro de Excel (.xlsx)»."); }
    return wb.SheetNames.map((hoja) => { const h = wb.Sheets[hoja];
      return { hoja, desde: h["!ref"] ? X.utils.decode_range(h["!ref"]).s.r + 1 : 1, filas: X.utils.sheet_to_json(h, { header: 1, raw: false, defval: "", blankrows: true }).map((r) => Array.from(r, (v) => String(v == null ? "" : v).trim())) }; });
  }
  /* Las filas con datos de un archivo. De un Excel con varias hojas se lee la primera que trae los títulos (antes puede haber una
     portada) y se dice cuáles quedaron fuera; con `todas`, se leen todas (por ejemplo, una por curso). */
  async function leerPlanilla(f, reglas, clave, falta, todas) {
    const con = (await hojasArchivo(f)).map((x) => ({ ...x, ...columnas(x.filas, reglas, clave) })).filter((x) => x.col);
    if (!con.length) throw new Error(falta);
    return { hojas: todas ? con : con.slice(0, 1), otras: todas ? [] : con.slice(1).map((x) => x.hoja), hoja: con[0].hoja, archivo: f };
  }
  const donde = (h, k, todas) => (todas ? `Hoja «${h.hoja}», fila ${h.desde + k}` : `Fila ${h.desde + k}`);
  // Lo que se avisa al revisar una lista: nombres escritos distinto que ya están en el colegio, y hojas que no se leyeron
  const htmlIguales = (l) => (!l || !l.length ? "" : `<p class="in-ayuda">${listaY(l.slice(0, 8).map(([a, b]) => `«${esc(a)}» queda como «${esc(b)}»`))}${l.length > 8 ? ` (y ${l.length - 8} más)` : ""}: ya ${l.length === 1 ? "está" : "están"} en el colegio, escrito así.</p>`);
  const htmlNuevos = (cursos) => { const hay = new Set(D.cursos.map((x) => claveNombre(x.curso))), l = hay.size ? cursos.filter((x) => !hay.has(claveNombre(x))) : [];
    return !l.length ? "" : `<p class="in-ayuda">Ojo: ${listaY(l.map((x) => `«${esc(x)}»`))} no ${l.length === 1 ? "está" : "están"} en la lista de cursos: se ${l.length === 1 ? "agrega como un curso nuevo" : "agregan como cursos nuevos"}. Si es uno que ya está, pero escrito de otra forma, corrígelo en el archivo.</p>`; };
  const htmlOtras = (I, a) => (!I.otras || !I.otras.length ? "" : `<p class="in-ayuda">Ojo: leí solo la hoja «${esc(I.hoja)}». El archivo trae ${I.otras.length === 1 ? "otra lista" : "otras listas"} en ${listaY(I.otras.slice(0, 12).map((x) => `«${esc(x)}»`))}${I.otras.length > 12 ? "…" : ""}. <button type="button" class="btn-texto" data-a="${a}">Leer todas las hojas</button></p>`);
  // Busca la fila de títulos (desde la fila `de`) y cuál columna es cuál: los nombres pueden variar. `i` es la última fila de títulos (pueden
  // ser dos: «Nombre del estudiante» arriba y, debajo, «Paterno», «Materno» y «Nombres») y `cab`, el título de cada columna
  const titulo = (v) => norm(v).replace(/[\s:*]+$/, "");
  function columnas(filas, reglas, clave, de = 0, hasta = 15) {
    const cuales = (cab) => { const col = {}; for (const [k, re] of Object.entries(reglas)) { const j = cab.findIndex((h) => re.test(h)); if (j >= 0) col[k] = j; } return col; };
    for (let i = de; i < Math.min(filas.length, hasta); i++) {
      const cab = filas[i].map(titulo), col = cuales(cab), j = col[clave];
      if (j === undefined) continue;
      const abajo = (filas[i + 1] || []).map(titulo), es = (h) => !!h && Object.values(reglas).some((re) => re.test(h));
      if ((abajo[j] && !reglas[clave].test(abajo[j])) || Object.keys(cuales(abajo)).length < 2) return { i, col, cab };
      const dos = Array.from({ length: Math.max(cab.length, abajo.length) }, (_, k) => (es(abajo[k]) ? abajo[k] : cab[k] || abajo[k] || ""));
      return { i: i + 1, col: cuales(dos), cab: dos };
    }
    return null;
  }
  function descargar(nombre, texto, tipo) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([texto], { type: tipo || "text/csv;charset=utf-8" }));
    a.download = nombre; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* ---------- Estudiantes ---------- */
  function pintarEstudiantes(c) {
    const cursos = D.cursos.map((x) => x.curso), I = st.impEst;
    const lista = st.est && st.est.curso === st.estCurso ? st.est.estudiantes : null, E = st.editEst;
    c.innerHTML = `<h1 class="in-h1">Estudiantes</h1>
      <section class="tarjeta ad-sec"><h2>Cargar desde Excel</h2>
        <p class="in-ayuda">El archivo necesita una fila de títulos con <b>RUT</b>, <b>Nombre</b> (mejor «Apellidos, Nombres»; o columnas separadas de Nombres y Apellidos) y <b>Curso</b>. ${D.colegio.modulos.noticias ? "El <b>Correo</b> y <b>Autoriza imagen</b> (sí o no) son opcionales." : "El <b>Correo</b> es opcional."} Sirve el Excel que descargas de otra plataforma si trae esas columnas (en cualquier orden).</p>
        <div class="ad-subir"><label class="btn in-archivo">Elegir archivo<input type="file" id="adEstArchivo" accept=".xlsx,.xls,.ods,.csv,.txt" hidden></label>
          <label class="campo" style="margin:0">Si el archivo no trae el curso<select id="adEstCurso"><option value="">El archivo trae el curso</option>${cursos.map((x) => `<option>${esc(x)}</option>`).join("")}</select></label>
          <button type="button" class="btn-texto" data-a="est-ejemplo">Descargar planilla de ejemplo</button></div>
        ${I ? `<div class="tarjeta ad-sec" style="margin-top:1rem;background:#fbfcfd"><strong>${plural(I.buenas, "estudiante listo", "estudiantes listos")}${I.cursos.length ? ` en ${plural(I.cursos.length, "curso", "cursos")}: ${esc(I.cursos.join(", "))}` : ""}.</strong>
            ${htmlOtras(I, "est-hojas")}${htmlIguales(I.iguales)}${htmlNuevos(I.cursos)}
            ${I.retirados ? `<p class="in-ayuda">${plural(I.retirados, "estudiante tiene", "estudiantes tienen")} fecha de retiro: no se ${I.retirados === 1 ? "carga" : "cargan"}.</p>` : ""}
            ${I.imagen ? `<p class="in-ayuda">Trae la autorización de imagen de ${plural(I.imagen, "estudiante", "estudiantes")}: queda anotada en «Noticias».</p>` : ""}
            ${I.malas.length ? `<p class="in-ayuda">${plural(I.malas.length, "fila tiene", "filas tienen")} problemas y no se ${I.malas.length === 1 ? "carga" : "cargan"}:</p><ul class="ad-malas">${I.malas.slice(0, 15).map((m) => `<li>${esc(I.lugares[m.fila - 1] || "")}: ${esc(m.motivo)}</li>`).join("")}${I.malas.length > 15 ? `<li>…y ${I.malas.length - 15} más</li>` : ""}</ul>` : ""}
            <label class="casilla" style="margin-top:.6rem"><input type="checkbox" id="adEstReemplazar"><span>En esos cursos, sacar de la lista a quien no viene en el archivo (sus notas y anotaciones se guardan)</span></label>
            <div class="in-fila-botones"><button type="button" class="btn" data-a="est-guardar"${I.buenas ? "" : " disabled"}>Guardar estudiantes</button><button type="button" class="btn btn--suave" data-a="est-cancelar">Cancelar</button></div></div>` : ""}
      </section>
      <section class="tarjeta ad-sec ad-form"><h2>Ver un curso</h2>
        <label class="campo">Curso<select id="adEstVer"><option value="">Elige el curso</option>${cursos.map((x) => `<option${x === st.estCurso ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
        ${lista ? `<div class="ad-marco"><table class="ad-tabla ad-tabla--cartas"><thead><tr><th>N°</th><th>Nombre</th><th>RUT</th><th>Correo</th><th><span class="in-oculto">Acciones</span></th></tr></thead><tbody>
          ${lista.map((e, i) => `<tr><td data-l="N°" class="ad-num">${i + 1}</td><td data-l="Nombre">${esc(e.nombre)}</td><td data-l="RUT">${esc(e.rut)}</td><td data-l="Correo">${esc(e.correo || "")}</td>
            <td class="ad-acc"><button type="button" class="btn-texto" data-a="est-editar" data-r="${esc(e.rut)}">Cambiar</button><button type="button" class="btn-texto" data-a="est-sacar" data-r="${esc(e.rut)}">Sacar</button></td></tr>`).join("") || '<tr><td colspan="5" class="vacio">Este curso no tiene estudiantes.</td></tr>'}</tbody></table></div>` : ""}
      </section>
      <section class="tarjeta ad-sec ad-form"><h2>${E && E.rutOriginal ? "Cambiar a un estudiante" : "Agregar un estudiante"}</h2>
        <div class="ad-grid"><label class="campo">RUT<input type="text" id="adEstRut" value="${esc(E ? E.rut : "")}" placeholder="12.345.678-9"${E && E.rutOriginal ? " readonly" : ""}></label>
          <label class="campo">Apellidos, nombres<input type="text" id="adEstNombre" value="${esc(E ? E.nombre : "")}" placeholder="Rojas Díaz, Ana María"></label>
          <label class="campo">Curso<select id="adEstCursoUno">${cursos.map((x) => `<option${E ? (x === E.curso ? " selected" : "") : x === st.estCurso ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
          <label class="campo">Correo (opcional)<input type="email" id="adEstCorreo" value="${esc(E ? E.correo || "" : "")}"></label></div>
        <div class="in-fila-botones"><button type="button" class="btn" data-a="est-uno">${E && E.rutOriginal ? "Guardar cambios" : "Agregar"}</button>${E ? '<button type="button" class="btn btn--suave" data-a="est-uno-cancelar">Cancelar</button>' : ""}</div>
        ${cursos.length ? "" : '<p class="in-ayuda">Primero agrega los cursos en «Cursos», o sube el Excel con la columna Curso.</p>'}</section>`;
    $("adEstArchivo").addEventListener("change", (e) => importarEst(e.target.files && e.target.files[0]));
    $("adEstVer").addEventListener("change", (e) => { st.estCurso = e.target.value; st.editEst = null; if (st.estCurso) verCurso(); else pintar(); });
  }
  // (el RUT y el correo del apoderado, que traen algunas listas, no son los del estudiante)
  const REGLAS_EST = { rut: /^(rut|run|r\.u\.t|r\.u\.n)\b(?!.*\b(apoderad|madre|padre|tutor|prof|docente|jefe|contacto|suplente|titular))/, dv: /^(dv|d\.v\.?|dig(ito)?\.? ?ver(ificador)?\.?|digito)( (rut|run))?$/,
    nombre: /^(nombre|nombres? completos?|nombres? (y )?apellidos?|apellidos?,? (y )?nombres?|nomina)( (de )?(del |la |los |las )?(alumn[oa]|estudiante)s?(\/as?|\(as?\))?)?$|^(alumn[oa]|estudiante)s?(\/as?|\(as?\))?$/,
    nombres: /^nombres?( (del )?(alumno|estudiante))?$/, ap1: /^(apellido paterno|primer apellido|ap\.? paterno|paterno)( (del )?(alumno|estudiante))?$/, ap2: /^(apellido materno|segundo apellido|ap\.? materno|materno)( (del )?(alumno|estudiante))?$/, aps: /^apellidos?( (del )?(alumno|estudiante))?$/,
    curso: /^(curso|nivel y curso|curso y letra|(desc(ripcion)?\.? ?)?grado)$/, letra: /^(letra|paralelo)( (del )?curso)?$/, retiro: /^(fecha )?(de )?retiro$/,
    correo: /^(correo|email|e-mail|mail)(?!.*\b(apoderad|madre|padre|tutor|prof|docente|jefe|contacto|suplente|titular))/,
    imagen: /^(imagen|fotos?)$|^(autoriz\w*|uso|derechos?|permiso)\b.*\b(imagen|fotos?|fotografias?)\b/ };
  // «Autoriza imagen»: sí, no, o nada si la celda está vacía o dice otra cosa (así no cambia lo que ya estaba anotado)
  const siONo = (v) => { const t = norm(v).replace(/[.!]/g, ""); return /^(si|s|x|1|ok|true|verdadero|autoriza|autorizad[oa]|si autoriza|firmad[oa])$/.test(t) ? true : /^(no|n|0|false|falso|no autoriza|no autorizad[oa])$/.test(t) ? false : undefined; };
  /* El nombre de cada fila: la columna «Nombre» o, si vienen separados, «Apellido1 Apellido2, Nombres» (la coma ordena la lista por apellido).
     Un solo título puede ir sobre varias columnas (ARCHIVOS.columnasDe). Cuál es el apellido lo dice el título («Apellidos y nombres»); si
     no, con tres columnas o más, los datos: los nombres de pila suelen venir de a dos. Si no se sabe, queda sin coma. */
  function lectorNombre(filas, { i, col, cab }) {
    const datos = filas.slice(i + 1), cols = {}, une = (r, l) => l.map((c) => String(r[c] || "").trim()).filter(Boolean).join(" "), con = (ap, no) => (ap && no ? `${ap}, ${no}` : ap || no);
    for (const k of ["nombre", "nombres", "aps", "ap1", "ap2"]) cols[k] = col[k] === undefined ? [] : /^ap\d/.test(k) ? [col[k]] : window.ARCHIVOS.columnasDe(cab, datos, col[k]);
    const l = cols.nombre, separados = cols.nombres.length && (cols.aps.length || cols.ap1.length || cols.ap2.length);
    const t = l.length > 1 ? cab[l[0]] : "", dobles = (c) => datos.filter((r) => / /.test(r[c] || "")).length, n = l.length > 3 ? 2 : 1;
    const orden = /^apellido/.test(t) ? 1 : /^nombres? (y )?apellido/.test(t) ? -1 : l.length > 2 ? dobles(l[l.length - 1]) - dobles(l[0]) : 0;
    return (r) => (separados || !une(r, l) ? con(une(r, [...cols.aps, ...cols.ap1, ...cols.ap2]), une(r, cols.nombres))
      : orden > 0 ? con(une(r, l.slice(0, -n)), une(r, l.slice(-n))) : orden < 0 ? con(une(r, l.slice(n)), une(r, l.slice(0, n))) : une(r, l));
  }
  /* El curso que titula una fila («Curso: 7° básico A», «Nómina 7° básico A 2026»): hay listas con un curso debajo del otro en la misma hoja.
     Una nota que lo nombra («pasa al 7° básico A») no es un título; tampoco la fila que trae además el `nombre` de alguien. */
  function tituloCurso(r, nombre) {
    const c = r.map((x) => String(x || "").trim()).filter(Boolean), k = c.findIndex((x) => /^curso\b/i.test(x));
    if (!c.length || c.length > 4 || (k < 0 && nombre && nombre !== c[0])) return "";
    const dice = k < 0 ? "" : c[k].replace(/^curso\s*[:-]?\s*/i, "") || c[k + 1] || "";
    const t = (dice || c[0].replace(/^(n[oó]mina|listado|lista|alumnos|estudiantes)\b(\s+(de|del|los|las|alumnos|estudiantes|curso)\b)*\s*:?\s*/i, "")).split(/\s+[-–—·|]\s+|\s*[(|]|\s+(?=(?:19|20)\d\d\b)|\s+prof/i)[0].trim();
    const hay = D.cursos.find((x) => claveNombre(x.curso) === claveNombre(t));
    return hay ? hay.curso : dice && /^(\d|pre|k[ií]n|nt ?\d|[iv]+\b|primer|segund|tercer|cuart|quint|sext|s[eé]ptim|octav)/i.test(t) ? t : "";
  }
  // ¿Es una fila de títulos? «RUT» en una celda y «Nombre» (o los apellidos) en otra: hay estudiantes que se llaman Rut
  const sonTitulos = (r) => { const c = r.map(titulo).filter(Boolean), es = (...k) => c.some((x) => k.some((y) => REGLAS_EST[y].test(x)));
    return !c.some((x) => /\d{6}/.test(x.replace(/[.\s-]/g, ""))) && es("rut") && es("nombre", "nombres", "aps", "ap1"); };
  const conRut = (r, col) => String(r[col.rut] || "").replace(/\D/g, "").length > 5;
  // Lo que va bajo una lista y no es un estudiante («Total: 32», «Profesora jefe: …», «Firma»)
  const NO_ES_NOMBRE = /\b(total(es)?|profesora?|docente|jefe|jefatura|inspector|inspectora|directora?|firma|fecha|nomina|matricula|hombres|mujeres|observacion(es)?)\b/;
  // El dígito verificador puede venir en su propia columna («RUN» y «Dígito Ver.», como en las listas del Mineduc)
  const rutDe = (r, col) => { const v = r[col.rut] || "", dv = col.dv !== undefined ? r[col.dv] || "" : ""; return dv && /^[\d.\s]+$/.test(v) ? `${v}-${dv}` : v; };
  // Y el curso, en dos: «1° Básico» y la letra «A»
  const cursoDe = (r, col) => { const c = r[col.curso] || "", l = col.letra !== undefined ? r[col.letra] || "" : ""; return c && /^[a-z]$/i.test(l) && !new RegExp(`(^|[^a-z])${l}$`, "i").test(norm(c)) ? `${c} ${l}` : c; };
  const rutBien = (v) => { const t = String(v).toUpperCase().replace(/[^0-9K]/g, ""), c = t.slice(0, -1); let m = 0, k = 2; for (let j = c.length - 1; j >= 0; j--) { m += +c[j] * k; k = k === 7 ? 2 : k + 1; } const d = 11 - (m % 11); return /^\d+$/.test(c) && t.slice(-1) === (d === 11 ? "0" : d === 10 ? "K" : String(d)); };
  function importarEst(f, todas) {
    if (!f) return;
    trabajar(async () => {
      const cursoFijo = $("adEstCurso").value, lugares = [], datos = [];
      const P = await leerPlanilla(f, REGLAS_EST, "rut", "No encontré la columna RUT. Revisa que el archivo tenga una fila de títulos (RUT, Nombre, Curso).", todas);
      let retirados = 0;
      for (const h of P.hojas) {
        const { filas, i } = h, enHoja = todas ? ` en la hoja «${h.hoja}»` : "";
        let col = h.col, nombre = lectorNombre(filas, h), enTitulo = "";
        // Sin la columna: el curso elegido al lado del botón o, si la hoja se llama como un curso del colegio, ese; si no, el que diga el título.
        // Con más de un curso en los títulos, van uno debajo del otro: manda cada título
        const titulos = col.curso === undefined ? filas.map((r) => (conRut(r, h.col) ? "" : tituloCurso(r, nombre(r)))) : [], varios = new Set(titulos.filter(Boolean)).size > 1;
        const deHoja = (!todas && cursoFijo) || (D.cursos.find((x) => claveNombre(x.curso) === claveNombre(h.hoja)) || {}).curso || cursoFijo || titulos.find(Boolean);
        if (col.curso === undefined && !deHoja) throw new Error(`No encontré la columna Curso${enHoja}: elige el curso en «Si el archivo no trae el curso» y vuelve a elegir el archivo.`);
        if (col.nombre === undefined && col.nombres === undefined) throw new Error(`No encontré la columna Nombre (o Nombres y Apellidos)${enHoja}.`);
        for (let k = 0; k < filas.length; k++) {
          const r = filas[k];
          if (varios && titulos[k]) enTitulo = titulos[k];
          if (k <= i || titulos[k]) continue;
          // Los títulos de nuevo: los del curso que sigue (que puede traer otras columnas) o los de otra página
          if (sonTitulos(r)) { const o = columnas(filas, REGLAS_EST, "rut", k, k + 1); col = o.col; nombre = lectorNombre(filas, o); k = o.i; continue; }
          const x = { rut: rutDe(r, col), nombre: nombre(r), curso: (col.curso !== undefined && cursoDe(r, col)) || enTitulo || deHoja, correo: col.correo !== undefined ? r[col.correo] || "" : "",
            ...(col.imagen !== undefined && D.colegio.modulos.noticias ? { imagen: siONo(r[col.imagen]) } : {}) };
          if (!conRut(r, col) && (!/[a-z]{2}/i.test(x.nombre) || NO_ES_NOMBRE.test(norm(x.nombre)))) continue;
          // Con fecha de retiro ya no es del curso (1900 es como algunas listas escriben «sin fecha»)
          if (col.retiro !== undefined && /\d/.test(r[col.retiro] || "") && !/1900/.test(r[col.retiro])) { retirados++; continue; }
          lugares.push(donde(h, k, todas)); datos.push({ fila: lugares.length, ...x });
        }
      }
      // Sin su dígito verificador, el último número pasaría por él: casi todos saldrían malos, y uno de cada once, con el RUT de otra persona
      const pelados = datos.filter((x) => /^[\d.\s]+$/.test(x.rut));
      if (pelados.length > 1 && pelados.filter((x) => !rutBien(x.rut)).length * 2 > pelados.length) throw new Error("Los RUT vienen sin el dígito verificador (lo que va después del guion). Agrégalo en el archivo, junto al RUT o en otra columna con el título «DV», y elígelo de nuevo.");
      const j = await pedir("/colegio/estudiantes/importar", { filas: datos });
      st.impEst = { ...j, datos, lugares, retirados, otras: P.otras, hoja: P.hoja, archivo: f }; pintar();
    });
  }
  async function verCurso() {
    await trabajar(async () => { st.est = await pedir("/colegio/estudiantes", { curso: st.estCurso }); pintar(); });
  }

  /* ---------- Profesores ---------- */
  function pintarProfesores(c) {
    const P = D.profesores, I = st.impProf, E = st.editProf;
    const sinEntrar = P.filter((p) => !p.activo);
    const estado = (p) => p.activo ? '<span class="ad-chip ad-chip--si">Ya entró</span>' : p.invitado ? `<span class="ad-chip">Invitado el ${esc(fecha(p.invitado))}</span>` : '<span class="ad-chip ad-chip--no">Sin entrar</span>';
    const asigTxt = (p) => p.cursos.map((x) => `${x}${(p.asignaturas[x] || []).length ? ": " + p.asignaturas[x].join(", ") : ""}`);
    c.innerHTML = `<h1 class="in-h1">Profesores</h1>
      ${E ? htmlEditProf(E) : ""}
      <section class="tarjeta ad-sec"><div class="in-fila-botones"><button type="button" class="btn" data-a="prof-nuevo">+ Agregar profesor/a</button>
          ${sinEntrar.length && D.correoListo ? `<button type="button" class="btn btn--suave" data-a="prof-invitar-todos">Invitar a los que no han entrado (${sinEntrar.length})</button>` : ""}</div>
        <div class="ad-marco" style="margin-top:1rem"><table class="ad-tabla ad-tabla--cartas"><thead><tr><th>Nombre</th><th>Cursos y asignaturas</th><th>Estado</th><th><span class="in-oculto">Acciones</span></th></tr></thead><tbody>
          ${P.map((p) => `<tr><td data-l="Nombre"><strong>${esc(p.nombre || "(sin nombre)")}</strong><br><span class="ad-bajo">${esc(p.correo)}</span>${p.admin ? '<br><span class="ad-chip ad-chip--admin">Administración</span>' : p.directivo ? '<br><span class="ad-chip ad-chip--admin">Directivo</span>' : ""}</td>
            <td data-l="Cursos y asignaturas">${asigTxt(p).map((t) => `<span class="ad-chip">${esc(t)}</span>`).join("") || '<span class="ad-bajo">Sin cursos</span>'}</td>
            <td data-l="Estado">${estado(p)}</td>
            <td class="ad-acc"><button type="button" class="btn-texto" data-a="prof-editar" data-c="${esc(p.correo)}">Cambiar</button>${!p.activo && D.correoListo ? `<button type="button" class="btn-texto" data-a="prof-invitar" data-c="${esc(p.correo)}">Invitar</button>` : ""}${p.correo !== D.yo ? `<button type="button" class="btn-texto" data-a="prof-sacar" data-c="${esc(p.correo)}">Sacar</button>` : ""}</td></tr>`).join("")}
        </tbody></table></div></section>
      <section class="tarjeta ad-sec"><h2>Cargar desde Excel</h2>
        <p class="in-ayuda">Una fila por profesor y curso, con los títulos <b>Correo</b>, <b>Nombre</b>, <b>Curso</b> y <b>Asignaturas</b> (separadas por coma; vacía = todas las del curso). Opcional: <b>Administración</b> y <b>Directivo</b> (escribe «sí»). Si alguien hace clases en tres cursos, va en tres filas. Lo que traiga el archivo reemplaza los cursos de esos profesores.</p>
        <div class="ad-subir"><label class="btn in-archivo">Elegir archivo<input type="file" id="adProfArchivo" accept=".xlsx,.xls,.ods,.csv,.txt" hidden></label>
          <button type="button" class="btn-texto" data-a="prof-ejemplo">Descargar planilla de ejemplo</button></div>
        ${I ? `<div class="tarjeta ad-sec" style="margin-top:1rem;background:#fbfcfd"><strong>${plural(I.buenas, "profesor listo", "profesores listos")}.</strong>
          ${htmlOtras(I, "prof-hojas")}${htmlIguales(I.iguales)}
          ${I.malas.length ? `<p class="in-ayuda">${plural(I.malas.length, "correo tiene", "correos tienen")} problemas y no se ${I.malas.length === 1 ? "carga" : "cargan"}:</p><ul class="ad-malas">${I.malas.slice(0, 15).map((m) => `<li>${esc(I.lugares[m.fila - 1] || "")}: ${esc(m.motivo)}</li>`).join("")}${I.malas.length > 15 ? `<li>…y ${I.malas.length - 15} más</li>` : ""}</ul>` : ""}
          ${I.cursosNuevos.length ? `<p class="in-ayuda">Ojo: ${esc(I.cursosNuevos.join(", "))} no ${I.cursosNuevos.length === 1 ? "está" : "están"} en la lista de cursos. Si es el mismo curso con otro nombre, corrígelo en el archivo.</p>` : ""}
          <div class="in-fila-botones"><button type="button" class="btn" data-a="prof-guardar-imp"${I.buenas ? "" : " disabled"}>Guardar profesores</button><button type="button" class="btn btn--suave" data-a="prof-cancelar-imp">Cancelar</button></div></div>` : ""}
      </section>
      ${D.correoListo ? "" : '<p class="insp__msg insp__msg--error">El envío de correos no está activo: los profesores no pueden recibir el código para entrar la primera vez.</p>'}`;
    $("adProfArchivo").addEventListener("change", (e) => importarProf(e.target.files && e.target.files[0]));
  }
  function htmlEditProf(E) {
    const cursos = D.cursos.map((x) => x.curso);
    return `<section class="tarjeta ad-sec ad-form" id="adProfForm"><h2>${E.nuevo ? "Agregar profesor/a" : "Cambiar a " + esc(E.nombre || E.correo)}</h2>
      <div class="ad-grid"><label class="campo">Correo<input type="email" id="adProfCorreo" value="${esc(E.correo)}"${E.nuevo ? "" : " readonly"}></label>
        <label class="campo">Nombre<input type="text" id="adProfNombre" value="${esc(E.nombre)}"></label></div>
      <label class="casilla"><input type="checkbox" id="adProfAdmin"${E.admin ? " checked" : ""}${E.correo === D.yo ? " disabled" : ""}><span>Administración: puede entrar aquí y ver las notas de todos los cursos (por ejemplo, Dirección o UTP)</span></label>
      ${D.planApp ? `<label class="casilla"><input type="checkbox" id="adProfDirectivo"${E.directivo || E.admin ? " checked" : ""}${E.admin ? " disabled" : ""}><span>Directivo: en la app ve el resumen de todos los cursos y publica avisos a todo el colegio${E.admin ? " (con Administración ya lo tiene)" : ""}</span></label>` : ""}
      <h3>Cursos y asignaturas</h3><p class="in-ayuda">Marca sus cursos. Si no marcas asignaturas en un curso, puede anotar notas en todas las de ese curso.</p>
      ${cursos.map((cu) => { const on = E.cursos.includes(cu), mias = E.asignaturas[cu] || [];
        return `<div class="ad-curso-prof"><label class="casilla"><input type="checkbox" data-pc="${esc(cu)}"${on ? " checked" : ""}><span>${esc(cu)}</span></label>
          ${on ? `<div class="ad-asigs">${datoCurso(cu).asignaturas.map((a) => `<label class="casilla"><input type="checkbox" data-pa="${esc(cu)}" value="${esc(a)}"${mias.includes(a) ? " checked" : ""}><span>${esc(a)}</span></label>`).join("")}</div>` : ""}</div>`; }).join("") || '<p class="in-ayuda">Primero agrega los cursos en «Cursos».</p>'}
      <div class="in-fila-botones"><button type="button" class="btn" data-a="prof-guardar">Guardar</button><button type="button" class="btn btn--suave" data-a="prof-cerrar">Cancelar</button></div></section>`;
  }
  function leerEditProf() {
    const E = st.editProf;
    if (!E || !$("adProfForm")) return E;
    E.correo = $("adProfCorreo").value.trim(); E.nombre = $("adProfNombre").value.trim(); E.admin = $("adProfAdmin").checked; if ($("adProfDirectivo")) E.directivo = $("adProfDirectivo").checked;
    E.cursos = [...document.querySelectorAll("[data-pc]")].filter((x) => x.checked).map((x) => x.dataset.pc);
    const a = {};
    document.querySelectorAll("[data-pa]").forEach((x) => { if (x.checked) (a[x.dataset.pa] = a[x.dataset.pa] || []).push(x.value); });
    E.asignaturas = a;
    return E;
  }
  const REGLAS_PROF = { correo: /^(correo|email|e-mail|mail|correo electronico|correo institucional)/, nombre: /^(nombre|nombre completo|profesor|profesora|docente)/, curso: /^(curso|cursos)$/, asig: /^(asignaturas?|ramos?|subsectores?)$/, admin: /^(administracion|admin)$/, directivo: /^(directivo|directiva|equipo directivo)$/ };
  function importarProf(f, todas) {
    if (!f) return;
    trabajar(async () => {
      const P = await leerPlanilla(f, REGLAS_PROF, "correo", "No encontré la columna Correo. Revisa la fila de títulos (Correo, Nombre, Curso, Asignaturas).", todas);
      const porCorreo = new Map(), lugares = [], cursosLista = new Set(D.cursos.map((x) => claveNombre(x.curso))), nuevos = new Set();
      for (const h of P.hojas) { const { filas, i, col } = h; filas.slice(i + 1).forEach((r, k) => {
        const correo = String(r[col.correo] || "").trim().toLowerCase();
        if (!correo) return;
        if (!porCorreo.has(correo)) lugares.push(donde(h, i + 1 + k, todas));
        const p = porCorreo.get(correo) || { fila: lugares.length, correo, nombre: "", cursos: [], asignaturas: {} };
        if (col.nombre !== undefined && r[col.nombre]) p.nombre = r[col.nombre];
        if (col.admin !== undefined && r[col.admin]) p.admin = /^(s|si|sí|x|1|true)$/i.test(r[col.admin]);
        if (col.directivo !== undefined && r[col.directivo]) p.directivo = /^(s|si|sí|x|1|true)$/i.test(r[col.directivo]);
        const cu = col.curso !== undefined ? String(r[col.curso] || "").replace(/\s+/g, " ").trim() : "";
        if (cu) {
          if (!p.cursos.includes(cu)) p.cursos.push(cu);
          if (!cursosLista.has(claveNombre(cu))) nuevos.add(cu);
          const as = col.asig !== undefined ? String(r[col.asig] || "").split(/[,;]/).map((x) => x.trim()).filter(Boolean) : [];
          if (as.length) p.asignaturas[cu] = [...new Set([...(p.asignaturas[cu] || []), ...as])];
        }
        porCorreo.set(correo, p);
      }); }
      const lista = [...porCorreo.values()];
      if (!lista.length) throw new Error("El archivo no trae profesores: la columna Correo está vacía.");
      const j = await pedir("/colegio/profesores/importar", { profesores: lista });
      st.impProf = { ...j, lista, lugares, cursosNuevos: [...nuevos], otras: P.otras, hoja: P.hoja, archivo: f }; pintar();
    });
  }

  /* ---------- App para familias ---------- */
  const urlApp = () => new URL("../app/", location.href).href;
  // «Apellido Apellido, Nombres» → «Nombres Apellido Apellido»
  const nombreLeible = (n) => { const c = String(n || "").split(","); return c.length === 2 ? `${c[1].trim()} ${c[0].trim()}` : String(n || ""); };
  async function cargarApp() {
    if (!D || !D.planApp || !D.colegio.modulos.app) return;
    try { st.app = await pedir("/colegio/app"); } catch (e) { if (e && e.salir) { pintarSinSesion(); return; } st.app = { error: (e && e.message) || "No se pudo cargar." }; }
    if (st.tab === "app") pintar();
  }
  // El último problema con las notificaciones, si fue en estos dos días (las que no salen se intentan de nuevo durante una hora)
  const errorEnvio = (x) => (!x || !(x.t > Date.now() - 2 * 864e5) ? "" : `El ${esc(fechaHora(x.t))}, el servicio de notificaciones del celular (Google o Apple) ${x.estado === 429 || x.estado >= 500 ? "no respondió: se intentó de nuevo solo" : `rechazó un envío (error ${esc(x.estado)}): si se repite, avísale a quien instaló la intranet`}.`);
  function pintarApp(c) {
    const A = st.app, mo = D.colegio.modulos;
    if (!D.planApp) {
      c.innerHTML = `<h1 class="in-h1">App para familias</h1><section class="tarjeta ad-sec"><p><strong>Tu plan no incluye la app para familias, estudiantes y directivos.</strong></p>
        <p class="in-ayuda">Con la app, los apoderados ven las notas apenas el profesor las anota, la agenda de pruebas y los avisos del colegio, y les llega una notificación al celular. Los directivos ven un resumen de cada curso. Si la quieren, pídesela a quien les instaló la intranet.</p></section>`;
      return;
    }
    if (!mo.app) {
      c.innerHTML = `<h1 class="in-h1">App para familias</h1><section class="tarjeta ad-sec"><p><strong>La app está apagada.</strong></p>
        <p class="in-ayuda">Al encenderla, las familias pueden entrar con el RUT del estudiante y un código que imprimes aquí. Ven las notas, la agenda del curso y los avisos. Los profesores no tienen que hacer nada distinto: lo que anotan en la intranet aparece en la app.</p>
        <button type="button" class="btn" data-a="app-encender">Encender la app</button></section>`;
      return;
    }
    if (!A) { c.innerHTML = '<h1 class="in-h1">App para familias</h1><p class="vacio">Cargando…</p>'; return; }
    if (A.error) { c.innerHTML = `<h1 class="in-h1">App para familias</h1><section class="tarjeta ad-sec"><p>${esc(A.error)}</p><button type="button" class="btn btn--suave" data-a="app-recargar">Intentar de nuevo</button></section>`; return; }
    const conEst = A.modulos.appEstudiantes, suma = (k) => A.cursos.reduce((n, x) => n + (x[k] || 0), 0);
    const C = st.appCod && st.appCod.curso === st.appCurso ? st.appCod : null, E = A.envio;
    c.innerHTML = `<h1 class="in-h1">App para familias</h1>
      <section class="tarjeta ad-sec"><div class="ad-estado">
          <div><strong>${suma("apoderados")}</strong>apoderados entraron</div>
          ${conEst ? `<div><strong>${suma("estudiantesApp")}</strong>estudiantes entraron</div>` : ""}
          <div><strong>${A.celulares}</strong>celulares con avisos</div>
          <div><strong>${A.avisos}</strong>avisos publicados este año</div></div>
        <p class="in-ayuda" style="margin-top:.8rem">Dirección de la app: <a href="../app/" target="_blank" rel="noopener"><strong>${esc(urlApp())}</strong></a> <button type="button" class="btn-texto" data-a="app-copiar">Copiar</button></p>
        ${E && E.ultimo ? `<p class="ad-bajo">Último envío de notificaciones: ${esc(fechaHora(E.ultimo))}${E.ok ? ` (${plural(E.ok, "enviada", "enviadas")} en total)` : ""}. ${errorEnvio(E.error)}</p>` : ""}
        ${mo.notas && !mo.appNotas ? '<p class="ad-bajo">Las notas no se ven en la app (lo cambias en «Colegio»).</p>' : ""}</section>
      ${C ? htmlCodigos(C) : ""}
      <section class="tarjeta ad-sec"><h2>Códigos por curso</h2>
        <p class="in-ayuda">Abre un curso para ver sus códigos e imprimir las hojas: los códigos que faltan se crean solos. Entrégalas en la reunión de apoderados; cada familia recibe la suya. Si alguien pierde su hoja, toca «Cambiar» junto a su código: el anterior deja de servir.</p>
        <div class="ad-marco"><table class="ad-tabla ad-tabla--cartas ad-tabla--app"><thead><tr><th>Curso</th><th class="ad-num">Estudiantes</th><th class="ad-num">Apoderados<br>que entraron</th>${conEst ? '<th class="ad-num">Estudiantes<br>que entraron</th>' : ""}<th class="ad-num">Celulares<br>con avisos</th><th><span class="in-oculto">Acciones</span></th></tr></thead><tbody>
          ${A.cursos.map((x) => `<tr><td data-l="Curso"><strong>${esc(x.curso)}</strong></td><td data-l="Estudiantes" class="ad-num">${x.estudiantes}</td>
            <td data-l="Apoderados que entraron" class="ad-num">${x.apoderados}${x.estudiantes ? ` <span class="ad-bajo">(${Math.round((100 * x.apoderados) / x.estudiantes)} %)</span>` : ""}</td>
            ${conEst ? `<td data-l="Estudiantes que entraron" class="ad-num">${x.estudiantesApp}</td>` : ""}<td data-l="Celulares con avisos" class="ad-num">${x.avisos}</td>
            <td class="ad-acc">${x.estudiantes ? `<button type="button" class="btn btn--suave btn--chico" data-a="app-curso" data-c="${esc(x.curso)}">${x.codigos ? "Códigos y hojas" : "Crear códigos"}</button>` : '<span class="ad-bajo">Sin estudiantes</span>'}</td></tr>`).join("") || `<tr><td colspan="${conEst ? 6 : 5}" class="vacio">Aún no hay estudiantes. Súbelos en «Estudiantes».</td></tr>`}
        </tbody></table></div></section>`;
  }
  function htmlCodigos(C) {
    const celda = (e, rol) => { const x = e[rol]; if (!x) return '<span class="ad-bajo">—</span>';
      return `<code class="ad-codigo">${esc(x.codigo)}</code><br>${x.entro ? `<span class="ad-chip ad-chip--si">Entró el ${esc(fecha(x.entro))}</span>` : '<span class="ad-bajo">Aún no entra</span>'}
        <button type="button" class="btn-texto" data-a="app-cambiar" data-r="${esc(e.rut)}" data-rol="${rol}">Cambiar</button>`; };
    const conEst = C.roles.includes("est");
    return `<section class="tarjeta ad-sec" id="adAppCodigos"><h2>${esc(C.curso)}: códigos de acceso</h2>
      ${C.nuevos ? `<p class="insp__msg insp__msg--ok">Se ${C.nuevos === 1 ? "creó 1 código nuevo" : `crearon ${C.nuevos} códigos nuevos`}.</p>` : ""}
      <p class="in-ayuda">Cada código es personal: con el RUT del estudiante deja ver sus notas. No los publiques ni los envíes a un grupo.</p>
      <div class="in-fila-botones"><button type="button" class="btn" data-a="app-imprimir">Imprimir las hojas del curso</button><button type="button" class="btn btn--suave" data-a="app-csv">Descargar la lista</button><button type="button" class="btn-texto" data-a="app-cerrar">Cerrar</button></div>
      <div class="ad-marco" style="margin-top:1rem"><table class="ad-tabla ad-tabla--cartas"><thead><tr><th class="ad-num">N°</th><th>Estudiante</th><th>Apoderado/a</th>${conEst ? "<th>Estudiante</th>" : ""}<th><span class="in-oculto">Acciones</span></th></tr></thead><tbody>
        ${C.estudiantes.map((e, i) => `<tr><td data-l="N°" class="ad-num">${i + 1}</td><td data-l="Estudiante">${esc(e.nombre)}</td><td data-l="Código del apoderado/a">${celda(e, "apo")}</td>${conEst ? `<td data-l="Código del estudiante">${celda(e, "est")}</td>` : ""}
          <td class="ad-acc"><button type="button" class="btn-texto" data-a="app-imprimir-uno" data-r="${esc(e.rut)}">Imprimir su hoja</button></td></tr>`).join("")}
      </tbody></table></div></section>`;
  }
  // Hojas para entregar a las familias: se imprimen en A4, dos por fila, con línea para recortar
  function imprimirHojas(lista) {
    const C = st.appCod, url = urlApp(), logo = D.colegio.logo, nombre = D.colegio.nombre || "";
    const hoja = (e, rol) => `<div class="ad-hoja">
        <div class="ad-hoja__cab">${logo ? `<img src="${esc(logo)}" alt="">` : ""}<div><strong>${esc(nombre)}</strong><span>App del colegio</span></div></div>
        <p class="ad-hoja__para">${rol === "apo" ? "Para el apoderado/a de" : "Para"} <strong>${esc(nombreLeible(e.nombre))}</strong>${rol === "est" ? " (estudiante)" : ""} · ${esc(C.curso)}</p>
        <div class="ad-hoja__codigo"><span>Tu código</span><strong>${esc(e[rol].codigo)}</strong></div>
        <ol><li>En el celular, abre <strong>${esc(url)}</strong></li><li>Escribe el RUT del estudiante y este código.</li>
          <li>Toca «Activar avisos» para que te lleguen las notas nuevas, las pruebas y los avisos. En iPhone, primero toca Compartir › «Agregar a inicio» y abre la app desde ese ícono.</li></ol>
        <p class="ad-hoja__pie">El código es personal: no lo compartas. Si lo pierdes, pide uno nuevo en el colegio.</p></div>`;
    let caja = $("adImprimir");
    if (!caja) { caja = document.createElement("div"); caja.id = "adImprimir"; document.body.append(caja); }
    caja.innerHTML = lista.map((e) => C.roles.filter((r) => e[r]).map((r) => hoja(e, r)).join("")).join("");
    window.print();
  }
  window.addEventListener("afterprint", () => { const caja = $("adImprimir"); if (caja) caja.innerHTML = ""; });

  // Un interruptor de una función, con lo que hace (en «Materiales» y «Noticias»). fuera: no se puede encender por ahora
  const interruptor = (a) => (k, t, d, fuera) => `<label class="casilla ad-inter"><input type="checkbox" data-a="${a}" value="${k}"${D.colegio.modulos[k] && !fuera ? " checked" : ""}${fuera ? " disabled" : ""}><span><strong>${t}</strong><br><span class="ad-bajo">${d}</span></span></label>`;

  /* ---------- Banco de materiales ---------- */
  function pintarMateriales(c) {
    const mo = D.colegio.modulos, inter = interruptor("mat-modulo");
    c.innerHTML = `<h1 class="in-h1">Banco de materiales</h1>
      <section class="tarjeta ad-sec"><h2>Encender</h2>
        <p class="in-ayuda">Los profesores suben las guías, lecturas y presentaciones que hacen, y todos pueden usarlas. Si quieres, los estudiantes también las encuentran en la app. Son dos interruptores: puedes partir por la intranet y abrirlo a las familias después.</p>
        ${inter("materiales", "En la intranet, para los profesores", "Aparece «Banco de materiales» en el menú, dentro de «Clases y planificación».")}
        ${inter("appMateriales", "En la app, para estudiantes y apoderados", !D.planApp ? "Tu plan no incluye la app para familias." : `Ven «Materiales de estudio» con lo de su curso, menos lo que es solo para profesores.${mo.app ? "" : " Ahora la app está apagada: enciéndela en «App»."}`, !D.planApp)}</section>
      <section class="tarjeta ad-sec ad-form" id="adMatDrive"></section>
      <section class="ad-sec"><h2>Todo lo que se ha subido</h2><div id="adMatPanel"></div></section>`;
    pintarDrive();
    st.matPanel = st.matPanel || window.MATERIALES.panel({ pedir, cursos: () => D.cursos.map((x) => x.curso), fallo: (e) => { if (!e || !e.salir) return false; pintarSinSesion(); return true; } });
    st.matPanel.montar($("adMatPanel"));
  }
  // Primero lo que se sabe y después se revisa con Google: así se ve de inmediato si dejó de funcionar (alguien quitó el
  // permiso, el Drive se llenó…)
  async function cargarDrive(revisar) {
    const M = st.mat;
    M.revisando = !!revisar; if (revisar) pintarDrive();
    try { M.drive = await pedir("/colegio/materiales/drive", { probar: !!revisar }); M.error = ""; D.driveListo = M.drive.conectado; D.driveError = !!M.drive.error; }
    catch (e) { if (e && e.salir) { pintarSinSesion(); return; } M.error = e && e.message !== "Failed to fetch" ? e.message : "Sin conexión. Inténtalo cuando tengas internet."; }
    M.revisando = false;
    if (st.tab !== "materiales") return;
    pintarDrive();
    if (!revisar && !M.error && M.drive.conectado) cargarDrive(true);
  }
  // El código del script con la clave de este colegio ya puesta, y su manifiesto
  async function prepararScript(nueva) {
    const M = st.mat, texto = async (u) => { const r = await fetch(u, { cache: "no-cache" }); if (!r.ok) throw new Error("No se pudo cargar el código del script."); return r.text(); };
    const [gs, man, j] = await Promise.all([texto("drive.gs"), texto("drive-manifiesto.json"), pedir("/colegio/materiales/drive/clave", nueva ? { nueva: true } : {})]);
    const linea = /^const CLAVE = ".*";$/m;
    if (!linea.test(gs)) throw new Error("El código del script no es el que corresponde. Avísale a quien instaló la intranet.");
    M.codigo = gs.replace(linea, () => `const CLAVE = ${JSON.stringify(j.clave)};`); M.manifiesto = man;
  }
  function pintarDrive() {
    const el = $("adMatDrive"), M = st.mat, d = M.drive;
    if (!el) return;
    if ($("adMatUrl")) M.url = $("adMatUrl").value;
    const abiertos = [...el.querySelectorAll("details[open]")].map((x) => x.id), peso = window.MATERIALES.peso;
    const chip = !d ? "" : !d.conectado ? '<span class="ad-chip ad-chip--no">Falta conectarlo</span>' : d.error ? '<span class="ad-chip ad-chip--no">No responde</span>' : '<span class="ad-chip ad-chip--si">Conectado</span>';
    const cab = `<h2>Google Drive del colegio ${chip}</h2>`;
    if (!d) { el.innerHTML = cab + (M.error ? `<p>${esc(M.error)}</p><button type="button" class="btn btn--suave" data-a="mat-revisar">Intentar de nuevo</button>` : '<p class="vacio">Cargando…</p>'); return; }
    const gb = (b) => (b < 107374183 ? peso(b) : (b / 1073741824).toFixed(1).replace(".", ",").replace(",0", "") + " GB"), E = d.espacio;
    const estado = d.conectado ? `
        ${d.error ? `<p class="insp__msg insp__msg--error">${esc(d.error.causa)}<br><span class="ad-bajo">Mientras tanto no se pueden subir ni descargar archivos (los enlaces sí funcionan). Los archivos siguen en el Drive.</span></p>` : ""}
        <p>${d.cuenta ? `Los archivos se guardan en el Drive de <strong>${esc(d.cuenta)}</strong>` : "Los archivos se guardan en el Drive del colegio"}, en la carpeta «Banco de materiales», con una subcarpeta por asignatura.${d.carpeta ? ` <a href="${esc(d.carpeta)}" target="_blank" rel="noopener noreferrer">Abrir la carpeta</a>` : ""}</p>
        <p class="ad-bajo">${d.archivos ? `${plural(d.archivos, "archivo", "archivos")} (${esc(peso(d.bytes))}).` : "Todavía no hay archivos."}${E && E.total ? ` La cuenta usa ${gb(E.usado)} de ${gb(E.total)}.` : ""}${d.instalador ? " La conexión la dejó quien instaló la intranet." : ""}</p>
        ${E && E.total && E.usado / E.total > 0.9 ? '<p class="insp__msg insp__msg--error">Queda poco espacio en ese Drive. Borra lo que no usen, vacía la papelera o amplía el espacio de la cuenta.</p>' : ""}
        ${d.pendientes ? `<p class="ad-bajo">${plural(d.pendientes, "archivo borrado espera", "archivos borrados esperan")} para irse a la papelera del Drive: se reintenta solo.</p>` : ""}
        <div class="in-fila-botones"><button type="button" class="btn btn--suave" data-a="mat-revisar"${M.revisando ? " disabled" : ""}>${M.revisando ? "Revisando…" : "Probar la conexión"}</button>
          ${M.pasos ? "" : '<button type="button" class="btn-texto" data-a="mat-pasos">Conectar otra cuenta o arreglar la conexión</button>'}${d.instalador ? "" : '<button type="button" class="btn-texto" data-a="mat-desconectar">Desconectar</button>'}</div>`
      : `<p>Los archivos no se guardan en la intranet: van al Google Drive del colegio, en una carpeta «Banco de materiales» con una subcarpeta por asignatura. Se conecta una sola vez y toma unos 5 minutos. Mientras tanto, los profesores solo pueden compartir enlaces.</p>`;
    const F = M.confirmar;
    const pasos = !d.conectado || M.pasos ? `
        ${d.conectado ? '<h3>Conectar de nuevo</h3><p class="in-ayuda">Si vas a usar la misma cuenta, abre el mismo proyecto de Apps Script de la primera vez: Google solo deja ver los archivos al proyecto que los subió.</p>' : ""}
        <ol class="ad-guia">
          <li><strong>Abre Apps Script con la cuenta de Google del colegio.</strong> Entra a <a href="https://script.google.com/home" target="_blank" rel="noopener noreferrer">script.google.com</a>, toca «Nuevo proyecto» y ponle de nombre «Banco de materiales». Usa una cuenta del colegio (no la personal de alguien): ahí quedarán los archivos.</li>
          <li><strong>Pega el código.</strong> Borra lo que trae «Código.gs» y pega este. Ya lleva la clave de tu colegio: no lo compartas.
            <div class="in-fila-botones"><button type="button" class="btn btn--suave btn--chico" data-a="mat-copiar" data-v="codigo"${M.codigo ? "" : " disabled"}>Copiar el código</button></div></li>
          <li><strong>Pega el manifiesto.</strong> En «Configuración del proyecto» (el engranaje de la izquierda) marca «Mostrar el archivo de manifiesto appsscript.json en el editor». Vuelve al editor, abre «appsscript.json», borra todo y pega este.
            <div class="in-fila-botones"><button type="button" class="btn btn--suave btn--chico" data-a="mat-copiar" data-v="manifiesto"${M.manifiesto ? "" : " disabled"}>Copiar el manifiesto</button></div></li>
          <li><strong>Da el permiso.</strong> Guarda los dos archivos, abre «Código.gs», elige la función «probar» y toca «Ejecutar». Google pide autorizar con la cuenta del colegio. Si dice que no verificó la app, toca «Configuración avanzada» y luego «Ir a Banco de materiales»: es tu propio script y solo puede tocar los archivos que él mismo sube. Abajo debe decir «Todo bien».</li>
          <li><strong>Publícalo.</strong> «Implementar» → «Nueva implementación» → tipo «Aplicación web». Ejecutar como: «Yo». Quién tiene acceso: «Cualquier usuario» (sin la clave no entrega nada). Toca «Implementar» y copia la dirección que termina en <code>/exec</code>.</li>
          <li><strong>Pega la dirección aquí.</strong>
            <form id="adMatForm" class="ad-conectar" novalidate><label class="campo"><span class="in-oculto">Dirección del script</span><input type="url" id="adMatUrl" value="${esc(M.url)}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" spellcheck="false"></label>
              <button type="submit" class="btn">Conectar</button>${d.conectado ? '<button type="button" class="btn-texto" data-a="mat-pasos-no">Cancelar</button>' : ""}</form>${M.aviso ? `<p class="insp__msg insp__msg--error" role="alert">${esc(M.aviso)}</p>` : ""}</li>
        </ol>
        ${F ? `<div class="insp__msg insp__msg--error" role="alert">Ese script no puede ver ${F.archivos === 1 ? "el archivo que ya está" : `los ${F.archivos} archivos que ya están`} en el banco${F.cuenta ? ` (es de la cuenta ${esc(F.cuenta)})` : ""}. Si lo conectas, esos materiales no se podrán descargar desde la intranet, aunque sus archivos siguen en el Drive anterior. Para no perderlos, conecta el mismo proyecto de la primera vez.
          <div class="in-fila-botones"><button type="button" class="btn btn--suave btn--chico" data-a="mat-conectar-no">No conectar</button><button type="button" class="btn btn--peligro btn--chico" data-a="mat-conectar-si">Conectar igual</button></div></div>` : ""}
        <details class="ad-ver" id="adMatVer"><summary>Ver el código y el manifiesto</summary>
          <label class="campo">Código.gs<textarea readonly rows="8" id="adMat_codigo" spellcheck="false">${esc(M.codigo)}</textarea></label>
          <label class="campo">appsscript.json<textarea readonly rows="8" id="adMat_manifiesto" spellcheck="false">${esc(M.manifiesto)}</textarea></label>
          <p class="ad-bajo">Si alguien más vio la clave, <button type="button" class="btn-texto" data-a="mat-clave">crea una nueva</button> y vuelve a pegar el código.</p></details>` : "";
    el.innerHTML = cab + (M.error ? `<p class="insp__msg insp__msg--error">${esc(M.error)}</p>` : "") + estado + pasos;
    abiertos.forEach((id) => { const x = $(id); if (x) x.open = true; });
    if (pasos && !M.codigo && !M.preparando) { M.preparando = true; prepararScript().then(() => pintarDrive(), (e) => { if (e && e.salir) pintarSinSesion(); else msg((e && e.message) || "No se pudo cargar el código del script."); }).finally(() => { M.preparando = false; }); }
  }
  function conectarDrive(confirmar) {
    const M = st.mat;
    if ($("adMatUrl")) M.url = $("adMatUrl").value.trim();
    M.confirmar = null; M.aviso = M.url ? "" : "Pega la dirección del script (la que termina en /exec).";
    if (M.aviso) { pintarDrive(); return; }
    msg("");
    trabajar(async () => {
      let j;
      // El error se muestra junto a la dirección, que es donde se está trabajando
      try { j = await pedir("/colegio/materiales/drive/conectar", { url: M.url, confirmar: !!confirmar }); }
      catch (e) { if (e && e.salir) throw e; M.aviso = e && e.message !== "Failed to fetch" ? e.message : "Sin conexión. Inténtalo cuando tengas internet."; pintarDrive(); return; }
      if (j.confirmar) { M.confirmar = j; pintarDrive(); return; }
      Object.assign(M, { drive: j, pasos: false, url: "", error: "" }); D.driveListo = true; D.driveError = !!j.error;
      const u = $("adMatUrl"); if (u) u.value = "";
      pintarDrive(); msg(`Listo: el Drive quedó conectado${j.cuenta ? ` (${j.cuenta})` : ""}. Los profesores ya pueden subir archivos.`, "ok");
    });
  }

  /* ---------- Reglamento ---------- */
  /* ---------- Noticias ---------- */
  const urlNoticias = () => location.origin + "/noticias/";
  const seRetiraron = (l) => (!l || !l.length ? "" : ` ${l.length === 1 ? `Se retiró la noticia ${`«${l[0]}»`}` : `Se retiraron ${l.length} noticias (${listaY(l.map((x) => `«${x}»`))})`}: alguien que aparece en la foto ya no tiene autorización.`);
  function pintarNoticias(c) {
    const mo = D.colegio.modulos, inter = interruptor("not-modulo"), n = mo.noticias && st.img.D && st.img.D.noticias;
    c.innerHTML = `<h1 class="in-h1">Noticias</h1>
      <section class="tarjeta ad-sec"><h2>Encender</h2>
        <p class="in-ayuda">Los profesores escriben lo que pasa en sus cursos, eligen uno de diez diseños y lo envían. Publican las cuentas marcadas como «Directivo» o «Administración» en «Profesores».</p>
        ${inter("noticias", "En la intranet, para escribirlas", "Aparece «Noticias» en el menú. Con solo esto ya se pueden descargar las imágenes para Instagram, el mural o un correo.")}
        ${inter("appNoticias", "En la app, para estudiantes y apoderados", !D.planApp ? "Tu plan no incluye la app para familias." : !mo.noticias ? "Enciende primero la de la intranet." : `Ven las de todo el colegio y las de su curso. Al publicar se puede enviar una notificación al celular.${mo.app ? "" : " Ahora la app está apagada: enciéndela en «App»."}`, !D.planApp || !mo.noticias)}
        ${inter("webNoticias", "En una página pública", !mo.noticias ? "Enciende primero la de la intranet." : `La puede ver cualquier persona, sin entrar a nada: <a href="../noticias/" target="_blank" rel="noopener">${esc(urlNoticias().replace(/^https?:\/\//, ""))}</a>. En cada noticia se elige si sale ahí.`, !mo.noticias)}
        ${n ? `<p class="ad-bajo ad-inter">${plural(n.publicadas, "publicada", "publicadas")} · ${n.revisar} por revisar. <a href="../intranet/#v=noticias">Abrir las noticias en la intranet</a></p>` : ""}</section>
      ${mo.noticias ? `<section class="tarjeta ad-sec"><h2>Fotos ${D.driveListo && !D.driveError ? '<span class="ad-chip ad-chip--si">Google Drive conectado</span>' : `<span class="ad-chip ad-chip--no">${D.driveListo ? "El Google Drive no responde" : "Falta conectar el Google Drive"}</span>`}</h2>
        <p class="in-ayuda">Las fotos quedan en el Google Drive del colegio, en la carpeta «Noticias». Es la misma conexión del banco de materiales.${D.driveListo && !D.driveError ? "" : " Mientras tanto se pueden publicar los diseños sin foto."}</p>
        ${D.driveListo && !D.driveError ? "" : `<a class="btn btn--suave" style="margin-top:.9rem" href="#materiales">${D.driveListo ? "Revisar la conexión" : "Conectar el Google Drive"}</a>`}</section>
      <section class="tarjeta ad-sec" id="adImagen"></section>` : ""}`;
    pintarImagen();
  }
  async function cargarImagen(curso) {
    const I = st.img;
    if (!D.colegio.modulos.noticias) return;
    try { I.D = await pedir("/colegio/imagen", { curso: curso === undefined ? I.curso : curso }); I.error = ""; I.curso = I.D.curso || ""; }
    catch (e) { if (e && e.salir) { pintarSinSesion(); return; } I.error = e && e.message !== "Failed to fetch" ? e.message : "Sin conexión. Inténtalo cuando tengas internet."; }
    if (st.tab === "noticias") pintar();
  }
  // Quiénes tienen autorización de imagen: primero los cursos y, al abrir uno, su lista
  function pintarImagen() {
    const el = $("adImagen"), I = st.img, d = I.D;
    if (!el) return;
    if (!d) { el.innerHTML = `<h2>Autorización de imagen</h2>${I.error ? `<p>${esc(I.error)}</p><button type="button" class="btn btn--suave" data-a="img-recargar">Intentar de nuevo</button>` : '<p class="vacio">Cargando…</p>'}`; return; }
    if (I.curso && d.estudiantes) {
      const vale = (e) => (e.rut in I.cambios ? I.cambios[e.rut] : e.si), faltan = d.estudiantes.filter((e) => vale(e) == null).length;
      const tres = (e, i) => `<span class="ad-tres" role="radiogroup" aria-label="Autorización de imagen de ${esc(nombreLeible(e.nombre))}">${[["si", "Sí", true], ["no", "No", false], ["", "Sin registro", null]].map(([v, t, x]) => `<label data-v="${v}"><input type="radio" name="img-${i}" value="${v}" data-a="img-marca" data-r="${esc(e.rut)}"${vale(e) === x ? " checked" : ""}><span>${t}</span></label>`).join("")}</span>`;
      el.innerHTML = `<h2>${esc(I.curso)}: autorización de imagen</h2>
        <p class="in-ayuda">Marca «Sí» si su apoderado o apoderada firmó que autoriza publicar fotos donde aparece. Si alguien deja de autorizar, las noticias publicadas con su foto se retiran solas.</p>
        <div class="in-fila-botones" style="align-items:center;margin-top:.9rem">${faltan ? `<button type="button" class="btn btn--suave btn--chico" data-a="img-todos">Marcar «Sí» a quienes no tienen registro (${faltan})</button>` : ""}<button type="button" class="btn-texto" data-a="img-volver">Volver a los cursos</button></div>
        <div class="ad-marco" style="margin-top:1rem"><table class="ad-tabla ad-tabla--cartas ad-tabla--imagen"><thead><tr><th class="ad-num">N°</th><th>Estudiante</th><th>¿Autoriza?</th></tr></thead><tbody>
          ${d.estudiantes.map((e, i) => `<tr><td data-l="N°" class="ad-num">${i + 1}</td><td data-l="Estudiante">${esc(e.nombre)}</td><td>${tres(e, i)}</td></tr>`).join("")}</tbody></table></div>
        <div class="in-fila-botones" style="margin-top:1rem"><button type="button" class="btn" id="adImgGuardar" data-a="img-guardar"></button></div>`;
      contarImagen(); return;
    }
    el.innerHTML = `<h2>Autorización de imagen</h2>
      <p class="in-ayuda">Una foto donde aparece un estudiante solo se puede publicar si aquí dice que su apoderado o apoderada lo autorizó. Anota lo que firmaron, por ejemplo en la matrícula. También puedes subirlo en «Estudiantes», con una columna «Autoriza imagen» que diga sí o no.</p>
      <div class="ad-marco"><table class="ad-tabla ad-tabla--cartas ad-tabla--app"><thead><tr><th>Curso</th><th class="ad-num">Autorizan</th><th class="ad-num">No autorizan</th><th class="ad-num">Sin registro</th><th><span class="in-oculto">Acciones</span></th></tr></thead><tbody>
        ${d.cursos.map((x) => `<tr><td data-l="Curso"><strong>${esc(x.curso)}</strong></td><td data-l="Autorizan" class="ad-num">${x.si}</td><td data-l="No autorizan" class="ad-num">${x.no}</td><td data-l="Sin registro" class="ad-num">${x.n - x.si - x.no}</td><td class="ad-acc"><button type="button" class="btn btn--suave btn--chico" data-a="img-curso" data-c="${esc(x.curso)}">Anotar<span class="in-oculto"> las de ${esc(x.curso)}</span></button></td></tr>`).join("") || '<tr><td colspan="5" class="vacio">Aún no hay estudiantes. Súbelos en «Estudiantes».</td></tr>'}</tbody></table></div>`;
  }
  function contarImagen() { const b = $("adImgGuardar"), n = Object.keys(st.img.cambios).length; if (b) { b.textContent = n ? `Guardar ${plural(n, "cambio", "cambios")}` : "Guardar"; b.disabled = !n; } }
  function marcarImagen(rut, si) { const I = st.img, e = I.D.estudiantes.find((x) => x.rut === rut); if (!e) return; if (e.si === si) delete I.cambios[rut]; else I.cambios[rut] = si; }

  function pintarReglamento(c) {
    const fila = (f, i) => `<tr><td data-l="Código"><input type="text" class="ad-falta-c" data-f="c" data-i="${i}" value="${esc(f.c)}" maxlength="10" aria-label="Código"></td>
      <td data-l="Gravedad"><select class="ad-falta-g" data-f="g" data-i="${i}" aria-label="Gravedad">${Object.entries(G).map(([k, n]) => `<option value="${k}"${f.g === k ? " selected" : ""}>${n}</option>`).join("")}</select></td>
      <td data-l="Nombre corto (botón)"><input type="text" data-f="corto" data-i="${i}" value="${esc(f.corto)}" maxlength="70" aria-label="Nombre corto"></td>
      <td data-l="Texto del reglamento"><textarea data-f="texto" data-i="${i}" rows="2" maxlength="600" aria-label="Texto del reglamento">${esc(f.texto)}</textarea></td>
      <td class="ad-acc"><button type="button" class="btn-texto" data-a="falta-quitar" data-i="${i}">Quitar</button></td></tr>`;
    c.innerHTML = `<h1 class="in-h1">Reglamento: faltas para las anotaciones</h1>
      ${D.faltasPropias ? "" : '<p class="insp__msg insp__msg--error">Estas faltas son solo un ejemplo. Reemplázalas por las de tu reglamento de convivencia antes de activar las anotaciones.</p>'}
      <p class="in-ayuda">Cada falta es un botón en «Anotaciones». El nombre corto es lo que dice el botón; el texto es el del reglamento (sale al confirmar y en el correo). Las graves y gravísimas se avisan por correo a ${esc(D.colegio.encargado)} (se cambia en «Colegio»).</p>
      <section class="tarjeta ad-sec ad-form"><div class="ad-marco"><table class="ad-tabla ad-tabla--cartas"><thead><tr><th>Código</th><th>Gravedad</th><th>Nombre corto (botón)</th><th>Texto del reglamento</th><th><span class="in-oculto">Acciones</span></th></tr></thead>
        <tbody>${st.faltas.map(fila).join("")}</tbody></table></div>
        <div class="in-fila-botones" style="margin-top:1rem"><button type="button" class="btn btn--suave" data-a="falta-agregar">+ Agregar una falta</button><button type="button" class="btn" data-a="falta-guardar">Guardar el reglamento</button></div></section>
      <section class="tarjeta ad-sec ad-form"><h2>Pegar desde Excel</h2><p class="in-ayuda">Copia desde Excel cuatro columnas: código, gravedad (leve, grave o gravísima), nombre corto y texto. Reemplaza la lista de arriba (después toca «Guardar el reglamento»).</p>
        <textarea id="adFaltasPegar" rows="5" aria-label="Las cuatro columnas copiadas de Excel" placeholder="L1&#9;leve&#9;Atraso a la sala&#9;Llegar tarde a la sala sin justificación."></textarea>
        <div class="in-fila-botones"><button type="button" class="btn btn--suave" data-a="falta-pegar">Usar lo pegado</button>${D.faltasPropias ? '<button type="button" class="btn-texto" data-a="falta-ejemplo">Volver a las faltas de ejemplo</button>' : ""}</div></section>`;
  }
  function leerFaltas() {
    document.querySelectorAll("[data-f]").forEach((el) => { const f = st.faltas[+el.dataset.i]; if (f) f[el.dataset.f] = el.value; });
  }

  /* ---------- Respaldo ---------- */
  // La copia de cada noche: cuál fue la última completa y si algo anda mal
  const LISTAS = { colegio: "la configuración", estudiantes: "los estudiantes", profesores: "los profesores", jefaturas: "las jefaturas", apoyos: "los apoyos", salas: "el orden de las salas", orden_lista: "el orden de las listas", evaluaciones: "las notas", anotaciones: "las anotaciones", entrevistas: "las entrevistas",
    fechas_curso: "la agenda", avisos: "los avisos", autorizacion_imagen: "las autorizaciones de imagen", materiales: "la lista de materiales", noticias: "las noticias", noticias_fotos: "la lista de fotos de las noticias" };
  function copias() {
    const R = D.respaldo;
    if (!R || !R.dia) return { texto: "La primera se hace esta noche.", mal: "" };
    const fallas = R.listo ? R.fallas || [] : [], dias = R.ultima ? Math.round((Date.parse(hoyIso()) - Date.parse(R.ultima)) / 864e5) : 0;
    const mal = fallas.length ? `La última copia automática no pudo guardar ${listaY(fallas.map((k) => LISTAS[k] || k))}.` : dias > 2 ? `Hace ${dias} días que no se completa la copia automática.` : "";
    return { texto: (R.ultima ? `La última copia completa es del ${fechaIso(R.ultima)}.` : "Todavía no hay una copia completa.") + (R.listo ? "" : " La de hoy está en curso."), mal: mal && `${mal} Descarga una copia y avísale a quien instaló la intranet.` };
  }
  // La copia que se descarga termina en "completo":true: si se corta en el camino, no se entrega a medias
  async function bajarCopia() {
    const t = await pedir("/colegio/respaldo", {}, true);
    if (!/"completo":true\}\s*$/.test(t.slice(-60))) throw new Error("La copia llegó cortada y no sirve: no se descargó. Inténtalo de nuevo y, si se repite, avísale a quien instaló la intranet.");
    descargar(`respaldo-intranet-${hoyIso()}.json`, t, "application/json");
  }
  function pintarRespaldo(c) {
    const K = copias(), reg = st.registro;
    c.innerHTML = `<h1 class="in-h1">Respaldo y registro</h1>
      <section class="tarjeta ad-sec"><h2>Copia de todo</h2>
        <p class="in-ayuda">Descarga un archivo con todos los datos del colegio (listas, notas, apoyos, anotaciones, entrevistas, agenda, noticias y la lista del banco de materiales). Incluye datos personales: guárdalo en un lugar seguro.${D.driveListo ? " Los archivos de los materiales y las fotos de las noticias no van en esta copia: están en el Google Drive del colegio." : ""}</p>
        <button type="button" class="btn" data-a="respaldo">Descargar copia</button>
        <p class="in-ayuda">Además, el servidor hace una copia automática cada noche (se guardan 30 días) y guarda la versión anterior de cada evaluación, apoyo y entrevista antes de cambiarla (4 meses). ${esc(K.texto)}</p>${K.mal ? `<p class="insp__msg insp__msg--error" style="margin:.8rem 0 0">${esc(K.mal)}</p>` : ""}</section>
      <section class="tarjeta ad-sec"><h2>Registro de cambios de la administración</h2>
        ${!reg ? '<p class="vacio">Cargando…</p>' : reg.length ? `<div class="ad-marco"><table class="ad-tabla"><thead><tr><th>Cuándo</th><th>Quién</th><th>Qué</th></tr></thead><tbody>${reg.map((x) => `<tr><td>${esc(fechaHora(x.t))}</td><td>${esc(x.correo)}</td><td>${esc(x.accion)}${x.detalle ? `<br><span class="ad-bajo">${esc(x.detalle)}</span>` : ""}</td></tr>`).join("")}</tbody></table></div>` : '<p class="in-ayuda">Aún no hay cambios.</p>'}</section>
      <p class="ad-bajo">Versión ${esc(D.version)}.</p>`;
  }
  async function cargarRegistro() { try { st.registro = (await pedir("/colegio/registro")).registro; } catch (e) { st.registro = []; } if (st.tab === "respaldo") pintar(); }

  /* ---------- Botones ---------- */
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.a === "cur-jefe") {
      const curso = t.dataset.c, correo = t.value;
      trabajar(async () => { await pedir("/colegio/jefe", { curso, correo }); await cargar(true); pintar(); msg(correo ? `Listo: ${curso} tiene profesor/a jefe.` : `${curso} quedó sin profesor/a jefe.`, "ok"); });
    }
    if (t.dataset && t.dataset.a === "mat-modulo") {
      const k = t.value, si = t.checked;
      trabajar(async () => {
        try { await pedir("/colegio/guardar", { colegio: { modulos: { ...D.colegio.modulos, [k]: si } } }); await cargar(true); } finally { pintar(); }
        msg(k === "materiales" ? (si ? "Listo: los profesores ya ven «Banco de materiales» en su menú." : "Listo: el banco ya no aparece en la intranet. Lo que se ha subido se guarda.")
          : si ? `Listo: las familias ya ven «Materiales de estudio»${D.colegio.modulos.app ? "" : " apenas enciendas la app"}.` : "Listo: las familias ya no ven los materiales.", "ok");
      });
      return;
    }
    if (t.dataset && t.dataset.a === "not-modulo") {
      const k = t.value, si = t.checked;
      trabajar(async () => {
        try { await pedir("/colegio/guardar", { colegio: { modulos: { ...D.colegio.modulos, [k]: si } } }); await cargar(true); } finally { pintar(); }
        msg(k === "noticias" ? (si ? "Listo: los profesores ya ven «Noticias» en su menú." : "Listo: las noticias ya no aparecen en la intranet, la app ni la página pública. Lo publicado se guarda.")
          : k === "appNoticias" ? (si ? `Listo: las familias ya ven las noticias en la app${D.colegio.modulos.app ? "" : " apenas la enciendas"}.` : "Listo: las familias ya no ven las noticias en la app.")
          : si ? `Listo: la página pública está en ${urlNoticias()}` : "Listo: la página pública ya no se puede ver.", "ok");
        cargarImagen();
      });
      return;
    }
    if (t.dataset && t.dataset.a === "img-marca") { marcarImagen(t.dataset.r, t.value === "si" ? true : t.value === "no" ? false : null); contarImagen(); return; }
    if (t.dataset && t.dataset.pc !== undefined) { leerEditProf(); pintar(); const el = document.querySelector(`[data-pc="${CSS.escape(t.dataset.pc)}"]`); if (el) el.focus(); }
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-a]");
    if (!b || b.tagName === "SELECT" || ocupado) return;
    const a = b.dataset.a, i = +b.dataset.i;
    if (a === "reabrir") { iniciar(); return; }
    if (a === "logo-quitar") { leerFormColegio(); st.logo = ""; st.iconos = undefined; D.colegio.logo = ""; pintar(); return; }
    // Cursos
    if (a.startsWith("cur-")) leerCursos();
    if (a === "cur-subir" && i > 0) { const l = st.cursos; [l[i - 1], l[i]] = [l[i], l[i - 1]]; pintar(); return; }
    if (a === "cur-bajar" && i < st.cursos.length - 1) { const l = st.cursos; [l[i + 1], l[i]] = [l[i], l[i + 1]]; pintar(); return; }
    if (a === "cur-confirmar") { trabajar(async () => { await pedir("/colegio/jefe", { curso: b.dataset.c, correo: b.dataset.p }); await cargar(true); pintar(); msg(`Listo: quedó confirmado/a como profesor/a jefe de ${b.dataset.c}.`, "ok"); }); return; }
    if (a === "cur-quitar") { st.cursos.splice(i, 1); pintar(); return; }
    if (a === "cur-copiar") { const v = st.cursos[i].asignaturas; st.cursos.forEach((x) => { x.asignaturas = v; }); pintar(); msg("Copié esas asignaturas en todos los cursos. Revisa y toca «Guardar cursos y asignaturas».", "ok"); return; }
    if (a === "cur-agregar") {
      const nuevos = $("adCursosNuevos").value.split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean).filter((x) => !st.cursos.some((y) => y.nombre === x));
      if (!nuevos.length) { msg("Escribe al menos un curso que no esté en la lista."); return; }
      nuevos.forEach((x) => st.cursos.push({ nombre: x, asignaturas: "", nuevo: true }));
      pintar(); msg(`Agregué ${plural(nuevos.length, "curso", "cursos")}. Toca «Guardar cursos y asignaturas».`, "ok"); return;
    }
    if (a === "cur-guardar") {
      const cursos = st.cursos.map((x) => ({ nombre: x.nombre.replace(/\s+/g, " ").trim(), asignaturas: String(x.asignaturas || "").split(/[,;\n]/).map((y) => y.trim()).filter(Boolean) })).filter((x) => x.nombre);
      trabajar(async () => { await pedir("/colegio/guardar", { colegio: { cursos } }); st.cursos = []; await cargar(); pintar(); msg("Listo: se guardaron los cursos y sus asignaturas.", "ok"); });
      return;
    }
    // Estudiantes
    if (a === "est-ejemplo") { const im = D.colegio.modulos.noticias; descargar("estudiantes-ejemplo.csv", `﻿RUT;Nombre;Curso;Correo${im ? ";Autoriza imagen" : ""}\n11.111.111-1;Apellido Apellido, Nombres;1° básico A;${im ? ";sí" : ""}\n`); return; }
    if (a === "est-hojas") { importarEst(st.impEst.archivo, true); return; }
    if (a === "prof-hojas") { importarProf(st.impProf.archivo, true); return; }
    if (a === "est-cancelar") { st.impEst = null; pintar(); return; }
    if (a === "est-guardar") {
      const I = st.impEst, reemplazar = $("adEstReemplazar").checked;
      if (reemplazar && !confirm("En los cursos del archivo, quien no viene sale de la lista. Sus notas y anotaciones se guardan. ¿Seguir?")) return;
      trabajar(async () => { const j = await pedir("/colegio/estudiantes/importar", { filas: I.datos, guardar: true, reemplazar }); st.impEst = null; st.est = null; await cargar(true); pintar();
        st.img.D = null; st.img.cambios = {};
        msg(`Listo: ${plural(j.guardados, "estudiante guardado", "estudiantes guardados")}${j.salen ? `; ${plural(j.salen, "salió", "salieron")} de la lista` : ""}.${seRetiraron(j.retiradas)}`, "ok"); });
      return;
    }
    if (a === "est-editar") { const e2 = (st.est.estudiantes || []).find((x) => x.rut === b.dataset.r); if (e2) { st.editEst = { ...e2, rutOriginal: e2.rut }; pintar(); const n = $("adEstNombre"); if (n) n.focus(); } return; }
    if (a === "est-uno-cancelar") { st.editEst = null; pintar(); return; }
    if (a === "est-sacar") {
      if (!confirm("¿Sacar a este estudiante de la lista? Sus notas y anotaciones se guardan.")) return;
      trabajar(async () => { await pedir("/colegio/estudiantes/borrar", { rut: b.dataset.r }); await cargar(true); st.est = await pedir("/colegio/estudiantes", { curso: st.estCurso }); pintar(); msg("Listo: salió de la lista.", "ok"); });
      return;
    }
    if (a === "est-uno") {
      const x = { rut: $("adEstRut").value, nombre: $("adEstNombre").value, curso: $("adEstCursoUno").value, correo: $("adEstCorreo").value.trim() };
      trabajar(async () => { await pedir("/colegio/estudiantes/guardar", x); st.editEst = null; st.estCurso = x.curso; await cargar(true); st.est = await pedir("/colegio/estudiantes", { curso: x.curso }); pintar(); msg("Listo: se guardó.", "ok"); });
      return;
    }
    // Profesores
    if (a === "prof-ejemplo") { descargar("profesores-ejemplo.csv", "﻿Correo;Nombre;Curso;Asignaturas\nprofe@colegio.cl;Nombre Apellido;1° básico A;\nprofe@colegio.cl;Nombre Apellido;7° básico A;Matemática, Ciencias Naturales\n"); return; }
    if (a === "prof-nuevo") { st.editProf = { nuevo: true, correo: "", nombre: "", admin: false, cursos: [], asignaturas: {} }; pintar(); window.scrollTo(0, 0); return; }
    if (a === "prof-editar") { const p = D.profesores.find((x) => x.correo === b.dataset.c); if (p) { st.editProf = JSON.parse(JSON.stringify(p)); pintar(); window.scrollTo(0, 0); } return; }
    if (a === "prof-cerrar") { st.editProf = null; pintar(); return; }
    if (a === "prof-guardar") {
      const E = leerEditProf();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(E.correo)) { msg("Revisa el correo."); return; }
      trabajar(async () => { await pedir("/colegio/profesores/guardar", { profesor: { correo: E.correo, nombre: E.nombre, cursos: E.cursos, asignaturas: E.asignaturas, admin: E.admin, directivo: !!E.directivo } });
        st.editProf = null; await cargar(true); pintar(); msg(`Listo: se guardó ${E.nombre || E.correo}.${E.nuevo && D.correoListo ? " Puedes invitarle desde la lista." : ""}`, "ok"); });
      return;
    }
    if (a === "prof-sacar") {
      const p = D.profesores.find((x) => x.correo === b.dataset.c);
      if (!p || !confirm(`¿Sacar a ${p.nombre || p.correo}? Ya no podrá entrar. Lo que anotó (notas, anotaciones, entrevistas) se guarda.`)) return;
      trabajar(async () => { await pedir("/colegio/profesores/borrar", { correo: p.correo }); await cargar(true); pintar(); msg("Listo: ya no está en la lista.", "ok"); });
      return;
    }
    if (a === "prof-invitar" || a === "prof-invitar-todos") {
      const correos = a === "prof-invitar" ? [b.dataset.c] : D.profesores.filter((p) => !p.activo).map((p) => p.correo);
      if (a === "prof-invitar-todos" && !confirm(`¿Enviar la invitación por correo a ${plural(correos.length, "profesor/a", "profesores")}?`)) return;
      // De a 10: cada correo toma unos segundos y, si se corta a la mitad, se sabe cuántas alcanzaron a salir
      trabajar(async () => {
        const fallidos = [];
        let enviados = 0, corte = null;
        for (let k = 0; k < correos.length && !corte; k += 10) {
          if (correos.length > 10) msg(`Enviando las invitaciones: van ${k} de ${correos.length}. No cierres esta página…`, "ok");
          try { const j = await pedir("/colegio/profesores/invitar", { correos: correos.slice(k, k + 10) }); enviados += j.enviados; fallidos.push(...j.fallidos); }
          catch (e) { if (!enviados || (e && e.salir)) throw e; corte = e; }
        }
        await cargar(true).catch(() => {}); pintar();
        const mal = fallidos.length ? ` No pude enviar a: ${fallidos.slice(0, 10).join(", ")}${fallidos.length > 10 ? ` y ${fallidos.length - 10} más` : ""}.` : "";
        msg(corte ? `Envié ${plural(enviados, "invitación", "invitaciones")} y ahí se cortó (${corte.message}).${mal} Toca de nuevo «Invitar a los que no han entrado» más tarde.` : `${mal ? "Envié" : "Listo: envié"} ${plural(enviados, "invitación", "invitaciones")}.${mal}`, corte || mal ? "error" : "ok");
      });
      return;
    }
    if (a === "prof-cancelar-imp") { st.impProf = null; pintar(); return; }
    if (a === "prof-guardar-imp") {
      trabajar(async () => { const j = await pedir("/colegio/profesores/importar", { profesores: st.impProf.lista, guardar: true }); st.impProf = null; await cargar(true); pintar(); msg(`Listo: ${plural(j.guardados, "profesor guardado", "profesores guardados")}.`, "ok"); });
      return;
    }
    // App
    if (a === "app-encender") {
      trabajar(async () => { await pedir("/colegio/guardar", { colegio: { modulos: { ...D.colegio.modulos, app: true } } }); await cargar(true); st.app = null; pintar(); await cargarApp(); msg("Listo: la app está encendida. Ahora abre un curso para imprimir los códigos.", "ok"); });
      return;
    }
    if (a === "app-recargar") { st.app = null; pintar(); cargarApp(); return; }
    if (a === "app-copiar") {
      const u = urlApp();
      (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => msg("Copié la dirección de la app.", "ok"), () => msg("Copia esta dirección: " + u, "ok"));
      return;
    }
    if (a === "app-curso") {
      const curso = b.dataset.c;
      trabajar(async () => {
        st.appCod = await pedir("/colegio/app/codigos", { curso }); st.appCurso = curso;
        if (st.appCod.nuevos) st.app = await pedir("/colegio/app");
        pintar(); const s2 = $("adAppCodigos"); if (s2) s2.scrollIntoView({ block: "start" });
      });
      return;
    }
    if (a === "app-cerrar") { st.appCod = null; st.appCurso = ""; pintar(); return; }
    if (a === "app-imprimir") { imprimirHojas(st.appCod.estudiantes); return; }
    if (a === "app-imprimir-uno") { const e2 = st.appCod.estudiantes.find((x) => x.rut === b.dataset.r); if (e2) imprimirHojas([e2]); return; }
    if (a === "app-csv") {
      const C = st.appCod, conEst = C.roles.includes("est");
      // (un nombre que parta con = + - @ no se convierte en una fórmula al abrir la lista en Excel)
      const filas = C.estudiantes.map((e, k) => [k + 1, e.nombre, e.rut, e.apo ? e.apo.codigo : "", ...(conEst ? [e.est ? e.est.codigo : ""] : [])].map((v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`).join(";"));
      descargar(`codigos-app-${norm(C.curso).replace(/[^a-z0-9]+/g, "-")}.csv`, "﻿" + ["N°;Estudiante;RUT;Código apoderado/a" + (conEst ? ";Código estudiante" : ""), ...filas].join("\n") + "\n");
      msg("Se descargó la lista. Tiene los códigos de acceso: guárdala en un lugar seguro y no la compartas.", "ok");
      return;
    }
    if (a === "app-cambiar") {
      const C = st.appCod, e2 = C.estudiantes.find((x) => x.rut === b.dataset.r), rol = b.dataset.rol;
      if (!e2 || !confirm(`¿Cambiar el código ${rol === "apo" ? "del apoderado/a" : "de la cuenta de estudiante"} de ${nombreLeible(e2.nombre)}? El código anterior deja de servir y quien entró con él tendrá que entrar de nuevo.`)) return;
      trabajar(async () => {
        const j = await pedir("/colegio/app/codigo", { rut: e2.rut, rol });
        e2[rol] = { codigo: j.codigo, entro: 0 }; pintar();
        msg(`Nuevo código para ${nombreLeible(e2.nombre)}: ${j.codigo}. Toca «Imprimir su hoja» para entregárselo.`, "ok");
      });
      return;
    }
    // Banco de materiales
    if (a === "mat-revisar") { msg(""); cargarDrive(!!(st.mat.drive && st.mat.drive.conectado)); return; }
    if (a === "mat-pasos" || a === "mat-pasos-no") { Object.assign(st.mat, { pasos: a === "mat-pasos", confirmar: null, aviso: "" }); pintarDrive(); return; }
    if (a === "mat-conectar-si") { conectarDrive(true); return; }
    if (a === "mat-conectar-no") { st.mat.confirmar = null; pintarDrive(); return; }
    if (a === "mat-copiar") {
      const k = b.dataset.v, t = st.mat[k], cual = k === "codigo" ? "el código" : "el manifiesto";
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { b.textContent = "Copiado"; setTimeout(() => { if (b.isConnected) b.textContent = `Copiar ${cual}`; }, 2500); },
        () => { $("adMatVer").open = true; const x = $("adMat_" + k); x.focus(); x.select(); x.scrollIntoView({ block: "center" }); b.textContent = "Cópialo de abajo"; });
      return;
    }
    if (a === "mat-clave") {
      if (!confirm("¿Crear una clave nueva? Tendrás que volver a pegar el código en Apps Script, publicar una versión nueva y conectar de nuevo.")) return;
      trabajar(async () => { await prepararScript(true); pintarDrive(); msg("Listo: el código tiene una clave nueva. Cópialo y vuelve a pegarlo en Apps Script.", "ok"); });
      return;
    }
    if (a === "mat-desconectar") {
      if (!confirm("¿Desconectar el Google Drive? Los archivos siguen en el Drive, pero nadie podrá subirlos ni descargarlos desde la intranet o la app hasta que lo conectes de nuevo.")) return;
      trabajar(async () => { st.mat.drive = await pedir("/colegio/materiales/drive/desconectar"); D.driveListo = st.mat.drive.conectado; D.driveError = false; pintarDrive(); msg("Listo: el Google Drive quedó desconectado.", "ok"); });
      return;
    }
    // Noticias: autorización de imagen
    if (a === "img-recargar") { st.img.error = ""; pintarImagen(); cargarImagen(); return; }
    if (a === "img-curso") { st.img.cambios = {}; trabajar(async () => { await cargarImagen(b.dataset.c); const s2 = $("adImagen"); if (s2) s2.scrollIntoView({ block: "start" }); }); return; }
    if (a === "img-volver") { if (Object.keys(st.img.cambios).length && !confirm("Hay cambios sin guardar. ¿Volver sin guardarlos?")) return; Object.assign(st.img, { curso: "", cambios: {} }); pintarImagen(); return; }
    if (a === "img-todos") { st.img.D.estudiantes.forEach((x) => { if ((x.rut in st.img.cambios ? st.img.cambios[x.rut] : x.si) == null) marcarImagen(x.rut, true); }); pintarImagen(); const g = $("adImgGuardar"); if (g) g.focus(); return; }
    if (a === "img-guardar") {
      trabajar(async () => { const I = st.img, j = await pedir("/colegio/imagen/guardar", { curso: I.curso, lista: I.cambios }); I.D = j; I.cambios = {}; D.conImagen = j.cursos.reduce((s, x) => s + x.si + x.no, 0); pintar(); msg(`Listo: se guardó.${seRetiraron(j.retiradas)}`, "ok"); });
      return;
    }
    // Reglamento
    if (a.startsWith("falta-")) leerFaltas();
    if (a === "falta-agregar") { st.faltas.push({ c: "", g: "leve", corto: "", texto: "" }); pintar(); const l = document.querySelectorAll('[data-f="c"]'); if (l.length) l[l.length - 1].focus(); return; }
    if (a === "falta-quitar") { st.faltas.splice(i, 1); pintar(); return; }
    if (a === "falta-pegar") {
      const g = (v) => { const n = norm(v); return n.startsWith("gravisim") ? "gravisima" : n.startsWith("grave") ? "grave" : n.startsWith("leve") ? "leve" : ""; };
      const l = window.ARCHIVOS.separar($("adFaltasPegar").value, "\t").filter((x) => x.length >= 3 && g(x[1]));
      if (!l.length) { msg("No encontré faltas en lo pegado. Copia cuatro columnas desde Excel: código, gravedad, nombre corto y texto."); return; }
      st.faltas = l.map((x) => ({ c: x[0], g: g(x[1]), corto: x[2], texto: x[3] || x[2] }));
      pintar(); msg(`Leí ${plural(st.faltas.length, "falta", "faltas")}. Revisa y toca «Guardar el reglamento».`, "ok"); return;
    }
    if (a === "falta-guardar") {
      trabajar(async () => { const j = await pedir("/colegio/faltas", { faltas: st.faltas }); D.faltas = j.faltas; await cargar(true); pintar(); msg(`Listo: el reglamento tiene ${plural(j.faltas.length, "falta", "faltas")}.`, "ok"); });
      return;
    }
    if (a === "falta-ejemplo") {
      if (!confirm("¿Volver a las faltas de ejemplo? Se borra la lista de tu reglamento.")) return;
      trabajar(async () => { await pedir("/colegio/faltas", { ejemplo: true }); await cargar(true); pintar(); msg("Volviste a las faltas de ejemplo.", "ok"); });
      return;
    }
    if (a === "respaldo") {
      trabajar(async () => { await bajarCopia(); st.registro = null; cargarRegistro(); msg("Listo: se descargó la copia. Guárdala en un lugar seguro.", "ok"); });
    }
  });

  document.addEventListener("submit", (e) => { if (e.target.id === "adMatForm") { e.preventDefault(); if (!ocupado) conectarDrive(); } });

  /* ---------- Inicio ---------- */
  async function iniciar() {
    if (!sesion()) { pintarSinSesion(); return; }
    const k = location.hash.slice(1);
    if (TABS.some(([x]) => x === k)) st.tab = k;
    try { await cargar(); }
    catch (e) {
      if (e && e.salir) { pintarSinSesion(); return; }
      if (e && e.sinClave) { $("admin").innerHTML = `<section class="tarjeta in-entrar"><h1 class="in-h1">Falta tu contraseña</h1><p class="in-ayuda">${esc(e.message)}</p><button type="button" class="btn btn--grande" data-a="reabrir">Escribirla</button><a class="btn-texto" href="../intranet/">Volver a la intranet</a></section>`; return; }
      $("admin").innerHTML = `<section class="tarjeta"><strong>${e && e.estado === 403 ? "Tu cuenta no tiene permiso de administración." : "No se pudo abrir la administración."}</strong><p>${esc(e && e.estado === 403 ? "Pide a quien administra la intranet de tu colegio que te dé «Administración»." : (e && e.message) || "")}</p><a class="btn btn--suave" href="../intranet/">Volver a la intranet</a></section>`;
      return;
    }
    pintar();
    if (st.tab === "respaldo") cargarRegistro();
    if (st.tab === "app") cargarApp();
    if (st.tab === "materiales") cargarDrive();
    if (st.tab === "noticias") cargarImagen();
  }
  iniciar();
})();
