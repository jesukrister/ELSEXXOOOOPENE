/* ==========================================================
   Noticias con diseño: el dibujo de los diez diseños
   Lo usan la intranet (el editor), la app de las familias y la página pública. Cada diseño se dibuja en un <canvas> con el
   texto de la noticia y el nombre, el color y el logo del colegio: así se ve igual en pantalla, en la app y al descargarlo.

     await NOTICIAS.cargarLetras();                       // las letras de los diseños (true: también la de «Frase» y «Portada»)
     const col = await NOTICIAS.colegio({ nombre, color: "#1f6b4f", logo: "/logo" });
     NOTICIAS.dibujar(lienzo, "titular", "post", { etiqueta, titulo, bajada }, col);

   Tamaños: post 1080 × 1350 (Instagram y la app), historia 1080 × 1920, web 1200 × 630 y carta 1700 × 2200 (afiche).
   Datos: los campos de cada diseño están en DISENOS[id].campos. «foto» es una imagen o un lienzo; «fotos», una lista de dos a
   cuatro. enc, fx y fy (de 0 a 1): el punto de la foto que no puede quedar cortado. hoy: la fecha de la portada de diario.
   Reglas de los diseños:
   - El texto se acomoda solo: «caber» busca el tamaño más grande con que entra, reparte las líneas parejas y no deja «de» o
     «la» al final de una línea. Si es tan largo que ni en el tamaño mínimo cabe, termina con «…» y «dibujar» devuelve true
     (el editor lo avisa).
   - Los colores salen del color del colegio y siempre se leen: el texto va en blanco o en tinta según el fondo, y si el
     color es muy claro se oscurece donde haga falta.
   - En la historia, lo importante queda dentro de la zona que Instagram no tapa (250 px arriba y 340 abajo).
   ========================================================== */
