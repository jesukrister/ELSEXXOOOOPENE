/* ==========================================================
   Banco de materiales: lo que comparten la intranet docente y la administración del colegio
   - Los tipos de material con su color, el peso de los archivos y la tarjeta de filtros.
   - El panel de UTP y dirección: todo lo que se ha subido (con filtros y descarga), cuánto ha subido cada profesor
     (también los que llevan 0) y esconder o borrar un material.
   Aquí solo se dibuja: el servidor revisa en cada paso quién es y qué puede hacer.
   ========================================================== */
(function () {
  "use strict";
  const TIPOS = { guia: "Guía", lectura: "Lectura", presentacion: "Presentación", video: "Video", ejercicios: "Ejercicios", resumen: "Resumen", otro: "Otro" };
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const fecha = (t) => { const d = new Date(t); return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`; };
  // «195 KB», «3,4 MB»
  const peso = (b) => (b >= 1048576 ? String(Math.round(b / 104857.6) / 10).replace(".", ",") + " MB" : Math.max(1, Math.round((b || 0) / 1024)) + " KB");
  const quePesa = (m) => `${String(m.ext || "").toUpperCase()}, ${peso(m.bytes)}`;
  const chip = (clase, texto) => `<span class="mat-chip mat-chip--${clase}">${esc(texto)}</span>`;
  const chipTipo = (t) => chip(TIPOS[t] ? t : "otro", TIPOS[t] || TIPOS.otro);
  // Muchos cursos se resumen: «Todos los cursos», o los primeros y cuántos más
  const cursosTxt = (l, total) => (l.length > 3 && l.length === total ? "Todos los cursos" : l.length > 6 ? `${l.slice(0, 5).join(", ")} y ${l.length - 5} más` : l.join(", "));
  // «Descargar (PDF, 195 KB)» o «Abrir enlace». a: el atributo con que cada pantalla reconoce sus botones · corto: para las tablas
  const boton = (m, a, corto) => { const c = `btn btn--chico${corto ? " btn--suave" : ""}`;
    return m.enlace ? `<a class="${c}" href="${esc(/^https:\/\//.test(m.enlace) ? m.enlace : "#")}" target="_blank" rel="noopener noreferrer">Abrir enlace<span class="in-oculto"> de ${esc(m.titulo)} (otra pantalla)</span></a>`
      : `<button type="button" class="${c}" ${a} data-id="${esc(m.id)}">Descargar${corto ? "" : ` <small>(${esc(quePesa(m))})</small>`}<span class="in-oculto"> ${esc(m.titulo)}</span></button>`; };
  const select = (nombre, etiqueta, opciones, valor, todos) => {
    const l = valor && !opciones.some(([k]) => k === valor) ? [...opciones, [valor, valor]] : opciones;
    return `<label class="campo"><span>${esc(etiqueta)}</span><select data-mf="${nombre}"><option value="">${esc(todos)}</option>${l.map(([k, t]) => `<option value="${esc(k)}"${k === valor ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  };
  const iguales = (l) => l.map((x) => [x, x]);
  // Buscar y las listas para elegir. mas: las que agrega el panel (profesor y qué mostrar)
  const filtros = (q, cursos, asignaturas, mas) => `<div class="tarjeta mat-filtros${mas ? " mat-filtros--panel" : ""}" role="search">
      <label class="campo mat-filtros__buscar"><span>Buscar</span><input type="search" data-mf="buscar" value="${esc(q.buscar)}" placeholder="Título, tema, profesor…" autocomplete="off" maxlength="120"></label>
      ${select("curso", "Curso", iguales(cursos), q.curso, "Todos")}${select("asignatura", "Asignatura", iguales(asignaturas), q.asignatura, "Todas")}${select("tipo", "Tipo", Object.entries(TIPOS), q.tipo, "Todos")}${mas || ""}
    </div>`;
  const conFiltros = (q) => Object.values(q).some(Boolean);

  /* ---------- Panel de UTP y dirección ----------
     pedir(ruta, datos): habla con el servidor · cursos(): los del colegio · fallo(e): si el error es de la sesión, lo resuelve
     la página y devuelve true. Se vuelve a montar cada vez que la página se dibuja; los filtros y lo que ya se cargó se
     conservan. Los avisos salen abajo, a la vista, sin mover la lista. */
  function panel({ pedir, cursos, fallo }) {
    const q = { buscar: "", curso: "", asignatura: "", tipo: "", profesor: "", ver: "" };
    let raiz = null, caja = null, D = null, lista = [], error = "", turno = 0, pestana = "todos", seguro = "", reloj = 0, ocupado = false;
    const zona = () => raiz && raiz.querySelector("[data-mp-zona]");
    let quita = 0;
    function avisar(texto, tipo) {
      const a = raiz && raiz.querySelector(".mat-aviso"); if (!a) return;
      clearTimeout(quita); a.innerHTML = texto ? `<p class="insp__msg insp__msg--${tipo}">${esc(texto)}</p>` : "";
      if (texto && tipo === "ok") quita = setTimeout(() => { a.innerHTML = ""; }, 7000);
    }

    async function cargar(mas) {
      const n = ++turno;
      try {
        const j = await pedir("/panel/materiales", { ...q, pagina: mas && D ? D.pagina + 1 : 0 });
        if (n !== turno) return false;
        lista = mas ? [...lista, ...j.materiales.filter((x) => !lista.some((y) => y.id === x.id))] : j.materiales;
        D = j; error = "";
      } catch (e) {
        if (n !== turno || (fallo && fallo(e))) return false;
        error = /^(Failed to fetch|Load failed)$|NetworkError/.test((e && e.message) || "") ? "Sin conexión. Inténtalo cuando tengas internet." : (e && e.message) || "Algo falló.";
      }
      return true;
    }
    const total = () => cursos().length;

    /* Todos los materiales */
    const fila = (m) => `<tr class="mat-fila${m.oculto ? " is-oculto" : ""}">
        <td data-l=""><p class="mat-chips">${chipTipo(m.tipo)}${m.soloProfes ? chip("profes", "Solo profesores") : ""}${m.oculto ? chip("oculto", "Escondido") : ""}</p><strong>${esc(m.titulo)}</strong>${m.descripcion ? `<small class="mat-desc">${esc(m.descripcion)}</small>` : ""}<small>${m.enlace ? "Enlace" : esc(quePesa(m))}</small>${m.oculto && m.ocultoPor ? `<small>Lo escondió ${esc(m.ocultoPor)}.</small>` : ""}</td>
        <td data-l="Asignatura y cursos"><strong>${esc(m.asignatura)}</strong><small title="${esc(m.cursos.join(", "))}">${esc(cursosTxt(m.cursos, total()))}</small></td>
        <td data-l="Quién lo subió">${esc(m.autor || m.correo)}<small>${esc(fecha(m.t))}</small></td>
        <td data-l="Abierto en la app">${m.soloProfes ? '<span class="in-suave">No lo ven</span>' : plural(m.vistas, "vez", "veces")}</td>
        <td data-l=""><div class="mat-acc__b">${seguro === m.id
          ? `<span class="in-pl-seguro">¿Borrar este material?${m.enlace ? "" : " El archivo se va a la papelera del Google Drive."}<button type="button" class="btn btn--peligro btn--chico" data-mp="borrar-si" data-id="${esc(m.id)}">Borrar</button><button type="button" class="btn-texto" data-mp="borrar-no">No</button></span>`
          : `${boton(m, 'data-mp="bajar"', true)}<span class="mat-acc__s"><button type="button" class="btn-texto" data-mp="ocultar" data-id="${esc(m.id)}">${m.oculto ? "Mostrar" : "Esconder"}<span class="in-oculto"> ${esc(m.titulo)}</span></button><button type="button" class="btn-texto in-texto-suave" data-mp="borrar" data-id="${esc(m.id)}">Borrar<span class="in-oculto"> ${esc(m.titulo)}</span></button></span>`}</div></td></tr>`;
    const htmlLista = () => (error ? `<div class="tarjeta"><strong>No se pudieron cargar los materiales.</strong><p>${esc(error)}</p><button type="button" class="btn btn--suave btn--chico" data-mp="recargar">Reintentar</button></div>`
      : !D.todo ? '<p class="vacio">Aún no hay materiales en el banco.</p>'
      : `<p class="mat-cuantos" role="status">${plural(D.total, "material", "materiales")}${conFiltros(q) ? ` de ${D.todo} · <button type="button" class="btn-texto" data-mp="limpiar">Quitar los filtros</button>` : ""}</p>`
        + (lista.length ? `<div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas mat-tabla"><thead><tr><th scope="col">Material</th><th scope="col">Asignatura y cursos</th><th scope="col">Quién lo subió</th><th scope="col">Abierto en la app</th><th scope="col"><span class="in-oculto">Acciones</span></th></tr></thead><tbody>${lista.map(fila).join("")}</tbody></table></div>`
          : '<p class="vacio">No hay materiales con esos filtros.</p>')
        + (D.mas ? '<button type="button" class="btn btn--suave mat-mas" data-mp="mas">Ver más</button>' : ""));

    /* Por profesor: primero los que más han subido este año; al final, los que llevan 0 */
    function htmlProfes() {
      const l = [...D.profesores].sort((a, b) => b.este - a.este || b.n - a.n || a.nombre.localeCompare(b.nombre, "es")), hoy = l.filter((p) => !p.salio), cero = hoy.filter((p) => !p.este).length;
      if (!l.length) return '<p class="vacio">Aún no hay profesores en la lista del colegio.</p>';
      return `<p class="mat-cuantos">Este año ${hoy.length - cero === 1 ? "ha subido materiales" : "han subido materiales"} <strong>${hoy.length - cero} de ${plural(hoy.length, "profesor", "profesores")}</strong>${cero ? ` y ${cero === 1 ? "uno lleva" : cero + " llevan"} 0` : ""}. Toca un nombre para ver lo suyo.</p>
        <div class="in-tabla-marco"><table class="in-tabla in-tabla--cartas mat-tabla-p"><thead><tr><th scope="col">Profesor/a</th><th scope="col">Este año (${esc(D.anio)})</th><th scope="col">En total</th><th scope="col">Último</th><th scope="col">Abiertos en la app</th></tr></thead>
          <tbody>${l.map((p) => `<tr><td data-l="Profesor/a">${p.n ? `<button type="button" class="btn-texto" data-mp="de" data-c="${esc(p.correo)}">${esc(p.nombre)}</button>` : `<strong>${esc(p.nombre)}</strong>`}${p.salio ? "<small>Ya no está en la lista del colegio</small>" : ""}</td>
            <td data-l="Este año (${esc(D.anio)})">${p.este ? `<strong>${p.este}</strong>` : '<span class="mat-cero">0</span>'}</td><td data-l="En total">${p.n}</td><td data-l="Último">${p.ultimo ? esc(fecha(p.ultimo)) : '<span class="in-suave">Nunca</span>'}</td><td data-l="Abiertos en la app">${plural(p.vistas, "vez", "veces")}</td></tr>`).join("")}</tbody></table></div>`;
    }

    function dibujar() {
      if (!caja) return;
      if (!D) { caja.innerHTML = error ? htmlLista() : '<p class="vacio">Cargando…</p>'; return; }
      const pes = (k, t, n) => `<button type="button" role="tab" aria-selected="${pestana === k}" data-mp="ver" data-v="${k}">${t}${n == null ? "" : ` <span class="in-tab-n">${n}</span>`}</button>`;
      caja.innerHTML = `<div class="mc__pestanas mat-pestanas" role="tablist" aria-label="Qué ver">${pes("todos", "Todos los materiales", D.todo)}${pes("profes", "Por profesor")}</div>`
        + (pestana === "profes" ? htmlProfes()
          : !D.todo ? `<div data-mp-zona class="mat-zona">${htmlLista()}</div>`
          : filtros(q, cursos(), D.asignaturas, select("profesor", "Profesor/a", D.profesores.filter((p) => p.n || p.correo === q.profesor).sort((a, b) => a.nombre.localeCompare(b.nombre, "es")).map((p) => [p.correo, `${p.nombre} (${p.n})`]), q.profesor, "Todos")
            + select("ver", "Mostrar", [["profes", "Solo para profesores"], ["ocultos", "Escondidos"]], q.ver, "Todo")) + `<div data-mp-zona class="mat-zona">${htmlLista()}</div>`);
    }
    // Al filtrar se cambia solo la lista: así no se pierde lo que se está escribiendo
    async function filtrar() { if (await cargar()) { const z = zona(); if (z && D) z.innerHTML = htmlLista(); else dibujar(); } }
    async function hacer(fn) {
      if (ocupado) return;
      ocupado = true; avisar(""); const b = raiz ? [...raiz.querySelectorAll("button:not([disabled])")] : [];
      b.forEach((x) => { x.disabled = true; });
      try { await fn(); } catch (e) { if (!(fallo && fallo(e))) avisar((e && e.message) || "Algo falló. Inténtalo de nuevo.", "error"); }
      finally { ocupado = false; b.forEach((x) => { x.disabled = false; }); }
    }
    function tocar(e) {
      const b = e.target.closest("[data-mp]"); if (!b || ocupado) return;
      const a = b.dataset.mp, m = lista.find((x) => x.id === b.dataset.id);
      const pintarZona = () => { const z = zona(); if (z) z.innerHTML = htmlLista(); };
      if (a === "ver") { pestana = b.dataset.v; seguro = ""; dibujar(); const p = raiz.querySelector('[role=tab][aria-selected="true"]'); if (p) p.focus(); return; }
      if (a === "recargar") { error = ""; if (!D) dibujar(); hacer(async () => { await cargar(); dibujar(); }); return; }
      if (a === "limpiar") { Object.keys(q).forEach((k) => { q[k] = ""; }); hacer(async () => { await cargar(); dibujar(); }); return; }
      if (a === "de") { Object.keys(q).forEach((k) => { q[k] = ""; }); q.profesor = b.dataset.c; pestana = "todos"; hacer(async () => { await cargar(); dibujar(); }); return; }
      if (a === "mas") { hacer(async () => { await cargar(true); pintarZona(); }); return; }
      if (a === "borrar") { seguro = b.dataset.id; pintarZona(); const s = raiz.querySelector('[data-mp="borrar-si"]'); if (s) s.focus(); return; }
      if (a === "borrar-no") { seguro = ""; pintarZona(); return; }
      if (!m) return;
      if (a === "bajar") { hacer(async () => { location.href = (await pedir("/panel/materiales/archivo", { id: m.id })).url; }); return; }
      if (a === "ocultar") { hacer(async () => {
        const ocultar = !m.oculto; await pedir("/panel/materiales/ocultar", { id: m.id, ocultar }); await cargar(); dibujar();
        avisar(ocultar ? `Listo: «${m.titulo}» quedó escondido. Solo lo ven quien lo subió y el equipo directivo.` : `Listo: «${m.titulo}» está a la vista de nuevo.`, "ok"); }); return; }
      if (a === "borrar-si") hacer(async () => { await pedir("/panel/materiales/borrar", { id: m.id }); seguro = ""; await cargar(); dibujar(); avisar(`Listo: se borró «${m.titulo}»${m.enlace ? "" : " y su archivo"}.`, "ok"); });
    }
    function cambiar(e) {
      const k = e.target && e.target.dataset && e.target.dataset.mf; if (!k || (e.type === "input" && k !== "buscar") || q[k] === e.target.value) return;
      q[k] = e.target.value; seguro = ""; clearTimeout(reloj);
      if (e.type === "input") reloj = setTimeout(filtrar, 300); else filtrar();
    }
    return {
      montar(el) {
        raiz = el; el.innerHTML = '<div class="mat-panel" data-mp-caja></div><div class="mat-aviso" aria-live="polite"></div>'; caja = el.firstChild;
        ["input", "change"].forEach((t) => el.addEventListener(t, cambiar)); el.addEventListener("click", tocar);
        dibujar();
        if (!D && !error) cargar().then((ok) => { if (ok) dibujar(); });
      },
      // Al volver a entrar a la página se pide de nuevo (otra persona pudo subir algo)
      refrescar() { if (D || error) cargar().then((ok) => { if (ok) dibujar(); }); },
      activo: () => (D ? D.activo : null),
    };
  }

  window.MATERIALES = { TIPOS, peso, quePesa, chip, chipTipo, cursosTxt, boton, filtros, conFiltros, panel };
})();
