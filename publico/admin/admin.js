/* ==========================================================
   Administración del colegio (/admin/): para las cuentas de la intranet con «Administración».
   - Inicio: lo que falta para dejar lista la intranet (datos, cursos, estudiantes, profesores, invitaciones).
   - Colegio: nombre, logo, color, módulos, a quién avisar las faltas graves y cómo se calculan las notas.
   - Cursos: el orden de los cursos, sus asignaturas y su profesor/a jefe.
   - Estudiantes y Profesores: se cargan desde Excel (o uno por uno) y se invita a los profesores por correo.
   - Reglamento: las faltas (leves, graves y gravísimas) que salen como botones en «Anotaciones».
   - Respaldo: una copia de todo para guardar en el computador y el registro de cambios.
   Usa la misma sesión de la intranet (se entra allá). El RUT de los estudiantes solo se ve aquí.
   ========================================================== */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const leerLS = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const leerSS = (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
  const sesion = () => leerSS("idoc-intranet-corta") || leerLS("idoc-intranet") || "";
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const norm = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const fecha = (t) => { const d = new Date(t); return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`; };
  const fechaHora = (t) => { const d = new Date(t); return `${fecha(t)}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const TABS = [["inicio", "Inicio"], ["colegio", "Colegio"], ["cursos", "Cursos"], ["estudiantes", "Estudiantes"], ["profesores", "Profesores"], ["reglamento", "Reglamento"], ["respaldo", "Respaldo"]];
  const G = { leve: "Leve", grave: "Grave", gravisima: "Gravísima" };

  let D = null, ocupado = false;
  const st = { tab: "inicio", cursos: [], faltas: [], logo: undefined, estCurso: "", est: null, editEst: null, impEst: null, impProf: null, editProf: null, registro: null };

  /* ---------- Servidor ---------- */
  async function pedir(ruta, cuerpo) {
    const r = await fetch(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(cuerpo || {}), sesion: sesion() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || "No se pudo conectar con el servidor."); e.salir = !!j.salir; e.estado = r.status; throw e; }
    return j;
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
      msg(e && e.message === "Failed to fetch" ? "Sin conexión. Inténtalo cuando tengas internet." : (e && e.message) || "Algo falló.");
    } finally { ocupado = false; bs.forEach((b) => { if (b.isConnected) b.disabled = false; }); }
  }
  function pintarSinSesion() {
    $("adTabs").hidden = true;
    $("admin").innerHTML = `<section class="tarjeta in-entrar"><h1 class="in-h1">Entra primero a la intranet</h1>
      <p class="in-ayuda">La administración del colegio usa tu cuenta de la intranet. Entra allá con tu correo y vuelve aquí desde el menú («Administración del colegio»).</p>
      <a class="btn btn--grande" href="../intranet/">Ir a la intranet</a></section>`;
  }
  async function cargar(recordar) {
    D = await pedir("/colegio/datos");
    if (!recordar || !st.cursos.length) st.cursos = cursosEditables();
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
    if (/^#[0-9a-f]{6}$/i.test(D.colegio.color)) document.documentElement.style.setProperty("--primario", D.colegio.color);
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
    ({ inicio: pintarInicio, colegio: pintarColegio, cursos: pintarCursos, estudiantes: pintarEstudiantes, profesores: pintarProfesores, reglamento: pintarReglamento, respaldo: pintarRespaldo }[st.tab] || pintarInicio)(c);
  }
  window.addEventListener("hashchange", () => { const k = location.hash.slice(1); if (TABS.some(([x]) => x === k)) { st.tab = k; msg(""); pintar(); window.scrollTo(0, 0); if (k === "respaldo" && !st.registro) cargarRegistro(); } });

  /* ---------- Inicio ---------- */
  function pintarInicio(c) {
    const est = D.cursos.reduce((n, x) => n + x.estudiantes, 0), activos = D.profesores.filter((p) => p.activo).length;
    const sinJefe = D.cursos.filter((x) => x.estudiantes && !x.jefe).length;
    const pasos = [
      [!!D.colegio.nombre && D.colegio.nombre !== "Mi colegio", "Datos del colegio", "Nombre, logo, color y a quién avisar las faltas graves.", "colegio"],
      [D.cursos.length > 0, "Cursos y asignaturas", "La lista de cursos en orden, con sus asignaturas.", "cursos"],
      [est > 0, "Estudiantes", "Sube el Excel con RUT, nombre y curso.", "estudiantes"],
      [D.profesores.length > 1, "Profesores", "Sube el Excel con correo, nombre, cursos y asignaturas.", "profesores"],
      [D.faltasPropias, "Reglamento", "Pega las faltas de tu reglamento para las anotaciones.", "reglamento"],
      [D.profesores.some((p) => p.invitado || p.activo) && D.profesores.length > 1, "Invitar a los profesores", "Les llega un correo con el enlace y los pasos para entrar.", "profesores"],
    ];
    const yo = D.profesores.find((p) => p.correo === D.yo), pila = yo && yo.nombre && !/^administraci|^direcci/i.test(yo.nombre) ? ", " + yo.nombre.split(" ")[0] : "";
    c.innerHTML = `<h1 class="in-h1">Hola${esc(pila)}</h1>
      <section class="tarjeta ad-sec"><div class="ad-estado">
        <div><strong>${D.cursos.length}</strong>cursos</div><div><strong>${est}</strong>estudiantes</div>
        <div><strong>${D.profesores.length}</strong>profesores</div><div><strong>${activos}</strong>ya entraron</div></div></section>
      <section class="tarjeta ad-sec"><h2>Para dejar lista la intranet</h2>
        <ol class="ad-pasos">${pasos.map(([ok, t, d, k]) => `<li><span class="ad-chip ${ok ? "ad-chip--si" : "ad-chip--no"}">${ok ? "Listo" : "Falta"}</span> <a href="#${k}"><strong>${t}</strong></a><br><span class="ad-bajo">${d}</span></li>`).join("")}</ol>
        ${sinJefe ? `<p class="in-ayuda">${plural(sinJefe, "curso no tiene", "cursos no tienen")} profesor/a jefe: asígnalo en «Cursos».</p>` : ""}
        ${D.correoListo ? "" : '<p class="insp__msg insp__msg--error">Falta activar el envío de correos: sin eso los profesores no reciben el código para entrar la primera vez. Avísale a quien instaló la intranet.</p>'}</section>
      <section class="tarjeta ad-sec"><h2>Atajos</h2><div class="in-fila-botones">
        <a class="btn btn--suave" href="../intranet/">Abrir la intranet</a>${D.colegio.modulos.notas ? '<a class="btn btn--suave" href="../intranet/?panel">Notas de todos los cursos</a>' : ""}</div></section>`;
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
          <div class="campo">Color principal<div class="ad-color"><input type="color" name="color" value="${esc(C.color)}"><span class="ad-bajo">Botones, pestañas y menú de la intranet.</span></div></div>
          <div class="campo">Logo<div class="ad-logo">${logo ? `<img src="${esc(logo)}" alt="Logo del colegio">` : '<span class="ad-bajo">Sin logo</span>'}
            <label class="btn btn--suave btn--chico in-archivo">Elegir imagen<input type="file" id="adLogoArchivo" accept="image/png,image/jpeg,image/webp" hidden></label>
            ${logo ? '<button type="button" class="btn-texto" data-a="logo-quitar">Quitar</button>' : ""}</div><span class="ad-bajo">PNG o JPG, idealmente cuadrado.</span></div>
        </div></section>
        <section class="tarjeta ad-sec"><h2>Módulos de la intranet</h2><p class="in-ayuda">Lo que no marques no aparece en la intranet de los profesores.</p>
          <div class="ad-modulos">${Object.entries(D.modulos).map(([k, n]) => `<label class="casilla"><input type="checkbox" name="mod" value="${k}"${C.modulos[k] ? " checked" : ""}><span>${esc(n)}</span></label>`).join("")}</div></section>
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
      st.logo = d; leerFormColegio(); pintar();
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
      await pedir("/colegio/guardar", x);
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
        <td data-l="Profesor/a jefe">${x.nuevo || x.nombre !== (D.cursos.find((y) => y.curso === x.nombre) || {}).curso ? '<span class="ad-bajo">Guarda primero</span>' : `<select data-a="cur-jefe" data-c="${esc(x.nombre)}" aria-label="Profesor/a jefe de ${esc(x.nombre)}">${opJefe(d.jefe)}</select>`}</td>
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
  async function filasArchivo(f) {
    const X = await cargarXLSX();
    const buf = await f.arrayBuffer();
    const wb = X.read(buf, { type: "array", raw: false, codepage: 65001 });
    const hoja = wb.Sheets[wb.SheetNames[0]];
    return X.utils.sheet_to_json(hoja, { header: 1, raw: false, defval: "" }).map((r) => r.map((v) => String(v == null ? "" : v).trim()));
  }
  // Busca la fila de títulos y cuál columna es cuál (los nombres pueden variar)
  function columnas(filas, reglas, clave) {
    for (let i = 0; i < Math.min(filas.length, 15); i++) {
      const cab = filas[i].map(norm), col = {};
      for (const [k, re] of Object.entries(reglas)) { const j = cab.findIndex((h) => re.test(h)); if (j >= 0) col[k] = j; }
      if (col[clave] !== undefined) return { i, col };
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
        <p class="in-ayuda">El archivo necesita una fila de títulos con <b>RUT</b>, <b>Nombre</b> (mejor «Apellidos, Nombres»; o columnas separadas de Nombres y Apellidos) y <b>Curso</b>. El <b>Correo</b> es opcional. Sirve el Excel que descargas de otra plataforma si trae esas columnas (en cualquier orden).</p>
        <div class="ad-subir"><label class="btn in-archivo">Elegir archivo<input type="file" id="adEstArchivo" accept=".xlsx,.xls,.ods,.csv,.txt" hidden></label>
          <label class="campo" style="margin:0">Si el archivo no trae el curso<select id="adEstCurso"><option value="">El archivo trae el curso</option>${cursos.map((x) => `<option>${esc(x)}</option>`).join("")}</select></label>
          <button type="button" class="btn-texto" data-a="est-ejemplo">Descargar planilla de ejemplo</button></div>
        ${I ? `<div class="tarjeta ad-sec" style="margin-top:1rem;background:#fbfcfd"><strong>${plural(I.buenas, "estudiante listo", "estudiantes listos")}${I.cursos.length ? ` en ${plural(I.cursos.length, "curso", "cursos")}: ${esc(I.cursos.join(", "))}` : ""}.</strong>
            ${I.malas.length ? `<p class="in-ayuda">${plural(I.malas.length, "fila tiene", "filas tienen")} problemas y no se cargan:</p><ul class="ad-malas">${I.malas.slice(0, 15).map((m) => `<li>Fila ${m.fila}: ${esc(m.motivo)}</li>`).join("")}${I.malas.length > 15 ? `<li>…y ${I.malas.length - 15} más</li>` : ""}</ul>` : ""}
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
  const REGLAS_EST = { rut: /^(rut|run|r\.u\.t|r\.u\.n|rut estudiante|run estudiante|rut alumno)/, nombre: /^(nombre completo|nombre estudiante|nombre del estudiante|nombre alumno|estudiante|alumno|nombre)$/,
    nombres: /^nombres?$/, ap1: /^(apellido paterno|primer apellido|ap\.? paterno|paterno)$/, ap2: /^(apellido materno|segundo apellido|ap\.? materno|materno)$/, aps: /^apellidos$/,
    curso: /^(curso|nivel y curso|curso y letra|grado)$/, correo: /^(correo|email|e-mail|mail|correo electronico|correo institucional)/ };
  // Columnas separadas → «Apellido1 Apellido2, Nombres» (la coma ordena la lista por apellido)
  function apellidosNombres(r, col) {
    const ap = [col.aps !== undefined ? r[col.aps] : "", col.ap1 !== undefined ? r[col.ap1] : "", col.ap2 !== undefined ? r[col.ap2] : ""].map((x) => String(x || "").trim()).filter(Boolean).join(" ");
    const no = String(r[col.nombres] || "").trim();
    return ap && no ? `${ap}, ${no}` : ap || no;
  }
  function importarEst(f) {
    if (!f) return;
    trabajar(async () => {
      const filas = await filasArchivo(f), h = columnas(filas, REGLAS_EST, "rut"), cursoFijo = $("adEstCurso").value;
      if (!h) throw new Error("No encontré la columna RUT. Revisa que el archivo tenga una fila de títulos (RUT, Nombre, Curso).");
      const { i, col } = h;
      if (col.curso === undefined && !cursoFijo) throw new Error("El archivo no trae la columna Curso: elige el curso en «Si el archivo no trae el curso» y vuelve a elegir el archivo.");
      if (col.nombre === undefined && col.nombres === undefined) throw new Error("No encontré la columna Nombre (o Nombres y Apellidos).");
      const datos = filas.slice(i + 1).map((r, k) => ({ fila: i + k + 2, rut: r[col.rut],
        nombre: col.nombre !== undefined && r[col.nombre] ? r[col.nombre] : apellidosNombres(r, col),
        curso: cursoFijo || r[col.curso], correo: col.correo !== undefined ? r[col.correo] : "" })).filter((x) => x.rut || x.nombre);
      const j = await pedir("/colegio/estudiantes/importar", { filas: datos });
      st.impEst = { ...j, datos }; pintar();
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
          ${P.map((p) => `<tr><td data-l="Nombre"><strong>${esc(p.nombre || "(sin nombre)")}</strong><br><span class="ad-bajo">${esc(p.correo)}</span>${p.admin ? '<br><span class="ad-chip ad-chip--admin">Administración</span>' : ""}</td>
            <td data-l="Cursos y asignaturas">${asigTxt(p).map((t) => `<span class="ad-chip">${esc(t)}</span>`).join("") || '<span class="ad-bajo">Sin cursos</span>'}</td>
            <td data-l="Estado">${estado(p)}</td>
            <td class="ad-acc"><button type="button" class="btn-texto" data-a="prof-editar" data-c="${esc(p.correo)}">Cambiar</button>${!p.activo && D.correoListo ? `<button type="button" class="btn-texto" data-a="prof-invitar" data-c="${esc(p.correo)}">Invitar</button>` : ""}${p.correo !== D.yo ? `<button type="button" class="btn-texto" data-a="prof-sacar" data-c="${esc(p.correo)}">Sacar</button>` : ""}</td></tr>`).join("")}
        </tbody></table></div></section>
      <section class="tarjeta ad-sec"><h2>Cargar desde Excel</h2>
        <p class="in-ayuda">Una fila por profesor y curso, con los títulos <b>Correo</b>, <b>Nombre</b>, <b>Curso</b> y <b>Asignaturas</b> (separadas por coma; vacía = todas las del curso). Si alguien hace clases en tres cursos, va en tres filas. Lo que traiga el archivo reemplaza los cursos de esos profesores.</p>
        <div class="ad-subir"><label class="btn in-archivo">Elegir archivo<input type="file" id="adProfArchivo" accept=".xlsx,.xls,.ods,.csv,.txt" hidden></label>
          <button type="button" class="btn-texto" data-a="prof-ejemplo">Descargar planilla de ejemplo</button></div>
        ${I ? `<div class="tarjeta ad-sec" style="margin-top:1rem;background:#fbfcfd"><strong>${plural(I.buenas, "profesor listo", "profesores listos")}.</strong>
          ${I.malas.length ? `<ul class="ad-malas">${I.malas.slice(0, 15).map((m) => `<li>Fila ${m.fila}: ${esc(m.motivo)}</li>`).join("")}</ul>` : ""}
          ${I.cursosNuevos.length ? `<p class="in-ayuda">Ojo: ${esc(I.cursosNuevos.join(", "))} no ${I.cursosNuevos.length === 1 ? "está" : "están"} en la lista de cursos. Revisa que se escriban igual que en «Cursos».</p>` : ""}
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
      <h3>Cursos y asignaturas</h3><p class="in-ayuda">Marca sus cursos. Si no marcas asignaturas en un curso, puede anotar notas en todas las de ese curso.</p>
      ${cursos.map((cu) => { const on = E.cursos.includes(cu), mias = E.asignaturas[cu] || [];
        return `<div class="ad-curso-prof"><label class="casilla"><input type="checkbox" data-pc="${esc(cu)}"${on ? " checked" : ""}><span>${esc(cu)}</span></label>
          ${on ? `<div class="ad-asigs">${datoCurso(cu).asignaturas.map((a) => `<label class="casilla"><input type="checkbox" data-pa="${esc(cu)}" value="${esc(a)}"${mias.includes(a) ? " checked" : ""}><span>${esc(a)}</span></label>`).join("")}</div>` : ""}</div>`; }).join("") || '<p class="in-ayuda">Primero agrega los cursos en «Cursos».</p>'}
      <div class="in-fila-botones"><button type="button" class="btn" data-a="prof-guardar">Guardar</button><button type="button" class="btn btn--suave" data-a="prof-cerrar">Cancelar</button></div></section>`;
  }
  function leerEditProf() {
    const E = st.editProf;
    if (!E || !$("adProfForm")) return E;
    E.correo = $("adProfCorreo").value.trim(); E.nombre = $("adProfNombre").value.trim(); E.admin = $("adProfAdmin").checked;
    E.cursos = [...document.querySelectorAll("[data-pc]")].filter((x) => x.checked).map((x) => x.dataset.pc);
    const a = {};
    document.querySelectorAll("[data-pa]").forEach((x) => { if (x.checked) (a[x.dataset.pa] = a[x.dataset.pa] || []).push(x.value); });
    E.asignaturas = a;
    return E;
  }
  const REGLAS_PROF = { correo: /^(correo|email|e-mail|mail|correo electronico|correo institucional)/, nombre: /^(nombre|nombre completo|profesor|profesora|docente)/, curso: /^(curso|cursos)$/, asig: /^(asignaturas?|ramos?|subsectores?)$/, admin: /^(administracion|admin)$/ };
  function importarProf(f) {
    if (!f) return;
    trabajar(async () => {
      const filas = await filasArchivo(f), h = columnas(filas, REGLAS_PROF, "correo");
      if (!h) throw new Error("No encontré la columna Correo. Revisa la fila de títulos (Correo, Nombre, Curso, Asignaturas).");
      const { i, col } = h, porCorreo = new Map(), cursosLista = new Set(D.cursos.map((x) => x.curso)), nuevos = new Set();
      filas.slice(i + 1).forEach((r, k) => {
        const correo = String(r[col.correo] || "").trim().toLowerCase();
        if (!correo) return;
        const p = porCorreo.get(correo) || { fila: i + k + 2, correo, nombre: "", cursos: [], asignaturas: {} };
        if (col.nombre !== undefined && r[col.nombre]) p.nombre = r[col.nombre];
        if (col.admin !== undefined && r[col.admin]) p.admin = /^(s|si|sí|x|1|true)$/i.test(r[col.admin]);
        const cu = col.curso !== undefined ? String(r[col.curso] || "").replace(/\s+/g, " ").trim() : "";
        if (cu) {
          if (!p.cursos.includes(cu)) p.cursos.push(cu);
          if (!cursosLista.has(cu)) nuevos.add(cu);
          const as = col.asig !== undefined ? String(r[col.asig] || "").split(/[,;]/).map((x) => x.trim()).filter(Boolean) : [];
          if (as.length) p.asignaturas[cu] = [...new Set([...(p.asignaturas[cu] || []), ...as])];
        }
        porCorreo.set(correo, p);
      });
      const lista = [...porCorreo.values()];
      const j = await pedir("/colegio/profesores/importar", { profesores: lista });
      st.impProf = { ...j, lista, cursosNuevos: [...nuevos] }; pintar();
    });
  }

  /* ---------- Reglamento ---------- */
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
        <textarea id="adFaltasPegar" rows="5" placeholder="L1&#9;leve&#9;Atraso a la sala&#9;Llegar tarde a la sala sin justificación."></textarea>
        <div class="in-fila-botones"><button type="button" class="btn btn--suave" data-a="falta-pegar">Usar lo pegado</button>${D.faltasPropias ? '<button type="button" class="btn-texto" data-a="falta-ejemplo">Volver a las faltas de ejemplo</button>' : ""}</div></section>`;
  }
  function leerFaltas() {
    document.querySelectorAll("[data-f]").forEach((el) => { const f = st.faltas[+el.dataset.i]; if (f) f[el.dataset.f] = el.value; });
  }

  /* ---------- Respaldo ---------- */
  function pintarRespaldo(c) {
    const R = D.respaldo, reg = st.registro;
    c.innerHTML = `<h1 class="in-h1">Respaldo y registro</h1>
      <section class="tarjeta ad-sec"><h2>Copia de todo</h2>
        <p class="in-ayuda">Descarga un archivo con todos los datos del colegio (listas, notas, apoyos, anotaciones, entrevistas, agenda). Incluye datos personales: guárdalo en un lugar seguro.</p>
        <button type="button" class="btn" data-a="respaldo">Descargar copia</button>
        <p class="in-ayuda">Además, el servidor hace una copia automática cada noche (se guardan 30 días) y guarda la versión anterior de cada evaluación, apoyo y entrevista antes de cambiarla (4 meses).${R && R.dia ? ` Última copia automática: ${esc(R.dia)}${R.listo ? "" : " (en curso)"}.` : ""}</p></section>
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
    if (t.dataset && t.dataset.pc !== undefined) { leerEditProf(); pintar(); const el = document.querySelector(`[data-pc="${CSS.escape(t.dataset.pc)}"]`); if (el) el.focus(); }
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-a]");
    if (!b || b.tagName === "SELECT" || ocupado) return;
    const a = b.dataset.a, i = +b.dataset.i;
    if (a === "logo-quitar") { leerFormColegio(); st.logo = ""; D.colegio.logo = ""; pintar(); return; }
    // Cursos
    if (a.startsWith("cur-")) leerCursos();
    if (a === "cur-subir" && i > 0) { const l = st.cursos; [l[i - 1], l[i]] = [l[i], l[i - 1]]; pintar(); return; }
    if (a === "cur-bajar" && i < st.cursos.length - 1) { const l = st.cursos; [l[i + 1], l[i]] = [l[i], l[i + 1]]; pintar(); return; }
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
    if (a === "est-ejemplo") { descargar("estudiantes-ejemplo.csv", "﻿RUT;Nombre;Curso;Correo\n11.111.111-1;Apellido Apellido, Nombres;1° básico A;\n"); return; }
    if (a === "est-cancelar") { st.impEst = null; pintar(); return; }
    if (a === "est-guardar") {
      const I = st.impEst, reemplazar = $("adEstReemplazar").checked;
      if (reemplazar && !confirm("En los cursos del archivo, quien no viene sale de la lista. Sus notas y anotaciones se guardan. ¿Seguir?")) return;
      trabajar(async () => { const j = await pedir("/colegio/estudiantes/importar", { filas: I.datos, guardar: true, reemplazar }); st.impEst = null; st.est = null; await cargar(true); pintar();
        msg(`Listo: ${plural(j.guardados, "estudiante guardado", "estudiantes guardados")}${j.salen ? `; ${plural(j.salen, "salió", "salieron")} de la lista` : ""}.`, "ok"); });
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
      trabajar(async () => { await pedir("/colegio/profesores/guardar", { profesor: { correo: E.correo, nombre: E.nombre, cursos: E.cursos, asignaturas: E.asignaturas, admin: E.admin } });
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
      trabajar(async () => { const j = await pedir("/colegio/profesores/invitar", { correos }); await cargar(true); pintar();
        msg(j.fallidos.length ? `Envié ${j.enviados}; no pude enviar a: ${j.fallidos.join(", ")}.` : `Listo: envié ${plural(j.enviados, "invitación", "invitaciones")}.`, j.fallidos.length ? "error" : "ok"); });
      return;
    }
    if (a === "prof-cancelar-imp") { st.impProf = null; pintar(); return; }
    if (a === "prof-guardar-imp") {
      trabajar(async () => { const j = await pedir("/colegio/profesores/importar", { profesores: st.impProf.lista, guardar: true }); st.impProf = null; await cargar(true); pintar(); msg(`Listo: ${plural(j.guardados, "profesor guardado", "profesores guardados")}.`, "ok"); });
      return;
    }
    // Reglamento
    if (a.startsWith("falta-")) leerFaltas();
    if (a === "falta-agregar") { st.faltas.push({ c: "", g: "leve", corto: "", texto: "" }); pintar(); const l = document.querySelectorAll('[data-f="c"]'); if (l.length) l[l.length - 1].focus(); return; }
    if (a === "falta-quitar") { st.faltas.splice(i, 1); pintar(); return; }
    if (a === "falta-pegar") {
      const g = (v) => { const n = norm(v); return n.startsWith("gravisim") ? "gravisima" : n.startsWith("grave") ? "grave" : n.startsWith("leve") ? "leve" : ""; };
      const l = $("adFaltasPegar").value.split("\n").map((x) => x.split("\t").map((y) => y.trim())).filter((x) => x.length >= 3 && g(x[1]));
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
      trabajar(async () => { const j = await pedir("/colegio/respaldo"); descargar(`respaldo-intranet-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(j, null, 1), "application/json"); st.registro = null; cargarRegistro(); msg("Listo: se descargó la copia. Guárdala en un lugar seguro.", "ok"); });
    }
  });

  /* ---------- Inicio ---------- */
  (async function iniciar() {
    if (!sesion()) { pintarSinSesion(); return; }
    const k = location.hash.slice(1);
    if (TABS.some(([x]) => x === k)) st.tab = k;
    try { await cargar(); }
    catch (e) {
      if (e && e.salir) { pintarSinSesion(); return; }
      $("admin").innerHTML = `<section class="tarjeta"><strong>${e && e.estado === 403 ? "Tu cuenta no tiene permiso de administración." : "No se pudo abrir la administración."}</strong><p>${esc(e && e.estado === 403 ? "Pide a quien administra la intranet de tu colegio que te dé «Administración»." : (e && e.message) || "")}</p><a class="btn btn--suave" href="../intranet/">Volver a la intranet</a></section>`;
      return;
    }
    pintar();
    if (st.tab === "respaldo") cargarRegistro();
  })();
})();
