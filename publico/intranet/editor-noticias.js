/* ==========================================================
   Noticias con diseño: las pantallas de la intranet
   - Lista: lo que está por revisar (dirección), las mías y las publicadas.
   - Editor: se elige uno de los diez diseños viendo el propio texto en cada uno, se escribe y la vista previa cambia al
     instante, en los cuatro tamaños. Si lleva foto, se marca qué parte no puede quedar cortada y quién aparece.
   - Una noticia: cómo quedó, qué le falta y qué se puede hacer con ella: enviar, devolver, publicar, retirar, descargar.
   El dibujo lo hace base/noticias.js. Aquí se muestra y se pide: el servidor revisa en cada paso quién es, qué puede hacer y
   si la noticia se puede publicar. Las fotos se achican en este equipo antes de salir, y así pierden los datos del celular
   (como el lugar donde se tomaron).
   ========================================================== */
(function () {
  "use strict";
  const N = window.NOTICIAS, FOTO_MAX = 4 * 1024 * 1024, LADO = 2200;
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const listaY = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " y " + l[l.length - 1] : l[0] || "");
  const fecha = (t) => { const d = new Date(t); return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`; };
  const fechaCorta = (t) => { const d = new Date(t); return `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}${d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`}`; };
  const cursosTxt = (l) => (!l.length ? "Todo el colegio" : l.length > 5 ? `${l.slice(0, 4).join(", ")} y ${l.length - 4} más` : listaY(l));
  const crea = (t, p) => Object.assign(document.createElement(t), p);
  const dpr = () => Math.min(2.5, window.devicePixelRatio || 1);
  const ESTADO = { borrador: "Borrador", propuesta: "Por revisar", devuelta: "Devuelta", publicada: "Publicada", retirada: "Retirada" };
  const chip = (e) => `<span class="mat-chip not-chip--${e}">${ESTADO[e] || ""}</span>`;

  /* ---------- Lo que se escribe ----------
     op: opcional · area: casilla de varias líneas · ej: el ejemplo · falta: cómo se nombra si no está */
  const CAMPOS = {
    etiqueta: { n: "Tema", op: 1, max: 34, ej: "Matrícula 2027" }, titulo: { n: "Título", max: 110, area: 2, ej: "La matrícula abre el lunes 4 de enero", falta: "el título" }, bajada: { n: "Texto", op: 1, max: 220, area: 3, ej: "Una o dos frases con lo que hay que saber." },
    numero: { n: "Número", max: 9, ej: "94 %", falta: "el número" }, frase: { n: "Frase", max: 200, area: 3, ej: "Cuando entienden para qué sirve, son ellos los que piden otro ejercicio.", ayuda: "Sin comillas: las pone el diseño.", falta: "la frase" },
    autor: { n: "Quién lo dijo", max: 40, ej: "Nombre y apellido", falta: "quién lo dijo" }, cargo: { n: "Cargo o curso", op: 1, max: 44, ej: "Docente de Matemática" }, dia: { n: "Día", tipo: "date", falta: "el día" }, hora: { n: "Hora", op: 1, max: 14, ej: "19:00" }, lugar: { n: "Lugar", op: 1, max: 48, ej: "Gimnasio del colegio" },
    filas: { n: "Datos", max: 420, area: 6, ej: "Cuándo: viernes 23 de abril\nSalida: 08:30, desde la entrada\nLlevar: colación y agua", ayuda: "Uno por línea y con dos puntos. Hasta siete.", falta: "los datos" }, nombre: { n: "Nombre", max: 44, ej: "Nombre y apellido", falta: "el nombre" }, curso: { n: "Curso", op: 1, max: 30, ej: "8° básico B" },
    nivel: { n: "Tipo de aviso", elige: { info: "Información", cambio: "Cambio de horario", urgente: "Urgente" } }, vence: { n: "Hasta cuándo vale", op: 1, max: 48, ej: "Vale solo para el martes 18 de mayo" },
    cabecera: { n: "Nombre del diario", op: 1, max: 26, ej: "Noticias" }, otras: { n: "Otras noticias", op: 1, max: 260, area: 3, ej: "La biblioteca abre también en los recreos", ayuda: "Hasta tres, una por línea." },
  };
  // Lo que en algunos diseños se llama de otra forma
  const PROPIO = {
    dato: { etiqueta: { ej: "Asistencia de noviembre" }, titulo: { n: "Qué quiere decir el número", ej: "El mes con más asistencia del año", falta: "qué quiere decir" } },
    felicita: { etiqueta: { n: "Encabezado", ej: "Felicitaciones" }, titulo: { n: "Por qué se felicita", ej: "Primer lugar en la olimpiada regional de matemática", falta: "por qué se felicita" } },
    fecha: { titulo: { ej: "Primera reunión de apoderados" } }, ficha: { etiqueta: { ej: "Salida pedagógica" }, titulo: { ej: "5° básico va al museo" } }, aviso: { titulo: { ej: "Mañana la salida es a las 12:30" } }, foto: { etiqueta: { ej: "Ciencias" }, titulo: { ej: "Un filtro de agua hecho en clases ganó la feria comunal" } },
    galeria: { titulo: { ej: "Una semana llena de vida" } }, diario: { titulo: { n: "Noticia principal", ej: "El huerto del colegio dio sus primeras lechugas", falta: "la noticia principal" } },
  };
  const campoDe = (dis, k) => ({ ...CAMPOS[k], ...((PROPIO[dis] || {})[k] || {}) });
  const JUNTOS = [["autor", "cargo"], ["dia", "hora"], ["nombre", "curso"]];
  // Lo que se ve en la vista previa mientras falta lo obligatorio (nunca se guarda)
  const HUECO = { titulo: "Escribe aquí el título", numero: "100", frase: "Aquí va la frase", autor: "Quién lo dijo", nombre: "Nombre y apellido", filas: "Cuándo: día y hora\nDónde: el lugar\nLlevar: lo necesario" }, HUECO_DE = { felicita: { titulo: "Por qué se felicita" }, dato: { titulo: "Qué quiere decir" } };

  /* ---------- Fotos e imágenes ---------- */
  const leer = (f) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => mal(new Error("archivo")); r.readAsDataURL(f); });
  function reducir(i, max) {
    const w = i.naturalWidth || i.width, h = i.naturalHeight || i.height, s = Math.min(1, max / Math.max(w, h)), c = crea("canvas", { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) }), x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = "high"; x.drawImage(i, 0, 0, c.width, c.height); return c;
  }
  const aBlob = (c, tipo, q) => new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo armar la imagen en este equipo. Cierra otras pestañas e inténtalo de nuevo."))), tipo, q));
  // Un JPG de hasta 4 MB: si pesa más, se le baja un poco la calidad
  async function aJpg(c, q) { for (;;) { const b = await aBlob(c, "image/jpeg", q); if (b.size <= FOTO_MAX || q < .45) return b; q -= .1; } }
  async function traerFoto(a) {
    let i = null; try { i = await N.cargarImagen(await leer(a)); } catch (e) { /* no se pudo abrir */ }
    if (!i || !i.naturalWidth) throw new Error(/hei[cf]/i.test(`${a.type} ${a.name}`) ? "Este navegador no abre fotos HEIC (las de algunos iPhone). Guárdala como JPG y elígela de nuevo." : "No pude abrir esa foto. Prueba con una JPG o PNG.");
    const img = reducir(i, LADO); return { id: "", img, chica: reducir(img, 700), mini: reducir(img, 360).toDataURL("image/jpeg", .8), blob: await aJpg(img, .88), ancho: img.width, alto: img.height };
  }

  /* ---------- Descargas: PNG o JPG, el afiche en PDF tamaño carta y los cuatro juntos en un .zip ---------- */
  const bytes = (t) => new TextEncoder().encode(t);
  function pdfCarta(jpg, w, h) {
    const partes = [], donde = []; let n = 0;
    const pon = (x) => { const b = typeof x === "string" ? bytes(x) : x; partes.push(b); n += b.length; }, obj = (i, cab, flujo) => { donde[i] = n; pon(`${i} 0 obj\n${cab}\n`); if (flujo) { pon("stream\n"); pon(flujo); pon("\nendstream\n"); } pon("endobj\n"); };
    const dib = bytes("q 612 0 0 792 0 0 cm /I Do Q"); pon("%PDF-1.4\n"); obj(1, "<</Type/Catalog/Pages 2 0 R>>"); obj(2, "<</Type/Pages/Kids[3 0 R]/Count 1>>"); obj(3, "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>");
    obj(4, `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>`, jpg); obj(5, `<</Length ${dib.length}>>`, dib);
    const xref = n; pon("xref\n0 6\n0000000000 65535 f \n" + [1, 2, 3, 4, 5].map((i) => String(donde[i]).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(partes, { type: "application/pdf" });
  }
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  // Un .zip sin comprimir (las imágenes ya vienen comprimidas)
  function zip(archivos) {
    const partes = [], indice = [], f = new Date(), dd = ((f.getFullYear() - 1980) << 9) | ((f.getMonth() + 1) << 5) | f.getDate(), hh = (f.getHours() << 11) | (f.getMinutes() << 5); let pos = 0, ti = 0;
    for (const a of archivos) {
      const nom = bytes(a.nombre); let c = 0xFFFFFFFF; for (const b of a.datos) c = CRC[(c ^ b) & 255] ^ (c >>> 8); c = (c ^ 0xFFFFFFFF) >>> 0;
      const cab = (central) => { const v = new DataView(new ArrayBuffer(central ? 46 : 30)); let o = 0; const p2 = (x) => { v.setUint16(o, x, true); o += 2; }, p4 = (x) => { v.setUint32(o, x, true); o += 4; };
        p4(central ? 0x02014b50 : 0x04034b50); if (central) p2(20); [20, 0x800, 0, hh, dd].forEach(p2); [c, a.datos.length, a.datos.length].forEach(p4); p2(nom.length); p2(0); if (central) { [0, 0, 0].forEach(p2); p4(0); p4(pos); } return new Uint8Array(v.buffer); };
      const ind = cab(true), loc = cab(false); indice.push(ind, nom); ti += ind.length + nom.length; partes.push(loc, nom, a.datos); pos += loc.length + nom.length + a.datos.length;
    }
    const v = new DataView(new ArrayBuffer(22)); v.setUint32(0, 0x06054b50, true); v.setUint16(8, archivos.length, true); v.setUint16(10, archivos.length, true); v.setUint32(12, ti, true); v.setUint32(16, pos, true);
    return new Blob([...partes, ...indice, new Uint8Array(v.buffer)], { type: "application/zip" });
  }
  const SALE = { post: "publicacion", historia: "historia", web: "web", carta: "afiche" }, corto = (t) => { const s = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); return s.length > 40 ? s.slice(0, 41).replace(/-[^-]*$/, "").slice(0, 40) : s; };
  function bajar(nombre, blob) { const a = crea("a", { href: URL.createObjectURL(blob), download: nombre }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); }

  /* ---------- Las pantallas ----------
     h: lo que pone la página. pedir(ruta, datos) y subir(boleto, blob, avance): hablan con el servidor · fallo(e): si el error es de
     la sesión, lo resuelve la página y devuelve true · colegio(): nombre, color y logo · cursos(): los del colegio, en orden ·
     lugar(): { k, m } de la dirección · ir(k, m, reemplaza) · contar(n): cuántas hay por revisar, para el menú · base: el sitio */
  function crear(h) {
    const S = { D: null, lista: [], trae: false, error: "", una: null, E: null, fmt: "post", espera: null, seguro: "", pub: null, gente: {} };
    let raiz = null, caja = null, col = null, letras = false, partida = null, turno = 0, ocupado = false, aviso = null, relojAviso = 0, relojTira = 0, relojVista = 0, relojCorte = 0, tanda = 0, mira = null, ve = null;
    const uno = (s) => (caja ? caja.querySelector(s) : null);
    const lugar = () => { const { k, m } = h.lugar(); return k === "nueva" ? { p: "editor", id: "" } : k ? { p: m === "editar" ? "editor" : "una", id: k } : { p: "lista", ver: ["mias", "publicadas", "revisar"].includes(m) ? m : "" }; };
    const sinRed = (e) => /^(Failed to fetch|Load failed)$|NetworkError/.test((e && e.message) || "");
    const textoDe = (e) => (sinRed(e) ? "Sin conexión. Inténtalo cuando tengas internet." : (e && e.message) || "Algo falló. Inténtalo de nuevo.");

    /* Avisos: salen abajo, a la vista, y siguen ahí al pasar a otra pantalla de noticias */
    function ponerAviso() { const a = raiz && raiz.querySelector(".mat-aviso"); if (a) a.innerHTML = aviso ? `<p class="insp__msg insp__msg--${aviso.tipo}">${esc(aviso.texto)}</p>` : ""; }
    function avisar(texto, tipo) { clearTimeout(relojAviso); aviso = texto ? { texto, tipo: tipo || "error" } : null; ponerAviso(); if (texto && tipo === "ok") relojAviso = setTimeout(() => { aviso = null; ponerAviso(); }, 8000); }
    const avance = (t) => { const a = uno("[data-n-avance]"); if (a) { a.textContent = t || ""; a.hidden = !t; } };
    async function hacer(fn) {
      if (ocupado) return;
      ocupado = true; avisar(""); const b = raiz ? [...raiz.querySelectorAll("button:not([disabled])")] : []; b.forEach((x) => { x.disabled = true; });
      try { await fn(); }
      catch (e) {
        if (!(h.fallo && h.fallo(e))) {
          if (e && e.datos && e.datos.cambio) await cambiada(e); else avisar(textoDe(e));
        }
      } finally { ocupado = false; b.forEach((x) => { x.disabled = false; }); avance(""); }
    }
    // Alguien la cambió mientras estaba abierta: se muestra lo último; en el editor no se pierde lo escrito
    async function cambiada(e) {
      const w = lugar(); let j = null; try { j = (await h.pedir("/curso/noticias/una", { id: w.id })).noticia; } catch (x) { /* ya no está */ }
      if (w.p === "editor" && S.E && j) { S.E.t = j.t; S.E.estado = j.estado; avisar("Alguien cambió esta noticia mientras la escribías. Si guardas de nuevo, queda lo tuyo; para ver lo último, sal sin guardar."); return; }
      if (j) { ponerUna(j); prepararPub(); dibujar(); }
      avisar(textoDe(e));
    }

    // Las letras y el logo se cargan una vez
    const alistar = () => (partida = partida || Promise.all([N.cargarLetras(true), N.colegio(h.colegio())]).then(([l, c]) => { letras = l; col = c; if (!l) partida = null; }));

    /* ---------- Traer ---------- */
    async function cargar(mas) {
      const n = ++turno, w = lugar(), ver = w.ver || (S.D && !S.D.directiva ? "mias" : "revisar");
      try {
        const j = await h.pedir("/curso/noticias", { ver, pagina: mas && S.D ? S.D.pagina + 1 : 0 });
        if (n !== turno) return;
        S.lista = mas ? [...S.lista, ...j.noticias.filter((x) => !S.lista.some((y) => y.id === x.id))] : j.noticias; S.D = j; S.error = ""; h.contar(j.n);
      } catch (e) { if (n === turno && !(h.fallo && h.fallo(e))) S.error = textoDe(e); }
    }
    function ponerUna(j) {
      const antes = S.una, otra = !antes || antes.id !== j.id || antes.estado !== j.estado, l = j.fotos || [];
      if (antes) l.forEach((f) => { const v = (antes.fotos || []).find((x) => x.id === f.id); if (v && v.img) Object.assign(f, { img: v.img, chica: v.chica }); });
      S.una = j; S.error = ""; if (otra) prepararPub(); if (j.mia || (S.D && S.D.directiva)) bajarFotos(l).then(previa);
    }
    async function cargarUna(id) {
      try { ponerUna((await h.pedir("/curso/noticias/una", { id })).noticia); }
      catch (e) { if (!(h.fallo && h.fallo(e))) { S.una = null; S.error = textoDe(e); } }
    }
    // Dónde se publica: lo que propone la pantalla. Una noticia para algunos cursos no va de partida en la página pública
    function prepararPub() { const n = S.una; S.pub = n && { app: n.publicada ? n.app : true, web: n.publicada ? n.web : !n.cursos.length, avisar: !n.publicada }; }

    /* ---------- El editor: qué hay adentro ---------- */
    const nuevoE = (x) => ({ id: "", t: 0, estado: "borrador", mia: true, autor: "", diseno: "titular", datos: { nivel: "info" }, texto: "", cursos: [], para: "todos", fotos: [], quien: "", personas: {}, ajenos: 0, otros: false, curso: "", sucia: false, k: "", ...x });
    const fotosDe = (E) => E.fotos.slice(0, N.DISENOS[E.diseno].fotos || 0);
    const marcados = (E) => Object.entries(E.personas).flatMap(([curso, m]) => Object.entries(m).map(([id, p]) => ({ ...p, id, curso })));
    async function desdeServidor(id) {
      const n = (await h.pedir("/curso/noticias/una", { id })).noticia, personas = {};
      (n.personas || []).filter((p) => p.curso).forEach((p) => { (personas[p.curso] = personas[p.curso] || {})[p.id] = p; });
      const viejos = (n.personas || []).filter((p) => !p.curso);
      return nuevoE({ id: n.id, t: n.t, estado: n.estado, mia: n.mia, autor: n.autor, diseno: n.diseno, datos: { nivel: "info", ...n.datos }, texto: n.texto, cursos: n.cursos, para: n.cursos.length ? "cursos" : "todos", personas, ajenos: (n.ajenos || 0) + viejos.length,
        otros: !!n.otros, quien: n.sinEst ? "no" : (n.personas || []).length || n.ajenos || n.otros ? "si" : "", comentario: n.comentario, reviso: n.reviso, fotos: (n.fotos || []).map((f) => ({ ...f, mini: h.base + f.url })) });
    }
    // Las fotos que ya estaban guardadas se bajan una vez. Para la lista basta una copia chica
    const bajarFotos = (l, chicas) => Promise.all(l.filter((f) => f.url && !f.img && !(chicas && f.chica)).map(async (f) => { const i = await N.cargarImagen(h.base + f.url).catch(() => null); if (!i) return; f.chica = f.chica || reducir(i, 700); if (!chicas) f.img = i; }));
    async function abrirEditor(id) {
      const esp = S.espera && (S.espera.x.id || "") === id ? S.espera : null; S.espera = null; let E = null, dice = null;
      if (S.E && S.E.id === id && !esp) return;
      if (id) {
        try { E = await desdeServidor(id); }
        catch (e) { if (!esp || (e && (e.salir || e.apagada)) || sinRed(e)) throw e; dice = ["Recuperada. Esa noticia ya no está: al guardar, queda como una nueva.", "error"]; h.ir("nueva", "", true); }
      }
      E = E || nuevoE();
      if (esp) {
        const { id: _, t, gente, fotosNuevas, ...x } = esp.x; Object.assign(E, x, { datos: { nivel: "info", ...x.datos }, k: esp.k || "", sucia: true });
        for (const [c, l] of Object.entries(gente || {})) {
          const hay = await h.pedir("/curso/noticias/curso", { curso: c }).then((j) => j.estudiantes, () => []), m = Object.fromEntries(hay.filter((p) => l.includes(p.id)).map((p) => [p.id, p]));
          if (Object.keys(m).length) E.personas[c] = m; else if (hay.length) delete E.personas[c];
        }
        if (esp.k && !dice) dice = [`Recuperada.${fotosNuevas ? " Elige de nuevo las fotos." : ""} ${E.id && t !== E.t ? "Ojo: alguien la cambió después de que escribiste esto. " : ""}Revisa y guarda.`, E.id && t !== E.t ? "error" : "ok"];
      }
      S.E = E; S.gente = {}; if (dice) avisar(...dice);
      bajarFotos(E.fotos).then(() => { if (S.E === E) { previa(); tira(true); } });
    }
    const tocada = () => { if (S.E) S.E.sucia = true; };
    const vacia = (E) => !E.texto.trim() && !E.fotos.length && Object.entries(E.datos).every(([k, v]) => ["nivel", "enc", "fx", "fy"].includes(k) || !String(v || "").trim());
    // Lo mismo que revisa el servidor antes de enviarla o publicarla, dicho junto al botón. campo: adónde ir
    function faltan(E) {
      const d = N.DISENOS[E.diseno], l = [], f = d.pide.filter((k) => !String(E.datos[k] || "").trim());
      if (f.length) l.push({ campo: f[0], t: `Falta ${listaY(f.map((k) => campoDe(E.diseno, k).falta))}.` });
      if (E.para === "cursos" && !E.cursos.length) l.push({ campo: "cursos", t: "Elige los cursos, o marca «Todo el colegio»." });
      if (!d.fotos) return l;
      const m = marcados(E), sin = m.filter((p) => !p.si);
      if (fotosDe(E).length < Math.min(2, d.fotos)) l.push({ campo: "foto", t: d.fotos > 1 ? "La galería necesita al menos dos fotos." : "Falta la foto." });
      else if (!E.quien) l.push({ campo: "quien", t: "Falta decir si aparecen estudiantes en la foto." });
      else if (E.quien === "si" && !m.length && !E.ajenos && !E.otros) l.push({ campo: "quien", t: "Falta marcar quién aparece en la foto." });
      else if (E.quien === "si" && sin.length) l.push({ campo: "quien", t: `${listaY(sin.map((p) => p.corto || p.nombre))} no ${sin.length === 1 ? "tiene" : "tienen"} autorización de imagen. Usa otra foto o pide que la administración del colegio la anote.` });
      return l;
    }

    /* ---------- Dibujar los diseños ---------- */
    function datosPara(dis, x, fotos, chica) {
      const d = { ...x }, D = N.DISENOS[dis], im = (f) => f && ((chica && f.chica) || f.img);
      D.pide.forEach((k) => { if (!String(d[k] || "").trim()) d[k] = (HUECO_DE[dis] || {})[k] || HUECO[k] || ""; });
      if (D.fotos === 1) d.foto = im(fotos[0]); else if (D.fotos) d.fotos = fotos.slice(0, 4).map(im); return d;
    }
    // La portada de diario lleva fecha: una vez publicada, la de ese día (también si se descarga después)
    const conFecha = (n) => (n.publicada ? { ...n.datos, hoy: N.hoyIso(n.publicada) } : n.datos);
    // La noticia que se está mirando: la del editor o la abierta
    const actual = () => (lugar().p === "editor" ? S.E : S.una);
    function pintarPrevia() {
      const hoja = uno(".not-hoja"), n = actual(), c = hoja && hoja.querySelector("canvas"); if (!c || !n || !col || !hoja.clientWidth) return;
      const f = N.FORMATOS[S.fmt], s = Math.min(hoja.clientWidth / f.W, hoja.clientHeight / f.H); c.style.width = Math.floor(f.W * s) + "px"; c.style.height = Math.floor(f.H * s) + "px";
      N.dibujar(c, n.diseno, S.fmt, datosPara(n.diseno, conFecha(n), n.fotos || []), col, Math.min(1, s * dpr()));
      c.setAttribute("aria-label", `Vista previa, ${N.DISENOS[n.diseno].nombre}: ${n.datos.titulo || n.datos.frase || n.datos.nombre || "sin título"}`);
    }
    // Si en algún tamaño no cabe todo el texto, se avisa antes de enviarla o publicarla (no solo en el que se está mirando)
    function verCorte() {
      const z = uno(".not-corte"), n = actual(); if (!z || !n || !col) return; const c = crea("canvas"), T = Object.entries(N.FORMATOS);
      const l = T.filter(([k]) => N.dibujar(c, n.diseno, k, datosPara(n.diseno, conFecha(n), n.fotos || [], true), col, .1)).map(([, f]) => `«${f.nombre}»`);
      const t = l.length ? `${l.length === T.length ? "En ningún tamaño cabe" : `En ${listaY(l)} no cabe`} todo el texto: sale cortado.${lugar().p === "editor" ? " Acórtalo un poco, o deja el detalle en «Más información»." : ""}` : "";
      if (z.textContent !== t) z.replaceChildren(...(t ? [crea("div", { className: "in-aviso", textContent: t })] : []));
    }
    const previa = () => { cancelAnimationFrame(relojVista); relojVista = requestAnimationFrame(pintarPrevia); clearTimeout(relojCorte); relojCorte = setTimeout(verCorte, 500); };
    // La tira se repinta un momento después de escribir, un diseño por cuadro: así no se traba al escribir
    function tira(ya) {
      clearTimeout(relojTira); const mia = ++tanda;
      relojTira = setTimeout(() => { const cola = [...N.ORDEN], paso = () => {
        const id = cola.shift(), c = id && mia === tanda && S.E && col ? uno(`[data-tira="${id}"]`) : null; if (!c) return;
        N.dibujar(c, id, "post", datosPara(id, S.E.datos, S.E.fotos, true), col, Math.min(1, (c.clientWidth || 96) * dpr() / 1080)); requestAnimationFrame(paso);
      }; requestAnimationFrame(paso); }, ya ? 0 : 400);
    }
    // Las de la lista se dibujan cuando aparecen en pantalla
    const htmlMini = (n) => (n.imagen && N.DISENOS[n.diseno].fotos ? `<img src="${esc(h.base + n.imagen)}" alt="" loading="lazy" decoding="async">` : `<canvas width="1080" height="1350" data-mini="${esc(n.id)}" aria-hidden="true"></canvas>`);
    async function pintarMini(c) {
      const n = S.lista.find((x) => x.id === c.dataset.mini); if (!n || !col) return;
      if (N.DISENOS[n.diseno].fotos && n.fotos) await bajarFotos(n.fotos, true);
      if (c.isConnected) N.dibujar(c, n.diseno, "post", datosPara(n.diseno, conFecha(n), n.fotos || [], true), col, Math.min(1, (c.clientWidth || 160) * dpr() / 1080));
    }

    /* ---------- Lista ---------- */
    function htmlLista() {
      const D = S.D, ver = lugar().ver || D.ver, pes = (v, t, n) => `<button type="button" role="tab" aria-selected="${ver === v}" data-n="ver" data-v="${v}">${t} <span class="in-tab-n">${n}</span></button>`;
      const nada = { revisar: ["No hay noticias por revisar.", "Cuando alguien envíe una, aparece aquí."], mias: ["Aún no has escrito noticias.", D.directiva ? "Parte con «Nueva noticia»: eliges un diseño, escribes y la publicas." : "Parte con «Nueva noticia»: eliges un diseño, escribes y la envías a la dirección para que la publique."], publicadas: ["Aún no hay noticias publicadas.", "Las que publique la dirección quedan aquí."] }[ver];
      const carta = (n) => `<li><a class="tarjeta not-carta${n.estado === "retirada" ? " is-retirada" : ""}" href="#v=noticias&amp;k=${esc(n.id)}"><span class="not-carta__img">${htmlMini(n)}</span>
          <span class="not-carta__t"><span class="mat-chips">${ver === "publicadas" && n.estado === "publicada" ? "" : chip(n.estado)}${n.mia && ver !== "mias" ? '<span class="mat-chip mat-chip--tuyo">Tuya</span>' : ""}</span><strong>${esc(n.titulo)}</strong>
            <small>${esc([n.mia ? "" : n.autor, fechaCorta(n.estado === "publicada" ? n.publicada : n.t), cursosTxt(n.cursos)].filter(Boolean).join(" · "))}</small>${n.estado === "devuelta" && n.comentario ? `<small class="not-carta__pide">«${esc(n.comentario.length > 90 ? n.comentario.slice(0, 88).trim() + "…" : n.comentario)}»</small>` : ""}</span></a></li>`;
      return `<a class="btn btn--grande" href="#v=noticias&amp;k=nueva">+ Nueva noticia</a>
        <div class="mc__pestanas mat-pestanas${D.directiva ? " in-pestanas3" : ""}" role="tablist" aria-label="Qué noticias ver">${D.directiva ? pes("revisar", "Por revisar", D.n.revisar) : ""}${pes("mias", "Mis noticias", D.n.mias)}${pes("publicadas", "Publicadas", D.n.publicadas)}</div>
        ${S.error ? htmlError() : S.trae ? '<p class="vacio">Cargando…</p>' : S.lista.length ? `<ul class="not-lista">${S.lista.map(carta).join("")}</ul>${D.mas ? '<button type="button" class="btn btn--suave mat-mas" data-n="mas">Ver más</button>' : ""}` : `<div class="tarjeta mat-vacio"><strong>${nada[0]}</strong><p>${nada[1]}</p></div>`}`;
    }
    const htmlError = () => `<div class="tarjeta"><strong>No se pudieron cargar las noticias.</strong><p>${esc(S.error)}</p><button type="button" class="btn btn--suave btn--chico" data-n="recargar">Reintentar</button></div>`;
    const volver = (k, t) => `<a class="in-volver not-volver" href="#v=noticias${k}"><svg class="in-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m15 18-6-6 6-6"/></svg><span>${t}</span></a>`;
    const htmlVista = () => `<aside class="tarjeta not-vista" aria-label="Vista previa"><div class="not-hoja"><canvas role="img" aria-label="Vista previa"></canvas></div>
        <div class="not-formatos" role="group" aria-label="Tamaño de la vista previa">${Object.entries(N.FORMATOS).map(([k, f]) => `<button type="button" data-n="formato" data-v="${k}" aria-pressed="${S.fmt === k}"><i style="aspect-ratio:${f.W}/${f.H}"></i><span>${f.nombre}</span></button>`).join("")}</div><div class="not-corte" role="status"></div></aside>`;

    /* ---------- Editor ---------- */
    function htmlCampo(k) {
      const E = S.E, c = campoDe(E.diseno, k), id = "not-" + k, v = E.datos[k] || "", mas = c.ayuda ? ` aria-describedby="${id}-a"` : "", rot = `<span>${esc(c.n)}${c.op ? ' <small class="not-op">(opcional)</small>' : ""}</span>`;
      if (c.elige) return `<fieldset class="in-en-con"><legend>${esc(c.n)}</legend>${Object.entries(c.elige).map(([x, t]) => `<label class="in-en-op"><input type="radio" name="${id}" data-f="${k}" value="${x}"${(v || "info") === x ? " checked" : ""}><span>${t}</span></label>`).join("")}</fieldset>`;
      return `<label class="campo">${rot}${c.area ? `<textarea id="${id}" data-f="${k}" rows="${c.area}" maxlength="${c.max}" placeholder="${esc("Ej.: " + c.ej)}"${mas}>${esc(v)}</textarea>` : `<input id="${id}" data-f="${k}" type="${c.tipo || "text"}"${c.max ? ` maxlength="${c.max}"` : ""} value="${esc(v)}"${c.ej ? ` placeholder="${esc("Ej.: " + c.ej)}"` : ""} autocomplete="off"${mas}>`}${c.ayuda ? `<small id="${id}-a">${esc(c.ayuda)}</small>` : ""}</label>`;
    }
    function htmlCampos() {
      const D = N.DISENOS[S.E.diseno], hechos = new Set(), out = [];
      for (const k of D.campos) {
        if (hechos.has(k) || k === "foto" || k === "fotos") continue;
        const j = JUNTOS.find((p) => p[0] === k && D.campos.includes(p[1])); if (j) out.push(`<div class="not-dupla">${j.map(htmlCampo).join("")}</div>`); else out.push(htmlCampo(k)); (j || [k]).forEach((x) => hechos.add(x));
      }
      return `<h2>${esc(D.nombre)}</h2><p class="in-ayuda">${esc(D.para)}.</p>${out.join("")}<div data-n-fotos>${htmlFotos()}</div>`;
    }
    const ICO_SUBIR = '<svg class="in-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/></svg>';
    function htmlFotos() {
      const E = S.E, max = N.DISENOS[E.diseno].fotos || 0, l = fotosDe(E); if (!max) return "";
      if (!S.D.drive && !l.length) return `<div class="not-sindrive"><strong>${max > 1 ? "Fotos" : "Foto"}</strong><p>Por ahora no se pueden subir fotos: falta que la administración conecte el Google Drive del colegio. Los diseños sin foto sí funcionan.</p></div>`;
      const soltar = (t, multi) => `<div class="mat-soltar">${ICO_SUBIR}<span class="mat-soltar__t"><strong>${t}<span class="mat-arrastra"> o arrástrala${multi ? "s" : ""} aquí</span></strong><small>JPG o PNG. Se achica sola y se le sacan los datos del celular, como el lugar.</small></span><input type="file" accept="image/*" data-foto="${l.length}"${multi ? " multiple" : ""} id="not-foto" aria-label="${t}"></div>`;
      const cambiar = (i, t) => `<label class="btn btn--suave btn--chico not-archivo">${t}<input type="file" accept="image/*" data-foto="${i}"${i === 0 ? ' id="not-foto"' : ""} aria-label="${t}${max > 1 ? ` la ${i + 1}` : " la foto"}"></label>`;
      if (max === 1) return `<fieldset class="not-fotos"><legend>Foto</legend>${!l.length ? soltar("Elige la foto") : `<div class="not-encuadre"><div class="not-foco" tabindex="0" role="group" data-n-foco aria-label="Encuadre de la foto. Mueve el punto con las flechas."><img src="${esc(l[0].mini)}" alt="" draggable="false"><i></i></div>
          <div><p class="in-ayuda">Toca lo más importante de la foto: así nunca queda cortado.</p><div class="in-fila-botones">${cambiar(0, "Cambiar")}<button type="button" class="btn-texto in-texto-suave" data-n="foto-quitar" data-i="0">Quitar</button></div></div></div>`}</fieldset>`;
      return `<fieldset class="not-fotos"><legend>Fotos <small class="not-op">(de dos a cuatro)</small></legend>${l.length ? `<ul class="not-galeria">${l.map((f, i) => `<li><img src="${esc(f.mini)}" alt="Foto ${i + 1}"><span>${cambiar(i, "Cambiar")}${i ? `<button type="button" class="btn-texto" data-n="foto-primero" data-i="${i}">Poner primero</button>` : ""}<button type="button" class="btn-texto in-texto-suave" data-n="foto-quitar" data-i="${i}">Quitar<span class="in-oculto"> la foto ${i + 1}</span></button></span></li>`).join("")}</ul>` : ""}${l.length < max ? soltar(l.length ? "Agrega más fotos" : "Elige las fotos", true) : ""}</fieldset>`;
    }
    // Quién aparece: se marca por curso. Los que no tienen autorización se ven de inmediato
    function htmlQuien() {
      const E = S.E, D = S.D; if (!fotosDe(E).length) return "";
      const radio = (v, t) => `<label class="in-en-op"><input type="radio" name="not-quien" data-quien value="${v}"${E.quien === v ? " checked" : ""}><span>${t}</span></label>`, m = marcados(E), g = E.curso ? S.gente[E.curso] : null, cursos = [...new Set([...D.mios, ...Object.keys(E.personas)])];
      const persona = (p) => { const si = !!(E.personas[E.curso] || {})[p.id]; return `<label class="in-opcion not-per${p.si ? "" : " is-sin"}"><input type="checkbox" data-per="${esc(p.id)}"${si ? " checked" : ""}><span>${esc(p.nombre)}${p.si ? "" : "<small>Sin autorización</small>"}</span></label>`; };
      return `<section class="tarjeta not-quien"><fieldset class="in-en-con"><legend>¿Aparecen estudiantes en ${fotosDe(E).length > 1 ? "las fotos" : "la foto"}?</legend>${radio("no", "No aparecen")}${radio("si", "Sí, y marco quiénes")}</fieldset>
        ${E.quien === "no" ? '<p class="in-ayuda">Sirve para fotos de lugares, trabajos o adultos que están de acuerdo en aparecer.</p>' : ""}
        ${E.quien !== "si" ? "" : `${m.length ? `<p class="not-marcados">${m.map((p) => `<button type="button" class="mat-chip${p.si ? " mat-chip--tuyo" : " not-chip--devuelta"}" data-n="per-quitar" data-c="${esc(p.curso)}" data-id="${esc(p.id)}">${esc(p.corto || p.nombre)} <small>${esc(p.curso)}</small><span aria-hidden="true"> ×</span><span class="in-oculto"> quitar</span></button>`).join("")}</p>` : ""}
          <label class="campo"><span>Curso</span><select data-curso id="not-quien-curso"><option value="">Elige un curso</option>${cursos.map((c) => `<option${c === E.curso ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
          ${!E.curso ? "" : !g ? '<p class="vacio">Cargando la lista…</p>' : g.error ? `<p class="insp__msg insp__msg--error">${esc(g.error)}</p>` : g.length ? `<div class="not-personas">${g.map(persona).join("")}</div>${g.some((p) => !p.si) ? '<p class="in-ayuda">Quienes dicen «Sin autorización» no pueden aparecer: usa otra foto o pide que la administración del colegio anote la autorización.</p>' : ""}` : '<p class="vacio">Ese curso no tiene estudiantes en la lista.</p>'}
          ${E.ajenos ? `<p class="in-ayuda">Además ${E.ajenos === 1 ? "está marcada una persona" : `están marcadas ${E.ajenos} personas`} de otros cursos.</p>` : ""}
          ${D.directiva ? (E.otros ? `<label class="casilla"><input type="checkbox" data-otros checked><span><strong>Falta marcar a estudiantes de otros cursos</strong><small>${esc(E.mia ? "Quita esta marca" : `${E.autor || "Quien la escribió"} no los pudo marcar. Búscalos por curso y quita esta marca`)} cuando estén todos.</small></span></label>` : "")
            : `<label class="casilla"><input type="checkbox" data-otros${E.otros ? " checked" : ""}><span><strong>También aparecen estudiantes de otros cursos</strong><small>La dirección los marca antes de publicar.</small></span></label>`}`}</section>`;
    }
    function htmlPara() {
      const E = S.E, todos = [...new Set([...h.cursos(), ...S.D.cursos, ...E.cursos])], radio = (v, t) => `<label class="in-en-op"><input type="radio" name="not-para" data-para value="${v}"${E.para === v ? " checked" : ""}><span>${t}</span></label>`;
      return `<fieldset class="in-en-con"><legend>¿Para quién es?</legend>${radio("todos", "Todo el colegio")}${radio("cursos", "Algunos cursos")}</fieldset>${E.para === "cursos" ? `<div class="in-opciones" id="not-cursos">${todos.map((c) => `<label class="in-opcion"><input type="checkbox" data-c value="${esc(c)}"${E.cursos.includes(c) ? " checked" : ""}><span>${esc(c)}</span></label>`).join("")}</div>` : ""}`;
    }
    function htmlEditor() {
      const E = S.E, dir = S.D.directiva;
      return `${volver(E.id ? `&amp;k=${esc(E.id)}` : "", E.id ? "Volver sin guardar" : "Noticias")}
        ${E.comentario ? `<div class="not-nota"><strong>${esc(E.reviso || "La dirección")} pidió un cambio:</strong><p>${esc(E.comentario)}</p></div>` : ""}
        ${E.estado === "publicada" ? '<p class="not-nota">Esta noticia está publicada. Al guardar un cambio deja de verse hasta que la publiques de nuevo.</p>' : ""}
        <form class="not-editor" novalidate>
          <section class="tarjeta not-disenos"><h2>Elige un diseño</h2><p class="in-ayuda">Cambia cuando quieras: lo que escribes pasa de uno a otro.</p>
            <div class="not-tira" role="group" aria-label="Diseños">${N.ORDEN.map((id) => `<button type="button" data-n="diseno" data-v="${id}" aria-pressed="${E.diseno === id}"><canvas width="216" height="270" data-tira="${id}" aria-hidden="true"></canvas><span>${N.DISENOS[id].nombre}</span>${N.DISENOS[id].fotos ? "<small>Con foto</small>" : ""}</button>`).join("")}</div></section>
          <div class="not-dos"><div class="not-forma">
            <section class="tarjeta" data-n-campos>${htmlCampos()}</section>
            <div data-n-quien>${htmlQuien()}</div>
            <section class="tarjeta"><label class="campo"><span>Más información <small class="not-op">(opcional)</small></span><textarea data-texto rows="4" maxlength="3000" placeholder="Lo que no cabe en la imagen. Se lee debajo de ella, en la app y en la página pública.">${esc(E.texto)}</textarea></label><div data-n-para>${htmlPara()}</div></section>
            <section class="tarjeta not-fin"><div data-n-faltan role="alert"></div><p class="mat-sube" data-n-avance role="status" hidden></p>
              <div class="in-fila-botones"><button type="button" class="btn" data-n="${dir ? "seguir" : "enviar-ya"}">${dir ? "Guardar y revisar para publicar" : E.estado === "propuesta" ? "Guardar cambios" : "Enviar a la dirección"}</button>${E.estado === "propuesta" || E.estado === "publicada" || (dir && !E.mia) ? "" : '<button type="button" class="btn btn--suave" data-n="guardar">Guardar borrador</button>'}</div>
              <p class="in-ayuda">${dir ? "En el paso siguiente eliges dónde sale." : E.estado === "propuesta" ? "La dirección la está revisando y verá la versión que guardes." : "El borrador lo ves solo tú. La dirección revisa la noticia y la publica."}</p></section>
          </div>${htmlVista()}</div></form>`;
    }
    const pintarFotos = () => { const z = uno("[data-n-fotos]"); if (z) z.innerHTML = htmlFotos(); pintarPunto(); }, pintarQuien = () => { const z = uno("[data-n-quien]"); if (z) z.innerHTML = htmlQuien(); }, limpiarFaltan = () => { const z = uno("[data-n-faltan]"); if (z) z.innerHTML = ""; };
    function pintarPunto() { const p = uno("[data-n-foco] i"), d = S.E && S.E.datos; if (p && d) { p.style.left = (d.enc ? d.fx : .5) * 100 + "%"; p.style.top = (d.enc ? d.fy : .42) * 100 + "%"; } }
    function mostrarFaltan(l) {
      const z = uno("[data-n-faltan]"); if (z) z.innerHTML = l.length ? `<div class="insp__msg insp__msg--error">${l.length === 1 ? esc(l[0].t) : `<ul>${l.map((f) => `<li>${esc(f.t)}</li>`).join("")}</ul>`}</div>` : "";
      const c = l.length && { foto: "#not-foto", quien: "[data-quien]", cursos: "#not-cursos input" }[l[0].campo], x = l.length && uno(c || "#not-" + l[0].campo); if (x) { x.focus({ preventScroll: true }); x.scrollIntoView({ block: "center" }); }
    }

    /* Fotos: elegir, cambiar, ordenar y encuadrar */
    async function elegirFotos(desde, archivos) {
      const E = S.E, max = N.DISENOS[E.diseno].fotos || 0, l = [...archivos].slice(0, Math.max(1, max - desde)); if (!l.length) return;
      await hacer(async () => {
        avance(l.length > 1 ? "Preparando las fotos…" : "Preparando la foto…");
        for (const [i, a] of l.entries()) { const f = await traerFoto(a); if (S.E !== E) return; E.fotos[desde + i] = f; }
        if (max === 1) Object.assign(E.datos, { enc: 0, fx: .5, fy: .42 });
        // Con otra foto hay que volver a decir que no aparecen estudiantes; los que ya estaban marcados siguen
        if (E.quien === "no") E.quien = "";
        tocada(); pintarFotos(); pintarQuien(); previa(); tira();
      });
    }
    function encuadrar(fx, fy) { const c = (v) => Math.max(0, Math.min(1, v)); Object.assign(S.E.datos, { enc: 1, fx: c(fx), fy: c(fy) }); tocada(); pintarPunto(); previa(); tira(); }
    async function traerCurso(curso) {
      if (!curso || (S.gente[curso] && !S.gente[curso].error)) return;
      try { S.gente[curso] = (await h.pedir("/curso/noticias/curso", { curso })).estudiantes; } catch (e) { if (h.fallo && h.fallo(e)) return; S.gente[curso] = { error: textoDe(e) }; }
      if (S.E && S.E.curso === curso) { const x = document.activeElement, sel = x && x.id === "not-quien-curso"; pintarQuien(); if (sel) { const s = uno("#not-quien-curso"); if (s) s.focus({ preventScroll: true }); } }
    }

    // Guarda el texto y, después, sube una por una las fotos nuevas
    async function guardar() {
      const E = S.E, usa = fotosDe(E), si = usa.length && E.quien === "si";
      avance("Guardando…");
      const j = await h.pedir("/curso/noticias/guardar", { id: E.id || undefined, t: E.t || undefined, diseno: E.diseno, datos: E.datos, texto: E.texto, cursos: E.para === "cursos" ? E.cursos : [], fotos: usa.map((f) => (f.id ? { id: f.id } : { bytes: f.blob.size, ancho: f.ancho, alto: f.alto })),
        personas: si ? Object.fromEntries(Object.entries(E.personas).map(([c, m]) => [c, Object.keys(m)])) : {}, sinEst: usa.length > 0 && E.quien === "no", otros: !!(si && E.otros) });
      const nueva = !E.id; Object.assign(E, { id: j.id, t: j.t }); if (nueva) h.ir(j.id, "editar", true);
      for (const [i, b] of j.boletos.entries()) {
        const f = usa[b.orden], cual = j.boletos.length > 1 ? `la foto ${i + 1} de ${j.boletos.length}` : "la foto"; avance(`Subiendo ${cual}…`);
        const r = await h.subir(b.boleto, f.blob, (p) => avance(`Subiendo ${cual}: ${p} %`)); Object.assign(f, { id: r.foto.id, url: r.foto.url });
      }
      // Las que este diseño no usa ya no están en el colegio: quedan aquí por si se vuelve a un diseño con más fotos
      E.fotos = E.fotos.filter((f, i) => i < usa.length || f.blob); E.fotos.forEach((f, i) => { if (i >= usa.length) f.id = ""; });
      E.sucia = false; h.guardada(E.id, E.k); E.k = "";
      return j;
    }
    const alDetalle = (id) => { S.una = null; S.E = null; h.ir(id, ""); };

    /* ---------- Una noticia ---------- */
    function htmlUna() {
      const n = S.una, D = S.D, dentro = n.mia || D.directiva, pub = n.estado === "publicada", faltas = pub ? [] : (n.faltas || []).filter((f) => D.directiva || f.k !== "otros"), otros = !D.directiva && (n.faltas || []).some((f) => f.k === "otros");
      const foto = N.DISENOS[n.diseno].fotos && !dentro, salio = [n.app && D.app ? "la app" : "", n.web && D.web ? "la página pública" : ""].filter(Boolean), url = `${h.base}/noticias/${n.id}`;
      const dato = (t, v) => (v ? `<div><dt>${t}</dt><dd>${v}</dd></div>` : ""), per = n.personas || [];
      const datos = `<section class="tarjeta not-datos"><p class="mat-chips">${chip(n.estado)}${n.mia ? '<span class="mat-chip mat-chip--tuyo">Tuya</span>' : ""}</p><h2>${esc(n.titulo)}</h2>${n.lineas.length ? `<p class="not-lineas">${n.lineas.map(esc).join("<br>")}</p>` : ""}${n.texto ? `<p class="not-texto">${esc(n.texto)}</p>` : ""}
          <dl>${dato("La escribió", esc(n.autor || "Alguien que ya no está"))}${dato("Para", esc(cursosTxt(n.cursos)))}${pub ? dato("Publicada", esc(`el ${fecha(n.publicada)}${n.aprobo ? ` por ${n.aprobo}` : ""}`)) + dato("Se ve en", salio.length ? esc(listaY(salio)) : "ningún lugar todavía: solo se descarga") : ""}
          ${dentro && pub && n.app && D.app ? dato("Abierta en", plural(n.vistas, "celular", "celulares")) : ""}${!dentro || !(n.fotos || []).length ? "" : dato("En la foto", n.sinEst ? "no aparecen estudiantes" : esc(listaY([...per.map((p) => `${p.corto || p.nombre}${p.curso ? ` (${p.curso})` : ""}`), ...(n.ajenos ? [`${plural(n.ajenos, "persona", "personas")} de otros cursos`] : [])])) || "falta marcar")}</dl></section>`;
      const seguro = (cual, texto, boton) => (S.seguro === cual ? `<span class="in-pl-seguro">${texto}<button type="button" class="btn btn--peligro btn--chico" data-n="${cual}-si">${boton}</button><button type="button" class="btn-texto" data-n="no">No</button></span>` : "");
      const editar = D.directiva || (n.mia && !pub) ? `<a class="btn btn--suave" href="#v=noticias&amp;k=${esc(n.id)}&amp;m=editar">Editar</a>` : "", borrar = editar ? seguro("borrar", `¿Borrar esta noticia?${pub ? " Deja de verse en todas partes." : ""}${(n.fotos || []).length ? " Sus fotos se van a la papelera del Google Drive." : ""}`, "Borrar") || '<button type="button" class="btn-texto in-texto-suave" data-n="borrar">Borrar</button>' : "";
      const hay = faltas.length ? `<div class="insp__msg insp__msg--error">${faltas.length === 1 ? esc(faltas[0].t) : `<ul>${faltas.map((f) => `<li>${esc(f.t)}</li>`).join("")}</ul>`}</div>` : "", av = '<p class="mat-sube" data-n-avance role="status" hidden></p>', no = faltas.length ? " disabled" : "";
      const casilla = (k, t, s) => `<label class="casilla${k === "avisar" ? " not-sub" : ""}"${k === "avisar" && !S.pub.app ? " hidden" : ""}><input type="checkbox" data-pub="${k}"${S.pub[k] ? " checked" : ""}><span><strong>${t}</strong><small>${s}</small></span></label>`;
      let hacerlo = "";
      if (pub) hacerlo = `${dentro ? `<section class="tarjeta not-acc"><h2>Descargar</h2><p class="in-ayuda">Para Instagram, el mural o un correo.</p><div class="not-bajar">${Object.entries(N.FORMATOS).map(([k, f]) => `<button type="button" class="btn btn--suave btn--chico" data-n="bajar" data-v="${k}">${f.nombre}<small>${f.medida}</small></button>`).join("")}</div><button type="button" class="btn-texto" data-n="bajar" data-v="todas">Los cuatro tamaños en un .zip</button>${av}</section>` : ""}
          ${n.web && D.web ? `<section class="tarjeta not-acc"><h2>Página pública</h2><p class="not-url">${esc(url.replace(/^https?:\/\//, ""))}</p><div class="in-fila-botones"><button type="button" class="btn btn--suave btn--chico" data-n="copiar" data-v="${esc(url)}">Copiar el enlace</button><a class="btn btn--suave btn--chico" href="${esc(url)}" target="_blank" rel="noopener">Verla<span class="in-oculto"> (otra pantalla)</span></a></div></section>` : ""}
          ${D.directiva ? `<section class="tarjeta not-acc"><h2>Cambiarla o sacarla</h2><p class="in-ayuda">Al editarla o retirarla deja de verse hasta que la publiques de nuevo.</p><div class="in-fila-botones not-botones">${editar}${seguro("retirar", "¿Retirarla? Deja de verse en todas partes.", "Retirar") || '<button type="button" class="btn btn--suave" data-n="retirar">Retirar</button>'}${borrar}</div></section>` : n.mia ? '<p class="in-ayuda">Si hay que corregirla o sacarla, pídelo a la dirección.</p>' : ""}`;
      else if (D.directiva) hacerlo = `${n.estado === "devuelta" ? `<p class="not-nota">Está devuelta: ${esc(n.mia ? "tú la puedes" : `${n.autor || "quien la escribió"} la puede`)} corregir. También puedes corregirla y publicarla ahora.</p>` : ""}
          <section class="tarjeta not-acc not-publicar"><h2>${n.publicada ? "Publicar de nuevo" : "Publicar"}</h2>${hay}
            ${D.app ? casilla("app", "En la app de las familias", `La ven estudiantes y apoderados: ${esc(cursosTxt(n.cursos).toLowerCase() === "todo el colegio" ? "todo el colegio" : cursosTxt(n.cursos))}.`) + casilla("avisar", "Avisar con una notificación", "Llega a quienes tienen la app con los avisos encendidos.") : ""}
            ${D.web ? casilla("web", "En la página pública", `${esc(h.base.replace(/^https?:\/\//, ""))}/noticias/ · la puede ver cualquier persona.`) : ""}
            ${D.app || D.web ? "" : '<p class="in-ayuda">Al publicarla se pueden descargar las imágenes para Instagram, el mural o un correo. Para que salga también en la app o en una página pública, la administración del colegio lo enciende en «Noticias».</p>'}
            ${av}<button type="button" class="btn btn--grande" data-n="publicar"${no}>Publicar</button><div class="in-fila-botones not-botones">${editar}${borrar}</div></section>
          ${n.estado === "propuesta" && !n.mia ? `<section class="tarjeta not-acc"><h2>Devolver con un comentario</h2><label class="campo"><span>¿Qué hay que cambiar?</span><textarea data-comentario rows="3" maxlength="400" placeholder="Ej.: Agrega la hora de regreso.">${esc(S.comenta || "")}</textarea></label><button type="button" class="btn btn--suave" data-n="devolver">Devolver a ${esc(n.autor || "quien la escribió")}</button></section>` : ""}`;
      else if (n.mia) hacerlo = `<section class="tarjeta not-acc"><h2>${n.estado === "propuesta" ? "La dirección la está revisando" : faltas.length ? "Todavía falta algo" : "Lista para enviar"}</h2>${hay}${otros ? '<p class="in-ayuda">La dirección marca a los estudiantes de otros cursos antes de publicarla.</p>' : ""}${n.estado === "propuesta" ? '<p class="in-ayuda">Cuando la publique o te pida un cambio, lo verás aquí.</p>' : ""}${av}
            <div class="in-fila-botones not-botones">${n.estado === "propuesta" ? "" : `<button type="button" class="btn" data-n="enviar"${no}>Enviar a la dirección</button>`}${editar}${borrar}</div></section>`;
      return `${volver("", "Noticias")}${n.comentario && dentro ? `<div class="not-nota"><strong>${esc(n.reviso || "La dirección")} pidió un cambio:</strong><p>${esc(n.comentario)}</p></div>` : ""}
        <div class="not-dos"><div class="not-forma">${datos}${hacerlo}</div>${foto ? `<aside class="tarjeta not-vista"><img class="not-imagen" src="${esc(h.base + n.imagen)}" alt="${esc(n.titulo)}"></aside>` : htmlVista()}</div>`;
    }
    // La imagen de una noticia, en su tamaño real. Las letras del diseño tienen que haber cargado
    async function lienzoDe(n, fmt) {
      await alistar(); if (!letras) throw new Error("No se pudieron cargar las letras del diseño. Revisa tu conexión e inténtalo de nuevo.");
      const usa = (n.fotos || []).slice(0, N.DISENOS[n.diseno].fotos || 0); await bajarFotos(usa); if (usa.some((f) => !f.img)) throw new Error("No se pudieron cargar las fotos. Revisa tu conexión e inténtalo de nuevo.");
      const c = crea("canvas"), d = { ...conFecha(n) }; if (N.DISENOS[n.diseno].fotos === 1) d.foto = usa[0].img; else if (usa.length) d.fotos = usa.map((f) => f.img); N.dibujar(c, n.diseno, fmt, d, col, 1); return c;
    }
    async function archivo(n, fmt) {
      const c = await lienzoDe(n, fmt), jpg = !!N.DISENOS[n.diseno].fotos || fmt === "carta", b = await aBlob(c, jpg ? "image/jpeg" : "image/png", .93), nombre = `${corto(n.titulo) || "noticia"}-${SALE[fmt]}`;
      return fmt === "carta" ? { nombre: nombre + ".pdf", blob: pdfCarta(new Uint8Array(await b.arrayBuffer()), c.width, c.height) } : { nombre: nombre + (jpg ? ".jpg" : ".png"), blob: b };
    }
    // Lo que ven las familias y el público es esta imagen, nunca la foto original
    async function subirImagenes(n) {
      avance("Armando las imágenes…"); const im = {}; for (const uso of ["web", "post"]) { const c = await lienzoDe(n, uso); im[uso] = { blob: await aJpg(c, .9), ancho: c.width, alto: c.height }; }
      const j = await h.pedir("/curso/noticias/imagenes", { id: n.id, t: n.t, imagenes: Object.fromEntries(Object.entries(im).map(([k, x]) => [k, { bytes: x.blob.size, ancho: x.ancho, alto: x.alto }])) });
      for (const b of j.boletos) { avance(`Guardando la imagen ${b.uso === "web" ? "para la web" : "para la app"}…`); await h.subir(b.boleto, im[b.uso].blob, () => {}); }
    }
    async function publicar() {
      const n = S.una, conFoto = !!N.DISENOS[n.diseno].fotos;
      // Sin foto la dibuja quien la mira: la imagen guardada solo sirve para que el enlace se comparta con su imagen
      if (S.D.drive || conFoto) { try { await subirImagenes(n); } catch (e) { if (conFoto || (e && (e.salir || e.apagada || (e.datos && e.datos.cambio)))) throw e; } }
      avance("Publicando…"); const j = await h.pedir("/curso/noticias/publicar", { id: n.id, t: n.t, app: S.pub.app, web: S.pub.web, avisar: S.pub.app && S.pub.avisar });
      await cargarUna(n.id); dibujar(); cargar(); const l = [j.app ? "en la app" : "", j.web ? "en la página pública" : ""].filter(Boolean);
      avisar(`Publicada${l.length ? ` ${listaY(l)}` : ". Ya puedes descargar las imágenes"}.${j.celulares ? ` Se avisa a ${plural(j.celulares, "celular", "celulares")}.` : ""}`, "ok");
    }

    /* ---------- La pantalla ---------- */
    function dibujar() {
      if (!caja) return;
      const w = lugar(), espera = '<p class="vacio">Cargando…</p>'; clearTimeout(relojTira); tanda++;
      caja.innerHTML = w.p === "lista" ? (S.D ? htmlLista() : S.error ? htmlError() : espera) : S.error ? volver("", "Noticias") + `<div class="tarjeta"><strong>No se pudo abrir la noticia.</strong><p>${esc(S.error)}</p><button type="button" class="btn btn--suave btn--chico" data-n="recargar">Reintentar</button></div>`
        : !S.D ? espera : w.p === "editor" ? (S.E && S.E.id === w.id ? htmlEditor() : espera) : S.una && S.una.id === w.id ? htmlUna() : espera;
      despues();
    }
    function despues() {
      if (mira) mira.disconnect(); if (ve) ve.disconnect(); mira = ve = null; pintarPunto(); previa(); if (S.E) tira(true);
      const hoja = uno(".not-hoja"), minis = caja.querySelectorAll("[data-mini]");
      if (hoja && window.ResizeObserver) { mira = new ResizeObserver(previa); mira.observe(hoja); }
      if (minis.length && window.IntersectionObserver) { ve = new IntersectionObserver((l) => l.forEach((x) => { if (x.isIntersecting) { ve.unobserve(x.target); pintarMini(x.target); } }), { rootMargin: "300px" }); minis.forEach((c) => ve.observe(c)); } else minis.forEach(pintarMini);
    }
    // Al llegar a una pantalla de noticias (o cambiar de una a otra): pide lo que falta
    async function abrir() {
      const w = lugar(), igual = () => { const y = lugar(); return y.p === w.p && y.id === w.id && y.ver === w.ver; }; S.seguro = ""; S.error = "";
      if (w.p !== "editor" && S.E && !S.E.sucia) S.E = null;
      if (w.p !== "una") S.comenta = "";
      alistar().then(() => { if (caja) despues(); });
      if (w.p === "lista" || !S.D) { S.trae = w.p === "lista" && !!S.D && !!w.ver && S.D.ver !== w.ver; if (S.trae || w.p !== "lista") dibujar(); await cargar(); S.trae = false; if (!igual()) return; }
      if (w.p === "una" && S.D) { if (!S.una || S.una.id !== w.id) { S.una = null; dibujar(); } await cargarUna(w.id); }
      if (w.p === "editor" && S.D) { try { await abrirEditor(w.id); } catch (e) { if (h.fallo && h.fallo(e)) return; S.error = textoDe(e); } }
      if (igual() || w.p === "editor") dibujar();
    }

    /* ---------- Lo que se toca ---------- */
    function tocar(e) {
      const b = e.target.closest("[data-n]"); if (!b || ocupado || !raiz.contains(b)) return;
      const a = b.dataset.n, v = b.dataset.v, E = S.E, n = S.una, foco = (s) => { const x = uno(s); if (x) x.focus(); };
      if (a === "ver") { h.ir("", v); return; }
      if (a === "mas") { hacer(async () => { await cargar(true); dibujar(); }); return; }
      if (a === "recargar") { hacer(abrir); return; }
      if (a === "formato") { S.fmt = v; caja.querySelectorAll('[data-n="formato"]').forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === v))); previa(); return; }
      if (E && lugar().p === "editor") {
        if (a === "diseno") { if (E.diseno === v) return; E.diseno = v; tocada(); limpiarFaltan(); caja.querySelectorAll('[data-n="diseno"]').forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === v))); uno("[data-n-campos]").innerHTML = htmlCampos(); pintarPunto(); pintarQuien(); previa(); return; }
        if (a === "foto-quitar") { E.fotos.splice(+b.dataset.i, 1); tocada(); pintarFotos(); pintarQuien(); previa(); tira(); foco("#not-foto"); return; }
        if (a === "foto-primero") { E.fotos.unshift(...E.fotos.splice(+b.dataset.i, 1)); tocada(); pintarFotos(); previa(); tira(); foco("#not-foto"); return; }
        if (a === "per-quitar") { const m = E.personas[b.dataset.c]; if (m) { delete m[b.dataset.id]; if (!Object.keys(m).length) delete E.personas[b.dataset.c]; } tocada(); pintarQuien(); limpiarFaltan(); foco("#not-quien-curso"); return; }
        if (a === "guardar") { if (vacia(E)) return avisar("Escribe algo antes de guardar."); mostrarFaltan([]); hacer(async () => { await guardar(); dibujar(); cargar(); avisar("Borrador guardado. Por ahora lo ves solo tú.", "ok"); }); return; }
        if (a === "seguir" || a === "enviar-ya") {
          const l = faltan(E), envia = a === "enviar-ya" && E.estado !== "propuesta"; if (vacia(E)) return mostrarFaltan(l); if (a === "enviar-ya" && l.length) return mostrarFaltan(l);
          // La dirección puede guardar lo que corrigió aunque falte algo: en el paso siguiente se dice qué
          if (a === "seguir" && l.some((f) => f.campo === "cursos")) return mostrarFaltan(l.filter((f) => f.campo === "cursos")); mostrarFaltan([]);
          hacer(async () => { const j = await guardar(); if (envia) { avance("Enviando…"); await h.pedir("/curso/noticias/enviar", { id: j.id, t: j.t }); } alDetalle(j.id); avisar(envia ? "Enviada. La dirección la revisa y la publica." : "Guardada.", "ok"); }); return;
        }
      }
      if (!n || lugar().p !== "una") return;
      if (a === "borrar" || a === "retirar") { S.seguro = a; dibujar(); foco(`[data-n="${a}-si"]`); return; }
      if (a === "no") { const x = S.seguro; S.seguro = ""; dibujar(); foco(`[data-n="${x}"]`); return; }
      if (a === "copiar") { const listo = () => avisar("Enlace copiado.", "ok"), mano = () => avisar(`No se pudo copiar solo. El enlace es ${v}`); if (navigator.clipboard) navigator.clipboard.writeText(v).then(listo, mano); else mano(); return; }
      if (a === "bajar") { hacer(async () => {
        avance("Preparando el archivo…"); if (v !== "todas") { const x = await archivo(n, v); bajar(x.nombre, x.blob); return; }
        const l = []; for (const k in N.FORMATOS) { const x = await archivo(n, k); l.push({ nombre: x.nombre, datos: new Uint8Array(await x.blob.arrayBuffer()) }); } bajar(`${corto(n.titulo) || "noticia"}.zip`, zip(l)); }); return; }
      const paso = (ruta, extra, texto) => hacer(async () => { await h.pedir(ruta, { id: n.id, t: n.t, ...extra }); await cargarUna(n.id); S.seguro = ""; dibujar(); cargar(); avisar(texto, "ok"); });
      if (a === "enviar") { paso("/curso/noticias/enviar", {}, "Enviada. La dirección la revisa y la publica."); return; }
      if (a === "devolver") { const c = (S.comenta || "").trim(); if (c.length < 3) { avisar("Escribe qué hay que cambiar."); foco("[data-comentario]"); return; } paso("/curso/noticias/devolver", { comentario: c }, `Devuelta a ${n.autor || "quien la escribió"}, con tu comentario.`); return; }
      if (a === "publicar") { hacer(publicar); return; }
      if (a === "retirar-si") { paso("/curso/noticias/retirar", {}, "Retirada: ya no se ve en ninguna parte."); return; }
      if (a === "borrar-si") hacer(async () => { await h.pedir("/curso/noticias/borrar", { id: n.id, t: n.t }); S.una = null; S.seguro = ""; h.ir("", n.mia ? "mias" : ""); avisar("Noticia borrada.", "ok"); });
    }
    function cambiar(e) {
      const x = e.target, d = x && x.dataset; if (!d) return;
      if ("pub" in d && S.pub) { S.pub[d.pub] = x.checked; if (d.pub === "app") { const s = uno(".not-sub"); if (s) s.hidden = !x.checked; } return; }
      if ("comentario" in d) { S.comenta = x.value; return; }
      const E = S.E; if (!E || lugar().p !== "editor") return;
      if ("foto" in d) { if (e.type === "change" && x.files && x.files.length) elegirFotos(+d.foto, x.files); return; }
      if ("f" in d) { if (E.datos[d.f] === x.value) return; E.datos[d.f] = x.value; tocada(); limpiarFaltan(); previa(); tira(); return; }
      if ("texto" in d) { if (E.texto !== x.value) { E.texto = x.value; tocada(); } return; }
      if (e.type !== "change") return;
      if ("para" in d) { E.para = x.value; tocada(); limpiarFaltan(); uno("[data-n-para]").innerHTML = htmlPara(); const y = uno(`[data-para][value="${E.para}"]`); if (y) y.focus({ preventScroll: true }); return; }
      if ("c" in d) { E.cursos = x.checked ? [...E.cursos, x.value] : E.cursos.filter((c) => c !== x.value); tocada(); limpiarFaltan(); return; }
      if ("quien" in d) { E.quien = x.value; if (E.quien === "si" && !E.curso && S.D.mios.length === 1) E.curso = S.D.mios[0]; tocada(); limpiarFaltan(); pintarQuien(); const y = uno(`[data-quien][value="${E.quien}"]`); if (y) y.focus({ preventScroll: true }); traerCurso(E.curso); return; }
      if ("curso" in d) { E.curso = x.value; pintarQuien(); const y = uno("#not-quien-curso"); if (y) y.focus({ preventScroll: true }); traerCurso(E.curso); return; }
      if ("otros" in d) { E.otros = x.checked; tocada(); limpiarFaltan(); return; }
      if ("per" in d) {
        const p = (S.gente[E.curso] || []).find((y) => y.id === d.per); if (!p) return; const m = (E.personas[E.curso] = E.personas[E.curso] || {});
        if (x.checked) m[p.id] = p; else delete m[p.id]; if (!Object.keys(m).length) delete E.personas[E.curso]; tocada(); limpiarFaltan(); const y = caja.querySelector(".not-personas").scrollTop; pintarQuien(); caja.querySelector(".not-personas").scrollTop = y; const z = uno(`[data-per="${CSS.escape(d.per)}"]`); if (z) z.focus({ preventScroll: true });
      }
    }
    // El punto de la foto: con el mouse o el dedo, y con las flechas
    function apuntar(e) {
      const z = e.target.closest && e.target.closest("[data-n-foco]"); if (!z || !S.E) return;
      const mueve = (x) => { const r = z.getBoundingClientRect(); encuadrar((x.clientX - r.left) / r.width, (x.clientY - r.top) / r.height); };
      e.preventDefault(); z.focus({ preventScroll: true }); try { z.setPointerCapture(e.pointerId); } catch (x) { /* sigue igual */ } mueve(e); z.onpointermove = mueve; z.onpointerup = z.onpointercancel = () => { z.onpointermove = null; };
    }
    function teclas(e) {
      const p = { ArrowLeft: [-.05, 0], ArrowRight: [.05, 0], ArrowUp: [0, -.05], ArrowDown: [0, .05] }[e.key], z = e.target.closest && e.target.closest("[data-n-foco]"); if (!p || !z || !S.E) return;
      const d = S.E.datos; e.preventDefault(); encuadrar((d.enc ? d.fx : .5) + p[0], (d.enc ? d.fy : .42) + p[1]);
    }

    return {
      montar(el) {
        raiz = el; el.innerHTML = '<div class="not" data-n-caja></div><div class="mat-aviso" aria-live="polite"></div>'; caja = el.firstChild;
        ["input", "change"].forEach((t) => el.addEventListener(t, cambiar)); el.addEventListener("click", tocar); el.addEventListener("submit", (e) => e.preventDefault()); el.addEventListener("pointerdown", apuntar); el.addEventListener("keydown", teclas);
        dibujar(); ponerAviso();
      },
      abrir,
      titulo: () => { const w = lugar(); return w.p === "editor" ? (w.id ? "Editar la noticia" : "Nueva noticia") : "Noticias"; },
      // Una noticia que parte con algo escrito (desde la agenda)
      nueva(x) { S.E = null; S.espera = { x, k: "" }; h.ir("nueva", ""); },
      sucia: () => !!(S.E && S.E.sucia),
      mismo: (k, m) => !!S.E && (S.E.id ? k === S.E.id && m === "editar" : k === "nueva"),
      soltar() { S.E = null; },
      clave: () => (S.E && S.E.k) || (S.espera && S.espera.k) || "",
      // Lo que se está escribiendo, para el guardado automático en este equipo: sin las fotos (pesan mucho) y sin nombres de estudiantes
      copia() {
        const E = S.E; if (!E || !E.sucia || vacia(E)) return null; const { id, t, diseno, datos, texto, cursos, para, quien, otros } = E;
        return { E, titulo: datos.titulo || datos.frase || datos.nombre || "sin título", datos: { id, t, diseno, datos, texto, cursos, para, quien, otros, gente: Object.fromEntries(Object.entries(E.personas).map(([c, m]) => [c, Object.keys(m)])), fotosNuevas: E.fotos.some((f) => !f.id) } };
      },
      recuperar(x, k) { S.E = null; S.espera = { x, k }; if (lugar().p === "editor" && lugar().id === (x.id || "")) abrir(); else h.ir(x.id || "nueva", x.id ? "editar" : ""); },
    };
  }
  window.EDITOR_NOTICIAS = { crear };
})();