(function () {
  "use strict";
  const RAIZ = new URL(".", (document.currentScript && document.currentScript.src) || location.href).href;
  // u: el tamaño de las cosas en ese formato, comparado con la publicación
  const FORMATOS = {
    post: { nombre: "Publicación", medida: "4:5", W: 1080, H: 1350, u: 1 },
    historia: { nombre: "Historia", medida: "9:16", W: 1080, H: 1920, u: 1 },
    web: { nombre: "Web", medida: "1200 × 630", W: 1200, H: 630, u: .74 },
    carta: { nombre: "Afiche", medida: "Tamaño carta, PDF", W: 1700, H: 2200, u: 1.574 },
  };

  /* ---------- Color: todo sale del color del colegio ---------- */
  const TINTA = "#14161a", GRIS = "#5b616b", LINEA = "#d5d9de", BLANCO = "#ffffff";
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mezcla = (a, b, t) => "#" + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, "0")).join("");
  const luz = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const contraste = (a, b) => { const [p, q] = [luz(a), luz(b)]; return (Math.max(p, q) + .05) / (Math.min(p, q) + .05); };
  const sobre = (f) => (contraste(f, BLANCO) >= 4.2 || contraste(f, BLANCO) > contraste(f, TINTA) ? BLANCO : TINTA);
  // c: el color · tx: para escribir sobre blanco · sobre: para escribir sobre c · osc, cl, me: oscuro, claro y medio · num: el número grande
  function paleta(c) {
    let tx = c, num = c; const cl = mezcla(c, BLANCO, .9);
    while (contraste(tx, BLANCO) < 4.6) tx = mezcla(tx, "#000000", .12);
    while (contraste(num, cl) < 2.7) num = mezcla(num, "#000000", .08);
    return { c, tx, num, cl, sobre: sobre(c), osc: mezcla(c, "#06080a", .42), me: mezcla(c, BLANCO, .7) };
  }

  /* ---------- Letras: vienen con la intranet (base/fuentes), no se piden a otro sitio ---------- */
  const LETRA = 'Archivo, "Helvetica Neue", Arial, sans-serif', SERIF = "Newsreader, Georgia, serif", cargadas = {};
  const FUENTES = { Archivo: { weight: "100 900", stretch: "62% 125%" }, Newsreader: { weight: "200 800" } };
  const cargarLetra = (n) => cargadas[n] || (cargadas[n] = new FontFace(n, `url("${RAIZ}fuentes/${n.toLowerCase()}.woff2")`, FUENTES[n]).load()
    .then((f) => { document.fonts.add(f); return true; }).catch(() => { delete cargadas[n]; return false; }));
  // Devuelve false si no se pudieron cargar (se dibuja igual, con las letras del equipo)
  const cargarLetras = (todas) => (window.FontFace && document.fonts ? Promise.all((todas ? ["Archivo", "Newsreader"] : ["Archivo"]).map(cargarLetra)).then((l) => l.every(Boolean)) : Promise.resolve(false));

  /* ---------- Texto ---------- */
  // o: an (ancho de la letra), esp (espacio entre letras), serif
  function tipo(x, px, peso = 500, o = {}) { x.font = `${peso} ${o.an ? o.an + " " : ""}${px}px ${o.serif ? SERIF : LETRA}`; x.letterSpacing = ((o.esp || 0) * px).toFixed(2) + "px"; }
  const altoMay = (x) => x.measureText("H").actualBoundingBoxAscent || 0;
  let cortado = false; // si en este dibujo algo no cupo entero
  function partir(x, t, w) {
    const out = [];
    for (const par of String(t || "").split("\n")) {
      let l = "";
      for (const p of par.split(/[ \t]+/).filter(Boolean)) { const q = l ? l + " " + p : p; if (!l || x.measureText(q).width <= w) l = q; else { out.push(l); l = p; } }
      if (l) out.push(l);
    }
    return out;
  }
  // Palabras que no deben quedar solas al final de una línea
  const DEBIL = /^(a|al|ante|con|de|del|e|el|en|es|la|las|lo|los|mi|no|o|para|por|que|se|sin|su|sus|tu|un|una|unos|unas|u|y)$/i;
  // En un título apretado, la cola de una letra puede tocar a la de la línea de abajo (una «p» sobre una «l»). Devuelve el
  // interlineado con que no se tocan. COLA y ASTA: en qué parte de la letra va lo que baja o lo que sube
  const COLA = { p: [0, .5], q: [.5, 1], y: [.1, .75], j: [0, .75] }, ASTA = { b: [0, .5], h: [0, .5], k: [0, .5], d: [.5, 1] };
  function holgura(x, ls, px, il, centro) {
    const letras = (l, zona) => {
      let antes = ""; const desde = centro ? -x.measureText(l).width / 2 : 0;
      return [...l].map((c) => {
        const m = x.measureText(c), a = desde + x.measureText(antes).width - m.actualBoundingBoxLeft, w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, [i, f] = zona[c] || [0, 1];
        antes += c; return { a: a + w * i, b: a + w * f, sube: m.actualBoundingBoxAscent, baja: m.actualBoundingBoxDescent };
      });
    };
    for (let i = 1; i < ls.length; i++) {
      const bajan = letras(ls[i - 1], COLA).filter((q) => q.baja > px * .06), suben = bajan.length ? letras(ls[i], ASTA) : [];
      for (const p of bajan) for (const q of suben) if (q.a < p.b + px * .02 && q.b > p.a - px * .02) il = Math.max(il, (p.baja + q.sube) / px + .035);
    }
    return il;
  }
  // El tamaño más grande con que un texto cabe en una caja (w × h), con las líneas parejas y sin dejar «de» o «la» colgando.
  // Prueba cada cantidad de líneas y se queda con la mejor. o: max, min, peso, il (interlineado), ln (líneas como máximo),
  // centro (si el texto va centrado)
  function caber(x, t, w, h, o) {
    t = String(t || "").replace(/[ \t]+/g, " ").trim();
    const il0 = o.il || 1.04, min = o.min || o.max * .4; let il = il0, corto = false;
    const sale = (px, ls) => {
      tipo(x, px, o.peso, o); const ancho = Math.max(0, ...ls.map((l) => x.measureText(l).width));
      if (ancho > w) { px *= w / ancho; tipo(x, px, o.peso, o); }
      if (ls.length > 1 && il0 < 1.02) { il = holgura(x, ls, px, il0, o.centro); const cabe = h / (altoMay(x) / px + (ls.length - 1) * il); if (il > il0 && cabe < px) { px = cabe; tipo(x, px, o.peso, o); } }
      const cap = altoMay(x); return { px, ls, cap, il, o, corto, alto: ls.length ? cap + (ls.length - 1) * px * il : 0, cola: ls.length ? x.measureText(ls[ls.length - 1]).actualBoundingBoxDescent : 0 }; // cola: lo que baja la última línea
    };
    if (!t) return sale(min, []);
    tipo(x, 100, o.peso, o);
    const cap = altoMay(x), ancho = (p) => x.measureText(p).width, tope = (n) => 100 * h / (cap + (n - 1) * 100 * il); let mejor = null;
    const toma = (ls, castigo = 0) => {
      const an = ls.map(ancho), may = Math.max(...an), px = Math.min(o.max, 100 * w / may, tope(ls.length));
      const lleno = an.reduce((a, b) => a + b, 0) / ls.length * px / 100 / w, nota = px * (.7 + .3 * lleno) * (1 - castigo);
      if (!mejor || nota > mejor.nota * 1.0001) mejor = { px, ls, nota };
    };
    if (t.includes("\n")) toma(t.split("\n").map((l) => l.trim()).filter(Boolean));
    else {
      const ps = t.split(" ").slice(0, 160), N = ps.length, esp = ancho("n n") - 2 * ancho("n"), ac = [0]; ps.forEach((p, i) => ac.push(ac[i] + ancho(p)));
      const W = (a, b) => ac[b] - ac[a] + (b - a - 1) * esp, total = W(0, N), L = Math.min(N, o.ln || 16, 16);
      // f[n][b]: el reparto más parejo de las primeras b palabras en n líneas; de[n][b]: dónde parte la última
      const f = [Array.from({ length: N + 1 }, (_, b) => (b ? Infinity : 0))], de = [[]];
      for (let n = 1; n <= L; n++) {
        f[n] = Array(N + 1).fill(Infinity); de[n] = [];
        for (let b = n; b <= N; b++) for (let a = n - 1; a < b; a++) {
          const c = f[n - 1][a] + (W(a, b) / total) ** 2 + (b < N && DEBIL.test(ps[b - 1]) ? .03 / n : 0) + (b === N && n > 1 && W(a, b) < total / n * .62 ? .05 / n : 0);
          if (c < f[n][b]) { f[n][b] = c; de[n][b] = a; }
        }
        const ls = []; for (let b = N, k = n; k; k--) { const a = de[k][b]; ls.unshift(ps.slice(a, b).join(" ")); b = a; }
        toma(ls, ls.slice(0, -1).filter((l) => DEBIL.test(l.split(" ").pop())).length * .03);
        if (mejor.px >= o.max) break;
      }
    }
    if (mejor.px >= min) return sale(mejor.px, mejor.ls);
    // Ni en el mínimo: se corta con «…»
    tipo(x, min, o.peso, o);
    const ls = partir(x, t, w), n = Math.max(1, Math.min(o.ln || 99, Math.floor((h - altoMay(x)) / (min * il)) + 1));
    if (ls.length > n) { corto = true; ls.length = n; let u = ls[n - 1]; while (u && x.measureText(u + "…").width > w) u = u.slice(0, -1); ls[n - 1] = u.replace(/[\s,.;:]+$/, "") + "…"; }
    return sale(min, ls);
  }
  // Pinta un texto ya medido: Y es el borde de arriba de las mayúsculas. Devuelve la última línea base
  function pinta(x, r, X, Y, color, alin = "left") {
    tipo(x, r.px, r.o.peso, r.o); x.fillStyle = color; x.textAlign = alin; x.textBaseline = "alphabetic"; if (r.corto) cortado = true;
    r.ls.forEach((l, i) => x.fillText(l, X, Y + r.cap + i * r.px * r.il)); x.textAlign = "left"; return Y + r.alto;
  }
  // Un texto de una línea, centrado en vertical sobre Y; se achica si no cabe. Devuelve su ancho
  function linea(x, t, X, Y, px, peso, color, { alin = "left", w = Infinity, ...o } = {}) {
    tipo(x, px, peso, o); t = String(t || ""); let a = x.measureText(t).width;
    if (a > w) {
      px *= Math.max(.62, w / a); tipo(x, px, peso, o); a = x.measureText(t).width;
      if (a > w + 1) { cortado = true; while (t && x.measureText(t + "…").width > w) t = t.slice(0, -1); t = t.trimEnd() + "…"; a = x.measureText(t).width; }
    }
    x.fillStyle = color; x.textAlign = alin; x.textBaseline = "alphabetic"; x.fillText(t, X, Y + altoMay(x) / 2); x.textAlign = "left"; return a;
  }

  /* ---------- Formas y fotos ---------- */
  const caja = (x, X, Y, W, H, c, r = 0) => { x.fillStyle = c; x.beginPath(); if (r && x.roundRect) x.roundRect(X, Y, W, H, r); else x.rect(X, Y, W, H); x.fill(); };
  // Donde va una foto que todavía no se elige
  function sinFoto(x, X, Y, W, H) {
    caja(x, X, Y, W, H, "#dfe3e8"); const s = Math.min(W, H) * .24, a = X + W / 2, b = Y + H / 2;
    x.save(); x.strokeStyle = x.fillStyle = "#9aa3ae"; x.lineWidth = s * .07; x.lineJoin = "round"; x.beginPath(); if (x.roundRect) x.roundRect(a - s * .65, b - s * .5, s * 1.3, s, s * .12); else x.rect(a - s * .65, b - s * .5, s * 1.3, s); x.stroke();
    x.beginPath(); x.arc(a - s * .28, b - s * .16, s * .11, 0, 7); x.fill(); x.beginPath(); x.moveTo(a - s * .56, b + s * .36); x.lineTo(a - s * .14, b); x.lineTo(a + s * .06, b + s * .16); x.lineTo(a + s * .28, b - s * .12); x.lineTo(a + s * .56, b + s * .36); x.closePath(); x.fill(); x.restore();
  }
  // La foto llena la caja; fx y fy dicen qué parte se conserva al recortarla
  function cubre(x, img, X, Y, W, H, { fx = .5, fy = .5, z = 1 } = {}) {
    if (!img || !img.width) return sinFoto(x, X, Y, W, H);
    const s = Math.max(W / img.width, H / img.height) * z, w = img.width * s, h = img.height * s;
    x.save(); x.beginPath(); x.rect(X, Y, W, H); x.clip(); x.imageSmoothingQuality = "high"; x.drawImage(img, X + (W - w) * fx, Y + (H - h) * fy, w, h); x.restore();
  }

  /* ---------- Logo y nombre del colegio ---------- */
  // Sin logo: un escudo sencillo con el color del colegio
  function escudo(x, X, Y, t, c) {
    x.save(); x.translate(X, Y); x.scale(t / 48, t / 48);
    [[c, "M4 3h40v24c0 10-8 15-20 19C12 42 4 37 4 27z"], ["#fff", "M9 8h30v19c0 7-6 10.6-15 13.7C15 37.6 9 34 9 27z"], [c, "M24 11a8.5 8.5 0 0 1 2 16.8V34h-4v-6.2A8.5 8.5 0 0 1 24 11z"]].forEach(([f, d]) => { x.fillStyle = f; x.fill(new Path2D(d)); });
    x.restore();
  }
  function logo(p, X, Y, t) {
    const { x, col, k } = p; if (!col.logo) return escudo(x, X, Y, t, k.tx);
    const s = Math.min(t / col.logo.width, t / col.logo.height), w = col.logo.width * s, h = col.logo.height * s; x.imageSmoothingQuality = "high"; x.drawImage(col.logo, X + (t - w) / 2, Y + (t - h) / 2, w, h);
  }
  // El logo con el nombre al lado (en dos líneas si es largo). ficha: el logo sobre un cuadrado blanco, para los fondos de color
  function firma(p, X, Y, t, color, { ficha = false, alin = "left", w = Infinity, peso = 600 } = {}) {
    const { x, col } = p, px = t * .46, hueco = t * .28, libre = w - t - hueco, antes = cortado; tipo(x, px, peso, { esp: -.01 });
    let a = x.measureText(col.nombre).width, dos = null;
    if (a > libre * 1.3) { dos = caber(x, col.nombre, libre, t * 1.02, { max: px * .92, min: px * .5, peso, il: 1.14, esp: -.01, ln: 2 }); a = Math.max(...dos.ls.map((l) => x.measureText(l).width)); } else a = Math.min(a, libre);
    const total = t + hueco + a; if (alin === "right") X -= total; if (alin === "center") X -= total / 2;
    if (ficha) { caja(x, X, Y, t, t, BLANCO, t * .22); logo(p, X + t * .14, Y + t * .14, t * .72); } else logo(p, X, Y, t);
    if (dos) pinta(x, dos, X + t + hueco, Y + t / 2 - dos.alto / 2, color); else linea(x, col.nombre, X + t + hueco, Y + t / 2, px, peso, color, { w: libre, esp: -.01 });
    cortado = antes; return total; // un nombre de colegio muy largo no es un texto cortado de la noticia
  }

  /* ---------- Los diez diseños ----------
     campos: en el orden en que se escriben · pide: lo que no puede faltar · fotos: cuántas acepta
     dibuja(p): x el lienzo, W y H su tamaño, u la escala, z la zona segura, k la paleta, d los datos, ap si es más ancho que
     alto y hist si es la historia */
  const TINTAS_AVISO = { cambio: ["#ffc320", TINTA, "Cambio de horario"], urgente: ["#cf2a1b", BLANCO, "Aviso urgente"] };
  const DISENOS = {
    titular: { nombre: "Titular", para: "Noticias sin foto", campos: ["etiqueta", "titulo", "bajada"], pide: ["titulo"],
      dibuja(p) {
        const { x, W, H, u, z, k, d, ap } = p, t = 68 * u, y = z.y + t + 34 * u; caja(x, 0, 0, W, H, k.c);
        const nf = firma(p, z.x, z.y, t, k.sobre, { ficha: true, w: z.w * .7 }), e = caber(x, d.etiqueta, Math.min(z.w * .46, z.w - nf - 36 * u), t * 1.06, { max: 31 * u, min: 21 * u, peso: 500, il: 1.18, ln: 2 }); pinta(x, e, z.x + z.w, z.y + t / 2 - e.alto / 2, k.sobre, "right"); caja(x, z.x, y, z.w, 3 * u, k.sobre);
        const b = caber(x, d.bajada, z.w * (ap ? .8 : .72), (ap ? 104 : 210) * u, { max: 39 * u, min: 26 * u, peso: 450, il: 1.3, ln: ap ? 3 : 5 }), fin = d.bajada ? pinta(x, b, z.x, y + 38 * u, k.sobre) : y;
        const r = caber(x, d.titulo, z.w, z.y + z.h - fin - 60 * u, { max: 330 * u, min: 56 * u, peso: 800, an: "extra-condensed", il: .92, esp: -.008 }); pinta(x, r, z.x, z.y + z.h - r.alto, k.sobre);
      } },

    foto: { nombre: "Foto entera", para: "Cuando hay una buena foto", campos: ["etiqueta", "titulo", "bajada", "foto"], pide: ["titulo"], fotos: 1,
      dibuja(p) {
        const { x, W, H, u, z, k, d, ap, hist } = p; cubre(x, d.foto, 0, 0, W, H, { fx: ap && !d.enc ? .5 : d.fx, fy: ap && !d.enc ? .28 : d.fy });
        const m = z.x, w = ap ? W * .52 : W * .9, tw = w - m - 56 * u, r = caber(x, d.titulo, tw, (ap ? 250 : 330) * u, { max: (ap ? 74 : 84) * u, min: 44 * u, peso: 750, il: 1.03, esp: -.022, ln: 5 });
        const b = caber(x, d.bajada, tw, 190 * u, { max: 36 * u, min: 26 * u, peso: 450, il: 1.32, ln: 4 }), h = 120 * u + r.alto + (d.bajada ? 52 * u + b.alto : 0) + (hist ? 66 : 76) * u, y = ap ? H - h : hist ? z.y + z.h - h : H - h;
        caja(x, 0, y, w, h, BLANCO); linea(x, d.etiqueta, m, y + 72 * u, 31 * u, 650, k.tx, { w: tw }); const f = pinta(x, r, m, y + 118 * u, TINTA); if (d.bajada) pinta(x, b, m, f + 52 * u, GRIS);
        // (la firma se mide primero fuera del dibujo, para que la caja blanca quede a su medida)
        const yy = hist ? z.y : 0, wf = ap ? w - m : W * .72, n = firma(p, m, -900 * u, 62 * u, TINTA, { w: wf }); caja(x, 0, yy, m + n + 36 * u, 108 * u, BLANCO); firma(p, m, yy + 23 * u, 62 * u, TINTA, { w: wf });
      } },

    dato: { nombre: "Un número", para: "Logros y resultados", campos: ["etiqueta", "numero", "titulo", "bajada"], pide: ["numero", "titulo"],
      dibuja(p) {
        const { x, W, H, u, z, k, d, ap } = p, meta = ap ? 250 * u : z.h * .4; let r = null; caja(x, 0, 0, W, H, k.cl); linea(x, d.etiqueta, z.x, z.y + 18 * u, 38 * u, 600, k.tx, { w: z.w * (ap ? .46 : 1) });
        // El número va en la letra más ancha que llegue a la altura buscada
        for (const an of ["expanded", "normal", "condensed", "extra-condensed"]) { const q = caber(x, d.numero, z.w * (ap ? .62 : 1), meta, { max: 1400 * u, min: 60 * u, peso: 800, an, il: 1, ln: 1, esp: -.03 }); if (!r || q.alto > r.alto * 1.04) r = q; if (r.alto > meta * .97) break; }
        const f = pinta(x, r, z.x - r.px * .03, z.y + 86 * u, k.num), pc = /^\s*(\d{1,3}(?:[.,]\d+)?)\s*%/.exec(d.numero); let yb = f + 54 * u;
        // Un porcentaje lleva además su barra
        if (pc) { const v = Math.min(100, parseFloat(pc[1].replace(",", "."))) / 100; caja(x, 0, yb, W, 44 * u, k.me); caja(x, 0, yb, W * v, 44 * u, k.num); yb += 44 * u; } else { caja(x, z.x, yb, z.w, 8 * u, k.num); yb += 8 * u; }
        const pie = z.y + z.h - (ap ? 0 : 62 * u), t = caber(x, d.titulo, z.w, (pie - yb - 60 * u) * (d.bajada ? .58 : .9), { max: (ap ? 80 : 112) * u, min: 38 * u, peso: 700, il: 1.04, esp: -.022 }), g = pinta(x, t, z.x, yb + 56 * u, TINTA);
        if (d.bajada && pie - g > (ap ? 60 : 120) * u) pinta(x, caber(x, d.bajada, z.w * .9, pie - g - (ap ? 36 : 96) * u, { max: 42 * u, min: 26 * u, peso: 450, il: 1.3 }), z.x, g + (ap ? 38 : 52) * u, GRIS); else if (d.bajada) cortado = true;
        firma(p, ap ? z.x + z.w : z.x, ap ? z.y - 12 * u : pie, 62 * u, TINTA, { w: z.w * (ap ? .5 : 1), alin: ap ? "right" : "left" });
      } },

    cita: { nombre: "Frase", para: "La voz de alguien del colegio", campos: ["frase", "autor", "cargo", "foto"], pide: ["frase", "autor"], fotos: 1, serif: true,
      dibuja(p) {
        const { x, W, H, u, z, k, d, ap, hist } = p, fw = ap ? W * .38 : W, fh = ap ? H : H * (hist ? .47 : .46), fx = ap ? W - fw : 0; caja(x, 0, 0, W, H, BLANCO); cubre(x, d.foto, fx, 0, fw, fh, { fx: d.fx, fy: d.enc ? d.fy : .06 });
        const q = 148 * u, qx = ap ? fx - q / 2 : z.x, qy = ap ? H - q - z.y : fh - q / 2; caja(x, qx, qy, q, q, k.c); tipo(x, 190 * u, 700, { serif: 1 }); x.fillStyle = k.sobre; x.textAlign = "center"; x.textBaseline = "alphabetic";
        const mq = x.measureText("«"); x.fillText("«", qx + q / 2, qy + q / 2 + (mq.actualBoundingBoxAscent - mq.actualBoundingBoxDescent) / 2); x.textAlign = "left";
        const w = ap ? fx - z.x - 96 * u : z.w, y0 = ap ? z.y : fh + q / 2 + 56 * u, pie = z.y + z.h, yf = pie - 74 * u; pinta(x, caber(x, d.frase ? `«${d.frase}»` : "", w, pie - y0 - 172 * u, { max: 104 * u, min: 34 * u, peso: 500, serif: 1, il: 1.1, esp: -.015 }), z.x, y0, TINTA);
        linea(x, d.autor, z.x, yf, 40 * u, 700, TINTA, { w: w * (ap ? 1 : .55), esp: -.01 }); linea(x, d.cargo, z.x, yf + 50 * u, 32 * u, 450, GRIS, { w: w * (ap ? 1 : .55) }); if (!ap) firma(p, z.x + z.w, yf - 6 * u, 62 * u, TINTA, { alin: "right", w: z.w * .42 });
      } },

    fecha: { nombre: "Guarda la fecha", para: "Reuniones y eventos", campos: ["titulo", "dia", "hora", "lugar"], pide: ["titulo", "dia"],
      dibuja(p) {
        const { x, W, H, u, z, k, d, ap } = p, f = new Date((d.dia || d.hoy) + "T12:00"), es = (o) => f.toLocaleDateString("es-CL", o); caja(x, 0, 0, W, H, k.c);
        // La hoja del calendario, con su sombra y sus argollas
        const sw = ap ? 400 * u : z.w * .8, sh = ap ? z.h - 40 * u : z.h * .52, sx = z.x, sy = z.y + 30 * u, bh = sh * .24, r = 30 * u; caja(x, sx + 20 * u, sy + 20 * u, sw, sh, k.osc, r); caja(x, sx, sy, sw, bh, k.osc, [r, r, 0, 0]); caja(x, sx, sy + bh, sw, sh - bh, BLANCO, [0, 0, r, r]);
        [.22, .78].forEach((a) => { caja(x, sx + sw * a - 13 * u, sy - 34 * u, 26 * u, 78 * u, "#aeb5bd", 13 * u); caja(x, sx + sw * a - 13 * u, sy - 34 * u, 10 * u, 78 * u, "#e9ecef", 5 * u); });
        const cx = sx + sw / 2; linea(x, es({ month: "long", year: "numeric" }).replace(" de ", " "), cx, sy + bh * .6, bh * .36, 600, BLANCO, { alin: "center", w: sw * .86 });
        const n = caber(x, String(f.getDate()), sw * .84, (sh - bh) * .56, { max: 900 * u, min: 60, peso: 800, an: "expanded", il: 1, ln: 1, esp: -.05 }), ny = sy + bh + (sh - bh) * .13; pinta(x, n, cx, ny, TINTA, "center"); linea(x, es({ weekday: "long" }), cx, (ny + n.alto + sy + sh) / 2, sh * .085, 600, k.tx, { alin: "center", w: sw * .8 });
        const tx = ap ? sx + sw + 84 * u : z.x, ty = ap ? z.y : sy + sh + 84 * u, tw = ap ? z.x + z.w - tx : z.w, pie = z.y + z.h, hl = d.hora || d.lugar, yl = pie - 158 * u;
        pinta(x, caber(x, d.titulo, tw, pie - ty - (ap ? 270 : 250) * u, { max: (ap ? 134 : 124) * u, min: 44 * u, peso: 750, il: 1, esp: -.025 }), tx, ty, k.sobre);
        if (hl) { caja(x, tx, yl, tw, 3 * u, k.sobre); const a = linea(x, d.hora, tx, yl + 48 * u, 46 * u, 700, k.sobre, { w: tw * .4 }), xl = d.hora ? Math.max(a + 40 * u, tw * .24) : 0; linea(x, d.lugar, tx + xl, yl + 48 * u, 42 * u, 450, k.sobre, { w: tw - xl }); }
        firma(p, tx, pie - 62 * u, 62 * u, k.sobre, { ficha: true, w: tw });
      } },

    ficha: { nombre: "Ficha práctica", para: "Salidas y actividades", campos: ["etiqueta", "titulo", "filas"], pide: ["titulo", "filas"],
      dibuja(p) {
        const { x, W, H, u, z, k, d, ap, hist } = p, cw = ap ? W * .38 : W, ch = ap ? H : (hist ? z.y + 400 * u : H * .3); caja(x, 0, 0, W, H, BLANCO); caja(x, 0, 0, cw, ch, k.c); linea(x, d.etiqueta, z.x, z.y + 18 * u, 36 * u, 600, k.sobre, { w: cw - 2 * z.x });
        const r = caber(x, d.titulo, ap ? cw - z.x - 50 * u : z.w, ch - z.y - (ap ? 320 : 130) * u, { max: (ap ? 150 : 200) * u, min: 54 * u, peso: 800, an: "condensed", il: .96, esp: -.012 }); pinta(x, r, z.x, ap ? z.y + 84 * u : ch - 60 * u - r.alto, k.sobre);
        // Cada línea con dos puntos es una fila: «Llevar: colación y agua»
        const fs = String(d.filas || "").split("\n").map((l) => /^\s*([^:]{1,24}):\s*(.+)$/.exec(l) || (l.trim() ? [0, "", l.trim()] : null)).filter(Boolean); if (fs.length > 7) { fs.length = 7; cortado = true; }
        const X = ap ? cw + 56 * u : z.x, tot = ap ? W - X - z.x : z.w, y0 = ap ? z.y - 10 * u : ch + 30 * u, y1 = z.y + z.h - (ap ? 0 : 104 * u), paso = Math.min((y1 - y0) / Math.max(1, fs.length), 190 * u), lw = tot * .27;
        fs.forEach((f, i) => {
          const y = y0 + i * paso; if (i) caja(x, X, y, tot, 2 * u, LINEA); linea(x, f[1], X, y + paso / 2, Math.min(35 * u, paso * .3), 500, GRIS, { w: lw - 16 * u });
          const v = caber(x, f[2], f[1] ? tot - lw : tot, paso * .76, { max: 46 * u, min: 22 * u, peso: 650, il: 1.16, esp: -.012, ln: 3 }); pinta(x, v, f[1] ? X + lw : X, y + paso / 2 - v.alto / 2, TINTA);
        });
        if (ap) firma(p, z.x, z.y + z.h - 62 * u, 62 * u, k.sobre, { ficha: true, w: cw - z.x - 30 * u }); else { caja(x, z.x, z.y + z.h - 96 * u, z.w, 6 * u, k.c); firma(p, z.x, z.y + z.h - 62 * u, 62 * u, TINTA, { w: z.w }); }
      } },

    galeria: { nombre: "Galería", para: "Ceremonias y salidas", campos: ["titulo", "bajada", "fotos"], pide: ["titulo"], fotos: 4,
      dibuja(p) {
        const { x, W, H, u, k, d, ap, z, hist } = p, g = 14 * u, fotos = d.fotos || [], n = Math.max(2, Math.min(4, fotos.length)); caja(x, 0, 0, W, H, BLANCO);
        // Dónde va cada foto según cuántas son (en partes del lienzo); la última celda es la del texto
        const M = (ap ? { 2: [[0, 0, .3, 1], [.7, 0, .3, 1], [.3, 0, .4, 1]], 3: [[0, 0, .3, 1], [.7, 0, .3, 1], [.3, .52, .4, .48], [.3, 0, .4, .52]], 4: [[0, 0, .3, 1], [.3, .52, .4, .48], [.7, 0, .3, .56], [.7, .56, .3, .44], [.3, 0, .4, .52]] }
          : { 2: [[0, 0, 1, .5], [.5, .5, .5, .5], [0, .5, .5, .5]], 3: [[0, 0, .6, .4], [.6, 0, .4, .72], [0, .72, 1, .28], [0, .4, .6, .32]], 4: [[0, 0, .6, .4], [.6, 0, .4, .56], [.6, .56, .4, .44], [0, .72, .6, .28], [0, .4, .6, .32]] })[n];
        const celda = ([a, b, w, h]) => { const X = a * W + (a > 0 ? g / 2 : 0), Y = b * H + (b > 0 ? g / 2 : 0); return [X, Y, (a + w) * W - (a + w < .999 ? g / 2 : 0) - X, (b + h) * H - (b + h < .999 ? g / 2 : 0) - Y]; };
        M.slice(0, n).forEach((m, i) => cubre(x, fotos[i], ...celda(m), { fy: .42 }));
        const [X, Y, w, h0] = celda(M[n]), pad = ap ? 40 * u : 46 * u; caja(x, X, Y, w, h0, k.c); const h = hist ? Math.min(h0, z.y + z.h + pad - Y) : h0;
        const px = ap ? X + pad : Math.max(X + pad, z.x), tw = X + w - px - pad * .7, pie = Y + h - pad - 46 * u; tipo(x, 24 * u, 450);
        const lb = partir(x, d.bajada, tw).length, ht = d.bajada ? Math.max(h * .28, Math.min(h * .5, pie - Y - pad - (62 + 31 * lb) * u)) : h * .7, f = pinta(x, caber(x, d.titulo, tw, ht, { max: 96 * u, min: 34 * u, peso: 800, an: "condensed", il: .98, esp: -.01 }), px, Y + pad, k.sobre);
        if (d.bajada && pie - f <= 90 * u) cortado = true; else if (d.bajada) pinta(x, caber(x, d.bajada, tw, pie - f - 62 * u, { max: 33 * u, min: 22 * u, peso: 450, il: 1.28 }), px, f + 32 * u, k.sobre);
        firma(p, px, pie, 50 * u, k.sobre, { ficha: true, w: tw });
      } },

    felicita: { nombre: "Felicitación", para: "Reconocer a una persona", campos: ["etiqueta", "nombre", "titulo", "curso", "foto"], pide: ["nombre", "titulo"], fotos: 1,
      dibuja(p) {
        const { x, W, H, u, z, k, d, ap } = p, R = ap ? H * .36 : Math.min(W * .27, z.h * .186), cx = ap ? W * .75 : W / 2, cy = ap ? H * .5 : z.y + 104 * u + R * 1.16, disco = (r) => { x.beginPath(); x.arc(cx, cy, r, 0, 7); }; caja(x, 0, 0, W, H, k.cl);
        [3.4, 2.62, 1.92, 1.36].forEach((s, i) => { x.fillStyle = mezcla(k.c, BLANCO, [.86, .78, .66, .48][i]); disco(R * s); x.fill(); });
        x.save(); disco(R); x.clip(); cubre(x, d.foto, cx - R, cy - R, R * 2, R * 2, { fx: d.fx, fy: d.enc ? d.fy : .2, z: d.enc ? 1 : 1.32 }); x.restore(); x.lineWidth = 14 * u; x.strokeStyle = BLANCO; disco(R); x.stroke();
        const al = ap ? "left" : "center", X = ap ? z.x : W / 2, w = ap ? W * .75 - R * 1.36 - z.x - 40 * u : z.w, pie = z.y + z.h, y0 = ap ? z.y + 20 * u : cy + R * 1.36 + 56 * u; let y = y0;
        if (ap) { linea(x, d.etiqueta, X, y0, 38 * u, 700, k.tx, { w }); y += 60 * u; } else { linea(x, d.etiqueta, X, z.y + 20 * u, 52 * u, 700, k.tx, { alin: al, w }); caja(x, 0, y0 - 56 * u, W, H, BLANCO); }
        // El nombre deja lugar para que el motivo se lea bien: dos líneas en letra cómoda, o más chica si es largo (así no se corta)
        const lm = (px) => { tipo(x, px * u, 500, { esp: -.008 }); return partir(x, d.titulo, w * .86).length; }, dm = lm(41) < 3 ? 50 * lm(41) : 42 * lm(34), hn = ap ? 230 * u : Math.max(60 * u, Math.min((pie - y0) * .4, pie - y0 - (243 + dm) * u));
        const nm = caber(x, d.nombre, w, hn, { max: 210 * u, min: 50 * u, peso: 800, an: "extra-condensed", il: .94, esp: -.008, ln: 2, centro: al === "center" }); y = pinta(x, nm, X, y, TINTA, al) + Math.max(52 * u, nm.cola + 34 * u);
        y = pinta(x, caber(x, d.titulo, w * (ap ? 1 : .86), pie - y - 190 * u, { max: 46 * u, min: 26 * u, peso: 500, il: 1.22, esp: -.008 }), X, y, TINTA, al) + 58 * u; linea(x, d.curso, X, y, 38 * u, 700, k.tx, { alin: al, w });
        firma(p, X, pie - 58 * u, 58 * u, GRIS, { alin: al, w });
      } },

    aviso: { nombre: "Aviso", para: "Cambios y urgencias", campos: ["nivel", "titulo", "bajada", "vence"], pide: ["titulo"],
      dibuja(p) {
        const { x, W, H, u, k, d, ap, hist } = p, info = !TINTAS_AVISO[d.nivel], [f, t, n] = TINTAS_AVISO[d.nivel] || [k.c, k.sobre, "Aviso a la comunidad"]; caja(x, 0, 0, W, H, f);
        const i = 34 * u, y0 = hist ? 210 * u : i, y1 = hist ? 1610 * u : H - i; x.strokeStyle = t; x.lineWidth = 13 * u; x.beginPath(); if (x.roundRect) x.roundRect(i, y0, W - 2 * i, y1 - y0, 40 * u); else x.rect(i, y0, W - 2 * i, y1 - y0); x.stroke();
        const m = i + 56 * u, w = W - 2 * m, s = 92 * u, yt = y0 + 56 * u; x.fillStyle = t; x.beginPath();
        if (info) x.arc(m + s / 2, yt + s / 2, s / 2, 0, 7); else { x.lineJoin = "round"; x.moveTo(m + s / 2, yt + 5 * u); x.lineTo(m + s - 3 * u, yt + s - 8 * u); x.lineTo(m + 3 * u, yt + s - 8 * u); x.closePath(); x.lineWidth = 12 * u; x.stroke(); } x.fill();
        tipo(x, 62 * u, 800); x.fillStyle = f; x.textAlign = "center"; x.textBaseline = "alphabetic"; x.fillText(info ? "i" : "!", m + s / 2, yt + s / 2 + (info ? 22 : 30) * u); x.textAlign = "left"; linea(x, n, m + s + 26 * u, yt + s / 2, 46 * u, 700, t, { w: w - s - 26 * u, esp: -.01 });
        const pie = y1 - 56 * u, yb = pie - (ap ? 60 : 146) * u, b = caber(x, d.bajada, w, 210 * u, { max: 44 * u, min: 27 * u, peso: 500, il: 1.26, ln: ap ? 2 : 4 }), hb = d.bajada ? b.alto + 48 * u : 0, desde = yt + s + 48 * u, libre = yb - 46 * u - hb - desde;
        const r = caber(x, d.titulo, w, libre - (d.bajada ? 34 * u : 0), { max: 300 * u, min: 54 * u, peso: 800, an: "extra-condensed", il: .93, esp: -.008 }), e = pinta(x, r, m, desde + Math.max(0, (libre - r.alto - (d.bajada ? r.cola : 0)) / 2), t); if (d.bajada) pinta(x, b, m, ap ? e + r.cola + 30 * u : yb - 46 * u - b.alto, t);
        caja(x, m, yb, w, 4 * u, t);
        if (ap) { firma(p, m, yb + 16 * u, 48 * u, t, { ficha: true, w: w * .45 }); linea(x, d.vence, m + w, yb + 40 * u, 30 * u, 600, t, { alin: "right", w: w * .52 }); } else { linea(x, d.vence, m, yb + 40 * u, 34 * u, 600, t, { w }); firma(p, m, pie - 60 * u, 60 * u, t, { ficha: true, w }); }
      } },

    diario: { nombre: "Portada de diario", para: "Resumen de la semana", campos: ["cabecera", "titulo", "bajada", "foto", "otras"], pide: ["titulo"], fotos: 1, serif: true,
      dibuja(p) {
        const { x, W, H, u, z, k, d, ap, hist } = p, m = ap ? z.x : 60 * u, w = W - 2 * m, hoy = new Date(d.hoy + "T12:00").toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); let y = hist ? z.y : 52 * u; caja(x, 0, 0, W, H, BLANCO);
        if (!ap) { linea(x, hoy.replace(/^./, (c) => c.toUpperCase()), m, y + 12 * u, 27 * u, 500, GRIS, { w: w * .5 }); firma(p, m + w, y - 14 * u, 50 * u, GRIS, { alin: "right", w: w * .48, peso: 500 }); y += 48 * u; }
        caja(x, m, y, w, 7 * u, TINTA); const c = caber(x, d.cabecera || "Noticias", ap ? w * .62 : w, (ap ? 76 : 150) * u, { max: 260 * u, min: 40 * u, peso: 700, serif: 1, il: 1, ln: 1, esp: -.03 }); y += (ap ? 30 : 42) * u;
        if (ap) { pinta(x, c, m, y, TINTA); firma(p, m + w, y + c.alto / 2 - 25 * u, 50 * u, GRIS, { alin: "right", w: w * .36, peso: 500 }); } else pinta(x, c, W / 2, y, TINTA, "center");
        y += c.alto + (ap ? 28 : 40) * u; caja(x, m, y, w, 2.5 * u, TINTA); caja(x, m, y + 7 * u, w, 2.5 * u, TINTA); y += (ap ? 40 : 50) * u; const pie = hist ? z.y + z.h : H - 56 * u, enc = { fx: d.fx, fy: d.enc ? d.fy : .4 };
        if (ap) {
          const fw = w * .46, tw = w - fw - 44 * u, f = pinta(x, caber(x, d.titulo, tw, (pie - y) * .68, { max: 100 * u, min: 38 * u, peso: 700, serif: 1, il: 1, esp: -.022 }), m, y, TINTA);
          pinta(x, caber(x, d.bajada, tw, pie - f - 40 * u, { max: 36 * u, min: 24 * u, peso: 400, serif: 1, il: 1.28 }), m, f + 38 * u, GRIS); cubre(x, d.foto, m + w - fw, y, fw, pie - y, enc); return;
        }
        const ot = String(d.otras || "").split("\n").map((s) => s.trim()).filter(Boolean), ho = ot.length ? 176 * u : 0, f = pinta(x, caber(x, d.titulo, w, 232 * u, { max: 116 * u, min: 50 * u, peso: 700, serif: 1, il: .99, esp: -.025, ln: 3 }), m, y, TINTA);
        if (ot.length > 3) { ot.length = 3; cortado = true; }
        const g = d.bajada ? pinta(x, caber(x, d.bajada, w, 170 * u, { max: 38 * u, min: 26 * u, peso: 400, serif: 1, il: 1.28, ln: 3 }), m, f + 40 * u, GRIS) : f, yf = g + 44 * u; cubre(x, d.foto, m, yf, w, pie - ho - yf - (ho ? 40 * u : 0), enc);
        ot.forEach((t, i) => { const cw = (w - 40 * u * (ot.length - 1)) / ot.length, X = m + i * (cw + 40 * u), yo = pie - ho; if (i) caja(x, X - 21 * u, yo, 2 * u, ho, LINEA); caja(x, X, yo, 54 * u, 6 * u, k.c); pinta(x, caber(x, t, cw - 10 * u, ho - 50 * u, { max: 40 * u, min: 24 * u, peso: 600, serif: 1, il: 1.12, esp: -.012 }), X, yo + 34 * u, TINTA); });
      } },
  };
  const ORDEN = ["foto", "titular", "dato", "cita", "fecha", "ficha", "galeria", "felicita", "aviso", "diario"];

  const hoyIso = (t) => { const f = t ? new Date(t) : new Date(); return [f.getFullYear(), f.getMonth() + 1, f.getDate()].map((n) => String(n).padStart(2, "0")).join("-"); };
  // Dibuja un diseño en un lienzo. escala: 1 = tamaño real; en las miniaturas, menos. Devuelve true si algún texto no cupo entero
  function dibujar(lienzo, id, fmt, datos, col, escala = 1) {
    const { W, H, u } = FORMATOS[fmt], m = 76 * u, x = lienzo.getContext("2d"), hist = fmt === "historia", ap = W > H;
    lienzo.width = Math.round(W * escala); lienzo.height = Math.round(H * escala);
    x.setTransform((lienzo.width + .01) / W, 0, 0, (lienzo.height + .01) / H, 0, 0); // hasta pasado el último punto: si no, al redondear queda una línea a medio pintar en el borde
    const z = hist ? { x: m, y: 250, w: W - 2 * m, h: 1330 } : ap ? { x: 60, y: 54, w: W - 120, h: H - 108 } : { x: m, y: m, w: W - 2 * m, h: H - 2 * m };
    cortado = false; DISENOS[id].dibuja({ x, W, H, u, z, k: paleta(col.color), d: { fx: .5, fy: .42, hoy: hoyIso(), ...datos }, col, ap, hist }); return cortado;
  }
  // Lo mismo, justo del tamaño en que se ve: el ancho lo da la página
  const mostrar = (lienzo, n, col, fmt = "post") => dibujar(lienzo, n.diseno, fmt, n.datos, col, Math.min(1, (lienzo.clientWidth || 360) * Math.min(2.5, window.devicePixelRatio || 1) / FORMATOS[fmt].W));

  /* ---------- Imágenes ---------- */
  const cargarImagen = (src) => new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error("imagen")); i.src = src; });
  // El colegio, listo para dibujar. Si el logo no carga, va el escudo sencillo
  const colegio = async ({ nombre, color, logo: l }) => ({ nombre: nombre || "Colegio", color: /^#[0-9a-f]{6}$/i.test(color || "") ? color : "#22577a", logo: l ? await cargarImagen(l).catch(() => null) : null });

  window.NOTICIAS = { FORMATOS, DISENOS, ORDEN, dibujar, mostrar, cargarLetras, cargarImagen, colegio, contraste, paleta, hoyIso };
})();
